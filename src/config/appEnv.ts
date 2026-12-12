import { ENVIRONMENT_PROFILES, environmentBannerFor, parseAppEnv, versionLabelFor, type AppEnv } from './environment';

/**
 * Environment of this bundle, fixed at build time from VITE_APP_ENV (checked against the Supabase project by
 * vite.config.ts). Only the unit tests run without it: they get the PRODUCTION profile, the app's historical defaults.
 */
export const APP_ENV: AppEnv = parseAppEnv(import.meta.env.VITE_APP_ENV) ?? 'production';
export const ENVIRONMENT = ENVIRONMENT_PROFILES[APP_ENV];
export const IS_TEST_ENV = APP_ENV === 'test';
export const ENVIRONMENT_BANNER = environmentBannerFor(APP_ENV, import.meta.env.DEV);
export const VERSION_LABEL = versionLabelFor(__APP_VERSION__, APP_ENV, __APP_COMMIT__);
