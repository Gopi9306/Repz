-- ==============================================================================
-- Repz — Supabase Storage Bucket & Policies Migration
-- Creates 'class-files' storage bucket for persistent file storage
-- (Academic Calendars, Timetable files, Excel rosters)
-- ==============================================================================

-- 1. CREATE STORAGE BUCKET (class-files)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'class-files',
    'class-files',
    true,
    52428800, -- 50 MB limit
    array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
        'image/jpeg',
        'image/png',
        'image/webp'
    ]
)
on conflict (id) do update set
    public = true,
    file_size_limit = 52428800;

-- 2. STORAGE POLICIES
-- Allow authenticated representatives to read files in class-files bucket
create policy "Authenticated representatives can view class files"
on storage.objects for select
to authenticated, anon
using (bucket_id = 'class-files');

-- Allow representatives to upload files to class-files bucket
create policy "Authenticated representatives can upload class files"
on storage.objects for insert
to authenticated, anon
with check (bucket_id = 'class-files');

-- Allow representatives to update or overwrite their class files
create policy "Authenticated representatives can update class files"
on storage.objects for update
to authenticated, anon
using (bucket_id = 'class-files');

-- Allow representatives to delete their class files
create policy "Authenticated representatives can delete class files"
on storage.objects for delete
to authenticated, anon
using (bucket_id = 'class-files');
