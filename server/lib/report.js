// Cruscotto e report: vendite per consulente/tipologia/mese, fatturato, incassi, scadenze, follow-up.
const db = require('../db');
const { r2 } = require('./importi');

const oggi = () => new Date().toISOString().slice(0, 10);

function cruscotto(utente) {
  const consulente = utente?.ruolo === 'consulente' ? utente.consulente_id : null;
  const filtroCons = consulente ? 'AND EXISTS (SELECT 1 FROM appuntamento_consulenti x WHERE x.appuntamento_id = a.id AND x.consulente_id = @c)' : '';
  const p = { c: consulente, oggi: oggi() };
  const appOggi = db.all(`SELECT a.id, a.inizio, a.tipologia, a.titolo, a.stato, a.cliente_id,
      CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END AS cliente_nome, c.comune AS cliente_comune
    FROM appuntamenti a LEFT JOIN clienti c ON c.id = a.cliente_id
    WHERE date(a.inizio) BETWEEN @oggi AND date(@oggi, '+6 days') AND a.stato <> 'annullato' ${filtroCons} ORDER BY a.inizio LIMIT 30`, [p]);
  const mese = db.get(`SELECT COUNT(*) AS appuntamenti, SUM(a.venduto) AS vendite, COALESCE(SUM(CASE WHEN a.venduto THEN a.importo_venduto END),0) AS venduto
    FROM appuntamenti a WHERE a.inizio >= date('now','start of month') AND a.stato <> 'annullato' ${filtroCons}`, [p]);
  const richiami = db.get(`SELECT COUNT(*) AS n FROM appuntamenti a WHERE a.stato = 'da_richiamare' AND (a.data_richiamo IS NULL OR date(a.data_richiamo) <= @oggi) ${filtroCons}`, [p]).n;
  const followup = db.all(`SELECT f.*, CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END AS cliente_nome, c.telefono, c.cellulare
    FROM followup f LEFT JOIN clienti c ON c.id = f.cliente_id LEFT JOIN appuntamenti a ON a.id = f.appuntamento_id
    WHERE f.stato = 'da_fare' AND f.data_prevista <= date(@oggi, '+7 days') ${filtroCons} ORDER BY f.data_prevista LIMIT 20`, [p]);
  const promemoria = db.all(`SELECT a.*, CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END AS cliente_nome
    FROM attivita a LEFT JOIN clienti c ON c.id = a.cliente_id WHERE a.tipo = 'promemoria' AND a.fatto = 0 AND (a.utente_id = @u OR @admin = 1)
    ORDER BY a.scadenza IS NULL, a.scadenza LIMIT 20`, [{ u: utente?.id || 0, admin: utente?.ruolo === 'consulente' ? 0 : 1 }]);
  const out = { appuntamenti_settimana: appOggi, mese: { ...mese, vendite: mese.vendite || 0, conversione: mese.appuntamenti ? r2(((mese.vendite || 0) / mese.appuntamenti) * 100) : 0 }, richiami_da_fare: richiami, followup, promemoria };
  if (consulente) return out;

  const fatt = db.get(`SELECT
      COALESCE(SUM(CASE WHEN data >= date('now','start of month') THEN (CASE WHEN tipo='nota_credito' THEN -imponibile ELSE imponibile END) END),0) AS mese,
      COALESCE(SUM(CASE WHEN data >= date('now','start of year') THEN (CASE WHEN tipo='nota_credito' THEN -imponibile ELSE imponibile END) END),0) AS anno
    FROM documenti WHERE tipo IN ('fattura','nota_credito') AND stato = 'emesso'`);
  const incassi = db.get(`SELECT COALESCE(SUM(CASE WHEN pagato_il IS NULL AND direzione='entrata' THEN importo END),0) AS da_incassare,
      COALESCE(SUM(CASE WHEN pagato_il IS NULL AND direzione='entrata' AND data < @oggi THEN importo END),0) AS scaduto,
      COALESCE(SUM(CASE WHEN pagato_il IS NULL AND direzione='uscita' THEN importo END),0) AS da_pagare,
      COALESCE(SUM(CASE WHEN pagato_il IS NULL AND direzione='uscita' AND data <= date(@oggi,'+15 days') THEN importo END),0) AS da_pagare_15gg
    FROM scadenze`, [p]);
  const sdi = db.all("SELECT stato_sdi, COUNT(*) AS n FROM documenti WHERE tipo IN ('fattura','nota_credito') AND stato = 'emesso' AND stato_sdi IN ('da_inviare','scartato','rifiutato','mancata_consegna') GROUP BY stato_sdi");
  const pipeline = db.all("SELECT fase, COUNT(*) AS n, COALESCE(SUM(valore),0) AS valore, COALESCE(SUM(valore * probabilita / 100.0),0) AS ponderato FROM trattative WHERE fase NOT IN ('vinta','persa') GROUP BY fase");
  const andamento = db.all(`SELECT strftime('%Y-%m', data) AS mese, SUM(CASE WHEN tipo='nota_credito' THEN -imponibile ELSE imponibile END) AS fatturato
    FROM documenti WHERE tipo IN ('fattura','nota_credito') AND stato = 'emesso' AND data >= date('now','start of month','-11 months') GROUP BY mese ORDER BY mese`);
  const ricevuteNuove = db.get('SELECT COUNT(*) AS n FROM fatture_ricevute WHERE registrata = 0').n;
  const notificheLibere = db.get('SELECT COUNT(*) AS n FROM notifiche_sdi WHERE documento_id IS NULL').n;
  // Vendita online: clienti nuovi, incassi del mese e fatture arrivate dalla piattaforma (connettore Nyxa)
  const online = db.get(`SELECT
      (SELECT COUNT(*) FROM clienti WHERE creato_il >= date('now','start of month')) AS clienti_nuovi_mese,
      (SELECT COUNT(*) FROM clienti WHERE creato_il >= date('now','start of month','-1 month') AND creato_il < date('now','start of month')) AS clienti_nuovi_mese_prima,
      (SELECT COUNT(*) FROM clienti WHERE nyxa_id IS NOT NULL) AS clienti_piattaforma,
      (SELECT COALESCE(SUM(importo),0) FROM scadenze WHERE direzione = 'entrata' AND pagato_il >= date('now','start of month'))
        + (SELECT COALESCE(SUM(importo),0) FROM pagamenti_online WHERE stato = 'paid' AND documento_id IS NULL AND pagato_il >= date('now','start of month')) AS incassato_mese,
      (SELECT COUNT(*) FROM documenti WHERE nyxa_ref IS NOT NULL AND stato = 'bozza') AS da_piattaforma_in_bozza,
      (SELECT COUNT(DISTINCT cliente_id) FROM documenti WHERE tipo = 'fattura' AND stato = 'emesso' AND data >= date('now','-12 months')) AS clienti_attivi`);
  const nuoviClienti = db.all(`SELECT id, ${"CASE WHEN tipo = 'privato' AND (nome <> '' OR cognome <> '') THEN trim(cognome || ' ' || nome) ELSE ragione_sociale END"} AS nome, comune, fonte, nyxa_id IS NOT NULL AS da_nyxa, creato_il
    FROM clienti ORDER BY creato_il DESC, id DESC LIMIT 8`);
  const nyxa = db.getSetting('nyxa', {});
  const abbonamenti = require('./cassa').kpiAbbonamenti();
  const daSollecitare = require('./solleciti').daSollecitare();
  return { ...out, fatturato: fatt, incassi, sdi, pipeline, andamento, ricevute_da_registrare: ricevuteNuove, rivenditori: db.getSetting('rivenditori', {}), notifiche_da_abbinare: notificheLibere,
    online: { ...online, ultimi_clienti: nuoviClienti, nyxa_attivo: !!nyxa.attivo, nyxa_ultimo_sync: nyxa.ultimo_sync || null },
    abbonamenti, assistenza: require('./assistenza').contatori(utente),
    solleciti: { fatture: daSollecitare.fatture.length, abbonamenti: daSollecitare.abbonamenti.length, totale: daSollecitare.totale },
    sdi_ferme: db.get("SELECT COUNT(*) AS n FROM documenti WHERE stato = 'bozza' AND automatico_motivo <> ''").n,
    stripe: db.getSetting('stripe', {}).attivo ? { contestazioni_aperte: require('./stripe').riepilogo().kpi.contestazioni_aperte } : null,
    banca: { da_confermare: db.get("SELECT COUNT(*) AS n FROM movimenti_banca WHERE stato = 'da_confermare'").n } };
}

/** Report vendite raggruppato: consulente | tipologia | mese | cliente. */
function vendite({ dal, al, raggruppa = 'consulente', consulente_id } = {}, utente = null) {
  const p = { dal: dal || '0000-01-01', al: al || '9999-12-31' };
  const cons = utente?.ruolo === 'consulente' ? utente.consulente_id : consulente_id;
  const filtro = cons ? 'AND EXISTS (SELECT 1 FROM appuntamento_consulenti x WHERE x.appuntamento_id = a.id AND x.consulente_id = @cons)' : '';
  if (cons) p.cons = Number(cons);
  const chiave = {
    consulente: "COALESCE(k.nome, 'Senza consulente')", tipologia: 'a.tipologia', mese: "strftime('%Y-%m', a.inizio)",
    cliente: "COALESCE(CASE WHEN c.tipo = 'privato' AND (c.nome <> '' OR c.cognome <> '') THEN trim(c.cognome || ' ' || c.nome) ELSE c.ragione_sociale END, a.titolo)",
  }[raggruppa] || 'a.tipologia';
  const joinCons = raggruppa === 'consulente' ? 'LEFT JOIN appuntamento_consulenti ac ON ac.appuntamento_id = a.id LEFT JOIN consulenti k ON k.id = ac.consulente_id' : '';
  const righe = db.all(`SELECT ${chiave} AS gruppo, COUNT(DISTINCT a.id) AS appuntamenti,
      COUNT(DISTINCT CASE WHEN a.venduto THEN a.id END) AS vendite,
      COALESCE(SUM(CASE WHEN a.venduto THEN a.importo_venduto ${raggruppa === 'consulente' ? '/ MAX(1, (SELECT COUNT(*) FROM appuntamento_consulenti z WHERE z.appuntamento_id = a.id))' : ''} END),0) AS venduto,
      SUM(a.nominativi_raccolti) AS nominativi, SUM(a.appuntamenti_personali) AS personali,
      COUNT(DISTINCT CASE WHEN a.tipologia = 'Dimostrazione' THEN a.id END) AS dimostrazioni,
      COUNT(DISTINCT CASE WHEN a.tipologia = 'Assistenza' THEN a.id END) AS assistenze,
      COUNT(DISTINCT CASE WHEN a.tipologia = 'Consumabili' THEN a.id END) AS consumabili
    FROM appuntamenti a LEFT JOIN clienti c ON c.id = a.cliente_id ${joinCons}
    WHERE a.includi_report = 1 AND a.stato <> 'annullato' AND date(a.inizio) BETWEEN @dal AND @al ${filtro}
    GROUP BY gruppo ORDER BY ${raggruppa === 'mese' ? 'gruppo' : 'venduto DESC, appuntamenti DESC'}`, [p]);
  for (const r of righe) { r.venduto = r2(r.venduto); r.conversione = r.appuntamenti ? r2((r.vendite / r.appuntamenti) * 100) : 0; }
  const totale = righe.reduce((t, r) => ({ appuntamenti: t.appuntamenti + r.appuntamenti, vendite: t.vendite + r.vendite, venduto: r2(t.venduto + r.venduto), nominativi: t.nominativi + (r.nominativi || 0) }), { appuntamenti: 0, vendite: 0, venduto: 0, nominativi: 0 });
  if (raggruppa === 'consulente') {
    // il totale non va contato per consulente (un appuntamento con due consulenti conta una volta)
    const t = db.get(`SELECT COUNT(*) AS appuntamenti, COALESCE(SUM(venduto),0) AS vendite, COALESCE(SUM(CASE WHEN venduto THEN importo_venduto END),0) AS venduto, COALESCE(SUM(nominativi_raccolti),0) AS nominativi
      FROM appuntamenti a WHERE a.includi_report = 1 AND a.stato <> 'annullato' AND date(a.inizio) BETWEEN @dal AND @al ${filtro}`, [p]);
    Object.assign(totale, { ...t, venduto: r2(t.venduto) });
  }
  return { righe, totale, raggruppa };
}

function fatturato({ dal, al } = {}) {
  const p = { dal: dal || '0000-01-01', al: al || '9999-12-31' };
  const perMese = db.all(`SELECT strftime('%Y-%m', data) AS mese,
      SUM(CASE WHEN tipo='nota_credito' THEN -imponibile ELSE imponibile END) AS imponibile,
      SUM(CASE WHEN tipo='nota_credito' THEN -iva ELSE iva END) AS iva, COUNT(*) AS documenti
    FROM documenti WHERE tipo IN ('fattura','nota_credito') AND stato = 'emesso' AND data BETWEEN @dal AND @al GROUP BY mese ORDER BY mese`, [p]);
  const acquisti = db.all(`SELECT strftime('%Y-%m', data) AS mese, SUM(CASE WHEN tipo_documento='TD04' THEN -imponibile ELSE imponibile END) AS imponibile,
      SUM(CASE WHEN tipo_documento='TD04' THEN -iva ELSE iva END) AS iva, COUNT(*) AS documenti
    FROM fatture_ricevute WHERE data BETWEEN @dal AND @al GROUP BY mese ORDER BY mese`, [p]);
  const clienti = db.all(`SELECT d.cliente_id, json_extract(d.cliente, '$.ragione_sociale') AS cliente, SUM(CASE WHEN tipo='nota_credito' THEN -imponibile ELSE imponibile END) AS imponibile
    FROM documenti d WHERE tipo IN ('fattura','nota_credito') AND stato = 'emesso' AND data BETWEEN @dal AND @al GROUP BY d.cliente_id ORDER BY imponibile DESC LIMIT 15`, [p]);
  return { vendite: perMese, acquisti, migliori_clienti: clienti };
}

/** CSV con separatore ; e BOM (si apre bene in Excel italiano). */
function csv(righe, colonne) {
  const q = (v) => { const s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [colonne.map((c) => q(c[1])).join(';'), ...righe.map((r) => colonne.map((c) => q(r[c[0]])).join(';'))].join('\r\n') + '\r\n';
}

module.exports = { cruscotto, vendite, fatturato, csv };
