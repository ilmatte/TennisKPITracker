// Deployment environments of the app (PRODUCTION / TEST) and the build-time check that binds each build to the right
// Supabase project. Pure module: used by vite.config.ts (Node) and by the app (browser), so it imports nothing.
//
// The environment is chosen ONLY at build time, from VITE_APP_ENV (Vercel: Production scope = production, Preview
// scope of the `develop` branch = test; locally: .env.local = test, .env.prod.local = production). Nothing is chosen
// at runtime from the host name.

export type AppEnv = 'production' | 'test';

/**
 * Supabase project of each environment. Project refs are not secrets (they are in the public URL of every bundle):
 * keeping them in the repository lets the build refuse credentials of the other environment.
 */
export const SUPABASE_PROJECT_REFS: Readonly<Record<AppEnv, string>> = {
  production: 'iscbysjawfndadbiwbxt',
  test: 'lromrqmaysfojewmclts',
};

/** Git branch deployed by Vercel for each environment. */
export const DEPLOY_BRANCHES: Readonly<Record<AppEnv, string>> = {
  production: 'main',
  test: 'develop',
};

/** Local Vite mode of each environment: `npm run dev` (development) = TEST, `npm run dev:prod` (prod) = PRODUCTION. */
export const LOCAL_DEV_MODES: Readonly<Record<string, AppEnv>> = {
  development: 'test',
  prod: 'production',
};

export interface EnvironmentProfile {
  /** PWA name (manifest `name`, page title). */
  name: string;
  /** Home-screen label (manifest `short_name`, `apple-mobile-web-app-title`). */
  shortName: string;
  themeColor: string;
  /** IndexedDB database name. PRODUCTION keeps the historical name: changing it would hide the existing local data. */
  localDatabaseName: string;
  /** Workbox cache prefix; none on PRODUCTION, so its existing caches keep their names. */
  cacheId?: string;
  favicon: string;
  appleTouchIcon: string;
  manifestIcons: { src: string; sizes: string; type: string; purpose: string }[];
}

export const ENVIRONMENT_PROFILES: Readonly<Record<AppEnv, EnvironmentProfile>> = {
  // Must stay identical to the manifest/HTML shipped before environments existed, so the installed PWA is unchanged.
  production: {
    name: 'Tennis KPI Tracker',
    shortName: 'Tennis KPI',
    themeColor: '#0B2858',
    localDatabaseName: 'TennisKPITracker',
    favicon: '/tennis-kpi-logo.svg',
    appleTouchIcon: '/apple-touch-icon.png',
    manifestIcons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      { src: '/tennis-kpi-pwa.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
    ],
  },
  test: {
    name: 'Tennis KPI Tracker TEST',
    shortName: 'KPI TEST',
    themeColor: '#C2410C',
    localDatabaseName: 'TennisKPITracker-test',
    cacheId: 'tennis-kpi-test',
    favicon: '/tennis-kpi-pwa-test.svg',
    appleTouchIcon: '/apple-touch-icon-test.png',
    manifestIcons: [
      { src: '/icons/icon-192-test.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512-test.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      { src: '/tennis-kpi-pwa-test.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
    ],
  },
};

export function parseAppEnv(value: unknown): AppEnv | null {
  return value === 'production' || value === 'test' ? value : null;
}

/** Project ref of a Supabase URL (`https://<ref>.supabase.co`), or null when the URL has another shape. */
export function supabaseRefFromUrl(url: string): string | null {
  try {
    const { protocol, hostname, pathname } = new URL(url);
    const match = /^([a-z0-9]{20})\.supabase\.co$/.exec(hostname);
    return protocol === 'https:' && match && (pathname === '/' || pathname === '') ? match[1] : null;
  } catch {
    return null;
  }
}

/** `ref` claim of a legacy JWT anon key; null for publishable keys (`sb_publishable_…`), which carry no ref. */
export function supabaseRefFromKey(key: string): string | null {
  const parts = key.split('.');
  if (parts.length !== 3 || !parts[0].startsWith('eyJ')) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload: unknown = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
    const ref = payload && typeof payload === 'object' ? (payload as { ref?: unknown }).ref : undefined;
    return typeof ref === 'string' ? ref : null;
  } catch {
    return null;
  }
}

export interface BuildEnvironmentInput {
  /** Vite mode (`development`, `production`, `prod`, …). */
  mode: string;
  appEnv?: string;
  supabaseUrl?: string;
  supabaseKey?: string;
  /** `VERCEL` system variable: '1' on Vercel builds. */
  vercel?: string;
  /** `VERCEL_ENV` system variable: production | preview | development. */
  vercelEnv?: string;
  /** `VERCEL_GIT_COMMIT_REF` system variable: the deployed branch. */
  gitBranch?: string;
}

export class EnvironmentConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Configurazione dell'ambiente non valida:\n- ${problems.join('\n- ')}`);
    this.name = 'EnvironmentConfigError';
    this.problems = problems;
  }
}

/**
 * Checks, before Vite builds or serves, that environment, branch, mode and Supabase credentials belong together.
 * Returns the environment, or throws listing every problem: a build can never ship the other environment's project.
 */
export function checkBuildEnvironment(input: BuildEnvironmentInput): AppEnv {
  const problems: string[] = [];
  const appEnv = parseAppEnv(input.appEnv);
  const url = input.supabaseUrl?.trim() ?? '';
  const key = input.supabaseKey?.trim() ?? '';
  const onVercel = input.vercel === '1';

  if (!appEnv) problems.push(`VITE_APP_ENV vale "${input.appEnv ?? ''}": deve essere "production" o "test".`);

  const expectedLocal = LOCAL_DEV_MODES[input.mode];
  if (appEnv && expectedLocal && !onVercel && appEnv !== expectedLocal) {
    problems.push(`La modalità "${input.mode}" usa l'ambiente ${expectedLocal}, ma VITE_APP_ENV è ${appEnv}.`
      + ` Controlla ${input.mode === 'prod' ? '.env.prod.local' : '.env.local'}.`);
  }

  if (onVercel) {
    if (!url || !key) problems.push('Su Vercel VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY sono obbligatorie.');
    const vercelAppEnv: AppEnv | null = input.vercelEnv === 'production' ? 'production'
      : input.vercelEnv === 'preview' ? 'test' : null;
    if (vercelAppEnv && appEnv && appEnv !== vercelAppEnv) {
      problems.push(`Il deploy Vercel "${input.vercelEnv}" richiede VITE_APP_ENV=${vercelAppEnv}, non ${appEnv}.`);
    }
    if (vercelAppEnv && input.gitBranch && input.gitBranch !== DEPLOY_BRANCHES[vercelAppEnv]) {
      problems.push(`Il deploy Vercel "${input.vercelEnv}" è previsto solo dal branch ${DEPLOY_BRANCHES[vercelAppEnv]},`
        + ` non da ${input.gitBranch}.`);
    }
  }

  if (Boolean(url) !== Boolean(key)) {
    problems.push('VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY vanno impostate insieme (o nessuna delle due).');
  }
  if (url && appEnv) {
    const expectedRef = SUPABASE_PROJECT_REFS[appEnv];
    const urlRef = supabaseRefFromUrl(url);
    if (!urlRef) problems.push(`VITE_SUPABASE_URL non è nella forma https://<ref>.supabase.co: "${url}".`);
    else if (urlRef !== expectedRef) problems.push(otherProjectMessage('VITE_SUPABASE_URL', appEnv, urlRef));
  }
  if (key && appEnv) {
    const keyRef = supabaseRefFromKey(key);
    if (keyRef && keyRef !== SUPABASE_PROJECT_REFS[appEnv]) {
      problems.push(otherProjectMessage('VITE_SUPABASE_ANON_KEY', appEnv, keyRef));
    }
  }

  if (problems.length) throw new EnvironmentConfigError(problems);
  return appEnv as AppEnv;
}

function otherProjectMessage(variable: string, appEnv: AppEnv, foundRef: string): string {
  const owner = (Object.keys(SUPABASE_PROJECT_REFS) as AppEnv[]).find(env => SUPABASE_PROJECT_REFS[env] === foundRef);
  const found = owner ? `del progetto ${owner.toUpperCase()} (${foundRef})` : `di un progetto sconosciuto (${foundRef})`;
  return `${variable} è ${found}: l'ambiente ${appEnv} deve usare il progetto ${SUPABASE_PROJECT_REFS[appEnv]}.`;
}

export interface EnvironmentBanner {
  label: string;
  tone: 'test' | 'production-local';
}

/**
 * Band that identifies a non-production build: always on TEST; on PRODUCTION only in the local dev server
 * (`npm run dev:prod`), where unreleased code writes real data. The deployed production app shows none.
 */
export function environmentBannerFor(appEnv: AppEnv, devServer: boolean): EnvironmentBanner | null {
  if (appEnv === 'test') return { label: 'Ambiente di test', tone: 'test' };
  return devServer ? { label: 'Produzione – sviluppo locale', tone: 'production-local' } : null;
}

/** "Versione …" line of Impostazioni › Informazioni: unchanged on PRODUCTION, with environment and commit on TEST. */
export function versionLabelFor(version: string, appEnv: AppEnv, commit: string): string {
  if (appEnv !== 'test') return `Versione ${version}`;
  return commit ? `Versione ${version} · TEST · commit ${commit}` : `Versione ${version} · TEST`;
}
