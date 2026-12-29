// Connettore Nyxa: legge dall'API di NYXA Admin le aziende clienti e le loro fatture, e le porta in Nautilus.
// - Aziende → clienti (riconosciute da nyxa_id, poi P.IVA/CF): si completano solo i campi vuoti.
// - Fatture Nyxa → fatture in bozza in Nautilus (una riga con descrizione e importo), da controllare ed emettere:
//   da lì vanno allo SdI con Sibill; se il lavoro automatico è acceso, quelle complete si emettono e partono da sole (lib/sdi.js). Ogni fattura Nyxa si importa una volta sola (nyxa_ref).
// - Facoltativo: quando in Nautilus una fattura importata risulta incassata, la si segna pagata anche in Nyxa.
// - Privati abbonati → clienti privati con il loro abbonamento (Variante, prezzo, rinnovo, pagamento in sospeso).
// - Registro dei pagamenti (incassi con Stripe) → pagamenti online; una fattura pagata online risulta incassata anche qui.
// - Messaggi dell'assistenza → ticket (lib/assistenza.js); le risposte ai ticket di Nyxa partono da Nyxa.
// - Solleciti e mailing list passano dall'API di Nyxa (lib/solleciti.js, rotte /mailing).
// Autenticazione: token di accesso di lunga durata di NYXA Admin (nyxa_lla_…) con i permessi companies.view,
// billing.view (billing.manage per «segna pagate» e i solleciti), support.manage e campaigns.manage. Il token si salva cifrato.
const db = require('../db');
const { cifra, decifra } = require('./segreti');
const documenti = require('./documenti');
const clienti = require('./clienti');
const { r2 } = require('./importi');
const { scomponiIndirizzo } = require('./validazione');

const errore = (status, msg) => Object.assign(new Error(msg), { status });

function config() {
  const c = db.getSetting('nyxa', {});
  return { ...c, token: c.token ? decifra(c.token) : '' };
}
function salvaConfig(input) {
  const att = db.getSetting('nyxa', {});
  const next = { ...att };
  for (const k of ['attivo', 'url', 'importa_aziende', 'importa_fatture', 'segna_pagate', 'manda_fatture', 'aliquota_perc', 'importi_iva_inclusa', 'sync_automatico_minuti', 'importa_privati', 'importa_pagamenti', 'importa_ticket', 'incassa_da_nyxa', 'rimanda_dati_fiscali', 'importa_contratti', 'riduci_dati_dopo_giorni']) if (input[k] !== undefined) next[k] = input[k];
  if (next.url) next.url = normalizzaUrl(next.url);
  if (input.token) {
    if (!/^nyxa_lla_/.test(input.token)) throw errore(400, 'Il token di Nyxa inizia con «nyxa_lla_»: crealo in NYXA Admin → Profilo → Token di accesso');
    next.token = cifra(input.token.trim());
  }
  if (next.attivo && next.sync_automatico_minuti === undefined) next.sync_automatico_minuti = 15;
  db.setSetting('nyxa', next);
  return pubblica();
}
const pubblica = () => { const c = db.getSetting('nyxa', {}); return { ...c, token: undefined, token_impostato: !!c.token }; };

/**
 * Indirizzo di Nyxa ridotto all'origine: si accetta anche «www.nyxa.it», «https://www.nyxa.it/admin» o il link della pagina di login.
 * Fuori dalla rete locale solo https: il token viaggia in ogni richiesta.
 */
function normalizzaUrl(v) {
  let t = String(v || '').trim();
  if (!t) return '';
  if (!/^[a-z]+:\/\//i.test(t)) t = `https://${t}`;
  let u;
  try { u = new URL(t); } catch { throw errore(400, 'Indirizzo di Nyxa non valido: scrivi per esempio https://www.nyxa.it'); }
  const locale = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && locale)) throw errore(400, 'L\'indirizzo di Nyxa deve iniziare con https://');
  return u.origin;
}

// Stesso sito a meno del «www.»: l'unico reindirizzamento che si segue portandosi dietro il token.
const stessoSito = (a, b) => a.protocol === b.protocol && a.hostname.replace(/^www\./, '') === b.hostname.replace(/^www\./, '');

async function chiama(percorso, { method = 'GET', body } = {}, fetchImpl = globalThis.fetch) {
  const c = config();
  if (!c.url || !c.token) throw errore(400, 'Configura indirizzo e token di Nyxa in Impostazioni → Connettore Nyxa');
  let base = c.url;
  const multipart = typeof FormData !== 'undefined' && body instanceof FormData;
  let res;
  for (let giro = 0; ; giro++) {
    try {
      res = await fetchImpl(`${base}/api/admin${percorso}`, {
        method, redirect: 'manual',
        headers: { Authorization: `Bearer ${c.token}`, ...(multipart ? {} : { 'Content-Type': 'application/json' }), Accept: 'application/json', 'User-Agent': 'Nautilus' },
        body: multipart ? body : body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(multipart ? 120000 : 30000),
      });
    } catch (e) {
      const causa = e?.cause?.code || e?.name || '';
      const msg = causa === 'TimeoutError' ? 'Nyxa non ha risposto in tempo'
        : /ENOTFOUND|EAI_AGAIN/.test(causa) ? `Non trovo ${new URL(base).hostname}: questo computer non risolve il nome (DNS o connessione internet)`
          : /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(causa) ? 'Il certificato HTTPS di Nyxa non risulta valido da questo computer (data e ora del NAS corrette?)'
            : `Nyxa non raggiungibile da questo computer (${causa || e.message}): controlla connessione e firewall`;
      throw errore(502, msg);
    }
    // www.nyxa.it ↔ nyxa.it: si segue una volta e si ricorda l'indirizzo giusto. Altri reindirizzamenti no: il token resta a casa.
    if (res.status >= 300 && res.status < 400) {
      const dove = res.headers.get('location');
      const da = new URL(base);
      let a = null; try { a = dove ? new URL(dove, base) : null; } catch { a = null; }
      if (giro === 0 && a && stessoSito(da, a) && a.origin !== da.origin) {
        base = a.origin;
        db.setSetting('nyxa', { ...db.getSetting('nyxa', {}), url: base });
        continue;
      }
      throw errore(502, `Nyxa rimanda a ${a ? a.origin : 'un altro indirizzo'}: scrivi quello in Impostazioni → Connettore Nyxa`);
    }
    break;
  }
  const json = (res.headers.get('content-type') || '').includes('json');
  const data = json ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    const msg = res.status === 401 ? 'Token di Nyxa non valido, scaduto o revocato: creane uno nuovo in NYXA Admin → Profilo → Token di accesso'
      : res.status === 403 && data.code === '2fa_enrollment_required' ? 'Il profilo Nyxa del token deve attivare la verifica in due passaggi: entra in NYXA Admin con quel profilo e registra l\'authenticator'
      : res.status === 403 && data.permission ? `Il token di Nyxa non ha il permesso ${data.permission}: aggiungilo al token (e al ruolo del suo profilo) in NYXA Admin`
        : res.status === 403 ? (data.error || 'Operazione non consentita da Nyxa')
        : res.status === 404 && !json ? 'A questo indirizzo non risponde il pannello di Nyxa (o la versione di Nyxa non ha ancora le API del gestionale)'
          : data.error || `Errore ${res.status}`;
    // Gli errori di merito (400, 404, 409, 429: «già inviato», «già pagata»…) arrivano all'utente così come sono.
    const status = [400, 404, 409, 429].includes(res.status) && json ? res.status : 502;
    throw errore(status, status === 502 ? `Nyxa: ${msg}` : msg);
  }
  if (!json) throw errore(502, 'Nyxa: risposta inattesa (non è il pannello di Nyxa?)');
  return data;
}

/** Prova la connessione: chi è il profilo del token. */
async function prova(fetchImpl) {
  const me = await chiama('/me', {}, fetchImpl);
  return { ok: true, profilo: me.name || me.email || 'profilo Nyxa', permessi: me.permissions || [] };
}

// Dati di fatturazione dell'azienda Nyxa: quelli del contratto partner se ci sono, altrimenti i campi generali.
function clienteDaAzienda(a) {
  const b = a.partnerFlow?.contract?.billing || a.billing || {};
  return {
    nyxa_id: String(a.id), tipo: 'azienda',
    ragione_sociale: b.legalName || a.legalName || a.name || '',
    partita_iva: b.vat || a.vatNumber || a.vat || '', codice_fiscale: b.fiscalCode || a.fiscalCode || '',
    nazione: a.country || '', codice_destinatario: b.sdi || a.sdi || '', pec: b.pec || a.pec || '',
    ...scomponiIndirizzo(b.billingAddress || b.seat || a.address || ''),
    email: a.contactEmail || '', telefono: a.contactPhone || '', fonte: 'Nyxa', tag: a.kind === 'school' ? 'nyxa,scuola' : 'nyxa',
  };
}

// Privato di Nyxa → cliente privato. «Nome e cognome» è un campo unico in Nyxa: l'ultima parola è il cognome.
const ID_PRIVATO = (id) => `u:${id}`;
// Fattura chiesta con partita IVA: niente codice fiscale (lo SdI scarta la coppia che non corrisponde); con la ragione sociale la scheda è un'azienda.
function clienteDaPrivato(u) {
  const parti = String(u.name || '').trim().split(/\s+/).filter(Boolean);
  const cognome = parti.length > 1 ? parti.pop() : '';
  const f = u.invoice;
  return {
    nyxa_id: ID_PRIVATO(u.id), tipo: f?.vat && f.legalName ? 'azienda' : 'privato', nome: parti.join(' '), cognome, codice_fiscale: f?.vat ? '' : u.fiscalCode || '',
    ...(f?.vat ? { partita_iva: f.vat, ragione_sociale: f.legalName || '', codice_destinatario: f.sdi || '', pec: f.pec || '' } : {}),
    ...(f ? scomponiIndirizzo(f.billingAddress || '') : {}),
    email: u.email || '', cellulare: u.phone || '', fonte: 'Nyxa', tag: 'nyxa,privato',
    stato: u.status === 'pending_payment' ? 'prospect' : ['cancelled', 'left', 'suspended'].includes(u.status) ? 'inattivo' : 'cliente',
  };
}

function salvaAbbonamento(u, clienteId) {
  const st = u.paymentState || {};
  const dati = {
    cliente_id: clienteId, piano: u.plan || '', periodo: u.billingPeriod || 'monthly', stato: u.status || '', pagante: u.payer ? 1 : 0,
    prezzo: Number(u.price) || 0, rinnovo_auto: u.autoRenew === false ? 0 : 1, pagato_fino: u.paidUntil || null,
    prossimo_rinnovo: u.nextRenewal?.date || null, prossimo_importo: Number(u.nextRenewal?.amount) || 0,
    in_ritardo_dal: st.dueAt || null, prossimo_tentativo: st.nextAttemptAt || null, chiusura_il: st.deleteAt || null, tentativi_falliti: st.failures || 0,
    iniziato_il: u.subscriptionStartedAt || u.createdAt || null, disdetto_il: u.cancelledAt || null, tipo_prezzo: u.pricingKind || '',
    ultimo_sollecito_il: u.lastReminderAt || null, aggiornato_il: new Date().toISOString(),
  };
  const es = db.get('SELECT id FROM abbonamenti WHERE nyxa_id = ?', String(u.id));
  if (es) db.update('abbonamenti', es.id, dati); else db.insert('abbonamenti', { ...dati, nyxa_id: String(u.id) });
}

const TIPI_PAGAMENTO = { subscription: 'Abbonamento', 'subscription-renewal': 'Rinnovo', renewal: 'Rinnovo', 'subscription-overdue': 'Rinnovo in ritardo', 'plan-upgrade': 'Cambio di Variante', invoice: 'Fattura' };

/**
 * Segna incassate le scadenze aperte di un documento (pagamento arrivato da Nyxa). → true se ha cambiato qualcosa.
 * Con `importo` si chiude solo quello che è stato pagato davvero: il resto della rata rimane da incassare.
 */
function incassaDocumento(docId, quando, nota, importo = null) {
  const aperte = db.all('SELECT * FROM scadenze WHERE documento_id = ? AND pagato_il IS NULL ORDER BY data, id', docId);
  if (!aperte.length || (importo != null && !(importo > 0))) return false;
  const giorno = String(quando || new Date().toISOString()).slice(0, 10);
  let resto = importo == null ? Infinity : r2(importo);
  for (const s of aperte) {
    if (resto < 0.01) break;
    if (resto > s.importo - 0.01) db.update('scadenze', s.id, { pagato_il: giorno, note: nota });
    else {
      db.update('scadenze', s.id, { importo: r2(s.importo - resto) });
      db.insert('scadenze', { direzione: 'entrata', documento_id: docId, data: s.data, importo: resto, modalita: s.modalita, pagato_il: giorno, note: `${nota} — acconto` });
      nota = `${nota}, in parte (${resto.toFixed(2)} €)`;
    }
    resto = r2(resto - s.importo);
  }
  const d = db.get('SELECT cliente_id, numero, sezionale FROM documenti WHERE id = ?', docId);
  if (d?.cliente_id) db.insert('attivita', { cliente_id: d.cliente_id, tipo: 'sistema', testo: `Fattura n. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''} incassata: ${nota}` });
  return true;
}
const docDaFatturaNyxa = (companyId, invoiceId) => db.get("SELECT id FROM documenti WHERE nyxa_ref = ? AND stato = 'emesso'", JSON.stringify({ companyId: String(companyId), invoiceId: String(invoiceId) }));

/**
 * Appena emessa una fattura arrivata da Nyxa: se il cliente l'aveva già pagata online (pagamento già nel registro),
 * la fattura nasce incassata, senza aspettare la prossima sincronizzazione.
 */
function dopoEmissione(docId) {
  // Fattura fatta da un pagamento online (privati): è già incassata.
  const gia = db.get("SELECT p.* FROM pagamenti_online p JOIN documenti d ON d.id = p.documento_id WHERE d.id = ? AND d.stato = 'emesso' AND d.nyxa_ref IS NULL AND p.stato = 'paid'", docId);
  if (gia) return incassaDocumento(docId, gia.pagato_il, `pagata online su Nyxa (${gia.riferimento || gia.fornitore || 'Stripe'})`);
  const d = db.get("SELECT id, nyxa_ref, cliente_id FROM documenti WHERE id = ? AND stato = 'emesso' AND nyxa_ref IS NOT NULL AND nyxa_ref <> ''", docId);
  if (!d || config().incassa_da_nyxa === false) return false;
  let ref; try { ref = JSON.parse(d.nyxa_ref); } catch { return false; }
  if (!ref?.invoiceId) return false;
  const p = db.get("SELECT * FROM pagamenti_online WHERE nyxa_fattura_id = ? AND stato = 'paid' AND soggetto = 'company' ORDER BY pagato_il DESC LIMIT 1", String(ref.invoiceId));
  if (!p) return false;
  db.update('pagamenti_online', p.id, { documento_id: d.id });
  return incassaDocumento(d.id, p.pagato_il, `pagata online su Nyxa (${p.riferimento || p.fornitore || 'Stripe'})`, p.importo);
}

async function sincronizzaPrivati(c, esito, fetchImpl) {
  const elenco = (await chiama('/billing/subscribers', {}, fetchImpl)).subscribers || [];
  esito.privati.letti = elenco.length;
  db.tx(() => {
    for (const u of elenco) {
      // Solo chi paga o deve pagare: gli account gratuiti (inviti, MicroFlash) non sono clienti da fatturare.
      if (!u.payer && !['pending_payment', 'past_due'].includes(u.status)) continue;
      const r = clienti.unisciDaFonteEsterna(clienteDaPrivato(u), 'nyxa');
      if (r === 'nuovo') esito.privati.nuovi++; else if (r === 'aggiornato') esito.privati.aggiornati++;
      const cli = db.get('SELECT id FROM clienti WHERE nyxa_id = ?', ID_PRIVATO(u.id)) || (u.fiscalCode && db.get('SELECT id FROM clienti WHERE codice_fiscale = ?', u.fiscalCode));
      if (!cli) continue;
      if (!db.get('SELECT nyxa_id FROM clienti WHERE id = ?', cli.id).nyxa_id) db.update('clienti', cli.id, { nyxa_id: ID_PRIVATO(u.id) });
      salvaAbbonamento(u, cli.id);
      esito.privati.abbonamenti++;
    }
    // Account che Nyxa non elenca più = cancellati su Nyxa (chiusura, recesso, mancato pagamento B.7).
    // Prudenza: con un elenco vuoto (Nyxa senza privati o errore a monte) non si tocca nulla.
    if (elenco.length) {
      const presenti = new Set(elenco.map((u) => ID_PRIVATO(u.id)));
      const adesso = new Date().toISOString();
      for (const cl of db.all("SELECT id, nyxa_id, nyxa_assente_dal FROM clienti WHERE nyxa_id LIKE 'u:%'")) {
        if (presenti.has(cl.nyxa_id)) { if (cl.nyxa_assente_dal) db.update('clienti', cl.id, { nyxa_assente_dal: null }); continue; }
        if (cl.nyxa_assente_dal) continue;
        db.update('clienti', cl.id, { nyxa_assente_dal: adesso, stato: 'inattivo' });
        db.run("UPDATE abbonamenti SET stato = 'cancelled', rinnovo_auto = 0, aggiornato_il = ? WHERE cliente_id = ? AND tipo = 'privato' AND stato <> 'cancelled'", [adesso, cl.id]);
        db.insert('attivita', { cliente_id: cl.id, tipo: 'sistema', testo: 'Account cancellato su Nyxa: abbonamento chiuso' });
        esito.privati.cancellati = (esito.privati.cancellati || 0) + 1;
      }
      esito.privati.dati_ridotti = riduciDatiCancellati(c);
    }
  });
}

/**
 * Riduzione dei dati dei privati cancellati su Nyxa (informativa privacy: dopo la chiusura si cancella ciò che non serve
 * per legge). Dopo `riduci_dati_dopo_giorni` (30 di default, 0 = mai) restano solo nome, codice fiscale e indirizzo,
 * che servono per i documenti fiscali (conservati 10 anni); spariscono contatti, note, referenti e attività scritte a mano.
 */
function riduciDatiCancellati(c, ora = Date.now()) {
  const giorni = c.riduci_dati_dopo_giorni === undefined ? 30 : Number(c.riduci_dati_dopo_giorni);
  if (!(giorni > 0)) return 0;
  const limite = new Date(ora - giorni * 864e5).toISOString();
  let n = 0;
  for (const cl of db.all("SELECT id FROM clienti WHERE nyxa_id LIKE 'u:%' AND nyxa_assente_dal IS NOT NULL AND nyxa_assente_dal <= ? AND dati_ridotti_il IS NULL", limite)) {
    db.update('clienti', cl.id, { email: '', telefono: '', cellulare: '', pec: '', note: '', tag: '', prossima_azione: '', prossima_azione_il: null, marketing_consenso: 0, dati_ridotti_il: new Date(ora).toISOString() });
    db.run('DELETE FROM referenti WHERE cliente_id = ?', [cl.id]);
    db.run("DELETE FROM attivita WHERE cliente_id = ? AND tipo <> 'sistema'", [cl.id]);
    db.insert('attivita', { cliente_id: cl.id, tipo: 'sistema', testo: `Dati ridotti ${giorni} giorni dopo la cancellazione su Nyxa: restano solo i dati che servono per i documenti fiscali` });
    n++;
  }
  if (n) db.log('privacy', `${n} clienti privati cancellati su Nyxa: dati ridotti a quelli fiscali`);
  return n;
}

// Contratti delle aziende (Termini C.5-C.7) → abbonamenti di tipo «azienda»: ricavo ricorrente, cassa, termini di disdetta.
// I partner pagano un canone mensile a consuntivo (D.4): restano fuori, arrivano le loro fatture.
const STATO_CONTRATTO = { active: 'active', pending_payment: 'pending_payment', suspended: 'past_due', ended: 'cancelled' };
async function sincronizzaContratti(c, esito, fetchImpl) {
  let risposta;
  try { risposta = await chiama('/billing/contracts', {}, fetchImpl); }
  catch (e) {
    // Nyxa non ancora aggiornata (manca la rotta): si salta in silenzio, il resto della sincronizzazione va avanti.
    if (/non ha ancora le API/.test(e.message)) { esito.contratti = { letti: 0, aggiornati: 0, non_disponibile: true }; return; }
    throw e;
  }
  const elenco = (risposta.contracts || []).filter((k) => k.type === 'business' && k.endAt);
  esito.contratti = { letti: elenco.length, aggiornati: 0 };
  const visti = new Set();
  db.tx(() => {
    for (const k of elenco) {
      const cli = db.get('SELECT id FROM clienti WHERE nyxa_id = ?', String(k.companyId));
      if (!cli) continue;
      const nyxaId = `c:${k.companyId}`;
      visti.add(nyxaId);
      const prec = db.get('SELECT * FROM abbonamenti WHERE nyxa_id = ?', nyxaId);
      const anni = Number(k.years) || 1;
      const dati = {
        cliente_id: cli.id, tipo: 'azienda', piano: 'business', periodo: anni === 1 ? 'annual' : `${anni}y`, anni, metodo: k.method || '',
        stato: STATO_CONTRATTO[k.status] || k.status || 'active', pagante: 1, prezzo: Number(k.amount) || 0,
        rinnovo_auto: k.cancelRequested ? 0 : 1, pagato_fino: k.endAt, prossimo_rinnovo: k.endAt, prossimo_importo: Number(k.amount) || 0,
        termine_disdetta: k.cancelDeadline || null, in_ritardo_dal: k.dunning?.dueAt || null, chiusura_il: k.cancelEffectiveAt || k.eraseAt || null,
        iniziato_il: k.startAt, disdetto_il: k.cancelRequested ? (prec?.disdetto_il || new Date().toISOString()) : null,
        tipo_prezzo: k.size ? `fino a ${k.size} persone` : '', aggiornato_il: new Date().toISOString(),
      };
      if (prec) db.update('abbonamenti', prec.id, dati); else db.insert('abbonamenti', { ...dati, nyxa_id: nyxaId });
      esito.contratti.aggiornati++;
    }
    // Un contratto che Nyxa non elenca più (azienda cancellata) si chiude qui, senza toccare lo storico.
    for (const a of db.all("SELECT id, nyxa_id FROM abbonamenti WHERE tipo = 'azienda' AND stato <> 'cancelled'")) {
      if (!visti.has(a.nyxa_id)) db.update('abbonamenti', a.id, { stato: 'cancelled', rinnovo_auto: 0, aggiornato_il: new Date().toISOString() });
    }
  });
}

async function sincronizzaPagamenti(c, esito, fetchImpl) {
  // Si riparte da due giorni prima dell'ultima lettura: i pagamenti in attesa cambiano stato dopo.
  const since = c.ultimo_ledger ? new Date(new Date(c.ultimo_ledger).getTime() - 2 * 86400e3).toISOString() : null;
  const inizio = new Date().toISOString();
  const elenco = (await chiama(`/billing/ledger${since ? `?since=${encodeURIComponent(since)}` : ''}`, {}, fetchImpl)).payments || [];
  db.tx(() => {
    for (const p of elenco) {
      const sog = p.subject || {};
      const nyxaCli = sog.type === 'private' ? ID_PRIVATO(sog.id) : sog.type === 'company' ? String(sog.id) : null;
      const cli = nyxaCli ? db.get('SELECT id FROM clienti WHERE nyxa_id = ?', nyxaCli) : null;
      const dati = {
        cliente_id: cli?.id || null, soggetto: sog.type || '', tipo: p.kind || '', descrizione: TIPI_PAGAMENTO[p.kind] || p.kind || 'Pagamento',
        importo: Number(p.amount) || 0, stato: p.status || 'pending', fornitore: p.provider || '', riferimento: p.reference || '',
        creato_il: p.createdAt || null, pagato_il: p.paidAt || null, nyxa_fattura_id: p.invoiceId || null, aggiornato_il: new Date().toISOString(),
      };
      const es = db.get('SELECT id, stato, documento_id FROM pagamenti_online WHERE nyxa_id = ?', String(p.id));
      // Privati: una fattura per ogni pagamento. Si segna finché non è incassato, poi non si tocca più (una bozza eliminata a mano non torna).
      if (sog.type === 'private' && es?.stato !== 'paid') dati.fattura_richiesta = 1;
      if (p.tax) { dati.iva_aliquota = Number(p.tax.rate) || 0; dati.iva_paese = p.tax.country || ''; }
      dati.rimborsato = Number(p.refundedAmount) || 0;
      dati.rimborso_fermo = Number(p.refundPending) || 0;
      if (es) db.update('pagamenti_online', es.id, dati); else { db.insert('pagamenti_online', { ...dati, nyxa_id: String(p.id) }); esito.pagamenti.nuovi++; }
      // Fattura di un'azienda pagata online: incassata anche in Nautilus.
      if (c.incassa_da_nyxa !== false && p.status === 'paid' && p.invoiceId && sog.type === 'company') {
        const d = docDaFatturaNyxa(sog.id, p.invoiceId);
        if (d && !(es?.stato === 'paid' && es.documento_id === d.id)) { // già contato: le letture si accavallano di due giorni
          db.run('UPDATE pagamenti_online SET documento_id = ? WHERE nyxa_id = ?', [d.id, String(p.id)]);
          if (incassaDocumento(d.id, p.paidAt, `pagata online su Nyxa (${p.reference || p.provider || 'Stripe'})`, Number(p.amount) || 0)) esito.incassate++;
        }
      }
    }
  });
  esito.pagamenti.letti = elenco.length;
  db.setSetting('nyxa', { ...db.getSetting('nyxa', {}), ultimo_ledger: inizio });
}

// ── Dati fiscali verso Nyxa ───────────────────────────────────────────────────
// Chi si iscrive da solo a Nyxa non inserisce P.IVA, indirizzo e codice destinatario: si completano qui (servono per
// emettere) e si rimandano a Nyxa (PUT /companies/:id/billing-details), così le fatture dopo arrivano già complete.
// Si manda solo quello che a Nyxa manca o è diverso. Il contratto firmato di un partner, su Nyxa, non si tocca.
const testoIndirizzo = (c) => {
  if (!c.indirizzo) return '';
  const luogo = [[c.cap, c.comune].filter(Boolean).join(' '), c.provincia ? `(${c.provincia})` : ''].filter(Boolean).join(' ');
  return [c.indirizzo, luogo, c.nazione && c.nazione !== 'IT' ? c.nazione : ''].filter(Boolean).join(', ');
};
const conContratto = (a) => Object.values(a?.partnerFlow?.contract?.billing || {}).some(Boolean);
const confrontabile = (k, v) => {
  let t = String(v || '').trim();
  if (k === 'vat') t = t.toUpperCase().replace(/\s+/g, '').replace(/^IT(?=\d{11}$)/, '');
  if (k === 'sdi' || k === 'fiscalCode') t = t.toUpperCase();
  if (k === 'pec') t = t.toLowerCase();
  return t;
};
/** Campi da mandare a Nyxa per l'azienda `a` (come la restituisce Nyxa), o null se non c'è niente da mandare. */
function datiFiscaliDaInviare(cliente, a) {
  if (!cliente || cliente.tipo === 'privato' || !cliente.nyxa_id || cliente.nyxa_id.startsWith('u:') || conContratto(a)) return null;
  const b = a?.billing || {};
  const nostri = { legalName: cliente.ragione_sociale, vat: cliente.partita_iva, fiscalCode: cliente.codice_fiscale, billingAddress: testoIndirizzo(cliente), sdi: cliente.codice_destinatario, pec: cliente.pec };
  const loro = { legalName: b.legalName, vat: b.vat || a?.vatNumber, fiscalCode: b.fiscalCode || a?.fiscalCode, billingAddress: b.billingAddress || b.seat || a?.address, sdi: b.sdi, pec: b.pec || a?.pec };
  const diff = {};
  for (const k of Object.keys(nostri)) if (nostri[k] && confrontabile(k, nostri[k]) !== confrontabile(k, loro[k])) diff[k] = String(nostri[k]).trim();
  return Object.keys(diff).length ? diff : null;
}

/** Dopo una modifica della scheda: manda subito a Nyxa i dati fiscali cambiati. → campi inviati, o null. */
async function rimandaDatiFiscali(clienteId, fetchImpl) {
  const c = config();
  if (!c.attivo || c.rimanda_dati_fiscali === false || !c.url || !c.token) return null;
  const cliente = db.get('SELECT * FROM clienti WHERE id = ?', clienteId);
  if (!cliente?.nyxa_id || cliente.tipo === 'privato' || cliente.nyxa_id.startsWith('u:')) return null;
  const percorso = `/companies/${encodeURIComponent(cliente.nyxa_id)}/billing-details`;
  const att = await chiama(percorso, {}, fetchImpl);
  if (att.source === 'partner_contract') return null;
  const diff = datiFiscaliDaInviare(cliente, { billing: { legalName: att.legalName, vat: att.vat, fiscalCode: att.fiscalCode, billingAddress: att.address, sdi: att.sdi, pec: att.pec } });
  if (!diff) return null;
  await chiama(percorso, { method: 'PUT', body: diff }, fetchImpl);
  db.log('nyxa', `Dati fiscali di ${cliente.ragione_sociale || cliente.codice} inviati a Nyxa (${Object.keys(diff).join(', ')})`);
  return diff;
}

/**
 * Fatture incassate qui → pagate su Nyxa, che attiva (o riattiva) il servizio. Gira a ogni sincronizzazione e dopo la lettura
 * della banca. Quelle che Nyxa sa già pagate non si toccano: la loro data di pagamento resta la sua.
 */
async function segnaPagate(fetchImpl) {
  const c = config();
  const esito = { pagate: 0, errori: [] };
  if (!c.attivo || !c.segna_pagate) return esito;
  const fatte = new Set(db.getSetting('nyxa_pagate', []));
  const elenchi = new Map();
  for (const p of db.all(`SELECT d.id, d.nyxa_ref, MAX(s.pagato_il) AS pagato_il FROM documenti d JOIN scadenze s ON s.documento_id = d.id
      WHERE d.nyxa_ref IS NOT NULL AND d.stato = 'emesso' GROUP BY d.id HAVING SUM(s.pagato_il IS NULL) = 0`)) {
    if (fatte.has(p.id)) continue;
    const ref = JSON.parse(p.nyxa_ref);
    const percorso = `/companies/${encodeURIComponent(ref.companyId)}/invoices`;
    try {
      if (!elenchi.has(percorso)) elenchi.set(percorso, (await chiama(percorso, {}, fetchImpl)).invoices || []);
      const inv = elenchi.get(percorso).find((x) => String(x.id) === ref.invoiceId);
      if (inv && !inv.paidAt) {
        await chiama(`${percorso}/${encodeURIComponent(ref.invoiceId)}`, { method: 'PUT', body: { paidAt: new Date(p.pagato_il).toISOString() } }, fetchImpl);
        esito.pagate++;
        db.log('nyxa', `Fattura #${p.id} incassata: segnata pagata su Nyxa`);
      }
      fatte.add(p.id);
    } catch (e) {
      esito.errori.push(`Pagamento fattura #${p.id}: ${e.message}`);
      if (e.status === 502) break;
    }
  }
  db.setSetting('nyxa_pagate', [...fatte]);
  return esito;
}

/** Copia in PDF al cliente, una volta sola: ogni fattura di Nyxa (se è da pagare con IBAN, importo e scadenza) e le note di credito di quelle già mandate. */
async function mandaFatture() {
  const c = config();
  const esito = { mandate: 0, errori: [] };
  const dal = require('./sibill').config().automatico_dal;
  if (!c.attivo || c.manda_fatture === false || !dal) return esito;
  const documenti = require('./documenti');
  const segna = (id, testo) => db.update('documenti', id, { email_errore: testo });
  for (const { id } of db.all(`SELECT d.id FROM documenti d WHERE d.stato = 'emesso' AND d.email_inviata_il IS NULL AND d.automatico_fermo = 0 AND d.stato_sdi NOT IN ('scartato','rifiutato') AND d.emesso_il >= ?
      AND ((d.tipo = 'fattura' AND (d.nyxa_ref IS NOT NULL OR EXISTS (SELECT 1 FROM pagamenti_online p WHERE p.documento_id = d.id AND p.fattura_richiesta = 1)))
        OR (d.tipo = 'nota_credito' AND EXISTS (SELECT 1 FROM documenti o WHERE o.id = d.documento_origine_id AND o.email_inviata_il IS NOT NULL))) ORDER BY d.id`, dal)) {
    const d = documenti.carica(id);
    const prima = d.email_errore;
    try { await inviaCopia(d); segna(id, ''); esito.mandate++; }
    catch (e) {
      segna(id, String(e.message).slice(0, 500));
      if (e.message !== prima) esito.errori.push(`${d.tipo === 'nota_credito' ? 'Nota di credito' : 'Fattura'} n. ${d.numero_completo} non mandata al cliente: ${e.message}`);
      if (e.message !== 'Indirizzo del destinatario non valido') break; // posta non configurata o ferma: inutile insistere
    }
  }
  return esito;
}
async function inviaCopia(d) {
  const pdf = require('./pdf');
  const az = db.getSetting('azienda', {});
  const nota = d.tipo === 'nota_credito', nome = nota ? 'Nota di credito' : 'Fattura';
  const aperte = nota ? [] : d.scadenze.filter((s) => !s.pagato_il);
  if (aperte.length && !az.iban) throw errore(400, 'Manca l\'IBAN in Impostazioni → Azienda');
  const residuo = r2(aperte.reduce((t, s) => t + s.importo, 0));
  const titolo = `${nome} n. ${d.numero_completo} del ${pdf.dataIt(d.data)}`;
  await require('./email').invia({
    a: d.cliente.email, oggetto: `${titolo} — ${az.ragione_sociale}`,
    testo: [`Buongiorno,\nin allegato trova la ${titolo.toLowerCase()}: ${d.causale}.`,
      aperte.length ? `Importo da pagare: ${pdf.euro(residuo)}\nScadenza: ${pdf.dataIt(aperte[0].data)}\nBonifico a: ${az.ragione_sociale}\nIBAN: ${az.iban}\nCausale: Fattura ${d.numero_completo} del ${pdf.dataIt(d.data)}` : nota ? `Importo stornato: ${pdf.euro(d.totale)}.` : `Importo: ${pdf.euro(d.totale)}, già pagato.`,
      'Questa è una copia di cortesia: il documento elettronico arriva dal Sistema di Interscambio.', `Cordiali saluti\n${az.ragione_sociale}`].join('\n\n'),
    allegati: [{ filename: `${nome} ${d.numero_completo.replace(/\//g, '-')}.pdf`, content: await pdf.genera(d) }],
  });
  db.update('documenti', d.id, { email_inviata_il: new Date().toISOString() });
  if (d.cliente_id) db.insert('attivita', { cliente_id: d.cliente_id, tipo: 'email', testo: `Mandata al cliente: ${titolo}` });
}

/** Sincronizza: aziende → clienti, fatture → bozze. → { aziende:{nuove,aggiornate}, fatture:{importate}, pagate, errori } */
/**
 * Su Nyxa i clienti finali di un partner stanno in un'azienda d'appoggio con lo stesso nome (`poolOf`): qui il partner è uno solo.
 * Se in passato ne era nata una scheda, si unisce a quella del partner con tutto lo storico.
 */
function unisciElenchiPartner(tutte) {
  let n = 0;
  for (const p of tutte.filter((a) => a.poolOf)) {
    const doppia = db.get('SELECT id FROM clienti WHERE nyxa_id = ?', String(p.id));
    if (!doppia) continue;
    const partner = tutte.find((a) => a.id === p.poolOf);
    const vera = db.get('SELECT id FROM clienti WHERE nyxa_id = ?', String(p.poolOf));
    if (vera) clienti.unisci(vera.id, doppia.id);
    else if (partner) db.update('clienti', doppia.id, { nyxa_id: String(p.poolOf) });
    else continue;
    n++;
  }
  return n;
}

async function sincronizza(fetchImpl) {
  const c = config();
  if (!c.attivo) throw errore(400, 'Il connettore Nyxa è spento');
  const esito = { aziende: { lette: 0, nuove: 0, aggiornate: 0 }, fatture: { lette: 0, importate: 0 }, privati: { letti: 0, nuovi: 0, aggiornati: 0, abbonamenti: 0 },
    pagamenti: { letti: 0, nuovi: 0 }, incassate: 0, ticket: { nuovi: 0, aggiornati: 0 }, pagate: 0, dati_fiscali: 0, errori: [] };
  const vendite = require('./vendite');
  // Prima i preventivi: un'azienda nata da un preventivo trova già la scheda del cliente e non se ne crea una seconda.
  try { await vendite.sincronizzaPreventivi(esito, fetchImpl); } catch (e) { esito.errori.push(`Preventivi: ${e.message}`); }
  const tutte = await chiama('/companies', {}, fetchImpl);
  const aziende = tutte.filter((a) => !a.isDemo && !a.poolOf);
  esito.aziende.lette = aziende.length;
  if (c.importa_aziende !== false) {
    db.tx(() => {
      unisciElenchiPartner(tutte);
      for (const a of aziende) {
        const r = clienti.unisciDaFonteEsterna(clienteDaAzienda(a), 'nyxa');
        if (r === 'nuovo') esito.aziende.nuove++; else if (r === 'aggiornato') esito.aziende.aggiornate++;
      }
      esito.vendite_da_link = vendite.daLink(aziende);
    });
  }
  // Dati fiscali completati qui → Nyxa. Al primo errore ci si ferma (permesso che manca, Nyxa non aggiornata): si riprova al giro dopo.
  if (c.rimanda_dati_fiscali !== false) {
    for (const a of aziende) {
      const diff = datiFiscaliDaInviare(db.get('SELECT * FROM clienti WHERE nyxa_id = ?', String(a.id)), a);
      if (!diff) continue;
      try {
        await chiama(`/companies/${encodeURIComponent(a.id)}/billing-details`, { method: 'PUT', body: diff }, fetchImpl);
        esito.dati_fiscali++;
      } catch (e) {
        esito.errori.push(`Dati fiscali di ${a.name}: ${e.message}`);
        if (e.status === 502) break;
      }
    }
  }
  if (c.importa_fatture !== false) {
    for (const a of aziende) {
      let elenco;
      try { elenco = (await chiama(`/companies/${encodeURIComponent(a.id)}/invoices`, {}, fetchImpl)).invoices || []; }
      catch (e) { esito.errori.push(`${a.name}: ${e.message}`); continue; }
      const cliente = db.get('SELECT id FROM clienti WHERE nyxa_id = ?', String(a.id));
      for (const inv of elenco) {
        esito.fatture.lette++;
        const ref = JSON.stringify({ companyId: String(a.id), invoiceId: String(inv.id) });
        if (inv.paidAt && c.incassa_da_nyxa !== false) {
          const d = docDaFatturaNyxa(a.id, inv.id);
          // Se il pagamento è nel registro online fa fede quello, con il suo importo.
          const online = db.get("SELECT 1 FROM pagamenti_online WHERE nyxa_fattura_id = ? AND stato = 'paid' AND soggetto = 'company'", String(inv.id));
          if (d && !online && incassaDocumento(d.id, inv.paidAt, 'risulta pagata su Nyxa')) esito.incassate++;
        }
        // Nyxa la sollecita già da sola (rinnovo non pagato C.6, partner D.9)? Allora Nautilus non manda solleciti automatici
        // in più (i Termini prevedono solo quelli di Nyxa al 5°, 10° e 15° giorno). Nyxa vecchia senza il campo: si presume di sì.
        const daNyxa = inv.autoDunning === false ? 0 : 1;
        db.run('UPDATE documenti SET sollecitato_da_nyxa = ? WHERE nyxa_ref = ? AND sollecitato_da_nyxa <> ?', [daNyxa, ref, daNyxa]);
        const daNyxaCampi = { nyxa_numero: inv.number || '', nyxa_metodo: inv.paymentMethod || '', nyxa_scade_il: inv.dueAt ? String(inv.dueAt).slice(0, 10) : null, nyxa_pagata_il: inv.paidAt || null };
        const gia = db.get('SELECT id FROM documenti WHERE nyxa_ref = ?', ref);
        if (gia) db.update('documenti', gia.id, daNyxaCampi);
        if (!cliente || gia) continue;
        // Nyxa calcola l'IVA con Stripe secondo il paese del cliente (`inv.tax`) e in quel caso `amount` è l'imponibile.
        // Senza calcolo (Nyxa vecchia) valgono l'aliquota delle impostazioni e, se l'importo è IVA inclusa, lo scorporo.
        const aliquota = inv.tax ? Number(inv.tax.rate) || 0 : c.aliquota_perc ?? 22;
        const prezzo = c.importi_iva_inclusa && !inv.tax ? r2(inv.amount / (1 + aliquota / 100)) : Number(inv.amount);
        const natura = inv.tax && !aliquota
          ? { natura: 'N2.1', riferimento_normativo: `${inv.tax.reason === 'reverse_charge' ? 'Inversione contabile' : 'Operazione non soggetta'} - art. 7-ter DPR 633/72` } : {};
        const { id: nuovaId } = documenti.crea({
          // La data fiscale è quella di emissione in Nautilus (la numerazione deve restare in ordine di data):
          // la data di Nyxa resta nelle note.
          tipo: 'fattura', cliente_id: cliente.id,
          causale: inv.description || `Servizio Nyxa — fattura Nyxa ${inv.number || ''}`.trim(),
          note_interne: `Da Nyxa: fattura ${inv.number || inv.id}${inv.issuedAt ? ` del ${String(inv.issuedAt).slice(0, 10)}` : ''}`,
          righe: [{ descrizione: inv.description || 'Servizio Nyxa', quantita: 1, prezzo, aliquota_perc: aliquota, ...natura }],
          nyxa_ref: { companyId: String(a.id), invoiceId: String(inv.id) }, nyxa_emessa_il: inv.issuedAt || null, ...(inv.paymentMethod === 'card' ? { modalita_pagamento: 'MP08' } : {}),
        });
        db.update('documenti', nuovaId, daNyxaCampi);
        db.run('UPDATE documenti SET sollecitato_da_nyxa = ? WHERE nyxa_ref = ?', [daNyxa, ref]);
        esito.fatture.importate++;
      }
    }
  }
  vendite.agganciaFatture();
  // Ogni parte va avanti anche se un'altra non riesce (per esempio un permesso che manca al token).
  const parte = async (nome, fn) => { try { await fn(); } catch (e) { esito.errori.push(`${nome}: ${e.message}`); } };
  if (c.importa_privati !== false) await parte('Privati', () => sincronizzaPrivati(c, esito, fetchImpl));
  if (c.importa_contratti !== false) await parte('Contratti', () => sincronizzaContratti(c, esito, fetchImpl));
  if (c.importa_pagamenti !== false) await parte('Pagamenti', () => sincronizzaPagamenti(c, esito, fetchImpl));
  if (c.importa_ticket !== false) await parte('Assistenza', async () => { esito.ticket = await require('./assistenza').daNyxa(fetchImpl); });
  // Fatture complete: si emettono e partono per lo SdI (dopo i pagamenti, così chi ha già pagato risulta a posto).
  if (require('./sibill').config().attivo) await parte('SdI', async () => { esito.sdi = await require('./sdi').giro(fetchImpl); });
  await parte('Provvigioni dei Rivenditori', async () => {
    // Nyxa non ancora aggiornata (manca la rotta): si salta, il resto va avanti.
    try { const rv = require('./rivenditori'); rv.allinea(await rv.leggi(fetchImpl)); } catch (e) { if (!/non ha ancora le API/.test(e.message)) throw e; }
  });
  await parte('Pagamenti verso Nyxa', async () => { const r = await segnaPagate(fetchImpl); esito.pagate = r.pagate; esito.errori.push(...r.errori); });
  await parte('Fatture ai clienti', async () => { const r = await mandaFatture(); esito.mandate = r.mandate; esito.errori.push(...r.errori); });
  require('./prove').daDocumenti();
  db.setSetting('nyxa', { ...db.getSetting('nyxa', {}), ultimo_sync: new Date().toISOString(), ultimo_errore: esito.errori.join(' · ').slice(0, 1000) });
  db.log('nyxa', `Sincronizzazione: ${esito.aziende.nuove + esito.privati.nuovi} clienti nuovi, ${esito.aziende.aggiornate + esito.privati.aggiornati} aggiornati, ${esito.fatture.importate} fatture importate, ${esito.pagamenti.nuovi} pagamenti, ${esito.incassate} fatture incassate, ${esito.ticket.nuovi} ticket nuovi${esito.errori.length ? `, ${esito.errori.length} errori` : ''}`, esito.errori.length ? 'avviso' : 'info');
  return esito;
}

module.exports = { segnaPagate, mandaFatture, normalizzaUrl, config, salvaConfig, pubblica, prova, sincronizza, chiama, clienteDaAzienda, clienteDaPrivato, incassaDocumento, dopoEmissione, ID_PRIVATO, datiFiscaliDaInviare, rimandaDatiFiscali, riduciDatiCancellati };
