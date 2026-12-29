// Solleciti di pagamento: chi deve pagare, sollecito a mano, giro automatico facoltativo.
// - Fattura di un cliente Nyxa (importata da Nyxa) → sollecito da Nyxa, con il link per pagare online.
// - Altre fatture → email da Nautilus con la fattura in PDF (se «via email» è acceso e il cliente ha l'email).
// - Abbonamento di un privato in sospeso → sollecito da Nyxa (link alla pagina dell'abbonamento).
// - Telefonata → si registra soltanto.
// Ogni sollecito resta nella tabella `solleciti` e nel diario del cliente. Il giro automatico riguarda solo le fatture
// (per i privati Nyxa ritenta l'addebito e avvisa da sola) e manda al massimo un sollecito per soglia di giorni.
const db = require('../db');
const email = require('./email');
const pdf = require('./pdf');
const documenti = require('./documenti');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const conf = () => ({ automatici: false, giorni: [7, 15, 30], via_email: true, testo: '', ...db.getSetting('solleciti', {}) });
const oggi = () => new Date().toISOString().slice(0, 10);
const giorniTra = (a, b) => Math.floor((new Date(`${b}T12:00:00`) - new Date(`${String(a).slice(0, 10)}T12:00:00`)) / 86400e3);
const NOME = `CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END`;

/** Fatture con scadenze superate e non pagate, più gli abbonamenti dei privati in sospeso. */
function daSollecitare() {
  const fatture = db.all(`SELECT d.id AS documento_id, d.numero, d.sezionale, d.anno, d.data, d.totale, d.nyxa_ref IS NOT NULL AS via_nyxa, d.sollecitato_da_nyxa, d.cliente_id,
      ${NOME} AS cliente_nome, c.email, c.telefono, c.cellulare,
      MIN(s.data) AS scaduta_il, SUM(s.importo) AS residuo,
      (SELECT COUNT(*) FROM solleciti x WHERE x.documento_id = d.id) AS solleciti,
      (SELECT MAX(x.il) FROM solleciti x WHERE x.documento_id = d.id) AS ultimo_sollecito_il
    FROM documenti d JOIN scadenze s ON s.documento_id = d.id AND s.pagato_il IS NULL AND s.data < @oggi
    LEFT JOIN clienti c ON c.id = d.cliente_id
    WHERE d.tipo = 'fattura' AND d.stato = 'emesso'
    GROUP BY d.id ORDER BY scaduta_il`, [{ oggi: oggi() }]).map((f) => ({ ...f, tipo: 'fattura', giorni_ritardo: giorniTra(f.scaduta_il, oggi()), via_nyxa: !!f.via_nyxa }));
  const abbonamenti = db.all(`SELECT a.id AS abbonamento_id, a.nyxa_id, a.piano, a.periodo, a.stato, a.prezzo, a.prossimo_importo, a.in_ritardo_dal, a.prossimo_tentativo, a.chiusura_il,
      a.tentativi_falliti, a.ultimo_sollecito_il AS ultimo_sollecito_nyxa, a.cliente_id, ${NOME} AS cliente_nome, c.email, c.cellulare, c.telefono,
      (SELECT COUNT(*) FROM solleciti x WHERE x.abbonamento_id = a.id) AS solleciti,
      (SELECT MAX(x.il) FROM solleciti x WHERE x.abbonamento_id = a.id) AS ultimo_sollecito_il
    FROM abbonamenti a JOIN clienti c ON c.id = a.cliente_id
    -- Il primo pagamento di un'azienda arriva con la fattura: si sollecita quella, quando scade.
    WHERE a.stato IN ('past_due','pending_payment') AND NOT (a.tipo = 'azienda' AND a.stato = 'pending_payment') ORDER BY a.in_ritardo_dal`).map((a) => ({
    ...a, tipo: 'abbonamento', residuo: a.prezzo, via_nyxa: true,
    giorni_ritardo: a.in_ritardo_dal ? giorniTra(a.in_ritardo_dal, oggi()) : 0,
    ultimo_sollecito_il: [a.ultimo_sollecito_il, a.ultimo_sollecito_nyxa].filter(Boolean).sort().pop() || null,
  }));
  return { fatture, abbonamenti, totale: Math.round((fatture.reduce((t, f) => t + f.residuo, 0) + abbonamenti.reduce((t, a) => t + a.residuo, 0)) * 100) / 100 };
}

function testoEmail(doc, residuo, scadutaIl, nota) {
  const az = db.getSetting('azienda', {});
  const titolo = `fattura n. ${doc.numero_completo} del ${pdf.dataIt(doc.data)}`;
  const base = conf().testo
    ? conf().testo.replace(/\{fattura\}/g, titolo).replace(/\{importo\}/g, pdf.euro(residuo)).replace(/\{scadenza\}/g, pdf.dataIt(scadutaIl)).replace(/\{cliente\}/g, doc.cliente_nome || '')
    : `Gentile cliente,\nci risulta ancora da saldare la ${titolo}, scaduta il ${pdf.dataIt(scadutaIl)}, per un importo di ${pdf.euro(residuo)}.\n\nLe chiediamo di provvedere al pagamento${az.iban ? ` con bonifico sull'IBAN ${az.iban}` : ''}. Se ha già pagato, non tenga conto di questo messaggio.\nIn allegato trova una copia della fattura.\n\nCordiali saluti${az.ragione_sociale ? `\n${az.ragione_sociale}` : ''}`;
  return nota ? `${base}\n\n${nota}` : base;
}

/**
 * Manda un sollecito. input: { documento_id | abbonamento_id, canale?: 'nyxa'|'email'|'telefono', nota? }
 * → la riga registrata in `solleciti`.
 */
async function sollecita(input, utente = null, { automatico = false, fetchImpl } = {}) {
  const nota = String(input.nota || '').trim().slice(0, 500);
  const nyxa = require('./nyxa');
  let reg;
  if (input.abbonamento_id) {
    const a = db.get('SELECT * FROM abbonamenti WHERE id = ?', Number(input.abbonamento_id));
    if (!a) throw errore(404, 'Abbonamento non trovato');
    const canale = input.canale === 'telefono' ? 'telefono' : 'nyxa';
    if (canale === 'nyxa') {
      if (!['past_due', 'pending_payment'].includes(a.stato)) throw errore(409, 'Questo abbonamento non ha pagamenti in sospeso');
      const r = await nyxa.chiama(`/billing/subscribers/${encodeURIComponent(a.nyxa_id)}/remind`, { method: 'POST', body: { note: nota } }, fetchImpl);
      db.update('abbonamenti', a.id, { ultimo_sollecito_il: r.lastPaymentReminderAt || new Date().toISOString() });
    }
    reg = { cliente_id: a.cliente_id, abbonamento_id: a.id, canale, importo: a.prezzo };
  } else {
    const doc = documenti.carica(Number(input.documento_id));
    if (!doc) throw errore(404, 'Documento non trovato');
    if (doc.tipo !== 'fattura' || doc.stato !== 'emesso') throw errore(400, 'Si sollecitano solo le fatture emesse');
    const aperte = doc.scadenze.filter((s) => !s.pagato_il);
    if (!aperte.length) throw errore(409, 'La fattura risulta già pagata');
    const residuo = Math.round(aperte.reduce((t, s) => t + s.importo, 0) * 100) / 100;
    const canale = input.canale || (doc.nyxa_ref ? 'nyxa' : 'email');
    if (canale === 'nyxa') {
      if (!doc.nyxa_ref) throw errore(400, 'Questa fattura non viene da Nyxa: sollecita per email o per telefono');
      await nyxa.chiama(`/companies/${encodeURIComponent(doc.nyxa_ref.companyId)}/invoices/${encodeURIComponent(doc.nyxa_ref.invoiceId)}/remind`, { method: 'POST', body: { note: nota } }, fetchImpl);
    } else if (canale === 'email') {
      const a = input.a || doc.cliente.email || db.get('SELECT email FROM clienti WHERE id = ?', doc.cliente_id)?.email;
      if (!a) throw errore(400, 'Il cliente non ha un indirizzo email');
      const buf = await pdf.genera(doc);
      await email.invia({
        a, oggetto: `Sollecito di pagamento — ${pdf.TITOLI.fattura} n. ${doc.numero_completo}`,
        testo: testoEmail(doc, residuo, aperte[0].data, nota), allegati: [{ filename: `Fattura ${doc.numero_completo.replace(/\//g, '-')}.pdf`, content: buf }],
      });
    } else if (canale !== 'telefono') throw errore(400, 'Canale non valido');
    reg = { cliente_id: doc.cliente_id, documento_id: doc.id, canale, importo: residuo };
  }
  return db.tx(() => {
    const id = db.insert('solleciti', { ...reg, automatico: automatico ? 1 : 0, nota, utente_id: utente?.id || null });
    if (reg.cliente_id) {
      const cosa = reg.documento_id ? `fattura n. ${db.get('SELECT numero FROM documenti WHERE id = ?', reg.documento_id).numero}` : 'abbonamento';
      const come = { nyxa: 'tramite Nyxa', email: 'per email', telefono: 'per telefono' }[reg.canale];
      db.insert('attivita', { cliente_id: reg.cliente_id, tipo: reg.canale === 'telefono' ? 'chiamata' : 'email', testo: `${automatico ? 'Sollecito automatico' : 'Sollecito'} ${come} per ${cosa} (${pdf.euro(reg.importo)})${nota ? `: ${nota}` : ''}`, utente_id: utente?.id || null });
    }
    return db.get('SELECT * FROM solleciti WHERE id = ?', id);
  });
}

/** Storico dei solleciti, il più recente prima. */
function storico({ cliente_id, documento_id, limite = 300 } = {}) {
  return db.all(`SELECT x.*, ${NOME} AS cliente_nome, d.numero, d.sezionale, u.nome AS utente_nome FROM solleciti x
    LEFT JOIN clienti c ON c.id = x.cliente_id LEFT JOIN documenti d ON d.id = x.documento_id LEFT JOIN utenti u ON u.id = x.utente_id
    WHERE (@cli IS NULL OR x.cliente_id = @cli) AND (@doc IS NULL OR x.documento_id = @doc) ORDER BY x.il DESC LIMIT ${Math.min(Number(limite) || 300, 2000)}`,
  [{ cli: cliente_id ? Number(cliente_id) : null, doc: documento_id ? Number(documento_id) : null }]);
}

/** Giro automatico (una volta al giorno): per ogni fattura scaduta, un sollecito per ogni soglia di giorni raggiunta. */
async function giroAutomatico({ fetchImpl, forza = false } = {}) {
  const c = conf();
  if (!c.automatici && !forza) return { inviati: 0, saltati: 0, errori: [] };
  const soglie = [...new Set((c.giorni || []).map(Number).filter((n) => n > 0))].sort((a, b) => a - b);
  const esito = { inviati: 0, saltati: 0, errori: [] };
  for (const f of daSollecitare().fatture) {
    const fatti = db.get('SELECT COUNT(*) AS n FROM solleciti WHERE documento_id = ? AND automatico = 1', f.documento_id).n;
    const soglia = soglie[fatti];
    if (soglia === undefined || f.giorni_ritardo < soglia) continue;
    if (!f.via_nyxa && (!c.via_email || !f.email)) { esito.saltati++; continue; }
    // Nyxa la sollecita già da sola al 5°, 10° e 15° giorno (Termini C.6, D.9): niente solleciti automatici in più.
    if (f.sollecitato_da_nyxa) { esito.saltati++; continue; }
    try { await sollecita({ documento_id: f.documento_id }, null, { automatico: true, fetchImpl }); esito.inviati++; }
    catch (e) { esito.errori.push(`Fattura n. ${f.numero}: ${e.message}`); }
  }
  db.setSetting('solleciti', { ...db.getSetting('solleciti', {}), ultimo_giro: new Date().toISOString() });
  if (esito.inviati || esito.errori.length) db.log('solleciti', `Solleciti automatici: ${esito.inviati} inviati${esito.errori.length ? `, ${esito.errori.length} non riusciti` : ''}`, esito.errori.length ? 'avviso' : 'info');
  return esito;
}

module.exports = { daSollecitare, sollecita, storico, giroAutomatico };
