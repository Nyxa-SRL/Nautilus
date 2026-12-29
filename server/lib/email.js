// Invio di documenti per email (copia di cortesia PDF, preventivi) con l'SMTP configurato in Impostazioni.
const nodemailer = require('nodemailer');
const db = require('../db');
const { decifra, cifra } = require('./segreti');

const errore = (status, msg) => Object.assign(new Error(msg), { status });

function config() {
  const c = db.getSetting('email', {});
  return { ...c, password: c.password ? decifra(c.password) : '' };
}
function salvaConfig(input) {
  const att = db.getSetting('email', {});
  const next = { ...att };
  for (const k of ['host', 'porta', 'sicuro', 'utente', 'mittente', 'firma', 'avvisi', 'avvisi_a']) if (input[k] !== undefined) next[k] = input[k];
  if (next.avvisi_a && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.avvisi_a)) throw errore(400, 'Indirizzo per gli avvisi non valido');
  if (input.password) next.password = cifra(input.password);
  db.setSetting('email', next);
  return pubblica();
}
const pubblica = () => { const c = db.getSetting('email', {}); return { ...c, password: undefined, password_impostata: !!c.password }; };

const stato = db.perAzienda(() => ({ trasporto: null, firma: '' })); // ogni società ha il suo server di posta
function getTrasporto() {
  const c = config();
  if (!c.host) throw errore(400, 'Configura il server di posta in Impostazioni → Email');
  const firma = JSON.stringify([c.host, c.porta, c.sicuro, c.utente, c.password]);
  const s = stato();
  if (!s.trasporto || firma !== s.firma) {
    s.trasporto = nodemailer.createTransport({ host: c.host, port: Number(c.porta) || 587, secure: !!c.sicuro, auth: c.utente ? { user: c.utente, pass: c.password } : undefined });
    s.firma = firma;
  }
  return { t: s.trasporto, c };
}

async function invia({ a, oggetto, testo, allegati = [] }) {
  const { t, c } = getTrasporto();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(a || ''))) throw errore(400, 'Indirizzo del destinatario non valido');
  return t.sendMail({ from: c.mittente || c.utente, to: a, subject: oggetto, text: [testo, c.firma].filter(Boolean).join('\n\n'), attachments: allegati });
}

module.exports = { invia, config, salvaConfig, pubblica };
