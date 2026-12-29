import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Badge, BadgeDa, Btn, Caricamento, Scelta, Testata, Vuoto, useApp, useDati, vai } from '../ui.jsx';
import { scarica } from '../api.js';
import { STATI_CLIENTE, TIPI_CLIENTE, euroTondo, iniziali, relativo } from '../formato.js';
import ClienteForm from './ClienteForm.jsx';

export default function Clienti({ query = {} }) {
  const { staff, ha } = useApp();
  const diretta = ha('diretta');
  const [f, setF] = useState({ q: query.q || '', stato: query.stato || '', tipo: '', tag: '', ordine: query.ordine || 'nome', da_ricontattare: '', dati_incompleti: '' });
  const [q, setQ] = useState(f.q);
  const [nuovo, setNuovo] = useState(query.nuovo === '1');
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, q })), 220); return () => clearTimeout(t); }, [q]);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { dati, caricamento, ricarica } = useDati(`/clienti?${qs}`);
  const { dati: tags } = useDati('/clienti/tag');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const chip = (k, t) => <button className={`chip ${f[k] ? 'on' : ''}`} onClick={() => set(k, f[k] ? '' : '1')}>{t}</button>;

  return (
    <>
      <Testata titolo="Clienti" sotto={dati ? `${dati.totale} in anagrafica` : ' '}>
        {staff && <Btn icona="scarica" onClick={() => scarica(`/clienti/export.csv?${qs}`, 'clienti.csv')}>Esporta CSV</Btn>}
        <Btn v="primario" icona="piu" onClick={() => setNuovo(true)}>Nuovo cliente</Btn>
      </Testata>
      <div className="filtri">
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Nome, P.IVA, codice fiscale, telefono, comune…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
        <Scelta vuota="Tutti gli stati" opzioni={STATI_CLIENTE} value={f.stato} onChange={(e) => set('stato', e.target.value)} />
        <Scelta vuota="Tutti i tipi" opzioni={TIPI_CLIENTE} value={f.tipo} onChange={(e) => set('tipo', e.target.value)} />
        {tags?.length > 0 && <Scelta vuota="Etichetta" opzioni={tags.map((t) => [t.tag, `${t.tag} (${t.n})`])} value={f.tag} onChange={(e) => set('tag', e.target.value)} />}
        <Scelta opzioni={[['nome', 'Per nome'], ['recenti', 'Ultimi inseriti'], ['ultimo_contatto', 'Ultimo contatto'], ['fatturato', 'Per fatturato']]} value={f.ordine} onChange={(e) => set('ordine', e.target.value)} />
        {chip('da_ricontattare', 'Da ricontattare')}
        {chip('dati_incompleti', 'Dati incompleti')}
      </div>
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati?.clienti.length ? (
          <Vuoto icona="clienti" titolo="Nessun cliente">{f.q ? 'Nessun risultato per questa ricerca.' : 'Aggiungi il primo cliente o importa un\'anagrafica in CSV (Ricezione).'}</Vuoto>
        ) : (
          <table className="tabella">
            <thead><tr><th>Cliente</th><th>Contatti</th><th>Stato</th>{diretta && <th>Consulente</th>}{staff && <th className="num">Fatturato</th>}<th>Ultimo contatto</th></tr></thead>
            <tbody>
              {dati.clienti.map((c) => (
                <tr key={c.id} className="cliccabile" onClick={() => vai(`/clienti/${c.id}`)}>
                  <td><div className="row"><span className={`monogramma ${c.tipo}`}>{iniziali(c.nome_visualizzato)}</span><div><b>{c.nome_visualizzato}</b><div className="tiny muted">{[c.codice, c.comune && `${c.comune}${c.provincia ? ` (${c.provincia})` : ''}`, c.partita_iva ? `P.IVA ${c.partita_iva}` : c.codice_fiscale].filter(Boolean).join(' · ')}</div></div></div></td>
                  <td className="small">{c.cellulare || c.telefono || <span className="faint">—</span>}<div className="tiny muted ellipsis" style={{ maxWidth: 220 }}>{c.email}</div></td>
                  <td><BadgeDa mappa={STATI_CLIENTE} v={c.stato} />{c.nyxa_id && <> <span className="badge acqua nodot">Online</span></>}{c.tag && <div className="tiny faint" style={{ marginTop: 3 }}>{c.tag}</div>}</td>
                  {diretta && <td className="small">{c.consulente_nome || <span className="faint">—</span>}</td>}
                  {staff && <td className="num">{c.fatturato ? euroTondo(c.fatturato) : <span className="faint">—</span>}{c.scaduto > 0 && <div><Badge c="rosso">{euroTondo(c.scaduto)} scaduti</Badge></div>}</td>}
                  <td className="small muted">{c.ultimo_contatto ? relativo(c.ultimo_contatto) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {nuovo && <ClienteForm onChiudi={() => setNuovo(false)} onSalvato={(c) => { setNuovo(false); if (c) vai(`/clienti/${c.id}`); else ricarica(); }} />}
    </>
  );
}
