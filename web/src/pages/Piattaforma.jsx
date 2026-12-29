// Piattaforma: il pannello di Nyxa per il lavoro di tutti i giorni, da Nautilus.
// Aziende e istituti, privati, conteggi mensili, codici promo, rivenditori, salute degli invii.
// Su Nyxa si entra solo per le cose lente: clip, sviluppo, database, eliminazioni definitive, listini e configurazione.
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Area, Avviso, Badge, Btn, Campo, Caricamento, Card, Input, Modale, Scelta, Spunta, Tabs, Testata, Vuoto, useApp, useAzione, useConferma, useDati, vai } from '../ui.jsx';
import { del, get, post, put, salvaTesto } from '../api.js';
import { data, dataOra, euro, numero } from '../formato.js';
import AziendaNyxa, { NX, SALUTE, StatoAzienda, pct } from './AziendaNyxa.jsx';
import PrivatoNyxa, { NuovoPrivato } from './PrivatoNyxa.jsx';
import Rivenditori from './Rivenditori.jsx';
import { PIANI, STATI_ABB } from './Abbonamenti.jsx';

const enc = encodeURIComponent;
const SEZIONI = [['', 'Panoramica'], ['aziende', 'Aziende'], ['privati', 'Privati'], ['conteggi', 'Conteggi mensili'], ['promo', 'Codici promo'], ['rivenditori', 'Rivenditori'], ['invii', 'Invii email']];

export default function Piattaforma({ sezione = '', id, query = {} }) {
  const { dati: conf } = useDati('/nyxa');
  if (conf && !conf.attivo) {
    return <><Testata titolo="Piattaforma" /><Avviso tipo="ambra">Il connettore Nyxa è spento. <a href="#/impostazioni/nyxa">Collegalo in Impostazioni</a>: da qui gestirai aziende, privati, codici promo e conteggi senza entrare in Nyxa.</Avviso></>;
  }
  if (sezione === 'aziende' && id) return <PaginaAzienda cid={id} />;
  if (sezione === 'privati' && id) return <PaginaPrivato uid={id} email={query.email} />;
  return (
    <>
      <Testata titolo="Piattaforma" sotto="Il lavoro di tutti i giorni su Nyxa, senza entrare nel pannello">
        {conf?.url && <a className="btn ghost" href={`${conf.url}/admin`} target="_blank" rel="noreferrer"><Icona n="collega" s={16} />Apri Nyxa</a>}
      </Testata>
      <div className="mb"><Tabs valore={sezione} onChange={(k) => vai(`/piattaforma${k ? `/${k}` : ''}`)} voci={SEZIONI} /></div>
      {sezione === '' && <Panoramica />}
      {sezione === 'aziende' && <Aziende />}
      {sezione === 'privati' && <Privati />}
      {sezione === 'conteggi' && <ConteggiTutti />}
      {sezione === 'promo' && <Promo />}
      {sezione === 'rivenditori' && <Rivenditori />}
      {sezione === 'invii' && <Invii />}
    </>
  );
}

/** Più chiamate in parallelo: se una manca (permesso del token), le altre si vedono lo stesso. */
function useTante(percorsi) {
  const [r, setR] = useState(null);
  const [giro, setGiro] = useState(0);
  const chiave = percorsi.join('|');
  useEffect(() => {
    let vivo = true;
    Promise.allSettled(percorsi.map((p) => get(NX(p)))).then((x) => { if (vivo) setR(x.map((y) => (y.status === 'fulfilled' ? y.value : null))); });
    return () => { vivo = false; };
  }, [chiave, giro]); // eslint-disable-line react-hooks/exhaustive-deps
  return [r, () => setGiro((g) => g + 1)];
}

// ── Panoramica ──────────────────────────────────────────────────────────────
function Panoramica() {
  const [r] = useTante(['/global-stats', '/metrics/summary', '/metrics/delivery', '/metrics/security-score', '/billing-periods', '/companies']);
  if (!r) return <Caricamento />;
  const [g, m, d, sc, bp, az] = r;
  if (r.every((x) => !x)) return <Avviso tipo="ambra">Nyxa non risponde. Controlla il collegamento in <a href="#/impostazioni/nyxa">Impostazioni → Nyxa</a>.</Avviso>;
  const l1 = m?.livello1 || {};
  const l2 = m?.livello2 || {};
  const vere = (az || []).filter((a) => !a.poolOf); // i clienti finali di un partner stanno sotto il partner
  const problemi = vere.filter((a) => a.paymentHealth && a.paymentHealth.level !== 'regular' && !a.isDemo);
  const sospese = vere.filter((a) => a.suspension && !a.suspension.endedAt);
  return (
    <>
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Aziende e istituti</div><div className="val">{az ? vere.length : g?.companyCount ?? '—'}</div><div className="sotto">{sospese.length ? `${sospese.length} sospese` : 'nessuna sospesa'}</div></div>
        <div className="card kpi"><div className="etich">Persone protette</div><div className="val">{g ? numero(g.employeeCount, 0) : '—'}</div><div className="sotto">nelle aziende</div></div>
        <div className="card kpi"><div className="etich">Punteggio di sicurezza</div><div className="val">{sc?.score ?? '—'}<span className="muted" style={{ fontSize: 16 }}>/100</span></div><div className="sotto">media della piattaforma</div></div>
        <div className="card kpi"><div className="etich">Da fatturare</div><div className={`val ${bp?.totals?.toInvoice ? 'avviso' : ''}`}>{bp?.totals?.toInvoice ?? '—'}</div><div className="sotto">{bp ? `mesi chiusi · ${bp.label}: ${euro(bp.totals.total)}` : ' '}</div></div>
      </div>
      <div className="grid g3 mb">
        <Card titolo="Phishing simulato" icona="scudo">
          <dl className="dati-lista">
            <dt>Email inviate</dt><dd>{numero(l2.phishingInviati ?? g?.phishing?.sent ?? 0, 0)}</dd>
            <dt>Aperte</dt><dd>{pct(l2.tassoAperturaPhishing)}</dd>
            <dt>Clic sul link</dt><dd>{pct(l2.tassoClick)}</dd>
            <dt>Dati inseriti</dt><dd><b>{pct(l2.tassoCaduti)}</b></dd>
          </dl>
        </Card>
        <Card titolo="Dark web" icona="occhio">
          <dl className="dati-lista">
            <dt>Controlli fatti</dt><dd>{numero(l1.scansioni ?? 0, 0)}</dd>
            <dt>Account esposti</dt><dd>{numero(l1.utentiConViolazioni ?? g?.breachCount ?? 0, 0)}</dd>
            <dt>Dati violati</dt><dd>{numero(l1.datiViolati ?? 0, 0)}</dd>
            <dt>Avvisi inviati</dt><dd>{numero(l1.inviati ?? 0, 0)}</dd>
          </dl>
        </Card>
        <Card titolo="Consegna delle email" icona="posta" azioni={<Btn sm v="ghost" onClick={() => vai('/piattaforma/invii')}>Dettagli</Btn>}>
          {!d ? <p className="small muted">Non disponibile (serve il permesso metrics.view).</p> : (
            <dl className="dati-lista">
              <dt>Inviate</dt><dd>{numero(d.inviati, 0)}</dd>
              <dt>Consegnate</dt><dd><b>{pct(d.tassoConsegna)}</b></dd>
              <dt>Rimbalzate</dt><dd>{pct(d.tassoBounce)}{d.bounceHard ? <span className="muted"> · {d.bounceHard} definitive</span> : null}</dd>
              <dt>Fallite</dt><dd>{numero(d.falliti ?? 0, 0)}</dd>
            </dl>
          )}
        </Card>
      </div>
      <Card titolo="Da seguire" icona="campana">
        {!problemi.length && !sospese.length ? <p className="small muted" style={{ margin: 0 }}>Nessuna azienda con pagamenti in ritardo o servizio sospeso.</p> : (
          <table className="tabella">
            <tbody>{[...sospese, ...problemi.filter((a) => !sospese.includes(a))].map((a) => (
              <tr key={a.id} className="cliccabile" onClick={() => vai(`/piattaforma/aziende/${a.id}`)}>
                <td><b>{a.name}</b><div className="tiny muted">{a.contactEmail}</div></td>
                <td><StatoAzienda a={a} /></td>
                <td>{a.paymentHealth && a.paymentHealth.level !== 'regular' ? <Badge c={SALUTE[a.paymentHealth.level]}>{a.paymentHealth.label}: {a.paymentHealth.overdueCount} {a.paymentHealth.overdueCount === 1 ? 'fattura' : 'fatture'} in ritardo, fino a {a.paymentHealth.maxDaysLate} giorni</Badge> : null}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </>
  );
}

// ── Aziende ─────────────────────────────────────────────────────────────────
function Aziende() {
  const [tipo, setTipo] = useState('');
  const { dati, caricamento } = useDati(NX(`/companies${tipo ? `?kind=${tipo}` : ''}`));
  const { dati: clienti } = useDati('/clienti?limite=1000&nyxa=1');
  const [q, setQ] = useState('');
  if (!dati) return caricamento ? <Caricamento /> : null;
  const qq = q.trim().toLowerCase();
  const perNyxa = Object.fromEntries((clienti?.clienti || []).filter((c) => c.nyxa_id).map((c) => [c.nyxa_id, c.id]));
  const lista = dati.filter((a) => !a.poolOf && (!qq || `${a.name} ${a.contactEmail}`.toLowerCase().includes(qq))).sort((x, y) => String(x.name).localeCompare(String(y.name)));
  return (
    <div className="card">
      <div className="filtri" style={{ padding: '12px 14px 0' }}>
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Nome o email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Tabs valore={tipo} onChange={setTipo} voci={[['', 'Tutte'], ['business', 'Aziende'], ['school', 'Istituti']]} />
      </div>
      {!lista.length ? <Vuoto icona="clienti" titolo="Nessuna azienda" /> : (
        <table className="tabella">
          <thead><tr><th>Azienda</th><th>Stato</th><th>Pagamenti</th><th className="num">Soddisfazione</th><th>Dal</th><th /></tr></thead>
          <tbody>{lista.map((a) => (
            <tr key={a.id} className="cliccabile" onClick={() => vai(`/piattaforma/aziende/${a.id}`)}>
              <td><b>{a.name}</b>{a.kind === 'school' && <Badge c="viola" nodot> istituto</Badge>}{a.partner?.enabled && <> <Badge c="acqua" nodot>Partner</Badge></>}<div className="tiny muted">{a.contactEmail || '—'}</div></td>
              <td><StatoAzienda a={a} /></td>
              <td>{a.paymentHealth ? <Badge c={SALUTE[a.paymentHealth.level]}>{a.paymentHealth.label}</Badge> : '—'}</td>
              <td className="num">{a.satisfactionScore != null ? `${a.satisfactionScore}/100` : '—'}</td>
              <td className="small nowrap">{data(a.createdAt)}</td>
              <td onClick={(e) => e.stopPropagation()}>{perNyxa[a.id] && <Btn sm v="ghost" icona="clienti" title="Scheda cliente in Nautilus" onClick={() => vai(`/clienti/${perNyxa[a.id]}`)} />}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

function PaginaAzienda({ cid }) {
  const { dati: a } = useDati(NX(`/companies/${enc(cid)}`));
  const { dati: cl } = useDati(`/clienti?limite=5&nyxa_id=${enc(cid)}`);
  // I clienti finali di un partner stanno su Nyxa in un'azienda d'appoggio: qui si apre sempre il partner.
  useEffect(() => { if (a?.poolOf) window.location.replace(`#/piattaforma/aziende/${a.poolOf}`); }, [a?.poolOf]);
  if (a?.poolOf) return <Caricamento />;
  const cliente = cl?.clienti?.find((c) => c.nyxa_id === cid);
  return (
    <>
      <Testata titolo={a?.partner?.enabled ? `${a.name} · Partner` : a?.name || 'Azienda'} crumb={<a href="#/piattaforma/aziende">Piattaforma · Aziende</a>} sotto={a?.contactEmail}>
        {cliente && <Btn icona="clienti" onClick={() => vai(`/clienti/${cliente.id}`)}>Scheda cliente</Btn>}
      </Testata>
      <AziendaNyxa cid={cid} />
    </>
  );
}

// ── Privati ─────────────────────────────────────────────────────────────────
function Privati() {
  const [stato, setStato] = useState('');
  const [q, setQ] = useState(''); const [qq, setQq] = useState('');
  useEffect(() => { const t = setTimeout(() => setQq(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const { dati, caricamento, ricarica } = useDati(NX(`/private-users?status=${stato}&search=${enc(qq)}`));
  const [nuovo, setNuovo] = useState(false);
  const lista = dati || [];
  return (
    <div className="card">
      <div className="card-head"><h3><Icona n="clienti" s={16} /> Privati su Nyxa</h3><Btn sm v="primario" icona="piu" onClick={() => setNuovo(true)}>Nuovo abbonato</Btn></div>
      <div className="filtri" style={{ padding: '12px 14px 0' }}>
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Nome o email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Scelta vuota="Ogni stato" opzioni={Object.entries(STATI_ABB).map(([k, v]) => [k, v[0]])} value={stato} onChange={(e) => setStato(e.target.value)} />
      </div>
      {!dati ? (caricamento ? <Caricamento /> : null) : !lista.length ? <Vuoto icona="clienti" titolo="Nessun privato" /> : (
        <table className="tabella">
          <thead><tr><th>Persona</th><th>Variante</th><th className="num">Prezzo</th><th>Stato</th><th className="num">Violazioni</th><th>Iscritto</th></tr></thead>
          <tbody>{lista.slice(0, 500).map((u) => (
            <tr key={u.id} className="cliccabile" onClick={() => vai(`/piattaforma/privati/${u.id}?email=${enc(u.email)}`)}>
              <td><b>{u.name || u.email}</b>{u.name && <div className="tiny muted">{u.email}</div>}{u.orgName && <div className="tiny muted">invitato da {u.orgName}</div>}</td>
              <td>{PIANI[u.plan] || u.plan}{u.family?.role === 'owner' && <span className="tiny muted"> · famiglia</span>}</td>
              <td className="num">{u.planPrice != null ? euro(u.planPrice) : '—'}</td>
              <td><Badge c={STATI_ABB[u.status]?.[1]}>{STATI_ABB[u.status]?.[0] || u.status}</Badge></td>
              <td className="num">{u.breaches?.length ? <b style={{ color: 'var(--amber)' }}>{u.breaches.length}</b> : 0}</td>
              <td className="small nowrap">{data(u.createdAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {lista.length > 500 && <p className="small muted" style={{ padding: 12 }}>Mostrati i primi 500 su {lista.length}: usa la ricerca.</p>}
      {nuovo && <NuovoPrivato onChiudi={(u) => { setNuovo(false); if (u) ricarica(); }} />}
    </div>
  );
}

function PaginaPrivato({ uid, email }) {
  const { dati: cl } = useDati(`/clienti?limite=5&nyxa_id=${enc(`u:${uid}`)}`);
  const cliente = cl?.clienti?.find((c) => c.nyxa_id === `u:${uid}`);
  return (
    <>
      <Testata titolo={cliente?.nome_visualizzato || email || 'Privato'} crumb={<a href="#/piattaforma/privati">Piattaforma · Privati</a>} sotto={email}>
        {cliente && <Btn icona="clienti" onClick={() => vai(`/clienti/${cliente.id}`)}>Scheda cliente</Btn>}
      </Testata>
      <PrivatoNyxa uid={uid} email={email || cliente?.email} />
    </>
  );
}

// ── Conteggi mensili di tutte le aziende ──────────────────────────────────────
function ConteggiTutti() {
  const [periodo, setPeriodo] = useState('');
  const { dati, caricamento, ricarica } = useDati(NX(`/billing-periods${periodo ? `?period=${periodo}` : ''}`));
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const { toast } = useApp();
  const aggiorna = async () => { await esegui(() => post(NX('/billing-periods/refresh')), 'Conteggi ricalcolati'); ricarica(); };
  const fattura = async (rw) => {
    if (!(await conferma(`Creare su Nyxa la fattura di ${rw.companyName} per ${rw.label} (${euro(rw.totals.total)} + IVA)?`, { ok: 'Crea la fattura' }))) return;
    await esegui(() => post(NX(`/companies/${enc(rw.companyId)}/billing-periods/${enc(rw.period)}/invoice`)), 'Fattura creata su Nyxa');
    ricarica();
  };
  const fatturaTutte = async (righe) => {
    if (!(await conferma(`Creare le ${righe.length} fatture dei mesi chiusi (${euro(righe.reduce((s, x) => s + x.totals.total, 0))} + IVA)? Poi arrivano in Nautilus come bozze da emettere.`, { ok: `Crea ${righe.length} fatture` }))) return;
    let fatte = 0;
    for (const rw of righe) { try { await post(NX(`/companies/${enc(rw.companyId)}/billing-periods/${enc(rw.period)}/invoice`)); fatte++; } catch (e) { toast(`${rw.companyName}: ${e.message}`, 'errore'); } }
    try { await post('/nyxa/sincronizza'); } catch { /* ci penserà la sincronizzazione automatica */ }
    toast(`${fatte} fatture create e portate in Nautilus come bozze`); ricarica();
  };
  if (!dati) return caricamento ? <Caricamento /> : null;
  const righe = (dati.rows || []).slice().sort((x, y) => String(x.companyName).localeCompare(String(y.companyName)));
  const daFatturare = righe.filter((x) => x.status === 'closed' && !x.invoiceId && x.totals?.total > 0);
  const t = dati.totals || {};
  return (
    <>
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Totale del mese</div><div className="val">{euro(t.total)}</div><div className="sotto">IVA esclusa</div></div>
        <div className="card kpi"><div className="etich">Clienti fatturabili</div><div className="val">{t.clients ?? 0}</div><div className="sotto">{numero(t.units ?? 0, 0)} persone</div></div>
        <div className="card kpi"><div className="etich">Già fatturati</div><div className="val">{t.invoiced ?? 0}</div><div className="sotto"> </div></div>
        <div className={`card kpi ${t.toInvoice ? 'avviso' : ''}`}><div className="etich">Da fatturare</div><div className="val">{t.toInvoice ?? 0}</div><div className="sotto">mesi chiusi senza fattura</div></div>
      </div>
      <div className="card">
        <div className="card-head">
          <h3><Icona n="euro" s={16} /> {dati.label}</h3>
          <div className="row">
            <Scelta opzioni={(dati.periods || []).map((p) => [p, p])} value={periodo || dati.period} onChange={(e) => setPeriodo(e.target.value)} />
            <Btn sm v="ghost" icona="aggiorna" onClick={aggiorna} disabled={occupato}>Ricalcola</Btn>
            {daFatturare.length > 0 && <Btn sm v="primario" icona="documenti" onClick={() => fatturaTutte(daFatturare)} disabled={occupato}>Fattura tutti ({daFatturare.length})</Btn>}
          </div>
        </div>
        {!righe.length ? <Vuoto icona="euro">Nessun conteggio per questo mese.</Vuoto> : (
          <table className="tabella">
            <thead><tr><th>Azienda</th><th className="num">Persone</th><th className="num">A persona</th><th className="num">Totale</th><th>Stato</th><th /></tr></thead>
            <tbody>{righe.map((rw) => (
              <tr key={rw.id || rw.companyId}>
                <td><a href={`#/piattaforma/aziende/${rw.companyId}`}><b>{rw.companyName}</b></a>{rw.totals?.partial && <div className="tiny muted">{rw.totals.billableDays}/{rw.totals.daysInMonth} giorni</div>}{rw.totals?.firstMonthFree && <div className="tiny muted">primo mese gratuito</div>}</td>
                <td className="num">{rw.totals?.units ?? 0}</td>
                <td className="num">{rw.totals?.perUser != null ? euro(rw.totals.perUser) : '—'}</td>
                <td className="num"><b>{euro(rw.totals?.total)}</b></td>
                <td>{rw.invoiceId ? <Badge c="verde">Fatturato</Badge> : rw.status === 'closed' ? <Badge c="ambra">Da fatturare</Badge> : <Badge c="blu">In corso</Badge>}</td>
                <td>{rw.status === 'closed' && !rw.invoiceId && rw.totals?.total > 0 && <Btn sm onClick={() => fattura(rw)} disabled={occupato}>Crea fattura</Btn>}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr><td>Totale</td><td className="num">{numero(t.units ?? 0, 0)}</td><td /><td className="num">{euro(t.total)}</td><td colSpan={2} /></tr></tfoot>
          </table>
        )}
      </div>
    </>
  );
}

// ── Codici promo ────────────────────────────────────────────────────────────
const STATI_PROMO = { valid: ['Valido', 'verde'], disabled: ['Disattivato', 'grigio'], scheduled: ['Non ancora valido', 'blu'], expired: ['Scaduto', 'grigio'], exhausted: ['Esaurito', 'ambra'] };

function Promo() {
  const { dati, caricamento, ricarica } = useDati(NX('/promo-codes'));
  const [q, setQ] = useState('');
  const [lotto, setLotto] = useState('');
  const [nuovo, setNuovo] = useState(false);
  const [aperto, setAperto] = useState(null);
  const [esegui, occupato] = useAzione();
  const attiva = async (body, msg) => { await esegui(() => post(NX('/promo-codes/bulk'), body), msg); ricarica(); };
  if (!dati) return caricamento ? <Caricamento /> : null;
  const qq = q.trim().toUpperCase();
  const codici = (dati.codes || []).filter((c) => (!lotto || c.batchId === lotto) && (!qq || c.code.includes(qq) || String(c.note || '').toUpperCase().includes(qq)));
  return (
    <>
      {dati.batches?.length > 0 && (
        <div className="card mb">
          <div className="card-head"><h3><Icona n="copia" s={16} /> Lotti</h3></div>
          <table className="tabella">
            <thead><tr><th>Lotto</th><th>Sconto</th><th className="num">Codici</th><th className="num">Usati</th><th className="num">Validi</th><th>Creato</th><th /></tr></thead>
            <tbody>{dati.batches.map((b) => (
              <tr key={b.batchId} className={lotto === b.batchId ? 'sel' : 'cliccabile'} onClick={() => setLotto(lotto === b.batchId ? '' : b.batchId)}>
                <td><b>{b.batchName}</b></td><td className="small">{b.benefits}</td>
                <td className="num">{b.count}</td><td className="num">{b.used}</td><td className="num">{b.active}</td>
                <td className="small nowrap">{data(b.createdAt)}</td>
                <td className="nowrap" onClick={(e) => e.stopPropagation()}>
                  <Btn sm v="ghost" icona="scarica" title="Scarica i codici in CSV" onClick={() => salvaTesto(`${b.batchName}.csv`, ['codice;stato;usi', ...(dati.codes || []).filter((c) => c.batchId === b.batchId).map((c) => `${c.code};${STATI_PROMO[c.status]?.[0] || c.status};${c.usedCount || 0}`)].join('\n'), 'text/csv')} />
                  {b.active > 0 ? <Btn sm v="ghost" onClick={() => attiva({ action: 'deactivate', batchId: b.batchId }, 'Lotto disattivato')} disabled={occupato}>Disattiva</Btn>
                    : <Btn sm v="ghost" onClick={() => attiva({ action: 'activate', batchId: b.batchId }, 'Lotto riattivato')} disabled={occupato}>Attiva</Btn>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="card">
        <div className="card-head"><h3><Icona n="stella" s={16} /> Codici{lotto ? ' del lotto scelto' : ''}</h3><div className="row">{lotto && <Btn sm v="ghost" onClick={() => setLotto('')}>Tutti i codici</Btn>}<Btn sm v="primario" icona="piu" onClick={() => setNuovo(true)}>Nuovi codici</Btn></div></div>
        <div className="filtri" style={{ padding: '12px 14px 0' }}>
          <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Codice o nota" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        {!codici.length ? <Vuoto icona="stella" titolo="Nessun codice">Sconti per i privati: un codice per una promozione o un lotto di codici unici.</Vuoto> : (
          <table className="tabella">
            <thead><tr><th>Codice</th><th>Sconto</th><th>Validità</th><th className="num">Usi</th><th>Stato</th><th /></tr></thead>
            <tbody>{codici.slice(0, 400).map((c) => (
              <tr key={c.id} className="cliccabile" onClick={() => setAperto(c)}>
                <td><code>{c.code}</code>{c.note && <div className="tiny muted">{c.note}</div>}</td>
                <td className="small">{c.summary}{c.rules?.newOnly ? ' · solo nuovi' : ''}{c.rules?.plans?.length ? ` · ${c.rules.plans.map((p) => PIANI[p] || p).join(', ')}` : ''}</td>
                <td className="small nowrap">{c.rules?.validFrom ? `dal ${data(c.rules.validFrom)} ` : ''}{c.rules?.validUntil ? `al ${data(c.rules.validUntil)}` : !c.rules?.validFrom ? 'sempre' : ''}</td>
                <td className="num">{c.usedCount || 0}{c.rules?.maxUses ? `/${c.rules.maxUses}` : ''}</td>
                <td><Badge c={STATI_PROMO[c.status]?.[1]}>{STATI_PROMO[c.status]?.[0] || c.status}</Badge></td>
                <td onClick={(e) => e.stopPropagation()}>{c.active === false ? <Btn sm v="ghost" onClick={() => attiva({ action: 'activate', ids: [c.id] }, 'Codice attivato')}>Attiva</Btn> : <Btn sm v="ghost" onClick={() => attiva({ action: 'deactivate', ids: [c.id] }, 'Codice disattivato')}>Disattiva</Btn>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <p className="small muted" style={{ padding: '10px 16px' }}>Per eliminare un codice usa il pannello di Nyxa: da qui si disattiva, e chi l'ha già usato tiene lo sconto.</p>
      </div>
      {nuovo && <NuoviCodici max={dati.maxBatch} piani={dati.plans} onChiudi={(r) => { setNuovo(false); if (r) ricarica(); }} />}
      {aperto && <DettaglioCodice c={aperto} onChiudi={(ok) => { setAperto(null); if (ok) ricarica(); }} />}
    </>
  );
}

function NuoviCodici({ max = 5000, piani = ['base', 'completo', 'totale'], onChiudi }) {
  const [v, setV] = useState({ modo: 'uno', code: '', count: 50, prefix: '', length: 8, groupSize: 4, value: 20, durationMonths: 3, sempre: false, validFrom: '', validUntil: '', maxUses: '', newOnly: true, plans: [], note: '', batchName: '' });
  const [esempi, setEsempi] = useState(null);
  const [creati, setCreati] = useState(null);
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const formato = { prefix: v.prefix, length: Number(v.length), groupSize: Number(v.groupSize), alphabet: 'safe' };
  useEffect(() => {
    if (v.modo !== 'lotto') return undefined;
    const t = setTimeout(() => post(NX('/promo-codes/preview'), { format: formato }).then((r) => setEsempi(r.examples)).catch(() => setEsempi(null)), 300);
    return () => clearTimeout(t);
  }, [v.modo, v.prefix, v.length, v.groupSize]); // eslint-disable-line react-hooks/exhaustive-deps
  const crea = async () => {
    const body = {
      benefits: { plan: { value: Number(v.value), durationMonths: v.sempre ? null : Number(v.durationMonths) } },
      rules: { validFrom: v.validFrom || null, validUntil: v.validUntil || null, maxUses: v.maxUses === '' ? null : Number(v.maxUses), newOnly: v.newOnly, plans: v.plans },
      note: v.note,
      ...(v.modo === 'uno' ? { code: v.code } : { count: Number(v.count), format: formato, batchName: v.batchName || undefined }),
    };
    setCreati(await esegui(() => post(NX('/promo-codes'), body), v.modo === 'uno' ? 'Codice creato' : 'Lotto creato'));
  };
  const scaricaCsv = () => salvaTesto(`${v.batchName || 'codici-promo'}.csv`, ['codice', ...creati.codes.map((c) => c.code)].join('\n'), 'text/csv');
  if (creati) {
    return (
      <Modale titolo="Codici creati" onChiudi={() => onChiudi(creati)} piede={<>{creati.codes.length > 1 && <Btn icona="scarica" onClick={scaricaCsv}>Scarica CSV</Btn>}<Btn v="primario" onClick={() => onChiudi(creati)}>Fatto</Btn></>}>
        <p style={{ marginTop: 0 }}>{creati.codes.length === 1 ? 'Il codice è attivo:' : `${creati.codes.length} codici attivi. Primi esempi:`}</p>
        <div className="row-wrap">{creati.codes.slice(0, 12).map((c) => <code key={c.id} className="chip">{c.code}</code>)}</div>
      </Modale>
    );
  }
  return (
    <Modale titolo="Nuovi codici promo" larghezza="largo" onChiudi={() => onChiudi(null)} onInvia={crea}
      piede={<><Btn onClick={() => onChiudi(null)}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato || (v.modo === 'uno' && !v.code) || !v.value}>{v.modo === 'uno' ? 'Crea il codice' : `Crea ${v.count} codici`}</Btn></>}>
      <div className="mb"><Tabs valore={v.modo} onChange={(m) => setV({ ...v, modo: m })} voci={[['uno', 'Un codice per tutti'], ['lotto', 'Lotto di codici unici']]} /></div>
      <div className="form-grid">
        {v.modo === 'uno' ? (
          <Campo label="Codice" obbl className="c12" hint="3-40 caratteri: lettere, numeri, - o _. Esempio: NATALE2026"><Input value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} autoFocus /></Campo>
        ) : (
          <>
            <Campo label="Quanti" className="c3"><Input type="number" min={2} max={max} value={v.count} onChange={set('count')} /></Campo>
            <Campo label="Prefisso" className="c3"><Input value={v.prefix} onChange={(e) => setV({ ...v, prefix: e.target.value.toUpperCase() })} placeholder="FIERA" /></Campo>
            <Campo label="Lunghezza" className="c3"><Input type="number" min={4} max={24} value={v.length} onChange={set('length')} /></Campo>
            <Campo label="Gruppi di" className="c3" hint="0 = senza trattini"><Input type="number" min={0} max={12} value={v.groupSize} onChange={set('groupSize')} /></Campo>
            <Campo label="Nome del lotto" className="c12"><Input value={v.batchName} onChange={set('batchName')} placeholder="Fiera di Bergamo, novembre" /></Campo>
            {Array.isArray(esempi) && <div className="c12 small muted">Esempi: {esempi.slice(0, 4).map((x) => <code key={x} style={{ marginRight: 8 }}>{x}</code>)}</div>}
          </>
        )}
        <Campo label="Sconto" obbl className="c4"><div className="row"><Input type="number" min={1} max={100} value={v.value} onChange={set('value')} /><span>%</span></div></Campo>
        <Campo label="Per" className="c4"><div className="row"><Input type="number" min={1} max={120} value={v.durationMonths} onChange={set('durationMonths')} disabled={v.sempre} /><span>mesi</span></div></Campo>
        <div className="c4" style={{ alignSelf: 'end', paddingBottom: 8 }}><Spunta label="Per sempre" checked={v.sempre} onChange={(x) => setV({ ...v, sempre: x })} /></div>
        <Campo label="Valido dal" className="c4"><Input type="date" value={v.validFrom} onChange={set('validFrom')} /></Campo>
        <Campo label="Al" className="c4"><Input type="date" value={v.validUntil} onChange={set('validUntil')} /></Campo>
        <Campo label="Utilizzi massimi" className="c4" hint={v.modo === 'lotto' ? 'Per ogni codice' : 'Vuoto = illimitati'}><Input type="number" min={1} value={v.maxUses} onChange={set('maxUses')} /></Campo>
        <div className="c12 row-wrap" style={{ gap: 16 }}>
          <span className="small muted">Varianti:</span>
          {piani.map((p) => <Spunta key={p} label={PIANI[p] || p} checked={v.plans.includes(p)} onChange={(x) => setV({ ...v, plans: x ? [...v.plans, p] : v.plans.filter((y) => y !== p) })} />)}
          <span className="tiny faint">nessuna = tutte</span>
        </div>
        <div className="c12"><Spunta label="Solo per chi si iscrive adesso (non per chi è già abbonato)" checked={v.newOnly} onChange={(x) => setV({ ...v, newOnly: x })} /></div>
        <Campo label="Nota interna" className="c12"><Input value={v.note} onChange={set('note')} placeholder="Per chi è, dove l'abbiamo dato" /></Campo>
      </div>
    </Modale>
  );
}

function DettaglioCodice({ c, onChiudi }) {
  const { dati } = useDati(NX(`/promo-codes/${enc(c.id)}`));
  const [nota, setNota] = useState(c.note || '');
  const [esegui, occupato] = useAzione();
  const usi = dati?.redemptions || [];
  const salva = async () => { await esegui(() => put(NX(`/promo-codes/${enc(c.id)}`), { note: nota }), 'Nota salvata'); onChiudi(true); };
  return (
    <Modale titolo={c.code} onChiudi={() => onChiudi(false)} piede={<><Btn onClick={() => onChiudi(false)}>Chiudi</Btn><Btn v="primario" onClick={salva} disabled={occupato || nota === (c.note || '')}>Salva la nota</Btn></>}>
      <dl className="dati-lista">
        <dt>Sconto</dt><dd>{c.summary}</dd>
        <dt>Stato</dt><dd><Badge c={STATI_PROMO[c.status]?.[1]}>{STATI_PROMO[c.status]?.[0] || c.status}</Badge></dd>
        <dt>Creato</dt><dd>{dataOra(c.createdAt)}{c.batchName ? ` · ${c.batchName}` : ''}</dd>
      </dl>
      <Campo label="Nota interna" className="mt"><Input value={nota} onChange={(e) => setNota(e.target.value)} /></Campo>
      <h4 className="mt-l">Chi l'ha usato</h4>
      {!dati ? <Caricamento /> : !usi.length ? <p className="small muted">Nessuno, per ora.</p> : (
        <table className="tabella">
          <tbody>{usi.map((x, i) => <tr key={i}><td>{x.subject ? <><b>{x.subject.name || x.subject.email}</b>{x.subject.name && <div className="tiny muted">{x.subject.email}</div>}</> : <span className="faint">account eliminato</span>}</td><td className="small">{PIANI[x.plan] || x.plan || ''}</td><td className="small nowrap">{dataOra(x.at)}</td></tr>)}</tbody>
        </table>
      )}
    </Modale>
  );
}

// ── Invii email: consegna, rimbalzi, indirizzi esclusi ────────────────────────
function Invii() {
  const [r, ricarica] = useTante(['/metrics/delivery', '/metrics/bounces', '/suppressions']);
  const [nuovo, setNuovo] = useState(false);
  const [q, setQ] = useState('');
  const [esegui] = useAzione();
  const conferma = useConferma();
  if (!r) return <Caricamento />;
  const [d, b, s] = r;
  const qq = q.trim().toLowerCase();
  const esclusi = (s || []).filter((x) => !qq || String(x.email).includes(qq));
  const riabilita = async (x) => { if (await conferma(`Riabilitare ${x.email}? Torna a ricevere le email di Nyxa.`, { ok: 'Riabilita' })) { await esegui(() => del(NX(`/suppressions/${enc(x.id)}`)), 'Indirizzo riabilitato'); ricarica(); } };
  return (
    <>
      {d && (
        <div className="grid g4 mb">
          <div className="card kpi"><div className="etich">Email inviate</div><div className="val">{numero(d.inviati, 0)}</div><div className="sotto">{numero(d.consegnati, 0)} consegnate</div></div>
          <div className="card kpi"><div className="etich">Tasso di consegna</div><div className="val">{pct(d.tassoConsegna)}</div><div className="sotto">{d.fallitiSmtp ? `${d.fallitiSmtp} errori del server di posta` : ' '}</div></div>
          <div className={`card kpi ${d.tassoBounce > 3 ? 'avviso' : ''}`}><div className="etich">Rimbalzi</div><div className="val">{pct(d.tassoBounce)}</div><div className="sotto">{d.bounceHard} definitivi · {d.bounceSoft} temporanei</div></div>
          <div className="card kpi"><div className="etich">Indirizzi esclusi</div><div className="val">{(s || []).length}</div><div className="sotto">non ricevono più nulla</div></div>
        </div>
      )}
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card titolo="Rimbalzi recenti" icona="attenzione" pad={false}>
          {!b?.recenti?.length ? <Vuoto icona="posta">Nessun rimbalzo recente.</Vuoto> : (
            <table className="tabella">
              <tbody>{b.recenti.slice(0, 30).map((x, i) => (
                <tr key={i}><td><b>{x.recipient}</b><div className="tiny muted ellipsis" style={{ maxWidth: 320 }} title={x.diagnostic}>{x.diagnostic || x.status}</div></td><td><Badge c={x.tipo === 'hard' ? 'rosso' : 'ambra'}>{x.tipo === 'hard' ? 'Definitivo' : 'Temporaneo'}</Badge></td><td className="small nowrap">{dataOra(x.ts)}</td></tr>
              ))}</tbody>
            </table>
          )}
        </Card>
        <Card titolo="Indirizzi esclusi dagli invii" icona="chiudi" pad={false} azioni={<Btn sm icona="piu" onClick={() => setNuovo(true)}>Escludi un indirizzo</Btn>}>
          <div className="filtri" style={{ padding: '12px 14px 0' }}><div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Email" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
          {!s ? <p className="small muted" style={{ padding: 14 }}>Non disponibile: al token serve il permesso settings.manage.</p> : !esclusi.length ? <Vuoto icona="posta">Nessun indirizzo escluso.</Vuoto> : (
            <table className="tabella">
              <tbody>{esclusi.slice(0, 200).map((x) => (
                <tr key={x.id}><td><b>{x.email}</b><div className="tiny muted">{x.reason || x.source}</div></td><td className="small nowrap">{data(x.createdAt)}</td><td><Btn sm v="ghost" onClick={() => riabilita(x)}>Riabilita</Btn></td></tr>
              ))}</tbody>
            </table>
          )}
        </Card>
      </div>
      {nuovo && <NuovaEsclusione onChiudi={(ok) => { setNuovo(false); if (ok) ricarica(); }} />}
    </>
  );
}

function NuovaEsclusione({ onChiudi }) {
  const [v, setV] = useState({ email: '', reason: '' });
  const [esegui, occupato] = useAzione();
  const salva = async () => { await esegui(() => post(NX('/suppressions'), { email: v.email, reason: v.reason || 'richiesta dell\'interessato' }), 'Indirizzo escluso'); onChiudi(true); };
  return (
    <Modale titolo="Escludi un indirizzo dagli invii" onChiudi={() => onChiudi(false)} onInvia={salva}
      piede={<><Btn onClick={() => onChiudi(false)}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato || !v.email}>Escludi</Btn></>}>
      <p className="small muted" style={{ marginTop: 0 }}>Nyxa non gli manderà più nessuna email (avvisi, phishing simulato, newsletter). Si può riabilitare.</p>
      <div className="form-grid">
        <Campo label="Email" obbl className="c12"><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} autoFocus /></Campo>
        <Campo label="Motivo" className="c12"><Area rows={2} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="Richiesta dell'interessato, casella chiusa…" /></Campo>
      </div>
    </Modale>
  );
}

