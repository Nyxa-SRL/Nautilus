// Rivenditori: anagrafica da Nyxa e provvigioni da pagare con bonifico (server/lib/rivenditori.js).
import React, { useState } from 'react';
import Icona from '../icone.jsx';
import { Avviso, Badge, Btn, Campo, Caricamento, Card, Input, Modale, Tabs, Vuoto, useApp, useAzione, useDati } from '../ui.jsx';
import { post, put } from '../api.js';
import { data, euro } from '../formato.js';
import { copia } from './Trattativa.jsx';

const NX = (p) => `/piattaforma${p}`;
const enc = encodeURIComponent;
const mese = (m) => new Date(`${m}-15`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
const STATI = { pending_email: ['Email da confermare', 'grigio'], pending_review: ['Da attivare', 'ambra'], active: ['Attivo', 'verde'], suspended: ['Sospeso', 'rosso'], ended: ['Cessato', 'grigio'], rejected: ['Non attivato', 'grigio'] };
const REGIMI = { privato: 'Prestazione occasionale', piva: 'Partita IVA ordinaria', forfettario: 'Forfettario', societa: 'Società' };
const statoPagamento = (p) => (p.status === 'paid' ? ['Pagato', 'verde'] : p.status === 'failed' ? ['Respinto', 'rosso'] : p.contested ? ['Contestato', 'rosso'] : p.status === 'awaiting_document' ? ['Manca il documento', 'grigio']
  : p.suspended ? ['Rivenditore sospeso', 'ambra'] : p.bonifico?.stato === 'preparato' ? ['Bonifico preparato', 'blu'] : p.late ? ['In ritardo', 'rosso'] : ['Da pagare', 'ambra']);

export default function Rivenditori() {
  const [vista, setVista] = useState('pagamenti');
  return (
    <>
      <div className="mb"><Tabs valore={vista} onChange={setVista} voci={[['pagamenti', 'Provvigioni da pagare'], ['elenco', 'Rivenditori']]} /></div>
      {vista === 'pagamenti' ? <Pagamenti /> : <Elenco />}
    </>
  );
}

function Pagamenti() {
  const { admin } = useApp();
  const { dati, caricamento, errore, ricarica } = useDati('/rivenditori/pagamenti');
  const [bonifico, setBonifico] = useState(null);
  const [respinto, setRespinto] = useState(null);
  const [esegui, occupato] = useAzione();
  if (errore) return <Avviso tipo="ambra">Non riesco a leggere le provvigioni da Nyxa: {errore.message}</Avviso>;
  if (!dati) return caricamento ? <Caricamento /> : null;
  const k = dati.kpi;
  const azione = async (fn, msg) => { try { await esegui(fn, msg); } finally { ricarica(); } };
  return (
    <>
      <div className="grid g4 mb">
        <div className={`card kpi ${k.in_ritardo ? 'pericolo' : k.pronti ? 'avviso' : ''}`}><div className="etich">Da pagare adesso</div><div className="val">{euro(k.da_pagare)}</div><div className="sotto">{k.pronti} {k.pronti === 1 ? 'bonifico' : 'bonifici'}{k.in_ritardo ? `, ${k.in_ritardo} in ritardo` : ''}</div></div>
        <div className="card kpi"><div className="etich">In attesa del documento</div><div className="val">{euro(k.in_attesa)}</div><div className="sotto">{k.senza_documento} rendiconti: fattura o ricevuta del Rivenditore</div></div>
        <div className="card kpi"><div className="etich">Respinti</div><div className="val">{k.falliti}</div><div className="sotto">da rifare con i dati corretti</div></div>
        <div className="card kpi"><div className="etich">Pagato quest'anno</div><div className="val">{euro(k.pagato_anno)}</div><div className="sotto">provvigioni, senza IVA e ritenute</div></div>
      </div>
      <Card pad={false}>
        {!dati.pagamenti.length ? <Vuoto icona="euro" titolo="Nessuna provvigione da pagare">Nyxa chiude i rendiconti a inizio mese: da 50 € in su compaiono qui.</Vuoto> : (
          <table className="tabella"><thead><tr><th>Rivenditore</th><th>Mese</th><th>Documento</th><th className="num">Provvigione</th><th>Stato</th><th /></tr></thead><tbody>{dati.pagamenti.map((p) => {
            const [testo, colore] = statoPagamento(p);
            return (
              <tr key={p.id}>
                <td><b>{p.name}</b><div className="tiny muted">{[p.code, REGIMI[p.legalType], p.ibanLast4 && `IBAN …${p.ibanLast4}`].filter(Boolean).join(' · ')}</div></td>
                <td>{mese(p.month)}</td>
                <td className="small">{p.document ? <>{p.document.kind === 'ricevuta' ? 'Ricevuta' : 'Fattura'} {p.document.number}<div className="tiny muted">del {data(p.document.date)}</div></> : '—'}</td>
                <td className="num"><b>{euro(p.amount)}</b>{p.bonifico && p.bonifico.importo !== p.amount && <div className="tiny muted">bonifico {euro(p.bonifico.importo)}</div>}</td>
                <td><Badge c={colore}>{testo}</Badge>{p.status === 'document_received' && p.dueBy && <div className="tiny muted">entro il {data(p.dueBy)}</div>}{p.failure && <div className="tiny muted">{p.failure.reason}</div>}{p.paidAt && <div className="tiny muted">{data(p.paidAt)}</div>}</td>
                <td className="right nowrap">{admin && p.pronto && <Btn sm v="primario" icona="banca" onClick={() => setBonifico(p)}>Fai il bonifico</Btn>}
                  {admin && p.status === 'paid' && p.bonifico && <Btn sm onClick={() => setRespinto(p)}>Respinto dalla banca</Btn>}
                  {admin && p.status === 'failed' && <Btn sm disabled={occupato} onClick={() => azione(() => post(`/rivenditori/pagamenti/${enc(p.id)}/riprova`), 'Di nuovo da pagare')}>Rimetti in pagamento</Btn>}</td>
              </tr>
            );
          })}</tbody></table>
        )}
      </Card>
      <p className="small muted mt">I conti li fa Nyxa. {dati.conto_collegato ? 'Quando il bonifico esce dal conto collegato, si segna pagato da solo su Nyxa e il Rivenditore riceve l\'email.' : 'Collega il conto in Impostazioni → Banca per segnare i bonifici da soli.'} I venditori interni non hanno provvigioni.</p>
      {bonifico && <Bonifico p={bonifico} collegato={dati.conto_collegato} onChiudi={() => { setBonifico(null); ricarica(); }} />}
      {respinto && <Respinto p={respinto} onChiudi={() => { setRespinto(null); ricarica(); }} />}
    </>
  );
}

const Riga = ({ nome, valore }) => { const { toast } = useApp(); return <div className="row" style={{ padding: '7px 0', borderTop: '1px solid var(--line)' }}><div className="grow"><div className="tiny muted">{nome}</div><b style={{ overflowWrap: 'anywhere' }}>{valore}</b></div><Btn sm icona="copia" title={`Copia ${nome.toLowerCase()}`} onClick={() => copia(valore, toast)} /></div>; };
function Bonifico({ p, collegato, onChiudi }) {
  const [v, setV] = useState({ iva: p.bonifico?.stato === 'preparato' ? p.bonifico.iva : p.proposta.iva, ritenuta: p.bonifico?.stato === 'preparato' ? p.bonifico.ritenuta : p.proposta.ritenuta });
  const [b, setB] = useState(null);
  const [esegui, occupato] = useAzione();
  const totale = p.amount + Number(v.iva || 0) - Number(v.ritenuta || 0);
  const prepara = async () => setB(await esegui(() => post(`/rivenditori/pagamenti/${enc(p.id)}/prepara`, { iva: Number(v.iva || 0), ritenuta: Number(v.ritenuta || 0) })));
  const fatto = async () => { await esegui(() => post(`/rivenditori/pagamenti/${enc(p.id)}/pagato`), 'Segnato pagato: Nyxa avvisa il Rivenditore'); onChiudi(); };
  if (!b) return (
    <Modale titolo={`Bonifico a ${p.name}`} onChiudi={onChiudi} onInvia={prepara} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || !(totale > 0)}>Prepara il bonifico</button></>}>
      <p style={{ marginTop: 0 }}>Controlla gli importi con {p.document.kind === 'ricevuta' ? 'la ricevuta' : 'la fattura'} n. {p.document.number}.</p>
      <Avviso>{p.proposta.nota}</Avviso>
      <div className="form-grid mt">
        <Campo label="Provvigione" className="c4"><Input value={euro(p.amount)} disabled /></Campo>
        <Campo label="+ IVA €" className="c4"><Input type="number" min="0" step="0.01" value={v.iva} onChange={(e) => setV({ ...v, iva: e.target.value })} /></Campo>
        <Campo label="− Ritenuta €" className="c4"><Input type="number" min="0" step="0.01" value={v.ritenuta} onChange={(e) => setV({ ...v, ritenuta: e.target.value })} /></Campo>
      </div>
      <p className="mt">Da bonificare: <b>{euro(totale)}</b></p>
    </Modale>
  );
  return (
    <Modale titolo={`Bonifico a ${p.name}`} onChiudi={onChiudi} piede={<><Btn onClick={onChiudi}>Chiudi</Btn><Btn v="primario" icona="ok" onClick={fatto} disabled={occupato}>Ho fatto il bonifico</Btn></>}>
      <div className="row-wrap" style={{ alignItems: 'flex-start', gap: 18 }}>
        {b.qr && <div style={{ textAlign: 'center' }}><img src={b.qr} alt="QR del bonifico" width="190" height="190" style={{ borderRadius: 8 }} /><div className="tiny muted" style={{ width: 190 }}>Inquadralo con l'app della banca, se legge i QR SEPA</div></div>}
        <div className="grow" style={{ minWidth: 240 }}><Riga nome="Beneficiario" valore={b.beneficiario} /><Riga nome="IBAN" valore={b.iban} /><Riga nome="Importo" valore={b.importo.toFixed(2).replace('.', ',')} /><Riga nome="Causale" valore={b.causale} /></div>
      </div>
      <p className="small muted">{collegato ? 'Lascia la causale com\'è: con il codice RV Nautilus riconosce l\'uscita dal conto e lo segna pagato da solo.' : 'Fatto il bonifico, premi «Ho fatto il bonifico».'}</p>
    </Modale>
  );
}

function Respinto({ p, onChiudi }) {
  const [motivo, setMotivo] = useState('');
  const [esegui, occupato] = useAzione();
  const salva = async () => { await esegui(() => post(`/rivenditori/pagamenti/${enc(p.id)}/respinto`, { motivo }), 'Nyxa chiede i dati corretti al Rivenditore'); onChiudi(); };
  return (
    <Modale titolo="Bonifico respinto" onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || !motivo.trim()}>Conferma</button></>}>
      <Campo label="Motivo" obbl hint="Lo legge anche il Rivenditore nell'email"><Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="IBAN errato, conto chiuso…" autoFocus /></Campo>
    </Modale>
  );
}

function Elenco() {
  const { dati, caricamento, ricarica } = useDati(NX('/resellers'));
  const { admin } = useApp();
  const [scheda, setScheda] = useState(null);
  const [aperto, setAperto] = useState(null);
  if (!dati) return caricamento ? <Caricamento /> : null;
  return (
    <div className="card">
      <div className="card-head"><h3><Icona n="rete" s={16} /> Rivenditori</h3>{admin && <Btn sm v="primario" icona="piu" onClick={() => setScheda({})}>Nuovo rivenditore</Btn>}</div>
      {!dati.length ? <Vuoto icona="rete" titolo="Nessun rivenditore">Esterni che portano clienti con il loro codice e prendono una provvigione sugli incassi.</Vuoto> : (
        <table className="tabella"><thead><tr><th>Rivenditore</th><th>Codice</th><th className="num">Clienti</th><th className="num">In maturazione</th><th className="num">Da pagare</th><th className="num">Pagato</th><th /></tr></thead><tbody>{dati.map((r) => (
          <tr key={r.id} className="cliccabile" onClick={() => setAperto(r)}>
            <td><b>{r.name}</b> <Badge c={(STATI[r.status] || [])[1]}>{(STATI[r.status] || [r.status])[0]}</Badge><div className="tiny muted">{[r.email, REGIMI[r.legalType]].filter(Boolean).join(' · ')}</div></td>
            <td><code>{r.code || '—'}</code></td><td className="num">{r.summary.attributed}</td><td className="num">{euro(r.summary.pending)}</td><td className="num"><b>{euro(r.summary.toPay)}</b></td><td className="num">{euro(r.summary.paidTotal)}</td>
            <td onClick={(e) => e.stopPropagation()}>{admin && <Btn sm v="ghost" icona="modifica" title="Modifica" onClick={() => setScheda(r)} />}</td>
          </tr>
        ))}</tbody></table>
      )}
      {scheda && <Scheda r={scheda} onChiudi={(ok) => { setScheda(null); if (ok) ricarica(); }} />}
      {aperto && <Dettaglio r={aperto} onChiudi={() => setAperto(null)} />}
    </div>
  );
}

function Scheda({ r, onChiudi }) {
  const nuovo = !r.id;
  const [v, setV] = useState({ name: r.name || '', code: r.code || '', contactEmail: r.email || '' });
  const [esegui, occupato] = useAzione();
  const salva = async () => {
    await esegui(() => (nuovo ? post(NX('/resellers'), v) : put(NX(`/resellers/${enc(r.id)}`), { name: v.name, contactEmail: v.contactEmail })), nuovo ? 'Rivenditore creato' : 'Rivenditore aggiornato');
    onChiudi(true);
  };
  return (
    <Modale titolo={nuovo ? 'Nuovo rivenditore' : r.name} onChiudi={() => onChiudi(false)} onInvia={salva} piede={<><Btn onClick={() => onChiudi(false)}>Annulla</Btn><Btn v="primario" type="submit" disabled={occupato || !v.name || (nuovo && !v.code)}>Salva su Nyxa</Btn></>}>
      <div className="form-grid">
        <Campo label="Nome" obbl className="c12"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} autoFocus /></Campo>
        <Campo label="Codice" obbl={nuovo} className="c6" hint={nuovo ? '4-30 lettere, numeri e trattini. Non si cambia dopo' : 'Non si cambia'}><Input value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} disabled={!nuovo} /></Campo>
        <Campo label="Email" className="c6"><Input type="email" value={v.contactEmail} onChange={(e) => setV({ ...v, contactEmail: e.target.value })} /></Campo>
        {nuovo && <p className="c12 small muted" style={{ margin: 0 }}>Un rivenditore creato qui non ha IBAN né dati fiscali: per essere pagato deve iscriversi dal programma Rivenditori di Nyxa.</p>}
      </div>
    </Modale>
  );
}

function Dettaglio({ r, onChiudi }) {
  const { dati } = useDati(NX(`/resellers/${enc(r.id)}/summary`));
  const righe = (dati?.lines || []).slice().reverse();
  return (
    <Modale titolo={`${r.name}: provvigioni`} larghezza="largo" onChiudi={onChiudi} piede={<Btn onClick={onChiudi}>Chiudi</Btn>}>
      {!dati ? <Caricamento /> : !righe.length ? <Vuoto icona="rete">Ancora nessun incasso da clienti portati da lui.</Vuoto> : (
        <table className="tabella"><thead><tr><th>Incasso</th><th>Ordine</th><th className="num">Netto</th><th>Percentuale</th><th className="num">Provvigione</th><th>Stato</th></tr></thead><tbody>{righe.map((l) => (
          <tr key={l.lineId}><td>{mese(l.paidMonth)}</td><td><code>{l.orderRef}</code></td><td className="num">{euro(l.net)}</td><td className="small">{l.percentLabel}<div className="tiny muted">{l.tierLabel}</div></td><td className="num"><b>{euro(l.commission)}</b></td><td className="small">{l.statusLabel}{l.reason ? <div className="tiny muted">{l.reason}</div> : l.status === 'in_attesa' && <div className="tiny muted">da {mese(l.availableMonth)}</div>}</td></tr>
        ))}</tbody></table>
      )}
    </Modale>
  );
}
