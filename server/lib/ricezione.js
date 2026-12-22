// Ricezione: fatture passive (XML/P7M), ricevute SdI delle fatture emesse e anagrafiche in CSV.
// Le fatture dei fornitori arrivano da sole da Sibill (lib/sdi.js); qui si caricano a mano i file presi da altre parti.
// Ogni file si importa una volta sola (impronta SHA-256 per le fatture, nome file per le ricevute).
const db = require('../db');
const ricevuta = require('./fatturaRicevuta');
const notifiche = require('./notificheSdi');
const { leggiAnagraficheCsv } = require('./anagraficheCsv');
const clienti = require('./clienti');

function importaFatturaPassiva(xml, nomeFile, origine) {
  const az = db.getSetting('azienda', {});
  const fatture = ricevuta.interpreta(xml);
  const esiti = [];
  fatture.forEach((f, i) => {
    if (az.partita_iva && f.fornitore_piva === az.partita_iva) { esiti.push({ file: nomeFile, esito: 'saltato', messaggio: `Fattura ${f.numero} emessa da te, non ricevuta` }); return; }
    const imp = ricevuta.impronta(xml, i);
    // La stessa fattura può arrivare da due strade (file caricato a mano e Sibill) con un XML non identico byte per byte.
    const gia = db.get('SELECT id FROM fatture_ricevute WHERE impronta = ?', imp)
      || (f.fornitore_piva && db.get('SELECT id FROM fatture_ricevute WHERE fornitore_piva = ? AND numero = ? AND data = ? AND tipo_documento = ?', [f.fornitore_piva, f.numero, f.data, f.tipo_documento]));
    if (gia) { esiti.push({ file: nomeFile, esito: 'doppione', id: gia.id, messaggio: `Fattura ${f.numero} di ${f.fornitore} già presente` }); return; }
    const idSdi = (/_([A-Z0-9]+)\.xml(\.p7m)?$/i.exec(nomeFile || '') || [])[1] || null;
    db.tx(() => {
      const id = db.insert('fatture_ricevute', {
        fornitore: f.fornitore, fornitore_piva: f.fornitore_piva, fornitore_cf: f.fornitore_cf, tipo_documento: f.tipo_documento,
        numero: f.numero, data: f.data, imponibile: f.imponibile, iva: f.iva, totale: f.totale, valuta: f.valuta, causale: f.causale,
        righe: JSON.stringify(f.righe), riepilogo: JSON.stringify(f.riepilogo), sdi_identificativo: idSdi, nome_file: nomeFile || '',
        xml, impronta: imp, origine,
      });
      const segno = f.tipo_documento === 'TD04' ? -1 : 1;
      const scadenze = f.scadenze.length ? f.scadenze : [{ data: f.data, importo: f.totale, modalita: '' }];
      for (const s of scadenze) db.insert('scadenze', { direzione: 'uscita', fattura_ricevuta_id: id, data: s.data || f.data, importo: segno * (s.importo || f.totale), modalita: s.modalita || 'MP05' });
      esiti.push({ file: nomeFile, esito: 'importato', tipo: 'fattura_ricevuta', id, messaggio: `Fattura ${f.numero} di ${f.fornitore} — ${f.totale.toFixed(2)} €` });
    });
  });
  return esiti;
}

function importaNotifica(xml, nomeFile) {
  if (db.get('SELECT 1 FROM notifiche_sdi WHERE nome_file = ?', nomeFile)) return [{ file: nomeFile, esito: 'doppione', messaggio: 'Ricevuta già letta' }];
  const n = notifiche.interpreta(nomeFile, xml);
  // La fattura si trova dal nome del file inviato; se manca dall'identificativo SdI.
  const base = String(n.nomeFileFattura || '').replace(/\.p7m$/i, '');
  const doc = (base && db.get('SELECT id FROM documenti WHERE sdi_nome_file = ? OR sdi_nome_file = ?', [base, n.nomeFileFattura]))
    || (n.identificativo && db.get('SELECT id FROM documenti WHERE sdi_identificativo = ?', n.identificativo));
  db.tx(() => {
    db.insert('notifiche_sdi', { documento_id: doc?.id || null, tipo: n.tipo, nome_file: nomeFile, sdi_identificativo: n.identificativo, data: n.data, messaggio: n.messaggio });
    if (doc && n.stato) db.update('documenti', doc.id, { stato_sdi: n.stato, sdi_identificativo: n.identificativo || undefined, aggiornato_il: new Date().toISOString() });
  });
  return [{ file: nomeFile, esito: doc ? 'importato' : 'da_abbinare', tipo: 'notifica_sdi', messaggio: `${n.messaggio}${doc ? '' : ' — fattura non trovata: abbinala a mano'}` }];
}

/** Importa un file qualunque riconoscendone il tipo. */
function importaFile(buf, nomeFile, origine = 'manuale') {
  try {
    if (/\.csv$|\.txt$/i.test(nomeFile)) {
      const elenco = leggiAnagraficheCsv(buf.toString('utf8'));
      let nuovi = 0, aggiornati = 0;
      db.tx(() => { for (const c of elenco) { const r = clienti.unisciDaFonteEsterna(c, 'file CSV'); if (r === 'nuovo') nuovi++; else if (r === 'aggiornato') aggiornati++; } });
      return [{ file: nomeFile, esito: 'importato', tipo: 'anagrafiche', messaggio: `${elenco.length} righe: ${nuovi} clienti nuovi, ${aggiornati} aggiornati` }];
    }
    const xml = ricevuta.testoXml(buf, nomeFile);
    if (notifiche.eNotifica(nomeFile, xml)) return importaNotifica(xml, nomeFile);
    if (/<([\w-]+:)?FatturaElettronica[\s>]/.test(xml)) return importaFatturaPassiva(xml, nomeFile, origine);
    return [{ file: nomeFile, esito: 'sconosciuto', messaggio: 'File non riconosciuto' }];
  } catch (e) {
    return [{ file: nomeFile, esito: 'errore', messaggio: e.message }];
  }
}

module.exports = { importaFile, importaFatturaPassiva, importaNotifica };
