// PDF dei documenti (copia di cortesia della fattura, preventivo, proforma, nota di credito).
// La fattura «vera» è l'XML che passa dallo SdI: il PDF lo dice nel piede.
const PDFDocument = require('pdfkit');
const db = require('../db');
const { numeroDocumento } = require('./fatturapa');
const { nomeCliente } = require('./validazione');
const qr = require('./qrPagamento');

const TITOLI = { fattura: 'Fattura', nota_credito: 'Nota di credito', preventivo: 'Preventivo', proforma: 'Fattura proforma' };
const MODALITA = { MP01: 'Contanti', MP02: 'Assegno', MP05: 'Bonifico', MP08: 'Carta di pagamento', MP12: 'RiBa', MP19: 'Addebito SEPA' };
const euro = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);
const dataIt = (s) => (s ? new Date(`${String(s).slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT') : '');
const qta = (n) => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 3 }).format(Number(n) || 0);

const INK = '#0f1f2e';
const MUTED = '#5b6b7a';
const ACCENT = '#0e7c86';
const LINE = '#d6dee5';

/** → Promise<Buffer> */
function genera(doc) {
  const az = db.getSetting('azienda', {});
  const conf = db.getSetting('documenti', {});
  const pdf = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `${TITOLI[doc.tipo]} ${numeroDocumento(doc)}`, Author: az.ragione_sociale || 'Nautilus' } });
  const chunks = [];
  pdf.on('data', (c) => chunks.push(c));
  const fine = new Promise((res) => pdf.on('end', () => res(Buffer.concat(chunks))));
  const W = pdf.page.width - 96;

  // Intestazione: emittente a sinistra, titolo e numero a destra
  pdf.fillColor(INK).font('Helvetica-Bold').fontSize(14).text(az.ragione_sociale || 'La tua azienda', 48, 48, { width: W * 0.55 });
  pdf.font('Helvetica').fontSize(8.5).fillColor(MUTED).text([
    az.indirizzo, [az.cap, az.comune, az.provincia && `(${az.provincia})`].filter(Boolean).join(' '),
    az.partita_iva && `P.IVA ${az.partita_iva}`, az.codice_fiscale && az.codice_fiscale !== az.partita_iva && `C.F. ${az.codice_fiscale}`,
    [az.telefono, az.email].filter(Boolean).join(' · '), az.pec && `PEC ${az.pec}`,
  ].filter(Boolean).join('\n'), { width: W * 0.55 });
  pdf.font('Helvetica-Bold').fontSize(18).fillColor(ACCENT).text(TITOLI[doc.tipo] || 'Documento', 48 + W * 0.55, 48, { width: W * 0.45, align: 'right' });
  pdf.font('Helvetica').fontSize(10).fillColor(INK).text(`n. ${numeroDocumento(doc)} del ${dataIt(doc.data)}`, { width: W * 0.45, align: 'right' });
  if (doc.stato === 'bozza') pdf.fillColor('#b45309').text('BOZZA — non valida', { width: W * 0.45, align: 'right' });

  // Cliente
  const c = doc.cliente || {};
  const yCli = Math.max(pdf.y, 150) + 10;
  pdf.roundedRect(48 + W * 0.5, yCli, W * 0.5, 92, 6).strokeColor(LINE).stroke();
  pdf.fillColor(MUTED).fontSize(8).text('DESTINATARIO', 48 + W * 0.5 + 12, yCli + 10);
  pdf.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(nomeCliente(c), { width: W * 0.5 - 24 });
  pdf.font('Helvetica').fontSize(8.5).text([
    c.indirizzo, [c.cap, c.comune, c.provincia && `(${c.provincia})`].filter(Boolean).join(' '),
    c.partita_iva && `P.IVA ${c.partita_iva}`, c.codice_fiscale && `C.F. ${c.codice_fiscale}`,
    c.codice_destinatario && c.codice_destinatario !== '0000000' ? `Cod. destinatario ${c.codice_destinatario}` : c.pec ? `PEC ${c.pec}` : null,
  ].filter(Boolean).join('\n'), { width: W * 0.5 - 24 });
  if (doc.causale) pdf.fillColor(MUTED).fontSize(8.5).text(`Causale: ${doc.causale}`, 48, yCli + 10, { width: W * 0.46 });

  // Righe
  let y = yCli + 110;
  const cols = [{ t: 'Descrizione', w: 0.46, a: 'left' }, { t: 'Q.tà', w: 0.09, a: 'right' }, { t: 'Prezzo', w: 0.13, a: 'right' }, { t: 'Sc.%', w: 0.07, a: 'right' }, { t: 'IVA', w: 0.09, a: 'right' }, { t: 'Importo', w: 0.16, a: 'right' }];
  const intestazione = () => {
    pdf.rect(48, y, W, 20).fill('#eef4f6');
    let x = 48;
    pdf.fillColor(MUTED).font('Helvetica-Bold').fontSize(8);
    for (const col of cols) { pdf.text(col.t, x + 6, y + 6, { width: col.w * W - 12, align: col.a }); x += col.w * W; }
    y += 24;
  };
  intestazione();
  pdf.font('Helvetica').fontSize(9).fillColor(INK);
  for (const r of doc.righe) {
    const valori = [r.descrizione + (r.um ? '' : ''), `${qta(r.quantita)}${r.um ? ' ' + r.um : ''}`, euro(r.prezzo), Number(r.sconto_perc) ? qta(r.sconto_perc) : '', Number(r.aliquota_perc) > 0 ? `${qta(r.aliquota_perc)}%` : r.natura, euro(r.totale)];
    const h = Math.max(pdf.heightOfString(valori[0], { width: cols[0].w * W - 12 }), 11) + 8;
    if (y + h > pdf.page.height - 200) { pdf.addPage(); y = 48; intestazione(); pdf.font('Helvetica').fontSize(9).fillColor(INK); }
    let x = 48;
    cols.forEach((col, i) => { pdf.text(valori[i], x + 6, y + 3, { width: col.w * W - 12, align: col.a }); x += col.w * W; });
    y += h;
    pdf.moveTo(48, y).lineTo(48 + W, y).strokeColor(LINE).lineWidth(0.5).stroke();
  }

  // Riepilogo IVA e totali
  y += 14;
  if (y > pdf.page.height - 190) { pdf.addPage(); y = 48; }
  const riep = new Map();
  for (const r of doc.righe) {
    const k = Number(r.aliquota_perc) > 0 ? `${qta(r.aliquota_perc)}%` : `${r.natura} ${r.riferimento_normativo || ''}`.trim();
    const g = riep.get(k) || { imp: 0, iva: 0 };
    g.imp += r.totale; g.iva += (r.totale * Number(r.aliquota_perc)) / 100;
    riep.set(k, g);
  }
  pdf.fontSize(8).fillColor(MUTED).text('RIEPILOGO IVA', 48, y);
  let yr = y + 12;
  pdf.fontSize(8.5).fillColor(INK);
  for (const [k, g] of riep) { pdf.text(`${k}: imponibile ${euro(g.imp)} — imposta ${euro(g.iva)}`, 48, yr, { width: W * 0.5 }); yr = pdf.y + 2; }

  const tx = 48 + W * 0.58; const tw = W * 0.42;
  const riga = (l, v, bold = false) => { pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9.5).fillColor(INK).text(l, tx, y, { width: tw * 0.55 }).text(v, tx + tw * 0.55, y, { width: tw * 0.45, align: 'right' }); y += bold ? 18 : 15; };
  riga('Imponibile', euro(doc.imponibile));
  riga('IVA', euro(doc.iva));
  if (doc.bollo > 0) riga('Bollo virtuale', euro(doc.bollo));
  pdf.moveTo(tx, y).lineTo(tx + tw, y).strokeColor(ACCENT).lineWidth(1).stroke(); y += 6;
  riga('Totale documento', euro(doc.totale), true);
  if (doc.split_payment) riga('Netto a pagare (split payment)', euro(doc.da_pagare), true);

  // Pagamento
  y = Math.max(y, yr) + 16;
  if (doc.tipo === 'fattura' && doc.scadenze?.length) {
    // QR SEPA della prima rata ancora da pagare, a destra del blocco (si spegne in Impostazioni → Documenti).
    const rata = doc.modalita_pagamento === 'MP05' && conf.qr_pagamento !== false ? doc.scadenze.find((s) => !s.pagato_il && s.importo > 0) : null;
    const epc = rata && qr.testoEpc({ beneficiario: az.ragione_sociale, iban: az.iban, bic: az.bic, importo: rata.importo,
      causale: `Fattura ${numeroDocumento(doc)} del ${dataIt(doc.data)}${doc.scadenze.length > 1 ? `, rata del ${dataIt(rata.data)}` : ''}` });
    const lato = 78;
    const testoW = epc ? W - lato - 16 : W;
    if (epc && y + lato + 24 > pdf.page.height - 80) { pdf.addPage(); y = 48; }
    pdf.font('Helvetica').fontSize(8).fillColor(MUTED).text('PAGAMENTO', 48, y);
    pdf.fontSize(9).fillColor(INK).text(`${MODALITA[doc.modalita_pagamento] || doc.modalita_pagamento}${az.iban && doc.modalita_pagamento === 'MP05' ? ` — IBAN ${az.iban}${az.banca ? ' (' + az.banca + ')' : ''}` : ''}`, 48, y + 11, { width: testoW });
    pdf.text(doc.scadenze.map((s) => `Scadenza ${dataIt(s.data)}: ${euro(s.importo)}${s.pagato_il ? ' (pagata)' : ''}`).join('\n'), { width: testoW });
    let fine = pdf.y;
    if (epc) {
      const qx = 48 + W - lato;
      qr.disegna(pdf, epc, qx, y, lato);
      pdf.font('Helvetica').fontSize(6.5).fillColor(MUTED).text(`Inquadra con l'app della banca: ${euro(rata.importo)}`, qx - 20, y + lato + 2, { width: lato + 20, align: 'right' });
      fine = Math.max(fine, pdf.y);
    }
    y = fine + 10;
  }
  if (doc.tipo === 'preventivo') {
    pdf.font('Helvetica').fontSize(9).fillColor(INK).text(doc.valido_fino ? `Offerta valida fino al ${dataIt(doc.valido_fino)}.` : `Offerta valida ${conf.validita_preventivo_giorni || 30} giorni dalla data del documento.`, 48, y, { width: W });
    if (doc.preventivo_nyxa_url && doc.stato === 'emesso') pdf.fillColor(ACCENT).text(`Per accettare: ${doc.preventivo_nyxa_url}`, { width: W, link: doc.preventivo_nyxa_url }).fillColor(INK);
    y = pdf.y + 8;
  }
  if (doc.note) { pdf.font('Helvetica').fontSize(9).fillColor(INK).text(doc.note, 48, y, { width: W }); y = pdf.y + 8; }

  // Piede
  const piede = [conf.piede_documento, ['fattura', 'nota_credito'].includes(doc.tipo) ? 'Copia di cortesia: il documento fiscale è il file XML trasmesso tramite il Sistema di Interscambio.' : null].filter(Boolean).join('\n');
  if (piede) pdf.fontSize(7.5).fillColor(MUTED).text(piede, 48, pdf.page.height - 70, { width: W, align: 'center' });
  pdf.end();
  return fine;
}

module.exports = { genera, euro, dataIt, TITOLI, MODALITA };
