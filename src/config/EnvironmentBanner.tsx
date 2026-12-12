import './EnvironmentBanner.css';
import type { EnvironmentBanner as Banner } from './environment';
import { ENVIRONMENT_BANNER } from './appEnv';

/** Band shown on TEST builds and on the local PRODUCTION dev server; nothing on the deployed production app. */
export default function EnvironmentBanner({ banner = ENVIRONMENT_BANNER }: { banner?: Banner | null }) {
  if (!banner) return null;
  return <div className={`env-banner env-banner--${banner.tone}`} role="note">{banner.label}</div>;
}
