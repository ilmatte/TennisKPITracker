-- Condivisioni screen: declined invitations, leaving a family, invitation preview from the link, display names.
-- Run once in the Supabase SQL Editor on a database created from supabase/initial_schema.sql before this change.
-- supabase/initial_schema.sql already contains the same definitions for new installations.
begin;

-- 1. Declined invitations stay visible to the owner (shown as "Rifiutato") but no longer block or accept anything.
alter table public.family_invitations add column if not exists declined_at timestamptz;
alter table public.family_invitations drop constraint if exists family_invitations_accepted_or_declined_check;
alter table public.family_invitations add constraint family_invitations_accepted_or_declined_check
  check (accepted_at is null or declined_at is null);

-- Display name of an account (Google full name), used for "Famiglia di …" and the member list.
create or replace function private.user_display_name(_user_id uuid)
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

-- sha256 of an invitation token, as stored in family_invitations.token_hash.
create or replace function private.invitation_token_hash(_token text)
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

revoke all on function private.user_display_name(uuid) from public, anon, authenticated;
revoke all on function private.invitation_token_hash(text) from public, anon, authenticated;

-- create_family: a declined invitation no longer blocks creating an owner family.
create or replace function public.create_family(_id uuid, _name text)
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

-- accept_family_invitation: a declined invitation cannot be accepted.
create or replace function public.accept_family_invitation(_token text)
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

create or replace function public.accept_family_invitation_by_id(_invitation_id uuid)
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

-- list_my_family_invitations: declined ones are excluded; the inviter's display name is added.
drop function if exists public.list_my_family_invitations();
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

-- list_family_invitations: also returns declined_at, so the owner sees declined invitations.
drop function if exists public.list_family_invitations(uuid);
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

-- 2. The invited account declines, by id (from the app) or by token (from the link).
create or replace function public.decline_family_invitation(_invitation_id uuid default null, _token text default null)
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

-- 3. A collaborator leaves the family. The owner cannot: they would have to delete the family.
create or replace function public.leave_family(_family_id uuid)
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

-- 4. Read-only preview of the invitation behind a link, also before signing in. The token is a 256-bit secret, so
-- whoever holds it may see who invited which address; an unusable link reveals nothing but 'invalid'.
create or replace function public.get_family_invitation_preview(_token text)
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

-- 5. Members of a family with their display names, for its members only.
create or replace function public.list_family_members(_family_id uuid)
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

revoke all on function public.list_my_family_invitations() from public, anon;
revoke all on function public.list_family_invitations(uuid) from public, anon;
revoke all on function public.decline_family_invitation(uuid, text) from public, anon;
revoke all on function public.leave_family(uuid) from public, anon;
revoke all on function public.get_family_invitation_preview(text) from public;
revoke all on function public.list_family_members(uuid) from public, anon;
grant execute on function public.list_my_family_invitations() to authenticated;
grant execute on function public.list_family_invitations(uuid) to authenticated;
grant execute on function public.decline_family_invitation(uuid, text) to authenticated;
grant execute on function public.leave_family(uuid) to authenticated;
grant execute on function public.get_family_invitation_preview(text) to anon, authenticated;
grant execute on function public.list_family_members(uuid) to authenticated;

commit;
