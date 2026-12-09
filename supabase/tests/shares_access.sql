-- Server-side check of the read-only shares (migration 20261209_shares.sql): public link (valid, expired, revoked,
-- made-up token, rate limit), email share (right email, different email), frozen matches, who can create and revoke,
-- and that nobody reads the tables directly through a share.
-- Run it in the Supabase SQL editor (as postgres) after the migration. It needs a family with its owner and one more
-- account with a confirmed email that is not a member of that family (the recipient); when the family has a
-- Collaboratore, the share permission is tested too. The test match is written here; everything runs inside a
-- transaction that is rolled back, so no data is left behind.
-- Expected output: a list of "OK ..." notices and no exception.
begin;

do $$
declare
  fam uuid;
  owner_id uuid;
  member_id uuid;
  recipient_id uuid;
  recipient_email text;
  player_id uuid := gen_random_uuid();
  match_id uuid := gen_random_uuid();
  other_match_id uuid := gen_random_uuid();
  set_id uuid := gen_random_uuid();
  game_id uuid := gen_random_uuid();
  created record;
  link_token text;
  link_share uuid;
  email_share uuid;
  foreign_share uuid;
  trend_token text;
  result jsonb;
  rows_seen bigint;
  failed boolean;
  stmt text;
begin
  select f.id, f.created_by, m.user_id into fam, owner_id, member_id
  from public.families f
  left join lateral (
    select fm.user_id from public.family_members fm where fm.family_id = f.id and fm.role = 'member' limit 1
  ) m on true
  order by m.user_id is null, f.created_at
  limit 1;
  select u.id, lower(btrim(u.email)) into recipient_id, recipient_email
  from auth.users u
  where u.email_confirmed_at is not null and u.email is not null
    and not exists (select 1 from public.family_members fm where fm.family_id = fam and fm.user_id = u.id)
  limit 1;
  if fam is null or recipient_id is null then
    raise exception 'A family and one more account with a confirmed email (not in that family) are needed';
  end if;
  delete from private.share_access_log;

  -- 0. A concluded match of the family (written as postgres, rolled back at the end) and one more match that is not
  -- shared.
  insert into public.players (id, family_id, first_name, last_name) values (player_id, fam, 'Condivisione', 'Test');
  insert into public.matches (id, family_id, match_date, player_id, opponent, number_of_sets, last_set_type,
    first_server, status_id)
  values (match_id, fam, current_date - 1, player_id, 'Avversario test', 3, 'normal', 'player', 3),
         (other_match_id, fam, current_date - 2, player_id, 'Non condiviso', 3, 'normal', 'player', 3);
  insert into public.sets (id, family_id, match_id, set_number, status_id) values (set_id, fam, match_id, 1, 2);
  insert into public.games (id, family_id, set_id, game_number, status_id) values (game_id, fam, set_id, 1, 2);
  insert into public.points (id, family_id, game_id, point_number, shot_count, won, serving, point_type_id)
  values (gen_random_uuid(), fam, game_id, 1, 1, true, true, 5),
         (gen_random_uuid(), fam, game_id, 2, 4, false, true, 2);

  -- 1. The owner creates a public link to the statistics of the match: the token is returned once, only its hash is
  -- stored.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select * into created from public.create_share(fam, 'match_stats', 'link', player_id, array[match_id], '{}',
    '{"filter": 1}'::jsonb, null, now() + interval '1 day');
  link_token := created.share_token;
  link_share := created.share_id;
  if link_token !~ '^[0-9a-f]{64}$' then raise exception 'FAIL 1a: token %', link_token; end if;
  execute 'reset role';
  if exists (select 1 from public.shares s where s.id = link_share and s.token_hash = link_token) then
    raise exception 'FAIL 1b: the token is stored in clear';
  end if;
  raise notice 'OK 1: the owner creates a link; only the hash of the 32-byte token is stored';

  -- 2. Anyone (anon) reads it: only that match, with its points and the filter of the share.
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  result := public.get_shared_resource_by_token(link_token);
  if result ->> 'status' <> 'active' or jsonb_array_length(result -> 'matches') <> 1
    or result -> 'matches' -> 0 ->> 'id' <> match_id::text or jsonb_array_length(result -> 'points') <> 2
    or result -> 'params' -> 'filter' <> '1'::jsonb or result -> 'matches' -> 0 ? 'family_id' then
    raise exception 'FAIL 2a: %', result;
  end if;
  raise notice 'OK 2: a valid token gives the data of that match only, without family ids';

  -- 3. A made-up or malformed token says only "invalid".
  if public.get_shared_resource_by_token(repeat('a', 64)) <> '{"status": "invalid"}'::jsonb
    or public.get_shared_resource_by_token('not-a-token') <> '{"status": "invalid"}'::jsonb then
    raise exception 'FAIL 3: a made-up token is not invalid';
  end if;
  raise notice 'OK 3: a made-up token gives "invalid" and no data';

  -- 4. Nobody signed in reads the tables directly.
  foreach stmt in array array[
    'select count(*) from public.shares', 'select count(*) from public.share_permissions',
    'select count(*) from public.matches', 'select count(*) from public.points', 'select count(*) from public.players',
    'select count(*) from private.share_access_log',
    format('select public.create_share(%L, %L, %L, %L, array[%L]::uuid[], %L, %L, null, now() + interval %L)',
      fam, 'match_stats', 'link', player_id, match_id, '{}', '{}', '1 day'),
    format('select public.revoke_share(%L)', link_share),
    format('select public.list_shares(%L)', fam),
    format('select public.get_shared_resource_for_me(%L)', link_share),
    'select public.list_shared_with_me()'
  ] loop
    failed := false;
    begin
      execute stmt;
    exception when others then
      failed := true;
    end;
    if not failed then raise exception 'FAIL 4: anon could run: %', stmt; end if;
  end loop;
  raise notice 'OK 4: a visitor not signed in reads no table and calls no owner or recipient function';

  -- 5. Expired: the link answers "expired" and no data.
  execute 'reset role';
  update public.shares s set created_at = now() - interval '2 days', expires_at = now() - interval '1 day'
  where s.id = link_share;
  execute 'set local role anon';
  if public.get_shared_resource_by_token(link_token) <> '{"status": "expired"}'::jsonb then
    raise exception 'FAIL 5: expired link';
  end if;
  execute 'reset role';
  update public.shares s set expires_at = now() + interval '1 day' where s.id = link_share;
  raise notice 'OK 5: an expired link says "expired" without data';

  -- 6. Revoked by the owner: "revoked" and no data.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.revoke_share(link_share);
  perform public.revoke_share(link_share); -- idempotent
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  if public.get_shared_resource_by_token(link_token) <> '{"status": "revoked"}'::jsonb then
    raise exception 'FAIL 6: revoked link';
  end if;
  raise notice 'OK 6: a revoked link says "revoked" without data';

  -- 7. Email share: the address is compared lower + trim; the recipient lists it and reads it.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select share_id into email_share from public.create_share(fam, 'match_kpi', 'email', player_id, array[match_id],
    array[match_id], '{}', '  ' || upper(recipient_email) || ' ', null);
  select share_id into foreign_share from public.create_share(fam, 'match_kpi', 'email', player_id, array[match_id],
    array[match_id], '{}', 'nessuno.condivisione.test@example.invalid', null);
  execute 'reset role';
  if (select s.recipient_email from public.shares s where s.id = email_share) <> recipient_email then
    raise exception 'FAIL 7a: the recipient email is not normalized';
  end if;
  perform set_config('request.jwt.claims', json_build_object(
    'sub', recipient_id, 'role', 'authenticated', 'email', recipient_email)::text, true);
  execute 'set local role authenticated';
  if not exists (select 1 from public.list_shared_with_me() l where l.id = email_share)
    or exists (select 1 from public.list_shared_with_me() l where l.id = foreign_share) then
    raise exception 'FAIL 7b: list_shared_with_me';
  end if;
  result := public.get_shared_resource_for_me(email_share);
  if result ->> 'status' <> 'active' or jsonb_array_length(result -> 'matches') <> 1 then
    raise exception 'FAIL 7c: %', result;
  end if;
  raise notice 'OK 7: the right email (any case, with spaces) lists and reads the share';

  -- 8. A different email: "forbidden", like a share that does not exist; a link share cannot be read by id.
  if public.get_shared_resource_for_me(foreign_share) <> '{"status": "forbidden"}'::jsonb
    or public.get_shared_resource_for_me(gen_random_uuid()) <> '{"status": "forbidden"}'::jsonb
    or public.get_shared_resource_for_me(link_share) <> '{"status": "forbidden"}'::jsonb then
    raise exception 'FAIL 8: a share addressed to another email is readable';
  end if;
  raise notice 'OK 8: a share addressed to another email gives "forbidden"';

  -- 9. The recipient does not read the family's tables, nor the token hashes, nor other shares; it cannot share,
  -- revoke or list the family's shares.
  select count(*) into rows_seen from public.matches m where m.family_id = fam;
  if rows_seen <> 0 then raise exception 'FAIL 9a: the recipient sees % matches', rows_seen; end if;
  select count(*) into rows_seen from public.points p where p.family_id = fam;
  if rows_seen <> 0 then raise exception 'FAIL 9b: the recipient sees % points', rows_seen; end if;
  select count(*) into rows_seen from public.shares s where s.family_id = fam;
  if rows_seen <> 1 then raise exception 'FAIL 9c: the recipient sees % shares instead of its own', rows_seen; end if;
  foreach stmt in array array[
    'select token_hash from public.shares',
    format('update public.shares set revoked_at = null where id = %L', link_share),
    format('insert into public.shares (family_id, owner_id, resource_type, resource_params, mode, recipient_email) values (%L, %L, %L, %L, %L, %L)',
      fam, recipient_id, 'match_kpi', jsonb_build_object('player_id', player_id, 'match_ids', jsonb_build_array(match_id), 'match_id', match_id), 'email', recipient_email),
    format('select public.create_share(%L, %L, %L, %L, array[%L]::uuid[], %L, %L, %L, null)',
      fam, 'match_kpi', 'email', player_id, match_id, '{}', '{}', 'altro@example.com'),
    format('select public.revoke_share(%L)', email_share),
    format('select public.list_shares(%L)', fam),
    format('select public.set_share_permission(%L, %L, true)', fam, recipient_id)
  ] loop
    failed := false;
    begin
      execute stmt;
    exception when others then
      failed := true;
    end;
    if not failed then raise exception 'FAIL 9d: the recipient could run: %', stmt; end if;
  end loop;
  raise notice 'OK 9: the recipient reads only its share, through the function; no table, no hash, no admin action';

  -- 10. Revoked email share: "revoked" and gone from the list.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.revoke_share(email_share);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object(
    'sub', recipient_id, 'role', 'authenticated', 'email', recipient_email)::text, true);
  execute 'set local role authenticated';
  if public.get_shared_resource_for_me(email_share) <> '{"status": "revoked"}'::jsonb
    or exists (select 1 from public.list_shared_with_me() l where l.id = email_share) then
    raise exception 'FAIL 10: revoked email share';
  end if;
  raise notice 'OK 10: a revoked email share says "revoked" and leaves the list';

  -- 11. Frozen matches: a KPI trend shared on one match keeps showing that match after a newer one is recorded.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select share_token into trend_token from public.create_share(fam, 'kpi_trend', 'link', player_id, array[match_id],
    array[match_id], '{"n": 5}'::jsonb, null, now() + interval '7 days');
  execute 'reset role';
  insert into public.matches (id, family_id, match_date, player_id, opponent, number_of_sets, last_set_type,
    first_server, status_id)
  values (gen_random_uuid(), fam, current_date, player_id, 'Partita successiva', 3, 'normal', 'player', 3);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  result := public.get_shared_resource_by_token(trend_token);
  if result ->> 'status' <> 'active' or jsonb_array_length(result -> 'matches') <> 1
    or result -> 'params' -> 'n' <> '5'::jsonb then
    raise exception 'FAIL 11: %', result;
  end if;
  raise notice 'OK 11: the shared matches are frozen when the share is created';

  -- 12. Invalid requests of the owner are refused: missing expiry for a link, a match of another player or not
  -- existing, a set filter out of range.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  foreach stmt in array array[
    format('select public.create_share(%L, %L, %L, %L, array[%L]::uuid[])', fam, 'match_stats', 'link', player_id, match_id),
    format('select public.create_share(%L, %L, %L, %L, array[%L]::uuid[], %L, %L, null, now() + interval %L)',
      fam, 'match_stats', 'link', player_id, gen_random_uuid(), '{}', '{}', '1 day'),
    format('select public.create_share(%L, %L, %L, %L, array[%L]::uuid[], %L, %L, null, now() + interval %L)',
      fam, 'match_stats', 'link', gen_random_uuid(), match_id, '{}', '{}', '1 day'),
    format('select public.create_share(%L, %L, %L, %L, array[%L]::uuid[], %L, %L, null, now() + interval %L)',
      fam, 'match_stats', 'link', player_id, match_id, '{}', '{"filter": 9}', '1 day'),
    format('select public.create_share(%L, %L, %L, %L, array[%L, %L]::uuid[], %L, %L, null, now() + interval %L)',
      fam, 'match_kpi', 'link', player_id, match_id, other_match_id, '{}', '{}', '1 day'),
    format('select public.create_share(%L, %L, %L, %L, array[%L]::uuid[], %L, %L, null, now() + interval %L)',
      fam, 'kpi_trend', 'link', player_id, match_id, '{}', '{}', '1 day'),
    format('select public.create_share(%L, %L, %L, %L, array[%L]::uuid[], %L, %L, %L, null)',
      fam, 'match_kpi', 'email', player_id, match_id, '{}', '{}', 'non-una-email')
  ] loop
    failed := false;
    begin
      execute stmt;
    exception when others then
      failed := true;
    end;
    if not failed then raise exception 'FAIL 12: the owner could run: %', stmt; end if;
  end loop;
  raise notice 'OK 12: shares with invalid matches, filters, expiry or email are refused';

  -- 13. A Collaboratore shares only once the owner allows it; withdrawing the permission revokes its shares.
  if member_id is not null then
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', member_id, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    failed := false;
    begin
      perform public.create_share(fam, 'match_stats', 'link', player_id, array[match_id], '{}', '{}', null,
        now() + interval '1 day');
    exception when others then
      failed := true;
    end;
    if not failed or public.can_create_shares(fam) then raise exception 'FAIL 13a: a Collaboratore shares without permission'; end if;
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.set_share_permission(fam, member_id, true);
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', member_id, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select share_token into link_token from public.create_share(fam, 'match_stats', 'link', player_id, array[match_id],
      '{}', '{}', null, now() + interval '1 day');
    if not public.can_create_shares(fam) then raise exception 'FAIL 13b: can_create_shares'; end if;
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.set_share_permission(fam, member_id, false);
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    execute 'set local role anon';
    if public.get_shared_resource_by_token(link_token) <> '{"status": "revoked"}'::jsonb then
      raise exception 'FAIL 13c: the Collaboratore''s link still works after the permission is withdrawn';
    end if;
    raise notice 'OK 13: a Collaboratore shares only with the owner''s permission; withdrawing it revokes the links';
  else
    raise notice 'OK 13: skipped (the family has no Collaboratore)';
  end if;

  -- 14. Rate limit: after 10 unknown tokens in a minute the same client is stopped, even with a valid token.
  execute 'reset role';
  delete from private.share_access_log;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  for i in 1..10 loop
    perform public.get_shared_resource_by_token(repeat('b', 64));
  end loop;
  if public.get_shared_resource_by_token(trend_token) <> '{"status": "rate_limited"}'::jsonb then
    raise exception 'FAIL 14: no rate limit after 10 unknown tokens';
  end if;
  raise notice 'OK 14: too many unknown tokens from one client are stopped';

  execute 'reset role';
end;
$$;

rollback;
