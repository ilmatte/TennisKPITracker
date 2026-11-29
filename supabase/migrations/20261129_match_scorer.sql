-- Match scorer: while a match is In corso only its scorer (matches.started_by) updates it, its sets, games and points.
-- The scorer is who started the match ("Avvia partita", or a match created already In corso) or, for a match In corso
-- with no scorer yet, the first account that records a point. Another family member can take over the scoring
-- (public.take_over_match_scoring); the previous scorer then sees the match read-only. In programma and Conclusa
-- matches are not locked. Reading stays open to the whole family.
-- Existing matches are not backfilled: there is no record of who scored their points, so the first account that writes
-- a match In corso becomes its scorer.
begin;

alter table public.matches
  add column if not exists started_by uuid references auth.users(id) on delete set null;

-- Appends a record to the family sync log (pulled by every device of the family), as apply_sync_record does.
create or replace function private.log_sync_change(_family_id uuid, _entity_type text, _entity_id uuid, _payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_revision bigint;
begin
  update public.families
  set sync_revision = sync_revision + 1
  where id = _family_id
  returning sync_revision into new_revision;

  insert into public.sync_changes (family_id, revision, entity_type, entity_id, payload)
  values (_family_id, new_revision, _entity_type, _entity_id, _payload);
  return new_revision;
end;
$$;

-- Match of a set, game or point record (jsonb row or sync payload); null when its parent is not on the server.
create or replace function private.record_match_id(_entity_type text, _family_id uuid, _record jsonb)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result uuid;
begin
  if _record is null then
    return null;
  end if;
  if _entity_type = 'sets' then
    return nullif(_record ->> 'match_id', '')::uuid;
  elsif _entity_type = 'games' then
    select s.match_id into result
    from public.sets s
    where s.family_id = _family_id and s.id = nullif(_record ->> 'set_id', '')::uuid;
  elsif _entity_type = 'points' then
    select s.match_id into result
    from public.games g
    join public.sets s on s.family_id = g.family_id and s.id = g.set_id
    where g.family_id = _family_id and g.id = nullif(_record ->> 'game_id', '')::uuid;
  end if;
  return result;
end;
$$;

-- Whether the signed-in account may write a set, game or point of the match: 'ok' or 'rejected'. A match In corso with
-- no scorer yet is claimed by the caller (logged in the sync log, so every device learns the new scorer).
create or replace function private.scoring_check(_family_id uuid, _match_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  match_status smallint;
  match_scorer uuid;
  claimed_row jsonb;
begin
  if _match_id is null then
    return 'ok';
  end if;
  select m.status_id, m.started_by into match_status, match_scorer
  from public.matches m
  where m.family_id = _family_id and m.id = _match_id
  for update;
  if not found or match_status <> 2 then
    return 'ok';
  end if;
  if match_scorer is null then
    update public.matches as m
    set started_by = auth.uid(), version = m.version + 1, updated_at = pg_catalog.clock_timestamp()
    where m.family_id = _family_id and m.id = _match_id
    returning pg_catalog.to_jsonb(m.*) into claimed_row;
    perform private.log_sync_change(_family_id, 'matches', _match_id, claimed_row);
    return 'ok';
  end if;
  return case when match_scorer = auth.uid() then 'ok' else 'rejected' end;
end;
$$;

-- Row-level check (no claim) used by the write policies: false only for a match In corso scored by another account.
create or replace function private.can_write_match(_family_id uuid, _match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.matches m
    where m.family_id = _family_id
      and m.id = _match_id
      and m.status_id = 2
      and m.started_by is not null
      and m.started_by <> (select auth.uid())
  );
$$;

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
  scorer_check text := 'ok';
  match_scorer uuid;
  current_status integer;
  next_status integer;
  scorer_match_id uuid;
  previous_match_id uuid;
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

  -- Match scorer: while a match is In corso only its scorer writes it and its sets, games and points. The server alone
  -- decides matches.started_by: whoever moves the match to In corso, or the first writer of a match In corso without
  -- a scorer; otherwise it never changes through sync (see public.take_over_match_scoring).
  if target_table = 'matches' then
    current_status := (current_row ->> 'status_id')::integer;
    if current_status = 2 and (current_row ->> 'started_by') is not null
      and (current_row ->> 'started_by')::uuid <> auth.uid() then
      scorer_check := 'rejected';
    else
      next_status := coalesce((_payload ->> 'status_id')::integer, current_status);
      if next_status = 2 and (current_row is null or current_status is distinct from 2
        or (current_row ->> 'started_by') is null) then
        match_scorer := auth.uid();
      else
        match_scorer := (current_row ->> 'started_by')::uuid;
      end if;
    end if;
  elsif target_table in ('sets', 'games', 'points') then
    scorer_match_id := private.record_match_id(target_table, _family_id, _payload);
    scorer_check := private.scoring_check(_family_id, scorer_match_id);
    if scorer_check = 'ok' and current_row is not null then
      previous_match_id := private.record_match_id(target_table, _family_id, current_row);
      if previous_match_id is distinct from scorer_match_id then
        scorer_check := private.scoring_check(_family_id, previous_match_id);
      end if;
    end if;
  end if;

  if scorer_check = 'rejected' then
    prior_result := pg_catalog.jsonb_build_object(
      'status', 'rejected',
      'reason', 'not_scorer',
      'remote_version', coalesce(current_version, 0),
      'record', current_row
    );
  elsif (current_version is null and _base_version <> 0)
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
    if target_table = 'matches' then
      source_payload := source_payload || pg_catalog.jsonb_build_object('started_by', match_scorer);
    end if;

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

-- "Prendi il controllo": the signed-in family member becomes the scorer of a match In corso; the previous scorer's
-- later writes to it are rejected by apply_sync_record.
create or replace function public.take_over_match_scoring(_family_id uuid, _match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  match_status smallint;
  match_scorer uuid;
  match_deleted boolean;
  updated_row jsonb;
  new_revision bigint;
begin
  if auth.uid() is null or _family_id is null or _match_id is null then
    raise exception 'Invalid scorer request';
  end if;
  if not private.is_family_member(_family_id) then
    raise exception 'Family membership required';
  end if;
  select m.status_id, m.started_by, m.deleted into match_status, match_scorer, match_deleted
  from public.matches m
  where m.family_id = _family_id and m.id = _match_id
  for update;
  if not found or match_deleted then
    raise exception 'Match not found';
  end if;
  if match_status <> 2 then
    raise exception 'Only a match in progress has a scorer';
  end if;
  if match_scorer = auth.uid() then
    select pg_catalog.to_jsonb(m.*) into updated_row
    from public.matches m
    where m.family_id = _family_id and m.id = _match_id;
    return pg_catalog.jsonb_build_object('status', 'unchanged', 'record', updated_row);
  end if;

  update public.matches as m
  set started_by = auth.uid(), version = m.version + 1, updated_at = pg_catalog.clock_timestamp()
  where m.family_id = _family_id and m.id = _match_id
  returning pg_catalog.to_jsonb(m.*) into updated_row;
  new_revision := private.log_sync_change(_family_id, 'matches', _match_id, updated_row);
  return pg_catalog.jsonb_build_object(
    'status', 'applied',
    'remote_version', (updated_row ->> 'version')::integer,
    'revision', new_revision,
    'record', updated_row
  );
end;
$$;

-- Direct writes are revoked (everything goes through apply_sync_record); the policies repeat the scorer rule anyway.
drop policy if exists "family members can update matches" on public.matches;
create policy "family members can update matches"
  on public.matches for update to authenticated
  using (private.is_family_member(family_id) and private.can_write_match(family_id, id))
  with check (private.is_family_member(family_id));

drop policy if exists "family members can insert sets" on public.sets;
create policy "family members can insert sets"
  on public.sets for insert to authenticated
  with check (private.is_family_member(family_id) and private.can_write_match(family_id, match_id));
drop policy if exists "family members can update sets" on public.sets;
create policy "family members can update sets"
  on public.sets for update to authenticated
  using (private.is_family_member(family_id) and private.can_write_match(family_id, match_id))
  with check (private.is_family_member(family_id) and private.can_write_match(family_id, match_id));

drop policy if exists "family members can insert games" on public.games;
create policy "family members can insert games"
  on public.games for insert to authenticated
  with check (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.sets s where s.id = set_id)));
drop policy if exists "family members can update games" on public.games;
create policy "family members can update games"
  on public.games for update to authenticated
  using (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.sets s where s.id = set_id)))
  with check (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.sets s where s.id = set_id)));

drop policy if exists "family members can insert points" on public.points;
create policy "family members can insert points"
  on public.points for insert to authenticated
  with check (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.games g join public.sets s on s.id = g.set_id where g.id = game_id)));
drop policy if exists "family members can update points" on public.points;
create policy "family members can update points"
  on public.points for update to authenticated
  using (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.games g join public.sets s on s.id = g.set_id where g.id = game_id)))
  with check (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.games g join public.sets s on s.id = g.set_id where g.id = game_id)));

revoke all on function private.log_sync_change(uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.record_match_id(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.scoring_check(uuid, uuid) from public, anon, authenticated;
revoke all on function private.can_write_match(uuid, uuid) from public, anon;
revoke all on function public.take_over_match_scoring(uuid, uuid) from public, anon;
grant execute on function private.can_write_match(uuid, uuid) to authenticated;
grant execute on function public.take_over_match_scoring(uuid, uuid) to authenticated;

-- Realtime: every write bumps families.sync_revision, so watching the family row tells the other devices to pull.
-- The families select policy already limits the events to the family's members.
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'families'
    ) then
    alter publication supabase_realtime add table public.families;
  end if;
end;
$$;

commit;
