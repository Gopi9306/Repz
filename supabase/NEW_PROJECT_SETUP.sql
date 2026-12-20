-- ==============================================================================
-- Repz — Complete Idempotent Setup Script for a New Supabase Project
-- Paste and execute this entire file once in:
--   Supabase Dashboard -> SQL Editor -> New Query -> Run
--
-- Creates:
--   1. Extensions & enums
--   2. All 17 application tables + indexes + constraints + triggers
--   3. Helper functions & Row Level Security (RLS) policies on every table
--   4. 7-day Asia/Kolkata attendance retention cleanup job (pg_cron if enabled)
--   5. 'class-files' Storage bucket + class-scoped authenticated policies
--   6. Supabase Realtime publication for all tables
--   7. Initial class ('CSE-3A'), custom columns, and academic years (no demo reps)
-- ==============================================================================

-- 1. EXTENSIONS & ENUMS
create extension if not exists "uuid-ossp";

do $$
begin
  if not exists (select 1 from pg_type where typname = 'representative_slot') then
    create type representative_slot as enum ('Primary Rep', 'Co-Rep');
  end if;
end $$;

-- 2. CORE AUTH & CLASS TABLES
create table if not exists public.classes (
    id uuid primary key default uuid_generate_v4(),
    class_code text not null unique,
    department text not null,
    semester text not null,
    section text not null,
    academic_year text not null,
    class_join_code text not null unique,
    total_students integer not null default 0,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.representatives (
    id uuid primary key default uuid_generate_v4(),
    email text not null unique,
    username text not null,
    full_name text not null,
    roll_number text not null,
    phone text default '',
    avatar_url text,
    auth_user_id uuid references auth.users(id) on delete set null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.class_representatives (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    representative_id uuid not null references public.representatives(id) on delete cascade,
    slot representative_slot not null,
    assigned_at timestamp with time zone default timezone('utc'::text, now()) not null,
    unique(class_id, representative_id),
    unique(class_id, slot)
);

create index if not exists idx_rep_email on public.representatives(lower(email));
create unique index if not exists idx_rep_username on public.representatives(lower(username));
create index if not exists idx_rep_auth_user_id on public.representatives(auth_user_id);
create index if not exists idx_class_rep_class_id on public.class_representatives(class_id);
create index if not exists idx_class_rep_rep_id on public.class_representatives(representative_id);

-- 3. STUDENTS & CUSTOM COLUMNS
create table if not exists public.students (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    register_number text not null,
    name text not null,
    roll_number text default '',
    email text default '',
    phone text default '',
    extra_data jsonb default '{}'::jsonb not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_reg_no_per_class unique (class_id, register_number)
);

create table if not exists public.class_custom_columns (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    name text not null,
    key text not null,
    data_type text default 'text' not null,
    options jsonb default '[]'::jsonb,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_col_key_per_class unique (class_id, key)
);

create index if not exists idx_students_class_id on public.students(class_id);
create index if not exists idx_students_reg_no on public.students(lower(register_number));
create index if not exists idx_students_name on public.students(lower(name));
create index if not exists idx_custom_cols_class_id on public.class_custom_columns(class_id);

-- 4. SEMESTER TIMETABLE TABLES
create table if not exists public.semesters (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    name text not null,
    academic_year text not null,
    start_date date not null,
    end_date date not null,
    total_periods_per_day integer not null default 5,
    is_active boolean not null default true,
    source_file_name text default '',
    source_file_type text default '',
    source_file_size integer default 0,
    source_file_url text default '',
    source_storage_path text default '',
    uploaded_at timestamp with time zone,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint check_dates check (end_date >= start_date)
);

create table if not exists public.day_orders (
    id uuid primary key default uuid_generate_v4(),
    semester_id uuid not null references public.semesters(id) on delete cascade,
    code text not null,
    name text not null,
    description text default '',
    sort_order integer not null default 0,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_day_order_code_per_semester unique (semester_id, code)
);

create table if not exists public.subjects (
    id uuid primary key default uuid_generate_v4(),
    semester_id uuid not null references public.semesters(id) on delete cascade,
    code text not null,
    name text not null,
    color text default '#0878D1',
    session_type text default 'Lecture' not null,
    faculty_name text default '',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_subject_code_per_semester unique (semester_id, code)
);

create table if not exists public.timetable_periods (
    id uuid primary key default uuid_generate_v4(),
    semester_id uuid not null references public.semesters(id) on delete cascade,
    day_order_id uuid not null references public.day_orders(id) on delete cascade,
    period_number integer not null,
    start_time text not null,
    end_time text not null,
    subject_id uuid references public.subjects(id) on delete set null,
    room text default 'LH-302',
    notes text default '',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_period_per_day_order unique (day_order_id, period_number)
);

create table if not exists public.daily_day_order_logs (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    date date not null,
    day_order_id uuid not null references public.day_orders(id) on delete cascade,
    selected_by_rep_id uuid references public.representatives(id) on delete set null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_date_per_class unique (class_id, date)
);

create index if not exists idx_semesters_class_id on public.semesters(class_id);
create index if not exists idx_day_orders_semester on public.day_orders(semester_id);
create index if not exists idx_subjects_semester on public.subjects(semester_id);
create index if not exists idx_timetable_periods_sem on public.timetable_periods(semester_id);
create index if not exists idx_timetable_periods_do on public.timetable_periods(day_order_id);
create index if not exists idx_daily_day_logs_class_date on public.daily_day_order_logs(class_id, date);

-- 5. ATTENDANCE TABLES
create table if not exists public.attendance_sessions (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    semester_id uuid references public.semesters(id) on delete set null,
    date date not null,
    day_order_id uuid references public.day_orders(id) on delete set null,
    day_order_code text not null default 'A',
    period_number integer not null,
    time_range text not null,
    subject_id uuid references public.subjects(id) on delete set null,
    subject_code text not null,
    subject_name text not null,
    room text default 'LH-302',
    total_students integer not null default 0,
    present_count integer not null default 0,
    absent_count integer not null default 0,
    marked_by_rep_id uuid references public.representatives(id) on delete set null,
    marked_by_rep_name text not null,
    marked_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_attendance_session_per_period unique (class_id, date, period_number)
);

create table if not exists public.attendance_entries (
    id uuid primary key default uuid_generate_v4(),
    session_id uuid not null references public.attendance_sessions(id) on delete cascade,
    student_id uuid not null references public.students(id) on delete cascade,
    status text not null check (status in ('present', 'absent')),
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_student_entry_per_session unique (session_id, student_id)
);

create index if not exists idx_att_sess_class_date on public.attendance_sessions(class_id, date);
create index if not exists idx_att_sess_period on public.attendance_sessions(class_id, date, period_number);
create index if not exists idx_att_entries_session on public.attendance_entries(session_id);
create index if not exists idx_att_entries_student on public.attendance_entries(student_id);
create index if not exists idx_att_entries_session_student_status on public.attendance_entries(session_id, student_id, status);
create index if not exists idx_students_class_reg on public.students(class_id, register_number);
create index if not exists idx_semesters_class_active on public.semesters(class_id, is_active);

-- 6. REMINDERS TABLE
create table if not exists public.reminders (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    title text not null,
    description text default '',
    due_date date not null,
    due_time text default '09:00 AM',
    category text not null check (
        category in ('Assignments', 'Examinations', 'Submissions', 'College Events')
    ),
    priority text not null default 'normal' check (
        priority in ('normal', 'high')
    ),
    completed boolean not null default false,
    assigned_to_rep_id text default 'both',
    google_calendar_event_id text,
    google_calendar_synced_at timestamp with time zone,
    created_by_rep_id uuid references public.representatives(id) on delete set null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_reminders_class_id on public.reminders(class_id);
create index if not exists idx_reminders_due_date on public.reminders(due_date);
create index if not exists idx_reminders_completed_due on public.reminders(class_id, completed, due_date);
create index if not exists idx_reminders_category on public.reminders(category);
create index if not exists idx_reminders_gcal_id on public.reminders(google_calendar_event_id);

-- 7. ACADEMIC CALENDAR TABLES
create table if not exists public.academic_years (
    id uuid primary key default uuid_generate_v4(),
    code text not null unique,
    name text not null,
    start_date date not null,
    end_date date not null,
    is_current boolean not null default false,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint check_ay_dates check (end_date > start_date)
);

create table if not exists public.academic_calendars (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    academic_year_id uuid not null references public.academic_years(id) on delete cascade,
    version integer not null default 1,
    file_name text not null,
    file_type text not null check (file_type in ('pdf', 'excel', 'image')),
    file_size integer not null default 0,
    file_url text default '',
    storage_path text default '',
    status text not null check (status in ('draft', 'verified', 'active', 'archived')),
    uploaded_by_rep_id uuid references public.representatives(id) on delete set null,
    uploaded_by_rep_name text not null,
    verified_at timestamp with time zone,
    activated_at timestamp with time zone,
    total_days integer not null default 0,
    working_days integer not null default 0,
    holidays integer not null default 0,
    uncertain_count integer not null default 0,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_version_per_academic_year unique (class_id, academic_year_id, version)
);

create table if not exists public.calendar_date_entries (
    id uuid primary key default uuid_generate_v4(),
    calendar_id uuid not null references public.academic_calendars(id) on delete cascade,
    date date not null,
    weekday text not null,
    day_order text default '',
    is_holiday boolean not null default false,
    is_special_working_day boolean not null default false,
    holiday_name text default '',
    remarks text default '',
    is_uncertain boolean not null default false,
    uncertain_reason text default '',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_date_per_calendar unique (calendar_id, date)
);

create table if not exists public.calendar_overrides (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    date date not null,
    override_type text not null check (
        override_type in ('holiday', 'rescheduled_working_day', 'day_order_change', 'special_event')
    ),
    day_order text default '',
    is_holiday boolean not null default false,
    reason text not null,
    approved_by_rep_id uuid references public.representatives(id) on delete set null,
    approved_by_rep_name text not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_override_per_date_class unique (class_id, date)
);

create index if not exists idx_ay_code on public.academic_years(code);
create index if not exists idx_cal_class_year on public.academic_calendars(class_id, academic_year_id);
create index if not exists idx_cal_status on public.academic_calendars(class_id, status);
create index if not exists idx_cal_entries_date on public.calendar_date_entries(calendar_id, date);
create index if not exists idx_cal_overrides_date on public.calendar_overrides(class_id, date);

-- 8. HELPER FUNCTIONS, AUTH TRIGGERS & DATA TRIGGERS
create or replace function public.current_representative_id()
returns uuid
language sql
security definer
stable
as $$
  select id from public.representatives
  where auth_user_id = auth.uid()
     or lower(email) = lower(auth.jwt()->>'email')
  limit 1;
$$;

create or replace function public.current_assigned_class_id()
returns uuid
language sql
security definer
stable
as $$
  select cr.class_id
  from public.class_representatives cr
  inner join public.representatives r on r.id = cr.representative_id
  where r.auth_user_id = auth.uid()
     or lower(r.email) = lower(auth.jwt()->>'email')
  limit 1;
$$;

create or replace function public.get_representative_email_by_username(p_username text)
returns text
language sql
security definer
stable
as $$
  select email from public.representatives
  where lower(username) = lower(trim(p_username))
  limit 1;
$$;

grant execute on function public.get_representative_email_by_username(text) to anon, authenticated, service_role;

create or replace function public.get_representative_recovery_info(p_username text)
returns jsonb
language plpgsql
security definer
stable
as $$
declare
  v_email text;
  v_masked text;
  v_parts text[];
  v_name text;
  v_domain text;
begin
  select email into v_email from public.representatives
  where lower(username) = lower(trim(p_username))
     or lower(email) = lower(trim(p_username))
  limit 1;

  if v_email is null then
    return jsonb_build_object('found', false);
  end if;

  v_parts := string_to_array(v_email, '@');
  v_name := v_parts[1];
  v_domain := v_parts[2];
  if length(v_name) > 2 then
    v_masked := substr(v_name, 1, 2) || '***@' || v_domain;
  else
    v_masked := substr(v_name, 1, 1) || '***@' || v_domain;
  end if;

  return jsonb_build_object(
    'found', true,
    'email', v_email,
    'maskedEmail', v_masked
  );
end;
$$;

grant execute on function public.get_representative_recovery_info(text) to anon, authenticated, service_role;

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

create or replace function public.handle_representative_login()
returns trigger
language plpgsql
security definer
as $$
begin
  update public.representatives
  set auth_user_id = new.id,
      avatar_url = coalesce(new.raw_user_meta_data->>'avatar_url', avatar_url),
      full_name = coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), full_name)
  where lower(email) = lower(new.email);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_representative_login();

create or replace function public.update_class_student_count()
returns trigger
language plpgsql
security definer
as $$
begin
  if (TG_OP = 'INSERT') then
    update public.classes
    set total_students = (select count(*) from public.students where class_id = NEW.class_id)
    where id = NEW.class_id;
    return NEW;
  elsif (TG_OP = 'DELETE') then
    update public.classes
    set total_students = (select count(*) from public.students where class_id = OLD.class_id)
    where id = OLD.class_id;
    return OLD;
  end if;
  return null;
end;
$$;

drop trigger if exists on_student_change_count on public.students;
create trigger on_student_change_count
  after insert or delete on public.students
  for each row execute function public.update_class_student_count();

create or replace function public.enforce_single_active_calendar()
returns trigger
language plpgsql
security definer
as $$
begin
  if (NEW.status = 'active') then
    update public.academic_calendars
    set status = 'archived'
    where class_id = NEW.class_id
      and academic_year_id = NEW.academic_year_id
      and id != NEW.id
      and status = 'active';
  end if;
  return NEW;
end;
$$;

drop trigger if exists on_calendar_status_change on public.academic_calendars;
create trigger on_calendar_status_change
  before insert or update on public.academic_calendars
  for each row execute function public.enforce_single_active_calendar();

-- 9. ROW LEVEL SECURITY (RLS) ON ALL TABLES
alter table public.classes enable row level security;
alter table public.representatives enable row level security;
alter table public.class_representatives enable row level security;
alter table public.students enable row level security;
alter table public.class_custom_columns enable row level security;
alter table public.semesters enable row level security;
alter table public.day_orders enable row level security;
alter table public.subjects enable row level security;
alter table public.timetable_periods enable row level security;
alter table public.daily_day_order_logs enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_entries enable row level security;
alter table public.reminders enable row level security;
alter table public.academic_years enable row level security;
alter table public.academic_calendars enable row level security;
alter table public.calendar_date_entries enable row level security;
alter table public.calendar_overrides enable row level security;

-- Classes
drop policy if exists "Representatives can view their assigned class" on public.classes;
create policy "Representatives can view their assigned class"
on public.classes for select using (id = public.current_assigned_class_id());

drop policy if exists "Representatives can update their assigned class" on public.classes;
create policy "Representatives can update their assigned class"
on public.classes for update using (id = public.current_assigned_class_id());

-- Representatives
drop policy if exists "Representatives can view reps in their assigned class" on public.representatives;
create policy "Representatives can view reps in their assigned class"
on public.representatives for select using (
    id in (
        select cr.representative_id from public.class_representatives cr
        where cr.class_id = public.current_assigned_class_id()
    )
    or lower(email) = lower(auth.jwt()->>'email')
);

drop policy if exists "Representatives can update their own profile" on public.representatives;
create policy "Representatives can update their own profile"
on public.representatives for update using (id = public.current_representative_id());

-- Class Representatives
drop policy if exists "Representatives can view class representatives in their class" on public.class_representatives;
create policy "Representatives can view class representatives in their class"
on public.class_representatives for select using (class_id = public.current_assigned_class_id());

-- Students & Custom Columns
drop policy if exists "Representatives can view students in assigned class" on public.students;
create policy "Representatives can view students in assigned class"
on public.students for select using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can insert students in assigned class" on public.students;
create policy "Representatives can insert students in assigned class"
on public.students for insert with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can update students in assigned class" on public.students;
create policy "Representatives can update students in assigned class"
on public.students for update using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can delete students in assigned class" on public.students;
create policy "Representatives can delete students in assigned class"
on public.students for delete using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can view custom columns in assigned class" on public.class_custom_columns;
create policy "Representatives can view custom columns in assigned class"
on public.class_custom_columns for select using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can manage custom columns in assigned class" on public.class_custom_columns;
create policy "Representatives can manage custom columns in assigned class"
on public.class_custom_columns for all
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

-- Timetable
drop policy if exists "Representatives can view semesters in assigned class" on public.semesters;
create policy "Representatives can view semesters in assigned class"
on public.semesters for select using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can insert semesters in assigned class" on public.semesters;
create policy "Representatives can insert semesters in assigned class"
on public.semesters for insert with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can update semesters in assigned class" on public.semesters;
create policy "Representatives can update semesters in assigned class"
on public.semesters for update using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can delete semesters in assigned class" on public.semesters;
create policy "Representatives can delete semesters in assigned class"
on public.semesters for delete using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can view day orders for class semesters" on public.day_orders;
create policy "Representatives can view day orders for class semesters"
on public.day_orders for select
using (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can manage day orders for class semesters" on public.day_orders;
create policy "Representatives can manage day orders for class semesters"
on public.day_orders for all
using (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()))
with check (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can view subjects for class semesters" on public.subjects;
create policy "Representatives can view subjects for class semesters"
on public.subjects for select
using (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can manage subjects for class semesters" on public.subjects;
create policy "Representatives can manage subjects for class semesters"
on public.subjects for all
using (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()))
with check (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can view timetable periods for class semesters" on public.timetable_periods;
create policy "Representatives can view timetable periods for class semesters"
on public.timetable_periods for select
using (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can manage timetable periods for class semesters" on public.timetable_periods;
create policy "Representatives can manage timetable periods for class semesters"
on public.timetable_periods for all
using (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()))
with check (semester_id in (select id from public.semesters where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can view and log daily day orders" on public.daily_day_order_logs;
create policy "Representatives can view and log daily day orders"
on public.daily_day_order_logs for all
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

-- Attendance
drop policy if exists "Representatives can view attendance sessions in assigned class" on public.attendance_sessions;
create policy "Representatives can view attendance sessions in assigned class"
on public.attendance_sessions for select using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can insert attendance sessions in assigned class" on public.attendance_sessions;
create policy "Representatives can insert attendance sessions in assigned class"
on public.attendance_sessions for insert with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can update attendance sessions in assigned class" on public.attendance_sessions;
create policy "Representatives can update attendance sessions in assigned class"
on public.attendance_sessions for update using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can delete attendance sessions in assigned class" on public.attendance_sessions;
create policy "Representatives can delete attendance sessions in assigned class"
on public.attendance_sessions for delete using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can view attendance entries for assigned class" on public.attendance_entries;
create policy "Representatives can view attendance entries for assigned class"
on public.attendance_entries for select
using (session_id in (select id from public.attendance_sessions where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can manage attendance entries for assigned class" on public.attendance_entries;
create policy "Representatives can manage attendance entries for assigned class"
on public.attendance_entries for all
using (session_id in (select id from public.attendance_sessions where class_id = public.current_assigned_class_id()))
with check (session_id in (select id from public.attendance_sessions where class_id = public.current_assigned_class_id()));

-- Reminders
drop policy if exists "Representatives can view reminders in assigned class" on public.reminders;
create policy "Representatives can view reminders in assigned class"
on public.reminders for select using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can insert reminders in assigned class" on public.reminders;
create policy "Representatives can insert reminders in assigned class"
on public.reminders for insert with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can update reminders in assigned class" on public.reminders;
create policy "Representatives can update reminders in assigned class"
on public.reminders for update using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can delete reminders in assigned class" on public.reminders;
create policy "Representatives can delete reminders in assigned class"
on public.reminders for delete using (class_id = public.current_assigned_class_id());

-- Academic Calendar
drop policy if exists "Academic years are readable by representatives" on public.academic_years;
create policy "Academic years are readable by representatives"
on public.academic_years for select to authenticated
using (public.current_representative_id() is not null);

drop policy if exists "Representatives can insert academic years" on public.academic_years;
create policy "Representatives can insert academic years"
on public.academic_years for insert to authenticated
with check (public.current_representative_id() is not null);

drop policy if exists "Representatives can view calendars for assigned class" on public.academic_calendars;
create policy "Representatives can view calendars for assigned class"
on public.academic_calendars for select using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can manage calendars for assigned class" on public.academic_calendars;
create policy "Representatives can manage calendars for assigned class"
on public.academic_calendars for all
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can view date entries for assigned class calendars" on public.calendar_date_entries;
create policy "Representatives can view date entries for assigned class calendars"
on public.calendar_date_entries for select
using (calendar_id in (select id from public.academic_calendars where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can manage date entries for assigned class calendars" on public.calendar_date_entries;
create policy "Representatives can manage date entries for assigned class calendars"
on public.calendar_date_entries for all
using (calendar_id in (select id from public.academic_calendars where class_id = public.current_assigned_class_id()))
with check (calendar_id in (select id from public.academic_calendars where class_id = public.current_assigned_class_id()));

drop policy if exists "Representatives can view overrides for assigned class" on public.calendar_overrides;
create policy "Representatives can view overrides for assigned class"
on public.calendar_overrides for select using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can manage overrides for assigned class" on public.calendar_overrides;
create policy "Representatives can manage overrides for assigned class"
on public.calendar_overrides for all
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

-- 10. 7-DAY ATTENDANCE RETENTION CLEANUP (Asia/Kolkata IST)
create or replace function public.cleanup_expired_attendance_records()
returns integer
language plpgsql
security definer
as $$
declare
    deleted_count integer := 0;
    cutoff_date date;
begin
    cutoff_date := ((timezone('Asia/Kolkata', now()))::date - interval '7 days')::date;

    with deleted_rows as (
        delete from public.attendance_sessions
        where date < cutoff_date
        returning id
    )
    select count(*) into deleted_count from deleted_rows;

    return deleted_count;
end;
$$;

grant execute on function public.cleanup_expired_attendance_records() to postgres, service_role;

create or replace function public.get_attendance_retention_cutoff_ist()
returns date
language sql
stable
security definer
as $$
    select ((timezone('Asia/Kolkata', now()))::date - interval '7 days')::date;
$$;

do $$
begin
  execute 'create extension if not exists pg_cron';
  if to_regclass('cron.job') is not null then
    execute $q$
      do $inner$
      begin
        if exists (select 1 from cron.job where jobname = 'daily_attendance_7day_retention_cleanup') then
          perform cron.unschedule('daily_attendance_7day_retention_cleanup');
        end if;
        perform cron.schedule(
          'daily_attendance_7day_retention_cleanup',
          '35 18 * * *',
          'select public.cleanup_expired_attendance_records()'
        );
      end
      $inner$;
    $q$;
  end if;
exception
  when others then
    raise notice 'pg_cron extension is not enabled yet; enable pg_cron in Database -> Extensions if scheduled cleanup is required.';
end $$;

-- 11. STORAGE BUCKET ('class-files') & CLASS-SCOPED POLICIES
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
on storage.objects for select to authenticated
using (
    bucket_id = 'class-files'
    and split_part(name, '/', 1) = 'classes'
    and split_part(name, '/', 2) = public.current_assigned_class_id()::text
);

drop policy if exists "Authenticated representatives can upload class files" on storage.objects;
create policy "Authenticated representatives can upload class files"
on storage.objects for insert to authenticated
with check (
    bucket_id = 'class-files'
    and split_part(name, '/', 1) = 'classes'
    and split_part(name, '/', 2) = public.current_assigned_class_id()::text
);

drop policy if exists "Authenticated representatives can update class files" on storage.objects;
create policy "Authenticated representatives can update class files"
on storage.objects for update to authenticated
using (
    bucket_id = 'class-files'
    and split_part(name, '/', 1) = 'classes'
    and split_part(name, '/', 2) = public.current_assigned_class_id()::text
);

drop policy if exists "Authenticated representatives can delete class files" on storage.objects;
create policy "Authenticated representatives can delete class files"
on storage.objects for delete to authenticated
using (
    bucket_id = 'class-files'
    and split_part(name, '/', 1) = 'classes'
    and split_part(name, '/', 2) = public.current_assigned_class_id()::text
);

-- 12. ENABLE SUPABASE REALTIME PUBLICATION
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

-- 13. INITIAL CLASS & STRUCTURAL DEFAULTS (NO DEMO REPRESENTATIVES OR STUDENTS)
insert into public.classes (id, class_code, department, semester, section, academic_year, class_join_code, total_students)
values (
    'a0000000-0000-0000-0000-000000000001',
    'CSE-3A',
    'Computer Science & Engineering',
    'Semester 5',
    'Section A',
    '2026-2027',
    'REPZ-CSE3A-26',
    0
) on conflict (class_code) do nothing;

insert into public.class_custom_columns (class_id, name, key, data_type)
values
  ('a0000000-0000-0000-0000-000000000001', 'Lab Batch', 'lab_batch', 'text'),
  ('a0000000-0000-0000-0000-000000000001', 'Elective Track', 'elective_track', 'text'),
  ('a0000000-0000-0000-0000-000000000001', 'Hostel / Day Scholar', 'residence', 'text')
on conflict do nothing;

insert into public.academic_years (id, code, name, start_date, end_date, is_current)
values
  ('c0000000-0000-0000-0000-000000000001', '2026-2027', 'Academic Year 2026–2027', '2026-06-15', '2027-05-31', true),
  ('c0000000-0000-0000-0000-000000000002', '2027-2028', 'Academic Year 2027–2028', '2027-06-15', '2028-05-31', false)
on conflict (code) do nothing;

-- 14. ADMIN MODULE (TABLE, AUTH HELPERS & RLS POLICIES)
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

alter table public.admins enable row level security;

drop policy if exists "Admins can view their own profile" on public.admins;
create policy "Admins can view their own profile"
on public.admins for select
using (auth_user_id = auth.uid() or lower(email) = lower(auth.jwt()->>'email'));

drop policy if exists "Admins can update their own profile" on public.admins;
create policy "Admins can update their own profile"
on public.admins for update
using (auth_user_id = auth.uid() or lower(email) = lower(auth.jwt()->>'email'));

drop policy if exists "Admins can view all classes" on public.classes;
create policy "Admins can view all classes"
on public.classes for select
using (public.is_current_user_admin());

drop policy if exists "Admins can view students for absentees" on public.students;
create policy "Admins can view students for absentees"
on public.students for select
using (public.is_current_user_admin());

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

drop policy if exists "Admins can view all attendance sessions" on public.attendance_sessions;
create policy "Admins can view all attendance sessions"
on public.attendance_sessions for select
using (public.is_current_user_admin());

drop policy if exists "Admins can view all attendance entries" on public.attendance_entries;
create policy "Admins can view all attendance entries"
on public.attendance_entries for select
using (public.is_current_user_admin());
