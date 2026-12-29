// Abbonamenti dei privati e contratti delle aziende (da Nyxa), registro dei pagamenti online.
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Avviso, Badge, Btn, Caricamento, Scelta, Tabs, Testata, Vuoto, useApp, useAzione, useDati, vai } from '../ui.jsx';
import { post, scarica } from '../api.js';
import { data, euro, relativo } from '../formato.js';
import { FinestraSollecito } from './Solleciti.jsx';
import { NuovoPrivato } from './PrivatoNyxa.jsx';

export const PIANI = { base: 'Base', completo: 'Completo', totale: 'Totale', famiglia: 'Famiglia', pillole: 'MicroFlash (invitato)', business: 'NYXA Business' };
export const STATI_ABB = {
  active: ['Attivo', 'verde'], past_due: ['Pagamento non riuscito', 'rosso'], pending_payment: ['In attesa del primo pagamento', 'ambra'],
  paused: ['In pausa', 'grigio'], cancelled: ['Disdetto', 'grigio'], suspended: ['Sospeso', 'rosso'], left: ['Uscito', 'grigio'],
};
export const STATI_PAG = { paid: ['Incassato', 'verde'], pending: ['In attesa', 'ambra'], failed: ['Non riuscito', 'rosso'], refunded: ['Rimborsato', 'grigio'], cancelled: ['Annullato', 'grigio'] };
const periodo = (p) => (p === 'annual' ? 'annuale' : /^\d+y$/.test(p || '') ? `${parseInt(p, 10)} anni` : 'mensile');

export default function Abbonamenti({ query = {} }) {
  const [vista, setVista] = useState(query.vista || 'abbonati');
  const [nuovo, setNuovo] = useState(false);
  const [giro, setGiro] = useState(0);
  return (
    <>
      <Testata titolo="Abbonamenti" sotto="Privati abbonati e contratti delle aziende su Nyxa, pagamenti online (Stripe)">
        <Btn icona="aggiorna" onClick={() => vai('/impostazioni/nyxa')}>Connettore Nyxa</Btn>
        <Btn v="primario" icona="piu" onClick={() => setNuovo(true)}>Nuovo abbonato</Btn>
      </Testata>
      {nuovo && <NuovoPrivato onChiudi={() => { setNuovo(false); setGiro((g) => g + 1); }} />}
      <div className="row-wrap mb"><Tabs valore={vista} onChange={setVista} voci={[['abbonati', 'Abbonati'], ['pagamenti', 'Pagamenti online']]} /></div>
      {vista === 'abbonati' ? <Abbonati stato={query.stato} key={giro} /> : <Pagamenti />}
    </>
  );
}

function Abbonati({ stato: iniziale }) {
  const [stato, setStato] = useState(iniziale || '');
  const [tipo, setTipo] = useState('');
  const [q, setQ] = useState(''); const [qq, setQq] = useState('');
  useEffect(() => { const t = setTimeout(() => setQq(q), 250); return () => clearTimeout(t); }, [q]);
  const { dati, caricamento, ricarica } = useDati(`/abbonamenti?stato=${stato}&tipo=${tipo}&q=${encodeURIComponent(qq)}`);
  const [sollecito, setSollecito] = useState(null);
  if (!dati) return caricamento ? <Caricamento /> : null;
  const k = dati.kpi;
  return (
    <>
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Ricavo ricorrente mensile</div><div className="val">{euro(k.mrr)}</div><div className="sotto">{euro(k.mrr_privati)} privati · {euro(k.mrr_aziende)} aziende · {euro(k.arr)} l'anno</div></div>
        <div className="card kpi"><div className="etich">Abbonati attivi</div><div className="val">{k.attivi}</div><div className="sotto">{k.in_disdetta ? `${k.in_disdetta} con disdetta a fine periodo` : 'tutti con rinnovo automatico'}</div></div>
        <div className={`card kpi ${k.in_sospeso ? 'pericolo' : ''}`}><div className="etich">Pagamenti in sospeso</div><div className="val">{k.in_sospeso}</div><div className="sotto">{euro(k.in_sospeso_importo)} da incassare</div></div>
        <div className="card kpi"><div className="etich">Ultimi 30 giorni</div><div className="val">+{k.nuovi_30gg} <span className="muted" style={{ fontSize: 18 }}>/ −{k.disdetti_30gg}</span></div><div className="sotto">nuovi / disdetti</div></div>
      </div>
      {k.termini_disdetta_vicini > 0 && stato !== 'termine' && (
        <div className="mb"><Avviso tipo="ambra">{k.termini_disdetta_vicini === 1 ? 'Un contratto aziendale ha' : `${k.termini_disdetta_vicini} contratti aziendali hanno`} il termine di disdetta nei prossimi 90 giorni (6 mesi prima della scadenza): dopo quella data si rinnovano per un altro periodo. NYXA non avvisa il cliente (Termini C.5). <a href="#" onClick={(e) => { e.preventDefault(); setStato('termine'); }}>Vedi quali</a></Avviso></div>
      )}
      {k.per_piano?.length > 0 && (
        <div className="card card-pad mb row-wrap" style={{ gap: 22 }}>
          {k.per_piano.map((p) => <div key={`${p.piano}${p.periodo}`}><div className="tiny muted">{PIANI[p.piano] || p.piano} {periodo(p.periodo)}</div><b>{p.abbonati}</b> <span className="small muted">· {euro(p.mrr)}/mese</span></div>)}
        </div>
      )}
      <div className="filtri">
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Nome, email, codice fiscale…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Scelta value={tipo} onChange={(e) => setTipo(e.target.value)} vuota="Privati e aziende" opzioni={[['privato', 'Solo privati'], ['azienda', 'Solo aziende']]} style={{ width: 180 }} />
        <Scelta value={stato} onChange={(e) => setStato(e.target.value)} vuota="Tutti" opzioni={[['attivi', 'Attivi'], ['sospesi', 'Pagamento in sospeso'], ['disdetta', 'In disdetta'], ['termine', 'Termine di disdetta entro 90 giorni'], ['chiusi', 'Chiusi o in pausa']]} style={{ width: 240 }} />
      </div>
      <div className="card">
        {!dati.abbonamenti.length ? <Vuoto icona="ripeti" titolo="Nessun abbonamento">Attiva il connettore Nyxa e sincronizza: i privati che pagano e le aziende con un contratto arrivano qui.</Vuoto> : (
          <div className="tabella-wrap"><table className="tabella">
            <thead><tr><th>Cliente</th><th>Variante</th><th className="num">Prezzo</th><th>Stato</th><th>Rinnovo / scadenza</th><th className="num">Pagato in tutto</th><th>Ultimo sollecito</th><th /></tr></thead>
            <tbody>{dati.abbonamenti.map((a) => {
              const sospeso = ['past_due', 'pending_payment'].includes(a.stato);
              return (
                <tr key={a.id}>
                  <td><a href={`#/clienti/${a.cliente_id}`}><b>{a.cliente_nome}</b></a><div className="tiny muted">{a.email}</div></td>
                  <td>{PIANI[a.piano] || a.piano} <span className="small muted">{periodo(a.periodo)}</span>{a.tipo === 'azienda' ? <div className="tiny muted">{[a.tipo_prezzo, a.metodo === 'transfer' ? 'bonifico' : a.metodo === 'card' ? 'carta' : ''].filter(Boolean).join(' · ')}</div> : a.tipo_prezzo && a.tipo_prezzo !== 'standard' ? <div className="tiny muted">prezzo {a.tipo_prezzo}</div> : null}</td>
                  <td className="num">{euro(a.prezzo)}</td>
                  <td><Badge c={(STATI_ABB[a.stato] || [])[1] || 'grigio'}>{(STATI_ABB[a.stato] || [a.stato])[0]}</Badge>{a.stato === 'active' && !a.rinnovo_auto && <div className="tiny muted">non si rinnova</div>}</td>
                  <td className="small">
                    {sospeso && a.in_ritardo_dal ? <><span style={{ color: 'var(--red)' }}>scaduto {relativo(a.in_ritardo_dal)}</span>{a.chiusura_il && <div className="tiny muted">chiusura il {data(a.chiusura_il)}{a.prossimo_tentativo ? ` · nuovo addebito ${data(a.prossimo_tentativo)}` : ''}</div>}</>
                      : a.prossimo_rinnovo ? <>{data(a.prossimo_rinnovo)} <span className="muted">· {euro(a.prossimo_importo)}</span>
                        {a.tipo === 'azienda' && (a.rinnovo_auto ? (a.termine_disdetta && <div className="tiny muted">disdetta entro il {data(a.termine_disdetta)}</div>) : <div className="tiny muted">disdetto: termina il {data(a.chiusura_il || a.prossimo_rinnovo)}</div>)}</>
                        : a.pagato_fino ? <>fino al {data(a.pagato_fino)}</> : '—'}
                  </td>
                  <td className="num">{euro(a.pagato_totale)}</td>
                  <td className="small">{a.ultimo_sollecito_il ? relativo(a.ultimo_sollecito_il) : <span className="faint">—</span>}</td>
                  <td className="right">{sospeso && a.tipo !== 'azienda' && <Btn sm icona="campana" onClick={() => setSollecito({ tipo: 'abbonamento', abbonamento_id: a.id, cliente_nome: a.cliente_nome, residuo: a.prezzo, via_nyxa: true })}>Sollecita</Btn>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </div>
      {sollecito && <FinestraSollecito voce={sollecito} onChiudi={() => setSollecito(null)} onFatto={() => { setSollecito(null); ricarica(); }} />}
    </>
  );
}

function Pagamenti() {
  const anno = new Date().getFullYear();
  const [f, setF] = useState({ dal: `${anno}-01-01`, al: '', stato: '', soggetto: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { dati, caricamento } = useDati(`/pagamenti-online?${qs}`);
  const [esegui, occupato] = useAzione();
  const { toast } = useApp();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const righe = dati || [];
  const incassato = righe.filter((p) => p.stato === 'paid').reduce((t, p) => t + p.importo, 0);
  const fattura = async (p) => {
    const d = await esegui(() => post(`/pagamenti-online/${p.id}/fattura`, {}));
    toast('Fattura in bozza creata: controllala ed emettila');
    vai(`/documenti/${d.id}`);
  };
  return (
    <>
      <div className="filtri">
        <input className="input" type="date" value={f.dal} onChange={set('dal')} style={{ width: 160 }} title="Dal" />
        <span className="muted">→</span>
        <input className="input" type="date" value={f.al} onChange={set('al')} style={{ width: 160 }} title="Al" />
        <Scelta value={f.stato} onChange={set('stato')} vuota="Ogni stato" opzioni={Object.fromEntries(Object.entries(STATI_PAG).map(([k, v]) => [k, v[0]]))} style={{ width: 160 }} />
        <Scelta value={f.soggetto} onChange={set('soggetto')} vuota="Privati e aziende" opzioni={[['private', 'Privati'], ['company', 'Aziende']]} style={{ width: 170 }} />
        <div className="grow" />
        <Btn icona="scarica" onClick={() => scarica(`/pagamenti-online.csv?dal=${f.dal}&al=${f.al}`)}>Registro incassi CSV</Btn>
      </div>
      <Avviso>Ogni pagamento dei privati riceve la sua fattura da solo, con l'IVA scorporata; se manca l'indirizzo, resta in bozza finché il cliente non lo aggiunge su Nyxa. Un rimborso genera la nota di credito. Nel registro CSV la colonna «Fattura» dice quali incassi sono già fatturati: quelli non vanno anche tra i corrispettivi.</Avviso>
      <div className="card mt">
        {caricamento && !dati ? <Caricamento /> : !righe.length ? <Vuoto icona="cassa" titolo="Nessun pagamento">Nessun pagamento online nel periodo.</Vuoto> : (
          <>
            <table className="tabella"><thead><tr><th>Data</th><th>Cliente</th><th>Cosa</th><th>Riferimento</th><th>Stato</th><th className="num">Importo</th><th>Fattura</th></tr></thead>
              <tbody>{righe.map((p) => (
                <tr key={p.id}>
                  <td className="nowrap">{data(p.pagato_il || p.creato_il)}</td>
                  <td>{p.cliente_id ? <a href={`#/clienti/${p.cliente_id}`}>{p.cliente_nome}</a> : <span className="faint">non collegato</span>}<div className="tiny muted">{p.soggetto === 'company' ? 'Azienda' : 'Privato'}</div></td>
                  <td>{p.descrizione}</td>
                  <td className="small mono">{p.riferimento || '—'}</td>
                  <td><Badge c={(STATI_PAG[p.stato] || [])[1] || 'grigio'}>{(STATI_PAG[p.stato] || [p.stato])[0]}</Badge></td>
                  <td className="num"><b>{euro(p.importo)}</b></td>
                  <td>{p.documento_id ? <a href={`#/documenti/${p.documento_id}`}>{p.documento_numero ? `n. ${p.documento_numero}${p.documento_sezionale ? '/' + p.documento_sezionale : ''}` : 'bozza'}</a>
                    : p.stato === 'paid' && p.cliente_id ? <Btn sm v="ghost" icona="documenti" disabled={occupato} onClick={() => fattura(p)}>Fai la fattura</Btn> : <span className="faint">—</span>}</td>
                </tr>
              ))}</tbody>
            </table>
            <div className="row" style={{ padding: '10px 16px', borderTop: '1px solid var(--line)' }}><span className="small muted grow">{righe.length} pagamenti</span><span className="small">Incassato nel filtro: <b>{euro(incassato)}</b></span></div>
          </>
        )}
      </div>
    </>
  );
}
