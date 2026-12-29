// Documenti di vendita: preventivi, proforma, fatture e note di credito.
// Ciclo di vita: bozza (modificabile, senza numero) → emesso (numerato, dati del cliente congelati, scadenze create).
// Una fattura emessa non si modifica: si corregge con una nota di credito (come vuole la normativa).
const db = require('../db');
const { calcolaTotali, serveBollo, calcolaRate, isoDate, IMPORTO_BOLLO, r2, num } = require('./importi');
const { datiFatturazioneMancanti, nomeCliente } = require('./validazione');
const fatturapa = require('./fatturapa');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const TIPI = ['preventivo', 'proforma', 'fattura', 'nota_credito'];
const ELETTRONICI = ['fattura', 'nota_credito'];
const CAMPI = ['tipo', 'data', 'cliente_id', 'causale', 'note', 'note_interne', 'condizione_pagamento_id', 'modalita_pagamento', 'split_payment', 'trattativa_id', 'appuntamento_id', 'documento_origine_id', 'sezionale', 'valido_fino'];
const CAMPI_CLIENTE = ['id', 'tipo', 'ragione_sociale', 'nome', 'cognome', 'partita_iva', 'codice_fiscale', 'codice_destinatario', 'pec', 'indirizzo', 'cap', 'comune', 'provincia', 'nazione', 'email', 'telefono', 'cellulare'];

const sezionalePredefinito = (tipo) => {
  const conf = db.getSetting('documenti', {});
  return { fattura: conf.sezionale_fatture, nota_credito: conf.sezionale_note_credito, preventivo: conf.sezionale_preventivi, proforma: conf.sezionale_preventivi }[tipo] || '';
};

function carica(id) {
  const d = db.get('SELECT * FROM documenti WHERE id = ?', id);
  if (!d) return null;
  d.cliente = JSON.parse(d.cliente || '{}');
  d.nyxa_ref = d.nyxa_ref ? JSON.parse(d.nyxa_ref) : null;
  d.offerta = d.offerta ? JSON.parse(d.offerta) : null;
  d.righe = db.all('SELECT * FROM documento_righe WHERE documento_id = ? ORDER BY ordine, id', id);
  d.scadenze = db.all('SELECT * FROM scadenze WHERE documento_id = ? ORDER BY data', id);
  d.notifiche = db.all('SELECT * FROM notifiche_sdi WHERE documento_id = ? ORDER BY ricevuta_il', id);
  d.numero_completo = fatturapa.numeroDocumento(d);
  d.cliente_nome = nomeCliente(d.cliente);
  return d;
}

function copiaCliente(clienteId) {
  const c = clienteId ? db.get('SELECT * FROM clienti WHERE id = ?', clienteId) : null;
  if (!c) return {};
  return Object.fromEntries(CAMPI_CLIENTE.map((k) => [k, c[k]]));
}

function normalizzaRighe(righe) {
  return (Array.isArray(righe) ? righe : []).filter((r) => String(r.descrizione || '').trim()).map((r, i) => ({
    ordine: i, articolo_id: r.articolo_id || null, codice: String(r.codice || '').trim(), descrizione: String(r.descrizione).trim(),
    quantita: num(r.quantita, 1), um: String(r.um || '').trim(), prezzo: num(r.prezzo), sconto_perc: num(r.sconto_perc),
    aliquota_perc: num(r.aliquota_perc, 22), natura: num(r.aliquota_perc, 22) > 0 ? '' : String(r.natura || 'N2.2'),
    riferimento_normativo: num(r.aliquota_perc, 22) > 0 ? '' : String(r.riferimento_normativo || ''),
  }));
}

function salvaRigheETotali(id, righe, doc) {
  db.run('DELETE FROM documento_righe WHERE documento_id = ?', id);
  const conf = db.getSetting('documenti', {});
  let bollo = 0;
  if (conf.bollo_automatico !== false && ['fattura', 'nota_credito', 'proforma'].includes(doc.tipo) && serveBollo(righe)) bollo = IMPORTO_BOLLO;
  const tot = calcolaTotali(righe, { splitPayment: !!doc.split_payment, bollo: conf.bollo_addebita_cliente === false ? 0 : bollo });
  for (const r of tot.righe) db.insert('documento_righe', { ...r, documento_id: id });
  db.update('documenti', id, { imponibile: tot.imponibile, iva: tot.iva, totale: tot.totale, da_pagare: tot.da_pagare, bollo, aggiornato_il: new Date().toISOString() });
  return tot;
}

/** Crea una bozza. */
function crea(input, utenteId = null) {
  if (!TIPI.includes(input.tipo)) throw errore(400, 'Tipo di documento non valido');
  return db.tx(() => {
    const id = db.insert('documenti', {
      ...Object.fromEntries(CAMPI.map((k) => [k, input[k]])),
      data: input.data || isoDate(new Date()), sezionale: input.sezionale ?? sezionalePredefinito(input.tipo),
      cliente: JSON.stringify(copiaCliente(input.cliente_id)), split_payment: input.split_payment ? 1 : 0,
      stato_sdi: ELETTRONICI.includes(input.tipo) ? 'da_inviare' : 'non_applicabile', creato_da: utenteId,
      nyxa_ref: input.nyxa_ref ? JSON.stringify(input.nyxa_ref) : undefined, nyxa_emessa_il: input.nyxa_emessa_il || undefined,
    }, [...CAMPI, 'cliente', 'stato_sdi', 'creato_da', 'nyxa_ref', 'nyxa_emessa_il']);
    salvaRigheETotali(id, normalizzaRighe(input.righe), { ...input, tipo: input.tipo });
    return carica(id);
  });
}

/** Modifica una bozza (o, per i preventivi emessi, solo stato e note). */
function modifica(id, input) {
  const d = carica(id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (d.stato !== 'bozza') {
    const ammessi = d.tipo === 'preventivo' ? ['stato', 'note_interne'] : ['note_interne'];
    const patch = Object.fromEntries(Object.entries(input).filter(([k]) => ammessi.includes(k)));
    if (patch.stato && !['emesso', 'accettato', 'rifiutato'].includes(patch.stato)) throw errore(400, 'Stato non valido');
    // Le offerte NYXA diventano un contratto solo quando il cliente le accetta online: segnarle qui non attiverebbe nulla.
    if (patch.stato === 'accettato' && d.offerta) throw errore(409, 'Questa offerta si accetta su Nyxa, dal link mandato al cliente');
    db.update('documenti', id, { ...patch, aggiornato_il: new Date().toISOString() });
    return carica(id);
  }
  return db.tx(() => {
    const patch = Object.fromEntries(CAMPI.filter((k) => k !== 'tipo' && input[k] !== undefined).map((k) => [k, input[k]]));
    if (input.cliente_id !== undefined) patch.cliente = JSON.stringify(copiaCliente(input.cliente_id));
    db.update('documenti', id, patch, [...CAMPI, 'cliente']);
    const nuovo = { ...d, ...patch };
    // Prezzo e righe di un'offerta NYXA vengono dal listino di Nyxa: per cambiarli si fa un preventivo nuovo.
    salvaRigheETotali(id, input.righe && !d.offerta ? normalizzaRighe(input.righe) : d.righe, nuovo);
    return carica(id);
  });
}

function prossimoNumero(tipo, sezionale, anno) {
  // Le note di credito possono condividere la numerazione delle fatture se hanno lo stesso sezionale: qui restano separate per tipo.
  const r = db.get('SELECT MAX(numero) AS n FROM documenti WHERE tipo = ? AND sezionale = ? AND anno = ?', [tipo, sezionale, anno]);
  return (r?.n || 0) + 1;
}

/** Emette: assegna il numero, congela i dati del cliente, crea le scadenze. */
function emetti(id) {
  return db.tx(() => {
    const d = carica(id);
    if (!d) throw errore(404, 'Documento non trovato');
    if (d.stato !== 'bozza') throw errore(409, 'Il documento è già emesso');
    if (!d.righe.length) throw errore(400, 'Aggiungi almeno una riga');
    const cliente = copiaCliente(d.cliente_id);
    if (!cliente.id) throw errore(400, 'Scegli il cliente');
    if (ELETTRONICI.includes(d.tipo)) {
      const mancanti = datiFatturazioneMancanti(cliente);
      if (mancanti.length) throw errore(400, `Al cliente mancano: ${mancanti.join(', ')}`);
      const az = db.getSetting('azienda', {});
      if (!az.partita_iva || !az.ragione_sociale) throw errore(400, 'Completa i dati della tua azienda in Impostazioni prima di emettere fatture');
      // Le fatture devono avere date non anteriori all'ultima emessa con lo stesso sezionale.
      const ultima = db.get("SELECT MAX(data) AS data FROM documenti WHERE tipo = ? AND sezionale = ? AND anno = ? AND stato <> 'bozza'", [d.tipo, d.sezionale, Number(d.data.slice(0, 4))]);
      if (ultima?.data && ultima.data > d.data) throw errore(400, `La data non può essere precedente all'ultimo documento emesso (${ultima.data})`);
    }
    const anno = Number(d.data.slice(0, 4));
    const numero = prossimoNumero(d.tipo, d.sezionale, anno);
    db.update('documenti', id, { stato: 'emesso', anno, numero, cliente: JSON.stringify(cliente), emesso_il: new Date().toISOString(), automatico_motivo: '', aggiornato_il: new Date().toISOString() });
    creaScadenze(id);
    if (d.tipo === 'fattura' || d.tipo === 'nota_credito') {
      db.run("UPDATE clienti SET stato = 'cliente', aggiornato_il = datetime('now') WHERE id = ? AND stato IN ('lead','prospect')", d.cliente_id);
    }
    db.insert('attivita', { cliente_id: d.cliente_id, trattativa_id: d.trattativa_id || null, tipo: 'sistema', testo: `Emesso ${etichetta(d.tipo)} n. ${numero}${d.sezionale ? '/' + d.sezionale : ''} — ${d.totale.toFixed(2)} €` });
    return carica(id);
  });
}

function creaScadenze(id) {
  const d = carica(id);
  db.run('DELETE FROM scadenze WHERE documento_id = ? AND pagato_il IS NULL', id);
  if (d.tipo !== 'fattura' || !(d.da_pagare > 0)) return [];
  const cond = d.condizione_pagamento_id ? db.get('SELECT * FROM condizioni_pagamento WHERE id = ?', d.condizione_pagamento_id) : null;
  // Senza condizioni scelte, una fattura di Nyxa scade quando dice Nyxa (30 giorni per il primo bonifico).
  const rate = !cond && d.nyxa_scade_il > d.data ? [{ data: d.nyxa_scade_il, importo: d.da_pagare }] : calcolaRate(d.data, d.da_pagare, cond ? JSON.parse(cond.rate) : null);
  for (const r of rate) db.insert('scadenze', { direzione: 'entrata', documento_id: id, data: r.data, importo: r.importo, modalita: d.modalita_pagamento || cond?.modalita || 'MP05' });
  return rate;
}

const etichetta = (tipo) => ({ preventivo: 'preventivo', proforma: 'proforma', fattura: 'fattura', nota_credito: 'nota di credito' }[tipo] || tipo);

/** Preventivo/proforma → fattura (bozza); fattura → nota di credito (bozza, stessi importi). */
function converti(id, verso, utenteId) {
  const d = carica(id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (verso === 'fattura' && !['preventivo', 'proforma'].includes(d.tipo)) throw errore(400, 'Si fattura solo da un preventivo o una proforma');
  if (d.offerta) throw errore(409, 'La fattura di un\'offerta NYXA nasce su Nyxa quando il cliente accetta, e arriva qui da sola');
  if (verso === 'nota_credito' && (d.tipo !== 'fattura' || d.stato === 'bozza')) throw errore(400, 'La nota di credito si fa da una fattura emessa');
  const nuovo = crea({
    tipo: verso, cliente_id: d.cliente_id, causale: verso === 'nota_credito' ? `Storno fattura n. ${d.numero_completo} del ${d.data}` : d.causale,
    note: d.note, condizione_pagamento_id: d.condizione_pagamento_id, modalita_pagamento: d.modalita_pagamento, split_payment: d.split_payment,
    trattativa_id: d.trattativa_id, appuntamento_id: d.appuntamento_id, documento_origine_id: d.id, righe: d.righe.filter((r) => !/^Imposta di bollo/.test(r.descrizione)),
  }, utenteId);
  if (d.tipo === 'preventivo') db.update('documenti', d.id, { stato: 'accettato' });
  return nuovo;
}

function elimina(id) {
  const d = db.get('SELECT stato FROM documenti WHERE id = ?', id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (d.stato !== 'bozza') throw errore(409, 'Un documento emesso non si elimina: per una fattura fai una nota di credito');
  // Eliminata a mano: non si rifà da sola al giro dopo (resta «Fai la fattura»).
  db.run('UPDATE pagamenti_online SET fattura_richiesta = 0 WHERE documento_id = ?', id);
  db.run('DELETE FROM documenti WHERE id = ?', id);
}

/**
 * Rinfresca la copia dei dati del cliente su una fattura che lo SdI non ha (mai inviata o scartata): serve a correggere
 * P.IVA, codice destinatario o indirizzo e rimandarla con lo stesso numero e la stessa data.
 */
function aggiornaCliente(id) {
  const d = carica(id);
  if (!d?.cliente_id || d.stato !== 'emesso' || !['da_inviare', 'scartato', 'rifiutato'].includes(d.stato_sdi)) return d;
  const cliente = copiaCliente(d.cliente_id);
  const mancanti = datiFatturazioneMancanti(cliente);
  if (mancanti.length) throw errore(400, `Al cliente mancano: ${mancanti.join(', ')}`);
  db.update('documenti', id, { cliente: JSON.stringify(cliente) });
  return carica(id);
}

/** I dati fiscali del cliente sono cambiati da quando la fattura è stata emessa (e ora sono completi)? */
function clienteCorretto(id) {
  const d = carica(id);
  if (!d?.cliente_id) return false;
  const ora = copiaCliente(d.cliente_id);
  return !datiFatturazioneMancanti(ora).length && CAMPI_CLIENTE.some((k) => !['id', 'email', 'telefono', 'cellulare'].includes(k) && String(ora[k] ?? '') !== String(d.cliente[k] ?? ''));
}

// ── Fattura elettronica ─────────────────────────────────────────────────────────
function xmlFatturaPA(id) {
  const d = carica(id);
  if (!d) throw errore(404, 'Documento non trovato');
  if (d.stato === 'bozza') throw errore(409, 'Emetti il documento prima di generare l\'XML');
  const azienda = db.getSetting('azienda', {});
  const sdi = db.getSetting('sdi', {});
  return db.tx(() => {
    let progressivo = d.sdi_progressivo;
    if (!progressivo) {
      progressivo = Number(sdi.progressivo_invio || 0) + 1;
      db.setSetting('sdi', { ...sdi, progressivo_invio: progressivo });
    }
    const origine = d.documento_origine_id ? carica(d.documento_origine_id) : null;
    const out = fatturapa.genera(d, azienda, {
      progressivo, trasmittente: sdi.trasmittente_cf, rate: d.scadenze.map((s) => ({ data: s.data, importo: s.importo })),
      documentoOrigine: origine && origine.tipo === 'fattura' ? origine : null,
    });
    db.update('documenti', id, { sdi_progressivo: progressivo, sdi_nome_file: d.sibill_id ? undefined : out.nomeFile });
    return out;
  });
}

const STATI_SDI = ['da_inviare', 'esportato', 'inviato', 'consegnato', 'mancata_consegna', 'scartato', 'accettato', 'rifiutato', 'decorrenza_termini'];
function impostaStatoSdi(id, stato, identificativo) {
  if (!STATI_SDI.includes(stato)) throw errore(400, 'Stato SdI non valido');
  // Lo stato messo a mano chiude anche un invio rimasto senza risposta: da qui in poi decide chi l'ha cambiato.
  db.update('documenti', id, { stato_sdi: stato, sdi_errore: '', sdi_invio_iniziato_il: null, sdi_identificativo: identificativo || undefined, aggiornato_il: new Date().toISOString() });
  return carica(id);
}

module.exports = { carica, crea, modifica, emetti, converti, elimina, creaScadenze, xmlFatturaPA, aggiornaCliente, clienteCorretto, impostaStatoSdi, etichetta, TIPI, STATI_SDI, r2 };
