// Generazione della fattura elettronica (FatturaPA, tracciato 1.2.2): FPR12 verso privati e aziende, FPA12 verso la PA.
// L'XML va allo SdI tramite Sibill (lib/sdi.js), che assegna da sé nome del file e progressivo d'invio.
const { el, elAlways, raw, render } = require('./xml');
const { calcolaTotali, calcolaRate, r2 } = require('./importi');

const f2 = (n) => r2(n).toFixed(2);
// PrezzoUnitario e Quantita ammettono da 2 a 8 decimali.
const fPrezzo = (n) => {
  const s = Number(n).toFixed(8).replace(/0+$/, '');
  const [i, d = ''] = s.split('.');
  return `${i}.${d.padEnd(2, '0')}`;
};
const tronca = (s, n) => String(s || '').slice(0, n);

const TIPO_DOCUMENTO = { fattura: 'TD01', nota_credito: 'TD04', proforma: null, preventivo: null };

const numeroDocumento = (d) => (d.numero == null ? 'Bozza' : `${d.numero}${d.sezionale ? '/' + d.sezionale : ''}`);

/** Progressivo d'invio in base 36 (max 5 caratteri nel nome file, come d'uso). */
const progressivoFile = (n) => Number(n).toString(36).toUpperCase().padStart(5, '0').slice(-5);

/** Partita IVA senza il prefisso del paese, che nel tracciato sta in IdPaese (la Grecia usa EL). */
const senzaPrefisso = (c) => (estera(c) ? String(c.partita_iva).replace(new RegExp(`^(${c.nazione}${c.nazione === 'GR' ? '|EL' : ''})`), '') : c.partita_iva);
const estera = (c) => (c.nazione || 'IT') !== 'IT';

function sede(s) {
  const estero = (s.nazione || 'IT') !== 'IT';
  return el('Sede',
    el('Indirizzo', tronca(s.indirizzo, 60)),
    el('CAP', estero ? '00000' : s.cap),
    el('Comune', tronca(s.comune, 60)),
    estero ? null : el('Provincia', (s.provincia || '').toUpperCase()),
    el('Nazione', s.nazione || 'IT'));
}

/**
 * @param doc documento con `righe`, `cliente` (copia dei dati al momento dell'emissione), data, numero, sezionale…
 * @param azienda impostazioni dell'emittente (`impostazioni.azienda`)
 * @param opts { progressivo, trasmittente, rate, iban, documentoOrigine }
 * @returns { nomeFile, xml, totali }
 */
function genera(doc, azienda, opts = {}) {
  const tipo = TIPO_DOCUMENTO[doc.tipo];
  if (!tipo) throw new Error('Solo fatture e note di credito diventano fatture elettroniche');
  if (!azienda.partita_iva) throw new Error('Mancano i dati dell\'azienda (Impostazioni → Azienda): serve almeno la partita IVA');
  const c = doc.cliente || {};
  const pa = c.tipo === 'pa';
  const formato = pa ? 'FPA12' : 'FPR12';
  const estero = (c.nazione || 'IT') !== 'IT';
  const codiceDest = c.codice_destinatario || (estero ? 'XXXXXXX' : pa ? '' : '0000000');
  const trasmittente = (opts.trasmittente || azienda.codice_fiscale || azienda.partita_iva).toUpperCase();
  const progressivo = opts.progressivo ?? 1;

  const righe = [...doc.righe];
  if (doc.bollo > 0 && opts.bolloInRiga) {
    righe.push({ descrizione: 'Imposta di bollo assolta in modo virtuale', quantita: 1, prezzo: doc.bollo, aliquota_perc: 0, natura: 'N1', riferimento_normativo: 'Escluso art. 15 DPR 633/72' });
  }
  const tot = calcolaTotali(righe, { splitPayment: !!doc.split_payment, bollo: opts.bolloInRiga ? 0 : doc.bollo });

  const header = el('FatturaElettronicaHeader',
    el('DatiTrasmissione',
      el('IdTrasmittente', el('IdPaese', 'IT'), el('IdCodice', trasmittente)),
      el('ProgressivoInvio', progressivoFile(progressivo)),
      el('FormatoTrasmissione', formato),
      elAlways('CodiceDestinatario', codiceDest),
      codiceDest === '0000000' && c.pec ? el('PECDestinatario', c.pec) : null),
    el('CedentePrestatore',
      el('DatiAnagrafici',
        el('IdFiscaleIVA', el('IdPaese', azienda.nazione || 'IT'), el('IdCodice', azienda.partita_iva)),
        azienda.codice_fiscale ? el('CodiceFiscale', azienda.codice_fiscale) : null,
        el('Anagrafica', el('Denominazione', tronca(azienda.ragione_sociale, 80))),
        el('RegimeFiscale', azienda.regime_fiscale || 'RF01')),
      sede(azienda),
      azienda.rea_ufficio && azienda.rea_numero ? el('IscrizioneREA',
        el('Ufficio', azienda.rea_ufficio.toUpperCase()), el('NumeroREA', azienda.rea_numero),
        azienda.capitale_sociale ? el('CapitaleSociale', f2(azienda.capitale_sociale)) : null,
        azienda.socio_unico ? el('SocioUnico', azienda.socio_unico) : null,
        el('StatoLiquidazione', azienda.stato_liquidazione || 'LN')) : null,
      azienda.telefono || azienda.email ? el('Contatti', el('Telefono', tronca(azienda.telefono, 12)), el('Email', azienda.email)) : null),
    el('CessionarioCommittente',
      el('DatiAnagrafici',
        c.partita_iva ? el('IdFiscaleIVA', el('IdPaese', c.nazione || 'IT'), el('IdCodice', senzaPrefisso(c))) : null,
        c.codice_fiscale ? el('CodiceFiscale', c.codice_fiscale) : null,
        el('Anagrafica', c.ragione_sociale && c.tipo !== 'privato'
          ? el('Denominazione', tronca(c.ragione_sociale, 80))
          : [el('Nome', tronca(c.nome || c.ragione_sociale, 60)), el('Cognome', tronca(c.cognome || '-', 60))])),
      sede(c)));

  const causali = [];
  for (let s = String(doc.causale || ''); s; s = s.slice(200)) causali.push(el('Causale', s.slice(0, 200)));

  const origine = opts.documentoOrigine;
  const generali = el('DatiGenerali',
    el('DatiGeneraliDocumento',
      el('TipoDocumento', tipo), el('Divisa', 'EUR'), el('Data', doc.data), el('Numero', numeroDocumento(doc)),
      doc.bollo > 0 ? el('DatiBollo', el('BolloVirtuale', 'SI'), el('ImportoBollo', f2(doc.bollo))) : null,
      el('ImportoTotaleDocumento', f2(doc.totale ?? tot.totale)),
      causali),
    origine ? el('DatiFattureCollegate', el('IdDocumento', numeroDocumento(origine)), el('Data', origine.data)) : null);

  const linee = tot.righe.map((r, i) => el('DettaglioLinee',
    el('NumeroLinea', String(i + 1)),
    r.codice ? el('CodiceArticolo', el('CodiceTipo', 'INTERNO'), el('CodiceValore', tronca(r.codice, 35))) : null,
    el('Descrizione', tronca(r.descrizione, 1000)),
    el('Quantita', fPrezzo(r.quantita ?? 1)),
    r.um ? el('UnitaMisura', tronca(r.um, 10)) : null,
    el('PrezzoUnitario', fPrezzo(r.prezzo)),
    Number(r.sconto_perc) ? el('ScontoMaggiorazione', el('Tipo', Number(r.sconto_perc) > 0 ? 'SC' : 'MG'), el('Percentuale', f2(Math.abs(r.sconto_perc)))) : null,
    el('PrezzoTotale', f2(r.totale)),
    elAlways('AliquotaIVA', f2(r.aliquota_perc)),
    Number(r.aliquota_perc) === 0 ? el('Natura', r.natura || 'N2.2') : null));

  const riepiloghi = tot.riepilogo.map((g) => el('DatiRiepilogo',
    elAlways('AliquotaIVA', f2(g.aliquota)),
    g.natura ? el('Natura', g.natura) : null,
    elAlways('ImponibileImporto', f2(g.imponibile)),
    elAlways('Imposta', f2(g.imposta)),
    g.esigibilita ? el('EsigibilitaIVA', g.esigibilita) : null,
    g.natura ? el('RiferimentoNormativo', tronca(g.riferimento_normativo || '', 100)) : null));

  const rate = opts.rate && opts.rate.length ? opts.rate : calcolaRate(doc.data, tot.da_pagare, null);
  const pagamenti = doc.tipo === 'fattura' && tot.da_pagare > 0 ? el('DatiPagamento',
    el('CondizioniPagamento', rate.length > 1 ? 'TP01' : 'TP02'),
    rate.map((r) => el('DettaglioPagamento',
      el('ModalitaPagamento', doc.modalita_pagamento || 'MP05'),
      el('DataScadenzaPagamento', r.data),
      el('ImportoPagamento', f2(r.importo)),
      (doc.modalita_pagamento || 'MP05') === 'MP05' && (opts.iban || azienda.iban) ? el('IBAN', String(opts.iban || azienda.iban).replace(/\s+/g, '').toUpperCase()) : null))) : null;

  const body = el('FatturaElettronicaBody', generali, el('DatiBeniServizi', linee, riepiloghi), pagamenti);

  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' + render(el('p:FatturaElettronica', {
    versione: formato,
    'xmlns:ds': 'http://www.w3.org/2000/09/xmldsig#',
    'xmlns:p': 'http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2',
    'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
    'xsi:schemaLocation': 'http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2 http://www.fatturapa.gov.it/export/fatturazione/sdi/fatturapa/v1.2/Schema_del_file_xml_FatturaPA_versione_1.2.xsd',
  }, raw(render(header)), raw(render(body))));

  return { nomeFile: `IT${trasmittente}_${progressivoFile(progressivo)}.xml`, xml, totali: tot };
}

module.exports = { genera, numeroDocumento, progressivoFile, TIPO_DOCUMENTO };
