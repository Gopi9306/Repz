-- ==============================================================================
-- Repz — Realtime Publication, RLS & Storage Hardening, and Auth Link Migration
-- ==============================================================================

-- 1. HARDEN ACADEMIC YEARS POLICIES (require authenticated representative)
drop policy if exists "Academic years are readable by representatives" on public.academic_years;
create policy "Academic years are readable by representatives"
on public.academic_years
for select
to authenticated
using (public.current_representative_id() is not null);

drop policy if exists "Representatives can insert academic years" on public.academic_years;
create policy "Representatives can insert academic years"
on public.academic_years
for insert
to authenticated
with check (public.current_representative_id() is not null);

-- 2. HARDEN STORAGE BUCKET & CLASS-SCOPED POLICIES FOR 'class-files'
-- Files are stored at classes/{classId}/{folder}/{timestamp}_{fileName}
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'class-files',
    'class-files',
    true,
    52428800,
    array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
        'text/csv',
        'image/jpeg',
        'image/png',
        'image/webp'
    ]
)
on conflict (id) do update set
    public = true,
    file_size_limit = 52428800;

drop policy if exists "Authenticated representatives can view class files" on storage.objects;
create policy "Authenticated representatives can view class files"
on storage.objects
for select
to authenticated
using (
    bucket_id = 'class-files'
    and split_part(name, '/', 1) = 'classes'
    and split_part(name, '/', 2) = public.current_assigned_class_id()::text
);

drop policy if exists "Authenticated representatives can upload class files" on storage.objects;
create policy "Authenticated representatives can upload class files"
on storage.objects
for insert
to authenticated
with check (
    bucket_id = 'class-files'
    and split_part(name, '/', 1) = 'classes'
    and split_part(name, '/', 2) = public.current_assigned_class_id()::text
);

drop policy if exists "Authenticated representatives can update class files" on storage.objects;
create policy "Authenticated representatives can update class files"
on storage.objects
for update
to authenticated
using (
    bucket_id = 'class-files'
    and split_part(name, '/', 1) = 'classes'
    and split_part(name, '/', 2) = public.current_assigned_class_id()::text
);

drop policy if exists "Authenticated representatives can delete class files" on storage.objects;
create policy "Authenticated representatives can delete class files"
on storage.objects
for delete
to authenticated
using (
    bucket_id = 'class-files'
    and split_part(name, '/', 1) = 'classes'
    and split_part(name, '/', 2) = public.current_assigned_class_id()::text
);

-- 3. AUTO-LINK EXISTING AUTH USER WHEN PROVISIONING REPRESENTATIVE
create or replace function public.provision_class_representative(
  p_class_id uuid,
  p_slot representative_slot,
  p_username text,
  p_email text,
  p_full_name text,
  p_roll_number text,
  p_phone text default ''
)
returns uuid
language plpgsql
security definer
as $$
declare
  v_rep_id uuid;
  v_auth_user_id uuid;
begin
  if exists (
    select 1 from public.representatives
    where lower(username) = lower(trim(p_username))
      and lower(email) != lower(trim(p_email))
  ) then
    raise exception 'Username "%" is already taken by another representative.', p_username;
  end if;

  select id into v_auth_user_id
  from auth.users
  where lower(email) = lower(trim(p_email))
  limit 1;

  insert into public.representatives (email, username, full_name, roll_number, phone, auth_user_id)
  values (
    lower(trim(p_email)),
    lower(trim(p_username)),
    trim(p_full_name),
    trim(p_roll_number),
    trim(p_phone),
    v_auth_user_id
  )
  on conflict (email) do update
  set username = excluded.username,
      full_name = excluded.full_name,
      roll_number = excluded.roll_number,
      phone = excluded.phone,
      auth_user_id = coalesce(public.representatives.auth_user_id, excluded.auth_user_id)
  returning id into v_rep_id;

  delete from public.class_representatives
  where class_id = p_class_id and (representative_id = v_rep_id or slot = p_slot);

  insert into public.class_representatives (class_id, representative_id, slot)
  values (p_class_id, v_rep_id, p_slot);

  return v_rep_id;
end;
$$;

-- 4. ENABLE SUPABASE REALTIME FOR ALL REPZ TABLES
do $$
declare
  t text;
  tables_to_publish text[] := array[
    'classes',
    'representatives',
    'class_representatives',
    'students',
    'class_custom_columns',
    'semesters',
    'day_orders',
    'subjects',
    'timetable_periods',
    'daily_day_order_logs',
    'attendance_sessions',
    'attendance_entries',
    'reminders',
    'academic_years',
    'academic_calendars',
    'calendar_date_entries',
    'calendar_overrides'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array tables_to_publish loop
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
