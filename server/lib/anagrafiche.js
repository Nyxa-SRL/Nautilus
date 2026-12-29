// Tabelle di supporto: consulenti e posizioni, articoli, aliquote, condizioni di pagamento, trattative, referenti.
const db = require('../db');

const errore = (status, msg) => Object.assign(new Error(msg), { status });
const obbligatorio = (v, msg) => { if (!String(v ?? '').trim()) throw errore(400, msg); };

const TABELLE = {
  posizioni: { campi: ['nome', 'provvigione_perc', 'provvigione_resp_perc'], check: (d) => obbligatorio(d.nome, 'Dai un nome alla posizione') },
  consulenti: {
    campi: ['nome', 'posizione_id', 'responsabile_id', 'telefono', 'email', 'codice_fiscale', 'residenza', 'provvigione_perc', 'colore', 'attivo', 'note'],
    check: (d, id) => {
      obbligatorio(d.nome, 'Il nome del consulente è obbligatorio');
      if (id && d.responsabile_id && Number(d.responsabile_id) === Number(id)) throw errore(400, 'Un consulente non può essere responsabile di sé stesso');
      // niente cicli nella gerarchia
      if (id && d.responsabile_id) {
        let cur = Number(d.responsabile_id); const visti = new Set();
        while (cur) { if (cur === Number(id)) throw errore(400, 'Questa scelta crea un giro nella gerarchia'); if (visti.has(cur)) break; visti.add(cur); cur = db.get('SELECT responsabile_id FROM consulenti WHERE id = ?', cur)?.responsabile_id; }
      }
    },
  },
  articoli: { campi: ['codice', 'descrizione', 'um', 'prezzo', 'aliquota_id', 'attivo', 'note'], check: (d) => obbligatorio(d.descrizione, 'La descrizione è obbligatoria') },
  aliquote: {
    campi: ['codice', 'descrizione', 'percentuale', 'natura', 'riferimento_normativo', 'attiva'],
    check: (d) => { obbligatorio(d.codice, 'Codice obbligatorio'); if (Number(d.percentuale) === 0 && !/^N\d/.test(d.natura || '')) throw errore(400, 'Un\'aliquota a 0% richiede la natura (N1…N7)'); },
  },
  condizioni_pagamento: {
    campi: ['nome', 'modalita', 'rate', 'attiva'],
    check: (d) => {
      obbligatorio(d.nome, 'Dai un nome alla condizione');
      const rate = typeof d.rate === 'string' ? JSON.parse(d.rate) : d.rate;
      if (!Array.isArray(rate) || !rate.length) throw errore(400, 'Serve almeno una rata');
      const tot = rate.reduce((s, r) => s + Number(r.perc || 0), 0);
      if (Math.abs(tot - 100) > 0.01) throw errore(400, 'Le percentuali delle rate devono fare 100');
    },
    prima: (d) => ({ ...d, rate: d.rate && typeof d.rate !== 'string' ? JSON.stringify(d.rate) : d.rate }),
  },
  trattative: {
    campi: ['cliente_id', 'titolo', 'valore', 'fase', 'probabilita', 'consulente_id', 'chiusura_prevista', 'motivo_perdita', 'note'],
    check: (d) => { obbligatorio(d.titolo, 'Dai un titolo alla trattativa'); obbligatorio(d.cliente_id, 'Scegli il cliente'); },
  },
  referenti: { campi: ['cliente_id', 'nome', 'ruolo', 'email', 'telefono'], check: (d) => obbligatorio(d.nome, 'Il nome del referente è obbligatorio') },
};

const PROBABILITA = { nuova: 10, contattato: 25, proposta: 50, negoziazione: 75, vinta: 100, persa: 0 };

function pulisci(tabella, input) {
  const t = TABELLE[tabella];
  let d = Object.fromEntries(t.campi.filter((k) => input[k] !== undefined).map((k) => [k, input[k] === '' && /_id$/.test(k) ? null : input[k]]));
  if (tabella === 'trattative' && d.fase !== undefined && !(d.fase in PROBABILITA)) throw errore(400, 'Fase non valida');
  if (t.prima) d = t.prima(d);
  return d;
}

function crea(tabella, input) {
  const t = TABELLE[tabella];
  const d = pulisci(tabella, input);
  if (tabella === 'trattative' && d.fase && input.probabilita === undefined) d.probabilita = PROBABILITA[d.fase];
  t.check(d, null);
  const id = db.insert(tabella, d);
  return db.get(`SELECT * FROM ${tabella} WHERE id = ?`, id);
}

function modifica(tabella, id, input) {
  const t = TABELLE[tabella];
  const att = db.get(`SELECT * FROM ${tabella} WHERE id = ?`, id);
  if (!att) throw errore(404, 'Elemento non trovato');
  const d = pulisci(tabella, input);
  if (tabella === 'trattative') {
    if (d.fase && d.fase !== att.fase && input.probabilita === undefined) d.probabilita = PROBABILITA[d.fase];
    d.aggiornato_il = new Date().toISOString();
    if (d.fase && d.fase !== att.fase) db.insert('attivita', { cliente_id: att.cliente_id, trattativa_id: att.id, tipo: 'sistema', testo: `Trattativa «${att.titolo}»: ${att.fase} → ${d.fase}` });
  }
  t.check({ ...att, ...d }, id);
  db.update(tabella, id, d);
  return db.get(`SELECT * FROM ${tabella} WHERE id = ?`, id);
}

function elimina(tabella, id) {
  if (tabella === 'consulenti' && db.get('SELECT 1 FROM appuntamento_consulenti WHERE consulente_id = ? LIMIT 1', id)) {
    throw errore(409, 'Il consulente ha appuntamenti: disattivalo invece di eliminarlo');
  }
  if (tabella === 'aliquote' && db.get('SELECT 1 FROM articoli WHERE aliquota_id = ? LIMIT 1', id)) throw errore(409, 'Aliquota usata da qualche articolo: disattivala');
  const r = db.run(`DELETE FROM ${tabella} WHERE id = ?`, id);
  if (!r.changes) throw errore(404, 'Elemento non trovato');
}

function consulenti() {
  return db.all(`SELECT c.*, p.nome AS posizione_nome, r.nome AS responsabile_nome,
    (SELECT COUNT(*) FROM appuntamento_consulenti ac WHERE ac.consulente_id = c.id) AS appuntamenti,
    (SELECT COUNT(*) FROM appuntamento_consulenti ac JOIN appuntamenti a ON a.id = ac.appuntamento_id WHERE ac.consulente_id = c.id AND a.venduto = 1) AS vendite,
    (SELECT COALESCE(SUM(importo),0) FROM provvigioni pv WHERE pv.consulente_id = c.id AND pv.liquidata_il IS NULL) AS provvigioni_da_liquidare
    FROM consulenti c LEFT JOIN posizioni p ON p.id = c.posizione_id LEFT JOIN consulenti r ON r.id = c.responsabile_id ORDER BY c.attivo DESC, c.nome COLLATE NOCASE`);
}

module.exports = { crea, modifica, elimina, consulenti, TABELLE, PROBABILITA };
