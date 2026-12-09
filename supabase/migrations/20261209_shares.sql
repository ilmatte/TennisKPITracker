-- Read-only sharing of match statistics and KPIs (migration 20261209_shares.sql).
--
-- Two modes, both read-only and independent from the family / Collaboratore model (whose tables, functions and
-- policies are not changed):
--   - link:  anyone with the link, signed in or not, until expires_at (mandatory) or until it is revoked. The link
--            carries a random 32-byte token; only its SHA-256 hash is stored.
--   - email: one Google account (recipient_email, compared lower + trim), until it is revoked or expires_at (optional).
-- Shared data are read ONLY through the SECURITY DEFINER functions below, which check token / email, expiry and
-- revocation and return the data of that one resource. Nobody gets direct access to the sporting tables through a
-- share. resource_params freezes the matches of the share (match_ids) and the reference matches of the KPIs
-- (ref_match_ids, the last 10 when the share was created), so the link never picks up newer matches.
--
-- Who can share: the family owner, and the Collaboratori the owner authorizes (public.share_permissions, managed from
-- Impostazioni › Condivisioni). The family owner sees and revokes every share of the family; a Collaboratore sees and
-- revokes its own. A share stops working when its creator loses the right to share (permission withdrawn or removed
-- from the family).
--
-- Run it once in the Supabase SQL Editor, after initial_schema.sql. The same statements are at the end of
-- initial_schema.sql, so a new project created from that script needs nothing else.
begin;

-- Collaboratori authorized by the family owner to create shares. The family owner can always share. A row goes away
-- with the membership it refers to.
create table public.share_permissions (
  family_id uuid not null,
  user_id uuid not null,
  granted_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (family_id, user_id),
  constraint share_permissions_member_fkey foreign key (family_id, user_id)
    references public.family_members(family_id, user_id) on delete cascade
);

create table public.shares (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null,
  -- Who created the share (the family owner or an authorized Collaboratore).
  owner_id uuid not null,
  created_at timestamptz not null default now(),
  resource_type text not null
    constraint shares_resource_type_check check (resource_type in ('match_stats', 'match_kpi', 'kpi_trend')),
  -- player_id, match_ids (frozen; one for match_stats / match_kpi, plus match_id), ref_match_ids (the last 10 matches
  -- of the player when the share was created, reference of the KPIs), filter (match_stats: 'match' or a set number),
  -- n (kpi_trend: 5, 10 or 0 = all).
  resource_params jsonb not null,
  mode text not null constraint shares_mode_check check (mode in ('link', 'email')),
  token_hash text unique,
  recipient_email text,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_accessed_at timestamptz,
  access_count integer not null default 0 check (access_count >= 0),
  constraint shares_owner_member_fkey foreign key (family_id, owner_id)
    references public.family_members(family_id, user_id) on delete cascade,
  constraint shares_mode_fields_check check (
    (mode = 'link' and token_hash ~ '^[0-9a-f]{64}$' and recipient_email is null and expires_at is not null)
    or (mode = 'email' and token_hash is null and recipient_email is not null
      and recipient_email = lower(btrim(recipient_email))
      and recipient_email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
  ),
  constraint shares_params_check check (
    jsonb_typeof(resource_params) = 'object'
    and jsonb_typeof(resource_params -> 'player_id') = 'string'
    and jsonb_typeof(resource_params -> 'match_ids') = 'array'
    and jsonb_array_length(resource_params -> 'match_ids') > 0
    and (resource_type = 'kpi_trend' or (
      jsonb_array_length(resource_params -> 'match_ids') = 1
      and jsonb_typeof(resource_params -> 'match_id') = 'string'))
    and (resource_type <> 'kpi_trend' or resource_params ->> 'n' in ('0', '5', '10'))
  ),
  constraint shares_expiry_check check (expires_at is null or expires_at > created_at),
  constraint shares_revocation_check check (revoked_at is null or revoked_at >= created_at)
);

create index shares_owner_idx on public.shares(owner_id, created_at desc);
create index shares_family_idx on public.shares(family_id, created_at desc);
create index shares_recipient_idx on public.shares(recipient_email)
  where mode = 'email' and revoked_at is null;

-- Basic rate limit of the public link: reads per client (hashed IP) in the last minute. Private schema: never exposed.
create table private.share_access_log (
  id bigint generated always as identity primary key,
  client_key text not null,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index share_access_log_client_idx on private.share_access_log(client_key, created_at);
create index share_access_log_created_idx on private.share_access_log(created_at);

-- Helpers ---------------------------------------------------------------------------------------------------------

create function private.can_create_shares(_family_id uuid, _user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.family_members fm
    where fm.family_id = _family_id
      and fm.user_id = _user_id
      and (fm.role = 'owner' or exists (
        select 1 from public.share_permissions sp
        where sp.family_id = fm.family_id and sp.user_id = fm.user_id
      ))
  );
$$;

-- active | expired | revoked. A share whose creator can no longer share counts as revoked.
create function private.share_state(_share public.shares)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when _share.revoked_at is not null then 'revoked'
    when _share.expires_at is not null and _share.expires_at <= now() then 'expired'
    when not private.can_create_shares(_share.family_id, _share.owner_id) then 'revoked'
    else 'active'
  end;
$$;

-- Matches read by the share: the frozen ones and the reference ones.
create function private.share_match_ids(_params jsonb)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg(ids.value::uuid), '{}'::uuid[])
  from (
    select pg_catalog.jsonb_array_elements_text(coalesce(_params -> 'match_ids', '[]'::jsonb)) as value
    union
    select pg_catalog.jsonb_array_elements_text(coalesce(_params -> 'ref_match_ids', '[]'::jsonb))
  ) ids;
$$;

-- Name shown in the read-only banner: the Google name of the creator, else the part of the email before the @.
create function private.share_owner_name(_family_id uuid, _user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    private.user_display_name(_user_id),
    (select pg_catalog.split_part(fm.member_email, '@', 1)
     from public.family_members fm where fm.family_id = _family_id and fm.user_id = _user_id)
  );
$$;

-- What a list row says about the shared resource: player, and the match (single-match shares) or the number of matches.
create function private.share_summary(_share public.shares)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'player_name', (
      select nullif(pg_catalog.btrim(p.first_name || ' ' || p.last_name), '')
      from public.players p
      where p.family_id = _share.family_id and p.id = (_share.resource_params ->> 'player_id')::uuid
    ),
    'opponent', (
      select m.opponent from public.matches m
      where _share.resource_type <> 'kpi_trend'
        and m.family_id = _share.family_id and m.id = (_share.resource_params ->> 'match_id')::uuid
    ),
    'match_date', (
      select m.match_date from public.matches m
      where _share.resource_type <> 'kpi_trend'
        and m.family_id = _share.family_id and m.id = (_share.resource_params ->> 'match_id')::uuid
    ),
    'match_count', pg_catalog.jsonb_array_length(_share.resource_params -> 'match_ids'),
    'n', _share.resource_params -> 'n'
  );
$$;

-- The data of one shared resource, and nothing else of the family: the player (name and ranking), the shared and
-- reference matches of that player with their points, the names of their tournaments and the KPI thresholds of the
-- player. Family ids and scorer accounts are left out.
create function private.share_payload(_share public.shares)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ids uuid[] := private.share_match_ids(_share.resource_params);
  shared_player uuid := (_share.resource_params ->> 'player_id')::uuid;
begin
  return pg_catalog.jsonb_build_object(
    'resource_type', _share.resource_type,
    'params', _share.resource_params,
    'expires_at', _share.expires_at,
    'shared_by', private.share_owner_name(_share.family_id, _share.owner_id),
    'player', (
      select pg_catalog.jsonb_build_object(
        'id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'ranking_id', p.ranking_id)
      from public.players p
      where p.family_id = _share.family_id and p.id = shared_player
    ),
    'matches', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(m) - 'family_id' - 'started_by' - 'opponent_id')
      from public.matches m
      where m.family_id = _share.family_id and m.id = any(ids) and m.player_id = shared_player and not m.deleted
    ), '[]'::jsonb),
    'points', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', pt.id, 'match_id', s.match_id, 'game_id', pt.game_id,
          'set_number', s.set_number, 'game_number', g.game_number, 'point_number', pt.point_number,
          'won', pt.won, 'serving', pt.serving, 'second_serve', pt.second_serve,
          'point_type_id', pt.point_type_id, 'shot_count', pt.shot_count, 'context_id', pt.context_id,
          'created_at', pt.created_at, 'updated_at', pt.updated_at, 'version', pt.version)
        order by s.match_id, s.set_number, g.game_number, pt.point_number)
      from public.sets s
      join public.matches m on m.family_id = s.family_id and m.id = s.match_id
      join public.games g on g.family_id = s.family_id and g.set_id = s.id
      join public.points pt on pt.family_id = g.family_id and pt.game_id = g.id
      where s.family_id = _share.family_id and s.match_id = any(ids)
        and m.player_id = shared_player and not m.deleted
        and not s.deleted and not g.deleted and not pt.deleted
    ), '[]'::jsonb),
    'tournaments', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', t.id, 'name', t.name))
      from public.tournaments t
      where t.family_id = _share.family_id and not t.deleted and t.id in (
        select m.tournament_id from public.matches m where m.family_id = _share.family_id and m.id = any(ids)
      )
    ), '[]'::jsonb),
    'thresholds', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('player_id', kt.player_id, 'key', kt.key, 'value', kt.value))
      from public.kpi_thresholds kt
      where kt.family_id = _share.family_id and (kt.player_id is null or kt.player_id = shared_player)
    ), '[]'::jsonb)
  );
end;
$$;

-- Client of the current API request (first address of x-forwarded-for), hashed: raw addresses are never stored.
create function private.share_client_key()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  headers jsonb;
  address text;
begin
  begin
    headers := nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb;
  exception when others then
    headers := null;
  end;
  address := pg_catalog.btrim(pg_catalog.split_part(
    coalesce(headers ->> 'cf-connecting-ip', headers ->> 'x-forwarded-for', headers ->> 'x-real-ip', ''), ',', 1));
  return private.invitation_token_hash('share-client:' || coalesce(nullif(address, ''), 'unknown'));
end;
$$;

-- true when the client may read once more: at most 60 reads and 10 unknown tokens per minute.
create function private.share_rate_allowed(_client_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  reads integer;
  misses integer;
begin
  delete from private.share_access_log l where l.created_at < now() - interval '1 hour';
  select count(*), count(*) filter (where not l.success) into reads, misses
  from private.share_access_log l
  where l.client_key = _client_key and l.created_at > now() - interval '1 minute';
  return reads < 60 and misses < 10;
end;
$$;

-- Confirmed email of the signed-in account, lower + trim, when it is the email of the JWT too.
create function private.current_share_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.lower(pg_catalog.btrim(u.email))
  from auth.users u
  where u.id = (select auth.uid())
    and u.email_confirmed_at is not null
    and pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(auth.jwt() ->> 'email'));
$$;

-- Owner functions -------------------------------------------------------------------------------------------------

-- Creates a share and returns its id; for a link, also the token (returned only here, never stored) and the expiry.
-- _match_ids: the shared matches (one for match_stats / match_kpi); _ref_match_ids: the last 10 matches of the player
-- (reference of the KPIs); _filters: {"filter": "match" | set number} for match_stats, {"n": 5 | 10 | 0} for
-- kpi_trend. Every match must belong to the family and to the player, not be deleted and not be In programma.
create function public.create_share(
  _family_id uuid,
  _resource_type text,
  _mode text,
  _player_id uuid,
  _match_ids uuid[],
  _ref_match_ids uuid[] default '{}',
  _filters jsonb default '{}',
  _recipient_email text default null,
  _expires_at timestamptz default null
)
returns table (share_id uuid, share_token text, share_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid := gen_random_uuid();
  normalized_email text := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(_recipient_email, ''))), '');
  filters jsonb := coalesce(_filters, '{}'::jsonb);
  ids uuid[];
  ref_ids uuid[];
  all_ids uuid[];
  params jsonb;
  pgcrypto_schema name;
  raw_token text;
  raw_token_hash text;
begin
  if auth.uid() is null or _family_id is null or not private.can_create_shares(_family_id, auth.uid()) then
    raise exception 'Not allowed to create shares';
  end if;
  if _resource_type is null or _resource_type not in ('match_stats', 'match_kpi', 'kpi_trend') then
    raise exception 'Invalid share resource';
  end if;
  if _mode is null or _mode not in ('link', 'email') then
    raise exception 'Invalid share mode';
  end if;

  select coalesce(pg_catalog.array_agg(distinct x), '{}'::uuid[]) into ids
  from pg_catalog.unnest(coalesce(_match_ids, '{}'::uuid[])) x where x is not null;
  select coalesce(pg_catalog.array_agg(distinct x), '{}'::uuid[]) into ref_ids
  from pg_catalog.unnest(coalesce(_ref_match_ids, '{}'::uuid[])) x where x is not null;
  if pg_catalog.cardinality(ids) = 0 or pg_catalog.cardinality(ids) > 1000 or pg_catalog.cardinality(ref_ids) > 10
    or (_resource_type <> 'kpi_trend' and pg_catalog.cardinality(ids) <> 1) then
    raise exception 'Invalid shared matches';
  end if;
  if not exists (
    select 1 from public.players p where p.family_id = _family_id and p.id = _player_id and not p.deleted
  ) then
    raise exception 'Shared player not found';
  end if;
  all_ids := array(select pg_catalog.unnest(ids) union select pg_catalog.unnest(ref_ids));
  if (
    select count(*) from public.matches m
    where m.family_id = _family_id and m.id = any(all_ids) and m.player_id = _player_id
      and not m.deleted and m.status_id <> 1
  ) <> pg_catalog.cardinality(all_ids) then
    raise exception 'Shared matches not found';
  end if;

  params := pg_catalog.jsonb_build_object(
    'player_id', _player_id, 'match_ids', pg_catalog.to_jsonb(ids), 'ref_match_ids', pg_catalog.to_jsonb(ref_ids));
  if _resource_type <> 'kpi_trend' then
    params := params || pg_catalog.jsonb_build_object('match_id', ids[1]);
  end if;
  if _resource_type = 'match_stats' then
    if not filters ? 'filter' or filters -> 'filter' = '"match"'::jsonb then
      params := params || '{"filter": "match"}'::jsonb;
    elsif pg_catalog.jsonb_typeof(filters -> 'filter') = 'number' and filters ->> 'filter' ~ '^[1-5]$' then
      params := params || pg_catalog.jsonb_build_object('filter', (filters ->> 'filter')::integer);
    else
      raise exception 'Invalid share filters';
    end if;
  elsif _resource_type = 'kpi_trend' then
    if coalesce(pg_catalog.jsonb_typeof(filters -> 'n'), '') <> 'number'
      or coalesce(filters ->> 'n', '') not in ('0', '5', '10') then
      raise exception 'Invalid share filters';
    end if;
    params := params || pg_catalog.jsonb_build_object('n', (filters ->> 'n')::integer);
  end if;

  if _expires_at is not null and (_expires_at <= now() + interval '1 minute' or _expires_at > now() + interval '366 days') then
    raise exception 'Invalid share expiry';
  end if;
  if (
    select count(*) from public.shares s
    where s.owner_id = auth.uid() and s.revoked_at is null and (s.expires_at is null or s.expires_at > now())
  ) >= 500 then
    raise exception 'Too many active shares';
  end if;

  if _mode = 'link' then
    if _expires_at is null then
      raise exception 'Invalid share expiry';
    end if;
    select n.nspname into pgcrypto_schema
    from pg_catalog.pg_extension e
    join pg_catalog.pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pgcrypto';
    if pgcrypto_schema is null then
      raise exception 'pgcrypto is not installed';
    end if;
    execute pg_catalog.format('select encode(%I.gen_random_bytes(32), %L)', pgcrypto_schema, 'hex') into raw_token;
    raw_token_hash := private.invitation_token_hash(raw_token);
    normalized_email := null;
  else
    if normalized_email is null or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
      raise exception 'A valid email address is required';
    end if;
    if normalized_email = (
      select pg_catalog.lower(pg_catalog.btrim(u.email)) from auth.users u where u.id = auth.uid()
    ) then
      raise exception 'Cannot share with your own email';
    end if;
  end if;

  insert into public.shares (
    id, family_id, owner_id, resource_type, resource_params, mode, token_hash, recipient_email, expires_at
  ) values (
    new_id, _family_id, auth.uid(), _resource_type, params, _mode, raw_token_hash, normalized_email, _expires_at
  );
  return query select new_id, raw_token, _expires_at;
end;
$$;

-- Revokes a share at once (idempotent): its creator or the family owner.
create function public.revoke_share(_share_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or _share_id is null then
    raise exception 'Share not found';
  end if;
  update public.shares s
  set revoked_at = now()
  where s.id = _share_id and s.revoked_at is null
    and (s.owner_id = auth.uid() or private.is_family_owner(s.family_id));
  if found then
    return;
  end if;
  if not exists (
    select 1 from public.shares s
    where s.id = _share_id and (s.owner_id = auth.uid() or private.is_family_owner(s.family_id))
  ) then
    raise exception 'Share not found';
  end if;
end;
$$;

-- The shares of a family: all of them for the family owner, its own for a Collaboratore. token_hash is never returned.
create function public.list_shares(_family_id uuid)
returns table (
  id uuid, owner_id uuid, owner_name text, resource_type text, resource_params jsonb, summary jsonb, mode text,
  recipient_email text, expires_at timestamptz, revoked_at timestamptz, created_at timestamptz,
  last_accessed_at timestamptz, access_count integer, state text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_family_member(_family_id) then
    raise exception 'Only family members can list shares';
  end if;
  return query
    select s.id, s.owner_id, private.share_owner_name(s.family_id, s.owner_id), s.resource_type, s.resource_params,
      private.share_summary(s), s.mode, s.recipient_email, s.expires_at, s.revoked_at, s.created_at,
      s.last_accessed_at, s.access_count, private.share_state(s)
    from public.shares s
    where s.family_id = _family_id and (s.owner_id = auth.uid() or private.is_family_owner(_family_id))
    order by s.created_at desc;
end;
$$;

-- Whether the signed-in account can create shares in the family.
create function public.can_create_shares(_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and private.can_create_shares(_family_id, (select auth.uid()));
$$;

-- The family owner allows (or stops allowing) a Collaboratore to create shares. Withdrawing the permission revokes
-- the Collaboratore's shares still open.
create function public.set_share_permission(_family_id uuid, _user_id uuid, _allowed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_family_owner(_family_id) then
    raise exception 'Only the family owner can manage share permissions';
  end if;
  if not exists (
    select 1 from public.family_members fm
    where fm.family_id = _family_id and fm.user_id = _user_id and fm.role = 'member'
  ) then
    raise exception 'Family member not found';
  end if;
  if coalesce(_allowed, false) then
    insert into public.share_permissions (family_id, user_id, granted_by)
    values (_family_id, _user_id, auth.uid())
    on conflict (family_id, user_id) do nothing;
  else
    delete from public.share_permissions sp where sp.family_id = _family_id and sp.user_id = _user_id;
    update public.shares s set revoked_at = now()
    where s.family_id = _family_id and s.owner_id = _user_id and s.revoked_at is null;
  end if;
end;
$$;

-- Readers ---------------------------------------------------------------------------------------------------------

-- Public link: works signed in or not. Answers only the state for a link that cannot be used (invalid, expired,
-- revoked, rate_limited), and the data of the resource for an active one.
create function public.get_shared_resource_by_token(_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  client text := private.share_client_key();
  found_share public.shares%rowtype;
  share_status text;
begin
  if not private.share_rate_allowed(client) then
    return '{"status": "rate_limited"}'::jsonb;
  end if;
  if _token is null or _token !~ '^[0-9a-f]{64}$' then
    insert into private.share_access_log (client_key, success) values (client, false);
    return '{"status": "invalid"}'::jsonb;
  end if;
  select s.* into found_share
  from public.shares s
  where s.token_hash = private.invitation_token_hash(_token) and s.mode = 'link';
  if not found then
    insert into private.share_access_log (client_key, success) values (client, false);
    return '{"status": "invalid"}'::jsonb;
  end if;
  insert into private.share_access_log (client_key, success) values (client, true);
  share_status := private.share_state(found_share);
  if share_status <> 'active' then
    return pg_catalog.jsonb_build_object('status', share_status);
  end if;
  update public.shares s set last_accessed_at = now(), access_count = s.access_count + 1 where s.id = found_share.id;
  return pg_catalog.jsonb_build_object('status', 'active', 'share_id', found_share.id) || private.share_payload(found_share);
end;
$$;

-- Active shares addressed to the confirmed email of the signed-in account.
create function public.list_shared_with_me()
returns table (
  id uuid, resource_type text, summary jsonb, shared_by text, expires_at timestamptz, created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_email text := private.current_share_email();
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if current_email is null then
    return;
  end if;
  return query
    select s.id, s.resource_type, private.share_summary(s), private.share_owner_name(s.family_id, s.owner_id),
      s.expires_at, s.created_at
    from public.shares s
    where s.mode = 'email' and s.recipient_email = current_email and private.share_state(s) = 'active'
    order by s.created_at desc;
end;
$$;

-- One share addressed to the signed-in account: its data when active; else only the state (expired, revoked) or
-- 'forbidden' (not addressed to this account, or not existing: the two are not told apart).
create function public.get_shared_resource_for_me(_share_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  current_email text := private.current_share_email();
  found_share public.shares%rowtype;
  share_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select s.* into found_share from public.shares s where s.id = _share_id and s.mode = 'email';
  if not found or current_email is null or found_share.recipient_email <> current_email then
    return '{"status": "forbidden"}'::jsonb;
  end if;
  share_status := private.share_state(found_share);
  if share_status <> 'active' then
    return pg_catalog.jsonb_build_object('status', share_status);
  end if;
  update public.shares s set last_accessed_at = now(), access_count = s.access_count + 1 where s.id = found_share.id;
  return pg_catalog.jsonb_build_object('status', 'active', 'share_id', found_share.id) || private.share_payload(found_share);
end;
$$;

-- Privileges and RLS ----------------------------------------------------------------------------------------------

revoke all on table public.shares, public.share_permissions from public, anon, authenticated;
revoke all on table private.share_access_log from public, anon, authenticated;
-- Accessed only by SECURITY DEFINER functions (table owner bypasses RLS);
-- RLS with no policies denies everything to anon and authenticated.
alter table private.share_access_log enable row level security;
-- No insert / update / delete: shares are written only by the functions above. token_hash is not readable.
grant select (
  id, family_id, owner_id, created_at, resource_type, resource_params, mode, recipient_email, expires_at, revoked_at,
  last_accessed_at, access_count
) on table public.shares to authenticated;
grant select on table public.share_permissions to authenticated;

alter table public.shares enable row level security;
alter table public.share_permissions enable row level security;

-- The creator and the family owner read the family's shares; the recipient reads the active shares addressed to the
-- email of its JWT. The shared data themselves are read only through get_shared_resource_for_me.
create policy "share creators and family owners can read shares"
  on public.shares for select to authenticated
  using (owner_id = (select auth.uid()) or private.is_family_owner(family_id));
create policy "recipients can read active shares addressed to them"
  on public.shares for select to authenticated
  using (
    mode = 'email'
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and recipient_email = pg_catalog.lower(pg_catalog.btrim((select auth.jwt()) ->> 'email'))
  );
create policy "family members can read share permissions"
  on public.share_permissions for select to authenticated
  using (private.is_family_member(family_id));

revoke all on function private.can_create_shares(uuid, uuid) from public, anon, authenticated;
revoke all on function private.share_state(public.shares) from public, anon, authenticated;
revoke all on function private.share_match_ids(jsonb) from public, anon, authenticated;
revoke all on function private.share_owner_name(uuid, uuid) from public, anon, authenticated;
revoke all on function private.share_summary(public.shares) from public, anon, authenticated;
revoke all on function private.share_payload(public.shares) from public, anon, authenticated;
revoke all on function private.share_client_key() from public, anon, authenticated;
revoke all on function private.share_rate_allowed(text) from public, anon, authenticated;
revoke all on function private.current_share_email() from public, anon, authenticated;

revoke all on function public.create_share(uuid, text, text, uuid, uuid[], uuid[], jsonb, text, timestamptz) from public, anon;
revoke all on function public.revoke_share(uuid) from public, anon;
revoke all on function public.list_shares(uuid) from public, anon;
revoke all on function public.can_create_shares(uuid) from public, anon;
revoke all on function public.set_share_permission(uuid, uuid, boolean) from public, anon;
revoke all on function public.get_shared_resource_by_token(text) from public;
revoke all on function public.list_shared_with_me() from public, anon;
revoke all on function public.get_shared_resource_for_me(uuid) from public, anon;

grant execute on function public.create_share(uuid, text, text, uuid, uuid[], uuid[], jsonb, text, timestamptz) to authenticated;
grant execute on function public.revoke_share(uuid) to authenticated;
grant execute on function public.list_shares(uuid) to authenticated;
grant execute on function public.can_create_shares(uuid) to authenticated;
grant execute on function public.set_share_permission(uuid, uuid, boolean) to authenticated;
grant execute on function public.get_shared_resource_by_token(text) to anon, authenticated;
grant execute on function public.list_shared_with_me() to authenticated;
grant execute on function public.get_shared_resource_for_me(uuid) to authenticated;

commit;
