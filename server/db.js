// Database locale di Nautilus (SQLite integrato in Node, `node:sqlite`: niente moduli nativi da compilare su Windows).
// Il file sta in `dati/nautilus.db` (o in NAUTILUS_DB). Lo schema si aggiorna da solo con le migrazioni qui sotto:
// ogni migrazione gira una volta sola, in ordine, e il numero raggiunto resta in `PRAGMA user_version`.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.NAUTILUS_DATA || path.join(__dirname, '..', 'dati');
const DB_FILE = process.env.NAUTILUS_DB || path.join(DATA_DIR, 'nautilus.db');

const MIGRATIONS = [
  // 1 — schema iniziale
  `
  CREATE TABLE impostazioni (chiave TEXT PRIMARY KEY, valore TEXT NOT NULL);

  CREATE TABLE utenti (
    id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, nome TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', ruolo TEXT NOT NULL DEFAULT 'ufficio' CHECK (ruolo IN ('admin','ufficio','consulente')),
    consulente_id INTEGER REFERENCES consulenti(id) ON DELETE SET NULL,
    password_hash TEXT NOT NULL, attivo INTEGER NOT NULL DEFAULT 1, deve_cambiare_password INTEGER NOT NULL DEFAULT 0,
    creato_il TEXT NOT NULL DEFAULT (datetime('now')), ultimo_accesso TEXT
  );
  CREATE TABLE sessioni (token_hash TEXT PRIMARY KEY, utente_id INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE, scade_il TEXT NOT NULL);

  CREATE TABLE posizioni (
    id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE COLLATE NOCASE,
    provvigione_perc REAL NOT NULL DEFAULT 0,       -- sul venduto personale
    provvigione_resp_perc REAL NOT NULL DEFAULT 0   -- override sul venduto dei collaboratori diretti
  );
  CREATE TABLE consulenti (
    id INTEGER PRIMARY KEY, nome TEXT NOT NULL, posizione_id INTEGER REFERENCES posizioni(id) ON DELETE SET NULL,
    responsabile_id INTEGER REFERENCES consulenti(id) ON DELETE SET NULL,
    telefono TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', codice_fiscale TEXT NOT NULL DEFAULT '',
    residenza TEXT NOT NULL DEFAULT '', provvigione_perc REAL, colore TEXT NOT NULL DEFAULT '',
    attivo INTEGER NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT '', creato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE condizioni_pagamento (
    id INTEGER PRIMARY KEY, nome TEXT NOT NULL, modalita TEXT NOT NULL DEFAULT 'MP05',
    rate TEXT NOT NULL DEFAULT '[{"giorni":0,"fine_mese":false,"perc":100}]', attiva INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE aliquote (
    id INTEGER PRIMARY KEY, codice TEXT NOT NULL UNIQUE, descrizione TEXT NOT NULL, percentuale REAL NOT NULL,
    natura TEXT NOT NULL DEFAULT '', riferimento_normativo TEXT NOT NULL DEFAULT '', attiva INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE articoli (
    id INTEGER PRIMARY KEY, codice TEXT NOT NULL DEFAULT '', descrizione TEXT NOT NULL, um TEXT NOT NULL DEFAULT '',
    prezzo REAL NOT NULL DEFAULT 0, aliquota_id INTEGER REFERENCES aliquote(id), attivo INTEGER NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE clienti (
    id INTEGER PRIMARY KEY, codice TEXT NOT NULL DEFAULT '',
    tipo TEXT NOT NULL DEFAULT 'privato' CHECK (tipo IN ('privato','azienda','pa')),
    ragione_sociale TEXT NOT NULL DEFAULT '', nome TEXT NOT NULL DEFAULT '', cognome TEXT NOT NULL DEFAULT '',
    partita_iva TEXT NOT NULL DEFAULT '', codice_fiscale TEXT NOT NULL DEFAULT '',
    codice_destinatario TEXT NOT NULL DEFAULT '', pec TEXT NOT NULL DEFAULT '',
    indirizzo TEXT NOT NULL DEFAULT '', cap TEXT NOT NULL DEFAULT '', comune TEXT NOT NULL DEFAULT '',
    provincia TEXT NOT NULL DEFAULT '', nazione TEXT NOT NULL DEFAULT 'IT',
    telefono TEXT NOT NULL DEFAULT '', cellulare TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
    stato TEXT NOT NULL DEFAULT 'lead' CHECK (stato IN ('lead','prospect','cliente','inattivo')),
    fonte TEXT NOT NULL DEFAULT '', consulente_id INTEGER REFERENCES consulenti(id) ON DELETE SET NULL,
    tag TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    condizione_pagamento_id INTEGER REFERENCES condizioni_pagamento(id) ON DELETE SET NULL,
    split_payment INTEGER NOT NULL DEFAULT 0, privacy_consenso INTEGER NOT NULL DEFAULT 0, marketing_consenso INTEGER NOT NULL DEFAULT 0,
    nyxa_id TEXT, easyfatt_codice TEXT NOT NULL DEFAULT '',
    ultimo_contatto TEXT, prossima_azione TEXT, prossima_azione_il TEXT,
    creato_il TEXT NOT NULL DEFAULT (datetime('now')), aggiornato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX clienti_piva ON clienti(partita_iva);
  CREATE INDEX clienti_cf ON clienti(codice_fiscale);
  CREATE UNIQUE INDEX clienti_nyxa ON clienti(nyxa_id) WHERE nyxa_id IS NOT NULL;

  CREATE TABLE referenti (
    id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES clienti(id) ON DELETE CASCADE,
    nome TEXT NOT NULL, ruolo TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', telefono TEXT NOT NULL DEFAULT ''
  );

  -- Diario del cliente e promemoria (con o senza cliente)
  CREATE TABLE attivita (
    id INTEGER PRIMARY KEY, cliente_id INTEGER REFERENCES clienti(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL DEFAULT 'nota' CHECK (tipo IN ('nota','chiamata','email','incontro','promemoria','sistema')),
    testo TEXT NOT NULL, scadenza TEXT, fatto INTEGER NOT NULL DEFAULT 0, colore TEXT NOT NULL DEFAULT '',
    utente_id INTEGER REFERENCES utenti(id) ON DELETE SET NULL, creato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX attivita_cliente ON attivita(cliente_id, creato_il);

  CREATE TABLE appuntamenti (
    id INTEGER PRIMARY KEY, cliente_id INTEGER REFERENCES clienti(id) ON DELETE SET NULL,
    titolo TEXT NOT NULL DEFAULT '', tipologia TEXT NOT NULL DEFAULT 'Dimostrazione',
    inizio TEXT NOT NULL, fine TEXT, luogo TEXT NOT NULL DEFAULT '',
    stato TEXT NOT NULL DEFAULT 'programmato' CHECK (stato IN ('programmato','concluso','da_richiamare','non_richiamare','annullato')),
    venduto INTEGER NOT NULL DEFAULT 0, importo_venduto REAL NOT NULL DEFAULT 0,
    nominativi_raccolti INTEGER NOT NULL DEFAULT 0, appuntamenti_personali INTEGER NOT NULL DEFAULT 0,
    data_richiamo TEXT, includi_report INTEGER NOT NULL DEFAULT 1, esito TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    creato_da INTEGER REFERENCES utenti(id) ON DELETE SET NULL,
    creato_il TEXT NOT NULL DEFAULT (datetime('now')), aggiornato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX appuntamenti_inizio ON appuntamenti(inizio);
  CREATE TABLE appuntamento_consulenti (
    appuntamento_id INTEGER NOT NULL REFERENCES appuntamenti(id) ON DELETE CASCADE,
    consulente_id INTEGER NOT NULL REFERENCES consulenti(id) ON DELETE CASCADE,
    PRIMARY KEY (appuntamento_id, consulente_id)
  );

  CREATE TABLE followup (
    id INTEGER PRIMARY KEY, appuntamento_id INTEGER REFERENCES appuntamenti(id) ON DELETE CASCADE,
    cliente_id INTEGER REFERENCES clienti(id) ON DELETE CASCADE, numero INTEGER NOT NULL, descrizione TEXT NOT NULL DEFAULT '',
    data_prevista TEXT NOT NULL, stato TEXT NOT NULL DEFAULT 'da_fare' CHECK (stato IN ('da_fare','fatto','saltato')),
    note TEXT NOT NULL DEFAULT '', chiuso_il TEXT, UNIQUE (appuntamento_id, numero)
  );
  CREATE INDEX followup_data ON followup(stato, data_prevista);

  CREATE TABLE trattative (
    id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES clienti(id) ON DELETE CASCADE,
    titolo TEXT NOT NULL, valore REAL NOT NULL DEFAULT 0,
    fase TEXT NOT NULL DEFAULT 'nuova' CHECK (fase IN ('nuova','contattato','proposta','negoziazione','vinta','persa')),
    probabilita INTEGER NOT NULL DEFAULT 10, consulente_id INTEGER REFERENCES consulenti(id) ON DELETE SET NULL,
    chiusura_prevista TEXT, motivo_perdita TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    creato_il TEXT NOT NULL DEFAULT (datetime('now')), aggiornato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE documenti (
    id INTEGER PRIMARY KEY,
    tipo TEXT NOT NULL CHECK (tipo IN ('preventivo','proforma','fattura','nota_credito')),
    sezionale TEXT NOT NULL DEFAULT '', anno INTEGER, numero INTEGER, data TEXT NOT NULL,
    stato TEXT NOT NULL DEFAULT 'bozza' CHECK (stato IN ('bozza','emesso','annullato','accettato','rifiutato')),
    cliente_id INTEGER REFERENCES clienti(id) ON DELETE SET NULL, cliente TEXT NOT NULL DEFAULT '{}',
    causale TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', note_interne TEXT NOT NULL DEFAULT '',
    condizione_pagamento_id INTEGER REFERENCES condizioni_pagamento(id) ON DELETE SET NULL, modalita_pagamento TEXT NOT NULL DEFAULT 'MP05',
    split_payment INTEGER NOT NULL DEFAULT 0, bollo REAL NOT NULL DEFAULT 0,
    imponibile REAL NOT NULL DEFAULT 0, iva REAL NOT NULL DEFAULT 0, totale REAL NOT NULL DEFAULT 0, da_pagare REAL NOT NULL DEFAULT 0,
    documento_origine_id INTEGER REFERENCES documenti(id) ON DELETE SET NULL,
    trattativa_id INTEGER REFERENCES trattative(id) ON DELETE SET NULL, appuntamento_id INTEGER REFERENCES appuntamenti(id) ON DELETE SET NULL,
    stato_sdi TEXT NOT NULL DEFAULT 'non_applicabile' CHECK (stato_sdi IN ('non_applicabile','da_inviare','esportato','inviato','consegnato','mancata_consegna','scartato','accettato','rifiutato','decorrenza_termini')),
    sdi_nome_file TEXT, sdi_identificativo TEXT, sdi_progressivo INTEGER,
    easyfatt_esportato_il TEXT, email_inviata_il TEXT, nyxa_ref TEXT,
    creato_da INTEGER REFERENCES utenti(id) ON DELETE SET NULL,
    creato_il TEXT NOT NULL DEFAULT (datetime('now')), aggiornato_il TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (tipo, sezionale, anno, numero)
  );
  CREATE INDEX documenti_cliente ON documenti(cliente_id);
  CREATE UNIQUE INDEX documenti_nyxa ON documenti(nyxa_ref) WHERE nyxa_ref IS NOT NULL;

  CREATE TABLE documento_righe (
    id INTEGER PRIMARY KEY, documento_id INTEGER NOT NULL REFERENCES documenti(id) ON DELETE CASCADE, ordine INTEGER NOT NULL DEFAULT 0,
    articolo_id INTEGER REFERENCES articoli(id) ON DELETE SET NULL, codice TEXT NOT NULL DEFAULT '', descrizione TEXT NOT NULL,
    quantita REAL NOT NULL DEFAULT 1, um TEXT NOT NULL DEFAULT '', prezzo REAL NOT NULL DEFAULT 0, sconto_perc REAL NOT NULL DEFAULT 0,
    aliquota_perc REAL NOT NULL DEFAULT 22, natura TEXT NOT NULL DEFAULT '', riferimento_normativo TEXT NOT NULL DEFAULT '',
    totale REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE fatture_ricevute (
    id INTEGER PRIMARY KEY, fornitore TEXT NOT NULL, fornitore_piva TEXT NOT NULL DEFAULT '', fornitore_cf TEXT NOT NULL DEFAULT '',
    tipo_documento TEXT NOT NULL DEFAULT 'TD01', numero TEXT NOT NULL, data TEXT NOT NULL,
    imponibile REAL NOT NULL DEFAULT 0, iva REAL NOT NULL DEFAULT 0, totale REAL NOT NULL DEFAULT 0, valuta TEXT NOT NULL DEFAULT 'EUR',
    causale TEXT NOT NULL DEFAULT '', righe TEXT NOT NULL DEFAULT '[]', riepilogo TEXT NOT NULL DEFAULT '[]',
    sdi_identificativo TEXT, nome_file TEXT NOT NULL DEFAULT '', xml TEXT NOT NULL, impronta TEXT NOT NULL UNIQUE,
    categoria TEXT NOT NULL DEFAULT '', registrata INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
    origine TEXT NOT NULL DEFAULT 'manuale', ricevuta_il TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE scadenze (
    id INTEGER PRIMARY KEY, direzione TEXT NOT NULL CHECK (direzione IN ('entrata','uscita')),
    documento_id INTEGER REFERENCES documenti(id) ON DELETE CASCADE,
    fattura_ricevuta_id INTEGER REFERENCES fatture_ricevute(id) ON DELETE CASCADE,
    data TEXT NOT NULL, importo REAL NOT NULL, modalita TEXT NOT NULL DEFAULT 'MP05',
    pagato_il TEXT, note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX scadenze_data ON scadenze(pagato_il, data);

  CREATE TABLE notifiche_sdi (
    id INTEGER PRIMARY KEY, documento_id INTEGER REFERENCES documenti(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL, nome_file TEXT NOT NULL UNIQUE, sdi_identificativo TEXT, data TEXT, messaggio TEXT NOT NULL DEFAULT '',
    ricevuta_il TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE provvigioni (
    id INTEGER PRIMARY KEY, consulente_id INTEGER NOT NULL REFERENCES consulenti(id) ON DELETE CASCADE,
    appuntamento_id INTEGER REFERENCES appuntamenti(id) ON DELETE CASCADE,
    ruolo TEXT NOT NULL CHECK (ruolo IN ('diretta','responsabile')), base REAL NOT NULL, perc REAL NOT NULL, importo REAL NOT NULL,
    maturata_il TEXT NOT NULL, liquidata_il TEXT, UNIQUE (appuntamento_id, consulente_id, ruolo)
  );

  CREATE TABLE registro (
    id INTEGER PRIMARY KEY, area TEXT NOT NULL, messaggio TEXT NOT NULL, livello TEXT NOT NULL DEFAULT 'info',
    utente_id INTEGER, il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 2 — parte dietro Nyxa: abbonamenti dei privati, pagamenti online, solleciti, assistenza
  `
  CREATE TABLE abbonamenti (
    id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES clienti(id) ON DELETE CASCADE,
    nyxa_id TEXT NOT NULL UNIQUE, piano TEXT NOT NULL DEFAULT '', periodo TEXT NOT NULL DEFAULT 'monthly',
    stato TEXT NOT NULL DEFAULT 'active', pagante INTEGER NOT NULL DEFAULT 1, prezzo REAL NOT NULL DEFAULT 0,
    rinnovo_auto INTEGER NOT NULL DEFAULT 1, pagato_fino TEXT, prossimo_rinnovo TEXT, prossimo_importo REAL NOT NULL DEFAULT 0,
    in_ritardo_dal TEXT, prossimo_tentativo TEXT, chiusura_il TEXT, tentativi_falliti INTEGER NOT NULL DEFAULT 0,
    iniziato_il TEXT, disdetto_il TEXT, tipo_prezzo TEXT NOT NULL DEFAULT '', ultimo_sollecito_il TEXT,
    aggiornato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX abbonamenti_stato ON abbonamenti(stato);

  CREATE TABLE pagamenti_online (
    id INTEGER PRIMARY KEY, nyxa_id TEXT NOT NULL UNIQUE, cliente_id INTEGER REFERENCES clienti(id) ON DELETE SET NULL,
    soggetto TEXT NOT NULL DEFAULT '', tipo TEXT NOT NULL DEFAULT '', descrizione TEXT NOT NULL DEFAULT '',
    importo REAL NOT NULL DEFAULT 0, stato TEXT NOT NULL DEFAULT 'pending', fornitore TEXT NOT NULL DEFAULT '', riferimento TEXT NOT NULL DEFAULT '',
    creato_il TEXT, pagato_il TEXT, nyxa_fattura_id TEXT, documento_id INTEGER REFERENCES documenti(id) ON DELETE SET NULL,
    aggiornato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX pagamenti_online_data ON pagamenti_online(pagato_il);

  CREATE TABLE solleciti (
    id INTEGER PRIMARY KEY, cliente_id INTEGER REFERENCES clienti(id) ON DELETE CASCADE,
    documento_id INTEGER REFERENCES documenti(id) ON DELETE CASCADE, abbonamento_id INTEGER REFERENCES abbonamenti(id) ON DELETE CASCADE,
    canale TEXT NOT NULL DEFAULT 'nyxa' CHECK (canale IN ('nyxa','email','telefono')), automatico INTEGER NOT NULL DEFAULT 0,
    importo REAL NOT NULL DEFAULT 0, esito TEXT NOT NULL DEFAULT 'inviato', nota TEXT NOT NULL DEFAULT '',
    utente_id INTEGER REFERENCES utenti(id) ON DELETE SET NULL, il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX solleciti_documento ON solleciti(documento_id);

  CREATE TABLE ticket (
    id INTEGER PRIMARY KEY, numero INTEGER NOT NULL UNIQUE, oggetto TEXT NOT NULL DEFAULT '',
    stato TEXT NOT NULL DEFAULT 'nuovo' CHECK (stato IN ('nuovo','aperto','in_attesa','risolto','chiuso')),
    priorita TEXT NOT NULL DEFAULT 'normale' CHECK (priorita IN ('bassa','normale','alta','urgente')),
    categoria TEXT NOT NULL DEFAULT '', canale TEXT NOT NULL DEFAULT 'manuale',
    cliente_id INTEGER REFERENCES clienti(id) ON DELETE SET NULL, nome TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
    azienda TEXT NOT NULL DEFAULT '', telefono TEXT NOT NULL DEFAULT '', assegnato_a INTEGER REFERENCES utenti(id) ON DELETE SET NULL,
    nyxa_id TEXT UNIQUE, nyxa_stato TEXT, scade_il TEXT, prima_risposta_il TEXT, risolto_il TEXT, chiuso_il TEXT,
    creato_il TEXT NOT NULL DEFAULT (datetime('now')), aggiornato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX ticket_stato ON ticket(stato, priorita);

  CREATE TABLE ticket_messaggi (
    id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES ticket(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('cliente','risposta','nota','sistema')), testo TEXT NOT NULL,
    autore TEXT NOT NULL DEFAULT '', utente_id INTEGER REFERENCES utenti(id) ON DELETE SET NULL,
    inviato INTEGER NOT NULL DEFAULT 0, il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX ticket_messaggi_ticket ON ticket_messaggi(ticket_id);
  `,
  // 3 — movimenti del conto in banca (Revolut Business) e loro abbinamento alle scadenze
  `
  CREATE TABLE movimenti_banca (
    id INTEGER PRIMARY KEY, fonte TEXT NOT NULL DEFAULT 'revolut', esterno_id TEXT NOT NULL,
    data TEXT NOT NULL, importo REAL NOT NULL, valuta TEXT NOT NULL DEFAULT 'EUR',
    ordinante TEXT NOT NULL DEFAULT '', causale TEXT NOT NULL DEFAULT '',
    stato TEXT NOT NULL DEFAULT 'da_abbinare' CHECK (stato IN ('abbinato','da_confermare','da_abbinare','ignorato')),
    scadenze_abbinate TEXT NOT NULL DEFAULT '[]', documento_id INTEGER REFERENCES documenti(id) ON DELETE SET NULL,
    candidati TEXT NOT NULL DEFAULT '[]',
    motivo TEXT NOT NULL DEFAULT '', abbinato_da TEXT NOT NULL DEFAULT '', abbinato_il TEXT,
    creato_il TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (fonte, esterno_id)
  );
  CREATE INDEX movimenti_banca_stato ON movimenti_banca(stato, data);
  `,
  // 4 — contratti delle aziende tra gli abbonamenti, fatture sollecitate da Nyxa, riduzione dei dati dei privati cancellati
  `
  ALTER TABLE abbonamenti ADD COLUMN tipo TEXT NOT NULL DEFAULT 'privato';
  ALTER TABLE abbonamenti ADD COLUMN anni INTEGER;
  ALTER TABLE abbonamenti ADD COLUMN termine_disdetta TEXT;
  ALTER TABLE abbonamenti ADD COLUMN metodo TEXT NOT NULL DEFAULT '';
  ALTER TABLE documenti ADD COLUMN sollecitato_da_nyxa INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE clienti ADD COLUMN nyxa_assente_dal TEXT;
  ALTER TABLE clienti ADD COLUMN dati_ridotti_il TEXT;
  `,
  // 5 — via Easyfatt: le fatture vanno allo SdI con Sibill; più conti in banca (Revolut e Sibill); accrediti di Stripe.
  // Lo stato SdI «esportato» resta per le fatture già passate al programma precedente: Nautilus non le rimanda mai da solo.
  `
  ALTER TABLE documenti RENAME COLUMN easyfatt_esportato_il TO esportato_il;
  ALTER TABLE clienti RENAME COLUMN easyfatt_codice TO codice_esterno;
  DELETE FROM impostazioni WHERE chiave IN ('easyfatt', 'file_letti');

  ALTER TABLE documenti ADD COLUMN emesso_il TEXT;                 -- quando è stato emesso in Nautilus (vuoto per i vecchi)
  ALTER TABLE documenti ADD COLUMN nyxa_emessa_il TEXT;            -- data della fattura su Nyxa
  ALTER TABLE documenti ADD COLUMN sibill_id TEXT;
  ALTER TABLE documenti ADD COLUMN sdi_inviato_il TEXT;
  ALTER TABLE documenti ADD COLUMN sdi_invio_iniziato_il TEXT;     -- pieno = invio partito e senza risposta certa
  ALTER TABLE documenti ADD COLUMN sdi_messaggio TEXT NOT NULL DEFAULT '';
  ALTER TABLE documenti ADD COLUMN sdi_errore TEXT NOT NULL DEFAULT '';
  ALTER TABLE documenti ADD COLUMN automatico_motivo TEXT NOT NULL DEFAULT '';  -- perché non è partita da sola
  ALTER TABLE documenti ADD COLUMN automatico_fermo INTEGER NOT NULL DEFAULT 0; -- fermata a mano
  ALTER TABLE fatture_ricevute ADD COLUMN sibill_id TEXT;
  CREATE UNIQUE INDEX documenti_sibill ON documenti(sibill_id) WHERE sibill_id IS NOT NULL;
  CREATE INDEX fatture_ricevute_sibill ON fatture_ricevute(sibill_id);

  CREATE TABLE stripe_accrediti (
    id INTEGER PRIMARY KEY, esterno_id TEXT NOT NULL UNIQUE, data TEXT NOT NULL, creato TEXT NOT NULL, importo REAL NOT NULL,
    valuta TEXT NOT NULL DEFAULT 'EUR', stato TEXT NOT NULL DEFAULT 'pending', automatico INTEGER NOT NULL DEFAULT 1,
    incassato REAL NOT NULL DEFAULT 0, commissioni REAL NOT NULL DEFAULT 0, rimborsi REAL NOT NULL DEFAULT 0,
    contestazioni REAL NOT NULL DEFAULT 0, altro REAL NOT NULL DEFAULT 0, dettaglio_completo INTEGER NOT NULL DEFAULT 0,
    errore TEXT NOT NULL DEFAULT '', aggiornato_il TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE stripe_movimenti (
    id INTEGER PRIMARY KEY, esterno_id TEXT NOT NULL UNIQUE, categoria TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT '',
    importo REAL NOT NULL, commissione REAL NOT NULL DEFAULT 0, netto REAL NOT NULL, valuta TEXT NOT NULL DEFAULT 'EUR',
    data TEXT NOT NULL, disponibile_il TEXT, descrizione TEXT NOT NULL DEFAULT '', riferimento TEXT NOT NULL DEFAULT '',
    pagamento_stripe TEXT, accredito_id INTEGER REFERENCES stripe_accrediti(id) ON DELETE SET NULL,
    pagamento_id INTEGER REFERENCES pagamenti_online(id) ON DELETE SET NULL
  );
  CREATE INDEX stripe_movimenti_data ON stripe_movimenti(data);
  CREATE INDEX stripe_movimenti_accredito ON stripe_movimenti(accredito_id);
  CREATE TABLE stripe_contestazioni (
    id INTEGER PRIMARY KEY, esterno_id TEXT NOT NULL UNIQUE, data TEXT NOT NULL, importo REAL NOT NULL, valuta TEXT NOT NULL DEFAULT 'EUR',
    motivo TEXT NOT NULL DEFAULT '', stato TEXT NOT NULL DEFAULT '', rispondere_entro TEXT, pagamento_stripe TEXT,
    pagamento_id INTEGER REFERENCES pagamenti_online(id) ON DELETE SET NULL
  );

  ALTER TABLE movimenti_banca ADD COLUMN conto TEXT NOT NULL DEFAULT '';
  ALTER TABLE movimenti_banca ADD COLUMN solo_a_mano INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE movimenti_banca ADD COLUMN stripe_accredito_id INTEGER REFERENCES stripe_accrediti(id) ON DELETE SET NULL;
  CREATE UNIQUE INDEX movimenti_banca_accredito ON movimenti_banca(stripe_accredito_id) WHERE stripe_accredito_id IS NOT NULL;
  `,
  // 6 — fatture di Nyxa fino in fondo: numero e scadenza di Nyxa, metodo di pagamento, copia mandata al cliente.
  // Una fattura incassata qui si segna pagata anche su Nyxa (è quello che attiva il servizio di chi paga con bonifico).
  `
  ALTER TABLE documenti ADD COLUMN nyxa_numero TEXT NOT NULL DEFAULT '';
  ALTER TABLE documenti ADD COLUMN nyxa_metodo TEXT NOT NULL DEFAULT '';      -- 'card' | 'transfer' | '' (non detto)
  ALTER TABLE documenti ADD COLUMN nyxa_scade_il TEXT;
  ALTER TABLE documenti ADD COLUMN nyxa_pagata_il TEXT;
  ALTER TABLE documenti ADD COLUMN email_errore TEXT NOT NULL DEFAULT '';
  ALTER TABLE documenti ADD COLUMN sibill_pagata INTEGER NOT NULL DEFAULT 0; -- incasso già riportato su Sibill
  ALTER TABLE pagamenti_online ADD COLUMN fattura_richiesta INTEGER NOT NULL DEFAULT 0; -- privato che ha chiesto la fattura su Nyxa
  UPDATE impostazioni SET valore = json_set(valore, '$.segna_pagate', json('true')) WHERE chiave = 'nyxa';
  `,
];

let db;
function open(file = DB_FILE) {
  if (db) return db;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate();
  return db;
}

function migrate() {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = current; v < MIGRATIONS.length; v++) {
    tx(() => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  require('./seed').seed();
}

const conn = () => db || open();

// Le funzioni sotto accettano parametri con nome (`@x` → { x }) o posizionali.
// node:sqlite rifiuta i parametri con nome che la query non usa: si tengono solo quelli presenti nell'SQL.
const soloUsati = (sql, o) => Object.fromEntries(Object.entries(o).filter(([k]) => new RegExp(`[@:$]${k}\\b`).test(sql)));
const norm = (sql, p) => (p === undefined ? [] : (Array.isArray(p) ? p : [p]).map((x) => (x && typeof x === 'object' && !Buffer.isBuffer(x) && !(x instanceof Uint8Array) ? soloUsati(sql, x) : x)));
const all = (sql, p) => conn().prepare(sql).all(...norm(sql, p));
const get = (sql, p) => conn().prepare(sql).get(...norm(sql, p));
const run = (sql, p) => conn().prepare(sql).run(...norm(sql, p));

// Transazione annidabile (SAVEPOINT): se fn lancia, tutto torna com'era.
let depth = 0;
function tx(fn) {
  const d = conn();
  const name = `sp${depth}`;
  d.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
  depth++;
  try {
    const out = fn();
    depth--;
    d.exec(depth === 0 ? 'COMMIT' : `RELEASE ${name}`);
    return out;
  } catch (e) {
    depth--;
    d.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`);
    throw e;
  }
}

// Inserimento e aggiornamento da oggetti, solo con le colonne ammesse.
function insert(table, obj, allowed) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined && (!allowed || allowed.includes(k)));
  const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((k) => '@' + k).join(',')})`;
  return Number(run(sql, [pick(obj, keys)]).lastInsertRowid);
}
function update(table, id, obj, allowed) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined && k !== 'id' && (!allowed || allowed.includes(k)));
  if (!keys.length) return 0;
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`;
  return Number(run(sql, [{ ...pick(obj, keys), id }]).changes);
}
const pick = (obj, keys) => {
  const o = {};
  for (const k of keys) o[k] = typeof obj[k] === 'boolean' ? (obj[k] ? 1 : 0) : obj[k];
  return o;
};

// Impostazioni chiave → valore JSON
const getSetting = (key, fallback = null) => {
  const r = get('SELECT valore FROM impostazioni WHERE chiave = ?', key);
  return r ? JSON.parse(r.valore) : fallback;
};
const setSetting = (key, value) => run(
  'INSERT INTO impostazioni (chiave, valore) VALUES (?, ?) ON CONFLICT(chiave) DO UPDATE SET valore = excluded.valore',
  [key, JSON.stringify(value)],
);

const log = (area, messaggio, livello = 'info', utenteId = null) =>
  run('INSERT INTO registro (area, messaggio, livello, utente_id) VALUES (?, ?, ?, ?)', [area, String(messaggio).slice(0, 2000), livello, utenteId]);

function close() { if (db) { db.close(); db = null; } }

module.exports = { open, close, all, get, run, tx, insert, update, getSetting, setSetting, log, DB_FILE, DATA_DIR, conn };
