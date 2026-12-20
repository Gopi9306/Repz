-- ==============================================================================
-- Repz Minimal Admin Module Migration (Idempotent)
-- Creates public.admins, secure auth/RLS helper functions, and admin RLS policies
-- on classes, students, attendance_sessions, and attendance_entries.
-- ==============================================================================

-- 1. ADMINS TABLE
create table if not exists public.admins (
    id uuid primary key default uuid_generate_v4(),
    email text not null unique,
    username text not null,
    full_name text not null,
    auth_user_id uuid references auth.users(id) on delete set null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_admin_email on public.admins(lower(email));
create unique index if not exists idx_admin_username on public.admins(lower(username));
create index if not exists idx_admin_auth_user_id on public.admins(auth_user_id);

-- 2. ADMIN HELPER FUNCTIONS
create or replace function public.is_current_user_admin()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.admins
    where auth_user_id = auth.uid()
       or lower(email) = lower(auth.jwt()->>'email')
  );
$$;

grant execute on function public.is_current_user_admin() to authenticated, service_role;

create or replace function public.get_admin_email_by_username(p_username text)
returns text
language sql
security definer
stable
as $$
  select email from public.admins
  where lower(username) = lower(trim(p_username))
  limit 1;
$$;

grant execute on function public.get_admin_email_by_username(text) to anon, authenticated, service_role;

create or replace function public.provision_admin_account(
  p_username text,
  p_email text,
  p_full_name text
)
returns uuid
language plpgsql
security definer
as $$
declare
  v_admin_id uuid;
  v_auth_user_id uuid;
begin
  select id into v_auth_user_id
  from auth.users
  where lower(email) = lower(trim(p_email))
  limit 1;

  insert into public.admins (username, email, full_name, auth_user_id)
  values (lower(trim(p_username)), lower(trim(p_email)), trim(p_full_name), v_auth_user_id)
  on conflict (email) do update
    set username = excluded.username,
        full_name = excluded.full_name,
        auth_user_id = coalesce(excluded.auth_user_id, public.admins.auth_user_id)
  returning id into v_admin_id;

  return v_admin_id;
end;
$$;

grant execute on function public.provision_admin_account(text, text, text) to service_role;

-- 3. ROW LEVEL SECURITY FOR ADMINS
alter table public.admins enable row level security;

drop policy if exists "Admins can view their own profile" on public.admins;
create policy "Admins can view their own profile"
on public.admins for select
using (
  auth_user_id = auth.uid()
  or lower(email) = lower(auth.jwt()->>'email')
);

drop policy if exists "Admins can update their own profile" on public.admins;
create policy "Admins can update their own profile"
on public.admins for update
using (
  auth_user_id = auth.uid()
  or lower(email) = lower(auth.jwt()->>'email')
);

-- 4. ADMIN RLS ACCESS TO CLASSES, STUDENTS & ATTENDANCE (READ/CRUD)
drop policy if exists "Admins can view all classes" on public.classes;
create policy "Admins can view all classes"
on public.classes for select
using (public.is_current_user_admin());

drop policy if exists "Admins can manage all students" on public.students;
create policy "Admins can manage all students"
on public.students for all
using (public.is_current_user_admin())
with check (public.is_current_user_admin());

drop policy if exists "Admins can view all attendance sessions" on public.attendance_sessions;
create policy "Admins can view all attendance sessions"
on public.attendance_sessions for select
using (public.is_current_user_admin());

drop policy if exists "Admins can view all attendance entries" on public.attendance_entries;
create policy "Admins can view all attendance entries"
on public.attendance_entries for select
using (public.is_current_user_admin());

-- 5. ENABLE REALTIME FOR ADMINS TABLE
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'admins'
    ) then
      alter publication supabase_realtime add table public.admins;
    end if;
  end if;
end $$;
