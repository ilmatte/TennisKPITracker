import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import EnvironmentBanner from './EnvironmentBanner';
import {
  checkBuildEnvironment,
  ENVIRONMENT_PROFILES,
  EnvironmentConfigError,
  environmentBannerFor,
  parseAppEnv,
  SUPABASE_PROJECT_REFS,
  supabaseRefFromKey,
  supabaseRefFromUrl,
  versionLabelFor,
  type BuildEnvironmentInput,
} from './environment';

const PROD_REF = SUPABASE_PROJECT_REFS.production;
const TEST_REF = SUPABASE_PROJECT_REFS.test;
const urlOf = (ref: string) => `https://${ref}.supabase.co`;
const KEY = 'sb_publishable_example';
/** Legacy anon JWT whose payload is {"ref": ref} (signature irrelevant: only the claim is read). */
const jwtFor = (ref: string) => `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ ref })).replace(/=+$/, '')}.signature`;

const vercelProduction: BuildEnvironmentInput = {
  mode: 'production', appEnv: 'production', supabaseUrl: urlOf(PROD_REF), supabaseKey: KEY,
  vercel: '1', vercelEnv: 'production', gitBranch: 'main',
};
const vercelTest: BuildEnvironmentInput = {
  mode: 'production', appEnv: 'test', supabaseUrl: urlOf(TEST_REF), supabaseKey: KEY,
  vercel: '1', vercelEnv: 'preview', gitBranch: 'develop',
};

function problemsOf(input: BuildEnvironmentInput): string[] {
  try {
    checkBuildEnvironment(input);
    return [];
  } catch (error) {
    if (error instanceof EnvironmentConfigError) return error.problems;
    throw error;
  }
}

describe('checkBuildEnvironment', () => {
  it('accepts the Vercel production build of main with the production project', () => {
    expect(checkBuildEnvironment(vercelProduction)).toBe('production');
  });

  it('accepts the Vercel preview build of develop with the test project', () => {
    expect(checkBuildEnvironment(vercelTest)).toBe('test');
  });

  it('refuses a TEST build pointing at the production project', () => {
    expect(problemsOf({ ...vercelTest, supabaseUrl: urlOf(PROD_REF) }))
      .toEqual([`VITE_SUPABASE_URL è del progetto PRODUCTION (${PROD_REF}): l'ambiente test deve usare il progetto ${TEST_REF}.`]);
  });

  it('refuses a PRODUCTION build pointing at the test project', () => {
    expect(problemsOf({ ...vercelProduction, supabaseUrl: urlOf(TEST_REF) }))
      .toEqual([`VITE_SUPABASE_URL è del progetto TEST (${TEST_REF}): l'ambiente production deve usare il progetto ${PROD_REF}.`]);
  });

  it('refuses an unknown Supabase project and a malformed URL', () => {
    expect(problemsOf({ ...vercelTest, supabaseUrl: urlOf('abcdefghijklmnopqrst') })[0]).toContain('progetto sconosciuto');
    expect(problemsOf({ ...vercelTest, supabaseUrl: 'http://localhost:54321' })[0]).toContain('non è nella forma');
    expect(problemsOf({ ...vercelTest, supabaseUrl: `${urlOf(TEST_REF)}/rest/v1` })[0]).toContain('non è nella forma');
  });

  it('refuses a legacy JWT key of the other project, accepts the right one', () => {
    expect(problemsOf({ ...vercelTest, supabaseKey: jwtFor(PROD_REF) })[0]).toContain('VITE_SUPABASE_ANON_KEY è del progetto PRODUCTION');
    expect(checkBuildEnvironment({ ...vercelTest, supabaseKey: jwtFor(TEST_REF) })).toBe('test');
  });

  it('requires VITE_APP_ENV, with a valid value', () => {
    expect(problemsOf({ ...vercelTest, appEnv: undefined })[0]).toBe('VITE_APP_ENV vale "": deve essere "production" o "test".');
    expect(problemsOf({ ...vercelTest, appEnv: 'staging' })[0]).toContain('"staging"');
  });

  it('binds the Vercel environment to VITE_APP_ENV', () => {
    expect(problemsOf({ ...vercelProduction, appEnv: 'test', supabaseUrl: urlOf(TEST_REF) }))
      .toContain('Il deploy Vercel "production" richiede VITE_APP_ENV=production, non test.');
    expect(problemsOf({ ...vercelTest, appEnv: 'production', supabaseUrl: urlOf(PROD_REF) }))
      .toContain('Il deploy Vercel "preview" richiede VITE_APP_ENV=test, non production.');
  });

  it('builds production only from main and test only from develop', () => {
    expect(problemsOf({ ...vercelProduction, gitBranch: 'develop' }))
      .toEqual(['Il deploy Vercel "production" è previsto solo dal branch main, non da develop.']);
    expect(problemsOf({ ...vercelTest, gitBranch: 'feature/x' }))
      .toEqual(['Il deploy Vercel "preview" è previsto solo dal branch develop, non da feature/x.']);
  });

  it('requires Supabase credentials on Vercel, and URL and key together everywhere', () => {
    expect(problemsOf({ ...vercelTest, supabaseUrl: '', supabaseKey: '' }))
      .toEqual(['Su Vercel VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY sono obbligatorie.']);
    expect(problemsOf({ mode: 'development', appEnv: 'test', supabaseUrl: urlOf(TEST_REF) }))
      .toEqual(['VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY vanno impostate insieme (o nessuna delle due).']);
  });

  it('allows a local build without Supabase (offline-only app), e.g. in CI', () => {
    expect(checkBuildEnvironment({ mode: 'production', appEnv: 'test' })).toBe('test');
  });

  it('runs `npm run dev` only on TEST and `npm run dev:prod` only on PRODUCTION', () => {
    expect(checkBuildEnvironment({ mode: 'development', appEnv: 'test', supabaseUrl: urlOf(TEST_REF), supabaseKey: KEY })).toBe('test');
    expect(checkBuildEnvironment({ mode: 'prod', appEnv: 'production', supabaseUrl: urlOf(PROD_REF), supabaseKey: KEY })).toBe('production');
    expect(problemsOf({ mode: 'development', appEnv: 'production', supabaseUrl: urlOf(PROD_REF), supabaseKey: KEY }))
      .toEqual(['La modalità "development" usa l\'ambiente test, ma VITE_APP_ENV è production. Controlla .env.local.']);
    expect(problemsOf({ mode: 'prod', appEnv: 'test', supabaseUrl: urlOf(TEST_REF), supabaseKey: KEY }))
      .toEqual(['La modalità "prod" usa l\'ambiente production, ma VITE_APP_ENV è test. Controlla .env.prod.local.']);
  });

  it('lists every problem at once', () => {
    expect(problemsOf({ ...vercelTest, appEnv: 'production', gitBranch: 'main', supabaseUrl: urlOf(TEST_REF) })).toHaveLength(3);
  });
});

describe('environment helpers', () => {
  it('parses only the two known environments', () => {
    expect(parseAppEnv('production')).toBe('production');
    expect(parseAppEnv('test')).toBe('test');
    expect(parseAppEnv('Production')).toBeNull();
    expect(parseAppEnv(undefined)).toBeNull();
  });

  it('reads the project ref from URL and legacy key', () => {
    expect(supabaseRefFromUrl(`${urlOf(TEST_REF)}/`)).toBe(TEST_REF);
    expect(supabaseRefFromUrl('not a url')).toBeNull();
    expect(supabaseRefFromKey(jwtFor(PROD_REF))).toBe(PROD_REF);
    expect(supabaseRefFromKey(KEY)).toBeNull();
  });

  it('keeps the production profile identical to the pre-environment app', () => {
    expect(ENVIRONMENT_PROFILES.production).toMatchObject({
      name: 'Tennis KPI Tracker', shortName: 'Tennis KPI', themeColor: '#0B2858', localDatabaseName: 'TennisKPITracker',
      favicon: '/tennis-kpi-logo.svg', appleTouchIcon: '/apple-touch-icon.png',
    });
    expect(ENVIRONMENT_PROFILES.production.cacheId).toBeUndefined();
  });

  it('gives TEST its own name, database and cache', () => {
    const { production, test } = ENVIRONMENT_PROFILES;
    expect(test.name).not.toBe(production.name);
    expect(test.shortName).not.toBe(production.shortName);
    expect(test.localDatabaseName).not.toBe(production.localDatabaseName);
    expect(test.cacheId).toBeTruthy();
  });

  it('labels the version with environment and commit only on TEST', () => {
    expect(versionLabelFor('2.1.4', 'production', 'abc1234')).toBe('Versione 2.1.4');
    expect(versionLabelFor('2.1.4', 'test', 'abc1234')).toBe('Versione 2.1.4 · TEST · commit abc1234');
    expect(versionLabelFor('2.1.4', 'test', '')).toBe('Versione 2.1.4 · TEST');
  });
});

describe('EnvironmentBanner', () => {
  it('is shown on TEST and on the local production dev server, never on the deployed production app', () => {
    expect(environmentBannerFor('test', false)).toEqual({ label: 'Ambiente di test', tone: 'test' });
    expect(environmentBannerFor('production', true)).toEqual({ label: 'Produzione – sviluppo locale', tone: 'production-local' });
    expect(environmentBannerFor('production', false)).toBeNull();
  });

  it('renders the band as a note, or nothing', () => {
    const { container, rerender } = render(<EnvironmentBanner banner={environmentBannerFor('test', false)} />);
    expect(screen.getByRole('note')).toHaveTextContent('Ambiente di test');
    expect(screen.getByRole('note')).toHaveClass('env-banner--test');
    rerender(<EnvironmentBanner banner={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
