// Revolut Business API: lettura dei movimenti del conto, per abbinare i bonifici in entrata alle fatture (lib/banca.js).
// Solo lettura. Autenticazione con chiave API (developer.revolut.com → API keys, permesso «Transactions: Read»):
//   Authorization: Bearer <chiave>
// e, se la chiave è stata creata con una chiave di firma Ed25519, anche
//   Revolut-Api-Timestamp: <Unix in millisecondi>
//   Revolut-Api-Signature: base64(Ed25519(timestamp + METODO + percorso da /api + query senza «?» + corpo JSON minificato))
// La chiave privata resta qui (cifrata come gli altri segreti): a Revolut va solo la pubblica, caricata nella console.
// Specifica: repository revolut-engineering/revolut-openapi, json/business.json (GET /transactions).
const crypto = require('crypto');
const db = require('../db');
const { cifra, decifra } = require('./segreti');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const BASI = { production: 'https://b2b.revolut.com', sandbox: 'https://sandbox-b2b.revolut.com' };
const PAGINA = 1000; // massimo consentito da GET /transactions

const config = () => {
  const c = db.getSetting('revolut', {});
  return { ...c, chiave: c.chiave ? decifra(c.chiave) : '', chiave_privata: c.chiave_privata ? decifra(c.chiave_privata) : '' };
};
const pubblica = () => {
  const c = db.getSetting('revolut', {});
  return { ...c, chiave: undefined, chiave_privata: undefined, chiave_impostata: !!c.chiave, firma_impostata: !!c.chiave_privata };
};

function salvaConfig(input = {}) {
  const next = { ...db.getSetting('revolut', {}) };
  for (const k of ['attivo', 'ambiente', 'conto_id', 'sync_automatico_minuti', 'abbina_automatico', 'giorni_iniziali']) if (input[k] !== undefined) next[k] = input[k];
  if (next.ambiente && !BASI[next.ambiente]) throw errore(400, 'Ambiente non valido: production o sandbox');
  if (input.chiave) next.chiave = cifra(String(input.chiave).trim());
  if (input.chiave_privata) {
    const pem = String(input.chiave_privata).trim();
    try {
      const k = crypto.createPrivateKey(pem);
      if (k.asymmetricKeyType !== 'ed25519') throw new Error('tipo');
    } catch { throw errore(400, 'La chiave privata deve essere una chiave Ed25519 in formato PEM (il file private.pem creato con openssl)'); }
    next.chiave_privata = cifra(pem);
  }
  if (input.togli_firma) delete next.chiave_privata;
  if (next.attivo && next.sync_automatico_minuti === undefined) next.sync_automatico_minuti = 15;
  db.setSetting('revolut', next);
  return pubblica();
}

/** Firma della richiesta come da specifica Revolut (esportata per i test con il vettore della documentazione). */
function firma(chiavePrivataPem, timestamp, metodo, percorso, query = '', corpo = '') {
  const messaggio = `${timestamp}${metodo.toUpperCase()}${percorso}${query}${corpo}`;
  return crypto.sign(null, Buffer.from(messaggio), crypto.createPrivateKey(chiavePrivataPem)).toString('base64');
}

async function chiama(percorso, parametri = {}, fetchImpl = globalThis.fetch) {
  const c = config();
  if (!c.chiave) throw errore(400, 'Inserisci la chiave API di Revolut Business in Impostazioni → Banca');
  const base = BASI[c.ambiente || 'production'];
  const query = new URLSearchParams(Object.entries(parametri).filter(([, v]) => v != null && v !== '')).toString();
  const path = `/api/1.0${percorso}`;
  const headers = { Authorization: `Bearer ${c.chiave}`, Accept: 'application/json', 'User-Agent': 'Nautilus' };
  if (c.chiave_privata) {
    const ts = String(Date.now());
    headers['Revolut-Api-Timestamp'] = ts;
    headers['Revolut-Api-Signature'] = firma(c.chiave_privata, ts, 'GET', path, query);
  }
  let res;
  try {
    res = await fetchImpl(`${base}${path}${query ? `?${query}` : ''}`, { headers, redirect: 'error', signal: AbortSignal.timeout(30000) });
  } catch (e) {
    throw errore(502, `Revolut non raggiungibile da questo computer (${e?.cause?.code || e.name || e.message})`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = res.status === 401 ? 'Chiave API di Revolut non valida, scaduta o revocata (o firma sbagliata: controlla la chiave privata e l\'ora del computer)'
      : res.status === 403 ? 'La chiave API di Revolut non ha il permesso di leggere i movimenti (Transactions: Read), o l\'indirizzo IP di questo computer non è tra quelli ammessi'
        : `Revolut: ${(data && (data.message || data.error)) || `errore ${res.status}`}`;
    throw errore(502, msg);
  }
  return data;
}

/** Prova la chiave: legge un movimento. */
async function prova(fetchImpl) {
  const t = await chiama('/transactions', { count: 1 }, fetchImpl);
  return { ok: true, ultimo_movimento: Array.isArray(t) && t[0] ? t[0].created_at : null };
}

/**
 * Bonifici in entrata completati dal momento `da` (ISO), dal più vecchio. Le pagine si scorrono all'indietro
 * con `to` = created_at dell'ultimo della pagina precedente (come dice la specifica).
 * → [{ esterno_id, data, importo, valuta, ordinante, causale }]
 */
const entrate = (da, fetchImpl) => movimenti(da, 1, fetchImpl);
/** Bonifici in uscita, con l'importo positivo: servono a riconoscere i pagamenti ai Rivenditori. */
const uscite = (da, fetchImpl) => movimenti(da, -1, fetchImpl);
async function movimenti(da, segno, fetchImpl) {
  const c = config();
  const visti = new Map();
  let fino = null;
  for (let giro = 0; giro < 50; giro++) {
    const pagina = await chiama('/transactions', { from: da, to: fino, count: PAGINA, account: c.conto_id || null }, fetchImpl);
    if (!Array.isArray(pagina) || !pagina.length) break;
    for (const t of pagina) {
      if (t.state !== 'completed' || !['topup', 'transfer'].includes(t.type)) continue;
      for (const g of t.legs || []) {
        if (!(g.amount * segno > 0) || (c.conto_id && g.account_id !== c.conto_id)) continue;
        const id = `${t.id}:${g.leg_id || 0}`;
        visti.set(id, {
          esterno_id: id, data: String(t.completed_at || t.created_at).slice(0, 10), importo: Math.round(Math.abs(g.amount) * 100) / 100,
          valuta: g.currency || 'EUR', ordinante: ordinanteDa(g.description), causale: String(t.reference || '').trim(),
        });
      }
    }
    if (pagina.length < PAGINA) break;
    fino = pagina[pagina.length - 1].created_at;
  }
  return [...visti.values()].sort((a, b) => a.data.localeCompare(b.data));
}

// Revolut mette chi paga nella descrizione della gamba («Payment from Rossi Srl», «Money added from …»).
function ordinanteDa(descrizione) {
  const t = String(descrizione || '').trim();
  const m = t.match(/^(?:payment|money added|transfer|top-?up)\s+from\s+(.+)$/i);
  return (m ? m[1] : t).trim();
}

module.exports = { config, pubblica, salvaConfig, firma, chiama, prova, entrate, uscite, ordinanteDa, BASI };
