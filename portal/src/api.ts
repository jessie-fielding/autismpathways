// Shared API client for the provider portal.
// In dev, use a relative base so requests go through the Vite proxy (avoids
// sandboxed-browser network limits). In production builds, hit the Lambda directly.
export const API_BASE = import.meta.env.DEV
  ? ''
  : 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

const TOKEN_KEY = 'ap_portal_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export interface Me {
  sub?: string;
  email?: string;
  givenName?: string;
  familyName?: string;
  isPremium?: boolean;
}

export async function apiLogin(email: string, password: string): Promise<{ token: string }> {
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
): Promise<{ token: string }> {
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
  const res = await fetch(`${API_BASE}/api/auth/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken() || ''}` },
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

export async function apiGet<T = any>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${getToken() || ''}` },
  });
  if (res.status === 401) {
    clearToken();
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
  verificationStatus?: string;
  audiences?: string[]; // which apps this provider appears in: autism | disability | adult
}

export async function getProviderMe(): Promise<ProviderProfile | null> {
  const d = await apiGet<{ provider: ProviderProfile | null }>('/api/providers/me');
  return d.provider;
}

export async function saveProvider(payload: ProviderProfile): Promise<void> {
  const res = await fetch(`${API_BASE}/api/providers/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken() || ''}` },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.error || 'Could not save your listing. Please try again.');
  }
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
  const res = await fetch(`${API_BASE}/api/connections/respond`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken() || ''}` },
    body: JSON.stringify({ requestId, providerId, status, denialReason }),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.error || 'Could not update the request. Please try again.');
  }
}
