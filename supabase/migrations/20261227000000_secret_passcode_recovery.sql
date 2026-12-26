-- ==============================================================================
-- Repz — 4-Digit Secret Passcode & Account Recovery Schema
-- Migration: 20261227000000_secret_passcode_recovery.sql
--
-- Security architecture:
-- 1. Separate RLS-locked tables for Admin passcodes, Representative passcodes,
--    short-lived single-use password reset tokens, and rate-limit buckets.
--    ZERO client SELECT/INSERT/UPDATE/DELETE policies exist on these tables;
--    hashes and tokens are never readable by clients.
-- 2. All 4-digit passcodes are hashed and verified strictly server-side using
--    salted bcrypt (pgcrypto crypt(..., gen_salt('bf', 10))).
-- 3. Verification is strictly role-scoped (admin vs rep) and enforces a
--    5-attempt limit with a 15-minute temporary lockout + username rate limit.
-- 4. Reset authorization uses a cryptographically random 32-byte token stored
--    only as its SHA-256 hash, expiring in 5 minutes, single-use, and never
--    creating an authenticated session before password reset completes.
-- ==============================================================================

create extension if not exists "pgcrypto" with schema extensions;

-- 1. SEPARATE SERVER-ONLY SECRET PASSCODE TABLES
create table if not exists public.admin_secret_passcodes (
  admin_id uuid primary key references public.admins(id) on delete cascade,
  passcode_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  last_failed_at timestamptz,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

create table if not exists public.rep_secret_passcodes (
  rep_id uuid primary key references public.representatives(id) on delete cascade,
  passcode_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  last_failed_at timestamptz,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

create table if not exists public.password_reset_tokens (
  id uuid primary key default uuid_generate_v4(),
  role text not null check (role in ('admin', 'rep')),
  account_id uuid not null,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default timezone('utc'::text, now())
);

create index if not exists idx_pwd_reset_account
  on public.password_reset_tokens (role, account_id, created_at desc);

create table if not exists public.recovery_rate_limits (
  bucket_key text primary key,
  attempt_count integer not null default 0,
  window_started_at timestamptz not null default timezone('utc'::text, now()),
  blocked_until timestamptz
);

-- Enable RLS with NO client policies (blocks all direct PostgREST access)
alter table public.admin_secret_passcodes enable row level security;
alter table public.rep_secret_passcodes enable row level security;
alter table public.password_reset_tokens enable row level security;
alter table public.recovery_rate_limits enable row level security;

revoke all on public.admin_secret_passcodes from anon, authenticated;
revoke all on public.rep_secret_passcodes from anon, authenticated;
revoke all on public.password_reset_tokens from anon, authenticated;
revoke all on public.recovery_rate_limits from anon, authenticated;

-- 2. INTERNAL HELPER TO VALIDATE 4-DIGIT NUMERIC PASSCODE
create or replace function public.assert_four_digit_passcode(p_passcode text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text := trim(coalesce(p_passcode, ''));
begin
  if v_clean !~ '^[0-9]{4}$' then
    raise exception 'Secret passcode must contain exactly 4 numeric digits.';
  end if;
  return v_clean;
end;
$$;

-- 3. ADMIN CREATE REPRESENTATIVE WITH MANDATORY 4-DIGIT SECRET PASSCODE (ATOMIC)
create or replace function public.admin_create_rep_user_with_passcode(
  p_class_id uuid,
  p_slot representative_slot,
  p_username text,
  p_email text,
  p_full_name text,
  p_roll_number text,
  p_phone text default '',
  p_password text default '',
  p_secret_passcode text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_passcode text;
  v_rep_id uuid;
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  v_passcode := public.assert_four_digit_passcode(p_secret_passcode);

  v_rep_id := public.admin_create_rep_user(
    p_class_id,
    p_slot,
    p_username,
    p_email,
    p_full_name,
    p_roll_number,
    p_phone,
    p_password
  );

  insert into public.rep_secret_passcodes (rep_id, passcode_hash, failed_attempts, locked_until, updated_at)
  values (
    v_rep_id,
    extensions.crypt(v_passcode, extensions.gen_salt('bf', 10)),
    0,
    null,
    timezone('utc'::text, now())
  )
  on conflict (rep_id) do update
    set passcode_hash = excluded.passcode_hash,
        failed_attempts = 0,
        locked_until = null,
        last_failed_at = null,
        updated_at = excluded.updated_at;

  return v_rep_id;
end;
$$;

grant execute on function public.admin_create_rep_user_with_passcode(uuid, representative_slot, text, text, text, text, text, text, text)
  to authenticated;

-- 4. ADMIN CONFIGURE OR RESET AN EXISTING REPRESENTATIVE'S SECRET PASSCODE
create or replace function public.admin_set_rep_secret_passcode(
  p_rep_id uuid,
  p_secret_passcode text
)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_passcode text;
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  if not exists (select 1 from public.representatives where id = p_rep_id) then
    raise exception 'Representative account not found.';
  end if;

  v_passcode := public.assert_four_digit_passcode(p_secret_passcode);

  insert into public.rep_secret_passcodes (rep_id, passcode_hash, failed_attempts, locked_until, last_failed_at, updated_at)
  values (
    p_rep_id,
    extensions.crypt(v_passcode, extensions.gen_salt('bf', 10)),
    0,
    null,
    null,
    timezone('utc'::text, now())
  )
  on conflict (rep_id) do update
    set passcode_hash = excluded.passcode_hash,
        failed_attempts = 0,
        locked_until = null,
        last_failed_at = null,
        updated_at = excluded.updated_at;
end;
$$;

grant execute on function public.admin_set_rep_secret_passcode(uuid, text)
  to authenticated;

-- Admin helper to inspect whether each representative has a passcode configured (boolean only)
create or replace function public.admin_get_rep_passcode_statuses()
returns table (rep_id uuid, has_passcode boolean)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  return query
  select r.id as rep_id, (rsp.rep_id is not null) as has_passcode
  from public.representatives r
  left join public.rep_secret_passcodes rsp on rsp.rep_id = r.id;
end;
$$;

grant execute on function public.admin_get_rep_passcode_statuses()
  to authenticated;

-- 5. CURRENT AUTHENTICATED USER SECRET PASSCODE STATUS (SELF-ONLY)
create or replace function public.get_my_secret_passcode_status(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_account_id uuid;
  v_locked_until timestamptz;
  v_has_passcode boolean := false;
begin
  if not public.is_session_window_active() then
    raise exception 'Your session has expired. Please log in again.';
  end if;

  if p_role = 'admin' then
    if not public.is_current_user_admin() then
      raise exception 'Access denied: Administrator privileges required.';
    end if;

    select a.id into v_account_id
    from public.admins a
    where a.auth_user_id = auth.uid()
       or lower(a.email) = lower(auth.jwt()->>'email')
    limit 1;

    select true, asp.locked_until
      into v_has_passcode, v_locked_until
    from public.admin_secret_passcodes asp
    where asp.admin_id = v_account_id;
  elsif p_role = 'rep' then
    v_account_id := public.current_representative_id();
    if v_account_id is null then
      raise exception 'Access denied: Representative privileges required.';
    end if;

    select true, rsp.locked_until
      into v_has_passcode, v_locked_until
    from public.rep_secret_passcodes rsp
    where rsp.rep_id = v_account_id;
  else
    raise exception 'Invalid account role.';
  end if;

  return jsonb_build_object(
    'hasPasscode', coalesce(v_has_passcode, false),
    'lockedUntil', case when v_locked_until is not null and v_locked_until > now() then v_locked_until else null end
  );
end;
$$;

grant execute on function public.get_my_secret_passcode_status(text)
  to authenticated;

-- 6. ADMIN INITIAL SECRET PASSCODE SETUP (ONLY WHEN NOT YET CONFIGURED)
create or replace function public.setup_admin_secret_passcode(p_new_passcode text)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_admin_id uuid;
  v_passcode text;
begin
  if not public.is_session_window_active() then
    raise exception 'Your session has expired. Please log in again.';
  end if;

  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  select a.id into v_admin_id
  from public.admins a
  where a.auth_user_id = auth.uid()
     or lower(a.email) = lower(auth.jwt()->>'email')
  limit 1;

  if v_admin_id is null then
    raise exception 'Administrator profile not found.';
  end if;

  if exists (select 1 from public.admin_secret_passcodes where admin_id = v_admin_id) then
    raise exception 'Secret passcode is already configured. Please verify your current passcode to update it.';
  end if;

  v_passcode := public.assert_four_digit_passcode(p_new_passcode);

  insert into public.admin_secret_passcodes (admin_id, passcode_hash, failed_attempts, locked_until, updated_at)
  values (
    v_admin_id,
    extensions.crypt(v_passcode, extensions.gen_salt('bf', 10)),
    0,
    null,
    timezone('utc'::text, now())
  );
end;
$$;

grant execute on function public.setup_admin_secret_passcode(text)
  to authenticated;

-- 7. AUTHENTICATED USER UPDATE OWN SECRET PASSCODE (REQUIRES SERVER VERIFICATION OF CURRENT PASSCODE)
create or replace function public.change_own_secret_passcode(
  p_role text,
  p_current_passcode text,
  p_new_passcode text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_current text := trim(coalesce(p_current_passcode, ''));
  v_new text;
  v_account_id uuid;
  v_hash text;
  v_failed integer;
  v_locked_until timestamptz;
  v_new_failed integer;
  v_new_locked_until timestamptz;
  v_remaining_mins integer;
begin
  if not public.is_session_window_active() then
    return jsonb_build_object('success', false, 'error', 'Your session has expired. Please log in again.');
  end if;

  if v_current !~ '^[0-9]{4}$' then
    return jsonb_build_object('success', false, 'error', 'Current secret passcode must be 4 numeric digits.');
  end if;

  v_new := public.assert_four_digit_passcode(p_new_passcode);

  if p_role = 'admin' then
    if not public.is_current_user_admin() then
      return jsonb_build_object('success', false, 'error', 'Access denied: Administrator privileges required.');
    end if;

    select a.id into v_account_id
    from public.admins a
    where a.auth_user_id = auth.uid()
       or lower(a.email) = lower(auth.jwt()->>'email')
    limit 1;

    select asp.passcode_hash, asp.failed_attempts, asp.locked_until
      into v_hash, v_failed, v_locked_until
    from public.admin_secret_passcodes asp
    where asp.admin_id = v_account_id
    for update;
  elsif p_role = 'rep' then
    v_account_id := public.current_representative_id();
    if v_account_id is null then
      return jsonb_build_object('success', false, 'error', 'Access denied: Representative privileges required.');
    end if;

    select rsp.passcode_hash, rsp.failed_attempts, rsp.locked_until
      into v_hash, v_failed, v_locked_until
    from public.rep_secret_passcodes rsp
    where rsp.rep_id = v_account_id
    for update;
  else
    return jsonb_build_object('success', false, 'error', 'Invalid account role.');
  end if;

  if v_hash is null then
    return jsonb_build_object('success', false, 'error', 'No secret passcode is configured for this account yet.');
  end if;

  if v_locked_until is not null and v_locked_until > now() then
    v_remaining_mins := greatest(1, ceil(extract(epoch from (v_locked_until - now())) / 60.0)::integer);
    return jsonb_build_object(
      'success', false,
      'locked', true,
      'lockedUntil', v_locked_until,
      'error', format('Too many incorrect passcode attempts. Try again in %s minute(s).', v_remaining_mins)
    );
  end if;

  if extensions.crypt(v_current, v_hash) != v_hash then
    v_new_failed := coalesce(v_failed, 0) + 1;
    if v_new_failed >= 5 then
      v_new_failed := 0;
      v_new_locked_until := now() + interval '15 minutes';
    else
      v_new_locked_until := null;
    end if;

    if p_role = 'admin' then
      update public.admin_secret_passcodes
      set failed_attempts = v_new_failed,
          locked_until = v_new_locked_until,
          last_failed_at = now()
      where admin_id = v_account_id;
    else
      update public.rep_secret_passcodes
      set failed_attempts = v_new_failed,
          locked_until = v_new_locked_until,
          last_failed_at = now()
      where rep_id = v_account_id;
    end if;

    if v_new_locked_until is not null then
      return jsonb_build_object(
        'success', false,
        'locked', true,
        'lockedUntil', v_new_locked_until,
        'error', 'Too many incorrect passcode attempts. Locked for 15 minutes.'
      );
    end if;

    return jsonb_build_object(
      'success', false,
      'attemptsRemaining', 5 - v_new_failed,
      'error', format('Current secret passcode is incorrect. %s attempt(s) remaining.', 5 - v_new_failed)
    );
  end if;

  if p_role = 'admin' then
    update public.admin_secret_passcodes
    set passcode_hash = extensions.crypt(v_new, extensions.gen_salt('bf', 10)),
        failed_attempts = 0,
        locked_until = null,
        last_failed_at = null,
        updated_at = timezone('utc'::text, now())
    where admin_id = v_account_id;
  else
    update public.rep_secret_passcodes
    set passcode_hash = extensions.crypt(v_new, extensions.gen_salt('bf', 10)),
        failed_attempts = 0,
        locked_until = null,
        last_failed_at = null,
        updated_at = timezone('utc'::text, now())
    where rep_id = v_account_id;
  end if;

  return jsonb_build_object('success', true);
end;
$$;

grant execute on function public.change_own_secret_passcode(text, text, text)
  to authenticated;

-- 8. UNAUTHENTICATED RECOVERY STEP 1: VERIFY USERNAME + 4-DIGIT SECRET PASSCODE (STRICTLY ROLE-SCOPED)
-- Never creates a normal session; issues a 5-minute single-use SHA-256-hashed reset token.
create or replace function public.verify_recovery_secret_passcode(
  p_role text,
  p_username text,
  p_passcode text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_role text := lower(trim(coalesce(p_role, '')));
  v_username text := lower(trim(coalesce(p_username, '')));
  v_passcode text := trim(coalesce(p_passcode, ''));
  v_bucket_key text;
  v_rl_count integer;
  v_rl_window timestamptz;
  v_rl_blocked timestamptz;
  v_account_id uuid;
  v_auth_user_id uuid;
  v_hash text;
  v_failed integer;
  v_locked_until timestamptz;
  v_new_failed integer;
  v_new_locked_until timestamptz;
  v_remaining_mins integer;
  v_raw_token text;
  v_token_hash text;
  v_expires_at timestamptz;
begin
  if v_role not in ('admin', 'rep') then
    return jsonb_build_object('verified', false, 'error', 'Invalid recovery role.');
  end if;

  if v_username = '' then
    return jsonb_build_object('verified', false, 'error', 'Username is required.');
  end if;

  if v_passcode !~ '^[0-9]{4}$' then
    return jsonb_build_object('verified', false, 'error', 'Secret passcode must contain exactly 4 numeric digits.');
  end if;

  -- Per-(role, username) rate limiting even for nonexistent usernames / unconfigured passcodes
  v_bucket_key := v_role || ':' || v_username;
  insert into public.recovery_rate_limits (bucket_key, attempt_count, window_started_at, blocked_until)
  values (v_bucket_key, 0, now(), null)
  on conflict (bucket_key) do nothing;

  select attempt_count, window_started_at, blocked_until
    into v_rl_count, v_rl_window, v_rl_blocked
  from public.recovery_rate_limits
  where bucket_key = v_bucket_key
  for update;

  if v_rl_blocked is not null and v_rl_blocked > now() then
    v_remaining_mins := greatest(1, ceil(extract(epoch from (v_rl_blocked - now())) / 60.0)::integer);
    return jsonb_build_object(
      'verified', false,
      'locked', true,
      'lockedUntil', v_rl_blocked,
      'error', format('Too many incorrect recovery attempts. Please try again in %s minute(s).', v_remaining_mins)
    );
  end if;

  if v_rl_window < now() - interval '15 minutes' then
    v_rl_count := 0;
    v_rl_window := now();
  end if;

  -- Strict role separation: admin recovery checks ONLY public.admins; rep checks ONLY public.representatives
  if v_role = 'admin' then
    select a.id, a.auth_user_id, asp.passcode_hash, asp.failed_attempts, asp.locked_until
      into v_account_id, v_auth_user_id, v_hash, v_failed, v_locked_until
    from public.admins a
    left join public.admin_secret_passcodes asp on asp.admin_id = a.id
    where lower(a.username) = v_username
    limit 1;
  else
    select r.id, r.auth_user_id, rsp.passcode_hash, rsp.failed_attempts, rsp.locked_until
      into v_account_id, v_auth_user_id, v_hash, v_failed, v_locked_until
    from public.representatives r
    left join public.rep_secret_passcodes rsp on rsp.rep_id = r.id
    where lower(r.username) = v_username
    limit 1;
  end if;

  -- Account-level lockout check
  if v_locked_until is not null and v_locked_until > now() then
    v_remaining_mins := greatest(1, ceil(extract(epoch from (v_locked_until - now())) / 60.0)::integer);
    return jsonb_build_object(
      'verified', false,
      'locked', true,
      'lockedUntil', v_locked_until,
      'error', format('Too many incorrect passcode attempts. Account recovery is locked for %s minute(s).', v_remaining_mins)
    );
  end if;

  -- Update generic rate limiter before verification
  v_rl_count := v_rl_count + 1;
  update public.recovery_rate_limits
  set attempt_count = case when v_rl_count >= 5 then 0 else v_rl_count end,
      window_started_at = v_rl_window,
      blocked_until = case when v_rl_count >= 5 then now() + interval '15 minutes' else null end
  where bucket_key = v_bucket_key;

  -- Handle unknown username, unlinked auth user, or missing passcode without leaking account existence
  if v_account_id is null or v_auth_user_id is null or v_hash is null then
    if v_rl_count >= 5 then
      return jsonb_build_object(
        'verified', false,
        'locked', true,
        'error', 'Too many incorrect recovery attempts. Please try again in 15 minutes.'
      );
    end if;
    return jsonb_build_object(
      'verified', false,
      'error', 'Invalid username or secret passcode.'
    );
  end if;

  -- Verify salted bcrypt hash on server
  if extensions.crypt(v_passcode, v_hash) != v_hash then
    v_new_failed := coalesce(v_failed, 0) + 1;
    if v_new_failed >= 5 then
      v_new_failed := 0;
      v_new_locked_until := now() + interval '15 minutes';
    else
      v_new_locked_until := null;
    end if;

    if v_role = 'admin' then
      update public.admin_secret_passcodes
      set failed_attempts = v_new_failed,
          locked_until = v_new_locked_until,
          last_failed_at = now()
      where admin_id = v_account_id;
    else
      update public.rep_secret_passcodes
      set failed_attempts = v_new_failed,
          locked_until = v_new_locked_until,
          last_failed_at = now()
      where rep_id = v_account_id;
    end if;

    if v_new_locked_until is not null then
      return jsonb_build_object(
        'verified', false,
        'locked', true,
        'lockedUntil', v_new_locked_until,
        'error', 'Too many incorrect passcode attempts. Account recovery is locked for 15 minutes.'
      );
    end if;

    return jsonb_build_object(
      'verified', false,
      'attemptsRemaining', 5 - v_new_failed,
      'error', format('Invalid username or secret passcode. %s attempt(s) remaining.', 5 - v_new_failed)
    );
  end if;

  -- Verified: reset failure counters & rate limiter
  if v_role = 'admin' then
    update public.admin_secret_passcodes
    set failed_attempts = 0, locked_until = null, last_failed_at = null
    where admin_id = v_account_id;
  else
    update public.rep_secret_passcodes
    set failed_attempts = 0, locked_until = null, last_failed_at = null
    where rep_id = v_account_id;
  end if;

  delete from public.recovery_rate_limits where bucket_key = v_bucket_key;

  -- Revoke any previous unused reset tokens for this account & role
  update public.password_reset_tokens
  set used_at = now()
  where role = v_role
    and account_id = v_account_id
    and used_at is null;

  -- Issue short-lived (5-minute) single-use token; store only its SHA-256 hash
  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');
  v_expires_at := now() + interval '5 minutes';

  insert into public.password_reset_tokens (
    role,
    account_id,
    auth_user_id,
    token_hash,
    expires_at
  )
  values (
    v_role,
    v_account_id,
    v_auth_user_id,
    v_token_hash,
    v_expires_at
  );

  return jsonb_build_object(
    'verified', true,
    'resetToken', v_raw_token,
    'expiresAt', v_expires_at
  );
end;
$$;

grant execute on function public.verify_recovery_secret_passcode(text, text, text)
  to anon, authenticated;

-- 9. UNAUTHENTICATED RECOVERY STEP 2: COMPLETE PASSWORD RESET WITH SINGLE-USE SHORT-LIVED TOKEN
create or replace function public.complete_secret_passcode_password_reset(
  p_role text,
  p_username text,
  p_reset_token text,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_role text := lower(trim(coalesce(p_role, '')));
  v_username text := lower(trim(coalesce(p_username, '')));
  v_raw_token text := trim(coalesce(p_reset_token, ''));
  v_new_password text := coalesce(p_new_password, '');
  v_token_hash text;
  v_account_id uuid;
  v_auth_user_id uuid;
  v_token_row public.password_reset_tokens%rowtype;
begin
  if v_role not in ('admin', 'rep') then
    return jsonb_build_object('success', false, 'error', 'Invalid recovery role.');
  end if;

  if v_username = '' or v_raw_token = '' then
    return jsonb_build_object('success', false, 'error', 'Invalid reset request.');
  end if;

  if length(trim(v_new_password)) = 0 or length(v_new_password) < 6 or length(v_new_password) > 72 then
    return jsonb_build_object('success', false, 'error', 'Password must be between 6 and 72 characters.');
  end if;

  -- Bind reset strictly to the matching role + username
  if v_role = 'admin' then
    select a.id, a.auth_user_id into v_account_id, v_auth_user_id
    from public.admins a
    where lower(a.username) = v_username
    limit 1;
  else
    select r.id, r.auth_user_id into v_account_id, v_auth_user_id
    from public.representatives r
    where lower(r.username) = v_username
    limit 1;
  end if;

  if v_account_id is null or v_auth_user_id is null then
    return jsonb_build_object('success', false, 'error', 'Unauthorized password reset request.');
  end if;

  v_token_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

  select * into v_token_row
  from public.password_reset_tokens
  where token_hash = v_token_hash
    and role = v_role
    and account_id = v_account_id
    and auth_user_id = v_auth_user_id
  for update;

  if not found or v_token_row.used_at is not null then
    return jsonb_build_object(
      'success', false,
      'expired', true,
      'error', 'Reset authorization is invalid or has already been used. Please verify your secret passcode again.'
    );
  end if;

  if v_token_row.expires_at <= now() then
    update public.password_reset_tokens
    set used_at = now()
    where id = v_token_row.id and used_at is null;

    return jsonb_build_object(
      'success', false,
      'expired', true,
      'error', 'Password reset authorization has expired. Please verify your secret passcode again.'
    );
  end if;

  -- Consume token atomically (single-use)
  update public.password_reset_tokens
  set used_at = now()
  where id = v_token_row.id and used_at is null;

  if not found then
    return jsonb_build_object('success', false, 'expired', true, 'error', 'Reset authorization has already been used.');
  end if;

  -- Update password in Supabase Auth and invalidate prior sessions
  update auth.users
  set encrypted_password = extensions.crypt(v_new_password, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_auth_user_id;

  delete from auth.sessions where user_id = v_auth_user_id;

  return jsonb_build_object('success', true);
end;
$$;

grant execute on function public.complete_secret_passcode_password_reset(text, text, text, text)
  to anon, authenticated;
