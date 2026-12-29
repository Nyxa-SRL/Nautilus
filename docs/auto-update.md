# Auto updater Nautilus / SimpCRM sul NAS

Ogni 5 minuti controlla se ci sono novità su `main` di `AirPlr/SimpCRM`.
Se non ce ne sono, non fa niente. Se ce ne sono, fa pull e ricrea il
container. I dati in `./dati` (database `nautilus.db` e `chiave.bin`)
non vengono toccati dal pull.

Lo script è `scripts/auto-update.sh`.

## Come funziona

1. `git fetch origin main`, confronta `HEAD` con `origin/main`
2. Se sono uguali: scrive "nessuna novità" nel log e si ferma
3. Se c'è qualcosa di nuovo: `git pull --ff-only`
   - se servirebbe un merge o l'albero è sporco, si ferma e lo scrive
     nel log, senza sovrascrivere niente
4. `docker compose up -d --build`
5. Aspetta fino a 60 secondi che `http://127.0.0.1:4780/api/stato`
   risponda, poi scrive nel log l'esito

Log: `dati/auto-update.log` (nella cartella dell'app sul NAS).

## Installazione sul NAS

1. **Clona la repo sul NAS**, per esempio in `/volume1/docker/nautilus`.
   La repo è privata: serve un accesso in lettura, per esempio una
   deploy key in sola lettura o un token fine-grained con permesso
   `contents: read` solo su `AirPlr/SimpCRM`. Non mettere token o
   chiavi dentro la repo.
2. **Tieni le tue modifiche fuori da `docker-compose.yml`**: porte,
   percorsi e variabili del tuo NAS vanno in
   `docker-compose.override.yml` (copia
   `docker-compose.override.yml.example`), e `docker-compose.yml`
   resta uguale alla repo. Altrimenti l'updater vedrà l'albero sporco
   e salterà sempre gli aggiornamenti. Non committare il tuo
   `docker-compose.override.yml`.
3. **Prova a mano una volta**: `sh scripts/auto-update.sh`,
   poi controlla `dati/auto-update.log` e `http://IP-DEL-NAS:4780`.
4. **Programmalo ogni 5 minuti**:
   - **Synology**: Pannello di controllo → Utilità di pianificazione →
     Crea → Attività pianificata → Script definito dall'utente.
     Utente: uno con permesso Docker. Pianificazione: ogni 5 minuti.
     Comando: `sh /volume1/docker/nautilus/scripts/auto-update.sh`
   - **QNAP / Linux con cron**: `crontab -e` e aggiungi:
     `*/5 * * * * sh /volume1/docker/nautilus/scripts/auto-update.sh`
   - Assicurati che `git` e `docker compose` siano disponibili
     per l'utente che esegue lo script.

## Sicurezza

- Pull solo fast-forward, mai merge automatici.
- Se ci sono modifiche locali non committate, salta tutto.
- Un solo run alla volta (lock in `.git/auto-update.lock`).
- Il container viene ricreato solo se il pull è andato a buon fine.
- Se dopo l'update `/api/stato` non risponde entro 60 secondi,
  lo scrive nel log: controlla i log del container con
  `docker compose logs nautilus`.
