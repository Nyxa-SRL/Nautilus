// Fatture elettroniche, dall'inizio alla fine e senza passaggi a mano (tramite Sibill, lib/sibill.js):
//   1. emettiDaNyxa   le fatture arrivate da Nyxa complete e coerenti si emettono da sole;
//   2. inviaPendenti  le fatture e note di credito emesse partono per lo SdI;
//   3. aggiornaStati  si legge l'esito (consegnata, mancata consegna, scartata, rifiutata);
//   4. segnaPagate    gli incassi riconosciuti in Nautilus si riportano su Sibill;
//      Una scartata riparte da sola quando i dati del cliente vengono corretti;
//   5. scaricaPassive le fatture dei fornitori entrano in «Ricevute» con le loro scadenze.
// Ci si ferma solo quando manca un dato o qualcosa non torna: il motivo resta scritto sul documento.
//
// Una fattura non deve mai arrivare due volte allo SdI. Per questo:
//   - prima di ogni invio si cerca su Sibill se quel numero c'è già;
//   - l'inizio dell'invio si scrive nel DB prima della chiamata: se la risposta non arriva (rete, computer spento)
//     il giro dopo controlla su Sibill e, se la fattura c'è, la riconosce invece di rimandarla;
//   - da sole partono solo le fatture emesse dopo l'accensione (`automatico_dal`): quelle di prima possono essere già
//     state mandate con un altro programma, quindi si inviano a mano, una per una. I pagamenti dei privati dei 12 giorni
//     prima si recuperano, ma solo se né in Nautilus né su Sibill c'è già una fattura che può essere la loro.
const db = require('../db');
const sibill = require('./sibill');
const documenti = require('./documenti');
const { datiFatturazioneMancanti } = require('./validazione');
const { testoXml } = require('./fatturaRicevuta');
const { isoDate } = require('./importi');

const errore = (status, msg, extra) => Object.assign(new Error(msg), { status, ...extra });
const euro = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`;
const adesso = () => new Date().toISOString();
const ATTESA_INCERTO = 10 * 60e3; // prima di rimandare una fattura dall'esito incerto si dà a Sibill il tempo di mostrarla
const STATI = { PENDING_ISSUE: 'inviato', CREATED: 'inviato', SENT: 'inviato', DELIVERED: 'consegnato', NOT_DELIVERED: 'mancata_consegna', DISCARDED: 'scartato', REFUSED: 'rifiutato', DRAFT: 'da_inviare' };
const TIPI = { fattura: 'INVOICE', nota_credito: 'CREDIT_NOTE' };

/** Porta sul documento quello che Sibill dice della fattura. → true se lo stato è cambiato */
function registraEsito(id, s) {
  const d = db.get('SELECT * FROM documenti WHERE id = ?', id);
  const testo = String(s.delivery_status || '').trim();
  let stato = STATI[s.status] || d.stato_sdi;
  if (/decorrenza/i.test(testo) && stato === 'consegnato') stato = 'decorrenza_termini';
  // Accettata dalla PA (ricevuta caricata a mano) o decorsi i termini: «consegnata» non riporta indietro.
  if (stato === 'consegnato' && ['accettato', 'decorrenza_termini'].includes(d.stato_sdi)) stato = d.stato_sdi;
  db.update('documenti', id, {
    sibill_id: s.id, stato_sdi: stato, sdi_messaggio: testo, sdi_nome_file: s.file_name || undefined,
    // «Bozza» subito dopo l'invio può voler dire che Sibill la sta ancora lavorando: l'invio resta aperto e si ricontrolla.
    sdi_invio_iniziato_il: s.status === 'DRAFT' ? undefined : null,
    sdi_inviato_il: s.status === 'DRAFT' ? undefined : d.sdi_inviato_il || adesso(),
    sdi_errore: s.status === 'DRAFT' ? 'Su Sibill la fattura è rimasta in bozza: non è partita per lo SdI' : '', aggiornato_il: adesso(),
  });
  if (stato === d.stato_sdi) return false;
  if (['scartato', 'rifiutato'].includes(stato)) db.log('sdi', `${d.tipo === 'fattura' ? 'Fattura' : 'Nota di credito'} n. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''} ${stato === 'scartato' ? 'scartata dallo SdI' : 'rifiutata dal destinatario'}${testo ? `: ${testo}` : ''}`, 'avviso');
  return true;
}

const inCorso = db.perAzienda(() => new Set());

/** Manda una fattura emessa allo SdI. `aggiornaDati`: rilegge i dati del cliente (invio a mano dopo una correzione). */
async function invia(id, { aggiornaDati = false } = {}, fetchImpl) {
  if (!sibill.config().attivo) throw errore(400, 'Sibill è spento: accendilo in Impostazioni → Sibill per inviare le fatture allo SdI');
  if (inCorso().has(id)) throw errore(409, 'L\'invio di questa fattura è già in corso');
  inCorso().add(id);
  try {
    let d = documenti.carica(id);
    if (!d) throw errore(404, 'Documento non trovato');
    if (!TIPI[d.tipo]) throw errore(400, 'Allo SdI vanno solo fatture e note di credito');
    if (d.stato !== 'emesso') throw errore(409, 'Emetti il documento prima di inviarlo');
    if (!['da_inviare', 'scartato', 'rifiutato'].includes(d.stato_sdi)) throw errore(409, d.stato_sdi === 'esportato' ? 'Questa fattura è stata gestita con un altro programma: se allo SdI non è mai arrivata, riportala prima a «Da inviare»' : 'Questa fattura è già stata inviata');
    const incerto = d.sdi_invio_iniziato_il;
    const fresco = incerto && Date.now() - Date.parse(incerto) < ATTESA_INCERTO;
    try {
      const anno = d.anno || Number(d.data.slice(0, 4));
      const simili = (await sibill.cercaEmessi(d.numero_completo, anno, fetchImpl))
        .filter((s) => String(s.number) === String(d.numero_completo) && s.type === TIPI[d.tipo] && s.direction !== 'RECEIVED');
      for (const s of simili) {
        const stesso = Math.abs(Number(s.gross_amount?.amount) - d.totale) < 0.01 && String(s.creation_date).slice(0, 10) === d.data;
        const nostro = s.id === d.sibill_id || (incerto && stesso);
        if (!nostro) throw errore(409, `Su Sibill c'è già ${d.tipo === 'fattura' ? 'una fattura' : 'una nota di credito'} con il numero ${d.numero_completo} del ${anno}: controlla la numerazione prima di inviare`, { sicuro: true });
        if (!['DRAFT', 'DISCARDED', 'REFUSED'].includes(s.status)) { registraEsito(id, s); return documenti.carica(id); }
        if (s.status === 'DRAFT' && incerto && fresco) throw errore(409, 'Sibill sta ancora lavorando la fattura: tra qualche minuto Nautilus ricontrolla');
        // Scartata, rifiutata o rimasta in bozza: per riusare lo stesso numero Sibill vuole che si tolga la vecchia.
        await sibill.eliminaDocumento(s.id, fetchImpl);
        db.update('documenti', id, { sibill_id: null, sdi_nome_file: null, sibill_pagata: 0 });
      }
      if (incerto && !simili.length && fresco) {
        throw errore(409, 'L\'ultimo invio è rimasto senza risposta: tra qualche minuto Nautilus controlla su Sibill e, se serve, riprova');
      }
      if (aggiornaDati) d = documenti.aggiornaCliente(id);
      const { xml } = documenti.xmlFatturaPA(id);
      // Tra la ricerca e l'invio un'altra persona può aver cambiato lo stato a mano.
      if (!['da_inviare', 'scartato', 'rifiutato'].includes(db.get('SELECT stato_sdi FROM documenti WHERE id = ?', id).stato_sdi)) throw errore(409, 'Lo stato della fattura è cambiato: controllala prima di inviarla');
      db.update('documenti', id, { sdi_invio_iniziato_il: adesso(), sdi_errore: '' });
      let s;
      try { s = await sibill.emettiFattura(xml, fetchImpl); }
      catch (e) { if (e.sicuro) db.update('documenti', id, { sdi_invio_iniziato_il: null }); throw e; }
      registraEsito(id, s);
      return documenti.carica(id);
    } catch (e) {
      db.update('documenti', id, { sdi_errore: String(e.message).slice(0, 1000) });
      throw e;
    }
  } finally { inCorso().delete(id); }
}

/** L'invio automatico riguarda questo documento? */
function automatica(d, c = sibill.config()) {
  return !!(c.attivo && c.invio_automatico !== false && c.automatico_dal && d && d.stato === 'emesso' && TIPI[d.tipo]
    && d.stato_sdi === 'da_inviare' && !d.automatico_fermo && d.emesso_il && d.emesso_il >= c.automatico_dal);
}

async function inviaPendenti(fetchImpl) {
  const c = sibill.config();
  const esito = { inviate: 0, errori: [] };
  for (const d of db.all("SELECT * FROM documenti WHERE stato = 'emesso' AND stato_sdi = 'da_inviare' AND emesso_il IS NOT NULL ORDER BY data, tipo, numero").filter((x) => automatica(x, c))) {
    try { if ((await invia(d.id, {}, fetchImpl)).stato_sdi !== 'da_inviare') esito.inviate++; }
    catch (e) {
      esito.errori.push(`N. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''}: ${e.message}`);
      if (e.status === 502) break; // Sibill non risponde o rifiuta il token: inutile insistere con le altre
    }
  }
  return esito;
}

/** Scartate dallo SdI: se i dati fiscali del cliente sono cambiati si rimandano, una volta per ogni correzione. */
async function reinviaCorrette(fetchImpl) {
  const c = sibill.config();
  const esito = { corrette: 0, errori: [] };
  if (c.invio_automatico === false || !c.automatico_dal) return esito;
  for (const d of db.all("SELECT id, numero FROM documenti WHERE stato = 'emesso' AND stato_sdi = 'scartato' AND automatico_fermo = 0 AND emesso_il >= ? ORDER BY id LIMIT 50", c.automatico_dal)) {
    if (!documenti.clienteCorretto(d.id)) continue;
    try { await invia(d.id, { aggiornaDati: true }, fetchImpl); esito.corrette++; }
    catch (e) { esito.errori.push(`N. ${d.numero}: ${e.message}`); if (e.status === 502) break; }
  }
  return esito;
}

/** Appena emesso a mano: parte subito, se l'invio automatico è acceso. Un errore resta scritto sul documento. */
async function dopoEmissione(id, fetchImpl) {
  if (!automatica(db.get('SELECT * FROM documenti WHERE id = ?', id))) return false;
  try { await invia(id, {}, fetchImpl); return true; } catch { return false; }
}

// ── Fatture di Nyxa ──
/** Perché una bozza arrivata da Nyxa non può partire da sola ('' = può partire). */
function motivoFermo(d) {
  if (!d.cliente_id) return 'Manca il cliente';
  const cliente = db.get('SELECT * FROM clienti WHERE id = ?', d.cliente_id);
  const mancanti = datiFatturazioneMancanti(cliente || {});
  if (mancanti.length) return `Al cliente mancano: ${mancanti.join(', ')}`;
  // Per l'estero cambiano natura IVA, bollo e adempimenti: una persona controlla ed emette.
  if ((cliente.nazione || 'IT') !== 'IT') return `Cliente estero (${cliente.nazione}): controlla IVA e dati, poi emettila a mano`;
  if (!(d.imponibile > 0)) return 'L\'importo è zero o negativo';
  const az = db.getSetting('azienda', {});
  if (!az.partita_iva || !az.ragione_sociale) return 'Completa i dati della tua azienda in Impostazioni';
  let ref = {}; try { ref = JSON.parse(d.nyxa_ref); } catch { /* resta vuoto */ }
  const pagamenti = db.all("SELECT * FROM pagamenti_online WHERE nyxa_fattura_id = ? AND soggetto = 'company' AND stato IN ('paid','refunded')", String(ref.invoiceId || ''));
  if (pagamenti.some((p) => p.stato === 'refunded')) return 'Il pagamento online di questa fattura è stato rimborsato: decidi se emetterla';
  const pagato = pagamenti.find((p) => p.stato === 'paid');
  // Iscrizione online non pagata: il contratto non è partito, quindi niente fattura finché la carta non passa.
  if (d.nyxa_metodo === 'card' && !d.nyxa_pagata_il && !pagato) return 'In attesa del pagamento con carta su Nyxa';
  if (pagato && Math.abs(pagato.importo - d.da_pagare) >= 0.01) {
    const senzaIva = Math.abs(pagato.importo - d.imponibile) < 0.01 && d.iva > 0;
    return `Online sono stati pagati ${euro(pagato.importo)}, ma la fattura è di ${euro(d.da_pagare)}${senzaIva ? ': Nyxa ha incassato l\'importo senza IVA' : ''}. Controlla prima di emetterla`;
  }
  return '';
}

/** Bozza di fattura da un pagamento online: importo IVA inclusa scorporato con l'aliquota calcolata da Stripe, collegata al pagamento. */
function daPagamento(x, { aliquota = x.iva_aliquota ?? 22, utenteId = null } = {}) {
  const d = documenti.crea({
    tipo: 'fattura', cliente_id: x.cliente_id, causale: `NYXA — ${x.descrizione}, pagamento del ${String(x.pagato_il).slice(0, 10).split('-').reverse().join('/')}`, modalita_pagamento: 'MP08',
    note_interne: `Pagamento online ${x.riferimento || x.nyxa_id} del ${String(x.pagato_il).slice(0, 10)}`,
    righe: [{ descrizione: `${x.descrizione} NYXA`, quantita: 1, prezzo: Math.round((x.importo / (1 + aliquota / 100)) * 100) / 100, aliquota_perc: aliquota }],
  }, utenteId);
  db.update('pagamenti_online', x.id, { documento_id: d.id, fattura_motivo: '' });
  return d;
}
/** Perché la fattura di un privato non può partire da sola ('' = può partire). */
function motivoPrivato(d, x) {
  const mancanti = datiFatturazioneMancanti(db.get('SELECT * FROM clienti WHERE id = ?', d.cliente_id) || {});
  if (mancanti.length) return `Al cliente mancano: ${mancanti.join(', ')}`;
  if (x.stato !== 'paid' || x.rimborsato > x.importo - 0.01) return 'Il pagamento online è stato rimborsato: decidi se emetterla';
  if (x.iva_paese && x.iva_paese !== 'IT') return `IVA di un altro paese (${x.iva_paese}, ${x.iva_aliquota}%): va dichiarata con il regime OSS, decidi con il commercialista come emetterla`;
  // Lo scorporo può spostare il totale di un centesimo (4,51 € non esiste con l'IVA al 22%): oltre, c'è qualcosa che non torna.
  if (Math.abs(d.da_pagare - x.importo) > 0.015) return `Online sono stati pagati ${euro(x.importo)}, ma la fattura è di ${euro(d.da_pagare)}`;
  const az = db.getSetting('azienda', {});
  return !az.partita_iva || !az.ragione_sociale ? 'Completa i dati della tua azienda in Impostazioni' : '';
}
/** Recesso o rimborso dopo la fattura → nota di credito della sola parte rimborsata. Conta anche le note già fatte a mano. */
function notaDaRimborso(x, esito) {
  const note = db.all("SELECT * FROM documenti WHERE tipo = 'nota_credito' AND documento_origine_id = ?", x.documento_id);
  const resto = Math.round((Math.min(x.rimborsato, x.fatturato) - note.reduce((t, n) => t + n.totale, 0)) * 100) / 100;
  let bozza = note.find((n) => n.stato === 'bozza' && !n.automatico_fermo && /^Rimborso /.test(n.note_interne || ''));
  if (!bozza && resto > 0.015) {
    const f = documenti.carica(x.documento_id), aliquota = f.righe[0]?.aliquota_perc ?? 22;
    bozza = documenti.crea({
      tipo: 'nota_credito', cliente_id: f.cliente_id, documento_origine_id: f.id, modalita_pagamento: 'MP08', causale: `Storno parziale o totale fattura n. ${f.numero_completo} del ${f.data} per rimborso`,
      note_interne: `Rimborso del pagamento online ${x.riferimento || x.nyxa_id}`,
      righe: [{ descrizione: `Rimborso ${x.descrizione} NYXA`, quantita: 1, prezzo: Math.round((resto / (1 + aliquota / 100)) * 100) / 100, aliquota_perc: aliquota }],
    });
    bozza = db.get('SELECT * FROM documenti WHERE id = ?', bozza.id);
  }
  if (bozza) emettiOFerma(bozza, '', esito);
}
/**
 * Pagamenti dei privati incassati poco prima dell'accensione: qualcuno può averli già fatturati altrove. Si fa la bozza solo se
 * né in Nautilus né su Sibill c'è una fattura dello stesso importo da quel giorno in poi; altrimenti il pagamento si segnala.
 */
async function recuperaPagamenti(fetchImpl) {
  const c = sibill.config();
  const esito = { recuperate: 0, errori: [] };
  if (!c.attivo || c.emetti_nyxa === false || !c.automatico_dal || !c.recupera_dal) return esito;
  const elenco = db.all(`SELECT * FROM pagamenti_online WHERE fattura_richiesta = 1 AND soggetto = 'private' AND cliente_id IS NOT NULL AND documento_id IS NULL AND fattura_motivo = ''
    AND stato = 'paid' AND importo > 0 AND rimborsato < importo AND pagato_il >= ? AND pagato_il < ? ORDER BY pagato_il, id`, [c.recupera_dal, c.automatico_dal]);
  if (!elenco.length) return esito;
  const giorno = (x) => String(x.pagato_il).slice(0, 10);
  const nostri = new Set(db.all('SELECT sibill_id FROM documenti WHERE sibill_id IS NOT NULL').map((d) => d.sibill_id));
  const fuori = (await sibill.emessiDal(giorno(elenco[0]), fetchImpl)).filter((s) => s.type === 'INVOICE' && !nostri.has(s.id));
  for (const x of elenco) {
    const qui = db.get(`SELECT d.id, d.numero FROM documenti d WHERE d.tipo = 'fattura' AND d.cliente_id = ? AND ABS(d.totale - ?) < 0.015 AND d.data >= ?
      AND NOT EXISTS (SELECT 1 FROM pagamenti_online p WHERE p.documento_id = d.id)`, [x.cliente_id, x.importo, giorno(x)]);
    const la = fuori.find((s) => Math.abs(Number(s.gross_amount?.amount) - x.importo) < 0.015 && String(s.creation_date).slice(0, 10) >= giorno(x));
    if (qui || la) {
      db.update('pagamenti_online', x.id, { fattura_motivo: `${qui ? 'In Nautilus' : 'Su Sibill'} c'è già una fattura da ${euro(x.importo)}${(qui || la).numero || la?.number ? ` (n. ${qui ? qui.numero : la.number})` : ''}: se è la sua segnala che è a posto, altrimenti fai la fattura` });
      continue;
    }
    // Mentre si leggeva Sibill qualcuno può averla fatta a mano.
    db.tx(() => { if (!db.get('SELECT documento_id FROM pagamenti_online WHERE id = ?', x.id).documento_id) { daPagamento(x); esito.recuperate++; } });
  }
  return esito;
}

/** Privati: una fattura per ogni pagamento incassato dopo l'accensione, una nota di credito per ogni rimborso. */
function emettiPrivati() {
  const c = sibill.config();
  const esito = { emesse: 0, ferme: 0, errori: [] };
  if (!c.attivo || c.emetti_nyxa === false || !c.automatico_dal) return esito;
  const scelti = "fattura_richiesta = 1 AND soggetto = 'private' AND cliente_id IS NOT NULL";
  for (const x of db.all(`SELECT * FROM pagamenti_online WHERE ${scelti} AND documento_id IS NULL AND stato = 'paid' AND importo > 0 AND rimborsato < importo AND pagato_il >= ? ORDER BY pagato_il, id`, c.automatico_dal)) db.tx(() => daPagamento(x));
  for (const x of db.all(`SELECT * FROM pagamenti_online WHERE ${scelti} AND documento_id IN (SELECT id FROM documenti WHERE stato = 'bozza' AND automatico_fermo = 0) ORDER BY pagato_il, id`)) {
    const d = db.get('SELECT * FROM documenti WHERE id = ?', x.documento_id);
    emettiOFerma(d, motivoPrivato(d, x), esito);
  }
  for (const x of db.all(`SELECT p.*, d.totale AS fatturato FROM pagamenti_online p JOIN documenti d ON d.id = p.documento_id
      WHERE p.soggetto = 'private' AND p.rimborsato > 0 AND d.tipo = 'fattura' AND d.stato <> 'bozza' AND d.emesso_il >= ? ORDER BY p.id`, c.automatico_dal)) notaDaRimborso(x, esito);
  return esito;
}

function emettiDaNyxa() {
  const c = sibill.config();
  const esito = { emesse: 0, ferme: 0, errori: [] };
  if (!c.attivo || c.emetti_nyxa === false || !c.automatico_dal) return esito;
  for (const d of db.all("SELECT * FROM documenti WHERE stato = 'bozza' AND tipo = 'fattura' AND nyxa_ref IS NOT NULL AND automatico_fermo = 0 AND nyxa_emessa_il >= ? ORDER BY nyxa_emessa_il, id", c.automatico_dal)) {
    emettiOFerma(d, motivoFermo(d), esito);
  }
  return esito;
}
function emettiOFerma(d, motivo, esito) {
  if (!motivo) {
    try {
      db.tx(() => {
        // La data fiscale è quella di oggi: i numeri devono restare in ordine di data.
        db.update('documenti', d.id, { data: isoDate(new Date()) });
        documenti.emetti(d.id);
      });
      require('./nyxa').dopoEmissione(d.id);
      esito.emesse++;
      return;
    } catch (e) { motivo = e.message; }
  }
  esito.ferme++;
  if (motivo !== d.automatico_motivo) {
    db.update('documenti', d.id, { automatico_motivo: motivo });
    db.log('sdi', `Fattura di Nyxa ferma in bozza (#${d.id}): ${motivo}`, 'avviso');
  }
}

/** Ferma o fa ripartire il lavoro automatico su un documento. */
function ferma(id, fermo = true) {
  if (!db.get('SELECT 1 FROM documenti WHERE id = ?', id)) throw errore(404, 'Documento non trovato');
  db.update('documenti', id, { automatico_fermo: fermo ? 1 : 0 });
  return documenti.carica(id);
}

// ── Esiti ──
async function aggiornaStati(fetchImpl) {
  const esito = { controllate: 0, aggiornate: 0, errori: [] };
  // In viaggio; e le consegnate alla PA, che per qualche settimana può ancora rifiutarle.
  const elenco = db.all(`SELECT id, sibill_id FROM documenti WHERE sibill_id IS NOT NULL AND (stato_sdi IN ('da_inviare','inviato')
    OR (stato_sdi = 'consegnato' AND json_extract(cliente, '$.tipo') = 'pa' AND sdi_inviato_il >= ?)) ORDER BY sdi_inviato_il LIMIT 300`, new Date(Date.now() - 45 * 864e5).toISOString());
  for (const d of elenco) {
    if (inCorso().has(d.id)) continue;
    try {
      esito.controllate++;
      if (registraEsito(d.id, await sibill.documento(d.sibill_id, fetchImpl))) esito.aggiornate++;
    } catch (e) { esito.errori.push(`Esito #${d.id}: ${e.message}`); if (e.status === 502) break; }
  }
  return esito;
}

// ── Fatture dei fornitori ──
async function scaricaPassive(fetchImpl) {
  const { importaFatturaPassiva } = require('./ricezione');
  const c = sibill.config();
  const esito = { lette: 0, importate: 0, errori: [] };
  // Si guarda la data della fattura, che può arrivare con molto ritardo: si rileggono gli ultimi 4 mesi e si saltano quelle già viste.
  const quattroMesi = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  const dal = [c.passive_dal || quattroMesi, quattroMesi].sort().pop();
  const viste = new Set([...db.all('SELECT sibill_id FROM fatture_ricevute WHERE sibill_id IS NOT NULL').map((r) => r.sibill_id), ...db.getSetting('sibill_saltate', [])]);
  const saltate = [];
  for (const s of await sibill.ricevuti(dal, fetchImpl)) {
    // Le autofatture emesse da noi per Sibill sono «ricevute», e gli scontrini o i documenti generici non hanno un XML.
    if (viste.has(s.id) || s.is_e_invoice === false || !['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'PARCEL'].includes(s.type)) continue;
    esito.lette++;
    try {
      const nome = s.file_name || `sibill_${s.id}.xml`;
      const esiti = importaFatturaPassiva(testoXml(await sibill.xmlFattura(s.id, fetchImpl), nome), nome, 'sibill');
      for (const e of esiti) if (e.id) db.update('fatture_ricevute', e.id, { sibill_id: s.id });
      if (!esiti.some((e) => e.id)) saltate.push(s.id);
      esito.importate += esiti.filter((e) => e.esito === 'importato').length;
    } catch (e) { esito.errori.push(`Fattura ${s.number || s.id}: ${e.message}`); }
  }
  if (saltate.length) db.setSetting('sibill_saltate', [...db.getSetting('sibill_saltate', []), ...saltate].slice(-2000));
  if (esito.importate) db.log('ricezione', `${esito.importate} fatture dei fornitori scaricate da Sibill`);
  return esito;
}

// ── Incassi verso Sibill ──
const METODI = { MP01: 'CASH', MP02: 'CHECK', MP05: 'TRANSFER', MP08: 'CARD', MP12: 'RIBA', MP19: 'SDD' };
/** Fatture incassate per intero in Nautilus (bonifico, carta, a mano) → pagate anche su Sibill. */
async function segnaPagate(fetchImpl) {
  const esito = { pagate_sibill: 0, errori: [] };
  for (const d of db.all(`SELECT d.id, d.numero, d.sezionale, d.sibill_id, d.modalita_pagamento, MAX(s.pagato_il) AS pagato_il FROM documenti d JOIN scadenze s ON s.documento_id = d.id
      WHERE d.tipo = 'fattura' AND d.sibill_id IS NOT NULL AND d.sibill_pagata = 0 AND d.stato_sdi NOT IN ('da_inviare','scartato','rifiutato')
      GROUP BY d.id HAVING SUM(s.pagato_il IS NULL) = 0 AND max(MAX(s.pagato_il), COALESCE(substr(d.sdi_inviato_il, 1, 10), '')) >= ? ORDER BY d.id LIMIT 100`, isoDate(new Date(Date.now() - 60 * 864e5)))) {
    try {
      if (!await sibill.segnaPagata(d.sibill_id, { data: String(d.pagato_il).slice(0, 10), metodo: METODI[d.modalita_pagamento] || 'OTHER' }, fetchImpl)) continue; // Sibill non ha ancora le scadenze: al prossimo giro
      db.update('documenti', d.id, { sibill_pagata: 1 });
      esito.pagate_sibill++;
    } catch (e) {
      esito.errori.push(`Incasso della n. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''} su Sibill: ${e.message}`);
      if (e.status === 502) break;
    }
  }
  return esito;
}

// ── Anagrafiche di chi paga online senza fattura ──
/**
 * Di norma ogni privato arriva su Sibill con la sua fattura. Qui si creano quelli con un pagamento senza fattura (bozza eliminata a mano), una volta sola.
 * Si cerca prima per codice fiscale (o P.IVA), per non fare doppioni. Senza codici si cerca per nome solo dopo un invio rimasto
 * senza risposta: due omonimi restano due persone. Un rifiuto non si ripete finché la scheda del cliente non cambia.
 */
async function anagrafiche(fetchImpl) {
  const c = sibill.config();
  const esito = { anagrafiche: 0, errori: [] };
  if (!c.attivo || c.crea_anagrafiche === false || !c.automatico_dal) return esito;
  const elenco = db.all(`SELECT * FROM clienti c WHERE c.sibill_id IS NULL AND (c.sibill_errore = '' OR c.aggiornato_il > c.sibill_tentato_il)
    AND EXISTS (SELECT 1 FROM pagamenti_online p WHERE p.cliente_id = c.id AND p.soggetto = 'private' AND p.stato = 'paid' AND p.importo > 0 AND p.fattura_richiesta = 0 AND p.documento_id IS NULL AND p.pagato_il >= ?)
    ORDER BY c.id LIMIT 50`, c.automatico_dal);
  const segna = (id, dati) => db.update('clienti', id, dati); // non tocca aggiornato_il: la scheda non è cambiata
  for (const k of elenco) {
    const nome = (k.tipo === 'privato' && [k.nome, k.cognome].filter(Boolean).join(' ')) || k.ragione_sociale || k.email;
    const chiave = k.codice_fiscale ? ['tax_number', k.codice_fiscale] : k.partita_iva ? ['vat_number', k.partita_iva] : k.sibill_tentato_il && !k.sibill_errore ? ['company_name', nome] : null;
    try {
      let a = chiave && (await sibill.cercaAnagrafiche(...chiave, fetchImpl))[0];
      if (!a) {
        segna(k.id, { sibill_tentato_il: adesso(), sibill_errore: '' });
        a = await sibill.creaAnagrafica({
          company_name: nome, identity_type: k.tipo === 'privato' ? 'PERSON' : k.tipo === 'pa' ? 'PA' : 'COMPANY', country: k.nazione || 'IT',
          tax_number: k.codice_fiscale || null, vat_number: k.partita_iva || null, address: k.indirizzo || null, postal_code: k.cap || null, city: k.comune || null, province_code: k.provincia || null,
        }, fetchImpl);
      }
      segna(k.id, { sibill_id: String(a.id), sibill_errore: '' });
      esito.anagrafiche++;
    } catch (e) {
      if (e.http === 422 || e.http === 400) segna(k.id, { sibill_errore: e.message, sibill_tentato_il: adesso() });
      esito.errori.push(`Anagrafica di ${nome}: ${e.message}`);
      if (e.http !== 422 && e.http !== 400) break; // rete, token o permessi: vale per tutti, si riprova al prossimo giro
    }
  }
  return esito;
}

// ── Il giro completo ──
const giri = db.perAzienda(() => ({ inCorso: null }));
/** Tutto in fila; una parte che non riesce non ferma le altre. Due giri insieme diventano uno. */
function giro(fetchImpl) {
  const g = giri();
  if (!g.inCorso) g.inCorso = eseguiGiro(fetchImpl).finally(() => { g.inCorso = null; });
  return g.inCorso;
}
async function eseguiGiro(fetchImpl) {
  const c = sibill.config();
  if (!c.attivo) throw errore(400, 'Sibill è spento: accendilo in Impostazioni → Sibill');
  const out = { emesse: 0, ferme: 0, inviate: 0, controllate: 0, aggiornate: 0, importate: 0, errori: [] };
  const parte = async (nome, fn) => {
    try { const { errori = [], ...r } = await fn(); Object.assign(out, r); out.errori.push(...errori); }
    catch (e) { out.errori.push(`${nome}: ${e.message}`); }
  };
  await parte('Fatture di Nyxa', () => emettiDaNyxa());
  await parte('Pagamenti di prima', () => recuperaPagamenti(fetchImpl));
  await parte('Fatture dei privati', () => { const r = emettiPrivati(); return { ...r, emesse: out.emesse + r.emesse, ferme: out.ferme + r.ferme }; });
  await parte('Scartate corrette', () => reinviaCorrette(fetchImpl));
  await parte('Invio', () => inviaPendenti(fetchImpl));
  await parte('Esiti', () => aggiornaStati(fetchImpl));
  await parte('Incassi', () => segnaPagate(fetchImpl));
  await parte('Anagrafiche', () => anagrafiche(fetchImpl));
  if (c.scarica_passive !== false) await parte('Fatture dei fornitori', () => scaricaPassive(fetchImpl));
  const err = out.errori.join(' · ').slice(0, 1500);
  if (err && err !== c.ultimo_errore) db.log('sdi', err, 'avviso'); // lo stesso errore a ogni giro si scrive una volta sola
  sibill.aggiorna({ ultimo_giro: adesso(), ultimo_errore: err });
  return out;
}

/** Cosa aspetta una mano: bozze ferme, invii non riusciti, scartate, vecchie fatture da inviare a mano. */
function daSistemare() {
  const c = sibill.config();
  const base = `SELECT d.id, d.tipo, d.numero, d.sezionale, d.data, d.totale, d.stato, d.stato_sdi, d.automatico_motivo, d.automatico_fermo, d.sdi_errore, d.sdi_messaggio, d.emesso_il,
    COALESCE(NULLIF(json_extract(d.cliente, '$.ragione_sociale'), ''), trim(COALESCE(json_extract(d.cliente,'$.cognome'),'') || ' ' || COALESCE(json_extract(d.cliente,'$.nome'),''))) AS cliente_nome FROM documenti d WHERE`;
  const pagamenti = db.all(`SELECT p.id, p.cliente_id, p.importo, p.pagato_il, p.rimborsato, p.rimborso_fermo, p.fattura_motivo, p.soggetto, p.documento_id,
      COALESCE(NULLIF(k.ragione_sociale, ''), trim(COALESCE(k.nome,'') || ' ' || COALESCE(k.cognome,''))) AS cliente_nome
    FROM pagamenti_online p LEFT JOIN clienti k ON k.id = p.cliente_id
    WHERE (p.fattura_motivo <> '' AND p.documento_id IS NULL AND p.fattura_richiesta = 1) OR p.rimborso_fermo > 0
      OR (p.soggetto = 'company' AND p.rimborsato > 0 AND EXISTS (SELECT 1 FROM documenti d WHERE d.id = p.documento_id AND d.stato <> 'bozza')
        AND p.rimborsato > 0.015 + (SELECT COALESCE(SUM(n.totale), 0) FROM documenti n WHERE n.tipo = 'nota_credito' AND n.documento_origine_id = p.documento_id))
    ORDER BY p.id DESC LIMIT 200`).map((p) => ({ ...p, segnabile: !!p.fattura_motivo && !p.documento_id,
    motivo: p.rimborso_fermo > 0 ? `Stripe non ha ancora restituito ${euro(p.rimborso_fermo)}: Nyxa riprova da sola ogni ora; se resta fermo rimborsa dal pannello di Stripe`
      : p.fattura_motivo || `Rimborsati ${euro(p.rimborsato)} a un'azienda: controlla e fai la nota di credito` }));
  return {
    pagamenti, posta: !!db.getSetting('email', {}).host,
    attivo: !!c.attivo, automatico: !!(c.attivo && c.invio_automatico !== false), automatico_dal: c.automatico_dal || null, ultimo_giro: c.ultimo_giro || null, ultimo_errore: c.ultimo_errore || '',
    ferme: c.attivo ? db.all(`${base} d.stato = 'bozza' AND (d.automatico_motivo <> '' OR d.automatico_fermo = 1) ORDER BY d.id DESC LIMIT 200`) : [],
    non_inviate: c.attivo ? db.all(`${base} d.stato = 'emesso' AND d.stato_sdi = 'da_inviare' AND d.sdi_errore <> '' ORDER BY d.id DESC LIMIT 200`) : [],
    scartate: db.all(`${base} d.stato_sdi IN ('scartato','rifiutato') ORDER BY d.id DESC LIMIT 200`),
    a_mano: c.attivo ? db.all(`${base} d.stato = 'emesso' AND d.stato_sdi = 'da_inviare' AND d.sdi_errore = '' ORDER BY d.id DESC LIMIT 200`).filter((d) => !automatica(d, c)) : [],
  };
}

module.exports = { invia, inviaPendenti, reinviaCorrette, recuperaPagamenti, automatica, dopoEmissione, emettiDaNyxa, emettiPrivati, anagrafiche, daPagamento, motivoFermo, ferma, aggiornaStati, scaricaPassive, giro, daSistemare, registraEsito };
