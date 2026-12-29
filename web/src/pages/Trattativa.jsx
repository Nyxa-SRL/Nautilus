// Una trattativa: riepilogo, preventivi, prove di vendita, venditori e diario (server/lib/vendite.js, prove.js).
import React, { useEffect, useState } from 'react';
import Icona from '../icone.jsx';
import { Area, Avviso, Badge, Btn, Campo, Caricamento, Card, Input, Modale, Rilascio, Scelta, Spunta, Testata, Vuoto, useApp, useAzione, useConferma, useDati, vai } from '../ui.jsx';
import { del, fileInBase64, post, put, scarica } from '../api.js';
import { FASI, data, dataOra, euro } from '../formato.js';
import { TrattativaForm } from './Trattative.jsx';

export const TIPI_PROVA = { dimostrazione: 'Dimostrazione', prova: 'Prova del servizio', firma: 'Ordine o contratto firmato', email: 'Email', chiamata: 'Chiamata', consegna: 'Consegna', altro: 'Altro' };
export const ESITI_PROVA = { '': ['Senza esito', 'grigio'], in_corso: ['In corso', 'ambra'], positivo: ['Positivo', 'verde'], negativo: ['Negativo', 'rosso'] };
/** Stato di un preventivo: quello di Nyxa quando c'è, altrimenti quello del documento. */
export function statoPreventivo(d) {
  if (d.preventivo_nyxa_errore) return ['Da rimandare', 'rosso'];
  const n = { accepted: ['Accettato', 'verde'], declined: ['Rifiutato', 'rosso'], expired: ['Scaduto', 'grigio'], withdrawn: ['Ritirato', 'grigio'], open: ['Dal cliente', 'blu'] }[d.preventivo_nyxa_stato];
  return n || { bozza: ['Bozza', 'grigio'], emesso: ['Mandato', 'blu'], accettato: ['Accettato', 'verde'], rifiutato: ['Rifiutato', 'rosso'], annullato: ['Annullato', 'grigio'] }[d.stato] || [d.stato, 'grigio'];
}
export const Passi = ({ passi }) => (
  <div className="row-wrap" style={{ gap: 6 }}>{passi.map((p) => <Badge key={p.passo} c={p.fatto ? 'verde' : 'grigio'} title={p.fatto ? 'C\'è la prova' : 'Manca la prova'}>{p.nome}</Badge>)}</div>
);
export const copia = async (testo, toast) => { try { await navigator.clipboard.writeText(testo); toast('Copiato'); } catch { toast('Copia non riuscita: selezionalo a mano', 'errore'); } };

export default function Trattativa({ id }) {
  const { staff, toast } = useApp();
  const { dati: t, caricamento, errore, ricarica } = useDati(`/trattative/${id}`);
  const [finestra, setFinestra] = useState(null); // { tipo, ... }
  const [nota, setNota] = useState('');
  const [esegui, occupato] = useAzione();
  const conferma = useConferma();
  if (errore) return <Vuoto icona="trattative" titolo="Trattativa non trovata">Non esiste più, o la segue un altro venditore. <a href="#/trattative">Torna alle trattative</a></Vuoto>;
  if (!t) return caricamento ? <Caricamento /> : null;
  const fatto = () => { setFinestra(null); ricarica(); };
  const azione = async (fn, msg) => { try { await esegui(fn, msg); } finally { ricarica(); } };
  const ritira = async (d) => { if (await conferma('Ritirare il preventivo? Il link mandato al cliente smette di funzionare.', { ok: 'Ritira', pericolo: true })) await azione(() => post(`/documenti/${d.id}/ritira-preventivo`), 'Preventivo ritirato'); };
  const togli = async (v) => { if (await conferma(`Togliere ${v.nome} dalla trattativa?`, { ok: 'Togli' })) await azione(() => del(`/trattative/${t.id}/venditori/${v.id}`), 'Venditore tolto'); };
  const togliProva = async (p) => { if (await conferma(`Eliminare «${p.titolo}»?`, { ok: 'Elimina', pericolo: true })) await azione(() => del(`/prove/${p.id}`)); };
  const scriviNota = async () => { await azione(() => post(`/trattative/${t.id}/attivita`, { tipo: 'nota', testo: nota.trim() })); setNota(''); };
  const preventivi = t.documenti.filter((d) => d.tipo === 'preventivo');
  const altri = t.documenti.filter((d) => d.tipo !== 'preventivo');
  return (
    <>
      <Testata titolo={t.titolo} crumb={<a href="#/trattative">Trattative</a>} sotto={<a href={`#/clienti/${t.cliente_id}`}>{t.cliente_nome}</a>}>
        <Scelta aria-label="Fase" opzioni={FASI} value={t.fase} onChange={(e) => (e.target.value === 'persa' ? setFinestra({ tipo: 'scheda', persa: true }) : azione(() => put(`/trattative/${t.id}`, { fase: e.target.value }), 'Fase aggiornata'))} />
        <Btn icona="modifica" onClick={() => setFinestra({ tipo: 'scheda' })}>Modifica</Btn>
        {!['vinta', 'persa'].includes(t.fase) && <Btn v="primario" icona="documenti" onClick={() => setFinestra({ tipo: 'preventivo' })}>Nuovo preventivo</Btn>}
      </Testata>
      <div className="grid g-side">
        <div className="col gap-l">
          <Card titolo="Preventivi" icona="documenti" pad={false}>
            {!preventivi.length ? <Vuoto icona="documenti">Compila il primo preventivo: il cliente lo apre da un link, lo accetta con un codice via email e, per NYXA, si iscrive e paga.</Vuoto> : (
              <table className="tabella"><tbody>{preventivi.map((d) => {
                const [testo, colore] = statoPreventivo(d);
                const aperto = d.stato === 'bozza' || (d.stato === 'emesso' && d.preventivo_nyxa_stato !== 'expired');
                return (
                  <tr key={d.id}>
                    <td><a href={`#/documenti/${d.id}`}><b>{d.numero ? `n. ${d.numero}${d.sezionale ? `/${d.sezionale}` : ''}` : 'Bozza'}</b></a><div className="tiny muted">{data(d.data)}{d.valido_fino && ` · valido fino al ${data(d.valido_fino)}`}</div>
                      {d.preventivo_nyxa_errore && <div className="tiny" style={{ color: 'var(--red)' }}>{d.preventivo_nyxa_errore}</div>}</td>
                    <td><Badge c={colore}>{testo}</Badge></td>
                    <td className="num"><b>{euro(d.imponibile)}</b><div className="tiny muted">+ IVA{d.offerta?.genere === 'partner' ? ' al mese' : ''}</div></td>
                    <td className="right nowrap">
                      {d.preventivo_nyxa_url && aperto && <Btn sm icona="copia" title="Copia il link per il cliente" onClick={() => copia(d.preventivo_nyxa_url, toast)}>Link</Btn>}{' '}
                      {aperto && <Btn sm v={d.stato === 'bozza' || d.preventivo_nyxa_errore ? 'primario' : ''} icona="posta" onClick={() => setFinestra({ tipo: 'invio', d })}>{d.stato === 'bozza' ? 'Manda' : 'Rimanda'}</Btn>}{' '}
                      {d.stato === 'emesso' && aperto && <Btn sm onClick={() => ritira(d)} disabled={occupato}>Ritira</Btn>}
                    </td>
                  </tr>
                );
              })}</tbody></table>
            )}
          </Card>
          <Card titolo="Prove di vendita" icona="scudo" azioni={<Btn sm icona="piu" onClick={() => setFinestra({ tipo: 'prova' })}>Aggiungi</Btn>}>
            <Passi passi={t.passi} />
            {!t.prove.length ? <p className="small muted">Preventivi, accettazione, fattura e pagamento si aggiungono da soli. Tu aggiungi dimostrazioni, prove del servizio e documenti firmati.</p> : (
              <table className="tabella mt"><tbody>{t.prove.map((p) => (
                <tr key={p.id}>
                  <td className="nowrap small">{dataOra(p.quando)}</td>
                  <td><b>{p.titolo}</b>{p.note && <div className="tiny muted" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{p.note}</div>}
                    {p.file_nome && <div className="tiny"><a href="#allegato" title={`SHA-256 ${p.file_impronta}`} onClick={(e) => { e.preventDefault(); scarica(`/prove/${p.id}/allegato`); }}>{p.file_nome}</a></div>}</td>
                  <td>{p.origine === 'automatica' ? <span className="tiny muted">automatica</span> : ['dimostrazione', 'prova'].includes(p.tipo)
                    ? <Scelta aria-label="Esito" opzioni={ESITI_PROVA} value={p.esito} style={{ minWidth: 120 }} onChange={(e) => azione(() => put(`/prove/${p.id}`, { esito: e.target.value }), 'Esito salvato')} />
                    : <span className="tiny muted">{p.utente_nome}</span>}</td>
                  <td className="right">{p.origine === 'manuale' && <Btn sm v="ghost" icona="cestino" title="Elimina" onClick={() => togliProva(p)} />}</td>
                </tr>
              ))}</tbody></table>
            )}
          </Card>
          <Card titolo="Diario" icona="info">
            <div className="row mb"><Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Scrivi una nota" aria-label="Nota" /><Btn onClick={scriviNota} disabled={occupato || !nota.trim()}>Aggiungi</Btn></div>
            {t.attivita.map((a) => <div key={a.id} className="small" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}><div>{a.testo}</div><div className="tiny muted">{dataOra(a.creato_il)}{a.utente_nome && ` · ${a.utente_nome}`}</div></div>)}
          </Card>
        </div>
        <div className="col gap-l">
          <Card titolo="Riepilogo" icona="trattative">
            <dl className="dati-lista">
              <dt>Valore</dt><dd><b>{euro(t.valore)}</b></dd>
              <dt>Probabilità</dt><dd>{t.probabilita}%</dd>
              {t.chiusura_prevista && <><dt>Chiusura prevista</dt><dd>{data(t.chiusura_prevista)}</dd></>}
              {t.vinta_il && <><dt>Vinta</dt><dd>{data(t.vinta_il)}</dd></>}
              {t.canale === 'indiretta' && <><dt>Origine</dt><dd>Link del venditore</dd></>}
              {t.motivo_perdita && <><dt>Persa perché</dt><dd>{t.motivo_perdita}</dd></>}
            </dl>
            {t.note && <p className="small muted" style={{ whiteSpace: 'pre-line' }}>{t.note}</p>}
            {staff && t.nyxa_azienda_id && <a href={`#/piattaforma/aziende/${t.nyxa_azienda_id}`}>Apri l'azienda su Piattaforma</a>}
          </Card>
          <Card titolo="Venditori" icona="clienti">
            <div className="row"><b className="grow">{t.consulente_nome || 'Nessuno'}</b><span className="tiny muted">titolare</span></div>
            {t.venditori.map((v) => <div key={v.id} className="row"><span className="grow">{v.nome}</span>{t.titolare && <Btn sm v="ghost" icona="chiudi" title={`Togli ${v.nome}`} onClick={() => togli(v)} />}</div>)}
            {t.titolare && <div className="row-wrap mt"><Btn sm icona="piu" onClick={() => setFinestra({ tipo: 'aggiungi' })}>Aggiungi</Btn><Btn sm onClick={() => setFinestra({ tipo: 'passa' })}>Passa a un altro</Btn></div>}
            <p className="tiny muted mt">La vedono solo questi venditori, l'ufficio e gli amministratori.</p>
          </Card>
          {altri.length > 0 && <Card titolo="Fatture" icona="euro">{altri.map((d) => <div key={d.id} className="row"><a className="grow" href={`#/documenti/${d.id}`}>{d.tipo === 'nota_credito' ? 'Nota di credito' : 'Fattura'} {d.numero ? `n. ${d.numero}` : '(bozza)'}</a><b>{euro(d.totale)}</b></div>)}</Card>}
        </div>
      </div>
      {finestra?.tipo === 'scheda' && <TrattativaForm t={finestra.persa ? { ...t, fase: 'persa' } : t} onChiudi={() => setFinestra(null)} onFatto={(eliminata) => (eliminata ? vai('/trattative') : fatto())} />}
      {finestra?.tipo === 'preventivo' && <NuovoPreventivo t={t} onChiudi={() => setFinestra(null)} onFatto={(d) => { ricarica(); setFinestra({ tipo: 'invio', d }); }} />}
      {finestra?.tipo === 'invio' && <Invio t={t} d={finestra.d} onChiudi={() => setFinestra(null)} onFatto={fatto} onErrore={ricarica} />}
      {finestra?.tipo === 'prova' && <NuovaProva t={t} onChiudi={() => setFinestra(null)} onFatto={fatto} />}
      {['aggiungi', 'passa'].includes(finestra?.tipo) && <SceltaVenditore t={t} passa={finestra.tipo === 'passa'} onChiudi={() => setFinestra(null)} onFatto={(persa) => (persa ? vai('/trattative') : fatto())} />}
    </>
  );
}

const RIGA = { descrizione: '', quantita: 1, prezzo: '', sconto_perc: 0, aliquota_perc: 22 };
function NuovoPreventivo({ t, onChiudi, onFatto }) {
  const { dati: articoli } = useDati('/articoli');
  const [v, setV] = useState({ genere: t.nyxa_attivo ? 'aziende' : 'prodotti', postazioni: '', utenti: '', anni: 1, prezzo_mese: '', sconto_perc: '', prezzo_utente: '', giorni: 30, note: '', righe: [RIGA] });
  const [prezzo, setPrezzo] = useState(null);
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const riga = (i, x) => setV({ ...v, righe: v.righe.map((r, j) => (j === i ? { ...r, ...x } : r)) });
  const nyxa = v.genere !== 'prodotti';
  const quanti = v.genere === 'partner' ? v.utenti : v.postazioni;
  // Il listino sta su Nyxa: il prezzo si chiede a lei mentre si compila.
  useEffect(() => {
    if (!nyxa || !(Number(quanti) > 0)) { setPrezzo(null); return undefined; }
    let vivo = true;
    const timer = setTimeout(() => post('/preventivi/prezzo', v).then((p) => vivo && setPrezzo(p), (e) => vivo && setPrezzo({ errore: e.message })), 350);
    return () => { vivo = false; clearTimeout(timer); };
  }, [v.genere, quanti, v.anni, v.prezzo_mese, v.sconto_perc, v.prezzo_utente]); // eslint-disable-line react-hooks/exhaustive-deps
  const totale = v.righe.reduce((s, r) => s + Number(r.quantita || 0) * Number(r.prezzo || 0) * (1 - Number(r.sconto_perc || 0) / 100), 0);
  const pronto = nyxa ? prezzo && !prezzo.errore : v.righe.some((r) => r.descrizione.trim() && Number(r.prezzo) > 0);
  const salva = async () => onFatto(await esegui(() => post(`/trattative/${t.id}/preventivi`, { ...v, righe: v.righe.filter((r) => r.descrizione.trim()).map((r) => ({ ...r, quantita: Number(r.quantita), prezzo: Number(r.prezzo), sconto_perc: Number(r.sconto_perc) || 0, aliquota_perc: Number(r.aliquota_perc) })) }), 'Preventivo creato'));
  return (
    <Modale titolo="Nuovo preventivo" larghezza="largo" onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || !pronto}>Crea il preventivo</button></>}>
      <div className="form-grid">
        <Campo label="Cosa offri" className="c12"><Scelta opzioni={[...(t.nyxa_attivo ? [['aziende', 'NYXA per un\'azienda'], ['partner', 'NYXA Partner']] : []), ['prodotti', 'Altri prodotti e servizi']]} value={v.genere} onChange={(e) => setV({ ...v, genere: e.target.value, prezzo_mese: '', sconto_perc: '', prezzo_utente: '' })} /></Campo>
        {v.genere === 'aziende' && <>
          <Campo label="Postazioni" obbl className="c4" hint="Persone da proteggere"><Input type="number" min="1" value={v.postazioni} onChange={set('postazioni')} autoFocus /></Campo>
          <Campo label="Durata" className="c4"><Scelta opzioni={[[1, '1 anno'], [2, '2 anni'], [3, '3 anni']]} value={v.anni} onChange={set('anni')} /></Campo>
          {Number(v.postazioni) > 500 ? <>
            <Campo label="Prezzo al mese €" className="c4" hint="Vuoto = listino"><Input type="number" min="0" step="0.01" value={v.prezzo_mese} onChange={set('prezzo_mese')} /></Campo>
            <Campo label="Sconto %" className="c4"><Input type="number" min="0" max="50" value={v.sconto_perc} onChange={set('sconto_perc')} /></Campo>
          </> : <p className="c12 small muted" style={{ margin: 0 }}>Fino a 500 postazioni vale il listino del sito. Il cliente può anche iscriversi da solo dal tuo link personale.</p>}
        </>}
        {v.genere === 'partner' && <>
          <Campo label="Clienti finali" obbl className="c4" hint="Quanti ne porta il partner"><Input type="number" min="1" value={v.utenti} onChange={set('utenti')} autoFocus /></Campo>
          <Campo label="Durata" className="c4"><Scelta opzioni={[[1, '1 anno'], [2, '2 anni'], [3, '3 anni']]} value={v.anni} onChange={set('anni')} /></Campo>
          <Campo label="Prezzo per cliente €" className="c4" hint="Vuoto = listino"><Input type="number" min="0" step="0.01" value={v.prezzo_utente} onChange={set('prezzo_utente')} /></Campo>
        </>}
        {nyxa && prezzo && <div className="c12">{prezzo.errore ? <Avviso tipo="ambra">{prezzo.errore}</Avviso> : (
          <Avviso tipo={prezzo.belowListPercent > 0 ? 'ambra' : 'verde'}><b>{euro(prezzo.net)} + IVA{prezzo.unit ? ` al ${prezzo.unit}` : ''}</b>{prezzo.belowListPercent > 0 && ` · ${prezzo.belowListPercent.toLocaleString('it-IT')}% sotto il listino`}{prezzo.unit && ` · ${euro(prezzo.contractValue)} per tutto l'accordo`}<div className="small">{prezzo.description}</div></Avviso>
        )}</div>}
        {!nyxa && <div className="c12">
          <table className="tabella"><thead><tr><th>Descrizione</th><th>Q.tà</th><th>Prezzo €</th><th>Sconto %</th><th>IVA %</th><th /></tr></thead><tbody>{v.righe.map((r, i) => (
            <tr key={i}>
              <td style={{ minWidth: 200 }}><Input aria-label="Descrizione" list="articoli-preventivo" value={r.descrizione} onChange={(e) => { const a = (articoli || []).find((x) => x.descrizione === e.target.value); riga(i, { descrizione: e.target.value, ...(a ? { prezzo: a.prezzo, aliquota_perc: a.aliquota_perc ?? 22 } : {}) }); }} /></td>
              <td><Input aria-label="Quantità" type="number" min="0" step="any" value={r.quantita} onChange={(e) => riga(i, { quantita: e.target.value })} style={{ width: 70 }} /></td>
              <td><Input aria-label="Prezzo" type="number" min="0" step="0.01" value={r.prezzo} onChange={(e) => riga(i, { prezzo: e.target.value })} style={{ width: 100 }} /></td>
              <td><Input aria-label="Sconto" type="number" min="0" max="100" value={r.sconto_perc} onChange={(e) => riga(i, { sconto_perc: e.target.value })} style={{ width: 70 }} /></td>
              <td><Scelta aria-label="IVA" opzioni={[[22, '22'], [10, '10'], [5, '5'], [4, '4']]} value={r.aliquota_perc} onChange={(e) => riga(i, { aliquota_perc: e.target.value })} style={{ width: 70 }} /></td>
              <td>{v.righe.length > 1 && <Btn sm v="ghost" icona="cestino" title="Togli la riga" onClick={() => setV({ ...v, righe: v.righe.filter((_, j) => j !== i) })} />}</td>
            </tr>
          ))}</tbody></table>
          <datalist id="articoli-preventivo">{(articoli || []).filter((a) => a.attivo).map((a) => <option key={a.id} value={a.descrizione} />)}</datalist>
          <div className="row mt"><Btn sm icona="piu" onClick={() => setV({ ...v, righe: [...v.righe, RIGA] })}>Riga</Btn><span className="grow" /><b>{euro(totale)} + IVA</b></div>
        </div>}
        <Campo label="Valido per giorni" className="c4"><Input type="number" min="1" max="365" value={v.giorni} onChange={set('giorni')} /></Campo>
        <Campo label="Note per il cliente" className="c12"><Area rows={2} value={v.note} onChange={set('note')} /></Campo>
      </div>
    </Modale>
  );
}

function Invio({ t, d, onChiudi, onFatto, onErrore }) {
  const [v, setV] = useState({ email: true, a: t.cliente_email || '', testo: '' });
  const [esegui, occupato] = useAzione();
  const manda = async () => {
    try { await esegui(() => post(`/documenti/${d.id}/invia-preventivo`, v), v.email ? 'Preventivo mandato' : 'Link pronto: copialo dall\'elenco'); } catch { onErrore(); return; }
    onFatto();
  };
  return (
    <Modale titolo="Manda il preventivo" onChiudi={onChiudi} onInvia={manda} piede={<><Btn onClick={onChiudi}>Non ora</Btn><button className="btn primario" disabled={occupato || (v.email && !v.a)}>{v.email ? 'Manda' : 'Crea il link'}</button></>}>
      <p style={{ marginTop: 0 }}><b>{euro(d.imponibile)} + IVA</b>{d.valido_fino && `, valido fino al ${data(d.valido_fino)}`}. {t.nyxa_attivo ? 'Il cliente riceve un link per leggerlo e accettarlo.' : 'Nyxa non è collegata: parte solo il PDF, e l\'accettazione si segna a mano.'}</p>
      <Spunta label="Mandalo per email" checked={v.email} onChange={(x) => setV({ ...v, email: x })} />
      {v.email && <>
        <Campo label="Email" obbl className="mt"><Input type="email" value={v.a} onChange={(e) => setV({ ...v, a: e.target.value })} /></Campo>
        <Campo label="Messaggio (facoltativo)" className="mt" hint="Link e PDF si aggiungono da soli"><Area rows={4} value={v.testo} onChange={(e) => setV({ ...v, testo: e.target.value })} /></Campo>
      </>}
    </Modale>
  );
}

function NuovaProva({ t, onChiudi, onFatto }) {
  const [v, setV] = useState({ tipo: 'dimostrazione', titolo: '', note: '', esito: '', quando: new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16) });
  const [file, setFile] = useState(null);
  const [esegui, occupato] = useAzione();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const salva = async () => { await esegui(() => post(`/trattative/${t.id}/prove`, { ...v, quando: new Date(v.quando).toISOString(), ...(file ? { file } : {}) }), 'Prova aggiunta'); onFatto(); };
  return (
    <Modale titolo="Aggiungi una prova" onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || !v.quando}>Aggiungi</button></>}>
      <div className="form-grid">
        <Campo label="Tipo" className="c6"><Scelta opzioni={TIPI_PROVA} value={v.tipo} onChange={set('tipo')} /></Campo>
        <Campo label="Quando" className="c6"><Input type="datetime-local" value={v.quando} onChange={set('quando')} required /></Campo>
        <Campo label="Titolo" className="c6"><Input value={v.titolo} onChange={set('titolo')} placeholder={TIPI_PROVA[v.tipo]} /></Campo>
        {['dimostrazione', 'prova'].includes(v.tipo) && <Campo label="Esito" className="c6"><Scelta opzioni={ESITI_PROVA} value={v.esito} onChange={set('esito')} /></Campo>}
        <Campo label="Note" className="c12"><Area rows={3} value={v.note} onChange={set('note')} /></Campo>
        <div className="c12"><Rilascio multiplo={false} accetta=".pdf,.png,.jpg,.jpeg,.webp,.eml,.msg,.txt,.docx,.xlsx,.p7m" onFile={async (f) => setFile((await fileInBase64(f))[0])}>{file ? <b>{file.nome}</b> : 'Allega un file (PDF, immagine, email, Word, Excel: fino a 10 MB)'}</Rilascio></div>
      </div>
    </Modale>
  );
}

function SceltaVenditore({ t, passa, onChiudi, onFatto }) {
  const { staff } = useApp();
  const { dati } = useDati('/consulenti');
  const [v, setV] = useState({ id: '', resta: !staff });
  const [esegui, occupato] = useAzione();
  const voci = (dati || []).filter((c) => c.attivo !== 0 && c.id !== t.consulente_id && (passa || !t.venditori.some((x) => x.id === c.id))).map((c) => [c.id, c.nome]);
  const salva = async () => {
    await esegui(() => (passa ? post(`/trattative/${t.id}/passa`, { consulente_id: Number(v.id), resta: v.resta }) : post(`/trattative/${t.id}/venditori`, { consulente_id: Number(v.id) })), passa ? 'Trattativa passata' : 'Venditore aggiunto');
    onFatto(passa && !v.resta && !staff);
  };
  return (
    <Modale titolo={passa ? 'Passa la trattativa' : 'Aggiungi un venditore'} onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || !v.id}>{passa ? 'Passa' : 'Aggiungi'}</button></>}>
      <Campo label="Venditore" obbl><Scelta vuota="Scegli…" opzioni={voci} value={v.id} onChange={(e) => setV({ ...v, id: e.target.value })} /></Campo>
      {passa ? <div className="mt"><Spunta label={staff ? 'Chi la segue oggi resta aggiunto' : 'Resto anch\'io nella trattativa'} checked={v.resta} onChange={(x) => setV({ ...v, resta: x })} /></div> : <p className="small muted">Vede la trattativa e ci lavora con te. Non può passarla né eliminarla.</p>}
    </Modale>
  );
}
