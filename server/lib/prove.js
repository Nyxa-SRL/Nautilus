// Prove di vendita di una trattativa: cosa dimostra che la vendita c'è stata, in ordine di tempo.
// - Automatiche: preventivo emesso, mandato, aperto e accettato (con versione dei Termini e codice OTP), iscrizione su Nyxa,
//   fattura emessa e consegnata dallo SdI, incasso. Le scrive Nautilus, non si modificano e non si cancellano.
// - A mano: dimostrazioni e prove del servizio con il loro esito, ordini firmati, email, verbali, con un allegato facoltativo.
//   Di ogni allegato si tiene l'impronta SHA-256: se il file cambiasse, si vedrebbe.
const crypto = require('crypto');
const db = require('../db');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const TIPI = {
  dimostrazione: 'Dimostrazione', prova: 'Prova del servizio', firma: 'Ordine o contratto firmato', email: 'Email', chiamata: 'Chiamata', consegna: 'Consegna', altro: 'Altro',
};
const ESITI = ['', 'positivo', 'in_corso', 'negativo'];
const MAX_FILE = 10 * 1024 * 1024;
const FILE_AMMESSI = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', eml: 'message/rfc822', msg: 'application/vnd.ms-outlook',
  txt: 'text/plain', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', p7m: 'application/pkcs7-mime' };
const COLONNE = 'p.id, p.trattativa_id, p.documento_id, p.tipo, p.titolo, p.note, p.esito, p.quando, p.origine, p.utente_id, p.file_nome, p.file_tipo, p.file_impronta, p.creato_il';

const elenco = (trattativaId) => db.all(`SELECT ${COLONNE}, u.nome AS utente_nome FROM prove_vendita p LEFT JOIN utenti u ON u.id = p.utente_id WHERE p.trattativa_id = ? ORDER BY p.quando, p.id`, trattativaId);
const carica = (id) => db.get(`SELECT ${COLONNE} FROM prove_vendita p WHERE p.id = ?`, id);
const allegato = (id) => db.get('SELECT trattativa_id, file, file_nome, file_tipo FROM prove_vendita WHERE id = ?', id);

/** Scrive una prova automatica; con lo stesso riferimento non si ripete. → true se è nuova */
function automatica(trattativaId, riferimento, { tipo, titolo, note = '', quando, documento_id = null }) {
  const r = db.run(`INSERT OR IGNORE INTO prove_vendita (trattativa_id, riferimento, tipo, titolo, note, quando, documento_id, origine) VALUES (?,?,?,?,?,?,?,'automatica')`,
    [trattativaId, riferimento, tipo, titolo, note, quando || new Date().toISOString(), documento_id]);
  return r.changes > 0;
}

function leggiFile(f) {
  if (!f?.contenuto) return {};
  const nome = String(f.nome || 'allegato').replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120);
  const tipo = FILE_AMMESSI[nome.split('.').pop().toLowerCase()];
  if (!tipo) throw errore(400, 'Tipo di file non ammesso: usa PDF, immagini, email, Word o Excel');
  const file = Buffer.from(String(f.contenuto), 'base64');
  if (!file.length) throw errore(400, 'Il file è vuoto');
  if (file.length > MAX_FILE) throw errore(400, 'Il file supera i 10 MB');
  return { file, file_nome: nome, file_tipo: tipo, file_impronta: crypto.createHash('sha256').update(file).digest('hex') };
}

function crea(trattativaId, input, utente) {
  if (!TIPI[input.tipo]) throw errore(400, 'Scegli il tipo di prova');
  if (!ESITI.includes(input.esito || '')) throw errore(400, 'Esito non valido');
  const quando = String(input.quando || new Date().toISOString());
  if (Number.isNaN(Date.parse(quando))) throw errore(400, 'Data non valida');
  const id = db.insert('prove_vendita', { trattativa_id: trattativaId, tipo: input.tipo, titolo: String(input.titolo || '').trim().slice(0, 200) || TIPI[input.tipo], note: String(input.note || '').trim().slice(0, 4000),
    esito: input.esito || '', quando, origine: 'manuale', utente_id: utente?.id || null, ...leggiFile(input.file) });
  return carica(id);
}

const mie = (p, utente) => utente.ruolo !== 'consulente' || p.utente_id === utente.id;
function modifica(id, input, utente) {
  const p = carica(id);
  if (p.origine !== 'manuale') throw errore(400, 'Le prove automatiche non si modificano');
  if (!mie(p, utente)) throw errore(403, 'L\'ha inserita un altro venditore');
  if (!ESITI.includes(input.esito || '')) throw errore(400, 'Esito non valido');
  db.update('prove_vendita', id, { esito: input.esito, note: input.note === undefined ? undefined : String(input.note).slice(0, 4000) });
  return carica(id);
}
function elimina(id, utente) {
  const p = carica(id);
  if (p.origine !== 'manuale') throw errore(400, 'Le prove automatiche non si cancellano');
  if (!mie(p, utente)) throw errore(403, 'L\'ha inserita un altro venditore');
  db.run('DELETE FROM prove_vendita WHERE id = ?', id);
}

const nDoc = (d) => `n. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''}`;
const euro = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);

/** Riporta tra le prove quello che dicono i documenti collegati (emissione, invio, SdI, incasso). Si può ripetere quanto si vuole. */
function daDocumenti(trattativaId) {
  const filtro = trattativaId ? 'AND d.trattativa_id = ?' : '';
  const docs = db.all(`SELECT d.id, d.trattativa_id, d.tipo, d.numero, d.sezionale, d.data, d.totale, d.emesso_il, d.email_inviata_il, d.stato, d.stato_sdi, d.sdi_inviato_il, d.aggiornato_il,
      (SELECT COUNT(*) FROM scadenze s WHERE s.documento_id = d.id) AS rate, (SELECT COUNT(*) FROM scadenze s WHERE s.documento_id = d.id AND s.pagato_il IS NULL) AS aperte,
      (SELECT MAX(s.pagato_il) FROM scadenze s WHERE s.documento_id = d.id) AS pagato_il
    FROM documenti d WHERE d.trattativa_id IS NOT NULL AND d.stato <> 'bozza' AND d.tipo IN ('preventivo','fattura','nota_credito') ${filtro}`, trattativaId ? [trattativaId] : []);
  db.tx(() => {
    for (const d of docs) {
      const nome = { preventivo: 'Preventivo', fattura: 'Fattura', nota_credito: 'Nota di credito' }[d.tipo];
      const p = (k, x) => automatica(d.trattativa_id, `doc:${d.id}:${k}`, { documento_id: d.id, ...x });
      p('emesso', { tipo: d.tipo, titolo: `${nome} ${nDoc(d)} di ${euro(d.totale)}`, quando: d.emesso_il || d.data });
      if (d.email_inviata_il) p('email', { tipo: 'inviato', titolo: `${nome} ${nDoc(d)} mandato al cliente per email`, quando: d.email_inviata_il });
      if (d.tipo === 'preventivo' && d.stato === 'accettato' && !db.get("SELECT 1 FROM prove_vendita WHERE trattativa_id = ? AND documento_id = ? AND tipo = 'accettato'", [d.trattativa_id, d.id])) {
        p('accettato', { tipo: 'accettato', titolo: `Preventivo ${nDoc(d)} segnato come accettato in Nautilus`, note: 'Segnato a mano: allega la conferma del cliente.', quando: d.aggiornato_il });
      }
      if (d.tipo === 'fattura' && ['consegnato', 'mancata_consegna', 'accettato', 'decorrenza_termini'].includes(d.stato_sdi)) p('sdi', { tipo: 'sdi', titolo: `Fattura ${nDoc(d)} accettata dallo SdI`, quando: d.sdi_inviato_il || d.aggiornato_il });
      if (d.tipo === 'fattura' && d.rate > 0 && d.aperte === 0) p('incasso', { tipo: 'pagamento', titolo: `Fattura ${nDoc(d)} incassata`, quando: d.pagato_il });
    }
  });
}

// I passi che una vendita chiusa deve poter dimostrare. `firma` a mano vale come accettazione.
const PASSI = [['preventivo', 'Preventivo', ['preventivo', 'iscrizione']], ['accettazione', 'Accettazione', ['accettato', 'firma', 'iscrizione']], ['fattura', 'Fattura', ['fattura']], ['pagamento', 'Pagamento', ['pagamento']]];
function passi(tipiPresenti) {
  const s = new Set(tipiPresenti);
  return PASSI.map(([k, nome, tipi]) => ({ passo: k, nome, fatto: tipi.some((t) => s.has(t)) }));
}

module.exports = { TIPI, ESITI, elenco, carica, allegato, automatica, crea, modifica, elimina, daDocumenti, passi };
