// Modulo del cliente (nuovo o modifica), con controllo dei doppioni mentre si scrive.
import React, { useEffect, useState } from 'react';
import { Avviso, Btn, Campo, Input, Area, Modale, Scelta, Spunta, useApp, useDati, useModulo } from '../ui.jsx';
import { post, put } from '../api.js';
import { STATI_CLIENTE, TIPI_CLIENTE } from '../formato.js';

const VUOTO = { tipo: 'privato', stato: 'lead', nazione: 'IT', ragione_sociale: '', nome: '', cognome: '', partita_iva: '', codice_fiscale: '', codice_destinatario: '', pec: '', indirizzo: '', cap: '', comune: '', provincia: '', telefono: '', cellulare: '', email: '', fonte: '', consulente_id: '', tag: '', note: '', condizione_pagamento_id: '', split_payment: false, privacy_consenso: false, marketing_consenso: false };

export default function ClienteForm({ cliente, onChiudi, onSalvato }) {
  const { toast, utente, ha } = useApp();
  const f = useModulo({ ...VUOTO, ...(cliente || {}), consulente_id: cliente?.consulente_id ?? '', condizione_pagamento_id: cliente?.condizione_pagamento_id ?? '' });
  const { v, set, campo } = f;
  const [doppioni, setDoppioni] = useState([]);
  const [occupato, setOccupato] = useState(false);
  const { dati: consulenti } = useDati('/consulenti');
  const { dati: pagamenti } = useDati('/condizioni-pagamento');

  // controllo doppioni (solo per i nuovi)
  useEffect(() => {
    if (cliente) return undefined;
    const t = setTimeout(() => {
      if (!(v.partita_iva || v.codice_fiscale || v.email || v.cellulare || v.telefono || (v.ragione_sociale || `${v.cognome} ${v.nome}`).trim().length > 3)) return setDoppioni([]);
      post('/clienti/doppioni', v).then(setDoppioni).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [v.partita_iva, v.codice_fiscale, v.email, v.cellulare, v.telefono, v.ragione_sociale, v.nome, v.cognome]); // eslint-disable-line react-hooks/exhaustive-deps

  const salva = async (ignora = false) => {
    setOccupato(true);
    try {
      const corpo = { ...v, ignora_doppioni: ignora || undefined };
      const r = cliente ? await put(`/clienti/${cliente.id}`, corpo) : await post('/clienti', corpo);
      toast(cliente ? 'Cliente aggiornato' : 'Cliente creato');
      if (r.avvisi && Object.keys(r.avvisi).length) toast(Object.values(r.avvisi)[0], 'errore');
      onSalvato(r.cliente);
    } catch (e) {
      if (e.campi) f.setErrori(e.campi);
      if (e.status === 409 && e.doppioni) setDoppioni(e.doppioni.map((d) => ({ ...d, bloccante: true })));
      else toast(e.message, 'errore');
    } finally { setOccupato(false); }
  };
  const privato = v.tipo === 'privato';

  return (
    <Modale titolo={cliente ? `Modifica ${cliente.nome_visualizzato || ''}` : 'Nuovo cliente'} onChiudi={onChiudi} larghezza="largo" onInvia={() => salva(false)}
      piede={<>
        <Btn onClick={onChiudi}>Annulla</Btn>
        {doppioni.some((d) => d.bloccante) && <Btn onClick={() => salva(true)} disabled={occupato}>Crea comunque</Btn>}
        <button className="btn primario" type="submit" disabled={occupato}>{cliente ? 'Salva' : 'Crea cliente'}</button>
      </>}>
      <div className="form-grid">
        {doppioni.length > 0 && (
          <div className="c12"><Avviso tipo="ambra">
            <b>Forse esiste già:</b> {doppioni.slice(0, 4).map((d, i) => <span key={d.id}>{i > 0 && ', '}<a href={`#/clienti/${d.id}`} onClick={onChiudi}>{d.nome_visualizzato}</a> <span className="faint">({d.codice}{d.comune ? `, ${d.comune}` : ''})</span></span>)}
          </Avviso></div>
        )}
        <Campo label="Tipo" className="c4"><Scelta opzioni={TIPI_CLIENTE} value={v.tipo} onChange={(e) => set('tipo', e.target.value)} /></Campo>
        <Campo label="Stato" className="c4"><Scelta opzioni={STATI_CLIENTE} value={v.stato} onChange={(e) => set('stato', e.target.value)} /></Campo>
        {ha('diretta') ? <Campo label="Consulente" className="c4">
          <Scelta vuota="— nessuno —" opzioni={(consulenti || []).filter((c) => c.attivo).map((c) => [c.id, c.nome])} value={v.consulente_id} onChange={(e) => set('consulente_id', e.target.value)} disabled={utente.ruolo === 'consulente'} />
        </Campo> : <Campo label="Da dove arriva" className="c4"><Input {...campo('fonte')} placeholder="Sito, Nyxa, passaparola…" list="fonti" /></Campo>}

        {privato ? (
          <>
            <Campo label="Nome" className="c6" err={f.errori.nome}><Input {...campo('nome')} autoFocus /></Campo>
            <Campo label="Cognome" className="c6"><Input {...campo('cognome')} /></Campo>
          </>
        ) : (
          <Campo label={v.tipo === 'pa' ? 'Ente' : 'Ragione sociale'} obbl className="c12" err={f.errori.ragione_sociale}><Input {...campo('ragione_sociale')} autoFocus /></Campo>
        )}

        <div className="sezione-form">Contatti</div>
        <Campo label="Cellulare" className="c4"><Input {...campo('cellulare')} inputMode="tel" /></Campo>
        <Campo label="Telefono" className="c4"><Input {...campo('telefono')} inputMode="tel" /></Campo>
        <Campo label="Email" className="c4" err={f.errori.email}><Input {...campo('email')} type="email" /></Campo>
        <Campo label="Indirizzo" className="c6"><Input {...campo('indirizzo')} placeholder="Via e numero civico" /></Campo>
        <Campo label="CAP" className="c2" err={f.errori.cap}><Input {...campo('cap')} inputMode="numeric" maxLength={5} /></Campo>
        <Campo label="Comune" className="c3"><Input {...campo('comune')} /></Campo>
        <Campo label="Prov." className="c1" err={f.errori.provincia}><Input {...campo('provincia')} maxLength={2} style={{ textTransform: 'uppercase' }} /></Campo>

        <div className="sezione-form">Dati per la fattura elettronica</div>
        {!privato && <Campo label="Partita IVA" className="c4" err={f.errori.partita_iva}><Input {...campo('partita_iva')} inputMode="numeric" /></Campo>}
        <Campo label="Codice fiscale" className="c4" err={f.errori.codice_fiscale}><Input {...campo('codice_fiscale')} style={{ textTransform: 'uppercase' }} /></Campo>
        <Campo label={v.tipo === 'pa' ? 'Codice univoco ufficio' : 'Codice destinatario SdI'} className={privato ? 'c4' : 'c4'} err={f.errori.codice_destinatario} hint={v.tipo === 'pa' ? '6 caratteri' : '7 caratteri; vuoto = 0000000'}><Input {...campo('codice_destinatario')} maxLength={7} style={{ textTransform: 'uppercase' }} /></Campo>
        <Campo label="PEC" className={privato ? 'c4' : 'c6'} err={f.errori.pec}><Input {...campo('pec')} type="email" /></Campo>
        <Campo label="Pagamento abituale" className={privato ? 'c8' : 'c6'}><Scelta vuota="— da scegliere nel documento —" opzioni={(pagamenti || []).filter((p) => p.attiva).map((p) => [p.id, p.nome])} value={v.condizione_pagamento_id} onChange={(e) => set('condizione_pagamento_id', e.target.value)} /></Campo>
        {v.tipo === 'pa' && <div className="c12"><Spunta label="Split payment (l'IVA la versa l'ente)" checked={v.split_payment} onChange={(x) => set('split_payment', x)} /></div>}

        <div className="sezione-form">Altro</div>
        <Campo label="Etichette" className={ha('diretta') ? 'c6' : 'c12'} hint="Separate da virgola: fiera, vip, condominio…"><Input {...campo('tag')} /></Campo>
        {ha('diretta') && <Campo label="Da dove arriva" className="c6"><Input {...campo('fonte')} placeholder="Passaparola, fiera, sito…" list="fonti" /></Campo>}
        <datalist id="fonti">{['Passaparola', 'Fiera', 'Sito web', 'Telefonata', 'Nominativo raccolto', 'Social', 'Nyxa'].map((x) => <option key={x} value={x} />)}</datalist>
        <Campo label="Note" className="c12"><Area {...campo('note')} rows={3} /></Campo>
        <div className="c12 row-wrap" style={{ gap: 20 }}>
          <Spunta label="Consenso privacy raccolto" checked={v.privacy_consenso} onChange={(x) => set('privacy_consenso', x)} />
          <Spunta label="Consenso a comunicazioni commerciali" checked={v.marketing_consenso} onChange={(x) => set('marketing_consenso', x)} />
        </div>
      </div>
    </Modale>
  );
}
