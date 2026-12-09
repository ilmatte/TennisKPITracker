import type { UUID } from '../../types';

/** Device storage of the shares. Only the token hash is on the server, so the link of a public share can be copied
 *  again only on the device that created it: links are kept here until the share is no longer active or the user
 *  signs out. */

const LINK_STORAGE_KEY = 'tennis-kpi-share-links';
/** Id of an opened email-share link, kept for the session so it survives the Google sign-in redirect. */
export const PENDING_SHARED_KEY = 'tennis-kpi-pending-shared';

function readStore(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LINK_STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, string> : {};
  } catch {
    return {};
  }
}

function writeStore(store: Record<string, string>) {
  try { localStorage.setItem(LINK_STORAGE_KEY, JSON.stringify(store)); } catch { /* Copy stays unavailable. */ }
}

export function rememberShareLink(shareId: UUID, link: string) {
  writeStore({ ...readStore(), [shareId]: link });
}

export function readShareLink(shareId: UUID): string | null {
  return readStore()[shareId] ?? null;
}

/** Keeps only the links of the shares still active. */
export function pruneShareLinks(activeIds: readonly UUID[]) {
  const store = readStore();
  const kept = Object.fromEntries(Object.entries(store).filter(([id]) => activeIds.includes(id)));
  if (Object.keys(kept).length !== Object.keys(store).length) writeStore(kept);
}

/** Sign-out: no link of the account stays on the device. */
export function clearShareStorage() {
  try {
    localStorage.removeItem(LINK_STORAGE_KEY);
    sessionStorage.removeItem(PENDING_SHARED_KEY);
  } catch { /* Nothing else to clear. */ }
}

export function readPendingSharedId(): string | null {
  try { return sessionStorage.getItem(PENDING_SHARED_KEY) || null; } catch { return null; }
}

export function storePendingSharedId(id: string) {
  try { sessionStorage.setItem(PENDING_SHARED_KEY, id); } catch { /* The flow continues in this page only. */ }
}

export function clearPendingSharedId() {
  try { sessionStorage.removeItem(PENDING_SHARED_KEY); } catch { /* Nothing else to clear. */ }
}
