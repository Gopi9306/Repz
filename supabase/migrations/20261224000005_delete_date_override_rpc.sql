-- ==============================================================================
-- Repz — Atomic Date Override Deletion with Associated Attendance Cleanup
-- Deletes ONLY the selected date override and attendance records for that exact
-- overridden date inside a single PostgreSQL transaction, restoring the original
-- day order calculated from the active uploaded college calendar.
-- ==============================================================================

create or replace function public.delete_calendar_override_with_attendance(
  p_class_id uuid,
  p_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_override_exists boolean := false;
  v_deleted_sessions integer := 0;
  v_deleted_overrides integer := 0;
begin
  if p_class_id is null or p_date is null then
    raise exception 'Class ID and override date are required.';
  end if;

  if not (
    public.is_current_user_admin()
    or p_class_id = public.current_assigned_class_id()
  ) then
    raise exception 'Unauthorized: You do not have permission to delete this date override.';
  end if;

  -- Strictly verify the override exists before deleting any attendance records
  select exists (
    select 1
    from public.calendar_overrides co
    where co.class_id = p_class_id
      and co.date = p_date
  ) into v_override_exists;

  if not v_override_exists then
    return jsonb_build_object(
      'deletedOverrideCount', 0,
      'deletedSessionsCount', 0,
      'deletedDate', p_date
    );
  end if;

  -- 1. Delete attendance sessions for ONLY this exact overridden date
  --    (public.attendance_entries cascades automatically via session_id FK)
  with deleted_sess as (
    delete from public.attendance_sessions
    where class_id = p_class_id
      and date = p_date
    returning id
  )
  select count(*) into v_deleted_sessions from deleted_sess;

  -- 2. Clear any stored manual daily day-order override log for this date
  --    so the uploaded college calendar day order is restored automatically
  delete from public.daily_day_order_logs
  where class_id = p_class_id
    and date = p_date;

  -- 3. Remove the date override configuration itself
  with deleted_ovr as (
    delete from public.calendar_overrides
    where class_id = p_class_id
      and date = p_date
    returning id
  )
  select count(*) into v_deleted_overrides from deleted_ovr;

  return jsonb_build_object(
    'deletedOverrideCount', v_deleted_overrides,
    'deletedSessionsCount', v_deleted_sessions,
    'deletedDate', p_date
  );
end;
$$;

grant execute on function public.delete_calendar_override_with_attendance(uuid, date)
  to authenticated, service_role;
