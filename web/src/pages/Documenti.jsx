// Elenco documenti di vendita. Le fatture vanno allo SdI da sole (server/lib/sdi.js): qui si vede cosa si è fermato e perché.
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Avviso, Badge, BadgeDa, Btn, Caricamento, Scelta, Tabs, Testata, Vuoto, useApp, useAzione, useDati, vai } from '../ui.jsx';
import { post, scarica } from '../api.js';
import { STATI_DOC, STATI_SDI, TIPI_DOC, data, euro, numeroDoc } from '../formato.js';

export default function Documenti({ query = {} }) {
  const anno = new Date().getFullYear();
  const [tipo, setTipo] = useState(query.tipo || '');
  const [f, setF] = useState({ q: '', stato: query.stato || '', stato_sdi: query.stato_sdi || '', dal: query.stato_sdi || query.stato ? '' : `${anno}-01-01`, al: '' });
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, q })), 250); return () => clearTimeout(t); }, [q]);
  const qs = new URLSearchParams(Object.entries({ ...f, tipo }).filter(([, v]) => v)).toString();
  const { dati, caricamento, ricarica } = useDati(`/documenti?${qs}`);
  const { dati: sdi, ricarica: ricaricaSdi } = useDati('/sdi/da-sistemare');
  const [esegui, occupato] = useAzione();
  const { toast } = useApp();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const aggiorna = async () => {
    const e = await esegui(() => post('/sdi/giro'));
    const fatto = [e.emesse && `${e.emesse} emesse`, e.inviate && `${e.inviate} inviate allo SdI`, e.aggiornate && `${e.aggiornate} esiti nuovi`, e.importate && `${e.importate} fatture di fornitori`].filter(Boolean);
    toast(e.errori.length ? e.errori[0] : fatto.length ? fatto.join(', ') : 'Nessuna novità dallo SdI', e.errori.length ? 'errore' : undefined);
    ricarica(); ricaricaSdi();
  };
  const tot = (dati || []).filter((d) => d.stato !== 'bozza' && d.stato !== 'annullato').reduce((t, d) => ({ imp: t.imp + (d.tipo === 'nota_credito' ? -d.imponibile : d.imponibile), tot: t.tot + (d.tipo === 'nota_credito' ? -d.totale : d.totale) }), { imp: 0, tot: 0 });

  return (
    <>
      <Testata titolo="Documenti" sotto="Fatture, note di credito, preventivi e proforma">
        <Btn icona="scarica" onClick={() => scarica(`/report/documenti.csv?dal=${f.dal || ''}&al=${f.al || ''}`)}>Registro CSV</Btn>
        {sdi?.attivo && <Btn icona="aggiorna" onClick={aggiorna} disabled={occupato}>Aggiorna SdI</Btn>}
        <Btn icona="documenti" onClick={() => vai('/documenti/nuovo?tipo=preventivo')}>Preventivo</Btn>
        <Btn v="primario" icona="piu" onClick={() => vai('/documenti/nuovo?tipo=fattura')}>Fattura</Btn>
      </Testata>

      {sdi && <DaSistemare sdi={sdi} onFatto={ricaricaSdi} />}

      <div className="row-wrap mb">
        <Tabs valore={tipo} onChange={setTipo} voci={[['', 'Tutti'], ['fattura', 'Fatture'], ['nota_credito', 'Note di credito'], ['preventivo', 'Preventivi'], ['proforma', 'Proforma']]} />
      </div>
      <div className="filtri">
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Cliente, numero, causale…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Scelta vuota="Ogni stato" opzioni={STATI_DOC} value={f.stato} onChange={set('stato')} />
        <Scelta vuota="Ogni stato SdI" opzioni={Object.fromEntries(Object.entries(STATI_SDI).filter(([k]) => k !== 'non_applicabile'))} value={f.stato_sdi} onChange={set('stato_sdi')} />
        <input className="input" type="date" value={f.dal} onChange={set('dal')} style={{ width: 160 }} title="Dal" />
        <span className="muted">→</span>
        <input className="input" type="date" value={f.al} onChange={set('al')} style={{ width: 160 }} title="Al" />
      </div>

      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati?.length ? <Vuoto icona="documenti" titolo="Nessun documento">Crea una fattura o un preventivo, oppure cambia i filtri.</Vuoto> : (
          <>
            <table className="tabella">
              <thead><tr>
                <th>Documento</th><th>Data</th><th>Cliente</th><th>Stato</th><th>SdI</th><th className="num">Imponibile</th><th className="num">Totale</th><th className="num">Da incassare</th>
              </tr></thead>
              <tbody>
                {dati.map((d) => (
                  <tr key={d.id} className="cliccabile" onClick={() => vai(`/documenti/${d.id}`)}>
                    <td className="nowrap"><b>{TIPI_DOC[d.tipo]}</b> <span className={d.numero == null ? 'faint' : ''}>{numeroDoc(d)}</span>{d.da_nyxa ? <> <Badge c="acqua" nodot>Online</Badge></> : null}</td>
                    <td className="nowrap">{data(d.data)}</td>
                    <td className="ellipsis" style={{ maxWidth: 260 }}>{d.cliente_nome || <span className="faint">—</span>}</td>
                    <td><BadgeDa mappa={STATI_DOC} v={d.stato} /></td>
                    <td>{d.stato_sdi !== 'non_applicabile' && d.stato !== 'bozza' ? <span title={d.sdi_errore || d.sdi_messaggio || undefined}><BadgeDa mappa={STATI_SDI} v={d.stato_sdi} />{d.sdi_errore && <div className="tiny muted">invio non riuscito</div>}</span> : <span className="faint">—</span>}</td>
                    <td className="num">{euro(d.imponibile)}</td>
                    <td className="num"><b>{euro(d.totale)}</b></td>
                    <td className="num">{d.residuo > 0 ? euro(d.residuo) : <span className="faint">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row" style={{ padding: '10px 16px', borderTop: '1px solid var(--line)' }}>
              <span className="small muted grow">{dati.length} documenti</span>
              <span className="small">Emessi nel filtro: imponibile <b>{euro(tot.imp)}</b> · totale <b>{euro(tot.tot)}</b></span>
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** Quello che il lavoro automatico non ha potuto fare, con il motivo. */
function DaSistemare({ sdi, onFatto }) {
  const [esegui, occupato] = useAzione();
  const [tutte, setTutte] = useState(false);
  if (!sdi.attivo) return <div className="mb"><Avviso>Le fatture non partono per lo SdI: collega <a href="#/impostazioni/sibill">Sibill</a> per inviarle e ricevere quelle dei fornitori.</Avviso></div>;
  const voci = [
    ...sdi.scartate.map((d) => [d, d.stato_sdi === 'scartato' ? 'Scartata' : 'Rifiutata', 'rosso', d.sdi_errore || d.sdi_messaggio || 'Apri la fattura per correggerla e rimandarla']),
    ...sdi.non_inviate.map((d) => [d, 'Non inviata', 'rosso', d.sdi_errore]),
    ...sdi.ferme.map((d) => [d, d.automatico_fermo ? 'Fermata da te' : 'Ferma in bozza', 'ambra', d.automatico_fermo ? 'Non si emette da sola finché non la fai ripartire' : d.automatico_motivo]),
    ...sdi.a_mano.map((d) => [d, 'Da inviare a mano', 'grigio', d.automatico_fermo ? 'Fermata da te' : sdi.automatico ? 'Emessa prima di accendere l\'invio automatico: se non l\'hai già mandata con un altro programma, inviala dalla sua pagina' : 'L\'invio automatico è spento']),
  ];
  const aPosto = async (p) => { await esegui(() => post(`/pagamenti-online/${p.id}/fatturato`), 'Pagamento a posto'); onFatto(); };
  const fattura = async (p) => { const d = await esegui(() => post(`/pagamenti-online/${p.id}/fattura`, {})); vai(`/documenti/${d.id}`); };
  const posta = sdi.automatico && !sdi.posta && <div className="mb"><Avviso tipo="ambra">Le fatture partono, ma i clienti non ricevono il PDF e tu non ricevi avvisi: configura la posta in <a href="#/impostazioni/email">Impostazioni → Email</a>.</Avviso></div>;
  if (!voci.length && !sdi.pagamenti.length) return posta || sdi.ultimo_errore ? <>{posta}{sdi.ultimo_errore && <div className="mb"><Avviso tipo="ambra">Ultimo controllo dello SdI: {sdi.ultimo_errore}</Avviso></div>}</> : null;
  const viste = tutte ? voci : voci.slice(0, 5);
  return (<>{posta}
    <div className="card mb">
      <div className="card-head"><h3>Da sistemare ({voci.length + sdi.pagamenti.length})</h3></div>
      <table className="tabella"><tbody>{sdi.pagamenti.map((p) => (
        <tr key={`p${p.id}`}>
          <td className="nowrap"><Badge c="ambra">Pagamento</Badge></td>
          <td className="nowrap">{data(p.pagato_il)}</td>
          <td className="ellipsis" style={{ maxWidth: 200 }}>{p.cliente_id ? <a href={`#/clienti/${p.cliente_id}`}>{p.cliente_nome}</a> : '—'}</td>
          <td className="small">{p.motivo}{p.segnabile && <div className="row mt"><Btn sm disabled={occupato} onClick={() => aPosto(p)}>È già fatturato</Btn><Btn sm v="ghost" disabled={occupato} onClick={() => fattura(p)}>Fai la fattura</Btn></div>}</td>
          <td className="num"><b>{euro(p.importo)}</b></td>
        </tr>
      ))}{viste.map(([d, t, c, motivo]) => (
        <tr key={d.id} className="cliccabile" onClick={() => vai(`/documenti/${d.id}`)}>
          <td className="nowrap"><Badge c={c}>{t}</Badge></td>
          <td className="nowrap"><b>{TIPI_DOC[d.tipo]}</b> {numeroDoc(d)}</td>
          <td className="ellipsis" style={{ maxWidth: 200 }}>{d.cliente_nome}</td>
          <td className="small">{motivo}</td>
          <td className="num"><b>{euro(d.totale)}</b></td>
        </tr>
      ))}</tbody></table>
      {voci.length > 5 && <div style={{ padding: '8px 16px' }}><Btn sm v="ghost" onClick={() => setTutte(!tutte)}>{tutte ? 'Mostra meno' : `Mostra tutte (${voci.length})`}</Btn></div>}
    </div>
  </>);
}
