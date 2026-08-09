/**
 * api.ts
 *
 * Shared REST client for the Autism Pathways backend.
 * All provider endpoints now point to the Lambda for reliability.
 *
 * All calls are fire-and-forget safe — errors are caught and logged,
 * never thrown to the caller, so the app never crashes on network issues.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getValidToken } from './useAuth';

export const AP_API_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

// ── Device ID ─────────────────────────────────────────────────────────────────
// A stable random ID generated once and persisted to AsyncStorage.
// Used to identify this device's provider profile in the backend.
let _deviceId: string | null = null;

export async function getDeviceId(): Promise<string> {
  if (_deviceId) return _deviceId;
  const stored = await AsyncStorage.getItem('ap_device_id');
  if (stored) {
    _deviceId = stored;
    return stored;
  }
  // Generate a new one
  const id = `ap_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  await AsyncStorage.setItem('ap_device_id', id);
  _deviceId = id;
  return id;
}

// ── Provider registration ─────────────────────────────────────────────────────
export interface ProviderRegistrationPayload {
  providerName: string;
  practiceName?: string | null;
  specialty: string;
  state?: string | null;
  city?: string | null;
  county?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  openToConnect?: boolean;
  acceptingNew?: boolean;
  medicaidAccepted?: boolean;
  telehealth?: boolean;
  bio?: string | null;
  tags?: string[];
  npiNumber?: string | null;
  einNumber?: string | null;
  credentialPhotoUrl?: string | null;
  logoUrl?: string | null;
  hoursText?: string | null;
  agesServed?: string | null;
  languages?: string[];
  insurances?: string[];
}

export async function registerProviderProfile(payload: ProviderRegistrationPayload): Promise<void> {
  try {
    const deviceId = await getDeviceId();
    const token = await getValidToken();
    const res = await fetch(`${AP_API_BASE}/api/providers/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ ...payload, deviceId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.warn('[API] Provider register failed:', err);
    }
  } catch (e) {
    console.warn('[API] Provider register error:', e);
  }
}

// ── Provider logo upload ──────────────────────────────────────────────────────
// Uploads a local image to the public assets bucket and returns its public URL.
export async function uploadProviderLogo(localUri: string, mimeType: string): Promise<string | null> {
  try {
    const token = await getValidToken();
    if (!token) return null;
    const res = await fetch(`${AP_API_BASE}/api/providers/logo-upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ mimeType }),
    });
    if (!res.ok) return null;
    const { uploadUrl, publicUrl } = await res.json();
    if (!uploadUrl || !publicUrl) return null;
    const blob = await (await fetch(localUri)).blob();
    const put = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: blob });
    if (!put.ok) return null;
    return publicUrl as string;
  } catch (e) {
    console.warn('[API] uploadProviderLogo error:', e);
    return null;
  }
}

// ── Availability toggle ───────────────────────────────────────────────────────
export async function setProviderAvailability(openToConnect: boolean): Promise<void> {
  try {
    const deviceId = await getDeviceId();
    const token = await getValidToken();
    const res = await fetch(`${AP_API_BASE}/api/providers/availability`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ deviceId, openToConnect }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.warn('[API] Availability update failed:', err);
    }
  } catch (e) {
    console.warn('[API] Availability update error:', e);
  }
}

// ── Live provider directory ───────────────────────────────────────────────────
export interface LiveProvider {
  id: string | number;
  deviceId?: string;
  submissionId?: string;
  providerName: string;
  practiceName: string | null;
  specialty: string;
  state: string | null;
  city: string | null;
  county: string | null;
  phone?: string | null;
  website?: string | null;
  logoUrl?: string | null;
  hoursText?: string | null;
  agesServed?: string | null;
  languages?: string[];
  insurances?: string[];
  acceptingNew: boolean;
  medicaidAccepted: boolean;
  telehealth: boolean;
  bio: string | null;
  tags: string[];
  lastSeenAt: string | null;
  openToConnect: boolean;
  verificationStatus?: string;
  source?: 'self_registered' | 'admin_approved';
}

export interface LiveProvidersResponse {
  openToConnect: LiveProvider[];
  adminApproved: LiveProvider[];
}

export async function fetchLiveProviders(
  state?: string,
  specialty?: string
): Promise<LiveProvidersResponse> {
  try {
    const params = new URLSearchParams();
    if (state && state !== 'ALL') params.set('state', state);
    if (specialty && specialty !== 'All') params.set('specialty', specialty);
    params.set('audience', 'autism'); // Autism Pathways shows autism-tagged providers
    const url = `${AP_API_BASE}/api/providers/available${params.toString() ? '?' + params.toString() : ''}`;
    const res = await fetch(url);
    if (!res.ok) return { openToConnect: [], adminApproved: [] };
    const data = await res.json();
    // Handle both old array format (legacy) and new object format
    if (Array.isArray(data)) {
      // Legacy: split by openToConnect flag
      return {
        openToConnect: data.filter((p: LiveProvider) => p.openToConnect),
        adminApproved: data.filter((p: LiveProvider) => !p.openToConnect),
      };
    }
    return {
      openToConnect: data.openToConnect || [],
      adminApproved: data.adminApproved || [],
    };
  } catch (e) {
    console.warn('[API] Fetch live providers error:', e);
    return { openToConnect: [], adminApproved: [] };
  }
}

// ── Provider directory search (for claim flow) ──────────────────────────────────────────────
export interface DirectorySearchResult {
  id: string;
  name: string;
  specialty: string;
  state: string;
  city: string;
  phone: string;
  website: string;
}

export async function searchProviderListings(query: string): Promise<DirectorySearchResult[]> {
  try {
    const res = await fetch(`${AP_API_BASE}/api/providers/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.results || [];
  } catch (e) {
    console.warn('[API] Provider search error:', e);
    return [];
  }
}

export async function claimProviderProfile(payload: {
  listingId: string;
  listingName: string;
  verificationInfo: string;
  claimantEmail?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const token = await getValidToken();
    const res = await fetch(`${AP_API_BASE}/api/providers/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data.error || 'Failed to submit claim.' };
    return { success: true };
  } catch (e) {
    console.warn('[API] Claim provider error:', e);
    return { success: false, error: 'Network error. Please try again.' };
  }
}

// ── Push token registration ───────────────────────────────────────────────────
// Registers the user's Expo push token with the backend so they can receive
// push notifications (e.g., when a connection request is received/accepted).
export async function registerPushToken(pushToken: string): Promise<void> {
  try {
    const token = await getValidToken();
    if (!token) return;
    await fetch(`${AP_API_BASE}/api/push/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ pushToken }),
    });
  } catch (e) {
    console.warn('[API] registerPushToken error:', e);
  }
}
