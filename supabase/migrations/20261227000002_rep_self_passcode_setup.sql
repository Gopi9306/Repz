-- ==============================================================================
-- Repz — Representative Self-Service Initial Secret Passcode Setup
-- Migration: 20261227000002_rep_self_passcode_setup.sql
--
-- Allows every authenticated Representative to independently configure their own
-- first-time 4-digit Secret Passcode (salted bcrypt hash) from Settings.
-- Once configured, changing it requires server-side Current Secret Passcode
-- verification via public.change_own_secret_passcode.
-- ==============================================================================

create or replace function public.setup_rep_secret_passcode(p_new_passcode text)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_rep_id uuid;
  v_username text;
  v_email text;
  v_passcode text;
begin
  if not public.is_session_window_active() then
    raise exception 'Your session has expired. Please log in again.';
  end if;

  v_rep_id := public.current_representative_id();
  if v_rep_id is null then
    raise exception 'Access denied: Representative privileges required.';
  end if;

  select r.username, r.email
    into v_username, v_email
  from public.representatives r
  where r.id = v_rep_id;

  if auth.uid() is not null then
    update public.representatives
    set auth_user_id = coalesce(auth_user_id, auth.uid())
    where id = v_rep_id and auth_user_id is null;
  end if;

  -- Prevent bypassing Current Secret Passcode verification once a passcode exists
  if exists (select 1 from public.rep_secret_passcodes where rep_id = v_rep_id) then
    raise exception 'Secret passcode is already configured. Please verify your current passcode to update it.';
  end if;

  v_passcode := public.assert_four_digit_passcode(p_new_passcode);

  insert into public.rep_secret_passcodes (
    rep_id,
    passcode_hash,
    failed_attempts,
    locked_until,
    last_failed_at,
    updated_at
  )
  values (
    v_rep_id,
    extensions.crypt(v_passcode, extensions.gen_salt('bf', 10)),
    0,
    null,
    null,
    timezone('utc'::text, now())
  );

  delete from public.recovery_rate_limits
  where bucket_key in (
    'rep:' || lower(trim(coalesce(v_username, ''))),
    'rep:' || lower(trim(coalesce(v_email, '')))
  );
end;
$$;

grant execute on function public.setup_rep_secret_passcode(text)
  to authenticated;
