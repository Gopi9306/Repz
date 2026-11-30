-- ==============================================================================
-- Repz Migration: Remove Initial Demo and Seed Representatives
-- Ensures database contains only genuine representative accounts.
-- ==============================================================================

-- 1. Remove demo representatives from class assignments
delete from public.class_representatives
where representative_id in ('b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002')
   or representative_id in (
     select id from public.representatives 
     where lower(email) in ('aarav.menon@college.edu', 'priya.nair@college.edu')
   );

-- 2. Remove demo representative profiles
delete from public.representatives
where id in ('b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002')
   or lower(email) in ('aarav.menon@college.edu', 'priya.nair@college.edu');

-- 3. Recalculate true student count for all classes based on actual students table records
update public.classes c
set total_students = (
  select count(*) from public.students s where s.class_id = c.id
);
