import type { Match, Opponent } from '../../types';

/** MD5 of the UTF-8 bytes of `text`, as 32 hex characters: the same value as Postgres md5(text) on a UTF-8 database.
 *  Used only to build the deterministic ids of opponents recovered from old matches (not for security). */
export function md5Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const length = bytes.length;
  const words = new Uint32Array((((length + 8) >>> 6) + 1) * 16);
  for (let index = 0; index < length; index++) words[index >> 2] |= bytes[index] << ((index % 4) * 8);
  words[length >> 2] |= 0x80 << ((length % 4) * 8);
  words[words.length - 2] = length * 8;
  words[words.length - 1] = Math.floor(length / 0x20000000);

  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const constants = Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 2 ** 32) >>> 0);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let chunk = 0; chunk < words.length; chunk += 16) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let step = 0; step < 64; step++) {
      const round = step >> 4;
      let f: number, g: number;
      if (round === 0) { f = (b & c) | (~b & d); g = step; }
      else if (round === 1) { f = (d & b) | (~d & c); g = (5 * step + 1) % 16; }
      else if (round === 2) { f = b ^ c ^ d; g = (3 * step + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * step) % 16; }
      const sum = (a + f + constants[step] + words[chunk + g]) >>> 0;
      const shift = shifts[round * 4 + (step % 4)];
      a = d; d = c; c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  return [a0, b0, c0, d0]
    .map(word => [0, 8, 16, 24].map(bit => ((word >>> bit) & 0xff).toString(16).padStart(2, '0')).join(''))
    .join('');
}

/** The name as Postgres lower(btrim(name)) computes it: leading and trailing spaces removed, lower case. Used for the
 *  deterministic id, so that it matches supabase/migrations/20261129_opponents.sql exactly. */
export function normalizeOpponentName(name: string): string {
  return name.replace(/^ +| +$/g, '').toLowerCase();
}

/** Deterministic id of the opponent recovered from old matches: md5(family_id || ':' || lower(btrim(name)))::uuid, as
 *  in the Supabase migration. The same name in the same family always gives the same id, on every device and on the
 *  server, so the recovery never creates duplicates. */
export function legacyOpponentId(familyId: string, name: string): string {
  const hex = md5Hex(`${familyId}:${normalizeOpponentName(name)}`);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Key used to compare names in the wizard (duplicate warning): case, surrounding and repeated spaces ignored. */
export function opponentNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('it');
}

/** Capitalizes the first letter of each word ("marco gialli" → "Marco Gialli"), leaving the rest as typed. */
export function capitalizeWords(text: string): string {
  return text.replace(/(^|[\s'-])(\p{L})/gu, (_, separator: string, letter: string) => separator + letter.toLocaleUpperCase('it'));
}

/** Initials shown in the opponent avatar: the first letter of the first two words. */
export function opponentInitials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map(word => [...word][0]?.toLocaleUpperCase('it') ?? '').join('') || '?';
}

/** Match fields the local recovery needs. */
type LegacyMatch = Pick<Match, 'id' | 'family_id' | 'opponent' | 'opponent_id' | 'opponent_ranking_snapshot' |
  'match_date' | 'created_at' | 'deleted' | 'version' | 'updated_at'>;

/**
 * Local counterpart of the backfill in supabase/migrations/20261129_opponents.sql, for matches that exist only on this
 * device (never synchronized, or an app used without an account). For each family, one opponent per distinct name
 * (lower(btrim(name))) among the non-deleted matches without opponent_id:
 *  - id: legacyOpponentId(remote family id when the workspace is synchronized, else the local one, name);
 *  - name: the most recent spelling with a capital letter, else the most recent one;
 *  - ranking_id: the ranking of the most recent match (match_date desc, created_at desc).
 * Opponents whose id already exists are reused, not rewritten. Every converted match gets opponent_id and a new
 * version; opponent and opponent_ranking_snapshot are left untouched.
 */
export function convertLegacyOpponents<M extends LegacyMatch>(
  matches: readonly M[],
  existingOpponentIds: ReadonlySet<string>,
  idFamilyFor: (localFamilyId: string) => string,
  now: string,
): { opponents: Opponent[]; matches: M[] } {
  const pending = matches.filter(match =>
    !match.deleted && !match.opponent_id && typeof match.opponent === 'string' && normalizeOpponentName(match.opponent));
  const recentFirst = [...pending].sort((left, right) =>
    right.match_date.localeCompare(left.match_date) || right.created_at.localeCompare(left.created_at));
  const groups = new Map<string, M[]>();
  for (const match of recentFirst) {
    const key = `${match.family_id}\u0000${normalizeOpponentName(match.opponent)}`;
    groups.set(key, [...(groups.get(key) ?? []), match]);
  }

  const opponents: Opponent[] = [];
  const opponentIdByKey = new Map<string, string>();
  for (const [key, group] of groups) {
    const [latest] = group;
    const id = legacyOpponentId(idFamilyFor(latest.family_id), latest.opponent);
    opponentIdByKey.set(key, id);
    if (existingOpponentIds.has(id)) continue;
    const spelled = group.map(match => match.opponent.replace(/^ +| +$/g, ''));
    opponents.push({
      id,
      family_id: latest.family_id,
      name: spelled.find(name => name !== name.toLowerCase()) ?? spelled[0],
      club: '',
      ranking_id: latest.opponent_ranking_snapshot ?? null,
      created_at: now,
      updated_at: now,
      version: 1,
      deleted: false,
    });
  }

  return {
    opponents,
    matches: pending.map(match => ({
      ...match,
      opponent_id: opponentIdByKey.get(`${match.family_id}\u0000${normalizeOpponentName(match.opponent)}`)!,
      version: match.version + 1,
      updated_at: now,
    })),
  };
}
