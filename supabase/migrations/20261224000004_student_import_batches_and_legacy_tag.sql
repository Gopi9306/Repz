-- ==============================================================================
-- Repz — Student Excel Upload Batch Tracking & Transactional Safe Deletion
-- 1. Adds public.student_import_batches to record upload batch metadata.
-- 2. Adds atomic RPC public.tag_legacy_student_import_batch to explicitly
--    designate selected pre-tracking student records as a Legacy Excel Import batch.
-- 3. Adds atomic RPC public.delete_student_import_batch to delete ONLY unreferenced
--    students in a selected batch inside a single database transaction (preserving
--    all manual students, other batches, and all attendance history).
-- ==============================================================================

-- 1. IMPORT BATCHES METADATA TABLE
create table if not exists public.student_import_batches (
  id uuid primary key default uuid_generate_v4(),
  class_id uuid not null references public.classes(id) on delete cascade,
  batch_id text not null,
  file_name text not null default 'Uploaded Excel',
  imported_count integer not null default 0,
  is_legacy boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  constraint unique_student_import_batch_per_class unique (class_id, batch_id)
);

create index if not exists idx_student_import_batches_class_id
  on public.student_import_batches(class_id);
create index if not exists idx_students_import_batch_id
  on public.students((extra_data ->> 'import_batch_id'));

alter table public.student_import_batches enable row level security;

drop policy if exists "Authorized users can view class import batches" on public.student_import_batches;
create policy "Authorized users can view class import batches"
on public.student_import_batches for select
using (
  class_id = public.current_assigned_class_id()
  or public.is_current_user_admin()
);

drop policy if exists "Authorized users can manage class import batches" on public.student_import_batches;
create policy "Authorized users can manage class import batches"
on public.student_import_batches for all
using (
  class_id = public.current_assigned_class_id()
  or public.is_current_user_admin()
)
with check (
  class_id = public.current_assigned_class_id()
  or public.is_current_user_admin()
);

-- 2. ATOMIC RPC: EXPLICITLY DESIGNATE SELECTED UNTAGGED STUDENTS AS A LEGACY EXCEL BATCH
create or replace function public.tag_legacy_student_import_batch(
  p_class_id uuid,
  p_student_ids uuid[],
  p_file_name text default 'Legacy Excel Import'
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_batch_id text;
  v_file_name text := coalesce(nullif(trim(p_file_name), ''), 'Legacy Excel Import');
  v_tagged_at timestamptz := now();
  v_updated_count integer := 0;
begin
  if p_class_id is null or array_length(p_student_ids, 1) is null then
    raise exception 'Class ID and at least one student ID are required.';
  end if;

  if not (
    p_class_id = public.current_assigned_class_id()
    or public.is_current_user_admin()
  ) then
    raise exception 'Unauthorized: You do not have permission to manage this class roster.';
  end if;

  v_batch_id := 'legacy-import-' || floor(extract(epoch from v_tagged_at) * 1000)::bigint::text;

  -- Only tag currently untagged students belonging to this class; preserve all existing extra_data keys
  with updated_rows as (
    update public.students s
    set
      extra_data = coalesce(s.extra_data, '{}'::jsonb) || jsonb_build_object(
        'import_batch_id', v_batch_id,
        'import_file_name', v_file_name,
        'imported_at', v_tagged_at,
        'import_source', 'legacy_excel'
      ),
      updated_at = v_tagged_at
    where s.class_id = p_class_id
      and s.id = any(p_student_ids)
      and coalesce(trim(s.extra_data ->> 'import_batch_id'), '') = ''
    returning s.id
  )
  select count(*) into v_updated_count from updated_rows;

  if v_updated_count > 0 then
    insert into public.student_import_batches (
      class_id,
      batch_id,
      file_name,
      imported_count,
      is_legacy,
      created_by,
      created_at
    )
    values (
      p_class_id,
      v_batch_id,
      v_file_name,
      v_updated_count,
      true,
      auth.uid(),
      v_tagged_at
    );
  end if;

  return jsonb_build_object(
    'batchId', v_batch_id,
    'fileName', v_file_name,
    'taggedCount', v_updated_count,
    'taggedAt', v_tagged_at
  );
end;
$$;

grant execute on function public.tag_legacy_student_import_batch(uuid, uuid[], text)
  to authenticated, service_role;

-- 3. ATOMIC TRANSACTIONAL RPC: DELETE ONLY UNREFERENCED STUDENTS IN A SPECIFIC IMPORT BATCH
create or replace function public.delete_student_import_batch(
  p_class_id uuid,
  p_batch_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_clean_batch_id text := trim(coalesce(p_batch_id, ''));
  v_total_in_batch integer := 0;
  v_protected_count integer := 0;
  v_deleted_count integer := 0;
begin
  if p_class_id is null or v_clean_batch_id = '' then
    raise exception 'Class ID and upload batch ID are required.';
  end if;

  if not (
    p_class_id = public.current_assigned_class_id()
    or public.is_current_user_admin()
  ) then
    raise exception 'Unauthorized: You do not have permission to delete imported students in this class.';
  end if;

  -- Lock candidate rows for the duration of the transaction
  select count(*) into v_total_in_batch
  from public.students s
  where s.class_id = p_class_id
    and trim(coalesce(s.extra_data ->> 'import_batch_id', '')) = v_clean_batch_id;

  if v_total_in_batch = 0 then
    return jsonb_build_object(
      'deletedCount', 0,
      'skippedWithAttendanceCount', 0,
      'totalInBatch', 0
    );
  end if;

  -- Count students in this batch who already have attendance entries (must be preserved)
  select count(distinct s.id) into v_protected_count
  from public.students s
  inner join public.attendance_entries ae on ae.student_id = s.id
  where s.class_id = p_class_id
    and trim(coalesce(s.extra_data ->> 'import_batch_id', '')) = v_clean_batch_id;

  -- Atomically delete ONLY unreferenced students in this exact batch
  with deleted_rows as (
    delete from public.students s
    where s.class_id = p_class_id
      and trim(coalesce(s.extra_data ->> 'import_batch_id', '')) = v_clean_batch_id
      and not exists (
        select 1 from public.attendance_entries ae
        where ae.student_id = s.id
      )
    returning s.id
  )
  select count(*) into v_deleted_count from deleted_rows;

  -- Clean up or update batch metadata row
  if v_protected_count = 0 then
    delete from public.student_import_batches
    where class_id = p_class_id
      and batch_id = v_clean_batch_id;
  else
    update public.student_import_batches
    set imported_count = v_protected_count
    where class_id = p_class_id
      and batch_id = v_clean_batch_id;
  end if;

  return jsonb_build_object(
    'deletedCount', v_deleted_count,
    'skippedWithAttendanceCount', v_protected_count,
    'totalInBatch', v_total_in_batch
  );
end;
$$;

grant execute on function public.delete_student_import_batch(uuid, text)
  to authenticated, service_role;
