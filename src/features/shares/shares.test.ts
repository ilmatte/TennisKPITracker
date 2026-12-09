import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildEmailShareLink, buildPublicShareLink, checkShareEmail, computeExpiry, currentShareState, describeResource,
  groupShares, readOnlyBannerText, shareEmailError, sharedIdFromHash, shareTokenFromHash, windowLabel,
} from './shareState';
import { createShare, getSharedByToken, parseSharedResult, shareErrorMessage } from './sharesApi';
import { clearShareStorage, pruneShareLinks, readPendingSharedId, readShareLink, rememberShareLink, storePendingSharedId } from './shareStorage';
import { sharedKpiModel, sharedStatsModel } from './sharedPayload';
import { sharedPayload } from './testPayload';
import type { ShareDraft, ShareRow } from './types';

const TOKEN = 'a'.repeat(64);
const now = new Date(2026, 11, 9, 12, 0, 0);

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('links', () => {
  it('carries the token and the share id in the hash, never in the path or the query', () => {
    expect(buildPublicShareLink(TOKEN, 'https://app.example', '/')).toBe(`https://app.example/#share=${TOKEN}`);
    expect(buildEmailShareLink('s-1', 'https://app.example', '/')).toBe('https://app.example/#shared=s-1');
    expect(shareTokenFromHash(`#share=${TOKEN}`)).toBe(TOKEN);
    expect(sharedIdFromHash('#shared=s-1')).toBe('s-1');
    expect(shareTokenFromHash('#invite=x')).toBeNull();
    expect(sharedIdFromHash('')).toBeNull();
  });
});

describe('expiry', () => {
  it('computes the presets from now', () => {
    const at = (choice: '24h' | '7d' | '30d') => {
      const result = computeExpiry(choice, '', now);
      return result.ok ? (new Date(result.expiresAt).getTime() - now.getTime()) / 3_600_000 : null;
    };
    expect(at('24h')).toBe(24);
    expect(at('7d')).toBe(7 * 24);
    expect(at('30d')).toBe(30 * 24);
  });

  it('ends a custom date at 23:59 of that day, within one year and in the future', () => {
    const result = computeExpiry('custom', '2026-12-20', now);
    expect(result.ok && new Date(result.expiresAt).getHours()).toBe(23);
    expect(result.ok && new Date(result.expiresAt).getDate()).toBe(20);
    expect(computeExpiry('custom', '', now)).toEqual({ ok: false, error: 'Scegli la data di scadenza.' });
    expect(computeExpiry('custom', '2026-12-08', now)).toEqual({ ok: false, error: 'La scadenza deve essere nel futuro.' });
    expect(computeExpiry('custom', '2028-01-01', now)).toEqual({ ok: false, error: 'La scadenza può essere al massimo tra un anno.' });
    expect(computeExpiry('custom', '2026-02-30', now)).toEqual({ ok: false, error: 'Data non valida.' });
  });
});

describe('email', () => {
  it('normalizes lower + trim, and refuses incomplete addresses and the own email', () => {
    expect(checkShareEmail('  Coach@Gmail.COM ', 'me@gmail.com')).toEqual({ normalized: 'coach@gmail.com', valid: true, self: false, canCreate: true });
    const self = checkShareEmail('ME@gmail.com', 'me@gmail.com');
    expect(self.canCreate).toBe(false);
    expect(shareEmailError(self, false)).toMatch(/tuo account/);
    const incomplete = checkShareEmail('nome@gmail', null);
    expect(shareEmailError(incomplete, false)).toBeNull();
    expect(shareEmailError(incomplete, true)).toBe('Controlla l’indirizzo: sembra incompleto.');
  });
});

describe('labels', () => {
  it('describes single-match and trend shares', () => {
    expect(describeResource('match_stats', { player_name: 'Ale Rossi', opponent: 'Gialli', match_date: '2026-11-10', match_count: 1, n: null }))
      .toBe('Ale Rossi · vs Gialli · 10 nov 2026');
    expect(describeResource('kpi_trend', { player_name: 'Ale Rossi', opponent: null, match_date: null, match_count: 7, n: 0 }))
      .toBe('Ale Rossi · Tutte (7) · 7 partite');
    expect(windowLabel(10, 12)).toBe('Ultime 10');
  });

  it('writes the banner with and without expiry', () => {
    expect(readOnlyBannerText('Marco Rossi', null)).toBe('Sola lettura · condiviso da Marco Rossi');
    expect(readOnlyBannerText('Marco Rossi', '2026-12-31T18:30:00.000Z')).toMatch(/^Sola lettura · condiviso da Marco Rossi · scade il 31 dic 2026, \d\d:\d\d$/);
  });
});

describe('grouping', () => {
  const row = (overrides: Partial<ShareRow>) => ({ state: 'active', expires_at: null, revoked_at: null, ...overrides }) as ShareRow;
  it('groups active, expired and revoked, checking the expiry again on the device', () => {
    const rows = [
      row({ id: 'a' }),
      row({ id: 'b', expires_at: '2020-01-01T00:00:00Z' }), // expired since the list was loaded
      row({ id: 'c', state: 'expired' }),
      row({ id: 'd', state: 'revoked' }),
      row({ id: 'e', revoked_at: '2026-01-01T00:00:00Z' }),
    ];
    const groups = groupShares(rows);
    expect(groups.active.map(r => r.id)).toEqual(['a']);
    expect(groups.expired.map(r => r.id)).toEqual(['b', 'c']);
    expect(groups.revoked.map(r => r.id)).toEqual(['d', 'e']);
    expect(currentShareState(row({}))).toBe('active');
  });
});

describe('device storage', () => {
  it('keeps the links of active shares only and forgets everything on sign-out', () => {
    rememberShareLink('a', 'https://app/#share=1');
    rememberShareLink('b', 'https://app/#share=2');
    pruneShareLinks(['a']);
    expect(readShareLink('a')).toBe('https://app/#share=1');
    expect(readShareLink('b')).toBeNull();
    storePendingSharedId('s-1');
    expect(readPendingSharedId()).toBe('s-1');
    clearShareStorage();
    expect(readShareLink('a')).toBeNull();
    expect(readPendingSharedId()).toBeNull();
  });
});

describe('api', () => {
  const draft: ShareDraft = {
    resourceType: 'kpi_trend', playerId: 'p1', matchIds: ['m1', 'm2'], refMatchIds: ['m1', 'm2'], filters: { n: 5 },
    summary: { player_name: 'Ale Rossi', opponent: null, match_date: null, match_count: 2, n: 5 },
  };

  it('creates a link share with the frozen matches and returns the link with the token in the hash', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ share_id: 's1', share_token: TOKEN, share_expires_at: '2026-12-16T12:00:00Z' }], error: null });
    const created = await createShare({ rpc } as unknown as SupabaseClient, { familyId: 'f1', draft, mode: 'link', expiresAt: '2026-12-16T12:00:00Z' });
    expect(rpc).toHaveBeenCalledWith('create_share', {
      _family_id: 'f1', _resource_type: 'kpi_trend', _mode: 'link', _player_id: 'p1', _match_ids: ['m1', 'm2'],
      _ref_match_ids: ['m1', 'm2'], _filters: { n: 5 }, _recipient_email: null, _expires_at: '2026-12-16T12:00:00Z',
    });
    expect(created).toEqual({ id: 's1', mode: 'link', link: `${window.location.origin}/#share=${TOKEN}`, email: null, expiresAt: '2026-12-16T12:00:00Z' });
  });

  it('creates an email share with the normalized address and no expiry', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ share_id: 's2', share_token: null, share_expires_at: null }], error: null });
    const created = await createShare({ rpc } as unknown as SupabaseClient, { familyId: 'f1', draft, mode: 'email', email: ' Coach@Gmail.com ', expiresAt: null });
    expect(rpc.mock.calls[0][1]).toMatchObject({ _mode: 'email', _recipient_email: 'coach@gmail.com', _expires_at: null });
    expect(created.link).toBe(`${window.location.origin}/#shared=s2`);
  });

  it('does not call the server for a malformed token', async () => {
    const rpc = vi.fn();
    expect(await getSharedByToken({ rpc } as unknown as SupabaseClient, 'abc')).toEqual({ status: 'invalid' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('reads only the state of a share that cannot be shown', () => {
    expect(parseSharedResult({ status: 'expired' })).toEqual({ status: 'expired' });
    expect(parseSharedResult({ status: 'revoked', matches: [] })).toEqual({ status: 'revoked' });
    expect(parseSharedResult({ status: 'forbidden' })).toEqual({ status: 'forbidden' });
    expect(parseSharedResult(null)).toEqual({ status: 'invalid' });
    expect(parseSharedResult({ status: 'active' })).toEqual({ status: 'invalid' });
  });

  it('translates the server errors to Italian', () => {
    expect(shareErrorMessage({ message: 'Not allowed to create shares' })).toMatch(/permesso/);
    expect(shareErrorMessage({ message: 'Shared matches not found' })).toMatch(/sincronizzazione/);
    expect(shareErrorMessage({ message: 'Could not find the function public.create_share' })).toMatch(/migration/);
  });
});

describe('shared payload', () => {
  it('builds the statistics of the shared match with the filter of the share', () => {
    const model = sharedStatsModel(sharedPayload({ resource_type: 'match_stats', params: { player_id: 'p1', match_ids: ['m1'], match_id: 'm1', filter: 1 } }));
    expect(model?.match.id).toBe('m1');
    expect(model?.points).toHaveLength(8);
    expect(model?.playerName).toBe('Rossi');
    expect(model?.filter).toBe(1);
    expect(model?.match.family_id).toBe('share:share-1');
  });

  it('builds the KPI trend on the frozen matches and the single-match view with its reference', () => {
    const trend = sharedKpiModel(sharedPayload({ resource_type: 'kpi_trend', params: { player_id: 'p1', match_ids: ['m1', 'm2'], ref_match_ids: ['m1', 'm2'], n: 5 } }));
    expect(trend?.view).toBe('trend');
    expect(trend?.windowSize).toBe(5);
    expect(trend?.matches.map(m => m.match.id)).toEqual(['m1', 'm2']);
    const single = sharedKpiModel(sharedPayload({ resource_type: 'match_kpi', params: { player_id: 'p1', match_ids: ['m1'], match_id: 'm1', ref_match_ids: ['m1', 'm2'] } }));
    expect(single?.view).toBe('match');
    expect(single?.matchId).toBe('m1');
    expect(single?.refIds).toEqual(['m1', 'm2']);
  });

  it('returns nothing when the shared match or player is gone', () => {
    expect(sharedStatsModel(sharedPayload({ resource_type: 'match_stats', params: { player_id: 'p1', match_ids: ['m1'], match_id: 'm1' }, matches: [] }))).toBeNull();
    expect(sharedKpiModel(sharedPayload({ resource_type: 'kpi_trend', params: { player_id: 'p1', match_ids: ['m1'], n: 5 }, player: null }))).toBeNull();
  });
});
