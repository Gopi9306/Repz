-- ==============================================================================
-- Repz — Customizable Student Tracker Schema (Activities, Columns & Entries)
-- Migration: 20261230000000_student_tracker_schema.sql
--
-- Design guarantees:
-- 1. Reads from existing public.students without duplicating or mutating student rows.
-- 2. Completely isolated from attendance_sessions and attendance_entries.
-- 3. Deleting a column cascades ONLY to its own tracker_entries.
-- 4. Deleting an activity cascades ONLY to its tracker_columns and tracker_entries.
-- 5. Strict class-level RLS using public.current_assigned_class_id().
-- ==============================================================================

-- 1. TRACKER ACTIVITIES TABLE
create table if not exists public.tracker_activities (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    name text not null,
    description text default '' not null,
    created_by_rep_id uuid references public.representatives(id) on delete set null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create unique index if not exists idx_tracker_activities_unique_name
    on public.tracker_activities (class_id, lower(trim(name)));

create index if not exists idx_tracker_activities_class_created
    on public.tracker_activities (class_id, created_at desc);

-- 2. TRACKER COLUMNS TABLE
create table if not exists public.tracker_columns (
    id uuid primary key default uuid_generate_v4(),
    activity_id uuid not null references public.tracker_activities(id) on delete cascade,
    class_id uuid not null references public.classes(id) on delete cascade,
    name text not null,
    column_type text not null check (
        column_type in (
            'status_buttons',
            'amount',
            'number',
            'text',
            'date',
            'dropdown',
            'checkbox'
        )
    ),
    options jsonb default '[]'::jsonb not null,
    config jsonb default '{}'::jsonb not null,
    is_mandatory boolean default false not null,
    sort_order integer default 0 not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create unique index if not exists idx_tracker_columns_unique_name
    on public.tracker_columns (activity_id, lower(trim(name)));

create index if not exists idx_tracker_columns_activity_order
    on public.tracker_columns (activity_id, sort_order asc, created_at asc);

create index if not exists idx_tracker_columns_class_id
    on public.tracker_columns (class_id);

-- 3. TRACKER ENTRIES TABLE
create table if not exists public.tracker_entries (
    id uuid primary key default uuid_generate_v4(),
    activity_id uuid not null references public.tracker_activities(id) on delete cascade,
    column_id uuid not null references public.tracker_columns(id) on delete cascade,
    student_id uuid not null references public.students(id) on delete cascade,
    class_id uuid not null references public.classes(id) on delete cascade,
    value text default '' not null,
    updated_by_rep_id uuid references public.representatives(id) on delete set null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_tracker_entry_per_column_student unique (column_id, student_id)
);

create index if not exists idx_tracker_entries_activity_student
    on public.tracker_entries (activity_id, student_id);

create index if not exists idx_tracker_entries_column
    on public.tracker_entries (column_id);

create index if not exists idx_tracker_entries_class
    on public.tracker_entries (class_id);

-- 4. UPDATED_AT TRIGGERS
create or replace function public.set_tracker_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc'::text, now());
  return new;
end;
$$;

drop trigger if exists trg_tracker_activities_updated_at on public.tracker_activities;
create trigger trg_tracker_activities_updated_at
  before update on public.tracker_activities
  for each row execute function public.set_tracker_updated_at();

drop trigger if exists trg_tracker_columns_updated_at on public.tracker_columns;
create trigger trg_tracker_columns_updated_at
  before update on public.tracker_columns
  for each row execute function public.set_tracker_updated_at();

drop trigger if exists trg_tracker_entries_updated_at on public.tracker_entries;
create trigger trg_tracker_entries_updated_at
  before update on public.tracker_entries
  for each row execute function public.set_tracker_updated_at();

-- 5. CROSS-CLASS INTEGRITY GUARD TRIGGER FOR ENTRIES & COLUMNS
create or replace function public.validate_tracker_column_class()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_activity_class_id uuid;
begin
  select class_id into v_activity_class_id
  from public.tracker_activities
  where id = new.activity_id;

  if v_activity_class_id is null then
    raise exception 'Referenced tracker activity does not exist.';
  end if;

  if v_activity_class_id <> new.class_id then
    raise exception 'Tracker column class_id mismatch with parent activity.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_tracker_column_class on public.tracker_columns;
create trigger trg_validate_tracker_column_class
  before insert or update on public.tracker_columns
  for each row execute function public.validate_tracker_column_class();

create or replace function public.validate_tracker_entry_refs()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_col_activity_id uuid;
  v_col_class_id uuid;
  v_student_class_id uuid;
begin
  select activity_id, class_id into v_col_activity_id, v_col_class_id
  from public.tracker_columns
  where id = new.column_id;

  if v_col_activity_id is null then
    raise exception 'Referenced tracker column does not exist.';
  end if;

  if v_col_activity_id <> new.activity_id or v_col_class_id <> new.class_id then
    raise exception 'Tracker entry activity/class mismatch with column.';
  end if;

  select class_id into v_student_class_id
  from public.students
  where id = new.student_id;

  if v_student_class_id is null or v_student_class_id <> new.class_id then
    raise exception 'Tracker entry student does not belong to the target class.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_tracker_entry_refs on public.tracker_entries;
create trigger trg_validate_tracker_entry_refs
  before insert or update on public.tracker_entries
  for each row execute function public.validate_tracker_entry_refs();

-- 6. ROW LEVEL SECURITY (RLS)
alter table public.tracker_activities enable row level security;
alter table public.tracker_columns enable row level security;
alter table public.tracker_entries enable row level security;

-- tracker_activities policies
drop policy if exists "Representatives can view tracker activities in assigned class" on public.tracker_activities;
create policy "Representatives can view tracker activities in assigned class"
on public.tracker_activities for select
using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can insert tracker activities in assigned class" on public.tracker_activities;
create policy "Representatives can insert tracker activities in assigned class"
on public.tracker_activities for insert
with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can update tracker activities in assigned class" on public.tracker_activities;
create policy "Representatives can update tracker activities in assigned class"
on public.tracker_activities for update
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can delete tracker activities in assigned class" on public.tracker_activities;
create policy "Representatives can delete tracker activities in assigned class"
on public.tracker_activities for delete
using (class_id = public.current_assigned_class_id());

-- tracker_columns policies
drop policy if exists "Representatives can view tracker columns in assigned class" on public.tracker_columns;
create policy "Representatives can view tracker columns in assigned class"
on public.tracker_columns for select
using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can insert tracker columns in assigned class" on public.tracker_columns;
create policy "Representatives can insert tracker columns in assigned class"
on public.tracker_columns for insert
with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can update tracker columns in assigned class" on public.tracker_columns;
create policy "Representatives can update tracker columns in assigned class"
on public.tracker_columns for update
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can delete tracker columns in assigned class" on public.tracker_columns;
create policy "Representatives can delete tracker columns in assigned class"
on public.tracker_columns for delete
using (class_id = public.current_assigned_class_id());

-- tracker_entries policies
drop policy if exists "Representatives can view tracker entries in assigned class" on public.tracker_entries;
create policy "Representatives can view tracker entries in assigned class"
on public.tracker_entries for select
using (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can insert tracker entries in assigned class" on public.tracker_entries;
create policy "Representatives can insert tracker entries in assigned class"
on public.tracker_entries for insert
with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can update tracker entries in assigned class" on public.tracker_entries;
create policy "Representatives can update tracker entries in assigned class"
on public.tracker_entries for update
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

drop policy if exists "Representatives can delete tracker entries in assigned class" on public.tracker_entries;
create policy "Representatives can delete tracker entries in assigned class"
on public.tracker_entries for delete
using (class_id = public.current_assigned_class_id());

-- 7. ENABLE SUPABASE REALTIME PUBLICATION
do $$
declare
  t text;
  tracker_tables text[] := array[
    'tracker_activities',
    'tracker_columns',
    'tracker_entries'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array tracker_tables loop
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
