-- ==============================================================================
-- Repz Admin Module — Rep Users Management (CRUD) & Read-Only Student Absentees
-- 1. Restricts Admin RLS on public.students to SELECT only (removes Student CRUD).
-- 2. Grants Admin RLS access to public.representatives & public.class_representatives.
-- 3. Adds SECURITY DEFINER RPCs (strictly gated by public.is_current_user_admin())
--    for creating, updating, and deleting Rep user accounts across Supabase Auth
--    and public.representatives without changing the Admin's active session.
-- ==============================================================================

create extension if not exists "pgcrypto" with schema extensions;

-- 1. REPLACE ADMIN STUDENT CRUD POLICY WITH READ-ONLY SELECT (FOR TODAY'S ABSENTEES)
drop policy if exists "Admins can manage all students" on public.students;
drop policy if exists "Admins can view students for absentees" on public.students;
create policy "Admins can view students for absentees"
on public.students for select
using (public.is_current_user_admin());

-- 2. ADMIN RLS POLICIES FOR REP USERS MANAGEMENT
drop policy if exists "Admins can manage all representatives" on public.representatives;
create policy "Admins can manage all representatives"
on public.representatives for all
using (public.is_current_user_admin())
with check (public.is_current_user_admin());

drop policy if exists "Admins can manage all class representatives" on public.class_representatives;
create policy "Admins can manage all class representatives"
on public.class_representatives for all
using (public.is_current_user_admin())
with check (public.is_current_user_admin());

-- 3. ADMIN CREATE REP USER (CREATES CONFIRMED SUPABASE AUTH USER + REP PROFILE + CLASS SLOT)
create or replace function public.admin_create_rep_user(
  p_class_id uuid,
  p_slot representative_slot,
  p_username text,
  p_email text,
  p_full_name text,
  p_roll_number text,
  p_phone text default '',
  p_password text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_username text := lower(trim(p_username));
  v_email text := lower(trim(p_email));
  v_full_name text := trim(p_full_name);
  v_roll text := upper(trim(p_roll_number));
  v_phone text := trim(coalesce(p_phone, ''));
  v_auth_user_id uuid;
  v_rep_id uuid;
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  if v_username = '' or v_email = '' or v_full_name = '' or v_roll = '' then
    raise exception 'Username, email, full name, and roll number are required.';
  end if;

  if length(coalesce(p_password, '')) < 6 then
    raise exception 'Password must be at least 6 characters long.';
  end if;

  if exists (select 1 from public.representatives where lower(username) = v_username) then
    raise exception 'Username "%" is already taken by another representative.', v_username;
  end if;

  if exists (select 1 from public.representatives where lower(email) = v_email) then
    raise exception 'Email "%" is already registered to another representative.', v_email;
  end if;

  if exists (
    select 1 from public.class_representatives
    where class_id = p_class_id and slot = p_slot
  ) then
    raise exception 'Slot "%" is already assigned for this class. Edit or remove the existing rep first.', p_slot;
  end if;

  -- Check if Supabase Auth user already exists for this email
  select id into v_auth_user_id
  from auth.users
  where lower(email) = v_email
  limit 1;

  if v_auth_user_id is null then
    v_auth_user_id := gen_random_uuid();

    insert into auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      confirmation_token,
      recovery_token,
      email_change_token_new,
      email_change,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at
    ) values (
      '00000000-0000-0000-0000-000000000000',
      v_auth_user_id,
      'authenticated',
      'authenticated',
      v_email,
      crypt(p_password, gen_salt('bf')),
      now(),
      '',
      '',
      '',
      '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', v_full_name),
      now(),
      now()
    );

    insert into auth.identities (
      id,
      user_id,
      identity_data,
      provider,
      provider_id,
      last_sign_in_at,
      created_at,
      updated_at
    ) values (
      gen_random_uuid(),
      v_auth_user_id,
      jsonb_build_object(
        'sub', v_auth_user_id::text,
        'email', v_email,
        'email_verified', true,
        'phone_verified', false
      ),
      'email',
      v_auth_user_id::text,
      now(),
      now(),
      now()
    );
  else
    update auth.users
    set encrypted_password = crypt(p_password, gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', v_full_name),
        updated_at = now()
    where id = v_auth_user_id;
  end if;

  insert into public.representatives (email, username, full_name, roll_number, phone, auth_user_id)
  values (v_email, v_username, v_full_name, v_roll, v_phone, v_auth_user_id)
  returning id into v_rep_id;

  insert into public.class_representatives (class_id, representative_id, slot)
  values (p_class_id, v_rep_id, p_slot);

  return v_rep_id;
end;
$$;

grant execute on function public.admin_create_rep_user(uuid, representative_slot, text, text, text, text, text, text) to authenticated;

-- 4. ADMIN UPDATE REP USER
create or replace function public.admin_update_rep_user(
  p_rep_id uuid,
  p_class_id uuid,
  p_slot representative_slot,
  p_username text,
  p_email text,
  p_full_name text,
  p_roll_number text,
  p_phone text default '',
  p_new_password text default null
)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_username text := lower(trim(p_username));
  v_email text := lower(trim(p_email));
  v_full_name text := trim(p_full_name);
  v_roll text := upper(trim(p_roll_number));
  v_phone text := trim(coalesce(p_phone, ''));
  v_auth_user_id uuid;
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  if v_username = '' or v_email = '' or v_full_name = '' or v_roll = '' then
    raise exception 'Username, email, full name, and roll number are required.';
  end if;

  if coalesce(trim(p_new_password), '') != '' and length(trim(p_new_password)) < 6 then
    raise exception 'New password must be at least 6 characters long.';
  end if;

  if exists (
    select 1 from public.representatives
    where lower(username) = v_username and id != p_rep_id
  ) then
    raise exception 'Username "%" is already assigned to another representative.', v_username;
  end if;

  if exists (
    select 1 from public.representatives
    where lower(email) = v_email and id != p_rep_id
  ) then
    raise exception 'Email "%" is already assigned to another representative.', v_email;
  end if;

  if exists (
    select 1 from public.class_representatives
    where class_id = p_class_id and slot = p_slot and representative_id != p_rep_id
  ) then
    raise exception 'Slot "%" is already assigned to another representative in this class.', p_slot;
  end if;

  select auth_user_id into v_auth_user_id
  from public.representatives
  where id = p_rep_id;

  if not found then
    raise exception 'Representative account not found.';
  end if;

  update public.representatives
  set username = v_username,
      email = v_email,
      full_name = v_full_name,
      roll_number = v_roll,
      phone = v_phone
  where id = p_rep_id;

  delete from public.class_representatives
  where representative_id = p_rep_id;

  insert into public.class_representatives (class_id, representative_id, slot)
  values (p_class_id, p_rep_id, p_slot);

  if v_auth_user_id is not null then
    update auth.users
    set email = v_email,
        raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', v_full_name),
        encrypted_password = case
          when coalesce(trim(p_new_password), '') != ''
            then crypt(trim(p_new_password), gen_salt('bf'))
          else encrypted_password
        end,
        updated_at = now()
    where id = v_auth_user_id;
  end if;
end;
$$;

grant execute on function public.admin_update_rep_user(uuid, uuid, representative_slot, text, text, text, text, text, text) to authenticated;

-- 5. ADMIN DELETE REP USER (PRESERVES ATTENDANCE HISTORY & STUDENT RECORDS)
create or replace function public.admin_delete_rep_user(p_rep_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_auth_user_id uuid;
  v_email text;
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  select auth_user_id, email into v_auth_user_id, v_email
  from public.representatives
  where id = p_rep_id;

  if not found then
    raise exception 'Representative account not found.';
  end if;

  delete from public.representatives where id = p_rep_id;

  -- Remove corresponding Supabase Auth user if not also an admin account
  if v_auth_user_id is not null and not exists (
    select 1 from public.admins where auth_user_id = v_auth_user_id or lower(email) = lower(v_email)
  ) then
    delete from auth.users where id = v_auth_user_id;
  end if;
end;
$$;

grant execute on function public.admin_delete_rep_user(uuid) to authenticated;
