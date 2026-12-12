# Tennis KPI Tracker

## Regole di conteggio del punteggio

Le opzioni si scelgono quando si crea la partita. Il motore applica le stesse impostazioni anche modificando una partita esistente.

### Formato e vittoria della partita

- **Al meglio dei 3 set:** vince chi conquista 2 set. Se è selezionato **Normale**, il terzo set è un set ordinario; con **Super tie-break**, il terzo set è sostituito da un super tie-break decisivo.
- **Al meglio dei 5 set:** vince chi conquista 3 set e il match si arresta al raggiungimento di 3 set vinti. Se il set decisivo è **Normale**, anche il quinto è ordinario. Se è selezionato **Super tie-break**, il quinto set resta ordinario e il tie-break previsto alla fine del set diventa un super tie-break.
- Dopo che un giocatore ha raggiunto il numero di set necessario, non è possibile registrare altri punti.

### Set ordinari

- **Set a 6 game** (opzione “Set brevi” disattivata): vince chi arriva ad almeno 6 game con 2 game di vantaggio. Sul 6-6 si gioca un tie-break.
- **Set a 4 game:** vince chi arriva ad almeno 4 game con 2 game di vantaggio, oppure vince il tie-break previsto dalla soglia selezionata.
- Per i set a 4 game si può scegliere se giocare il tie-break sul 3-3 o continuare con vantaggio fino al 4-4. La scelta predefinita è 3-3.
- Il tie-break ordinario si gioca a 7 o 10 punti (predefinito 7), con almeno 2 punti di scarto. Il vincitore del tie-break vince il set.
- Nel set decisivo al meglio dei 5 con **Super tie-break**, il super tie-break sostituisce il tie-break ordinario alla soglia prevista (3-3 nei set brevi, 6-6 nei set a 6 game). Il suo target predefinito è 10, sempre con 2 punti di scarto.
- Il super tie-break decisivo al meglio dei 3 sostituisce l’intero terzo set e usa lo stesso target configurato per il super tie-break.

I target dei tie-break sono modificabili nella schermata di modifica della partita. La creazione usa 7 e 10 come valori predefiniti.

### Configurazioni non esposte nella creazione

La schermata di creazione usa 4 game, tie-break sul 3-3, target tie-break 7 e target super tie-break 10 come valori predefiniti. Entrambi i target si possono impostare solo a 7 o 10 punti, sia in creazione sia dall’editor durante la partita. Anche game per set, soglia del tie-break e punto secco restano modificabili durante la partita. In ogni tie-break servono almeno 2 punti di vantaggio.

## Regole di alternanza del servizio

- Il primo battitore è quello selezionato in creazione. Nei game normali ciascun giocatore serve per un game intero e i battitori si alternano dopo ogni game. L’alternanza continua tra i set senza ripartire da capo.
- Nel tie-break e nel super tie-break, chi inizia serve il primo punto; l’avversario serve i due successivi. Da lì ciascun giocatore serve per due punti, alternandosi fino alla fine. Il target configurato deve essere raggiunto con almeno 2 punti di vantaggio.
- Il primo battitore del tie-break riceve nel primo game del set successivo: quindi serve il giocatore che non ha iniziato il tie-break. Il servizio del primo punto di ogni game viene registrato insieme al punto; il primo battitore della partita resta salvato nella configurazione del match. Questi dati consentono di ricostruire l’alternanza anche dopo la chiusura e riapertura dell’app.
- I super tie-break decisivi terminano la partita, quindi non hanno un game successivo.
- Nei tie-break e nei super tie-break si cambia campo dopo ogni 6 punti. Nei game normali il cambio campo segue la regola dei game dispari: dopo il primo game e poi dopo ogni ulteriore numero dispari di game. Il tracker mostra un promemoria al momento del cambio.

Local-first tennis match tracking PWA built with React, TypeScript, Vite, Dexie/IndexedDB, Supabase Auth, and Supabase PostgreSQL.

## Local development

```sh
npm install
npm run dev        # TEST project, http://localhost:5173 (.env.local)
npm run dev:prod   # PRODUCTION project, http://localhost:5174 (.env.prod.local) – writes REAL data
npm test
npm run build
```

Copy `.env.example` to `.env.local` (TEST values, `VITE_APP_ENV=test`) and to `.env.prod.local` (PRODUCTION values, `VITE_APP_ENV=production`); both are git-ignored. `npm run dev:prod` shows a red «Produzione – sviluppo locale» band: use it only to reproduce a production problem, since unreleased code syncs to every device of the family. The two ports are two browser origins, so local TEST and PRODUCTION never share localStorage, sessions or IndexedDB (whose name also differs per environment).

The app remains usable without signing in or connecting to the internet. To enable Google sign-in and shared-family management, set `VITE_APP_ENV`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable/anon key) in the local env files and in the Vercel environments (see [Environments and deployment](#environments-and-deployment)). Google OAuth credentials belong in Supabase Auth configuration. Never put a Google client secret or Supabase `service_role` key in frontend code or environment variables.

## Supabase database setup

`supabase/initial_schema.sql` is the single, consolidated schema script. It defines families, members, one-time email invitations, family-scoped sporting records (players, clubs, tournaments, matches, sets, games, points), the `point_types` and `player_age_categories` reference tables, RLS policies, family-management functions and the cross-device sync protocol (ordered per-family change log and version-checked write/read RPCs; authenticated users have no direct write access to sporting tables). The script is delivered for manual review and is never run by the app or build. If `pgcrypto` is absent, it installs it in `extensions`; if it already exists elsewhere, the schema uses its actual namespace without moving the extension. The `private` schema contains RLS helper functions and must not be added to Supabase's exposed API schemas.

For a **new, empty** Supabase project, run `initial_schema.sql` once in the Supabase SQL Editor.

The script replaces every earlier incremental migration: set-format options, `points.won`, `points.serving`, `point_types`, removal of the point error-detail fields, `player_age_categories`, removal of `players.category`, `matches.opponent_category` and the match snapshots of the player's name and category, the `clubs` table (formerly `002_clubs.sql`), and the `tournaments` table with `matches.tournament_id` replacing the free-text `matches.tournament` column (formerly `003_tournaments.sql`), the tournament status (formerly `migrations/20261127_tournament_status.sql`) and the `statuses` reference table with `tournaments.status_id` and `matches.status_id` replacing their text `status` columns (formerly `migrations/20261127_unified_statuses.sql`). For the last four, running the script on an empty database gives the same schema as running its earlier version followed by those scripts in that order: every table, column (and column order), constraint, index, policy, privilege, reference row and sync function they define is identical to the script's own (checked by comparing the SQL definitions, not on a live database), so a project that applied them needs no action. For the earlier migrations, a project that already applied all of them has exactly the same schema as one created from the script — verified by comparing the PostgreSQL catalog (columns and their order, constraints, indexes, policies, functions, privileges, RLS, reference rows) of both databases — so it needs no action. A project at an older schema version has no upgrade script in the repository any more: the removed migrations are available in the git history.

Reference tables (read-only for signed-in users, not synchronized; their ids are mirrored by the app and must never be renumbered):

- `point_types` (`src/features/scoring/pointTypes.ts`): `1` double_fault, `2` free_error, `3` lose, `4` win, `5` ace, `6` great_shot. Like `points.won` (my player won the point) and `points.serving` (my player served it), every point type refers to my player.
- `statuses` (`src/features/statuses/statuses.ts`): the statuses of tournaments and matches, `1` upcoming (In programma, tournaments only), `2` in_progress (In corso), `3` completed (Concluso / Conclusa). Each status has a masculine and a feminine label, because Italian adjectives agree with the noun: the app knows that a tournament is masculine and a match feminine, and `statusLabel(statusId, 'tournament' | 'match')` returns the agreeing form ("torneo concluso", "partita conclusa"). A database check keeps matches to statuses `2` and `3`.
- `player_age_categories` (`src/features/players/ageCategories.ts`): the FITP age categories U12, U14, U16, U18, Open and Over 30 … Over 80, with their age thresholds (`min_age` inclusive, `max_age` exclusive) and how the age is measured (`january_1`: years completed on 1 January of the sporting year, for youth categories and Open; `calendar_year`: age reached during the year, for veterans). The veterans categories are currently inactive (`is_active = false`), so adult players are attributed to Open. A player's age category is not stored: it is computed from `players.birth_date`, independently from the FITP technical ranking (`players.ranking`).

Matches store the player's id only: the player's name is read from `players` through `matches.player_id`, so renaming a player changes the name shown in all of their matches. `matches.player_ranking_snapshot` keeps the ranking at the time the match was created.

Configure Google as an enabled Supabase Auth provider and allow the app's redirect URL, in each project: TEST allows `https://tennis-kpi-tracker-test.vercel.app/` and `http://localhost:5173/`, PRODUCTION allows `https://tennis-kpi-tracker.vercel.app/` and `http://localhost:5174/`. Only a family owner can create invitations. Invitations use a random one-time token; only its SHA-256 hash is stored in PostgreSQL, and the token expires after seven days. In Settings → Condivisioni the owner sees the family members (and can revoke them), creates an invitation for an email address and sends its link with the device share sheet (`navigator.share`: WhatsApp, Mail, Messages…) or copies it; the database never sends email. The link (`/#invite=<token>`) is shown only once: pending invitations can be renewed (a new invitation replaces the pending ones for the same address) or cancelled through the `list_family_invitations` and `revoke_family_invitation` RPCs, which never return the token hash. Acceptance requires a signed-in account with a confirmed email matching the invitation.

## Read-only shares of statistics and KPIs

Separate from the family / Collaboratore model (whose tables, functions and policies are unchanged), the end-of-match statistics, the KPIs of one match and the KPI trend over 5 / 10 / all matches can be shared read-only from the Condividi button of those screens. Schema: `supabase/migrations/20261209_shares.sql` (also appended to `initial_schema.sql`); tests: `supabase/tests/shares_access.sql`.

- **Public link** (`/#share=<token>`): anyone with the link, signed in or not, until a mandatory expiry (24 hours, 7 days, 30 days or a date within a year) or until it is revoked. The token is 32 random bytes generated by the server; only its SHA-256 hash is stored, and the link can be copied again only on the device that created it. The link opens a standalone viewer (`src/PublicShareEntry.tsx`) that never opens the local database nor starts the sync, adds `noindex` and `no-referrer`, and reads through `get_shared_resource_by_token`, rate limited per client (hashed IP, at most 60 reads and 10 unknown tokens a minute).
- **Email share** (`/#shared=<id>`): one Google account, compared lower + trim with the confirmed email of the JWT, until it is revoked or an optional expiry. The recipient reads it through `get_shared_resource_for_me` and finds it in Condivisi con me (`/condivisi`); an account with no data of its own lands there after signing in. No email is sent by the server: the creator copies the link or uses the share sheet.
- `shares.resource_params` freezes the shared matches and the reference matches of the KPIs (the last 10 when the share was created), the player and the filters, so a link never picks up newer matches. The data of those matches are read live, so a later correction shows. Only data already synchronized can be shared.
- The read functions are `SECURITY DEFINER`: they check token or email, expiry and revocation and return only that resource (player name and ranking, its matches and points, tournament names, KPI thresholds). Anonymous users have no access to any table; recipients read only their own share rows.
- The family owner can always share and allows or stops Collaboratori from sharing in Impostazioni › Condivisioni (`share_permissions`). Stopping a Collaboratore, or removing them from the family, makes their shares stop working. Condivisioni lists the shares (Attive, Scadute, Revocate) with copy and revoke: all of the family's shares for the owner, their own for a Collaboratore.

## Local database and privacy

Dexie uses a single schema version (`src/db/database.ts`) whose stores mirror the Supabase tables: the sport records have the same fields as the corresponding PostgreSQL rows, so sync sends records without any conversion. IndexedDB cannot index boolean values, so fields such as `points.won` and `points.serving` are stored but not indexed. The schema also contains the local-only `syncQueue`, `syncMetadata` and `syncConflicts` stores. The `point_types` and `player_age_categories` reference stores are written every time the database opens; the write is keyed by id, so it never creates duplicates.

The schema version number is 10, the last version that shipped with step-by-step migrations: browsers refuse to open a database with a lower version than the one already stored on the device, so the number cannot go back. The step-by-step upgrades were removed; a device whose local database is older than version 10 opens with the current stores and reference data, but its existing records are not converted. Later schema changes add their own versions: `version(11)` adds the `clubs` store, `version(12)` the `tournaments` store and the `matches.tournament_id` index, and removes the free-text `tournament` field from local matches, `version(13)` gives tournaments their text status, and `version(14)` adds the `statuses` reference store and converts the text status of local tournaments and matches to `status_id`; each further change adds a new version. Records with the text status that still arrive from older backups or from the server are converted the same way. JSON backups written with the older point fields (backup version 2) are still converted on restore.

The app automatically creates and reuses one technical local workspace. It remains usable without signing in. Google login alone neither creates a remote family nor activates sync; the user must explicitly activate sync in Settings. A member accepting an invitation is associated with that existing remote family and downloads its data if the local device has no independent sports records. If it does have local sports data, automatic association/download is paused and the app records a needs-attention state instead of merging or overwriting anything.

Players, matches, sets, games, and points keep their UUIDs. A persistent local mapping relates the local workspace UUID to the remote family UUID, authenticated user, and role. Sports rows retain the local family UUID in Dexie; remote requests translate it through that mapping. Local records and queue operations remain transactionally stored. Upload is ordered by foreign-key dependency, tombstones are upserted, initial downloads are paginated/checkpointed, and incremental downloads use the server change log. Concurrent edits are saved as local conflicts; neither version silently overwrites the other.

The synchronization implementation and SQL migration are not a substitute for production verification. PostgreSQL concurrency, RPC privileges, and RLS have not been exercised against a live or isolated Supabase instance. Do not activate sync until the reviewed SQL migration has been applied to the intended Supabase project. No remote project is modified by this repository change.

Family owners can revoke member access and delete a family. RLS restricts remote family and sporting-data access to current members; application users never receive an elevated service-role credential.

## Il campo `version` e i conflitti di sincronizzazione

Tutte le tabelle sincronizzate (`players`, `matches`, `sets`, `games`, `points`) hanno un campo `version`: è un **contatore delle modifiche** del record. Non ha un significato tennistico; serve alla sincronizzazione per capire se due dispositivi hanno modificato lo stesso record nello stesso momento.

- Un record nuovo nasce con `version = 1`. Ogni modifica, compresa l’eliminazione logica (`deleted = true`), incrementa il numero di 1 (`updated()` in `src/db/sportsMutations.ts`).
- Quando l’app invia una modifica a Supabase, manda il record insieme alla **versione di base**, cioè la versione da cui è partita la modifica.
- La funzione di sincronizzazione su Supabase confronta la versione di base con quella salvata:
  - se **coincidono**, nessun altro ha modificato il record nel frattempo: la modifica viene applicata e il server assegna la versione successiva;
  - se **non coincidono**, un altro dispositivo ha modificato lo stesso record nel frattempo: il server non sovrascrive nulla e segnala un **conflitto**, che si risolve in Impostazioni scegliendo quale versione tenere.
- In ricezione, un dispositivo ignora le modifiche con versione uguale o più vecchia di quella che ha già (`src/sync/syncEngine.ts`), così una modifica vecchia non sovrascrive mai una più recente.

Esempio: il punto 3 è alla versione 2 su due telefoni, A e B. A cambia il battitore (versione 3) e si sincronizza: Supabase ora ha la versione 3. B, ancora offline, cambia il numero di colpi partendo dalla versione 2. Quando B si sincronizza dichiara “parto dalla 2”, ma Supabase ha la 3: viene segnalato un conflitto invece di perdere silenziosamente la modifica di A.

## App version

The version lives in `package.json` (`MAJOR.MINOR.PATCH`); Vite exposes it as `__APP_VERSION__` and Settings → Informazioni shows it.

- **Patch: automatic.** The versioned pre-commit hook (`.githooks/pre-commit` → `scripts/bump-version.mjs`) increments it, in `package.json` and `package-lock.json`, in every commit that changes `src/`, `supabase/` (database schema and migrations), `public/`, `index.html`, `vite.config.ts` or `tsconfig*.json`. Commits touching only docs or tooling keep the version.
- **Major / minor: manual.** Run `npm run version:minor` or `npm run version:major` (patch goes back to 0) and commit: a commit whose version already differs from `HEAD` is not bumped again.
- `npm install` enables the hook (`prepare` sets `core.hooksPath` to `.githooks`). `git commit --no-verify` skips it, and `git commit --amend` with code changes bumps the patch once more.

## Environments and deployment

Two fully separate environments share the repository and the Vercel project:

| | PRODUCTION | TEST |
|---|---|---|
| Git branch | `main` | `develop` |
| URL | https://tennis-kpi-tracker.vercel.app | https://tennis-kpi-tracker-test.vercel.app |
| Vercel scope | Production | Preview, branch `develop` |
| Supabase project ref | `iscbysjawfndadbiwbxt` | `lromrqmaysfojewmclts` |
| PWA name / home-screen label | Tennis KPI Tracker / Tennis KPI | Tennis KPI Tracker TEST / KPI TEST (orange icon) |
| IndexedDB | `TennisKPITracker` | `TennisKPITracker-test` |
| GitHub Environment (migrations) | `production` (branch `main`, manual approval) | `test` (branch `develop`) |

**The environment is fixed at build time** by `VITE_APP_ENV` and never chosen at runtime from the host name. `src/config/environment.ts` holds the project ref of each environment; `vite.config.ts` calls `checkBuildEnvironment` and refuses to build or serve when environment, Vercel scope, branch, local mode and Supabase URL (and the `ref` of a legacy JWT key) do not belong together, listing every problem. A TEST build therefore cannot ship the PRODUCTION project, and vice versa. Each environment has its own origin, so service worker, caches, IndexedDB, localStorage and the Supabase session are never shared, and the two PWAs can be installed side by side. TEST shows an orange «Ambiente di test» band and, in Impostazioni › Informazioni, «Versione x.y.z · TEST · commit abc1234»; the deployed production app looks exactly as before (its manifest only gains the explicit `id: '/'`, equal to the implicit one).

Vercel variables (all `VITE_*` values are public: never put a `service_role`/secret key or a database password there):

| Variable | Production scope | Preview scope, branch `develop` |
|---|---|---|
| `VITE_APP_ENV` | `production` | `test` |
| `VITE_SUPABASE_URL` | `https://iscbysjawfndadbiwbxt.supabase.co` | `https://lromrqmaysfojewmclts.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | production publishable key | test publishable key |

`vercel.json` (`ignoreCommand`) builds only `main` and `develop`; deployment protection must be off for previews, or the TEST PWA cannot load its manifest and service worker.

Release flow: work on `develop` (push → TEST is redeployed), then open a pull request `develop` → `main` with CI green and merge (→ PRODUCTION is redeployed). Hotfixes made on `main` must be merged back into `develop`. CI (`.github/workflows/ci.yml`) runs type check, lint, unit tests and an offline build on every pull request and push to both branches.

### Schema migrations

`supabase/initial_schema.sql` stays the consolidated script for a new project. Changes to an existing database are files in `supabase/migrations/` named `<version>_<name>.sql`, where the version is a timestamp `AAAAMMGGHHMM` (unique: two migrations of the same day need different times; `20261209_shares.sql` predates this rule). Every migration is also reflected in `initial_schema.sql`, as before.

`.github/workflows/db-migrate.yml` applies them with the Supabase CLI (`supabase db push`, applied versions recorded in `supabase_migrations.schema_migrations`):

- push to `develop` touching `supabase/migrations/` → TEST, automatically, then `supabase/tests/*.sql` on TEST (each file runs in a rolled-back transaction; they need test accounts in TEST: two families with their owners, a Collaboratore and a recipient with a confirmed email, otherwise they stop with a message saying what is missing);
- merge into `main` → PRODUCTION, after approval in GitHub → Actions → *Review deployments*. Vercel publishes the new frontend meanwhile: every migration must keep working with the previous frontend (expand/contract), so a migration that adds a column ships before the code that uses it;
- manual run (Actions → Migrazioni DB → Run workflow): `dry-run`, `push`, or `baseline` (marks versions already applied by hand as applied, e.g. `20261209` on a project created from `initial_schema.sql`).

Each job sees only the `SUPABASE_DB_URL` secret (Session pooler connection string) of its own GitHub Environment, and `scripts/check-db-target.mjs` stops it if that secret or the `SUPABASE_PROJECT_REF` variable belongs to the other project.

## iPhone installation

Open https://tennis-kpi-tracker.vercel.app (PRODUCTION) or https://tennis-kpi-tracker-test.vercel.app (TEST) in Safari, choose Share, then Add to Home Screen. Both can be installed at the same time: each keeps its own data. iOS fixes name and icon at installation time, so reinstall a PWA if they change. The PWA caches app resources and uses IndexedDB for local match data.

## Data safety

- IndexedDB is the operational store; scoring and KPI features remain available offline.
- Match snapshots remain independent from later player-profile changes.
- Family deletion removes local cached family records on the device performing the deletion; remote deletion cascades through that family's data.
- JSON backups are version 3 and scoped to the active family; they include clubs and tournaments (backups without them are still accepted). Restore also accepts version 2 backups and converts their points to the current point fields.
- Sync activation is explicit; when enabled, the app syncs on startup, foreground/connection restoration, local queued changes, or manual request. iOS background sync is not assumed.
