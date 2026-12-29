// Più società, trattative riservate, preventivi accettati su Nyxa, prove di vendita, provvigioni dei Rivenditori.
// Via HTTP vero, con una finta Nyxa al posto della rete.
const test = require('node:test');
const assert = require('node:assert');
const { db, impostaAzienda } = require('./helper');
const { crea } = require('../server/index');
const vendite = require('../server/lib/vendite');
const nyxa = require('../server/lib/nyxa');
const rivenditori = require('../server/lib/rivenditori');
const email = require('../server/lib/email');

const vero = globalThis.fetch;
const spedite = []; email.invia = async (m) => { spedite.push(m); };
const N = { companies: [], quotes: [], payouts: [], chieste: [] };
const IBAN = 'IT60X0542811101000000123456';
globalThis.fetch = async (url, opz = {}) => {
  if (!String(url).startsWith('https://nyxa.example')) return vero(url, opz);
  const u = new URL(url), p = u.pathname.replace('/api/admin', ''), m = opz.method || 'GET', body = opz.body ? JSON.parse(opz.body) : undefined;
  N.chieste.push({ m, p, body });
  const r = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  if (p === '/companies') return r(N.companies);
  if (p === '/quotes/price') {
    const net = Number(u.searchParams.get('monthly') || 1000) * 12;
    return u.searchParams.get('kind') === 'partner'
      ? r({ title: 'NYXA Partner', description: 'Canone', quantity: 1, unit: 'mese', unitPrice: 2500, net: 2500, contractValue: 30000, belowListPercent: 0 })
      : r({ title: 'NYXA Aziende', description: 'NYXA Aziende 800', quantity: 1, unit: '', unitPrice: net, net, contractValue: net, belowListPercent: Math.max(0, 100 - (net / 12000) * 100) });
  }
  if (p === '/quotes' && m === 'POST') { const q = { id: `q${N.quotes.length + 1}`, kind: body.kind, status: 'open', url: `https://nyxa.example/preventivo/t${N.quotes.length + 1}`, body }; N.quotes.push(q); return r({ quote: q }, 201); }
  if (p === '/quotes') return r({ quotes: N.quotes });
  if (/withdraw$/.test(p)) return r({ quote: {} });
  if (p === '/resellers/payouts') return r({ payouts: N.payouts });
  if (/^\/resellers\/statements\/.+\/iban$/.test(p)) return r({ iban: IBAN, last4: '3456' });
  if (/^\/resellers\/statements\/.+\/paid$/.test(p)) { N.payouts.find((x) => p.includes(`/${x.id}/`)).status = 'paid'; return r({ ok: true }); }
  if (/^\/resellers\/statements\/.+\/failed$/.test(p)) { N.payouts.find((x) => p.includes(`/${x.id}/`)).status = 'failed'; return r({ ok: true }); }
  if (/\/invoices$/.test(p)) return r({ invoices: [] });
  if (p === '/billing/subscribers') return r({ subscribers: [] });
  if (p === '/billing/contracts') return r({ contracts: [] });
  if (p.startsWith('/billing/ledger')) return r({ payments: [] });
  return r([]);
};

let base, server;
const S = {}; // sessioni: nome → cookie
const chiama = async (chi, metodo, url, body, azienda) => {
  const res = await vero(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', 'X-Nautilus': '1', ...(S[chi] ? { Cookie: S[chi] } : {}), ...(azienda ? { 'X-Azienda': String(azienda) } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie'); if (set && chi) S[chi] = set.split(';')[0];
  const tipo = res.headers.get('content-type') || '';
  return { status: res.status, tipo, data: tipo.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};
const bene = async (...a) => { const r = await chiama(...a); assert.ok(r.status < 300, `${a[1]} ${a[2]} → ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
const K = {};
async function utente(nome, accessi) {
  await bene('capo', 'POST', '/utenti', { username: nome, nome, password: 'password-lunga', accessi });
  await bene(nome, 'POST', '/login', { username: nome, password: 'password-lunga' });
}

test.before(async () => {
  await new Promise((ok) => { server = crea().listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}/api`; ok(); }); });
  await bene('capo', 'POST', '/setup', { username: 'capo', password: 'password-lunga', nome: 'Capo', azienda: 'Uno Srl', canali: ['online', 'trattative'] });
  impostaAzienda();
  for (const n of ['Vera', 'Vito', 'Vanda']) K[n] = (await bene('capo', 'POST', '/consulenti', { nome: n })).id;
  for (const n of ['Vera', 'Vito']) await utente(n.toLowerCase(), [{ azienda_id: 1, ruolo: 'consulente', consulente_id: K[n] }]);
  nyxa.salvaConfig({ attivo: true, url: 'https://nyxa.example', token: 'nyxa_lla_provaprovaprovaprovaprovaprova' });
});
test.after(() => { server.close(); globalThis.fetch = vero; });

test('società: archivi separati, accessi per società, riepilogo di gruppo, backup unico', async () => {
  const due = await bene('capo', 'POST', '/aziende', { nome: 'Due Srl', canali: ['diretta'] });
  const a = await bene('capo', 'POST', '/clienti', { tipo: 'azienda', ragione_sociale: 'Solo Uno Srl' });
  assert.equal((await bene('capo', 'GET', '/clienti', null, due.id)).totale, 0, 'i clienti non passano da una società all\'altra');
  await bene('capo', 'POST', '/clienti', { tipo: 'azienda', ragione_sociale: 'Solo Due Srl' }, due.id);
  assert.equal((await bene('capo', 'GET', '/clienti')).clienti.some((c) => c.ragione_sociale === 'Solo Due Srl'), false);
  assert.ok(a.cliente.id);
  assert.equal((await chiama('vera', 'GET', '/clienti', null, due.id)).status >= 400, true, 'chi non ha accesso non entra');
  assert.equal((await chiama('vera', 'GET', '/gruppo')).status, 403);
  await utente('dora', [{ azienda_id: due.id, ruolo: 'ufficio' }]);
  const st = await bene('dora', 'GET', '/stato', null, due.id);
  assert.deepEqual(st.aziende.map((x) => x.id), [due.id]); assert.equal(st.utente.ruolo, 'ufficio');
  assert.equal((await chiama('dora', 'GET', '/clienti', null, 1)).status >= 400, true);
  await bene('capo', 'GET', '/gruppo');
  const b = await chiama('capo', 'GET', '/backup');
  assert.equal(b.data.subarray(0, 2).toString(), 'PK', 'più società → ZIP');
});

let T, cli;
test('trattative: private del venditore; si passano o si condividono', async () => {
  cli = (await bene('vera', 'POST', '/clienti', { tipo: 'azienda', ragione_sociale: 'Grande Spa', email: 'info@grande.it' })).cliente;
  T = await bene('vera', 'POST', '/trattative', { cliente_id: cli.id, titolo: 'NYXA per Grande' });
  assert.equal(T.consulente_id, K.Vera);
  assert.equal((await chiama('vito', 'GET', `/trattative/${T.id}`)).status, 404);
  assert.equal((await bene('vito', 'GET', '/trattative')).length, 0);
  assert.equal((await chiama('vito', 'POST', `/trattative/${T.id}/preventivi`, { genere: 'aziende', postazioni: 800 })).status, 404);
  await bene('vera', 'POST', `/trattative/${T.id}/venditori`, { consulente_id: K.Vito });
  assert.equal((await bene('vito', 'GET', `/trattative/${T.id}`)).titolare, false);
  assert.equal((await chiama('vito', 'POST', `/trattative/${T.id}/passa`, { consulente_id: K.Vito })).status, 403, 'chi è aggiunto non se la prende');
  await bene('vera', 'POST', `/trattative/${T.id}/passa`, { consulente_id: K.Vito });
  assert.equal((await chiama('vera', 'GET', `/trattative/${T.id}`)).status, 404, 'passata senza restare');
  await bene('vito', 'POST', `/trattative/${T.id}/passa`, { consulente_id: K.Vera, resta: true });
  assert.equal((await bene('vera', 'GET', `/trattative/${T.id}`)).venditori[0].id, K.Vito);
});

test('prove: allegato oltre 5 MB, impronta, scaricabile solo da chi è nella trattativa', async () => {
  const file = Buffer.alloc(6 * 1024 * 1024, 7);
  const p = await bene('vera', 'POST', `/trattative/${T.id}/prove`, { tipo: 'firma', titolo: 'Ordine', file: { nome: 'ordine.pdf', contenuto: file.toString('base64') } });
  assert.equal(p.file_impronta, require('crypto').createHash('sha256').update(file).digest('hex'));
  assert.equal((await chiama('vera', 'GET', `/prove/${p.id}/allegato`)).data.length, file.length);
  assert.equal((await chiama('vito', 'DELETE', `/prove/${p.id}`)).status, 403);
  assert.equal((await chiama('vera', 'POST', `/trattative/${T.id}/prove`, { tipo: 'altro', file: { nome: 'x.exe', contenuto: 'AAAA' } })).status, 400);
});

test('preventivo: limite di sconto, invio con link, accettazione → vinta, cliente unico, prove', async () => {
  const troppo = await chiama('vera', 'POST', `/trattative/${T.id}/preventivi`, { genere: 'aziende', postazioni: 800, prezzo_mese: 700 });
  assert.equal(troppo.status, 403); assert.match(troppo.data.errore, /20%/);
  const d = await bene('vera', 'POST', `/trattative/${T.id}/preventivi`, { genere: 'aziende', postazioni: 800, prezzo_mese: 900 });
  assert.equal(d.imponibile, 10800);
  const inviato = await bene('vera', 'POST', `/documenti/${d.id}/invia-preventivo`, {});
  assert.equal(inviato.preventivo_nyxa_url, 'https://nyxa.example/preventivo/t1');
  assert.match(spedite.at(-1).testo, /preventivo\/t1/); assert.equal(spedite.at(-1).allegati.length, 1);
  const q = N.quotes[0];
  assert.equal(q.body.expectedNet, 10800); assert.equal(q.body.seats, 800); assert.equal(q.body.seller.name, 'Vera');
  assert.equal((await chiama('capo', 'POST', `/documenti/${d.id}/converti`, { tipo: 'fattura' })).status, 409, 'la fattura la fa Nyxa');
  Object.assign(q, { status: 'accepted', acceptedAt: new Date().toISOString(), openedAt: new Date().toISOString(), companyId: 'az1', acceptance: { name: 'Anna', email: 'info@grande.it', termsVersion: '0.16', clauses: ['C.2'], hash: 'abc' } });
  N.companies.push({ id: 'az1', name: 'Grande Spa', contactEmail: 'altra@grande.it', sale: { quoteId: 'q1', code: '' } });
  const e = await nyxa.sincronizza();
  assert.deepEqual(e.errori, []);
  const t = await bene('vera', 'GET', `/trattative/${T.id}`);
  assert.equal(t.fase, 'vinta'); assert.equal(t.valore, 10800);
  for (const tipo of ['aperto', 'accettato', 'iscrizione']) assert.ok(t.prove.some((p) => p.tipo === tipo && p.origine === 'automatica'), tipo);
  assert.equal(db.all("SELECT id FROM clienti WHERE nyxa_id = 'az1'").length, 1); assert.equal(db.get("SELECT id FROM clienti WHERE nyxa_id = 'az1'").id, cli.id);
  await nyxa.sincronizza();
  assert.equal((await bene('vera', 'GET', `/trattative/${T.id}`)).prove.length, t.prove.length, 'rileggere non raddoppia');
});

test('preventivo partner e prodotti: valore dell\'accordo; fattura in bozza dopo l\'accettazione', async () => {
  const p = await bene('vera', 'POST', '/trattative', { cliente_id: cli.id, titolo: 'Partner' });
  const dp = await bene('vera', 'POST', `/trattative/${p.id}/preventivi`, { genere: 'partner', utenti: 200 });
  await bene('vera', 'POST', `/documenti/${dp.id}/invia-preventivo`, { email: false });
  assert.equal((await bene('vera', 'GET', `/trattative/${p.id}`)).valore, 30000);
  const x = await bene('vera', 'POST', '/trattative', { cliente_id: cli.id, titolo: 'Corso' });
  assert.equal((await chiama('vera', 'POST', `/trattative/${x.id}/preventivi`, { genere: 'prodotti', righe: [{ descrizione: 'Corso', quantita: 1, prezzo: 500, sconto_perc: 50, aliquota_perc: 22 }] })).status, 403);
  const dx = await bene('vera', 'POST', `/trattative/${x.id}/preventivi`, { genere: 'prodotti', righe: [{ descrizione: 'Corso', quantita: 2, prezzo: 500, aliquota_perc: 22 }] });
  await bene('vera', 'POST', `/documenti/${dx.id}/invia-preventivo`, { email: false });
  const q = N.quotes.at(-1); assert.equal(q.body.gross, 1220);
  Object.assign(q, { status: 'accepted', acceptedAt: new Date().toISOString(), customer: { vatNumber: '12345678903', street: 'Via Po 1', zip: '20121', city: 'Milano', province: 'MI' } });
  await vendite.sincronizzaPreventivi({});
  const f = db.get("SELECT * FROM documenti WHERE documento_origine_id = ? AND tipo = 'fattura'", dx.id);
  assert.equal(f.stato, 'bozza'); assert.equal(f.totale, 1220);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM provvigioni').n, 0, 'i venditori interni non maturano provvigioni');
});

test('link del venditore: l\'iscrizione da sola diventa una trattativa vinta a suo nome', async () => {
  const { link } = await bene('vito', 'GET', '/vendite');
  assert.match(link.url, /\/azienda\?venditore=VITO-/);
  N.companies.push({ id: 'az2', name: 'Piccola Srl', contactEmail: 'p@piccola.it', sale: { code: link.codice, at: new Date().toISOString(), amount: 600 } });
  await nyxa.sincronizza(); await nyxa.sincronizza();
  const v = await bene('vito', 'GET', '/vendite');
  const mie = v.vendite.filter((t) => t.canale === 'indiretta');
  assert.equal(mie.length, 1); assert.equal(mie[0].valore, 600); assert.equal((await bene('vera', 'GET', '/vendite')).vendite.some((t) => t.id === mie[0].id), false);
});

test('partner: profilo aziendale ed elenco clienti di Nyxa sono una scheda sola', async () => {
  N.companies.push({ id: 'pt', name: 'Partner Srl', contactEmail: 'x@partner.it', partner: { enabled: true } });
  db.insert('clienti', { codice: 'C-DOPPIO', tipo: 'azienda', ragione_sociale: 'Partner Srl', nyxa_id: 'pool' });
  await nyxa.sincronizza();
  N.companies.push({ id: 'pool', name: 'Partner Srl', poolOf: 'pt', noPortal: true });
  await nyxa.sincronizza();
  assert.equal(db.all("SELECT id FROM clienti WHERE ragione_sociale = 'Partner Srl'").length, 1);
  assert.equal(db.get("SELECT nyxa_id FROM clienti WHERE ragione_sociale = 'Partner Srl'").nyxa_id, 'pt');
});

test('Rivenditori: si legge il dovuto, si prepara il bonifico, si segna pagato quando esce dal conto', async () => {
  const pay = (id, x = {}) => ({ id, month: '2026-11', resellerId: 'r1', name: 'Rita Rossi', code: 'RITA01', legalType: 'privato', amount: 100, status: 'document_received', document: { number: '3', date: '2026-12-02', kind: 'ricevuta' }, contested: false, suspended: false, ...x });
  N.payouts = [pay('s1'), pay('s2', { status: 'awaiting_document', document: null }), pay('s3', { contested: true }), pay('s4', { legalType: 'societa', document: { number: '9', kind: 'fattura' }, amount: 200 })];
  assert.equal((await chiama('vera', 'GET', '/rivenditori/pagamenti')).status, 403);
  const e = await bene('capo', 'GET', '/rivenditori/pagamenti');
  assert.equal(e.kpi.pronti, 2); assert.equal(e.kpi.da_pagare, 300);
  assert.equal(e.pagamenti.find((p) => p.id === 's1').proposta.ritenuta, 20); assert.equal(e.pagamenti.find((p) => p.id === 's4').proposta.iva, 44);
  assert.ok(!JSON.stringify(e).includes(IBAN));
  for (const id of ['s2', 's3']) assert.equal((await chiama('capo', 'POST', `/rivenditori/pagamenti/${id}/prepara`, {})).status, 409);
  assert.equal((await chiama('capo', 'POST', '/rivenditori/pagamenti/s1/pagato', {})).status, 409, 'prima si prepara');
  const b = await bene('capo', 'POST', '/rivenditori/pagamenti/s1/prepara', { iva: 0, ritenuta: 20 });
  assert.equal(b.importo, 80); assert.equal(b.iban, IBAN); assert.match(b.qr, /^data:image\/png/); assert.match(b.causale, /RV-[0-9A-F]{8}$/);
  assert.ok(!JSON.stringify(db.all('SELECT * FROM bonifici_rivenditori')).includes(IBAN), 'l\'IBAN non resta in Nautilus');
  const u = { esterno_id: 'm1', data: '2026-12-10', importo: 80, valuta: 'EUR', causale: b.causale };
  assert.equal((await rivenditori.riconosci([{ ...u, importo: 100 }, { ...u, causale: 'Provvigioni' }])).riconosciuti, 0, 'servono codice e importo');
  assert.equal((await rivenditori.riconosci([u])).riconosciuti, 1);
  assert.equal(N.payouts[0].status, 'paid'); assert.equal(rivenditori.inAttesaDal(), null);
  assert.ok(N.chieste.some((x) => x.p === '/resellers/statements/s1/paid' && /^RV-/.test(x.body.reference)));
  await bene('capo', 'POST', '/rivenditori/pagamenti/s4/prepara', { iva: 44 });
  await bene('capo', 'POST', '/rivenditori/pagamenti/s4/pagato', {});
  await bene('capo', 'POST', '/rivenditori/pagamenti/s4/respinto', { motivo: 'IBAN errato' });
  assert.equal(db.get("SELECT stato FROM bonifici_rivenditori WHERE rendiconto_id = 's4'").stato, 'respinto');
});
