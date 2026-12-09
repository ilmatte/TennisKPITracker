import { normalizeEmail } from '../families/sharingState';
import type { ShareDraft, ShareResourceType, ShareRow, ShareState, ShareSummary, ShareWindow } from './types';

/** Pure helpers of the read-only shares: links, expiry, labels and grouping. */

/* Links ----------------------------------------------------------------------------------------------------------- */

/** Public link: the token travels in the hash, so it never reaches a server log or a Referer (like the invitations). */
export function buildPublicShareLink(token: string, origin = window.location.origin, basePath = import.meta.env.BASE_URL): string {
  const url = new URL(basePath || '/', origin);
  url.hash = `share=${encodeURIComponent(token)}`;
  return url.toString();
}

/** Link of an email share: only the id, which is not a secret (the account's email is the authorization). */
export function buildEmailShareLink(shareId: string, origin = window.location.origin, basePath = import.meta.env.BASE_URL): string {
  const url = new URL(basePath || '/', origin);
  url.hash = `shared=${encodeURIComponent(shareId)}`;
  return url.toString();
}

/** Token of a public link (`#share=<token>`), or null. */
export function shareTokenFromHash(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('share') || null;
}

/** Id of an email share link (`#shared=<id>`), or null. */
export function sharedIdFromHash(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('shared') || null;
}

/* Expiry ---------------------------------------------------------------------------------------------------------- */

export type ExpiryChoice = '24h' | '7d' | '30d' | 'custom';

export const EXPIRY_OPTIONS: { value: ExpiryChoice; label: string }[] = [
  { value: '24h', label: '24 ore' },
  { value: '7d', label: '7 giorni' },
  { value: '30d', label: '30 giorni' },
  { value: 'custom', label: 'Data' },
];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The server accepts expiries up to 366 days ahead: the app offers one year. */
export const MAX_EXPIRY_DAYS = 365;

/** Local calendar date (YYYY-MM-DD) of a moment, for the min / max of the date field. */
export function isoDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export type ExpiryResult = { ok: true; expiresAt: string } | { ok: false; error: string };

/** Expiry of the choice: a preset from now, or the end (23:59) of the chosen day. */
export function computeExpiry(choice: ExpiryChoice, customDay: string, now = new Date()): ExpiryResult {
  if (choice !== 'custom') {
    const span = choice === '24h' ? DAY : choice === '7d' ? 7 * DAY : 30 * DAY;
    return { ok: true, expiresAt: new Date(now.getTime() + span).toISOString() };
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(customDay);
  if (!match) return { ok: false, error: 'Scegli la data di scadenza.' };
  const end = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 0, 0);
  if (Number.isNaN(end.getTime()) || isoDay(end) !== customDay) return { ok: false, error: 'Data non valida.' };
  if (end.getTime() <= now.getTime() + HOUR) return { ok: false, error: 'La scadenza deve essere nel futuro.' };
  if (end.getTime() > now.getTime() + MAX_EXPIRY_DAYS * DAY) return { ok: false, error: 'La scadenza può essere al massimo tra un anno.' };
  return { ok: true, expiresAt: end.toISOString() };
}

/* Email ----------------------------------------------------------------------------------------------------------- */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface ShareEmailCheck {
  normalized: string;
  valid: boolean;
  /** The address of the signed-in account: sharing with yourself is refused. */
  self: boolean;
  canCreate: boolean;
}

export function checkShareEmail(value: string, ownEmail: string | null | undefined): ShareEmailCheck {
  const normalized = normalizeEmail(value);
  const valid = EMAIL_PATTERN.test(normalized);
  const self = valid && Boolean(ownEmail) && normalizeEmail(ownEmail ?? '') === normalized;
  return { normalized, valid, self, canCreate: valid && !self };
}

/** Error under the email field: an incomplete address only once the field has been left. */
export function shareEmailError(check: ShareEmailCheck, touched: boolean): string | null {
  if (!check.normalized) return null;
  if (check.self) return 'È l’email del tuo account: indica quella della persona con cui vuoi condividere.';
  if (!check.valid && touched) return 'Controlla l’indirizzo: sembra incompleto.';
  return null;
}

/* Labels ---------------------------------------------------------------------------------------------------------- */

export const RESOURCE_LABELS: Record<ShareResourceType, string> = {
  match_stats: 'Statistiche partita',
  match_kpi: 'KPI partita',
  kpi_trend: 'Andamento KPI',
};

export function windowLabel(n: ShareWindow | null | undefined, count: number): string {
  if (n === 5 || n === 10) return `Ultime ${n}`;
  return `Tutte (${count})`;
}

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

/** "12 dic 2026" from a calendar date (YYYY-MM-DD) or a timestamp. */
export function formatShareDay(value: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(day.getTime())) return '';
  return `${day.getDate()} ${MONTHS[day.getMonth()]} ${day.getFullYear()}`;
}

/** "12 dic 2026, 18:30". */
export function formatShareMoment(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${formatShareDay(value)}, ${date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
}

/** What is shared, in one line: "Marco Rossi · vs Bianchi · 12 dic 2026" or "Marco Rossi · Ultime 5 (5 partite)". */
export function describeResource(type: ShareResourceType, summary: ShareSummary): string {
  const player = summary.player_name || 'Giocatore';
  if (type === 'kpi_trend') {
    const count = summary.match_count;
    return `${player} · ${windowLabel(summary.n, count)} · ${count} ${count === 1 ? 'partita' : 'partite'}`;
  }
  const match = [summary.opponent ? `vs ${summary.opponent}` : null, summary.match_date ? formatShareDay(summary.match_date) : null]
    .filter(Boolean).join(' · ');
  return match ? `${player} · ${match}` : player;
}

/** Text of the read-only banner. */
export function readOnlyBannerText(sharedBy: string | null | undefined, expiresAt: string | null | undefined): string {
  const parts = ['Sola lettura', `condiviso da ${sharedBy?.trim() || 'un utente'}`];
  if (expiresAt) parts.push(`scade il ${formatShareMoment(expiresAt)}`);
  return parts.join(' · ');
}

/** Message of the system share sheet. */
export function shareMessage(draft: Pick<ShareDraft, 'resourceType' | 'summary'>, mode: 'link' | 'email', email?: string | null): string {
  const what = `${RESOURCE_LABELS[draft.resourceType]} di ${describeResource(draft.resourceType, draft.summary)}`;
  return mode === 'link'
    ? `Ti condivido in sola lettura: ${what} (Tennis KPI Tracker).`
    : `Ti condivido in sola lettura: ${what} (Tennis KPI Tracker). Apri il link e accedi con l’account Google ${email ?? ''}.`;
}

/* Lists ----------------------------------------------------------------------------------------------------------- */

/** State of a share now: the server's state, with the expiry checked again on the device (a list stays open). */
export function currentShareState(row: Pick<ShareRow, 'state' | 'expires_at' | 'revoked_at'>, now = Date.now()): ShareState {
  if (row.state === 'revoked' || row.revoked_at) return 'revoked';
  if (row.state === 'expired' || (row.expires_at && new Date(row.expires_at).getTime() <= now)) return 'expired';
  return 'active';
}

export function groupShares<T extends Pick<ShareRow, 'state' | 'expires_at' | 'revoked_at'>>(rows: readonly T[], now = Date.now()): Record<ShareState, T[]> {
  const groups: Record<ShareState, T[]> = { active: [], expired: [], revoked: [] };
  for (const row of rows) groups[currentShareState(row, now)].push(row);
  return groups;
}
