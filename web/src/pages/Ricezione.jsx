// Ricezione: fatture dei fornitori (XML/P7M), ricevute SdI, anagrafiche CSV. Con Sibill le prime due arrivano da sole.
import React, { useState } from 'react';
import Icona from '../icone.jsx';
import { Avviso, Badge, Btn, Campo, Caricamento, Input, Modale, Rilascio, Scelta, Tabs, Testata, Vuoto, useApp, useAzione, useDati } from '../ui.jsx';
import { fileInBase64, post, put, scarica } from '../api.js';
import { MODALITA, data, dataOra, euro, numeroDoc, TIPI_DOC } from '../formato.js';

const ESITI = { importato: ['Importato', 'verde'], aggiornato: ['Aggiornato', 'verde'], doppione: ['Già presente', 'grigio'], saltato: ['Saltato', 'grigio'], sconosciuto: ['Non riconosciuto', 'ambra'], errore: ['Errore', 'rosso'] };
const TIPI_NOTIFICA = { RC: 'Consegnata', NS: 'Scartata', MC: 'Mancata consegna', NE: 'Esito PA', DT: 'Decorrenza termini', AT: 'Attestazione' };
const TIPI_TD = { TD01: 'Fattura', TD04: 'Nota di credito', TD02: 'Acconto', TD24: 'Fattura differita', TD06: 'Parcella' };

export default function Ricezione({ query = {} }) {
  const [tab, setTab] = useState(query.tab || 'ricevute');
  const { dati: libere } = useDati('/notifiche-sdi?libere=1');
  return (
    <>
      <Testata titolo="Ricezione e SdI" sotto="Fatture dei fornitori, ricevute dello SdI, file da caricare" />
      <Carica />
      <div className="mb"><Tabs valore={tab} onChange={setTab} voci={[['ricevute', 'Fatture ricevute'], ['notifiche', 'Ricevute SdI', libere?.length || null]]} /></div>
      {tab === 'ricevute' ? <FattureRicevute /> : <Notifiche />}
    </>
  );
}

function Carica() {
  const { toast } = useApp();
  const [esiti, setEsiti] = useState(null);
  const [occupato, setOccupato] = useState(false);
  const { dati: sib, ricarica } = useDati('/sibill');
  const invia = async (files) => {
    setOccupato(true);
    try { setEsiti(await post('/ricezione/carica', { files: await fileInBase64(files) })); window.dispatchEvent(new Event('nautilus:ricevuto')); } catch (e) { toast(e.message, 'errore'); } finally { setOccupato(false); }
  };
  const leggi = async () => {
    setOccupato(true);
    try { const r = await post('/sdi/giro'); toast(r.errori.length ? r.errori[0] : r.importate ? `${r.importate} fatture nuove` : 'Nessuna fattura nuova', r.errori.length ? 'errore' : undefined); ricarica(); window.dispatchEvent(new Event('nautilus:ricevuto')); } catch (e) { toast(e.message, 'errore'); } finally { setOccupato(false); }
  };
  return (
    <div className="grid g-side mb">
      <Rilascio onFile={invia} accetta=".xml,.p7m,.csv">
        {occupato ? <span className="spinner" /> : <Icona n="carica" s={28} />}
        <b>Trascina qui i file, o clicca per sceglierli</b>
        <span className="small muted">Fatture XML o firmate .p7m dei fornitori · ricevute SdI (RC, NS, MC…) · anagrafica clienti in CSV</span>
      </Rilascio>
      <div className="card card-pad col">
        <b className="row"><Icona n="collega" s={17} />Da Sibill</b>
        {sib?.attivo && sib.scarica_passive !== false ? <div className="small muted">Le fatture dei fornitori arrivano da sole{sib.sync_automatico_minuti > 0 ? `, ogni ${sib.sync_automatico_minuti} minuti` : ' quando premi il pulsante'}.{sib.ultimo_giro && <> Ultimo controllo {dataOra(sib.ultimo_giro)}.</>}</div> : <div className="small muted">Collega <a href="#/impostazioni/sibill">Sibill</a> per ricevere le fatture dei fornitori senza caricarle a mano.</div>}
        <Btn icona="aggiorna" onClick={leggi} disabled={occupato || !sib?.attivo}>Controlla ora</Btn>
      </div>
      {esiti && (
        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <div className="card-head"><h3>Esito dell'importazione</h3><Btn sm v="ghost" icona="chiudi" onClick={() => setEsiti(null)} /></div>
          {esiti.length === 0 ? <Vuoto>Nessun file.</Vuoto> : (
            <table className="tabella"><tbody>{esiti.map((e, i) => (
              <tr key={i}><td className="mono small ellipsis" style={{ maxWidth: 320 }}>{e.file}</td><td><Badge c={(ESITI[e.esito] || [])[1] || 'grigio'}>{(ESITI[e.esito] || [e.esito])[0]}</Badge></td><td className="small">{e.messaggio}</td></tr>
            ))}</tbody></table>
          )}
        </div>
      )}
    </div>
  );
}

function FattureRicevute() {
  const [f, setF] = useState({ q: '', da_registrare: '', dal: `${new Date().getFullYear()}-01-01`, al: '' });
  const [giro, setGiro] = useState(0);
  React.useEffect(() => { const h = () => setGiro((g) => g + 1); window.addEventListener('nautilus:ricevuto', h); return () => window.removeEventListener('nautilus:ricevuto', h); }, []);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { dati, caricamento, ricarica } = useDati(`/fatture-ricevute?${qs}`, [giro]);
  const [apri, setApri] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <div className="filtri">
        <div className="cerca-campo"><Icona n="cerca" s={16} /><input className="input" placeholder="Fornitore, numero, P.IVA…" value={f.q} onChange={set('q')} /></div>
        <button className={`chip ${f.da_registrare ? 'on' : ''}`} onClick={() => setF({ ...f, da_registrare: f.da_registrare ? '' : '1' })}>Da registrare</button>
        <input className="input" type="date" value={f.dal} onChange={set('dal')} style={{ width: 160 }} />
        <span className="muted">→</span>
        <input className="input" type="date" value={f.al} onChange={set('al')} style={{ width: 160 }} />
        <div className="grow" />
        <Btn icona="scarica" onClick={() => scarica(`/report/acquisti.csv?dal=${f.dal}&al=${f.al}`)}>Registro acquisti CSV</Btn>
      </div>
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati?.length ? <Vuoto icona="ricevute" titolo="Nessuna fattura ricevuta">Trascina qui sopra gli XML scaricati dal cassetto fiscale, o collega Sibill per riceverle da sole.</Vuoto> : (
          <table className="tabella"><thead><tr><th>Fornitore</th><th>Documento</th><th>Data</th><th>Categoria</th><th className="num">Imponibile</th><th className="num">Totale</th><th className="num">Da pagare</th><th /></tr></thead><tbody>
            {dati.map((x) => (
              <tr key={x.id} className="cliccabile" onClick={() => setApri(x.id)}>
                <td><b>{x.fornitore}</b><div className="tiny muted">{x.fornitore_piva}</div></td>
                <td className="nowrap">{TIPI_TD[x.tipo_documento] || x.tipo_documento} {x.numero}</td>
                <td className="nowrap">{data(x.data)}</td>
                <td className="small">{x.categoria || <span className="faint">—</span>}</td>
                <td className="num">{euro(x.imponibile)}</td><td className="num"><b>{euro(x.totale)}</b></td>
                <td className="num">{x.residuo > 0 ? euro(x.residuo) : <span className="faint">—</span>}</td>
                <td>{x.registrata ? <Badge c="verde">Registrata</Badge> : <Badge c="viola">Nuova</Badge>}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
      {apri && <DettaglioRicevuta id={apri} onChiudi={() => setApri(null)} onCambio={ricarica} />}
    </>
  );
}

function DettaglioRicevuta({ id, onChiudi, onCambio }) {
  const { dati: x, ricarica } = useDati(`/fatture-ricevute/${id}`);
  const [cat, setCat] = useState(null);
  const [esegui] = useAzione();
  const oggi = new Date().toISOString().slice(0, 10);
  const salva = async (patch, msg) => { await esegui(() => put(`/fatture-ricevute/${id}`, patch), msg); ricarica(); onCambio(); };
  const paga = async (s, si) => { await esegui(() => put(`/scadenze/${s.id}`, { pagato_il: si ? oggi : '' }), si ? 'Pagamento registrato' : undefined); ricarica(); onCambio(); };
  return (
    <Modale titolo={x ? `${x.fornitore} — n. ${x.numero} del ${data(x.data)}` : 'Fattura ricevuta'} onChiudi={onChiudi} larghezza="xl"
      piede={x && <>
        <Btn icona="scarica" onClick={() => scarica(`/fatture-ricevute/${id}/xml`)} style={{ marginRight: 'auto' }}>XML</Btn>
        <Btn onClick={onChiudi}>Chiudi</Btn>
        <Btn v={x.registrata ? '' : 'primario'} icona="ok" onClick={() => salva({ registrata: !x.registrata }, x.registrata ? undefined : 'Segnata come registrata')}>{x.registrata ? 'Segna da registrare' : 'Segna registrata'}</Btn>
      </>}>
      {!x ? <Caricamento /> : (
        <div className="col gap-l">
          <div className="grid g3">
            <div><div className="small muted">Fornitore</div><b>{x.fornitore}</b><div className="small">{x.fornitore_piva && `P.IVA ${x.fornitore_piva}`}</div></div>
            <div><div className="small muted">Documento</div><b>{TIPI_TD[x.tipo_documento] || x.tipo_documento} n. {x.numero}</b><div className="small">{data(x.data)}{x.sdi_identificativo && ` · Id SdI ${x.sdi_identificativo}`}</div></div>
            <div><div className="small muted">Totale</div><b style={{ fontSize: 20 }}>{euro(x.totale)}</b><div className="small">imponibile {euro(x.imponibile)} · IVA {euro(x.iva)}</div></div>
          </div>
          {x.causale && <Avviso>{x.causale}</Avviso>}
          <table className="tabella"><thead><tr><th>Descrizione</th><th className="num">Q.tà</th><th className="num">Prezzo</th><th className="num">IVA</th><th className="num">Totale</th></tr></thead><tbody>
            {x.righe.map((r, i) => <tr key={i}><td>{r.descrizione}</td><td className="num">{r.quantita}</td><td className="num">{euro(r.prezzo)}</td><td className="num">{r.aliquota_perc > 0 ? `${r.aliquota_perc}%` : r.natura}</td><td className="num">{euro(r.totale)}</td></tr>)}
          </tbody></table>
          <div className="grid g2">
            <Campo label="Categoria di spesa" hint="Es. materiali, carburante, consulenze: serve per i report">
              <div className="row"><Input value={cat ?? x.categoria} onChange={(e) => setCat(e.target.value)} list="categorie" /><Btn onClick={() => salva({ categoria: cat ?? x.categoria }, 'Categoria salvata')} disabled={cat === null}>Salva</Btn></div>
              <datalist id="categorie">{['Materiali', 'Merci', 'Servizi', 'Consulenze', 'Utenze', 'Carburante', 'Affitto', 'Software', 'Pubblicità'].map((c) => <option key={c} value={c} />)}</datalist>
            </Campo>
            <div>
              <div className="small muted" style={{ marginBottom: 6 }}>Pagamenti</div>
              {x.scadenze.length === 0 ? <span className="small faint">Nessuna scadenza indicata nella fattura</span> : x.scadenze.map((s) => (
                <div key={s.id} className="row" style={{ marginBottom: 6 }}>
                  <span className="num grow">{euro(s.importo)} <span className="small muted">entro {data(s.data)} · {MODALITA[s.modalita] || s.modalita}</span></span>
                  {s.pagato_il ? <><Badge c="verde">Pagata {data(s.pagato_il)}</Badge><Btn sm v="ghost" icona="chiudi" onClick={() => paga(s, false)} /></> : <Btn sm icona="ok" onClick={() => paga(s, true)}>Pagata</Btn>}
                </div>
              ))}
            </div>
          </div>
          <div className="tiny faint">Ricevuta {dataOra(x.ricevuta_il)} · origine {x.origine} · {x.nome_file}</div>
        </div>
      )}
    </Modale>
  );
}

function Notifiche() {
  const [solo, setSolo] = useState(false);
  const { dati, caricamento, ricarica } = useDati(`/notifiche-sdi${solo ? '?libere=1' : ''}`);
  const { dati: docs } = useDati('/documenti?tipo=fattura&stato=emesso&limite=300');
  const [abbina, setAbbina] = useState(null);
  return (
    <>
      <div className="row mb"><label className="check"><input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} />Solo quelle da abbinare</label></div>
      <div className="card">
        {caricamento && !dati ? <Caricamento /> : !dati?.length ? <Vuoto icona="ricevute" titolo="Nessuna ricevuta SdI">Le ricevute (consegna, scarto, mancata consegna…) aggiornano da sole lo stato delle fatture.</Vuoto> : (
          <table className="tabella"><thead><tr><th>Ricevuta</th><th>Fattura</th><th>Messaggio</th><th>Arrivata</th></tr></thead><tbody>
            {dati.map((x) => (
              <tr key={x.id}>
                <td><Badge c={x.tipo === 'NS' ? 'rosso' : x.tipo === 'RC' ? 'verde' : x.tipo === 'MC' ? 'ambra' : 'blu'}>{TIPI_NOTIFICA[x.tipo] || x.tipo}</Badge><div className="tiny mono faint">{x.nome_file}</div></td>
                <td>{x.documento_id ? <a href={`#/documenti/${x.documento_id}`}>{TIPI_DOC[x.tipo_doc] || 'Fattura'} {numeroDoc(x)}</a> : <Btn sm icona="collega" onClick={() => setAbbina(x)}>Abbina</Btn>}</td>
                <td className="small">{x.messaggio}</td>
                <td className="small nowrap">{dataOra(x.ricevuta_il)}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
      {abbina && <Abbina n={abbina} docs={docs || []} onChiudi={() => setAbbina(null)} onFatto={() => { setAbbina(null); ricarica(); }} />}
    </>
  );
}

function Abbina({ n, docs, onChiudi, onFatto }) {
  const [doc, setDoc] = useState('');
  const [esegui, occupato] = useAzione();
  const salva = async () => { await esegui(() => put(`/notifiche-sdi/${n.id}`, { documento_id: Number(doc) }), 'Ricevuta abbinata'); onFatto(); };
  return (
    <Modale titolo="Abbina la ricevuta a una fattura" onChiudi={onChiudi} onInvia={salva} piede={<><Btn onClick={onChiudi}>Annulla</Btn><button className="btn primario" disabled={!doc || occupato}>Abbina</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>Nautilus non ha trovato da solo la fattura di <span className="mono">{n.nome_file}</span>. Sceglila: il suo stato SdI si aggiornerà.</p>
      <Campo label="Fattura"><Scelta vuota="— scegli —" opzioni={docs.map((d) => [d.id, `n. ${numeroDoc(d)} del ${data(d.data)} — ${d.cliente_nome} (${euro(d.totale)})`])} value={doc} onChange={(e) => setDoc(e.target.value)} /></Campo>
    </Modale>
  );
}
