// Editor di fatture, note di credito, preventivi e proforma.
// Bozza: tutto modificabile. Emesso: sola lettura con anteprima PDF, XML FatturaPA, invio allo SdI, email, incassi.
import React, { useEffect, useMemo, useState } from 'react';
import Icona from '../icone.jsx';
import { Avviso, Badge, BadgeDa, Btn, Campo, Caricamento, Card, Input, Area, Modale, Scelta, SceltaCliente, Vuoto, useApp, useAzione, useConferma, useDati, vai } from '../ui.jsx';
import { del, get, indirizzo, post, put, scarica } from '../api.js';
import { MODALITA, STATI_DOC, STATI_SDI, TIPI_DOC, data, dataOra, euro, oggiIso, numeroDoc } from '../formato.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const n = (x) => { const v = Number(String(x ?? '').replace(',', '.')); return Number.isFinite(v) ? v : 0; };
const rigaVuota = () => ({ chiave: Math.random(), descrizione: '', quantita: 1, um: '', prezzo: '', sconto_perc: '', aliquota_perc: 22, natura: '', riferimento_normativo: '', codice: '', articolo_id: null });

/** Stima dei totali come li calcola il server (il valore definitivo arriva al salvataggio). */
function stimaTotali(righe, { split, bolloAuto, tipo }) {
  const gruppi = {};
  let imponibile = 0;
  for (const r of righe) {
    if (!String(r.descrizione).trim()) continue;
    const tot = r2(n(r.quantita || 1) * n(r.prezzo) * (1 - n(r.sconto_perc) / 100));
    imponibile += tot;
    const k = `${n(r.aliquota_perc)}|${n(r.aliquota_perc) > 0 ? '' : r.natura || 'N2.2'}`;
    gruppi[k] = (gruppi[k] || 0) + tot;
  }
  const riepilogo = Object.entries(gruppi).map(([k, imp]) => { const [perc, natura] = k.split('|'); return { perc: Number(perc), natura, imponibile: r2(imp), iva: r2((imp * Number(perc)) / 100) }; });
  const iva = r2(riepilogo.reduce((t, x) => t + x.iva, 0));
  const esente = riepilogo.filter((x) => /^N[1-4]/.test(x.natura)).reduce((t, x) => t + x.imponibile, 0);
  const bollo = bolloAuto && ['fattura', 'nota_credito', 'proforma'].includes(tipo) && esente > 77.47 ? 2 : 0;
  const totale = r2(imponibile + iva + bollo);
  return { riepilogo, imponibile: r2(imponibile), iva, bollo, totale, da_pagare: r2(split ? totale - iva : totale) };
}

export default function EditorDocumento({ id, query = {} }) {
  const [doc, setDoc] = useState(null);
  const [errore, setErrore] = useState(null);
  const ricarica = () => get(`/documenti/${id}`).then(setDoc, setErrore);
  useEffect(() => { if (id) ricarica(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!id) return <Bozza nuovo={{ tipo: query.tipo || 'fattura', cliente_id: query.cliente ? Number(query.cliente) : null, trattativa_id: query.trattativa ? Number(query.trattativa) : null }} />;
  if (errore) return <Vuoto icona="documenti" titolo="Documento non disponibile">{errore.message}</Vuoto>;
  if (!doc) return <Caricamento />;
  return doc.stato === 'bozza' ? <Bozza doc={doc} key={doc.aggiornato_il} onRicarica={ricarica} /> : <Emesso doc={doc} onRicarica={ricarica} />;
}

function Bozza({ doc, nuovo, onRicarica }) {
  const { toast, staff } = useApp();
  const conferma = useConferma();
  const { dati: articoli } = useDati('/articoli');
  const { dati: aliquote } = useDati('/aliquote');
  const { dati: pagamenti } = useDati('/condizioni-pagamento');
  const { dati: imp } = useDati(staff ? '/impostazioni' : null);
  const [esegui, occupato] = useAzione();
  const [v, setV] = useState(() => {
    const d = doc || { ...nuovo, data: oggiIso(), causale: '', note: '', note_interne: '', condizione_pagamento_id: '', modalita_pagamento: 'MP05', split_payment: false, righe: [] };
    return { ...d, cliente_nome: doc?.cliente_nome || '', condizione_pagamento_id: d.condizione_pagamento_id ?? '', split_payment: !!d.split_payment,
      righe: d.righe.length ? d.righe.filter((r) => !/^Imposta di bollo/.test(r.descrizione)).map((r) => ({ ...r, chiave: r.id })) : [rigaVuota()] };
  });
  const [cliente, setCliente] = useState(null);
  const set = (k, x) => setV((s) => ({ ...s, [k]: x }));

  // dati del cliente scelto (per avvisi e pagamento abituale)
  useEffect(() => {
    if (!v.cliente_id) { setCliente(null); return; }
    get(`/clienti/${v.cliente_id}`).then((c) => {
      setCliente(c);
      setV((s) => ({ ...s, cliente_nome: c.nome_visualizzato, condizione_pagamento_id: s.condizione_pagamento_id || c.condizione_pagamento_id || '', split_payment: s.split_payment || !!c.split_payment }));
    }).catch(() => {});
  }, [v.cliente_id]);
  useEffect(() => {
    if (!doc && imp?.documenti?.note_predefinite_fattura && v.tipo === 'fattura' && !v.note) set('note', imp.documenti.note_predefinite_fattura);
  }, [imp]); // eslint-disable-line react-hooks/exhaustive-deps

  const { dati: sdi } = useDati(staff ? '/sdi/da-sistemare' : null);
  const fermo = async (si) => { await esegui(() => post(`/documenti/${doc.id}/fermo`, { fermo: si }), si ? 'Non partirà da sola' : 'Ripartirà al prossimo controllo'); onRicarica(); };
  const tot = useMemo(() => stimaTotali(v.righe, { split: v.split_payment, bolloAuto: imp?.documenti?.bollo_automatico !== false && imp?.documenti?.bollo_addebita_cliente !== false, tipo: v.tipo }), [v.righe, v.split_payment, v.tipo, imp]);
  const setRiga = (i, patch) => set('righe', v.righe.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const sceltaArticolo = (i, testo) => {
    const a = (articoli || []).find((x) => x.attivo && x.descrizione === testo);
    if (a) setRiga(i, { descrizione: a.descrizione, prezzo: a.prezzo, um: a.um, codice: a.codice, articolo_id: a.id, aliquota_perc: a.aliquota_perc ?? 22, natura: a.natura || '', riferimento_normativo: a.riferimento_normativo || '' });
    else setRiga(i, { descrizione: testo });
  };
  const sceltaAliquota = (i, idAl) => { const a = aliquote.find((x) => String(x.id) === idAl); if (a) setRiga(i, { aliquota_perc: a.percentuale, natura: a.natura, riferimento_normativo: a.riferimento_normativo }); };
  const idAliquota = (r) => (aliquote || []).find((a) => a.percentuale === n(r.aliquota_perc) && (n(r.aliquota_perc) > 0 || a.natura === (r.natura || 'N2.2')))?.id ?? '';

  const corpo = () => ({
    tipo: v.tipo, cliente_id: v.cliente_id, data: v.data, causale: v.causale, note: v.note, note_interne: v.note_interne,
    condizione_pagamento_id: v.condizione_pagamento_id || null, modalita_pagamento: v.modalita_pagamento, split_payment: v.split_payment,
    trattativa_id: v.trattativa_id || undefined, righe: v.righe.map(({ chiave, id: _i, documento_id: _d, ...r }) => r),
  });
  const salva = async (dopo) => {
    if (!v.cliente_id) return toast('Scegli il cliente', 'errore');
    const r = await esegui(() => (doc ? put(`/documenti/${doc.id}`, corpo()) : post('/documenti', corpo())), dopo ? undefined : 'Bozza salvata');
    if (dopo) return dopo(r);
    if (!doc) vai(`/documenti/${r.id}`); else onRicarica();
    return r;
  };
  const emetti = () => salva(async (r) => {
    const etichetta = TIPI_DOC[v.tipo].toLowerCase();
    if (!(await conferma(`Emettere ${v.tipo === 'nota_credito' ? 'la' : v.tipo === 'fattura' ? 'la' : 'il'} ${etichetta} per ${r.cliente_nome}, ${euro(r.totale)}? Riceverà il numero e non sarà più modificabile${['fattura', 'nota_credito'].includes(v.tipo) ? ' (si corregge con una nota di credito)' : ''}.${['fattura', 'nota_credito'].includes(v.tipo) && sdi?.automatico ? ' Parte subito per lo SdI.' : ''}`, { ok: 'Emetti' }))) { if (!doc) vai(`/documenti/${r.id}`); else onRicarica(); return; }
    try { const e = await post(`/documenti/${r.id}/emetti`); toast(`${TIPI_DOC[e.tipo]} n. ${e.numero_completo} emessa${e.sdi_errore ? `, ma non inviata: ${e.sdi_errore}` : e.stato_sdi === 'inviato' ? ' e inviata allo SdI' : ''}`, e.sdi_errore ? 'errore' : undefined); vai(`/documenti/${r.id}`); if (doc) onRicarica(); }
    catch (x) { toast(x.message, 'errore'); if (!doc) vai(`/documenti/${r.id}`); }
  });
  const elimina = async () => { if (await conferma('Eliminare la bozza?', { ok: 'Elimina', pericolo: true })) { await esegui(() => del(`/documenti/${doc.id}`), 'Bozza eliminata'); vai(doc.trattativa_id ? `/trattative/${doc.trattativa_id}` : '/documenti'); } };
  const pagamento = (pagamenti || []).find((p) => String(p.id) === String(v.condizione_pagamento_id));

  return (
    <>
      <div className="crumb">{v.trattativa_id ? <a href={`#/trattative/${v.trattativa_id}`}>Trattativa</a> : <a href="#/documenti">Documenti</a>} / {doc ? 'Bozza' : 'Nuovo'}</div>
      <div className="page-head">
        <div>
          <h1>{doc ? `${TIPI_DOC[v.tipo]} in bozza` : `Nuov${v.tipo === 'preventivo' ? 'o' : 'a'} ${TIPI_DOC[v.tipo].toLowerCase()}`}</h1>
          <p>Il numero viene assegnato all'emissione.</p>
        </div>
        <div className="row-wrap">
          {doc && <Btn v="ghost" icona="cestino" onClick={elimina}>Elimina</Btn>}
          <Btn icona="ok" onClick={() => salva()} disabled={occupato}>Salva bozza</Btn>
          {doc && v.tipo === 'preventivo' && v.trattativa_id ? <Btn v="primario" icona="invia" onClick={() => vai(`/trattative/${v.trattativa_id}`)}>Mandalo dalla trattativa</Btn>
            : <Btn v="primario" icona="invia" onClick={emetti} disabled={occupato}>Emetti</Btn>}
        </div>
      </div>

      {doc?.offerta && <div className="mb"><Avviso>Prezzo e righe vengono dal listino di Nyxa. Per cambiarli fai un preventivo nuovo dalla trattativa.</Avviso></div>}
      {doc?.nyxa_ref && sdi?.attivo && (doc.automatico_fermo || doc.automatico_motivo) ? (
        <div className="mb"><Avviso tipo="ambra"><div className="row-wrap"><span className="grow">{doc.automatico_fermo ? 'Questa fattura di Nyxa l\'hai fermata: non si emette da sola.' : `Non è partita da sola: ${doc.automatico_motivo}`}</span>
          <Btn sm onClick={() => fermo(!doc.automatico_fermo)} disabled={occupato}>{doc.automatico_fermo ? 'Fai ripartire' : 'Non emetterla da sola'}</Btn></div></Avviso></div>
      ) : null}

      <div className="grid g-side">
        <div className="col gap-l">
          <Card>
            <div className="form-grid">
              {!doc && <Campo label="Tipo" className="c3"><Scelta opzioni={TIPI_DOC} value={v.tipo} onChange={(e) => set('tipo', e.target.value)} /></Campo>}
              <Campo label="Cliente" obbl className={doc ? 'c9' : 'c6'}><SceltaCliente valore={v.cliente_id} nome={v.cliente_nome} onChange={(c) => setV((s) => ({ ...s, cliente_id: c.id, cliente_nome: c.nome_visualizzato }))} autoFocus={!v.cliente_id} /></Campo>
              <Campo label="Data" className="c3"><Input type="date" value={v.data} onChange={(e) => set('data', e.target.value)} /></Campo>
              {cliente?.dati_mancanti?.length > 0 && ['fattura', 'nota_credito'].includes(v.tipo) && (
                <div className="c12"><Avviso tipo="ambra">Per emettere la fattura elettronica mancano: {cliente.dati_mancanti.join(', ')}. <a href={`#/clienti/${cliente.id}`}>Completa la scheda</a></Avviso></div>
              )}
              <Campo label="Causale" className="c12"><Input value={v.causale} onChange={(e) => set('causale', e.target.value)} placeholder="Facoltativa: compare nel documento e nell'XML" /></Campo>
            </div>
          </Card>

          <Card titolo="Righe" icona="documenti" pad={false} azioni={<Btn sm icona="piu" onClick={() => set('righe', [...v.righe, rigaVuota()])}>Riga</Btn>}>
            <div style={{ overflowX: 'auto', padding: '4px 12px 10px' }}>
              <table className="righe-doc">
                <thead><tr><th style={{ minWidth: 260 }}>Descrizione</th><th style={{ width: 80 }}>Q.tà</th><th style={{ width: 64 }}>U.m.</th><th style={{ width: 110 }}>Prezzo €</th><th style={{ width: 74 }}>Sconto %</th><th style={{ width: 150 }}>IVA</th><th style={{ width: 100, textAlign: 'right' }}>Totale</th><th style={{ width: 34 }} /></tr></thead>
                <tbody>
                  {v.righe.map((r, i) => (
                    <tr key={r.chiave}>
                      <td><Input value={r.descrizione} onChange={(e) => sceltaArticolo(i, e.target.value)} list="articoli" placeholder="Descrizione o articolo dal listino" /></td>
                      <td><Input inputMode="decimal" value={r.quantita} onChange={(e) => setRiga(i, { quantita: e.target.value })} /></td>
                      <td><Input value={r.um} onChange={(e) => setRiga(i, { um: e.target.value })} /></td>
                      <td><Input inputMode="decimal" value={r.prezzo} onChange={(e) => setRiga(i, { prezzo: e.target.value })} placeholder="0,00" /></td>
                      <td><Input inputMode="decimal" value={r.sconto_perc} onChange={(e) => setRiga(i, { sconto_perc: e.target.value })} /></td>
                      <td><Scelta opzioni={(aliquote || []).filter((a) => a.attiva || a.id === idAliquota(r)).map((a) => [a.id, a.percentuale > 0 ? `${a.percentuale}%` : `${a.natura} ${a.descrizione}`])} value={idAliquota(r)} onChange={(e) => sceltaAliquota(i, e.target.value)} /></td>
                      <td className="num" style={{ paddingTop: 12 }}>{euro(n(r.quantita || 1) * n(r.prezzo) * (1 - n(r.sconto_perc) / 100))}</td>
                      <td><Btn sm v="ghost" icona="chiudi" onClick={() => set('righe', v.righe.length > 1 ? v.righe.filter((_, j) => j !== i) : [rigaVuota()])} aria-label="Togli riga" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <datalist id="articoli">{(articoli || []).filter((a) => a.attivo).map((a) => <option key={a.id} value={a.descrizione}>{euro(a.prezzo)}</option>)}</datalist>
              <button type="button" className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => set('righe', [...v.righe, rigaVuota()])}><Icona n="piu" s={14} />Aggiungi riga</button>
            </div>
          </Card>

          <Card titolo="Note" icona="nota">
            <div className="form-grid">
              <Campo label="Note nel documento" className="c6"><Area rows={3} value={v.note} onChange={(e) => set('note', e.target.value)} /></Campo>
              <Campo label="Note interne (non stampate)" className="c6"><Area rows={3} value={v.note_interne} onChange={(e) => set('note_interne', e.target.value)} /></Campo>
            </div>
          </Card>
        </div>

        <div className="col gap-l">
          <Card titolo="Totali" icona="euro">
            <div className="totali">
              {tot.riepilogo.map((x) => <React.Fragment key={`${x.perc}${x.natura}`}><span className="muted small">Imponibile {x.perc > 0 ? `${x.perc}%` : x.natura}</span><span className="num">{euro(x.imponibile)}</span></React.Fragment>)}
              <span>Imponibile</span><span className="num">{euro(tot.imponibile)}</span>
              <span>IVA</span><span className="num">{euro(tot.iva)}</span>
              {tot.bollo > 0 && <><span>Bollo virtuale</span><span className="num">{euro(tot.bollo)}</span></>}
              <span className="tot">Totale</span><span className="tot num">{euro(tot.totale)}</span>
              {v.split_payment && <><span className="small muted">Da pagare (split payment)</span><span className="num">{euro(tot.da_pagare)}</span></>}
            </div>
          </Card>
          <Card titolo="Pagamento" icona="scadenze">
            <div className="col">
              <Campo label="Condizioni"><Scelta vuota="— pagamento immediato —" opzioni={(pagamenti || []).filter((p) => p.attiva).map((p) => [p.id, p.nome])} value={v.condizione_pagamento_id} onChange={(e) => { const p = pagamenti.find((x) => String(x.id) === e.target.value); setV((s) => ({ ...s, condizione_pagamento_id: e.target.value, modalita_pagamento: p?.modalita || s.modalita_pagamento })); }} /></Campo>
              <Campo label="Modalità"><Scelta opzioni={MODALITA} value={v.modalita_pagamento} onChange={(e) => set('modalita_pagamento', e.target.value)} /></Campo>
              {pagamento?.rate?.length > 1 && <div className="small muted">{pagamento.rate.length} rate</div>}
              {(cliente?.tipo === 'pa' || v.split_payment) && <label className="check"><input type="checkbox" checked={v.split_payment} onChange={(e) => set('split_payment', e.target.checked)} />Split payment</label>}
            </div>
          </Card>
          {['fattura', 'nota_credito'].includes(v.tipo) && <div className="small muted" style={{ padding: '0 4px' }}><Icona n="info" s={14} /> {sdi?.automatico ? 'Appena emessa parte per lo SdI.' : sdi?.attivo ? 'Dopo l\'emissione la invii allo SdI dalla sua pagina.' : 'Per inviarla allo SdI collega Sibill nelle Impostazioni.'}</div>}
        </div>
      </div>
    </>
  );
}

function Emesso({ doc: d, onRicarica }) {
  const { toast, staff } = useApp();
  const conferma = useConferma();
  const [esegui, occupato] = useAzione();
  const [mail, setMail] = useState(false);
  const [sdi, setSdi] = useState(false);
  const { dati: sdiConf } = useDati(staff ? '/sdi/da-sistemare' : null);
  const elettronico = ['fattura', 'nota_credito'].includes(d.tipo);
  const oggi = oggiIso();

  const converti = async (verso) => {
    const testo = verso === 'nota_credito' ? 'Creare una nota di credito che storna questa fattura? Potrai modificarla prima di emetterla (anche per uno storno parziale).' : 'Creare la fattura da questo documento?';
    if (!(await conferma(testo, { ok: 'Crea' }))) return;
    const r = await esegui(() => post(`/documenti/${d.id}/converti`, { verso }), 'Bozza creata');
    vai(`/documenti/${r.id}`);
  };
  const duplica = async () => { const r = await esegui(() => post(`/documenti/${d.id}/duplica`), 'Copia creata in bozza'); vai(`/documenti/${r.id}`); };
  const inviaSdi = async () => {
    const nota = d.stato_sdi === 'scartato' ? 'Parte di nuovo con lo stesso numero e la stessa data, con i dati aggiornati del cliente.' : 'Dopo l\'invio si corregge solo con una nota di credito.';
    const vecchia = !d.emesso_il ? ' Prima controlla di non averla già mandata con un altro programma.' : '';
    if (!(await conferma(`Inviare allo SdI ${d.tipo === 'fattura' ? 'la fattura' : 'la nota di credito'} n. ${d.numero_completo}? ${nota}${vecchia}`, { ok: 'Invia allo SdI' }))) return;
    try { await esegui(() => post(`/documenti/${d.id}/invia-sdi`), 'Inviata allo SdI'); } catch { /* l'errore resta scritto sulla fattura */ }
    onRicarica();
  };
  const inviabile = elettronico && ['da_inviare', 'scartato', 'rifiutato'].includes(d.stato_sdi);
  const statoPrev = async (stato) => { await esegui(() => put(`/documenti/${d.id}`, { stato }), 'Stato aggiornato'); onRicarica(); };
  const incasso = async (s, pagato) => { await esegui(() => put(`/scadenze/${s.id}`, { pagato_il: pagato ? oggi : '' }), pagato ? 'Incasso registrato' : undefined); onRicarica(); };

  return (
    <>
      <div className="crumb">{d.trattativa_id ? <a href={`#/trattative/${d.trattativa_id}`}>Trattativa</a> : <a href="#/documenti">Documenti</a>} / {TIPI_DOC[d.tipo]} {d.numero_completo}</div>
      <div className="page-head">
        <div>
          <h1>{TIPI_DOC[d.tipo]} n. {d.numero_completo} <span className="muted" style={{ fontWeight: 400 }}>del {data(d.data)}</span></h1>
          <div className="row-wrap" style={{ marginTop: 6 }}>
            <BadgeDa mappa={STATI_DOC} v={d.stato} />
            {elettronico && <BadgeDa mappa={STATI_SDI} v={d.stato_sdi} />}
            {d.cliente_id ? <a href={`#/clienti/${d.cliente_id}`}>{d.cliente_nome}</a> : <span>{d.cliente_nome}</span>}
            {d.nyxa_ref && <Badge c="acqua" nodot>Dalla piattaforma online</Badge>}
          </div>
        </div>
        <div className="row-wrap">
          <Btn icona="stampa" onClick={() => scarica(`/documenti/${d.id}/pdf?scarica=1`)}>PDF</Btn>
          {staff && <Btn icona="posta" onClick={() => setMail(true)}>Email</Btn>}
          {inviabile && <Btn icona="invia" v="primario" onClick={inviaSdi} disabled={occupato || !sdiConf?.attivo} title={sdiConf?.attivo ? '' : 'Collega Sibill nelle Impostazioni'}>{d.stato_sdi === 'da_inviare' ? 'Invia allo SdI' : 'Correggi e rimanda'}</Btn>}
          {staff && !d.offerta && ['preventivo', 'proforma'].includes(d.tipo) && <Btn v="primario" icona="documenti" onClick={() => converti('fattura')}>Fattura</Btn>}
          {d.tipo === 'fattura' && <Btn icona="indietro" onClick={() => converti('nota_credito')}>Nota di credito</Btn>}
          {staff && !d.offerta && <Btn icona="copia" onClick={duplica} title="Duplica" />}
        </div>
      </div>

      <div className="grid g-side">
        <div className="card" style={{ overflow: 'hidden' }}>
          <iframe className="anteprima" style={{ border: 0, borderRadius: 0 }} title="Anteprima del documento" src={`${indirizzo(`/documenti/${d.id}/pdf`)}#toolbar=0&navpanes=0`} />
        </div>
        <div className="col gap-l">
          <Card titolo="Totali" icona="euro">
            <div className="totali">
              <span>Imponibile</span><span className="num">{euro(d.imponibile)}</span>
              <span>IVA</span><span className="num">{euro(d.iva)}</span>
              {d.bollo > 0 && <><span>Bollo virtuale</span><span className="num">{euro(d.bollo)}</span></>}
              <span className="tot">Totale</span><span className="tot num">{euro(d.totale)}</span>
              {d.split_payment ? <><span className="small muted">Da pagare (split payment)</span><span className="num">{euro(d.da_pagare)}</span></> : null}
            </div>
          </Card>

          {d.tipo === 'preventivo' && !d.offerta && (
            <Card titolo="Esito del preventivo" icona="trattative">
              <div className="btn-group">{[['emesso', 'In attesa'], ['accettato', 'Accettato'], ['rifiutato', 'Rifiutato']].map(([k, t]) => <button key={k} className={`btn sm ${d.stato === k ? 'on' : ''}`} onClick={() => statoPrev(k)}>{t}</button>)}</div>
            </Card>
          )}

          {elettronico && (
            <Card titolo="Fattura elettronica" icona="ricevute" azioni={<Btn sm v="ghost" onClick={() => setSdi(true)}>Cambia stato</Btn>}>
              <dl className="dati-lista">
                <dt>Stato SdI</dt><dd><BadgeDa mappa={STATI_SDI} v={d.stato_sdi} /></dd>
                {d.sdi_inviato_il && <><dt>Inviata</dt><dd>{dataOra(d.sdi_inviato_il)}</dd></>}
                {d.esportato_il && <><dt>Altro programma</dt><dd>passata {dataOra(d.esportato_il)}</dd></>}
                {d.sdi_identificativo && <><dt>Id SdI</dt><dd className="mono">{d.sdi_identificativo}</dd></>}
                {d.sdi_nome_file && <><dt>File</dt><dd className="mono small">{d.sdi_nome_file}</dd></>}
              </dl>
              {d.notifiche.length > 0 && <ul className="lista mt">{d.notifiche.map((x) => <li key={x.id}><Badge c={['NS', 'NE'].includes(x.tipo) && /EC02|scart/i.test(x.messaggio) ? 'rosso' : 'grigio'} nodot>{x.tipo}</Badge><div className="grow small">{x.messaggio || x.nome_file}<div className="tiny faint">{dataOra(x.ricevuta_il)}</div></div></li>)}</ul>}
              {d.sdi_errore && <div className="mt"><Avviso tipo="rosso">Invio non riuscito: {d.sdi_errore}</Avviso></div>}
              {d.sdi_messaggio && <div className="small muted mt">{d.sdi_messaggio}</div>}
              {d.stato_sdi === 'scartato' && <div className="mt"><Avviso tipo="rosso">Per lo SdI questa fattura non è mai stata emessa.{!d.sdi_messaggio && ' Il motivo dello scarto si legge su Sibill.'} Correggi la <a href={`#/clienti/${d.cliente_id}`}>scheda del cliente</a> e rimandala entro 5 giorni: numero e data restano gli stessi.</Avviso></div>}
              {d.stato_sdi === 'mancata_consegna' && <div className="mt"><Avviso tipo="ambra">La fattura è valida ma il cliente non l'ha ricevuta: avvisalo che la trova nel suo cassetto fiscale.</Avviso></div>}
              {d.stato_sdi === 'da_inviare' && !sdiConf?.attivo && sdiConf && <div className="mt"><Avviso>Per inviarla collega <a href="#/impostazioni/sibill">Sibill</a>.</Avviso></div>}
              <div className="row mt"><Btn sm icona="scarica" onClick={() => scarica(`/documenti/${d.id}/xml`)}>XML FatturaPA</Btn></div>
            </Card>
          )}

          {d.scadenze.length > 0 && (
            <Card titolo="Incassi" icona="scadenze" pad={false}>
              <ul className="lista">{d.scadenze.map((s) => (
                <li key={s.id}>
                  <div className="grow"><b className="num">{euro(s.importo)}</b><div className="tiny muted">{MODALITA[s.modalita] || s.modalita} · scade {data(s.data)}</div></div>
                  {s.pagato_il ? <><Badge c="verde">Incassata {data(s.pagato_il)}</Badge><Btn sm v="ghost" icona="chiudi" onClick={() => incasso(s, false)} aria-label="Annulla incasso" /></>
                    : <><Badge c={s.data < oggi ? 'rosso' : 'blu'}>{s.data < oggi ? 'Scaduta' : 'Aperta'}</Badge><Btn sm icona="ok" onClick={() => incasso(s, true)}>Incassata</Btn></>}
                </li>
              ))}</ul>
            </Card>
          )}

          {d.note_interne && <Card titolo="Note interne" icona="nota"><div className="small" style={{ whiteSpace: 'pre-wrap' }}>{d.note_interne}</div></Card>}
          {d.email_errore && !d.email_inviata_il && <div className="small muted">Non mandata al cliente: {d.email_errore}</div>}
          {d.email_inviata_il && <div className="small muted">Inviata per email {dataOra(d.email_inviata_il)}</div>}
        </div>
      </div>

      {mail && <InviaEmail d={d} onChiudi={() => setMail(false)} onFatto={() => { setMail(false); onRicarica(); }} />}
      {sdi && <StatoSdi d={d} onChiudi={() => setSdi(false)} onFatto={() => { setSdi(false); onRicarica(); }} />}
    </>
  );
}

function InviaEmail({ d, onChiudi, onFatto }) {
  const [v, setV] = useState({ a: d.cliente?.email || '', oggetto: '', testo: '' });
  const [esegui, occupato] = useAzione();
  const invia = async () => { await esegui(() => post(`/documenti/${d.id}/email`, v), 'Email inviata'); onFatto(); };
  return (
    <Modale titolo="Invia per email" onChiudi={onChiudi} onInvia={invia} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato || !v.a}><Icona n="invia" s={16} />Invia</button></>}>
      <div className="col">
        <Campo label="A" obbl><Input type="email" value={v.a} onChange={(e) => setV({ ...v, a: e.target.value })} required /></Campo>
        <Campo label="Oggetto" hint="Vuoto = «Fattura n. … del …»"><Input value={v.oggetto} onChange={(e) => setV({ ...v, oggetto: e.target.value })} /></Campo>
        <Campo label="Messaggio" hint="Vuoto = testo standard. Il PDF è allegato."><Area rows={5} value={v.testo} onChange={(e) => setV({ ...v, testo: e.target.value })} /></Campo>
        {['fattura', 'nota_credito'].includes(d.tipo) && <Avviso>È una copia di cortesia: la fattura vera arriva al cliente tramite lo SdI.</Avviso>}
      </div>
    </Modale>
  );
}

function StatoSdi({ d, onChiudi, onFatto }) {
  const [stato, setStato] = useState(d.stato_sdi);
  const [ident, setIdent] = useState(d.sdi_identificativo || '');
  const [esegui, occupato] = useAzione();
  const salva = async () => { await esegui(() => post(`/documenti/${d.id}/stato-sdi`, { stato, identificativo: ident }), 'Stato SdI aggiornato'); onFatto(); };
  return (
    <Modale titolo="Stato della fattura elettronica" onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={occupato}>Salva</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>Lo stato si aggiorna da solo. Cambialo a mano solo se la fattura è stata gestita fuori da Nautilus. Con «Da inviare» si può mandare di nuovo: prima controlla che allo SdI non ci sia già.</p>
      <div className="col">
        <Campo label="Stato"><Scelta opzioni={Object.fromEntries(Object.entries(STATI_SDI).filter(([k]) => k !== 'non_applicabile'))} value={stato} onChange={(e) => setStato(e.target.value)} /></Campo>
        <Campo label="Identificativo SdI (facoltativo)"><Input value={ident} onChange={(e) => setIdent(e.target.value)} /></Campo>
      </div>
    </Modale>
  );
}
