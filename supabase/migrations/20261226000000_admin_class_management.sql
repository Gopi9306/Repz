-- ==============================================================================
-- Repz — Admin Class Management & Multiple Representatives per Class
-- Migration: 20261226000000_admin_class_management.sql
--
-- Requirements supported:
-- 1. Admin can create a class with a customizable name (immutable UUID id).
-- 2. Admin can rename/edit or delete a class without affecting other classes.
-- 3. Multiple representatives (2, 3, 4+) can be assigned to the same class.
-- 4. Admin can assign existing representatives or create new rep accounts.
-- 5. All representatives in the same class share students, timetable, calendar,
--    attendance, attendance history, and reminders via class_id = current_assigned_class_id().
-- 6. Removing a representative from a class does NOT delete the class, its
--    records, or the representative account.
-- 7. Renaming a class updates only display metadata — class_id and all linked
--    data and rep assignments stay intact.
-- ==============================================================================

-- 1. ALLOW MULTIPLE REPRESENTATIVES PER CLASS (DROP unique(class_id, slot))
do $$
declare
  v_constraint_name text;
begin
  select c.conname into v_constraint_name
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'class_representatives'
    and c.contype = 'u'
    and array(
      select a.attname::text
      from unnest(c.conkey) as k(attnum)
      join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
      order by a.attname::text
    ) = array['class_id', 'slot']::text[]
  limit 1;

  if v_constraint_name is not null then
    execute format('alter table public.class_representatives drop constraint %I', v_constraint_name);
  end if;
end $$;

-- Keep unique(class_id, representative_id) intact so a rep cannot be duplicated in the same class.
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'class_representatives'
      and c.contype = 'u'
      and array(
        select a.attname::text
        from unnest(c.conkey) as k(attnum)
        join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
        order by a.attname::text
      ) = array['class_id', 'representative_id']::text[]
  ) then
    alter table public.class_representatives
      add constraint unique_class_representative unique (class_id, representative_id);
  end if;
end $$;

-- Prevent case-insensitive duplicate class names if no existing duplicates conflict
do $$
begin
  if not exists (
    select lower(trim(class_code))
    from public.classes
    group by lower(trim(class_code))
    having count(*) > 1
  ) then
    create unique index if not exists idx_classes_class_code_lower
      on public.classes (lower(trim(class_code)));
  else
    raise notice 'Skipped idx_classes_class_code_lower because duplicate class names already exist.';
  end if;
end $$;

-- 2. ENSURE DETERMINISTIC CLASS RESOLUTION FOR RLS
create or replace function public.current_assigned_class_id()
returns uuid
language sql
security definer
volatile
set search_path = public, auth
as $$
  select cr.class_id
  from public.class_representatives cr
  inner join public.representatives r on r.id = cr.representative_id
  where public.is_session_window_active()
    and (
      r.auth_user_id = auth.uid()
      or lower(r.email) = lower(auth.jwt()->>'email')
    )
  order by cr.assigned_at desc
  limit 1;
$$;

-- 3. TIGHTEN CLASS MANAGEMENT RLS (ONLY ADMINS CREATE / RENAME / DELETE CLASSES)
drop policy if exists "Representatives can update their assigned class" on public.classes;

drop policy if exists "Representatives can view their assigned class" on public.classes;
create policy "Representatives can view their assigned class"
on public.classes
for select
using (id = public.current_assigned_class_id());

drop policy if exists "Admins can view all classes" on public.classes;
drop policy if exists "Admins can manage all classes" on public.classes;
create policy "Admins can manage all classes"
on public.classes
for all
using (public.is_current_user_admin())
with check (public.is_current_user_admin());

-- Ensure admins have full management access to reps and assignments
drop policy if exists "Admins can manage all representatives" on public.representatives;
create policy "Admins can manage all representatives"
on public.representatives
for all
using (public.is_current_user_admin())
with check (public.is_current_user_admin());

drop policy if exists "Admins can manage all class representatives" on public.class_representatives;
create policy "Admins can manage all class representatives"
on public.class_representatives
for all
using (public.is_current_user_admin())
with check (public.is_current_user_admin());

-- 4. ADMIN CLASS CRUD RPCs (ALL GATED BY is_current_user_admin())
create or replace function public.admin_create_class(
  p_class_name text,
  p_department text default null,
  p_semester text default 'Semester 1',
  p_section text default 'Section A',
  p_academic_year text default '2026-2027'
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_class_name, '')), '\s+', ' ', 'g');
  v_dept text := nullif(regexp_replace(trim(coalesce(p_department, '')), '\s+', ' ', 'g'), '');
  v_sem text := coalesce(nullif(trim(coalesce(p_semester, '')), ''), 'Semester 1');
  v_sec text := coalesce(nullif(trim(coalesce(p_section, '')), ''), 'Section A');
  v_year text := coalesce(nullif(trim(coalesce(p_academic_year, '')), ''), '2026-2027');
  v_slug text;
  v_join_code text;
  v_class_id uuid;
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  if v_name = '' then
    raise exception 'Class name is required.';
  end if;

  if exists (
    select 1 from public.classes c
    where lower(trim(c.class_code)) = lower(v_name)
  ) then
    raise exception 'A class named "%" already exists.', v_name;
  end if;

  v_slug := upper(regexp_replace(v_name, '[^a-zA-Z0-9]', '', 'g'));
  if v_slug = '' then
    v_slug := 'CLASS';
  end if;
  v_join_code := 'REPZ-' || left(v_slug, 12) || '-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));

  insert into public.classes (
    class_code,
    department,
    semester,
    section,
    academic_year,
    class_join_code,
    total_students
  )
  values (
    v_name,
    coalesce(v_dept, v_name),
    v_sem,
    v_sec,
    v_year,
    v_join_code,
    0
  )
  returning id into v_class_id;

  return v_class_id;
end;
$$;

grant execute on function public.admin_create_class(text, text, text, text, text)
  to authenticated, service_role;

create or replace function public.admin_rename_class(
  p_class_id uuid,
  p_class_name text,
  p_department text default null,
  p_semester text default null,
  p_section text default null,
  p_academic_year text default null
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_class_name, '')), '\s+', ' ', 'g');
  v_dept text := nullif(regexp_replace(trim(coalesce(p_department, '')), '\s+', ' ', 'g'), '');
  v_sem text := nullif(trim(coalesce(p_semester, '')), '');
  v_sec text := nullif(trim(coalesce(p_section, '')), '');
  v_year text := nullif(trim(coalesce(p_academic_year, '')), '');
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  if v_name = '' then
    raise exception 'Class name cannot be empty.';
  end if;

  if not exists (select 1 from public.classes where id = p_class_id) then
    raise exception 'Class not found.';
  end if;

  if exists (
    select 1 from public.classes c
    where lower(trim(c.class_code)) = lower(v_name)
      and c.id != p_class_id
  ) then
    raise exception 'Another class named "%" already exists.', v_name;
  end if;

  -- Updating metadata leaves public.classes.id untouched so all linked records
  -- and representative assignments remain intact.
  update public.classes
  set class_code = v_name,
      department = coalesce(v_dept, v_name),
      semester = coalesce(v_sem, semester),
      section = coalesce(v_sec, section),
      academic_year = coalesce(v_year, academic_year)
  where id = p_class_id;
end;
$$;

grant execute on function public.admin_rename_class(uuid, text, text, text, text, text)
  to authenticated, service_role;

create or replace function public.admin_delete_class(p_class_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  if not exists (select 1 from public.classes where id = p_class_id) then
    raise exception 'Class not found.';
  end if;

  -- ON DELETE CASCADE removes linked class data & junction rows in
  -- class_representatives while keeping public.representatives and auth.users intact.
  delete from public.classes where id = p_class_id;
end;
$$;

grant execute on function public.admin_delete_class(uuid)
  to authenticated, service_role;

-- 5. ASSIGN / REMOVE REPRESENTATIVE RPCs (MULTI-REP SUPPORT, NON-DESTRUCTIVE REMOVE)
create or replace function public.admin_assign_rep_to_class(
  p_class_id uuid,
  p_representative_id uuid,
  p_slot representative_slot default 'Co-Rep'
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  if not exists (select 1 from public.classes where id = p_class_id) then
    raise exception 'Selected class not found.';
  end if;

  if not exists (select 1 from public.representatives where id = p_representative_id) then
    raise exception 'Representative account not found.';
  end if;

  -- Each representative belongs to one active class at a time so RLS strictly
  -- isolates them to their assigned class without affecting previous class records.
  delete from public.class_representatives
  where representative_id = p_representative_id;

  insert into public.class_representatives (class_id, representative_id, slot, assigned_at)
  values (p_class_id, p_representative_id, coalesce(p_slot, 'Co-Rep'), timezone('utc'::text, now()));
end;
$$;

grant execute on function public.admin_assign_rep_to_class(uuid, uuid, representative_slot)
  to authenticated, service_role;

create or replace function public.admin_remove_rep_from_class(
  p_class_id uuid,
  p_representative_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  -- Removes only the assignment link; class, records, and rep account remain intact.
  delete from public.class_representatives
  where class_id = p_class_id
    and representative_id = p_representative_id;
end;
$$;

grant execute on function public.admin_remove_rep_from_class(uuid, uuid)
  to authenticated, service_role;

-- 6. UPDATE REP CREATE / UPDATE RPCs TO ALLOW MULTIPLE REPS PER CLASS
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

  if p_class_id is not null and not exists (select 1 from public.classes where id = p_class_id) then
    raise exception 'Selected class not found.';
  end if;

  if exists (select 1 from public.representatives where lower(username) = v_username) then
    raise exception 'Username "%" is already taken by another representative.', v_username;
  end if;

  if exists (select 1 from public.representatives where lower(email) = v_email) then
    raise exception 'Email "%" is already registered to another representative.', v_email;
  end if;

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

  if p_class_id is not null then
    insert into public.class_representatives (class_id, representative_id, slot)
    values (p_class_id, v_rep_id, coalesce(p_slot, 'Co-Rep'));
  end if;

  return v_rep_id;
end;
$$;

grant execute on function public.admin_create_rep_user(uuid, representative_slot, text, text, text, text, text, text)
  to authenticated;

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

  if p_class_id is not null and not exists (select 1 from public.classes where id = p_class_id) then
    raise exception 'Selected class not found.';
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

  if p_class_id is not null then
    insert into public.class_representatives (class_id, representative_id, slot)
    values (p_class_id, p_rep_id, coalesce(p_slot, 'Co-Rep'));
  end if;

  if v_auth_user_id is not null then
    update auth.users
    set email = v_email,
        email_confirmed_at = coalesce(email_confirmed_at, now()),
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

grant execute on function public.admin_update_rep_user(uuid, uuid, representative_slot, text, text, text, text, text, text)
  to authenticated;

-- 7. ENSURE REALTIME PUBLICATION INCLUDES CLASSES, REPS, AND ASSIGNMENTS
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['classes', 'representatives', 'class_representatives'] loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
