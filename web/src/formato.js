// Formati italiani e etichette condivise.
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const eur0 = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });
export const euro = (n) => eur.format(Number(n) || 0);
export const euroTondo = (n) => eur0.format(Number(n) || 0);
export const numero = (n, d = 2) => new Intl.NumberFormat('it-IT', { maximumFractionDigits: d }).format(Number(n) || 0);

const d = (s) => (s ? new Date(String(s).length <= 10 ? `${s}T12:00:00` : String(s).replace(' ', 'T')) : null);
export const data = (s) => (s ? d(s).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
export const dataBreve = (s) => (s ? d(s).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '—');
export const dataLunga = (s) => (s ? d(s).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) : '—');
export const ora = (s) => (s ? d(s).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '');
export const dataOra = (s) => (s ? `${data(s)} ${ora(s)}` : '—');
export const oggiIso = () => isoLocale(new Date());
export const isoLocale = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
export const aggiungiGiorni = (iso, n) => { const x = d(iso); x.setDate(x.getDate() + n); return isoLocale(x); };
export function relativo(s) {
  if (!s) return '';
  const giorni = Math.round((d(String(s).slice(0, 10)) - d(oggiIso())) / 864e5);
  if (giorni === 0) return 'oggi';
  if (giorni === 1) return 'domani';
  if (giorni === -1) return 'ieri';
  return giorni > 0 ? `tra ${giorni} giorni` : `${-giorni} giorni fa`;
}
export const iniziali = (nome) => String(nome || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

export const STATI_CLIENTE = { lead: ['Lead', 'blu'], prospect: ['Prospect', 'viola'], cliente: ['Cliente', 'verde'], inattivo: ['Inattivo', 'grigio'] };
export const TIPI_CLIENTE = { privato: 'Privato', azienda: 'Azienda', pa: 'Pubblica Amministrazione' };
export const STATI_APP = { programmato: ['Programmato', 'blu'], concluso: ['Concluso', 'verde'], da_richiamare: ['Da richiamare', 'ambra'], non_richiamare: ['Non richiamare', 'grigio'], annullato: ['Annullato', 'grigio'] };
export const TIPI_DOC = { fattura: 'Fattura', nota_credito: 'Nota di credito', preventivo: 'Preventivo', proforma: 'Proforma' };
export const STATI_DOC = { bozza: ['Bozza', 'grigio'], emesso: ['Emesso', 'acqua'], accettato: ['Accettato', 'verde'], rifiutato: ['Rifiutato', 'rosso'], annullato: ['Annullato', 'grigio'] };
export const STATI_SDI = {
  non_applicabile: ['—', 'grigio'], da_inviare: ['Da inviare', 'ambra'], esportato: ['Gestita altrove', 'blu'], inviato: ['Inviata allo SdI', 'blu'],
  consegnato: ['Consegnata', 'verde'], mancata_consegna: ['Nel cassetto fiscale', 'ambra'], scartato: ['Scartata', 'rosso'],
  accettato: ['Accettata (PA)', 'verde'], rifiutato: ['Rifiutata (PA)', 'rosso'], decorrenza_termini: ['Decorsi i termini', 'verde'],
};
export const FASI = [
  ['nuova', 'Nuova'], ['contattato', 'Contattato'], ['proposta', 'Proposta'], ['negoziazione', 'Negoziazione'], ['vinta', 'Vinta'], ['persa', 'Persa'],
];
export const MODALITA = { MP01: 'Contanti', MP02: 'Assegno', MP05: 'Bonifico', MP08: 'Carta di pagamento', MP12: 'RiBa', MP19: 'Addebito SEPA (SDD)' };
export const REGIMI = { RF01: 'Ordinario', RF02: 'Contribuenti minimi', RF19: 'Forfettario', RF04: 'Agricoltura', RF10: 'Altro' };
export const RUOLI = { admin: 'Amministratore', ufficio: 'Ufficio', consulente: 'Consulente' };
export const numeroDoc = (x) => (x.numero == null ? 'Bozza' : `${x.numero}${x.sezionale ? '/' + x.sezionale : ''}`);
