import { describe, expect, it } from 'vitest';

import schema from '../../supabase/initial_schema.sql?raw';
import migration from '../../supabase/migrations/20261129_match_scorer.sql?raw';

function functionBody(sql: string, name: string): string {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = sql.match(new RegExp(
    `create (?:or replace )?function ${escapedName}\\b[\\s\\S]*?as \\$\\$([\\s\\S]*?)\\$\\$;`,
    'i',
  ));
  expect(match, `Expected definition for ${name}`).toBeTruthy();
  return match?.[1] ?? '';
}

describe.each([['initial schema', schema], ['migration', migration]])('match scorer SQL (%s)', (_label, sql) => {
  it('stores the scorer of a match', () => {
    expect(sql).toMatch(/started_by uuid references auth\.users\(id\) on delete set null/i);
  });

  it('refuses, server side, writes to a match In corso from anyone but its scorer', () => {
    const body = functionBody(sql, 'public.apply_sync_record');
    // Matches: In corso with another scorer → rejected; the scorer is computed by the server, never taken from the payload.
    expect(body).toMatch(/current_status = 2 and \(current_row ->> 'started_by'\) is not null\s+and \(current_row ->> 'started_by'\)::uuid <> auth\.uid\(\) then\s+scorer_check := 'rejected'/i);
    expect(body).toMatch(/next_status = 2 and \(current_row is null or current_status is distinct from 2\s+or \(current_row ->> 'started_by'\) is null\) then\s+match_scorer := auth\.uid\(\)/i);
    expect(body).toMatch(/source_payload := source_payload \|\| pg_catalog\.jsonb_build_object\('started_by', match_scorer\)/i);
    // Sets, games and points: checked through their match (also the match they belonged to before the change).
    expect(body).toMatch(/target_table in \('sets', 'games', 'points'\)/i);
    expect(body).toMatch(/scorer_check := private\.scoring_check\(_family_id, scorer_match_id\)/i);
    expect(body).toMatch(/scorer_check := private\.scoring_check\(_family_id, previous_match_id\)/i);
    // The refusal comes before the version check and writes nothing.
    expect(body.indexOf("if scorer_check = 'rejected' then")).toBeGreaterThan(-1);
    expect(body.indexOf("if scorer_check = 'rejected' then")).toBeLessThan(body.indexOf("'reason', 'version'"));
    expect(body).toMatch(/'status', 'rejected',\s+'reason', 'not_scorer'/i);
  });

  it('lets only the scorer write sets, games and points, and gives a match without scorer to its first writer', () => {
    const body = functionBody(sql, 'private.scoring_check');
    expect(body).toMatch(/if not found or match_status <> 2 then\s+return 'ok'/i);
    expect(body).toMatch(/if match_scorer is null then\s+update public\.matches as m\s+set started_by = auth\.uid\(\)/i);
    expect(body).toMatch(/perform private\.log_sync_change\(_family_id, 'matches', _match_id, claimed_row\)/i);
    expect(body).toMatch(/case when match_scorer = auth\.uid\(\) then 'ok' else 'rejected' end/i);
  });

  it('lets a family member take over the scoring of a match In corso', () => {
    const body = functionBody(sql, 'public.take_over_match_scoring');
    expect(body).toMatch(/if not private\.is_family_member\(_family_id\) then/i);
    expect(body).toMatch(/if match_status <> 2 then\s+raise exception/i);
    expect(body).toMatch(/set started_by = auth\.uid\(\), version = m\.version \+ 1/i);
    expect(body).toMatch(/private\.log_sync_change\(_family_id, 'matches', _match_id, updated_row\)/i);
    expect(sql).toMatch(/grant execute on function public\.take_over_match_scoring\(uuid, uuid\) to authenticated/i);
  });

  it('repeats the rule in the write policies and keeps reading open to the family', () => {
    expect(sql).toMatch(/create policy "family members can update matches"\s+on public\.matches for update to authenticated\s+using \(private\.is_family_member\(family_id\) and private\.can_write_match\(family_id, id\)\)/i);
    for (const table of ['sets', 'games', 'points']) {
      expect(sql).toMatch(new RegExp(`create policy "family members can update ${table}"[\\s\\S]*?private\\.can_write_match`, 'i'));
      expect(sql).toMatch(new RegExp(`create policy "family members can insert ${table}"[\\s\\S]*?private\\.can_write_match`, 'i'));
    }
    const check = functionBody(sql, 'private.can_write_match');
    expect(check).toMatch(/m\.status_id = 2\s+and m\.started_by is not null\s+and m\.started_by <> \(select auth\.uid\(\)\)/i);
    // Internal helpers are not callable by clients.
    expect(sql).toMatch(/revoke all on function private\.scoring_check\(uuid, uuid\) from public, anon, authenticated/i);
    expect(sql).toMatch(/revoke all on function private\.log_sync_change\(uuid, text, uuid, jsonb\) from public, anon, authenticated/i);
  });

  it('publishes the family row on Realtime, so the other devices pull the score live', () => {
    expect(sql).toMatch(/alter publication supabase_realtime add table public\.families/i);
  });
});

describe('initial schema and migration', () => {
  it('define the same apply_sync_record', () => {
    expect(functionBody(schema, 'public.apply_sync_record')).toBe(functionBody(migration, 'public.apply_sync_record'));
    expect(functionBody(schema, 'public.take_over_match_scoring')).toBe(functionBody(migration, 'public.take_over_match_scoring'));
    expect(functionBody(schema, 'private.scoring_check')).toBe(functionBody(migration, 'private.scoring_check'));
  });

  it('keep a single apply_sync_record in the initial schema', () => {
    expect(schema.match(/create (?:or replace )?function public\.apply_sync_record\(/gi)).toHaveLength(1);
  });
});
