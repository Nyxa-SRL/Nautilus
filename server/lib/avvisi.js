// Riepilogo per email di quello che si è fermato: così non serve aprire Nautilus per scoprirlo. Al massimo uno al giorno;
// se non è cambiato niente si ripete dopo una settimana. Se è tutto a posto non arriva niente.
const { createHash } = require('node:crypto');
const db = require('../db');
const { isoDate } = require('./importi');

const euro = (n) => `${Number(n || 0).toFixed(2).replace('.', ',')} €`;
const RIPETI = 7 * 864e5;

/** Le voci da mostrare: [{ titolo, righe }]. Quello che si risolve da solo (per esempio una carta in attesa) non c'è. */
function voci() {
  const s = require('./sdi').daSistemare();
  const doc = (d) => `${d.tipo === 'nota_credito' ? 'Nota di credito' : 'Fattura'}${d.numero ? ` n. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''}` : ' in bozza'} · ${d.cliente_nome || 'senza cliente'} · ${euro(d.totale)}`;
  const pag = (p) => `${p.cliente_nome || 'Cliente'} · ${euro(p.importo)} del ${String(p.pagato_il || '').slice(0, 10).split('-').reverse().join('/')}`;
  const email = db.all(`SELECT d.tipo, d.numero, d.sezionale, d.totale, d.email_errore, COALESCE(NULLIF(json_extract(d.cliente, '$.ragione_sociale'), ''), trim(COALESCE(json_extract(d.cliente,'$.nome'),'') || ' ' || COALESCE(json_extract(d.cliente,'$.cognome'),''))) AS cliente_nome
    FROM documenti d WHERE d.stato = 'emesso' AND d.email_inviata_il IS NULL AND d.email_errore <> '' ORDER BY d.id DESC LIMIT 100`);
  const collegamenti = [['Sibill', s.ultimo_errore], ['Nyxa', db.getSetting('nyxa', {}).ultimo_errore]].filter(([, e]) => e);
  return [
    { titolo: 'Scartate o rifiutate dallo SdI: vanno corrette entro 5 giorni', righe: s.scartate.map((d) => `${doc(d)}: ${d.sdi_errore || d.sdi_messaggio || 'motivo non indicato'}`) },
    { titolo: 'Non inviate allo SdI', righe: s.non_inviate.map((d) => `${doc(d)}: ${d.sdi_errore}`) },
    { titolo: 'Ferme in bozza', righe: s.ferme.filter((d) => !d.automatico_fermo && !/^In attesa del pagamento/.test(d.automatico_motivo)).map((d) => `${doc(d)}: ${d.automatico_motivo}`) },
    { titolo: 'Da inviare a mano', righe: s.a_mano.filter((d) => !d.automatico_fermo).map(doc) },
    { titolo: 'Pagamenti da controllare', righe: s.pagamenti.map((p) => `${pag(p)}: ${p.motivo}`) },
    { titolo: 'Copie non mandate al cliente', righe: email.map((d) => `${doc(d)}: ${d.email_errore}`) },
    { titolo: 'Collegamenti con un problema', righe: collegamenti.map(([n, e]) => `${n}: ${e}`) },
  ].filter((v) => v.righe.length);
}

/** Una volta al giorno (server/index.js). → true se è partita un'email */
async function giro(ora = new Date()) {
  const posta = db.getSetting('email', {});
  const az = db.getSetting('azienda', {});
  const a = String(posta.avvisi_a || az.email || '').trim();
  const st = db.getSetting('avvisi', {});
  if (!posta.host || posta.avvisi === false || !a || st.giorno === isoDate(ora)) return false;
  const elenco = voci();
  if (!elenco.length) { db.setSetting('avvisi', { giorno: isoDate(ora) }); return false; }
  const impronta = createHash('sha256').update(JSON.stringify(elenco)).digest('hex');
  if (impronta === st.impronta && ora - new Date(st.inviato_il) < RIPETI) { db.setSetting('avvisi', { ...st, giorno: isoDate(ora) }); return false; }
  const n = elenco.reduce((t, v) => t + v.righe.length, 0);
  await require('./email').invia({
    a, oggetto: `Nautilus: ${n === 1 ? '1 cosa da sistemare' : `${n} cose da sistemare`}${az.ragione_sociale ? ` — ${az.ragione_sociale}` : ''}`,
    testo: [...elenco.map((v) => `${v.titolo}\n${v.righe.slice(0, 20).map((r) => `• ${r}`).join('\n')}${v.righe.length > 20 ? `\n… e altre ${v.righe.length - 20}` : ''}`), 'Il resto è andato avanti da solo. Si sistema in Nautilus → Documenti → Da sistemare.'].join('\n\n'),
  });
  db.setSetting('avvisi', { giorno: isoDate(ora), impronta, inviato_il: ora.toISOString() });
  return true;
}

module.exports = { voci, giro };
