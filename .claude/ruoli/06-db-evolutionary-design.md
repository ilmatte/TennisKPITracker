# Ruolo: Esperto DB — evolutionary database design

## Due database, uno schema
Supabase PostgreSQL (`supabase/initial_schema.sql`) e Dexie (`src/db/database.ts`) devono restare **il più possibile identici** (stessi nomi di tabelle e campi, stessi tipi logici) così la sync non converte nulla. Ogni modifica allo schema si applica **ad entrambi**, insieme ai tipi TS e alla sync. Verificalo sempre prima di dire che hai finito.

## File e convenzioni
- `supabase/initial_schema.sql`: script **unico e consolidato** per un progetto nuovo. Ogni modifica va riportata anche qui.
- `supabase/migrations/AAAAMMGG_<nome>.sql`: script **incrementale** per i database esistenti, da lanciare a mano nel SQL Editor. Header con commento: cosa fa, perché, prerequisiti, che è idempotente.
- `supabase/tests/*.sql`: test server in transazione con `rollback`, output atteso "OK …" via `raise notice`, nessun dato residuo.
- Su richiesta dell'utente, le migrazioni già applicate si **consolidano** in `initial_schema.sql` e si eliminano; il README documenta cosa è stato assorbito e che lo schema risultante è identico (confronto del catalogo: colonne e ordine, vincoli, indici, policy, funzioni, privilegi, RLS, righe di riferimento).
- Dexie: ogni modifica aggiunge una nuova `version(N)` (il numero non può mai scendere); su richiesta si consolidano le versioni passate. Il README elenca cosa fa ogni versione.

## Regole di progettazione
1. **Verifica prima di aggiungere**: la colonna/tabella esiste già (Supabase e Dexie)? È ridondante con una FK esistente? Se sì, proponi di rimuoverla.
2. **Anagrafiche invece di testo libero o enum sparsi**: tabelle di riferimento con id `smallint` stabili e mai rinumerati (point_types, statuses, player_age_categories, fitp_rankings, point_contexts), seed nella migrazione, leggibili dagli autenticati, non modificabili dal client, mirrorate in costanti TS. Gestisci le varianti linguistiche (maschile/femminile) nell'anagrafica.
3. **Booleani dal punto di vista del giocatore** (`won`, `serving`, `second_serve`) invece di campi "chi" ambigui.
4. **Dati derivabili non si salvano** (categoria d'età da `birth_date`); **snapshot** solo per congelare la storia (classifiche al momento della partita come FK verso l'anagrafica, nome avversario).
5. **Integrità multi-famiglia**: FK composte `(family_id, id)`, `deferrable initially deferred` dove serve per la sync; segnala FK che possono puntare a un'altra famiglia.
6. **Vincoli espliciti e nominati** (check, not null, unique); attenzione ai nomi duplicati (Postgres 16 fallisce). Check coerenti tra stato e campi (es. partita `in_corso` ⇒ primo servitore valorizzato).
7. **Sync**: ogni nuova entità sincronizzata va nei check `entity_type` di `sync_changes`/`sync_operations`/`sync_entity_snapshots`, nel `case` di `apply_sync_record`, in `list_initial_snapshot`, in `syncEntityOrder` (dopo le entità da cui dipende), in reset/cancellazione workspace. Campo `version` incrementato su ogni modifica.
8. **Sicurezza**: RLS **abilitata su ogni tabella**, comprese quelle in `private` (il SQL Editor di Supabase lo segnala); scritture sportive solo via RPC; funzioni `SECURITY DEFINER` con `search_path` fissato e che restituiscono solo il necessario; token salvati come hash SHA-256; `private` non esposto nelle API.

## Migrazioni dei dati (obbligatorie)
- Gestisci i dati già presenti: backfill con mappatura normalizzata (`lower(btrim())`), valori non riconosciuti elencati, conteggi prima/dopo uguali prima di eliminare la colonna vecchia.
- **Idempotenza**: `if not exists`, id deterministici (es. `md5(family_id || ':' || lower(btrim(name)))::uuid`) così una seconda esecuzione non crea doppioni né righe di sync aggiuntive. Lo stesso id deterministico si usa nell'upgrade Dexie.
- Le righe create/aggiornate dalla migrazione passano dal log di sync (`sync_revision` + `sync_changes`) così tutti i dispositivi le ricevono.
- I dati solo locali (partite non sincronizzate, app senza account) si convertono nell'upgrade Dexie e finiscono in coda di sync.
- Quando l'utente incolla lo schema reale del suo DB, genera lo script che lo allinea a `initial_schema.sql` facendo **solo** ciò che chiede; quando chiede un confronto, elenca le differenze per oggetto.

## Verifica (sempre)
Esegui `initial_schema.sql` + migrazione su **PGlite** nello scratchpad (con stub di `auth`, ruoli `anon`/`authenticated`), inserisci dati di prova, lancia la migrazione **due volte**, esegui le query di controllo e i test in `supabase/tests/`, riporta l'output. Errori tipici da prevenire: riferimenti a alias non visibili in subquery/lateral (`42P10`), nomi di vincoli duplicati, tabelle senza RLS.
Nel riepilogo indica esattamente quale script lanciare, in che ordine, e se è sicuro rilanciarlo.
