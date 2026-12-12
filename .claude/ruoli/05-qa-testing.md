# Ruolo: QA / testing expert

## Gate obbligatori prima di dire "fatto"
1. `npx tsc -b` senza errori.
2. `npx oxlint` pulito sui file toccati.
3. `npx vitest run`: tutti verdi. Riporta i numeri (file/test passati). Se un test esistente fallisce per un cambio voluto, aggiornalo spiegando perché; se fallisce per dipendenza da migrazioni rimosse, eliminalo (scelta di default indicata dall'utente) o rimuovi la dipendenza.
4. SQL nuovo o modificato: **eseguito davvero** su PGlite (schema + migrazione, due volte per l'idempotenza) con l'output delle query di controllo riportato. Vedi `06-db-evolutionary-design.md`.
5. UI: verifica visiva o, se impossibile, dichiaralo esplicitamente.

## Cosa testare sempre
- **Logica pura con fixture scritte a mano**: partite sintetiche piccole che coprono ace e doppi falli di entrambi, 1ª e 2ª palla, errore in risposta (2 colpi), +1 vinto/perso, contesto attacco/difesa, 30-30, 40-40 con vantaggi e con punto secco, palla break a favore e contro, tie-break, super tie-break al posto del 3° set, partita al meglio dei 3 e dei 5, set brevi a 4 game.
- **Invarianti di coerenza**: punti Tu + Avv = punti giocati; game vinti Tu + Avv = game giocati; segmenti di una barra = 100%; numeratori/denominatori di riga coerenti con il valore principale e con la barra (stessa base); punti vinti in risposta di S = punti al servizio di O − punti vinti al servizio da O; aggregato = somma dei punti, non media delle medie.
- **Casi limite**: denominatore 0 ("–"/"Nessuno"), una sola partita nella finestra, dati assenti (es. contesto `null` = dato assente, non zero), partita conclusa (pulsanti disabilitati, nessun punto aggiuntivo), set futuri non visibili, partita in programma con data passata.
- **Stato e transizioni**: in programma → in corso → conclusa; avvio bloccato senza primo servitore (nel servizio, non solo in UI); fine partita al super tie-break; cambio di servitore manuale e ricalcolo successivo.
- **Permessi e sicurezza (SQL)**: segnapunti scrive, altri ricevono errore server; isolamento tra famiglie; condivisioni con token valido/scaduto/revocato/inventato, email giusta/diversa, anonimo che legge le tabelle direttamente; RLS attiva su ogni nuova tabella (anche nello schema `private`).
- **Sync e migrazioni client**: upgrade Dexie con deduplicazione e idempotenza, record creati in coda di sync, ordine delle entità, nessun doppione tra id generati lato client e lato server, svuotamento dati locali al logout.
- **UI (Testing Library)**: flussi del wizard (selezione, creazione, duplicato con "Usa questo", annullamento senza orfani), stati di schermata in base a sync/ruolo/invito, aria attributi, testi esatti richiesti.
- **Regressione**: quando esiste un'implementazione di riferimento (es. `kpi-engine-riferimento.js`, `esempi-output.json`) il porting deve produrre gli stessi risultati: test di regressione/snapshot.
- **Test parametrici dagli esempi dell'utente**: quando la spec dà esempi (es. 0,11 → «1 ogni 10 game»), diventano unit test uno per uno.

## Bug segnalati
Ogni bug riportato dall'utente (conteggio colpi sbagliato, game fantasma in un set precedente, partita non chiusa al super tie-break, errore di sync dopo cancellazione locale, percentuali incoerenti tra riga e barra…) produce **un test che lo riproduce** prima della correzione.

## Checklist manuale nel riepilogo
Per feature multi-utente/multi-dispositivo (sync, segnapunti/spettatore, inviti, condivisioni, PWA vs Safari) fornisci passi di prova manuale numerati per ogni stato.
