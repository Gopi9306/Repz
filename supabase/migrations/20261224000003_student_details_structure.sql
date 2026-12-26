-- ==============================================================================
-- Repz — Update Student Details Structure
-- Replaces Lab Batch & Elective Track custom defaults with first-class columns:
--   register_number, name, roll_number, email, phone, umis, emis, hostel_or_day_scholar
-- Preserves all existing student records, attendance records, and representative accounts.
-- ==============================================================================

-- 1. ADD DEDICATED STUDENT PROFILE COLUMNS (NON-DESTRUCTIVE)
alter table public.students
  add column if not exists umis text not null default '',
  add column if not exists emis text not null default '',
  add column if not exists hostel_or_day_scholar text not null default '';

-- 2. PRESERVE & MIGRATE ANY EXISTING VALUES FROM extra_data JSONB
update public.students
set
  umis = case
    when trim(coalesce(umis, '')) <> '' then trim(umis)
    else trim(coalesce(extra_data ->> 'umis', ''))
  end,
  emis = case
    when trim(coalesce(emis, '')) <> '' then trim(emis)
    else trim(coalesce(extra_data ->> 'emis', ''))
  end,
  hostel_or_day_scholar = case
    when trim(coalesce(hostel_or_day_scholar, '')) <> '' then trim(hostel_or_day_scholar)
    else trim(
      coalesce(
        extra_data ->> 'hostel_or_day_scholar',
        extra_data ->> 'hostel_day_scholar',
        extra_data ->> 'residence',
        ''
      )
    )
  end;

-- 3. NORMALIZE COMMON HOSTEL / DAY SCHOLAR VALUES WITHOUT LOSING CUSTOM TEXT
update public.students
set hostel_or_day_scholar = case
  when lower(trim(hostel_or_day_scholar)) in ('hostel', 'hosteler', 'hostelite') then 'Hostel'
  when lower(trim(hostel_or_day_scholar)) in ('day scholar', 'dayscholar', 'day-scholar', 'day_scholar') then 'Day Scholar'
  else trim(hostel_or_day_scholar)
end
where trim(coalesce(hostel_or_day_scholar, '')) <> '';

-- 4. INDEXES FOR UMIS, EMIS & HOSTEL/DAY SCHOLAR SEARCHING
create index if not exists idx_students_umis on public.students(lower(umis));
create index if not exists idx_students_emis on public.students(lower(emis));
create index if not exists idx_students_residence on public.students(lower(hostel_or_day_scholar));

-- 5. REMOVE LEGACY LAB BATCH & ELECTIVE TRACK CUSTOM COLUMN DEFINITIONS
delete from public.class_custom_columns
where key in ('lab_batch', 'elective_track', 'residence', 'hostel_or_day_scholar', 'umis', 'emis');
