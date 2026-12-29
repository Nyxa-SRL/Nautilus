// Lavoro dei venditori: trattative, preventivi e link personale.
//
// Chi vede cosa: una trattativa è privata del suo venditore. Il titolare può passarla a un collega o aggiungerne altri; chi è
// aggiunto ci lavora ma non la può passare né eliminare. Amministratori e ufficio vedono tutto.
//
// Due modi di vendere NYXA:
// - indiretta: il cliente si iscrive da solo dal link del venditore (nyxa.it/azienda?venditore=CODICE, fino a 500 postazioni).
//   Alla sincronizzazione nasce la trattativa già vinta, assegnata a quel venditore;
// - diretta: il venditore compila il preventivo qui, Nautilus lo pubblica su Nyxa e il cliente dal link lo accetta, si iscrive e paga.
// Stesso giro per i partner (contratto a canone mensile) e per gli altri prodotti e servizi (solo accettazione, poi fattura da qui).
const crypto = require('crypto');
const db = require('../db');
const documenti = require('./documenti');
const anagrafiche = require('./anagrafiche');
const prove = require('./prove');
const { isoDate, r2 } = require('./importi');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const nyxa = () => require('./nyxa');
const venditore = (u) => u?.ruolo === 'consulente';
const adesso = () => new Date().toISOString();
const NOME = "CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END";
/** Condizione SQL: la trattativa `t` è del consulente `@mio` (titolare o aggiunto). */
const MIA = '(t.consulente_id = @mio OR EXISTS (SELECT 1 FROM trattativa_consulenti tc WHERE tc.trattativa_id = t.id AND tc.consulente_id = @mio))';

// ── Chi può fare cosa ─────────────────────────────────────────────────────────
/** Trattativa con controllo di accesso. `titolare`: serve essere il titolare (o l'ufficio), non basta essere stati aggiunti. */
function carica(id, utente, { titolare = false } = {}) {
  const t = db.get(`SELECT t.*, ${NOME} AS cliente_nome, c.email AS cliente_email, c.nyxa_id AS cliente_nyxa_id, k.nome AS consulente_nome
    FROM trattative t JOIN clienti c ON c.id = t.cliente_id LEFT JOIN consulenti k ON k.id = t.consulente_id WHERE t.id = ?`, Number(id));
  if (!t) throw errore(404, 'Trattativa non trovata');
  t.venditori = db.all('SELECT k.id, k.nome, k.colore FROM trattativa_consulenti tc JOIN consulenti k ON k.id = tc.consulente_id WHERE tc.trattativa_id = ? ORDER BY k.nome', t.id);
  if (venditore(utente)) {
    const mio = utente.consulente_id;
    const sua = !!mio && t.consulente_id === mio;
    // Per chi non c'entra la trattativa «non esiste»: non si rivela nemmeno che un collega sta seguendo quel cliente.
    if (!sua && !t.venditori.some((v) => v.id === mio)) throw errore(404, 'Trattativa non trovata');
    if (titolare && !sua) throw errore(403, 'Lo può fare solo il venditore titolare della trattativa');
    t.titolare = sua;
  } else t.titolare = true;
  return t;
}
/** Il venditore può lavorare con questo cliente? (suo, o legato a una trattativa in cui c'è) */
const vedeCliente = (clienteId, utente) => !venditore(utente) || !!db.get(`SELECT 1 FROM clienti c WHERE c.id = @id AND (c.consulente_id = @mio
  OR EXISTS (SELECT 1 FROM trattative t WHERE t.cliente_id = c.id AND ${MIA}))`, [{ id: Number(clienteId), mio: utente.consulente_id || -1 }]);
function controllaCliente(clienteId, utente) {
  if (!vedeCliente(clienteId, utente)) throw errore(403, 'Questo cliente è seguito da un altro venditore: chiedi all\'ufficio');
}
/** Un venditore lavora solo sui preventivi delle trattative in cui c'è. */
function controllaDocumento(id, utente) {
  const d = db.get('SELECT id, tipo, trattativa_id FROM documenti WHERE id = ?', Number(id));
  if (!d) throw errore(404, 'Documento non trovato');
  if (!venditore(utente)) return d;
  if (d.tipo !== 'preventivo' || !d.trattativa_id) throw errore(403, 'Il tuo ruolo non consente questa operazione');
  carica(d.trattativa_id, utente);
  return d;
}

const diario = (t, testo, utente) => db.insert('attivita', { cliente_id: t.cliente_id, trattativa_id: t.id, tipo: 'sistema', testo, utente_id: utente?.id || null });

// ── Trattative ────────────────────────────────────────────────────────────────
function elenco({ chiuse, consulente_id } = {}, utente) {
  const righe = db.all(`SELECT t.*, ${NOME} AS cliente_nome, k.nome AS consulente_nome,
      (SELECT group_concat(x.nome, ', ') FROM trattativa_consulenti tc JOIN consulenti x ON x.id = tc.consulente_id WHERE tc.trattativa_id = t.id) AS altri_venditori,
      (SELECT d.preventivo_nyxa_stato || '|' || d.stato FROM documenti d WHERE d.trattativa_id = t.id AND d.tipo = 'preventivo' AND d.stato <> 'annullato' ORDER BY d.id DESC LIMIT 1) AS preventivo
    FROM trattative t JOIN clienti c ON c.id = t.cliente_id LEFT JOIN consulenti k ON k.id = t.consulente_id
    WHERE (@mio IS NULL OR ${MIA}) AND (@chiuse = 1 OR t.fase NOT IN ('vinta','persa') OR t.aggiornato_il >= date('now','-30 days'))
    ORDER BY t.aggiornato_il DESC`, [{ mio: venditore(utente) ? utente.consulente_id || -1 : Number(consulente_id) || null, chiuse: chiuse ? 1 : 0 }]);
  return righe;
}

function scheda(id, utente) {
  const t = carica(id, utente);
  prove.daDocumenti(t.id);
  t.prove = prove.elenco(t.id);
  t.passi = prove.passi(t.prove.map((p) => p.tipo));
  const docs = venditore(utente) ? "AND tipo = 'preventivo'" : '';
  t.documenti = db.all(`SELECT id, tipo, sezionale, numero, data, stato, stato_sdi, imponibile, totale, valido_fino, email_inviata_il, offerta, preventivo_nyxa_url, preventivo_nyxa_stato, preventivo_nyxa_errore
    FROM documenti WHERE trattativa_id = ? ${docs} ORDER BY id DESC`, t.id).map((d) => ({ ...d, offerta: d.offerta ? JSON.parse(d.offerta) : null }));
  t.attivita = db.all('SELECT a.*, u.nome AS utente_nome FROM attivita a LEFT JOIN utenti u ON u.id = a.utente_id WHERE a.trattativa_id = ? ORDER BY a.creato_il DESC, a.id DESC LIMIT 100', t.id);
  t.nyxa_attivo = !!db.getSetting('nyxa', {}).attivo;
  return t;
}

function crea(input, utente) {
  if (input.cliente_id) controllaCliente(input.cliente_id, utente);
  const { id } = anagrafiche.crea('trattative', { ...input, consulente_id: venditore(utente) ? utente.consulente_id : input.consulente_id || null });
  if (input.fase === 'vinta') db.update('trattative', id, { vinta_il: adesso() });
  return carica(id, utente);
}
function modifica(id, input, utente) {
  const t = carica(id, utente);
  const { consulente_id, ...resto } = input;
  if (resto.cliente_id && Number(resto.cliente_id) !== t.cliente_id) controllaCliente(resto.cliente_id, utente);
  // Il venditore si cambia con «Passa», che lascia traccia; dall'ufficio va bene anche il campo della scheda.
  const nuovo = !venditore(utente) && consulente_id !== undefined ? Number(consulente_id) || null : undefined;
  return db.tx(() => {
    anagrafiche.modifica('trattative', t.id, resto);
    if (resto.fase && resto.fase !== t.fase) db.update('trattative', t.id, { vinta_il: resto.fase === 'vinta' ? adesso() : null });
    if (nuovo !== undefined && nuovo !== t.consulente_id) {
      if (nuovo) passa(t.id, { consulente_id: nuovo }, utente);
      else db.update('trattative', t.id, { consulente_id: null });
    }
    return carica(t.id, null);
  });
}
function elimina(id, utente) {
  const t = carica(id, utente, { titolare: true });
  if (db.get("SELECT 1 FROM documenti WHERE trattativa_id = ? AND stato <> 'bozza'", t.id)) throw errore(409, 'Ha preventivi o fatture già emessi: segnala come persa invece di eliminarla');
  db.tx(() => {
    db.run("DELETE FROM documenti WHERE trattativa_id = ? AND stato = 'bozza' AND tipo = 'preventivo'", t.id);
    anagrafiche.elimina('trattative', t.id);
  });
}

const collega = (consulenteId) => {
  const k = db.get('SELECT id, nome FROM consulenti WHERE id = ? AND attivo = 1', Number(consulenteId) || 0);
  if (!k) throw errore(400, 'Scegli un venditore attivo');
  return k;
};
/** Passa la trattativa a un altro venditore. `resta`: chi la cede rimane aggiunto. Il cliente segue, se era suo. */
function passa(id, { consulente_id, resta = false } = {}, utente) {
  const t = carica(id, utente, { titolare: true });
  const k = collega(consulente_id);
  if (k.id === t.consulente_id) throw errore(409, 'È già sua');
  db.tx(() => {
    db.run('DELETE FROM trattativa_consulenti WHERE trattativa_id = ? AND consulente_id = ?', [t.id, k.id]);
    if (resta && t.consulente_id) db.run('INSERT OR IGNORE INTO trattativa_consulenti (trattativa_id, consulente_id) VALUES (?,?)', [t.id, t.consulente_id]);
    db.update('trattative', t.id, { consulente_id: k.id, aggiornato_il: adesso() });
    // Con altre trattative aperte sullo stesso cliente, la scheda resta a chi l'aveva.
    const altre = db.get("SELECT 1 FROM trattative WHERE cliente_id = ? AND consulente_id = ? AND id <> ? AND fase NOT IN ('vinta','persa')", [t.cliente_id, t.consulente_id || -1, t.id]);
    if (!altre) db.run('UPDATE clienti SET consulente_id = ? WHERE id = ? AND consulente_id IS ?', [k.id, t.cliente_id, t.consulente_id]);
    diario(t, `Trattativa «${t.titolo}» passata${t.consulente_nome ? ` da ${t.consulente_nome}` : ''} a ${k.nome}`, utente);
  });
  return { ok: true };
}
function aggiungiVenditore(id, consulenteId, utente) {
  const t = carica(id, utente, { titolare: true });
  const k = collega(consulenteId);
  if (k.id === t.consulente_id || t.venditori.some((v) => v.id === k.id)) throw errore(409, `${k.nome} c'è già`);
  db.tx(() => { db.run('INSERT INTO trattativa_consulenti (trattativa_id, consulente_id) VALUES (?,?)', [t.id, k.id]); diario(t, `${k.nome} aggiunto alla trattativa «${t.titolo}»`, utente); });
  return { ok: true };
}
function togliVenditore(id, consulenteId, utente) {
  // Chi è stato aggiunto può uscire da solo; gli altri li toglie il titolare.
  const t = carica(id, utente, { titolare: !(venditore(utente) && utente.consulente_id === Number(consulenteId)) });
  const k = t.venditori.find((v) => v.id === Number(consulenteId));
  if (!k) throw errore(404, 'Non è tra i venditori di questa trattativa');
  db.tx(() => { db.run('DELETE FROM trattativa_consulenti WHERE trattativa_id = ? AND consulente_id = ?', [t.id, k.id]); diario(t, `${k.nome} tolto dalla trattativa «${t.titolo}»`, utente); });
  return { ok: true };
}

// ── Preventivi ────────────────────────────────────────────────────────────────
const intero = (v) => (v === '' || v == null ? undefined : Number(v));
const parametri = (o) => ({ kind: o.genere === 'partner' ? 'partner' : 'business', seats: intero(o.postazioni), declared: intero(o.utenti), years: intero(o.anni) || 1,
  monthly: intero(o.prezzo_mese), discountPercent: intero(o.sconto_perc) || 0, pricePerUser: intero(o.prezzo_utente) });
/** Il prezzo lo calcola Nyxa, che ha il listino: qui non se ne tiene una copia. */
function prezzoNyxa(offerta, fetchImpl) {
  const q = Object.entries(parametri(offerta)).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return nyxa().chiama(`/quotes/price?${q}`, {}, fetchImpl);
}

/** Preventivo in bozza per una trattativa. genere: 'aziende' | 'partner' (NYXA, prezzo da Nyxa) oppure 'prodotti' (righe libere o dal listino). */
async function creaPreventivo(trattativaId, input, utente, fetchImpl) {
  const t = carica(trattativaId, utente);
  const giorni = Number(input.giorni) || Number(db.getSetting('documenti', {}).validita_preventivo_giorni) || 30;
  if (!Number.isInteger(giorni) || giorni < 1 || giorni > 365) throw errore(400, 'Validità: da 1 a 365 giorni');
  const oltre = (perc) => { const max = db.getSetting('vendite', {}).sconto_max_venditori ?? 20; if (venditore(utente) && perc > max) throw errore(403, `Sconto del ${r2(perc)}%: da solo puoi arrivare al ${max}%. Chiedi all'ufficio di preparare il preventivo`); };
  const base = { tipo: 'preventivo', cliente_id: t.cliente_id, trattativa_id: t.id, note: String(input.note || '').trim() };
  let offerta = null; let righe = input.righe; let causale = t.titolo;
  if (['aziende', 'partner'].includes(input.genere)) {
    const pr = await prezzoNyxa(input, fetchImpl);
    oltre(Number(pr.belowListPercent) || 0);
    offerta = { genere: input.genere, ...parametri(input), prezzo: pr };
    causale = pr.title;
    righe = [{ descrizione: pr.description, quantita: pr.quantity || 1, um: pr.unit || '', prezzo: pr.unitPrice, aliquota_perc: 22 }];
  } else if (input.genere !== 'prodotti') throw errore(400, 'Scegli cosa stai offrendo');
  if (!Array.isArray(righe) || !righe.some((x) => String(x.descrizione || '').trim())) throw errore(400, 'Aggiungi almeno una riga');
  if (!offerta) oltre(Math.max(0, ...righe.map((x) => Number(x.sconto_perc) || 0)));
  const d = db.tx(() => {
    const doc = documenti.crea({ ...base, causale, righe }, utente?.id || null);
    db.update('documenti', doc.id, { offerta: offerta ? JSON.stringify(offerta) : null, valido_fino: isoDate(new Date(Date.now() + giorni * 864e5)) });
    return documenti.carica(doc.id);
  });
  return d;
}

/** Corpo per Nyxa: dati del cliente già noti, così sulla pagina li trova compilati. */
function perNyxa(d, t) {
  const c = db.get('SELECT * FROM clienti WHERE id = ?', d.cliente_id) || {};
  const ref = db.get("SELECT nome FROM referenti WHERE cliente_id = ? ORDER BY id LIMIT 1", c.id || 0);
  const k = t.consulente_id ? db.get('SELECT nome, codice_vendita FROM consulenti WHERE id = ?', t.consulente_id) : null;
  const o = d.offerta;
  const nyxaId = c.nyxa_id && !String(c.nyxa_id).startsWith('u:') ? c.nyxa_id : null;
  return {
    externalId: `${installazione()}:${db.aziendaCorrente()}:${d.id}`, number: d.numero_completo, title: d.causale, notes: d.note || '', expiresAt: `${d.valido_fino}T21:59:59.000Z`,
    seller: { name: k?.nome || '', code: k?.codice_vendita || '' }, issuer: db.getSetting('azienda', {}).ragione_sociale || '', companyId: nyxaId,
    customer: { companyName: c.ragione_sociale || `${c.nome} ${c.cognome}`.trim(), contactName: ref?.nome || `${c.nome || ''} ${c.cognome || ''}`.trim(), email: c.email, phone: c.telefono || c.cellulare, country: c.nazione || 'IT',
      vatNumber: c.partita_iva, fiscalCode: c.codice_fiscale === c.partita_iva ? '' : c.codice_fiscale, street: c.indirizzo, zip: c.cap, city: c.comune, province: c.provincia, sdi: c.codice_destinatario === '0000000' ? '' : c.codice_destinatario, pec: c.pec },
    ...(o ? { kind: o.kind, seats: o.seats, declared: o.declared, years: o.years, monthly: o.monthly, discountPercent: o.discountPercent, pricePerUser: o.pricePerUser, expectedNet: d.imponibile }
      : { kind: 'products', lines: d.righe.map((x) => ({ description: x.descrizione, quantity: x.quantita, unit: x.um, unitPrice: x.prezzo, discountPercent: x.sconto_perc, vatRate: x.aliquota_perc, total: x.totale })), net: d.imponibile, vat: d.iva, gross: d.totale }),
  };
}
// Distingue questa installazione da un'altra collegata alla stessa Nyxa.
const installazione = () => db.nelPrincipale(() => {
  let id = db.getSetting('installazione');
  if (!id) { id = crypto.randomBytes(8).toString('hex'); db.setSetting('installazione', id); }
  return id;
});

async function pubblica(docId, fetchImpl) {
  const d = documenti.carica(docId);
  if (!d.trattativa_id) throw errore(400, 'Collega il preventivo a una trattativa');
  try {
    const { quote } = await nyxa().chiama('/quotes', { method: 'POST', body: perNyxa(d, db.get('SELECT * FROM trattative WHERE id = ?', d.trattativa_id)) }, fetchImpl);
    if (!/^https?:\/\//.test(quote?.url || '')) throw errore(502, 'Nyxa non ha restituito il link del preventivo');
    db.update('documenti', d.id, { preventivo_nyxa_id: String(quote.id), preventivo_nyxa_url: quote.url, preventivo_nyxa_stato: quote.status, preventivo_nyxa_errore: '' });
  } catch (e) {
    db.update('documenti', d.id, { preventivo_nyxa_errore: e.message });
    throw e;
  }
}

/**
 * Manda il preventivo: gli dà il numero, lo pubblica su Nyxa (se collegata) e, se richiesto, lo spedisce per email con PDF e link.
 * Ripetibile: quello che è già riuscito non si rifà, quindi dopo un errore basta riprovare.
 */
async function inviaPreventivo(docId, { email: conEmail = true, a, testo } = {}, utente, fetchImpl) {
  controllaDocumento(docId, utente);
  let d = documenti.carica(docId);
  if (d.tipo !== 'preventivo') throw errore(400, 'Non è un preventivo');
  if (!d.trattativa_id) throw errore(400, 'Collega il preventivo a una trattativa');
  if (!['bozza', 'emesso'].includes(d.stato)) throw errore(409, 'Il preventivo è già chiuso');
  if (d.valido_fino && d.valido_fino < isoDate(new Date())) throw errore(409, 'Il preventivo è scaduto: fanne uno nuovo');
  const nyxaAttiva = !!db.getSetting('nyxa', {}).attivo;
  if (d.offerta && !nyxaAttiva) throw errore(400, 'Il connettore Nyxa è spento: il cliente non potrebbe accettare. Accendilo in Impostazioni');
  const dest = String(a || d.cliente.email || db.get('SELECT email FROM clienti WHERE id = ?', d.cliente_id)?.email || '').trim();
  if (conEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dest)) throw errore(400, 'Manca l\'email del cliente: aggiungila alla sua scheda');
  if (d.stato === 'bozza') d = documenti.emetti(d.id);
  if (!d.valido_fino) { db.update('documenti', d.id, { valido_fino: isoDate(new Date(Date.now() + 30 * 864e5)) }); }
  if (nyxaAttiva && !d.preventivo_nyxa_url) { await pubblica(d.id, fetchImpl); }
  d = documenti.carica(d.id);
  const t = db.get('SELECT * FROM trattative WHERE id = ?', d.trattativa_id);
  if (['nuova', 'contattato'].includes(t.fase)) db.update('trattative', t.id, { fase: 'proposta', probabilita: anagrafiche.PROBABILITA.proposta, aggiornato_il: adesso() });
  if (!(t.valore > 0)) db.update('trattative', t.id, { valore: d.offerta?.prezzo?.contractValue || d.imponibile });
  if (conEmail) {
    const pdf = require('./pdf');
    const az = db.getSetting('azienda', {});
    const titolo = `Preventivo n. ${d.numero_completo} del ${pdf.dataIt(d.data)}`;
    await require('./email').invia({
      a: dest, oggetto: `${titolo} — ${az.ragione_sociale || ''}`.trim(),
      testo: [String(testo || '').trim() || `Gentile cliente,\nle mandiamo il preventivo per «${d.causale || t.titolo}», di ${pdf.euro(d.totale)} IVA inclusa, valido fino al ${pdf.dataIt(d.valido_fino)}.`,
        d.preventivo_nyxa_url ? `Può leggerlo e accettarlo qui:\n${d.preventivo_nyxa_url}` : '', 'Il preventivo è anche in allegato in PDF.', `Cordiali saluti\n${az.ragione_sociale || ''}`].filter(Boolean).join('\n\n'),
      allegati: [{ filename: `Preventivo ${d.numero_completo.replace(/\//g, '-')}.pdf`, content: await pdf.genera(d) }],
    });
    db.update('documenti', d.id, { email_inviata_il: adesso() });
    diario(t, `Mandato al cliente: ${titolo}`, utente);
  }
  prove.daDocumenti(t.id);
  return documenti.carica(d.id);
}

/** Ritira un preventivo mandato: il link smette di funzionare. */
async function ritiraPreventivo(docId, utente, fetchImpl) {
  controllaDocumento(docId, utente);
  const d = documenti.carica(docId);
  if (d.tipo !== 'preventivo' || d.stato !== 'emesso') throw errore(409, 'Si ritira solo un preventivo mandato e non ancora accettato');
  if (d.preventivo_nyxa_id) await nyxa().chiama(`/quotes/${encodeURIComponent(d.preventivo_nyxa_id)}/withdraw`, { method: 'POST', body: {} }, fetchImpl);
  db.update('documenti', d.id, { stato: 'annullato', preventivo_nyxa_stato: d.preventivo_nyxa_id ? 'withdrawn' : '', aggiornato_il: adesso() });
  if (d.trattativa_id) diario(db.get('SELECT * FROM trattative WHERE id = ?', d.trattativa_id), `Ritirato il preventivo n. ${d.numero_completo}`, utente);
  return documenti.carica(d.id);
}

// ── Da Nyxa ───────────────────────────────────────────────────────────────────
/** Collega il cliente della trattativa all'azienda nata su Nyxa: una scheda sola, anche se la sincronizzazione ne aveva già creata un'altra. */
function collegaAzienda(clienteId, companyId) {
  const altro = db.get('SELECT id FROM clienti WHERE nyxa_id = ?', companyId);
  if (altro?.id === clienteId) return;
  const c = db.get('SELECT nyxa_id FROM clienti WHERE id = ?', clienteId);
  if (c.nyxa_id && c.nyxa_id !== companyId) return; // già collegato a un'altra: due aziende davvero diverse
  if (altro) require('./clienti').unisci(clienteId, altro.id);
  else db.update('clienti', clienteId, { nyxa_id: companyId });
}

function chiudiVinta(t, companyId, quando) {
  if (t.fase !== 'vinta') {
    db.update('trattative', t.id, { fase: 'vinta', probabilita: 100, vinta_il: quando || adesso(), aggiornato_il: adesso() });
    diario(t, `Trattativa «${t.titolo}» vinta`);
  }
  if (companyId && !t.nyxa_azienda_id && !db.get('SELECT 1 FROM trattative WHERE nyxa_azienda_id = ?', companyId)) db.update('trattative', t.id, { nyxa_azienda_id: companyId });
}

/** Un preventivo letto da Nyxa: aggiorna documento, trattativa e prove. → true se è cambiato lo stato */
function registraPreventivo(q) {
  const d = db.get("SELECT * FROM documenti WHERE preventivo_nyxa_id = ? AND tipo = 'preventivo'", String(q.id));
  if (!d?.trattativa_id) return false;
  const t = db.get('SELECT * FROM trattative WHERE id = ?', d.trattativa_id);
  const p = (k, x) => prove.automatica(t.id, `nyxa:${q.id}:${k}`, { documento_id: d.id, ...x });
  const n = `n. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''}`;
  if (q.openedAt) p('aperto', { tipo: 'aperto', titolo: `Preventivo ${n} aperto dal cliente`, quando: q.openedAt });
  if (q.acceptedAt) {
    const a = q.acceptance || {};
    p('accettato', { tipo: 'accettato', titolo: `Preventivo ${n} accettato online${a.name ? ` da ${a.name}` : ''}`, quando: q.acceptedAt,
      note: [a.email && `Confermato con il codice mandato a ${a.email}`, a.termsVersion && `Termini versione ${a.termsVersion}`, a.clauses?.length && `Clausole approvate: ${a.clauses.join(', ')}`, a.ip && `Indirizzo ${a.ip}`, a.hash && `Impronta dell'offerta ${a.hash}`].filter(Boolean).join('\n') });
    if (q.companyId) p('iscrizione', { tipo: 'iscrizione', titolo: q.kind === 'partner' ? 'Partner attivato su Nyxa' : 'Azienda iscritta su Nyxa', quando: q.acceptedAt });
  }
  if (q.paidAt) p('pagato', { tipo: 'pagamento', titolo: 'Pagamento ricevuto su Nyxa', quando: q.paidAt });
  if (q.status === 'declined') p('rifiutato', { tipo: 'rifiutato', titolo: `Preventivo ${n} rifiutato dal cliente`, note: q.declineReason || '', quando: q.declinedAt });
  if (q.status === d.preventivo_nyxa_stato) return false;
  db.update('documenti', d.id, { preventivo_nyxa_stato: q.status, stato: { accepted: 'accettato', declined: 'rifiutato', withdrawn: 'annullato' }[q.status] || d.stato, aggiornato_il: adesso() });
  if (q.status === 'accepted') {
    if (q.companyId) collegaAzienda(d.cliente_id, String(q.companyId));
    chiudiVinta(t, q.companyId ? String(q.companyId) : null, q.acceptedAt);
    // Prodotti e servizi: la fattura si fa da qui. Resta in bozza, perché prima può esserci da consegnare.
    if (q.kind === 'products' && !db.get("SELECT 1 FROM documenti WHERE documento_origine_id = ? AND tipo = 'fattura'", d.id)) {
      completaCliente(d.cliente_id, q.customer);
      const f = documenti.converti(d.id, 'fattura', null);
      diario(t, `Preparata la fattura in bozza (#${f.id}) dal preventivo accettato: controllala ed emettila`);
    }
  } else if (q.status === 'declined') diario(t, `Il cliente ha rifiutato il preventivo ${n}${q.declineReason ? `: ${q.declineReason}` : ''}`);
  return true;
}
/** I dati fiscali che il cliente ha scritto accettando completano la sua scheda (solo i campi vuoti). */
function completaCliente(id, x = {}) {
  const c = db.get('SELECT * FROM clienti WHERE id = ?', id);
  const { controllaCliente: controlla, normalizzaCliente } = require('./validazione');
  const dati = normalizzaCliente({ partita_iva: x.vatNumber || '', codice_fiscale: x.fiscalCode || '', indirizzo: x.street || '', cap: x.zip || '', comune: x.city || '', provincia: x.province || '', codice_destinatario: x.sdi || '', pec: x.pec || '' });
  const patch = Object.fromEntries(Object.entries(dati).filter(([k, v]) => v && !c[k]));
  for (const k of Object.keys(controlla({ ...c, ...patch }).errori)) delete patch[k];
  if (Object.keys(patch).length) db.update('clienti', id, patch);
}

/** Prima delle aziende: così quella nata da un preventivo trova già la sua scheda e non se ne crea una seconda. */
async function sincronizzaPreventivi(esito, fetchImpl) {
  esito.preventivi = { letti: 0, cambiati: 0 };
  if (!db.get('SELECT 1 FROM documenti WHERE preventivo_nyxa_id IS NOT NULL LIMIT 1')) return;
  const { quotes } = await nyxa().chiama('/quotes', {}, fetchImpl);
  for (const q of quotes || []) {
    esito.preventivi.letti++;
    if (db.tx(() => registraPreventivo(q))) esito.preventivi.cambiati++;
  }
}

/** Vendita indiretta: aziende iscritte dal link di un venditore → cliente e trattativa vinta a suo nome. */
function daLink(aziende) {
  let n = 0;
  for (const a of aziende) {
    const codice = a.sale?.code;
    if (!codice || a.sale.quoteId || db.get('SELECT 1 FROM trattative WHERE nyxa_azienda_id = ?', String(a.id))) continue;
    const k = db.get('SELECT id, nome FROM consulenti WHERE codice_vendita = ?', codice);
    const c = db.get('SELECT id, consulente_id FROM clienti WHERE nyxa_id = ?', String(a.id));
    if (!k || !c) continue;
    db.tx(() => {
      const quando = a.sale.at || a.createdAt || adesso();
      const id = db.insert('trattative', { cliente_id: c.id, titolo: `NYXA · ${a.name}`, valore: r2(a.sale.amount || 0), fase: 'vinta', probabilita: 100, consulente_id: k.id, canale: 'indiretta', vinta_il: quando, nyxa_azienda_id: String(a.id) });
      if (!c.consulente_id) db.update('clienti', c.id, { consulente_id: k.id });
      prove.automatica(id, `nyxa:${a.id}:iscrizione`, { tipo: 'iscrizione', titolo: `Iscrizione online dal link di ${k.nome}`, quando,
        note: ['Termini e clausole accettati con codice via email', a.sale.termsVersion && `Termini versione ${a.sale.termsVersion}`].filter(Boolean).join('\n') });
      diario({ id, cliente_id: c.id }, `Vendita dal link di ${k.nome}`);
    });
    n++;
  }
  return n;
}
/** Le fatture di Nyxa di un'azienda nata da una trattativa si agganciano a quella trattativa (il primo anno di contratto). */
function agganciaFatture() {
  db.run(`UPDATE documenti SET trattativa_id = (SELECT t.id FROM trattative t WHERE t.nyxa_azienda_id = json_extract(documenti.nyxa_ref, '$.companyId')
      AND substr(COALESCE(documenti.nyxa_emessa_il, documenti.data), 1, 10) < date(t.vinta_il, '+12 months'))
    WHERE trattativa_id IS NULL AND nyxa_ref IS NOT NULL AND json_extract(nyxa_ref, '$.companyId') IN (SELECT nyxa_azienda_id FROM trattative WHERE nyxa_azienda_id IS NOT NULL)`);
}

// ── Link del venditore ────────────────────────────────────────────────────────
function link(consulenteId) {
  const k = db.get('SELECT id, nome, codice_vendita FROM consulenti WHERE id = ?', consulenteId || 0);
  const url = db.getSetting('nyxa', {}).url;
  if (!k || !url) return null;
  let codice = k.codice_vendita;
  if (!codice) {
    const base = k.nome.normalize('NFD').replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 8) || 'VENDITA';
    do codice = `${base}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`; while (db.get('SELECT 1 FROM consulenti WHERE codice_vendita = ?', codice));
    db.update('consulenti', k.id, { codice_vendita: codice });
  }
  return { codice, url: `${url}/azienda?venditore=${codice}` };
}

// ── Riepilogo: numeri dei venditori e registro delle prove ────────────────────
function riepilogo({ dal, al, consulente_id } = {}, utente) {
  prove.daDocumenti();
  const p = { mio: venditore(utente) ? utente.consulente_id || -1 : Number(consulente_id) || null, dal: dal || `${new Date().getFullYear()}-01-01`, al: al || '9999-12-31' };
  const vinte = db.all(`SELECT t.id, t.titolo, t.valore, t.canale, t.vinta_il, t.consulente_id, t.cliente_id, ${NOME} AS cliente_nome, k.nome AS consulente_nome,
      (SELECT group_concat(DISTINCT x.tipo) FROM prove_vendita x WHERE x.trattativa_id = t.id) AS tipi, (SELECT COUNT(*) FROM prove_vendita x WHERE x.trattativa_id = t.id) AS prove
    FROM trattative t JOIN clienti c ON c.id = t.cliente_id LEFT JOIN consulenti k ON k.id = t.consulente_id
    WHERE t.fase = 'vinta' AND substr(COALESCE(t.vinta_il, t.aggiornato_il),1,10) BETWEEN @dal AND @al AND (@mio IS NULL OR ${MIA}) ORDER BY t.vinta_il DESC`, [p])
    .map(({ tipi, ...t }) => ({ ...t, passi: prove.passi(String(tipi || '').split(',')) }));
  const aperte = db.all(`SELECT t.id, t.valore, t.probabilita, t.consulente_id, k.nome AS consulente_nome FROM trattative t LEFT JOIN consulenti k ON k.id = t.consulente_id
    WHERE t.fase NOT IN ('vinta','persa') AND (@mio IS NULL OR ${MIA})`, [p]);
  const perse = db.get(`SELECT COUNT(*) AS n FROM trattative t WHERE t.fase = 'persa' AND substr(t.aggiornato_il,1,10) BETWEEN @dal AND @al AND (@mio IS NULL OR ${MIA})`, [p]).n;
  // Dimostrazioni e prove del servizio: quelle ancora in corso vanno chiuse con un esito.
  const dimostrazioni = db.all(`SELECT x.id, x.trattativa_id, x.tipo, x.titolo, x.esito, x.quando, t.titolo AS trattativa, t.fase, ${NOME} AS cliente_nome, k.nome AS consulente_nome
    FROM prove_vendita x JOIN trattative t ON t.id = x.trattativa_id JOIN clienti c ON c.id = t.cliente_id LEFT JOIN consulenti k ON k.id = t.consulente_id
    WHERE x.origine = 'manuale' AND x.tipo IN ('dimostrazione','prova') AND substr(x.quando,1,10) BETWEEN @dal AND @al AND (@mio IS NULL OR ${MIA}) ORDER BY x.esito = 'in_corso' DESC, x.quando DESC LIMIT 500`, [p]);
  const gruppi = new Map();
  const di = (t) => { const k = t.consulente_id || 0; if (!gruppi.has(k)) gruppi.set(k, { consulente_id: t.consulente_id, nome: t.consulente_nome || 'Senza venditore', vinte: 0, venduto: 0, indirette: 0, aperte: 0, in_gioco: 0 }); return gruppi.get(k); };
  for (const t of vinte) { const g = di(t); g.vinte++; g.venduto = r2(g.venduto + t.valore); if (t.canale === 'indiretta') g.indirette++; }
  for (const t of aperte) { const g = di(t); g.aperte++; g.in_gioco = r2(g.in_gioco + t.valore); }
  const somma = (l) => r2(l.reduce((s, t) => s + t.valore, 0));
  return {
    kpi: { vinte: vinte.length, venduto: somma(vinte), aperte: aperte.length, in_gioco: somma(aperte), ponderato: r2(aperte.reduce((s, t) => s + (t.valore * t.probabilita) / 100, 0)), perse,
      conversione: vinte.length + perse ? r2((vinte.length / (vinte.length + perse)) * 100) : 0, incomplete: vinte.filter((t) => t.passi.some((x) => !x.fatto)).length },
    vendite: vinte, dimostrazioni, venditori: [...gruppi.values()].sort((a, b) => b.venduto - a.venduto),
    link: venditore(utente) ? link(utente.consulente_id) : null,
  };
}

module.exports = { MIA, carica, scheda, elenco, crea, modifica, elimina, passa, aggiungiVenditore, togliVenditore, vedeCliente, controllaCliente, controllaDocumento, prezzoNyxa, creaPreventivo, inviaPreventivo, ritiraPreventivo,
  registraPreventivo, sincronizzaPreventivi, daLink, agganciaFatture, link, riepilogo };
