// Scheda del cliente: dati, diario dei contatti, appuntamenti, documenti, trattative, richiami, scadenze,
// abbonamento e pagamenti online, ticket di assistenza, solleciti, referenti.
import React, { useState } from 'react';
import Icona from '../icone.jsx';
import AziendaNyxa from './AziendaNyxa.jsx';
import PrivatoNyxa from './PrivatoNyxa.jsx';
import { Avviso, Badge, BadgeDa, Btn, Campo, Caricamento, Card, Input, Area, Modale, Scelta, SceltaCliente, Tabs, Vuoto, useApp, useAzione, useConferma, useDati, vai } from '../ui.jsx';
import { del, post, put } from '../api.js';
import { FASI, STATI_APP, STATI_CLIENTE, STATI_DOC, STATI_SDI, TIPI_CLIENTE, TIPI_DOC, data, dataOra, euro, iniziali, numeroDoc, relativo, MODALITA } from '../formato.js';
import ClienteForm from './ClienteForm.jsx';
import AppuntamentoForm from './AppuntamentoForm.jsx';
import { PIANI, STATI_ABB, STATI_PAG } from './Abbonamenti.jsx';
import { CANALI as CANALI_SOLL, FinestraSollecito } from './Solleciti.jsx';
import { Priorita, STATI_TICKET } from './Assistenza.jsx';

const TIPI_NOTA = [['nota', 'Nota', 'nota'], ['chiamata', 'Chiamata', 'telefono'], ['email', 'Email', 'posta'], ['incontro', 'Incontro', 'clienti']];
const ICONE_ATT = { nota: 'nota', chiamata: 'telefono', email: 'posta', incontro: 'clienti', promemoria: 'promemoria', sistema: 'info' };

export default function SchedaCliente({ id }) {
  const { staff, toast, ha } = useApp();
  const conferma = useConferma();
  const [esegui] = useAzione();
  const { dati: c, caricamento, errore, ricarica } = useDati(`/clienti/${id}`);
  const [tab, setTab] = useState('diario');
  const [modifica, setModifica] = useState(false);
  const [app, setApp] = useState(null);
  const [unisci, setUnisci] = useState(false);
  const [referente, setReferente] = useState(null);

  if (caricamento && !c) return <Caricamento />;
  if (errore || !c) return <Vuoto icona="clienti" titolo="Cliente non disponibile">{errore?.message}<div className="mt"><a href="#/clienti">Torna ai clienti</a></div></Vuoto>;

  const st = c.statistiche;
  const elimina = async () => {
    if (!(await conferma(`Eliminare ${c.nome_visualizzato}? Diario, appuntamenti e richiami collegati vengono cancellati.`, { ok: 'Elimina', pericolo: true }))) return;
    await esegui(() => del(`/clienti/${c.id}`), 'Cliente eliminato');
    vai('/clienti');
  };
  const aperti = c.followup.filter((f) => f.stato === 'da_fare');

  return (
    <>
      <div className="crumb"><a href="#/clienti">Clienti</a> / {c.codice}</div>
      <div className="scheda-head mb">
        <span className={`monogramma ${c.tipo}`}>{iniziali(c.nome_visualizzato)}</span>
        <div className="grow">
          <h1 style={{ margin: 0 }}>{c.nome_visualizzato}</h1>
          <div className="row-wrap" style={{ marginTop: 6 }}>
            <BadgeDa mappa={STATI_CLIENTE} v={c.stato} />
            <Badge c="grigio" nodot>{TIPI_CLIENTE[c.tipo]}</Badge>
            {c.consulente_nome && <span className="small muted row"><Icona n="rete" s={14} />{c.consulente_nome}</span>}
            {c.tag && c.tag.split(',').map((t) => <span className="tag" key={t}>{t}</span>)}
            {c.nyxa_id && <Badge c="acqua" nodot>Da Nyxa</Badge>}
            {staff && c.sibill_id && <Badge c="grigio" nodot>Su Sibill</Badge>}
            {staff && c.sibill_errore && <Badge c="rosso" title={c.sibill_errore}>Non creato su Sibill</Badge>}
          </div>
        </div>
        <div className="row-wrap">
          {ha('diretta') && <Btn icona="agenda" onClick={() => setApp({})}>Appuntamento</Btn>}
          {staff && (ha('trattative') || ha('diretta')) && <Btn icona="documenti" onClick={() => vai(`/documenti/nuovo?tipo=preventivo&cliente=${c.id}`)}>Preventivo</Btn>}
          {staff && <Btn v="primario" icona="piu" onClick={() => vai(`/documenti/nuovo?tipo=fattura&cliente=${c.id}`)}>Fattura</Btn>}
          <Btn icona="modifica" onClick={() => setModifica(true)} title="Modifica" />
        </div>
      </div>

      {c.doppioni?.length > 0 && staff && (
        <div className="mb"><Avviso tipo="ambra">
          Possibile doppione di {c.doppioni.slice(0, 3).map((d, i) => <span key={d.id}>{i > 0 && ', '}<a href={`#/clienti/${d.id}`}>{d.nome_visualizzato}</a></span>)}. <a href="#" onClick={(e) => { e.preventDefault(); setUnisci(true); }}>Unisci le schede</a>
        </Avviso></div>
      )}

      <div className="grid g4 mb">
        {staff && <div className="card kpi"><div className="etich">Fatturato totale</div><div className="val">{euro(st.fatturato)}</div><div className="sotto">quest'anno {euro(st.fatturato_anno)}</div></div>}
        {staff && <div className={`card kpi ${st.scaduto > 0 ? 'pericolo' : ''}`}><div className="etich">Da incassare</div><div className="val">{euro(st.da_incassare)}</div><div className="sotto">{st.scaduto > 0 ? `${euro(st.scaduto)} scaduti` : 'niente di scaduto'}</div></div>}
        {ha('diretta') ? <div className="card kpi"><div className="etich">Appuntamenti</div><div className="val">{st.appuntamenti}</div><div className="sotto">{st.vendite} con vendita</div></div>
          : <div className="card kpi"><div className="etich">Documenti</div><div className="val">{c.documenti.length}</div><div className="sotto">{c.nyxa_id ? 'cliente della piattaforma online' : 'emessi e in bozza'}</div></div>}
        <div className="card kpi"><div className="etich">Ultimo contatto</div><div className="val" style={{ fontSize: 22 }}>{c.ultimo_contatto ? relativo(c.ultimo_contatto) : '—'}</div><div className="sotto">{!aperti.length ? 'nessun richiamo in programma' : aperti[0].data_prevista < new Date().toISOString().slice(0, 10) ? `richiamo in ritardo (${relativo(aperti[0].data_prevista)})` : `prossimo richiamo ${relativo(aperti[0].data_prevista)}`}</div></div>
      </div>

      <div className="grid g-side">
        <div className="card">
          <div style={{ padding: '4px 16px 0' }}>
            <Tabs valore={tab} onChange={setTab} voci={[
              ['diario', 'Diario', c.attivita.length],
              ...(ha('diretta') || c.appuntamenti.length ? [['appuntamenti', 'Appuntamenti', c.appuntamenti.length]] : []),
              ...(staff ? [['documenti', 'Documenti', c.documenti.length], ['scadenze', 'Scadenze', c.scadenze.filter((s) => !s.pagato_il).length]] : []),
              ...(ha('trattative') || c.trattative.length ? [['trattative', 'Trattative', c.trattative.length]] : []),
              ...(ha('diretta') || c.followup.length ? [['richiami', 'Richiami', aperti.length]] : []),
              ...(staff && (c.abbonamenti?.length || c.pagamenti_online?.length) ? [['abbonamento', 'Abbonamento', c.pagamenti_online?.length || null]] : []),
              ...(staff ? [['ticket', 'Assistenza', c.ticket?.filter((t) => !['risolto', 'chiuso'].includes(t.stato)).length || null]] : []),
              ...(staff && c.solleciti?.length ? [['solleciti', 'Solleciti', c.solleciti.length]] : []),
              ...(staff && c.nyxa_id ? [['piattaforma', 'Piattaforma']] : []),
              ['referenti', 'Referenti', c.referenti.length],
            ]} />
          </div>
          <div className="card-body">
            {tab === 'diario' && <Diario c={c} ricarica={ricarica} />}
            {tab === 'piattaforma' && (String(c.nyxa_id).startsWith('u:') ? <PrivatoNyxa uid={String(c.nyxa_id).slice(2)} email={c.email} /> : <AziendaNyxa cid={c.nyxa_id} />)}
            {tab === 'appuntamenti' && (c.appuntamenti.length === 0 ? <Vuoto icona="agenda">Nessun appuntamento.</Vuoto> : (
              <table className="tabella"><thead><tr><th>Data</th><th>Tipologia</th><th>Consulenti</th><th>Stato</th><th className="num">Venduto</th></tr></thead><tbody>
                {c.appuntamenti.map((a) => (
                  <tr key={a.id} className="cliccabile" onClick={() => setApp({ ...a, cliente_nome: c.nome_visualizzato, consulenti: undefined })}>
                    <td className="nowrap">{dataOra(a.inizio)}</td><td>{a.tipologia}</td><td className="small">{a.consulenti || '—'}</td>
                    <td><BadgeDa mappa={STATI_APP} v={a.stato} /></td><td className="num">{a.venduto ? euro(a.importo_venduto) : '—'}</td>
                  </tr>
                ))}
              </tbody></table>
            ))}
            {tab === 'documenti' && (c.documenti.length === 0 ? <Vuoto icona="documenti">Nessun documento.</Vuoto> : (
              <table className="tabella"><thead><tr><th>Documento</th><th>Data</th><th>Stato</th><th>SdI</th><th className="num">Totale</th></tr></thead><tbody>
                {c.documenti.map((d) => (
                  <tr key={d.id} className="cliccabile" onClick={() => vai(`/documenti/${d.id}`)}>
                    <td><b>{TIPI_DOC[d.tipo]}</b> {numeroDoc(d)}</td><td>{data(d.data)}</td><td><BadgeDa mappa={STATI_DOC} v={d.stato} /></td>
                    <td>{d.stato_sdi !== 'non_applicabile' && <BadgeDa mappa={STATI_SDI} v={d.stato_sdi} />}</td><td className="num">{euro(d.totale)}</td>
                  </tr>
                ))}
              </tbody></table>
            ))}
            {tab === 'scadenze' && <ScadenzeCliente c={c} ricarica={ricarica} />}
            {tab === 'trattative' && (c.trattative.length === 0 ? <Vuoto icona="trattative">Nessuna trattativa. <a href={`#/trattative?nuovo=1&cliente=${c.id}&nome=${encodeURIComponent(c.nome_visualizzato || c.ragione_sociale || '')}`}>Iniziane una</a></Vuoto> : (
              <ul className="lista">{c.trattative.map((t) => (
                <li key={t.id}><div className="grow"><a href={`#/trattative/${t.id}`}><b>{t.titolo}</b></a><div className="small muted">{FASI.find(([k]) => k === t.fase)?.[1]} · {t.probabilita}%{t.chiusura_prevista ? ` · chiusura ${data(t.chiusura_prevista)}` : ''}</div></div><b className="num">{euro(t.valore)}</b></li>
              ))}</ul>
            ))}
            {tab === 'richiami' && <RichiamiCliente c={c} ricarica={ricarica} />}
            {tab === 'abbonamento' && <AbbonamentoCliente c={c} ricarica={ricarica} />}
            {tab === 'ticket' && (
              <>
                <div className="row mb"><span className="grow small muted">Richieste di assistenza di questo cliente.</span><Btn sm icona="piu" onClick={() => vai(`/assistenza?nuovo=1&cliente=${c.id}`)}>Ticket</Btn></div>
                {!c.ticket?.length ? <Vuoto icona="cuffie">Nessuna richiesta di assistenza.</Vuoto> : (
                  <table className="tabella"><thead><tr><th>#</th><th>Richiesta</th><th>Priorità</th><th>Stato</th><th>Aperto</th></tr></thead><tbody>
                    {c.ticket.map((t) => (
                      <tr key={t.id} className="cliccabile" onClick={() => vai(`/assistenza/${t.id}`)}>
                        <td className="mono small">#{t.numero}</td><td><b>{t.oggetto}</b>{t.categoria && <div className="tiny muted">{t.categoria}</div>}</td>
                        <td><Priorita p={t.priorita} /></td><td><BadgeDa mappa={STATI_TICKET} v={t.stato} /></td><td className="small nowrap">{relativo(t.creato_il)}</td>
                      </tr>
                    ))}
                  </tbody></table>
                )}
              </>
            )}
            {tab === 'solleciti' && (
              <table className="tabella"><thead><tr><th>Quando</th><th>Per</th><th>Come</th><th className="num">Importo</th><th>Nota</th></tr></thead><tbody>
                {c.solleciti.map((x) => (
                  <tr key={x.id}>
                    <td className="small nowrap">{dataOra(x.il)}</td>
                    <td className="small">{x.documento_id ? <a href={`#/documenti/${x.documento_id}`}>Fattura n. {x.numero}{x.sezionale ? `/${x.sezionale}` : ''}</a> : 'Abbonamento'}</td>
                    <td><BadgeDa mappa={CANALI_SOLL} v={x.canale} />{x.automatico ? <span className="tiny muted"> auto</span> : null}</td>
                    <td className="num">{euro(x.importo)}</td>
                    <td className="small">{x.nota || <span className="faint">—</span>}{x.utente_nome && <div className="tiny muted">{x.utente_nome}</div>}</td>
                  </tr>
                ))}
              </tbody></table>
            )}
            {tab === 'referenti' && (
              <>
                <div className="row mb"><span className="grow small muted">Persone di riferimento presso il cliente.</span><Btn sm icona="piu" onClick={() => setReferente({})}>Referente</Btn></div>
                {c.referenti.length === 0 ? <Vuoto icona="clienti">Nessun referente.</Vuoto> : (
                  <ul className="lista">{c.referenti.map((r) => (
                    <li key={r.id} className="cliccabile" onClick={() => setReferente(r)}><div className="grow"><b>{r.nome}</b> <span className="muted small">{r.ruolo}</span><div className="small">{[r.telefono, r.email].filter(Boolean).join(' · ')}</div></div><Icona n="modifica" s={15} /></li>
                  ))}</ul>
                )}
              </>
            )}
          </div>
        </div>

        <div className="col gap-l">
          <Card titolo="Contatti" icona="telefono">
            <dl className="dati-lista">
              <dt>Cellulare</dt><dd>{c.cellulare ? <a href={`tel:${c.cellulare}`}>{c.cellulare}</a> : '—'}</dd>
              <dt>Telefono</dt><dd>{c.telefono ? <a href={`tel:${c.telefono}`}>{c.telefono}</a> : '—'}</dd>
              <dt>Email</dt><dd>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : '—'}</dd>
              <dt>Indirizzo</dt><dd>{c.indirizzo ? <>{c.indirizzo}<br />{[c.cap, c.comune, c.provincia && `(${c.provincia})`].filter(Boolean).join(' ')}</> : '—'}</dd>
              <dt>Fonte</dt><dd>{c.fonte || '—'}</dd>
              <dt>Cliente dal</dt><dd>{data(c.creato_il)}</dd>
            </dl>
          </Card>
          <Card titolo="Fatturazione elettronica" icona="ricevute">
            {c.dati_mancanti?.length > 0 && <div className="mb"><Avviso tipo="ambra">Per fatturare mancano: {c.dati_mancanti.join(', ')}.</Avviso></div>}
            <dl className="dati-lista">
              {c.tipo !== 'privato' && <><dt>Partita IVA</dt><dd className="mono">{c.partita_iva || '—'}</dd></>}
              <dt>Codice fiscale</dt><dd className="mono">{c.codice_fiscale || '—'}</dd>
              <dt>Cod. destinatario</dt><dd className="mono">{c.codice_destinatario || '0000000'}</dd>
              <dt>PEC</dt><dd>{c.pec || '—'}</dd>
              {c.split_payment ? <><dt>Split payment</dt><dd>Sì</dd></> : null}
              {c.codice_esterno && <><dt>Codice nell'altro programma</dt><dd className="mono">{c.codice_esterno}</dd></>}
            </dl>
          </Card>
          {c.note && <Card titolo="Note" icona="nota"><div style={{ whiteSpace: 'pre-wrap' }}>{c.note}</div></Card>}
          <div className="row-wrap">
            <span className="small faint grow">Privacy {c.privacy_consenso ? '✓' : '—'} · Marketing {c.marketing_consenso ? '✓' : '—'}</span>
            {staff && <Btn sm icona="unisci" onClick={() => setUnisci(true)}>Unisci</Btn>}
            {staff && <Btn sm v="ghost" icona="cestino" onClick={elimina} style={{ color: 'var(--red)' }}>Elimina</Btn>}
          </div>
        </div>
      </div>

      {modifica && <ClienteForm cliente={c} onChiudi={() => setModifica(false)} onSalvato={() => { setModifica(false); ricarica(); }} />}
      {app && <AppuntamentoForm app={app.id ? app : null} iniziale={{ cliente_id: c.id, cliente_nome: c.nome_visualizzato, luogo: [c.indirizzo, c.comune].filter(Boolean).join(', ') }} onChiudi={() => setApp(null)} onSalvato={() => { setApp(null); ricarica(); }} />}
      {unisci && <Unisci c={c} onChiudi={() => setUnisci(false)} onFatto={() => { setUnisci(false); ricarica(); toast('Schede unite'); }} />}
      {referente && <Referente r={referente} clienteId={c.id} onChiudi={() => setReferente(null)} onFatto={() => { setReferente(null); ricarica(); }} />}
    </>
  );
}

function Diario({ c, ricarica }) {
  const [tipo, setTipo] = useState('nota');
  const [testo, setTesto] = useState('');
  const [esegui, occupato] = useAzione();
  const aggiungi = async (e) => {
    e.preventDefault();
    if (!testo.trim()) return;
    await esegui(() => post(`/clienti/${c.id}/attivita`, { tipo, testo }));
    setTesto(''); ricarica();
  };
  return (
    <>
      <form onSubmit={aggiungi} className="mb">
        <div className="btn-group mb" style={{ marginBottom: 8 }}>
          {TIPI_NOTA.map(([k, t, i]) => <button type="button" key={k} className={`btn sm ${tipo === k ? 'on' : ''}`} onClick={() => setTipo(k)}><Icona n={i} s={14} />{t}</button>)}
        </div>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Area rows={2} value={testo} onChange={(e) => setTesto(e.target.value)} placeholder={tipo === 'chiamata' ? 'Com\'è andata la telefonata?' : 'Scrivi una nota…'} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) aggiungi(e); }} />
          <button className="btn primario" disabled={occupato || !testo.trim()}>Aggiungi</button>
        </div>
      </form>
      {c.attivita.length === 0 ? <Vuoto icona="nota">Il diario è vuoto: chiamate, email e note compaiono qui.</Vuoto> : (
        <div className="diario">
          {c.attivita.map((a) => (
            <div key={a.id} className={`diario-voce ${a.tipo}`}>
              <span className="pallino"><Icona n={ICONE_ATT[a.tipo] || 'nota'} s={9} /></span>
              <div className="tiny muted">{dataOra(a.creato_il)}{a.utente_nome ? ` · ${a.utente_nome}` : ''}{a.tipo !== 'nota' && a.tipo !== 'sistema' ? ` · ${a.tipo}` : ''}{a.tipo === 'promemoria' && a.scadenza ? ` · per ${data(a.scadenza)}${a.fatto ? ' ✓' : ''}` : ''}</div>
              <div className="testo">{a.testo}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function AbbonamentoCliente({ c, ricarica }) {
  const [sollecito, setSollecito] = useState(null);
  const pagato = (c.pagamenti_online || []).filter((p) => p.stato === 'paid').reduce((t, p) => t + p.importo, 0);
  return (
    <>
      {(c.abbonamenti || []).map((a) => {
        const ritardo = ['past_due', 'pending_payment'].includes(a.stato);
        return (
          <div key={a.id} className="card card-pad mb">
            <div className="row">
              <Icona n="ripeti" /><b className="grow">{PIANI[a.piano] || a.piano}{a.periodo ? ` · ${a.periodo === 'annual' ? 'annuale' : 'mensile'}` : ''}</b>
              <BadgeDa mappa={STATI_ABB} v={a.stato} />
              {ritardo && <Btn sm icona="campana" onClick={() => setSollecito({ tipo: 'abbonamento', abbonamento_id: a.id, via_nyxa: !!a.nyxa_id, cliente_nome: c.nome_visualizzato, residuo: a.prossimo_importo || a.prezzo, email: c.email })}>Sollecita</Btn>}
            </div>
            <dl className="dati-lista small mt" style={{ marginBottom: 0 }}>
              <dt>Prezzo</dt><dd>{euro(a.prezzo)}{a.periodo === 'annual' ? ' all\'anno' : ' al mese'}</dd>
              {a.pagato_fino && <><dt>Pagato fino al</dt><dd>{data(a.pagato_fino)}</dd></>}
              {a.prossimo_rinnovo && <><dt>Prossimo rinnovo</dt><dd>{data(a.prossimo_rinnovo)}{a.rinnovo_auto ? '' : ' (senza rinnovo automatico)'}</dd></>}
              {ritardo && a.in_ritardo_dal && <><dt>In ritardo dal</dt><dd style={{ color: 'var(--red)' }}>{data(a.in_ritardo_dal)}{a.prossimo_tentativo ? ` · nuovo addebito ${data(a.prossimo_tentativo)}` : ''}{a.chiusura_il ? ` · chiusura il ${data(a.chiusura_il)}` : ''}</dd></>}
              {a.iniziato_il && <><dt>Cliente dal</dt><dd>{data(a.iniziato_il)}</dd></>}
              {a.disdetto_il && <><dt>Disdetto il</dt><dd>{data(a.disdetto_il)}</dd></>}
              {a.ultimo_sollecito_il && <><dt>Ultimo sollecito</dt><dd>{relativo(a.ultimo_sollecito_il)}</dd></>}
            </dl>
          </div>
        );
      })}
      {c.pagamenti_online?.length > 0 && <>
        <div className="row mb"><b className="grow">Pagamenti online</b><span className="small muted">incassati in tutto {euro(pagato)}</span></div>
        <table className="tabella"><thead><tr><th>Data</th><th>Per</th><th>Stato</th><th className="num">Importo</th><th>Fattura</th></tr></thead><tbody>
          {c.pagamenti_online.map((p) => (
            <tr key={p.id}>
              <td className="small nowrap">{data(p.pagato_il || p.creato_il)}</td><td className="small">{p.descrizione || p.tipo}</td>
              <td><BadgeDa mappa={STATI_PAG} v={p.stato} /></td><td className="num">{euro(p.importo)}</td>
              <td className="small">{p.documento_id ? <a href={`#/documenti/${p.documento_id}`}>apri</a> : <span className="faint">—</span>}</td>
            </tr>
          ))}
        </tbody></table>
      </>}
      {sollecito && <FinestraSollecito voce={sollecito} onChiudi={() => setSollecito(null)} onFatto={() => { setSollecito(null); ricarica(); }} />}
    </>
  );
}

function RichiamiCliente({ c, ricarica }) {
  const [esegui] = useAzione();
  const imposta = async (f, stato) => { await esegui(() => put(`/followup/${f.id}`, { stato })); ricarica(); };
  if (!c.followup.length) return <Vuoto icona="telefono">I richiami post-vendita compaiono dopo una vendita.</Vuoto>;
  return (
    <table className="tabella"><thead><tr><th>#</th><th>Richiamo</th><th>Previsto</th><th>Stato</th><th /></tr></thead><tbody>
      {c.followup.map((f) => (
        <tr key={f.id}>
          <td className="muted">{f.numero}</td><td>{f.descrizione}{f.note && <div className="tiny muted">{f.note}</div>}</td>
          <td className="nowrap">{data(f.data_prevista)} <span className="tiny faint">{f.stato === 'da_fare' ? relativo(f.data_prevista) : ''}</span></td>
          <td>{f.stato === 'fatto' ? <Badge c="verde">Fatto</Badge> : f.stato === 'saltato' ? <Badge>Saltato</Badge> : <Badge c={f.data_prevista < new Date().toISOString().slice(0, 10) ? 'rosso' : 'blu'}>Da fare</Badge>}</td>
          <td className="right nowrap">{f.stato === 'da_fare' ? <><Btn sm icona="ok" onClick={() => imposta(f, 'fatto')}>Fatto</Btn> <Btn sm v="ghost" onClick={() => imposta(f, 'saltato')}>Salta</Btn></> : <Btn sm v="ghost" onClick={() => imposta(f, 'da_fare')}>Riapri</Btn>}</td>
        </tr>
      ))}
    </tbody></table>
  );
}

function ScadenzeCliente({ c, ricarica }) {
  const [esegui] = useAzione();
  const oggi = new Date().toISOString().slice(0, 10);
  const paga = async (s, pagato) => { await esegui(() => put(`/scadenze/${s.id}`, { pagato_il: pagato ? oggi : '' }), pagato ? 'Incasso registrato' : undefined); ricarica(); };
  if (!c.scadenze.length) return <Vuoto icona="scadenze">Nessuna scadenza.</Vuoto>;
  return (
    <table className="tabella"><thead><tr><th>Scadenza</th><th>Documento</th><th>Modalità</th><th className="num">Importo</th><th>Stato</th><th /></tr></thead><tbody>
      {c.scadenze.map((s) => (
        <tr key={s.id}>
          <td className="nowrap">{data(s.data)}</td><td><a href={`#/documenti/${s.documento_id}`}>{TIPI_DOC[s.tipo]} {numeroDoc(s)}</a></td><td className="small">{MODALITA[s.modalita] || s.modalita}</td>
          <td className="num">{euro(s.importo)}</td>
          <td>{s.pagato_il ? <Badge c="verde">Pagata il {data(s.pagato_il)}</Badge> : s.data < oggi ? <Badge c="rosso">Scaduta</Badge> : <Badge c="blu">Aperta</Badge>}</td>
          <td className="right">{s.pagato_il ? <Btn sm v="ghost" onClick={() => paga(s, false)}>Annulla</Btn> : <Btn sm icona="ok" onClick={() => paga(s, true)}>Incassata</Btn>}</td>
        </tr>
      ))}
    </tbody></table>
  );
}

function Unisci({ c, onChiudi, onFatto }) {
  const [altro, setAltro] = useState(c.doppioni?.[0] ? { id: c.doppioni[0].id, nome_visualizzato: c.doppioni[0].nome_visualizzato } : null);
  const [esegui, occupato] = useAzione();
  const vai_ = async () => { await esegui(() => post(`/clienti/${c.id}/unisci`, { da_id: altro.id })); onFatto(); };
  return (
    <Modale titolo="Unisci due schede" onChiudi={onChiudi} piede={<><Btn onClick={onChiudi}>Annulla</Btn><Btn v="primario" disabled={!altro || occupato} onClick={vai_}>Unisci in questa scheda</Btn></>}>
      <p className="muted" style={{ marginTop: 0 }}>Diario, appuntamenti, documenti e richiami dell'altra scheda passano a <b>{c.nome_visualizzato}</b>. I campi vuoti si completano con i dati dell'altra; poi l'altra scheda viene eliminata.</p>
      <Campo label="Scheda da assorbire"><SceltaCliente valore={altro?.id} nome={altro?.nome_visualizzato} onChange={(x) => setAltro(x.id === c.id ? null : x)} /></Campo>
    </Modale>
  );
}

function Referente({ r, clienteId, onChiudi, onFatto }) {
  const [v, setV] = useState({ nome: '', ruolo: '', telefono: '', email: '', ...r });
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => { await esegui(() => (r.id ? put(`/referenti/${r.id}`, v) : post(`/clienti/${clienteId}/referenti`, v)), 'Referente salvato'); onFatto(); };
  const elimina = async () => { await esegui(() => del(`/referenti/${r.id}`)); onFatto(); };
  return (
    <Modale titolo={r.id ? 'Referente' : 'Nuovo referente'} onChiudi={onChiudi} onInvia={salva}
      piede={<>{r.id && <Btn v="ghost" icona="cestino" onClick={elimina} style={{ marginRight: 'auto' }}>Elimina</Btn>}<Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato}>Salva</button></>}>
      <div className="form-grid">
        <Campo label="Nome" obbl className="c6"><Input value={v.nome} onChange={set('nome')} required autoFocus /></Campo>
        <Campo label="Ruolo" className="c6"><Input value={v.ruolo} onChange={set('ruolo')} placeholder="Amministrazione, tecnico…" /></Campo>
        <Campo label="Telefono" className="c6"><Input value={v.telefono} onChange={set('telefono')} /></Campo>
        <Campo label="Email" className="c6"><Input type="email" value={v.email} onChange={set('email')} /></Campo>
      </div>
    </Modale>
  );
}
