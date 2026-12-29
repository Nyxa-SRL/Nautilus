// Più società nella stessa installazione. Ogni società ha il suo archivio (server/db.js): clienti, fatture, conti e
// collegamenti non si mescolano mai. Qui: elenco delle società, chi può entrare in quale e con che ruolo, riepilogo di gruppo.
//
// Le credenziali (nome utente, password, attivo) stanno solo nell'archivio principale. In ogni altra società c'è una riga
// `utenti` con lo stesso id, che porta ruolo, consulente collegato e accesso di quella società.
// Gli amministratori della società principale sono amministratori del gruppo: entrano ovunque.
const db = require('../db');
const { CANALI } = require('../seed');
const { r2 } = require('./importi');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const RUOLI = ['admin', 'ufficio', 'consulente'];
const COLORI = ['#0e7490', '#7c3aed', '#c2410c', '#15803d', '#be185d', '#1d4ed8', '#a16207', '#475569'];
const PRINCIPALE = db.PRINCIPALE;

const nomeDi = (id, ripiego) => db.inAzienda(id, () => db.getSetting('azienda', {}).ragione_sociale) || ripiego;

/** Tutte le società, la principale per prima. */
function elenco({ anche_archiviate = false } = {}) {
  return db.nelPrincipale(() => {
    if (!db.get('SELECT 1 FROM aziende WHERE id = ?', PRINCIPALE)) db.run('INSERT INTO aziende (id, nome, colore) VALUES (?, ?, ?)', [PRINCIPALE, 'Società principale', COLORI[0]]);
    return db.all('SELECT * FROM aziende ORDER BY id');
  }).filter((a) => a.attiva || anche_archiviate)
    .map((a) => ({ id: a.id, nome: nomeDi(a.id, a.nome), colore: a.colore, attiva: !!a.attiva, principale: a.id === PRINCIPALE, creata_il: a.creata_il }));
}
function carica(id) {
  const a = elenco({ anche_archiviate: true }).find((x) => x.id === Number(id));
  if (!a) throw errore(404, 'Società non trovata');
  return a;
}

/** Riga di `utenti` nell'archivio di una società, creata o aggiornata dai dati dell'utente nel principale. */
function specchia(aziendaId, utente, { ruolo, consulente_id = null, accesso = 1 }) {
  db.inAzienda(aziendaId, () => {
    // Lo stesso nome utente su un id diverso non può esserci (id e nome nascono insieme nel principale).
    const dati = { username: utente.username, nome: utente.nome, email: utente.email, attivo: utente.attivo ? 1 : 0, ruolo, consulente_id, accesso: accesso ? 1 : 0 };
    if (db.get('SELECT 1 FROM utenti WHERE id = ?', utente.id)) db.update('utenti', utente.id, dati);
    else db.insert('utenti', { id: utente.id, ...dati, password_hash: '-' }); // la password vera sta solo nel principale
  });
}

/** Riporta nelle altre società nome, email e stato di un utente; gli amministratori del gruppo entrano ovunque. */
function allineaUtente(utenteId) {
  const u = db.nelPrincipale(() => db.get('SELECT * FROM utenti WHERE id = ?', utenteId));
  if (!u) return;
  const capo = u.ruolo === 'admin' && u.accesso;
  for (const a of elenco({ anche_archiviate: true })) {
    if (a.principale) continue;
    const r = db.inAzienda(a.id, () => db.get('SELECT ruolo, consulente_id, accesso FROM utenti WHERE id = ?', u.id));
    if (capo) specchia(a.id, u, { ruolo: 'admin', consulente_id: r?.consulente_id ?? null, accesso: 1 });
    else if (r) specchia(a.id, u, r);
  }
}

function crea(input = {}) {
  const nome = String(input.nome || '').trim();
  if (nome.length < 2) throw errore(400, 'Scrivi il nome della società');
  const canali = (Array.isArray(input.canali) ? input.canali : []).filter((c) => CANALI.includes(c));
  if (!canali.length) throw errore(400, 'Scegli almeno un modo in cui vende');
  if (elenco({ anche_archiviate: true }).some((a) => a.nome.toLowerCase() === nome.toLowerCase())) throw errore(409, 'C\'è già una società con questo nome');
  const id = db.nelPrincipale(() => {
    const n = db.insert('aziende', { nome });
    db.update('aziende', n, { colore: COLORI[(n - 1) % COLORI.length] });
    return n;
  });
  try {
    db.inAzienda(id, () => {
      db.setSetting('vendite', { canali });
      db.setSetting('azienda', { ...db.getSetting('azienda', {}), ragione_sociale: nome });
    });
  } catch (e) { db.nelPrincipale(() => db.run('DELETE FROM aziende WHERE id = ?', id)); throw e; }
  for (const u of db.nelPrincipale(() => db.all("SELECT id FROM utenti WHERE ruolo = 'admin' AND accesso = 1"))) allineaUtente(u.id);
  db.nelPrincipale(() => db.log('aziende', `Creata la società ${nome}`));
  return carica(id);
}

function modifica(id, input = {}) {
  const a = carica(id);
  if (input.attiva === false && a.principale) throw errore(400, 'La società principale non si archivia');
  if (input.colore !== undefined && !/^#[0-9a-f]{6}$/i.test(input.colore)) throw errore(400, 'Colore non valido');
  db.nelPrincipale(() => {
    db.update('aziende', a.id, { colore: input.colore, attiva: input.attiva === undefined ? undefined : input.attiva ? 1 : 0 });
    if (input.attiva !== undefined && !!input.attiva !== a.attiva) db.log('aziende', `Società ${a.nome} ${input.attiva ? 'riattivata' : 'archiviata'}`);
  });
  return carica(a.id);
}

// ── Accessi ───────────────────────────────────────────────────────────────────
const rigaIn = (aziendaId, utenteId) => db.inAzienda(aziendaId, () => db.get('SELECT * FROM utenti WHERE id = ? AND accesso = 1', utenteId));

/** Società in cui l'utente può entrare, con il suo ruolo in ognuna. */
const perUtente = (utenteId) => elenco().flatMap((a) => {
  const r = rigaIn(a.id, utenteId);
  return r ? [{ id: a.id, nome: a.nome, colore: a.colore, principale: a.principale, ruolo: r.ruolo }] : [];
});

/** Ruolo e società su cui lavora un utente: quella chiesta, o senza richiesta la principale (o la prima in cui può entrare). */
function risolvi(utente, chiesta) {
  if (chiesta) {
    const a = elenco().find((x) => x.id === Number(chiesta));
    const r = a && rigaIn(a.id, utente.id);
    return r ? { azienda: a.id, riga: r } : null;
  }
  for (const a of elenco()) { const r = rigaIn(a.id, utente.id); if (r) return { azienda: a.id, riga: r }; }
  return null;
}

/** Accessi di un utente a tutte le società (per la schermata Utenti). */
const accessi = (utenteId) => elenco().map((a) => {
  const r = rigaIn(a.id, utenteId);
  return { azienda_id: a.id, azienda: a.nome, ruolo: r ? r.ruolo : '', consulente_id: r?.consulente_id ?? null };
});

/** Imposta gli accessi: [{ azienda_id, ruolo ('' = nessun accesso), consulente_id }]. Le società non elencate restano com'erano. */
function impostaAccessi(utenteId, lista) {
  const u = db.nelPrincipale(() => db.get('SELECT * FROM utenti WHERE id = ?', utenteId));
  if (!u) throw errore(404, 'Utente non trovato');
  const voci = lista.map((x) => ({ azienda: carica(x.azienda_id), ruolo: x.ruolo || '', consulente_id: Number(x.consulente_id) || null }));
  for (const v of voci) {
    if (v.ruolo && !RUOLI.includes(v.ruolo)) throw errore(400, 'Ruolo non valido');
    if (v.ruolo === 'consulente' && !v.consulente_id) throw errore(400, `${v.azienda.nome}: collega l'utente alla sua scheda in Rete vendita`);
    if (v.consulente_id && !db.inAzienda(v.azienda.id, () => db.get('SELECT 1 FROM consulenti WHERE id = ?', v.consulente_id))) throw errore(400, `${v.azienda.nome}: scheda del venditore non trovata`);
  }
  for (const v of voci) {
    if (v.azienda.principale) db.nelPrincipale(() => db.update('utenti', u.id, { ruolo: v.ruolo || 'ufficio', consulente_id: v.consulente_id, accesso: v.ruolo ? 1 : 0 }));
    else if (v.ruolo) specchia(v.azienda.id, u, v);
    else db.inAzienda(v.azienda.id, () => db.run('UPDATE utenti SET accesso = 0 WHERE id = ?', u.id));
  }
  allineaUtente(u.id);
}

// ── Riepilogo di gruppo ───────────────────────────────────────────────────────
/**
 * Una riga per società più i totali. Le fatture tra società del gruppo (stessa partita IVA di un'altra società) si contano
 * a parte e nei totali si tolgono: altrimenti lo stesso denaro risulterebbe due volte.
 */
function gruppo({ anno = new Date().getFullYear() } = {}) {
  const a = Number(anno);
  if (!Number.isInteger(a) || a < 2000 || a > 2100) throw errore(400, 'Anno non valido');
  const societa = elenco();
  const piva = new Map(societa.map((s) => [s.id, db.inAzienda(s.id, () => String(db.getSetting('azienda', {}).partita_iva || ''))]));
  const righe = societa.map((s) => db.inAzienda(s.id, () => {
    const altre = JSON.stringify([...piva].filter(([id, p]) => id !== s.id && p && p !== piva.get(s.id)).map(([, p]) => p));
    const p = [{ altre, dal: `${a}-01-01`, al: `${a}-12-31`, mese: new Date().toISOString().slice(0, 7), oggi: new Date().toISOString().slice(0, 10) }];
    const segno = "CASE WHEN d.tipo = 'nota_credito' THEN -d.imponibile ELSE d.imponibile END";
    const interna = "json_extract(d.cliente, '$.partita_iva') IN (SELECT value FROM json_each(@altre))";
    const f = db.get(`SELECT COALESCE(SUM(${segno}),0) AS anno, COALESCE(SUM(CASE WHEN ${interna} THEN ${segno} END),0) AS interno,
        COALESCE(SUM(CASE WHEN substr(d.data,1,7) = @mese THEN ${segno} END),0) AS mese
      FROM documenti d WHERE d.tipo IN ('fattura','nota_credito') AND d.stato = 'emesso' AND d.data BETWEEN @dal AND @al`, p);
    const online = db.get("SELECT COALESCE(SUM(importo),0) AS t FROM pagamenti_online WHERE stato = 'paid' AND documento_id IS NULL AND substr(pagato_il,1,10) BETWEEN @dal AND @al", p).t;
    const c = db.get(`SELECT COALESCE(SUM(CASE WHEN f.tipo_documento IN ('TD04','TD08') THEN -abs(f.imponibile) ELSE f.imponibile END),0) AS costi,
        COALESCE(SUM(CASE WHEN f.fornitore_piva IN (SELECT value FROM json_each(@altre)) THEN CASE WHEN f.tipo_documento IN ('TD04','TD08') THEN -abs(f.imponibile) ELSE f.imponibile END END),0) AS interni
      FROM fatture_ricevute f WHERE f.data BETWEEN @dal AND @al`, p);
    const s1 = db.get(`SELECT COALESCE(SUM(CASE WHEN s.direzione = 'entrata' THEN s.importo END),0) AS da_incassare, COALESCE(SUM(CASE WHEN s.direzione = 'entrata' AND s.data < @oggi THEN s.importo END),0) AS scaduto,
        COALESCE(SUM(CASE WHEN s.direzione = 'uscita' THEN s.importo END),0) AS da_pagare,
        COALESCE(SUM(CASE WHEN s.direzione = 'entrata' AND ${interna} THEN s.importo END),0) AS da_incassare_interno,
        COALESCE(SUM(CASE WHEN s.direzione = 'entrata' AND s.data < @oggi AND ${interna} THEN s.importo END),0) AS scaduto_interno,
        COALESCE(SUM(CASE WHEN s.direzione = 'uscita' AND r.fornitore_piva IN (SELECT value FROM json_each(@altre)) THEN s.importo END),0) AS da_pagare_interno
      FROM scadenze s LEFT JOIN documenti d ON d.id = s.documento_id LEFT JOIN fatture_ricevute r ON r.id = s.fattura_ricevuta_id WHERE s.pagato_il IS NULL`, p);
    const t = db.get("SELECT COUNT(*) AS n, COALESCE(SUM(valore),0) AS valore FROM trattative WHERE fase NOT IN ('vinta','persa')");
    const conf = db.getSetting('cassa', {});
    const voce = { ...s, fatturato_anno: f.anno, fatturato_interno: f.interno, fatturato_mese: f.mese, incassi_online: online, costi: c.costi, costi_interni: c.interni, ...s1, trattative: t.n, trattative_valore: t.valore,
      saldo: conf.saldo != null ? Number(conf.saldo) : null, saldo_il: conf.saldo_il || null,
      clienti: db.get("SELECT COUNT(*) AS n FROM clienti WHERE stato = 'cliente'").n,
      da_sistemare: db.get("SELECT COUNT(*) AS n FROM documenti WHERE (stato = 'bozza' AND automatico_motivo <> '') OR stato_sdi IN ('scartato','rifiutato')").n };
    return Object.fromEntries(Object.entries(voce).map(([k, v]) => [k, typeof v === 'number' ? r2(v) : v]));
  }));
  const somma = (k, meno) => r2(righe.reduce((x, y) => x + (y[k] || 0) - (meno ? y[meno] || 0 : 0), 0));
  return {
    anno: a, societa: righe,
    totale: { fatturato_anno: somma('fatturato_anno', 'fatturato_interno'), incassi_online: somma('incassi_online'), costi: somma('costi', 'costi_interni'), da_incassare: somma('da_incassare', 'da_incassare_interno'),
      scaduto: somma('scaduto', 'scaduto_interno'), da_pagare: somma('da_pagare', 'da_pagare_interno'), trattative: somma('trattative'), trattative_valore: somma('trattative_valore'), interno: somma('fatturato_interno') },
  };
}

module.exports = { elenco, carica, crea, modifica, perUtente, risolvi, accessi, impostaAccessi, allineaUtente, gruppo, RUOLI };
