// API client for the admin site. Same backend and session handling as the
// provider portal; every /api/admin/* route is checked server-side (verifyAdmin).
export const API_BASE = import.meta.env.DEV
  ? ''
  : 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

const TOKEN_KEY = 'ap_admin_token';
const REFRESH_KEY = 'ap_admin_refresh';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export function setSession(token: string, refreshToken?: string) {
  localStorage.setItem(TOKEN_KEY, token);
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
}
export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

/** Thrown when the signed-in account is valid but is not an admin. */
export class NotAdminError extends Error {}
/** Thrown when the session is gone and could not be refreshed. */
export class SessionExpiredError extends Error {}

export async function apiLogin(email: string, password: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) throw new Error(data.error || 'Could not sign in. Please check your email and password.');
  setSession(data.token, data.refreshToken);
}

let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  const rt = localStorage.getItem(REFRESH_KEY);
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
        if (data.token) { setSession(data.token, data.refreshToken); return true; }
        return false;
      } catch {
        return false;
      } finally {
        setTimeout(() => { refreshing = null; }, 0);
      }
    })();
  }
  return refreshing;
}

async function request<T = any>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
      Authorization: `Bearer ${getToken() || ''}`,
    },
  });
  if (res.status === 401) {
    if (!retried && (await tryRefresh())) return request<T>(path, init, true);
    clearSession();
    throw new SessionExpiredError('Your session expired. Please sign in again.');
  }
  if (res.status === 403) throw new NotAdminError('This account does not have admin access.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data as T;
}

// ── Types (fields the backend is known to store; anything else shows under "More details") ──
export interface Submission {
  id: string; providerName: string; providerType?: string; specialty?: string; state?: string;
  phone?: string; website?: string; description?: string; submittedBy?: string;
  submittedAt?: string; status: 'pending_review' | 'approved' | 'declined'; [k: string]: any;
}
export interface Provider {
  id: string; providerName?: string; practiceName?: string; specialty?: string; state?: string;
  userEmail?: string; verificationStatus?: string; openToConnect?: boolean; registeredAt?: string; [k: string]: any;
}
export interface Claim { id: string; status?: string; [k: string]: any }
export interface Report {
  id: string; type: 'post' | 'comment'; contentId: string; postId?: string | null;
  status?: 'open' | 'resolved' | 'dismissed'; reason?: string; reportedAt?: string;
  snapshot?: { postId?: string; title?: string; body?: string; authorDisplay?: string } | null;
}
export interface ForumPost { id: string; title?: string; body?: string; authorDisplay?: string; createdAt?: string }

export interface AdminData {
  submissions: Submission[]; providers: Provider[]; claims: Claim[]; reports: Report[]; posts: ForumPost[];
}

/** Load everything the dashboard shows. Throws NotAdminError / SessionExpiredError. */
export async function loadAll(): Promise<AdminData> {
  // Run the admin-gated call first so a non-admin gets one clear answer.
  const sub = await request<{ submissions: Submission[] }>('/api/admin/submissions');
  const [prv, clm, rpt, pst] = await Promise.all([
    request<{ providers: Provider[] }>('/api/admin/providers'),
    request<{ claims: Claim[] }>('/api/admin/providers/claims'),
    request<{ reports: Report[] }>('/api/admin/forum-reports'),
    request<{ posts: ForumPost[] }>('/api/admin/forum-posts'),
  ]);
  return {
    submissions: sub.submissions || [], providers: prv.providers || [], claims: clm.claims || [],
    reports: rpt.reports || [], posts: pst.posts || [],
  };
}

const put = (path: string, body: unknown) => request(path, { method: 'PUT', body: JSON.stringify(body) });

export const reviewSubmission = (id: string, status: 'approved' | 'declined') =>
  put(`/api/admin/submissions/${encodeURIComponent(id)}`, { status });
export const verifyProvider = (id: string, verificationStatus: 'verified' | 'rejected') =>
  put(`/api/admin/providers/${encodeURIComponent(id)}/verify`, { verificationStatus });
export const reviewClaim = (id: string, status: 'approved' | 'denied') =>
  put(`/api/admin/providers/claims/${encodeURIComponent(id)}`, { status });
export const setReportStatus = (id: string, status: 'open' | 'resolved' | 'dismissed') =>
  put(`/api/admin/forum-reports/${encodeURIComponent(id)}`, { status });
export const deletePost = (postId: string) =>
  request(`/api/admin/forum-posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
export const deleteComment = (postId: string, commentId: string) =>
  request(`/api/admin/forum-comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}`, { method: 'DELETE' });
