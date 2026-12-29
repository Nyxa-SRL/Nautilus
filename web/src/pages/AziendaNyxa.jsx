// Un'azienda (o un istituto) della piattaforma Nyxa, gestita da Nautilus: riepilogo e contratto, persone protette,
// phishing simulato, dark web, Academy e conteggi mensili. Eliminazioni e configurazione restano sul pannello di Nyxa.
import React, { useState } from 'react';
import Icona from '../icone.jsx';
import { Area, Avviso, Badge, Btn, Campo, Caricamento, Card, Input, Modale, Rilascio, Scelta, Spunta, Tabs, Vuoto, useApp, useAzione, useConferma, useDati } from '../ui.jsx';
import { fileInBase64, post, put } from '../api.js';
import { data, dataOra, euro, numero } from '../formato.js';

export const NX = (p) => `/piattaforma${p}`;
const enc = encodeURIComponent;
export const pct = (n) => (n == null ? '—' : `${numero(n, 1)}%`);
export const SALUTE = { regular: 'verde', missed: 'ambra', severe: 'rosso' };
export const sospesa = (a) => !!(a?.suspension && !a.suspension.endedAt);

export function StatoAzienda({ a }) {
  if (sospesa(a)) return <Badge c="rosso" title={a.suspension.reason}>Sospesa</Badge>;
  if (a.paused) return <Badge c="ambra">In pausa</Badge>;
  if (a.isDemo) return <Badge c="grigio">Demo</Badge>;
  return <Badge c="verde">Attiva</Badge>;
}

const MODELLI = [['microsoft', 'Avviso Microsoft'], ['it_support', 'Supporto informatico'], ['hr_document', 'Documento HR'], ['delivery', 'Avviso di consegna']];
const STATI_CAMPAGNA = { scheduled: ['Programmata', 'blu'], running: ['In corso', 'ambra'], sending: ['In invio', 'ambra'], completed: ['Conclusa', 'verde'], sent: ['Inviata', 'verde'], cancelled: ['Annullata', 'grigio'] };
const ESITI = { scheduled: ['Programmata', 'grigio'], sent: ['Inviata', 'blu'], opened: ['Aperta', 'ambra'], submitted: ['Ha inserito i dati', 'rosso'], safe: ['Non ci è cascato', 'verde'] };
const RISCHIO = { high: ['Alto', 'rosso'], alto: ['Alto', 'rosso'], medium: ['Medio', 'ambra'], medio: ['Medio', 'ambra'], low: ['Basso', 'verde'], basso: ['Basso', 'verde'] };

/** Scheda completa di un'azienda Nyxa. `cid` è l'id dell'azienda su Nyxa. */
export default function AziendaNyxa({ cid }) {
  const { dati: a, errore, caricamento, ricarica } = useDati(NX(`/companies/${enc(cid)}`));
  const [tab, setTab] = useState('riepilogo');
  const partner = !!a?.partner?.enabled;
  const { dati: tutte } = useDati(partner ? NX('/companies') : null);
  const finali = tutte?.find((x) => x.poolOf === cid);
  if (errore) return <Avviso tipo="ambra">Nyxa non risponde per questa azienda: {errore.message}</Avviso>;
  if (!a) return caricamento ? <Caricamento /> : null;
  return (
    <>
      <div className="mb"><Tabs valore={tab} onChange={setTab} voci={[['riepilogo', 'Riepilogo'], ...(partner ? [['finali', 'Clienti finali']] : []), ['persone', 'Persone'], ['phishing', 'Phishing'], ['darkweb', 'Dark web'], ['academy', 'Academy'], ['conteggi', 'Conteggi mensili']]} /></div>
      {a.isDemo && <Avviso>Azienda demo: niente invii reali (phishing e avvisi sono disattivati da Nyxa).</Avviso>}
      {tab === 'riepilogo' && <Riepilogo a={a} ricarica={ricarica} />}
      {tab === 'finali' && (finali ? <Persone a={finali} /> : tutte ? <Vuoto icona="clienti">Il partner non ha ancora clienti finali.</Vuoto> : <Caricamento />)}
      {tab === 'persone' && <Persone a={a} />}
      {tab === 'phishing' && <Phishing a={a} />}
      {tab === 'darkweb' && <DarkWeb a={a} />}
      {tab === 'academy' && <Academy a={a} />}
      {tab === 'conteggi' && <Conteggi a={a} />}
    </>
  );
}

// ── Riepilogo: numeri, contratto, contatti, sospensione ─────────────────────────
function Riepilogo({ a, ricarica }) {
  const { dati: s } = useDati(NX(`/companies/${enc(a.id)}/stats`));
  const { dati: k } = useDati(NX(`/companies/${enc(a.id)}/contract`));
  const { admin } = useApp();
  const [modifica, setModifica] = useState(false);
  const [sospendi, setSospendi] = useState(false);
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const riattiva = async () => {
    if (!(await conferma(`Riattivare il servizio per ${a.name}?`, { ok: 'Riattiva' }))) return;
    await esegui(() => post(NX(`/companies/${enc(a.id)}/unsuspend`)), 'Servizio riattivato'); ricarica();
  };
  const ph = s?.phishing || {};
  const b = s?.billing || {};
  return (
    <>
      {sospesa(a) && (
        <Avviso tipo="rosso">
          <b>Servizio sospeso</b> il {data(a.suspension.at)}{a.suspension.by ? ` da ${a.suspension.by}` : ''}: {a.suspension.reason}
          {admin && <div className="mt"><Btn sm v="primario" onClick={riattiva} disabled={occupato}>Riattiva il servizio</Btn></div>}
        </Avviso>
      )}
      <div className="grid g4 mb mt">
        <div className="card kpi"><div className="etich">Persone protette</div><div className="val">{s ? s.employeeCount : '…'}</div><div className="sotto">{b.billableUnits != null ? `${b.billableUnits} a pagamento` : ' '}</div></div>
        <div className="card kpi"><div className="etich">Campagne phishing</div><div className="val">{s ? s.campaignCount : '…'}</div><div className="sotto">{ph.sent ? `${ph.submitted || 0} cadute su ${ph.sent}` : 'nessun invio'}</div></div>
        <div className="card kpi"><div className="etich">Violazioni dark web</div><div className={`val ${s?.breachCount ? 'avviso' : ''}`}>{s ? s.breachCount : '…'}</div><div className="sotto">account trovati</div></div>
        <div className="card kpi"><div className="etich">Stima del mese</div><div className="val">{b.estimatedTotal != null ? euro(b.estimatedTotal) : '—'}</div><div className="sotto">{b.pricePerUser != null ? `${euro(b.pricePerUser)} a persona, IVA esclusa` : ' '}</div></div>
      </div>
      <div className="grid g2">
        <Card titolo="Dati" icona="clienti" azioni={<Btn sm v="ghost" icona="modifica" onClick={() => setModifica(true)}>Modifica</Btn>}>
          <dl className="dati-lista">
            <dt>Nome</dt><dd>{a.name}</dd>
            <dt>Tipo</dt><dd>{a.kind === 'school' ? 'Istituto (Scuola)' : 'Azienda'}{a.partner?.enabled ? ' · Partner NYXA' : ''}</dd>
            <dt>Referente</dt><dd>{a.contactEmail || '—'}</dd>
            <dt>Telefono</dt><dd>{a.contactPhone || '—'}</dd>
            <dt>Stato</dt><dd><StatoAzienda a={a} /></dd>
            {a.paymentHealth && <><dt>Pagamenti</dt><dd><Badge c={SALUTE[a.paymentHealth.level]}>{a.paymentHealth.label}</Badge></dd></>}
            {a.satisfactionScore != null && <><dt>Soddisfazione</dt><dd>{a.satisfactionScore}/100</dd></>}
            <dt>Su Nyxa dal</dt><dd>{data(a.createdAt)}</dd>
          </dl>
          {admin && !sospesa(a) && !a.isDemo && <div className="mt"><Btn sm v="ghost" icona="attenzione" onClick={() => setSospendi(true)}>Sospendi il servizio…</Btn></div>}
        </Card>
        <Card titolo="Contratto" icona="documenti">
          {!k ? <Caricamento /> : !k.contract ? <Vuoto icona="documenti">Contratto non ancora avviato.</Vuoto> : (
            <dl className="dati-lista">
              <dt>Pagamento</dt><dd>{k.method === 'annual' || k.method === 'yearly' ? 'Annuale' : k.method === 'monthly' ? 'Mensile' : k.method || '—'}</dd>
              <dt>Fascia</dt><dd>{k.size || '—'}</dd>
              <dt>Durata</dt><dd>{k.years ? `${k.years} ${k.years === 1 ? 'anno' : 'anni'}` : '—'}</dd>
              <dt>Valore</dt><dd>{k.contractAmount != null ? euro(k.contractAmount) : '—'}{k.annualAmount != null ? <span className="muted"> · {euro(k.annualAmount)} l'anno</span> : null}</dd>
              {k.contract.startedAt && <><dt>Avviato</dt><dd>{data(k.contract.startedAt)}</dd></>}
            </dl>
          )}
          {b.plan && <p className="small muted mt">Piano {b.plan}{b.marginTotal != null ? ` · margine stimato ${euro(b.marginTotal)} nel mese` : ''}</p>}
        </Card>
      </div>
      {modifica && <ModificaAzienda a={a} onChiudi={(ok) => { setModifica(false); if (ok) ricarica(); }} />}
      {sospendi && <Sospensione titolo={`Sospendi ${a.name}`} percorso={`/companies/${enc(a.id)}/suspend`} chi="Il referente" onChiudi={(ok) => { setSospendi(false); if (ok) ricarica(); }} />}
    </>
  );
}

function ModificaAzienda({ a, onChiudi }) {
  const [v, setV] = useState({ name: a.name || '', contactEmail: a.contactEmail || '', contactPhone: a.contactPhone || '' });
  const [esegui, occupato] = useAzione();
  const salva = async () => { await esegui(() => put(NX(`/companies/${enc(a.id)}`), v), 'Dati aggiornati su Nyxa'); onChiudi(true); };
  return (
    <Modale titolo="Dati dell'azienda su Nyxa" onChiudi={() => onChiudi(false)} onInvia={salva}
      piede={<><Btn onClick={() => onChiudi(false)}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato || !v.name}>Salva su Nyxa</Btn></>}>
      <div className="form-grid">
        <Campo label="Nome" obbl className="c12"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Campo>
        <Campo label="Email del referente" className="c7" hint="Riceve avvisi, report e comunicazioni di Nyxa"><Input type="email" value={v.contactEmail} onChange={(e) => setV({ ...v, contactEmail: e.target.value })} /></Campo>
        <Campo label="Telefono" className="c5"><Input value={v.contactPhone} onChange={(e) => setV({ ...v, contactPhone: e.target.value })} /></Campo>
      </div>
    </Modale>
  );
}

/** Sospensione (aziende e privati): il motivo arriva per email all'interessato. */
export function Sospensione({ titolo, percorso, chi, onChiudi }) {
  const [motivo, setMotivo] = useState('');
  const { toast } = useApp();
  const [esegui, occupato] = useAzione();
  const invia = async () => {
    const r = await esegui(() => post(NX(percorso), { reason: motivo.trim() }));
    toast(r?.emailSent === false ? 'Servizio sospeso, ma l\'email non è partita: avvisa tu l\'interessato' : 'Servizio sospeso e interessato avvisato', r?.emailSent === false ? 'errore' : 'ok');
    onChiudi(true);
  };
  return (
    <Modale titolo={titolo} onChiudi={() => onChiudi(false)} onInvia={invia}
      piede={<><Btn onClick={() => onChiudi(false)}>Annulla</Btn><Btn v="pericolo" type="submit" disabled={occupato || motivo.trim().length < 10}>Sospendi</Btn></>}>
      <Avviso tipo="ambra">La protezione si ferma subito. {chi} riceve un'email con il motivo che scrivi qui. Si riattiva quando vuoi.</Avviso>
      <Campo label="Motivo" obbl className="mt" hint="Almeno 10 caratteri. Esempio: fatture di settembre e ottobre non pagate dopo due solleciti."><Area rows={4} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus /></Campo>
    </Modale>
  );
}

// ── Persone ──────────────────────────────────────────────────────────────────
function Persone({ a }) {
  const { dati, caricamento, ricarica } = useDati(NX(`/companies/${enc(a.id)}/employees`));
  const [q, setQ] = useState('');
  const [vista, setVista] = useState('attive');
  const [sel, setSel] = useState(new Set());
  const [scheda, setScheda] = useState(null);
  const [importa, setImporta] = useState(false);
  const { admin } = useApp();
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const elenco = dati || [];
  const qq = q.trim().toLowerCase();
  const lista = elenco.filter((e) => (vista === 'attive' ? !e.offboardingRequestedAt : vista === 'uscita' ? e.offboardingRequestedAt : true))
    .filter((e) => !qq || `${e.name} ${e.email} ${e.department}`.toLowerCase().includes(qq))
    .sort((x, y) => String(x.name || x.email).localeCompare(String(y.name || y.email)));
  const tutte = lista.length > 0 && lista.every((e) => sel.has(e.id));
  const cambia = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const uscita = async (ids) => {
    if (!(await conferma(`Mettere in uscita ${ids.length === 1 ? 'questa persona' : `${ids.length} persone`}? Ricevono un'email di commiato e non vengono più protette. Per cancellarne i dati serve il pannello di Nyxa.`, { ok: 'Metti in uscita', pericolo: true }))) return;
    if (ids.length === 1) await esegui(() => post(NX(`/companies/${enc(a.id)}/employees/${enc(ids[0])}/offboard`)), 'Persona messa in uscita');
    else await esegui(() => post(NX(`/companies/${enc(a.id)}/employees/bulk-offboard`), { ids }), `${ids.length} persone messe in uscita`);
    setSel(new Set()); ricarica();
  };
  if (!dati) return caricamento ? <Caricamento /> : null;
  return (
    <div className="card">
      <div className="card-head">
        <h3><Icona n="clienti" s={16} /> Persone protette</h3>
        <div className="row">
          {sel.size > 0 && <Btn sm v="ghost" icona="esci" onClick={() => uscita([...sel])} disabled={occupato}>Metti in uscita ({sel.size})</Btn>}
          <Btn sm icona="carica" onClick={() => setImporta(true)}>Importa elenco</Btn>
          <Btn sm v="primario" icona="piu" onClick={() => setScheda({})}>Aggiungi</Btn>
        </div>
      </div>
      <div className="filtri" style={{ padding: '12px 14px 0' }}>
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Nome, email, reparto" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Tabs valore={vista} onChange={(v) => { setVista(v); setSel(new Set()); }} voci={[['attive', 'Protette', elenco.filter((e) => !e.offboardingRequestedAt).length], ['uscita', 'In uscita', elenco.filter((e) => e.offboardingRequestedAt).length], ['tutte', 'Tutte']]} />
      </div>
      {!lista.length ? <Vuoto icona="clienti" titolo="Nessuna persona">Aggiungile una a una o importa l'elenco da Excel o CSV.</Vuoto> : (
        <div className="tabella-wrap">
          <table className="tabella">
            <thead><tr>
              <th style={{ width: 30 }}><input type="checkbox" aria-label="Seleziona tutte" checked={tutte} onChange={() => setSel(tutte ? new Set() : new Set(lista.filter((e) => !e.offboardingRequestedAt).map((e) => e.id)))} /></th>
              <th>Persona</th><th>Reparto</th><th>Gruppo</th><th>Dal</th><th />
            </tr></thead>
            <tbody>{lista.slice(0, 600).map((e) => (
              <tr key={e.id} className={sel.has(e.id) ? 'sel' : ''}>
                <td>{!e.offboardingRequestedAt && <input type="checkbox" aria-label={`Seleziona ${e.email}`} checked={sel.has(e.id)} onChange={() => cambia(e.id)} />}</td>
                <td><b>{e.name || <span className="faint">senza nome</span>}</b><div className="tiny muted">{e.email}{e.phone ? ` · ${e.phone}` : ''}</div></td>
                <td className="small">{e.department || <span className="faint">—</span>}</td>
                <td className="small">{e.groupKind === 'control' ? <Badge c="grigio" nodot title="Gruppo di controllo: non riceve formazione, serve a misurare i progressi">Controllo</Badge> : 'Protetta'}</td>
                <td className="small nowrap">{e.offboardingRequestedAt ? <Badge c="ambra">In uscita dal {data(e.offboardingRequestedAt)}</Badge> : data(e.createdAt)}</td>
                <td className="nowrap">
                  <Btn sm v="ghost" icona="modifica" title="Modifica" onClick={() => setScheda(e)} />
                  {!e.offboardingRequestedAt && <Btn sm v="ghost" icona="esci" title="Metti in uscita" onClick={() => uscita([e.id])} />}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {lista.length > 600 && <p className="small muted" style={{ padding: 12 }}>Mostrate le prime 600 su {lista.length}: usa la ricerca.</p>}
      {scheda && <SchedaPersona a={a} p={scheda} onChiudi={(ok) => { setScheda(null); if (ok) ricarica(); }} />}
      {importa && <ImportaPersone a={a} admin={admin} quante={elenco.filter((e) => !e.offboardingRequestedAt).length} onChiudi={(ok) => { setImporta(false); if (ok) ricarica(); }} />}
    </div>
  );
}

function SchedaPersona({ a, p, onChiudi }) {
  const nuova = !p.id;
  const [v, setV] = useState({ email: p.email || '', name: p.name || '', department: p.department || '', phone: p.phone || '', codiceFiscale: p.codiceFiscale || '', sendOnboarding: true });
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => {
    if (nuova) await esegui(() => post(NX(`/companies/${enc(a.id)}/employees`), v), 'Persona aggiunta su Nyxa');
    else { const { email, sendOnboarding, ...campi } = v; await esegui(() => put(NX(`/companies/${enc(a.id)}/employees/${enc(p.id)}`), campi), 'Persona aggiornata'); }
    onChiudi(true);
  };
  return (
    <Modale titolo={nuova ? 'Nuova persona da proteggere' : p.name || p.email} onChiudi={() => onChiudi(false)} onInvia={salva}
      piede={<><Btn onClick={() => onChiudi(false)}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato || !v.email}>{nuova ? 'Aggiungi' : 'Salva'}</Btn></>}>
      <div className="form-grid">
        <Campo label="Email" obbl className="c12" hint={nuova ? 'L\'indirizzo da proteggere: non si cambia dopo' : undefined}><Input type="email" value={v.email} onChange={set('email')} disabled={!nuova} autoFocus={nuova} /></Campo>
        <Campo label="Nome e cognome" className="c7"><Input value={v.name} onChange={set('name')} /></Campo>
        <Campo label="Reparto" className="c5"><Input value={v.department} onChange={set('department')} /></Campo>
        <Campo label="Telefono" className="c5"><Input value={v.phone} onChange={set('phone')} /></Campo>
        <Campo label="Codice fiscale" className="c7" hint="Facoltativo: serve solo per le statistiche per fascia d'età"><Input value={v.codiceFiscale} onChange={(e) => setV({ ...v, codiceFiscale: e.target.value.toUpperCase() })} /></Campo>
        {nuova && <div className="c12"><Spunta label="Manda subito l'email di benvenuto" checked={v.sendOnboarding} onChange={(x) => setV({ ...v, sendOnboarding: x })} /></div>}
      </div>
    </Modale>
  );
}

const CAMPI_IMPORT = [['email', 'Email', true], ['name', 'Nome e cognome'], ['firstName', 'Nome'], ['lastName', 'Cognome'], ['department', 'Reparto'], ['phone', 'Telefono'], ['codiceFiscale', 'Codice fiscale']];

function ImportaPersone({ a, admin, quante, onChiudi }) {
  const [file, setFile] = useState(null);
  const [prev, setPrev] = useState(null);
  const [mappa, setMappa] = useState({});
  const [benvenuto, setBenvenuto] = useState(true);
  const [capito, setCapito] = useState(false);
  const [esito, setEsito] = useState(null);
  const [esegui, occupato] = useAzione();
  const scegli = async (files) => {
    const [f] = await fileInBase64(files);
    const fl = { nome: f.nome, base64: f.contenuto };
    const p = await esegui(() => post(NX(`/companies/${enc(a.id)}/import/preview`), { file: fl }));
    setFile(fl); setPrev(p);
    const m = {};
    for (const [k] of CAMPI_IMPORT) { const s = p.suggested?.[k]; if (s != null && s !== '') m[k] = Array.isArray(s) ? s[0] : s; }
    setMappa(m);
  };
  const importa = async () => {
    const mapping = Object.fromEntries(Object.entries(mappa).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, [v]]));
    setEsito(await esegui(() => post(NX(`/companies/${enc(a.id)}/import`), { file, mapping, sendOnboarding: benvenuto }), 'Elenco importato su Nyxa'));
  };
  const intestazioni = prev?.headers || [];
  return (
    <Modale titolo="Importa l'elenco delle persone" larghezza="xl" onChiudi={() => onChiudi(!!esito)}
      piede={esito ? <Btn v="primario" onClick={() => onChiudi(true)}>Fatto</Btn> : <>
        <Btn onClick={() => onChiudi(false)}>Annulla</Btn>
        {admin ? <Btn v="primario" icona="carica" onClick={importa} disabled={occupato || !prev || !mappa.email || !capito}>Importa {prev?.totalRows ?? ''} righe</Btn> : <span className="small muted">L'import lo conferma un amministratore</span>}
      </>}>
      {esito ? (
        <div className="grid g4">
          <div className="card kpi"><div className="etich">Nuove</div><div className="val">{esito.added ?? 0}</div></div>
          <div className="card kpi"><div className="etich">Aggiornate</div><div className="val">{esito.updated ?? 0}</div></div>
          <div className="card kpi"><div className="etich">Messe in uscita</div><div className={`val ${esito.offboarded ? 'avviso' : ''}`}>{esito.offboarded ?? 0}</div></div>
          <div className="card kpi"><div className="etich">Saltate</div><div className="val">{esito.skipped ?? 0}</div><div className="sotto">{esito.pendingDuplicates ? `${esito.pendingDuplicates} doppioni da decidere su Nyxa` : ' '}</div></div>
        </div>
      ) : (
        <>
          <Avviso tipo="ambra">Il file vale come <b>elenco completo</b>: chi oggi è protetto ({quante} persone) e non c'è nel file viene messo in uscita e riceve l'email di commiato. Per aggiungere poche persone usa «Aggiungi».</Avviso>
          <div className="mt">
            <Rilascio onFile={scegli} accetta=".csv,.xls,.xlsx" multiplo={false}>
              <Icona n="carica" s={22} /><b>{file ? file.nome : 'Trascina qui il file o fai clic'}</b><div className="small muted">Excel o CSV, al massimo 5 MB, con una riga di intestazione</div>
            </Rilascio>
          </div>
          {prev && (
            <>
              <h4 className="mt-l">Colonne del file ({prev.totalRows} righe)</h4>
              <div className="form-grid">
                {CAMPI_IMPORT.map(([k, t, obbl]) => (
                  <Campo key={k} label={t} obbl={obbl} className="c3"><Scelta vuota="— non c'è —" opzioni={intestazioni.map((h) => [h, h])} value={mappa[k] ?? ''} onChange={(e) => setMappa({ ...mappa, [k]: e.target.value })} /></Campo>
                ))}
              </div>
              {prev.samples?.length > 0 && (
                <div className="tabella-wrap mt" style={{ maxHeight: 220 }}>
                  <table className="tabella">
                    <thead><tr>{intestazioni.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                    <tbody>{prev.samples.slice(0, 5).map((r, i) => <tr key={i}>{intestazioni.map((h, j) => <td key={h} className="small">{String(Array.isArray(r) ? r[j] ?? '' : r[h] ?? '')}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}
              <div className="mt"><Spunta label="Manda l'email di benvenuto alle persone nuove" checked={benvenuto} onChange={setBenvenuto} /></div>
              <div className="mt"><Spunta label="Ho capito: chi non è nel file viene messo in uscita" checked={capito} onChange={setCapito} /></div>
            </>
          )}
        </>
      )}
    </Modale>
  );
}

// ── Phishing simulato ─────────────────────────────────────────────────────────
function Phishing({ a }) {
  const { dati, caricamento, ricarica } = useDati(NX(`/companies/${enc(a.id)}/campaigns`));
  const [aperta, setAperta] = useState(null);
  const [nuova, setNuova] = useState(false);
  const { admin } = useApp();
  const [esegui] = useAzione();
  const conferma = useConferma();
  const annulla = async (c) => { if (await conferma(`Annullare «${c.name}»? Non parte più nessuna email.`, { ok: 'Annulla la campagna', pericolo: true })) { await esegui(() => post(NX(`/companies/${enc(a.id)}/campaigns/${enc(c.id)}/cancel`)), 'Campagna annullata'); ricarica(); } };
  const [duplica, setDuplica] = useState(null);
  if (!dati) return caricamento ? <Caricamento /> : null;
  const camp = [...dati].sort((x, y) => String(y.scheduledAt || y.createdAt).localeCompare(String(x.scheduledAt || x.createdAt)));
  return (
    <div className="card">
      <div className="card-head"><h3><Icona n="scudo" s={16} /> Campagne di phishing simulato</h3>{admin && !a.isDemo && !a.paused && <Btn sm v="primario" icona="piu" onClick={() => setNuova(true)}>Nuova campagna</Btn>}</div>
      {!camp.length ? <Vuoto icona="scudo" titolo="Nessuna campagna">Una finta email di phishing per vedere chi ci casca e formarlo.</Vuoto> : (
        <table className="tabella">
          <thead><tr><th>Campagna</th><th>Stato</th><th className="num">Inviate</th><th className="num">Aperte</th><th className="num">Cadute</th><th>Quando</th><th /></tr></thead>
          <tbody>{camp.map((c) => {
            const s = c.stats || {};
            return (
              <tr key={c.id} className="cliccabile" onClick={() => setAperta(c)}>
                <td><b>{c.name}</b><div className="tiny muted">{c.templateName || c.template}</div></td>
                <td><Badge c={STATI_CAMPAGNA[c.status]?.[1]}>{STATI_CAMPAGNA[c.status]?.[0] || c.status}</Badge></td>
                <td className="num">{s.sent ?? 0}</td>
                <td className="num">{s.opened ?? 0}</td>
                <td className="num">{s.submitted ? <b style={{ color: 'var(--red)' }}>{s.submitted}</b> : 0}{s.sent ? <span className="tiny muted"> · {Math.round(((s.submitted || 0) / s.sent) * 100)}%</span> : null}</td>
                <td className="small nowrap">{c.scheduledAt ? dataOra(c.scheduledAt) : data(c.createdAt)}</td>
                <td className="nowrap" onClick={(e) => e.stopPropagation()}>
                  {admin && !a.isDemo && <Btn sm v="ghost" icona="copia" title="Duplica" onClick={() => setDuplica(c)} />}
                  {c.status === 'scheduled' && <Btn sm v="ghost" icona="chiudi" title="Annulla" onClick={() => annulla(c)} />}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
      {aperta && <Destinatari a={a} c={aperta} onChiudi={() => setAperta(null)} />}
      {duplica && <DuplicaCampagna a={a} c={duplica} onChiudi={(ok) => { setDuplica(null); if (ok) ricarica(); }} />}
      {nuova && <NuovaCampagna a={a} onChiudi={(ok) => { setNuova(false); if (ok) ricarica(); }} />}
    </div>
  );
}

function DuplicaCampagna({ a, c, onChiudi }) {
  const [quando, setQuando] = useState('');
  const [esegui, occupato] = useAzione();
  const invia = async () => {
    await esegui(() => post(NX(`/companies/${enc(a.id)}/campaigns/${enc(c.id)}/duplicate`), { scheduledAt: quando ? new Date(quando).toISOString() : undefined }), quando ? 'Copia programmata' : 'Copia partita');
    onChiudi(true);
  };
  return (
    <Modale titolo={`Ripeti «${c.name}»`} onChiudi={() => onChiudi(false)} onInvia={invia}
      piede={<><Btn onClick={() => onChiudi(false)}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato}>{quando ? 'Programma' : 'Invia adesso'}</Btn></>}>
      <p className="small muted" style={{ marginTop: 0 }}>Stesso modello e stesse persone della campagna originale.</p>
      <Campo label="Quando" hint="Vuoto = subito"><Input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} /></Campo>
    </Modale>
  );
}

function Destinatari({ a, c, onChiudi }) {
  const { dati } = useDati(NX(`/companies/${enc(a.id)}/campaigns/${enc(c.id)}/targets`));
  const t = dati?.targets || [];
  return (
    <Modale titolo={c.name} larghezza="xl" onChiudi={onChiudi} piede={<Btn onClick={onChiudi}>Chiudi</Btn>}>
      {!dati ? <Caricamento /> : !t.length ? <Vuoto icona="clienti">Nessun destinatario.</Vuoto> : (
        <div className="tabella-wrap" style={{ maxHeight: 460 }}>
          <table className="tabella">
            <thead><tr><th>Persona</th><th>Reparto</th><th>Esito</th><th>Inviata</th><th>Aperta</th><th>Dati inseriti</th></tr></thead>
            <tbody>{t.map((x) => (
              <tr key={x.employeeId || x.email}>
                <td><b>{x.name || x.email}</b>{x.name && <div className="tiny muted">{x.email}</div>}</td>
                <td className="small">{x.department || '—'}</td>
                <td><Badge c={ESITI[x.status]?.[1]}>{ESITI[x.status]?.[0] || x.status}</Badge></td>
                <td className="small nowrap">{x.sentAt ? dataOra(x.sentAt) : '—'}</td>
                <td className="small nowrap">{x.openedAt ? dataOra(x.openedAt) : '—'}</td>
                <td className="small nowrap">{x.submittedAt ? dataOra(x.submittedAt) : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Modale>
  );
}

function NuovaCampagna({ a, onChiudi }) {
  const { dati: persone } = useDati(NX(`/companies/${enc(a.id)}/employees`));
  const { dati: propri } = useDati(NX('/templates'));
  const [v, setV] = useState({ name: `Simulazione ${new Date().toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}`, template: 'microsoft', reparto: '', quando: '' });
  const [anteprima, setAnteprima] = useState(null);
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const attive = (persone || []).filter((e) => !e.offboardingRequestedAt && e.groupKind !== 'control');
  const reparti = [...new Set(attive.map((e) => e.department).filter(Boolean))].sort();
  const scelte = attive.filter((e) => !v.reparto || e.department === v.reparto);
  const modelli = [...MODELLI, ...(propri || []).filter((t) => t.companyId == null || t.companyId === a.id).map((t) => [t.id, `${t.name} (personalizzato)`])];
  const vedi = async () => setAnteprima(await esegui(() => post(NX(`/companies/${enc(a.id)}/campaigns/preview`), { template: v.template, employeeIds: scelte.slice(0, 1).map((e) => e.id) })));
  const lancia = async () => {
    const quando = v.quando ? new Date(v.quando) : null;
    if (!(await conferma(`${quando ? `Programmare per il ${quando.toLocaleString('it-IT')}` : 'Inviare adesso'} la simulazione a ${scelte.length} persone?`, { ok: quando ? 'Programma' : 'Invia adesso' }))) return;
    await esegui(() => post(NX(`/companies/${enc(a.id)}/campaigns`), { name: v.name, template: v.template, employeeIds: scelte.map((e) => e.id), scheduledAt: quando ? quando.toISOString() : undefined }), quando ? 'Campagna programmata' : 'Campagna partita');
    onChiudi(true);
  };
  return (
    <Modale titolo="Nuova simulazione di phishing" larghezza="xl" onChiudi={() => onChiudi(false)}
      piede={<><Btn onClick={() => onChiudi(false)}>Annulla</Btn><Btn icona="occhio" onClick={vedi} disabled={occupato || !scelte.length}>Anteprima</Btn><Btn v="primario" icona="invia" onClick={lancia} disabled={occupato || !scelte.length || !v.name}>{v.quando ? 'Programma' : 'Invia'} a {scelte.length}</Btn></>}>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="form-grid">
          <Campo label="Nome della campagna" obbl className="c12"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Campo>
          <Campo label="Modello" className="c12"><Scelta opzioni={modelli} value={v.template} onChange={(e) => { setV({ ...v, template: e.target.value }); setAnteprima(null); }} /></Campo>
          <Campo label="Destinatari" className="c6" hint="Il gruppo di controllo è sempre escluso"><Scelta vuota={`Tutti (${attive.length})`} opzioni={reparti.map((r) => [r, `${r} (${attive.filter((e) => e.department === r).length})`])} value={v.reparto} onChange={(e) => setV({ ...v, reparto: e.target.value })} /></Campo>
          <Campo label="Quando" className="c6" hint="Vuoto = subito"><Input type="datetime-local" value={v.quando} onChange={(e) => setV({ ...v, quando: e.target.value })} /></Campo>
          <div className="c12"><Avviso>Chi apre il link vede subito una pagina che spiega la simulazione: nessun dato vero viene raccolto.</Avviso></div>
        </div>
        <div>
          {anteprima ? (
            <>
              <div className="small muted mb">Da: {anteprima.from} · Oggetto: <b>{anteprima.subject}</b></div>
              <iframe className="anteprima-mail" title="Anteprima della simulazione" sandbox="" srcDoc={anteprima.html} />
            </>
          ) : <div className="anteprima-mail vuota"><span className="muted small">Premi «Anteprima» per vedere l'email</span></div>}
        </div>
      </div>
    </Modale>
  );
}

// ── Dark web ─────────────────────────────────────────────────────────────────
function DarkWeb({ a }) {
  const { dati, caricamento, ricarica } = useDati(NX(`/companies/${enc(a.id)}/breaches`));
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const { toast } = useApp();
  const controlla = async () => { const r = await esegui(() => post(NX(`/companies/${enc(a.id)}/scan`))); if (r) { toast(r.found ? `Trovate ${r.found} nuove violazioni` : 'Controllo fatto: niente di nuovo'); ricarica(); } };
  const avvisaTutti = async () => {
    const da = (dati || []).filter((b) => !b.notifiedAt).length;
    if (!(await conferma(`Mandare l'avviso alle ${da} persone con violazioni non ancora segnalate?`, { ok: 'Invia gli avvisi' }))) return;
    await esegui(() => post(NX(`/companies/${enc(a.id)}/breaches/notify`), { channel: 'email' }), 'Avvisi inviati'); ricarica();
  };
  const avvisa = async (b) => { await esegui(() => post(NX(`/companies/${enc(a.id)}/breaches/${enc(b.id)}/notify`), { channel: 'email' }), `Avviso inviato a ${b.employeeEmail}`); ricarica(); };
  if (!dati) return caricamento ? <Caricamento /> : null;
  const lista = [...dati].sort((x, y) => String(y.discoveredAt).localeCompare(String(x.discoveredAt)));
  const daAvvisare = lista.filter((b) => !b.notifiedAt).length;
  return (
    <div className="card">
      <div className="card-head">
        <h3><Icona n="occhio" s={16} /> Violazioni trovate sul dark web</h3>
        <div className="row">
          {daAvvisare > 0 && !a.isDemo && <Btn sm icona="posta" onClick={avvisaTutti} disabled={occupato}>Avvisa tutti ({daAvvisare})</Btn>}
          <Btn sm v="primario" icona="aggiorna" onClick={controlla} disabled={occupato}>{occupato ? 'Controllo…' : 'Controlla adesso'}</Btn>
        </div>
      </div>
      {!lista.length ? <Vuoto icona="scudo" titolo="Nessuna violazione">Nessun indirizzo dell'azienda risulta nei leak conosciuti.</Vuoto> : (
        <table className="tabella">
          <thead><tr><th>Indirizzo</th><th>Rischio</th><th>Dati esposti</th><th>Trovata</th><th>Avviso</th></tr></thead>
          <tbody>{lista.map((b) => (
            <tr key={b.id}>
              <td><b>{b.employeeEmail}</b>{b.isAdminEmail && <Badge c="viola" nodot> referente</Badge>}<div className="tiny muted">{typeof b.source === 'string' ? b.source : ''}{b.leakCount ? ` · ${b.leakCount} leak` : ''}</div></td>
              <td><Badge c={RISCHIO[b.riskLevel]?.[1]}>{RISCHIO[b.riskLevel]?.[0] || b.riskLevel || '—'}</Badge></td>
              <td className="small">{(b.dataClasses || []).slice(0, 4).join(', ') || '—'}</td>
              <td className="small nowrap">{data(b.discoveredAt)}</td>
              <td className="nowrap">{b.notifiedAt ? <span className="small muted">Avvisato il {data(b.notifiedAt)}</span> : !a.isDemo && <Btn sm icona="posta" onClick={() => avvisa(b)} disabled={occupato}>Avvisa</Btn>}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

// ── Academy ──────────────────────────────────────────────────────────────────
function Academy({ a }) {
  const { dati, caricamento, ricarica } = useDati(NX(`/companies/${enc(a.id)}/academy`));
  const { dati: corsi } = useDati(NX('/academy/courses'));
  const [corso, setCorso] = useState('');
  const { toast } = useApp();
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const pubblicati = (corsi || []).filter((c) => c.status === 'published');
  const assegna = async () => {
    const c = pubblicati.find((x) => x.id === corso);
    if (!(await conferma(`Assegnare «${c?.title}» a tutte le persone protette? Ricevono un'email con il link.`, { ok: 'Assegna' }))) return;
    const r = await esegui(() => post(NX(`/companies/${enc(a.id)}/academy/assign`), { courseId: corso }));
    if (r) { toast(`${r.enrolled} iscritte${r.skipped ? `, ${r.skipped} già iscritte` : ''}${r.failed ? `, ${r.failed} email non partite` : ''}`); setCorso(''); ricarica(); }
  };
  if (!dati) return caricamento ? <Caricamento /> : null;
  const iscr = dati.enrollments || [];
  const s = Array.isArray(dati.summary) ? dati.summary : [];
  return (
    <div className="card">
      <div className="card-head">
        <h3><Icona n="stella" s={16} /> Academy</h3>
        <div className="row">
          <Scelta vuota="Scegli un corso…" opzioni={pubblicati.map((c) => [c.id, `${c.title}${c.minutes ? ` (${c.minutes} min)` : ''}`])} value={corso} onChange={(e) => setCorso(e.target.value)} />
          <Btn sm v="primario" onClick={assegna} disabled={!corso || occupato || a.isDemo}>Assegna a tutti</Btn>
        </div>
      </div>
      {s.length > 0 && <div className="row-wrap" style={{ padding: '10px 16px 0' }}>{s.map((x) => <Badge key={x.courseId} c="blu" nodot>{x.title}: {x.passed}/{x.enrolled} superati</Badge>)}</div>}
      {!iscr.length ? <Vuoto icona="stella" titolo="Nessun corso assegnato">Assegna un corso: le persone lo seguono dal link che ricevono per email.</Vuoto> : (
        <table className="tabella">
          <thead><tr><th>Persona</th><th>Corso</th><th>Avanzamento</th><th className="num">Punteggio</th><th>Esito</th><th>Assegnato</th></tr></thead>
          <tbody>{iscr.map((x, i) => (
            <tr key={`${x.employeeId || i}-${x.courseId || x.courseTitle}`}>
              <td><b>{x.employeeName || x.employeeEmail}</b></td>
              <td className="small">{x.courseTitle}</td>
              <td style={{ minWidth: 120 }}><div className="barra"><i style={{ width: `${x.lessons ? Math.round(((x.lessonsDone || 0) / x.lessons) * 100) : 0}%` }} /></div><div className="tiny muted">{x.lessonsDone || 0}/{x.lessons || 0} lezioni</div></td>
              <td className="num">{x.bestScore != null ? `${x.bestScore}%` : '—'}</td>
              <td>{x.passed ? <Badge c="verde">{x.certificateId ? 'Attestato' : 'Superato'}</Badge> : <Badge c="grigio">In corso</Badge>}</td>
              <td className="small nowrap">{data(x.assignedAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

// ── Conteggi mensili ─────────────────────────────────────────────────────────
function Conteggi({ a }) {
  const { dati, caricamento, ricarica } = useDati(NX(`/companies/${enc(a.id)}/billing-periods`));
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const { toast } = useApp();
  const fattura = async (p) => {
    if (!(await conferma(`Creare su Nyxa la fattura di ${p.label} (${euro(p.totals?.total)} + IVA)? Con la prossima sincronizzazione arriva in Nautilus come bozza da emettere.`, { ok: 'Crea la fattura' }))) return;
    await esegui(() => post(NX(`/companies/${enc(a.id)}/billing-periods/${enc(p.period)}/invoice`)), 'Fattura creata su Nyxa');
    try { await post('/nyxa/sincronizza'); toast('Fattura portata in Nautilus: la trovi tra le bozze'); } catch { /* la sincronizzazione automatica la porterà */ }
    ricarica();
  };
  if (!dati) return caricamento ? <Caricamento /> : null;
  const righe = (Array.isArray(dati) ? dati : dati.periods || []).slice().sort((x, y) => String(y.period).localeCompare(String(x.period)));
  return (
    <div className="card">
      <div className="card-head"><h3><Icona n="euro" s={16} /> Conteggi mensili</h3></div>
      {!righe.length ? <Vuoto icona="euro">Nessun mese conteggiato.</Vuoto> : (
        <table className="tabella">
          <thead><tr><th>Mese</th><th className="num">Persone</th><th className="num">Regali</th><th className="num">A persona</th><th className="num">Totale</th><th>Stato</th><th /></tr></thead>
          <tbody>{righe.map((p) => {
            const t = p.totals || {};
            return (
              <tr key={p.id || p.period}>
                <td><b>{p.label || p.period}</b>{t.partial && <div className="tiny muted">{t.billableDays}/{t.daysInMonth} giorni</div>}{t.firstMonthFree && <div className="tiny muted">primo mese gratuito</div>}</td>
                <td className="num">{t.units ?? 0}</td>
                <td className="num">{t.gifts ? euro(t.giftAmount ?? t.gifts) : '—'}</td>
                <td className="num">{t.perUser != null ? euro(t.perUser) : '—'}</td>
                <td className="num"><b>{euro(t.total)}</b></td>
                <td>{p.invoiceId ? <Badge c="verde">Fatturato</Badge> : p.status === 'closed' ? <Badge c="ambra">Da fatturare</Badge> : <Badge c="blu">In corso</Badge>}</td>
                <td>{p.status === 'closed' && !p.invoiceId && t.total > 0 && <Btn sm v="primario" icona="documenti" onClick={() => fattura(p)} disabled={occupato}>Crea fattura</Btn>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
      <p className="small muted" style={{ padding: '10px 16px' }}>Importi IVA esclusa. Il mese si chiude da solo il primo del mese dopo; la fattura parte da qui e arriva in Nautilus come bozza.</p>
    </div>
  );
}

export { RISCHIO };
