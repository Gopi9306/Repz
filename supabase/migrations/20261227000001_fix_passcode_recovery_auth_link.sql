-- ==============================================================================
-- Repz — Fix Secret Passcode Recovery Verification (Auth User Link & Lookup)
-- Migration: 20261227000001_fix_passcode_recovery_auth_link.sql
--
-- Root cause fixed:
-- 1. Accounts created via SQL / manual provisioning can have auth_user_id = NULL
--    on public.admins or public.representatives even after configuring/updating
--    a Secret Passcode (because authenticated RPCs matched by JWT email).
--    verify_recovery_secret_passcode previously rejected any row where
--    v_auth_user_id IS NULL with the generic "Invalid username or secret passcode."
-- 2. Allow recovery lookup to match trimmed username OR registered email within
--    the strictly separated role table (admins for 'admin', representatives for
--    'rep'), and automatically resolve & backfill auth_user_id from auth.users.
-- ==============================================================================

-- 1. BACKFILL ANY UNLINKED auth_user_id VALUES ON ADMINS AND REPRESENTATIVES
update public.admins a
set auth_user_id = u.id
from auth.users u
where a.auth_user_id is null
  and lower(trim(u.email)) = lower(trim(a.email));

update public.representatives r
set auth_user_id = u.id
from auth.users u
where r.auth_user_id is null
  and lower(trim(u.email)) = lower(trim(r.email));

-- Clear stale pre-fix rate limit buckets caused by null auth_user_id
delete from public.recovery_rate_limits;

-- 2. SELF-HEAL auth_user_id WHEN CONFIGURING / UPDATING PASSCODE
create or replace function public.setup_admin_secret_passcode(p_new_passcode text)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_admin_id uuid;
  v_username text;
  v_email text;
  v_passcode text;
begin
  if not public.is_session_window_active() then
    raise exception 'Your session has expired. Please log in again.';
  end if;

  if not public.is_current_user_admin() then
    raise exception 'Access denied: Administrator privileges required.';
  end if;

  select a.id, a.username, a.email
    into v_admin_id, v_username, v_email
  from public.admins a
  where a.auth_user_id = auth.uid()
     or lower(trim(a.email)) = lower(trim(auth.jwt()->>'email'))
  limit 1;

  if v_admin_id is null then
    raise exception 'Administrator profile not found.';
  end if;

  if auth.uid() is not null then
    update public.admins
    set auth_user_id = coalesce(auth_user_id, auth.uid())
    where id = v_admin_id and auth_user_id is null;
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

  delete from public.recovery_rate_limits
  where bucket_key in (
    'admin:' || lower(trim(coalesce(v_username, ''))),
    'admin:' || lower(trim(coalesce(v_email, '')))
  );
end;
$$;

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
  v_username text;
  v_email text;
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

    select a.id, a.username, a.email
      into v_account_id, v_username, v_email
    from public.admins a
    where a.auth_user_id = auth.uid()
       or lower(trim(a.email)) = lower(trim(auth.jwt()->>'email'))
    limit 1;

    if v_account_id is not null and auth.uid() is not null then
      update public.admins
      set auth_user_id = coalesce(auth_user_id, auth.uid())
      where id = v_account_id and auth_user_id is null;
    end if;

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

    select r.username, r.email
      into v_username, v_email
    from public.representatives r
    where r.id = v_account_id;

    if auth.uid() is not null then
      update public.representatives
      set auth_user_id = coalesce(auth_user_id, auth.uid())
      where id = v_account_id and auth_user_id is null;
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

  delete from public.recovery_rate_limits
  where bucket_key in (
    p_role || ':' || lower(trim(coalesce(v_username, ''))),
    p_role || ':' || lower(trim(coalesce(v_email, '')))
  );

  return jsonb_build_object('success', true);
end;
$$;

-- 3. FIX RECOVERY STEP 1: RESOLVE BY TRIMMED USERNAME OR EMAIL + AUTO-LINK auth.users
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
  v_identifier text := lower(trim(coalesce(p_username, '')));
  v_passcode text := trim(coalesce(p_passcode, ''));
  v_bucket_key text;
  v_rl_count integer;
  v_rl_window timestamptz;
  v_rl_blocked timestamptz;
  v_account_id uuid;
  v_auth_user_id uuid;
  v_email text;
  v_username text;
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

  if v_identifier = '' then
    return jsonb_build_object('verified', false, 'error', 'Username is required.');
  end if;

  if v_passcode !~ '^[0-9]{4}$' then
    return jsonb_build_object('verified', false, 'error', 'Secret passcode must contain exactly 4 numeric digits.');
  end if;

  v_bucket_key := v_role || ':' || v_identifier;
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

  -- Strict role separation: admin checks ONLY public.admins; rep checks ONLY public.representatives
  if v_role = 'admin' then
    select a.id, a.auth_user_id, a.email, a.username, asp.passcode_hash, asp.failed_attempts, asp.locked_until
      into v_account_id, v_auth_user_id, v_email, v_username, v_hash, v_failed, v_locked_until
    from public.admins a
    left join public.admin_secret_passcodes asp on asp.admin_id = a.id
    where lower(trim(a.username)) = v_identifier
       or lower(trim(a.email)) = v_identifier
    order by (asp.passcode_hash is not null) desc, (a.auth_user_id is not null) desc
    limit 1;

    if v_account_id is not null and v_auth_user_id is null and v_email is not null then
      select u.id into v_auth_user_id
      from auth.users u
      where lower(trim(u.email)) = lower(trim(v_email))
      limit 1;

      if v_auth_user_id is not null then
        update public.admins set auth_user_id = v_auth_user_id where id = v_account_id;
      end if;
    end if;
  else
    select r.id, r.auth_user_id, r.email, r.username, rsp.passcode_hash, rsp.failed_attempts, rsp.locked_until
      into v_account_id, v_auth_user_id, v_email, v_username, v_hash, v_failed, v_locked_until
    from public.representatives r
    left join public.rep_secret_passcodes rsp on rsp.rep_id = r.id
    where lower(trim(r.username)) = v_identifier
       or lower(trim(r.email)) = v_identifier
    order by (rsp.passcode_hash is not null) desc, (r.auth_user_id is not null) desc
    limit 1;

    if v_account_id is not null and v_auth_user_id is null and v_email is not null then
      select u.id into v_auth_user_id
      from auth.users u
      where lower(trim(u.email)) = lower(trim(v_email))
      limit 1;

      if v_auth_user_id is not null then
        update public.representatives set auth_user_id = v_auth_user_id where id = v_account_id;
      end if;
    end if;
  end if;

  if v_locked_until is not null and v_locked_until > now() then
    v_remaining_mins := greatest(1, ceil(extract(epoch from (v_locked_until - now())) / 60.0)::integer);
    return jsonb_build_object(
      'verified', false,
      'locked', true,
      'lockedUntil', v_locked_until,
      'error', format('Too many incorrect passcode attempts. Account recovery is locked for %s minute(s).', v_remaining_mins)
    );
  end if;

  v_rl_count := v_rl_count + 1;
  update public.recovery_rate_limits
  set attempt_count = case when v_rl_count >= 5 then 0 else v_rl_count end,
      window_started_at = v_rl_window,
      blocked_until = case when v_rl_count >= 5 then now() + interval '15 minutes' else null end
  where bucket_key = v_bucket_key;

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

  if v_role = 'admin' then
    update public.admin_secret_passcodes
    set failed_attempts = 0, locked_until = null, last_failed_at = null
    where admin_id = v_account_id;
  else
    update public.rep_secret_passcodes
    set failed_attempts = 0, locked_until = null, last_failed_at = null
    where rep_id = v_account_id;
  end if;

  delete from public.recovery_rate_limits
  where bucket_key in (
    v_bucket_key,
    v_role || ':' || lower(trim(coalesce(v_username, ''))),
    v_role || ':' || lower(trim(coalesce(v_email, '')))
  );

  update public.password_reset_tokens
  set used_at = now()
  where role = v_role
    and account_id = v_account_id
    and used_at is null;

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

-- 4. FIX RECOVERY STEP 2 TO MATCH SAME TRIMMED USERNAME OR EMAIL LOOKUP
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
  v_identifier text := lower(trim(coalesce(p_username, '')));
  v_raw_token text := trim(coalesce(p_reset_token, ''));
  v_new_password text := coalesce(p_new_password, '');
  v_token_hash text;
  v_account_id uuid;
  v_auth_user_id uuid;
  v_email text;
  v_token_row public.password_reset_tokens%rowtype;
begin
  if v_role not in ('admin', 'rep') then
    return jsonb_build_object('success', false, 'error', 'Invalid recovery role.');
  end if;

  if v_identifier = '' or v_raw_token = '' then
    return jsonb_build_object('success', false, 'error', 'Invalid reset request.');
  end if;

  if length(trim(v_new_password)) = 0 or length(v_new_password) < 6 or length(v_new_password) > 72 then
    return jsonb_build_object('success', false, 'error', 'Password must be between 6 and 72 characters.');
  end if;

  if v_role = 'admin' then
    select a.id, a.auth_user_id, a.email into v_account_id, v_auth_user_id, v_email
    from public.admins a
    left join public.admin_secret_passcodes asp on asp.admin_id = a.id
    where lower(trim(a.username)) = v_identifier
       or lower(trim(a.email)) = v_identifier
    order by (asp.passcode_hash is not null) desc, (a.auth_user_id is not null) desc
    limit 1;
  else
    select r.id, r.auth_user_id, r.email into v_account_id, v_auth_user_id, v_email
    from public.representatives r
    left join public.rep_secret_passcodes rsp on rsp.rep_id = r.id
    where lower(trim(r.username)) = v_identifier
       or lower(trim(r.email)) = v_identifier
    order by (rsp.passcode_hash is not null) desc, (r.auth_user_id is not null) desc
    limit 1;
  end if;

  if v_account_id is not null and v_auth_user_id is null and v_email is not null then
    select u.id into v_auth_user_id
    from auth.users u
    where lower(trim(u.email)) = lower(trim(v_email))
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

  update public.password_reset_tokens
  set used_at = now()
  where id = v_token_row.id and used_at is null;

  if not found then
    return jsonb_build_object('success', false, 'expired', true, 'error', 'Reset authorization has already been used.');
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(v_new_password, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_auth_user_id;

  delete from auth.sessions where user_id = v_auth_user_id;

  return jsonb_build_object('success', true);
end;
$$;
