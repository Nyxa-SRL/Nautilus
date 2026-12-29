// Stripe in sola lettura: gli incassi con carta li fa Nyxa, Nautilus legge che cosa ne resta e quando arriva in banca.
//   accrediti (payout)        il bonifico cumulativo che Stripe manda in banca, già al netto delle commissioni;
//   movimenti del saldo       incassi, commissioni, rimborsi e contestazioni, ognuno collegato al suo accredito;
//   contestazioni (dispute)   con la data entro cui rispondere.
// Ogni accredito si riconosce poi tra i movimenti della banca (lib/banca.js), così non si scambia per il bonifico di un
// cliente e non si conta due volte: in Cassa gli incassi online sono già quelli del registro di Nyxa.
// Serve una chiave limitata (rk_…) con i soli permessi di lettura su Payouts, Balance transactions, Charges e Disputes.
// Una chiave completa (sk_…) non si accetta: qui non serve e potrebbe muovere denaro.
const db = require('../db');
const { cifra, decifra } = require('./segreti');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const BASE = 'https://api.stripe.com';
const VERSIONE = '2026-11-18.endive'; // la stessa di Nyxa: i campi letti qui non cambiano da soli
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const giorno = (unix) => (unix ? new Date(unix * 1000).toISOString().slice(0, 10) : null);
// Valute senza centesimi: l'importo di Stripe è già quello intero.
const INTERE = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);
const soldi = (n, valuta) => (INTERE.has(valuta) ? Number(n) || 0 : r2((Number(n) || 0) / 100));

const config = () => { const c = db.getSetting('stripe', {}); return { ...c, chiave: c.chiave ? decifra(c.chiave) : '' }; };
const pubblica = () => { const c = db.getSetting('stripe', {}); return { ...c, chiave: undefined, chiave_impostata: !!c.chiave }; };

function salvaConfig(input = {}) {
  const next = { ...db.getSetting('stripe', {}) };
  for (const k of ['attivo', 'sync_automatico_minuti', 'giorni_iniziali']) if (input[k] !== undefined) next[k] = input[k];
  if (input.chiave) {
    const k = String(input.chiave).trim();
    if (/^sk_/.test(k)) throw errore(400, 'Questa è la chiave segreta completa: a Nautilus basta una chiave limitata di sola lettura (rk_…). Creala in Stripe → Sviluppatori → Chiavi API');
    if (!/^rk_(live|test)_/.test(k)) throw errore(400, 'La chiave limitata di Stripe inizia con «rk_live_» (o «rk_test_» per le prove)');
    // Una chiave diversa può essere di un altro ambiente: si riparte da zero, senza mescolare prove e soldi veri.
    if (next.prova !== undefined && next.prova !== k.startsWith('rk_test_')) svuota();
    next.chiave = cifra(k);
    next.prova = k.startsWith('rk_test_');
    delete next.ultima_sincronizzazione;
  }
  if (next.attivo && !next.chiave) throw errore(400, 'Inserisci la chiave di Stripe prima di accendere il collegamento');
  db.setSetting('stripe', next);
  return pubblica();
}
function svuota() {
  db.tx(() => {
    db.run("UPDATE movimenti_banca SET stato = 'da_abbinare', stripe_accredito_id = NULL, motivo = '' WHERE stripe_accredito_id IS NOT NULL");
    for (const t of ['stripe_movimenti', 'stripe_contestazioni', 'stripe_accrediti']) db.run(`DELETE FROM ${t}`);
  });
}

async function chiama(percorso, query = {}, fetchImpl = globalThis.fetch) {
  const c = config();
  if (!c.chiave) throw errore(400, 'Inserisci la chiave di Stripe in Impostazioni → Stripe');
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) { if (Array.isArray(v)) v.forEach((x) => q.append(`${k}[]`, x)); else if (v != null && v !== '') q.append(k, v); }
  let res;
  try {
    res = await fetchImpl(`${BASE}${percorso}${q.size ? `?${q}` : ''}`, {
      headers: { Authorization: `Bearer ${c.chiave}`, 'Stripe-Version': VERSIONE, Accept: 'application/json', 'User-Agent': 'Nautilus' }, redirect: 'error', signal: AbortSignal.timeout(30000),
    });
  } catch (e) { throw errore(502, `Stripe non raggiungibile da questo computer (${e?.cause?.code || e.name || e.message})`); }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    const m = data?.error?.message;
    throw errore(502, res.status === 401 ? 'Chiave di Stripe non valida, scaduta o revocata'
      : res.status === 403 ? `La chiave di Stripe non ha un permesso di lettura che serve${m ? `: ${m}` : ''}`
        : `Stripe: ${m || `errore ${res.status}`}`);
  }
  return data;
}

async function elenca(percorso, query, fetchImpl) {
  const out = [];
  let dopo = null;
  for (let i = 0; i < 200; i++) {
    const r = await chiama(percorso, { ...query, limit: 100, starting_after: dopo }, fetchImpl);
    const righe = r.data || [];
    out.push(...righe);
    if (!r.has_more || !righe.length) return out;
    dopo = righe[righe.length - 1].id;
  }
  throw errore(502, 'Stripe: troppi movimenti da leggere in una volta, riduci i giorni della prima lettura');
}

/** Prova la chiave su tutte e tre le letture che servono. */
async function prova(fetchImpl) {
  const p = await chiama('/v1/payouts', { limit: 1 }, fetchImpl);
  await chiama('/v1/balance_transactions', { limit: 1, expand: ['data.source'] }, fetchImpl);
  await chiama('/v1/disputes', { limit: 1 }, fetchImpl);
  return { ok: true, prova: !!db.getSetting('stripe', {}).prova, ultimo_accredito: p.data?.[0] ? giorno(p.data[0].arrival_date) : null };
}

const CATEGORIE = { charge: 'incasso', payment: 'incasso', refund: 'rimborso', payment_refund: 'rimborso', payment_failure_refund: 'rimborso', refund_failure: 'rimborso', payment_reversal: 'rimborso', stripe_fee: 'commissione', stripe_fx_fee: 'commissione', tax_fee: 'commissione', payout: 'accredito', payout_failure: 'accredito', payout_cancel: 'accredito' };
const categoria = (t) => (/^dispute/.test(t.reporting_category || '') || (t.type === 'adjustment' && t.source?.object === 'dispute') ? 'contestazione' : CATEGORIE[t.type] || 'altro');
const idDi = (x) => (x && typeof x === 'object' ? x.id : x) || null;

/** Pagamento di Nyxa corrispondente: Nyxa scrive il suo riferimento nei metadati del pagamento. */
function pagamentoNyxa(riferimento, pagamentoStripe) {
  const p = riferimento && db.get('SELECT id FROM pagamenti_online WHERE riferimento = ?', riferimento);
  if (p) return p.id;
  // Rimborsi e contestazioni si agganciano all'incasso da cui nascono.
  const inc = pagamentoStripe && db.get("SELECT pagamento_id FROM stripe_movimenti WHERE pagamento_stripe = ? AND categoria = 'incasso' AND pagamento_id IS NOT NULL", pagamentoStripe);
  return inc?.pagamento_id || null;
}

function salvaMovimento(t, accreditoId) {
  const v = t.currency;
  const s = t.source && typeof t.source === 'object' ? t.source : {};
  const cat = categoria(t);
  const rif = cat === 'incasso' ? String(s.metadata?.reference || '') : '';
  const pi = idDi(s.payment_intent);
  const dati = {
    categoria: cat, tipo: t.type, importo: soldi(t.amount, v), commissione: soldi(t.fee, v), netto: soldi(t.net, v), valuta: v.toUpperCase(),
    data: new Date(t.created * 1000).toISOString(), disponibile_il: giorno(t.available_on), descrizione: t.description || s.description || '',
    riferimento: rif, pagamento_stripe: pi, pagamento_id: pagamentoNyxa(rif, pi), accredito_id: accreditoId || undefined,
  };
  const es = db.get('SELECT id, pagamento_id FROM stripe_movimenti WHERE esterno_id = ?', t.id);
  if (es) db.update('stripe_movimenti', es.id, { ...dati, pagamento_id: dati.pagamento_id || es.pagamento_id });
  else db.insert('stripe_movimenti', { ...dati, esterno_id: t.id });
  return !es;
}

/** Composizione di un accredito dai suoi movimenti: incassato − commissioni − rimborsi − contestazioni ± altro = importo. */
function ricalcola(id) {
  const a = db.get('SELECT * FROM stripe_accrediti WHERE id = ?', id);
  const t = { incassato: 0, commissioni: 0, rimborsi: 0, contestazioni: 0 };
  for (const m of db.all("SELECT * FROM stripe_movimenti WHERE accredito_id = ? AND categoria <> 'accredito'", id)) {
    t.commissioni += m.commissione;
    if (m.categoria === 'incasso') t.incassato += m.importo;
    else if (m.categoria === 'rimborso') t.rimborsi -= m.importo;
    else if (m.categoria === 'contestazione') t.contestazioni -= m.importo;
    else if (m.categoria === 'commissione') t.commissioni -= m.importo;
  }
  for (const k of Object.keys(t)) t[k] = r2(t[k]);
  db.update('stripe_accrediti', id, { ...t, altro: r2(a.importo - (t.incassato - t.commissioni - t.rimborsi - t.contestazioni)) });
}

const giri = db.perAzienda(() => ({ inCorso: null }));
function sincronizza(fetchImpl) {
  const g = giri();
  if (!g.inCorso) g.inCorso = esegui(fetchImpl).finally(() => { g.inCorso = null; });
  return g.inCorso;
}
async function esegui(fetchImpl) {
  const c = config();
  if (!c.attivo) throw errore(400, 'Il collegamento con Stripe è spento: accendilo in Impostazioni → Stripe');
  const inizio = new Date().toISOString();
  const iniziali = Date.now() - (Number(c.giorni_iniziali) || 90) * 864e5;
  // I movimenti non cambiano: bastano quelli nuovi (con due giorni di margine). Gli accrediti possono fallire anche
  // giorni dopo e le contestazioni cambiano stato per mesi: quelli si rileggono.
  const daMov = c.ultima_sincronizzazione ? Date.parse(c.ultima_sincronizzazione) - 2 * 864e5 : iniziali;
  const daPayout = c.ultima_sincronizzazione ? Math.max(iniziali, Date.now() - 30 * 864e5) : iniziali;
  const sec = (ms) => Math.floor(ms / 1000);
  const esito = { movimenti: 0, accrediti: 0, contestazioni: 0, abbinati: 0 };

  const movimenti = await elenca('/v1/balance_transactions', { 'created[gte]': sec(daMov), expand: ['data.source'] }, fetchImpl);
  const accrediti = await elenca('/v1/payouts', { 'created[gte]': sec(daPayout) }, fetchImpl);
  const contestazioni = await elenca('/v1/disputes', { 'created[gte]': sec(Math.min(iniziali, Date.now() - 180 * 864e5)) }, fetchImpl);
  db.tx(() => {
    // Prima gli incassi: rimborsi e contestazioni si collegano a loro.
    for (const t of [...movimenti].sort((a, b) => a.created - b.created)) if (salvaMovimento(t)) esito.movimenti++;
    for (const p of accrediti) {
      const dati = { data: giorno(p.arrival_date), creato: new Date(p.created * 1000).toISOString(), importo: soldi(p.amount, p.currency), valuta: p.currency.toUpperCase(), stato: p.status, automatico: p.automatic === false ? 0 : 1, errore: p.failure_message || p.failure_code || '', aggiornato_il: inizio };
      const es = db.get('SELECT * FROM stripe_accrediti WHERE esterno_id = ?', p.id);
      if (es) db.update('stripe_accrediti', es.id, dati); else { db.insert('stripe_accrediti', { ...dati, esterno_id: p.id }); esito.accrediti++; }
      if (['failed', 'canceled'].includes(p.status) && es && es.stato !== p.status) db.log('stripe', `Accredito di ${dati.importo.toFixed(2)} ${dati.valuta} non riuscito${dati.errore ? `: ${dati.errore}` : ''}`, 'avviso');
    }
    for (const d of contestazioni) {
      const pi = idDi(d.payment_intent);
      const dati = { data: giorno(d.created), importo: soldi(d.amount, d.currency), valuta: d.currency.toUpperCase(), motivo: d.reason || '', stato: d.status, rispondere_entro: giorno(d.evidence_details?.due_by), pagamento_stripe: pi, pagamento_id: pagamentoNyxa('', pi) };
      const es = db.get('SELECT id FROM stripe_contestazioni WHERE esterno_id = ?', d.id);
      if (es) db.update('stripe_contestazioni', es.id, dati);
      else { db.insert('stripe_contestazioni', { ...dati, esterno_id: d.id }); esito.contestazioni++; db.log('stripe', `Nuova contestazione di ${dati.importo.toFixed(2)} ${dati.valuta}: rispondi da Stripe${dati.rispondere_entro ? ` entro il ${dati.rispondere_entro}` : ''}`, 'avviso'); }
    }
  });
  // Che cosa c'è dentro ogni accredito (Stripe lo dice solo per quelli automatici).
  for (const p of accrediti) {
    const a = db.get('SELECT * FROM stripe_accrediti WHERE esterno_id = ?', p.id);
    if (!a.automatico || a.dettaglio_completo || ['failed', 'canceled'].includes(p.status)) continue;
    const dentro = await elenca('/v1/balance_transactions', { payout: p.id, expand: ['data.source'] }, fetchImpl);
    db.tx(() => {
      for (const t of dentro.sort((x, y) => x.created - y.created)) salvaMovimento(t, a.id);
      ricalcola(a.id);
      if (p.reconciliation_status === 'completed') db.update('stripe_accrediti', a.id, { dettaglio_completo: 1 });
    });
  }
  // Pagamenti che Nyxa ha comunicato dopo Stripe: si riprova il collegamento.
  db.run(`UPDATE stripe_movimenti SET pagamento_id = (SELECT id FROM pagamenti_online p WHERE p.riferimento = stripe_movimenti.riferimento) WHERE pagamento_id IS NULL AND riferimento <> ''`);
  esito.abbinati = require('./banca').abbinaAccrediti();
  db.setSetting('stripe', { ...db.getSetting('stripe', {}), ultima_sincronizzazione: inizio });
  return esito;
}

const APERTE = ['needs_response', 'warning_needs_response', 'appeal_needs_response', 'under_review', 'warning_under_review', 'appeal_under_review'];

function riepilogo({ dal, al } = {}) {
  const oggi = new Date().toISOString().slice(0, 10);
  const p = { dal: dal || `${oggi.slice(0, 7)}-01`, al: `${al || '9999-12-31'}T99` };
  const cat = Object.fromEntries(db.all("SELECT categoria, COUNT(*) AS n, SUM(importo) AS importo, SUM(commissione) AS commissione FROM stripe_movimenti WHERE valuta = 'EUR' AND data BETWEEN @dal AND @al GROUP BY categoria", [p]).map((r) => [r.categoria, r]));
  const commissioni = r2(Object.entries(cat).filter(([k]) => k !== 'accredito').reduce((t, [, r]) => t + r.commissione, 0) - (cat.commissione?.importo || 0));
  const incassato = r2(cat.incasso?.importo);
  return {
    configurato: pubblica(), dal: p.dal, al: al || null,
    kpi: {
      incassato, incassi: cat.incasso?.n || 0, commissioni, commissioni_perc: incassato ? r2((commissioni / incassato) * 100) : 0,
      rimborsi: r2(-(cat.rimborso?.importo || 0)), rimborsi_n: cat.rimborso?.n || 0,
      // Ancora da Stripe: accrediti partiti ma non arrivati + saldo non ancora messo in un accredito.
      in_arrivo: r2(db.get("SELECT COALESCE(SUM(importo),0) AS t FROM stripe_accrediti WHERE valuta = 'EUR' AND stato IN ('pending','in_transit')").t),
      non_trovati: db.get("SELECT COUNT(*) AS n FROM stripe_accrediti a WHERE a.stato = 'paid' AND a.importo > 0 AND a.data < date('now','-5 days') AND NOT EXISTS (SELECT 1 FROM movimenti_banca m WHERE m.stripe_accredito_id = a.id)").n,
      contestazioni_aperte: db.get(`SELECT COUNT(*) AS n FROM stripe_contestazioni WHERE stato IN (${APERTE.map(() => '?').join(',')})`, APERTE).n,
    },
    accrediti: db.all(`SELECT a.*, m.id AS movimento_id, m.data AS movimento_data, m.fonte AS movimento_fonte, m.conto AS movimento_conto
      FROM stripe_accrediti a LEFT JOIN movimenti_banca m ON m.stripe_accredito_id = a.id ORDER BY a.data DESC, a.id DESC LIMIT 300`),
    contestazioni: db.all(`SELECT s.*, x.descrizione, ${NOME} AS cliente_nome, x.cliente_id FROM stripe_contestazioni s LEFT JOIN pagamenti_online x ON x.id = s.pagamento_id LEFT JOIN clienti c ON c.id = x.cliente_id ORDER BY s.data DESC LIMIT 200`)
      .map((d) => ({ ...d, aperta: APERTE.includes(d.stato) })),
  };
}
const NOME = "CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END";

/** Movimenti di un accredito, o del periodo. */
function movimenti({ accredito_id, dal, al, categoria: cat } = {}) {
  const p = { a: accredito_id ? Number(accredito_id) : null, dal: dal || '0000-01-01', al: `${al || '9999-12-31'}T99`, cat: cat || null };
  return db.all(`SELECT s.*, ${NOME} AS cliente_nome, x.cliente_id, x.descrizione AS pagamento_descrizione, d.numero AS documento_numero, d.id AS documento_id
    FROM stripe_movimenti s LEFT JOIN pagamenti_online x ON x.id = s.pagamento_id LEFT JOIN clienti c ON c.id = x.cliente_id LEFT JOIN documenti d ON d.id = x.documento_id
    WHERE s.categoria <> 'accredito' AND (@a IS NULL OR s.accredito_id = @a) AND s.data BETWEEN @dal AND @al AND (@cat IS NULL OR s.categoria = @cat) ORDER BY s.data DESC LIMIT 5000`, [p]);
}

module.exports = { config, pubblica, salvaConfig, chiama, prova, sincronizza, riepilogo, movimenti, categoria, ricalcola };
