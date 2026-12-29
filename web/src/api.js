// Client delle API: JSON, cookie di sessione, intestazione anti-CSRF; gli errori portano il messaggio del server.
export class ErroreApi extends Error {
  constructor(msg, status, extra = {}) { super(msg); this.status = status; Object.assign(this, extra); }
}

// Società su cui si lavora: vale per scheda del browser (sessionStorage), con l'ultima scelta come partenza (localStorage).
const CHIAVE = 'nautilus:azienda';
export const aziendaCorrente = () => sessionStorage.getItem(CHIAVE) || localStorage.getItem(CHIAVE) || '';
export function scegliAzienda(id) {
  for (const s of [sessionStorage, localStorage]) { if (id) s.setItem(CHIAVE, String(id)); else s.removeItem(CHIAVE); }
}
/** Indirizzo API da aprire direttamente (download, iframe): lì l'intestazione non passa, la società va nell'indirizzo. */
export const indirizzo = (percorso) => { const a = aziendaCorrente(); return `/api${percorso}${a ? `${percorso.includes('?') ? '&' : '?'}azienda=${encodeURIComponent(a)}` : ''}`; };

export async function api(percorso, { metodo = 'GET', body, segnale } = {}) {
  const res = await fetch(`/api${percorso}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', 'X-Nautilus': '1', ...(aziendaCorrente() ? { 'X-Azienda': aziendaCorrente() } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
    signal: segnale,
  });
  const tipo = res.headers.get('content-type') || '';
  const data = tipo.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    if (res.status === 401 && percorso !== '/login') window.dispatchEvent(new CustomEvent('nautilus:sessione-scaduta'));
    throw new ErroreApi((data && data.errore) || `Errore ${res.status}`, res.status, typeof data === 'object' ? { campi: data.campi, doppioni: data.doppioni } : {});
  }
  return data;
}

export const get = (p, o) => api(p, o);
export const post = (p, body) => api(p, { metodo: 'POST', body: body ?? {} });
export const put = (p, body) => api(p, { metodo: 'PUT', body: body ?? {} });
export const del = (p) => api(p, { metodo: 'DELETE' });

/** Legge file scelti dall'utente e li manda in base64. */
export async function fileInBase64(files) {
  return Promise.all([...files].map((f) => new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok({ nome: f.name, contenuto: String(r.result).split(',')[1] || '' });
    r.onerror = () => ko(new Error(`Non riesco a leggere ${f.name}`));
    r.readAsDataURL(f);
  })));
}

/** Scarica un file da un indirizzo API (GET) aprendo il download del browser. */
export function scarica(percorso) {
  const a = document.createElement('a');
  a.href = indirizzo(percorso);
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Salva del testo come file (es. XML restituito dall'API). */
export function salvaTesto(nome, testo, tipo = 'application/xml') {
  const url = URL.createObjectURL(new Blob([testo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
