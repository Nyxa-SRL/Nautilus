// Anagrafica clienti: ricerca veloce, scheda completa con storico, doppioni e unione di due schede,
// allineamento con fonti esterne (Nyxa, file CSV, vecchio SimpCRM) senza duplicare.
const db = require('../db');
const { controllaCliente, normalizzaCliente, nomeCliente, datiFatturazioneMancanti } = require('./validazione');

const errore = (status, msg, extra) => Object.assign(new Error(msg), { status, ...extra });
const CAMPI = ['codice', 'tipo', 'ragione_sociale', 'nome', 'cognome', 'partita_iva', 'codice_fiscale', 'codice_destinatario', 'pec',
  'indirizzo', 'cap', 'comune', 'provincia', 'nazione', 'telefono', 'cellulare', 'email', 'stato', 'fonte', 'consulente_id', 'tag', 'note',
  'condizione_pagamento_id', 'split_payment', 'privacy_consenso', 'marketing_consenso', 'nyxa_id', 'codice_esterno', 'prossima_azione', 'prossima_azione_il'];
const STATI = ['lead', 'prospect', 'cliente', 'inattivo'];

const NOME_SQL = "CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END";

// Trattativa `t` del consulente `@mio`: titolare o aggiunto (stessa regola di lib/vendite.js).
const MIA = '(t.consulente_id = @mio OR EXISTS (SELECT 1 FROM trattativa_consulenti tc WHERE tc.trattativa_id = t.id AND tc.consulente_id = @mio))';

const soloCifre = (s) => String(s || '').replace(/\D/g, '');

/**
 * Elenco con filtri: q (nome, P.IVA, CF, email, telefono, comune, tag), stato, tipo, consulente_id, tag, da_ricontattare.
 * Ordinamento: nome | recenti | ultimo_contatto | fatturato.
 */
function elenco(f = {}, utente = null) {
  const where = [];
  const p = {};
  if (f.q) {
    const parole = String(f.q).trim().split(/\s+/).slice(0, 5);
    parole.forEach((w, i) => {
      p[`q${i}`] = `%${w.replace(/[%_]/g, '')}%`;
      const tel = soloCifre(w);
      where.push(`(${NOME_SQL} LIKE @q${i} OR c.ragione_sociale LIKE @q${i} OR c.partita_iva LIKE @q${i} OR c.codice_fiscale LIKE @q${i}
        OR c.email LIKE @q${i} OR c.comune LIKE @q${i} OR c.tag LIKE @q${i} OR c.codice LIKE @q${i}
        ${tel.length >= 4 ? `OR replace(replace(c.telefono,' ',''),'+39','') LIKE '%${tel}%' OR replace(replace(c.cellulare,' ',''),'+39','') LIKE '%${tel}%'` : ''})`);
    });
  }
  if (f.stato && STATI.includes(f.stato)) { where.push('c.stato = @stato'); p.stato = f.stato; }
  if (f.tipo) { where.push('c.tipo = @tipo'); p.tipo = f.tipo; }
  if (f.nyxa_id) { where.push('c.nyxa_id = @nyxa'); p.nyxa = String(f.nyxa_id); }
  if (f.nyxa) where.push("c.nyxa_id IS NOT NULL AND c.nyxa_id <> ''");
  if (f.consulente_id) { where.push('c.consulente_id = @cons'); p.cons = Number(f.consulente_id); }
  if (f.tag) { where.push("(',' || c.tag || ',') LIKE @tag"); p.tag = `%,${String(f.tag).trim()},%`; }
  if (f.da_ricontattare) where.push("c.prossima_azione_il IS NOT NULL AND c.prossima_azione_il <= date('now')");
  if (f.dati_incompleti) where.push("(c.indirizzo = '' OR (c.partita_iva = '' AND c.codice_fiscale = ''))");
  if (utente?.ruolo === 'consulente') { where.push(`(c.consulente_id = @mio OR EXISTS (SELECT 1 FROM trattative t WHERE t.cliente_id = c.id AND ${MIA}))`); p.mio = utente.consulente_id || -1; }
  const ordine = {
    nome: `${NOME_SQL} COLLATE NOCASE`, recenti: 'c.creato_il DESC', ultimo_contatto: 'c.ultimo_contatto IS NULL, c.ultimo_contatto DESC',
    fatturato: 'fatturato DESC',
  }[f.ordine] || `${NOME_SQL} COLLATE NOCASE`;
  const limite = Math.min(Number(f.limite) || 200, 1000);
  const offset = Math.max(Number(f.offset) || 0, 0);
  const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const righe = db.all(`SELECT c.*, ${NOME_SQL} AS nome_visualizzato, k.nome AS consulente_nome,
      (SELECT COALESCE(SUM(CASE WHEN d.tipo = 'nota_credito' THEN -d.imponibile ELSE d.imponibile END),0) FROM documenti d WHERE d.cliente_id = c.id AND d.tipo IN ('fattura','nota_credito') AND d.stato = 'emesso') AS fatturato,
      (SELECT COALESCE(SUM(s.importo),0) FROM scadenze s JOIN documenti d ON d.id = s.documento_id WHERE d.cliente_id = c.id AND s.pagato_il IS NULL AND s.data < date('now')) AS scaduto
    FROM clienti c LEFT JOIN consulenti k ON k.id = c.consulente_id ${sqlWhere} ORDER BY ${ordine} LIMIT ${limite} OFFSET ${offset}`, [p]);
  const totale = db.get(`SELECT COUNT(*) AS n FROM clienti c ${sqlWhere}`, [p]).n;
  return { clienti: righe, totale };
}

function scheda(id, utente = null) {
  const c = db.get(`SELECT c.*, ${NOME_SQL} AS nome_visualizzato, k.nome AS consulente_nome FROM clienti c LEFT JOIN consulenti k ON k.id = c.consulente_id WHERE c.id = ?`, id);
  if (!c) return null;
  controllaAccesso(c, utente);
  // Un venditore vede il cliente, non le trattative dei colleghi: chi le segue lo sa solo l'ufficio.
  const mio = utente?.ruolo === 'consulente' ? utente.consulente_id || -1 : null;
  c.referenti = db.all('SELECT * FROM referenti WHERE cliente_id = ? ORDER BY nome', id);
  c.attivita = db.all('SELECT a.*, u.nome AS utente_nome FROM attivita a LEFT JOIN utenti u ON u.id = a.utente_id LEFT JOIN trattative t ON t.id = a.trattativa_id WHERE a.cliente_id = @id AND (@mio IS NULL OR a.trattativa_id IS NULL OR ' + MIA + ') ORDER BY a.creato_il DESC, a.id DESC LIMIT 200', [{ id, mio }]);
  c.appuntamenti = db.all(`SELECT a.*, (SELECT group_concat(k.nome, ', ') FROM appuntamento_consulenti ac JOIN consulenti k ON k.id = ac.consulente_id WHERE ac.appuntamento_id = a.id) AS consulenti
    FROM appuntamenti a WHERE a.cliente_id = ? ORDER BY a.inizio DESC`, id);
  c.documenti = db.all("SELECT id, tipo, sezionale, numero, data, stato, stato_sdi, totale, da_pagare FROM documenti WHERE cliente_id = ? ORDER BY data DESC, id DESC", id);
  c.trattative = db.all(`SELECT t.* FROM trattative t WHERE t.cliente_id = @id AND (@mio IS NULL OR ${MIA}) ORDER BY t.aggiornato_il DESC`, [{ id, mio }]);
  c.followup = db.all("SELECT * FROM followup WHERE cliente_id = ? ORDER BY data_prevista", id);
  c.scadenze = db.all(`SELECT s.*, d.tipo, d.numero, d.sezionale FROM scadenze s JOIN documenti d ON d.id = s.documento_id WHERE d.cliente_id = ? ORDER BY s.data`, id);
  const fatt = db.get(`SELECT COALESCE(SUM(CASE WHEN tipo = 'nota_credito' THEN -imponibile ELSE imponibile END),0) AS totale,
      COALESCE(SUM(CASE WHEN tipo = 'fattura' AND data >= date('now','start of year') THEN imponibile ELSE 0 END),0) AS anno
    FROM documenti WHERE cliente_id = ? AND tipo IN ('fattura','nota_credito') AND stato = 'emesso'`, id);
  c.statistiche = {
    fatturato: fatt.totale, fatturato_anno: fatt.anno,
    da_incassare: c.scadenze.filter((s) => !s.pagato_il).reduce((t, s) => t + s.importo, 0),
    scaduto: c.scadenze.filter((s) => !s.pagato_il && s.data < new Date().toISOString().slice(0, 10)).reduce((t, s) => t + s.importo, 0),
    appuntamenti: c.appuntamenti.length, vendite: c.appuntamenti.filter((a) => a.venduto).length,
  };
  c.dati_mancanti = datiFatturazioneMancanti(c);
  c.doppioni = mio === null ? possibiliDoppioni(c).filter((d) => d.id !== c.id) : [];
  return c;
}

/** Un venditore lavora con i suoi clienti e con quelli delle trattative in cui c'è. */
function controllaAccesso(c, utente) {
  if (utente?.ruolo !== 'consulente') return;
  const mio = utente.consulente_id || -1;
  if (c.consulente_id !== mio && !db.get(`SELECT 1 FROM trattative t WHERE t.cliente_id = @id AND ${MIA}`, [{ id: c.id, mio }])) throw errore(403, 'Questo cliente è assegnato a un altro consulente');
}

function prossimoCodice() {
  const r = db.get("SELECT MAX(CAST(substr(codice, 2) AS INTEGER)) AS n FROM clienti WHERE codice GLOB 'C[0-9]*'");
  return `C${String((r?.n || 0) + 1).padStart(5, '0')}`;
}

/** Possibili doppioni: stessa P.IVA, stesso CF, stessa email/telefono o nome quasi uguale. */
function possibiliDoppioni(c) {
  const cond = [];
  const p = {};
  if (c.partita_iva) { cond.push('partita_iva = @piva'); p.piva = c.partita_iva; }
  if (c.codice_fiscale) { cond.push('codice_fiscale = @cf'); p.cf = c.codice_fiscale; }
  if (c.email) { cond.push('lower(email) = lower(@email)'); p.email = c.email; }
  const tel = soloCifre(c.cellulare || c.telefono).replace(/^39(?=\d{9,10}$)/, '');
  if (tel.length >= 8) { cond.push(`(replace(replace(replace(cellulare,' ',''),'+39',''),'-','') = @tel OR replace(replace(replace(telefono,' ',''),'+39',''),'-','') = @tel)`); p.tel = tel; }
  const nome = nomeCliente(c);
  if (nome.length >= 4) { cond.push(`lower(${NOME_SQL.replace(/c\./g, '')}) = lower(@nome)`); p.nome = nome; }
  if (!cond.length) return [];
  return db.all(`SELECT id, codice, tipo, ragione_sociale, nome, cognome, partita_iva, codice_fiscale, email, comune FROM clienti WHERE ${cond.join(' OR ')} LIMIT 10`, [p])
    .map((d) => ({ ...d, nome_visualizzato: nomeCliente(d) }));
}

/** Per un venditore i clienti dei colleghi si contano ma non si mostrano. */
function doppioniPer(lista, utente) {
  if (utente?.ruolo !== 'consulente') return { visibili: lista, nascosti: 0 };
  const visibili = lista.filter((d) => { try { controllaAccesso(db.get('SELECT id, consulente_id FROM clienti WHERE id = ?', d.id), utente); return true; } catch { return false; } });
  return { visibili, nascosti: lista.length - visibili.length };
}

function prepara(input, esistente = {}) {
  const dati = normalizzaCliente(Object.fromEntries(CAMPI.filter((k) => input[k] !== undefined).map((k) => [k, input[k]])));
  const unito = { ...esistente, ...dati };
  if (unito.tipo === 'privato' && !unito.ragione_sociale) dati.ragione_sociale = `${unito.cognome || ''} ${unito.nome || ''}`.trim();
  if (dati.tag !== undefined) dati.tag = [...new Set(String(dati.tag).split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))].join(',');
  if (dati.consulente_id === '') dati.consulente_id = null;
  if (dati.condizione_pagamento_id === '') dati.condizione_pagamento_id = null;
  const { errori, avvisi } = controllaCliente({ ...unito, ...dati });
  if (Object.keys(errori).length) throw errore(400, Object.values(errori)[0], { campi: errori });
  return { dati, avvisi };
}

function crea(input, utente = null) {
  const { dati, avvisi } = prepara({ stato: 'lead', ...input });
  // L'ufficio può creare lo stesso una scheda simile; un venditore no, se il cliente è di un collega.
  if (!input.ignora_doppioni || utente?.ruolo === 'consulente') {
    const doppi = possibiliDoppioni(dati);
    if (doppi.length && !(input.ignora_doppioni && !doppioniPer(doppi, utente).nascosti)) {
      const { visibili, nascosti } = doppioniPer(doppi, utente);
      throw errore(409, nascosti ? 'Questo cliente è già in anagrafica ed è seguito da un altro venditore: chiedi all\'ufficio' : 'Esiste già un cliente simile', { doppioni: visibili, bloccato: nascosti > 0 });
    }
  }
  if (utente?.ruolo === 'consulente') dati.consulente_id = utente.consulente_id;
  if (!dati.codice) dati.codice = prossimoCodice();
  const id = db.insert('clienti', dati, CAMPI);
  db.insert('attivita', { cliente_id: id, tipo: 'sistema', testo: 'Scheda creata', utente_id: utente?.id || null });
  return { cliente: scheda(id), avvisi };
}

function modifica(id, input, utente = null) {
  const esistente = db.get('SELECT * FROM clienti WHERE id = ?', id);
  if (!esistente) throw errore(404, 'Cliente non trovato');
  controllaAccesso(esistente, utente);
  const { dati, avvisi } = prepara(input, esistente);
  if (utente?.ruolo === 'consulente') delete dati.consulente_id; // l'assegnazione la cambia l'ufficio, o il passaggio di una trattativa
  if (dati.stato && dati.stato !== esistente.stato) db.insert('attivita', { cliente_id: id, tipo: 'sistema', testo: `Stato: ${esistente.stato} → ${dati.stato}`, utente_id: utente?.id || null });
  db.update('clienti', id, { ...dati, aggiornato_il: new Date().toISOString() }, [...CAMPI, 'aggiornato_il']);
  return { cliente: scheda(id), avvisi };
}

function elimina(id) {
  const docs = db.get("SELECT COUNT(*) AS n FROM documenti WHERE cliente_id = ? AND stato <> 'bozza' AND tipo IN ('fattura','nota_credito')", id).n;
  if (docs) throw errore(409, 'Il cliente ha fatture emesse: non si elimina (obbligo di conservazione). Mettilo «inattivo».');
  db.run('DELETE FROM clienti WHERE id = ?', id);
}

/** Unisce `daId` dentro `inId`: sposta storico, documenti, appuntamenti; i campi vuoti si completano. */
function unisci(inId, daId, utente = null) {
  if (Number(inId) === Number(daId)) throw errore(400, 'Scegli due clienti diversi');
  return db.tx(() => {
    const a = db.get('SELECT * FROM clienti WHERE id = ?', inId);
    const b = db.get('SELECT * FROM clienti WHERE id = ?', daId);
    if (!a || !b) throw errore(404, 'Cliente non trovato');
    const patch = {};
    for (const k of CAMPI) if ((a[k] === '' || a[k] == null) && b[k] !== '' && b[k] != null && k !== 'nyxa_id') patch[k] = b[k];
    if (b.tag) patch.tag = [...new Set(`${a.tag},${b.tag}`.split(',').filter(Boolean))].join(',');
    if (b.note && a.note !== b.note) patch.note = [a.note, b.note].filter(Boolean).join('\n---\n');
    for (const t of ['referenti', 'attivita', 'appuntamenti', 'documenti', 'trattative', 'followup']) db.run(`UPDATE ${t} SET cliente_id = ? WHERE cliente_id = ?`, [inId, daId]);
    const nyxa = b.nyxa_id && !a.nyxa_id ? b.nyxa_id : null;
    db.run('DELETE FROM clienti WHERE id = ?', daId);
    if (nyxa) patch.nyxa_id = nyxa;
    if (!a.sibill_id && b.sibill_id) Object.assign(patch, { sibill_id: b.sibill_id, sibill_errore: '' });
    db.update('clienti', inId, { ...patch, aggiornato_il: new Date().toISOString() });
    db.insert('attivita', { cliente_id: inId, tipo: 'sistema', testo: `Unita la scheda di ${nomeCliente(b)} (${b.codice})`, utente_id: utente?.id || null });
    return scheda(inId);
  });
}

/**
 * Crea o completa un cliente da una fonte esterna. Si riconosce dall'id esterno, poi P.IVA, CF, codice dell'altro programma.
 * Sovrascrive solo i campi vuoti (i dati curati a mano in Nautilus vincono). → 'nuovo' | 'aggiornato' | 'invariato'
 */
function unisciDaFonteEsterna(input, fonte) {
  const dati = normalizzaCliente(Object.fromEntries(Object.entries(input).filter(([k, v]) => CAMPI.includes(k) && v !== '' && v != null)));
  let es = null;
  if (dati.nyxa_id) es = db.get('SELECT * FROM clienti WHERE nyxa_id = ?', dati.nyxa_id);
  if (!es && dati.partita_iva) es = db.get('SELECT * FROM clienti WHERE partita_iva = ?', dati.partita_iva);
  if (!es && dati.codice_fiscale) es = db.get('SELECT * FROM clienti WHERE codice_fiscale = ?', dati.codice_fiscale);
  if (!es && dati.codice_esterno) es = db.get('SELECT * FROM clienti WHERE codice_esterno = ?', dati.codice_esterno);
  if (!es && !dati.partita_iva && !dati.codice_fiscale && dati.ragione_sociale) es = db.get('SELECT * FROM clienti WHERE lower(ragione_sociale) = lower(?)', dati.ragione_sociale);
  // Un privato di Nyxa con la stessa P.IVA o CF di un altro account Nyxa ha una scheda sua: abbonamento, pagamenti e fatture seguono l'account.
  if (es?.nyxa_id && dati.nyxa_id?.startsWith('u:') && es.nyxa_id !== dati.nyxa_id) es = null;
  // I dati esterni possono essere sporchi: quelli che non passano i controlli si lasciano fuori invece di scartare la scheda.
  const { errori } = controllaCliente({ tipo: 'azienda', ...es, ...dati });
  for (const k of Object.keys(errori)) if (k !== 'ragione_sociale' && k !== 'nome') delete dati[k];
  if (!es) {
    if (!dati.ragione_sociale && !dati.nome && !dati.cognome) return 'invariato';
    dati.codice = prossimoCodice();
    dati.fonte = dati.fonte || fonte;
    dati.stato = dati.stato || 'cliente';
    const id = db.insert('clienti', dati, CAMPI);
    db.insert('attivita', { cliente_id: id, tipo: 'sistema', testo: `Importato da ${fonte}` });
    return 'nuovo';
  }
  const patch = {};
  for (const [k, v] of Object.entries(dati)) if ((es[k] === '' || es[k] == null) && k !== 'codice' && k !== 'stato') patch[k] = v;
  if (!Object.keys(patch).length) return 'invariato';
  db.update('clienti', es.id, { ...patch, aggiornato_il: new Date().toISOString() }, [...CAMPI, 'aggiornato_il']);
  return 'aggiornato';
}

function aggiungiAttivita(clienteId, input, utente) {
  if (!String(input.testo || '').trim()) throw errore(400, 'Scrivi qualcosa');
  const tipo = ['nota', 'chiamata', 'email', 'incontro', 'promemoria'].includes(input.tipo) ? input.tipo : 'nota';
  const id = db.insert('attivita', { cliente_id: clienteId || null, tipo, testo: String(input.testo).trim(), scadenza: input.scadenza || null, colore: input.colore || '', utente_id: utente?.id || null });
  if (clienteId && ['chiamata', 'email', 'incontro'].includes(tipo)) db.run("UPDATE clienti SET ultimo_contatto = datetime('now') WHERE id = ?", clienteId);
  return db.get('SELECT * FROM attivita WHERE id = ?', id);
}

const tags = () => [...new Set(db.all("SELECT tag FROM clienti WHERE tag <> ''").flatMap((r) => r.tag.split(',')))].sort();

module.exports = { elenco, scheda, crea, modifica, elimina, unisci, unisciDaFonteEsterna, possibiliDoppioni, aggiungiAttivita, doppioniPer, controllaAccesso, tags, CAMPI, STATI, NOME_SQL };
