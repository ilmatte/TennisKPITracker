-- Anagrafica avversari: gli avversari inseriti alla creazione di una partita vengono salvati in public.opponents,
-- si possono cercare e riusare nelle partite successive e il loro ranking FITP si può aggiornare.
-- Run once in the Supabase SQL Editor on a database created from supabase/initial_schema.sql before this change.
-- Idempotent: running it twice does not duplicate tables, policies or backfilled opponents.
--
-- Model:
--   opponents.ranking_id            = the opponent's CURRENT FITP ranking (updated from the wizard).
--   matches.opponent_id             = the opponent of the match (null only for matches the backfill could not link).
--   matches.opponent                = the opponent's name frozen when the match was created (kept: past matches keep
--                                     the name they were played with, and older app versions still read it).
--   matches.opponent_ranking_snapshot = the ranking frozen at creation, as today: updating opponents.ranking_id later
--                                     never changes past matches.
begin;

-- 0. Fix: initial_schema.sql named both the column check on matches.first_server and the table check
--    (status_id = 1 or first_server is not null) matches_first_server_check, which makes a fresh install fail on recent
--    Postgres versions. The table check is now matches_first_server_status_check: rename it where it still has the old
--    name (or an auto-generated one), so existing databases match the schema file.
do $$
declare
  current_name name;
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.matches'::regclass and conname = 'matches_first_server_status_check'
  ) then
    select c.conname into current_name
    from pg_catalog.pg_constraint c
    where c.conrelid = 'public.matches'::regclass
      and c.contype = 'c'
      and pg_catalog.pg_get_constraintdef(c.oid) ilike '%status_id = 1%first_server IS NOT NULL%'
    limit 1;
    if current_name is not null then
      execute pg_catalog.format(
        'alter table public.matches rename constraint %I to matches_first_server_status_check', current_name
      );
    end if;
  end if;
end;
$$;

-- 1. Opponents of the family's players. Synced like players and clubs (version, deleted = soft delete).
create table if not exists public.opponents (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  -- Club of the opponent, free text (optional): the opponent's club is often not one of the family's clubs.
  club text not null default '',
  ranking_id smallint
    constraint opponents_ranking_id_fkey references public.fitp_rankings(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  deleted boolean not null default false,
  unique (family_id, id)
);

-- Search by name (case-insensitive prefix/contains is done on this expression in the app and in SQL).
create index if not exists opponents_family_name_idx
  on public.opponents(family_id, lower(btrim(name)))
  where not deleted;

-- 2. Link matches to the opponent. Nullable + deferrable, like tournament_id, so that a match and a new opponent
--    created in the same sync batch can arrive in any order.
alter table public.matches add column if not exists opponent_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint where conname = 'matches_family_id_opponent_id_fkey'
  ) then
    alter table public.matches
      add constraint matches_family_id_opponent_id_fkey foreign key (family_id, opponent_id)
      references public.opponents(family_id, id)
      on delete no action
      deferrable initially deferred;
  end if;
end;
$$;

create index if not exists matches_opponent_idx
  on public.matches(family_id, opponent_id)
  where opponent_id is not null;

-- 3. Access: read through RLS like the other synced tables; writes only through apply_sync_record.
revoke all on table public.opponents from public, anon, authenticated;
grant select on table public.opponents to authenticated;
alter table public.opponents enable row level security;

drop policy if exists "family members can read opponents" on public.opponents;
create policy "family members can read opponents"
  on public.opponents for select to authenticated
  using (private.is_family_member(family_id));

-- 4. Sync protocol: 'opponents' becomes a synced entity type.
alter table public.sync_changes drop constraint if exists sync_changes_entity_type_check;
alter table public.sync_changes add constraint sync_changes_entity_type_check
  check (entity_type in ('players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points'));

alter table public.sync_operations drop constraint if exists sync_operations_entity_type_check;
alter table public.sync_operations add constraint sync_operations_entity_type_check
  check (entity_type in ('players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points'));

alter table public.sync_entity_snapshots drop constraint if exists sync_entity_snapshots_entity_type_check;
alter table public.sync_entity_snapshots add constraint sync_entity_snapshots_entity_type_check
  check (entity_type in ('players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points'));

-- apply_sync_record and list_initial_snapshot: same definitions as initial_schema.sql, plus 'opponents'.
create or replace function public.apply_sync_record(
  _family_id uuid,
  _operation_id uuid,
  _entity_type text,
  _entity_id uuid,
  _base_version integer,
  _payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_table text;
  current_version integer;
  next_version integer;
  current_row jsonb;
  source_payload jsonb;
  update_columns text;
  insert_columns text;
  updated_row jsonb;
  new_revision bigint;
  failed_constraint text;
  prior public.sync_operations%rowtype;
  payload_hash text;
  prior_result jsonb;
begin
  if auth.uid() is null or _family_id is null or _operation_id is null or _entity_id is null
    or _base_version is null or _base_version < 0
    or _payload is null or jsonb_typeof(_payload) <> 'object'
    or (_payload ->> 'id') is distinct from _entity_id::text then
    raise exception 'Invalid sync record';
  end if;
  if not private.is_family_member(_family_id) then
    raise exception 'Family membership required';
  end if;

  payload_hash := encode(extensions.digest(_payload::text, 'sha256'), 'hex');

  select * into prior
  from public.sync_operations
  where family_id = _family_id and operation_id = _operation_id
  for update;
  if found then
    if prior.entity_type <> _entity_type
      or prior.entity_id <> _entity_id
      or prior.base_version <> _base_version
      or prior.payload_hash <> payload_hash then
      raise exception 'Operation ID reuse with different sync input';
    end if;
    return prior.result;
  end if;

  target_table := case _entity_type
    when 'players' then 'players'
    when 'clubs' then 'clubs'
    when 'tournaments' then 'tournaments'
    when 'matches' then 'matches'
    when 'sets' then 'sets'
    when 'games' then 'games'
    when 'points' then 'points'
    when 'opponents' then 'opponents'
    else null
  end;
  if target_table is null then
    raise exception 'Unsupported sync entity';
  end if;

  execute pg_catalog.format(
    'select version, to_jsonb(record) from public.%I as record where id = $1 and family_id = $2 for update',
    target_table
  ) into current_version, current_row using _entity_id, _family_id;

  if (current_version is null and _base_version <> 0)
    or (current_version is not null and current_version <> _base_version) then
    prior_result := pg_catalog.jsonb_build_object(
      'status', 'conflict',
      'reason', 'version',
      'remote_version', coalesce(current_version, 0),
      'record', current_row
    );
  else
    next_version := coalesce(current_version, 0) + 1;
    source_payload := (_payload - 'family_id' - 'version' - 'updated_at')
      || pg_catalog.jsonb_build_object(
        'id', _entity_id,
        'family_id', _family_id,
        'version', next_version,
        'updated_at', pg_catalog.clock_timestamp()
      );

    -- Only the columns present in the payload are written: a payload produced by an older app version or downloaded
    -- from an old sync snapshot may lack columns added later; on insert they get their default, on update they keep
    -- their current value (instead of being overwritten with null, which breaks the not null constraints).
    if current_row is null then
      select pg_catalog.string_agg(pg_catalog.format('%I', attribute.attname), ', ' order by attribute.attnum)
      into insert_columns
      from pg_catalog.pg_attribute attribute
      where attribute.attrelid = pg_catalog.to_regclass('public.' || target_table)
        and attribute.attnum > 0
        and not attribute.attisdropped
        and source_payload ? attribute.attname::text;

      execute pg_catalog.format(
        'insert into public.%I as inserted (%s) select %s from pg_catalog.jsonb_populate_record(null::public.%I, $1) as incoming returning pg_catalog.to_jsonb(inserted)',
        target_table, insert_columns, insert_columns, target_table
      ) into updated_row using source_payload;
    else
      select pg_catalog.string_agg(
        pg_catalog.format('%1$I = incoming.%1$I', attribute.attname), ', '
        order by attribute.attnum
      )
      into update_columns
      from pg_catalog.pg_attribute attribute
      where attribute.attrelid = pg_catalog.to_regclass('public.' || target_table)
        and attribute.attnum > 0
        and not attribute.attisdropped
        and attribute.attname not in ('id', 'family_id', 'created_at')
        and source_payload ? attribute.attname::text;

      execute pg_catalog.format(
        'update public.%I as target set %s from pg_catalog.jsonb_populate_record(null::public.%I, $1) as incoming where target.id = $2 and target.family_id = $3 returning pg_catalog.to_jsonb(target)',
        target_table, update_columns, target_table
      ) into updated_row using source_payload, _entity_id, _family_id;
    end if;

    update public.families
    set sync_revision = sync_revision + 1
    where id = _family_id
    returning sync_revision into new_revision;

    insert into public.sync_changes (family_id, revision, entity_type, entity_id, payload)
    values (_family_id, new_revision, _entity_type, _entity_id, updated_row);

    prior_result := pg_catalog.jsonb_build_object(
      'status', 'applied',
      'remote_version', next_version,
      'revision', new_revision,
      'record', updated_row
    );
  end if;

  insert into public.sync_operations (
    family_id, operation_id, entity_type, entity_id, base_version, payload_hash, result
  ) values (
    _family_id, _operation_id, _entity_type, _entity_id, _base_version, payload_hash, prior_result
  );

  return prior_result;
exception
  when unique_violation then
    get stacked diagnostics failed_constraint = constraint_name;
    select * into prior
    from public.sync_operations
    where family_id = _family_id and operation_id = _operation_id;
    if found then
      if prior.entity_type <> _entity_type
        or prior.entity_id <> _entity_id
        or prior.base_version <> _base_version
        or prior.payload_hash <> encode(extensions.digest(_payload::text, 'sha256'), 'hex') then
        raise exception 'Operation ID reuse with different sync input';
      end if;
      return prior.result;
    end if;
    if target_table is not null then
      execute pg_catalog.format(
        'select version, to_jsonb(record) from public.%I as record where id = $1 and family_id = $2 for update',
        target_table
      ) into current_version, current_row using _entity_id, _family_id;
    end if;
    return pg_catalog.jsonb_build_object(
      'status', 'conflict',
      'reason', 'constraint',
      'remote_version', coalesce(current_version, 0),
      'record', current_row,
      'constraint', failed_constraint
    );
end;
$$;

create or replace function public.list_initial_snapshot(
  _family_id uuid,
  _snapshot_revision bigint,
  _entity_type text,
  _after_id uuid default '00000000-0000-0000-0000-000000000000',
  _limit integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  page jsonb;
begin
  if auth.uid() is null or _family_id is null or _snapshot_revision is null
    or _snapshot_revision < 0 or _entity_type is null
    or _limit is null or _limit < 1 or _limit > 500
    or _after_id is null then
    raise exception 'Invalid snapshot request';
  end if;
  if not private.is_family_member(_family_id) then
    raise exception 'Family membership required';
  end if;
  if _entity_type not in ('players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points') then
    raise exception 'Unsupported sync entity';
  end if;

  select coalesce(jsonb_agg(snapshot.payload order by snapshot.entity_id), '[]'::jsonb)
  into page
  from (
    select distinct on (snap.entity_id)
      snap.entity_id,
      snap.payload
    from public.sync_entity_snapshots snap
    where snap.family_id = _family_id
      and snap.entity_type = _entity_type
      and snap.snapshot_revision <= _snapshot_revision
      and snap.entity_id > _after_id
    order by snap.entity_id, snap.snapshot_revision desc
    limit least(_limit, 500)
  ) snapshot;

  return page;
end;
$$;

-- 5. Backfill: one opponent per distinct name already used in the family's matches, linked to those matches.
--    The id is deterministic, md5(family_id || ':' || lower(btrim(name)))::uuid, so running the migration twice (or an
--    app doing the same conversion locally) produces the same opponent instead of a duplicate.
--    ranking_id = the ranking of the most recent match against that opponent.
--    Soft-deleted matches are skipped: they would only create opponents nobody can see a match against.
--    Every row written here goes through the sync log (sync_changes), so all devices receive it with the next pull.
do $$
declare
  fam record;
  opp record;
  m record;
  opp_name text;
  new_revision bigint;
  row_json jsonb;
begin
  for fam in
    select distinct ma.family_id
    from public.matches ma
    where ma.opponent_id is null and not ma.deleted and length(btrim(ma.opponent)) > 0
  loop
    -- Opponents missing for this family.
    for opp in
      select distinct on (lower(btrim(ma.opponent)))
        md5(ma.family_id::text || ':' || lower(btrim(ma.opponent)))::uuid as id,
        lower(btrim(ma.opponent)) as normalized_name,
        ma.opponent_ranking_snapshot as ranking_id
      from public.matches ma
      where ma.family_id = fam.family_id
        and ma.opponent_id is null
        and not ma.deleted
        and length(btrim(ma.opponent)) > 0
      order by lower(btrim(ma.opponent)), ma.match_date desc, ma.created_at desc
    loop
      if not exists (select 1 from public.opponents o where o.id = opp.id) then
        -- Name: the most recent spelling with a capital letter (« marco gialli » typed in a hurry does not win over
        -- «Marco Gialli»), else the most recent one. The app's local conversion (src/features/opponents) does the same.
        select btrim(ma.opponent) into opp_name
        from public.matches ma
        where ma.family_id = fam.family_id
          and ma.opponent_id is null
          and not ma.deleted
          and lower(btrim(ma.opponent)) = opp.normalized_name
        order by (btrim(ma.opponent) = lower(btrim(ma.opponent))), ma.match_date desc, ma.created_at desc
        limit 1;

        insert into public.opponents as inserted (id, family_id, name, ranking_id)
        values (opp.id, fam.family_id, opp_name, opp.ranking_id)
        returning pg_catalog.to_jsonb(inserted) into row_json;

        update public.families set sync_revision = sync_revision + 1
        where id = fam.family_id returning sync_revision into new_revision;
        insert into public.sync_changes (family_id, revision, entity_type, entity_id, payload)
        values (fam.family_id, new_revision, 'opponents', opp.id, row_json);
      end if;
    end loop;

    -- Link the matches (new version, so devices replace their copy).
    for m in
      select ma.id, md5(ma.family_id::text || ':' || lower(btrim(ma.opponent)))::uuid as opponent_id
      from public.matches ma
      where ma.family_id = fam.family_id
        and ma.opponent_id is null
        and not ma.deleted
        and length(btrim(ma.opponent)) > 0
    loop
      update public.matches as target
      set opponent_id = m.opponent_id,
          version = target.version + 1,
          updated_at = pg_catalog.clock_timestamp()
      where target.id = m.id
      returning pg_catalog.to_jsonb(target) into row_json;

      update public.families set sync_revision = sync_revision + 1
      where id = fam.family_id returning sync_revision into new_revision;
      insert into public.sync_changes (family_id, revision, entity_type, entity_id, payload)
      values (fam.family_id, new_revision, 'matches', m.id, row_json);
    end loop;
  end loop;
end;
$$;

commit;
