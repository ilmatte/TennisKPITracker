-- Invitations by email: an installed app (which never receives the invitation link) lists and accepts the
-- invitations addressed to the signed-in account. An account with a pending invitation cannot create its own
-- family, and an account owning a family cannot accept an invitation.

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

  -- Owning a family blocks accepting invitations: an invited account must accept before it can create one.
  if exists (
    select 1 from public.family_invitations fi
    where fi.invited_email = owner_email and fi.accepted_at is null and fi.expires_at > now()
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

create or replace function public.accept_family_invitation(_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_email text;
  pgcrypto_schema name;
  computed_token_hash text;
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

  select fi.* into invitation
  from public.family_invitations fi
  where fi.token_hash = computed_token_hash
  for update;
  if not found or invitation.accepted_at is not null or invitation.expires_at <= now() then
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
create or replace function public.list_my_family_invitations()
returns table (id uuid, family_id uuid, family_name text, invited_by_email text, expires_at timestamptz)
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
    select fi.id, fi.family_id, f.name, inviter.member_email, fi.expires_at
    from public.family_invitations fi
    join public.families f on f.id = fi.family_id
    left join public.family_members inviter
      on inviter.family_id = fi.family_id and inviter.user_id = fi.invited_by
    where fi.invited_email = current_email and fi.accepted_at is null and fi.expires_at > now()
      and not exists (
        select 1 from public.family_members fm
        where fm.family_id = fi.family_id and fm.user_id = auth.uid()
      )
    order by fi.created_at desc;
end;
$$;

-- Same checks as accept_family_invitation, with the confirmed email standing in for the link token.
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
  if not found or invitation.accepted_at is not null or invitation.expires_at <= now() then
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

revoke all on function public.list_my_family_invitations() from public, anon;
revoke all on function public.accept_family_invitation_by_id(uuid) from public, anon;
grant execute on function public.list_my_family_invitations() to authenticated;
grant execute on function public.accept_family_invitation_by_id(uuid) to authenticated;
