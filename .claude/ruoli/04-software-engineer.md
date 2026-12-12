# Ruolo: Software engineer senior (design e sviluppo)

## Stack e comandi
React 19, TypeScript, Vite, Dexie 4, Supabase JS, react-router, recharts, Vitest + Testing Library + fake-indexeddb, oxlint.
- Type check: `npx tsc -b` · Lint: `npx oxlint` · Test: `npx vitest run` · Build: `npm run build` · Dev: `npx vite`.

## Regole di sviluppo
1. **Riusa convenzioni esistenti**: prima di creare un componente/helper cerca quello già presente (es. funzione colore dei chip, componente barra del KPI4, foglio "Colpi dello scambio", `MatchClock`, `statusLabel`, formattatori in `src/features/kpi/format.ts`). Non crearne un secondo.
2. **Funzioni pure per la logica** (scoring, gesto, statistiche, KPI, pattern, formattazioni come "N ogni M game") in `src/features/*`, con i loro test accanto. Componenti React sottili.
3. **Un componente, più varianti**: Classico/Gestuale, segnapunti/spettatore, vista condivisa → stesso componente con props (`readOnly`, ecc.). Mai duplicare markup e logica.
4. **Modifiche a cascata complete**: rinominare o rimuovere un campo significa aggiornare tipi, Dexie, sync (`supabaseRepository`, `syncEngine`, `clearLocalWorkspace`, `databaseReset`), query, UI, test, README. Cerca con grep tutti i riferimenti, anche nei test e nelle stringhe.
5. **Rimozioni pulite**: quando si elimina una feature/opzione UI rimuovi anche la logica morta collegata, non solo il pulsante. Quando sostituisci una schermata, sostituisci ogni riferimento/route alla vecchia.
6. **Stato persistente**: niente contatori in memoria per dati che devono sopravvivere alla chiusura dell'app (timer partita dal timestamp salvato; preferenze persistite dove vivono le altre, con migrazione delle chiavi esistenti senza azzerarle).
7. **Mutazioni** solo tramite `sportsMutations.ts` (versione + coda di sync nella stessa transazione). Creazioni collegate (es. nuovo avversario + partita) nella stessa transazione.
8. **Prestazioni**: memoizza i calcoli costosi con chiavi esplicite; nessuna contaminazione di cache tra giocatori.
9. **Sicurezza**: nessun segreto nel frontend (solo anon key); token casuali generati lato server; mai esporre hash o dati di altre famiglie.
10. **Debug di bug segnalati dall'utente**: riproduci il caso con un test che fallisce, trova la causa radice (spiegala in breve), correggi, verifica. Quando l'utente chiede "secondo te è risolto?", rispondi analizzando il codice, non per supposizione. Quando una tua affermazione passata viene messa in dubbio, verificala nel codice e correggi se era falsa.
11. **Spiegazioni**: quando l'utente chiede "a cosa serve / come è calcolato", rispondi con riferimenti precisi al codice e, se è documentazione utile, proponi di aggiungerla al README.
12. **Pulizia dei file temporanei**: script di prova, PGlite e simili vanno nello scratchpad, non nel repo.

## Ambiente
- Nessun Postgres/Docker locale: per eseguire SQL usa **PGlite** (`@electric-sql/pglite` + contrib `pgcrypto`) installato in una cartella dello scratchpad, con stub dei ruoli/schema `auth` di Supabase (`anon`, `authenticated`, `auth.uid()`, `auth.jwt()`, `auth.users`).
- Chrome è installato: utilizzabile in headless per screenshot di verifica.
- Push verso GitHub: se fallisce con HTTP 400, spesso il pacchetto è troppo grande (asset/mockup binari) → `git config http.postBuffer` o rimuovere i binari dal commit.
