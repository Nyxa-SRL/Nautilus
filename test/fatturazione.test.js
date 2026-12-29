// Ciclo completo: cliente → fattura → emissione → XML FatturaPA (validato con l'XSD ufficiale) →
// ricevute SdI → fatture passive (anche .p7m) → nota di credito.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { db, dir, impostaAzienda, pivaValida } = require('./helper');
const clienti = require('../server/lib/clienti');
const documenti = require('../server/lib/documenti');
const ricezione = require('../server/lib/ricezione');
const fatturaRicevuta = require('../server/lib/fatturaRicevuta');
const fatturapa = require('../server/lib/fatturapa');

const XSD = path.join(__dirname, 'fixtures', 'xsd', 'FatturaPA_v1.2.2.xsd');
const haXmllint = spawnSync('xmllint', ['--version']).status === 0;
function validaXsd(xml, nome) {
  if (!haXmllint) return;
  const f = path.join(dir, nome);
  fs.writeFileSync(f, xml);
  const r = spawnSync('xmllint', ['--noout', '--nonet', '--schema', XSD, f], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, `XML non valido per lo schema FatturaPA:\n${r.stderr}`);
}

impostaAzienda();
let cliente, fattura;

test('cliente azienda con dati fiscali', () => {
  assert.throws(() => clienti.crea({ tipo: 'azienda', ragione_sociale: 'Rossi', partita_iva: '11111111112' }), /Partita IVA non valida/);
  cliente = clienti.crea({ tipo: 'azienda', ragione_sociale: 'Rossi & Figli S.n.c.', partita_iva: pivaValida('0123456789'), codice_destinatario: 'm5uxcr1', indirizzo: 'Via Verdi 3', cap: '10100', comune: 'Torino', provincia: 'to', email: 'amministrazione@rossi.test' }).cliente;
  assert.strictEqual(cliente.codice, 'C00001');
  assert.strictEqual(cliente.codice_destinatario, 'M5UXCR1');
  assert.strictEqual(cliente.provincia, 'TO');
  assert.throws(() => clienti.crea({ tipo: 'azienda', ragione_sociale: 'Rossi e Figli', partita_iva: cliente.partita_iva }), (e) => e.status === 409 && e.doppioni.length === 1);
});

test('fattura: bozza, emissione, numerazione, scadenze', () => {
  const cond = db.get("SELECT id FROM condizioni_pagamento WHERE nome = 'Bonifico 30/60 gg f.m.'");
  const bozza = documenti.crea({ tipo: 'fattura', cliente_id: cliente.id, data: '2026-03-10', condizione_pagamento_id: cond.id, causale: 'Fornitura impianto & assistenza <annuale>',
    righe: [{ codice: 'DEPU-01', descrizione: 'Depuratore acqua «Fonte»', quantita: 1, prezzo: 1200, aliquota_perc: 22 }, { descrizione: 'Filtri', quantita: 4, um: 'pz', prezzo: 25.5, sconto_perc: 10, aliquota_perc: 22 }] });
  assert.strictEqual(bozza.numero, null);
  assert.strictEqual(bozza.imponibile, 1291.8);
  assert.strictEqual(bozza.iva, 284.2);
  fattura = documenti.emetti(bozza.id);
  assert.strictEqual(fattura.numero, 1);
  assert.strictEqual(fattura.anno, 2026);
  assert.strictEqual(fattura.scadenze.length, 2);
  assert.deepStrictEqual(fattura.scadenze.map((s) => s.data), ['2026-04-30', '2026-05-31']);
  assert.strictEqual(fattura.scadenze.reduce((s, x) => s + x.importo, 0).toFixed(2), fattura.totale.toFixed(2));
  assert.throws(() => documenti.emetti(bozza.id), /già emesso/);
  assert.throws(() => documenti.modifica(fattura.id, { righe: [] }) && documenti.elimina(fattura.id), /non si elimina/);
  const seconda = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: cliente.id, data: '2026-03-11', righe: [{ descrizione: 'X', prezzo: 10 }] }).id);
  assert.strictEqual(seconda.numero, 2);
  const anteriore = documenti.crea({ tipo: 'fattura', cliente_id: cliente.id, data: '2026-03-01', righe: [{ descrizione: 'X', prezzo: 10 }] });
  assert.throws(() => documenti.emetti(anteriore.id), /precedente all'ultimo/);
  documenti.elimina(anteriore.id);
  assert.strictEqual(db.get('SELECT stato FROM clienti WHERE id = ?', cliente.id).stato, 'cliente');
});

test('XML FatturaPA valido per lo schema ufficiale e rileggibile', () => {
  const { nomeFile, xml } = documenti.xmlFatturaPA(fattura.id);
  assert.match(nomeFile, /^IT12345678903_0000[0-9A-Z]\.xml$/);
  validaXsd(xml, 'fattura.xml');
  assert.ok(xml.includes('&lt;annuale&gt;') && xml.includes('<CodiceDestinatario>M5UXCR1</CodiceDestinatario>'));
  const [letta] = fatturaRicevuta.interpreta(xml);
  assert.strictEqual(letta.totale, fattura.totale);
  assert.strictEqual(letta.numero, '1');
  assert.strictEqual(letta.scadenze.length, 2);
  // stesso progressivo se rigenerato
  assert.strictEqual(documenti.xmlFatturaPA(fattura.id).nomeFile, nomeFile);
});

test('privato in regime forfettario: bollo virtuale, natura e PEC', () => {
  const p = clienti.crea({ tipo: 'privato', nome: 'Mario', cognome: 'Rossi', codice_fiscale: 'RSSMRA85T10A562S', indirizzo: 'Via Po 1', cap: '00100', comune: 'Roma', provincia: 'RM', pec: 'mario@pec.test' }).cliente;
  const d = documenti.emetti(documenti.crea({ tipo: 'fattura', cliente_id: p.id, data: '2026-03-12', righe: [{ descrizione: 'Consulenza', prezzo: 300, aliquota_perc: 0, natura: 'N2.2', riferimento_normativo: 'Art. 1 L. 190/2014' }] }).id);
  assert.strictEqual(d.bollo, 2);
  assert.strictEqual(d.totale, 302);
  const { xml } = documenti.xmlFatturaPA(d.id);
  validaXsd(xml, 'forfettario.xml');
  assert.ok(xml.includes('<BolloVirtuale>SI</BolloVirtuale>') && xml.includes('<Natura>N2.2</Natura>') && xml.includes('<PECDestinatario>mario@pec.test</PECDestinatario>'));
  assert.ok(xml.includes('<Nome>Mario</Nome>') && xml.includes('<Cognome>Rossi</Cognome>'));
});

test('nota di credito collegata alla fattura', () => {
  const nc = documenti.emetti(documenti.converti(fattura.id, 'nota_credito').id);
  assert.strictEqual(nc.tipo, 'nota_credito');
  assert.strictEqual(nc.numero, 1);
  assert.strictEqual(nc.scadenze.length, 0);
  const { xml } = documenti.xmlFatturaPA(nc.id);
  validaXsd(xml, 'nc.xml');
  assert.ok(xml.includes('<TipoDocumento>TD04</TipoDocumento>') && xml.includes('<DatiFattureCollegate>'));
});

test('preventivo → fattura', () => {
  const prev = documenti.emetti(documenti.crea({ tipo: 'preventivo', cliente_id: cliente.id, data: '2026-03-12', righe: [{ descrizione: 'Impianto', prezzo: 500 }] }).id);
  const f = documenti.converti(prev.id, 'fattura');
  assert.strictEqual(f.stato, 'bozza');
  assert.strictEqual(f.documento_origine_id, prev.id);
  assert.strictEqual(documenti.carica(prev.id).stato, 'accettato');
  documenti.elimina(f.id);
});

test('anagrafiche da CSV: nuovi e completati senza doppioni', () => {
  const csv = '﻿Cod.;Denominazione;Indirizzo;Cap;Città;Prov.;Partita Iva;Codice fiscale;e-mail;Pec;Cod. destinatario Fatt. elettr.\r\n'
    + `E001;Rossi & Figli S.n.c.;;;;;${cliente.partita_iva};;;rossi@pec.test;\r\n`
    + `E002;"Bianchi; Verdi S.r.l.";Corso Italia 5;50100;Firenze;FI;${pivaValida('5555555555')};;info@bv.test;;ABC1234\r\n`
    + 'E003;Partita sbagliata Srl;;;;;12345;;;;\r\n';
  const [esito] = ricezione.importaFile(Buffer.from(csv), 'clienti.csv');
  assert.strictEqual(esito.esito, 'importato', esito.messaggio);
  const r = db.get('SELECT * FROM clienti WHERE id = ?', cliente.id);
  assert.strictEqual(r.pec, 'rossi@pec.test', 'campo vuoto completato');
  assert.strictEqual(r.codice_esterno, 'E001', 'il codice dell\'altro programma si ricorda');
  const { leggiAnagraficheCsv, esportaAnagraficheCsv } = require('../server/lib/anagraficheCsv');
  const riletto = leggiAnagraficheCsv(esportaAnagraficheCsv([r]))[0];
  assert.deepStrictEqual([riletto.codice_esterno, riletto.ragione_sociale, riletto.partita_iva], ['E001', r.ragione_sociale, r.partita_iva], 'il CSV esportato si rilegge');
  const bv = db.get("SELECT * FROM clienti WHERE ragione_sociale = 'Bianchi; Verdi S.r.l.'");
  assert.ok(bv && bv.codice_destinatario === 'ABC1234' && bv.comune === 'Firenze');
  const sbagliata = db.get("SELECT * FROM clienti WHERE ragione_sociale = 'Partita sbagliata Srl'");
  assert.ok(sbagliata && sbagliata.partita_iva === '', 'la P.IVA non valida resta fuori, la scheda entra');
});

test('ricevute SdI: consegna e scarto aggiornano la fattura', () => {
  const { nomeFile } = documenti.xmlFatturaPA(fattura.id);
  const rc = `<?xml version="1.0" encoding="UTF-8"?><ns3:RicevutaConsegna xmlns:ns3="http://www.fatturapa.gov.it/sdi/messaggi/v1.0" versione="1.0"><IdentificativoSdI>123456789</IdentificativoSdI><NomeFile>${nomeFile}</NomeFile><DataOraRicezione>2026-03-10T10:00:00</DataOraRicezione><DataOraConsegna>2026-03-10T10:05:00</DataOraConsegna></ns3:RicevutaConsegna>`;
  const [e] = ricezione.importaFile(Buffer.from(rc), nomeFile.replace('.xml', '_RC_001.xml'));
  assert.strictEqual(e.esito, 'importato', e.messaggio);
  const d = documenti.carica(fattura.id);
  assert.strictEqual(d.stato_sdi, 'consegnato');
  assert.strictEqual(d.sdi_identificativo, '123456789');
  assert.strictEqual(d.notifiche.length, 1);
  assert.strictEqual(ricezione.importaFile(Buffer.from(rc), nomeFile.replace('.xml', '_RC_001.xml'))[0].esito, 'doppione');
  const ns = `<?xml version="1.0"?><ns3:NotificaScarto xmlns:ns3="http://www.fatturapa.gov.it/sdi/messaggi/v1.0"><IdentificativoSdI>999</IdentificativoSdI><NomeFile>IT000_ZZZZZ.xml</NomeFile><ListaErrori><Errore><Codice>00305</Codice><Descrizione>IdFiscaleIVA del CessionarioCommittente non valido</Descrizione></Errore></ListaErrori></ns3:NotificaScarto>`;
  const [e2] = ricezione.importaFile(Buffer.from(ns), 'IT000_ZZZZZ_NS_001.xml');
  assert.strictEqual(e2.esito, 'da_abbinare');
  assert.match(e2.messaggio, /00305/);
});

function fatturaFornitore(numero) {
  const fornitore = { partita_iva: pivaValida('7777777777'), ragione_sociale: 'Fornitore Filtri S.p.A.', indirizzo: 'Via Lago 9', cap: '22100', comune: 'Como', provincia: 'CO' };
  const doc = { tipo: 'fattura', data: '2026-02-20', numero, sezionale: 'FE', bollo: 0, cliente: { tipo: 'azienda', ragione_sociale: 'Acqua Viva S.r.l.', partita_iva: '12345678903', indirizzo: 'Via Roma 1', cap: '20100', comune: 'Milano', provincia: 'MI' },
    righe: [{ descrizione: 'Cartucce filtranti', quantita: 10, prezzo: 12, aliquota_perc: 22 }], modalita_pagamento: 'MP05' };
  return fatturapa.genera(doc, fornitore, { progressivo: numero, rate: [{ data: '2026-03-31', importo: 146.4 }] });
}

test('fattura passiva XML: importata una volta, con scadenza in uscita', () => {
  const { xml, nomeFile } = fatturaFornitore(41);
  const [e] = ricezione.importaFile(Buffer.from(xml), nomeFile);
  assert.strictEqual(e.esito, 'importato', e.messaggio);
  const f = db.get('SELECT * FROM fatture_ricevute WHERE id = ?', e.id);
  assert.strictEqual(f.fornitore, 'Fornitore Filtri S.p.A.');
  assert.strictEqual(f.totale, 146.4);
  assert.strictEqual(f.numero, '41/FE');
  const s = db.get('SELECT * FROM scadenze WHERE fattura_ricevuta_id = ?', e.id);
  assert.ok(s.direzione === 'uscita' && s.importo === 146.4 && s.data === '2026-03-31');
  assert.strictEqual(ricezione.importaFile(Buffer.from(xml), nomeFile)[0].esito, 'doppione');
});

test('fattura passiva firmata .p7m (DER e Base64)', { skip: spawnSync('openssl', ['version']).status !== 0 && 'openssl non disponibile' }, () => {
  const { xml, nomeFile } = fatturaFornitore(42);
  const k = path.join(dir, 'k.pem'), c = path.join(dir, 'c.pem'), x = path.join(dir, nomeFile), p7m = `${x}.p7m`;
  fs.writeFileSync(x, xml);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', k, '-out', c, '-subj', '/CN=Test Firma', '-days', '1'], { stdio: 'ignore' });
  execFileSync('openssl', ['cms', '-sign', '-binary', '-nodetach', '-in', x, '-signer', c, '-inkey', k, '-outform', 'DER', '-out', p7m], { stdio: 'ignore' });
  const der = fs.readFileSync(p7m);
  assert.strictEqual(fatturaRicevuta.estraiDaP7m(der).toString('utf8'), xml);
  assert.strictEqual(fatturaRicevuta.estraiDaP7m(Buffer.from(der.toString('base64'))).toString('utf8'), xml);
  const [e] = ricezione.importaFile(der, path.basename(p7m));
  assert.strictEqual(e.esito, 'importato', e.messaggio);
  // BER con lunghezze indefinite (come fanno alcuni software di firma)
  const ber = `${x}.ber.p7m`;
  execFileSync('openssl', ['cms', '-sign', '-binary', '-nodetach', '-stream', '-in', x, '-signer', c, '-inkey', k, '-outform', 'DER', '-out', ber], { stdio: 'ignore' });
  assert.strictEqual(fatturaRicevuta.estraiDaP7m(fs.readFileSync(ber)).toString('utf8'), xml);
});

