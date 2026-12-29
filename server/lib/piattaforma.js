// Piattaforma Nyxa da Nautilus: il lavoro di tutti i giorni sul pannello admin di Nyxa (aziende e persone, phishing,
// dark web, Academy, conteggi mensili, privati, codici promo e rivenditori, statistiche e soppressioni) senza entrarci.
//
// Nautilus inoltra a Nyxa solo le operazioni dell'elenco qui sotto, con il token del connettore. Per ognuna:
//   - chi può farla in Nautilus ('ufficio' = amministratori e ufficio, 'admin' = solo amministratori);
//   - quali campi del corpo passano (il resto si scarta: niente simulazioni, niente campi fuori elenco);
//   - per i file (import delle persone), il caricamento arriva in base64 e parte verso Nyxa come multipart.
// Restano su Nyxa, apposta: eliminazioni definitive, listini, configurazione, clip, sviluppo, esploratore del DB.
// Ogni modifica finisce anche nel registro di Nautilus con il nome di chi l'ha fatta (su Nyxa risulta il token).
const db = require('../db');
const nyxa = require('./nyxa');

const errore = (status, msg) => Object.assign(new Error(msg), { status });

const ID = '[A-Za-z0-9_-]{1,80}';
const PERIODO = '\\d{4}-\\d{2}';
const re = (s) => new RegExp(`^${s.replace(/:id|:eid|:cid|:bid/g, ID).replace(/:periodo/g, PERIODO)}$`);

// [metodo, percorso Nyxa, ruolo, campi ammessi | funzione di pulizia, descrizione per il registro, opzioni]
const ROTTE = [
  // Aziende
  ['GET', '/companies', 'ufficio'],
  ['GET', '/companies/:id', 'ufficio'],
  ['PUT', '/companies/:id', 'ufficio', ['name', 'contactEmail', 'contactPhone'], 'Dati dell\'azienda modificati'],
  ['GET', '/companies/:id/stats', 'ufficio'],
  ['GET', '/companies/:id/contract', 'ufficio'],
  ['POST', '/companies/:id/contract/start', 'admin', ['requirePayment'], 'Contratto avviato'],
  ['GET', '/companies/:id/acceptances', 'ufficio'],
  ['POST', '/companies/:id/suspend', 'admin', ['reason'], 'Servizio sospeso'],
  ['POST', '/companies/:id/unsuspend', 'admin', [], 'Servizio riattivato'],
  // Persone
  ['GET', '/companies/:id/employees', 'ufficio'],
  ['POST', '/companies/:id/employees', 'ufficio', ['email', 'name', 'department', 'phone', 'codiceFiscale', 'sendOnboarding'], 'Persona aggiunta'],
  ['PUT', '/companies/:id/employees/:eid', 'ufficio', ['name', 'department', 'phone', 'codiceFiscale'], 'Persona modificata'],
  ['POST', '/companies/:id/employees/:eid/offboard', 'ufficio', [], 'Persona messa in uscita'],
  ['POST', '/companies/:id/employees/bulk-offboard', 'ufficio', ['ids'], 'Persone messe in uscita'],
  ['POST', '/companies/:id/import/preview', 'ufficio', [], null, { file: true }],
  ['POST', '/companies/:id/import', 'admin', ['mapping', 'sendOnboarding'], 'Elenco persone importato', { file: true }],
  // Phishing simulato
  ['GET', '/templates', 'ufficio'],
  ['GET', '/companies/:id/campaigns', 'ufficio'],
  ['GET', '/companies/:id/campaigns/:cid/targets', 'ufficio'],
  ['POST', '/companies/:id/campaigns/preview', 'ufficio', ['template', 'employeeIds']],
  ['POST', '/companies/:id/campaigns', 'admin', ['name', 'template', 'employeeIds', 'scheduledAt'], 'Campagna di phishing lanciata'],
  ['POST', '/companies/:id/campaigns/:cid/duplicate', 'admin', ['scheduledAt'], 'Campagna di phishing duplicata'],
  ['POST', '/companies/:id/campaigns/:cid/cancel', 'ufficio', [], 'Campagna programmata annullata'],
  // Dark web (mai simulazioni da qui)
  ['GET', '/companies/:id/breaches', 'ufficio'],
  ['POST', '/companies/:id/scan', 'ufficio', [], 'Controllo dark web avviato'],
  ['POST', '/companies/:id/breaches/notify', 'ufficio', ['channel'], 'Avvisi dark web inviati'],
  ['POST', '/companies/:id/breaches/:bid/notify', 'ufficio', ['channel'], 'Avviso dark web inviato'],
  // Academy
  ['GET', '/academy/courses', 'ufficio'],
  ['GET', '/companies/:id/academy', 'ufficio'],
  ['POST', '/companies/:id/academy/assign', 'ufficio', ['courseId', 'employeeIds'], 'Corso Academy assegnato'],
  // Conteggi mensili e regali
  ['GET', '/billing-periods', 'ufficio'],
  ['POST', '/billing-periods/refresh', 'ufficio', []],
  ['GET', '/companies/:id/billing-periods', 'ufficio'],
  ['POST', '/companies/:id/billing-periods/:periodo/invoice', 'ufficio', [], 'Fattura creata dal mese chiuso'],
  ['GET', '/companies/:id/gifts', 'ufficio'],
  // Privati
  ['GET', '/private-users', 'ufficio'],
  ['POST', '/private-users', 'ufficio', ['email', 'name', 'phone', 'plan'], 'Abbonato privato creato'],
  ['PUT', '/private-users/:id', 'ufficio', ['name', 'phone', 'plan', 'status', 'unsubscribed'], 'Abbonato privato modificato'],
  ['POST', '/private-users/:id/suspend', 'admin', ['reason'], 'Abbonato privato sospeso'],
  ['POST', '/private-users/:id/unsuspend', 'admin', [], 'Abbonato privato riattivato'],
  ['POST', '/private-users/:id/scan', 'ufficio', [], 'Controllo dark web di un privato'],
  ['POST', '/private-users/:id/breaches/:bid/notify', 'ufficio', [], 'Avviso dark web a un privato'],
  // Codici promo e rivenditori (le eliminazioni restano su Nyxa; i pagamenti ai rivenditori sono in lib/rivenditori.js)
  ['GET', '/promo-codes', 'ufficio'],
  ['GET', '/promo-codes/:id', 'ufficio'],
  ['POST', '/promo-codes/preview', 'ufficio', ['format']],
  ['POST', '/promo-codes', 'ufficio', ['code', 'count', 'format', 'benefits', 'rules', 'note', 'batchName'], 'Codici promo creati'],
  ['PUT', '/promo-codes/:id', 'ufficio', ['benefits', 'rules', 'note', 'active'], 'Codice promo modificato'],
  ['POST', '/promo-codes/:id/duplicate', 'ufficio', ['code'], 'Codice promo duplicato'],
  ['POST', '/promo-codes/bulk', 'ufficio', (b) => {
    if (!['activate', 'deactivate'].includes(b.action)) throw errore(400, 'Da Nautilus i codici si attivano o disattivano; per eliminarli usa Nyxa');
    return { action: b.action, ids: b.ids, batchId: b.batchId };
  }, 'Codici promo attivati o disattivati'],
  ['GET', '/resellers', 'ufficio'],
  ['GET', '/resellers/:id/summary', 'ufficio'],
  ['POST', '/resellers', 'admin', ['name', 'code', 'contactEmail'], 'Rivenditore creato'],
  ['PUT', '/resellers/:id', 'admin', ['name', 'contactEmail', 'notes'], 'Rivenditore modificato'],
  // Salute della piattaforma
  ['GET', '/global-stats', 'ufficio'],
  ['GET', '/metrics/summary', 'ufficio'],
  ['GET', '/metrics/delivery', 'ufficio'],
  ['GET', '/metrics/bounces', 'ufficio'],
  ['GET', '/metrics/security-score', 'ufficio'],
  ['GET', '/suppressions', 'ufficio'],
  ['POST', '/suppressions', 'ufficio', ['email', 'reason'], 'Indirizzo escluso dagli invii'],
  ['DELETE', '/suppressions/:id', 'ufficio', [], 'Indirizzo riabilitato agli invii'],
].map(([metodo, percorso, ruolo, campi = null, registro = null, opz = {}]) => ({ metodo, percorso, re: re(percorso), ruolo, campi, registro, ...opz }));

const QUERY_AMMESSE = ['kind', 'period', 'search', 'status', 'companyId', 'from', 'to'];

function trova(metodo, percorso) {
  return ROTTE.find((r) => r.metodo === metodo && r.re.test(percorso)) || null;
}

function pulisci(rotta, body = {}) {
  if (rotta.metodo === 'GET' || rotta.metodo === 'DELETE') return undefined;
  if (typeof rotta.campi === 'function') return rotta.campi(body || {});
  const out = {};
  for (const k of rotta.campi || []) if (body && body[k] !== undefined) out[k] = body[k];
  return out;
}

const MAX_FILE = 5 * 1024 * 1024;
function modulo(campi, file) {
  if (!file?.base64) throw errore(400, 'Scegli il file da importare');
  const buf = Buffer.from(String(file.base64).replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) throw errore(400, 'Il file è vuoto');
  if (buf.length > MAX_FILE) throw errore(400, 'File troppo grande (massimo 5 MB)');
  const nome = String(file.nome || 'persone.csv').replace(/[^\w.\- ]/g, '_').slice(0, 120);
  const tipo = /\.xlsx$/i.test(nome) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : /\.xls$/i.test(nome) ? 'application/vnd.ms-excel' : 'text/csv';
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: tipo }), nome);
  for (const [k, v] of Object.entries(campi || {})) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  return fd;
}

/**
 * Inoltra una richiesta a Nyxa se è nell'elenco e l'utente può farla.
 * @param {{ metodo: string, percorso: string, query?: object, body?: object, utente: object }} r
 */
async function inoltra({ metodo, percorso, query = {}, body = {}, utente }, fetchImpl) {
  const rotta = trova(metodo, percorso);
  if (!rotta) throw errore(404, 'Operazione non disponibile da Nautilus: falla dal pannello di Nyxa');
  if (rotta.ruolo === 'admin' && utente?.ruolo !== 'admin') throw errore(403, 'Solo un amministratore di Nautilus può farlo');
  const c = nyxa.config();
  if (!c.attivo) throw errore(400, 'Il connettore Nyxa è spento: attivalo in Impostazioni → Connettore Nyxa');
  const qs = new URLSearchParams(Object.entries(query || {}).filter(([k, v]) => QUERY_AMMESSE.includes(k) && v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
  let corpo = pulisci(rotta, body);
  if (rotta.file) corpo = modulo(corpo, body?.file);
  const out = await nyxa.chiama(`${percorso}${qs ? `?${qs}` : ''}`, { method: metodo, body: corpo }, fetchImpl);
  if (rotta.registro) db.log('nyxa', `${rotta.registro} su Nyxa (${percorso})`, 'info', utente?.id || null);
  return out;
}

module.exports = { inoltra, trova, ROTTE };
