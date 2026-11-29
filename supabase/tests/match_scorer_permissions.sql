-- Server-side check of the match scorer rule (migration 20261129_match_scorer.sql).
-- Run it in the Supabase SQL editor after the migration: it needs a family with an owner and at least one
-- Collaboratore. Everything runs inside a transaction that is rolled back, so no data is left behind
-- (the deferred foreign keys of the test match to player/tournament are never checked).
-- Expected output: a list of "OK ..." notices and no exception.
begin;

do $$
declare
  fam uuid;
  owner_id uuid;
  member_id uuid;
  match_id uuid := gen_random_uuid();
  set_id uuid := gen_random_uuid();
  game_id uuid := gen_random_uuid();
  point_id uuid := gen_random_uuid();
  result jsonb;
  match_version integer;
begin
  select f.id, o.user_id, m.user_id into fam, owner_id, member_id
  from public.families f
  join public.family_members o on o.family_id = f.id and o.role = 'owner'
  join public.family_members m on m.family_id = f.id and m.role = 'member'
  limit 1;
  if fam is null then
    raise exception 'No family with an owner and a Collaboratore to test with';
  end if;

  -- 1. The owner creates a match already In corso: the server makes the owner its scorer.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  result := public.apply_sync_record(fam, gen_random_uuid(), 'matches', match_id, 0, jsonb_build_object(
    'id', match_id, 'match_date', current_date, 'player_id', gen_random_uuid(), 'opponent', 'Test scorer',
    'number_of_sets', 3, 'last_set_type', 'normal', 'first_server', 'player', 'status_id', 2,
    'started_by', member_id, 'created_at', now(), 'deleted', false));
  if result ->> 'status' <> 'applied' or result -> 'record' ->> 'started_by' <> owner_id::text then
    raise exception 'FAIL 1: %', result;
  end if;
  match_version := (result ->> 'remote_version')::integer;
  raise notice 'OK 1: the account that starts the match is its scorer (the started_by sent by the client is ignored)';

  -- 2. The scorer records a set.
  result := public.apply_sync_record(fam, gen_random_uuid(), 'sets', set_id, 0, jsonb_build_object(
    'id', set_id, 'match_id', match_id, 'set_number', 1, 'status_id', 2, 'created_at', now(), 'deleted', false));
  if result ->> 'status' <> 'applied' then raise exception 'FAIL 2: %', result; end if;
  raise notice 'OK 2: the scorer can write';

  -- 3. The Collaboratore tries to write the match, a game and to change the set: refused, nothing written.
  perform set_config('request.jwt.claims', json_build_object('sub', member_id, 'role', 'authenticated')::text, true);
  result := public.apply_sync_record(fam, gen_random_uuid(), 'matches', match_id, match_version, jsonb_build_object(
    'id', match_id, 'status_id', 3));
  if result ->> 'status' <> 'rejected' or result ->> 'reason' <> 'not_scorer' then raise exception 'FAIL 3a: %', result; end if;
  result := public.apply_sync_record(fam, gen_random_uuid(), 'games', game_id, 0, jsonb_build_object(
    'id', game_id, 'set_id', set_id, 'game_number', 1, 'created_at', now(), 'deleted', false));
  if result ->> 'status' <> 'rejected' then raise exception 'FAIL 3b: %', result; end if;
  result := public.apply_sync_record(fam, gen_random_uuid(), 'sets', set_id, 1, jsonb_build_object(
    'id', set_id, 'match_id', match_id, 'set_number', 1, 'deleted', true));
  if result ->> 'status' <> 'rejected' then raise exception 'FAIL 3c: %', result; end if;
  if exists (select 1 from public.games g where g.id = game_id)
    or (select s.deleted from public.sets s where s.id = set_id)
    or (select m.status_id from public.matches m where m.id = match_id) <> 2 then
    raise exception 'FAIL 3d: a refused write changed the data';
  end if;
  raise notice 'OK 3: another family member gets a server error (rejected / not_scorer) and nothing is written';

  -- 4. The Collaboratore takes over: now the owner is refused and the Collaboratore can write.
  result := public.take_over_match_scoring(fam, match_id);
  if result ->> 'status' <> 'applied' or result -> 'record' ->> 'started_by' <> member_id::text then
    raise exception 'FAIL 4a: %', result;
  end if;
  result := public.apply_sync_record(fam, gen_random_uuid(), 'games', game_id, 0, jsonb_build_object(
    'id', game_id, 'set_id', set_id, 'game_number', 1, 'created_at', now(), 'deleted', false));
  if result ->> 'status' <> 'applied' then raise exception 'FAIL 4b: %', result; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  result := public.apply_sync_record(fam, gen_random_uuid(), 'points', point_id, 0, jsonb_build_object(
    'id', point_id, 'game_id', game_id, 'point_number', 1, 'shot_count', 1, 'won', true, 'serving', true,
    'point_type_id', 4, 'created_at', now(), 'deleted', false));
  if result ->> 'status' <> 'rejected' then raise exception 'FAIL 4c: %', result; end if;
  raise notice 'OK 4: after the take over the previous scorer is refused';

  -- 5. A Conclusa match is not locked: the scorer completes it, then the owner can edit it.
  perform set_config('request.jwt.claims', json_build_object('sub', member_id, 'role', 'authenticated')::text, true);
  select m.version into match_version from public.matches m where m.id = match_id;
  result := public.apply_sync_record(fam, gen_random_uuid(), 'matches', match_id, match_version, jsonb_build_object(
    'id', match_id, 'status_id', 3));
  if result ->> 'status' <> 'applied' then raise exception 'FAIL 5a: %', result; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  result := public.apply_sync_record(fam, gen_random_uuid(), 'points', point_id, 0, jsonb_build_object(
    'id', point_id, 'game_id', game_id, 'point_number', 1, 'shot_count', 1, 'won', true, 'serving', true,
    'point_type_id', 4, 'created_at', now(), 'deleted', false));
  if result ->> 'status' <> 'applied' then raise exception 'FAIL 5b: %', result; end if;
  raise notice 'OK 5: a finished match can be edited by any family member';
end;
$$;

rollback;
