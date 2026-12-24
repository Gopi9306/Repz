-- ==============================================================================
-- Repz — Daily 1:20 PM IST Session Expiry (24/7 Login, Expires at Next 1:20 PM IST)
-- 1. Allows users to log in at any time of day (24 hours a day).
-- 2. Sets every authenticated session's expiry to the NEXT 1:20 PM Asia/Kolkata (IST)
--    strictly after the session's original login timestamp (auth.sessions.created_at).
--    - Login before 1:20 PM IST  -> expires at that same IST day's 1:20:00 PM IST.
--    - Login at/after 1:20 PM IST -> expires at the next IST day's 1:20:00 PM IST.
-- 3. JWT token refreshes update auth.sessions.updated_at, NOT created_at, so old
--    sessions remain permanently expired once 1:20 PM IST passes.
-- ==============================================================================

-- 1. COMPUTE NEXT 1:20 PM IST CUTOFF TIMESTAMP FROM A LOGIN TIMESTAMP
create or replace function public.compute_next_1320_ist_expiry(p_login_utc timestamptz)
returns timestamptz
language sql
immutable
as $$
  select case
    when p_login_utc < ((((p_login_utc at time zone 'Asia/Kolkata')::date)::timestamp + time '13:20:00') at time zone 'Asia/Kolkata')
      then ((((p_login_utc at time zone 'Asia/Kolkata')::date)::timestamp + time '13:20:00') at time zone 'Asia/Kolkata')
    else
      (((((p_login_utc at time zone 'Asia/Kolkata')::date + 1))::timestamp + time '13:20:00') at time zone 'Asia/Kolkata')
  end;
$$;

grant execute on function public.compute_next_1320_ist_expiry(timestamptz) to anon, authenticated, service_role;

-- 2. CENTRAL DAILY 1:20 PM IST SESSION VALIDATOR
create or replace function public.is_session_window_active()
returns boolean
language plpgsql
security definer
volatile
set search_path = public, auth
as $$
declare
  v_now_utc timestamptz := clock_timestamp();
  v_uid uuid := auth.uid();
  v_session_id_text text := nullif(auth.jwt() ->> 'session_id', '');
  v_session_id uuid;
  v_session_created_at timestamptz;
  v_last_sign_in_at timestamptz;
begin
  if v_uid is null then
    return false;
  end if;

  -- Validate against the next 1:20 PM IST cutoff after original session creation
  -- (auth.sessions.created_at does NOT reset when JWT access tokens refresh)
  if v_session_id_text is not null then
    begin
      v_session_id := v_session_id_text::uuid;
      select s.created_at into v_session_created_at
      from auth.sessions s
      where s.id = v_session_id
        and s.user_id = v_uid
      limit 1;

      if v_session_created_at is null
         or v_now_utc >= public.compute_next_1320_ist_expiry(v_session_created_at) then
        return false;
      end if;

      return true;
    exception when others then
      null;
    end;
  end if;

  -- Fallback if session_id claim is absent
  select u.last_sign_in_at into v_last_sign_in_at
  from auth.users u
  where u.id = v_uid
  limit 1;

  if v_last_sign_in_at is null
     or v_now_utc >= public.compute_next_1320_ist_expiry(v_last_sign_in_at) then
    return false;
  end if;

  return true;
end;
$$;

grant execute on function public.is_session_window_active() to anon, authenticated, service_role;

-- 3. SERVER-AUTHORITATIVE SESSION STATUS RPC
create or replace function public.get_session_window_status()
returns jsonb
language plpgsql
security definer
volatile
set search_path = public, auth
as $$
declare
  v_now_utc timestamptz := clock_timestamp();
  v_uid uuid := auth.uid();
  v_session_id_text text := nullif(auth.jwt() ->> 'session_id', '');
  v_session_id uuid;
  v_session_created_at timestamptz;
  v_session_expires_at timestamptz;
  v_session_valid boolean := false;
begin
  if v_uid is not null then
    if v_session_id_text is not null then
      begin
        v_session_id := v_session_id_text::uuid;
        select s.created_at into v_session_created_at
        from auth.sessions s
        where s.id = v_session_id
          and s.user_id = v_uid
        limit 1;
      exception when others then
        v_session_created_at := null;
      end;
    end if;

    if v_session_created_at is null then
      select u.last_sign_in_at into v_session_created_at
      from auth.users u
      where u.id = v_uid
      limit 1;
    end if;

    if v_session_created_at is not null then
      v_session_expires_at := public.compute_next_1320_ist_expiry(v_session_created_at);
      v_session_valid := v_now_utc < v_session_expires_at;
    end if;
  end if;

  return jsonb_build_object(
    'serverNowUtc', v_now_utc,
    'sessionCreatedAtUtc', v_session_created_at,
    'sessionExpiresAtUtc', v_session_expires_at,
    'sessionValid', v_session_valid
  );
end;
$$;

grant execute on function public.get_session_window_status() to anon, authenticated, service_role;

-- 4. ENSURE ALL SHARED RLS HELPERS & DIRECT SELF POLICIES ENFORCE DAILY 1:20 PM IST EXPIRY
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
