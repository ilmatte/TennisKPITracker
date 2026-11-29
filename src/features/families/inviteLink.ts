/** Token of an opened invitation link, kept for the session so it survives the Google sign-in redirect. */
export const PENDING_INVITE_KEY = 'tennis-kpi-pending-invite';

export function readPendingInviteToken(): string | null {
  try { return sessionStorage.getItem(PENDING_INVITE_KEY) || null; } catch { return null; }
}

export function storePendingInviteToken(token: string) {
  try { sessionStorage.setItem(PENDING_INVITE_KEY, token); } catch { /* The flow continues in this page only. */ }
}

export function clearPendingInviteToken() {
  try { sessionStorage.removeItem(PENDING_INVITE_KEY); } catch { /* Nothing else to clear. */ }
}

/** Token carried by a URL hash like `#invite=<token>`, or null. */
export function inviteTokenFromHash(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('invite') || null;
}
