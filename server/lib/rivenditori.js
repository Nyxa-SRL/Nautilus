// Provvigioni dei Rivenditori: da Nyxa ai bonifici.
//
// I Rivenditori sono esterni e guadagnano una provvigione sugli incassi dei clienti che portano. I venditori invece sono interni:
// trattative e preventivi (lib/vendite.js) non generano provvigioni.
// I conti li fa Nyxa: rendiconto mensile, documento fiscale del Rivenditore, IBAN verificato, pagamento intorno al giorno 10.
// Qui si leggono i pagamenti dovuti, si preparano i bonifici (dati e QR per l'app della banca) e si segna su Nyxa quelli fatti.
// Nautilus non muove denaro: il bonifico lo dispone una persona. Se il conto è collegato, l'uscita si riconosce da sola dal
// codice RV-… nella causale e dall'importo.
//
// L'IBAN si chiede a Nyxa solo per il singolo bonifico (Nyxa lo scrive nel registro) e qui non si salva mai.
const crypto = require('crypto');
const QRCode = require('qrcode');
const db = require('../db');
const { testoEpc, ibanValido } = require('./qrPagamento');
const { r2 } = require('./importi');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const nyxa = () => require('./nyxa');
const adesso = () => new Date().toISOString();
const CENT = 0.005;
const euro = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`;

/** Codice nella causale: sempre lo stesso per lo stesso rendiconto. */
const codice = (id) => `RV-${crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 8).toUpperCase()}`;
const meseTesto = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const causale = (p) => `Provvigioni ${meseTesto(p.month)}${p.document?.number ? ` doc. ${p.document.number}` : ''} ${codice(p.id)}`;

// Proposta secondo il regime del Rivenditore: decide il documento che ha mandato, quindi gli importi si possono correggere.
// Agente con partita IVA ordinaria: la ritenuta dipende dal suo caso (base ridotta, collaboratori) e si copia dal documento.
function proposta(p) {
  if (p.document?.kind === 'ricevuta' || p.legalType === 'privato') return { iva: 0, ritenuta: r2(p.amount * 0.2), nota: 'Prestazione occasionale: ritenuta del 20%, da versare con F24 entro il 16 del mese dopo.' };
  if (p.legalType === 'forfettario') return { iva: 0, ritenuta: 0, nota: 'Regime forfettario: niente IVA né ritenuta.' };
  if (p.legalType === 'societa') return { iva: r2(p.amount * 0.22), ritenuta: 0, nota: 'Società: IVA 22%. Se la fattura riporta una ritenuta, scrivila.' };
  if (p.legalType === 'piva') return { iva: r2(p.amount * 0.22), ritenuta: 0, nota: 'Partita IVA ordinaria: IVA 22%. Copia dalla fattura la ritenuta, se c\'è.' };
  return { iva: 0, ritenuta: 0, nota: 'Regime fiscale non indicato: copia IVA e ritenuta dal documento.' };
}
const pronto = (p) => p.status === 'document_received' && !p.contested && !p.suspended;

async function leggi(fetchImpl) {
  const { payouts } = await nyxa().chiama('/resellers/payouts', {}, fetchImpl);
  return payouts || [];
}
// Quanti bonifici aspettano: per il Cruscotto, senza interrogare Nyxa ogni volta.
const memorizza = (tutti) => { const d = tutti.filter(pronto); db.setSetting('rivenditori', { da_pagare: d.length, importo: r2(d.reduce((s, p) => s + p.amount, 0)), letto_il: adesso() }); };

function allinea(tutti) {
  for (const p of tutti) {
    // Pagato o respinto dal pannello di Nyxa: il bonifico preparato qui non è più in attesa.
    if (p.status === 'paid') db.run("UPDATE bonifici_rivenditori SET stato = 'pagato', pagato_il = COALESCE(pagato_il, ?) WHERE rendiconto_id = ? AND stato = 'preparato'", [p.paidAt || adesso(), p.id]);
  }
  memorizza(tutti);
}

async function elenco(fetchImpl) {
  const tutti = await leggi(fetchImpl);
  allinea(tutti);
  const locali = new Map(db.all('SELECT * FROM bonifici_rivenditori').map((b) => [b.rendiconto_id, b]));
  const righe = tutti.map((p) => ({ ...p, codice: codice(p.id), pronto: pronto(p), proposta: proposta(p), bonifico: locali.get(p.id) || null }));
  const somma = (f) => r2(righe.filter(f).reduce((s, p) => s + p.amount, 0));
  return {
    pagamenti: righe.sort((a, b) => b.pronto - a.pronto || b.month.localeCompare(a.month)),
    kpi: { pronti: righe.filter((p) => p.pronto).length, da_pagare: somma((p) => p.pronto), in_ritardo: righe.filter((p) => p.pronto && p.late).length,
      senza_documento: righe.filter((p) => p.status === 'awaiting_document').length, in_attesa: somma((p) => p.status === 'awaiting_document'), falliti: righe.filter((p) => p.status === 'failed').length,
      pagato_anno: somma((p) => p.status === 'paid' && String(p.paidAt).slice(0, 4) === adesso().slice(0, 4)) },
    conto_collegato: require('./banca').fontiAttive().length > 0,
  };
}

async function trova(id, fetchImpl) {
  const p = (await leggi(fetchImpl)).find((x) => x.id === String(id));
  if (!p) throw errore(404, 'Pagamento non trovato su Nyxa');
  return p;
}
const importoFiscale = (v, nome) => {
  const n = r2(v === '' || v == null ? 0 : Number(v));
  if (!(n >= 0)) throw errore(400, `${nome} non valida`);
  return n;
};

/** Dati del bonifico: beneficiario, IBAN, importo, causale e QR. Da qui l'uscita dal conto si può riconoscere. */
async function prepara(id, input = {}, utente, fetchImpl) {
  const p = await trova(id, fetchImpl);
  if (p.status === 'paid') throw errore(409, 'È già pagato');
  if (p.status === 'awaiting_document') throw errore(409, 'Manca il documento fiscale del Rivenditore: senza, il bonifico non si fa');
  if (p.status === 'failed') throw errore(409, 'Il bonifico era stato respinto: prima rimettilo in pagamento');
  if (p.contested) throw errore(409, 'Il Rivenditore ha contestato il rendiconto: prima chiudi la contestazione su Nyxa');
  if (p.suspended) throw errore(409, 'Il Rivenditore è sospeso: riattivalo su Nyxa prima di pagarlo');
  const iva = importoFiscale(input.iva, 'IVA'), ritenuta = importoFiscale(input.ritenuta, 'Ritenuta');
  if (iva > p.amount || ritenuta >= p.amount) throw errore(400, 'IVA o ritenuta più alte del dovuto: controlla il documento');
  const importo = r2(p.amount + iva - ritenuta);
  const { iban } = await nyxa().chiama(`/resellers/statements/${encodeURIComponent(p.id)}/iban`, { method: 'POST', body: {} }, fetchImpl);
  if (!ibanValido(iban)) throw errore(409, 'Su Nyxa manca un IBAN valido per questo Rivenditore');
  const dati = { rivenditore: p.name, mese: p.month, imponibile: p.amount, iva, ritenuta, importo, causale: causale(p), stato: 'preparato', preparato_il: adesso(), utente_id: utente?.id || null };
  const es = db.get('SELECT id FROM bonifici_rivenditori WHERE rendiconto_id = ?', p.id);
  if (es) db.update('bonifici_rivenditori', es.id, dati); else db.insert('bonifici_rivenditori', { rendiconto_id: p.id, ...dati });
  db.log('rivenditori', `Bonifico preparato per ${p.name}: ${euro(importo)}, provvigioni di ${meseTesto(p.month)}`, 'info', utente?.id || null);
  const epc = testoEpc({ beneficiario: p.name, iban, importo, causale: dati.causale });
  return { beneficiario: p.name, iban, imponibile: p.amount, iva, ritenuta, importo, causale: dati.causale, qr: epc ? await QRCode.toDataURL(epc, { errorCorrectionLevel: 'M', margin: 2, width: 440 }) : null };
}

async function segna(id, dati, utente, fetchImpl) {
  // Prima Nyxa (è lei a dire al Rivenditore che è pagato), poi qui: se Nyxa non risponde si può riprovare.
  await nyxa().chiama(`/resellers/statements/${encodeURIComponent(id)}/paid`, { method: 'POST', body: { reference: dati.riferimento } }, fetchImpl);
  db.run("UPDATE bonifici_rivenditori SET stato = 'pagato', pagato_il = ?, riferimento = ?, movimento = ? WHERE rendiconto_id = ?", [dati.quando || adesso(), dati.riferimento, dati.movimento || '', String(id)]);
}
/** Bonifico disposto a mano: lo si dice a Nyxa, che avvisa il Rivenditore. */
async function pagato(id, { riferimento } = {}, utente, fetchImpl) {
  const b = db.get('SELECT * FROM bonifici_rivenditori WHERE rendiconto_id = ?', String(id));
  if (b?.stato !== 'preparato') throw errore(409, b?.stato === 'pagato' ? 'È già pagato' : 'Prima prepara il bonifico');
  await segna(id, { riferimento: String(riferimento || '').trim().slice(0, 80) || codice(id) }, utente, fetchImpl);
  db.log('rivenditori', `Bonifico a ${b.rivenditore} segnato come fatto (${euro(b.importo)})`, 'info', utente?.id || null);
  return { ok: true };
}
/** Respinto dalla banca: Nyxa chiede i dati corretti al Rivenditore, poi si rimette in pagamento. */
async function respinto(id, { motivo } = {}, utente, fetchImpl) {
  if (!String(motivo || '').trim()) throw errore(400, 'Scrivi il motivo (per esempio IBAN errato o conto chiuso)');
  await nyxa().chiama(`/resellers/statements/${encodeURIComponent(id)}/failed`, { method: 'POST', body: { reason: String(motivo).trim() } }, fetchImpl);
  db.run("UPDATE bonifici_rivenditori SET stato = 'respinto', pagato_il = NULL WHERE rendiconto_id = ?", String(id));
  db.log('rivenditori', `Bonifico respinto (${codice(id)}): ${String(motivo).trim().slice(0, 200)}`, 'avviso', utente?.id || null);
  return { ok: true };
}
async function riprova(id, utente, fetchImpl) {
  await nyxa().chiama(`/resellers/statements/${encodeURIComponent(id)}/retry`, { method: 'POST', body: {} }, fetchImpl);
  return { ok: true };
}

/** Uscite dal conto → bonifici fatti. Servono insieme il codice in causale e l'importo esatto. → { riconosciuti, errori } */
async function riconosci(uscite, fetchImpl) {
  const esito = { riconosciuti: 0, errori: [] };
  for (const b of db.all("SELECT * FROM bonifici_rivenditori WHERE stato = 'preparato'")) {
    const m = uscite.find((x) => x.valuta === 'EUR' && Math.abs(x.importo - b.importo) < CENT && String(x.causale).toUpperCase().replace(/\s+/g, '').includes(codice(b.rendiconto_id)));
    if (!m) continue;
    try {
      await segna(b.rendiconto_id, { riferimento: codice(b.rendiconto_id), movimento: m.esterno_id, quando: m.data }, null, fetchImpl);
      db.log('rivenditori', `Bonifico a ${b.rivenditore} riconosciuto sul conto (${euro(b.importo)}) e segnato pagato su Nyxa`);
      esito.riconosciuti++;
    } catch (e) { esito.errori.push(`Bonifico a ${b.rivenditore}: ${e.message}`); }
  }
  return esito;
}
/** Dal giorno del più vecchio bonifico in attesa, oppure null se non ce ne sono. */
const inAttesaDal = () => db.get("SELECT MIN(preparato_il) AS d FROM bonifici_rivenditori WHERE stato = 'preparato'")?.d?.slice(0, 10) || null;

module.exports = { elenco, prepara, pagato, respinto, riprova, riconosci, inAttesaDal, codice, proposta, leggi, allinea };
