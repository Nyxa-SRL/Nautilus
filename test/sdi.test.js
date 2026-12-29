// Fatture allo SdI tramite un Sibill finto: emissione automatica da Nyxa, invio una volta sola anche quando la risposta
// si perde, esiti, scarti da correggere, fatture dei fornitori, passaggio dal vecchio database.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { db, dir, impostaAzienda, AZIENDA, pivaValida } = require('./helper');
const sibill = require('../server/lib/sibill');
const sdi = require('../server/lib/sdi');
const documenti = require('../server/lib/documenti');
const clienti = require('../server/lib/clienti');
const fatturapa = require('../server/lib/fatturapa');

const TOKEN = 'sib_prova';
const su = { anagrafiche: [], perdi: false, flows: {}, docs: [], richieste: [], post: 0, dopoPost: null, n: 0, xml: {}, rispondi: null };
const json = (status, body, headers) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const campo = (xml, t) => (new RegExp(`<${t}>([^<]*)</${t}>`).exec(xml) || [])[1];

async function finto(url, opt = {}) {
  const u = new URL(url);
  const metodo = opt.method || 'GET';
  su.richieste.push({ metodo, url: u, headers: opt.headers || {}, corpo: opt.body });
  if (u.hostname === 'file.esempio.it') return new Response(su.xml[u.pathname.slice(1)]);
  assert.strictEqual(u.origin, 'https://integration.dev.sibill.com');
  assert.ok(opt.headers['User-Agent'], 'User-Agent obbligatorio');
  if (opt.headers.Authorization !== `Bearer ${TOKEN}`) return json(401, { errors: [{ code: 'unauthorized' }] });
  const p = u.pathname.replace('/api/v1', '');
  if (su.rispondi) { const r = su.rispondi(metodo, p, u); if (r) return r; }
  if (p === '/companies') return json(200, { data: [{ id: 'altra', name: 'Altra', vat_number: '999' }, { id: 'az', name: 'Acqua Viva', vat_number: AZIENDA.partita_iva }], page: { cursor: null } });
  if (p === '/companies/az/documents/invoice' && metodo === 'POST') {
    su.post++;
    assert.strictEqual(u.searchParams.get('issue'), 'true');
    assert.strictEqual(opt.headers['Content-Type'], 'application/xml');
    const d = { id: `d${++su.n}`, number: campo(opt.body, 'Numero'), type: campo(opt.body, 'TipoDocumento') === 'TD04' ? 'CREDIT_NOTE' : 'INVOICE', direction: 'ISSUED', status: 'CREATED', creation_date: campo(opt.body, 'Data'), file_name: null, gross_amount: { amount: campo(opt.body, 'ImportoTotaleDocumento'), currency: 'EUR' }, corpo: opt.body };
    if (su.dopoPost) return su.dopoPost(d);
    su.docs.push(d);
    return json(200, { data: [d] });
  }
  let m;
  if ((m = /^\/companies\/az\/documents\/([^/]+)\/invoice$/.exec(p))) return json(200, { data: { xml_url: `https://file.esempio.it/${m[1]}` } });
  if ((m = /^\/companies\/az\/documents\/([^/]+)\/flows(?:\/(.+))?$/.exec(p))) {
    const f = (su.flows[m[1]] ||= [{ id: `f-${m[1]}`, payment_status: 'TO_PAY' }]);
    if (metodo === 'PATCH') { Object.assign(f.find((x) => x.id === m[2]), JSON.parse(opt.body)); return json(200, { data: f[0] }); }
    return json(200, { data: f, page: { cursor: null } });
  }
  if ((m = /^\/companies\/az\/documents\/([^/]+)$/.exec(p))) {
    const i = su.docs.findIndex((d) => d.id === m[1]);
    if (i < 0) return json(404, { errors: [{ code: 'not_found' }] });
    if (metodo === 'DELETE') { assert.ok(['DRAFT', 'DISCARDED', 'REFUSED'].includes(su.docs[i].status)); su.docs.splice(i, 1); return json(204, null); }
    return json(200, { data: su.docs[i] });
  }
  if (p === '/companies/az/counterparts') {
    if (metodo === 'POST') { const a = { id: `cp${su.anagrafiche.length + 1}`, ...JSON.parse(opt.body) }; su.anagrafiche.push(a); return su.perdi ? json(503, {}) : json(200, { data: a }); }
    const [k, v] = [...u.searchParams].find(([x]) => x.startsWith('filter['));
    return json(200, { data: su.anagrafiche.filter((a) => a[/\[(\w+)__eq\]/.exec(k)[1]] === v), page: { cursor: null } });
  }
  if (p === '/companies/az/documents') {
    const f = (k) => u.searchParams.get(`filter[${k}]`);
    const tutti = su.docs.filter((d) => d.direction === f('direction__eq') && (!f('number__eq') || d.number === f('number__eq')) && d.creation_date >= f('creation_date__gte'));
    const da = Number(u.searchParams.get('cursor') || 0); // una riga per pagina: prova anche il cursore
    return json(200, { data: tutti.slice(da, da + 1), page: { cursor: da + 1 < tutti.length ? String(da + 1) : null } });
  }
  throw new Error(`richiesta inattesa: ${metodo} ${p}`);
}

const domani = () => new Date(Date.now() + 864e5).toISOString();
let nCli = 0;
const cliente = (extra = {}) => clienti.crea({ tipo: 'azienda', ragione_sociale: `Cliente ${++nCli} Srl`, partita_iva: pivaValida(String(2000000000 + nCli)), indirizzo: 'Via Po 1', cap: '10100', comune: 'Torino', provincia: 'TO', codice_destinatario: 'ABCDEF1', ...extra }).cliente;
let nInv = 0;
const daNyxa = (cli, prezzo = 100, extra = {}) => { const invoiceId = `inv${++nInv}`; return { ...documenti.crea({ tipo: 'fattura', cliente_id: cli.id, righe: [{ descrizione: 'Canone', prezzo, aliquota_perc: 22 }], nyxa_ref: { companyId: 'x', invoiceId }, nyxa_emessa_il: domani(), ...extra }), invoiceId }; };
const vecchio = (id) => db.update('documenti', id, { sdi_invio_iniziato_il: new Date(Date.now() - 3600e3).toISOString() });

test.before(() => { impostaAzienda(); });

test('Sibill spento: niente si emette e niente parte', async () => {
  const d = daNyxa(cliente());
  assert.deepStrictEqual(sdi.emettiDaNyxa(), { emesse: 0, ferme: 0, errori: [] });
  assert.strictEqual(documenti.carica(d.id).stato, 'bozza');
  await assert.rejects(sdi.giro(finto), /spento/);
  assert.throws(() => sibill.salvaConfig({ attivo: true }), /token/);
  documenti.elimina(d.id);
});

test('accensione: le fatture di prima non partono da sole', async () => {
  const prima = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: cliente().id, righe: [{ descrizione: 'Vecchia', prezzo: 10 }] }).id);
  const c = sibill.salvaConfig({ ambiente: 'sandbox', token: TOKEN, attivo: true });
  assert.ok(c.token_impostato && !c.token && c.automatico_dal);
  assert.ok(!JSON.stringify(db.getSetting('sibill')).includes(TOKEN), 'token cifrato');
  assert.deepStrictEqual(await sibill.prova(finto), { ok: true, azienda: 'Acqua Viva', piva: AZIENDA.partita_iva });
  db.update('documenti', prima.id, { emesso_il: '2020-01-01T00:00:00.000Z' });
  await sdi.giro(finto);
  assert.strictEqual(su.post, 0);
  assert.ok(sdi.daSistemare().a_mano.some((x) => x.id === prima.id), 'si segnala da inviare a mano');
  assert.strictEqual((await sdi.invia(prima.id, {}, finto)).stato_sdi, 'inviato');
  assert.strictEqual(su.post, 1);
});

test('da Nyxa allo SdI: complete partono, le altre si fermano con il motivo', async () => {
  const ok = daNyxa(cliente());
  const senzaDati = daNyxa(cliente({ indirizzo: '', partita_iva: '' }));
  const senzaIva = daNyxa(cliente());
  db.insert('pagamenti_online', { nyxa_id: 'p1', soggetto: 'company', tipo: 'invoice', importo: 100, stato: 'paid', pagato_il: '2026-12-20', nyxa_fattura_id: senzaIva.invoiceId });
  const rimborsata = daNyxa(cliente());
  db.insert('pagamenti_online', { nyxa_id: 'p2', soggetto: 'company', tipo: 'invoice', importo: 122, stato: 'refunded', nyxa_fattura_id: rimborsata.invoiceId });
  const fermata = daNyxa(cliente()); sdi.ferma(fermata.id);
  const passata = daNyxa(cliente(), 100, { nyxa_emessa_il: '2026-01-10T00:00:00.000Z' });
  const e = await sdi.giro(finto);
  assert.deepStrictEqual([e.emesse, e.ferme, e.inviate, e.errori], [1, 3, 1, []]);
  const d = documenti.carica(ok.id);
  assert.deepStrictEqual([d.stato, d.stato_sdi, !!d.sibill_id, d.sdi_invio_iniziato_il], ['emesso', 'inviato', true, null]);
  assert.match(documenti.carica(senzaDati.id).automatico_motivo, /Al cliente mancano/);
  assert.match(documenti.carica(senzaIva.id).automatico_motivo, /100,00 €, ma la fattura è di 122,00 €: Nyxa ha incassato l'importo senza IVA/);
  assert.match(documenti.carica(rimborsata.id).automatico_motivo, /rimborsato/);
  for (const x of [senzaDati, senzaIva, rimborsata, fermata, passata]) assert.strictEqual(documenti.carica(x.id).stato, 'bozza');
  const post = su.post;
  await sdi.giro(finto);
  assert.strictEqual(su.post, post, 'il giro dopo non rimanda niente');
  // Emessa lo stesso a mano: risulta incassato solo quello che è stato pagato, i 22 € di IVA restano aperti.
  documenti.emetti(senzaIva.id); require('../server/lib/nyxa').dopoEmissione(senzaIva.id);
  assert.deepStrictEqual(db.all('SELECT importo, pagato_il IS NOT NULL AS pagata FROM scadenze WHERE documento_id = ? ORDER BY importo', senzaIva.id).map((x) => [x.importo, x.pagata]), [[22, 0], [100, 1]]);
  await sdi.giro(finto);
});

test('carta non pagata: aspetta; pagata: parte da sola e su Sibill risulta incassata', async () => {
  const d = daNyxa(cliente());
  db.update('documenti', d.id, { nyxa_metodo: 'card', modalita_pagamento: 'MP08' });
  await sdi.giro(finto);
  assert.deepStrictEqual([documenti.carica(d.id).stato, documenti.carica(d.id).automatico_motivo], ['bozza', 'In attesa del pagamento con carta su Nyxa']);
  db.insert('pagamenti_online', { nyxa_id: 'p3', soggetto: 'company', tipo: 'invoice', importo: 122, stato: 'paid', pagato_il: '2026-12-21', nyxa_fattura_id: d.invoiceId });
  await sdi.giro(finto);
  const x = documenti.carica(d.id);
  assert.deepStrictEqual([x.stato, x.stato_sdi, x.sibill_pagata, x.scadenze.every((s) => s.pagato_il)], ['emesso', 'inviato', 1, true]);
  assert.deepStrictEqual(su.flows[x.sibill_id].map((f) => [f.payment_status, f.payment_date, f.payment_method]), [['PAID', '2026-12-21', 'CARD']]);
  const n = su.richieste.filter((r) => r.metodo === 'PATCH').length;
  await sdi.giro(finto);
  assert.strictEqual(su.richieste.filter((r) => r.metodo === 'PATCH').length, n, 'una volta sola');
});

test('privati: fattura a ogni pagamento, tranne quelli di prima e le bozze eliminate a mano', async () => {
  const privato = (extra = {}) => { const id = db.insert('clienti', { codice: `P${++nCli}`, tipo: 'privato', nome: 'Mario', cognome: 'Rossi', codice_fiscale: 'RSSMRA85T10A562S', indirizzo: 'Via Po 3', cap: '10100', comune: 'Torino', provincia: 'TO', ...extra }); return id; };
  const paga = (cliente_id, importo, extra = {}) => db.insert('pagamenti_online', { nyxa_id: `pp${++nInv}`, cliente_id, soggetto: 'private', tipo: 'subscription', descrizione: 'Abbonamento', importo, stato: 'paid', pagato_il: domani(), fattura_richiesta: 1, ...extra });
  const doc = (p) => { const i = db.get('SELECT documento_id AS d FROM pagamenti_online WHERE id = ?', p).d; return i && documenti.carica(i); };
  const si = paga(privato(), 4.5), centesimo = paga(privato(), 4.51), senzaIndirizzo = paga(privato({ indirizzo: '' }), 6.5), no = paga(privato(), 4.5, { fattura_richiesta: 0 }), prima = paga(privato(), 4.5, { pagato_il: '2026-01-01' });
  await sdi.giro(finto);
  for (const p of [si, centesimo]) { const d = doc(p); assert.deepStrictEqual([d.stato, d.stato_sdi, d.scadenze.every((s) => s.pagato_il)], ['emesso', 'inviato', true]); }
  assert.strictEqual(doc(si).totale, 4.5);
  assert.match(doc(senzaIndirizzo).automatico_motivo, /indirizzo/);
  assert.ok(sdi.daSistemare().ferme.some((x) => x.id === doc(senzaIndirizzo).id));
  assert.ok(!doc(no) && !doc(prima));
  documenti.elimina(doc(senzaIndirizzo).id);
  await sdi.giro(finto);
  assert.ok(!doc(senzaIndirizzo), 'eliminata a mano: non si rifà');
  // L'indirizzo arriva dopo: la bozza ferma riparte da sola
  const k = privato({ indirizzo: '', cap: '', comune: '', provincia: '' }), dopo = paga(k, 4.5);
  await sdi.giro(finto);
  assert.strictEqual(doc(dopo).stato, 'bozza');
  db.update('clienti', k, { indirizzo: 'Via Po 9', cap: '10100', comune: 'Torino', provincia: 'TO' });
  await sdi.giro(finto);
  assert.strictEqual(doc(dopo).stato_sdi, 'inviato');
  // Rimborsi: nota di credito della parte rimborsata, una volta; un rimborso in più aggiunge la differenza
  const note = (p) => db.all("SELECT totale, stato, stato_sdi FROM documenti WHERE tipo = 'nota_credito' AND documento_origine_id = ? ORDER BY id", doc(p).id).map((n) => [n.totale, n.stato, n.stato_sdi]);
  db.update('pagamenti_online', si, { rimborsato: 3.15 });
  await sdi.giro(finto); await sdi.giro(finto);
  assert.deepStrictEqual(note(si), [[3.15, 'emesso', 'inviato']]);
  db.update('pagamenti_online', si, { rimborsato: 4.5 });
  await sdi.giro(finto); await sdi.giro(finto);
  assert.deepStrictEqual(note(si).map((n) => n[0]), [3.15, 1.35]);
  const subito = paga(privato(), 4.5, { rimborsato: 4.5 });
  await sdi.giro(finto);
  assert.ok(!doc(subito), 'rimborsato per intero prima della fattura: niente da emettere');
  // L'aliquota è quella calcolata da Stripe; l'IVA di un altro paese non parte da sola
  const ridotta = paga(privato(), 10.4, { iva_aliquota: 4, iva_paese: 'IT' }), estero = paga(privato(), 11.9, { iva_aliquota: 19, iva_paese: 'DE' });
  await sdi.giro(finto);
  assert.deepStrictEqual([doc(ridotta).imponibile, doc(ridotta).totale, doc(ridotta).stato_sdi], [10, 10.4, 'inviato']);
  assert.deepStrictEqual([doc(estero).stato, doc(estero).righe[0].aliquota_perc], ['bozza', 19]);
  assert.match(doc(estero).automatico_motivo, /OSS/);
});

test('risposta persa: la fattura arrivata non si rimanda', async () => {
  const d = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: cliente().id, righe: [{ descrizione: 'A', prezzo: 50 }] }).id);
  su.dopoPost = (x) => { su.docs.push(x); throw Object.assign(new Error('x'), { name: 'TimeoutError' }); };
  await sdi.giro(finto);
  su.dopoPost = null;
  let x = documenti.carica(d.id);
  assert.ok(x.stato_sdi === 'da_inviare' && x.sdi_invio_iniziato_il && /non raggiungibile/.test(x.sdi_errore));
  const post = su.post;
  await sdi.giro(finto);
  x = documenti.carica(d.id);
  assert.deepStrictEqual([su.post, x.stato_sdi, x.sdi_errore, x.sdi_invio_iniziato_il], [post, 'inviato', '', null]);
});

test('richiesta persa: si aspetta, poi si rimanda una volta', async () => {
  const d = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: cliente().id, righe: [{ descrizione: 'B', prezzo: 60 }] }).id);
  su.dopoPost = () => json(500, {});
  await sdi.giro(finto);
  su.dopoPost = null;
  const post = su.post;
  await sdi.giro(finto);
  assert.strictEqual(su.post, post, 'troppo presto per rimandare');
  vecchio(d.id);
  await Promise.all([sdi.giro(finto), sdi.giro(finto), sdi.invia(d.id, {}, finto).catch(() => {})]);
  assert.strictEqual(su.post, post + 1, 'due giri e un clic insieme: un invio solo');
  assert.strictEqual(documenti.carica(d.id).stato_sdi, 'inviato');
});

test('rimasta in bozza su Sibill: non si raddoppia', async () => {
  const d = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: cliente().id, righe: [{ descrizione: 'C', prezzo: 70 }] }).id);
  su.dopoPost = (x) => { x.status = 'DRAFT'; su.docs.push(x); return json(200, { data: [x] }); };
  await sdi.giro(finto);
  su.dopoPost = null;
  const post = su.post;
  await sdi.giro(finto);
  assert.strictEqual(su.post, post);
  assert.strictEqual(documenti.carica(d.id).stato_sdi, 'da_inviare');
  su.docs.find((x) => x.id === documenti.carica(d.id).sibill_id).status = 'SENT';
  await sdi.giro(finto);
  assert.strictEqual(documenti.carica(d.id).stato_sdi, 'inviato');
  assert.strictEqual(su.post, post);
});

test('numero già usato su Sibill: ci si ferma', async () => {
  const d = documenti.emetti(documenti.crea({ tipo: 'nota_credito', cliente_id: cliente().id, righe: [{ descrizione: 'Storno', prezzo: 5 }] }).id);
  su.docs.push({ id: 'estranea', number: d.numero_completo, type: 'CREDIT_NOTE', direction: 'ISSUED', status: 'DELIVERED', creation_date: d.data, gross_amount: { amount: '999' } });
  const post = su.post;
  await sdi.giro(finto);
  assert.strictEqual(su.post, post);
  assert.match(documenti.carica(d.id).sdi_errore, /c'è già una nota di credito/);
  su.docs = su.docs.filter((x) => x.id !== 'estranea');
  await sdi.giro(finto);
  assert.strictEqual(documenti.carica(d.id).stato_sdi, 'inviato');
});

test('esiti; scartata: si corregge il cliente e riparte con lo stesso numero', async () => {
  const cli = cliente();
  const d = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: cli.id, righe: [{ descrizione: 'D', prezzo: 80 }] }).id);
  await sdi.giro(finto);
  let s = su.docs.find((x) => x.id === documenti.carica(d.id).sibill_id);
  Object.assign(s, { status: 'DISCARDED', delivery_status: '00311 CodiceDestinatario non valido', file_name: 'IT1_00001.xml' });
  await sdi.giro(finto);
  let x = documenti.carica(d.id);
  assert.deepStrictEqual([x.stato_sdi, x.sdi_messaggio, x.sdi_nome_file], ['scartato', '00311 CodiceDestinatario non valido', 'IT1_00001.xml']);
  const post = su.post;
  await sdi.giro(finto);
  assert.strictEqual(su.post, post, 'una scartata non riparte da sola');
  clienti.modifica(cli.id, { ...cli, codice_destinatario: 'ZZZZZZ9' });
  x = await sdi.invia(d.id, { aggiornaDati: true }, finto);
  assert.strictEqual(x.stato_sdi, 'inviato');
  assert.ok(!su.docs.includes(s), 'la vecchia è stata tolta');
  s = su.docs.find((y) => y.id === x.sibill_id);
  assert.strictEqual(s.number, d.numero_completo);
  assert.match(s.corpo, /ZZZZZZ9/);
  s.status = 'DELIVERED';
  await sdi.giro(finto);
  assert.strictEqual(documenti.carica(d.id).stato_sdi, 'consegnato');
  await assert.rejects(sdi.invia(d.id, {}, finto), /già stata inviata/);
});

test('fatture dei fornitori: una volta sola, e il token non esce da Sibill', async () => {
  const fornitore = { partita_iva: pivaValida('7777777777'), ragione_sociale: 'Fornitore SpA', indirizzo: 'Via Lago 9', cap: '22100', comune: 'Como', provincia: 'CO' };
  const oggi = new Date().toISOString().slice(0, 10);
  const { xml } = fatturapa.genera({ tipo: 'fattura', data: oggi, numero: 7, sezionale: '', bollo: 0, cliente: { tipo: 'azienda', ...AZIENDA }, righe: [{ descrizione: 'Merce', quantita: 1, prezzo: 100, aliquota_perc: 22 }], modalita_pagamento: 'MP05' }, fornitore, { progressivo: 7, rate: [{ data: oggi, importo: 122 }] });
  su.xml.r1 = xml;
  su.docs.push({ id: 'r1', number: '7', type: 'INVOICE', direction: 'RECEIVED', is_e_invoice: true, creation_date: oggi, file_name: 'IT7_00007.xml' },
    { id: 'r2', number: '8', type: 'SELF_INVOICE', direction: 'RECEIVED', is_e_invoice: true, creation_date: oggi });
  const e = await sdi.giro(finto);
  assert.deepStrictEqual([e.importate, e.errori], [1, []]);
  const f = db.get("SELECT * FROM fatture_ricevute WHERE sibill_id = 'r1'");
  assert.deepStrictEqual([f.fornitore, f.totale, f.origine], ['Fornitore SpA', 122, 'sibill']);
  assert.strictEqual((await sdi.giro(finto)).importate, 0);
  const file = su.richieste.filter((r) => r.url.hostname === 'file.esempio.it');
  assert.strictEqual(file.length, 1);
  assert.ok(!JSON.stringify(file[0].headers).includes(TOKEN));
});

test('chi paga online senza fattura: anagrafica su Sibill, una volta sola', async () => {
  su.anagrafiche = [{ id: 'gia', tax_number: 'VRDLGU80A01F205T' }];
  const privato = (extra) => clienti.crea({ tipo: 'privato', nome: 'Ada', cognome: 'Neri', ignora_doppioni: true, ...extra }).cliente;
  const paga = (c, extra = {}) => db.insert('pagamenti_online', { nyxa_id: `an${++nInv}`, cliente_id: c.id, soggetto: 'private', importo: 4.5, stato: 'paid', pagato_il: domani(), ...extra });
  const id = (c) => db.get('SELECT sibill_id AS s, sibill_errore AS e FROM clienti WHERE id = ?', c.id);
  const con = privato({ codice_fiscale: 'RSSMRA85T10A562S', indirizzo: 'Via Po 1', cap: '10100', comune: 'Torino', provincia: 'TO' }), presente = privato({ codice_fiscale: 'VRDLGU80A01F205T' }), senza = privato({}), vecchia = privato({}), chiede = privato({}), rimborsato = privato({});
  paga(con); paga(con); paga(presente); paga(senza); paga(vecchia, { pagato_il: '2020-01-01' }); paga(chiede, { fattura_richiesta: 1 }); paga(rimborsato, { stato: 'refunded' });
  su.perdi = true; // la prima risposta si perde: l'anagrafica c'è, ma Nautilus non lo sa
  assert.strictEqual((await sdi.anagrafiche(finto)).errori.length, 1);
  su.perdi = false;
  assert.deepStrictEqual((await sdi.anagrafiche(finto)).errori, []);
  await sdi.anagrafiche(finto);
  assert.deepStrictEqual([id(con).s, id(presente).s, id(senza).s], ['cp2', 'gia', 'cp3']);
  for (const c of [vecchia, chiede, rimborsato]) assert.strictEqual(id(c).s, null);
  const a = su.anagrafiche.find((x) => x.id === 'cp2');
  assert.deepStrictEqual([a.company_name, a.identity_type, a.country, a.tax_number, a.city], ['Ada Neri', 'PERSON', 'IT', 'RSSMRA85T10A562S', 'Torino']);
  // Rifiutata: non si insiste finché la scheda non cambia
  const no = privato({}); paga(no);
  let volte = 0;
  su.rispondi = (m, p) => (m === 'POST' && /counterparts/.test(p) ? (volte++, json(422, { errors: [{ detail: 'country' }] })) : null);
  await sdi.anagrafiche(finto); await sdi.anagrafiche(finto);
  assert.strictEqual(volte, 1); assert.match(id(no).e, /country/);
  db.update('clienti', no.id, { aggiornato_il: domani() });
  su.rispondi = null;
  await sdi.anagrafiche(finto);
  assert.ok(id(no).s && !id(no).e);
});

test('pagamenti di prima dell\'accensione: si recuperano, ma mai se una fattura c\'è già', async () => {
  const privato = () => db.insert('clienti', { codice: `R${++nCli}`, tipo: 'privato', nome: 'Vera', cognome: `Neri${nCli}`, email: 'vera@test.it', codice_fiscale: 'RSSMRA85T10A562S', indirizzo: 'Via Po 3', cap: '10100', comune: 'Torino', provincia: 'TO' });
  const giorni = (n) => new Date(Date.now() - n * 864e5).toISOString();
  const paga = (importo, n, cli = privato()) => db.insert('pagamenti_online', { nyxa_id: `rr${++nInv}`, cliente_id: cli, soggetto: 'private', tipo: 'subscription', descrizione: 'Abbonamento', importo, stato: 'paid', pagato_il: giorni(n), fattura_richiesta: 1 });
  const leggi = (p) => db.get('SELECT * FROM pagamenti_online WHERE id = ?', p);
  const conf = db.getSetting('sibill');
  try {
    sibill.salvaConfig({ attivo: false }); sibill.salvaConfig({ attivo: true });
    const recente = paga(6.5, 6), vecchio = paga(6.5, 20), altrove = paga(7.77, 5);
    su.docs.push({ id: 'fuori', number: '900', type: 'INVOICE', direction: 'ISSUED', status: 'DELIVERED', creation_date: giorni(4).slice(0, 10), gross_amount: { amount: '7.77' } });
    const k = privato(), qui = paga(8.88, 5, k);
    documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: k, righe: [{ descrizione: 'A mano', prezzo: 7.28, aliquota_perc: 22 }] }).id);
    await sdi.giro(finto); await sdi.giro(finto);
    const d = documenti.carica(leggi(recente).documento_id);
    assert.deepStrictEqual([d.stato, d.stato_sdi, d.imponibile, d.iva, d.totale], ['emesso', 'inviato', 5.33, 1.17, 6.5]);
    assert.match(d.causale, /pagamento del \d\d\/\d\d\/\d{4}/);
    assert.strictEqual(leggi(vecchio).documento_id, null, 'oltre i 12 giorni decide una persona');
    assert.ok(!leggi(altrove).documento_id && /Su Sibill.*n\. 900/.test(leggi(altrove).fattura_motivo));
    assert.ok(!leggi(qui).documento_id && /In Nautilus/.test(leggi(qui).fattura_motivo));
    assert.deepStrictEqual(sdi.daSistemare().pagamenti.map((p) => p.id).sort(), [altrove, qui].sort());
    sibill.salvaConfig({ automatico_dal: '2099-01-01' });
    assert.strictEqual(db.getSetting('sibill').recupera_dal, null, 'una data scelta a mano vale così com\'è');
    db.run("UPDATE pagamenti_online SET fattura_richiesta = 0, fattura_motivo = '' WHERE id IN (?, ?)", [altrove, qui]);
  } finally { db.setSetting('sibill', conf); su.docs = su.docs.filter((x) => x.id !== 'fuori'); }
});

test('scartata: corretti i dati del cliente riparte da sola, una volta per correzione', async () => {
  const cli = cliente();
  const d = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: cli.id, righe: [{ descrizione: 'D', prezzo: 33 }] }).id);
  await sdi.giro(finto);
  const scarta = () => { su.docs.find((x) => x.id === documenti.carica(d.id).sibill_id).status = 'DISCARDED'; };
  scarta(); await sdi.giro(finto);
  let post = su.post;
  clienti.modifica(cli.id, { ...cli, email: 'nuova@test.it' });
  await sdi.giro(finto);
  assert.strictEqual(su.post, post, 'l\'email non è un dato della fattura');
  clienti.modifica(cli.id, { ...cli, codice_destinatario: 'YYYYYY8' });
  await sdi.giro(finto);
  assert.deepStrictEqual([su.post, documenti.carica(d.id).stato_sdi], [post + 1, 'inviato']);
  scarta(); post = su.post;
  await sdi.giro(finto); await sdi.giro(finto);
  assert.strictEqual(su.post, post, 'scartata di nuovo con gli stessi dati: si ferma');
  // Il riepilogo per email: una volta al giorno, non si ripete uguale prima di una settimana.
  const avvisi = require('../server/lib/avvisi'), email = require('../server/lib/email'), vera = email.invia, mandate = [];
  email.invia = async (m) => { mandate.push(m); };
  const g = (n) => new Date(Date.UTC(2099, 0, 1 + n, 12));
  try {
    assert.strictEqual(await avvisi.giro(g(0)), false, 'senza posta non parte');
    db.setSetting('email', { host: 'smtp.test', avvisi_a: 'capo@test.it' });
    assert.deepStrictEqual([await avvisi.giro(g(0)), await avvisi.giro(g(0)), await avvisi.giro(g(1)), await avvisi.giro(g(8))], [true, false, false, true]);
    assert.ok(mandate[0].a === 'capo@test.it' && mandate[0].testo.includes(`Fattura n. ${d.numero_completo}`) && /entro 5 giorni/.test(mandate[0].testo));
    db.insert('pagamenti_online', { nyxa_id: 'fermo', soggetto: 'private', importo: 5, stato: 'paid', pagato_il: '2026-01-01', rimborsato: 5, rimborso_fermo: 5 });
    assert.strictEqual(await avvisi.giro(g(9)), true, 'una cosa nuova si segnala subito');
    assert.match(mandate[2].testo, /Stripe non ha ancora restituito 5,00 €/);
    db.run("DELETE FROM pagamenti_online WHERE nyxa_id = 'fermo'");
  } finally { email.invia = vera; db.setSetting('email', {}); }
});

test('copia per email: anche a chi paga con carta, e la nota di credito', async () => {
  const email = require('../server/lib/email'), nyxa = require('../server/lib/nyxa'), vera = email.invia, mandate = [];
  const conf = db.getSetting('nyxa');
  const d = daNyxa(cliente({ email: 'carta@test.it' }));
  db.update('documenti', d.id, { nyxa_metodo: 'card' });
  db.insert('pagamenti_online', { nyxa_id: 'pc', soggetto: 'company', tipo: 'invoice', importo: 122, stato: 'paid', pagato_il: '2026-12-21', nyxa_fattura_id: d.invoiceId });
  await sdi.giro(finto);
  email.invia = async (m) => { if (m.a === 'carta@test.it') mandate.push(m); };
  try {
    nyxa.salvaConfig({ attivo: true });
    assert.strictEqual(db.getSetting('nyxa').sync_automatico_minuti, 15, 'acceso = si aggiorna da solo');
    await nyxa.mandaFatture(); await nyxa.mandaFatture();
    assert.strictEqual(mandate.length, 1);
    assert.match(mandate[0].testo, /122,00.*già pagato/);
    documenti.emetti(documenti.crea({ tipo: 'nota_credito', cliente_id: d.cliente_id, documento_origine_id: d.id, righe: [{ descrizione: 'Storno', prezzo: 100, aliquota_perc: 22 }] }).id);
    await nyxa.mandaFatture();
    assert.ok(mandate.length === 2 && /^Nota di credito n\./.test(mandate[1].oggetto) && !/IBAN/.test(mandate[1].testo));
  } finally { email.invia = vera; db.setSetting('nyxa', conf); await sdi.giro(finto); }
});

test('troppe richieste: si aspetta e si riprova; token sbagliato: errore chiaro', async () => {
  let volte = 0;
  su.rispondi = (m, p) => (p === '/companies' && volte++ === 0 ? json(429, {}, { 'retry-after': '0' }) : null);
  assert.strictEqual((await sibill.aziende(finto)).length, 2);
  su.rispondi = null;
  sibill.salvaConfig({ token: 'altro' });
  await assert.rejects(sibill.prova(finto), /Token di Sibill non valido/);
});

test('database di prima: niente si perde e le fatture già passate non ripartono', () => {
  const file = path.join(dir, 'vecchio.db');
  const sorgente = fs.readFileSync(path.join(__dirname, '../server/db.js'), 'utf8');
  const migrazioni = new Function(`${sorgente.slice(sorgente.indexOf('const MIGRATIONS'), sorgente.indexOf('const PRINCIPALE'))}; return MIGRATIONS;`)();
  const v = new DatabaseSync(file);
  for (const m of migrazioni.slice(0, 4)) v.exec(m);
  v.exec(`INSERT INTO clienti (id, ragione_sociale, easyfatt_codice) VALUES (1, 'Rossi', 'E9');
    INSERT INTO documenti (tipo, data, stato, numero, anno, stato_sdi, cliente_id, easyfatt_esportato_il) VALUES ('fattura','2026-05-01','emesso',1,2026,'esportato',1,'2026-05-02');
    INSERT INTO impostazioni VALUES ('easyfatt','{}'); PRAGMA user_version = 4;`);
  v.exec(migrazioni[4]);
  assert.strictEqual(v.prepare('SELECT codice_esterno FROM clienti').get().codice_esterno, 'E9');
  const d = v.prepare('SELECT * FROM documenti').get();
  assert.deepStrictEqual([d.esportato_il, d.stato_sdi, d.emesso_il], ['2026-05-02', 'esportato', null]);
  assert.strictEqual(sdi.automatica(d, { attivo: true, automatico_dal: '2000-01-01' }), false);
  assert.strictEqual(v.prepare('SELECT COUNT(*) AS n FROM impostazioni').get().n, 0);
  v.close();
});
