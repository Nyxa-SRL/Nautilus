// Riepilogo di tutte le società (server/lib/aziende.js, gruppo).
import React, { useState } from 'react';
import { Badge, Btn, Caricamento, Card, Scelta, Testata, useApp, useDati, vai } from '../ui.jsx';
import { euro, euroTondo } from '../formato.js';

export default function Gruppo() {
  const { cambiaAzienda, aziendaId } = useApp();
  const ora = new Date().getFullYear();
  const [anno, setAnno] = useState(ora);
  const { dati: g, caricamento } = useDati(`/gruppo?anno=${anno}`);
  if (!g) return caricamento ? <Caricamento /> : null;
  const t = g.totale;
  return (
    <>
      <Testata titolo="Gruppo" sotto="Tutte le società insieme">
        <Scelta aria-label="Anno" opzioni={[0, 1, 2, 3].map((n) => [ora - n, String(ora - n)])} value={anno} onChange={(e) => setAnno(e.target.value)} />
        <Btn icona="impostazioni" onClick={() => vai('/impostazioni/societa')}>Società</Btn>
      </Testata>
      <div className="grid g4 mb">
        <div className="card kpi"><div className="etich">Fatturato {g.anno}</div><div className="val">{euroTondo(t.fatturato_anno)}</div><div className="sotto">imponibile{t.interno > 0 && `, tolti ${euroTondo(t.interno)} tra società`}</div></div>
        <div className="card kpi"><div className="etich">Costi {g.anno}</div><div className="val">{euroTondo(t.costi)}</div><div className="sotto">fatture ricevute, imponibile</div></div>
        <div className={`card kpi ${t.scaduto > 0 ? 'pericolo' : ''}`}><div className="etich">Da incassare</div><div className="val">{euroTondo(t.da_incassare)}</div><div className="sotto">{t.scaduto > 0 ? `${euro(t.scaduto)} già scaduti` : 'niente di scaduto'}</div></div>
        <div className="card kpi"><div className="etich">Da pagare</div><div className="val">{euroTondo(t.da_pagare)}</div><div className="sotto">scadenze aperte</div></div>
      </div>
      <Card pad={false}>
        <table className="tabella"><thead><tr><th>Società</th><th className="num">Fatturato</th><th className="num">Incassi senza fattura</th><th className="num">Costi</th><th className="num">Da incassare</th><th className="num">Da pagare</th><th className="num">Trattative</th><th className="num">Saldo</th><th /></tr></thead>
          <tbody>{g.societa.map((s) => (
            <tr key={s.id}>
              <td><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 9, background: s.colore, marginRight: 8 }} /><b>{s.nome}</b>{s.da_sistemare > 0 && <> <Badge c="ambra">{s.da_sistemare} da sistemare</Badge></>}</td>
              <td className="num"><b>{euro(s.fatturato_anno)}</b></td><td className="num">{euro(s.incassi_online)}</td><td className="num">{euro(s.costi)}</td>
              <td className="num">{euro(s.da_incassare)}{s.scaduto > 0 && <div className="tiny" style={{ color: 'var(--red)' }}>{euro(s.scaduto)} scaduti</div>}</td>
              <td className="num">{euro(s.da_pagare)}</td><td className="num">{s.trattative}<div className="tiny muted">{euro(s.trattative_valore)}</div></td><td className="num">{s.saldo == null ? '—' : euro(s.saldo)}</td>
              <td className="right">{s.id !== aziendaId && <Btn sm onClick={() => cambiaAzienda(s.id)}>Apri</Btn>}</td>
            </tr>
          ))}</tbody></table>
      </Card>
      <p className="small muted mt">Nei totali le fatture tra le tue società non si contano due volte. «Incassi senza fattura» sono i pagamenti online, IVA inclusa.</p>
    </>
  );
}
