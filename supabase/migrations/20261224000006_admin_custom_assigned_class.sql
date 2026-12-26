-- ==============================================================================
-- Repz — Allow Admin to Enter Custom Assigned Class Names (e.g. "I MCA")
-- 1. Grants admins full management access to public.classes.
-- 2. Adds SECURITY DEFINER RPC public.admin_get_or_create_class(p_class_code, p_department)
--    which reuses an existing class matching p_class_code (case-insensitive) or
--    creates a new class row cleanly so representatives can be assigned to any class.
-- ==============================================================================

drop policy if exists "Admins can manage all classes" on public.classes;
create policy "Admins can manage all classes"
on public.classes for all
using (public.is_current_user_admin())
with check (public.is_current_user_admin());

create or replace function public.admin_get_or_create_class(
  p_class_code text,
  p_department text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_class_code text := regexp_replace(trim(coalesce(p_class_code, '')), '\s+', ' ', 'g');
  v_department text;
  v_class_id uuid;
  v_slug text;
  v_join_code text;
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  if v_class_code = '' then
    raise exception 'Assigned class name is required.';
  end if;

  select c.id into v_class_id
  from public.classes c
  where lower(trim(c.class_code)) = lower(v_class_code)
  limit 1;

  if v_class_id is not null then
    return v_class_id;
  end if;

  v_department := coalesce(nullif(trim(coalesce(p_department, '')), ''), v_class_code);
  v_slug := upper(regexp_replace(v_class_code, '[^a-zA-Z0-9]', '', 'g'));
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
    v_class_code,
    v_department,
    'Semester 1',
    'Section A',
    '2026-2027',
    v_join_code,
    0
  )
  returning id into v_class_id;

  return v_class_id;
end;
$$;

grant execute on function public.admin_get_or_create_class(text, text)
  to authenticated, service_role;
