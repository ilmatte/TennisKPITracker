import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { checkBuildEnvironment, ENVIRONMENT_PROFILES, type EnvironmentProfile } from './src/config/environment.ts'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

/** Short commit of the build: Vercel's, else the local checkout's, else empty. */
function buildCommit(): string {
  const fromVercel = process.env.VERCEL_GIT_COMMIT_SHA
  if (fromVercel) return fromVercel.slice(0, 7)
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

/** Fills the environment-specific placeholders of index.html (title, iOS home-screen name and icon, theme colour). */
function environmentHtml(profile: EnvironmentProfile): Plugin {
  const values: Record<string, string> = {
    __APP_NAME__: profile.name,
    __APP_SHORT_NAME__: profile.shortName,
    __APP_THEME_COLOR__: profile.themeColor,
    __APP_FAVICON__: profile.favicon,
    __APP_TOUCH_ICON__: profile.appleTouchIcon,
  }
  return {
    name: 'tennis-kpi-environment-html',
    transformIndexHtml: {
      order: 'pre',
      handler: html => html.replace(/__APP_[A-Z_]+__/g, token => {
        if (!(token in values)) throw new Error(`index.html: segnaposto sconosciuto ${token}`)
        return values[token]
      }),
    },
  }
}

export default defineConfig(({ mode }) => {
  // Unit tests read no .env file, so they behave the same locally and in CI, and never see real credentials.
  const vitest = Boolean(process.env.VITEST)
  const env = vitest ? {} : loadEnv(mode, process.cwd(), ['VITE_', 'VERCEL'])
  const appEnv = vitest ? 'production' : checkBuildEnvironment({
    mode,
    appEnv: env.VITE_APP_ENV,
    supabaseUrl: env.VITE_SUPABASE_URL,
    supabaseKey: env.VITE_SUPABASE_ANON_KEY,
    vercel: env.VERCEL,
    vercelEnv: env.VERCEL_ENV,
    gitBranch: env.VERCEL_GIT_COMMIT_REF,
  })
  const profile = ENVIRONMENT_PROFILES[appEnv]

  return {
    envDir: vitest ? false : undefined,
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __APP_COMMIT__: JSON.stringify(vitest ? '' : buildCommit()),
    },
    plugins: [
      react(),
      environmentHtml(profile),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [profile.appleTouchIcon.slice(1)],
        manifest: {
          // Explicit id equal to the implicit one of earlier builds (start_url '/'): the installed PWA keeps its identity.
          id: '/',
          name: profile.name,
          short_name: profile.shortName,
          description: 'Live tennis scoring and KPI tracking',
          theme_color: profile.themeColor,
          background_color: '#F3F6FA',
          display: 'standalone',
          start_url: '/',
          icons: profile.manifestIcons,
        },
        workbox: {
          ...(profile.cacheId ? { cacheId: profile.cacheId } : {}),
          navigateFallback: '/index.html',
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
        }
      })
    ],
    test: { environment: 'jsdom', globals: true }
  }
})
