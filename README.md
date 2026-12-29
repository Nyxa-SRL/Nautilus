# Nautilus

CRM locale con fatturazione elettronica. Mette insieme **Nyxa** (clienti e vendite), **Stripe** (incassi con carta),
**Sibill** (SdI e altri conti) e **Revolut Business** (banca).
Gira sul computer dell'ufficio: l'archivio è un file SQLite nella cartella `dati/`. All'esterno vanno solo le fatture (a Sibill, per lo SdI)
e le chiamate ai servizi che collegate.

Cosa fa:

- **Più società** nella stessa installazione, ognuna con il suo archivio, e un riepilogo di gruppo.
- **Vendite**: trattative riservate a chi le segue, preventivi accettati online, prove di vendita, risultati per venditore.
- **Rivenditori**: provvigioni lette da Nyxa e bonifici pronti da fare.
- **Clienti**: anagrafica completa con validazione di partita IVA, codice fiscale, codice destinatario e PEC, referenti, diario dei contatti, unione dei doppioni.
- **Documenti**: fatture, note di credito, preventivi e proforma, con PDF, invio per email, incassi e scadenze.
  Sulle fatture con bonifico il PDF porta il **QR di pagamento SEPA** (EPC): il cliente lo inquadra con l'app della banca e trova IBAN, importo e causale.
- **Fatturazione elettronica**:
  - *invio*: genera l'XML FatturaPA 1.2.2 (validato) e lo manda allo SdI con Sibill; gli esiti tornano da soli;
  - *ricezione*: le fatture dei fornitori arrivano da Sibill, oppure si caricano a mano (XML e P7M) insieme alle ricevute SdI.
- **Stripe**: commissioni, rimborsi, contestazioni e accrediti, ognuno collegato al suo movimento in banca.
- **Banca** (Revolut Business, e gli altri conti tramite Sibill): legge i bonifici in arrivo e li abbina da solo alle fatture aperte quando importo e numero in causale (o chi paga) tornano; gli altri li propone da confermare con un clic.
- **Scadenzario** di entrate e uscite, **report** di fatturato e vendite con esportazioni CSV.
- **Cassa**: saldo in banca e previsione settimana per settimana di entrate (fatture e rinnovi degli abbonamenti) e uscite.
- **Solleciti** di pagamento per aziende e privati: via Nyxa, per email con la fattura in PDF o registrando la telefonata; automatici ai giorni di ritardo scelti.
- **Assistenza**: ticket con priorità, categorie, assegnazione, tempi di prima risposta (SLA), conversazione e note interne.
- In base a come vende l'azienda: **agenda** e appuntamenti, **richiami** post-vendita, **rete vendita** con provvigioni, **trattative** in kanban;
  per la vendita online, **abbonamenti** dei privati, **pagamenti online** e **mailing list** (tramite Nyxa).
- **Piattaforma**: il lavoro quotidiano del pannello di Nyxa senza entrarci. Aziende (persone protette, import, phishing simulato,
  dark web, Academy, conteggi mensili da fatturare, sospensione), privati, codici promo, rivenditori e consegna delle email.

## Requisiti

- [Node.js](https://nodejs.org) **22.13 o successivo**.
- Windows, macOS o Linux.

## Installazione e avvio

**Windows**: doppio clic su `Avvia Nautilus.bat`. La prima volta installa i componenti e prepara l'interfaccia, poi apre il browser.

**Da terminale**:

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Nautilus si apre su <http://127.0.0.1:4780>. Al primo avvio si crea l'azienda, si sceglie **come vende** e si crea l'utente amministratore.

**Su un NAS o un server** (Docker): `docker compose up -d --build`, poi `http://IP-DEL-NAS:4780` dai PC dell'ufficio.
Guida completa, con Nyxa in cloud: [docs/nas.md](docs/nas.md).

Variabili d'ambiente utili:

| Variabile | Default | A cosa serve |
|---|---|---|
| `NAUTILUS_PORT` | `4780` | Porta del server |
| `NAUTILUS_HOST` | `127.0.0.1` | `0.0.0.0` per usarlo da altri PC della rete |
| `NAUTILUS_DATA` | `./dati` | Cartella dei dati |
| `NAUTILUS_APRI_BROWSER` | `1` | `0` per non aprire il browser all'avvio |

## Dagli altri PC dell'ufficio: il programma Nautilus

Sugli altri PC non serve il browser: c'è il programma **Nautilus** (cartella `client/`, scritto in Rust con Tauri)
per Windows, macOS e Linux. Ha una finestra sua, trova da solo il server nella rete e lo riapre a ogni avvio.

1. Sul computer del gestionale avviate Nautilus **aperto alla rete**: `NAUTILUS_HOST=0.0.0.0` (con Docker lo è già).
   All'avvio scrive «Ricerca in rete attiva». Il firewall deve lasciar passare la porta TCP **4780** e la UDP **4781** (ricerca).
   Con Docker la ricerca automatica funziona solo con `network_mode: host` (il broadcast non attraversa la rete di Docker): altrimenti sui PC si scrive l'indirizzo del NAS una volta, e il programma lo ricorda.
2. Sugli altri PC installate il programma: si scarica dagli *Artifacts* dell'azione **Programma per i PC** su GitHub
   (Windows `.exe`, macOS `.dmg`, Linux `.deb`/`.AppImage`).
3. Al primo avvio il programma cerca Nautilus nella rete e, se ce n'è uno solo, si collega da solo;
   altrimenti si sceglie dall'elenco o si scrive l'indirizzo (es. `192.168.1.20`). Si entra con il proprio utente di Nautilus.

Dentro il programma:
- PDF, CSV, XML e backup vanno nella cartella **Download** e si aprono col programma predefinito;
- i link verso altri siti (per esempio Nyxa) si aprono nel browser;
- menu *Nautilus → Cambia server…* (Ctrl/Cmd+Maiusc+S), *Ricarica* (Ctrl/Cmd+R), zoom con Ctrl/Cmd + e −;
- l'interfaccia arriva dal server, quindi è sempre aggiornata: si aggiorna il server, non i PC.

Il programma ricorda solo l'ultimo server usato (non salva password) e le pagine del server non possono usare le sue funzioni interne.
Su Linux l'anteprima dei PDF nella pagina del documento non si vede (il motore WebKitGTK non la mostra): il pulsante *PDF* funziona.

Per compilarlo a mano serve [Rust](https://rustup.rs) e Node: `cd client && npm install && npx tauri build`.

## Come vende l'azienda

Alla registrazione (e poi in *Impostazioni → Vendite*) si scelgono uno o più modi di vendere. Decidono quali sezioni si vedono:

| Modo | Per chi | Sezioni |
|---|---|---|
| **Online** | e-commerce, abbonamenti, piattaforme come Nyxa | clienti arrivati dal sito, connettore Nyxa, incassi |
| **Vendita diretta** | appuntamenti e dimostrazioni con consulenti (come il vecchio SimpCRM) | agenda, richiami, rete vendita e provvigioni |
| **Trattative** | preventivi e trattative con aziende | pipeline delle trattative |

Documenti, fatturazione elettronica, scadenzario e report ci sono sempre.

## Più società

*Impostazioni → Società* (amministratori della prima società). Ogni società ha clienti, fatture, numerazione, conti e collegamenti propri; si passa
dall'una all'altra dal menu a sinistra. Alla nuova vanno compilati i dati in *Azienda* e collegati i servizi.
*Gruppo* mostra tutte insieme, senza contare due volte le fatture tra di loro.

## Vendite: trattative, preventivi e prove

- Una **trattativa** la vedono il suo venditore, chi viene aggiunto, l'ufficio e gli amministratori. Il titolare può aggiungere un collega o passarla.
- **NYXA fino a 500 postazioni**: ogni venditore ha il suo link (pagina *Vendite*). Il cliente si iscrive e paga da solo; la vendita arriva qui a suo nome.
- **Preventivo**: per aziende, partner o altri prodotti. Il prezzo NYXA viene dal listino di Nyxa; sopra le 500 postazioni si può scontare
  (per i venditori fino al limite in *Impostazioni → Modello di vendita*, 20% all'inizio). Il cliente apre il link, accetta con un codice via email e su Nyxa nascono contratto e fattura.
- **Prove di vendita**: invio, apertura, accettazione, fattura e pagamento si registrano da soli; dimostrazioni, prove del servizio e documenti firmati si aggiungono a mano. *Vendite* segnala quelle incomplete.
- I venditori sono interni: sulle trattative non ci sono provvigioni.

## Rivenditori: provvigioni e bonifici

In *Piattaforma → Rivenditori* ci sono le provvigioni calcolate da Nyxa. Quando il Rivenditore ha mandato il documento, **Fai il bonifico** propone IVA e ritenuta
(da controllare), poi mostra IBAN, importo, causale e QR. Il bonifico lo fate voi in banca; Nautilus lo riconosce dal codice `RV-…` in causale e lo segna pagato su Nyxa.
L'IBAN si legge al momento e non resta in Nautilus. Al token di Nyxa servono `promo.view` e `promo.manage`.

## Dati e backup

- La prima società sta in `dati/nautilus.db`, le altre in `dati/aziende/`; la chiave che cifra password e token è in `dati/chiave.bin`. **Copiate sempre tutto insieme.**
- *Impostazioni → Manutenzione → Scarica il backup* scarica una copia coerente dell'archivio anche con Nautilus acceso (uno ZIP, se le società sono più di una). Il backup non contiene `chiave.bin`: tenetene una copia a parte, altrimenti dopo un ripristino su un altro PC vanno reinseriti token Nyxa e password email.
- Per ripristinare: chiudete Nautilus, sostituite `dati/nautilus.db` con il backup e riavviate.
- Per spostarlo su un altro PC: copiate la cartella del programma con `dati/`, oppure solo `dati/` in una nuova installazione.

## Utenti

- **Amministratore**: tutto, impostazioni comprese.
- **Ufficio**: tutto tranne utenti, posta e backup.
- **Consulente** (venditore): solo i propri clienti, appuntamenti, trattative e preventivi, niente fatturazione.

Il ruolo si sceglie società per società. Un amministratore della prima società entra in tutte.

## Chi fa cosa

| Servizio | Nautilus | Con quale accesso |
|---|---|---|
| **Nyxa** | legge clienti, fatture, pagamenti e provvigioni; scrive preventivi, solleciti, dati fiscali, fatture e provvigioni pagate | token con i permessi scelti |
| **Stripe** | legge soltanto; a incassare e rimborsare è Nyxa | chiave limitata `rk_…` in lettura |
| **Sibill** | manda le fatture allo SdI; legge esiti, fatture dei fornitori e conti diversi da Revolut | token API |
| **Revolut Business** | legge soltanto | chiave API in lettura |

Le chiavi sono salvate cifrate e non escono più da Nautilus. Un servizio che non risponde non ferma gli altri.

## Fatture elettroniche: Sibill

*Impostazioni → Sibill*: token (serve un piano con la fatturazione attiva), **Prova il collegamento**, poi si accende. Da lì in avanti:

1. le fatture di Nyxa **si emettono da sole** quando i dati del cliente ci sono tutti e i conti tornano;
2. ogni fattura o nota di credito emessa **parte subito per lo SdI**; se Sibill non risponde riprova al giro dopo, senza mandarla due volte;
3. gli esiti (consegnata, scartata, nel cassetto fiscale) aggiornano la fattura;
4. ogni pagamento dei privati diventa una fattura, e ogni rimborso una nota di credito. Chi resta senza fattura (bozza eliminata a mano) viene comunque creato nell'anagrafica di Sibill (si spegne nelle impostazioni);
5. le fatture dei fornitori arrivano in *Ricezione*, con le loro scadenze.

Quello che non può andare avanti da solo è in *Documenti → Da sistemare*, con il motivo: dati mancanti, importo pagato diverso dal totale,
numero già usato, scarto dello SdI. Per una fattura scartata basta correggere i dati del cliente: riparte da sola con lo stesso numero (entro 5 giorni).
Una bozza di Nyxa che non deve partire si ferma dalla sua pagina, dopo che l'automatismo l'ha segnalata.

All'accensione si recuperano anche i **pagamenti dei privati dei 12 giorni prima**, purché né in Nautilus né su Sibill ci sia già una fattura dello stesso importo:
in quel caso il pagamento compare in *Da sistemare* e si sceglie tra *È già fatturato* e *Fai la fattura*.

Se qualcosa si ferma arriva un **riepilogo per email** (al massimo uno al giorno, niente se è tutto a posto): scarti, bozze ferme, pagamenti da controllare,
rimborsi non riusciti, copie non consegnate. Si imposta in *Impostazioni → Email*; senza posta configurata non arrivano né gli avvisi né i PDF ai clienti.

Le fatture emesse **prima** di accendere il collegamento non partono da sole: potrebbero essere già state mandate con un altro programma.
Se nell'anno in corso avete fatturato altrove, controllate la numerazione prima di accendere (*Impostazioni → Documenti e numerazione*).

## Incassi con carta: Stripe

In Stripe, *Sviluppatori → Chiavi API → Crea chiave limitata*, con la sola **lettura** di Payouts, Balance transactions, Charges and refunds e Disputes.
La chiave si incolla in *Impostazioni → Stripe*; le chiavi segrete complete (`sk_…`) sono rifiutate.

La pagina **Stripe** mostra per ogni accredito quanto è stato incassato, le commissioni, i rimborsi e le contestazioni, e se è arrivato in banca.
Gli incassi delle fatture continuano ad arrivare da Nyxa: da Stripe non si conta niente due volte.

## Banca: Revolut Business e altri conti

Nautilus legge i movimenti del conto con la **Revolut Business API**, in sola lettura, e chiude le fatture pagate con bonifico.

1. Su [developer.revolut.com](https://developer.revolut.com/console) → *API keys* → *New*: prodotto Business, permesso **Accounts → Transactions: Read** e nient'altro.
   Facoltativo ma consigliato: una chiave di firma Ed25519 (`openssl genpkey -algorithm ed25519 -out private.pem`, poi `openssl pkey -in private.pem -pubout -out public.pem`; la pubblica si carica nella console, la privata si incolla in Nautilus).
   Se limitate gli indirizzi IP della chiave, mettete quello pubblico dell'ufficio o del NAS.
2. *Impostazioni → Banca*: chiave API, ambiente (conto vero o sandbox), eventuale chiave privata, **Prova la chiave**, poi accendete il collegamento e scegliete ogni quanto leggere.
3. Pagina **Banca**: *Leggi i bonifici*. Ogni bonifico in entrata finisce in uno di questi stati:
   - **Abbinato** da solo: una sola fattura aperta con lo stesso importo, e la causale ne cita il numero («Fattura 12 del…», «fatt. n. 12/2026», «FT 12») o chi paga è il cliente;
   - **Da confermare**: c'è una fattura probabile (solo l'importo torna, più fatture possibili, o numero giusto ma importo diverso): un clic sul candidato;
   - **Da abbinare**: nessuna fattura aperta torna (si può *Ignorare* se non è un incasso da fattura).
   Un abbinamento si annulla e la fattura torna da incassare.

Con il **QR di pagamento** sulle fatture la causale arriva già giusta, quindi quasi tutti i bonifici si abbinano da soli.
Le fatture incassate così risultano pagate anche su Nyxa alla sincronizzazione, se «segna pagate» è acceso.
I pagamenti con carta di Nyxa arrivano già incassati dal connettore: in banca il loro accredito viene riconosciuto e collegato a Stripe.

**Altri conti.** Sempre in *Impostazioni → Banca* si scelgono, tra i conti collegati a Sibill, quelli da leggere. Revolut non va scelto lì: è già letto direttamente.
Finché su un conto Nautilus non è sicuro di distinguere entrate e uscite, i suoi movimenti si abbinano solo a mano.

I giroconti tra i conti letti vengono ignorati.

## Connettore Nyxa

Nautilus fa da gestionale per tutto quello che succede dietro Nyxa: aziende e fatture, abbonati privati,
pagamenti online, solleciti, assistenza e mailing list.

1. In NYXA Admin create un **token di accesso di lunga durata** (`nyxa_lla_…`) con i permessi:
   - `companies.view`: legge le aziende, che diventano clienti;
   - `billing.view`: legge fatture (in Nautilus diventano bozze; con Sibill attivo le complete si emettono da sole), abbonati privati e registro dei pagamenti;
   - `billing.manage`: per i solleciti via Nyxa, per segnare pagate su Nyxa le fatture incassate in Nautilus e per rimandare a Nyxa i dati fiscali delle aziende;
   - `support.manage`: per l'assistenza (legge le richieste, risponde da Nautilus);
   - `campaigns.manage`: per la mailing list e il phishing simulato;
   - per la pagina *Piattaforma* anche `companies.manage`, `employees.manage`, `breaches.manage`, `privateUsers.manage`,
     `promo.manage`, `metrics.view` e, per gli indirizzi esclusi dagli invii, `settings.manage`.
   Se manca un permesso, Nautilus dice quale aggiungere al token.
2. *Impostazioni → Nyxa*: indirizzo, token (salvato cifrato), cosa sincronizzare, poi **Prova** e **Sincronizza**.

Cosa arriva da Nyxa:

- **Aziende e fatture**. Gli indirizzi di fatturazione di Nyxa sono testo libero: Nautilus li scompone in via, CAP, comune e provincia;
  quando non ci riesce, la fattura segnala di completare la scheda del cliente prima di emetterla.
  Le aziende iscritte prima di dicembre 2026 non hanno inserito P.IVA, indirizzo e codice destinatario: completati sulla scheda del cliente,
  Nautilus li **rimanda a Nyxa** (subito, e a ogni sincronizzazione quello che non è partito), così le fatture successive
  arrivano già complete. Si manda solo ciò che a Nyxa manca o è diverso; i partner con contratto firmato non si toccano.
  Serve Nyxa con la rotta `PUT /api/admin/companies/:id/billing-details`. Si spegne in *Impostazioni → Nyxa*.
  Una fattura già pagata online su Nyxa risulta incassata appena emessa e arriva anche per email in PDF; una con carta non ancora pagata aspetta in bozza
  (chi abbandona l'iscrizione al pagamento non riceve una fattura).
- **Bonifici** (aziende oltre 250 persone e offerte firmate oltre 500 postazioni), senza passaggi a mano: la fattura si emette, parte per lo SdI
  e arriva al cliente per email con PDF, IBAN e scadenza (serve la posta in *Impostazioni → Email*); quando il bonifico è riconosciuto in banca,
  Nautilus la segna pagata su Nyxa, che attiva il servizio. In causale vale sia il numero della fattura sia quello che il cliente vede su Nyxa.
  Gli incassi, con carta o bonifico, si riportano anche su Sibill. Se annulli un abbinamento sbagliato, su Nyxa e Sibill la fattura resta pagata: va corretta anche lì.
- **Abbonati privati**: solo chi paga o deve pagare (non gli account gratuiti). Diventano clienti privati con il loro abbonamento:
  piano, prezzo, rinnovo, ritardi e tentativi di addebito. La pagina *Abbonamenti* mostra ricavo ricorrente (MRR), sospesi, nuovi e disdetti.
- **IVA delle fatture di Nyxa**: vale quella calcolata da Nyxa con Stripe per il paese del cliente; l'aliquota nelle impostazioni serve solo
  se manca. Le fatture a clienti esteri arrivano senza IVA (natura N2.1) e restano in bozza: si controllano e si emettono a mano.
- **Pagamenti online** (Stripe): registro degli incassi con esportazione CSV (IVA scorporata).
  **Ogni privato riceve la fattura a ogni pagamento**: emessa, mandata allo SdI e per email. Se su Nyxa manca l'indirizzo resta in bozza e riparte da sola
  quando il cliente lo aggiunge (Nyxa glielo chiede per email). Un rimborso (recesso, o fatto dal pannello di Stripe) genera la nota di credito della parte rimborsata, mandata anche per email.
  L'IVA è compresa nel prezzo e l'aliquota è quella calcolata da Stripe per il paese del cliente (22% se Nyxa non la comunica); con l'IVA di un altro paese la bozza si ferma.
  Lo scorporo dell'IVA può spostare il totale di un centesimo rispetto all'incasso. *Fai la fattura* la prepara a mano per i pagamenti di prima.
  Gli incassi già fatturati non vanno anche nel registro dei corrispettivi.
- **Assistenza**: le richieste del modulo contatti, del portale e della Suite diventano ticket. Le risposte partono da Nyxa,
  con il suo mittente, e restano anche nel pannello di Nyxa. I ticket aperti a mano (telefono, email) rispondono dalla posta di Nautilus;
  le risposte del cliente per email non rientrano da sole nel ticket: si incollano con «Messaggio del cliente».

**Solleciti**. Per i privati Nyxa ritenta l'addebito da sola e avvisa il cliente a ogni tentativo; per le aziende manda i promemoria di rinnovo.
Da Nautilus si aggiunge un sollecito quando serve (Nyxa ne accetta al massimo uno ogni 3 giorni per fattura o abbonato),
oppure si accendono i solleciti automatici delle fatture in *Impostazioni → Solleciti di pagamento*.

**Mailing list**: iscritti, consensi e disiscrizioni restano su Nyxa. Da Nautilus si scrivono le mail, si manda una prova e
(solo l'amministratore) si invia a tutti gli iscritti.

**Piattaforma**. Nautilus inoltra a Nyxa solo un elenco chiuso di operazioni (`server/lib/piattaforma.js`), con i campi ammessi
e il ruolo che serve in Nautilus; ogni modifica finisce nel registro con il nome di chi l'ha fatta. Solo l'amministratore lancia
campagne di phishing, importa l'elenco delle persone (che vale come elenco completo: chi non c'è viene messo in uscita),
sospende e riattiva, crea rivenditori. Restano apposta sul pannello di Nyxa: eliminazioni definitive (che il token non può fare),
listini, configurazione, clip, sviluppo ed esploratore del database. I mesi chiusi si fatturano da qui: la fattura nasce su Nyxa
e arriva subito in Nautilus.

Le funzioni di Nautilus che parlano con Nyxa richiedono la versione di Nyxa con le API del gestionale
(`/billing/ledger`, `/billing/subscribers`, solleciti).

## Dal vecchio SimpCRM

*Impostazioni → Manutenzione → Importa da SimpCRM* carica il file `instance/appointments.db`.
In alternativa:

```bash
npm run importa-simpcrm -- percorso/appointments.db
```

Si importano posizioni, consulenti con gerarchia, clienti, appuntamenti, follow-up e note. L'import si può ripetere senza creare doppioni.
Il vecchio codice è in `legacy/simpcrm-flask/` solo come riferimento.

## Sviluppo

```bash
npm run dev
```

```bash
npm run dev:web
```

```bash
npm test
```

- Server: Express 5 e `node:sqlite` (`server/`).
- Interfaccia: React e Vite (`web/`).
- Test: `test/`, con validazione XSD dell'XML FatturaPA.
