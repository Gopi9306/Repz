-- Performance indexes for fast class-scoped queries (Attendance, Students, Timetable, Reminders)
-- Additive & idempotent. Safe for existing production databases.

create index if not exists idx_students_class_reg
    on public.students(class_id, register_number);

create index if not exists idx_semesters_class_active
    on public.semesters(class_id, is_active);

create index if not exists idx_reminders_class_completed_due
    on public.reminders(class_id, completed, due_date);

create index if not exists idx_att_entries_session_student_status
    on public.attendance_entries(session_id, student_id, status);

create index if not exists idx_cal_entries_only_date
    on public.calendar_date_entries(date);
