// Trattative per fase, da trascinare tra le colonne.
import React, { useEffect, useState } from 'react';
import { Btn, Campo, Caricamento, Input, Area, Modale, Scelta, SceltaCliente, Testata, useApp, useAzione, useConferma, useDati, vai } from '../ui.jsx';
import { del, post, put } from '../api.js';
import { FASI, data, euroTondo, oggiIso } from '../formato.js';

export default function Trattative({ query = {} }) {
  const [chiuse, setChiuse] = useState(false);
  const { dati, caricamento, ricarica, imposta } = useDati(`/trattative${chiuse ? '?chiuse=1' : ''}`);
  const [form, setForm] = useState(null);
  useEffect(() => { if (query.nuovo) { setForm({ ...(query.cliente ? { cliente_id: Number(query.cliente), cliente_nome: query.nome || '' } : {}) }); window.history.replaceState(null, '', '#/trattative'); } }, [query.nuovo]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sopra, setSopra] = useState(null);
  const [esegui] = useAzione();
  const sposta = async (id, fase) => {
    const t = dati.find((x) => x.id === id);
    if (!t || t.fase === fase) return;
    if (fase === 'persa') { setForm({ ...t, fase }); return; } // serve il motivo
    imposta((d) => d.map((x) => (x.id === id ? { ...x, fase } : x)));
    try { await esegui(() => put(`/trattative/${id}`, { fase })); } finally { ricarica(); }
  };
  if (caricamento && !dati) return <Caricamento />;
  const aperte = (dati || []).filter((t) => !['vinta', 'persa'].includes(t.fase));
  return (
    <>
      <Testata titolo="Trattative" sotto={`${aperte.length} aperte · ${euroTondo(aperte.reduce((s, t) => s + t.valore, 0))} in gioco · ponderato ${euroTondo(aperte.reduce((s, t) => s + (t.valore * t.probabilita) / 100, 0))}`}>
        <label className="check"><input type="checkbox" checked={chiuse} onChange={(e) => setChiuse(e.target.checked)} />Anche le chiuse da più di 30 giorni</label>
        <Btn v="primario" icona="piu" onClick={() => setForm({})}>Trattativa</Btn>
      </Testata>
      <div className="kanban">
        {FASI.map(([fase, titolo]) => {
          const carte = (dati || []).filter((t) => t.fase === fase);
          return (
            <div key={fase} className={`colonna ${sopra === fase ? 'sopra' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setSopra(fase); }} onDragLeave={() => setSopra(null)}
              onDrop={(e) => { e.preventDefault(); setSopra(null); sposta(Number(e.dataTransfer.getData('text/plain')), fase); }}>
              <div className="colonna-head"><b>{titolo} <span className="faint">{carte.length}</span></b><span className="small muted num">{euroTondo(carte.reduce((s, t) => s + t.valore, 0))}</span></div>
              {carte.map((t) => (
                <div key={t.id} className="carta" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))} onClick={() => vai(`/trattative/${t.id}`)}>
                  <b>{t.titolo}</b>
                  <div className="small muted ellipsis">{t.cliente_nome}</div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <span className="valore grow">{euroTondo(t.valore)}</span>
                    <span className="tiny muted">{t.probabilita}%</span>
                  </div>
                  {(t.chiusura_prevista || t.consulente_nome) && <div className="tiny faint" style={{ marginTop: 2 }}>{t.chiusura_prevista && <span style={{ color: t.chiusura_prevista < oggiIso() && !['vinta', 'persa'].includes(t.fase) ? 'var(--red)' : undefined }}>entro {data(t.chiusura_prevista)}</span>}{t.chiusura_prevista && t.consulente_nome && ' · '}{t.consulente_nome}</div>}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {form && <TrattativaForm t={form} onChiudi={() => setForm(null)} onFatto={(eliminata, nuova) => { setForm(null); if (nuova) vai(`/trattative/${nuova.id}`); else ricarica(); }} />}
    </>
  );
}

export function TrattativaForm({ t, onChiudi, onFatto }) {
  const { staff } = useApp();
  const conferma = useConferma();
  const { dati: cons } = useDati('/consulenti');
  const [v, setV] = useState({ titolo: '', valore: '', fase: 'nuova', cliente_id: null, cliente_nome: '', chiusura_prevista: '', consulente_id: '', motivo_perdita: '', note: '', ...t, probabilita: t.id ? t.probabilita : undefined });
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => {
    const corpo = { titolo: v.titolo, valore: v.valore, fase: v.fase, cliente_id: v.cliente_id, chiusura_prevista: v.chiusura_prevista || null, consulente_id: v.consulente_id || null, motivo_perdita: v.motivo_perdita, note: v.note, ...(v.probabilita !== undefined && v.probabilita !== '' ? { probabilita: v.probabilita } : {}) };
    const r = await esegui(() => (t.id ? put(`/trattative/${t.id}`, corpo) : post('/trattative', corpo)), 'Trattativa salvata');
    onFatto(false, t.id ? null : r);
  };
  const elimina = async () => { if (await conferma('Eliminare la trattativa?', { ok: 'Elimina', pericolo: true })) { await esegui(() => del(`/trattative/${t.id}`)); onFatto(true); } };
  return (
    <Modale titolo={t.id ? t.titolo : 'Nuova trattativa'} onChiudi={onChiudi} onInvia={salva} larghezza="largo"
      piede={<>
        {t.id && t.titolare !== false && <Btn v="ghost" icona="cestino" onClick={elimina} style={{ marginRight: 'auto' }}>Elimina</Btn>}
        <Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || !v.cliente_id}>Salva</button>
      </>}>
      <div className="form-grid">
        <Campo label="Cosa si vende" obbl className="c8"><Input value={v.titolo} onChange={set('titolo')} required autoFocus={!t.id} placeholder="Es. Impianto per la sede di Bergamo" /></Campo>
        <Campo label="Valore €" className="c4"><Input type="number" step="0.01" min="0" value={v.valore} onChange={set('valore')} /></Campo>
        <Campo label="Cliente" obbl className="c12"><SceltaCliente valore={v.cliente_id} nome={v.cliente_nome} onChange={(c) => setV({ ...v, cliente_id: c.id, cliente_nome: c.nome_visualizzato })} /></Campo>
        <Campo label="Fase" className="c4"><Scelta opzioni={FASI} value={v.fase} onChange={(e) => setV({ ...v, fase: e.target.value, probabilita: undefined })} /></Campo>
        <Campo label="Probabilità %" className="c4" hint="Vuoto = in base alla fase"><Input type="number" min="0" max="100" value={v.probabilita ?? ''} onChange={set('probabilita')} /></Campo>
        <Campo label="Chiusura prevista" className="c4"><Input type="date" value={v.chiusura_prevista || ''} onChange={set('chiusura_prevista')} /></Campo>
        {staff && <Campo label="Venditore" className="c6"><Scelta vuota="— nessuno —" opzioni={(cons || []).map((c) => [c.id, c.nome])} value={v.consulente_id || ''} onChange={set('consulente_id')} /></Campo>}
        {v.fase === 'persa' && <Campo label="Perché è persa" className="c6"><Input value={v.motivo_perdita} onChange={set('motivo_perdita')} placeholder="Prezzo, concorrenza, rimandato…" /></Campo>}
        <Campo label="Note" className="c12"><Area rows={3} value={v.note} onChange={set('note')} /></Campo>
      </div>
    </Modale>
  );
}
