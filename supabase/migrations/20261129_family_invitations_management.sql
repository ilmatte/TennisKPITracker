-- Invitation management for the family owner: a new invitation replaces the pending ones for the same address,
-- list_family_invitations returns the pending invitations (never token_hash) and revoke_family_invitation cancels one.
-- Aligns an existing database with supabase/initial_schema.sql. Existing invitations are kept unchanged.

begin;

create or replace function public.create_family_invitation(_id uuid, _family_id uuid, _invited_email text)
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

-- Pending (not accepted) invitations of a family, for its owner only. token_hash is never returned:
-- the table itself stays unreadable by clients.
create function public.list_family_invitations(_family_id uuid)
returns table (id uuid, invited_email text, expires_at timestamptz, created_at timestamptz)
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
    select fi.id, fi.invited_email, fi.expires_at, fi.created_at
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

revoke all on function public.list_family_invitations(uuid) from public, anon;
revoke all on function public.revoke_family_invitation(uuid) from public, anon;
grant execute on function public.list_family_invitations(uuid) to authenticated;
grant execute on function public.revoke_family_invitation(uuid) to authenticated;

commit;
