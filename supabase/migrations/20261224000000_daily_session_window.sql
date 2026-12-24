-- ==============================================================================
-- Repz — Fixed Daily Session Expiry (8:30 AM – 1:20 PM Asia/Kolkata)
-- Enforces session window and no-carryover rule at the PostgreSQL / RLS layer
-- for all authenticated roles (Representatives and Administrators).
-- ==============================================================================

-- 1. CENTRAL SESSION WINDOW VALIDATOR
-- Valid strictly when:
--   a) Current server time in Asia/Kolkata is >= 08:30:00 and < 13:20:00.
--   b) Caller has an authenticated session started inside today's 8:30 AM+ IST window.
create or replace function public.is_session_window_active()
returns boolean
language plpgsql
security definer
volatile
set search_path = public, auth
as $$
declare
  v_now_utc timestamptz := clock_timestamp();
  v_now_ist timestamp := v_now_utc at time zone 'Asia/Kolkata';
  v_ist_date date := v_now_ist::date;
  v_ist_time time := v_now_ist::time;
  v_window_start_utc timestamptz := ((v_ist_date::timestamp + time '08:30:00') at time zone 'Asia/Kolkata');
  v_uid uuid := auth.uid();
  v_session_id_text text := nullif(auth.jwt() ->> 'session_id', '');
  v_session_id uuid;
  v_session_created_at timestamptz;
  v_last_sign_in_at timestamptz;
begin
  -- Enforce daily window: 8:30 AM <= IST time < 1:20 PM
  if v_ist_time < time '08:30:00' or v_ist_time >= time '13:20:00' then
    return false;
  end if;

  if v_uid is null then
    return false;
  end if;

  -- Verify session was created during today's permitted window (blocks old carry-over sessions)
  if v_session_id_text is not null then
    begin
      v_session_id := v_session_id_text::uuid;
      select s.created_at into v_session_created_at
      from auth.sessions s
      where s.id = v_session_id
        and s.user_id = v_uid
      limit 1;

      if v_session_created_at is null or v_session_created_at < v_window_start_utc then
        return false;
      end if;

      return true;
    exception when others then
      null;
    end;
  end if;

  -- Fallback if session_id claim is unavailable
  select u.last_sign_in_at into v_last_sign_in_at
  from auth.users u
  where u.id = v_uid
  limit 1;

  if v_last_sign_in_at is null or v_last_sign_in_at < v_window_start_utc then
    return false;
  end if;

  return true;
end;
$$;

grant execute on function public.is_session_window_active() to anon, authenticated, service_role;

-- 2. SERVER-AUTHORITATIVE SESSION STATUS RPC (USED ON LOGIN, REFRESH, RECONNECT & WAKE)
create or replace function public.get_session_window_status()
returns jsonb
language plpgsql
security definer
volatile
set search_path = public, auth
as $$
declare
  v_now_utc timestamptz := clock_timestamp();
  v_now_ist timestamp := v_now_utc at time zone 'Asia/Kolkata';
  v_ist_date date := v_now_ist::date;
  v_ist_time time := v_now_ist::time;
  v_window_start_utc timestamptz := ((v_ist_date::timestamp + time '08:30:00') at time zone 'Asia/Kolkata');
  v_window_end_utc timestamptz := ((v_ist_date::timestamp + time '13:20:00') at time zone 'Asia/Kolkata');
  v_in_window boolean := (v_ist_time >= time '08:30:00' and v_ist_time < time '13:20:00');
  v_uid uuid := auth.uid();
  v_session_valid boolean := false;
begin
  if v_uid is not null then
    v_session_valid := public.is_session_window_active();
  end if;

  return jsonb_build_object(
    'serverNowUtc', v_now_utc,
    'istDate', to_char(v_ist_date, 'YYYY-MM-DD'),
    'istTime', to_char(v_now_ist, 'HH24:MI:SS'),
    'inWindow', v_in_window,
    'windowStartUtc', v_window_start_utc,
    'windowEndUtc', v_window_end_utc,
    'sessionValid', v_session_valid
  );
end;
$$;

grant execute on function public.get_session_window_status() to anon, authenticated, service_role;

-- 3. ENFORCE SESSION WINDOW INSIDE ALL SHARED RLS HELPER FUNCTIONS
create or replace function public.current_representative_id()
returns uuid
language sql
security definer
volatile
set search_path = public, auth
as $$
  select r.id
  from public.representatives r
  where public.is_session_window_active()
    and (
      r.auth_user_id = auth.uid()
      or lower(r.email) = lower(auth.jwt()->>'email')
    )
  limit 1;
$$;

create or replace function public.current_assigned_class_id()
returns uuid
language sql
security definer
volatile
set search_path = public, auth
as $$
  select cr.class_id
  from public.class_representatives cr
  inner join public.representatives r on r.id = cr.representative_id
  where public.is_session_window_active()
    and (
      r.auth_user_id = auth.uid()
      or lower(r.email) = lower(auth.jwt()->>'email')
    )
  limit 1;
$$;

create or replace function public.is_current_user_admin()
returns boolean
language sql
security definer
volatile
set search_path = public, auth
as $$
  select public.is_session_window_active()
    and exists (
      select 1 from public.admins a
      where a.auth_user_id = auth.uid()
         or lower(a.email) = lower(auth.jwt()->>'email')
    );
$$;

-- 4. UPDATE DIRECT SELF-READ/UPDATE RLS POLICIES ON REPRESENTATIVES & ADMINS
drop policy if exists "Representatives can view reps in their assigned class" on public.representatives;
create policy "Representatives can view reps in their assigned class"
on public.representatives
for select
using (
  public.is_session_window_active()
  and (
    id in (
      select cr.representative_id
      from public.class_representatives cr
      where cr.class_id = public.current_assigned_class_id()
    )
    or lower(email) = lower(auth.jwt()->>'email')
  )
);

drop policy if exists "Admins can view their own profile" on public.admins;
create policy "Admins can view their own profile"
on public.admins for select
using (
  public.is_session_window_active()
  and (
    auth_user_id = auth.uid()
    or lower(email) = lower(auth.jwt()->>'email')
  )
);

drop policy if exists "Admins can update their own profile" on public.admins;
create policy "Admins can update their own profile"
on public.admins for update
using (
  public.is_session_window_active()
  and (
    auth_user_id = auth.uid()
    or lower(email) = lower(auth.jwt()->>'email')
  )
);
