// API via HTTP vero: primo avvio, accesso, protezioni, ruoli, CRM (vendite → follow-up e provvigioni),
// connettore Nyxa contro un finto server Nyxa, import dal vecchio SimpCRM.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const express = require('express');
const { db, dir, impostaAzienda, pivaValida } = require('./helper');
const { crea } = require('../server/index');

let base, server, cookie = '';
const chiama = async (metodo, url, body, { senzaHeader = false, ck = cookie } = {}) => {
  const res = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', ...(senzaHeader ? {} : { 'X-Nautilus': '1' }), ...(ck ? { Cookie: ck } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie');
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data, set };
};
const cookieDa = (set) => set.split(';')[0];

test.before(() => new Promise((ok) => { server = crea().listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}/api`; ok(); }); }));
test.after(() => server.close());

test('primo avvio, accesso e protezioni', async () => {
  assert.strictEqual((await chiama('GET', '/stato')).data.primo_avvio, true);
  assert.strictEqual((await chiama('GET', '/clienti')).status, 401);
  assert.strictEqual((await chiama('POST', '/setup', { username: 'titolare', password: 'password-lunga', canali: [] })).status, 400, 'serve il modello di vendita');
  const s = await chiama('POST', '/setup', { username: 'titolare', password: 'password-lunga', nome: 'Titolare', azienda: 'Acqua Viva', canali: ['online', 'diretta'] });
  assert.deepStrictEqual((await chiama('GET', '/stato')).data.canali, ['online', 'diretta']);
  assert.strictEqual(s.status, 200, JSON.stringify(s.data));
  cookie = cookieDa(s.set);
  assert.match(s.set, /HttpOnly/i);
  assert.strictEqual((await chiama('POST', '/setup', { username: 'x', password: 'password-lunga' })).status, 409);
  assert.strictEqual((await chiama('POST', '/clienti', { tipo: 'privato', nome: 'A' }, { senzaHeader: true })).status, 403, 'senza intestazione niente scritture (CSRF)');
  assert.strictEqual((await chiama('POST', '/login', { username: 'titolare', password: 'sbagliata' }, { ck: '' })).status, 401);
  const l = await chiama('POST', '/login', { username: 'TITOLARE', password: 'password-lunga' }, { ck: '' });
  assert.strictEqual(l.status, 200);
  assert.strictEqual((await chiama('GET', '/nonesiste')).status, 404);
});

let clienteId, consulenti = {};
test('clienti: creazione, doppioni, ricerca, attività, unione', async () => {
  const c = await chiama('POST', '/clienti', { tipo: 'privato', nome: 'Giulia', cognome: 'Bianchi', cellulare: '+39 333 1234567', comune: 'Bergamo', tag: 'Fiera, VIP' });
  assert.strictEqual(c.status, 201, JSON.stringify(c.data));
  clienteId = c.data.cliente.id;
  assert.strictEqual(c.data.cliente.tag, 'fiera,vip');
  const doppio = await chiama('POST', '/clienti', { tipo: 'privato', nome: 'G.', cognome: 'B.', cellulare: '3331234567' });
  assert.strictEqual(doppio.status, 409);
  assert.strictEqual(doppio.data.doppioni[0].id, clienteId);
  const forzato = await chiama('POST', '/clienti', { tipo: 'privato', nome: 'G.', cognome: 'B.', cellulare: '3331234567', email: 'gb@test.it', ignora_doppioni: true });
  assert.strictEqual(forzato.status, 201);
  const errato = await chiama('POST', '/clienti', { tipo: 'azienda', ragione_sociale: 'X', partita_iva: '123' });
  assert.strictEqual(errato.status, 400);
  assert.ok(errato.data.campi.partita_iva);
  assert.strictEqual((await chiama('GET', '/clienti?q=bianchi berg')).data.totale, 1);
  assert.strictEqual((await chiama('GET', '/clienti?q=1234567')).data.totale, 2, 'ricerca per telefono');
  await chiama('POST', `/clienti/${clienteId}/attivita`, { tipo: 'chiamata', testo: 'Interessata al depuratore' });
  const u = await chiama('POST', `/clienti/${clienteId}/unisci`, { da_id: forzato.data.cliente.id });
  assert.strictEqual(u.data.email, 'gb@test.it', 'i campi vuoti si completano dalla scheda unita');
  assert.strictEqual((await chiama('GET', `/clienti/${forzato.data.cliente.id}`)).status, 404);
  const scheda = (await chiama('GET', `/clienti/${clienteId}`)).data;
  assert.ok(scheda.attivita.some((a) => a.tipo === 'chiamata') && scheda.ultimo_contatto);
});

test('rete vendita: vendita con due consulenti → follow-up e provvigioni con override', async () => {
  const pos = (await chiama('GET', '/posizioni')).data;
  const tl = pos.find((p) => p.nome === 'Team leader');
  const cons = pos.find((p) => p.nome === 'Consulente');
  consulenti.capo = (await chiama('POST', '/consulenti', { nome: 'Carla Capo', posizione_id: tl.id })).data;
  consulenti.a = (await chiama('POST', '/consulenti', { nome: 'Andrea', posizione_id: cons.id, responsabile_id: consulenti.capo.id })).data;
  consulenti.b = (await chiama('POST', '/consulenti', { nome: 'Bruno', posizione_id: cons.id, responsabile_id: consulenti.capo.id, provvigione_perc: 12 })).data;
  assert.strictEqual((await chiama('PUT', `/consulenti/${consulenti.capo.id}`, { responsabile_id: consulenti.a.id })).status, 400, 'niente giri nella gerarchia');

  const a = await chiama('POST', '/appuntamenti', { cliente_id: clienteId, tipologia: 'Dimostrazione', inizio: '2026-05-10T15:00', consulenti: [consulenti.a.id, consulenti.b.id] });
  assert.strictEqual(a.status, 201, JSON.stringify(a.data));
  assert.strictEqual((await chiama('GET', '/followup?stato=tutti')).data.length, 0);
  const v = await chiama('PUT', `/appuntamenti/${a.data.id}`, { stato: 'concluso', venduto: true, importo_venduto: 2000, nominativi_raccolti: 3 });
  assert.strictEqual(v.status, 200);
  const fu = (await chiama('GET', '/followup?stato=tutti')).data;
  assert.strictEqual(fu.length, 14);
  assert.strictEqual(fu[0].data_prevista, '2026-05-12');
  assert.strictEqual(fu[13].data_prevista, '2029-04-26', 'fine garanzia: 3 anni meno 14 giorni');
  const pr = (await chiama('GET', '/provvigioni')).data;
  const di = (n) => pr.find((p) => p.consulente_nome === n && p.ruolo === 'diretta')?.importo;
  assert.strictEqual(di('Andrea'), 100); // 1000 × 10%
  assert.strictEqual(di('Bruno'), 120); // 1000 × 12% personale
  assert.strictEqual(pr.find((p) => p.ruolo === 'responsabile').importo, 60); // 2000 × 3%
  assert.strictEqual((await chiama('GET', `/clienti/${clienteId}`)).data.stato, 'cliente');
  // liquidate restano anche se si ricalcola
  await chiama('POST', '/provvigioni/liquida', { ids: pr.map((p) => p.id) });
  await chiama('PUT', `/appuntamenti/${a.data.id}`, { importo_venduto: 3000 });
  assert.strictEqual((await chiama('GET', '/provvigioni?stato=da_liquidare')).data.length, 0);
  // non venduto → via i richiami da fare
  await chiama('PUT', `/followup/${fu[0].id}`, { stato: 'fatto', note: 'Tutto ok' });
  await chiama('PUT', `/appuntamenti/${a.data.id}`, { venduto: false });
  assert.strictEqual((await chiama('GET', '/followup?stato=tutti')).data.length, 1, 'resta solo quello già fatto');
  const rep = (await chiama('GET', '/report/vendite?raggruppa=consulente')).data;
  assert.strictEqual(rep.totale.appuntamenti, 1);
});

test('ruolo consulente: vede solo il suo, niente fatturazione', async () => {
  const u = await chiama('POST', '/utenti', { username: 'andrea', password: 'password-andrea', ruolo: 'consulente', consulente_id: consulenti.a.id });
  assert.strictEqual(u.status, 201, JSON.stringify(u.data));
  const ck = cookieDa((await chiama('POST', '/login', { username: 'andrea', password: 'password-andrea' }, { ck: '' })).set);
  assert.strictEqual((await chiama('GET', '/documenti', null, { ck })).status, 403);
  assert.strictEqual((await chiama('GET', '/clienti', null, { ck })).data.totale, 0, 'il cliente non è suo');
  const mio = await chiama('POST', '/clienti', { tipo: 'privato', nome: 'Luca', cognome: 'Verdi' }, { ck });
  assert.strictEqual(mio.data.cliente.consulente_id, consulenti.a.id);
  assert.strictEqual((await chiama('GET', `/clienti/${clienteId}`, null, { ck })).status, 403);
  assert.strictEqual((await chiama('GET', '/appuntamenti', null, { ck })).data.length, 1, 'vede l\'appuntamento a cui ha partecipato');
  const pr = (await chiama('GET', '/provvigioni', null, { ck })).data;
  assert.ok(pr.length && pr.every((p) => p.consulente_id === consulenti.a.id));
  assert.strictEqual((await chiama('PUT', '/impostazioni/azienda', { ragione_sociale: 'Hack' }, { ck })).status, 403);
});

test('documenti via API: PDF e XML', async () => {
  impostaAzienda();
  const c = (await chiama('POST', '/clienti', { tipo: 'azienda', ragione_sociale: 'Idro Srl', partita_iva: pivaValida('4444444444'), indirizzo: 'Via Mare 2', cap: '16100', comune: 'Genova', provincia: 'GE' })).data.cliente;
  const d = (await chiama('POST', '/documenti', { tipo: 'fattura', cliente_id: c.id, righe: [{ descrizione: 'Manutenzione', prezzo: 150, aliquota_perc: 22 }] })).data;
  assert.strictEqual((await chiama('GET', `/documenti/${d.id}/xml`)).status, 409, 'XML solo da emessa');
  const e = await chiama('POST', `/documenti/${d.id}/emetti`);
  assert.strictEqual(e.status, 200, JSON.stringify(e.data));
  const pdfRes = await fetch(`${base}/documenti/${d.id}/pdf`, { headers: { Cookie: cookie } });
  assert.strictEqual(pdfRes.headers.get('content-type'), 'application/pdf');
  assert.strictEqual(Buffer.from(await pdfRes.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  const xml = await chiama('GET', `/documenti/${d.id}/xml`);
  assert.match(xml.data, /<FormatoTrasmissione>FPR12<\/FormatoTrasmissione>/);
  // Con Sibill spento la fattura resta da inviare, e lo si dice.
  assert.strictEqual(e.data.stato_sdi, 'da_inviare');
  const invio = await chiama('POST', `/documenti/${d.id}/invia-sdi`);
  assert.strictEqual(invio.status, 400);
  assert.match(invio.data.errore, /Sibill è spento/);
  const cr = (await chiama('GET', '/cruscotto')).data;
  assert.ok(cr.fatturato.anno >= 150 && cr.incassi.da_incassare >= 183);
});

test('connettore Nyxa: aziende e fatture da un server Nyxa finto', async () => {
  const token = 'nyxa_lla_PROVA';
  const finto = express();
  const visti = [];
  finto.use(express.json());
  finto.use((req, res, next) => { visti.push(`${req.method} ${req.path}`); if (req.get('Authorization') !== `Bearer ${token}`) return res.status(401).json({ error: 'Non autorizzato' }); next(); });
  finto.get('/api/admin/me', (req, res) => res.json({ name: 'Integrazione Nautilus', permissions: ['companies.view', 'billing.manage'] }));
  finto.get('/api/admin/companies', (req, res) => res.json([
    { id: 'az1', name: 'Studio Delta', contactEmail: 'delta@test.it', partnerFlow: { contract: { billing: { legalName: 'Studio Delta S.r.l.', vat: pivaValida('3333333333'), sdi: 'KRRH6B9', billingAddress: 'Via Po 4' } } } },
    { id: 'az2', name: 'Muster GmbH', country: 'DE', vatNumber: 'DE123456789', address: 'Hauptstrasse 1, Berlin' },
    { id: 'demo', name: 'Demo', isDemo: true },
  ]));
  finto.get('/api/admin/companies/az1/invoices', (req, res) => res.json({ invoices: [{ id: 'i1', number: '2026/0007', description: 'Canone NYXA Business — novembre', amount: 240, issuedAt: '2026-11-30T10:00:00Z', dueAt: '2099-01-29T10:00:00Z', paymentMethod: 'transfer', paidAt: null }] }));
  // IVA calcolata da Nyxa con Stripe: azienda tedesca con partita IVA, inversione contabile.
  finto.get('/api/admin/companies/az2/invoices', (req, res) => res.json({ invoices: [{ id: 'i2', number: '2026/0008', description: 'Canone', amount: 708, tax: { country: 'DE', rate: 0, amount: 0, total: 708, reason: 'reverse_charge' }, issuedAt: '2026-12-22T10:00:00Z', paidAt: null }] }));
  finto.post('/api/admin/companies/az1/import/preview', async (req, res) => {
    const fd = await new Request('http://x', { method: 'POST', headers: { 'content-type': req.get('content-type') }, body: req, duplex: 'half' }).formData();
    res.json({ tipo: req.is('multipart/form-data') ? 'multipart' : 'altro', righe: (await fd.get('file').text()).trim().split('\n').length });
  });
  finto.put('/api/admin/companies/az1/invoices/i1', (req, res) => res.json({ ok: true, ...req.body }));
  const srv = await new Promise((ok) => { const s = finto.listen(0, '127.0.0.1', () => ok(s)); });
  try {
    assert.strictEqual((await chiama('PUT', '/nyxa', { token: 'sbagliato' })).status, 400);
    const conf = await chiama('PUT', '/nyxa', { attivo: true, url: `http://127.0.0.1:${srv.address().port}/`, token, segna_pagate: true });
    assert.strictEqual(conf.data.token_impostato, true);
    assert.strictEqual(conf.data.token, undefined, 'il token non torna mai indietro');
    assert.ok(!JSON.stringify(db.getSetting('nyxa')).includes(token), 'nel DB il token è cifrato');
    assert.strictEqual((await chiama('POST', '/nyxa/prova')).data.profilo, 'Integrazione Nautilus');
    const s1 = (await chiama('POST', '/nyxa/sincronizza')).data;
    assert.deepStrictEqual([s1.aziende.nuove, s1.fatture.importate], [2, 2]);
    const s2 = (await chiama('POST', '/nyxa/sincronizza')).data;
    assert.deepStrictEqual([s2.aziende.nuove, s2.fatture.importate], [0, 0], 'niente doppioni al secondo giro');
    const cli = db.get("SELECT * FROM clienti WHERE nyxa_id = 'az1'");
    assert.ok(cli.ragione_sociale === 'Studio Delta S.r.l.' && cli.codice_destinatario === 'KRRH6B9');
    const de = db.get("SELECT d.*, r.aliquota_perc, r.natura, r.riferimento_normativo FROM documenti d JOIN documento_righe r ON r.documento_id = d.id JOIN clienti c ON c.id = d.cliente_id WHERE c.nyxa_id = 'az2'");
    assert.deepStrictEqual([de.imponibile, de.iva, de.natura], [708, 0, 'N2.1']);
    assert.match(de.riferimento_normativo, /Inversione contabile/);
    assert.match(require('../server/lib/sdi').motivoFermo(de), /Cliente estero \(DE\)/);
    const { genera } = require('../server/lib/fatturapa');
    const estera = genera({ ...require('../server/lib/documenti').carica(de.id), data: '2026-12-22', numero: 1, cliente: db.get("SELECT * FROM clienti WHERE nyxa_id = 'az2'") }, db.getSetting('azienda')).xml;
    assert.match(estera, /<IdPaese>DE<\/IdPaese>\s*<IdCodice>123456789<\/IdCodice>/);
    assert.match(estera, /<CodiceDestinatario>XXXXXXX</);
    const bozza = db.get("SELECT d.* FROM documenti d JOIN clienti c ON c.id = d.cliente_id WHERE c.nyxa_id = 'az1' AND d.nyxa_ref IS NOT NULL");
    assert.ok(bozza.stato === 'bozza' && bozza.imponibile === 240 && bozza.note_interne.includes('2026-11-30'));
    // emessa e incassata in Nautilus → segnata pagata in Nyxa
    db.run("UPDATE clienti SET cap = '20100', comune = 'Milano' WHERE id = ?", cli.id);
    const em = await chiama('POST', `/documenti/${bozza.id}/emetti`);
    assert.strictEqual(em.status, 200, JSON.stringify(em.data));
    assert.strictEqual(em.data.scadenze[0].data, '2099-01-29', 'la scadenza è quella di Nyxa');
    // Bonifico: la fattura arriva al cliente per email, una volta sola.
    const email = require('../server/lib/email'), vera = email.invia, mandate = [];
    email.invia = async (m) => { mandate.push(m); };
    db.setSetting('sibill', { ...db.getSetting('sibill'), automatico_dal: '2020-01-01T00:00:00.000Z' });
    try { await require('../server/lib/nyxa').mandaFatture(); await require('../server/lib/nyxa').mandaFatture(); } finally { email.invia = vera; }
    assert.strictEqual(mandate.length, 1);
    assert.ok(mandate[0].a === 'delta@test.it' && mandate[0].testo.includes(db.getSetting('azienda').iban) && /292,80/.test(mandate[0].testo) && mandate[0].allegati[0].content.length > 1000);
    for (const sc of em.data.scadenze) await chiama('PUT', `/scadenze/${sc.id}`, { pagato_il: '2026-12-05' });
    const s3 = (await chiama('POST', '/nyxa/sincronizza')).data;
    assert.strictEqual(s3.pagate, 1);
    assert.ok(visti.includes('PUT /api/admin/companies/az1/invoices/i1'));
    assert.strictEqual((await chiama('POST', '/nyxa/sincronizza')).data.pagate, 0, 'una volta sola');
    // piattaforma: elenco aziende tramite Nautilus, operazioni fuori elenco rifiutate, import in multipart
    const el = await chiama('GET', '/piattaforma/companies');
    assert.strictEqual(el.status, 200);
    assert.strictEqual(el.data[0].id, 'az1');
    assert.strictEqual((await chiama('DELETE', '/piattaforma/companies/az1')).status, 404);
    const csv = Buffer.from('email,nome\nanna@esempio.it,Anna\n').toString('base64');
    const imp = await chiama('POST', '/piattaforma/companies/az1/import/preview', { file: { nome: 'persone.csv', base64: csv } });
    assert.strictEqual(imp.status, 200, JSON.stringify(imp.data));
    assert.deepStrictEqual(imp.data, { tipo: 'multipart', righe: 2 });
  } finally { srv.close(); }
});

test('import dal vecchio SimpCRM', async () => {
  const legacy = path.join(__dirname, '..', 'legacy', 'simpcrm-flask', 'instance', 'appointments.db');
  if (!fs.existsSync(legacy)) return;
  const { DatabaseSync } = require('node:sqlite');
  const copia = path.join(dir, 'simp.db');
  fs.copyFileSync(legacy, copia);
  const s = new DatabaseSync(copia);
  s.exec(`INSERT INTO appointment (id, nome_cliente, numero_telefono, stato, tipologia, venduto, data_appuntamento) VALUES (900, 'Mario Neri', '0351234', 'concluso', 'Dimostrazione', 1, '2025-01-10 10:00:00.000000');
    INSERT INTO appointment_consultant VALUES (900, (SELECT MIN(id) FROM consultant));
    INSERT INTO follow_up (appointment_id, numero, data_prevista, done) VALUES (900, 1, '2025-01-12 10:00:00', 1);`);
  s.close();
  const r = await chiama('POST', '/import/simpcrm', { contenuto: fs.readFileSync(copia).toString('base64') });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.strictEqual(r.data.appuntamenti, 1);
  assert.strictEqual(r.data.followup, 1);
  assert.ok(r.data.consulenti >= 1);
  const cl = db.get("SELECT * FROM clienti WHERE ragione_sociale = 'Mario Neri'");
  assert.ok(cl && cl.stato === 'cliente' && cl.codice.startsWith('C'));
});
