// Stripe in sola lettura e più conti in banca: accrediti spiegati e riconosciuti, contestazioni, conti di Sibill.
const test = require('node:test');
const assert = require('node:assert');
const { db, impostaAzienda, pivaValida } = require('./helper');
const stripe = require('../server/lib/stripe');
const sibill = require('../server/lib/sibill');
const banca = require('../server/lib/banca');
const documenti = require('../server/lib/documenti');
const clienti = require('../server/lib/clienti');

const sec = (g) => Math.floor(Date.now() / 1000) + g * 86400;
const giorno = (g) => new Date(Date.now() + g * 864e5).toISOString().slice(0, 10);
const bt = (id, type, amount, fee, source, extra = {}) => ({ id, type, amount, fee, net: amount - fee, currency: 'eur', created: sec(-6), available_on: sec(-4), description: null, reporting_category: type, status: 'available', source, ...extra });
const s = {
  metodi: new Set(),
  bt: [
    bt('txn_1', 'charge', 13300, 225, { id: 'ch_1', object: 'charge', payment_intent: 'pi_1', metadata: { reference: 'NYXA-1' } }),
    bt('txn_2', 'refund', -1000, 0, { id: 're_1', object: 'refund', payment_intent: 'pi_1' }),
    bt('txn_3', 'stripe_fee', -75, 0, null),
    bt('txn_4', 'adjustment', -2000, 1500, { id: 'dp_1', object: 'dispute', payment_intent: 'pi_1' }, { reporting_category: 'dispute' }),
  ],
  payout: [{ id: 'po_1', amount: 8500, currency: 'eur', status: 'paid', automatic: true, arrival_date: sec(-2), created: sec(-4), reconciliation_status: 'completed' }],
  dispute: [{ id: 'dp_1', amount: 2000, currency: 'eur', status: 'needs_response', reason: 'fraudulent', created: sec(-5), payment_intent: 'pi_1', evidence_details: { due_by: sec(5) } }],
};
let conti = [];
let transazioni = {};
const json = (status, b) => new Response(JSON.stringify(b), { status });
async function finto(url, opt = {}) {
  const u = new URL(url);
  if (u.hostname === 'api.stripe.com') {
    s.metodi.add(opt.method || 'GET');
    if (opt.headers.Authorization !== 'Bearer rk_live_buona') return json(401, { error: { message: 'no' } });
    assert.ok(opt.headers['Stripe-Version']);
    let l = { '/v1/balance_transactions': s.bt, '/v1/payouts': s.payout, '/v1/disputes': s.dispute }[u.pathname];
    const dopo = u.searchParams.get('starting_after');
    if (dopo) l = l.slice(l.findIndex((x) => x.id === dopo) + 1);
    return json(200, { data: l.slice(0, 2), has_more: l.length > 2 });
  }
  if (u.pathname.endsWith('/accounts')) return json(200, { data: conti, page: {} });
  if (u.pathname.endsWith('/transactions')) return json(200, { data: transazioni[u.searchParams.get('filter[account_id__eq]')] || [], page: {} });
  throw new Error(url);
}
const tx = (id, importo, chi, causale, extra = {}) => ({ id, account_id: 'c1', amount: { amount: String(importo), currency: 'EUR' }, booking_date_time: `${giorno(-1)}T10:00:00Z`, counterpart_name: chi, description: causale, status: 'BOOKED', type: 'TRANSFER', ...extra });

let fattura;
test.before(() => {
  impostaAzienda();
  const c = clienti.crea({ tipo: 'azienda', ragione_sociale: 'Stripe Marmi Srl', partita_iva: pivaValida('1111111111'), indirizzo: 'Via Po 1', cap: '10100', comune: 'Torino', provincia: 'TO' }).cliente;
  fattura = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: c.id, righe: [{ descrizione: 'x', prezzo: 85, aliquota_perc: 0, natura: 'N4' }] }).id);
  db.insert('pagamenti_online', { nyxa_id: 'p1', importo: 133, stato: 'paid', riferimento: 'NYXA-1', cliente_id: c.id });
});

test('solo chiavi limitate, cifrate', async () => {
  assert.throws(() => stripe.salvaConfig({ chiave: 'sk_live_tutto' }), /sola lettura/);
  const c = stripe.salvaConfig({ chiave: 'rk_live_buona', attivo: true });
  assert.ok(c.chiave_impostata && !c.chiave && !JSON.stringify(db.getSetting('stripe')).includes('rk_live_buona'));
  assert.ok((await stripe.prova(finto)).ok);
});

test('accredito: composizione, collegamenti e contestazione', async () => {
  const e = await stripe.sincronizza(finto);
  assert.deepStrictEqual([e.movimenti, e.accrediti, e.contestazioni], [4, 1, 1]);
  const a = db.get('SELECT * FROM stripe_accrediti');
  assert.deepStrictEqual([a.incassato, a.commissioni, a.rimborsi, a.contestazioni, a.altro], [133, 18, 10, 20, 0]);
  assert.strictEqual(a.incassato - a.commissioni - a.rimborsi - a.contestazioni, a.importo);
  assert.strictEqual(db.get("SELECT COUNT(*) AS n FROM stripe_movimenti WHERE pagamento_id IS NOT NULL").n, 3, 'incasso, rimborso e contestazione legati al pagamento di Nyxa');
  const e2 = await stripe.sincronizza(finto);
  assert.deepStrictEqual([e2.movimenti, e2.accrediti, e2.contestazioni], [0, 0, 0]);
  const r = stripe.riepilogo({ dal: giorno(-30) });
  assert.deepStrictEqual([r.kpi.incassato, r.kpi.commissioni, r.kpi.rimborsi, r.kpi.contestazioni_aperte], [133, 18, 10, 1]);
  assert.deepStrictEqual([...s.metodi], ['GET'], 'da Stripe si legge soltanto');
});

test('conti di Sibill: il bonifico di Stripe non chiude una fattura dello stesso importo', async () => {
  sibill.salvaConfig({ ambiente: 'sandbox', token: 't', attivo: true, azienda_id: 'az' });
  conti = [{ id: 'c1', nickname: 'Intesa', current_balance: { amount: '10' }, currency: 'EUR' }, { id: 'c2', nickname: 'Revolut Business', currency: 'EUR' }];
  assert.deepStrictEqual((await sibill.conti(finto)).map((c) => [c.nome, c.revolut]), [['Intesa', false], ['Revolut Business', true]]);
  await assert.rejects(banca.sincronizza(finto), /Nessun conto collegato/);
  sibill.salvaConfig({ leggi_conti: true, conti: [{ id: 'c1', nome: 'Intesa' }] });
  transazioni = { c1: [tx('b1', 85, 'STRIPE PAYMENTS EUROPE', 'STRIPE X1'), tx('b2', 500, 'Io', 'giro', { type: 'INTERNAL_TRANSFER' }), tx('b3', 85, 'STRIPE', 'altro accredito')] };
  const e = await banca.sincronizza(finto);
  assert.deepStrictEqual([e.nuovi, e.stripe, e.abbinati], [3, 1, 0]);
  const m = db.get("SELECT * FROM movimenti_banca WHERE stripe_accredito_id IS NOT NULL");
  assert.strictEqual(m.stato, 'abbinato');
  assert.strictEqual(db.get("SELECT stato FROM movimenti_banca WHERE esterno_id = 'b2'").stato, 'ignorato');
  assert.strictEqual(db.get("SELECT COUNT(*) AS n FROM movimenti_banca WHERE stato = 'da_abbinare'").n, 1, 'l\'altro aspetta il suo accredito');
  assert.strictEqual(db.get('SELECT pagato_il FROM scadenze WHERE documento_id = ?', fattura.id).pagato_il, null);
  assert.strictEqual(stripe.riepilogo().accrediti[0].movimento_id, m.id);
  assert.strictEqual(banca.annulla(m.id).stato, 'ignorato');
});

test('segno incerto: si abbina a mano finché non si vede un\'uscita', async () => {
  const c = clienti.crea({ tipo: 'azienda', ragione_sociale: 'Omega Srl', partita_iva: pivaValida('2222222222'), indirizzo: 'Via Po 1', cap: '10100', comune: 'Torino', provincia: 'TO' }).cliente;
  const f = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: c.id, righe: [{ descrizione: 'x', prezzo: 100, aliquota_perc: 22 }] }).id);
  transazioni.c1.push(tx('b4', 122, 'Omega Srl', `Fattura ${f.numero}`), tx('b5', 9, 'Banca', 'canone', { type: 'FEES' }));
  await banca.sincronizza(finto);
  assert.strictEqual(db.get("SELECT stato FROM movimenti_banca WHERE esterno_id = 'b4'").stato, 'da_confermare');
  assert.strictEqual(db.get("SELECT 1 FROM movimenti_banca WHERE esterno_id = 'b5'"), undefined);
  transazioni.c1.push(tx('b6', -30, 'Fornitore', 'pagamento'));
  assert.strictEqual((await banca.sincronizza(finto)).abbinati, 1);
  assert.ok(db.get('SELECT pagato_il FROM scadenze WHERE documento_id = ?', f.id).pagato_il);
});

test('due fonti: se Revolut non risponde, Sibill va avanti', async () => {
  require('../server/lib/revolut').salvaConfig({ attivo: true, chiave: 'x' });
  const f = (u, o) => (String(u).includes('revolut') ? Promise.reject(new Error('giù')) : finto(u, o));
  const e = await banca.sincronizza(f);
  assert.strictEqual(e.errori.length, 1);
  assert.match(e.errori[0], /^Revolut:/);
});
