// Impostazioni: azienda, modello di vendita, documenti, IVA e pagamenti, listino, Nyxa, Sibill, Stripe, banca, email, richiami,
// solleciti, assistenza, utenti, backup.
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Avviso, Badge, Btn, Campo, Caricamento, Card, Input, Area, Modale, Scelta, Spunta, Testata, Vuoto, useApp, useAzione, useConferma, useDati, vai } from '../ui.jsx';
import { del, fileInBase64, get, post, put, scarica } from '../api.js';
import { MODALITA, REGIMI, RUOLI, dataOra, euro } from '../formato.js';
import { SceltaCanali } from './Accesso.jsx';

const SEZIONI = [
  ['azienda', 'Azienda', 'impostazioni'], ['vendite', 'Modello di vendita', 'stella'], ['documenti', 'Documenti e numerazione', 'documenti'],
  ['iva', 'IVA e pagamenti', 'euro'], ['articoli', 'Listino', 'nota'], ['nyxa', 'Connettore Nyxa', 'collega'], ['sibill', 'Sibill (SdI)', 'ricevute'], ['stripe', 'Stripe', 'euro'], ['banca', 'Banca', 'banca'],
  ['email', 'Posta in uscita', 'posta', 'admin'], ['solleciti', 'Solleciti di pagamento', 'campana'], ['assistenza', 'Assistenza', 'cuffie'],
  ['appuntamenti', 'Appuntamenti e richiami', 'agenda', null, 'diretta'],
  ['societa', 'Società', 'cartella', 'gruppo'], ['utenti', 'Utenti', 'clienti', 'gruppo'], ['manutenzione', 'Backup e importazioni', 'scudo', 'admin'], ['registro', 'Registro attività', 'info'],
];

export default function Impostazioni({ sezione = 'azienda' }) {
  const { admin, ha, gruppo } = useApp();
  const voci = SEZIONI.filter(([, , , ruolo, canale]) => (!ruolo || (ruolo === 'gruppo' ? gruppo : admin)) && (!canale || ha(canale)));
  const Corpo = { azienda: Azienda, vendite: Vendite, documenti: Documenti, iva: Iva, articoli: Articoli, nyxa: Nyxa, sibill: Sibill, stripe: Stripe, banca: Banca, email: Email, solleciti: Solleciti, assistenza: AssistenzaImp, appuntamenti: Appuntamenti, societa: Societa, utenti: Utenti, manutenzione: Manutenzione, registro: Registro }[sezione] || Azienda;
  return (
    <>
      <Testata titolo="Impostazioni" />
      <div className="impostazioni">
        <nav className="imp-menu">
          {voci.map(([k, t, i]) => <a key={k} href={`#/impostazioni/${k}`} className={sezione === k ? 'on' : ''}><Icona n={i} s={16} />{t}</a>)}
        </nav>
        <div className="col gap-l" style={{ minWidth: 0 }}><Corpo /></div>
      </div>
    </>
  );
}

/** Carica e salva una sezione di impostazioni generiche. */
function useSezione(nome) {
  const { dati, ricarica } = useDati('/impostazioni');
  const [v, setV] = useState(null);
  useEffect(() => { if (dati) setV(dati[nome]); }, [dati, nome]);
  const [esegui, occupato] = useAzione();
  const salva = async (val = v) => { const r = await esegui(() => put(`/impostazioni/${nome}`, val), 'Impostazioni salvate'); setV(r); ricarica(); return r; };
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  return { v, setV, set, salva, occupato, tutte: dati };
}

function Salva({ onClick, occupato }) { return <div className="row"><div className="grow" /><Btn v="primario" icona="ok" onClick={() => onClick()} disabled={occupato}>Salva</Btn></div>; }

function Azienda() {
  const { ricaricaStato } = useApp();
  const { v, set, salva, occupato } = useSezione('azienda');
  if (!v) return <Caricamento />;
  const salvaE = async () => { await salva(); ricaricaStato(); };
  return (
    <>
      <Card titolo="Dati dell'azienda" icona="impostazioni">
        <p className="muted small" style={{ marginTop: 0 }}>Compaiono come cedente nelle fatture elettroniche e nei PDF. Servono per emettere.</p>
        <div className="form-grid">
          <Campo label="Ragione sociale" obbl className="c8"><Input value={v.ragione_sociale} onChange={set('ragione_sociale')} /></Campo>
          <Campo label="Regime fiscale" className="c4"><Scelta opzioni={REGIMI} value={v.regime_fiscale} onChange={set('regime_fiscale')} /></Campo>
          <Campo label="Partita IVA" obbl className="c4"><Input value={v.partita_iva} onChange={set('partita_iva')} inputMode="numeric" /></Campo>
          <Campo label="Codice fiscale" className="c4"><Input value={v.codice_fiscale} onChange={set('codice_fiscale')} style={{ textTransform: 'uppercase' }} /></Campo>
          <Campo label="PEC" className="c4"><Input value={v.pec} onChange={set('pec')} /></Campo>
          <Campo label="Indirizzo" obbl className="c6"><Input value={v.indirizzo} onChange={set('indirizzo')} /></Campo>
          <Campo label="CAP" obbl className="c2"><Input value={v.cap} onChange={set('cap')} maxLength={5} /></Campo>
          <Campo label="Comune" obbl className="c3"><Input value={v.comune} onChange={set('comune')} /></Campo>
          <Campo label="Prov." className="c1"><Input value={v.provincia} onChange={set('provincia')} maxLength={2} style={{ textTransform: 'uppercase' }} /></Campo>
          <Campo label="Telefono" className="c4"><Input value={v.telefono} onChange={set('telefono')} /></Campo>
          <Campo label="Email" className="c4"><Input value={v.email} onChange={set('email')} /></Campo>
          <Campo label="Banca" className="c4"><Input value={v.banca} onChange={set('banca')} /></Campo>
          <Campo label="IBAN" className="c12" hint="Va nella fattura quando il pagamento è con bonifico"><Input value={v.iban} onChange={set('iban')} className="mono" style={{ textTransform: 'uppercase' }} /></Campo>
          <div className="sezione-form">Iscrizione al REA (società)</div>
          <Campo label="Ufficio (prov.)" className="c3"><Input value={v.rea_ufficio} onChange={set('rea_ufficio')} maxLength={2} /></Campo>
          <Campo label="Numero REA" className="c3"><Input value={v.rea_numero} onChange={set('rea_numero')} /></Campo>
          <Campo label="Capitale sociale €" className="c2"><Input value={v.capitale_sociale} onChange={set('capitale_sociale')} /></Campo>
          <Campo label="Socio unico" className="c2"><Scelta vuota="—" opzioni={[['SU', 'Sì'], ['SM', 'No']]} value={v.socio_unico} onChange={set('socio_unico')} /></Campo>
          <Campo label="Liquidazione" className="c2"><Scelta opzioni={[['LN', 'No'], ['LS', 'Sì']]} value={v.stato_liquidazione} onChange={set('stato_liquidazione')} /></Campo>
        </div>
      </Card>
      <Salva onClick={salvaE} occupato={occupato} />
    </>
  );
}

function Vendite() {
  const { ricaricaStato } = useApp();
  const { v, setV, salva, occupato } = useSezione('vendite');
  const { canali } = useApp();
  useEffect(() => { if (v && !v.canali?.length) setV({ canali }); }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return <Caricamento />;
  return (
    <>
      <Card titolo="Come vende l'azienda" icona="stella">
        <p className="muted small" style={{ marginTop: 0 }}>Nautilus mostra solo le sezioni che servono: con la sola vendita online spariscono agenda, richiami post-vendita e rete vendita; i dati restano e tornano visibili se riattivi il canale.</p>
        <SceltaCanali valore={v.canali || []} onChange={(c) => setV({ ...v, canali: c })} />
      </Card>
      {v.canali?.includes('trattative') && <Card titolo="Venditori" icona="trattative">
        <Campo label="Sconto massimo che un venditore può fare da solo (%)" hint="Oltre, il preventivo lo prepara l'ufficio. I venditori sono interni: nessuna provvigione sulle trattative."><Input type="number" min="0" max="100" value={v.sconto_max_venditori ?? 20} onChange={(e) => setV({ ...v, sconto_max_venditori: e.target.value })} style={{ maxWidth: 120 }} /></Campo>
      </Card>}
      <Salva onClick={async () => { await salva(); ricaricaStato(); }} occupato={occupato || !v.canali?.length} />
    </>
  );
}

function Documenti() {
  const { v, set, setV, salva, occupato } = useSezione('documenti');
  if (!v) return <Caricamento />;
  return (
    <>
      <Card titolo="Numerazione" icona="documenti">
        <p className="muted small" style={{ marginTop: 0 }}>La numerazione riparte da 1 ogni anno, per tipo e sezionale. Il sezionale (es. «A», «E») si aggiunge al numero: 12/A. Lascia vuoto per numeri semplici; i numeri non devono sovrapporsi a quelli di fatture emesse altrove nello stesso anno.</p>
        <div className="form-grid">
          <Campo label="Sezionale fatture" className="c4"><Input value={v.sezionale_fatture} onChange={set('sezionale_fatture')} maxLength={10} /></Campo>
          <Campo label="Sezionale note di credito" className="c4"><Input value={v.sezionale_note_credito} onChange={set('sezionale_note_credito')} maxLength={10} /></Campo>
          <Campo label="Sezionale preventivi" className="c4"><Input value={v.sezionale_preventivi} onChange={set('sezionale_preventivi')} maxLength={10} /></Campo>
        </div>
      </Card>
      <Card titolo="Imposta di bollo" icona="euro">
        <div className="col">
          <Spunta label="Aggiungi da solo il bollo virtuale da 2 € sulle fatture con importi esenti (N1–N4) oltre 77,47 €" checked={v.bollo_automatico} onChange={(x) => setV({ ...v, bollo_automatico: x })} />
          <Spunta label="Addebita il bollo al cliente (riga in fattura)" checked={v.bollo_addebita_cliente} onChange={(x) => setV({ ...v, bollo_addebita_cliente: x })} />
        </div>
      </Card>
      <Card titolo="Pagamento" icona="euro">
        <div className="col">
          <Spunta label="QR di pagamento sulle fatture con bonifico: il cliente lo inquadra con l'app della banca e trova IBAN, importo e causale (serve l'IBAN in Impostazioni → Azienda)" checked={v.qr_pagamento !== false} onChange={(x) => setV({ ...v, qr_pagamento: x })} />
        </div>
      </Card>
      <Card titolo="Testi predefiniti" icona="nota">
        <div className="form-grid">
          <Campo label="Validità dei preventivi (giorni)" className="c4"><Input type="number" min="1" value={v.validita_preventivo_giorni} onChange={set('validita_preventivo_giorni')} /></Campo>
          <Campo label="Note predefinite nelle fatture" className="c12"><Area rows={2} value={v.note_predefinite_fattura} onChange={set('note_predefinite_fattura')} /></Campo>
          <Campo label="Piede dei documenti PDF" className="c12" hint="Es. condizioni di vendita, contatti per l'assistenza"><Area rows={3} value={v.piede_documento} onChange={set('piede_documento')} /></Campo>
        </div>
      </Card>
      <Salva onClick={salva} occupato={occupato} />
    </>
  );
}

function Iva() {
  const { dati: aliquote, ricarica: ricA } = useDati('/aliquote');
  const { dati: pag, ricarica: ricP } = useDati('/condizioni-pagamento');
  const [esegui] = useAzione();
  const [formPag, setFormPag] = useState(null);
  const [nuovaAl, setNuovaAl] = useState(null);
  const attiva = async (t, x) => { await esegui(() => put(`/${t}/${x.id}`, t === 'aliquote' ? { attiva: !x.attiva } : { attiva: !x.attiva })); t === 'aliquote' ? ricA() : ricP(); };
  return (
    <>
      <Card titolo="Aliquote IVA e nature di esenzione" icona="euro" pad={false} azioni={<Btn sm icona="piu" onClick={() => setNuovaAl({ codice: '', descrizione: '', percentuale: 0, natura: 'N2.2', riferimento_normativo: '' })}>Aliquota</Btn>}>
        {!aliquote ? <Caricamento /> : (
          <table className="tabella"><thead><tr><th>Codice</th><th>Descrizione</th><th className="num">%</th><th>Natura</th><th>Riferimento normativo</th><th>Attiva</th></tr></thead><tbody>
            {aliquote.map((a) => <tr key={a.id} style={{ opacity: a.attiva ? 1 : 0.5 }}><td className="mono">{a.codice}</td><td>{a.descrizione}</td><td className="num">{a.percentuale}</td><td className="mono">{a.natura || '—'}</td><td className="small muted">{a.riferimento_normativo}</td><td><input type="checkbox" checked={!!a.attiva} onChange={() => attiva('aliquote', a)} aria-label="Attiva" /></td></tr>)}
          </tbody></table>
        )}
      </Card>
      <Card titolo="Condizioni di pagamento" icona="scadenze" pad={false} azioni={<Btn sm icona="piu" onClick={() => setFormPag({ nome: '', modalita: 'MP05', rate: [{ giorni: 30, fine_mese: true, perc: 100 }], attiva: true })}>Condizione</Btn>}>
        {!pag ? <Caricamento /> : (
          <table className="tabella"><thead><tr><th>Nome</th><th>Modalità</th><th>Rate</th><th>Attiva</th></tr></thead><tbody>
            {pag.map((p) => <tr key={p.id} className="cliccabile" onClick={() => setFormPag(p)} style={{ opacity: p.attiva ? 1 : 0.5 }}><td><b>{p.nome}</b></td><td>{MODALITA[p.modalita] || p.modalita}</td><td className="small">{p.rate.map((r) => `${r.perc}% a ${r.giorni} gg${r.fine_mese ? ' f.m.' : ''}`).join(' · ')}</td><td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!p.attiva} onChange={() => attiva('condizioni-pagamento', p)} aria-label="Attiva" /></td></tr>)}
          </tbody></table>
        )}
      </Card>
      {formPag && <PagamentoForm p={formPag} onChiudi={() => setFormPag(null)} onFatto={() => { setFormPag(null); ricP(); }} />}
      {nuovaAl && <AliquotaForm a={nuovaAl} onChiudi={() => setNuovaAl(null)} onFatto={() => { setNuovaAl(null); ricA(); }} />}
    </>
  );
}

function AliquotaForm({ a, onChiudi, onFatto }) {
  const [v, setV] = useState(a);
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => { await esegui(() => post('/aliquote', { ...v, natura: Number(v.percentuale) > 0 ? '' : v.natura }), 'Aliquota aggiunta'); onFatto(); };
  return (
    <Modale titolo="Nuova aliquota" onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato}>Aggiungi</button></>}>
      <div className="form-grid">
        <Campo label="Codice" obbl className="c4"><Input value={v.codice} onChange={set('codice')} required /></Campo>
        <Campo label="Descrizione" obbl className="c8"><Input value={v.descrizione} onChange={set('descrizione')} required /></Campo>
        <Campo label="Percentuale" className="c4"><Input type="number" step="0.01" value={v.percentuale} onChange={set('percentuale')} /></Campo>
        {Number(v.percentuale) === 0 && <>
          <Campo label="Natura" className="c4"><Scelta opzioni={['N1', 'N2.1', 'N2.2', 'N3.1', 'N3.2', 'N3.3', 'N3.4', 'N3.5', 'N3.6', 'N4', 'N5', 'N6.1', 'N6.2', 'N6.3', 'N6.4', 'N6.5', 'N6.6', 'N6.7', 'N6.8', 'N6.9', 'N7'].map((x) => [x, x])} value={v.natura} onChange={set('natura')} /></Campo>
          <Campo label="Riferimento normativo" className="c12"><Input value={v.riferimento_normativo} onChange={set('riferimento_normativo')} placeholder="Es. Art. 10 DPR 633/72" /></Campo>
        </>}
      </div>
    </Modale>
  );
}

function PagamentoForm({ p, onChiudi, onFatto }) {
  const [v, setV] = useState(p);
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const setRata = (i, patch) => setV({ ...v, rate: v.rate.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const somma = v.rate.reduce((t, r) => t + Number(r.perc || 0), 0);
  const salva = async () => { const corpo = { nome: v.nome, modalita: v.modalita, rate: v.rate.map((r) => ({ giorni: Number(r.giorni) || 0, fine_mese: !!r.fine_mese, perc: Number(r.perc) || 0 })), attiva: v.attiva }; await esegui(() => (p.id ? put(`/condizioni-pagamento/${p.id}`, corpo) : post('/condizioni-pagamento', corpo)), 'Condizione salvata'); onFatto(); };
  const elimina = async () => { if (await conferma(`Eliminare «${p.nome}»?`, { ok: 'Elimina', pericolo: true })) { await esegui(() => del(`/condizioni-pagamento/${p.id}`)); onFatto(); } };
  return (
    <Modale titolo={p.id ? p.nome : 'Nuova condizione di pagamento'} onChiudi={onChiudi} onInvia={salva}
      piede={<>{p.id && <Btn v="ghost" icona="cestino" onClick={elimina} style={{ marginRight: 'auto' }}>Elimina</Btn>}<Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || Math.abs(somma - 100) > 0.01}>Salva</button></>}>
      <div className="form-grid">
        <Campo label="Nome" obbl className="c8"><Input value={v.nome} onChange={(e) => setV({ ...v, nome: e.target.value })} required placeholder="Es. Bonifico 30/60 gg f.m." /></Campo>
        <Campo label="Modalità" className="c4"><Scelta opzioni={MODALITA} value={v.modalita} onChange={(e) => setV({ ...v, modalita: e.target.value })} /></Campo>
        <div className="c12">
          {v.rate.map((r, i) => (
            <div key={i} className="row mb" style={{ marginBottom: 8 }}>
              <span className="small muted" style={{ width: 50 }}>Rata {i + 1}</span>
              <Input type="number" min="0" max="100" value={r.perc} onChange={(e) => setRata(i, { perc: e.target.value })} style={{ width: 90 }} /><span className="small">% a</span>
              <Input type="number" min="0" value={r.giorni} onChange={(e) => setRata(i, { giorni: e.target.value })} style={{ width: 90 }} /><span className="small">giorni</span>
              <label className="check"><input type="checkbox" checked={!!r.fine_mese} onChange={(e) => setRata(i, { fine_mese: e.target.checked })} />fine mese</label>
              {v.rate.length > 1 && <Btn sm v="ghost" icona="chiudi" onClick={() => setV({ ...v, rate: v.rate.filter((_, j) => j !== i) })} />}
            </div>
          ))}
          <div className="row"><Btn sm icona="piu" onClick={() => setV({ ...v, rate: [...v.rate, { giorni: 30 * (v.rate.length + 1), fine_mese: true, perc: 0 }] })}>Rata</Btn><span className={`small ${Math.abs(somma - 100) > 0.01 ? '' : 'muted'}`} style={{ color: Math.abs(somma - 100) > 0.01 ? 'var(--red)' : undefined }}>Totale {somma}% {Math.abs(somma - 100) > 0.01 && '— deve fare 100%'}</span></div>
        </div>
      </div>
    </Modale>
  );
}

function Articoli() {
  const { dati, ricarica } = useDati('/articoli');
  const { dati: aliquote } = useDati('/aliquote');
  const [form, setForm] = useState(null);
  const [q, setQ] = useState('');
  const righe = (dati || []).filter((a) => !q || `${a.codice} ${a.descrizione}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <Card titolo="Listino" icona="nota" pad={false} azioni={<><input className="input" placeholder="Cerca…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200, height: 32 }} /><Btn sm v="primario" icona="piu" onClick={() => setForm({ codice: '', descrizione: '', um: '', prezzo: '', aliquota_id: aliquote?.find((x) => x.percentuale === 22)?.id || '', attivo: true, note: '' })}>Articolo</Btn></>}>
        {!dati ? <Caricamento /> : !righe.length ? <Vuoto icona="nota">Il listino è vuoto. Gli articoli si scelgono nelle righe dei documenti; niente magazzino.</Vuoto> : (
          <table className="tabella"><thead><tr><th>Codice</th><th>Descrizione</th><th>U.m.</th><th className="num">Prezzo</th><th>IVA</th></tr></thead><tbody>
            {righe.map((a) => <tr key={a.id} className="cliccabile" onClick={() => setForm(a)} style={{ opacity: a.attivo ? 1 : 0.5 }}><td className="mono small">{a.codice}</td><td>{a.descrizione}</td><td>{a.um}</td><td className="num">{euro(a.prezzo)}</td><td>{a.aliquota_perc > 0 ? `${a.aliquota_perc}%` : a.natura || '—'}</td></tr>)}
          </tbody></table>
        )}
      </Card>
      {form && <ArticoloForm a={form} aliquote={aliquote || []} onChiudi={() => setForm(null)} onFatto={() => { setForm(null); ricarica(); }} />}
    </>
  );
}

function ArticoloForm({ a, aliquote, onChiudi, onFatto }) {
  const [v, setV] = useState({ ...a, aliquota_id: a.aliquota_id ?? '', attivo: a.id ? !!a.attivo : true });
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => { const corpo = { codice: v.codice, descrizione: v.descrizione, um: v.um, prezzo: v.prezzo, aliquota_id: v.aliquota_id || null, attivo: v.attivo, note: v.note }; await esegui(() => (a.id ? put(`/articoli/${a.id}`, corpo) : post('/articoli', corpo)), 'Articolo salvato'); onFatto(); };
  const elimina = async () => { if (await conferma(`Eliminare «${a.descrizione}»?`, { ok: 'Elimina', pericolo: true })) { await esegui(() => del(`/articoli/${a.id}`)); onFatto(); } };
  return (
    <Modale titolo={a.id ? 'Articolo' : 'Nuovo articolo'} onChiudi={onChiudi} onInvia={salva} piede={<>{a.id && <Btn v="ghost" icona="cestino" onClick={elimina} style={{ marginRight: 'auto' }}>Elimina</Btn>}<Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato}>Salva</button></>}>
      <div className="form-grid">
        <Campo label="Codice" className="c4"><Input value={v.codice} onChange={set('codice')} /></Campo>
        <Campo label="Descrizione" obbl className="c8"><Input value={v.descrizione} onChange={set('descrizione')} required autoFocus /></Campo>
        <Campo label="Prezzo € (IVA esclusa)" className="c4"><Input type="number" step="0.01" value={v.prezzo} onChange={set('prezzo')} /></Campo>
        <Campo label="U.m." className="c3"><Input value={v.um} onChange={set('um')} placeholder="pz, h, mese…" /></Campo>
        <Campo label="IVA" className="c5"><Scelta opzioni={aliquote.filter((x) => x.attiva).map((x) => [x.id, x.descrizione])} value={v.aliquota_id} onChange={set('aliquota_id')} /></Campo>
        <div className="c12"><Spunta label="Attivo (si può scegliere nei documenti)" checked={v.attivo} onChange={(x) => setV({ ...v, attivo: x })} /></div>
      </div>
    </Modale>
  );
}

function Sibill() {
  const { admin } = useApp();
  const { dati, ricarica } = useDati('/sibill');
  const [v, setV] = useState(null);
  const [token, setToken] = useState('');
  const [prova, setProva] = useState(null);
  const [esegui, occupato] = useAzione();
  useEffect(() => { if (dati) setV(dati); }, [dati]);
  if (!v) return <Caricamento />;
  const set = (k, x) => setV({ ...v, [k]: x });
  const salva = async () => {
    await esegui(() => put('/sibill', { attivo: !!v.attivo, ambiente: v.ambiente, invio_automatico: v.invio_automatico !== false, emetti_nyxa: v.emetti_nyxa !== false, automatico_dal: v.automatico_dal && v.automatico_dal !== dati.automatico_dal ? v.automatico_dal : undefined, crea_anagrafiche: v.crea_anagrafiche !== false, scarica_passive: v.scarica_passive !== false, passive_dal: v.passive_dal || undefined, sync_automatico_minuti: v.sync_automatico_minuti, token: token || undefined }), 'Collegamento salvato');
    setToken(''); ricarica();
  };
  const verifica = async () => { setProva(null); try { setProva(await post('/sibill/prova')); ricarica(); } catch (e) { setProva({ ok: false, errore: e.message }); } };
  return (
    <>
      <Card titolo="Sibill" icona="ricevute" azioni={<Badge c={v.attivo ? 'verde' : 'grigio'}>{v.attivo ? 'Attivo' : 'Spento'}</Badge>}>
        <p className="muted small" style={{ marginTop: 0 }}>Con Sibill le fatture elettroniche partono da Nautilus verso lo SdI, gli esiti tornano qui e le fatture dei fornitori arrivano da sole. Serve un piano con la fatturazione attiva. Gli altri conti in banca si scelgono in <a href="#/impostazioni/banca">Banca</a>.</p>
        <div className="form-grid">
          <div className="c12"><Spunta label="Collegamento attivo" checked={!!v.attivo} onChange={(x) => set('attivo', x)} disabled={!admin} /></div>
          <Campo label="Token" className="c8" hint={v.token_impostato ? 'Già salvato (cifrato). Scrivine uno nuovo solo per sostituirlo.' : 'Il token API della tua azienda su Sibill.'}>
            <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={v.token_impostato ? '•••••••••••• salvato' : 'token'} autoComplete="off" disabled={!admin} />
          </Campo>
          <Campo label="Ambiente" className="c4"><Scelta opzioni={[['production', 'Vero (SdI)'], ['sandbox', 'Prove']]} value={v.ambiente || 'production'} onChange={(e) => set('ambiente', e.target.value)} disabled={!admin} /></Campo>
          {v.azienda_nome && <div className="c12 small muted">Azienda su Sibill: <b>{v.azienda_nome}</b>{v.azienda_piva && ` (P.IVA ${v.azienda_piva})`}</div>}
          <div className="sezione-form">Lavoro automatico</div>
          <div className="c12 col">
            <Spunta label="Emetti da sole le fatture in arrivo da Nyxa, quando i dati ci sono tutti e i conti tornano" checked={v.emetti_nyxa !== false} onChange={(x) => set('emetti_nyxa', x)} disabled={!admin} />
            <Spunta label="Invia allo SdI ogni fattura e nota di credito appena emessa" checked={v.invio_automatico !== false} onChange={(x) => set('invio_automatico', x)} disabled={!admin} />
            <Spunta label="Crea su Sibill l'anagrafica di chi ha pagato online ed è rimasto senza fattura" checked={v.crea_anagrafiche !== false} onChange={(x) => set('crea_anagrafiche', x)} disabled={!admin} />
            <Spunta label="Scarica le fatture dei fornitori" checked={v.scarica_passive !== false} onChange={(x) => set('scarica_passive', x)} disabled={!admin} />
          </div>
          {v.automatico_dal && <Campo label="Fatture emesse da sole dal" className="c4" hint="Recupera anche i pagamenti dei privati dei 12 giorni prima, se non sono già fatturati. Il resto si invia a mano"><Input type="date" value={String(v.automatico_dal).slice(0, 10)} onChange={(e) => set('automatico_dal', e.target.value)} disabled={!admin} /></Campo>}
          <Campo label="Fatture dei fornitori dal" className="c4" hint="Vuoto = dal primo del mese in cui accendi"><Input type="date" value={v.passive_dal || ''} onChange={(e) => set('passive_dal', e.target.value)} disabled={!admin} /></Campo>
          <Campo label="Controllo" className="c4"><Scelta opzioni={[[0, 'Solo a mano'], [5, 'Ogni 5 minuti'], [15, 'Ogni 15 minuti'], [60, 'Ogni ora']]} value={v.sync_automatico_minuti ?? 15} onChange={(e) => set('sync_automatico_minuti', Number(e.target.value))} disabled={!admin} /></Campo>
        </div>
        {v.ultimo_errore && <div className="mt"><Avviso tipo="ambra">Ultimo controllo{v.ultimo_giro ? ` (${dataOra(v.ultimo_giro)})` : ''}: {v.ultimo_errore}</Avviso></div>}
        {prova && <div className="mt">{prova.ok ? <Avviso tipo="verde">Collegato: {prova.azienda}{prova.piva ? ` (P.IVA ${prova.piva})` : ''}.</Avviso> : <Avviso tipo="rosso">{prova.errore}</Avviso>}</div>}
      </Card>
      <div className="row"><div className="grow" />
        {admin && <Btn onClick={verifica} icona="collega" disabled={!v.token_impostato}>Prova il collegamento</Btn>}
        {admin && <Btn v="primario" icona="ok" onClick={salva} disabled={occupato}>Salva</Btn>}
      </div>
    </>
  );
}

function Stripe() {
  const { admin } = useApp();
  const { dati, ricarica } = useDati('/stripe');
  const [v, setV] = useState(null);
  const [chiave, setChiave] = useState('');
  const [prova, setProva] = useState(null);
  const [esegui, occupato] = useAzione();
  useEffect(() => { if (dati) setV(dati); }, [dati]);
  if (!v) return <Caricamento />;
  const set = (k, x) => setV({ ...v, [k]: x });
  const salva = async () => { await esegui(() => put('/stripe', { attivo: !!v.attivo, sync_automatico_minuti: v.sync_automatico_minuti, giorni_iniziali: v.giorni_iniziali, chiave: chiave || undefined }), 'Collegamento salvato'); setChiave(''); ricarica(); };
  const verifica = async () => { setProva(null); try { setProva(await post('/stripe/prova')); } catch (e) { setProva({ ok: false, errore: e.message }); } };
  return (
    <>
      <Card titolo="Stripe" icona="euro" azioni={<Badge c={v.attivo ? 'verde' : 'grigio'}>{v.attivo ? (v.prova ? 'Attivo (prove)' : 'Attivo') : 'Spento'}</Badge>}>
        <p className="muted small" style={{ marginTop: 0 }}>Gli incassi con carta li fa Nyxa. Nautilus legge da Stripe commissioni, rimborsi, contestazioni e accrediti, e riconosce ogni accredito tra i movimenti della banca. Solo lettura.</p>
        <div className="form-grid">
          <div className="c12"><Spunta label="Collegamento attivo" checked={!!v.attivo} onChange={(x) => set('attivo', x)} disabled={!admin} /></div>
          <Campo label="Chiave limitata" className="c12" hint={v.chiave_impostata ? 'Già salvata (cifrata). Scrivine una nuova solo per sostituirla.' : 'Stripe → Sviluppatori → Chiavi API → Crea chiave limitata, con la sola lettura di Payouts, Balance transactions, Charges and refunds e Disputes. La chiave segreta completa (sk_…) non è accettata.'}>
            <Input type="password" value={chiave} onChange={(e) => setChiave(e.target.value)} placeholder={v.chiave_impostata ? '•••••••••••• salvata' : 'rk_live_…'} autoComplete="off" disabled={!admin} />
          </Campo>
          <Campo label="Lettura automatica" className="c4"><Scelta opzioni={[[0, 'Solo a mano'], [15, 'Ogni 15 minuti'], [60, 'Ogni ora'], [360, 'Ogni 6 ore']]} value={v.sync_automatico_minuti ?? 60} onChange={(e) => set('sync_automatico_minuti', Number(e.target.value))} disabled={!admin} /></Campo>
          <Campo label="Alla prima lettura, giorni indietro" className="c4"><Input type="number" min="1" max="730" value={v.giorni_iniziali || 90} onChange={(e) => set('giorni_iniziali', Number(e.target.value))} disabled={!admin} /></Campo>
          <div className="c4" style={{ alignSelf: 'end' }}><span className="small muted">Ultima lettura: {v.ultima_sincronizzazione ? dataOra(v.ultima_sincronizzazione) : 'mai'}</span></div>
        </div>
        {prova && <div className="mt">{prova.ok ? <Avviso tipo="verde">Chiave valida: ci sono tutti i permessi di lettura che servono.</Avviso> : <Avviso tipo="rosso">{prova.errore}</Avviso>}</div>}
      </Card>
      <div className="row"><div className="grow" />
        {admin && <Btn onClick={verifica} icona="collega" disabled={!v.chiave_impostata}>Prova la chiave</Btn>}
        {admin && <Btn v="primario" icona="ok" onClick={salva} disabled={occupato}>Salva</Btn>}
      </div>
    </>
  );
}

/** Gli altri conti in banca, letti tramite Sibill. */
function AltriConti() {
  const { admin, toast } = useApp();
  const { dati: sib, ricarica } = useDati('/sibill');
  const [conti, setConti] = useState(null);
  const [attivi, setAttivi] = useState(false);
  const [esegui, occupato] = useAzione();
  useEffect(() => { if (sib) setAttivi(!!sib.leggi_conti); }, [sib]);
  if (!sib) return null;
  const leggi = async () => { try { setConti(await get('/sibill/conti')); } catch (e) { toast(e.message, 'errore'); } };
  const salva = async () => { await esegui(() => put('/sibill', { leggi_conti: attivi, conti: conti ? conti.filter((c) => c.scelto).map(({ id, nome }) => ({ id, nome })) : undefined }), 'Conti salvati'); ricarica(); };
  return (
    <Card titolo="Altri conti (Sibill)" icona="banca" azioni={<Badge c={sib.attivo && sib.leggi_conti && sib.conti?.length ? 'verde' : 'grigio'}>{sib.attivo && sib.leggi_conti && sib.conti?.length ? 'Attivo' : 'Spento'}</Badge>}>
      <p className="muted small" style={{ marginTop: 0 }}>I bonifici in arrivo sui conti collegati a Sibill, diversi da Revolut. Revolut si legge direttamente: qui non va scelto, o i movimenti risulterebbero doppi.</p>
      {!sib.attivo ? <Avviso>Prima collega <a href="#/impostazioni/sibill">Sibill</a>.</Avviso> : (
        <div className="col">
          <Spunta label="Leggi i bonifici di questi conti" checked={attivi} onChange={setAttivi} disabled={!admin} />
          {conti ? (conti.length ? conti.map((c) => (
            <Spunta key={c.id} label={`${c.nome}${c.saldo != null ? ` · saldo ${euro(c.saldo)}` : ''}${c.revolut ? ' · già letto da Revolut' : ''}`} checked={c.scelto} disabled={!admin || (c.revolut && !c.scelto)} onChange={(x) => setConti(conti.map((k) => (k.id === c.id ? { ...k, scelto: x } : k)))} />
          )) : <span className="small muted">Su Sibill non ci sono conti collegati.</span>) : <span className="small muted">{sib.conti?.length ? `Conti scelti: ${sib.conti.map((c) => c.nome).join(', ')}` : 'Nessun conto scelto.'}</span>}
          {admin && <div className="row"><Btn sm icona="aggiorna" onClick={leggi}>{sib.conti?.length ? 'Cambia i conti' : 'Scegli i conti'}</Btn><div className="grow" /><Btn sm v="primario" icona="ok" onClick={salva} disabled={occupato}>Salva</Btn></div>}
        </div>
      )}
    </Card>
  );
}

function Banca() {
  const { admin } = useApp();
  const { dati, ricarica } = useDati('/banca/revolut');
  const [v, setV] = useState(null);
  const [chiave, setChiave] = useState('');
  const [pem, setPem] = useState('');
  const [prova, setProva] = useState(null);
  const [esegui, occupato] = useAzione();
  useEffect(() => { if (dati) setV(dati); }, [dati]);
  if (!v) return <Caricamento />;
  const set = (k, x) => setV({ ...v, [k]: x });
  const salva = async () => {
    await esegui(() => put('/banca/revolut', { attivo: !!v.attivo, ambiente: v.ambiente || 'production', conto_id: v.conto_id || '', sync_automatico_minuti: v.sync_automatico_minuti ?? 15, abbina_automatico: v.abbina_automatico !== false, giorni_iniziali: v.giorni_iniziali || 60, chiave: chiave || undefined, chiave_privata: pem || undefined }), 'Collegamento salvato');
    setChiave(''); setPem(''); ricarica();
  };
  const verifica = async () => { setProva(null); try { setProva(await post('/banca/revolut/prova')); } catch (e) { setProva({ ok: false, errore: e.message }); } };
  return (
    <>
      <Card titolo="Conto Revolut Business" icona="banca" azioni={<Badge c={v.attivo ? 'verde' : 'grigio'}>{v.attivo ? 'Attivo' : 'Spento'}</Badge>}>
        <p className="muted small" style={{ marginTop: 0 }}>Nautilus legge i bonifici in arrivo sul conto e li abbina alle fatture aperte: da solo quando numero della fattura in causale (o chi paga) e importo tornano, altrimenti te li propone in <a href="#/banca">Banca</a>. Solo lettura: Nautilus non può muovere denaro.</p>
        <div className="form-grid">
          <div className="c12"><Spunta label="Collegamento attivo" checked={!!v.attivo} onChange={(x) => set('attivo', x)} disabled={!admin} /></div>
          <Campo label="Chiave API" className="c12" hint={v.chiave_impostata ? 'Già salvata (cifrata). Scrivine una nuova solo per sostituirla.' : 'developer.revolut.com → API keys → New, con Accounts → Transactions: Read e nient\'altro.'}>
            <Input type="password" value={chiave} onChange={(e) => setChiave(e.target.value)} placeholder={v.chiave_impostata ? '•••••••••••• salvata' : 'chiave API'} autoComplete="off" disabled={!admin} />
          </Campo>
          <Campo label="Ambiente" className="c6"><Scelta opzioni={[['production', 'Conto vero'], ['sandbox', 'Sandbox (prove)']]} value={v.ambiente || 'production'} onChange={(e) => set('ambiente', e.target.value)} disabled={!admin} /></Campo>
          <Campo label="ID del conto (facoltativo)" className="c6" hint="Solo i bonifici su questo conto"><Input value={v.conto_id || ''} onChange={(e) => set('conto_id', e.target.value)} className="mono" disabled={!admin} /></Campo>
          <Campo label="Chiave privata di firma (Ed25519, facoltativa)" className="c12" hint={v.firma_impostata ? 'Già salvata (cifrata): le richieste partono firmate. Incolla un nuovo private.pem solo per sostituirla.' : 'Se alla chiave API hai aggiunto una chiave di firma: incolla qui il file private.pem (la pubblica va nella console di Revolut).'}>
            <Area rows={3} value={pem} onChange={(e) => setPem(e.target.value)} placeholder={v.firma_impostata ? '-----BEGIN PRIVATE KEY----- salvata' : '-----BEGIN PRIVATE KEY-----'} className="mono" disabled={!admin} />
          </Campo>
          <div className="sezione-form">Abbinamento</div>
          <div className="c12 col">
            <Spunta label="Su tutti i conti, abbina da solo i bonifici sicuri (un'unica fattura con importo giusto e numero in causale o ordinante uguale al cliente)" checked={v.abbina_automatico !== false} onChange={(x) => set('abbina_automatico', x)} disabled={!admin} />
          </div>
          <Campo label="Lettura automatica" className="c4"><Scelta opzioni={[[0, 'Solo a mano'], [15, 'Ogni 15 minuti'], [60, 'Ogni ora'], [360, 'Ogni 6 ore']]} value={v.sync_automatico_minuti ?? 15} onChange={(e) => set('sync_automatico_minuti', Number(e.target.value))} disabled={!admin} /></Campo>
          <Campo label="Alla prima lettura, giorni indietro" className="c4"><Input type="number" min="1" max="365" value={v.giorni_iniziali || 60} onChange={(e) => set('giorni_iniziali', Number(e.target.value))} disabled={!admin} /></Campo>
          <div className="c4" style={{ alignSelf: 'end' }}><span className="small muted">Ultima lettura: {v.ultima_sincronizzazione ? dataOra(v.ultima_sincronizzazione) : 'mai'}</span></div>
        </div>
        {prova && <div className="mt">{prova.ok ? <Avviso tipo="verde">Chiave valida: Nautilus legge i movimenti{prova.ultimo_movimento ? ` (ultimo del ${dataOra(prova.ultimo_movimento)})` : ''}.</Avviso> : <Avviso tipo="rosso">{prova.errore}</Avviso>}</div>}
      </Card>
      <div className="row">
        <div className="grow" />
        {admin && <Btn onClick={verifica} icona="collega" disabled={!v.chiave_impostata}>Prova la chiave</Btn>}
        {admin && <Btn v="primario" icona="ok" onClick={salva} disabled={occupato}>Salva</Btn>}
      </div>
      <AltriConti />
    </>
  );
}

function Nyxa() {
  const { admin, toast, ha } = useApp();
  const { dati, ricarica } = useDati('/nyxa');
  const [v, setV] = useState(null);
  const [token, setToken] = useState('');
  const [prova, setProva] = useState(null);
  const [esito, setEsito] = useState(null);
  const [esegui, occupato] = useAzione();
  useEffect(() => { if (dati) setV(dati); }, [dati]);
  if (!v) return <Caricamento />;
  const set = (k, x) => setV({ ...v, [k]: x });
  const salva = async () => { await esegui(() => put('/nyxa', { ...v, token: token || undefined }), 'Connettore salvato'); setToken(''); ricarica(); };
  const verifica = async () => { setProva(null); try { setProva(await post('/nyxa/prova')); } catch (e) { setProva({ ok: false, errore: e.message }); } };
  const sincronizza = async () => { try { setEsito(await post('/nyxa/sincronizza')); ricarica(); } catch (e) { toast(e.message, 'errore'); } };
  return (
    <>
      {!ha('online') && <Avviso>Il connettore serve soprattutto per la vendita online: attiva «Vendita online» in <a href="#/impostazioni/vendite">Modello di vendita</a> per vedere i clienti della piattaforma nel cruscotto.</Avviso>}
      <Card titolo="Connettore Nyxa" icona="collega" azioni={<Badge c={v.attivo ? 'verde' : 'grigio'}>{v.attivo ? 'Attivo' : 'Spento'}</Badge>}>
        <p className="muted small" style={{ marginTop: 0 }}>Porta in Nautilus tutto quello che succede su Nyxa: le aziende e le loro fatture (che poi partono per lo SdI), gli abbonati privati, i pagamenti online, le richieste di assistenza. Da Nautilus mandi i solleciti di pagamento e le mail alla mailing list.</p>
        <div className="form-grid">
          <div className="c12"><Spunta label="Connettore attivo" checked={v.attivo} onChange={(x) => set('attivo', x)} disabled={!admin} /></div>
          <Campo label="Indirizzo di Nyxa" className="c6" hint="Quello del sito: Nautilus usa le API del pannello admin, in uscita su HTTPS"><Input value={v.url || ''} onChange={(e) => set('url', e.target.value)} placeholder="https://www.nyxa.it" disabled={!admin} /></Campo>
          <Campo label="Token di accesso" className="c6" hint={v.token_impostato ? 'Già salvato (cifrato). Scrivine uno nuovo solo per sostituirlo.' : 'Crealo in Nyxa Admin → Profilo → Token di accesso, con i permessi elencati qui sotto.'}>
            <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={v.token_impostato ? '•••••••••••• salvato' : 'nyxa_lla_…'} autoComplete="off" disabled={!admin} />
          </Campo>
          <div className="sezione-form">Cosa sincronizzare</div>
          <div className="c12 col">
            <Spunta label="Importa le aziende come clienti (completa solo i campi vuoti di quelli già presenti)" checked={v.importa_aziende !== false} onChange={(x) => set('importa_aziende', x)} disabled={!admin} />
            <Spunta label="Importa le fatture (in bozza; con Sibill attivo le complete si emettono da sole)" checked={v.importa_fatture !== false} onChange={(x) => set('importa_fatture', x)} disabled={!admin} />
            <Spunta label="Importa gli abbonati privati (chi paga o deve pagare; gli account gratuiti no)" checked={v.importa_privati !== false} onChange={(x) => set('importa_privati', x)} disabled={!admin} />
            <Spunta label="Importa i pagamenti online (Stripe) nel registro" checked={v.importa_pagamenti !== false} onChange={(x) => set('importa_pagamenti', x)} disabled={!admin} />
            <Spunta label="Quando una fattura è pagata online su Nyxa, segnala incassata anche qui" checked={v.incassa_da_nyxa !== false} onChange={(x) => set('incassa_da_nyxa', x)} disabled={!admin} />
            <Spunta label="Quando una fattura è incassata in Nautilus, segnala pagata anche in Nyxa (attiva il servizio di chi paga con bonifico)" checked={!!v.segna_pagate} onChange={(x) => set('segna_pagate', x)} disabled={!admin} />
            <Spunta label="Manda al cliente la fattura da pagare con bonifico appena emessa, con IBAN e scadenza" checked={v.manda_fatture !== false} onChange={(x) => set('manda_fatture', x)} disabled={!admin} />
            <Spunta label="Rimanda a Nyxa P.IVA, indirizzo, codice destinatario e PEC completati qui" checked={v.rimanda_dati_fiscali !== false} onChange={(x) => set('rimanda_dati_fiscali', x)} disabled={!admin} />
<Spunta label="Importa i contratti delle aziende tra gli abbonamenti (ricavo ricorrente, cassa, termini di disdetta)" checked={v.importa_contratti !== false} onChange={(x) => set('importa_contratti', x)} disabled={!admin} />
                        <Spunta label="Importa le richieste di assistenza come ticket" checked={v.importa_ticket !== false} onChange={(x) => set('importa_ticket', x)} disabled={!admin} />
            <Spunta label="Gli importi di Nyxa sono IVA inclusa (Nautilus scorpora l'IVA)" checked={!!v.importi_iva_inclusa} onChange={(x) => set('importi_iva_inclusa', x)} disabled={!admin} />
          </div>
          <Campo label="Privati cancellati su Nyxa: riduci i dati dopo (giorni)" className="c4" hint="Restano nome, codice fiscale e indirizzo per i documenti fiscali; contatti, note e referenti si cancellano. 0 = mai."><Input type="number" min="0" max="3650" value={v.riduci_dati_dopo_giorni ?? 30} onChange={(e) => set('riduci_dati_dopo_giorni', Number(e.target.value))} disabled={!admin} /></Campo>
          <Campo label="Aliquota IVA delle fatture importate %" className="c4"><Input type="number" value={v.aliquota_perc ?? 22} onChange={(e) => set('aliquota_perc', Number(e.target.value))} disabled={!admin} /></Campo>
          <Campo label="Sincronizzazione automatica" className="c4"><Scelta opzioni={[[0, 'Solo a mano'], [15, 'Ogni 15 minuti'], [60, 'Ogni ora'], [360, 'Ogni 6 ore']]} value={v.sync_automatico_minuti ?? 15} onChange={(e) => set('sync_automatico_minuti', Number(e.target.value))} disabled={!admin} /></Campo>
          <div className="c4" style={{ alignSelf: 'end' }}><span className="small muted">Ultima: {v.ultimo_sync ? dataOra(v.ultimo_sync) : 'mai'}</span></div>
        </div>
        <div className="mt small muted">
          Permessi del token: <code>companies.view</code> e <code>billing.view</code> per leggere aziende, fatture, abbonati e pagamenti ·
          {' '}<code>billing.manage</code> per i solleciti e per segnare le pagate · <code>support.manage</code> per l'assistenza · <code>campaigns.manage</code> per la mailing list.
        </div>
        {prova && <div className="mt">{prova.ok ? <Avviso tipo="verde">Collegato come <b>{prova.profilo}</b>.{prova.permessi?.length ? ` Permessi: ${prova.permessi.join(', ')}.` : ''}</Avviso> : <Avviso tipo="rosso">{prova.errore}</Avviso>}</div>}
        {esito && <div className="mt"><Avviso tipo={esito.errori?.length ? 'ambra' : 'verde'}>Aziende lette {esito.aziende.lette}: {esito.aziende.nuove} nuove, {esito.aziende.aggiornate} aggiornate · fatture lette {esito.fatture.lette}, importate {esito.fatture.importate}{esito.privati ? ` · privati ${esito.privati.nuovi} nuovi, ${esito.privati.aggiornati} aggiornati` : ''}{esito.pagamenti ? ` · pagamenti nuovi ${esito.pagamenti.nuovi}` : ''}{esito.incassate ? ` · ${esito.incassate} fatture incassate` : ''}{esito.ticket ? ` · ticket nuovi ${esito.ticket.nuovi}` : ''}{esito.pagate ? ` · ${esito.pagate} segnate pagate in Nyxa` : ''}${esito.mandate ? ` · ${esito.mandate} fatture mandate ai clienti` : ''}{esito.dati_fiscali ? ` · dati fiscali di ${esito.dati_fiscali} aziende inviati a Nyxa` : ''}{esito.contratti ? ` · contratti aziende ${esito.contratti.aggiornati}` : ''}{esito.privati?.cancellati ? ` · ${esito.privati.cancellati} privati cancellati su Nyxa` : ''}{esito.privati?.dati_ridotti ? ` · dati ridotti per ${esito.privati.dati_ridotti}` : ''}{esito.errori?.length > 0 && <div className="small">{esito.errori.join(' · ')}</div>}</Avviso></div>}
      </Card>
      <div className="row">
        <div className="grow" />
        {admin && <Btn onClick={verifica} icona="collega" disabled={!v.token_impostato}>Prova la connessione</Btn>}
        <Btn onClick={sincronizza} icona="aggiorna" disabled={!v.attivo || !v.token_impostato}>Sincronizza ora</Btn>
        {admin && <Btn v="primario" icona="ok" onClick={salva} disabled={occupato}>Salva</Btn>}
      </div>
    </>
  );
}

function Email() {
  const { dati, ricarica } = useDati('/impostazioni/email');
  const [v, setV] = useState(null);
  const [pw, setPw] = useState('');
  const [prova, setProva] = useState('');
  const [esegui, occupato] = useAzione();
  useEffect(() => { if (dati) setV({ host: '', porta: 587, sicuro: false, utente: '', mittente: '', firma: '', ...dati }); }, [dati]);
  if (!v) return <Caricamento />;
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => { await esegui(() => put('/impostazioni/email', { ...v, porta: Number(v.porta), password: pw || undefined }), 'Posta salvata'); setPw(''); ricarica(); };
  return (
    <>
      <Card titolo="Server di posta (SMTP)" icona="posta">
        <p className="muted small" style={{ marginTop: 0 }}>Serve per mandare ai clienti i PDF di fatture e preventivi. Usa i dati della casella aziendale (non la PEC, se non vuoi).</p>
        <div className="form-grid">
          <Campo label="Server" className="c6"><Input value={v.host} onChange={set('host')} placeholder="smtp.tuodominio.it" /></Campo>
          <Campo label="Porta" className="c2"><Input type="number" value={v.porta} onChange={set('porta')} /></Campo>
          <div className="c4" style={{ alignSelf: 'end', paddingBottom: 8 }}><Spunta label="SSL (porta 465)" checked={v.sicuro} onChange={(x) => setV({ ...v, sicuro: x })} /></div>
          <Campo label="Utente" className="c6"><Input value={v.utente} onChange={set('utente')} autoComplete="off" /></Campo>
          <Campo label="Password" className="c6" hint={v.password_impostata ? 'Già salvata (cifrata)' : ''}><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={v.password_impostata ? '•••••••• salvata' : ''} autoComplete="new-password" /></Campo>
          <Campo label="Mittente" className="c12" hint="Es. Rossi S.r.l. <amministrazione@rossi.it>"><Input value={v.mittente} onChange={set('mittente')} /></Campo>
          <Campo label="Firma" className="c12"><Area rows={3} value={v.firma} onChange={set('firma')} /></Campo>
          <div className="sezione-form">Avvisi per te</div>
          <div className="c12"><Spunta label="Mandami un riepilogo quando qualcosa si ferma (al massimo uno al giorno)" checked={v.avvisi !== false} onChange={(x) => setV({ ...v, avvisi: x })} /></div>
          <Campo label="A chi" className="c6" hint="Vuoto = l'email dell'azienda"><Input type="email" value={v.avvisi_a || ''} onChange={set('avvisi_a')} disabled={v.avvisi === false} /></Campo>
        </div>
      </Card>
      <div className="row">
        <Input type="email" placeholder="Indirizzo per la prova" value={prova} onChange={(e) => setProva(e.target.value)} style={{ maxWidth: 280 }} />
        <Btn icona="invia" disabled={!prova} onClick={() => esegui(() => post('/impostazioni/email/prova', { a: prova }), 'Email di prova inviata')}>Manda una prova</Btn>
        <div className="grow" /><Btn v="primario" icona="ok" onClick={salva} disabled={occupato}>Salva</Btn>
      </div>
    </>
  );
}

function Solleciti() {
  const { v, setV, salva, occupato } = useSezione('solleciti');
  const [giorni, setGiorni] = useState('');
  useEffect(() => { if (v) setGiorni((v.giorni || []).join(', ')); }, [v?.giorni]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return <Caricamento />;
  const salvaTutto = () => salva({ ...v, giorni: giorni.split(/[^0-9]+/).filter(Boolean).map(Number) });
  return (
    <>
      <Card titolo="Solleciti automatici" icona="campana">
        <p className="muted small" style={{ marginTop: 0 }}>Ogni mattina Nautilus guarda le fatture scadute e non incassate e, ai giorni di ritardo indicati, manda un sollecito: una sola volta per soglia. Le fatture di Nyxa sono sollecitate da Nyxa (con il link al portale), le altre per email con il PDF allegato. I privati in ritardo li sollecita già Nyxa da sola: da qui puoi mandare un promemoria in più dalla pagina Solleciti.</p>
        <div className="form-grid">
          <div className="c12"><Spunta label="Manda i solleciti automatici" checked={!!v.automatici} onChange={(x) => setV({ ...v, automatici: x })} /></div>
          <Campo label="Ai giorni di ritardo" className="c6" hint="Es. 7, 15, 30: un sollecito a ciascuna soglia"><Input value={giorni} onChange={(e) => setGiorni(e.target.value)} /></Campo>
          <div className="c6" style={{ alignSelf: 'end', paddingBottom: 8 }}><Spunta label="Per le fatture fuori da Nyxa, manda l'email" checked={v.via_email !== false} onChange={(x) => setV({ ...v, via_email: x })} /></div>
          <Campo label="Testo dell'email" className="c12" hint="Vuoto = testo standard, cortese. Segnaposto: {cliente} {fattura} {importo} {scadenza}. La firma è quella della posta in uscita.">
            <Area rows={6} value={v.testo || ''} onChange={(e) => setV({ ...v, testo: e.target.value })} placeholder={'Gentile {cliente},\nci risulta ancora da saldare la {fattura} di {importo}, scaduta il {scadenza}.\nSe ha già pagato, ignori questo messaggio.'} />
          </Campo>
        </div>
      </Card>
      <Salva onClick={salvaTutto} occupato={occupato} />
    </>
  );
}

function AssistenzaImp() {
  const { v, setV, salva, occupato } = useSezione('assistenza');
  const [nuova, setNuova] = useState('');
  if (!v) return <Caricamento />;
  const sla = { urgente: 4, alta: 8, normale: 24, bassa: 72, ...(v.sla_ore || {}) };
  const categorie = v.categorie || [];
  return (
    <>
      <Card titolo="Tempi di prima risposta" icona="cuffie">
        <p className="muted small" style={{ marginTop: 0 }}>Entro quante ore va data la prima risposta, per priorità. Oltre, il ticket finisce tra quelli «in ritardo». Vale per i ticket nuovi.</p>
        <div className="form-grid">
          {[['urgente', 'Urgente'], ['alta', 'Alta'], ['normale', 'Normale'], ['bassa', 'Bassa']].map(([k, t]) => (
            <Campo key={k} label={`${t} (ore)`} className="c3"><Input type="number" min="1" value={sla[k]} onChange={(e) => setV({ ...v, sla_ore: { ...sla, [k]: Number(e.target.value) } })} /></Campo>
          ))}
        </div>
      </Card>
      <Card titolo="Categorie" icona="nota">
        <div className="row-wrap">
          {categorie.map((c) => <span key={c} className="chip">{c}<button className="btn ghost sm icona" style={{ height: 20, width: 20 }} onClick={() => setV({ ...v, categorie: categorie.filter((x) => x !== c) })} aria-label={`Togli ${c}`}><Icona n="chiudi" s={12} /></button></span>)}
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (nuova.trim()) { setV({ ...v, categorie: [...categorie, nuova.trim()] }); setNuova(''); } }}>
            <Input value={nuova} onChange={(e) => setNuova(e.target.value)} placeholder="Nuova categoria" style={{ width: 180, height: 30 }} /><button className="btn sm">Aggiungi</button>
          </form>
        </div>
      </Card>
      <Card titolo="Firma delle risposte" icona="posta">
        <Area rows={3} value={v.firma || ''} onChange={(e) => setV({ ...v, firma: e.target.value })} placeholder="Il team di assistenza" />
        <p className="small muted">Aggiunta in fondo a ogni risposta al cliente, anche a quelle che partono da Nyxa.</p>
      </Card>
      <Salva onClick={() => salva({ ...v, sla_ore: sla })} occupato={occupato} />
    </>
  );
}

function Appuntamenti() {
  const app = useSezione('appuntamenti');
  const fu = useSezione('followup');
  const [nuova, setNuova] = useState('');
  if (!app.v || !fu.v) return <Caricamento />;
  const setSchema = (i, patch) => fu.setV({ ...fu.v, schema: fu.v.schema.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <>
      <Card titolo="Tipologie di appuntamento" icona="agenda">
        <div className="row-wrap">
          {app.v.tipologie.map((t) => <span key={t} className="chip">{t}<button className="btn ghost sm icona" style={{ height: 20, width: 20 }} onClick={() => app.setV({ ...app.v, tipologie: app.v.tipologie.filter((x) => x !== t) })} aria-label={`Togli ${t}`}><Icona n="chiudi" s={12} /></button></span>)}
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (nuova.trim()) { app.setV({ ...app.v, tipologie: [...app.v.tipologie, nuova.trim()] }); setNuova(''); } }}>
            <Input value={nuova} onChange={(e) => setNuova(e.target.value)} placeholder="Nuova tipologia" style={{ width: 180, height: 30 }} /><button className="btn sm">Aggiungi</button>
          </form>
        </div>
        <div className="row mt"><div className="grow" /><Btn sm v="primario" onClick={() => app.salva()} disabled={app.occupato}>Salva tipologie</Btn></div>
      </Card>
      <Card titolo="Richiami dopo una vendita" icona="telefono">
        <Spunta label="Pianifica i richiami quando un appuntamento diventa «venduto»" checked={fu.v.attivo} onChange={(x) => fu.setV({ ...fu.v, attivo: x })} />
        <table className="tabella mt"><thead><tr><th>#</th><th>Descrizione</th><th style={{ width: 110 }}>Mesi</th><th style={{ width: 110 }}>Giorni</th><th /></tr></thead><tbody>
          {fu.v.schema.map((s, i) => (
            <tr key={i}>
              <td className="muted">{i + 1}</td>
              <td><Input value={s.descrizione} onChange={(e) => setSchema(i, { descrizione: e.target.value })} /></td>
              <td><Input type="number" value={s.mesi ?? ''} onChange={(e) => setSchema(i, { mesi: e.target.value === '' ? undefined : Number(e.target.value) })} /></td>
              <td><Input type="number" value={s.giorni ?? ''} onChange={(e) => setSchema(i, { giorni: e.target.value === '' ? undefined : Number(e.target.value) })} /></td>
              <td><Btn sm v="ghost" icona="chiudi" onClick={() => fu.setV({ ...fu.v, schema: fu.v.schema.filter((_, j) => j !== i).map((x, j) => ({ ...x, numero: j + 1 })) })} /></td>
            </tr>
          ))}
        </tbody></table>
        <div className="row mt"><Btn sm icona="piu" onClick={() => fu.setV({ ...fu.v, schema: [...fu.v.schema, { numero: fu.v.schema.length + 1, mesi: 3, descrizione: 'Richiamo' }] })}>Richiamo</Btn><span className="small muted grow">Tempo dalla data della vendita: mesi e giorni si sommano (anche negativi). Vale per le vendite nuove.</span><Btn sm v="primario" onClick={() => fu.salva()} disabled={fu.occupato}>Salva richiami</Btn></div>
      </Card>
    </>
  );
}

function Utenti() {
  const { utente } = useApp();
  const { dati, ricarica } = useDati('/utenti');
  const [form, setForm] = useState(null);
  return (
    <>
      <Card titolo="Utenti" icona="clienti" pad={false} azioni={<Btn sm v="primario" icona="piu" onClick={() => setForm({ username: '', nome: '', email: '' })}>Utente</Btn>}>
        {!dati ? <Caricamento /> : (
          <table className="tabella"><thead><tr><th>Utente</th><th>Accesso</th><th>Ultimo accesso</th><th /></tr></thead><tbody>
            {dati.map((u) => <tr key={u.id} className="cliccabile" onClick={() => setForm(u)} style={{ opacity: u.attivo ? 1 : 0.5 }}><td><b>{u.nome || u.username}</b> <span className="muted small">@{u.username}</span>{u.id === utente.id && <> <Badge c="acqua" nodot>Tu</Badge></>}</td><td className="small">{u.accessi.filter((a) => a.ruolo).map((a) => <div key={a.azienda_id}>{u.accessi.length > 1 && `${a.azienda}: `}{RUOLI[a.ruolo]}</div>)}</td><td className="small muted">{u.ultimo_accesso ? dataOra(u.ultimo_accesso) : 'mai'}</td><td>{!u.attivo && <Badge>Disattivato</Badge>}</td></tr>)}
          </tbody></table>
        )}
      </Card>
      <div className="small muted">Amministratore: tutto. Ufficio: tutto tranne utenti, posta e backup. Consulente (venditore): solo i propri clienti, appuntamenti e trattative, niente fatturazione. Un amministratore della società principale entra in tutte le società.</div>
      {form && <UtenteForm u={form} onChiudi={() => setForm(null)} onFatto={() => { setForm(null); ricarica(); }} />}
    </>
  );
}

function UtenteForm({ u, onChiudi, onFatto }) {
  const { aziende, aziendaId } = useApp();
  const [acc, setAcc] = useState(u.accessi || aziende.map((a) => ({ azienda_id: a.id, azienda: a.nome, ruolo: a.id === aziendaId ? 'ufficio' : '', consulente_id: null })));
  const capo = acc.some((a) => a.azienda_id === 1 && a.ruolo === 'admin');
  const cambia = (id, x) => setAcc(acc.map((a) => (a.azienda_id === id ? { ...a, ...x } : a)));
  const accessi = acc.map((a) => ({ azienda_id: a.azienda_id, ruolo: capo ? 'admin' : a.ruolo, consulente_id: a.consulente_id || null }));
  const [v, setV] = useState({ ...u, attivo: u.id ? !!u.attivo : true });
  const [pw, setPw] = useState('');
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => {
    if (u.id) await esegui(() => put(`/utenti/${u.id}`, { nome: v.nome, email: v.email, accessi, attivo: v.attivo }), 'Utente salvato');
    else await esegui(() => post('/utenti', { username: v.username, nome: v.nome, email: v.email, accessi, password: pw }), 'Utente creato: cambierà la password al primo accesso');
    onFatto();
  };
  const reimposta = async () => { await esegui(() => post(`/utenti/${u.id}/password`, { nuova: pw }), 'Password reimpostata: andrà cambiata al prossimo accesso'); setPw(''); };
  return (
    <Modale titolo={u.id ? `@${u.username}` : 'Nuovo utente'} onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato}>Salva</button></>}>
      <div className="form-grid">
        {!u.id && <Campo label="Nome utente" obbl className="c6"><Input value={v.username} onChange={set('username')} required autoFocus /></Campo>}
        <Campo label="Nome" className={u.id ? 'c12' : 'c6'}><Input value={v.nome} onChange={set('nome')} /></Campo>
        <Campo label="Email" className="c6"><Input type="email" value={v.email} onChange={set('email')} /></Campo>
        <div className="c12"><b className="small">Accesso{acc.length > 1 ? ' alle società' : ''}</b>{acc.map((a) => <Accesso key={a.azienda_id} a={a} solo={acc.length === 1} forzato={capo && a.azienda_id !== 1} onChange={(x) => cambia(a.azienda_id, x)} />)}</div>
        {!u.id && <Campo label="Password provvisoria" obbl className="c12" hint="Almeno 8 caratteri: la cambierà al primo accesso"><Input type="text" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} autoComplete="off" /></Campo>}
        {u.id && <>
          <div className="c12"><Spunta label="Attivo (può accedere)" checked={v.attivo} onChange={(x) => setV({ ...v, attivo: x })} /></div>
          <Campo label="Reimposta la password" className="c12"><div className="row"><Input type="text" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Nuova password provvisoria" autoComplete="off" /><Btn onClick={reimposta} disabled={pw.length < 8}>Reimposta</Btn></div></Campo>
        </>}
      </div>
    </Modale>
  );
}

/** Ruolo in una società; per un venditore anche la sua scheda in quella società. */
function Accesso({ a, solo, forzato, onChange }) {
  const { dati: cons } = useDati(a.ruolo === 'consulente' ? `/aziende/${a.azienda_id}/consulenti` : null);
  return (
    <div className="row mt">
      {!solo && <span className="grow">{a.azienda}</span>}
      <Scelta aria-label={`Ruolo in ${a.azienda}`} {...(solo ? {} : { vuota: 'Nessun accesso' })} opzioni={RUOLI} value={forzato ? 'admin' : a.ruolo} disabled={forzato} onChange={(e) => onChange({ ruolo: e.target.value })} style={{ width: 170 }} />
      {a.ruolo === 'consulente' && !forzato && <Scelta aria-label="Scheda del venditore" vuota={cons && !cons.length ? 'Aggiungilo prima in Rete vendita' : 'La sua scheda…'} opzioni={(cons || []).map((c) => [c.id, c.nome])} value={a.consulente_id || ''} onChange={(e) => onChange({ consulente_id: Number(e.target.value) || null })} style={{ width: 200 }} />}
    </div>
  );
}

function Societa() {
  const { aziendaId, cambiaAzienda, ricaricaStato } = useApp();
  const { dati, ricarica } = useDati('/aziende');
  const [nuova, setNuova] = useState(null);
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  const cambia = async (a, x, msg) => { await esegui(() => put(`/aziende/${a.id}`, x), msg); ricarica(); ricaricaStato(); };
  const archivia = async (a) => { if (await conferma(`Archiviare ${a.nome}? I dati restano, ma non ci si lavora più finché non la riattivi.`, { ok: 'Archivia' })) await cambia(a, { attiva: false }, 'Società archiviata'); };
  const crea = async () => { const a = await esegui(() => post('/aziende', nuova), 'Società creata'); setNuova(null); cambiaAzienda(a.id); };
  return (
    <>
      <Card titolo="Le tue società" icona="cartella" pad={false} azioni={<Btn sm v="primario" icona="piu" onClick={() => setNuova({ nome: '', canali: ['trattative'] })}>Società</Btn>}>
        {!dati ? <Caricamento /> : <table className="tabella"><tbody>{dati.map((a) => (
          <tr key={a.id} style={{ opacity: a.attiva ? 1 : 0.5 }}>
            <td style={{ width: 50 }}><input type="color" aria-label={`Colore di ${a.nome}`} value={a.colore} onChange={(e) => cambia(a, { colore: e.target.value })} style={{ width: 28, height: 28, border: 0, background: 'none', padding: 0 }} /></td>
            <td><b>{a.nome}</b>{a.principale && <> <Badge c="acqua" nodot>Principale</Badge></>}{!a.attiva && <> <Badge>Archiviata</Badge></>}</td>
            <td className="right">{a.attiva && a.id !== aziendaId && <Btn sm onClick={() => cambiaAzienda(a.id)}>Apri</Btn>} {!a.principale && a.id !== aziendaId && <Btn sm v="ghost" disabled={occupato} onClick={() => (a.attiva ? archivia(a) : cambia(a, { attiva: true }, 'Società riattivata'))}>{a.attiva ? 'Archivia' : 'Riattiva'}</Btn>}</td>
          </tr>
        ))}</tbody></table>}
      </Card>
      <div className="small muted">Ogni società ha clienti, fatture, numerazione, conti e collegamenti propri. Partita IVA e dati si compilano in Azienda, dopo averla aperta.</div>
      {nuova && <Modale titolo="Nuova società" onChiudi={() => setNuova(null)} onInvia={crea} piede={<><Btn onClick={() => setNuova(null)}>Annulla</Btn><button className="btn primario" disabled={occupato || !nuova.nome.trim() || !nuova.canali.length}>Crea e apri</button></>}>
        <Campo label="Ragione sociale" obbl><Input value={nuova.nome} onChange={(e) => setNuova({ ...nuova, nome: e.target.value })} autoFocus /></Campo>
        <div className="field mt"><span>Come vende?</span><SceltaCanali valore={nuova.canali} onChange={(c) => setNuova({ ...nuova, canali: c })} /></div>
      </Modale>}
    </>
  );
}

function Manutenzione() {
  const { ricaricaStato } = useApp();
  const [esegui, occupato] = useAzione();
  const [esito, setEsito] = useState(null);
  const conferma = useConferma();
  const importa = async (files) => {
    if (!(await conferma('Importare i dati del vecchio SimpCRM? Consulenti, clienti, appuntamenti, richiami e note si aggiungono a quelli già presenti.', { ok: 'Importa' }))) return;
    const [f] = await fileInBase64(files);
    setEsito(await esegui(() => post('/import/simpcrm', { contenuto: f.contenuto }), 'Importazione completata'));
    ricaricaStato();
  };
  return (
    <>
      <Card titolo="Backup" icona="scudo">
        <p className="muted small" style={{ marginTop: 0 }}>Tutti i dati stanno in un file per ogni società. Con più società scarichi un unico ZIP. Scarica una copia di sicurezza ogni tanto e tienila su un disco esterno o in cloud.</p>
        <Btn v="primario" icona="scarica" onClick={() => scarica('/backup')}>Scarica il backup</Btn>
        <div className="small muted mt">Per ripristinare: chiudi Nautilus, sostituisci <span className="mono">dati\nautilus.db</span> con il backup (dallo ZIP anche la cartella <span className="mono">aziende</span>), riavvia.</div>
      </Card>
      <Card titolo="Importa dal vecchio SimpCRM" icona="carica">
        <p className="muted small" style={{ marginTop: 0 }}>Scegli il file <span className="mono">appointments.db</span> del vecchio gestionale.</p>
        <label className="btn"><Icona n="carica" s={16} />Scegli il file<input type="file" hidden accept=".db,.sqlite" onChange={(e) => { if (e.target.files.length) importa(e.target.files); e.target.value = ''; }} disabled={occupato} /></label>
        {esito && <div className="mt"><Avviso tipo="verde">Importati: {Object.entries(esito).map(([k, n]) => `${n} ${k}`).join(', ')}.</Avviso></div>}
      </Card>
    </>
  );
}

function Registro() {
  const { dati } = useDati('/registro');
  return (
    <Card titolo="Registro attività" icona="info" pad={false}>
      {!dati ? <Caricamento /> : !dati.length ? <Vuoto>Nessuna voce.</Vuoto> : (
        <table className="tabella"><thead><tr><th>Quando</th><th>Area</th><th>Messaggio</th></tr></thead><tbody>
          {dati.map((r) => <tr key={r.id}><td className="nowrap small">{dataOra(r.il)}</td><td><Badge c={r.livello === 'errore' ? 'rosso' : r.livello === 'avviso' ? 'ambra' : 'grigio'} nodot>{r.area}</Badge></td><td className="small">{r.messaggio}</td></tr>)}
        </tbody></table>
      )}
    </Card>
  );
}
