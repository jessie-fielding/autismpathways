/**
 * useNotifications
 *
 * Handles:
 * - Requesting push notification permissions on first launch
 * - Storing the Expo push token in AsyncStorage
 * - Scheduling / cancelling local notifications for each of the 4 toggle types
 * - Providing a `scheduleAll` helper called by Settings when a toggle changes
 *
 * Usage:
 *   const { requestPermission, scheduleAll, cancelAll } = useNotifications();
 *
 * NOTE: Expo Notifications requires the `expo-notifications` package.
 * Install: npx expo install expo-notifications
 * Also add to app.json plugins:
 *   ["expo-notifications", { "icon": "./assets/images/notification-icon.png", "color": "#7C5CBF" }]
 */

import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// ── Conditional import so the app doesn't crash if expo-notifications isn't installed yet ──
let Notifications: typeof import('expo-notifications') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  Notifications = require('expo-notifications');
} catch {
  // expo-notifications not installed — notifications will be silently disabled
}

// ── Storage keys ──────────────────────────────────────────────────────────────
const KEY_PUSH_TOKEN        = 'ap_push_token';
const KEY_PERM_ASKED        = 'ap_notif_permission_asked';
const KEY_LAST_OPEN_DATE    = 'ap_last_open_date';

// ── Notification identifiers (must be stable so we can cancel by id) ────────────
export const NOTIF_IDS = {
  APPEAL:        'ap-notif-appeal',
  APPOINTMENT:   'ap-notif-appointment',
  WEEKLY:        'ap-notif-weekly',
  WAIVER:        'ap-notif-waiver',
  DAILY_OBS:     'ap-notif-daily-obs',
} as const;

// ── Daily observation prompt messages (rotate by day of week) ────────────────
const DAILY_OBS_MESSAGES = [
  { title: '📓 How was today?', body: "Jot down something you noticed about your child today — even one line helps track progress over time." },
  { title: '✏️ Quick observation?', body: "Did anything stand out today? Log it in Autism Pathways — it only takes 30 seconds." },
  { title: '🧠 What did you notice today?', body: "Small observations add up. Tap to log a note about your child's day." },
  { title: '📋 Daily log reminder', body: "Tracking patterns helps at IEP meetings and evaluations. Add today's observation now." },
  { title: '💜 You’re doing great', body: "Take 30 seconds to log something you noticed today — future you will thank you." },
  { title: '🌟 One thing from today?', body: "Log a quick observation — a win, a challenge, or anything worth remembering." },
  { title: '📓 End-of-day check-in', body: "Before the day slips away — tap to log an observation about your child." },
];

/**
 * Re-establish the repeating reminders (daily observation, weekly check-in,
 * annual waiver) from the user's stored settings — WITHOUT cancelling
 * date-specific appointment/appeal reminders.
 *
 * Each reminder is scheduled by a STABLE identifier, so scheduling it again is
 * an idempotent replace. This is the self-heal for a subtle Expo behaviour:
 * cancelling a *repeating* notification (which the suppress-on-open logic below
 * does for "today") cancels the ENTIRE weekly series for that weekday, not just
 * today's instance — and nothing else re-schedules it except a manual Settings
 * visit. Running this on every app open restores the series so it never drains
 * to silence.
 */
export async function rescheduleRepeatingRemindersFromStorage(): Promise<void> {
  let Notifs: typeof import('expo-notifications') | null = null;
  try { Notifs = require('expo-notifications'); } catch { return; }
  if (!Notifs || Platform.OS === 'web') return;

  const { status } = await Notifs.getPermissionsAsync();
  if (status !== 'granted') return;

  // Stored as 'true'/'false' by Settings; default ON to match Settings defaults.
  const read = async (k: string) => {
    const v = await AsyncStorage.getItem(k);
    return v === null ? true : v === 'true';
  };
  const [dailyObs, weekly, waiver] = await Promise.all([
    read('ap_notification_daily_obs'),
    read('ap_notification_weekly'),
    read('ap_notification_waiver'),
  ]);

  // Weekly check-in — Sunday 9am
  if (weekly) {
    await Notifs.scheduleNotificationAsync({
      identifier: NOTIF_IDS.WEEKLY,
      content: { title: '📋 Weekly Check-in', body: "Time to update your autism journey notes. A few minutes now saves hours later.", data: { route: '/observations' } },
      trigger: { type: Notifs.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 9, minute: 0 },
    });
  } else {
    await Notifs.cancelScheduledNotificationAsync(NOTIF_IDS.WEEKLY).catch(() => {});
  }

  // Waiver waitlist — annual
  if (waiver) {
    await Notifs.scheduleNotificationAsync({
      identifier: NOTIF_IDS.WAIVER,
      content: { title: '🗺️ Waiver Waitlist Reminder', body: "It's been a year — check in on your waiver waitlist status and update your position.", data: { route: '/waiver' } },
      trigger: { type: Notifs.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 365 * 24 * 60 * 60, repeats: true },
    });
  } else {
    await Notifs.cancelScheduledNotificationAsync(NOTIF_IDS.WAIVER).catch(() => {});
  }

  // Daily observation — one repeating trigger per weekday at 7pm
  for (let weekday = 1; weekday <= 7; weekday++) {
    const id = `${NOTIF_IDS.DAILY_OBS}-${weekday}`;
    if (dailyObs) {
      const msg = DAILY_OBS_MESSAGES[weekday - 1];
      await Notifs.scheduleNotificationAsync({
        identifier: id,
        content: { title: msg.title, body: msg.body, data: { route: '/observations/new-entry' }, sound: true },
        trigger: { type: Notifs.SchedulableTriggerInputTypes.WEEKLY, weekday, hour: 19, minute: 0 },
      });
    } else {
      await Notifs.cancelScheduledNotificationAsync(id).catch(() => {});
    }
  }
}

/**
 * Called on every app open (cold start + foreground resume).
 * First restores the repeating reminders (so they never drain to silence), then
 * — honoring the "don't nag me if I already opened the app today" behaviour —
 * cancels today's daily observation reminder.
 */
export async function refreshDailyRemindersOnAppOpen(): Promise<void> {
  let Notifs: typeof import('expo-notifications') | null = null;
  try { Notifs = require('expo-notifications'); } catch { return; }
  if (!Notifs || Platform.OS === 'web') return;

  // 1) Self-heal: restore the repeating series first.
  await rescheduleRepeatingRemindersFromStorage();

  // 2) Record today's date.
  const today = new Date().toISOString().split('T')[0]; // 'YYYY-MM-DD'
  await AsyncStorage.setItem(KEY_LAST_OPEN_DATE, today);

  // 3) Suppress today's daily-obs nudge (unconditionally — step 1 just restored it,
  //    so this must run on every open of the day to keep today suppressed).
  //    Only suppress if the daily-obs reminder is enabled.
  const dailyObsEnabled = await AsyncStorage.getItem('ap_notification_daily_obs');
  if (dailyObsEnabled === 'false') return;
  const todayWeekday = new Date().getDay() + 1; // JS getDay(): 0=Sun → +1 = 1…7
  await Notifs.cancelScheduledNotificationAsync(`${NOTIF_IDS.DAILY_OBS}-${todayWeekday}`).catch(() => {});
}

/** @deprecated Use refreshDailyRemindersOnAppOpen — kept for any external callers. */
export async function markAppOpenedAndSuppressTodayNotif(): Promise<void> {
  return refreshDailyRemindersOnAppOpen();
}

// ── Notification identifiers (must be stable so we can cancel by id) ──────────

// ── Daily observation prompt messages (rotate by day of week) ────────────────

// ── Types ─────────────────────────────────────────────────────────────────────
export type NotifSettings = {
  ap_notification_appeal:      boolean;
  ap_notification_appointment: boolean;
  ap_notification_weekly:      boolean;
  ap_notification_waiver:      boolean;
  ap_notification_daily_obs:   boolean;
};

// ── Hook ──────────────────────────────────────────────────────────────────────
export function useNotifications() {

  // Request permission on first launch (non-blocking)
  useEffect(() => {
    requestPermission();
  }, []);

  /**
   * Request notification permission.
   * Only prompts once — subsequent calls are no-ops if already asked.
   */
  const requestPermission = async (): Promise<boolean> => {
    if (!Notifications || Platform.OS === 'web') return false;

    const alreadyAsked = await AsyncStorage.getItem(KEY_PERM_ASKED);

    // Set the notification handler (how to display foreground notifications)
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });

    const { status: existingStatus } = await Notifications.getPermissionsAsync();

    if (existingStatus === 'granted') {
      await registerToken();
      return true;
    }

    if (alreadyAsked) return false; // Don't prompt again

    await AsyncStorage.setItem(KEY_PERM_ASKED, 'true');
    const { status } = await Notifications.requestPermissionsAsync();

    if (status === 'granted') {
      await registerToken();
      return true;
    }

    return false;
  };

  /**
   * Register and store the Expo push token.
   */
  const registerToken = async () => {
    if (!Notifications) return;
    try {
      const tokenData = await Notifications.getExpoPushTokenAsync({
        projectId: '429f799b-1ef4-410c-a473-2eba40f30df4',
      });
      await AsyncStorage.setItem(KEY_PUSH_TOKEN, tokenData.data);
      // Send token to Lambda so admin push notifications work
      await sendTokenToLambda(tokenData.data);
    } catch {
      // Token registration can fail in simulators — that's fine
    }
  };

  const sendTokenToLambda = async (token: string) => {
    try {
      const { getValidToken } = require('./useAuth');
      const authToken = await getValidToken();
      if (!authToken) return;
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      };
      const body = JSON.stringify({ pushToken: token });
      const BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';
      // Register for admin push (owner notifications)
      await fetch(`${BASE}/api/admin/register-push-token`, { method: 'POST', headers, body });
      // Register per-user push token (provider connection request notifications)
      await fetch(`${BASE}/api/push/register`, { method: 'POST', headers, body });
    } catch {
      // Non-critical — silently ignore
    }
  };

  /**
   * Schedule (or cancel) all local notifications based on current settings.
   * Call this whenever a notification toggle changes in Settings.
   */
  const scheduleAll = async (settings: NotifSettings) => {
    if (!Notifications) return;

    const hasPermission = await requestPermission();
    if (!hasPermission) return;

    // Persist all preferences first (other screens read these).
    await AsyncStorage.multiSet([
      ['ap_notification_appeal', String(settings.ap_notification_appeal)],
      ['ap_notification_appointment', String(settings.ap_notification_appointment)],
      ['ap_notification_weekly', String(settings.ap_notification_weekly)],
      ['ap_notification_waiver', String(settings.ap_notification_waiver)],
      ['ap_notification_daily_obs', String(settings.ap_notification_daily_obs)],
    ]);

    // Re-establish the repeating reminders by stable identifier (idempotent replace).
    // We deliberately do NOT cancelAll() here — that would also wipe the DATE-BASED
    // appeal-deadline reminders (app/appeal-tracker) and service/appointment reminders
    // (app/services-tracker + lib/serviceNotifications), which are set on their own
    // screens and would never be restored by this function. Appeal/appointment
    // toggles are event-driven — the screens honor the stored preference at save time.
    await rescheduleRepeatingRemindersFromStorage();
  };

  /**
   * Schedule an appointment reminder for a specific date.
   * Called from the diagnosis appointment-date screen and provider-prep.
   * Only fires if the user has the appointment toggle enabled.
   */
  const scheduleAppointmentReminder = async (appointmentDate: Date, title: string, body: string) => {
    if (!Notifications) return;

    const enabled = await AsyncStorage.getItem('ap_notification_appointment');
    if (enabled === 'false') return;

    const reminderDate = new Date(appointmentDate);
    reminderDate.setDate(reminderDate.getDate() - 1); // 24 hours before
    reminderDate.setHours(9, 0, 0, 0);

    if (reminderDate <= new Date()) return; // Already past

    await Notifications.scheduleNotificationAsync({
      identifier: NOTIF_IDS.APPOINTMENT,
      content: {
        title: `📅 ${title}`,
        body,
        data: { route: '/diagnosis' },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminderDate },
    });
  };

  /**
   * Schedule an appeal deadline reminder.
   * Called from the appeal tracker when a hearing date is saved.
   */
  const scheduleAppealReminder = async (hearingDate: Date, appealName: string) => {
    if (!Notifications) return;

    const enabled = await AsyncStorage.getItem('ap_notification_appeal');
    if (enabled === 'false') return;

    // Remind 7 days before
    const reminderDate = new Date(hearingDate);
    reminderDate.setDate(reminderDate.getDate() - 7);
    reminderDate.setHours(9, 0, 0, 0);

    if (reminderDate <= new Date()) return;

    await Notifications.scheduleNotificationAsync({
      identifier: `${NOTIF_IDS.APPEAL}-${hearingDate.getTime()}`,
      content: {
        title: '⚖️ Appeal Hearing in 7 Days',
        body: `Your hearing for "${appealName}" is coming up. Make sure your documents are ready.`,
        data: { route: '/medicaid' },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminderDate },
    });
  };

  /**
   * Cancel all scheduled notifications.
   */
  const cancelAll = async () => {
    if (!Notifications) return;
    await Notifications.cancelAllScheduledNotificationsAsync();
  };

  /**
   * Cancel a specific notification by identifier.
   */
  const cancelNotification = async (identifier: string) => {
    if (!Notifications) return;
    await Notifications.cancelScheduledNotificationAsync(identifier);
  };

  return {
    requestPermission,
    scheduleAll,
    scheduleAppointmentReminder,
    scheduleAppealReminder,
    cancelAll,
    cancelNotification,
  };
}
