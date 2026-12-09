-- Server-side check that the data of a family (written by its owner or by a Collaboratore) is invisible and
-- untouchable for the accounts of another family and for anyone not signed in.
-- Run it in the Supabase SQL editor (as postgres): it needs at least two families, each with its owner; when a
-- family has a Collaboratore, it is used as family A and the Collaboratore writes too. Everything
-- runs inside a transaction that is rolled back, so no data is left behind.
-- Expected output: a list of "OK ..." notices and no exception.
begin;

do $$
declare
  fam_a uuid;
  owner_a uuid;
  member_a uuid;
  club_a uuid := gen_random_uuid();
  fam_b uuid;
  owner_b uuid;
  player_a uuid := gen_random_uuid();
  probe_id uuid := gen_random_uuid();
  result jsonb;
  stmt text;
  tbl text;
  rows_seen bigint;
  failed boolean;
  data_tables text[] := array[
    'players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points', 'kpi_thresholds',
    'shares', 'share_permissions'];
begin
  select f.id, f.created_by, m.user_id into fam_a, owner_a, member_a
  from public.families f
  left join lateral (
    select fm.user_id from public.family_members fm where fm.family_id = f.id and fm.role = 'member' limit 1
  ) m on true
  order by m.user_id is null, f.created_at
  limit 1;
  select f.id, f.created_by into fam_b, owner_b from public.families f where f.id <> fam_a order by f.created_at limit 1;
  if fam_b is null then
    raise exception 'Two families are needed to test the isolation';
  end if;

  -- 0. Family A's owner records a player: the data the other accounts will look for.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  result := public.apply_sync_record(fam_a, gen_random_uuid(), 'players', player_a, 0, jsonb_build_object(
    'id', player_a, 'first_name', 'Isolamento', 'last_name', 'Test', 'created_at', now(), 'deleted', false));
  if result ->> 'status' <> 'applied' then raise exception 'FAIL 0a: %', result; end if;
  select count(*) into rows_seen from public.players where id = player_a;
  if rows_seen <> 1 then raise exception 'FAIL 0b: the owner does not see the player of the own family'; end if;
  if member_a is not null then
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', member_a, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    result := public.apply_sync_record(fam_a, gen_random_uuid(), 'clubs', club_a, 0, jsonb_build_object(
      'id', club_a, 'name', 'Circolo isolamento test', 'created_at', now(), 'deleted', false));
    if result ->> 'status' <> 'applied' then raise exception 'FAIL 0c: %', result; end if;
    select count(*) into rows_seen from public.players where id = player_a;
    if rows_seen <> 1 then raise exception 'FAIL 0d: the Collaboratore does not see the owner''s player'; end if;
    raise notice 'OK 0: family A (owner and Collaboratore) writes and sees its own data';
  else
    raise notice 'OK 0: family A sees its own data (no Collaboratore found: only the owner writes)';
  end if;

  -- 1. Family B's owner reads nothing of family A, through the tables or the sync functions.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', owner_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  foreach tbl in array data_tables || array['families', 'family_members'] loop
    execute format('select count(*) from public.%I where %I = %L', tbl,
      case when tbl = 'families' then 'id' else 'family_id' end, fam_a) into rows_seen;
    if rows_seen <> 0 then raise exception 'FAIL 1: family B sees % rows of family A in %', rows_seen, tbl; end if;
  end loop;
  raise notice 'OK 1: another family sees no row of family A in any table';

  -- 2. Every function and direct write aimed at family A is refused for family B.
  foreach stmt in array array[
    format('select public.pull_sync_changes(%L, 0)', fam_a),
    format('select public.begin_initial_snapshot(%L)', fam_a),
    format('select public.list_initial_snapshot(%L, 9223372036854775807, %L)', fam_a, 'players'),
    format('select public.apply_sync_record(%L, gen_random_uuid(), %L, %L, 0, %L::jsonb)', fam_a, 'players', probe_id,
      jsonb_build_object('id', probe_id, 'first_name', 'Intruso', 'created_at', now(), 'deleted', false)),
    format('select public.apply_sync_record(%L, gen_random_uuid(), %L, %L, 1, %L::jsonb)', fam_a, 'players', player_a,
      jsonb_build_object('id', player_a, 'first_name', 'Modificato')),
    format('select public.take_over_match_scoring(%L, gen_random_uuid())', fam_a),
    format('select public.list_family_members(%L)', fam_a),
    format('select public.list_family_invitations(%L)', fam_a),
    format('select public.create_family_invitation(gen_random_uuid(), %L, %L)', fam_a, 'intruso@example.com'),
    format('select public.revoke_family_member(%L, %L)', fam_a, owner_a),
    format('select public.leave_family(%L)', fam_a),
    format('select public.delete_family(%L)', fam_a),
    format('insert into public.players (id, family_id, first_name) values (gen_random_uuid(), %L, %L)', fam_a, 'Intruso'),
    format('update public.players set first_name = %L where id = %L', 'Modificato', player_a),
    format('insert into public.kpi_thresholds (family_id, key, value) values (%L, %L, 1)', fam_a, 'test'),
    'select * from public.sync_changes',
    'select * from public.sync_entity_snapshots',
    'select * from public.sync_operations',
    'select * from public.family_invitations'
  ] loop
    failed := false;
    begin
      execute stmt;
    exception when others then
      failed := true;
    end;
    if not failed then raise exception 'FAIL 2: family B could run: %', stmt; end if;
  end loop;
  raise notice 'OK 2: every read, write and admin function aimed at family A is refused for family B';

  -- 3. Family B writes in its own family a record that reuses the id of family A's player: refused, nothing leaks.
  result := public.apply_sync_record(fam_b, gen_random_uuid(), 'players', player_a, 0, jsonb_build_object(
    'id', player_a, 'first_name', 'Intruso', 'created_at', now(), 'deleted', false));
  if result ->> 'status' <> 'conflict' or coalesce(result -> 'record', 'null'::jsonb) <> 'null'::jsonb then
    raise exception 'FAIL 3: %', result;
  end if;
  raise notice 'OK 3: reusing an id of family A gives a conflict without the record';

  -- 4. Family B cannot hang its own match on family A's player (the family is part of every foreign key).
  set constraints all immediate;
  failed := false;
  begin
    perform public.apply_sync_record(fam_b, gen_random_uuid(), 'matches', probe_id, 0, jsonb_build_object(
      'id', probe_id, 'match_date', current_date, 'player_id', player_a, 'opponent', 'Test isolamento',
      'number_of_sets', 3, 'last_set_type', 'normal', 'status_id', 1, 'created_at', now(), 'deleted', false));
  exception when foreign_key_violation then
    failed := true;
  end;
  set constraints all deferred;
  if not failed then raise exception 'FAIL 4: a match of family B references the player of family A'; end if;
  raise notice 'OK 4: no cross-family reference can be written';

  -- 5. Nobody signed in (anon) reads or calls anything; only the invitation preview answers, and only "invalid"
  -- without a real token.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  foreach stmt in array (
    select array_agg(format('select count(*) from public.%I', t)) from unnest(data_tables || array['families', 'family_members']) t
  ) || array[
    format('select public.pull_sync_changes(%L, 0)', fam_a),
    format('select public.list_initial_snapshot(%L, 0, %L)', fam_a, 'players'),
    format('select public.list_family_members(%L)', fam_a),
    format('select public.apply_sync_record(%L, gen_random_uuid(), %L, %L, 0, %L::jsonb)', fam_a, 'players', probe_id,
      jsonb_build_object('id', probe_id, 'first_name', 'Anonimo')),
    format('select public.accept_family_invitation(%L)', repeat('0', 64))
  ] loop
    failed := false;
    begin
      execute stmt;
    exception when others then
      failed := true;
    end;
    if not failed then raise exception 'FAIL 5a: anon could run: %', stmt; end if;
  end loop;
  if (select p.status from public.get_family_invitation_preview(repeat('0', 64)) p) <> 'invalid' then
    raise exception 'FAIL 5b: the invitation preview answers a made-up token';
  end if;
  raise notice 'OK 5: a visitor not signed in reads nothing; the invitation preview only says "invalid"';

  execute 'reset role';
end;
$$;

rollback;
