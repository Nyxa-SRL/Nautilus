// Struttura dell'app: accesso, barra laterale, ricerca globale (Ctrl+K), notifiche, router sull'hash.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icona, { Marchio } from './icone.jsx';
import { AppCtx, Conferme, Caricamento, vai } from './ui.jsx';
import { get, post, scegliAzienda } from './api.js';
import { iniziali, RUOLI, euro } from './formato.js';
import Accesso from './pages/Accesso.jsx';
import Cruscotto from './pages/Cruscotto.jsx';
import Clienti from './pages/Clienti.jsx';
import SchedaCliente from './pages/SchedaCliente.jsx';
import Agenda from './pages/Agenda.jsx';
import Followup from './pages/Followup.jsx';
import Trattative from './pages/Trattative.jsx';
import Trattativa from './pages/Trattativa.jsx';
import Vendite from './pages/Vendite.jsx';
import Gruppo from './pages/Gruppo.jsx';
import Documenti from './pages/Documenti.jsx';
import EditorDocumento from './pages/EditorDocumento.jsx';
import Ricezione from './pages/Ricezione.jsx';
import Scadenzario from './pages/Scadenzario.jsx';
import Rete from './pages/Rete.jsx';
import Report from './pages/Report.jsx';
import Impostazioni from './pages/Impostazioni.jsx';
import Abbonamenti from './pages/Abbonamenti.jsx';
import Cassa from './pages/Cassa.jsx';
import Solleciti from './pages/Solleciti.jsx';
import Banca from './pages/Banca.jsx';
import Stripe from './pages/Stripe.jsx';
import Assistenza from './pages/Assistenza.jsx';
import Mailing from './pages/Mailing.jsx';
import Piattaforma from './pages/Piattaforma.jsx';

const NAV = [
  ['Lavoro', [
    ['/', 'Cruscotto', 'cruscotto'], ['/clienti', 'Clienti', 'clienti'], ['/agenda', 'Agenda', 'agenda', null, null, 'diretta'],
    ['/followup', 'Richiami', 'telefono', 'followup', null, 'diretta'], ['/trattative', 'Trattative', 'trattative', null, null, 'trattative'], ['/vendite', 'Vendite', 'stella', null, null, 'trattative'],
    ['/abbonamenti', 'Abbonamenti', 'ripeti', null, 'ufficio', 'online'], ['/assistenza', 'Assistenza', 'cuffie', 'assistenza', 'ufficio'],
    ['/mailing', 'Mailing list', 'megafono', null, 'ufficio', 'online'], ['/piattaforma', 'Piattaforma', 'scudo', 'rivenditori', 'ufficio'],
  ]],
  ['Fatturazione', [
    ['/documenti', 'Documenti', 'documenti', 'documenti', 'ufficio'], ['/ricezione', 'Ricezione e SdI', 'ricevute', 'ricezione', 'ufficio'], ['/scadenzario', 'Scadenzario', 'scadenze', null, 'ufficio'],
    ['/solleciti', 'Solleciti', 'campana', 'solleciti', 'ufficio'], ['/banca', 'Banca', 'banca', 'banca', 'ufficio'], ['/stripe', 'Stripe', 'euro', 'stripe', 'ufficio', 'online'], ['/cassa', 'Cassa', 'cassa', null, 'ufficio'],
  ]],
  ['Analisi', [
    ['/gruppo', 'Gruppo', 'cartella', null, 'gruppo'],    ['/rete', 'Rete vendita', 'rete', null, null, 'diretta'], ['/report', 'Report', 'report'], ['/impostazioni', 'Impostazioni', 'impostazioni', null, 'ufficio'],
  ]],
];

function leggiHash() {
  const h = window.location.hash.replace(/^#/, '') || '/';
  const [percorso, query = ''] = h.split('?');
  return { percorso, parti: percorso.split('/').filter(Boolean), query: Object.fromEntries(new URLSearchParams(query)) };
}

function Pagina({ rotta }) {
  const [a, b, c] = rotta.parti;
  switch (a) {
    case undefined: return <Cruscotto />;
    case 'clienti': return b ? <SchedaCliente id={Number(b)} key={b} /> : <Clienti query={rotta.query} />;
    case 'agenda': return <Agenda query={rotta.query} />;
    case 'followup': return <Followup />;
    case 'trattative': return b ? <Trattativa id={Number(b)} key={b} /> : <Trattative query={rotta.query} />;
    case 'vendite': return <Vendite />;
    case 'gruppo': return <Gruppo />;
    case 'documenti': return b ? <EditorDocumento id={b === 'nuovo' ? null : Number(b)} query={rotta.query} key={`${b}${rotta.query.tipo || ''}${rotta.query.cliente || ''}`} /> : <Documenti query={rotta.query} />;
    case 'ricezione': return <Ricezione query={rotta.query} />;
    case 'scadenzario': return <Scadenzario />;
    case 'rete': return <Rete />;
    case 'report': return <Report />;
    case 'abbonamenti': return <Abbonamenti query={rotta.query} />;
    case 'cassa': return <Cassa />;
    case 'solleciti': return <Solleciti />;
    case 'banca': return <Banca />;
    case 'stripe': return <Stripe />;
    case 'assistenza': return <Assistenza id={b ? Number(b) : null} query={rotta.query} />;
    case 'mailing': return <Mailing />;
    case 'piattaforma': return <Piattaforma sezione={b || ''} id={c} query={rotta.query} key={`${b || ''}/${c || ''}`} />;
    case 'impostazioni': return <Impostazioni sezione={b} />;
    default: return <div className="vuoto"><b>Pagina non trovata</b><a href="#/">Torna al cruscotto</a></div>;
  }
}

function RicercaGlobale() {
  const [q, setQ] = useState('');
  const [ris, setRis] = useState(null);
  const [sel, setSel] = useState(0);
  const inp = useRef(null);
  useEffect(() => {
    const h = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); inp.current?.focus(); inp.current?.select(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setRis(null); return undefined; }
    const t = setTimeout(() => get(`/cerca?q=${encodeURIComponent(q)}`).then((r) => { setRis(r); setSel(0); }).catch(() => {}), 150);
    return () => clearTimeout(t);
  }, [q]);
  const voci = ris ? [...ris.clienti.map((c) => ({ k: `c${c.id}`, vai: `/clienti/${c.id}`, t: c.nome, s: c.sotto, i: 'clienti' })),
    ...ris.documenti.map((d) => ({ k: `d${d.id}`, vai: `/documenti/${d.id}`, t: `${d.tipo === 'nota_credito' ? 'Nota di credito' : d.tipo[0].toUpperCase() + d.tipo.slice(1)} ${d.numero ? `n. ${d.numero}${d.sezionale ? '/' + d.sezionale : ''}` : '(bozza)'}`, s: `${d.cliente || ''} · ${euro(d.totale)}`, i: 'documenti' }))] : [];
  const apri = (v) => { vai(v.vai); setQ(''); setRis(null); inp.current?.blur(); };
  return (
    <div className="cerca">
      <Icona n="cerca" s={16} />
      <input ref={inp} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca clienti, P.IVA, telefoni, fatture…" aria-label="Ricerca globale"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, voci.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          if (e.key === 'Enter' && voci[sel]) apri(voci[sel]);
          if (e.key === 'Escape') { setQ(''); inp.current?.blur(); }
        }} />
      {!q && <kbd>Ctrl K</kbd>}
      {ris && (
        <div className="risultati">
          {voci.length === 0 && <div className="muted small" style={{ padding: 12 }}>Nessun risultato per «{q}»</div>}
          {voci.map((v, i) => (
            <button key={v.k} className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); apri(v); }}>
              <Icona n={v.i} s={16} /><div className="grow"><div className="ellipsis"><b>{v.t}</b></div><div className="tiny muted ellipsis">{v.s}</div></div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [stato, setStato] = useState(null);
  const [rotta, setRotta] = useState(leggiHash());
  const [toasts, setToasts] = useState([]);
  const [conferma, setConferma] = useState(null);
  const [compatta, setCompatta] = useState(localStorage.getItem('nautilus:compatta') === '1');
  const [tema, setTema] = useState(document.documentElement.dataset.tema);
  const [conteggi, setConteggi] = useState({});

  const carica = useCallback(() => get('/stato').then((s) => {
    // La società scelta prima non è più accessibile: il server indica in quale entrare.
    if (s.cambia_azienda) { scegliAzienda(s.azienda_id); window.location.reload(); return; }
    if (s.azienda_id) scegliAzienda(s.azienda_id);
    setStato(s);
  }).catch(() => setStato({ errore: true })), []);
  useEffect(() => { carica(); }, [carica]);
  useEffect(() => {
    const h = () => setRotta(leggiHash());
    window.addEventListener('hashchange', h);
    const s = () => setStato((x) => (x ? { ...x, utente: null } : x));
    window.addEventListener('nautilus:sessione-scaduta', s);
    return () => { window.removeEventListener('hashchange', h); window.removeEventListener('nautilus:sessione-scaduta', s); };
  }, []);
  useEffect(() => { document.querySelector('.content')?.scrollTo(0, 0); }, [rotta.percorso]);

  const toast = useCallback((testo, tipo = 'ok') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, testo, tipo }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tipo === 'errore' ? 6500 : 3200);
  }, []);
  const apriConferma = useCallback((testo, opz = {}) => new Promise((ok) => setConferma({ testo, ...opz, risolvi: ok })), []);

  const utente = stato?.utente;
  // contatori della barra laterale
  useEffect(() => {
    if (!utente) return;
    get('/cruscotto').then((c) => setConteggi({
      followup: c.followup?.filter((f) => f.data_prevista <= new Date().toISOString().slice(0, 10)).length || 0,
      ricezione: (c.ricevute_da_registrare || 0) + (c.notifiche_da_abbinare || 0),
      assistenza: c.assistenza?.aperti || 0,
      solleciti: (c.solleciti?.fatture || 0) + (c.solleciti?.abbonamenti || 0),
      rivenditori: c.rivenditori?.da_pagare || 0,
      banca: c.banca?.da_confermare || 0,
      stripe: c.stripe?.contestazioni_aperte || 0,
      documenti: (c.sdi_ferme || 0) + (c.sdi || []).filter((x) => ['scartato', 'rifiutato'].includes(x.stato_sdi)).reduce((t, x) => t + x.n, 0),
    })).catch(() => {});
  }, [utente, rotta.percorso]);

  // Cambiare società ricarica tutto: nessun dato dell'altra resta sullo schermo.
  const cambiaAzienda = useCallback((id) => { scegliAzienda(id); window.location.hash = '#/'; window.location.reload(); }, []);
  const ctx = useMemo(() => ({ utente, toast, apriConferma, staff: utente && utente.ruolo !== 'consulente', admin: utente?.ruolo === 'admin', ricaricaStato: carica, azienda: stato?.azienda, aziendaId: stato?.azienda_id, aziende: stato?.aziende || [], gruppo: !!utente?.gruppo, cambiaAzienda,
    canali: stato?.canali || [], ha: (c) => (stato?.canali || []).includes(c) }), [utente, toast, apriConferma, carica, cambiaAzienda, stato?.azienda, stato?.azienda_id, stato?.aziende, stato?.canali]);

  if (!stato) return <Caricamento />;
  if (stato.errore) return <div className="vuoto"><b>Nautilus non risponde</b>Controlla che il programma sia avviato, poi ricarica la pagina.</div>;

  if (stato.senza_accesso) return <div className="vuoto"><b>Nessuna società</b>Il tuo utente non ha accesso a nessuna società: chiedi all'amministratore.<div className="mt"><button className="btn" onClick={async () => { await post('/logout').catch(() => {}); scegliAzienda(null); window.location.reload(); }}>Esci</button></div></div>;

  const cambiaTema = () => { const t = tema === 'scuro' ? 'chiaro' : 'scuro'; document.documentElement.dataset.tema = t; localStorage.setItem('nautilus:tema', t); setTema(t); };
  const esci = async () => { await post('/logout').catch(() => {}); scegliAzienda(null); setStato((s) => ({ ...s, utente: null })); vai('/'); };

  return (
    <AppCtx.Provider value={ctx}>
      {!utente ? <Accesso primoAvvio={stato.primo_avvio} onEntrato={carica} /> : (
        <div className={`shell ${compatta ? 'compatta' : ''}`}>
          <aside className="sidebar">
            <div className="brand"><Marchio /><div className="brand-text"><div className="brand-name">Nautilus</div><div className="brand-sub">{stato.azienda || 'CRM e fatturazione'}</div></div></div>
            {ctx.aziende.length > 1 && (
              <label className="scelta-societa"><span className="sr">Società</span><i style={{ background: ctx.aziende.find((a) => a.id === ctx.aziendaId)?.colore }} />
                <select value={ctx.aziendaId} onChange={(e) => cambiaAzienda(Number(e.target.value))} title="Cambia società">{ctx.aziende.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}</select>
              </label>
            )}
            <nav className="nav">
              {NAV.map(([gruppo, voci]) => {
                const visibili = voci.filter((v) => (!v[4] || (v[4] === 'gruppo' ? ctx.gruppo && ctx.aziende.length > 1 : ctx.staff)) && (!v[5] || ctx.ha(v[5])));
                if (!visibili.length) return null;
                return (
                  <React.Fragment key={gruppo}>
                    <div className="nav-group">{gruppo}</div>
                    {visibili.map(([href, t, i, conta]) => {
                      const attivo = href === '/' ? rotta.percorso === '/' : rotta.percorso.startsWith(href);
                      return <a key={href} href={`#${href}`} className={attivo ? 'attivo' : ''} title={t}><Icona n={i} /><span>{t}</span>{conta && conteggi[conta] > 0 && <b className="conta">{conteggi[conta]}</b>}</a>;
                    })}
                  </React.Fragment>
                );
              })}
            </nav>
            <div className="side-foot">
              <div className="avatar">{iniziali(utente.nome)}</div>
              <div className="who"><b className="ellipsis">{utente.nome}</b><small>{RUOLI[utente.ruolo]}</small></div>
              <button onClick={cambiaTema} title={tema === 'scuro' ? 'Tema chiaro' : 'Tema scuro'}><Icona n={tema === 'scuro' ? 'sole' : 'luna'} s={17} /></button>
              <button onClick={esci} title="Esci"><Icona n="esci" s={17} /></button>
            </div>
          </aside>
          <div className="main">
            <header className="topbar">
              <button className="btn ghost icona" onClick={() => { setCompatta(!compatta); localStorage.setItem('nautilus:compatta', compatta ? '0' : '1'); }} aria-label="Riduci il menu"><Icona n="menu" /></button>
              <RicercaGlobale />
              <div className="grow" />
              {ctx.ha("diretta") && <a className="btn" href="#/agenda?nuovo=1"><Icona n="agenda" s={16} />Appuntamento</a>}
              {!ctx.ha("diretta") && <a className="btn" href="#/clienti?nuovo=1"><Icona n="clienti" s={16} />Cliente</a>}
              {!ctx.staff && ctx.ha('trattative') && <a className="btn primario" href="#/trattative?nuovo=1"><Icona n="piu" s={16} />Trattativa</a>}
              {ctx.staff && <a className="btn primario" href="#/documenti/nuovo?tipo=fattura"><Icona n="piu" s={16} />Fattura</a>}
            </header>
            <main className="content">{utente.deve_cambiare_password ? <CambioPassword onFatto={carica} /> : <Pagina rotta={rotta} />}</main>
          </div>
        </div>
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.tipo}`}><Icona n={t.tipo === 'errore' ? 'attenzione' : 'ok'} s={17} /><div>{t.testo}</div></div>)}
      </div>
      <Conferme richiesta={conferma} onRisposta={(r) => { conferma?.risolvi(r); setConferma(null); }} />
    </AppCtx.Provider>
  );
}

function CambioPassword({ onFatto }) {
  const [v, setV] = useState({ attuale: '', nuova: '', ripeti: '' });
  const [err, setErr] = useState('');
  const invia = async (e) => {
    e.preventDefault();
    if (v.nuova !== v.ripeti) return setErr('Le due password non coincidono');
    try { await post('/me/password', { attuale: v.attuale, nuova: v.nuova }); onFatto(); } catch (x) { setErr(x.message); }
  };
  return (
    <form className="card card-pad" style={{ maxWidth: 420, margin: '40px auto' }} onSubmit={invia}>
      <h2>Scegli la tua password</h2>
      <p className="muted">La password che ti hanno dato è temporanea: impostane una tua (almeno 8 caratteri).</p>
      <div className="col">
        <input className="input" type="password" placeholder="Password attuale" value={v.attuale} onChange={(e) => setV({ ...v, attuale: e.target.value })} autoFocus />
        <input className="input" type="password" placeholder="Nuova password" value={v.nuova} onChange={(e) => setV({ ...v, nuova: e.target.value })} />
        <input className="input" type="password" placeholder="Ripeti la nuova password" value={v.ripeti} onChange={(e) => setV({ ...v, ripeti: e.target.value })} />
        {err && <div className="field"><small className="err">{err}</small></div>}
        <button className="btn primario" type="submit">Salva password</button>
      </div>
    </form>
  );
}
