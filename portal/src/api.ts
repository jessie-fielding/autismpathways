// Shared API client for the provider portal.
// In dev, use a relative base so requests go through the Vite proxy (avoids
// sandboxed-browser network limits). In production builds, hit the Lambda directly.
export const API_BASE = import.meta.env.DEV
  ? ''
  : 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

const TOKEN_KEY = 'ap_portal_token';
const REFRESH_KEY = 'ap_portal_refresh';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export const getRefreshToken = () => localStorage.getItem(REFRESH_KEY);
export const setRefreshToken = (t: string) => localStorage.setItem(REFRESH_KEY, t);

/** Clear the whole session (both tokens). */
export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export interface Me {
  sub?: string;
  email?: string;
  givenName?: string;
  familyName?: string;
  isPremium?: boolean;
}

interface AuthTokens { token: string; refreshToken?: string; idToken?: string }

export async function apiLogin(email: string, password: string): Promise<AuthTokens> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not sign in. Please check your email and password.');
  return data;
}

export async function apiSignup(
  email: string,
  password: string,
  firstName: string,
  lastName: string,
): Promise<AuthTokens> {
  const res = await fetch(`${API_BASE}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, firstName, lastName }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not create your account. Please try again.');
  return data;
}

export async function apiForgotPassword(email: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not send a reset code. Please try again.');
  }
}

export async function apiConfirmForgotPassword(email: string, code: string, password: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/auth/confirm-forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code, password }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not reset your password. Please try again.');
  }
}

export async function apiChangePassword(oldPassword: string, newPassword: string): Promise<void> {
  const res = await authedFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ oldPassword, newPassword }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not change your password. Please try again.');
  }
}

// Password rule shown to users, matches the Cognito pool policy exactly.
export const PASSWORD_HINT = '8+ characters with an uppercase letter, a lowercase letter, a number, and a symbol';
export function isStrongPassword(pw: string): boolean {
  return pw.length >= 8 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /[0-9]/.test(pw) && /[^A-Za-z0-9]/.test(pw);
}

// ── Session-aware fetch ─────────────────────────────────────────────────────────
// Access tokens live ~1 hour. Rather than let a session silently die (and hit the
// user with a confusing 401 mid-form), if a request comes back 401 we transparently
// refresh the access token with the long-lived refresh token and retry once.
let refreshing: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  const rt = getRefreshToken();
  if (!rt) return false;
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: rt }),
        });
        if (!res.ok) return false;
        const data = await res.json().catch(() => ({}));
        if (data.token) { setToken(data.token); return true; }
        return false;
      } catch {
        return false;
      } finally {
        // allow the next 401 to trigger a fresh refresh
        setTimeout(() => { refreshing = null; }, 0);
      }
    })();
  }
  return refreshing;
}

async function authedFetch(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${getToken() || ''}` },
  });
  if (res.status === 401 && !retried) {
    const ok = await tryRefresh();
    if (ok) return authedFetch(path, init, true);
    clearSession();
  }
  return res;
}

export async function apiGet<T = any>(path: string): Promise<T> {
  const res = await authedFetch(path);
  if (res.status === 401) {
    clearSession();
    throw new Error('Your session expired. Please sign in again.');
  }
  return res.json();
}

export async function getMe(): Promise<Me> {
  return apiGet<Me>('/api/me');
}

// ── Provider listing ──────────────────────────────────────────────────────────
export interface ProviderProfile {
  deviceId?: string | null;
  userSub?: string;
  providerName: string;
  practiceName?: string | null;
  specialty: string;
  state?: string | null;
  city?: string | null;
  county?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  bio?: string | null;
  hoursText?: string | null;
  agesServed?: string | null;
  languages?: string[];
  insurances?: string[];
  acceptingNew?: boolean;
  medicaidAccepted?: boolean;
  telehealth?: boolean;
  openToConnect?: boolean;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  verificationStatus?: string;
  audiences?: string[]; // which apps this provider appears in: autism | disability | adult
}

export async function getProviderMe(): Promise<ProviderProfile | null> {
  const d = await apiGet<{ provider: ProviderProfile | null }>('/api/providers/me');
  return d.provider;
}

export async function saveProvider(payload: ProviderProfile): Promise<void> {
  const res = await authedFetch('/api/providers/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.error || (res.status === 401 ? 'Your session expired. Please sign in again.' : 'Could not save your listing. Please try again.'));
  }
}

// ── Listing photos ────────────────────────────────────────────────────────────
// Asks the backend for a one-time upload link, sends the file straight to
// storage, and returns the public address to save on the listing.
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export async function uploadListingPhoto(file: File, kind: 'logo' | 'banner'): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Please choose a JPG, PNG or WebP image.');
  if (file.size > MAX_PHOTO_BYTES) throw new Error('That image is over 5 MB. Please choose a smaller one.');
  const res = await authedFetch('/api/providers/logo-upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contentType: file.type, kind }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.uploadUrl || !data.publicUrl) {
    throw new Error(data.error || (res.status === 401 ? 'Your session expired. Please sign in again.' : 'Could not start the upload. Please try again.'));
  }
  const put = await fetch(data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
  if (!put.ok) throw new Error('The upload did not finish. Please try again.');
  return data.publicUrl as string;
}

// ── Connection requests (warm intake leads) ───────────────────────────────────
export interface ConnectionRequest {
  id: string;
  requesterName: string;
  senderEmail?: string | null;    // revealed only after accepting
  requesterPhone?: string | null; // revealed only after accepting
  insurance?: string | null;
  hasMedicaid?: boolean | null;
  okOutOfPocket?: boolean | null;
  message?: string;
  status: 'pending' | 'accepted' | 'declined' | string;
  createdAt: string;
}

export async function getReceivedRequests(providerId: string): Promise<ConnectionRequest[]> {
  const d = await apiGet<ConnectionRequest[]>(`/api/connections/received?providerId=${encodeURIComponent(providerId)}`);
  return Array.isArray(d) ? d : [];
}

export async function respondToRequest(
  requestId: string,
  providerId: string,
  status: 'accepted' | 'declined',
  denialReason?: string,
): Promise<void> {
  const res = await authedFetch('/api/connections/respond', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId, providerId, status, denialReason }),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.error || 'Could not update the request. Please try again.');
  }
}
