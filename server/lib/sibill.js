// Sibill (docs.sibill.com): client dell'API di integrazione. Nautilus lo usa per
//   - mandare allo SdI le fatture elettroniche, seguirne l'esito e scaricare quelle dei fornitori (lib/sdi.js);
//   - leggere i bonifici in entrata dei conti diversi da quello di Revolut (lib/banca.js).
// Autenticazione: token dell'azienda (Authorization: Bearer), salvato cifrato. Il User-Agent è obbligatorio.
// Limite: 10 richieste al secondo; al 429 si aspetta quanto dice `retry-after`.
const db = require('../db');
const { cifra, decifra } = require('./segreti');

const errore = (status, msg, extra) => Object.assign(new Error(msg), { status, ...extra });
const BASI = { production: 'https://integration.sibill.com', sandbox: 'https://integration.dev.sibill.com' };
const PAGINA = 100;
const MAX_PAGINE = 100;

const config = () => { const c = db.getSetting('sibill', {}); return { ...c, token: c.token ? decifra(c.token) : '' }; };
const pubblica = () => { const c = db.getSetting('sibill', {}); return { ...c, token: undefined, token_impostato: !!c.token }; };
const aggiorna = (patch) => db.setSetting('sibill', { ...db.getSetting('sibill', {}), ...patch });

const CAMPI = ['attivo', 'ambiente', 'invio_automatico', 'emetti_nyxa', 'crea_anagrafiche', 'scarica_passive', 'passive_dal', 'leggi_conti', 'sync_automatico_minuti'];
function salvaConfig(input = {}) {
  const att = db.getSetting('sibill', {});
  const next = { ...att };
  for (const k of CAMPI) if (input[k] !== undefined) next[k] = input[k];
  if (!BASI[next.ambiente || 'production']) throw errore(400, 'Ambiente non valido: production o sandbox');
  if (input.token) next.token = cifra(String(input.token).trim());
  // Un altro token o un altro ambiente possono riguardare un'altra azienda: si riconosce di nuovo alla prova.
  if (input.token || (att.ambiente || 'production') !== (next.ambiente || 'production')) Object.assign(next, { azienda_id: '', azienda_nome: '', azienda_piva: '', conti: [] });
  if (input.azienda_id !== undefined && input.azienda_id !== att.azienda_id) Object.assign(next, { azienda_id: String(input.azienda_id), azienda_nome: String(input.azienda_nome || ''), azienda_piva: String(input.azienda_piva || ''), conti: [] });
  if (input.conti !== undefined) next.conti = (Array.isArray(input.conti) ? input.conti : []).filter((c) => c?.id).map((c) => ({ id: String(c.id), nome: String(c.nome || '').slice(0, 120) }));
  if (next.attivo && !next.token) throw errore(400, 'Inserisci il token di Sibill prima di accendere il collegamento');
  for (const k of ['automatico_dal', 'passive_dal']) {
    if (input[k] && !/^\d{4}-\d{2}-\d{2}/.test(input[k])) throw errore(400, 'Data non valida');
  }
  if (String(next.azienda_id || '') !== String(att.azienda_id || '')) db.run("UPDATE clienti SET sibill_id = NULL, sibill_errore = '', sibill_tentato_il = NULL WHERE sibill_id IS NOT NULL OR sibill_tentato_il IS NOT NULL"); // altra azienda, altre anagrafiche
  // All'accensione il lavoro automatico riparte da adesso: le fatture di prima (magari già mandate con un altro
  // programma) non partono da sole, si inviano una per una dalla loro pagina.
  const acceso = next.attivo && (!att.attivo || !att.automatico_dal);
  if (acceso) {
    next.automatico_dal = new Date().toISOString();
    // I pagamenti dei privati degli ultimi 12 giorni sono ancora nei termini: si recuperano (lib/sdi.js, recuperaPagamenti).
    next.recupera_dal = new Date(Date.now() - 12 * 864e5).toISOString();
    next.passive_dal = next.passive_dal || `${next.automatico_dal.slice(0, 7)}-01`;
  } else if (input.automatico_dal && String(input.automatico_dal).slice(0, 10) !== String(att.automatico_dal || '').slice(0, 10)) {
    next.automatico_dal = String(input.automatico_dal).slice(0, 10);
    next.recupera_dal = null; // data scelta a mano: vale quella
  }
  db.setSetting('sibill', next);
  return pubblica();
}

const attesa = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const dettaglio = (data) => (Array.isArray(data?.errors) ? data.errors : []).map((e) => [e.detail || e.title || e.code, e.source?.pointer && `(${e.source.pointer})`].filter(Boolean).join(' ')).join('; ');

/**
 * Chiama l'API. Gli errori portano `sicuro: true` quando la richiesta è stata certamente rifiutata (4xx): chi scrive
 * sa così se può riprovare o se prima deve controllare che cosa è successo.
 */
async function chiama(percorso, { method = 'GET', query = {}, corpo, tipo } = {}, fetchImpl = globalThis.fetch) {
  const c = config();
  if (!c.token) throw errore(400, 'Inserisci il token di Sibill in Impostazioni → Sibill', { sicuro: true });
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString();
  const url = `${BASI[c.ambiente || 'production']}/api/v1${percorso}${q ? `?${q}` : ''}`;
  for (let giro = 0; ; giro++) {
    let res;
    try {
      res = await fetchImpl(url, {
        method, body: corpo, redirect: 'error', signal: AbortSignal.timeout(45000),
        headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/json', 'User-Agent': 'Nautilus/1.0', ...(corpo ? { 'Content-Type': tipo || 'application/json' } : {}) },
      });
    } catch (e) {
      throw errore(502, `Sibill non raggiungibile da questo computer (${e?.cause?.code || e.name || e.message})`);
    }
    if (res.status === 429 && giro < 3) { await attesa(Math.min(Math.max(Number(res.headers.get('retry-after')) || 1, 0), 20) * 1000); continue; }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (res.ok) {
      if (data === null) throw errore(502, 'Sibill ha dato una risposta che non si riesce a leggere');
      return data;
    }
    const det = dettaglio(data);
    const codici = (data?.errors || []).map((e) => e.code);
    const msg = res.status === 401 ? 'Token di Sibill non valido o revocato'
      : codici.includes('invoicing_not_enabled') ? 'Su Sibill non è attivo il modulo di fatturazione: attivalo per inviare le fatture allo SdI'
        : res.status === 403 ? `Sibill non consente l'operazione${det ? `: ${det}` : ''}`
          : `Sibill: ${det || `errore ${res.status}`}`;
    throw errore(res.status === 404 ? 404 : [400, 422].includes(res.status) ? 422 : 502, msg, { sicuro: res.status < 500, http: res.status });
  }
}

/** Tutte le pagine di un elenco (cursore). */
async function elenca(percorso, query, fetchImpl) {
  const out = [];
  let cursor = null;
  for (let i = 0; i < MAX_PAGINE; i++) {
    const r = await chiama(percorso, { query: { ...query, page_size: PAGINA, cursor } }, fetchImpl);
    out.push(...(r?.data || []));
    const dopo = r?.page?.cursor;
    if (!dopo || dopo === cursor || !(r?.data || []).length) return out;
    cursor = dopo;
  }
  throw errore(502, 'Sibill: troppi dati da leggere in una volta, restringi il periodo');
}

const aziende = async (fetchImpl) => (await elenca('/companies', {}, fetchImpl)).map((a) => ({ id: a.id, nome: a.name || '', piva: String(a.vat_number || '').replace(/^IT/i, '') }));

/** Percorso dell'azienda scelta; se manca la si riconosce dalla P.IVA (o perché il token ne vede una sola). */
async function azienda(fetchImpl) {
  const c = config();
  if (c.azienda_id) return c.azienda_id;
  const elenco = await aziende(fetchImpl);
  const mia = String(db.getSetting('azienda', {}).partita_iva || '').replace(/^IT/i, '');
  const a = (mia && elenco.find((x) => x.piva === mia)) || (elenco.length === 1 && (!mia || !elenco[0].piva) ? elenco[0] : null);
  if (!a) throw errore(400, elenco.length ? `Su Sibill non c'è un'azienda con la tua partita IVA${mia ? ` (${mia})` : ''}: ci sono ${elenco.map((x) => `${x.nome} ${x.piva}`).join(', ')}` : 'Il token di Sibill non vede nessuna azienda', { sicuro: true });
  aggiorna({ azienda_id: a.id, azienda_nome: a.nome, azienda_piva: a.piva });
  return a.id;
}
const su = async (resto, fetchImpl) => `/companies/${encodeURIComponent(await azienda(fetchImpl))}${resto}`;

async function prova(fetchImpl) {
  aggiorna({ azienda_id: '' });
  await azienda(fetchImpl);
  const c = pubblica();
  return { ok: true, azienda: c.azienda_nome, piva: c.azienda_piva };
}

// ── Documenti ──
const documento = async (id, fetchImpl) => (await chiama(await su(`/documents/${encodeURIComponent(id)}`, fetchImpl), {}, fetchImpl)).data;
/** Documenti emessi con questo numero nell'anno. */
const cercaEmessi = async (numero, anno, fetchImpl) => elenca(await su('/documents', fetchImpl), {
  'filter[number__eq]': numero, 'filter[direction__eq]': 'ISSUED', 'filter[creation_date__gte]': `${anno}-01-01`, 'filter[creation_date__lte]': `${anno}-12-31`,
}, fetchImpl);
const ricevuti = async (dal, fetchImpl) => elenca(await su('/documents', fetchImpl), { 'filter[direction__eq]': 'RECEIVED', 'filter[creation_date__gte]': dal, sort: 'creation_date' }, fetchImpl);
/** Documenti emessi da una certa data. */
const emessiDal = async (dal, fetchImpl) => elenca(await su('/documents', fetchImpl), { 'filter[direction__eq]': 'ISSUED', 'filter[creation_date__gte]': dal }, fetchImpl);
const eliminaDocumento = async (id, fetchImpl) => chiama(await su(`/documents/${encodeURIComponent(id)}`, fetchImpl), { method: 'DELETE' }, fetchImpl);

// ── Anagrafiche ──
/** Anagrafiche con un certo valore esatto: campo `tax_number`, `vat_number` o `company_name`. */
const cercaAnagrafiche = async (campo, valore, fetchImpl) => elenca(await su('/counterparts', fetchImpl), { [`filter[${campo}__eq]`]: valore }, fetchImpl);
async function creaAnagrafica(dati, fetchImpl) {
  const r = await chiama(await su('/counterparts', fetchImpl), { method: 'POST', corpo: JSON.stringify(dati) }, fetchImpl);
  if (!r?.data?.id) throw errore(502, 'Sibill non ha confermato l\'anagrafica');
  return r.data;
}

/** Segna pagate le scadenze della fattura su Sibill. → false se Sibill non le ha ancora create. */
async function segnaPagata(id, { data, metodo }, fetchImpl) {
  const base = await su(`/documents/${encodeURIComponent(id)}/flows`, fetchImpl);
  const rate = await elenca(base, {}, fetchImpl);
  for (const f of rate.filter((x) => x.payment_status !== 'PAID')) {
    await chiama(`${base}/${encodeURIComponent(f.id)}`, { method: 'PATCH', corpo: JSON.stringify({ payment_status: 'PAID', payment_date: data, payment_method: metodo }) }, fetchImpl);
  }
  return rate.length > 0;
}

/** Crea la fattura dall'XML FatturaPA e la manda allo SdI. → documento di Sibill */
async function emettiFattura(xml, fetchImpl) {
  const r = await chiama(await su('/documents/invoice', fetchImpl), { method: 'POST', query: { issue: 'true' }, corpo: xml, tipo: 'application/xml' }, fetchImpl);
  const d = Array.isArray(r?.data) ? r.data[0] : r?.data;
  if (!d?.id) throw errore(502, 'Sibill non ha confermato la fattura');
  return d;
}

/** XML di una fattura: Sibill dà un indirizzo firmato e temporaneo, a cui il token NON va mandato. → Buffer */
async function xmlFattura(id, fetchImpl = globalThis.fetch) {
  const r = await chiama(await su(`/documents/${encodeURIComponent(id)}/invoice`, fetchImpl), {}, fetchImpl);
  const url = r?.data?.xml_url;
  if (!url || !/^https:\/\//.test(url)) throw errore(502, 'Sibill non ha (ancora) l\'XML di questa fattura');
  let res;
  try { res = await fetchImpl(url, { signal: AbortSignal.timeout(45000) }); } catch (e) { throw errore(502, `XML non scaricato da ${new URL(url).hostname} (${e?.cause?.code || e.name})`); }
  if (!res.ok) throw errore(502, `XML non scaricato da ${new URL(url).hostname} (errore ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

// ── Conti in banca ──
async function conti(fetchImpl) {
  const scelti = new Set((config().conti || []).map((c) => c.id));
  return (await elenca(await su('/accounts', fetchImpl), {}, fetchImpl)).map((a) => ({
    id: a.id, nome: a.nickname || 'Conto senza nome', valuta: a.currency || 'EUR', saldo: a.current_balance ? Number(a.current_balance.amount) : null, saldo_il: a.balance_date || null,
    revolut: /revolut/i.test(a.nickname || ''), scelto: scelti.has(a.id),
  }));
}

/**
 * Entrate dei conti scelti dal giorno `da`. Stesso formato di lib/revolut.js, più `conto` e `solo_a_mano`.
 * La documentazione di Sibill non dice se le uscite hanno il segno meno: finché su un conto non se ne vede una
 * negativa, non si può essere certi che un importo positivo sia un'entrata, e quel conto si abbina solo a mano.
 */
async function entrate(da, fetchImpl) {
  const c = config();
  const segno = new Set(c.conti_con_segno || []);
  const out = [];
  for (const conto of c.conti || []) {
    const mov = await elenca(await su('/transactions', fetchImpl), { 'filter[account_id__eq]': conto.id, 'filter[status__eq]': 'BOOKED', 'filter[date__gte]': da, sort: 'date' }, fetchImpl);
    if (mov.some((t) => Number(t.amount?.amount) < 0)) segno.add(conto.id);
    for (const t of mov) {
      const importo = Math.round(Number(t.amount?.amount) * 100) / 100;
      if (!(importo > 0) || (t.status && t.status !== 'BOOKED') || (t.account_id && t.account_id !== conto.id)) continue;
      if (!segno.has(conto.id) && ['FEES', 'TAXES', 'WITHDRAWALS', 'CARDS', 'CARD_AUTHORIZATION', 'DIRECT_DEBIT', 'FINANCIAL_EXPENSES'].includes(t.type)) continue;
      out.push({
        esterno_id: String(t.id), data: String(t.booking_date_time || t.date || t.value_date_time || t.created_at).slice(0, 10), importo, valuta: t.amount.currency || 'EUR',
        ordinante: String(t.counterpart_name || '').trim(), causale: String(t.description || t.clean_description || '').trim(), conto: conto.nome,
        solo_a_mano: segno.has(conto.id) ? 0 : 1, giroconto: t.type === 'INTERNAL_TRANSFER',
      });
    }
  }
  aggiorna({ conti_con_segno: [...segno] });
  return out.sort((a, b) => a.data.localeCompare(b.data));
}

/** Uscite dei conti scelti (importo negativo per Sibill, qui positivo): servono a riconoscere i pagamenti ai Rivenditori. */
async function uscite(da, fetchImpl) {
  const out = [];
  for (const conto of config().conti || []) {
    for (const t of await elenca(await su('/transactions', fetchImpl), { 'filter[account_id__eq]': conto.id, 'filter[status__eq]': 'BOOKED', 'filter[date__gte]': da, sort: 'date' }, fetchImpl)) {
      const importo = Math.round(Number(t.amount?.amount) * 100) / 100;
      if (!(importo < 0) || (t.status && t.status !== 'BOOKED') || (t.account_id && t.account_id !== conto.id)) continue;
      out.push({ esterno_id: String(t.id), data: String(t.booking_date_time || t.date || t.value_date_time || t.created_at).slice(0, 10), importo: -importo, valuta: t.amount.currency || 'EUR',
        causale: [t.description, t.clean_description].filter(Boolean).join(' ').trim() });
    }
  }
  return out;
}

module.exports = { BASI, config, pubblica, salvaConfig, aggiorna, chiama, elenca, aziende, azienda, prova, documento, cercaEmessi, emessiDal, ricevuti, eliminaDocumento, cercaAnagrafiche, creaAnagrafica, segnaPagata, emettiFattura, xmlFattura, conti, entrate, uscite };
