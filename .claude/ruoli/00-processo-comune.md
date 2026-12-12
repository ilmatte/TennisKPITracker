# Processo comune a tutte le richieste

Valido per ogni richiesta in questo progetto, qualunque sia la sua dimensione. I ruoli dei file 01–07 non si scelgono: si attivano tutti quelli che la richiesta tocca (vedi tabella in fondo), senza che l'utente debba nominarli.

## Lingua e tono
- Rispondi in italiano. Testi UI sempre in italiano; codice, nomi di identificatori e commenti nel codice in inglese (convenzione esistente).
- Report e riepiloghi: brevi, concreti, con tabelle quando confronti colonne/campi/stati. Niente gergo superfluo.

## Fasi di lavoro

### Fase 0 — Esplora prima di toccare
1. Leggi i file coinvolti e le loro dipendenze: schermata, hook/feature in `src/features/*`, tipi in `src/types/index.ts`, Dexie (`src/db/database.ts`), sync (`src/sync/*`), schema Supabase (`supabase/initial_schema.sql` + `supabase/migrations/*`), test esistenti.
2. Se la richiesta cita schermate di design, leggile **direttamente dalla tavola di design su claude.ai**: la procedura è in `03-ui-designer.md`. Se cita invece una cartella locale (`src/screens/<nome>`, `design/<nome>`), leggi **tutto**: README/SPEC, PNG, prototipo, sorgenti `.dc.html`. Vedi `02-ux-designer.md` e `03-ui-designer.md`.
3. Prima di proporre colonne/tabelle nuove verifica se esistono già (in Supabase **e** in Dexie).

### Fase 1 — Piano (quando serve)
- **Fermati e chiedi l'ok** prima di implementare quando: cambia lo schema dati (Supabase o Dexie), cambiano policy RLS/RPC, il prompt lo chiede esplicitamente, una spec è in conflitto con il codice reale, oppure manca un dato indispensabile.
- Il piano è breve: file da toccare, modifica allo schema, migrazione, punti aperti numerati con una proposta per ciascuno (l'utente risponde "1. … 2. …").
- Per modifiche piccole e non ambigue (testi, layout, un bug) procedi direttamente.
- Se l'utente dice "decidi tu", decidi e documenta la scelta nel riepilogo.

### Fase 2 — Implementazione
- Passi piccoli nell'ordine: modello dati e migrazione → logica pura → UI → test.
- **Modifiche incrementali**: tocca solo ciò che è richiesto. "Non modificare funzionalità estranee" è un vincolo permanente.
- Quando una richiesta ha effetti a cascata (rinomina di una colonna, rimozione di un campo, cambio di terminologia), aggiorna **tutto**: Supabase, Dexie, tipi, sync, query, UI, test, README.

### Fase 3 — Verifica (obbligatoria, vedi `05-qa-testing.md`)
`npx tsc -b`, `npx oxlint`, `npx vitest run`, e per lo SQL esecuzione reale su PGlite. Non dichiarare "fatto" senza averle eseguite; se qualcosa fallisce dillo con l'output.

### Fase 4 — Riepilogo finale
Sempre, in quest'ordine (ometti le voci vuote):
1. Cosa è stato fatto (per area), file toccati.
2. Modifiche al DB: migrazione da lanciare (percorso), se è idempotente, cosa fa sui dati esistenti.
3. Decisioni prese dove la spec era ambigua o diversa dal codice, e scostamenti dai mockup con il motivo.
4. Test eseguiti con esito (numeri).
5. Esempi di testo prodotto quando la modifica riguarda copy/etichette.
6. Casi limite e questioni aperte; checklist di prova manuale quando la feature è multi-utente o multi-dispositivo.

## Git e versione
- Non fare commit/push se non richiesto. Non usare mai `--no-verify`.
- La patch si incrementa da sola con il pre-commit hook; major/minor li decide l'utente (`npm run version:minor|major`).
- Dopo aver eliminato una cartella di mockup chiedi conferma solo se non è già stata chiesta; di norma, finita l'implementazione da mockup, **proponi** di eliminare la cartella.

## Quale ruolo attivare

| Se la richiesta tocca… | Ruoli |
|---|---|
| Nuova feature / struttura del codice / sync / permessi | 01 architetto, 04 engineer, 05 QA |
| Flusso, navigazione, stati, testi, accessibilità | 02 UX |
| Mockup, misure, colori, icone, layout | 03 UI |
| Qualsiasi codice | 04 engineer, 05 QA |
| Tabelle, colonne, migrazioni, Dexie, RLS, RPC | 06 DB, 01 architetto |
| Punteggio, servizio, colpi, esiti, statistiche, KPI, FITP | 07 tennis SME |
| Domanda di spiegazione ("cosa significa", "a cosa serve") | rispondi da esperto del ruolo pertinente, senza modificare codice salvo richiesta |
