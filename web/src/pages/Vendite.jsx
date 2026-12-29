// Vendite: risultati dei venditori, prove complete o mancanti, dimostrazioni da chiudere, link personale.
import React, { useState } from 'react';
import { Badge, Btn, Caricamento, Card, Input, Scelta, Tabs, Testata, Vuoto, useApp, useDati, vai } from '../ui.jsx';
import { data, euro, euroTondo } from '../formato.js';
import { ESITI_PROVA, Passi, TIPI_PROVA, copia } from './Trattativa.jsx';

export default function Vendite() {
  const { staff, toast } = useApp();
  const anno = new Date().getFullYear();
  const [f, setF] = useState({ dal: `${anno}-01-01`, al: `${anno}-12-31`, consulente_id: '' });
  const [vista, setVista] = useState('vendite');
  const [mancanti, setMancanti] = useState(false);
  const { dati: cons } = useDati(staff ? '/consulenti' : null);
  const { dati: r, caricamento } = useDati(`/vendite?${new URLSearchParams(f)}`);
  if (!r) return caricamento ? <Caricamento /> : null;
  const k = r.kpi;
  const vendite = r.vendite.filter((v) => !mancanti || v.passi.some((p) => !p.fatto));
  return (
    <>
      <Testata titolo="Vendite" sotto="Risultati, prove di vendita e dimostrazioni">
        {staff && <Scelta aria-label="Venditore" vuota="Tutti i venditori" opzioni={(cons || []).map((c) => [c.id, c.nome])} value={f.consulente_id} onChange={(e) => setF({ ...f, consulente_id: e.target.value })} />}
        <Input aria-label="Dal" type="date" value={f.dal} onChange={(e) => setF({ ...f, dal: e.target.value })} /><Input aria-label="Al" type="date" value={f.al} onChange={(e) => setF({ ...f, al: e.target.value })} />
      </Testata>
      {r.link && <div className="card card-pad mb row-wrap"><div className="grow"><b>Il tuo link per vendere NYXA fino a 500 postazioni</b><div className="small muted" style={{ overflowWrap: 'anywhere' }}>{r.link.url}</div><div className="tiny muted">Il cliente si iscrive e paga da solo; la vendita arriva qui a tuo nome.</div></div><Btn icona="copia" onClick={() => copia(r.link.url, toast)}>Copia</Btn></div>}
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Venduto</div><div className="val">{euroTondo(k.venduto)}</div><div className="sotto">{k.vinte} {k.vinte === 1 ? 'vendita' : 'vendite'}</div></div>
        <div className="card kpi"><div className="etich">Conversione</div><div className="val">{k.conversione}%</div><div className="sotto">{k.perse} perse</div></div>
        <div className="card kpi"><div className="etich">In gioco</div><div className="val">{euroTondo(k.in_gioco)}</div><div className="sotto">{k.aperte} aperte · ponderato {euroTondo(k.ponderato)}</div></div>
        <div className={`card kpi ${k.incomplete ? 'avviso' : ''}`}><div className="etich">Prove incomplete</div><div className="val">{k.incomplete}</div><div className="sotto">vendite a cui manca un passaggio</div></div>
      </div>
      <div className="row-wrap mb"><Tabs valore={vista} onChange={setVista} voci={[['vendite', 'Vendite'], ['dimostrazioni', 'Dimostrazioni e prove'], ...(staff ? [['venditori', 'Per venditore']] : [])]} />
        {vista === 'vendite' && <label className="check"><input type="checkbox" checked={mancanti} onChange={(e) => setMancanti(e.target.checked)} />Solo con prove mancanti</label>}</div>
      <Card pad={false}>
        {vista === 'vendite' && (!vendite.length ? <Vuoto icona="stella" titolo={mancanti ? 'Nessuna prova mancante' : 'Nessuna vendita nel periodo'} /> : (
          <table className="tabella"><thead><tr><th>Vendita</th><th>Venditore</th><th className="num">Valore</th><th>Prove</th><th>Chiusa</th></tr></thead><tbody>{vendite.map((v) => (
            <tr key={v.id} className="cliccabile" onClick={() => vai(`/trattative/${v.id}`)}><td><b>{v.titolo}</b><div className="tiny muted">{v.cliente_nome}{v.canale === 'indiretta' && ' · dal link'}</div></td><td>{v.consulente_nome || '—'}</td><td className="num"><b>{euro(v.valore)}</b></td><td><Passi passi={v.passi} /></td><td className="nowrap small">{data(v.vinta_il)}</td></tr>
          ))}</tbody></table>
        ))}
        {vista === 'dimostrazioni' && (!r.dimostrazioni.length ? <Vuoto icona="occhio" titolo="Nessuna dimostrazione">Si aggiungono dalla trattativa, tra le prove di vendita.</Vuoto> : (
          <table className="tabella"><thead><tr><th>Quando</th><th>Cosa</th><th>Cliente</th><th>Venditore</th><th>Esito</th></tr></thead><tbody>{r.dimostrazioni.map((d) => (
            <tr key={d.id} className="cliccabile" onClick={() => vai(`/trattative/${d.trattativa_id}`)}><td className="nowrap small">{data(d.quando)}</td><td><b>{d.titolo}</b><div className="tiny muted">{TIPI_PROVA[d.tipo]}</div></td><td>{d.cliente_nome}<div className="tiny muted">{d.trattativa}</div></td><td>{d.consulente_nome || '—'}</td><td><Badge c={ESITI_PROVA[d.esito][1]}>{ESITI_PROVA[d.esito][0]}</Badge></td></tr>
          ))}</tbody></table>
        ))}
        {vista === 'venditori' && (!r.venditori.length ? <Vuoto icona="rete" titolo="Ancora nessun risultato" /> : (
          <table className="tabella"><thead><tr><th>Venditore</th><th className="num">Vendite</th><th className="num">Dal link</th><th className="num">Venduto</th><th className="num">Aperte</th><th className="num">In gioco</th></tr></thead><tbody>{r.venditori.map((v) => (
            <tr key={v.consulente_id || 0}><td><b>{v.nome}</b></td><td className="num">{v.vinte}</td><td className="num">{v.indirette}</td><td className="num"><b>{euro(v.venduto)}</b></td><td className="num">{v.aperte}</td><td className="num">{euro(v.in_gioco)}</td></tr>
          ))}</tbody></table>
        ))}
      </Card>
    </>
  );
}
