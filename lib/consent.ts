/**
 * consent.ts
 *
 * Just-in-time consent. Each data-sharing action asks once, at the moment it
 * matters, in plain language, and the choice is remembered and changeable any
 * time in Settings. No dark patterns: "Not now" is always an equal option, and
 * we never pre-check anything the family didn't ask for.
 *
 * Storage: AsyncStorage key `ap_consent:<purpose>` = 'granted' | 'denied'.
 * Missing means "never asked" (so we ask). Cloud backup is the one opt-OUT
 * purpose (default ON) — see isBackupEnabled().
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ConsentPurpose =
  | 'ocr'
  | 'ai_translator'
  | 'safe_space'
  | 'provider_connection'
  | 'cloud_backup';

export interface ConsentCopy {
  title: string;
  body: string;
  allowLabel: string;
  denyLabel: string;
  /** Short label for the Settings row. */
  settingsLabel: string;
  settingsDesc: string;
}

export const CONSENT_COPY: Record<ConsentPurpose, ConsentCopy> = {
  ocr: {
    title: 'Read this photo with AI?',
    body:
      "To read a photo, we send the whole image to our AI provider (Anthropic). We can't remove your child's name or details from an image first, so only add a photo you're comfortable sharing. It is not used to train AI.",
    allowLabel: 'Send the photo',
    denyLabel: 'Not now',
    settingsLabel: 'Read photos with AI',
    settingsDesc: 'Let the document reader send photos to our AI provider',
  },
  ai_translator: {
    title: 'Explain this with AI?',
    body:
      'To explain this text, we send it to our AI provider (Anthropic). We strip out structured identifiers like emails, phone numbers, and ID numbers first, though names and dates may remain. It is not used to train AI.',
    allowLabel: 'Explain it',
    denyLabel: 'Not now',
    settingsLabel: 'Explain text with AI',
    settingsDesc: 'Let the document reader send pasted text to our AI provider',
  },
  safe_space: {
    title: 'Post to the community?',
    body:
      'Your post will be visible to other families in the Safe Space community. You can use a username instead of your real name if you would like to stay anonymous.',
    allowLabel: 'Post it',
    denyLabel: 'Not now',
    settingsLabel: 'Post to the community',
    settingsDesc: 'Share posts and replies in the Safe Space community',
  },
  provider_connection: {
    title: 'Share your request with this provider?',
    body:
      'To connect you, we share your connection request and the contact details you entered with the provider you chose. No one else can see it.',
    allowLabel: 'Send request',
    denyLabel: 'Not now',
    settingsLabel: 'Share requests with providers',
    settingsDesc: 'Send your details to a provider when you request a connection',
  },
  cloud_backup: {
    title: 'Back up your data to the cloud?',
    body:
      "We securely store a private copy of your data so you can get it back on a new phone. It is tied to your account and no other family can see it. You can turn this off any time, which deletes the cloud copy.",
    allowLabel: 'Turn on backup',
    denyLabel: 'Not now',
    settingsLabel: 'Cloud backup',
    settingsDesc: 'Securely back up your data so you can restore it on a new phone',
  },
};

const keyFor = (p: ConsentPurpose) => `ap_consent:${p}`;

/** Returns true (granted), false (denied), or null (never asked). */
export async function getConsent(p: ConsentPurpose): Promise<boolean | null> {
  try {
    const v = await AsyncStorage.getItem(keyFor(p));
    if (v === 'granted') return true;
    if (v === 'denied') return false;
    return null;
  } catch {
    return null;
  }
}

export async function setConsent(p: ConsentPurpose, granted: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(keyFor(p), granted ? 'granted' : 'denied');
  } catch {}
}

/**
 * Cloud backup is opt-OUT (default ON per product decision): a family keeps
 * their safety net unless they deliberately turn it off. Missing = enabled.
 */
export async function isBackupEnabled(): Promise<boolean> {
  const v = await getConsent('cloud_backup');
  return v !== false;
}
