import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { AdminProfile, ClassProfile, Representative, RepSlot } from '../types';
import { assertOnlineForServerAction } from '../utils/networkGuard';
import {
  clearAllPersistedAuthStorage,
  getServerAdjustedNowMs,
  getServerClockOffsetMs,
  type ServerSessionStatus,
  setServerClockOffsetMs,
} from '../utils/sessionWindow';

export interface AdminAuthResult {
  authorized: boolean;
  adminProfile: AdminProfile | null;
  error?: string;
}

export interface RepAuthResult {
  authorized: boolean;
  representative: Representative | null;
  coRepresentative: Representative | null;
  classProfile: ClassProfile | null;
  error?: string;
}

function isSafeQueryIdentifier(value: string): boolean {
  return value.length > 0 && value.length <= 254 && !/[,()\\]/.test(value);
}
const EMAIL_CACHE_TTL_MS = 5 * 60 * 1000;
const repEmailCache = new Map<string, { email: string; cachedAt: number }>();
const adminEmailCache = new Map<string, { email: string; cachedAt: number }>();

function getCachedResolvedEmail(
  cache: Map<string, { email: string; cachedAt: number }>,
  key: string
): string | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > EMAIL_CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.email;
}

/**
 * Resolves a representative's registered account email from their unique username.
 */
export async function resolveEmailFromUsername(username: string): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) {
    return null;
  }

  const cleanUsername = username.trim().toLowerCase();

  // If input is already an email address, return directly
  if (cleanUsername.includes('@')) {
    return cleanUsername;
  }

  const cached = getCachedResolvedEmail(repEmailCache, cleanUsername);
  if (cached) {
    return cached;
  }

  try {
    // 1. Try secure RPC function if available
    const { data: rpcEmail, error: rpcError } = await supabase.rpc(
      'get_representative_email_by_username',
      { p_username: cleanUsername }
    );

    if (!rpcError && rpcEmail) {
      const email = rpcEmail as string;
      repEmailCache.set(cleanUsername, { email, cachedAt: Date.now() });
      return email;
    }

    // 2. Fallback to parameterized queries on public.representatives
    if (isSafeQueryIdentifier(cleanUsername)) {
      const { data: repByUsername, error: userErr } = await supabase
        .from('representatives')
        .select('email')
        .ilike('username', cleanUsername)
        .maybeSingle();

      if (!userErr && repByUsername?.email) {
        repEmailCache.set(cleanUsername, { email: repByUsername.email, cachedAt: Date.now() });
        return repByUsername.email;
      }

      const { data: repByEmail, error: emailErr } = await supabase
        .from('representatives')
        .select('email')
        .ilike('email', cleanUsername)
        .maybeSingle();

      if (!emailErr && repByEmail?.email) {
        repEmailCache.set(cleanUsername, { email: repByEmail.email, cachedAt: Date.now() });
        return repByEmail.email;
      }
    }
  } catch (err) {
    console.warn('Username resolution error:', err);
  }

  return null;
}

/**
 * Signs in a class representative using their unique username and password.
 * Internally resolves username to the authorized Supabase account email,
 * ensuring passwords are never stored in plain text or in browser storage.
 */
export async function signInWithUsername(username: string, password: string) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Please verify VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
    );
  }

  const cleanUsername = username.trim();
  if (!cleanUsername) {
    throw new Error('Please enter your representative username.');
  }

  if (!password) {
    throw new Error('Please enter your password.');
  }

  // 1. Lookup registered email associated with this username
  const resolvedEmail = await resolveEmailFromUsername(cleanUsername);

  if (!resolvedEmail) {
    // Return generic security error to prevent username harvesting
    throw new Error('Invalid username or password. Please verify your representative credentials.');
  }

  // 2. Authenticate securely via Supabase Auth email & password
  const { data, error } = await supabase.auth.signInWithPassword({
    email: resolvedEmail,
    password,
  });

  if (error) {
    repEmailCache.delete(cleanUsername.toLowerCase());
    // Return sanitized credential error message
    throw new Error('Invalid username or password. Please verify your representative credentials.');
  }

  return data;
}

/**
 * Initiates a secure password reset email for a representative's registered recovery email.
 */
export async function requestPasswordReset(usernameOrEmail: string): Promise<{ success: boolean; maskedEmail: string }> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase client is not configured.');
  }

  const cleanInput = usernameOrEmail.trim().toLowerCase();
  if (!cleanInput) {
    throw new Error('Please enter your representative username or email.');
  }

  let targetEmail: string | null = null;
  let maskedEmail = '';

  // 1. Try recovery info RPC
  try {
    const { data: rpcInfo, error: rpcError } = await supabase.rpc(
      'get_representative_recovery_info',
      { p_username: cleanInput }
    );

    if (!rpcError && rpcInfo && rpcInfo.found) {
      targetEmail = rpcInfo.email;
      maskedEmail = rpcInfo.maskedEmail;
    }
  } catch (err) {
    console.warn('Error querying get_representative_recovery_info:', err);
  }

  // 2. If not found via RPC, check if input is directly an authorized email or username
  if (!targetEmail && isSafeQueryIdentifier(cleanInput)) {
    const { data: rep } = await supabase
      .from('representatives')
      .select('email')
      .ilike('username', cleanInput)
      .maybeSingle();

    const matchedEmail =
      rep?.email ||
      (
        await supabase
          .from('representatives')
          .select('email')
          .ilike('email', cleanInput)
          .maybeSingle()
      ).data?.email;

    if (matchedEmail) {
      targetEmail = matchedEmail;
      const [u, d] = matchedEmail.split('@');
      maskedEmail = `${u.slice(0, 2)}***@${d}`;
    }
  }

  if (!targetEmail) {
    throw new Error('No registered class representative found matching this username.');
  }

  // 3. Send password recovery email via Supabase Auth
  const { error: resetError } = await supabase.auth.resetPasswordForEmail(targetEmail, {
    redirectTo: `${window.location.origin}/login?action=reset`,
  });

  if (resetError) {
    throw new Error(resetError.message || 'Failed to send password recovery email.');
  }

  return { success: true, maskedEmail: maskedEmail || targetEmail };
}

/**
 * Updates the currently authenticated user's password in Supabase Auth.
 */
export async function updatePassword(newPassword: string) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase client is not configured.');
  }

  const { data, error } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (error) {
    throw error;
  }

  return data;
}

/**
 * Securely updates the authenticated representative's own password via Supabase Auth.
 * Backend authorization is enforced by Supabase Auth's JWT session (auth.uid())
 * and verified against public.representatives under RLS, ensuring a representative
 * can only update their own password and cannot alter usernames or other accounts.
 */
export async function changeRepresentativePassword(newPassword: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured. Password updates require a connected backend.');
  }
  assertOnlineForServerAction('update your password');

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  // Verify the authenticated Supabase user is an authorized representative (RLS enforced)
  let repLookup = await supabase
    .from('representatives')
    .select('id')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (!repLookup.error && !repLookup.data && user.email) {
    repLookup = await supabase
      .from('representatives')
      .select('id')
      .ilike('email', user.email)
      .maybeSingle();
  }

  if (repLookup.error || !repLookup.data) {
    throw new Error('Unauthorized: Only an authorized representative can change their own password.');
  }

  // Supabase Auth hashes the password on the server (auth.users) strictly for auth.uid()
  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateError) {
    const code = (updateError as { code?: string }).code;
    if (
      code === 'same_password' ||
      /different from the old password/i.test(updateError.message)
    ) {
      throw new Error('New password must be different from your current password.');
    }
    throw new Error(updateError.message || 'Failed to update password.');
  }
}

/**
 * Queries Supabase backend for authoritative server time and
 * server-side daily 1:20 PM IST session validity (`auth.sessions.created_at`).
 */
export async function fetchServerSessionWindowStatus(
  timeoutMs = 4500
): Promise<ServerSessionStatus> {
  const fallbackNow = getServerAdjustedNowMs();

  if (!isSupabaseConfigured || !supabase) {
    return {
      serverNowUtcMs: fallbackNow,
      clockOffsetMs: getServerClockOffsetMs(),
      sessionCreatedAtUtcMs: null,
      sessionExpiresAtUtcMs: null,
      sessionValid: true,
      available: false,
    };
  }

  try {
    const rpcPromise = supabase.rpc('get_session_window_status');
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Session check timed out')), timeoutMs)
    );

    const { data, error } = await Promise.race([rpcPromise, timeoutPromise]);

    if (error || !data) {
      return {
        serverNowUtcMs: fallbackNow,
        clockOffsetMs: getServerClockOffsetMs(),
        sessionCreatedAtUtcMs: null,
        sessionExpiresAtUtcMs: null,
        sessionValid: true,
        available: false,
      };
    }

    const payload = data as {
      serverNowUtc: string;
      sessionCreatedAtUtc?: string | null;
      sessionExpiresAtUtc?: string | null;
      sessionValid: boolean;
    };

    const serverNowUtcMs = Date.parse(payload.serverNowUtc);
    const sessionCreatedAtUtcMs = payload.sessionCreatedAtUtc
      ? Date.parse(payload.sessionCreatedAtUtc)
      : null;
    const sessionExpiresAtUtcMs = payload.sessionExpiresAtUtc
      ? Date.parse(payload.sessionExpiresAtUtc)
      : null;

    if (Number.isFinite(serverNowUtcMs)) {
      setServerClockOffsetMs(serverNowUtcMs - Date.now());
    }

    return {
      serverNowUtcMs: Number.isFinite(serverNowUtcMs) ? serverNowUtcMs : fallbackNow,
      clockOffsetMs: getServerClockOffsetMs(),
      sessionCreatedAtUtcMs:
        sessionCreatedAtUtcMs !== null && Number.isFinite(sessionCreatedAtUtcMs)
          ? sessionCreatedAtUtcMs
          : null,
      sessionExpiresAtUtcMs:
        sessionExpiresAtUtcMs !== null && Number.isFinite(sessionExpiresAtUtcMs)
          ? sessionExpiresAtUtcMs
          : null,
      sessionValid: Boolean(payload.sessionValid),
      available: true,
    };
  } catch {
    return {
      serverNowUtcMs: fallbackNow,
      clockOffsetMs: getServerClockOffsetMs(),
      sessionCreatedAtUtcMs: null,
      sessionExpiresAtUtcMs: null,
      sessionValid: true,
      available: false,
    };
  }
}

/**
 * Signs out from Supabase Auth session (revoking server session & refresh tokens)
 * and clears all persisted auth tokens locally.
 */
export async function signOutFromSupabase() {
  try {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.signOut({ scope: 'global' });
      if (error) {
        console.error('Error signing out from Supabase:', error);
      }
    }
  } finally {
    clearAllPersistedAuthStorage();
  }
}

/**
 * Validates whether the logged-in user belongs to an authorized representative,
 * fetches their assigned class and Co-Representative using RLS.
 */
export async function fetchRepresentativeClassData(
  userEmail: string,
  authUserId?: string
): Promise<RepAuthResult> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      authorized: false,
      representative: null,
      coRepresentative: null,
      classProfile: null,
      error: 'Supabase client is not configured.',
    };
  }

  try {
    // Single-roundtrip nested query: Representative -> Class Assignment -> Class -> Class Reps
    const selectClause = `
        id, username, full_name, roll_number, email, phone, avatar_url, auth_user_id,
        assignments:class_representatives (
          slot,
          class:classes (
            id, class_code, department, semester, section, academic_year, total_students, class_join_code,
            class_reps:class_representatives (
              slot,
              representative:representatives (
                id, username, full_name, roll_number, email, phone, avatar_url, auth_user_id
              )
            )
          )
        )
      `;

    let repQuery = authUserId
      ? await supabase
          .from('representatives')
          .select(selectClause)
          .eq('auth_user_id', authUserId)
          .maybeSingle()
      : { data: null, error: null };

    if (!repQuery.data && !repQuery.error) {
      repQuery = await supabase
        .from('representatives')
        .select(selectClause)
        .ilike('email', userEmail)
        .maybeSingle();
    }

    const { data: repData, error: repError } = repQuery;

    if (repError || !repData) {
      console.warn('Representative lookup failed:', { userEmail, authUserId, repError });
      return {
        authorized: false,
        representative: null,
        coRepresentative: null,
        classProfile: null,
        error:
          'Access restricted: This account is not an authorized class representative for this college portal.',
      };
    }

    // Link auth_user_id asynchronously in background so login navigation is never delayed
    if (authUserId && repData.auth_user_id !== authUserId) {
      void supabase
        .from('representatives')
        .update({ auth_user_id: authUserId })
        .eq('id', repData.id);
    }

    type NestedRepRow = {
      id: string;
      username?: string;
      full_name: string;
      roll_number: string;
      email: string;
      phone?: string;
      avatar_url?: string;
      auth_user_id?: string;
    };
    type NestedClassRow = {
      id: string;
      class_code: string;
      department: string;
      semester: string;
      section: string;
      academic_year: string;
      total_students: number;
      class_join_code: string;
      class_reps?: Array<{ slot: RepSlot; representative: NestedRepRow | null }>;
    };
    type NestedAssignmentRow = {
      slot: RepSlot;
      class: NestedClassRow | null;
    };

    const assignments = (repData.assignments as unknown as NestedAssignmentRow[]) || [];
    const primaryAssignment = assignments[0];

    if (!primaryAssignment || !primaryAssignment.class) {
      return {
        authorized: false,
        representative: null,
        coRepresentative: null,
        classProfile: null,
        error: 'Representative account found, but not currently assigned to any active class.',
      };
    }

    const currentSlot: RepSlot = primaryAssignment.slot;
    const classData = primaryAssignment.class;
    const allClassReps = classData.class_reps || [];

    const currentRepObj: Representative = {
      id: repData.id,
      username: repData.username,
      fullName: repData.full_name,
      rollNumber: repData.roll_number,
      email: repData.email,
      phone: repData.phone || '',
      slot: currentSlot,
      avatarInitials: getInitials(repData.full_name),
      avatarUrl: repData.avatar_url,
      lastActive: 'Active now',
      isOnline: true,
      authUserId: repData.auth_user_id,
    };

    let coRepObj: Representative | null = null;
    for (const item of allClassReps) {
      const rep = item.representative;
      if (rep && rep.id !== repData.id) {
        coRepObj = {
          id: rep.id,
          username: rep.username,
          fullName: rep.full_name,
          rollNumber: rep.roll_number,
          email: rep.email,
          phone: rep.phone || '',
          slot: item.slot,
          avatarInitials: getInitials(rep.full_name),
          avatarUrl: rep.avatar_url,
          lastActive: 'Connected',
          isOnline: true,
          authUserId: rep.auth_user_id,
        };
        break;
      }
    }

    if (!coRepObj) {
      const otherSlot: RepSlot = currentSlot === 'Primary Rep' ? 'Co-Rep' : 'Primary Rep';
      coRepObj = {
        id: 'unassigned-corep',
        username: '',
        fullName: 'Unassigned (Awaiting Co-Rep)',
        rollNumber: '—',
        email: '—',
        phone: '',
        slot: otherSlot,
        avatarInitials: 'CR',
        lastActive: 'Awaiting appointment',
        isOnline: false,
      };
    }

    const repsTuple: [Representative, Representative] =
      currentSlot === 'Primary Rep'
        ? [currentRepObj, coRepObj]
        : [coRepObj, currentRepObj];

    const classProfile: ClassProfile = {
      id: classData.id,
      classCode: classData.class_code,
      department: classData.department,
      semester: classData.semester,
      section: classData.section,
      academicYear: classData.academic_year,
      totalStudents: classData.total_students,
      classJoinCode: classData.class_join_code,
      representatives: repsTuple,
    };

    return {
      authorized: true,
      representative: currentRepObj,
      coRepresentative: coRepObj,
      classProfile,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown authorization error';
    return {
      authorized: false,
      representative: null,
      coRepresentative: null,
      classProfile: null,
      error: message,
    };
  }
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return 'CR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Resolves an authorized admin's email from their separate admin username.
 */
export async function resolveAdminEmailFromUsername(username: string): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) {
    return null;
  }

  const cleanUsername = username.trim().toLowerCase();
  if (!cleanUsername) return null;
  if (cleanUsername.includes('@')) {
    return cleanUsername;
  }

  const cached = getCachedResolvedEmail(adminEmailCache, cleanUsername);
  if (cached) {
    return cached;
  }

  try {
    const { data: rpcEmail, error: rpcError } = await supabase.rpc(
      'get_admin_email_by_username',
      { p_username: cleanUsername }
    );
    if (!rpcError && rpcEmail) {
      const email = rpcEmail as string;
      adminEmailCache.set(cleanUsername, { email, cachedAt: Date.now() });
      return email;
    }

    if (isSafeQueryIdentifier(cleanUsername)) {
      const { data: adminByUser, error: userErr } = await supabase
        .from('admins')
        .select('email')
        .ilike('username', cleanUsername)
        .maybeSingle();

      if (!userErr && adminByUser?.email) {
        adminEmailCache.set(cleanUsername, { email: adminByUser.email, cachedAt: Date.now() });
        return adminByUser.email;
      }

      const { data: adminByEmail, error: emailErr } = await supabase
        .from('admins')
        .select('email')
        .ilike('email', cleanUsername)
        .maybeSingle();

      if (!emailErr && adminByEmail?.email) {
        adminEmailCache.set(cleanUsername, { email: adminByEmail.email, cachedAt: Date.now() });
        return adminByEmail.email;
      }
    }
  } catch (err) {
    console.warn('Admin username resolution error:', err);
  }

  return null;
}

/**
 * Signs in an administrator via Supabase Auth using separate admin username & password.
 */
export async function signInAdminWithUsername(username: string, password: string) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured. Admin login requires a live Supabase connection.');
  }

  const cleanUsername = username.trim();
  if (!cleanUsername) {
    throw new Error('Please enter your admin username.');
  }
  if (!password) {
    throw new Error('Please enter your admin password.');
  }

  const resolvedEmail = await resolveAdminEmailFromUsername(cleanUsername);
  if (!resolvedEmail) {
    throw new Error('Invalid admin username or password.');
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: resolvedEmail,
    password,
  });

  if (error) {
    adminEmailCache.delete(cleanUsername.toLowerCase());
    if (/email\s*not\s*confirmed/i.test(error.message)) {
      throw new Error(
        'Admin email is not confirmed in Supabase Auth. Confirm the user in Authentication → Users.'
      );
    }
    throw new Error('Invalid admin username or password.');
  }

  return data;
}

/**
 * Verifies whether the authenticated Supabase user exists in public.admins (enforced by RLS).
 */
export async function fetchAdminProfile(
  userEmail: string,
  authUserId?: string
): Promise<AdminAuthResult> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      authorized: false,
      adminProfile: null,
      error: 'Supabase client is not configured.',
    };
  }

  try {
    let adminQuery = authUserId
      ? await supabase
          .from('admins')
          .select('id, username, full_name, email, auth_user_id')
          .eq('auth_user_id', authUserId)
          .maybeSingle()
      : { data: null, error: null };

    if (!adminQuery.data && !adminQuery.error) {
      adminQuery = await supabase
        .from('admins')
        .select('id, username, full_name, email, auth_user_id')
        .ilike('email', userEmail)
        .maybeSingle();
    }

    const { data: adminData, error: adminError } = adminQuery;

    if (adminError || !adminData) {
      return {
        authorized: false,
        adminProfile: null,
        error: 'Access restricted: This account is not an authorized Repz administrator.',
      };
    }

    if (authUserId && adminData.auth_user_id !== authUserId) {
      void supabase
        .from('admins')
        .update({ auth_user_id: authUserId })
        .eq('id', adminData.id);
    }

    return {
      authorized: true,
      adminProfile: {
        id: adminData.id,
        username: adminData.username,
        fullName: adminData.full_name,
        email: adminData.email,
        authUserId: adminData.auth_user_id,
      },
    };
  } catch (err: unknown) {
    return {
      authorized: false,
      adminProfile: null,
      error: err instanceof Error ? err.message : 'Admin authorization error.',
    };
  }
}
