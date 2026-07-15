/**
 * notificationPrimer
 *
 * Central logic for the "turn on notifications" priming flow.
 *
 * WHY THIS EXISTS: the app historically only ever requested notification
 * permission if a user wandered into Settings / a few tool screens, so almost
 * nobody was ever asked — only ~5 push tokens registered across ~15k users.
 * iOS only shows the system permission prompt ONCE, so we gate the real prompt
 * behind a friendly priming screen (NotificationPrimer.tsx) shown at high-intent
 * moments: right after onboarding (via the dashboard), and again when a user
 * upgrades to premium (if they still don't have notifications on).
 *
 * On grant we immediately register the Expo push token with the backend so
 * server pushes ("someone replied", connection alerts) can actually reach them.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { logEvent } from './analytics';
import { registerPushTokenForCurrentUser } from '../services/useAuth';

const KEY_PRIMER_SHOWN   = 'ap_notif_primer_shown';       // general primer already shown once
const KEY_PREMIUM_REOFFER = 'ap_notif_reoffer_premium';   // set at premium purchase, consumed on dashboard

let Notifications: typeof import('expo-notifications') | null = null;
try { Notifications = require('expo-notifications'); } catch { /* not installed */ }

/** True if the OS notification permission is already granted. */
export async function hasNotificationPermission(): Promise<boolean> {
  if (!Notifications || Platform.OS === 'web') return false;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
}

/** Show the general primer? Only if never shown before AND permission not yet granted. */
export async function shouldShowPrimer(): Promise<boolean> {
  if (!Notifications || Platform.OS === 'web') return false;
  if ((await AsyncStorage.getItem(KEY_PRIMER_SHOWN)) === 'true') return false;
  return !(await hasNotificationPermission());
}

/** Remember the general primer has been shown, so it isn't shown again. */
export async function markPrimerShown(): Promise<void> {
  try { await AsyncStorage.setItem(KEY_PRIMER_SHOWN, 'true'); } catch {}
}

/** Called from the paywall on a successful premium purchase — arms the re-offer. */
export async function flagPremiumReoffer(): Promise<void> {
  try { await AsyncStorage.setItem(KEY_PREMIUM_REOFFER, 'true'); } catch {}
}

/**
 * Consume the premium re-offer flag. Returns true only if a purchase armed it
 * AND the user still doesn't have notifications on (per the founder's request:
 * "if they subscribe to premium, remind them if they don't already have
 * notifications on"). Always clears the flag so it fires at most once.
 */
export async function consumePremiumReoffer(): Promise<boolean> {
  if (!Notifications || Platform.OS === 'web') return false;
  const armed = (await AsyncStorage.getItem(KEY_PREMIUM_REOFFER)) === 'true';
  if (!armed) return false;
  try { await AsyncStorage.removeItem(KEY_PREMIUM_REOFFER); } catch {}
  return !(await hasNotificationPermission());
}

/**
 * Fire the real OS permission prompt (or no-op if already granted), then
 * register the push token on grant. Returns whether notifications are on.
 */
export async function enableNotifications(): Promise<boolean> {
  if (!Notifications || Platform.OS === 'web') return false;
  try {
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      const res = await Notifications.requestPermissionsAsync();
      status = res.status;
    }
    if (status === 'granted') {
      try { await registerPushTokenForCurrentUser(); } catch {}
      try { logEvent('notif_permission_granted'); } catch {}
      return true;
    }
    try { logEvent('notif_permission_denied'); } catch {}
    return false;
  } catch {
    return false;
  }
}
