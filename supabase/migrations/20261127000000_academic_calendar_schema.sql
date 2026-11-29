-- ==============================================================================
-- Repz — Dynamic Academic Calendar, Day-Order Import, and Overrides Schema
-- Supports multiple academic years, versioned calendar uploads (PDF/Excel/Image OCR),
-- date-wise day-order extraction, and date-specific representative overrides.
-- ==============================================================================

-- 1. ACADEMIC YEARS TABLE
create table if not exists public.academic_years (
    id uuid primary key default uuid_generate_v4(),
    code text not null unique,                  -- e.g. '2026-2027', '2027-2028'
    name text not null,                         -- e.g. 'Academic Year 2026–2027'
    start_date date not null,
    end_date date not null,
    is_current boolean not null default false,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint check_ay_dates check (end_date > start_date)
);

-- 2. ACADEMIC CALENDARS (VERSIONED UPLOADS)
create table if not exists public.academic_calendars (
    id uuid primary key default uuid_generate_v4(),
    class_id uuid not null references public.classes(id) on delete cascade,
    academic_year_id uuid not null references public.academic_years(id) on delete cascade,
    version integer not null default 1,
    file_name text not null,
    file_type text not null check (file_type in ('pdf', 'excel', 'image')),
    file_size integer not null default 0,
    file_url text default '',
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

-- 3. CALENDAR DATE-WISE ENTRIES
create table if not exists public.calendar_date_entries (
    id uuid primary key default uuid_generate_v4(),
    calendar_id uuid not null references public.academic_calendars(id) on delete cascade,
    date date not null,
    weekday text not null,                      -- 'Monday', 'Tuesday', ...
    day_order text default '',                  -- 'A', 'B', 'C', 'D', 'E', 'F' or empty if holiday
    is_holiday boolean not null default false,
    is_special_working_day boolean not null default false,
    holiday_name text default '',
    remarks text default '',
    is_uncertain boolean not null default false,
    uncertain_reason text default '',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    constraint unique_date_per_calendar unique (calendar_id, date)
);

-- 4. CALENDAR OVERRIDES (SPECIAL CHANGES: RAIN HOLIDAYS, RESCHEDULED WORKING DAYS)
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

-- 5. INDEXES FOR HIGH-PERFORMANCE DATE RESOLUTION
create index if not exists idx_ay_code on public.academic_years(code);
create index if not exists idx_cal_class_year on public.academic_calendars(class_id, academic_year_id);
create index if not exists idx_cal_status on public.academic_calendars(class_id, status);
create index if not exists idx_cal_entries_date on public.calendar_date_entries(calendar_id, date);
create index if not exists idx_cal_overrides_date on public.calendar_overrides(class_id, date);

-- 6. ROW LEVEL SECURITY (RLS)
alter table public.academic_years enable row level security;
alter table public.academic_calendars enable row level security;
alter table public.calendar_date_entries enable row level security;
alter table public.calendar_overrides enable row level security;

-- Policies for ACADEMIC_YEARS (Readable by all authenticated reps, manageable by class reps)
create policy "Academic years are readable by representatives"
on public.academic_years for select
using (true);

create policy "Representatives can insert academic years"
on public.academic_years for insert
with check (true);

-- Policies for ACADEMIC_CALENDARS
create policy "Representatives can view calendars for assigned class"
on public.academic_calendars for select
using (class_id = public.current_assigned_class_id());

create policy "Representatives can manage calendars for assigned class"
on public.academic_calendars for all
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

-- Policies for CALENDAR_DATE_ENTRIES
create policy "Representatives can view date entries for assigned class calendars"
on public.calendar_date_entries for select
using (
    calendar_id in (
        select id from public.academic_calendars
        where class_id = public.current_assigned_class_id()
    )
);

create policy "Representatives can manage date entries for assigned class calendars"
on public.calendar_date_entries for all
using (
    calendar_id in (
        select id from public.academic_calendars
        where class_id = public.current_assigned_class_id()
    )
)
with check (
    calendar_id in (
        select id from public.academic_calendars
        where class_id = public.current_assigned_class_id()
    )
);

-- Policies for CALENDAR_OVERRIDES
create policy "Representatives can view overrides for assigned class"
on public.calendar_overrides for select
using (class_id = public.current_assigned_class_id());

create policy "Representatives can manage overrides for assigned class"
on public.calendar_overrides for all
using (class_id = public.current_assigned_class_id())
with check (class_id = public.current_assigned_class_id());

-- 7. FUNCTION: ENFORCE SINGLE ACTIVE CALENDAR PER ACADEMIC YEAR PER CLASS
create or replace function public.enforce_single_active_calendar()
returns trigger
language plpgsql
security definer
as $$
begin
  if (NEW.status = 'active') then
    -- Archive any other previously active calendars for this academic year & class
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

-- 8. SEED INITIAL ACADEMIC YEARS
insert into public.academic_years (id, code, name, start_date, end_date, is_current)
values
  ('c0000000-0000-0000-0000-000000000001', '2026-2027', 'Academic Year 2026–2027', '2026-06-15', '2027-05-31', true),
  ('c0000000-0000-0000-0000-000000000002', '2027-2028', 'Academic Year 2027–2028', '2027-06-15', '2028-05-31', false)
on conflict (code) do nothing;
