import React, { useState } from 'react';
import Icona, { Marchio } from '../icone.jsx';
import { post } from '../api.js';

export const CANALI = [
  ['online', 'Vendita online', 'Abbonamenti, e-commerce o una piattaforma come Nyxa: clienti e pagamenti arrivano dal sito.', 'onda'],
  ['diretta', 'Vendita diretta con appuntamenti', 'Dimostrazioni e visite con consulenti, richiami post-vendita e provvigioni.', 'agenda'],
  ['trattative', 'Preventivi e trattative', 'Vendita ad aziende ed enti: preventivi, trattative per fase, conversione in fattura.', 'trattative'],
];

export function SceltaCanali({ valore, onChange }) {
  const cambia = (k) => onChange(valore.includes(k) ? valore.filter((x) => x !== k) : [...valore, k]);
  return (
    <div className="canali">
      {CANALI.map(([k, t, d, i]) => (
        <button type="button" key={k} className={`canale ${valore.includes(k) ? 'on' : ''}`} onClick={() => cambia(k)} aria-pressed={valore.includes(k)}>
          <span className="canale-ico"><Icona n={i} s={18} /></span>
          <span className="grow"><b>{t}</b><small>{d}</small></span>
          <span className="canale-spunta">{valore.includes(k) && <Icona n="ok" s={14} />}</span>
        </button>
      ))}
    </div>
  );
}

export default function Accesso({ primoAvvio, onEntrato }) {
  const [v, setV] = useState({ username: '', password: '', ripeti: '', nome: '', azienda: '' });
  const [canali, setCanali] = useState([]);
  const [passo, setPasso] = useState(1);
  const [err, setErr] = useState('');
  const [occupato, setOccupato] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });

  const invia = async (e) => {
    e.preventDefault();
    setErr('');
    if (primoAvvio && passo === 1) {
      if (!v.azienda.trim()) return setErr('Scrivi il nome dell\'azienda');
      if (!canali.length) return setErr('Scegli almeno un modo in cui vendete');
      return setPasso(2);
    }
    if (primoAvvio && v.password !== v.ripeti) return setErr('Le due password non coincidono');
    setOccupato(true);
    try {
      if (primoAvvio) await post('/setup', { username: v.username, password: v.password, nome: v.nome, azienda: v.azienda, canali });
      else await post('/login', { username: v.username, password: v.password });
      onEntrato();
    } catch (x) { setErr(x.message); } finally { setOccupato(false); }
  };

  return (
    <div className="accesso">
      <div className="accesso-arte">
        <div className="row" style={{ gap: 12 }}><Marchio s={38} /><b style={{ color: '#fff', fontSize: 20, letterSpacing: '.02em' }}>Nautilus</b></div>
        <div>
          <h1>Clienti, vendite e fatture elettroniche in un posto solo.</h1>
          <p>Gira su questo computer: le fatture partono da sole verso lo SdI, quelle dei fornitori arrivano qui e i bonifici si abbinano da soli.</p>
        </div>
        <svg className="spirale" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 12a20 20 0 1 0 20 20c0-6-4.5-10.5-10-10.5S32 26 32 31.5a5.5 5.5 0 0 0 11 0" fill="none" stroke="#5fd4cf" strokeWidth="2" /></svg>
        <small style={{ color: '#6f8ca0' }}>I dati restano nella cartella «dati» di questo computer.</small>
      </div>
      <div className="accesso-form">
        <form className="card" onSubmit={invia}>
          {primoAvvio && <div className="passi"><span className={passo === 1 ? 'on' : 'fatto'}>1 · L'azienda</span><span className={passo === 2 ? 'on' : ''}>2 · Il tuo accesso</span></div>}
          <h2>{!primoAvvio ? 'Accedi' : passo === 1 ? 'Benvenuto in Nautilus' : 'Crea il tuo accesso'}</h2>
          <p className="muted" style={{ marginTop: 4 }}>{!primoAvvio ? 'Entra con il tuo nome utente.' : passo === 1 ? 'Dicci come vende la tua azienda: Nautilus mostra solo quello che ti serve. Potrai cambiarlo nelle impostazioni.' : 'Sarai l\'amministratore: colleghi e consulenti si aggiungono dopo.'}</p>
          <div className="col" style={{ gap: 12, marginTop: 16 }}>
            {primoAvvio && passo === 1 ? (
              <>
                <label className="field"><span>Nome dell'azienda</span><input className="input" value={v.azienda} onChange={set('azienda')} placeholder="Es. Rossi S.r.l." autoFocus /></label>
                <div className="field"><span>Come vendete? <small className="faint" style={{ fontWeight: 400 }}>(anche più di uno)</small></span><SceltaCanali valore={canali} onChange={setCanali} /></div>
              </>
            ) : (
              <>
                {primoAvvio && <label className="field"><span>Il tuo nome</span><input className="input" value={v.nome} onChange={set('nome')} placeholder="Es. Lorenzo" autoFocus /></label>}
                <label className="field"><span>Nome utente</span><input className="input" value={v.username} onChange={set('username')} autoComplete="username" autoFocus={!primoAvvio} required /></label>
                <label className="field"><span>Password</span><input className="input" type="password" value={v.password} onChange={set('password')} autoComplete={primoAvvio ? 'new-password' : 'current-password'} required />{primoAvvio && <small className="hint">Almeno 8 caratteri</small>}</label>
                {primoAvvio && <label className="field"><span>Ripeti la password</span><input className="input" type="password" value={v.ripeti} onChange={set('ripeti')} autoComplete="new-password" required /></label>}
              </>
            )}
            {err && <div className="avviso-box rosso">{err}</div>}
            <div className="row">
              {primoAvvio && passo === 2 && <button type="button" className="btn" onClick={() => { setErr(''); setPasso(1); }} style={{ height: 40 }}>Indietro</button>}
              <button className="btn primario grow" type="submit" disabled={occupato} style={{ height: 40, justifyContent: 'center' }}>{occupato ? <span className="spinner" /> : !primoAvvio ? 'Accedi' : passo === 1 ? 'Avanti' : 'Crea e inizia'}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
