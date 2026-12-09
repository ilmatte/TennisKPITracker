begin;

create schema if not exists extensions;
create schema if not exists private;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_extension where extname = 'pgcrypto'
  ) then
    execute 'create extension pgcrypto with schema extensions';
  end if;
end;
$$;

create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  unique (id, created_by)
);

create unique index families_one_workspace_per_owner_idx
  on public.families(created_by);

create table public.family_members (
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_email text not null,
  role text not null check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (family_id, user_id)
);

alter table public.families
  add constraint families_creator_is_owner_fkey
  foreign key (id, created_by) references public.family_members(family_id, user_id)
  deferrable initially deferred;

create table public.family_invitations (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  invited_email text not null check (invited_email = lower(btrim(invited_email))),
  invited_by uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  declined_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (family_id, invited_by) references public.family_members(family_id, user_id) on delete cascade,
  check (expires_at > created_at),
  constraint family_invitations_accepted_or_declined_check check (accepted_at is null or declined_at is null)
);

-- FITP individual rankings (Quarta, Terza and Seconda categoria; Prima categoria and professionals not included yet).
-- Reference data (not synced): ids are stable and mirrored by the app (src/features/players/fitpRankings.ts) and by the
-- Dexie fitp_rankings store: never renumber them. Source: Tabella 1 of the FITP "Metodo per la compilazione delle
-- classifiche federali" 2026 and 2027. sort_order goes from the lowest ranking (4.NC) to the highest (2.1). A future
-- change of the classification adds rows (new ids) for its season and deactivates the old ones.
create table public.fitp_rankings (
  id smallint primary key,
  code text not null,
  name text not null,
  category_group text not null check (category_group in ('fourth', 'third', 'second')),
  sort_order smallint not null,
  is_active boolean not null default true,
  season smallint not null,
  unique (season, code),
  unique (season, sort_order)
);

insert into public.fitp_rankings (id, code, name, category_group, sort_order, is_active, season) values
  (1, '4.NC', 'IV categoria NC (non classificato)', 'fourth', 1, true, 2026),
  (2, '4.6', 'IV categoria 6° gruppo', 'fourth', 2, true, 2026),
  (3, '4.5', 'IV categoria 5° gruppo', 'fourth', 3, true, 2026),
  (4, '4.4', 'IV categoria 4° gruppo', 'fourth', 4, true, 2026),
  (5, '4.3', 'IV categoria 3° gruppo', 'fourth', 5, true, 2026),
  (6, '4.2', 'IV categoria 2° gruppo', 'fourth', 6, true, 2026),
  (7, '4.1', 'IV categoria 1° gruppo', 'fourth', 7, true, 2026),
  (8, '3.5', 'III categoria 5° gruppo', 'third', 8, true, 2026),
  (9, '3.4', 'III categoria 4° gruppo', 'third', 9, true, 2026),
  (10, '3.3', 'III categoria 3° gruppo', 'third', 10, true, 2026),
  (11, '3.2', 'III categoria 2° gruppo', 'third', 11, true, 2026),
  (12, '3.1', 'III categoria 1° gruppo', 'third', 12, true, 2026),
  (13, '2.8', 'II categoria 8° gruppo', 'second', 13, true, 2026),
  (14, '2.7', 'II categoria 7° gruppo', 'second', 14, true, 2026),
  (15, '2.6', 'II categoria 6° gruppo', 'second', 15, true, 2026),
  (16, '2.5', 'II categoria 5° gruppo', 'second', 16, true, 2026),
  (17, '2.4', 'II categoria 4° gruppo', 'second', 17, true, 2026),
  (18, '2.3', 'II categoria 3° gruppo', 'second', 18, true, 2026),
  (19, '2.2', 'II categoria 2° gruppo', 'second', 19, true, 2026),
  (20, '2.1', 'II categoria 1° gruppo', 'second', 20, true, 2026)
on conflict (id) do update set
  code = excluded.code, name = excluded.name, category_group = excluded.category_group,
  sort_order = excluded.sort_order, is_active = excluded.is_active, season = excluded.season;

-- ranking_id: the player's current FITP ranking (null = not specified). The ranking each match was played with is
-- frozen in matches.player_ranking_snapshot (FK to fitp_rankings), so later updates do not change past matches.
create table public.players (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  first_name text not null,
  last_name text not null default '',
  birth_date date,
  ranking_id smallint
    constraint players_ranking_id_fkey references public.fitp_rankings(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  deleted boolean not null default false,
  unique (family_id, id)
);

-- Clubs where the family plays. surface (optional): clay, hard, grass, synthetic, indoor.
create table public.clubs (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  city text not null default '',
  surface text check (surface in ('clay', 'hard', 'grass', 'synthetic', 'indoor')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  deleted boolean not null default false,
  unique (family_id, id)
);

-- Statuses of tournaments, matches, sets and games. Reference data (not synced): ids are stable and mirrored by the app
-- (src/features/statuses/statuses.ts) and by the Dexie statuses store: never renumber them. Each label has a masculine
-- and a feminine form, so that it agrees with the entity ("torneo concluso", "partita conclusa"); applies_to_* say which
-- entities can take the status (a match is upcoming when saved to be started later). Sets and games take all three statuses; the app shows a
-- set or a game "In programma" as "Prossimo".
create table public.statuses (
  id smallint primary key,
  code text not null unique,
  label_masculine text not null,
  label_feminine text not null,
  applies_to_tournaments boolean not null,
  applies_to_matches boolean not null,
  sort_order smallint not null unique
);

insert into public.statuses (id, code, label_masculine, label_feminine, applies_to_tournaments, applies_to_matches, sort_order) values
  (1, 'upcoming', 'In programma', 'In programma', true, true, 1),
  (2, 'in_progress', 'In corso', 'In corso', true, true, 2),
  (3, 'completed', 'Concluso', 'Conclusa', true, true, 3);

-- Tournaments the family takes part in. club_id: hosting club. age_category_id: FK to player_age_categories (the
-- constraint is added after that table is created, at the end of this script); the app offers U12 to Open.
create table public.tournaments (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  club_id uuid not null,
  name text not null check (length(btrim(name)) > 0),
  age_category_id smallint not null,
  start_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  deleted boolean not null default false,
  -- In programma (1) when created; changed only by hand in the app.
  status_id smallint not null default 1
    constraint tournaments_status_id_fkey references public.statuses(id),
  unique (family_id, id),
  constraint tournaments_family_id_club_id_fkey foreign key (family_id, club_id)
    references public.clubs(family_id, id)
    on delete no action
    deferrable initially deferred
);

-- Opponents of the family's players (anagrafica avversari), reused when creating matches. ranking_id: the opponent's
-- current FITP ranking; the ranking of each match stays frozen in matches.opponent_ranking_snapshot.
create table public.opponents (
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

create index opponents_family_name_idx
  on public.opponents(family_id, lower(btrim(name)))
  where not deleted;

create table public.matches (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  match_date date not null,
  -- Planned start time (optional), next to match_date.
  match_time time,
  player_id uuid not null,
  -- Rankings when the match was created (historical snapshots, FK to fitp_rankings; null = not specified): the
  -- player's is copied from players.ranking_id, the opponent's is chosen in the app.
  player_ranking_snapshot smallint
    constraint matches_player_ranking_snapshot_fkey references public.fitp_rankings(id),
  -- opponent: the opponent's name frozen when the match was created; opponent_id: the opponent in public.opponents.
  opponent text not null,
  opponent_id uuid,
  opponent_ranking_snapshot smallint
    constraint matches_opponent_ranking_snapshot_fkey references public.fitp_rankings(id),
  tournament_match_number integer,
  number_of_sets integer not null check (number_of_sets in (3, 5)),
  last_set_type text not null check (last_set_type in ('normal', 'super-tiebreak')),
  super_tiebreak_target integer not null default 10 check (super_tiebreak_target > 0),
  tiebreak_target integer not null default 7 check (tiebreak_target > 0),
  games_to_win_set integer not null default 4 check (games_to_win_set in (4, 6)),
  short_set_tiebreak_at integer not null default 3 check (short_set_tiebreak_at in (3, 4)),
  deuce_single_point boolean not null default true,
  -- Who serves first: null only while the match is upcoming (chosen when it is started), see matches_first_server_status_check.
  first_server text check (first_server in ('player', 'opponent')),
  result text,
  -- Match clock: when the match was started (or, for matches created before scheduling existed, its first point), and the
  -- total duration (seconds) frozen when the match is completed.
  started_at timestamptz,
  duration_seconds integer check (duration_seconds >= 0),
  -- Scorer: the only account that updates the match while it is In corso (who started it, the first account that
  -- scored a point of it, or who took over the scoring). Set by apply_sync_record / take_over_match_scoring only.
  started_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  deleted boolean not null default false,
  -- Tournament of the match; null only for matches created before tournaments existed.
  tournament_id uuid,
  -- In programma (1), In corso (2) or Conclusa (3). A match leaves In programma only with a first server.
  status_id smallint not null
    constraint matches_status_id_fkey references public.statuses(id)
    constraint matches_status_id_check check (status_id in (1, 2, 3)),
  constraint matches_first_server_status_check check (status_id = 1 or first_server is not null),
  unique (family_id, id),
  foreign key (family_id, player_id)
    references public.players(family_id, id)
    on delete no action
    deferrable initially deferred,
  constraint matches_family_id_tournament_id_fkey foreign key (family_id, tournament_id)
    references public.tournaments(family_id, id)
    on delete no action
    deferrable initially deferred,
  constraint matches_family_id_opponent_id_fkey foreign key (family_id, opponent_id)
    references public.opponents(family_id, id)
    on delete no action
    deferrable initially deferred
);

create index matches_opponent_idx
  on public.matches(family_id, opponent_id)
  where opponent_id is not null;

create table public.sets (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  match_id uuid not null,
  set_number integer not null check (set_number > 0),
  player_games integer not null default 0 check (player_games >= 0),
  opponent_games integer not null default 0 check (opponent_games >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  deleted boolean not null default false,
  -- In programma (1) until the first point, In corso (2) while played, Concluso (3) once won: computed by the app from
  -- the points of the set (setStatusId in src/features/scoring/scoring.ts).
  status_id smallint not null default 1
    constraint sets_status_id_fkey references public.statuses(id)
    constraint sets_status_id_check check (status_id in (1, 2, 3)),
  unique (family_id, id),
  unique (match_id, set_number),
  foreign key (family_id, match_id) references public.matches(family_id, id) on delete cascade
);

create table public.games (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  set_id uuid not null,
  game_number integer not null check (game_number > 0),
  player_points integer not null default 0 check (player_points >= 0),
  opponent_points integer not null default 0 check (opponent_points >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  deleted boolean not null default false,
  -- In programma (1) until the first point, In corso (2) while played, Concluso (3) once won (tie-breaks and super
  -- tie-breaks with their target): computed by the app from the points of the game (gameStatusId in
  -- src/features/scoring/scoring.ts).
  status_id smallint not null default 1
    constraint games_status_id_fkey references public.statuses(id)
    constraint games_status_id_check check (status_id in (1, 2, 3)),
  unique (family_id, id),
  unique (set_id, game_number),
  foreign key (family_id, set_id) references public.sets(family_id, id) on delete cascade
);

-- Point types lookup table. Ids are stable and mirrored by the app (src/features/scoring/pointTypes.ts) and by the
-- Dexie point_types store: never renumber them. Like points.won, every type refers to my player.
create table public.point_types (
  id smallint primary key,
  code text not null unique,
  label text not null
);

insert into public.point_types (id, code, label) values
  (1, 'double_fault', 'Doppio fallo'),
  (2, 'free_error', 'Errore gratuito'),
  (3, 'lose', 'Perso'),
  (4, 'win', 'Vinto'),
  (5, 'ace', 'Ace'),
  (6, 'great_shot', 'Bel colpo');

-- Point contexts lookup table ("In attacco" / "In difesa" chip of the outcome). Ids are stable and mirrored by the app
-- (src/features/scoring/pointContext.ts) and by the Dexie point_contexts store: never renumber them.
create table public.point_contexts (
  id smallint primary key,
  code text not null unique,
  label text not null
);

insert into public.point_contexts (id, code, label) values
  (1, 'attack', 'Attacco'),
  (2, 'defense', 'Difesa');

-- won: true when my player won the point. serving: true when my player served it.
-- point_type_id: outcome of the point from my player's point of view.
create table public.points (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  game_id uuid not null,
  point_number integer not null check (point_number > 0),
  second_serve boolean not null default false,
  shot_count integer not null check (shot_count > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  deleted boolean not null default false,
  won boolean not null,
  serving boolean not null,
  point_type_id smallint not null references public.point_types(id),
  -- Tactical context ("In attacco" / "In difesa" chip of the outcome), from my player's side; null when not chosen
  -- (and for points recorded before the chips): missing data for the KPIs, not zero.
  context_id smallint references public.point_contexts(id),
  unique (family_id, id),
  unique (game_id, point_number),
  foreign key (family_id, game_id) references public.games(family_id, id) on delete cascade
);

create index family_members_user_id_idx on public.family_members(user_id, family_id);
create index family_invitations_family_id_idx on public.family_invitations(family_id, created_at desc);
create index players_family_id_idx on public.players(family_id, updated_at desc);
create index clubs_family_id_idx on public.clubs(family_id, updated_at desc);
create index tournaments_family_id_idx on public.tournaments(family_id, updated_at desc);
create index matches_family_date_idx on public.matches(family_id, match_date desc);
create index matches_family_player_idx on public.matches(family_id, player_id);
create index matches_family_tournament_idx on public.matches(family_id, tournament_id);
create index sets_family_match_idx on public.sets(family_id, match_id, set_number);
create index games_family_set_idx on public.games(family_id, set_id, game_number);
create index points_family_game_idx on public.points(family_id, game_id, point_number);
create index points_point_type_idx on public.points(point_type_id);
create index points_context_idx on public.points(context_id);

create function private.is_family_member(_family_id uuid)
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
      and fm.user_id = (select auth.uid())
  );
$$;

create function private.is_family_owner(_family_id uuid)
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
      and fm.user_id = (select auth.uid())
      and fm.role = 'owner'
  );
$$;

create function private.user_display_name(_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')), '')
  from auth.users u
  where u.id = _user_id;
$$;

-- Match scorer helpers (see apply_sync_record and the write policies of matches, sets, games and points).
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

create function private.invitation_token_hash(_token text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pgcrypto_schema name;
  computed_token_hash text;
begin
  select n.nspname into pgcrypto_schema
  from pg_catalog.pg_extension e
  join pg_catalog.pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';
  if pgcrypto_schema is null then
    raise exception 'pgcrypto is not installed';
  end if;
  execute format(
    'select encode(%I.digest(convert_to(%L, %L), %L), %L)',
    pgcrypto_schema, _token, 'UTF8', 'sha256', 'hex'
  ) into computed_token_hash;
  return computed_token_hash;
end;
$$;

create function public.create_family(_id uuid, _name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_family_id uuid := _id;
  existing_family_id uuid;
  owner_email text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(auth.uid()::text, 0)
  );

  select f.id into existing_family_id
  from public.families f
  where f.created_by = auth.uid();
  if found then
    return existing_family_id;
  end if;

  if new_family_id is null or _name is null or length(btrim(_name)) = 0 then
    raise exception 'Family name is required';
  end if;

  if exists (
    select 1
    from public.family_members fm
    where fm.user_id = auth.uid()
      and fm.role = 'member'
  ) then
    raise exception 'A family member cannot create an owner workspace';
  end if;

  select lower(u.email) into owner_email
  from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;
  if owner_email is null then
    raise exception 'A confirmed email address is required';
  end if;

  -- Owning a family blocks accepting invitations: an invited account must accept (or decline) before it can create one.
  if exists (
    select 1 from public.family_invitations fi
    where fi.invited_email = owner_email and fi.accepted_at is null and fi.declined_at is null and fi.expires_at > now()
  ) then
    raise exception 'A pending invitation exists for this account';
  end if;

  insert into public.families (id, name, created_by)
  values (new_family_id, btrim(_name), auth.uid())
  on conflict (created_by) do nothing
  returning id into existing_family_id;

  if existing_family_id is null then
    select f.id into existing_family_id
    from public.families f
    where f.created_by = auth.uid();
    return existing_family_id;
  end if;

  insert into public.family_members (family_id, user_id, member_email, role)
  values (existing_family_id, auth.uid(), owner_email, 'owner');
  return existing_family_id;
end;
$$;

create function public.create_family_invitation(_id uuid, _family_id uuid, _invited_email text)
returns table (invitation_id uuid, token text, expires_at timestamptz, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text := lower(btrim(_invited_email));
  pgcrypto_schema name;
  raw_token text;
  raw_token_hash text;
  new_invitation_id uuid := _id;
  expiry timestamptz := now() + interval '7 days';
begin
  if auth.uid() is null or not private.is_family_owner(_family_id) then
    raise exception 'Only the family owner can invite members';
  end if;
  if new_invitation_id is null then
    raise exception 'Invitation ID is required';
  end if;
  if normalized_email is null or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'A valid email address is required';
  end if;
  if exists (
    select 1 from public.family_members fm
    where fm.family_id = _family_id and lower(fm.member_email) = normalized_email
  ) then
    raise exception 'This email already belongs to the family';
  end if;

  select n.nspname into pgcrypto_schema
  from pg_catalog.pg_extension e
  join pg_catalog.pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';
  if pgcrypto_schema is null then
    raise exception 'pgcrypto is not installed';
  end if;
  execute format('select encode(%I.gen_random_bytes(32), %L)', pgcrypto_schema, 'hex')
    into raw_token;
  execute format(
    'select encode(%I.digest(convert_to(%L, %L), %L), %L)',
    pgcrypto_schema, raw_token, 'UTF8', 'sha256', 'hex'
  ) into raw_token_hash;

  -- A new invitation replaces the pending ones for the same address: only the latest link stays valid.
  delete from public.family_invitations fi
  where fi.family_id = _family_id and fi.invited_email = normalized_email and fi.accepted_at is null;

  insert into public.family_invitations (
    id, family_id, invited_email, invited_by, token_hash, expires_at
  )
  values (
    new_invitation_id, _family_id, normalized_email, auth.uid(),
    raw_token_hash, expiry
  );
  return query select new_invitation_id, raw_token, expiry, now();
end;
$$;

create function public.accept_family_invitation(_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_email text;
  invitation public.family_invitations%rowtype;
begin
  if auth.uid() is null or _token is null or _token !~ '^[0-9a-f]{64}$' then
    raise exception 'Authentication and a valid invitation are required';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(auth.uid()::text, 0)
  );

  select lower(u.email) into current_email
  from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;
  if current_email is null then
    raise exception 'A confirmed email address is required';
  end if;

  select fi.* into invitation
  from public.family_invitations fi
  where fi.token_hash = private.invitation_token_hash(_token)
  for update;
  if not found or invitation.accepted_at is not null or invitation.declined_at is not null
    or invitation.expires_at <= now() then
    raise exception 'Invitation is invalid, expired, or already used';
  end if;
  if invitation.invited_email <> current_email then
    raise exception 'Invitation email does not match the authenticated account';
  end if;
  if exists (
    select 1 from public.family_members fm
    where fm.family_id = invitation.family_id and fm.user_id = auth.uid()
  ) then
    raise exception 'This account is already a family member';
  end if;
  if exists (select 1 from public.families f where f.created_by = auth.uid()) then
    raise exception 'This account already owns a family';
  end if;

  insert into public.family_members (family_id, user_id, member_email, role)
  values (invitation.family_id, auth.uid(), current_email, 'member');
  update public.family_invitations
  set accepted_at = now()
  where id = invitation.id and accepted_at is null;
  return invitation.family_id;
end;
$$;

-- Pending invitations addressed to the confirmed email of the signed-in account. An installed app never receives
-- the invitation link, so it finds the invitations here and accepts them by id.
create function public.list_my_family_invitations()
returns table (
  id uuid, family_id uuid, family_name text, invited_by_email text, expires_at timestamptz, invited_by_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_email text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select lower(u.email) into current_email
  from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;
  if current_email is null then
    return;
  end if;
  return query
    select fi.id, fi.family_id, f.name, inviter.member_email, fi.expires_at, private.user_display_name(fi.invited_by)
    from public.family_invitations fi
    join public.families f on f.id = fi.family_id
    left join public.family_members inviter
      on inviter.family_id = fi.family_id and inviter.user_id = fi.invited_by
    where fi.invited_email = current_email and fi.accepted_at is null and fi.declined_at is null
      and fi.expires_at > now()
      and not exists (
        select 1 from public.family_members fm
        where fm.family_id = fi.family_id and fm.user_id = auth.uid()
      )
    order by fi.created_at desc;
end;
$$;

-- Same checks as accept_family_invitation, with the confirmed email standing in for the link token.
create function public.accept_family_invitation_by_id(_invitation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_email text;
  invitation public.family_invitations%rowtype;
begin
  if auth.uid() is null or _invitation_id is null then
    raise exception 'Authentication and a valid invitation are required';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(auth.uid()::text, 0)
  );

  select lower(u.email) into current_email
  from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;
  if current_email is null then
    raise exception 'A confirmed email address is required';
  end if;

  select fi.* into invitation
  from public.family_invitations fi
  where fi.id = _invitation_id
  for update;
  if not found or invitation.accepted_at is not null or invitation.declined_at is not null
    or invitation.expires_at <= now() then
    raise exception 'Invitation is invalid, expired, or already used';
  end if;
  if invitation.invited_email <> current_email then
    raise exception 'Invitation email does not match the authenticated account';
  end if;
  if exists (
    select 1 from public.family_members fm
    where fm.family_id = invitation.family_id and fm.user_id = auth.uid()
  ) then
    raise exception 'This account is already a family member';
  end if;
  if exists (select 1 from public.families f where f.created_by = auth.uid()) then
    raise exception 'This account already owns a family';
  end if;

  insert into public.family_members (family_id, user_id, member_email, role)
  values (invitation.family_id, auth.uid(), current_email, 'member');
  update public.family_invitations
  set accepted_at = now()
  where id = invitation.id and accepted_at is null;
  return invitation.family_id;
end;
$$;

-- Pending (not accepted) invitations of a family, for its owner only. token_hash is never returned:
-- the table itself stays unreadable by clients.
create function public.list_family_invitations(_family_id uuid)
returns table (id uuid, invited_email text, expires_at timestamptz, created_at timestamptz, declined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_family_owner(_family_id) then
    raise exception 'Only the family owner can list invitations';
  end if;
  return query
    select fi.id, fi.invited_email, fi.expires_at, fi.created_at, fi.declined_at
    from public.family_invitations fi
    where fi.family_id = _family_id and fi.accepted_at is null
    order by fi.created_at desc;
end;
$$;

create function public.revoke_family_invitation(_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation_family_id uuid;
begin
  select fi.family_id into invitation_family_id
  from public.family_invitations fi
  where fi.id = _invitation_id and fi.accepted_at is null;
  if auth.uid() is null or invitation_family_id is null or not private.is_family_owner(invitation_family_id) then
    raise exception 'Invitation not found';
  end if;
  delete from public.family_invitations fi
  where fi.id = _invitation_id and fi.accepted_at is null;
end;
$$;

create function public.delete_family(_family_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  perform 1
  from public.families f
  where f.id = _family_id
  for update;
  if not found then
    raise exception 'Family not found';
  end if;
  if not private.is_family_owner(_family_id) then
    raise exception 'Only the family owner can delete the family';
  end if;

  delete from public.family_members fm
  where fm.family_id = _family_id
    and fm.user_id = auth.uid()
    and fm.role = 'owner';
  if not found then
    raise exception 'Family owner membership not found';
  end if;

  delete from public.families f
  where f.id = _family_id;
  if not found then
    raise exception 'Family could not be deleted';
  end if;
end;
$$;

create function public.revoke_family_member(_family_id uuid, _user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_family_owner(_family_id) then
    raise exception 'Only the family owner can revoke membership';
  end if;
  if _user_id = auth.uid() then
    raise exception 'The owner cannot revoke their own membership';
  end if;
  delete from public.family_members fm
  where fm.family_id = _family_id and fm.user_id = _user_id and fm.role = 'member';
  if not found then
    raise exception 'Family member not found';
  end if;
end;
$$;

create function public.decline_family_invitation(_invitation_id uuid default null, _token text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_email text;
  invitation public.family_invitations%rowtype;
begin
  if auth.uid() is null or (_invitation_id is null and (_token is null or _token !~ '^[0-9a-f]{64}$')) then
    raise exception 'Authentication and a valid invitation are required';
  end if;
  select lower(u.email) into current_email
  from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;
  if current_email is null then
    raise exception 'A confirmed email address is required';
  end if;

  if _invitation_id is not null then
    select fi.* into invitation from public.family_invitations fi where fi.id = _invitation_id for update;
  else
    select fi.* into invitation from public.family_invitations fi
    where fi.token_hash = private.invitation_token_hash(_token) for update;
  end if;
  if not found or invitation.accepted_at is not null or invitation.declined_at is not null
    or invitation.expires_at <= now() then
    raise exception 'Invitation is invalid, expired, or already used';
  end if;
  if invitation.invited_email <> current_email then
    raise exception 'Invitation email does not match the authenticated account';
  end if;
  update public.family_invitations set declined_at = now() where id = invitation.id;
end;
$$;

create function public.leave_family(_family_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  delete from public.family_members fm
  where fm.family_id = _family_id and fm.user_id = auth.uid() and fm.role = 'member';
  if not found then
    raise exception 'Family member not found';
  end if;
end;
$$;

create function public.get_family_invitation_preview(_token text)
returns table (status text, invitation_id uuid, invited_email text, expires_at timestamptz,
  owner_name text, owner_email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  invitation public.family_invitations%rowtype;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then
    return query select 'invalid'::text, null::uuid, null::text, null::timestamptz, null::text, null::text;
    return;
  end if;
  select fi.* into invitation
  from public.family_invitations fi
  where fi.token_hash = private.invitation_token_hash(_token);
  if not found or invitation.accepted_at is not null or invitation.declined_at is not null
    or invitation.expires_at <= now() then
    return query select 'invalid'::text, null::uuid, null::text, null::timestamptz, null::text, null::text;
    return;
  end if;
  return query
    select 'valid'::text, invitation.id, invitation.invited_email, invitation.expires_at,
      private.user_display_name(invitation.invited_by), inviter.member_email
    from public.family_members inviter
    where inviter.family_id = invitation.family_id and inviter.user_id = invitation.invited_by;
end;
$$;

create function public.list_family_members(_family_id uuid)
returns table (user_id uuid, member_email text, role text, display_name text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_family_member(_family_id) then
    raise exception 'Only family members can list members';
  end if;
  return query
    select fm.user_id, fm.member_email, fm.role, private.user_display_name(fm.user_id), fm.created_at
    from public.family_members fm
    where fm.family_id = _family_id
    order by fm.created_at asc;
end;
$$;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
grant usage on schema public to authenticated;
revoke all on function private.is_family_member(uuid) from public, anon;
revoke all on function private.is_family_owner(uuid) from public, anon;
revoke all on function public.create_family(uuid, text) from public, anon;
revoke all on function public.create_family_invitation(uuid, uuid, text) from public, anon;
revoke all on function public.accept_family_invitation(text) from public, anon;
revoke all on function public.list_my_family_invitations() from public, anon;
revoke all on function public.accept_family_invitation_by_id(uuid) from public, anon;
revoke all on function public.list_family_invitations(uuid) from public, anon;
revoke all on function public.revoke_family_invitation(uuid) from public, anon;
revoke all on function public.delete_family(uuid) from public, anon;
revoke all on function public.revoke_family_member(uuid, uuid) from public, anon;
revoke all on function private.user_display_name(uuid) from public, anon, authenticated;
revoke all on function private.invitation_token_hash(text) from public, anon, authenticated;
revoke all on function public.decline_family_invitation(uuid, text) from public, anon;
revoke all on function public.leave_family(uuid) from public, anon;
revoke all on function public.get_family_invitation_preview(text) from public;
revoke all on function public.list_family_members(uuid) from public, anon;
grant execute on function private.is_family_member(uuid) to authenticated;
grant execute on function private.is_family_owner(uuid) to authenticated;
revoke all on function private.log_sync_change(uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.record_match_id(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.scoring_check(uuid, uuid) from public, anon, authenticated;
revoke all on function private.can_write_match(uuid, uuid) from public, anon;
grant execute on function private.can_write_match(uuid, uuid) to authenticated;
grant execute on function public.create_family(uuid, text) to authenticated;
grant execute on function public.create_family_invitation(uuid, uuid, text) to authenticated;
grant execute on function public.accept_family_invitation(text) to authenticated;
grant execute on function public.list_my_family_invitations() to authenticated;
grant execute on function public.accept_family_invitation_by_id(uuid) to authenticated;
grant execute on function public.list_family_invitations(uuid) to authenticated;
grant execute on function public.revoke_family_invitation(uuid) to authenticated;
grant execute on function public.delete_family(uuid) to authenticated;
grant execute on function public.revoke_family_member(uuid, uuid) to authenticated;
grant execute on function public.decline_family_invitation(uuid, text) to authenticated;
grant execute on function public.leave_family(uuid) to authenticated;
grant execute on function public.get_family_invitation_preview(text) to anon, authenticated;
grant execute on function public.list_family_members(uuid) to authenticated;

revoke all on table
  public.families,
  public.family_members,
  public.family_invitations,
  public.players,
  public.clubs,
  public.opponents,
  public.tournaments,
  public.matches,
  public.sets,
  public.games,
  public.points
from public, anon, authenticated;

grant select on table public.families to authenticated;
grant select on table public.family_members to authenticated;
grant select, insert, update on table
  public.players,
  public.clubs,
  public.opponents,
  public.tournaments,
  public.matches,
  public.sets,
  public.games,
  public.points
to authenticated;

alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invitations enable row level security;
alter table public.players enable row level security;
alter table public.clubs enable row level security;
alter table public.opponents enable row level security;
alter table public.tournaments enable row level security;
alter table public.matches enable row level security;
alter table public.sets enable row level security;
alter table public.games enable row level security;
alter table public.points enable row level security;

create policy "family members can read their families"
  on public.families for select to authenticated
  using (private.is_family_member(id));
create policy "family members can read membership"
  on public.family_members for select to authenticated
  using (private.is_family_member(family_id));

create policy "family members can read players"
  on public.players for select to authenticated
  using (private.is_family_member(family_id));
create policy "family members can insert players"
  on public.players for insert to authenticated
  with check (private.is_family_member(family_id));
create policy "family members can update players"
  on public.players for update to authenticated
  using (private.is_family_member(family_id))
  with check (private.is_family_member(family_id));

create policy "family members can read clubs"
  on public.clubs for select to authenticated
  using (private.is_family_member(family_id));
create policy "family members can insert clubs"
  on public.clubs for insert to authenticated
  with check (private.is_family_member(family_id));
create policy "family members can update clubs"
  on public.clubs for update to authenticated
  using (private.is_family_member(family_id))
  with check (private.is_family_member(family_id));

create policy "family members can read opponents"
  on public.opponents for select to authenticated
  using (private.is_family_member(family_id));

create policy "family members can read tournaments"
  on public.tournaments for select to authenticated
  using (private.is_family_member(family_id));
create policy "family members can insert tournaments"
  on public.tournaments for insert to authenticated
  with check (private.is_family_member(family_id));
create policy "family members can update tournaments"
  on public.tournaments for update to authenticated
  using (private.is_family_member(family_id))
  with check (private.is_family_member(family_id));

create policy "family members can read matches"
  on public.matches for select to authenticated
  using (private.is_family_member(family_id));
create policy "family members can insert matches"
  on public.matches for insert to authenticated
  with check (private.is_family_member(family_id));
create policy "family members can update matches"
  on public.matches for update to authenticated
  using (private.is_family_member(family_id) and private.can_write_match(family_id, id))
  with check (private.is_family_member(family_id));

create policy "family members can read sets"
  on public.sets for select to authenticated
  using (private.is_family_member(family_id));
create policy "family members can insert sets"
  on public.sets for insert to authenticated
  with check (private.is_family_member(family_id) and private.can_write_match(family_id, match_id));
create policy "family members can update sets"
  on public.sets for update to authenticated
  using (private.is_family_member(family_id) and private.can_write_match(family_id, match_id))
  with check (private.is_family_member(family_id) and private.can_write_match(family_id, match_id));

create policy "family members can read games"
  on public.games for select to authenticated
  using (private.is_family_member(family_id));
create policy "family members can insert games"
  on public.games for insert to authenticated
  with check (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.sets s where s.id = set_id)));
create policy "family members can update games"
  on public.games for update to authenticated
  using (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.sets s where s.id = set_id)))
  with check (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.sets s where s.id = set_id)));

create policy "family members can read points"
  on public.points for select to authenticated
  using (private.is_family_member(family_id));
create policy "family members can insert points"
  on public.points for insert to authenticated
  with check (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.games g join public.sets s on s.id = g.set_id where g.id = game_id)));
create policy "family members can update points"
  on public.points for update to authenticated
  using (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.games g join public.sets s on s.id = g.set_id where g.id = game_id)))
  with check (private.is_family_member(family_id)
    and private.can_write_match(family_id, (select s.match_id from public.games g join public.sets s on s.id = g.set_id where g.id = game_id)));

commit;

-- Consolidated first-install synchronization protocol.
begin;

alter table public.families
  add column if not exists sync_revision bigint not null default 0
  check (sync_revision >= 0);

create table if not exists public.sync_changes (
  family_id uuid not null references public.families(id) on delete cascade,
  revision bigint not null check (revision > 0),
  entity_type text not null check (entity_type in ('players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points')),
  entity_id uuid not null,
  payload jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (family_id, revision)
);

create index if not exists sync_changes_entity_idx
  on public.sync_changes(family_id, entity_type, entity_id, revision desc);

create table if not exists public.sync_operations (
  family_id uuid not null references public.families(id) on delete cascade,
  operation_id uuid not null,
  entity_type text not null check (entity_type in ('players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points')),
  entity_id uuid not null,
  base_version integer not null check (base_version >= 0),
  payload_hash text not null,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (family_id, operation_id)
);

create table if not exists public.sync_entity_snapshots (
  family_id uuid not null references public.families(id) on delete cascade,
  snapshot_revision bigint not null check (snapshot_revision >= 0),
  entity_type text not null check (entity_type in ('players', 'clubs', 'opponents', 'tournaments', 'matches', 'sets', 'games', 'points')),
  entity_id uuid not null,
  payload jsonb not null,
  primary key (family_id, snapshot_revision, entity_type, entity_id)
);

create index if not exists sync_entity_snapshots_lookup_idx
  on public.sync_entity_snapshots(family_id, entity_type, entity_id, snapshot_revision desc);

alter table public.sync_changes enable row level security;
alter table public.sync_operations enable row level security;
alter table public.sync_entity_snapshots enable row level security;
revoke all on table
  public.sync_changes,
  public.sync_operations,
  public.sync_entity_snapshots
from public, anon, authenticated;

revoke insert, update, delete on table
  public.players, public.clubs, public.opponents, public.tournaments, public.matches, public.sets, public.games, public.points
from public, anon, authenticated;

create or replace function public.pull_sync_changes(
  _family_id uuid,
  _after_revision bigint,
  _limit integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null or _family_id is null
    or _after_revision is null or _after_revision < 0
    or _limit is null or _limit < 1 or _limit > 500 then
    raise exception 'Invalid sync cursor';
  end if;
  if not private.is_family_member(_family_id) then
    raise exception 'Family membership required';
  end if;

  select pg_catalog.jsonb_build_object(
    'changes', coalesce(pg_catalog.jsonb_agg(page.change order by page.revision), '[]'::jsonb),
    'next_revision', coalesce(pg_catalog.max(page.revision), _after_revision)
  )
  into result
  from (
    select
      change.revision,
      pg_catalog.jsonb_build_object(
        'revision', change.revision,
        'entity_type', change.entity_type,
        'entity_id', change.entity_id,
        'payload', change.payload
      ) as change
    from public.sync_changes change
    where change.family_id = _family_id and change.revision > _after_revision
    order by change.revision
    limit least(_limit, 500)
  ) page;

  return result;
end;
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

create or replace function public.record_sync_entity_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.sync_entity_snapshots (
    family_id, snapshot_revision, entity_type, entity_id, payload
  ) values (
    new.family_id, new.revision, new.entity_type, new.entity_id, new.payload
  )
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists sync_changes_record_snapshot on public.sync_changes;
create trigger sync_changes_record_snapshot
after insert on public.sync_changes
for each row execute function public.record_sync_entity_snapshot();

create or replace function public.begin_initial_snapshot(_family_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  revision bigint;
begin
  if auth.uid() is null or _family_id is null then
    raise exception 'Authentication required';
  end if;
  if not private.is_family_member(_family_id) then
    raise exception 'Family membership required';
  end if;

  select f.sync_revision into revision
  from public.families f
  where f.id = _family_id
  for share;
  if not found then
    raise exception 'Family not found';
  end if;
  return revision;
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

revoke all on function public.pull_sync_changes(uuid, bigint, integer) from public, anon;
revoke all on function public.apply_sync_record(uuid, uuid, text, uuid, integer, jsonb) from public, anon;
revoke all on function public.record_sync_entity_snapshot() from public, anon, authenticated;
revoke all on function public.begin_initial_snapshot(uuid) from public, anon;
revoke all on function public.list_initial_snapshot(uuid, bigint, text, uuid, integer) from public, anon;
grant execute on function public.pull_sync_changes(uuid, bigint, integer) to authenticated;
grant execute on function public.apply_sync_record(uuid, uuid, text, uuid, integer, jsonb) to authenticated;
revoke all on function public.take_over_match_scoring(uuid, uuid) from public, anon;
grant execute on function public.take_over_match_scoring(uuid, uuid) to authenticated;
grant execute on function public.begin_initial_snapshot(uuid) to authenticated;
grant execute on function public.list_initial_snapshot(uuid, bigint, text, uuid, integer) to authenticated;

commit;

-- Point types are read-only reference data for signed-in users.
begin;

revoke all on table public.point_types from public, anon;
grant select on table public.point_types to authenticated;
alter table public.point_types enable row level security;
create policy "authenticated users can read point types"
  on public.point_types for select to authenticated
  using (true);

commit;

-- Point contexts are read-only reference data for signed-in users.
begin;

revoke all on table public.point_contexts from public, anon;
grant select on table public.point_contexts to authenticated;
alter table public.point_contexts enable row level security;
create policy "authenticated users can read point contexts"
  on public.point_contexts for select to authenticated
  using (true);

commit;

-- Statuses are read-only reference data for signed-in users.
begin;

revoke all on table public.statuses from public, anon;
grant select on table public.statuses to authenticated;
alter table public.statuses enable row level security;
create policy "authenticated users can read statuses"
  on public.statuses for select to authenticated
  using (true);

commit;

-- FITP rankings are read-only reference data for signed-in users.
begin;

revoke all on table public.fitp_rankings from public, anon;
grant select on table public.fitp_rankings to authenticated;
alter table public.fitp_rankings enable row level security;
create policy "authenticated users can read fitp rankings"
  on public.fitp_rankings for select to authenticated
  using (true);

commit;

-- Player age categories (FITP age sectors).
begin;

-- FITP age categories of players. Reference data (not synced): ids are stable and mirrored by the app
-- (src/features/players/ageCategories.ts) and by the Dexie player_age_categories store: never renumber them.
-- The category is computed from players.birth_date for a sporting year; it is independent from players.ranking_id
-- (FITP technical ranking). min_age is inclusive, max_age exclusive (null = no upper limit).
-- age_basis: 'january_1' = years completed on 1 January of the sporting year (youth sectors, Open);
--            'calendar_year' = age reached during the sporting year (veterans).
create table if not exists public.player_age_categories (
  id smallint primary key,
  code text not null unique,
  name text not null,
  sector text not null check (sector in ('youth', 'open', 'veterans')),
  sort_order smallint not null unique,
  is_active boolean not null default true,
  min_age smallint not null check (min_age >= 0),
  max_age smallint check (max_age is null or max_age > min_age),
  age_basis text not null check (age_basis in ('january_1', 'calendar_year'))
);

-- Idempotent seed: re-running it updates the rows instead of duplicating them.
insert into public.player_age_categories (id, code, name, sector, sort_order, is_active, min_age, max_age, age_basis) values
  (1, 'U12', 'Under 12', 'youth', 1, true, 10, 12, 'january_1'),
  (2, 'U14', 'Under 14', 'youth', 2, true, 12, 14, 'january_1'),
  (3, 'U16', 'Under 16', 'youth', 3, true, 14, 16, 'january_1'),
  (4, 'U18', 'Under 18', 'youth', 4, true, 16, 18, 'january_1'),
  (5, 'OPEN', 'Open', 'open', 5, true, 18, null, 'january_1'),
  (6, 'O30', 'Over 30', 'veterans', 6, false, 30, 35, 'calendar_year'),
  (7, 'O35', 'Over 35', 'veterans', 7, false, 35, 40, 'calendar_year'),
  (8, 'O40', 'Over 40', 'veterans', 8, false, 40, 45, 'calendar_year'),
  (9, 'O45', 'Over 45', 'veterans', 9, false, 45, 50, 'calendar_year'),
  (10, 'O50', 'Over 50', 'veterans', 10, false, 50, 55, 'calendar_year'),
  (11, 'O55', 'Over 55', 'veterans', 11, false, 55, 60, 'calendar_year'),
  (12, 'O60', 'Over 60', 'veterans', 12, false, 60, 65, 'calendar_year'),
  (13, 'O65', 'Over 65', 'veterans', 13, false, 65, 70, 'calendar_year'),
  (14, 'O70', 'Over 70', 'veterans', 14, false, 70, 75, 'calendar_year'),
  (15, 'O75', 'Over 75', 'veterans', 15, false, 75, 80, 'calendar_year'),
  (16, 'O80', 'Over 80', 'veterans', 16, false, 80, null, 'calendar_year')
on conflict (id) do update set
  code = excluded.code, name = excluded.name, sector = excluded.sector, sort_order = excluded.sort_order,
  is_active = excluded.is_active, min_age = excluded.min_age, max_age = excluded.max_age, age_basis = excluded.age_basis;

-- Tournament categories are age categories (the tournaments table is created before this one).
alter table public.tournaments
  add constraint tournaments_age_category_id_fkey
  foreign key (age_category_id) references public.player_age_categories(id);

revoke all on table public.player_age_categories from public, anon;
grant select on table public.player_age_categories to authenticated;
alter table public.player_age_categories enable row level security;
drop policy if exists "authenticated users can read player age categories" on public.player_age_categories;
create policy "authenticated users can read player age categories"
  on public.player_age_categories for select to authenticated
  using (true);

commit;

-- KPI · Consistenza: optional overrides of the pattern thresholds (src/features/kpi/thresholds.ts), for the whole
-- family (player_id null) or for one player. Read by the family members, written by the family owner.
begin;

create table if not exists public.kpi_thresholds (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  player_id uuid,
  key text not null check (pg_catalog.length(key) between 1 and 40),
  value double precision not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (family_id, player_id) references public.players(family_id, id) on delete cascade
);

-- One value per key for the family and one per key for each player.
create unique index if not exists kpi_thresholds_family_key_idx
  on public.kpi_thresholds(family_id, key) where player_id is null;
create unique index if not exists kpi_thresholds_player_key_idx
  on public.kpi_thresholds(family_id, player_id, key) where player_id is not null;

revoke all on table public.kpi_thresholds from public, anon, authenticated;
grant select, insert, update, delete on table public.kpi_thresholds to authenticated;
alter table public.kpi_thresholds enable row level security;

drop policy if exists "family members can read kpi thresholds" on public.kpi_thresholds;
create policy "family members can read kpi thresholds"
  on public.kpi_thresholds for select to authenticated
  using (private.is_family_member(family_id));
drop policy if exists "family owners can insert kpi thresholds" on public.kpi_thresholds;
create policy "family owners can insert kpi thresholds"
  on public.kpi_thresholds for insert to authenticated
  with check (private.is_family_owner(family_id));
drop policy if exists "family owners can update kpi thresholds" on public.kpi_thresholds;
create policy "family owners can update kpi thresholds"
  on public.kpi_thresholds for update to authenticated
  using (private.is_family_owner(family_id))
  with check (private.is_family_owner(family_id));
drop policy if exists "family owners can delete kpi thresholds" on public.kpi_thresholds;
create policy "family owners can delete kpi thresholds"
  on public.kpi_thresholds for delete to authenticated
  using (private.is_family_owner(family_id));

commit;

-- Realtime publication of the family row (sync_revision).
begin;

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

-- Read-only shares of statistics and KPIs (formerly migrations/20261209_shares.sql: see that file for the details).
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
