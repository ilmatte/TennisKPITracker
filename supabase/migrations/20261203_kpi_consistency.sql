-- KPI · Consistenza.
-- 1. points.context: tactical context of the point, chosen with the "In attacco" / "In difesa" chips of the outcome
--    (from my player's side). Nullable: points recorded before the chips, or without a chip, stay null and the KPIs
--    treat them as missing data, not as zero. apply_sync_record writes only the columns present in the payload, so
--    older app versions keep working unchanged.
-- 2. kpi_thresholds: optional overrides of the pattern thresholds (src/features/kpi/thresholds.ts, KPI_THRESHOLDS),
--    for the whole family (player_id null) or for one player. Read by the family members; written by the family owner
--    (or from the SQL editor) while tuning them with the coach.
begin;

alter table public.points
  add column if not exists context text;

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'points_context_check') then
    alter table public.points
      add constraint points_context_check check (context is null or context in ('attack', 'defense'));
  end if;
end;
$$;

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
