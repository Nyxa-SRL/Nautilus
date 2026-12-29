// Dati di partenza: aliquote IVA, condizioni di pagamento, posizioni della rete vendita e impostazioni predefinite.
// Gira a ogni avvio ma inserisce solo ciò che manca: le modifiche fatte dall'utente restano.
const DEFAULT_SETTINGS = {
  azienda: {
    ragione_sociale: '', partita_iva: '', codice_fiscale: '', regime_fiscale: 'RF01',
    indirizzo: '', cap: '', comune: '', provincia: '', nazione: 'IT',
    telefono: '', email: '', pec: '', iban: '', banca: '',
    rea_ufficio: '', rea_numero: '', capitale_sociale: '', socio_unico: '', stato_liquidazione: 'LN',
  },
  documenti: {
    sezionale_fatture: '', sezionale_preventivi: '', sezionale_note_credito: '',
    bollo_automatico: true, bollo_addebita_cliente: true, validita_preventivo_giorni: 30,
    piede_documento: '', note_predefinite_fattura: '',
  },
  // Schema dei richiami dopo una vendita (ripreso da SimpCRM): giorni o mesi dalla data della vendita.
  followup: {
    attivo: true,
    schema: [
      { numero: 1, giorni: 2, descrizione: 'Telefonata di benvenuto' },
      { numero: 2, giorni: 21, descrizione: 'Verifica soddisfazione' },
      ...Array.from({ length: 11 }, (_, i) => ({ numero: i + 3, mesi: 3 * (i + 1), descrizione: `Richiamo trimestrale ${i + 1}` })),
      { numero: 14, mesi: 36, giorni: -14, descrizione: 'Fine garanzia (3 anni)' },
    ],
  },
  appuntamenti: { tipologie: ['Dimostrazione', 'Assistenza', 'Consumabili', 'Consulenza', 'Altro'], durata_minuti: 60 },
  // Sibill: fatture elettroniche allo SdI (invio, esiti, fatture dei fornitori) e conti in banca diversi da Revolut.
  // Il token si salva cifrato. `automatico_dal` si scrive all'accensione: partono da sole solo le fatture da quel momento in poi.
  sibill: {
    attivo: false, ambiente: 'production', token: '', azienda_id: '', azienda_nome: '', azienda_piva: '',
    invio_automatico: true, emetti_nyxa: true, crea_anagrafiche: true, automatico_dal: null,
    scarica_passive: true, passive_dal: null, leggi_conti: false, conti: [], sync_automatico_minuti: 15,
  },
  // Stripe: sola lettura (chiave limitata rk_…). Gli incassi li fa Nyxa, qui si leggono commissioni, rimborsi, contestazioni e accrediti.
  stripe: { attivo: false, chiave: '', sync_automatico_minuti: 60, giorni_iniziali: 90 },
  nyxa: {
    attivo: false, url: '', token: '', // il token si salva cifrato (lib/segreti.js)
    importa_aziende: true, importa_fatture: true, segna_pagate: true, manda_fatture: true, ultimo_sync: null,
    importa_privati: true, importa_pagamenti: true, importa_ticket: true, incassa_da_nyxa: true,
  },
  // Solleciti di pagamento: a mano sempre; in automatico (se acceso) per le fatture scadute, ai giorni indicati dopo la scadenza.
  // Le fatture dei clienti Nyxa si sollecitano tramite Nyxa; le altre con un'email da Nautilus.
  solleciti: { automatici: false, giorni: [7, 15, 30], via_email: true, testo: '' },
  // Assistenza: ore per la prima risposta secondo la priorità, categorie dei ticket, firma delle risposte.
  assistenza: {
    sla_ore: { urgente: 4, alta: 8, normale: 24, bassa: 72 },
    categorie: ['Account e accesso', 'Pagamenti e fatture', 'Abbonamento', 'Problema tecnico', 'Avviso di sicurezza', 'Commerciale', 'Altro'],
    firma: '',
  },
  email: { host: '', porta: 587, sicuro: false, utente: '', password: '', mittente: '', firma: '' },
  sdi: { progressivo_invio: 0, trasmittente_cf: '' },
  // Come vende l'azienda: decide quali sezioni si vedono. Vuoto = tutte (installazioni precedenti).
  //   online     → e-commerce, abbonamenti, piattaforme (es. Nyxa): clienti e pagamenti arrivano dal sito
  //   diretta    → appuntamenti e dimostrazioni con consulenti, richiami post-vendita, provvigioni
  //   trattative → preventivi e trattative con aziende (B2B)
  vendite: { canali: [] },
};
const CANALI = ['online', 'diretta', 'trattative'];
/** Canali di vendita attivi (vuoto = tutti). */
function canaliVendita(get) {
  const c = (get('vendite', {}).canali || []).filter((x) => CANALI.includes(x));
  return c.length ? c : [...CANALI];
}

const ALIQUOTE = [
  ['22', 'IVA 22%', 22, '', ''],
  ['10', 'IVA 10%', 10, '', ''],
  ['5', 'IVA 5%', 5, '', ''],
  ['4', 'IVA 4%', 4, '', ''],
  ['N1', 'Escluso art. 15', 0, 'N1', 'Escluso art. 15 DPR 633/72'],
  ['N2.1', 'Non soggetto art. 7', 0, 'N2.1', 'Non soggetto ad IVA artt. da 7 a 7-septies DPR 633/72'],
  ['N2.2', 'Regime forfettario', 0, 'N2.2', 'Operazione in franchigia da IVA ai sensi dell\'art. 1, commi 54-89, L. 190/2014'],
  ['N3.1', 'Non imponibile esportazione', 0, 'N3.1', 'Non imponibile art. 8 DPR 633/72'],
  ['N3.2', 'Non imponibile cessione intracomunitaria', 0, 'N3.2', 'Non imponibile art. 41 DL 331/93'],
  ['N4', 'Esente art. 10', 0, 'N4', 'Esente art. 10 DPR 633/72'],
  ['N6.7', 'Reverse charge prestazioni edili', 0, 'N6.7', 'Inversione contabile art. 17 c. 6 lett. a-ter DPR 633/72'],
];

const PAGAMENTI = [
  ['Rimessa diretta', 'MP01', [{ giorni: 0, fine_mese: false, perc: 100 }]],
  ['Bonifico vista fattura', 'MP05', [{ giorni: 0, fine_mese: false, perc: 100 }]],
  ['Bonifico 30 gg d.f.', 'MP05', [{ giorni: 30, fine_mese: false, perc: 100 }]],
  ['Bonifico 30 gg f.m.', 'MP05', [{ giorni: 30, fine_mese: true, perc: 100 }]],
  ['Bonifico 30/60 gg f.m.', 'MP05', [{ giorni: 30, fine_mese: true, perc: 50 }, { giorni: 60, fine_mese: true, perc: 50 }]],
  ['RiBa 60 gg f.m.', 'MP12', [{ giorni: 60, fine_mese: true, perc: 100 }]],
  ['Carta di pagamento', 'MP08', [{ giorni: 0, fine_mese: false, perc: 100 }]],
  ['Finanziamento', 'MP05', [{ giorni: 30, fine_mese: false, perc: 100 }]],
];

const POSIZIONI = [['Consulente', 10, 0], ['Team leader', 10, 3], ['Responsabile di zona', 8, 2]];

function seed() {
  const db = require('./db');
  const current = db.getSetting('__seed_v', 0);
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = db.getSetting(key);
    // impostazioni nuove: si aggiungono le chiavi mancanti senza toccare quelle già scelte
    db.setSetting(key, existing && typeof existing === 'object' && !Array.isArray(existing) ? { ...value, ...existing } : existing ?? value);
  }
  if (current >= 1) return;
  db.tx(() => {
    for (const [codice, descrizione, percentuale, natura, rif] of ALIQUOTE) {
      db.run('INSERT OR IGNORE INTO aliquote (codice, descrizione, percentuale, natura, riferimento_normativo) VALUES (?,?,?,?,?)', [codice, descrizione, percentuale, natura, rif]);
    }
    if (!db.get('SELECT 1 FROM condizioni_pagamento LIMIT 1')) {
      for (const [nome, modalita, rate] of PAGAMENTI) db.run('INSERT INTO condizioni_pagamento (nome, modalita, rate) VALUES (?,?,?)', [nome, modalita, JSON.stringify(rate)]);
    }
    if (!db.get('SELECT 1 FROM posizioni LIMIT 1')) {
      for (const [nome, p, r] of POSIZIONI) db.run('INSERT INTO posizioni (nome, provvigione_perc, provvigione_resp_perc) VALUES (?,?,?)', [nome, p, r]);
    }
    db.setSetting('__seed_v', 1);
  });
}

module.exports = { CANALI, canaliVendita, seed, DEFAULT_SETTINGS };
