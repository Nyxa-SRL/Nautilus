// Stripe, in sola lettura: che cosa resta degli incassi con carta, quando arriva in banca, contestazioni (server/lib/stripe.js).
import React, { useState } from 'react';
import { Avviso, Badge, BadgeDa, Btn, Caricamento, Modale, Tabs, Testata, Vuoto, useApp, useAzione, useDati, vai } from '../ui.jsx';
import { post, scarica } from '../api.js';
import { data, dataOra, euro } from '../formato.js';

const STATI = { paid: ['Pagato', 'verde'], pending: ['In preparazione', 'ambra'], in_transit: ['In viaggio', 'blu'], failed: ['Non riuscito', 'rosso'], canceled: ['Annullato', 'grigio'] };
const CATEGORIE = { incasso: ['Incasso', 'verde'], rimborso: ['Rimborso', 'ambra'], contestazione: ['Contestazione', 'rosso'], commissione: ['Commissione', 'grigio'], altro: ['Altro', 'grigio'] };
const STATI_CONT = {
  needs_response: ['Da rispondere', 'rosso'], warning_needs_response: ['Richiesta di informazioni', 'ambra'], appeal_needs_response: ['Ricorso da presentare', 'rosso'],
  under_review: ['In esame', 'blu'], warning_under_review: ['In esame', 'blu'], appeal_under_review: ['Ricorso in esame', 'blu'],
  won: ['Vinta', 'verde'], lost: ['Persa', 'grigio'], warning_closed: ['Chiusa', 'grigio'], prevented: ['Evitata', 'grigio'],
};
const MOTIVI = { fraudulent: 'Pagamento non riconosciuto', duplicate: 'Addebito doppio', product_not_received: 'Servizio non ricevuto', product_unacceptable: 'Servizio non conforme', subscription_canceled: 'Abbonamento disdetto', credit_not_processed: 'Rimborso non ricevuto', unrecognized: 'Non riconosciuto', general: 'Generico' };
const meno = (n) => (n ? `−${euro(n)}` : <span className="faint">—</span>);

export default function Stripe() {
  const inizioMese = `${new Date().toISOString().slice(0, 7)}-01`;
  const [dal, setDal] = useState(inizioMese);
  const [al, setAl] = useState('');
  const [vista, setVista] = useState('accrediti');
  const [apri, setApri] = useState(null);
  const { dati, caricamento, ricarica } = useDati(`/stripe/riepilogo?dal=${dal}&al=${al}`);
  const [esegui, occupato] = useAzione();
  const { toast } = useApp();
  if (!dati) return caricamento ? <Caricamento /> : null;
  const k = dati.kpi; const conf = dati.configurato;
  const leggi = async () => {
    const e = await esegui(() => post('/stripe/sincronizza'));
    toast(`${e.movimenti} movimenti nuovi, ${e.accrediti} accrediti${e.abbinati ? `, ${e.abbinati} trovati in banca` : ''}`);
    ricarica();
  };
  return (
    <>
      <Testata titolo="Stripe" sotto="Commissioni, rimborsi e accrediti in banca degli incassi con carta">
        <Btn icona="impostazioni" onClick={() => vai('/impostazioni/stripe')}>Collegamento</Btn>
        <Btn icona="scarica" onClick={() => scarica(`/stripe/movimenti.csv?dal=${dal}&al=${al}`)}>Movimenti CSV</Btn>
        <Btn v="primario" icona="aggiorna" onClick={leggi} disabled={occupato || !conf.attivo}>Aggiorna</Btn>
      </Testata>
      {!conf.attivo && <div className="mb"><Avviso>Collega Stripe in <a href="#/impostazioni/stripe">Impostazioni → Stripe</a> con una chiave di sola lettura.</Avviso></div>}
      {conf.prova && <div className="mb"><Avviso tipo="ambra">La chiave è di prova: questi non sono soldi veri e non si cercano in banca.</Avviso></div>}
      {k.contestazioni_aperte > 0 && vista !== 'contestazioni' && <div className="mb"><Avviso tipo="rosso">{k.contestazioni_aperte === 1 ? 'Una contestazione è aperta' : `${k.contestazioni_aperte} contestazioni sono aperte`}: si risponde da Stripe, entro la data indicata. <a href="#/stripe" onClick={(e) => { e.preventDefault(); setVista('contestazioni'); }}>Vedi</a></Avviso></div>}
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Incassato con carta</div><div className="val">{euro(k.incassato)}</div><div className="sotto">{k.incassi === 1 ? '1 pagamento' : `${k.incassi} pagamenti`}</div></div>
        <div className="card kpi"><div className="etich">Commissioni</div><div className="val">{euro(k.commissioni)}</div><div className="sotto">{k.commissioni_perc ? `${String(k.commissioni_perc).replace('.', ',')}% dell'incassato` : 'nel periodo'}</div></div>
        <div className="card kpi"><div className="etich">Rimborsi</div><div className="val">{euro(k.rimborsi)}</div><div className="sotto">{k.rimborsi_n} nel periodo</div></div>
        <div className={`card kpi ${k.non_trovati ? 'attenzione' : ''}`}><div className="etich">In arrivo in banca</div><div className="val">{euro(k.in_arrivo)}</div><div className="sotto">{k.non_trovati ? `${k.non_trovati} accrediti pagati ma non trovati in banca` : conf.ultima_sincronizzazione ? `aggiornato ${dataOra(conf.ultima_sincronizzazione)}` : 'mai aggiornato'}</div></div>
      </div>
      <div className="filtri">
        <Tabs valore={vista} onChange={setVista} voci={[['accrediti', 'Accrediti'], ['movimenti', 'Movimenti'], ['contestazioni', 'Contestazioni', k.contestazioni_aperte || null]]} />
        <div className="grow" />
        <input className="input" type="date" value={dal} onChange={(e) => setDal(e.target.value || inizioMese)} style={{ width: 160 }} title="Dal" />
        <span className="muted">→</span>
        <input className="input" type="date" value={al} onChange={(e) => setAl(e.target.value)} style={{ width: 160 }} title="Al" />
      </div>
      {vista === 'accrediti' && (
        <div className="card">
          {!dati.accrediti.length ? <Vuoto icona="banca" titolo="Nessun accredito">Quando Stripe manda in banca gli incassi, li trovi qui con quello che contengono.</Vuoto> : (
            <table className="tabella"><thead><tr><th>Arrivo</th><th>Stato</th><th className="num">Incassato</th><th className="num">Commissioni</th><th className="num">Rimborsi</th><th className="num">Contestazioni</th><th className="num">In banca</th><th>Movimento bancario</th></tr></thead>
              <tbody>{dati.accrediti.map((a) => (
                <tr key={a.id} className="cliccabile" onClick={() => setApri(a)}>
                  <td className="nowrap">{data(a.data)}</td>
                  <td><BadgeDa mappa={STATI} v={a.stato} />{a.errore && <div className="tiny muted">{a.errore}</div>}</td>
                  <td className="num">{a.incassato ? euro(a.incassato) : <span className="faint">—</span>}</td>
                  <td className="num">{meno(a.commissioni)}</td><td className="num">{meno(a.rimborsi)}</td><td className="num">{meno(a.contestazioni)}</td>
                  <td className="num"><b>{euro(a.importo)}</b>{a.valuta !== 'EUR' && <div className="tiny muted">{a.valuta}</div>}</td>
                  <td className="small">{a.movimento_id ? <Badge c="verde">Trovato {data(a.movimento_data)}</Badge> : a.stato === 'paid' ? <Badge c="ambra">Non trovato</Badge> : <span className="faint">in attesa</span>}</td>
                </tr>
              ))}</tbody></table>
          )}
        </div>
      )}
      {vista === 'movimenti' && <Movimenti qs={`dal=${dal}&al=${al}`} />}
      {vista === 'contestazioni' && (
        <div className="card">
          {!dati.contestazioni.length ? <Vuoto icona="ok" titolo="Nessuna contestazione" /> : (
            <table className="tabella"><thead><tr><th>Data</th><th>Cliente</th><th>Motivo</th><th>Stato</th><th>Rispondere entro</th><th className="num">Importo</th></tr></thead>
              <tbody>{dati.contestazioni.map((c) => (
                <tr key={c.id}><td className="nowrap">{data(c.data)}</td><td>{c.cliente_id ? <a href={`#/clienti/${c.cliente_id}`}>{c.cliente_nome}</a> : <span className="faint">non collegato</span>}</td>
                  <td>{MOTIVI[c.motivo] || c.motivo}</td><td><BadgeDa mappa={STATI_CONT} v={c.stato} /></td><td className="nowrap">{c.aperta && c.rispondere_entro ? <b>{data(c.rispondere_entro)}</b> : <span className="faint">—</span>}</td><td className="num"><b>{euro(c.importo)}</b></td></tr>
              ))}</tbody></table>
          )}
        </div>
      )}
      <p className="small muted mt">Nautilus legge soltanto: incassi, rimborsi e risposte alle contestazioni si fanno da Nyxa o da Stripe.</p>
      {apri && <Modale titolo={`Accredito del ${data(apri.data)}: ${euro(apri.importo)}`} larghezza="xl" onChiudi={() => setApri(null)} piede={<Btn onClick={() => setApri(null)}>Chiudi</Btn>}>
        {!apri.automatico ? <Avviso>Accredito richiesto a mano da Stripe: per questi Stripe non dice quali pagamenti contiene.</Avviso> : <Movimenti qs={`accredito_id=${apri.id}`} nudo />}
      </Modale>}
    </>
  );
}

function Movimenti({ qs, nudo }) {
  const { dati, caricamento } = useDati(`/stripe/movimenti?${qs}`);
  const corpo = !dati ? (caricamento ? <Caricamento /> : null) : !dati.length ? <Vuoto icona="euro" titolo="Nessun movimento" /> : (
    <table className="tabella"><thead><tr><th>Data</th><th>Tipo</th><th>Da chi</th><th className="num">Importo</th><th className="num">Commissione</th><th className="num">Netto</th></tr></thead>
      <tbody>{dati.map((m) => (
        <tr key={m.id}><td className="nowrap">{data(m.data)}</td><td><BadgeDa mappa={CATEGORIE} v={m.categoria} /></td>
          <td>{m.cliente_id ? <a href={`#/clienti/${m.cliente_id}`}>{m.cliente_nome}</a> : null}<div className="tiny muted">{m.pagamento_descrizione || m.descrizione}{m.documento_id && <> · <a href={`#/documenti/${m.documento_id}`}>fattura{m.documento_numero ? ` n. ${m.documento_numero}` : ''}</a></>}</div></td>
          <td className="num">{euro(m.importo)}</td><td className="num">{meno(m.commissione)}</td><td className="num"><b>{euro(m.netto)}</b></td></tr>
      ))}</tbody></table>
  );
  return nudo ? corpo : <div className="card">{corpo}</div>;
}
