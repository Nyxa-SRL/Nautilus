// API di Nautilus (/api/*). Tutte le risposte sono JSON; gli errori hanno { errore, campi?, doppioni? }.
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const db = require('../db');
const auth = require('../lib/auth');
const aziende = require('../lib/aziende');
const vendite = require('../lib/vendite');
const prove = require('../lib/prove');
const rivenditori = require('../lib/rivenditori');
const clienti = require('../lib/clienti');
const documenti = require('../lib/documenti');
const appuntamenti = require('../lib/appuntamenti');
const anagrafiche = require('../lib/anagrafiche');
const ricezione = require('../lib/ricezione');
const report = require('../lib/report');
const nyxa = require('../lib/nyxa');
const email = require('../lib/email');
const pdf = require('../lib/pdf');
const { esportaAnagraficheCsv } = require('../lib/anagraficheCsv');
const sdi = require('../lib/sdi');
const sibill = require('../lib/sibill');
const stripe = require('../lib/stripe');
const banca = require('../lib/banca');
const assistenza = require('../lib/assistenza');
const solleciti = require('../lib/solleciti');
const cassa = require('../lib/cassa');
const piattaforma = require('../lib/piattaforma');
const { DEFAULT_SETTINGS, CANALI, canaliVendita } = require('../seed');

const r = express.Router();
const errore = (status, msg) => Object.assign(new Error(msg), { status });
const id = (req) => Number(req.params.id);
const tutti = auth.richiedi();
const ufficio = auth.richiedi('admin', 'ufficio');
const admin = auth.richiedi('admin');
const gruppo = auth.richiediGruppo;
const VERSIONE = require('../../package.json').version;

r.use(auth.conAzienda); // da qui in poi `db` è l'archivio della società scelta

// ── Accesso ─────────────────────────────────────────────────────────────────────
const impostaCookie = (res, token) => res.cookie(auth.COOKIE, token, { httpOnly: true, sameSite: 'strict', maxAge: auth.DURATA_ORE * 3600e3, path: '/' });

r.get('/stato', (req, res) => {
  // Società non più accessibile (archiviata, accesso tolto): si torna alla prima disponibile invece di chiudere fuori l'utente.
  const u = req.utente;
  if (!u && req.senzaAccesso) {
    const altra = aziende.risolvi(req.utenteBase, null);
    return res.json({ versione: VERSIONE, primo_avvio: false, utente: null, canali: [], azienda: '', ...(altra ? { azienda_id: altra.azienda, cambia_azienda: true } : { senza_accesso: true }) });
  }
  res.json({ versione: VERSIONE, primo_avvio: auth.servePrimoUtente(), utente: u || null, azienda: db.getSetting('azienda', {}).ragione_sociale || '', canali: canaliVendita(db.getSetting),
    ...(u ? { azienda_id: req.azienda, aziende: aziende.perUtente(u.id) } : {}) });
});

r.post('/setup', (req, res) => {
  if (!auth.servePrimoUtente()) throw errore(409, 'Nautilus è già configurato');
  const { username, password, nome, azienda } = req.body || {};
  const canali = (Array.isArray(req.body?.canali) ? req.body.canali : []).filter((c) => CANALI.includes(c));
  if (!canali.length) throw errore(400, 'Scegli almeno un modo in cui vendete');
  const u = auth.creaUtente({ username, password, nome, ruolo: 'admin' });
  db.setSetting('vendite', { canali });
  if (azienda) db.setSetting('azienda', { ...db.getSetting('azienda', {}), ragione_sociale: String(azienda).trim() });
  const s = auth.login(username, password);
  impostaCookie(res, s.token);
  res.json({ utente: u });
});

r.post('/login', (req, res) => {
  const s = auth.login(req.body?.username, req.body?.password);
  impostaCookie(res, s.token);
  res.json({ utente: s.utente });
});
r.post('/logout', (req, res) => { auth.logout(auth.leggiCookie(req)); res.clearCookie(auth.COOKIE, { path: '/' }); res.json({ ok: true }); });
r.get('/me', tutti, (req, res) => res.json(req.utente));
r.post('/me/password', tutti, (req, res) => { auth.cambiaPassword(req.utente.id, req.body?.attuale, req.body?.nuova); res.json({ ok: true }); });

// ── Cruscotto e ricerca globale ─────────────────────────────────────────────────
r.get('/cruscotto', tutti, (req, res) => res.json(report.cruscotto(req.utente)));
r.get('/cerca', tutti, (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ clienti: [], documenti: [] });
  const cli = clienti.elenco({ q, limite: 8 }, req.utente).clienti.map((c) => ({ id: c.id, nome: c.nome_visualizzato, sotto: [c.codice, c.comune, c.partita_iva || c.codice_fiscale].filter(Boolean).join(' · '), stato: c.stato }));
  const docs = req.utente.ruolo === 'consulente' ? [] : db.all(`SELECT id, tipo, numero, sezionale, data, totale, json_extract(cliente, '$.ragione_sociale') AS cliente FROM documenti
    WHERE (CAST(numero AS TEXT) = @q OR json_extract(cliente, '$.ragione_sociale') LIKE @l) ORDER BY data DESC LIMIT 6`, [{ q, l: `%${q}%` }]);
  res.json({ clienti: cli, documenti: docs });
});

// ── Clienti ────────────────────────────────────────────────────────────────────
r.get('/clienti', tutti, (req, res) => res.json(clienti.elenco(req.query, req.utente)));
r.get('/clienti/tag', tutti, (req, res) => res.json(clienti.tags()));
r.post('/clienti/doppioni', tutti, (req, res) => { const { visibili, nascosti } = clienti.doppioniPer(clienti.possibiliDoppioni(req.body || {}), req.utente); res.json(nascosti ? [...visibili, { id: null, nome_visualizzato: 'un cliente seguito da un altro venditore' }] : visibili); });
r.post('/clienti', tutti, (req, res) => res.status(201).json(clienti.crea(req.body || {}, req.utente)));
r.get('/clienti/export.csv', ufficio, (req, res) => {
  const { clienti: elenco } = clienti.elenco({ ...req.query, limite: 100000 }, req.utente);
  res.type('text/csv').attachment('clienti.csv').send(esportaAnagraficheCsv(elenco));
});
r.get('/clienti/:id', tutti, (req, res) => {
  const c = clienti.scheda(id(req), req.utente);
  if (!c) throw errore(404, 'Cliente non trovato');
  if (req.utente.ruolo === 'consulente') { c.documenti = []; c.scadenze = []; delete c.statistiche.fatturato; delete c.statistiche.da_incassare; }
  else {
    c.abbonamenti = db.all('SELECT * FROM abbonamenti WHERE cliente_id = ? ORDER BY aggiornato_il DESC', c.id);
    c.pagamenti_online = db.all('SELECT * FROM pagamenti_online WHERE cliente_id = ? ORDER BY COALESCE(pagato_il, creato_il) DESC LIMIT 50', c.id);
    c.solleciti = solleciti.storico({ cliente_id: c.id, limite: 50 });
  }
  c.ticket = db.all("SELECT id, numero, oggetto, stato, priorita, categoria, creato_il, prima_risposta_il, scade_il FROM ticket WHERE cliente_id = ? ORDER BY stato IN ('risolto','chiuso'), creato_il DESC LIMIT 50", c.id);
  res.json(c);
});
r.put('/clienti/:id', tutti, (req, res) => {
  const out = clienti.modifica(id(req), req.body || {}, req.utente);
  // Azienda arrivata da Nyxa: i dati fiscali completati qui tornano a Nyxa (se non riesce, ci riprova la sincronizzazione).
  if (out.cliente?.nyxa_id) nyxa.rimandaDatiFiscali(out.cliente.id).catch((e) => db.log('nyxa', `Dati fiscali di ${out.cliente.ragione_sociale || out.cliente.codice} non inviati a Nyxa (${e.message}): riprova la sincronizzazione`, 'avviso'));
  res.json(out);
});
r.delete('/clienti/:id', ufficio, (req, res) => { clienti.elimina(id(req)); res.json({ ok: true }); });
r.post('/clienti/:id/unisci', ufficio, (req, res) => res.json(clienti.unisci(id(req), Number(req.body?.da_id), req.utente)));
r.post('/clienti/:id/attivita', tutti, (req, res) => { clienti.scheda(id(req), req.utente); res.status(201).json(clienti.aggiungiAttivita(id(req), req.body || {}, req.utente)); });
r.post('/clienti/:id/referenti', tutti, (req, res) => { vendite.controllaCliente(id(req), req.utente); res.status(201).json(anagrafiche.crea('referenti', { ...req.body, cliente_id: id(req) })); });
const referenteDi = (req) => {
  const x = db.get('SELECT cliente_id FROM referenti WHERE id = ?', id(req));
  if (!x) throw errore(404, 'Referente non trovato');
  vendite.controllaCliente(x.cliente_id, req.utente);
};
r.put('/referenti/:id', tutti, (req, res) => { referenteDi(req); const { cliente_id, ...dati } = req.body || {}; res.json(anagrafiche.modifica('referenti', id(req), dati)); });
r.delete('/referenti/:id', tutti, (req, res) => { referenteDi(req); anagrafiche.elimina('referenti', id(req)); res.json({ ok: true }); });

// Attività e promemoria
r.get('/promemoria', tutti, (req, res) => res.json(db.all(`SELECT a.*, CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END AS cliente_nome
  FROM attivita a LEFT JOIN clienti c ON c.id = a.cliente_id WHERE a.tipo = 'promemoria' AND (@tutti = 1 OR a.fatto = 0) AND (a.utente_id = @u OR @staff = 1)
  ORDER BY a.fatto, a.scadenza IS NULL, a.scadenza LIMIT 500`, [{ tutti: req.query.tutti ? 1 : 0, u: req.utente.id, staff: req.utente.ruolo === 'consulente' ? 0 : 1 }])));
// Un consulente tocca solo le voci scritte da lui.
const attivitaDi = (req) => {
  const a = db.get('SELECT * FROM attivita WHERE id = ?', id(req));
  if (!a) throw errore(404, 'Attività non trovata');
  if (req.utente.ruolo === 'consulente' && a.utente_id !== req.utente.id) throw errore(403, 'L\'ha scritta un altro utente');
  return a;
};
r.post('/promemoria', tutti, (req, res) => { if (req.body?.cliente_id) vendite.controllaCliente(req.body.cliente_id, req.utente); res.status(201).json(clienti.aggiungiAttivita(req.body?.cliente_id || null, { ...req.body, tipo: 'promemoria' }, req.utente)); });
r.put('/attivita/:id', tutti, (req, res) => {
  const a = attivitaDi(req);
  if (a.tipo === 'sistema') throw errore(400, 'Le voci automatiche non si modificano');
  db.update('attivita', a.id, { testo: req.body?.testo, scadenza: req.body?.scadenza, fatto: req.body?.fatto === undefined ? undefined : req.body.fatto ? 1 : 0, colore: req.body?.colore });
  res.json(db.get('SELECT * FROM attivita WHERE id = ?', a.id));
});
r.delete('/attivita/:id', tutti, (req, res) => { attivitaDi(req); db.run("DELETE FROM attivita WHERE id = ? AND tipo <> 'sistema'", id(req)); res.json({ ok: true }); });

// ── Appuntamenti, richiami, follow-up ──────────────────────────────────────────
r.get('/appuntamenti', tutti, (req, res) => res.json(appuntamenti.elenco(req.query, req.utente)));
r.post('/appuntamenti', tutti, (req, res) => res.status(201).json(appuntamenti.crea(req.body || {}, req.utente)));
r.get('/appuntamenti/:id', tutti, (req, res) => { const a = appuntamenti.carica(id(req), req.utente); if (!a) throw errore(404, 'Appuntamento non trovato'); res.json(a); });
r.put('/appuntamenti/:id', tutti, (req, res) => res.json(appuntamenti.modifica(id(req), req.body || {}, req.utente)));
r.delete('/appuntamenti/:id', tutti, (req, res) => { appuntamenti.elimina(id(req), req.utente); res.json({ ok: true }); });

r.get('/followup', tutti, (req, res) => {
  const p = { stato: req.query.stato || 'da_fare', fino: req.query.fino || '9999-12-31', c: req.utente.ruolo === 'consulente' ? req.utente.consulente_id : null };
  res.json(db.all(`SELECT f.*, CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END AS cliente_nome,
      c.telefono, c.cellulare, c.indirizzo, c.comune, a.tipologia, a.inizio AS data_vendita
    FROM followup f LEFT JOIN clienti c ON c.id = f.cliente_id LEFT JOIN appuntamenti a ON a.id = f.appuntamento_id
    WHERE (@stato = 'tutti' OR f.stato = @stato) AND f.data_prevista <= @fino
      AND (@c IS NULL OR EXISTS (SELECT 1 FROM appuntamento_consulenti x WHERE x.appuntamento_id = f.appuntamento_id AND x.consulente_id = @c))
    ORDER BY f.data_prevista LIMIT 1000`, [p]));
});
r.put('/followup/:id', tutti, (req, res) => {
  const f = db.get('SELECT * FROM followup WHERE id = ?', id(req));
  if (!f) throw errore(404, 'Richiamo non trovato');
  if (req.utente.ruolo === 'consulente' && !db.get('SELECT 1 FROM appuntamento_consulenti WHERE appuntamento_id = ? AND consulente_id = ?', [f.appuntamento_id, req.utente.consulente_id])) throw errore(403, 'Richiamo di un altro consulente');
  const stato = req.body?.stato;
  if (stato && !['da_fare', 'fatto', 'saltato'].includes(stato)) throw errore(400, 'Stato non valido');
  db.update('followup', f.id, { stato, note: req.body?.note, data_prevista: req.body?.data_prevista, chiuso_il: stato ? (stato === 'da_fare' ? null : new Date().toISOString()) : undefined });
  if (stato === 'fatto' && f.cliente_id) {
    db.insert('attivita', { cliente_id: f.cliente_id, tipo: 'chiamata', testo: `Follow-up ${f.numero} fatto${req.body?.note ? ': ' + req.body.note : ''}`, utente_id: req.utente.id });
    db.run("UPDATE clienti SET ultimo_contatto = datetime('now') WHERE id = ?", f.cliente_id);
  }
  res.json(db.get('SELECT * FROM followup WHERE id = ?', f.id));
});

// ── Trattative ─────────────────────────────────────────────────────────────────
// Private del venditore titolare e di chi ci è stato aggiunto (lib/vendite.js).
r.get('/trattative', tutti, (req, res) => res.json(vendite.elenco(req.query, req.utente)));
r.post('/trattative', tutti, (req, res) => res.status(201).json(vendite.crea(req.body || {}, req.utente)));
r.get('/trattative/:id', tutti, (req, res) => res.json(vendite.scheda(id(req), req.utente)));
r.put('/trattative/:id', tutti, (req, res) => res.json(vendite.modifica(id(req), req.body || {}, req.utente)));
r.delete('/trattative/:id', tutti, (req, res) => { vendite.elimina(id(req), req.utente); res.json({ ok: true }); });
r.post('/trattative/:id/passa', tutti, (req, res) => res.json(vendite.passa(id(req), req.body || {}, req.utente)));
r.post('/trattative/:id/venditori', tutti, (req, res) => res.status(201).json(vendite.aggiungiVenditore(id(req), req.body?.consulente_id, req.utente)));
r.delete('/trattative/:id/venditori/:cid', tutti, (req, res) => res.json(vendite.togliVenditore(id(req), req.params.cid, req.utente)));
r.post('/trattative/:id/attivita', tutti, (req, res) => {
  const t = vendite.carica(id(req), req.utente);
  const a = clienti.aggiungiAttivita(t.cliente_id, req.body || {}, req.utente);
  db.update('attivita', a.id, { trattativa_id: t.id });
  res.status(201).json({ ...a, trattativa_id: t.id });
});
r.post('/trattative/:id/preventivi', tutti, async (req, res) => res.status(201).json(await vendite.creaPreventivo(id(req), req.body || {}, req.utente)));
r.post('/preventivi/prezzo', tutti, async (req, res) => res.json(await vendite.prezzoNyxa(req.body || {})));
r.post('/documenti/:id/invia-preventivo', tutti, async (req, res) => res.json(await vendite.inviaPreventivo(id(req), req.body || {}, req.utente)));
r.post('/documenti/:id/ritira-preventivo', tutti, async (req, res) => res.json(await vendite.ritiraPreventivo(id(req), req.utente)));
// Prove di vendita (lib/prove.js): gli allegati arrivano in base64, quindi questa rotta accetta un corpo più grande.
r.post('/trattative/:id/prove', tutti, express.json({ limit: '15mb' }), (req, res) => { const t = vendite.carica(id(req), req.utente); res.status(201).json(prove.crea(t.id, req.body || {}, req.utente)); });
const provaDi = (req) => {
  const p = prove.carica(id(req));
  if (!p) throw errore(404, 'Prova non trovata');
  vendite.carica(p.trattativa_id, req.utente);
  return p;
};
r.put('/prove/:id', tutti, (req, res) => { provaDi(req); res.json(prove.modifica(id(req), req.body || {}, req.utente)); });
r.delete('/prove/:id', tutti, (req, res) => { provaDi(req); prove.elimina(id(req), req.utente); res.json({ ok: true }); });
r.get('/prove/:id/allegato', tutti, (req, res) => {
  provaDi(req);
  const f = prove.allegato(id(req));
  if (!f.file) throw errore(404, 'Questa prova non ha un allegato');
  // Sempre come download: un file caricato non si apre mai dentro Nautilus.
  res.type(f.file_tipo).attachment(f.file_nome).set('X-Content-Type-Options', 'nosniff').send(Buffer.from(f.file));
});
r.get('/vendite', tutti, (req, res) => res.json(vendite.riepilogo(req.query, req.utente)));
r.get('/consulenti/:id/link', ufficio, (req, res) => res.json(vendite.link(id(req)) || {}));

// ── Rete vendita e provvigioni ─────────────────────────────────────────────────
r.get('/consulenti', tutti, (req, res) => res.json(req.utente.ruolo === 'consulente'
  ? anagrafiche.consulenti().map((c) => ({ id: c.id, nome: c.nome, colore: c.colore, attivo: c.attivo, ...(c.id === req.utente.consulente_id ? c : {}) }))
  : anagrafiche.consulenti()));
r.get('/posizioni', tutti, (req, res) => res.json(db.all('SELECT * FROM posizioni ORDER BY nome')));
for (const t of ['consulenti', 'posizioni']) {
  r.post(`/${t}`, ufficio, (req, res) => res.status(201).json(anagrafiche.crea(t, req.body || {})));
  r.put(`/${t}/:id`, ufficio, (req, res) => res.json(anagrafiche.modifica(t, id(req), req.body || {})));
  r.delete(`/${t}/:id`, ufficio, (req, res) => { anagrafiche.elimina(t, id(req)); res.json({ ok: true }); });
}
r.get('/provvigioni', tutti, (req, res) => {
  const p = { c: req.utente.ruolo === 'consulente' ? req.utente.consulente_id : (req.query.consulente_id ? Number(req.query.consulente_id) : null), dal: req.query.dal || '0000-01-01', al: req.query.al || '9999-12-31', stato: req.query.stato || 'tutte' };
  res.json(db.all(`SELECT p.*, k.nome AS consulente_nome, a.inizio, a.tipologia, a.importo_venduto,
      CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END AS cliente_nome
    FROM provvigioni p JOIN consulenti k ON k.id = p.consulente_id LEFT JOIN appuntamenti a ON a.id = p.appuntamento_id LEFT JOIN clienti c ON c.id = a.cliente_id
    WHERE (@c IS NULL OR p.consulente_id = @c) AND p.maturata_il BETWEEN @dal AND @al
      AND (@stato = 'tutte' OR (@stato = 'da_liquidare' AND p.liquidata_il IS NULL) OR (@stato = 'liquidate' AND p.liquidata_il IS NOT NULL))
    ORDER BY p.maturata_il DESC`, [p]));
});
r.post('/provvigioni/liquida', ufficio, (req, res) => {
  const ids = (req.body?.ids || []).map(Number).filter(Boolean);
  const quando = req.body?.data || new Date().toISOString().slice(0, 10);
  db.tx(() => { for (const x of ids) db.run('UPDATE provvigioni SET liquidata_il = ? WHERE id = ? AND liquidata_il IS NULL', [quando, x]); });
  res.json({ liquidate: ids.length });
});
r.post('/provvigioni/:id/annulla-liquidazione', ufficio, (req, res) => { db.run('UPDATE provvigioni SET liquidata_il = NULL WHERE id = ?', id(req)); res.json({ ok: true }); });

// ── Provvigioni dei Rivenditori: lette da Nyxa per fare i bonifici (lib/rivenditori.js) ──
r.get('/rivenditori/pagamenti', ufficio, async (req, res) => res.json(await rivenditori.elenco()));
r.post('/rivenditori/pagamenti/:rid/prepara', admin, async (req, res) => { res.set('Cache-Control', 'no-store'); res.json(await rivenditori.prepara(req.params.rid, req.body || {}, req.utente)); });
r.post('/rivenditori/pagamenti/:rid/pagato', admin, async (req, res) => res.json(await rivenditori.pagato(req.params.rid, req.body || {}, req.utente)));
r.post('/rivenditori/pagamenti/:rid/respinto', admin, async (req, res) => res.json(await rivenditori.respinto(req.params.rid, req.body || {}, req.utente)));
r.post('/rivenditori/pagamenti/:rid/riprova', admin, async (req, res) => res.json(await rivenditori.riprova(req.params.rid, req.utente)));

// ── Tabelle per la fatturazione ────────────────────────────────────────────────
r.get('/articoli', tutti, (req, res) => res.json(db.all('SELECT a.*, l.percentuale AS aliquota_perc, l.natura, l.riferimento_normativo FROM articoli a LEFT JOIN aliquote l ON l.id = a.aliquota_id ORDER BY a.attivo DESC, a.descrizione COLLATE NOCASE')));
r.get('/aliquote', tutti, (req, res) => res.json(db.all('SELECT * FROM aliquote ORDER BY percentuale DESC, codice')));
r.get('/condizioni-pagamento', tutti, (req, res) => res.json(db.all('SELECT * FROM condizioni_pagamento ORDER BY attiva DESC, nome').map((c) => ({ ...c, rate: JSON.parse(c.rate) }))));
for (const t of ['articoli', 'aliquote', 'condizioni_pagamento']) {
  const url = t.replace('_', '-');
  r.post(`/${url}`, ufficio, (req, res) => res.status(201).json(anagrafiche.crea(t, req.body || {})));
  r.put(`/${url}/:id`, ufficio, (req, res) => res.json(anagrafiche.modifica(t, id(req), req.body || {})));
  r.delete(`/${url}/:id`, ufficio, (req, res) => { anagrafiche.elimina(t, id(req)); res.json({ ok: true }); });
}

// ── Documenti ──────────────────────────────────────────────────────────────────
r.get('/documenti', ufficio, (req, res) => {
  const q = req.query;
  const where = []; const p = {};
  if (q.tipo) { where.push('d.tipo = @tipo'); p.tipo = q.tipo; }
  if (q.stato) { where.push('d.stato = @stato'); p.stato = q.stato; }
  if (q.stato_sdi) { where.push('d.stato_sdi = @sdi'); p.sdi = q.stato_sdi; }
  if (q.cliente_id) { where.push('d.cliente_id = @cli'); p.cli = Number(q.cliente_id); }
  if (q.dal) { where.push('d.data >= @dal'); p.dal = q.dal; }
  if (q.al) { where.push('d.data <= @al'); p.al = q.al; }
  if (q.q) { where.push("(json_extract(d.cliente, '$.ragione_sociale') LIKE @q OR CAST(d.numero AS TEXT) = @qn OR d.causale LIKE @q)"); p.q = `%${q.q}%`; p.qn = q.q; }
  const righe = db.all(`SELECT d.id, d.tipo, d.sezionale, d.anno, d.numero, d.data, d.stato, d.stato_sdi, d.cliente_id, d.imponibile, d.iva, d.totale, d.da_pagare,
      d.sdi_errore, d.sdi_messaggio, d.automatico_motivo, d.automatico_fermo, d.email_inviata_il, d.nyxa_ref IS NOT NULL AS da_nyxa,
      COALESCE(NULLIF(json_extract(d.cliente, '$.ragione_sociale'), ''), trim(COALESCE(json_extract(d.cliente,'$.cognome'),'') || ' ' || COALESCE(json_extract(d.cliente,'$.nome'),'')), c.ragione_sociale) AS cliente_nome,
      (SELECT COALESCE(SUM(importo),0) FROM scadenze s WHERE s.documento_id = d.id AND s.pagato_il IS NULL) AS residuo
    FROM documenti d LEFT JOIN clienti c ON c.id = d.cliente_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY d.stato = 'bozza' DESC, d.data DESC, d.numero DESC, d.id DESC LIMIT ${Math.min(Number(q.limite) || 500, 5000)}`, [p]);
  res.json(righe);
});
r.post('/documenti', ufficio, (req, res) => res.status(201).json(documenti.crea(req.body || {}, req.utente.id)));
// Un venditore apre, corregge e manda solo i preventivi delle sue trattative; il resto è dell'ufficio.
r.get('/documenti/:id', tutti, (req, res) => { vendite.controllaDocumento(id(req), req.utente); res.json(documenti.carica(id(req))); });
r.put('/documenti/:id', tutti, (req, res) => {
  vendite.controllaDocumento(id(req), req.utente);
  const dati = { ...(req.body || {}) };
  if (req.utente.ruolo === 'consulente') { delete dati.cliente_id; delete dati.trattativa_id; }
  res.json(documenti.modifica(id(req), dati));
});
r.delete('/documenti/:id', tutti, (req, res) => { vendite.controllaDocumento(id(req), req.utente); documenti.elimina(id(req)); res.json({ ok: true }); });
// Emettere vuol dire anche mandare allo SdI, se l'invio automatico è acceso: un errore dell'invio resta scritto sul documento.
r.post('/documenti/:id/emetti', ufficio, async (req, res) => {
  const d = documenti.emetti(id(req));
  nyxa.dopoEmissione(d.id);
  await sdi.dopoEmissione(d.id);
  res.json(documenti.carica(d.id));
});
r.post('/documenti/:id/invia-sdi', ufficio, async (req, res) => res.json(await sdi.invia(id(req), { aggiornaDati: true })));
r.post('/documenti/:id/fermo', ufficio, (req, res) => res.json(sdi.ferma(id(req), req.body?.fermo !== false)));
r.post('/documenti/:id/converti', ufficio, (req, res) => res.status(201).json(documenti.converti(id(req), req.body?.verso, req.utente.id)));
r.post('/documenti/:id/duplica', ufficio, (req, res) => {
  const d = documenti.carica(id(req));
  if (!d) throw errore(404, 'Documento non trovato');
  if (d.offerta) throw errore(409, 'Per un\'altra offerta NYXA fai un preventivo nuovo dalla trattativa');
  res.status(201).json(documenti.crea({ tipo: d.tipo, trattativa_id: d.trattativa_id, cliente_id: d.cliente_id, causale: d.causale, note: d.note, condizione_pagamento_id: d.condizione_pagamento_id, modalita_pagamento: d.modalita_pagamento, split_payment: d.split_payment, righe: d.righe.filter((x) => !/^Imposta di bollo/.test(x.descrizione)) }, req.utente.id));
});
r.post('/documenti/:id/stato-sdi', ufficio, (req, res) => res.json(documenti.impostaStatoSdi(id(req), req.body?.stato, req.body?.identificativo)));
r.get('/documenti/:id/xml', ufficio, (req, res) => {
  const out = documenti.xmlFatturaPA(id(req));
  res.type('application/xml').attachment(out.nomeFile).send(out.xml);
});
r.get('/documenti/:id/pdf', tutti, async (req, res) => {
  vendite.controllaDocumento(id(req), req.utente);
  const d = documenti.carica(id(req));
  if (!d) throw errore(404, 'Documento non trovato');
  const buf = await pdf.genera(d);
  const nome = `${pdf.TITOLI[d.tipo]}_${String(d.numero_completo).replace(/\//g, '-')}.pdf`;
  res.type('application/pdf').set('Content-Disposition', `${req.query.scarica ? 'attachment' : 'inline'}; filename="${nome}"`).send(buf);
});
r.post('/documenti/:id/email', ufficio, async (req, res) => {
  const d = documenti.carica(id(req));
  if (!d) throw errore(404, 'Documento non trovato');
  if (d.stato === 'bozza') throw errore(409, 'Emetti il documento prima di inviarlo');
  const buf = await pdf.genera(d);
  const az = db.getSetting('azienda', {});
  const titolo = `${pdf.TITOLI[d.tipo]} n. ${d.numero_completo} del ${pdf.dataIt(d.data)}`;
  await email.invia({
    a: req.body?.a || d.cliente.email, oggetto: req.body?.oggetto || `${titolo} — ${az.ragione_sociale || ''}`.trim(),
    testo: req.body?.testo || `Gentile cliente,\nin allegato ${titolo.toLowerCase()} (${pdf.euro(d.totale)}).${['fattura', 'nota_credito'].includes(d.tipo) ? '\nQuesta è una copia di cortesia: il documento fiscale le arriva tramite il Sistema di Interscambio.' : ''}\n\nCordiali saluti`,
    allegati: [{ filename: `${titolo.replace(/[^\w .-]/g, '-')}.pdf`, content: buf }],
  });
  db.update('documenti', d.id, { email_inviata_il: new Date().toISOString() });
  if (d.cliente_id) db.insert('attivita', { cliente_id: d.cliente_id, tipo: 'email', testo: `Inviato per email: ${titolo}`, utente_id: req.utente.id });
  res.json({ ok: true });
});

// ── Scadenzario ────────────────────────────────────────────────────────────────
r.get('/scadenze', ufficio, (req, res) => {
  const p = { dir: req.query.direzione || 'tutte', stato: req.query.stato || 'aperte', dal: req.query.dal || '0000-01-01', al: req.query.al || '9999-12-31' };
  res.json(db.all(`SELECT s.*, d.tipo, d.numero, d.sezionale, d.data AS data_documento, d.cliente_id,
      COALESCE(json_extract(d.cliente, '$.ragione_sociale'), f.fornitore) AS controparte, f.numero AS numero_ricevuta
    FROM scadenze s LEFT JOIN documenti d ON d.id = s.documento_id LEFT JOIN fatture_ricevute f ON f.id = s.fattura_ricevuta_id
    WHERE (@dir = 'tutte' OR s.direzione = @dir) AND s.data BETWEEN @dal AND @al
      AND ((@stato = 'aperte' AND s.pagato_il IS NULL) OR (@stato = 'scadute' AND s.pagato_il IS NULL AND s.data < date('now')) OR (@stato = 'pagate' AND s.pagato_il IS NOT NULL) OR @stato = 'tutte')
    ORDER BY s.data LIMIT 2000`, [p]));
});
r.put('/scadenze/:id', ufficio, (req, res) => {
  const s = db.get('SELECT * FROM scadenze WHERE id = ?', id(req));
  if (!s) throw errore(404, 'Scadenza non trovata');
  db.update('scadenze', s.id, { pagato_il: req.body?.pagato_il === undefined ? undefined : req.body.pagato_il || null, data: req.body?.data, note: req.body?.note });
  res.json(db.get('SELECT * FROM scadenze WHERE id = ?', s.id));
});

// ── Fatture ricevute e ricezione file ──────────────────────────────────────────
r.get('/fatture-ricevute', ufficio, (req, res) => {
  const p = { q: req.query.q ? `%${req.query.q}%` : null, dal: req.query.dal || '0000-01-01', al: req.query.al || '9999-12-31', da_registrare: req.query.da_registrare ? 1 : 0 };
  res.json(db.all(`SELECT f.id, f.fornitore, f.fornitore_piva, f.tipo_documento, f.numero, f.data, f.imponibile, f.iva, f.totale, f.categoria, f.registrata, f.origine, f.ricevuta_il, f.nome_file,
      (SELECT COALESCE(SUM(importo),0) FROM scadenze s WHERE s.fattura_ricevuta_id = f.id AND s.pagato_il IS NULL) AS residuo
    FROM fatture_ricevute f WHERE (@q IS NULL OR f.fornitore LIKE @q OR f.numero LIKE @q OR f.fornitore_piva LIKE @q) AND f.data BETWEEN @dal AND @al AND (@da_registrare = 0 OR f.registrata = 0)
    ORDER BY f.data DESC, f.id DESC LIMIT 2000`, [p]));
});
r.get('/fatture-ricevute/:id', ufficio, (req, res) => {
  const f = db.get('SELECT * FROM fatture_ricevute WHERE id = ?', id(req));
  if (!f) throw errore(404, 'Fattura non trovata');
  res.json({ ...f, xml: undefined, righe: JSON.parse(f.righe), riepilogo: JSON.parse(f.riepilogo), scadenze: db.all('SELECT * FROM scadenze WHERE fattura_ricevuta_id = ? ORDER BY data', f.id) });
});
r.get('/fatture-ricevute/:id/xml', ufficio, (req, res) => {
  const f = db.get('SELECT xml, nome_file FROM fatture_ricevute WHERE id = ?', id(req));
  if (!f) throw errore(404, 'Fattura non trovata');
  res.type('application/xml').attachment((f.nome_file || 'fattura.xml').replace(/\.p7m$/i, '')).send(f.xml);
});
r.put('/fatture-ricevute/:id', ufficio, (req, res) => {
  db.update('fatture_ricevute', id(req), { categoria: req.body?.categoria, registrata: req.body?.registrata === undefined ? undefined : req.body.registrata ? 1 : 0, note: req.body?.note });
  res.json({ ok: true });
});
r.delete('/fatture-ricevute/:id', admin, (req, res) => { db.run('DELETE FROM fatture_ricevute WHERE id = ?', id(req)); res.json({ ok: true }); });

r.post('/ricezione/carica', ufficio, express.json({ limit: '60mb' }), (req, res) => {
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  if (!files.length) throw errore(400, 'Nessun file');
  const esiti = files.flatMap((f) => ricezione.importaFile(Buffer.from(String(f.contenuto || ''), 'base64'), String(f.nome || 'file.xml')));
  res.json(esiti);
});
r.get('/notifiche-sdi', ufficio, (req, res) => res.json(db.all(`SELECT n.*, d.numero, d.sezionale, d.tipo AS tipo_doc FROM notifiche_sdi n LEFT JOIN documenti d ON d.id = n.documento_id
  WHERE (@libere = 0 OR n.documento_id IS NULL) ORDER BY n.ricevuta_il DESC LIMIT 500`, [{ libere: req.query.libere ? 1 : 0 }])));
r.put('/notifiche-sdi/:id', ufficio, (req, res) => {
  const n = db.get('SELECT * FROM notifiche_sdi WHERE id = ?', id(req));
  if (!n) throw errore(404, 'Notifica non trovata');
  const docId = Number(req.body?.documento_id);
  const stato = require('../lib/notificheSdi').TIPI[n.tipo]?.stato;
  db.tx(() => {
    db.update('notifiche_sdi', n.id, { documento_id: docId });
    if (stato) db.update('documenti', docId, { stato_sdi: stato, sdi_identificativo: n.sdi_identificativo || undefined });
  });
  res.json({ ok: true });
});

// ── Report ─────────────────────────────────────────────────────────────────────
r.get('/report/vendite', tutti, (req, res) => res.json(report.vendite(req.query, req.utente)));
r.get('/report/vendite.csv', tutti, (req, res) => {
  const out = report.vendite(req.query, req.utente);
  res.type('text/csv').attachment(`vendite-per-${out.raggruppa}.csv`).send(report.csv(out.righe, [['gruppo', out.raggruppa], ['appuntamenti', 'Appuntamenti'], ['vendite', 'Vendite'], ['conversione', 'Conversione %'], ['venduto', 'Venduto €'], ['nominativi', 'Nominativi'], ['dimostrazioni', 'Dimostrazioni'], ['assistenze', 'Assistenze'], ['consumabili', 'Consumabili']]));
});
r.get('/report/fatturato', ufficio, (req, res) => res.json(report.fatturato(req.query)));
r.get('/report/documenti.csv', ufficio, (req, res) => {
  const righe = db.all(`SELECT tipo, CAST(numero AS TEXT) || CASE WHEN sezionale <> '' THEN '/' || sezionale ELSE '' END AS numero, data, json_extract(cliente,'$.ragione_sociale') AS cliente,
    json_extract(cliente,'$.partita_iva') AS piva, imponibile, iva, totale, stato_sdi FROM documenti WHERE stato = 'emesso' AND data BETWEEN ? AND ? ORDER BY data, numero`, [req.query.dal || '0000-01-01', req.query.al || '9999-12-31']);
  res.type('text/csv').attachment('registro-vendite.csv').send(report.csv(righe, [['tipo', 'Tipo'], ['numero', 'Numero'], ['data', 'Data'], ['cliente', 'Cliente'], ['piva', 'P.IVA'], ['imponibile', 'Imponibile'], ['iva', 'IVA'], ['totale', 'Totale'], ['stato_sdi', 'Stato SdI']]));
});
r.get('/report/acquisti.csv', ufficio, (req, res) => {
  const righe = db.all('SELECT fornitore, fornitore_piva, tipo_documento, numero, data, imponibile, iva, totale, categoria FROM fatture_ricevute WHERE data BETWEEN ? AND ? ORDER BY data', [req.query.dal || '0000-01-01', req.query.al || '9999-12-31']);
  res.type('text/csv').attachment('registro-acquisti.csv').send(report.csv(righe, [['fornitore', 'Fornitore'], ['fornitore_piva', 'P.IVA'], ['tipo_documento', 'Tipo'], ['numero', 'Numero'], ['data', 'Data'], ['imponibile', 'Imponibile'], ['iva', 'IVA'], ['totale', 'Totale'], ['categoria', 'Categoria']]));
});

// ── Impostazioni ───────────────────────────────────────────────────────────────
const SEZIONI = ['azienda', 'documenti', 'followup', 'appuntamenti', 'sdi', 'vendite', 'solleciti', 'assistenza'];
r.get('/impostazioni', tutti, (req, res) => res.json(Object.fromEntries(SEZIONI.map((s) => [s, db.getSetting(s, DEFAULT_SETTINGS[s])]))));
r.put('/impostazioni/:sezione', ufficio, (req, res) => {
  const s = req.params.sezione;
  if (!SEZIONI.includes(s)) throw errore(404, 'Sezione sconosciuta');
  if (s === 'azienda' && req.body?.partita_iva && !require('../lib/validazione').partitaIvaValida(req.body.partita_iva)) throw errore(400, 'Partita IVA dell\'azienda non valida');
  if (s === 'vendite') {
    const canali = (Array.isArray(req.body?.canali) ? req.body.canali : []).filter((c) => CANALI.includes(c));
    if (!canali.length) throw errore(400, 'Scegli almeno un modo in cui vendete');
    // Sconto massimo che un venditore può fare da solo; oltre, il preventivo lo prepara l'ufficio.
    const sconto = req.body?.sconto_max_venditori === undefined ? db.getSetting('vendite', {}).sconto_max_venditori ?? 20 : Number(req.body.sconto_max_venditori);
    if (!(sconto >= 0 && sconto <= 100)) throw errore(400, 'Sconto massimo: da 0 a 100%');
    req.body = { canali, sconto_max_venditori: sconto };
  }
  if (s === 'solleciti' && req.body) {
    const g = [...new Set((Array.isArray(req.body.giorni) ? req.body.giorni : []).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 365))].sort((x, y) => x - y);
    if (req.body.giorni !== undefined && !g.length) throw errore(400, 'Indica almeno un giorno di ritardo per i solleciti automatici');
    if (req.body.giorni !== undefined) req.body.giorni = g;
  }
  if (s === 'assistenza' && req.body?.sla_ore) {
    for (const k of ['urgente', 'alta', 'normale', 'bassa']) { const n = Number(req.body.sla_ore[k]); if (!(n > 0 && n <= 24 * 30)) throw errore(400, `Tempo di risposta per la priorità ${k} non valido`); req.body.sla_ore[k] = n; }
    if (req.body.categorie) req.body.categorie = [...new Set(req.body.categorie.map((c) => String(c).trim().slice(0, 60)).filter(Boolean))];
  }
  const val = { ...db.getSetting(s, DEFAULT_SETTINGS[s]), ...(req.body || {}) };
  db.setSetting(s, val);
  res.json(val);
});
r.get('/impostazioni/email', ufficio, (req, res) => res.json(email.pubblica()));
r.put('/impostazioni/email', admin, (req, res) => res.json(email.salvaConfig(req.body || {})));
r.post('/impostazioni/email/prova', admin, async (req, res) => { await email.invia({ a: req.body?.a, oggetto: 'Prova da Nautilus', testo: 'Il server di posta è configurato correttamente.' }); res.json({ ok: true }); });
// ── Sibill: fatture elettroniche allo SdI, fatture dei fornitori, conti in banca (lib/sibill.js, lib/sdi.js) ──
r.get('/sibill', ufficio, (req, res) => res.json(sibill.pubblica()));
r.put('/sibill', admin, (req, res) => res.json(sibill.salvaConfig(req.body || {})));
r.post('/sibill/prova', admin, async (req, res) => res.json(await sibill.prova()));
r.get('/sibill/conti', admin, async (req, res) => res.json(await sibill.conti()));
r.get('/sdi/da-sistemare', ufficio, (req, res) => res.json(sdi.daSistemare()));
r.post('/sdi/giro', ufficio, async (req, res) => res.json(await sdi.giro()));

// ── Stripe, in sola lettura (lib/stripe.js) ──
r.get('/stripe', ufficio, (req, res) => res.json(stripe.pubblica()));
r.put('/stripe', admin, (req, res) => res.json(stripe.salvaConfig(req.body || {})));
r.post('/stripe/prova', admin, async (req, res) => res.json(await stripe.prova()));
r.post('/stripe/sincronizza', ufficio, async (req, res) => res.json(await stripe.sincronizza()));
r.get('/stripe/riepilogo', ufficio, (req, res) => res.json(stripe.riepilogo(req.query)));
r.get('/stripe/movimenti', ufficio, (req, res) => res.json(stripe.movimenti(req.query)));
r.get('/stripe/movimenti.csv', ufficio, (req, res) => {
  const righe = stripe.movimenti(req.query).map((m) => ({ ...m, data: m.data.slice(0, 10) }));
  res.type('text/csv').attachment('movimenti-stripe.csv').send(report.csv(righe, [['data', 'Data'], ['categoria', 'Tipo'], ['cliente_nome', 'Cliente'], ['descrizione', 'Descrizione'], ['riferimento', 'Riferimento'], ['importo', 'Importo'], ['commissione', 'Commissione'], ['netto', 'Netto'], ['valuta', 'Valuta'], ['esterno_id', 'Id Stripe']]));
});

// ── Banca: movimenti di Revolut e dei conti di Sibill, abbinamento alle fatture (lib/banca.js) ──
r.get('/banca/revolut', ufficio, (req, res) => res.json(require('../lib/revolut').pubblica()));
r.put('/banca/revolut', admin, (req, res) => res.json(require('../lib/revolut').salvaConfig(req.body || {})));
r.post('/banca/revolut/prova', admin, async (req, res) => res.json(await require('../lib/revolut').prova()));
r.get('/banca/movimenti', ufficio, (req, res) => res.json(banca.elenco(req.query)));
r.post('/banca/sincronizza', ufficio, async (req, res) => res.json(await banca.sincronizza()));
r.post('/banca/riabbina', ufficio, (req, res) => res.json(banca.abbinaAperti({ automatico: banca.automaticoAcceso() })));
r.post('/banca/movimenti/:id/conferma', ufficio, (req, res) => res.json(banca.conferma(id(req), req.body || {}, req.utente)));
r.post('/banca/movimenti/:id/annulla', ufficio, (req, res) => res.json(banca.annulla(id(req))));
r.post('/banca/movimenti/:id/ignora', ufficio, (req, res) => res.json(banca.ignora(id(req), req.body?.ignorato !== false)));

// Connettore Nyxa
r.get('/nyxa', ufficio, (req, res) => res.json(nyxa.pubblica()));
r.put('/nyxa', admin, (req, res) => res.json(nyxa.salvaConfig(req.body || {})));
r.post('/nyxa/prova', admin, async (req, res) => res.json(await nyxa.prova()));
r.post('/nyxa/sincronizza', ufficio, async (req, res) => res.json(await nyxa.sincronizza()));

// ── Abbonamenti dei privati e pagamenti online (da Nyxa) ──────────────────────────
const NOME_C = `CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END`;
r.get('/abbonamenti', ufficio, (req, res) => {
  const p = { stato: req.query.stato || null, q: req.query.q ? `%${req.query.q}%` : null, piano: req.query.piano || null, tipo: ['privato', 'azienda'].includes(req.query.tipo) ? req.query.tipo : null };
  const filtroStato = { attivi: "a.stato = 'active'", sospesi: "a.stato IN ('past_due','pending_payment')", disdetta: "a.stato = 'active' AND a.rinnovo_auto = 0", chiusi: "a.stato IN ('cancelled','left','suspended','paused')",
    termine: "a.tipo = 'azienda' AND a.stato = 'active' AND a.rinnovo_auto = 1 AND a.termine_disdetta IS NOT NULL AND substr(a.termine_disdetta, 1, 10) BETWEEN date('now') AND date('now', '+90 days')" }[p.stato] || '1';
  res.json({
    abbonamenti: db.all(`SELECT a.*, ${NOME_C} AS cliente_nome, c.email, c.codice_fiscale, c.cellulare,
        (SELECT COALESCE(SUM(importo),0) FROM pagamenti_online x WHERE x.cliente_id = a.cliente_id AND x.stato = 'paid') AS pagato_totale
      FROM abbonamenti a JOIN clienti c ON c.id = a.cliente_id
      WHERE ${filtroStato} AND (@piano IS NULL OR a.piano = @piano) AND (@tipo IS NULL OR a.tipo = @tipo)
        AND (@q IS NULL OR c.nome LIKE @q OR c.cognome LIKE @q OR c.ragione_sociale LIKE @q OR c.email LIKE @q OR c.codice_fiscale LIKE @q OR c.partita_iva LIKE @q)
      ORDER BY a.stato = 'past_due' DESC, a.stato = 'pending_payment' DESC, a.prossimo_rinnovo LIMIT 5000`, [p]),
    kpi: cassa.kpiAbbonamenti(),
  });
});
r.get('/pagamenti-online', ufficio, (req, res) => {
  const p = { dal: req.query.dal || '0000-01-01', al: `${req.query.al || '9999-12-31'}T99`, stato: req.query.stato || null, soggetto: req.query.soggetto || null, cli: req.query.cliente_id ? Number(req.query.cliente_id) : null };
  res.json(db.all(`SELECT x.*, ${NOME_C} AS cliente_nome, c.codice_fiscale, c.partita_iva, d.numero AS documento_numero, d.sezionale AS documento_sezionale, d.stato AS documento_stato
    FROM pagamenti_online x LEFT JOIN clienti c ON c.id = x.cliente_id LEFT JOIN documenti d ON d.id = x.documento_id
    WHERE COALESCE(x.pagato_il, x.creato_il) BETWEEN @dal AND @al AND (@stato IS NULL OR x.stato = @stato) AND (@soggetto IS NULL OR x.soggetto = @soggetto) AND (@cli IS NULL OR x.cliente_id = @cli)
    ORDER BY COALESCE(x.pagato_il, x.creato_il) DESC LIMIT 5000`, [p]));
});
// Registro degli incassi online (corrispettivi): importi IVA inclusa scorporati con l'aliquota calcolata da Stripe, o con quella indicata se manca.
r.get('/pagamenti-online.csv', ufficio, (req, res) => {
  const aliq = Number(req.query.aliquota ?? 22);
  const righe = db.all(`SELECT substr(x.pagato_il,1,10) AS data, x.descrizione, x.riferimento, ${NOME_C} AS cliente, c.codice_fiscale, c.partita_iva, x.importo, x.iva_aliquota,
      CASE WHEN x.documento_id IS NOT NULL THEN 'fattura ' || d.numero ELSE '' END AS documento
    FROM pagamenti_online x LEFT JOIN clienti c ON c.id = x.cliente_id LEFT JOIN documenti d ON d.id = x.documento_id
    WHERE x.stato = 'paid' AND x.pagato_il BETWEEN ? AND ? ORDER BY x.pagato_il`, [req.query.dal || '0000-01-01', `${req.query.al || '9999-12-31'}T99`])
    .map((x) => { const imp = Math.round((x.importo / (1 + (x.iva_aliquota ?? aliq) / 100)) * 100) / 100; return { ...x, aliquota: x.iva_aliquota ?? aliq, imponibile: imp, iva: Math.round((x.importo - imp) * 100) / 100 }; });
  res.type('text/csv').attachment('incassi-online.csv').send(report.csv(righe, [['data', 'Data'], ['descrizione', 'Descrizione'], ['riferimento', 'Riferimento'], ['cliente', 'Cliente'], ['codice_fiscale', 'Codice fiscale'], ['partita_iva', 'P.IVA'], ['importo', 'Totale'], ['imponibile', 'Imponibile'], ['aliquota', 'Aliquota IVA %'], ['iva', 'IVA'], ['documento', 'Fattura']]));
});
// Fattura per un pagamento online (per esempio un privato che la chiede): bozza con l'importo IVA inclusa scorporato.
r.post('/pagamenti-online/:id/fattura', ufficio, (req, res) => {
  const x = db.get('SELECT * FROM pagamenti_online WHERE id = ?', id(req));
  if (!x) throw errore(404, 'Pagamento non trovato');
  if (x.stato !== 'paid') throw errore(409, 'Si fattura solo un pagamento incassato');
  if (x.documento_id) throw errore(409, 'Questo pagamento ha già la sua fattura');
  if (!x.cliente_id) throw errore(400, 'Il pagamento non è collegato a un cliente: sincronizza Nyxa');
  const d = sdi.daPagamento(x, { aliquota: Number(req.body?.aliquota_perc ?? x.iva_aliquota ?? 22), utenteId: req.utente.id });
  res.status(201).json(d);
});

// Pagamento segnalato perché una fattura c'è già: è la sua, non se ne fa un'altra.
r.post('/pagamenti-online/:id/fatturato', ufficio, (req, res) => {
  const x = db.get('SELECT * FROM pagamenti_online WHERE id = ?', id(req));
  if (!x) throw errore(404, 'Pagamento non trovato');
  if (x.documento_id) throw errore(409, 'Questo pagamento ha già la sua fattura');
  db.update('pagamenti_online', x.id, { fattura_richiesta: 0, fattura_motivo: '' });
  res.json({ ok: true });
});

// ── Cassa e solleciti ──────────────────────────────────────────────────────────────
r.get('/cassa', ufficio, (req, res) => res.json(cassa.riepilogo(req.query)));
r.put('/cassa/saldo', ufficio, (req, res) => res.json(cassa.salvaSaldo(req.body?.importo, req.body?.il)));
r.get('/solleciti', ufficio, (req, res) => res.json(solleciti.daSollecitare()));
r.get('/solleciti/storico', ufficio, (req, res) => res.json(solleciti.storico(req.query)));
r.post('/solleciti', ufficio, async (req, res) => res.status(201).json(await solleciti.sollecita(req.body || {}, req.utente)));
r.post('/solleciti/giro', ufficio, async (req, res) => res.json(await solleciti.giroAutomatico({ forza: true })));

// ── Assistenza ─────────────────────────────────────────────────────────────────────
r.get('/ticket', ufficio, (req, res) => res.json({ ticket: assistenza.elenco(req.query, req.utente), contatori: assistenza.contatori(req.utente), statistiche: assistenza.statistiche() }));
r.get('/ticket/contatori', ufficio, (req, res) => res.json(assistenza.contatori(req.utente)));
r.post('/ticket', ufficio, (req, res) => res.status(201).json(assistenza.crea(req.body || {}, req.utente)));
r.post('/ticket/sincronizza', ufficio, async (req, res) => res.json(await assistenza.daNyxa()));
r.get('/ticket/:id', ufficio, (req, res) => { const t = assistenza.carica(id(req)); if (!t) throw errore(404, 'Ticket non trovato'); res.json(t); });
r.put('/ticket/:id', ufficio, (req, res) => res.json(assistenza.modifica(id(req), req.body || {}, req.utente)));
r.post('/ticket/:id/messaggi', ufficio, async (req, res) => res.status(201).json(await assistenza.rispondi(id(req), req.body || {}, req.utente)));
r.delete('/ticket/:id', admin, (req, res) => { assistenza.elimina(id(req)); res.json({ ok: true }); });

// ── Mailing list (su Nyxa) ─────────────────────────────────────────────────────────
// Gli iscritti sono quelli di Nyxa (consenso dato dal modulo Contatti, disiscrizione in ogni email): qui si scrivono e
// si mandano le mail. Nautilus non tiene copia degli iscritti.
const mx = (p, o) => nyxa.chiama(`/mailing${p}`, o);
r.get('/mailing', ufficio, async (req, res) => {
  const [camp, iscr] = await Promise.all([mx('/campaigns'), mx('/subscribers')]);
  res.json({ campagne: camp.campaigns || [], attivi: camp.active ?? iscr.stats?.active ?? 0, statistiche: iscr.stats || {} });
});
r.get('/mailing/iscritti', ufficio, async (req, res) => res.json(await mx('/subscribers')));
r.delete('/mailing/iscritti/:sid', admin, async (req, res) => res.json(await mx(`/subscribers/${encodeURIComponent(req.params.sid)}`, { method: 'DELETE' })));
r.post('/mailing/campagne', ufficio, async (req, res) => res.status(201).json(await mx('/campaigns', { method: 'POST', body: req.body || {} })));
r.put('/mailing/campagne/:cid', ufficio, async (req, res) => res.json(await mx(`/campaigns/${encodeURIComponent(req.params.cid)}`, { method: 'PUT', body: req.body || {} })));
r.delete('/mailing/campagne/:cid', ufficio, async (req, res) => res.json(await mx(`/campaigns/${encodeURIComponent(req.params.cid)}`, { method: 'DELETE' })));
r.post('/mailing/campagne/:cid/duplica', ufficio, async (req, res) => res.status(201).json(await mx(`/campaigns/${encodeURIComponent(req.params.cid)}/duplicate`, { method: 'POST' })));
r.get('/mailing/campagne/:cid/anteprima', ufficio, async (req, res) => res.json(await mx(`/campaigns/${encodeURIComponent(req.params.cid)}/preview`)));
r.post('/mailing/campagne/:cid/prova', ufficio, async (req, res) => res.json(await mx(`/campaigns/${encodeURIComponent(req.params.cid)}/test`, { method: 'POST', body: { to: req.body?.a } })));
r.post('/mailing/campagne/:cid/invia', admin, async (req, res) => {
  const out = await mx(`/campaigns/${encodeURIComponent(req.params.cid)}/send`, { method: 'POST' });
  db.log('mailing', `Mail inviata a ${out.total} iscritti`, 'info', req.utente.id);
  res.json(out);
});

// Utenti
r.get('/operatori', ufficio, (req, res) => res.json(db.all("SELECT id, nome, username, ruolo, attivo FROM utenti WHERE ruolo <> 'consulente' ORDER BY nome, username")));
// Utenti: si gestiscono in un posto solo per tutte le società (amministratori della principale).
const conAccessi = (u) => ({ ...auth.pubblico(u), accessi: aziende.accessi(u.id) });
const utenteDi = (uid) => db.nelPrincipale(() => db.get('SELECT * FROM utenti WHERE id = ?', uid));
// Senza `accessi`, ruolo e consulente valgono per la società su cui si sta lavorando.
const accessiDa = (req) => (Array.isArray(req.body?.accessi) ? req.body.accessi : [{ azienda_id: req.azienda, ruolo: req.body?.ruolo, consulente_id: req.body?.consulente_id }]);
r.get('/utenti', gruppo, (req, res) => res.json(db.nelPrincipale(() => db.all('SELECT * FROM utenti ORDER BY username')).map(conAccessi)));
r.post('/utenti', gruppo, (req, res) => {
  const lista = accessiDa(req);
  if (!lista.some((a) => a.ruolo)) throw errore(400, 'Scegli almeno una società a cui l\'utente può accedere');
  const principale = lista.find((a) => Number(a.azienda_id) === db.PRINCIPALE && a.ruolo);
  const u = auth.creaUtente({ username: req.body?.username, nome: req.body?.nome, email: req.body?.email, password: req.body?.password, deve_cambiare_password: true,
    ruolo: principale?.ruolo || 'ufficio', consulente_id: Number(principale?.consulente_id) || null, accesso: !!principale });
  try { aziende.impostaAccessi(u.id, lista); } catch (e) { db.nelPrincipale(() => db.run('DELETE FROM utenti WHERE id = ?', u.id)); throw e; }
  const nuovo = conAccessi(utenteDi(u.id));
  res.status(201).json(nuovo);
});
r.put('/utenti/:id', gruppo, (req, res) => {
  const u = utenteDi(id(req));
  if (!u) throw errore(404, 'Utente non trovato');
  const lista = Array.isArray(req.body?.accessi) || req.body?.ruolo ? accessiDa(req) : null;
  const principale = lista?.find((a) => Number(a.azienda_id) === db.PRINCIPALE);
  if (u.id === req.utente.id && ((principale && principale.ruolo !== 'admin') || req.body?.attivo === false)) throw errore(400, 'Non puoi togliere a te stesso il ruolo di amministratore');
  if (lista) aziende.impostaAccessi(u.id, lista);
  db.nelPrincipale(() => {
    db.update('utenti', u.id, { nome: req.body?.nome, email: req.body?.email, attivo: req.body?.attivo });
    if (req.body?.attivo === false) db.run('DELETE FROM sessioni WHERE utente_id = ?', u.id);
  });
  aziende.allineaUtente(u.id);
  res.json(conAccessi(utenteDi(u.id)));
});
r.post('/utenti/:id/password', gruppo, (req, res) => {
  auth.cambiaPassword(id(req), null, req.body?.nuova, { forza: true });
  db.nelPrincipale(() => db.run('UPDATE utenti SET deve_cambiare_password = 1 WHERE id = ?', id(req)));
  res.json({ ok: true });
});

// ── Società ────────────────────────────────────────────────────────────────────────
r.get('/aziende', gruppo, (req, res) => res.json(aziende.elenco({ anche_archiviate: true })));
r.post('/aziende', gruppo, (req, res) => res.status(201).json(aziende.crea(req.body || {})));
r.put('/aziende/:id', gruppo, (req, res) => res.json(aziende.modifica(id(req), req.body || {})));
r.get('/aziende/:id/consulenti', gruppo, (req, res) => { const a = aziende.carica(id(req)); res.json(db.inAzienda(a.id, () => db.all('SELECT id, nome FROM consulenti WHERE attivo = 1 ORDER BY nome'))); });
r.get('/gruppo', gruppo, (req, res) => res.json(aziende.gruppo({ anno: req.query.anno || undefined })));

// Manutenzione
r.get('/registro', ufficio, (req, res) => res.json(db.all('SELECT * FROM registro ORDER BY id DESC LIMIT 300')));
// Con una sola società è il file del database; con più società uno ZIP con tutti gli archivi, nella stessa disposizione di `dati/`.
r.get('/backup', gruppo, (req, res) => {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'nautilus-backup-'));
  const pulisci = () => fs.rm(cartella, { recursive: true, force: true }, () => {});
  const oggi = new Date().toISOString().slice(0, 10);
  try {
    const copie = aziende.elenco({ anche_archiviate: true }).map((a) => {
      const file = path.join(cartella, `${a.id}.db`);
      db.inAzienda(a.id, () => db.run('VACUUM INTO ?', file));
      return { nome: a.principale ? 'nautilus.db' : `aziende/${a.id}.db`, file };
    });
    if (copie.length === 1) return res.download(copie[0].file, `nautilus-${oggi}.db`, pulisci);
    const out = require('../lib/zip').zip(copie.map((c) => ({ nome: c.nome, dati: fs.readFileSync(c.file) })));
    pulisci();
    res.type('application/zip').attachment(`nautilus-${oggi}.zip`).send(out);
  } catch (e) { pulisci(); throw e; }
});
r.post('/import/simpcrm', admin, express.json({ limit: '200mb' }), (req, res) => {
  const file = path.join(os.tmpdir(), `simpcrm-${Date.now()}.db`);
  fs.writeFileSync(file, Buffer.from(String(req.body?.contenuto || ''), 'base64'));
  try { res.json(require('../lib/importaSimpcrm').importa(file)); } finally { fs.rm(file, () => {}); }
});

// ── Piattaforma Nyxa ───────────────────────────────────────────────────────────────
// Il lavoro quotidiano sul pannello admin di Nyxa, da qui: solo le operazioni in elenco (lib/piattaforma.js).
r.use('/piattaforma', ufficio, (req, res, next) => (/\/import(\/preview)?$/.test(req.path) ? express.json({ limit: '8mb' })(req, res, next) : next()));
r.all('/piattaforma/*percorso', ufficio, async (req, res) => {
  const out = await piattaforma.inoltra({ metodo: req.method, percorso: req.path.replace(/^\/piattaforma/, ''), query: req.query, body: req.body, utente: req.utente });
  res.json(out ?? { ok: true });
});

module.exports = r;
