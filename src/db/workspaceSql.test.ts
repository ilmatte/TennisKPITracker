import { describe, expect, it } from 'vitest';

import schema from '../../supabase/initial_schema.sql?raw';
import opponentsMigration from '../../supabase/migrations/20261129_opponents.sql?raw';
import { FITP_RANKINGS } from '../features/players/fitpRankings';

function functionBody(sql: string, name: string): string {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = sql.match(new RegExp(
    `create (?:or replace )?function public\\.${escapedName}\\b[\\s\\S]*?as \\$\\$([\\s\\S]*?)\\$\\$;`,
    'i',
  ));
  expect(match, `Expected definition for public.${name}`).toBeTruthy();
  return match?.[1] ?? '';
}

describe('workspace ownership SQL guarantees', () => {
  it('enforces one remote family per owner with a database unique index', () => {
    expect(schema).toMatch(
      /create unique index\s+families_one_workspace_per_owner_idx\s+on public\.families\s*\(created_by\)/i,
    );
    expect(schema).toMatch(/create unique index\s+families_one_workspace_per_owner_idx/i);
  });

  it('makes create_family idempotent and safe against concurrent calls', () => {
    const body = functionBody(schema, 'create_family');
    expect(body).toMatch(/pg_advisory_xact_lock/i);
    expect(body).toMatch(/where f\.created_by = auth\.uid\(\)/i);
    expect(body).toMatch(/on conflict \(created_by\) do nothing/i);
    expect(body).toMatch(/a family member cannot create an owner workspace/i);
    expect(body).toMatch(/values\s*\(existing_family_id,\s*auth\.uid\(\),\s*owner_email,\s*'owner'\)/i);
  });

  it('serializes invitation acceptance with owner-workspace creation and keeps invitees members', () => {
    const body = functionBody(schema, 'accept_family_invitation');
    expect(body).toMatch(/pg_advisory_xact_lock/i);
    expect(body).toMatch(/values\s*\(invitation\.family_id,\s*auth\.uid\(\),\s*current_email,\s*'member'\)/i);
    expect(body).not.toMatch(/insert\s+into public\.families/i);
    expect(body).not.toMatch(/delete\s+from public\.families/i);
  });

  it('lets an invited account find and accept invitations by its confirmed email, never while owning a family', () => {
    const list = functionBody(schema, 'list_my_family_invitations');
    expect(list).toMatch(/email_confirmed_at is not null/i);
    expect(list).toMatch(/fi\.invited_email = current_email and fi\.accepted_at is null and fi\.declined_at is null\s+and fi\.expires_at > now\(\)/i);
    expect(list).not.toMatch(/token_hash/i);

    const byId = functionBody(schema, 'accept_family_invitation_by_id');
    expect(byId).toMatch(/pg_advisory_xact_lock/i);
    expect(byId).toMatch(/invitation\.invited_email <> current_email/i);
    expect(byId).toMatch(/values\s*\(invitation\.family_id,\s*auth\.uid\(\),\s*current_email,\s*'member'\)/i);
    expect(byId).not.toMatch(/delete\s+from public\.families/i);

    for (const name of ['accept_family_invitation', 'accept_family_invitation_by_id']) {
      expect(functionBody(schema, name)).toMatch(/This account already owns a family/);
    }
    expect(functionBody(schema, 'create_family')).toMatch(/A pending invitation exists for this account/);
    expect(schema).toMatch(/grant execute on function public\.list_my_family_invitations\(\) to authenticated/i);
    expect(schema).toMatch(/grant execute on function public\.accept_family_invitation_by_id\(uuid\) to authenticated/i);
  });

  it('keeps declined invitations for the owner while they stop blocking or being accepted', () => {
    expect(schema).toMatch(/declined_at timestamptz,/);
    expect(functionBody(schema, 'create_family')).toMatch(/fi\.accepted_at is null and fi\.declined_at is null/);
    for (const name of ['accept_family_invitation', 'accept_family_invitation_by_id']) {
      expect(functionBody(schema, name)).toMatch(/invitation\.declined_at is not null/);
    }
    expect(functionBody(schema, 'list_family_invitations')).toMatch(/fi\.declined_at/);
    const decline = functionBody(schema, 'decline_family_invitation');
    expect(decline).toMatch(/invitation\.invited_email <> current_email/);
    expect(decline).toMatch(/set declined_at = now\(\)/);
    expect(decline).not.toMatch(/delete\s+from/i);
  });

  it('lets only a collaborator leave, and previews a link without revealing an unusable one', () => {
    expect(functionBody(schema, 'leave_family')).toMatch(/fm\.user_id = auth\.uid\(\) and fm\.role = 'member'/);
    const preview = functionBody(schema, 'get_family_invitation_preview');
    expect(preview).toMatch(/'invalid'::text, null::uuid/);
    expect(preview).not.toMatch(/token_hash text|insert|update|delete/i);
    expect(schema).toMatch(/grant execute on function public\.get_family_invitation_preview\(text\) to anon, authenticated/i);
    expect(functionBody(schema, 'list_family_members')).toMatch(/private\.is_family_member\(_family_id\)/);
    expect(schema).toMatch(/revoke all on function private\.user_display_name\(uuid\) from public, anon, authenticated/i);
  });

  it('uses only version-checked RPC writes and a serialized, paginated change cursor', () => {
    expect(schema).toMatch(/add column if not exists sync_revision bigint/i);
    expect(schema).toMatch(/create table if not exists public\.sync_changes/i);
    expect(schema).toMatch(/update public\.families\s+set sync_revision = sync_revision \+ 1/i);
    expect(schema).toMatch(/insert into public\.sync_changes/i);
    expect(schema).toMatch(/create or replace function public\.apply_sync_record/i);
    expect(schema).toMatch(/current_version <> _base_version/i);
    expect(schema).toMatch(/where id = \$1 and family_id = \$2 for update/i);
    expect(schema).toMatch(/'status', 'conflict'/i);
    expect(schema).toMatch(/when unique_violation then/i);
    expect(schema).toMatch(/'reason', 'constraint'/i);
    expect(schema).toMatch(/create or replace function public\.pull_sync_changes/i);
    expect(schema).toMatch(/order by change\.revision/i);
    expect(schema).toMatch(/set search_path = ''/i);
    expect(schema).toMatch(/private\.is_family_member\(_family_id\)/i);
    expect(schema).toMatch(/revoke insert, update, delete on table\s+public\.players, public\.clubs, public\.opponents, public\.tournaments, public\.matches, public\.sets, public\.games, public\.points\s+from public, anon, authenticated/i);
    expect(schema).not.toMatch(/\b(drop|truncate)\s+table\b/i);
  });
});

describe('tournaments SQL', () => {
  it('links tournaments to clubs and age categories, and matches to tournaments, within the family', () => {
    expect(schema).toMatch(/constraint tournaments_family_id_club_id_fkey foreign key \(family_id, club_id\)\s+references public\.clubs\(family_id, id\)/i);
    expect(schema).toMatch(/add constraint tournaments_age_category_id_fkey\s+foreign key \(age_category_id\) references public\.player_age_categories\(id\)/i);
    expect(schema).toMatch(/constraint matches_family_id_tournament_id_fkey foreign key \(family_id, tournament_id\)\s+references public\.tournaments\(family_id, id\)/i);
    expect(schema).toMatch(/create policy "family members can read tournaments"/i);
    expect(schema).not.toMatch(/^\s*tournament text,/m);
  });

  it('accepts the tournaments entity type in the sync tables and functions', () => {
    expect(schema.match(/'players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points'/g)).toHaveLength(4);
    expect(functionBody(schema, 'apply_sync_record')).toMatch(/when 'tournaments' then 'tournaments'/);
    expect(functionBody(schema, 'list_initial_snapshot')).toMatch(/'tournaments'/);
  });

});

describe('opponents SQL', () => {
  it('defines the opponents table and links matches to it within the family, in the schema and in the migration', () => {
    for (const sql of [schema, opponentsMigration]) {
      expect(sql).toMatch(/create table (if not exists )?public\.opponents \(\s+id uuid primary key,\s+family_id uuid not null references public\.families\(id\) on delete cascade,\s+name text not null check \(length\(btrim\(name\)\) > 0\),/i);
      expect(sql).toMatch(/club text not null default '',\s+ranking_id smallint\s+constraint opponents_ranking_id_fkey references public\.fitp_rankings\(id\),/i);
      expect(sql).toMatch(/version integer not null default 1 check \(version > 0\),\s+deleted boolean not null default false,\s+unique \(family_id, id\)/i);
      expect(sql).toMatch(/constraint matches_family_id_opponent_id_fkey foreign key \(family_id, opponent_id\)\s+references public\.opponents\(family_id, id\)\s+on delete no action\s+deferrable initially deferred/i);
      expect(sql).toMatch(/create policy "family members can read opponents"\s+on public\.opponents for select to authenticated\s+using \(private\.is_family_member\(family_id\)\)/i);
      expect(sql).not.toMatch(/create policy "[^"]+"\s+on public\.opponents for (insert|update|delete)/i);
      expect(functionBody(sql, 'apply_sync_record')).toMatch(/when 'opponents' then 'opponents'/);
      expect(functionBody(sql, 'list_initial_snapshot')).toMatch(/'players', 'clubs', 'opponents', 'tournaments'/);
    }
    expect(schema).toMatch(/^\s+opponent_id uuid,$/m);
    expect(schema).toMatch(/alter table public\.opponents enable row level security/i);
  });

  it('keeps the migration functions identical to the schema file', () => {
    for (const name of ['apply_sync_record', 'list_initial_snapshot']) {
      expect(functionBody(opponentsMigration, name)).toBe(functionBody(schema, name));
    }
  });

  it('recovers the opponents of existing matches idempotently and through the sync log', () => {
    expect(opponentsMigration).toMatch(/md5\(ma\.family_id::text \|\| ':' \|\| lower\(btrim\(ma\.opponent\)\)\)::uuid as id/);
    expect(opponentsMigration).toMatch(/order by lower\(btrim\(ma\.opponent\)\), ma\.match_date desc, ma\.created_at desc/);
    expect(opponentsMigration).toMatch(/if not exists \(select 1 from public\.opponents o where o\.id = opp\.id\) then/);
    expect(opponentsMigration.match(/and ma\.opponent_id is null/g)?.length).toBeGreaterThanOrEqual(3);
    expect(opponentsMigration.match(/insert into public\.sync_changes \(family_id, revision, entity_type, entity_id, payload\)/g)).toHaveLength(3);
    expect(opponentsMigration).toMatch(/values \(fam\.family_id, new_revision, 'opponents', opp\.id, row_json\)/);
    expect(opponentsMigration).toMatch(/values \(fam\.family_id, new_revision, 'matches', m\.id, row_json\)/);
    expect(opponentsMigration).toMatch(/version = target\.version \+ 1/);
    // The frozen name and ranking of matches are never rewritten.
    const backfill = opponentsMigration.slice(opponentsMigration.indexOf('-- 5. Backfill'));
    expect(backfill).toMatch(/set opponent_id = m\.opponent_id,/);
    expect(backfill).not.toMatch(/\bopponent\s*=|opponent_ranking_snapshot\s*=/i);
    expect(opponentsMigration).toMatch(/drop policy if exists "family members can read opponents"/);
    expect(opponentsMigration).toMatch(/rename constraint %I to matches_first_server_status_check/);
  });
});

describe('statuses SQL', () => {
  it('defines one statuses reference table, with masculine and feminine labels, used by tournaments and matches', () => {
    for (const row of [
      "(1, 'upcoming', 'In programma', 'In programma', true, true, 1)",
      "(2, 'in_progress', 'In corso', 'In corso', true, true, 2)",
      "(3, 'completed', 'Concluso', 'Conclusa', true, true, 3)",
    ]) expect(schema).toContain(row);
    expect(schema).toMatch(/label_masculine text not null,\s+label_feminine text not null/i);
    expect(schema).toMatch(/grant select on table public\.statuses to authenticated/i);
    expect(schema).toMatch(/create policy "authenticated users can read statuses"/i);
    expect(schema).toMatch(/status_id smallint not null default 1\s+constraint tournaments_status_id_fkey references public\.statuses\(id\)/i);
    expect(schema).toMatch(/status_id smallint not null\s+constraint matches_status_id_fkey references public\.statuses\(id\)\s+constraint matches_status_id_check check \(status_id in \(1, 2, 3\)\)/i);
    // A match leaves In programma only with a first server, nullable until then; the planned time is optional.
    expect(schema).toMatch(/^\s*first_server text check \(first_server in \('player', 'opponent'\)\),/m);
    expect(schema).toMatch(/constraint matches_first_server_status_check check \(status_id = 1 or first_server is not null\)/i);
    expect(schema).toMatch(/^\s*match_time time,/m);
    // No text status column is left.
    expect(schema).not.toMatch(/^\s*status text/m);
  });
});

describe('FITP rankings SQL', () => {
  const sqlRows = (sql: string) => [...sql.matchAll(
    /\((\d+), '([^']+)', '([^']+)', '(fourth|third|second)', (\d+), (true|false), (\d+)\)/g,
  )].map(([, id, code, name, category_group, sort_order, is_active, season]) => ({
    id: Number(id), code, name, category_group, sort_order: Number(sort_order), is_active: is_active === 'true', season: Number(season),
  }));

  it('seeds the same registry as the app', () => {
    expect(sqlRows(schema)).toEqual([...FITP_RANKINGS]);
  });

  it('links players to the registry and keeps it read-only for signed-in users', () => {
    expect(schema).toMatch(/ranking_id smallint\s+constraint players_ranking_id_fkey references public\.fitp_rankings\(id\)/i);
    expect(schema).toMatch(/unique \(season, code\),\s+unique \(season, sort_order\)/i);
    expect(schema).toMatch(/grant select on table public\.fitp_rankings to authenticated/i);
    expect(schema).toMatch(/create policy "authenticated users can read fitp rankings"/i);
    // The free-text ranking column is gone.
    expect(schema).not.toMatch(/^\s*ranking text/m);
  });

  it('stores the player and opponent ranking snapshots of matches as foreign keys to the registry', () => {
    expect(schema).toMatch(/player_ranking_snapshot smallint\s+constraint matches_player_ranking_snapshot_fkey references public\.fitp_rankings\(id\)/i);
    expect(schema).toMatch(/opponent_ranking_snapshot smallint\s+constraint matches_opponent_ranking_snapshot_fkey references public\.fitp_rankings\(id\)/i);
    expect(schema).not.toMatch(/^\s*(player_ranking_snapshot|opponent_ranking) text/m);
  });
});
