// Riconciliazione bancaria con Revolut Business (lib/revolut.js, lib/banca.js) — `node --test test/banca.test.js`
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { db, impostaAzienda, pivaValida } = require('./helper');
const revolut = require('../server/lib/revolut');
const banca = require('../server/lib/banca');
const clienti = require('../server/lib/clienti');
const documenti = require('../server/lib/documenti');

// Finto Revolut: GET /api/1.0/transactions con from/to/count, controlla chiave e firma.
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
let movimenti = [];
const richieste = [];
const finto = async (url, o) => {
  const u = new URL(url);
  richieste.push({ url: u, headers: o.headers });
  const ok = (status, body) => ({ ok: status < 400, status, json: async () => body });
  if (o.headers.Authorization !== 'Bearer chiave-di-prova') return ok(401, { message: 'Unauthorized' });
  if (o.headers['Revolut-Api-Signature']) {
    const messaggio = `${o.headers['Revolut-Api-Timestamp']}GET${u.pathname}${u.search.slice(1)}`;
    if (!crypto.verify(null, Buffer.from(messaggio), publicKey, Buffer.from(o.headers['Revolut-Api-Signature'], 'base64'))) return ok(401, { message: 'bad signature' });
  }
  const da = u.searchParams.get('from'), a = u.searchParams.get('to'), n = Number(u.searchParams.get('count') || 100);
  const lista = movimenti.filter((t) => (!da || t.created_at >= da) && (!a || t.created_at < a)).sort((x, y) => y.created_at.localeCompare(x.created_at));
  return ok(200, lista.slice(0, n));
};
const mov = (id, giorno, importo, reference, chi, extra = {}) => ({
  id, type: 'topup', state: 'completed', created_at: `${giorno}T10:00:00.000Z`, completed_at: `${giorno}T10:00:05.000Z`, reference,
  legs: [{ leg_id: `${id}-l`, account_id: 'conto-eur', amount: importo, currency: 'EUR', description: `Payment from ${chi}`, balance: 1000 }], ...extra,
});

let fatture;
test.before(() => {
  impostaAzienda();
  const nuovo = (rs, p10) => clienti.crea({ tipo: 'azienda', ragione_sociale: rs, partita_iva: pivaValida(p10), indirizzo: 'Via Roma 1', cap: '20100', comune: 'Milano', provincia: 'MI' }).cliente;
  const alfa = nuovo('Alfa Impianti S.r.l.', '1111111111');
  const beta = nuovo('Beta Servizi Srl', '2222222222');
  const gamma = nuovo('Gamma Snc', '3333333333');
  const fattura = (c, prezzo) => { const d = documenti.crea({ tipo: 'fattura', cliente_id: c.id, modalita_pagamento: 'MP05', righe: [{ descrizione: 'Canone', prezzo, aliquota_perc: 22 }] }); documenti.emetti(d.id); return documenti.carica(d.id); };
  fatture = { alfa: fattura(alfa, 100), beta: fattura(beta, 100), gamma: fattura(gamma, 250), alfa2: fattura(alfa, 300) };
  revolut.salvaConfig({ attivo: true, ambiente: 'sandbox', chiave: 'chiave-di-prova', chiave_privata: PEM, abbina_automatico: true });
});

test('causale e ordinante: numero con o senza anno, niente falsi positivi', () => {
  const d = { numero: 12, sezionale: '', anno: 2026, data: '2026-11-03' };
  for (const c of ['Fattura 12 del 03/11/2026', 'saldo fatt. n. 12/2026', 'FT 12 2026', 'pagamento fattura nr.12', 'Inv 12']) assert.ok(banca.citaNumero(c, d), c);
  for (const c of ['Fattura 120 del 2026', 'fattura 12/2025', 'rimborso spese 12', 'ordine 12', '']) assert.ok(!banca.citaNumero(c, d), c);
  assert.ok(banca.citaNumero('fattura 7/B', { numero: 7, sezionale: 'B', anno: 2026 }));
  assert.ok(banca.nomeSimile('ALFA IMPIANTI SRL', 'Alfa Impianti S.r.l.'));
  assert.ok(banca.nomeSimile('Rossi Mario', 'Mario Rossi'));
  assert.ok(!banca.nomeSimile('Beta Servizi', 'Alfa Impianti S.r.l.'));
  assert.strictEqual(revolut.ordinanteDa('Payment from Alfa Impianti SRL'), 'Alfa Impianti SRL');
});

test('firma Ed25519: messaggio timestamp + metodo + percorso + query, verificabile con la chiave pubblica', () => {
  const s = revolut.firma(PEM, '1783616701644', 'get', '/api/1.0/transactions', 'count=1');
  assert.ok(crypto.verify(null, Buffer.from('1783616701644GET/api/1.0/transactions' + 'count=1'), publicKey, Buffer.from(s, 'base64')));
  assert.throws(() => revolut.salvaConfig({ chiave_privata: 'non una chiave' }), /Ed25519/);
});

test('sincronizzazione: abbina da solo solo i casi sicuri, il resto da confermare', async () => {
  const { alfa, beta, gamma } = fatture;
  movimenti = [
    // 1. Numero in causale + importo: abbinato.
    mov('t1', '2026-12-01', alfa.da_pagare, `Fattura ${alfa.numero} del ${alfa.data.split('-').reverse().join('/')}`, 'Alfa Impianti SRL'),
    // 2. Causale generica ma ordinante = cliente e importo giusto: abbinato.
    mov('t2', '2026-12-02', gamma.da_pagare, 'saldo dicembre', 'GAMMA SNC'),
    // 3. Stesso importo di Beta ma ordinante e causale che non dicono nulla: da confermare.
    mov('t3', '2026-12-03', beta.da_pagare, 'pagamento', 'Mario Bianchi'),
    // 4. Niente a che vedere: da abbinare.
    mov('t4', '2026-12-04', 17.5, 'rimborso', 'Erario'),
    // Uscita e movimento non completato: ignorati.
    { ...mov('t5', '2026-12-04', -50, 'affitto', 'Casa'), type: 'transfer' },
    { ...mov('t6', '2026-12-05', 99, 'in arrivo', 'X'), state: 'pending' },
  ];
  const e = await banca.sincronizza(finto);
  assert.deepStrictEqual(e, { letti: 4, nuovi: 4, stripe: 0, abbinati: 2, da_confermare: 1, da_abbinare: 1, errori: [] });
  assert.ok(richieste.every((r) => r.headers['Revolut-Api-Signature']), 'richieste firmate');
  assert.strictEqual(richieste[0].url.origin, 'https://sandbox-b2b.revolut.com');
  const pagata = db.get('SELECT * FROM scadenze WHERE documento_id = ?', alfa.id);
  assert.strictEqual(pagata.pagato_il, '2026-12-01');
  assert.match(pagata.note, /Bonifico del 01\/12\/2026 da Alfa Impianti SRL/);
  assert.strictEqual(db.get('SELECT pagato_il FROM scadenze WHERE documento_id = ?', beta.id).pagato_il, null, 'Beta resta aperta');
  // Il secondo giro non duplica.
  const e2 = await banca.sincronizza(finto);
  assert.strictEqual(e2.nuovi, 0);
  assert.strictEqual(db.get('SELECT COUNT(*) AS n FROM movimenti_banca').n, 4);
});

test('a mano: conferma di un candidato, annulla, ignora', async () => {
  const { movimenti: lista } = banca.elenco({ stato: 'da_confermare' });
  assert.strictEqual(lista.length, 1);
  const m = lista[0];
  assert.strictEqual(m.candidati[0].documento_id, fatture.beta.id);
  let r = banca.conferma(m.id, { candidato: 0 }, { nome: 'Lorena' });
  assert.strictEqual(r.stato, 'abbinato');
  assert.strictEqual(r.abbinato_da, 'Lorena');
  assert.ok(db.get('SELECT pagato_il FROM scadenze WHERE documento_id = ?', fatture.beta.id).pagato_il);
  assert.throws(() => banca.conferma(m.id, { candidato: 0 }), /già abbinato/);
  r = banca.annulla(m.id);
  assert.strictEqual(r.stato, 'da_confermare');
  assert.strictEqual(db.get('SELECT pagato_il FROM scadenze WHERE documento_id = ?', fatture.beta.id).pagato_il, null, 'la scadenza torna aperta');
  const altro = banca.elenco({ stato: 'da_abbinare' }).movimenti[0];
  assert.strictEqual(banca.ignora(altro.id).stato, 'ignorato');
  assert.strictEqual(banca.elenco({}).conta.ignorato, 1);
});

test('due fatture possibili con lo stesso importo e lo stesso cliente: non si sceglie da soli', async () => {
  const alfa3 = documenti.crea({ tipo: 'fattura', cliente_id: fatture.alfa2.cliente_id, modalita_pagamento: 'MP05', righe: [{ descrizione: 'Canone', prezzo: 300, aliquota_perc: 22 }] });
  documenti.emetti(alfa3.id);
  movimenti.push(mov('t7', '2026-12-06', fatture.alfa2.da_pagare, 'bonifico', 'Alfa Impianti srl'));
  const e = await banca.sincronizza(finto);
  assert.strictEqual(e.abbinati, 0);
  const m = db.get("SELECT * FROM movimenti_banca WHERE esterno_id = 't7:t7-l'");
  assert.strictEqual(m.stato, 'da_confermare');
  assert.strictEqual(m.motivo, 'più fatture possibili');
});

test('casi limite: pagamento parziale, bonifico unico per due rate, bonifico arrivato prima della fattura', async () => {
  const nuovo = clienti.crea({ tipo: 'azienda', ragione_sociale: 'Delta Logistica Srl', partita_iva: pivaValida('7777777777'), indirizzo: 'Via Po 1', cap: '10100', comune: 'Torino', provincia: 'TO' }).cliente;
  const fattura = (prezzo) => { const d = documenti.crea({ tipo: 'fattura', cliente_id: nuovo.id, modalita_pagamento: 'MP05', righe: [{ descrizione: 'Servizio', prezzo, aliquota_perc: 22 }] }); documenti.emetti(d.id); return documenti.carica(d.id); };
  // Parziale: numero giusto, importo più basso → da confermare, mai da solo.
  const p = fattura(500);
  movimenti.push(mov('p1', '2026-12-07', 200, `acconto fattura ${p.numero}/2026`, 'Delta Logistica'));
  // Due rate: la fattura si divide in due scadenze, il cliente paga tutto in una volta citando il numero.
  const r = fattura(1000);
  const [s] = db.all('SELECT * FROM scadenze WHERE documento_id = ?', r.id);
  db.update('scadenze', s.id, { importo: 610 });
  db.insert('scadenze', { direzione: 'entrata', documento_id: r.id, data: '2027-01-31', importo: 610, modalita: 'MP05' });
  movimenti.push(mov('p2', '2026-12-07', 1220, `saldo ft ${r.numero} 2026`, 'Delta Logistica'));
  const e = await banca.sincronizza(finto);
  const m1 = db.get("SELECT * FROM movimenti_banca WHERE esterno_id = 'p1:p1-l'");
  assert.strictEqual(m1.stato, 'da_confermare');
  assert.match(m1.motivo, /importo diverso/);
  assert.strictEqual(db.get('SELECT pagato_il FROM scadenze WHERE documento_id = ?', p.id).pagato_il, null);
  const m2 = db.get("SELECT * FROM movimenti_banca WHERE esterno_id = 'p2:p2-l'");
  assert.strictEqual(m2.stato, 'abbinato', m2.motivo);
  assert.strictEqual(JSON.parse(m2.scadenze_abbinate).length, 2, 'chiude tutte e due le rate');
  assert.strictEqual(db.get('SELECT COUNT(*) AS n FROM scadenze WHERE documento_id = ? AND pagato_il IS NULL', r.id).n, 0);
  assert.ok(e.abbinati >= 1);
  // Bonifico arrivato quando la fattura era ancora in bozza: si abbina appena emessa, con «Ricontrolla».
  const b = documenti.crea({ tipo: 'fattura', cliente_id: nuovo.id, modalita_pagamento: 'MP05', righe: [{ descrizione: 'Extra', prezzo: 40, aliquota_perc: 22 }] });
  movimenti.push(mov('p3', '2026-12-08', 48.8, 'pagamento extra', 'Delta Logistica Srl'));
  await banca.sincronizza(finto);
  assert.strictEqual(db.get("SELECT stato FROM movimenti_banca WHERE esterno_id = 'p3:p3-l'").stato, 'da_abbinare');
  documenti.emetti(b.id);
  const r2 = banca.abbinaAperti();
  assert.strictEqual(r2.abbinati, 1);
  assert.strictEqual(db.get("SELECT stato FROM movimenti_banca WHERE esterno_id = 'p3:p3-l'").stato, 'abbinato');
  // Conferma a mano dell'acconto: la rata si divide, il resto resta da incassare; annullando torna com'era.
  const sp = db.get('SELECT * FROM scadenze WHERE documento_id = ?', p.id);
  const c = banca.conferma(m1.id, { scadenza_id: sp.id }, { nome: 'Lorena' });
  assert.strictEqual(c.stato, 'abbinato');
  assert.match(c.motivo, /acconto: restano 410\.00 € da incassare \(confermato a mano\)/);
  const rate = db.all('SELECT importo, pagato_il FROM scadenze WHERE documento_id = ? ORDER BY id', p.id);
  assert.deepStrictEqual(rate.map((x) => [x.importo, !!x.pagato_il]), [[410, false], [200, true]]);
  banca.annulla(m1.id);
  assert.deepStrictEqual(db.all('SELECT importo, pagato_il FROM scadenze WHERE documento_id = ?', p.id).map((x) => [x.importo, x.pagato_il]), [[sp.importo, null]]);
});

test('errori chiari: chiave sbagliata, collegamento spento', async () => {
  revolut.salvaConfig({ chiave: 'sbagliata' });
  await assert.rejects(banca.sincronizza(finto), /Chiave API di Revolut non valida/);
  revolut.salvaConfig({ attivo: false });
  await assert.rejects(banca.sincronizza(finto), /Nessun conto collegato/);
});

test('causale con il numero che il cliente vede su Nyxa', () => {
  const { citaNumero } = require('../server/lib/banca');
  const doc = { numero: 12, sezionale: '', anno: 2026, data: '2026-12-01', nyxa_numero: '2026/0007' };
  for (const c of ['Fattura 2026/0007', 'saldo NYXA 2026-7', 'fattura 12']) assert.ok(citaNumero(c, doc), c);
  for (const c of ['Fattura 2026/0070', 'rif 12026/7', '2026/07/15', 'bonifico']) assert.ok(!citaNumero(c, doc), c);
});

test('Revolut: le uscite si leggono a parte, con importo positivo', async () => {
  const revolut = require('../server/lib/revolut');
  revolut.salvaConfig({ attivo: true, chiave: 'chiave-di-prova' });
  const tx = (id, amount, extra = {}) => ({ id, type: 'transfer', state: 'completed', created_at: '2026-12-10T10:00:00Z', completed_at: '2026-12-10T10:00:00Z', reference: 'Provvigioni RV-ABCDEF12', legs: [{ leg_id: 'l', amount, currency: 'EUR' }], ...extra });
  const finto = async () => new Response(JSON.stringify([tx('a', -80), tx('b', 50), tx('c', -10, { state: 'pending' })]), { status: 200 });
  assert.deepStrictEqual((await revolut.uscite('2026-12-01', finto)).map((x) => [x.importo, x.causale]), [[80, 'Provvigioni RV-ABCDEF12']]);
  assert.deepStrictEqual((await revolut.entrate('2026-12-01', finto)).map((x) => x.importo), [50]);
});
