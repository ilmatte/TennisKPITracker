#!/usr/bin/env node
// Run by .github/workflows/db-migrate.yml before touching a database. Fails unless the GitHub Environment of the job
// (APP_ENV: production | test), its SUPABASE_PROJECT_REF variable and its SUPABASE_DB_URL secret all point at the
// Supabase project that src/config/environment.ts assigns to that environment. Never prints the connection string.
import { SUPABASE_PROJECT_REFS, parseAppEnv } from '../src/config/environment.ts';

const appEnv = parseAppEnv(process.env.APP_ENV);
const configuredRef = process.env.SUPABASE_PROJECT_REF ?? '';
const dbUrl = process.env.SUPABASE_DB_URL ?? '';
const problems = [];

if (!appEnv) problems.push(`APP_ENV vale "${process.env.APP_ENV ?? ''}": deve essere production o test.`);
const expectedRef = appEnv ? SUPABASE_PROJECT_REFS[appEnv] : '';
if (appEnv && configuredRef !== expectedRef) {
  problems.push(`La variabile SUPABASE_PROJECT_REF dell'Environment ${appEnv} vale "${configuredRef}", atteso ${expectedRef}.`);
}
if (!dbUrl) problems.push('Il segreto SUPABASE_DB_URL è vuoto o non accessibile da questo branch.');
else if (expectedRef) {
  let user = '';
  let host = '';
  try {
    const parsed = new URL(dbUrl);
    user = decodeURIComponent(parsed.username);
    host = parsed.hostname;
  } catch {
    problems.push('SUPABASE_DB_URL non è una stringa di connessione postgresql:// valida.');
  }
  // Session pooler: user postgres.<ref>; direct connection: host db.<ref>.supabase.co.
  const urlRef = /^postgres\.([a-z0-9]{20})$/.exec(user)?.[1] ?? /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(host)?.[1];
  const otherEnv = Object.entries(SUPABASE_PROJECT_REFS).find(([, ref]) => ref === urlRef)?.[0];
  if (user && !urlRef) problems.push('SUPABASE_DB_URL non contiene il project ref (utente postgres.<ref> del Session pooler).');
  else if (urlRef && urlRef !== expectedRef) {
    problems.push(`SUPABASE_DB_URL punta al progetto ${otherEnv ? otherEnv.toUpperCase() : 'sconosciuto'} (${urlRef}),`
      + ` ma l'Environment ${appEnv} deve usare ${expectedRef}.`);
  }
}

if (problems.length) {
  console.error(`Database di destinazione NON valido:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Database di destinazione verificato: ${appEnv.toUpperCase()} (${expectedRef}).`);
