// Avvio di Nautilus: server locale (di default solo su questo computer, 127.0.0.1:4780) che serve l'interfaccia
// e le API, più i controlli periodici (Nyxa, Sibill, Stripe, conti in banca).
const path = require('path');
const fs = require('fs');
const express = require('express');
const db = require('./db');

function crea() {
  db.open();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'" });
    next();
  });
  // I caricamenti di file (in base64) hanno un limite più alto, impostato sulla rotta.
  const json = express.json({ limit: '5mb' });
  app.use('/api', (req, res, next) => (['/ricezione/carica', '/import/simpcrm'].includes(req.path) || /^\/trattative\/\d+\/prove$/.test(req.path) || /^\/piattaforma\/.+\/import(\/preview)?$/.test(req.path) ? next() : json(req, res, next)));
  // Protezione CSRF: ogni richiesta che modifica deve arrivare dall'interfaccia (intestazione dedicata + JSON).
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get('X-Nautilus') !== '1') return res.status(403).json({ errore: 'Richiesta non ammessa' });
    next();
  });
  app.use('/api', require('./routes/api'));
  app.use('/api', (req, res) => res.status(404).json({ errore: 'Indirizzo API sconosciuto' }));
  // eslint-disable-next-line no-unused-vars
  app.use('/api', (err, req, res, next) => {
    const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
    if (status >= 500) { console.error(err); db.log('errore', `${req.method} ${req.path}: ${err.message}`, 'errore'); }
    res.status(status).json({ errore: status >= 500 && !err.status ? 'Errore interno: riprova o guarda il registro' : err.message, campi: err.campi, doppioni: err.doppioni });
  });

  const web = path.join(__dirname, '..', 'web', 'dist');
  if (fs.existsSync(web)) {
    app.use(express.static(web, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(web, 'index.html')));
  } else {
    app.get('/', (req, res) => res.type('text').send('Interfaccia non compilata: esegui «npm run build».'));
  }
  return app;
}

// Controlli periodici: ogni minuto si guarda quali servizi è ora di sentire. Ognuno per conto suo: se uno non risponde,
// gli altri vanno avanti. L'ordine conta: prima Nyxa (fatture e pagamenti), poi lo SdI, Stripe e la banca.
// Ogni società ha i suoi collegamenti e i suoi tempi: se una è ferma ad aspettare un servizio, le altre vanno avanti.
function avviaControlli() {
  const stato = db.perAzienda(() => ({ ultimo: {}, occupato: false }));
  const servizi = [
    ['nyxa', () => db.getSetting('nyxa', {}), () => require('./lib/nyxa').sincronizza()],
    ['sdi', () => db.getSetting('sibill', {}), () => require('./lib/sdi').giro()],
    ['stripe', () => db.getSetting('stripe', {}), () => require('./lib/stripe').sincronizza()],
    ['banca', () => {
      if (!require('./lib/banca').fontiAttive().length) return {};
      const rv = db.getSetting('revolut', {}), sb = db.getSetting('sibill', {});
      const minuti = [rv.attivo && rv.sync_automatico_minuti, sb.attivo && sb.leggi_conti && sb.sync_automatico_minuti].filter((m) => m > 0);
      return { attivo: minuti.length > 0, sync_automatico_minuti: Math.min(...minuti) };
    }, () => require('./lib/banca').sincronizza()],
  ];
  const giro = async () => {
    const s = stato();
    if (s.occupato) return; // il giro di prima non è ancora finito
    s.occupato = true;
    try { await tutti(s.ultimo); } catch (e) { console.error(e); } finally { s.occupato = false; }
  };
  const tutti = async (ultimo) => {
    for (const [nome, conf, fai] of servizi) {
      try {
        const c = conf();
        if (!c.attivo || !(c.sync_automatico_minuti > 0) || Date.now() - (ultimo[nome] || 0) < c.sync_automatico_minuti * 60e3) continue;
        ultimo[nome] = Date.now();
        const esito = await fai();
        if (nome === 'banca') for (const e of esito?.errori || []) db.log('banca', e, 'avviso');
      } catch (e) {
        db.log(nome, e.message, 'avviso');
        if (nome === 'nyxa') db.setSetting('nyxa', { ...db.getSetting('nyxa', {}), ultimo_errore: e.message }); // entra nel riepilogo per email
      }
    }
    // Solleciti automatici: una volta al giorno, dalle 9 (se accesi in Impostazioni → Solleciti).
    try {
      const so = db.getSetting('solleciti', {});
      const adesso = new Date();
      if (so.automatici && adesso.getHours() >= 9 && String(so.ultimo_giro || '').slice(0, 10) !== adesso.toISOString().slice(0, 10)) await require('./lib/solleciti').giroAutomatico();
    } catch (e) { db.log('solleciti', e.message, 'avviso'); }
    // Quello che si è fermato, per email: una volta al giorno dalle 8 (lib/avvisi.js). Se la posta non risponde si riprova dopo un'ora.
    try { if (new Date().getHours() >= 8 && Date.now() - (ultimo.avvisi || 0) > 3600e3) { ultimo.avvisi = Date.now(); await require('./lib/avvisi').giro(); } }
    catch (e) { db.log('email', `Riepilogo non inviato: ${e.message}`, 'avviso'); }
  };
  return setInterval(() => { for (const a of require('./lib/aziende').elenco()) db.inAzienda(a.id, giro); }, 60e3).unref();
}

function apriBrowser(url) {
  const { spawn } = require('child_process');
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); } catch { /* nessun browser: si apre a mano */ }
}

if (require.main === module) {
  const HOST = process.env.NAUTILUS_HOST || '127.0.0.1';
  const PORT = Number(process.env.NAUTILUS_PORT) || 4780;
  const app = crea();
  app.listen(PORT, HOST, () => {
    const url = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`;
    console.log(`Nautilus è attivo su ${url}  (dati in ${db.DB_FILE})`);
    if (process.env.NAUTILUS_APRI_BROWSER !== '0') apriBrowser(url);
    // Aperto alla rete: gli altri PC lo trovano da soli con il programma Nautilus (server/lib/rete.js).
    if (require('./lib/rete').avviaRicerca({ host: HOST, porta: PORT, versione: require('../package.json').version })) console.log(`Ricerca in rete attiva: i PC dell'ufficio trovano Nautilus da soli (UDP ${PORT + 1})`);
  });
  avviaControlli();
}

module.exports = { crea };
