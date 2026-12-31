import { createClient } from '@supabase/supabase-js';
import type { AuthOtpResponse } from '@supabase/supabase-js';
import { normalizeRedirectPath, DEFAULT_REDIRECT } from './redirect';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY env vars');
}

/**
 * Primary client. Persists the session, so once a user is authenticated its JWT
 * rides on every request (role `authenticated`). Used by the cockpit (agency)
 * and by authenticated creator-own reads on /my.
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey);

/**
 * Session-less anonymous client (role `anon`).
 *
 * Public template reads and the public invite-creation RPC still use this
 * session-less client. Assessment submit, invite lookup, report lookup, and
 * public engagement writes go through Worker `/api/public/*` routes instead.
 *
 * It never reads or writes the authenticated session (separate storageKey +
 * persistSession disabled), so it can never accidentally carry a creator JWT.
 */
export const publicSupabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    storageKey: 'findyourvertical.public.anon',
  },
});

// ── Safe internal redirect handling ─────────────────────────────────────────
// Allow-listing lives in ./redirect (pure + independently testable). Re-exported
// so existing call sites keep importing it from '@/lib/supabase'.
export { normalizeRedirectPath };
const AUTH_REDIRECT_KEY = 'findyourvertical.auth.redirectPath';

/** @deprecated use normalizeRedirectPath. Kept for call-site compatibility. */
export function normalizeCockpitPath(path: string | null | undefined): string {
  return normalizeRedirectPath(path, '/cockpit');
}

/** The path the user is currently on (hash route), validated to an allowed destination. */
export function getRequestedRedirectPath(fallback: string = DEFAULT_REDIRECT): string {
  const hashPath = window.location.hash.replace(/^#/, '');
  const routePath = hashPath.startsWith('/') ? hashPath : window.location.pathname;
  return normalizeRedirectPath(routePath || fallback, fallback);
}

export function storeAuthRedirectPath(path: string) {
  window.sessionStorage.setItem(AUTH_REDIRECT_KEY, normalizeRedirectPath(path));
}

export function consumeAuthRedirectPath(): string | null {
  const path = window.sessionStorage.getItem(AUTH_REDIRECT_KEY);
  window.sessionStorage.removeItem(AUTH_REDIRECT_KEY);
  return path ? normalizeRedirectPath(path) : null;
}

export function getStoredAuthRedirectPath(): string | null {
  const path = window.sessionStorage.getItem(AUTH_REDIRECT_KEY);
  return path ? normalizeRedirectPath(path) : null;
}

export function authCallbackUrl(path = getRequestedRedirectPath()): string {
  const destination = normalizeRedirectPath(path);
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`;
}

/**
 * Send a magic link. `shouldCreateUser: false` is intentional — accounts are
 * pre-provisioned (agency operators, and creators such as Emma). We never open
 * self-signup here. Works for both cockpit (`/cockpit`) and creator (`/my`)
 * destinations via the validated redirect path.
 */
export async function signInWithOtp(
  email: string,
  redirectPath = getRequestedRedirectPath()
): Promise<AuthOtpResponse> {
  const destination = normalizeRedirectPath(redirectPath);
  storeAuthRedirectPath(destination);

  const response = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: authCallbackUrl(destination),
      shouldCreateUser: false,
    },
  });

  return response;
}

export async function signOut() {
  return supabase.auth.signOut();
}

export async function getSession() {
  return supabase.auth.getSession();
}

/** Whether the current authenticated user is an agency/cockpit operator. */
export async function checkIsAgency(): Promise<boolean> {
  const { data, error } = await supabase.rpc('is_agency');
  if (error) throw error;
  return data === true;
}

/**
 * Thin identity helpers over the existing allowlist model — they add NO new
 * role column and do not replace is_agency(). `isAgencyAdmin()` is an alias for
 * the agency allowlist check; `isCreator()` is an authenticated non-agency user
 * with a linked creator profile (current_creator_profile_id()).
 */
export async function isAgencyAdmin(): Promise<boolean> {
  return checkIsAgency();
}

export async function isCreator(): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return false;
  if (await checkIsAgency()) return false;
  const { data, error } = await supabase.rpc('current_creator_profile_id');
  if (error) return false;
  return typeof data === 'string' && data.length > 0;
}
