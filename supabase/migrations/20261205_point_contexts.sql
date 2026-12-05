-- Point context ("In attacco" / "In difesa" chip of the outcome) becomes a lookup table.
-- 1. public.point_contexts: reference data like public.point_types. Ids are stable and mirrored by the app
--    (src/features/scoring/pointContext.ts, POINT_CONTEXT) and by the Dexie point_contexts store: never renumber them.
-- 2. points.context_id: nullable FK to point_contexts (null = no chip chosen, or a point recorded before the chips:
--    missing data for the KPIs, not zero).
-- 3. Backfill from the free-text points.context, case and spaces ignored ('attack'/'attacco' -> 1,
--    'defense'/'defence'/'difesa' -> 2). Unrecognised texts stay null and are listed with RAISE WARNING.
-- 4. points.context is dropped only when every non-empty text was mapped (counts before = after); otherwise it is
--    kept and the migration says so, to be fixed by hand and run again (the script is idempotent).
-- 5. The family sync log (sync_changes, sync_entity_snapshots) is rewritten the same way, so devices pulling old
--    revisions receive context_id. The app converts `context` too (migrateLegacyPointContext), for older app versions
--    still in use: apply_sync_record writes only the columns that exist, so their `context` is ignored, not an error.
-- 6. RLS: point_contexts is readable by every signed-in user, never writable from the client.
begin;

create table if not exists public.point_contexts (
  id smallint primary key,
  code text not null unique,
  label text not null
);

insert into public.point_contexts (id, code, label) values
  (1, 'attack', 'Attacco'),
  (2, 'defense', 'Difesa')
on conflict (id) do update set code = excluded.code, label = excluded.label;

revoke all on table public.point_contexts from public, anon, authenticated;
grant select on table public.point_contexts to authenticated;
alter table public.point_contexts enable row level security;
drop policy if exists "authenticated users can read point contexts" on public.point_contexts;
create policy "authenticated users can read point contexts"
  on public.point_contexts for select to authenticated
  using (true);

alter table public.points
  add column if not exists context_id smallint references public.point_contexts(id);

create index if not exists points_context_idx on public.points(context_id);

-- Same mapping as legacyPointContextId in src/features/scoring/pointContext.ts.
create or replace function pg_temp.point_context_id(_text text)
returns smallint
language sql
immutable
as $$
  select case pg_catalog.lower(pg_catalog.btrim(_text))
    when 'attack' then 1::smallint
    when 'attacco' then 1::smallint
    when 'defense' then 2::smallint
    when 'defence' then 2::smallint
    when 'difesa' then 2::smallint
    else null
  end;
$$;

do $$
declare
  has_text_column boolean;
  before_count bigint;
  after_count bigint;
  unrecognised text;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'points' and column_name = 'context'
  ) into has_text_column;
  if not has_text_column then
    raise notice 'point_contexts: points.context already removed, nothing to backfill.';
    return;
  end if;

  -- Points with a context before the backfill: every non-empty text.
  execute $q$select pg_catalog.count(*) from public.points
    where context is not null and pg_catalog.btrim(context) <> ''$q$ into before_count;

  -- updated_at and version are left alone: the value does not change, only its storage.
  execute $q$update public.points
    set context_id = pg_temp.point_context_id(context)
    where context is not null and context_id is null$q$;

  execute $q$select pg_catalog.count(*) from public.points where context_id is not null$q$ into after_count;

  execute $q$select pg_catalog.string_agg(pg_catalog.format('%L (%s)', context, n), ', ')
    from (select context, pg_catalog.count(*) as n from public.points
      where context is not null and pg_catalog.btrim(context) <> '' and pg_temp.point_context_id(context) is null
      group by context) bad$q$ into unrecognised;

  raise notice 'point_contexts: points with a context before = %, after = %.', before_count, after_count;
  if unrecognised is not null then
    raise warning 'point_contexts: unrecognised points.context values left null: %', unrecognised;
  end if;

  if before_count = after_count then
    alter table public.points drop column context;
    raise notice 'point_contexts: points.context dropped.';
  else
    raise warning 'point_contexts: counts differ, points.context KEPT. Fix the values listed above and run this migration again.';
  end if;
end;
$$;

-- Sync log: the point payloads written before this migration carry the text `context`.
update public.sync_changes
set payload = (payload - 'context')
  || pg_catalog.jsonb_build_object('context_id', pg_temp.point_context_id(payload ->> 'context'))
where entity_type = 'points' and payload ? 'context';

update public.sync_entity_snapshots
set payload = (payload - 'context')
  || pg_catalog.jsonb_build_object('context_id', pg_temp.point_context_id(payload ->> 'context'))
where entity_type = 'points' and payload ? 'context';

commit;

-- Log: the unrecognised values, if any, are printed above as "unrecognised points.context values left null". Before
-- this migration points.context had the check (context is null or context in ('attack', 'defense')), so none are
-- expected and the column is dropped.
-- Check, after running it:
--   select context_id, count(*) from public.points group by 1;   -- compare with the "before" count printed above
