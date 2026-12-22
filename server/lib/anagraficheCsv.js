// Anagrafiche dei clienti in CSV, da e verso altri programmi (separatore ; , o tab, intestazioni in italiano).
const { nomeCliente } = require('./validazione');

const codiceCliente = (c) => c.codice_esterno || (c.id ? `NAU${String(c.id).padStart(5, '0')}` : '');
const COLONNE = [
  ['codice_esterno', /^cod(\.|ice)?( cliente)?$/i],
  ['ragione_sociale', /^(denominazione|ragione sociale|cliente|nome e cognome|nominativo)$/i],
  ['indirizzo', /^indirizzo$/i], ['cap', /^c\.?a\.?p\.?$/i], ['comune', /^(citt[aà]|comune|localit[aà])$/i],
  ['provincia', /^prov(\.|incia)?$/i], ['nazione', /^(nazione|paese)$/i],
  ['partita_iva', /^(partita iva|p\.? ?iva|p\.iva)$/i], ['codice_fiscale', /^(codice fiscale|cod\.? ?fiscale|c\.?f\.?)$/i],
  ['telefono', /^(tel\.?|telefono)$/i], ['cellulare', /^(cell\.?|cellulare)$/i], ['email', /^(e-?mail|email)$/i],
  ['pec', /^(pec|e-?mail pec|indirizzo pec)$/i], ['codice_destinatario', /^(cod\.? ?destinatario.*|codice destinatario.*|codice sdi|cod\. sdi)$/i],
  ['note', /^note$/i], ['referente', /^referente$/i],
];

function righeCsv(testo) {
  const t = testo.replace(/^﻿/, '');
  const primaRiga = t.split(/\r?\n/)[0];
  const sep = primaRiga.includes('\t') ? '\t' : (primaRiga.split(';').length >= primaRiga.split(',').length ? ';' : ',');
  const out = [];
  let riga = [], campo = '', virgolette = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (virgolette) {
      if (ch === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (ch === '"') virgolette = false; else campo += ch;
    } else if (ch === '"') virgolette = true;
    else if (ch === sep) { riga.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; riga.push(campo); out.push(riga); riga = []; campo = ''; }
    else campo += ch;
  }
  if (campo || riga.length) { riga.push(campo); out.push(riga); }
  return out.filter((r) => r.some((c) => c.trim() !== ''));
}

/** CSV delle anagrafiche → [clienti] con i campi di Nautilus. Le colonne si riconoscono dal nome. */
function leggiAnagraficheCsv(testo) {
  const [intest, ...righe] = righeCsv(testo);
  if (!intest) return [];
  const mappa = intest.map((h) => (COLONNE.find(([, re]) => re.test(h.trim())) || [null])[0]);
  if (!mappa.includes('ragione_sociale')) throw new Error('Nel file manca la colonna con il nome del cliente (Denominazione)');
  return righe.map((r) => {
    const c = {};
    mappa.forEach((k, i) => { if (k && r[i] != null) c[k] = r[i].trim(); });
    c.tipo = c.partita_iva ? 'azienda' : 'privato';
    if (c.nazione) c.nazione = /^ital/i.test(c.nazione) || !c.nazione ? 'IT' : c.nazione.slice(0, 2).toUpperCase();
    return c;
  }).filter((c) => c.ragione_sociale);
}

/** Clienti → CSV (separatore «;», con BOM: si apre bene in Excel e negli altri gestionali). */
function esportaAnagraficheCsv(clienti) {
  const cols = ['Cod.', 'Denominazione', 'Indirizzo', 'Cap', 'Città', 'Prov.', 'Nazione', 'Partita Iva', 'Codice fiscale', 'Tel.', 'Cell', 'e-mail', 'Pec', 'Cod. destinatario Fatt. elettr.', 'Note'];
  const q = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const righe = clienti.map((c) => [codiceCliente(c), nomeCliente(c), c.indirizzo, c.cap, c.comune, c.provincia, c.nazione === 'IT' ? 'Italia' : c.nazione, c.partita_iva, c.codice_fiscale, c.telefono, c.cellulare, c.email, c.pec, c.codice_destinatario, c.note].map(q).join(';'));
  return '﻿' + [cols.join(';'), ...righe].join('\r\n') + '\r\n';
}

module.exports = { leggiAnagraficheCsv, esportaAnagraficheCsv };
