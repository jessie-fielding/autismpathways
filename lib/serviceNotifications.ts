/**
 * Services Tracker — push notification scheduling
 *
 * Handles:
 *   - Standard reminders: 1 day before, 1 hour before, 30 min before
 *   - "Leave reminder": calculates drive time from a starting address to the
 *     service address using the Google Maps Directions API, then schedules a
 *     departure notification = appointment time − travel time − 5 min buffer.
 *
 * All notification IDs are persisted in AsyncStorage under a per-service key
 * so they can be cancelled when the service is edited or deleted.
 *
 * NOTE: The travel-time calculation is done at schedule time (not real-time).
 *       The notification body includes the estimated drive time so the user
 *       knows what assumption was made.
 */

import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';

// ─── Types ────────────────────────────────────────────────────────────────────

export type ReminderOption = '1day' | '1hour' | '30min' | 'leave';

export interface ScheduleRemindersParams {
  serviceId: string;
  serviceName: string;         // e.g. "ABA Therapy at Bright Futures"
  serviceAddress?: string;     // destination address
  startingAddress?: string;    // user's home / starting address (for leave reminder)
  /** Next upcoming appointment as a JS Date */
  appointmentDate: Date;
  reminders: ReminderOption[];
}

// ─── Storage keys ────────────────────────────────────────────────────────────

const storageKey = (serviceId: string) => `ap_svc_notif_ids_${serviceId}`;
// Records the appointment time (ms) the currently-scheduled reminders were armed
// for, so the app-open refresh can skip services that are already up to date.
const armedKey = (serviceId: string) => `ap_svc_notif_armed_${serviceId}`;
// Mirror of the services tracker screen's AsyncStorage key.
const SERVICES_STORAGE_KEY = 'ap_services_tracker_v2';

// Plain (emoji-free) labels for building reminder titles. The services tracker
// screen's SERVICE_TYPES list is the source of truth for the picker UI; these
// mirror its labels for the "Other" fallback and notification copy.
const SERVICE_TYPE_LABELS: Record<string, string> = {
  ABA: 'ABA Therapy',
  Speech: 'Speech Therapy',
  OT: 'Occupational Therapy',
  PT: 'Physical Therapy',
  Feeding: 'Feeding Therapy',
  Behavioral: 'Behavioral Support',
  'Personal Care': 'Personal Care / PCA',
  Respite: 'Respite Care',
  'Social Skills': 'Social Skills Group',
  'Music/Art': 'Music / Art Therapy',
  Vision: 'Vision Therapy',
};

/** Build the reminder title for a service, e.g. "ABA Therapy – Bright Futures". */
export function serviceReminderName(svc: {
  type: string;
  customType?: string;
  providerName: string;
}): string {
  const label =
    svc.type === 'Other' && svc.customType
      ? svc.customType
      : SERVICE_TYPE_LABELS[svc.type] ?? svc.type;
  return `${label} – ${svc.providerName}`;
}

// ─── Permission helper ────────────────────────────────────────────────────────

export async function requestNotificationPermission(): Promise<boolean> {
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

// ─── Travel time via Google Maps Directions ───────────────────────────────────
// Uses the Manus Maps proxy — no API key needed on the client.

async function fetchDriveMinutes(
  origin: string,
  destination: string,
): Promise<number | null> {
  try {
    const encoded = (s: string) => encodeURIComponent(s);
    const url =
      `https://maps.googleapis.com/maps/api/directions/json` +
      `?origin=${encoded(origin)}&destination=${encoded(destination)}&mode=driving`;

    // Use the Manus Maps proxy
    const proxyUrl = `/api/maps-proxy?url=${encodeURIComponent(url)}`;
    const res = await fetch(proxyUrl);
    if (!res.ok) return null;
    const data = await res.json();
    const leg = data?.routes?.[0]?.legs?.[0];
    if (!leg) return null;
    return Math.ceil(leg.duration.value / 60); // seconds → minutes, rounded up
  } catch {
    return null;
  }
}

// ─── Schedule all reminders for a service ────────────────────────────────────

export async function scheduleServiceReminders(
  params: ScheduleRemindersParams,
): Promise<void> {
  const granted = await requestNotificationPermission();
  if (!granted) return;

  // Cancel any existing notifications for this service first
  await cancelServiceReminders(params.serviceId);

  const ids: string[] = [];
  const { appointmentDate, serviceName, reminders } = params;

  for (const reminder of reminders) {
    let fireDate: Date | null = null;
    let title = '';
    let body = '';

    if (reminder === '1day') {
      fireDate = new Date(appointmentDate.getTime() - 24 * 60 * 60 * 1000);
      title = `📅 Tomorrow: ${serviceName}`;
      body = `Your appointment is tomorrow at ${formatTime(appointmentDate)}.${params.serviceAddress ? ` 📍 ${params.serviceAddress}` : ''}`;
    } else if (reminder === '1hour') {
      fireDate = new Date(appointmentDate.getTime() - 60 * 60 * 1000);
      title = `⏰ 1 hour: ${serviceName}`;
      body = `Your appointment starts in 1 hour at ${formatTime(appointmentDate)}.${params.serviceAddress ? ` 📍 ${params.serviceAddress}` : ''}`;
    } else if (reminder === '30min') {
      fireDate = new Date(appointmentDate.getTime() - 30 * 60 * 1000);
      title = `⏰ 30 minutes: ${serviceName}`;
      body = `Your appointment starts in 30 minutes at ${formatTime(appointmentDate)}.${params.serviceAddress ? ` 📍 ${params.serviceAddress}` : ''}`;
    } else if (reminder === 'leave') {
      // Calculate drive time if both addresses provided
      let driveMinutes = 20; // default fallback
      let driveNote = '(estimated 20 min drive)';

      if (params.startingAddress && params.serviceAddress) {
        const fetched = await fetchDriveMinutes(
          params.startingAddress,
          params.serviceAddress,
        );
        if (fetched !== null) {
          driveMinutes = fetched;
          driveNote = `(~${fetched} min drive)`;
        }
      }

      // Leave time = appointment − drive time − 5 min buffer
      const leaveMs = appointmentDate.getTime() - (driveMinutes + 5) * 60 * 1000;
      fireDate = new Date(leaveMs);
      title = `🚗 Time to leave for ${serviceName}`;
      body = `Leave now to arrive on time at ${formatTime(appointmentDate)} ${driveNote}.${params.serviceAddress ? ` 📍 ${params.serviceAddress}` : ''}`;
    }

    if (!fireDate || fireDate.getTime() <= Date.now()) continue;

    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          data: { serviceId: params.serviceId, route: '/services-tracker' },
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: fireDate,
        },
      });
      ids.push(id);
    } catch (e) {
      console.warn('[ServiceNotifications] Failed to schedule:', reminder, e);
    }
  }

  // Persist IDs for later cancellation, and record which appointment these
  // reminders are armed for (used by refreshServiceRemindersOnAppOpen).
  await AsyncStorage.setItem(storageKey(params.serviceId), JSON.stringify(ids));
  await AsyncStorage.setItem(
    armedKey(params.serviceId),
    String(appointmentDate.getTime()),
  );
}

// ─── Cancel all reminders for a service ──────────────────────────────────────

export async function cancelServiceReminders(serviceId: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(serviceId));
    if (!raw) return;
    const ids: string[] = JSON.parse(raw);
    await Promise.all(
      ids.map((id) =>
        Notifications.cancelScheduledNotificationAsync(id).catch(() => {}),
      ),
    );
    await AsyncStorage.removeItem(storageKey(serviceId));
    await AsyncStorage.removeItem(armedKey(serviceId));
  } catch (e) {
    console.warn('[ServiceNotifications] Failed to cancel:', e);
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * Given a service's schedule, compute the next upcoming appointment Date.
 * Returns null if no upcoming appointment can be determined.
 */
export function nextAppointmentDate(
  scheduleMode: 'weekly' | 'biweekly' | 'occasional',
  scheduleDays: number[],   // 0=Sun … 6=Sat for weekly/biweekly
  scheduleTime: string,     // "HH:MM" 24h — legacy / same-time-for-all fallback
  occasionalDate?: string,  // "YYYY-MM-DD" for occasional
  scheduleTimes?: Record<number, string>, // per-day "HH:MM" keyed by day-of-week
): Date | null {
  if (scheduleMode === 'occasional') {
    if (!occasionalDate) return null;
    const [y, m, d] = occasionalDate.split('-').map(Number);
    const [hStr, minStr] = scheduleTime.split(':');
    const date = new Date(y, m - 1, d, Number(hStr), Number(minStr));
    return date > new Date() ? date : null;
  }

  if (!scheduleDays.length || !scheduleTime) return null;

  const now = new Date();
  // Per-day times only apply when the service runs on more than one day — a
  // single-day service always uses the global scheduleTime (mirrors the editor).
  const usePerDay = scheduleDays.length > 1;

  // Find the next occurrence among the scheduled days, honoring the per-day time
  // when one is set (multi-day services can run at a different time each day).
  for (let offset = 0; offset <= 14; offset++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + offset);
    const dow = candidate.getDay();
    if (!scheduleDays.includes(dow)) continue;
    const dayTime = (usePerDay && scheduleTimes && scheduleTimes[dow]) || scheduleTime;
    const [hStr, minStr] = dayTime.split(':');
    candidate.setHours(Number(hStr), Number(minStr), 0, 0);
    if (candidate.getTime() > now.getTime()) {
      return candidate;
    }
  }
  return null;
}

// ─── Re-arm reminders on app open ────────────────────────────────────────────

/**
 * Service reminders are one-shot DATE triggers pointed at the *next* appointment,
 * so once that appointment passes nothing re-schedules the following occurrence —
 * a recurring service would remind exactly once and then go silent until the user
 * re-saves it. Call this on app open to recompute each active service's next
 * appointment and re-arm its reminders.
 *
 * Safe to run on every foreground: scheduleServiceReminders cancels the old
 * notifications first, and we skip any service whose reminders are already armed
 * for its current next appointment (so the "leave" reminder's drive-time fetch
 * doesn't re-run needlessly).
 */
export async function refreshServiceRemindersOnAppOpen(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(SERVICES_STORAGE_KEY);
    if (!raw) return;
    let services: any[];
    try {
      services = JSON.parse(raw);
    } catch {
      return;
    }
    if (!Array.isArray(services)) return;

    for (const svc of services) {
      if (
        !svc ||
        svc.status !== 'active' ||
        !Array.isArray(svc.reminders) ||
        svc.reminders.length === 0
      ) {
        continue;
      }

      const nextDate = nextAppointmentDate(
        svc.scheduleMode,
        svc.scheduleDays || [],
        svc.scheduleTime || '09:00',
        svc.occasionalDate,
        svc.scheduleTimes,
      );
      if (!nextDate) continue;

      // Already armed for this exact appointment — nothing to do.
      const armed = await AsyncStorage.getItem(armedKey(svc.id));
      if (armed && Number(armed) === nextDate.getTime()) continue;

      await scheduleServiceReminders({
        serviceId: svc.id,
        serviceName: serviceReminderName(svc),
        serviceAddress: svc.address,
        startingAddress: svc.startingAddress,
        appointmentDate: nextDate,
        reminders: svc.reminders,
      });
    }
  } catch (e) {
    console.warn('[ServiceNotifications] refresh on app open failed:', e);
  }
}
