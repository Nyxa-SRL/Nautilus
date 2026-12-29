import React from 'react';
import Icona from '../icone.jsx';
import { Badge, BadgeDa, Btn, Caricamento, Card, Testata, Vuoto, useApp, useDati, vai } from '../ui.jsx';
import { post, put } from '../api.js';
import { STATI_APP, STATI_SDI, FASI, dataLunga, dataOra, euro, euroTondo, iniziali, ora, relativo, oggiIso } from '../formato.js';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export default function Cruscotto() {
  const { utente, staff, toast, ha } = useApp();
  const { dati: c, caricamento, ricarica } = useDati('/cruscotto');
  if (caricamento && !c) return <Caricamento />;
  if (!c) return null;
  const oggi = oggiIso();
  const ore = new Date().getHours();
  const saluto = ore < 13 ? 'Buongiorno' : ore < 18 ? 'Buon pomeriggio' : 'Buonasera';
  const giorni = {};
  for (const a of c.appuntamenti_settimana) (giorni[a.inizio.slice(0, 10)] ||= []).push(a);
  const fattoFollowup = async (f) => { await put(`/followup/${f.id}`, { stato: 'fatto' }); toast('Richiamo segnato come fatto'); ricarica(); };
  const sincronizza = async () => {
    try { const r = await post('/nyxa/sincronizza'); toast(`Nyxa: ${r.aziende.nuove} clienti nuovi, ${r.fatture.importate} fatture importate`); ricarica(); } catch (e) { toast(e.message, 'errore'); }
  };
  const fattoPromemoria = async (p) => { await put(`/attivita/${p.id}`, { fatto: true }); ricarica(); };
  const maxMese = Math.max(1, ...(c.andamento || []).map((m) => m.fatturato));
  const o = c.online || {};
  const K = (k, icona, etich, val, sotto, cls = '') => <div key={k} className={`card kpi ${cls}`}><div className="etich"><Icona n={icona} s={15} />{etich}</div><div className="val">{val}</div><div className="sotto">{sotto}</div></div>;
  const delta = (o.clienti_nuovi_mese || 0) - (o.clienti_nuovi_mese_prima || 0);
  const specifici = [
    ha('diretta') && K('app', 'agenda', 'Appuntamenti del mese', c.mese.appuntamenti, `${c.mese.vendite} vendite · conversione ${c.mese.conversione}%`),
    ha('online') && staff && c.abbonamenti?.attivi > 0 && K('mrr', 'ripeti', 'Ricorrente al mese', euroTondo(c.abbonamenti.mrr), `${c.abbonamenti.attivi} abbonati${c.abbonamenti.in_sospeso ? ` · ${c.abbonamenti.in_sospeso} con pagamento in sospeso` : ''}`, c.abbonamenti.in_sospeso ? 'avviso' : ''),
    ha('online') && staff && K('nuovi', 'clienti', 'Clienti nuovi nel mese', o.clienti_nuovi_mese, delta === 0 ? 'come il mese scorso' : `${delta > 0 ? '+' : ''}${delta} rispetto al mese scorso`),
    ha('diretta') && K('venduto', 'euro', 'Venduto nel mese', euroTondo(c.mese.venduto), 'dagli appuntamenti chiusi'),
    ha('online') && staff && K('incassato', 'euro', 'Incassato nel mese', euroTondo(o.incassato_mese), `${o.clienti_attivi} clienti con fatture negli ultimi 12 mesi`),
    ha('trattative') && staff && c.pipeline && K('pipe', 'trattative', 'Trattative aperte', euroTondo(c.pipeline.reduce((t, x) => t + x.valore, 0)), `ponderato ${euroTondo(c.pipeline.reduce((t, x) => t + x.ponderato, 0))}`),
  ].filter(Boolean);
  const kpi = staff ? [...specifici.slice(0, 2),
    K('fatt', 'documenti', `Fatturato ${new Date().getFullYear()}`, euroTondo(c.fatturato.anno), `questo mese ${euroTondo(c.fatturato.mese)} (imponibile)`),
    K('inc', 'scadenze', 'Da incassare', euroTondo(c.incassi.da_incassare), c.incassi.scaduto > 0 ? `${euro(c.incassi.scaduto)} già scaduti` : 'nessun incasso scaduto', c.incassi.scaduto > 0 ? 'pericolo' : ''),
  ] : [...specifici,
    K('rich', 'telefono', 'Clienti da richiamare', c.richiami_da_fare, 'appuntamenti in sospeso', c.richiami_da_fare ? 'avviso' : ''),
    K('fu', 'promemoria', 'Follow-up in settimana', c.followup.length, 'post-vendita'),
  ];

  return (
    <>
      <Testata titolo={`${saluto}, ${utente.nome.split(' ')[0]}`} sotto={dataLunga(oggi).replace(/^\w/, (x) => x.toUpperCase())}>
        {staff && ha('online') && o.nyxa_attivo && <Btn icona="aggiorna" onClick={sincronizza}>Sincronizza Nyxa</Btn>}
        <Btn icona="clienti" onClick={() => vai('/clienti?nuovo=1')}>Nuovo cliente</Btn>
      </Testata>

      <div className="grid g4 mb">{kpi.slice(0, 4)}</div>

      {staff && c.rivenditori?.da_pagare > 0 && (
        <div className="card card-pad mb row-wrap"><b className="row"><Icona n="banca" s={17} />Provvigioni dei Rivenditori</b><span className="grow muted">{c.rivenditori.da_pagare} {c.rivenditori.da_pagare === 1 ? 'bonifico' : 'bonifici'} da fare, {euro(c.rivenditori.importo)}</span><a className="btn sm" href="#/piattaforma/rivenditori">Apri</a></div>
      )}
      {staff && (c.sdi.length > 0 || c.sdi_ferme > 0 || c.ricevute_da_registrare > 0 || c.notifiche_da_abbinare > 0) && (
        <div className="card card-pad mb row-wrap" style={{ gap: 18 }}>
          <b className="row"><Icona n="ricevute" s={17} />Fatturazione elettronica</b>
          {c.sdi.map((s) => (
            <a key={s.stato_sdi} href={`#/documenti?stato_sdi=${s.stato_sdi}`} className="row"><BadgeDa mappa={STATI_SDI} v={s.stato_sdi} /><span className="muted">{s.n} {s.n === 1 ? 'documento' : 'documenti'}</span></a>
          ))}
          {c.sdi_ferme > 0 && <a href="#/documenti" className="row"><Badge c="ambra">Ferme</Badge><span className="muted">{c.sdi_ferme} {c.sdi_ferme === 1 ? 'bozza' : 'bozze'} da completare</span></a>}
          {c.ricevute_da_registrare > 0 && <a href="#/ricezione" className="row"><Badge c="viola">Ricevute</Badge><span className="muted">{c.ricevute_da_registrare} da registrare</span></a>}
          {c.notifiche_da_abbinare > 0 && <a href="#/ricezione?tab=notifiche" className="row"><Badge c="ambra">Ricevute SdI</Badge><span className="muted">{c.notifiche_da_abbinare} da abbinare</span></a>}
        </div>
      )}

      <div className="grid g-side">
        <div className="col gap-l">
          {ha('online') && staff && (
            <Card titolo="Ultimi clienti arrivati" icona="clienti" pad={false} azioni={<a className="btn sm" href="#/clienti?ordine=recenti">Tutti</a>}>
              {!o.ultimi_clienti?.length ? <Vuoto icona="clienti">Nessun cliente ancora.{!o.nyxa_attivo && <> Collega la piattaforma in <a href="#/impostazioni/nyxa">Impostazioni → Connettore Nyxa</a>.</>}</Vuoto> : (
                <ul className="lista">
                  {o.ultimi_clienti.map((x) => (
                    <li key={x.id} className="cliccabile" onClick={() => vai(`/clienti/${x.id}`)}>
                      <span className="monogramma" style={{ width: 34, height: 34, fontSize: 12.5, borderRadius: 10 }}>{iniziali(x.nome)}</span>
                      <div className="grow"><b>{x.nome}</b><div className="small muted">{[x.comune, x.fonte].filter(Boolean).join(' · ') || '—'}</div></div>
                      {x.da_nyxa ? <Badge c="acqua" nodot>Online</Badge> : null}
                      <span className="small muted nowrap">{relativo(x.creato_il)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {o.nyxa_attivo && <div className="tiny muted" style={{ padding: '8px 16px', borderTop: '1px solid var(--line)' }}>Ultima sincronizzazione con Nyxa: {o.nyxa_ultimo_sync ? dataOra(o.nyxa_ultimo_sync) : 'mai'}{o.da_piattaforma_in_bozza > 0 && <> · <a href="#/documenti?stato=bozza">{o.da_piattaforma_in_bozza} fatture da emettere</a></>}</div>}
            </Card>
          )}

          {ha('diretta') && <Card titolo="Prossimi 7 giorni" icona="agenda" pad={false} azioni={<a className="btn sm" href="#/agenda">Agenda</a>}>
            {c.appuntamenti_settimana.length === 0 ? <Vuoto icona="agenda" titolo="Agenda libera">Nessun appuntamento nei prossimi giorni.</Vuoto> : (
              <ul className="lista">
                {Object.entries(giorni).map(([g, lista]) => lista.map((a, i) => (
                  <li key={a.id} className="cliccabile" onClick={() => vai(`/agenda?data=${g}&apri=${a.id}`)}>
                    {i === 0 ? <div className={`data-box ${g === oggi ? 'oggi' : ''}`}><b>{Number(g.slice(8))}</b><small>{MESI[Number(g.slice(5, 7)) - 1]}</small></div> : <div style={{ width: 44 }} />}
                    <div className="mono muted" style={{ width: 44 }}>{ora(a.inizio)}</div>
                    <div className="grow"><b>{a.cliente_nome || a.titolo || 'Senza cliente'}</b><div className="small muted">{a.tipologia}{a.cliente_comune ? ` · ${a.cliente_comune}` : ''}</div></div>
                    <BadgeDa mappa={STATI_APP} v={a.stato} />
                  </li>
                )))}
              </ul>
            )}
          </Card>}

          {staff && c.andamento?.length > 0 && (
            <Card titolo="Fatturato degli ultimi 12 mesi" icona="report">
              <div className="grafico-barre" role="img" aria-label="Fatturato per mese">
                {c.andamento.map((m) => (
                  <div className="b" key={m.mese} title={`${m.mese}: ${euro(m.fatturato)}`}>
                    <i style={{ height: `${Math.max(2, (m.fatturato / maxMese) * 100)}%` }} />
                    <small>{MESI[Number(m.mese.slice(5)) - 1]}</small>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {staff && ha('trattative') && c.pipeline?.length > 0 && (
            <Card titolo="Trattative aperte" icona="trattative" azioni={<a className="btn sm" href="#/trattative">Apri</a>}>
              <div className="col">
                {FASI.filter(([f]) => c.pipeline.some((p) => p.fase === f)).map(([f, t]) => {
                  const p = c.pipeline.find((x) => x.fase === f);
                  const max = Math.max(...c.pipeline.map((x) => x.valore), 1);
                  return (
                    <div key={f} className="row">
                      <span style={{ width: 110 }} className="small">{t} <span className="faint">({p.n})</span></span>
                      <div className="barra grow"><i style={{ width: `${(p.valore / max) * 100}%` }} /></div>
                      <span className="num small" style={{ width: 90, textAlign: 'right' }}>{euroTondo(p.valore)}</span>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>

        <div className="col gap-l">
          {ha('diretta') && <Card titolo="Richiami post-vendita" icona="telefono" pad={false} azioni={<a className="btn sm" href="#/followup">Tutti</a>}>
            {c.followup.length === 0 ? <Vuoto icona="ok" titolo="Tutto in pari">Nessun richiamo questa settimana.</Vuoto> : (
              <ul className="lista">
                {c.followup.map((f) => (
                  <li key={f.id}>
                    <div className="grow">
                      <a href={`#/clienti/${f.cliente_id}`}><b>{f.cliente_nome}</b></a>
                      <div className="small muted">{f.descrizione}</div>
                      <div className="tiny" style={{ color: f.data_prevista < oggi ? 'var(--red)' : 'var(--ink-3)' }}>{relativo(f.data_prevista)}{(f.cellulare || f.telefono) && <> · <a href={`tel:${f.cellulare || f.telefono}`}>{f.cellulare || f.telefono}</a></>}</div>
                    </div>
                    <Btn sm icona="ok" onClick={() => fattoFollowup(f)} title="Fatto" />
                  </li>
                ))}
              </ul>
            )}
          </Card>}
          {staff && (c.assistenza?.aperti > 0 || c.solleciti?.fatture + c.solleciti?.abbonamenti > 0) && (
            <Card titolo="Da seguire" icona="campana" pad={false}>
              <ul className="lista">
                {c.assistenza?.aperti > 0 && <li className="cliccabile" onClick={() => vai('/assistenza')}>
                  <Icona n="cuffie" /><div className="grow"><b>{c.assistenza.aperti} ticket aperti</b><div className="small muted">{c.assistenza.nuovi ? `${c.assistenza.nuovi} da prendere in carico` : 'tutti presi in carico'}{c.assistenza.prioritari ? ` · ${c.assistenza.prioritari} urgenti o alti` : ''}</div></div>
                  {c.assistenza.scaduti > 0 && <Badge c="rosso">{c.assistenza.scaduti} in ritardo</Badge>}
                </li>}
                {c.solleciti?.fatture + c.solleciti?.abbonamenti > 0 && <li className="cliccabile" onClick={() => vai('/solleciti')}>
                  <Icona n="campana" /><div className="grow"><b>{euro(c.solleciti.totale)} da sollecitare</b><div className="small muted">{[c.solleciti.fatture && `${c.solleciti.fatture} fatture scadute`, c.solleciti.abbonamenti && `${c.solleciti.abbonamenti} abbonati in ritardo`].filter(Boolean).join(' · ')}</div></div>
                  <Icona n="destra" />
                </li>}
              </ul>
            </Card>
          )}
          <Card titolo="Promemoria" icona="promemoria" pad={false} azioni={<a className="btn sm" href="#/agenda?tab=promemoria">Gestisci</a>}>
            {c.promemoria.length === 0 ? <Vuoto icona="nota">Nessun promemoria aperto.</Vuoto> : (
              <ul className="lista">
                {c.promemoria.map((p) => (
                  <li key={p.id}>
                    <span className="dot" style={{ background: p.colore || 'var(--accent)' }} />
                    <div className="grow"><div>{p.testo}</div><div className="tiny muted">{p.scadenza ? relativo(p.scadenza) : 'senza data'}{p.cliente_nome && <> · <a href={`#/clienti/${p.cliente_id}`}>{p.cliente_nome}</a></>}</div></div>
                    <Btn sm icona="ok" onClick={() => fattoPromemoria(p)} title="Fatto" />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {c.richiami_da_fare > 0 && staff && ha('diretta') && <a href="#/agenda?tab=richiami" className="card card-pad row"><Icona n="telefono" /><div className="grow"><b>{c.richiami_da_fare} clienti da richiamare</b><div className="small muted">appuntamenti lasciati in sospeso</div></div><Icona n="destra" /></a>}
        </div>
      </div>
    </>
  );
}
