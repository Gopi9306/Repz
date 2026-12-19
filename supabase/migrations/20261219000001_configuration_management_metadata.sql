-- Additive idempotent metadata columns for manual configuration lifecycle management
-- (Semester Timetable source file metadata & Academic Calendar storage_path)
-- Note: No pg_cron jobs, scheduled deletion, or automatic expiry are created.

alter table public.semesters
    add column if not exists source_file_name text default '',
    add column if not exists source_file_type text default '',
    add column if not exists source_file_size integer default 0,
    add column if not exists source_file_url text default '',
    add column if not exists source_storage_path text default '',
    add column if not exists uploaded_at timestamp with time zone;

alter table public.academic_calendars
    add column if not exists storage_path text default '';
