import React, { useEffect, useState, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  Switch, Alert, Linking, ActivityIndicator, Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { deleteCloudBackup, scheduleBackup } from '../../services/cloudSync';
import { ConsentPurpose, CONSENT_COPY, getConsent, setConsent, isBackupEnabled, setEmailTopics } from '../../lib/consent';
import EmailUpdatesSheet from '../../components/EmailUpdatesSheet';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SPACING, RADIUS, FONT_SIZES, SHADOWS } from '../../lib/theme';
import { useLanguage } from '../../lib/LanguageContext';
import { useIsPremium } from '../../hooks/useIsPremium';
import { useNotifications, NotifSettings } from '../../hooks/useNotifications';
import { useAuth } from '../../services/useAuth';
import { isImpersonatingUser, setImpersonatingUser } from '../../services/impersonation';
import { clearCredentials } from '../../services/secureCredentials';
import { loadChildren, saveChildren, getActiveChildId, type ChildProfile } from '../../services/childManager';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {trackPaywallViewed, trackSettingsOpened, trackEmailConsentAnswered, logScreenView, useScreenTime} from '../../lib/analytics';
// All AsyncStorage keys used across the app
const ALL_DATA_KEYS = [
  'ap_profile',
  'ap_child_name',
  'ap_child_age',
  'ap_state',
  'ap_observations',
  'ap_iep_flagged_obs',
  'ap_iep_goals',
  'ap_iep_meetings',
  'ap_iep_checklist',
  'ap_provider_sessions',
  'ap_visit_summaries',
  'ap_potty_quiz_result',
  'ap_potty_quiz_answers',
  'ap_bowel_diary',
  'ap_diagnosis_step',
  'ap_diagnosis_why',
  'ap_eval_type_filter',
  'ap_tried_evaluators',
  'ap_diagnosis_appointment_date',
  'ap_diagnosis_outcome',
  'ap_medicaid_progress',
  'ap_waiver_saved_agencies',
  'ap_notification_daily_obs',
  'ap_notification_appeal',
  'ap_notification_appointment',
  'ap_notification_weekly',
  'ap_notification_waiver',
  'profile',
  'tried_evaluators',
  'diagnosis_appointment_date',
  'eval_type_filter',
];

type NotifKey = 'ap_notification_appeal' | 'ap_notification_appointment' | 'ap_notification_weekly' | 'ap_notification_waiver' | 'ap_notification_daily_obs';

const NOTIF_ITEMS: { key: NotifKey; icon: string; title: string; desc: string }[] = [
  { key: 'ap_notification_daily_obs', icon: '📓', title: 'Daily observation reminder', desc: 'Nudge me each evening to log something about my child’s day' },
  { key: 'ap_notification_appeal', icon: '🔔', title: 'Appeal deadlines', desc: 'Remind me before hearing dates' },
  { key: 'ap_notification_appointment', icon: '📅', title: 'Appointment reminders', desc: '24 hours before saved appointments' },
  { key: 'ap_notification_weekly', icon: '✅', title: 'Weekly check-in', desc: 'Sunday reminder to update your journey' },
  { key: 'ap_notification_waiver', icon: '🗺️', title: 'Waiver waitlist reminders', desc: 'Annual check-in reminders' },
];

export default function SettingsScreen() {
  useScreenTime('settings');
  useEffect(() => { logScreenView('settings'); trackSettingsOpened(); }, []);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isPremium } = useIsPremium();
  const { language, setLanguage, t } = useLanguage();
  const { scheduleAll } = useNotifications();
  const { signOut, signOutAndForget, deleteAccount, userEmail } = useAuth();
  // Cloud backup must be deleted explicitly — clearing local data does not remove it.

  const [profile, setProfile] = useState<{ childName?: string; state?: string; email?: string; relationship?: string; specialty?: string; county?: string } | null>(null);
  const [activeChild, setActiveChild] = useState<ChildProfile | null>(null);
  const [isProvider, setIsProvider] = useState(false);
  const [notifs, setNotifs] = useState<Record<NotifKey, boolean>>({
    ap_notification_daily_obs: true,
    ap_notification_appeal: true,
    ap_notification_appointment: true,
    ap_notification_weekly: true,
    ap_notification_waiver: true,
  });
  const [consents, setConsents] = useState<Record<ConsentPurpose, boolean>>({
    ocr: false,
    ai_translator: false,
    safe_space: false,
    provider_connection: false,
    cloud_backup: true,
    email_updates: false,
  });
  const [deleting, setDeleting] = useState(false);
  const [profoundOn, setProfoundOn] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [impersonating, setImpersonating] = useState(false);
  const adminTaps = useRef(0);

  useEffect(() => {
    loadData();
    isImpersonatingUser().then(setImpersonating);
  }, []);
  useFocusEffect(React.useCallback(() => { loadData(); }, []));

  const loadData = async () => {
    try {
      // Load active child from childManager for display
      const [kids, activeId] = await Promise.all([loadChildren(), getActiveChildId()]);
      const found = kids.find((c) => c.id === activeId) ?? kids[0] ?? null;
      setActiveChild(found);

      const [profileRaw, isProviderRaw, ...notifValues] = await AsyncStorage.multiGet([
        'profile',
        'ap_is_provider',
        ...NOTIF_ITEMS.map(n => n.key),
      ]);
      // Prefer childManager data; fall back to legacy ap_profile
      if (profileRaw[1]) {
        const parsed = JSON.parse(profileRaw[1]);
        setProfile(parsed);
        setProfoundOn(Array.isArray(parsed?.concerns) && parsed.concerns.includes('profound'));
      }
      else {
        const legacy = await AsyncStorage.getItem('ap_profile');
        if (legacy) setProfile(JSON.parse(legacy));
      }
      setIsProvider(isProviderRaw[1] === 'true');
      const notifState = { ...notifs };
      NOTIF_ITEMS.forEach((item, i) => {
        const val = notifValues[i][1];
        if (val !== null) notifState[item.key] = val === 'true';
      });
      setNotifs(notifState);

      // Load consent choices (blocking purposes default off until asked;
      // cloud backup defaults on).
      const [ocrC, aiC, ssC, pcC, backupOn, emailC] = await Promise.all([
        getConsent('ocr'),
        getConsent('ai_translator'),
        getConsent('safe_space'),
        getConsent('provider_connection'),
        isBackupEnabled(),
        getConsent('email_updates'),
      ]);
      setConsents({
        ocr: ocrC === true,
        ai_translator: aiC === true,
        safe_space: ssC === true,
        provider_connection: pcC === true,
        cloud_backup: backupOn,
        email_updates: emailC === true,
      });
    } catch (e) {
      console.log('Settings load error', e);
    }
  };

  const toggleNotif = async (key: NotifKey, value: boolean) => {
    const newNotifs = { ...notifs, [key]: value };
    setNotifs(newNotifs);
    await AsyncStorage.setItem(key, String(value));
    // Re-schedule notifications based on new settings
    scheduleAll(newNotifs as NotifSettings);
  };

  // Email updates open the full sheet when turning ON (we need an address and
  // topics, and consent has to be specific about what we'll send). Turning OFF is
  // immediate and also clears the stored topics — nothing left behind.
  const [emailSheet, setEmailSheet] = useState(false);
  const toggleEmailUpdates = async (value: boolean) => {
    if (value) { setEmailSheet(true); return; }
    setConsents((prev) => ({ ...prev, email_updates: false }));
    await setConsent('email_updates', false);
    await setEmailTopics([]);
    trackEmailConsentAnswered(false, 'settings');
  };

  const toggleConsent = async (p: ConsentPurpose, value: boolean) => {
    setConsents((prev) => ({ ...prev, [p]: value }));
    await setConsent(p, value);
  };

  const toggleBackup = async (value: boolean) => {
    if (!value) {
      // Opting out: warn honestly, then actually delete the cloud copy.
      Alert.alert(
        'Turn off cloud backup?',
        "Your data stays on this phone, but we'll delete your cloud copy. If you lose or replace this phone, your child's history can't be restored.",
        [
          { text: 'Keep backup on', style: 'cancel' },
          {
            text: 'Turn off & delete',
            style: 'destructive',
            onPress: async () => {
              setConsents((prev) => ({ ...prev, cloud_backup: false }));
              await setConsent('cloud_backup', false);
              const syncId = await AsyncStorage.getItem('authUserEmail');
              if (syncId) await deleteCloudBackup(syncId);
            },
          },
        ]
      );
      return;
    }
    // Opting in: remember it and back up now.
    setConsents((prev) => ({ ...prev, cloud_backup: true }));
    await setConsent('cloud_backup', true);
    const syncId = await AsyncStorage.getItem('authUserEmail');
    if (syncId) scheduleBackup(syncId);
  };

  // ── Delete & Anonymize ────────────────────────────────────────────────────
  const handleDeleteData = () => {
    Alert.alert(
      'Delete All My Data',
      'This will permanently remove all your saved information — observations, IEP notes, pathway progress, and profile data — from this device AND from our servers, including your cloud backup.\n\nThis cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Everything',
          style: 'destructive',
          onPress: confirmDelete,
        },
      ]
    );
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      // Delete the cloud backup FIRST. It requires a valid token, and the
      // deleteAccount() call below destroys the Cognito account — and with it our
      // ability to authenticate. Done in the other order, the delete 401s and the
      // family's backup silently survives the "delete everything" they just asked for.
      try {
        const syncId = await AsyncStorage.getItem('authUserEmail');
        if (syncId) await deleteCloudBackup(syncId);
      } catch {
        // Non-fatal here; the account-deletion result below drives what we tell them.
      }

      // Delete the Cognito account (satisfies Apple Guideline 5.1.1)
      const result = await deleteAccount();
      if (!result.success && result.error) {
        // If Cognito deletion fails, still clear local data but warn the user
        await AsyncStorage.multiRemove(ALL_DATA_KEYS);
        Alert.alert(
          'Partial Deletion',
          `Your local data has been removed, but we could not delete your account from our servers: ${result.error}\n\nPlease contact support@autismpathways.app to complete account deletion.`,
          [{ text: 'OK', onPress: () => router.replace('/') }]
        );
      } else {
        // Full success — deleteAccount already cleared AsyncStorage and credentials
        Alert.alert(
          'Account Deleted',
          'Your account and all associated data have been permanently deleted.',
          [{ text: 'OK', onPress: () => router.replace('/') }]
        );
      }
    } catch (e) {
      Alert.alert('Error', 'Something went wrong. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const handleAnonymizeData = () => {
    Alert.alert(
      'Anonymize My Data',
      "This replaces your child's name and date of birth with placeholders — on this device and in your cloud backup. Your pathway progress and notes are kept.\n\nYour account still exists, so this data is still yours. If you want it removed entirely, use Delete All My Data instead.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Anonymize',
          style: 'destructive',
          onPress: confirmAnonymize,
        },
      ]
    );
  };

  const confirmAnonymize = async () => {
    try {
      // The real child names live in `ap_children` (childManager), NOT in the
      // legacy `ap_profile` key. Anonymizing only the legacy key left the actual
      // name — and the DOB — sitting untouched on the device and in the backup.
      // Going through saveChildren() also pushes the anonymized version to the
      // cloud, so the backup stops holding the real name too.
      const kids = await loadChildren();
      if (kids.length > 0) {
        const anonKids: ChildProfile[] = kids.map((c, i) => ({
          ...c,
          name: kids.length > 1 ? `Child ${i + 1}` : 'Anonymous Child',
          dob: undefined,     // date of birth is an identifier
          avatar: undefined,  // may be the child's initials
          // Kept deliberately: id (keeps notes/progress attached), diagnosis,
          // concerns, state/county (pathways are state-specific and break without them).
        }));
        await saveChildren(anonKids); // also triggers the cloud re-backup
        setActiveChild(anonKids.find((c) => c.id === activeChild?.id) ?? anonKids[0]);
      }

      // Legacy profile: merge, don't clobber. The old version replaced the whole
      // object, destroying county/relationship and setting state to 'Unknown',
      // which quietly broke the Medicaid pathway.
      const raw = (await AsyncStorage.getItem('ap_profile')) || (await AsyncStorage.getItem('profile'));
      const existing = raw ? JSON.parse(raw) : {};
      const anonProfile = {
        ...existing,
        childName: 'Anonymous Child',
        email: 'anonymized@autismpathways.app',
        anonymized: true,
        anonymizedAt: new Date().toISOString(),
      };
      await AsyncStorage.setItem('ap_profile', JSON.stringify(anonProfile));
      await AsyncStorage.setItem('profile', JSON.stringify(anonProfile));
      setProfile(anonProfile);

      Alert.alert(
        'Done',
        "Your child's name and date of birth have been replaced with placeholders — on this device and in your cloud backup. Your notes and progress are still saved."
      );
    } catch (e) {
      Alert.alert('Error', 'Something went wrong. Please try again.');
    }
  };

  const handleSignOut = () => {
    Alert.alert(
      'Sign Out',
      'How would you like to sign out?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          onPress: async () => {
            await signOut();
            router.replace('/');
          },
        },
        {
          text: 'Sign Out & Forget Me',
          style: 'destructive',
          onPress: async () => {
            Alert.alert(
              'Forget Saved Login?',
              'This will remove your saved email, password, and Face ID / Touch ID login from this device. You will need to type your password next time.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Yes, Forget Me',
                  style: 'destructive',
                  onPress: async () => {
                    await signOutAndForget();
                    router.replace('/');
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  // Turns the dashboard's profound autism mode on or off. It is the same choice
  // families make at sign-up ("Profound Autism or Extreme Behaviors"), stored in
  // the profile's concerns list, so the dashboard picks it up next time it opens.
  const toggleProfound = async () => {
    const next = !profoundOn;
    setProfoundOn(next);
    try {
      const raw = await AsyncStorage.getItem('profile');
      const current = raw ? JSON.parse(raw) : {};
      const concerns: string[] = Array.isArray(current.concerns) ? current.concerns.filter((c: string) => c !== 'profound') : [];
      if (next) concerns.push('profound');
      await AsyncStorage.setItem('profile', JSON.stringify({ ...current, concerns }));
    } catch {
      setProfoundOn(!next);
      Alert.alert('Could not save', 'Please try again.');
    }
  };

  const Row = ({ icon, title, subtitle, onPress, value, isSwitch, destructive }: {
    icon: string; title: string; subtitle?: string;
    onPress?: () => void; value?: boolean;
    isSwitch?: boolean; destructive?: boolean;
  }) => (
    <TouchableOpacity
      style={styles.row}
      onPress={!isSwitch ? onPress : undefined}
      activeOpacity={isSwitch ? 1 : 0.7}
    >
      <Text style={styles.rowIcon}>{icon}</Text>
      <View style={styles.rowContent}>
        <Text style={[styles.rowTitle, destructive && { color: COLORS.errorText }]}>{title}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
      </View>
      {isSwitch ? (
        <Switch
          value={value}
          onValueChange={onPress as any}
          trackColor={{ false: COLORS.border, true: COLORS.purple }}
          thumbColor={COLORS.white}
        />
      ) : (
        <Text style={[styles.rowChevron, destructive && { color: COLORS.errorText }]}>›</Text>
      )}
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
          <Text style={styles.backText}>← Dashboard</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scrollContainer} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Title */}
        <Text style={styles.title}>Settings</Text>
        {profile?.email && <Text style={styles.email}>{profile.email}</Text>}

        {/* Premium Banner */}
        {isPremium ? (
          <View style={styles.premiumBanner}>
            <Text style={styles.premiumStar}>💜</Text>
            <Text style={styles.premiumTitle}>Everything's Free</Text>
            <Text style={styles.premiumSub}>
              Autism Pathways is now a free, nonprofit-run app. Every tool is unlocked for your family.
            </Text>
            <Text style={styles.premiumCheck}>✓ All features unlocked</Text>
          </View>
        ) : (
          <TouchableOpacity style={[styles.premiumBanner, styles.freeBanner]} onPress={() => (trackPaywallViewed('settings'), router.push('/paywall'))} activeOpacity={0.8}>
            <Text style={styles.premiumStar}>⭐</Text>
            <Text style={styles.premiumTitle}>Upgrade to Premium</Text>
            <Text style={styles.premiumSub}>
              Unlock the Appeal Tracker, unlimited contacts, all talking point scripts, and more.
            </Text>
          </TouchableOpacity>
        )}

        {/* LANGUAGE */}
        <Text style={styles.sectionLabel}>{t('LANGUAGE', 'IDIOMA')}</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.rowIcon}>🌐</Text>
            <View style={styles.rowContent}>
              <Text style={styles.rowTitle}>{t('App Language', 'Idioma de la aplicación')}</Text>
              <Text style={styles.rowSub}>{t('Switch between English and Spanish', 'Cambiar entre inglés y español')}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                onPress={() => setLanguage('en')}
                style={[styles.langBtn, language === 'en' && styles.langBtnActive]}
              >
                <Text style={[styles.langBtnText, language === 'en' && styles.langBtnTextActive]}>EN</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setLanguage('es')}
                style={[styles.langBtn, language === 'es' && styles.langBtnActive]}
              >
                <Text style={[styles.langBtnText, language === 'es' && styles.langBtnTextActive]}>ES</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* ACCOUNT — provider vs parent */}
        <Text style={styles.sectionLabel}>ACCOUNT</Text>
        <View style={styles.card}>
          {isProvider ? (
            <>
              <Row
                icon="🏥"
                title="Provider Profile"
                subtitle={profile?.specialty || 'Update your specialty and info'}
                onPress={() => router.push('/profile-setup')}
              />
              <View style={styles.divider} />
              <Row
                icon="📍"
                title="Your State"
                subtitle={profile?.state ? `Personalized for ${profile.state}` : 'Not set'}
                onPress={() => router.push('/(tabs)/start-here')}
              />
              <View style={styles.divider} />
              <Row
                icon="🏘️"
                title="Your County"
                subtitle={profile?.county || 'Set your county for local resources'}
                onPress={() => router.push('/profile-setup')}
              />
              <View style={styles.divider} />
              <Row
                icon="💜"
                title="Connection Requests"
                subtitle="Manage pending intro requests from families"
                onPress={() => router.push('/provider-connections')}
              />
              <View style={styles.divider} />
              <Row
                icon="🚪"
                title="Sign Out"
                subtitle="You can sign back in anytime"
                onPress={handleSignOut}
              />
            </>
          ) : (
            <>
              <Row
                icon="👧"
                title="Active Child"
                subtitle={activeChild?.name || profile?.childName || 'Not set'}
                onPress={() => router.push('/children')}
              />
              <View style={styles.divider} />
              <Row
                icon="👨‍👩‍👧‍👦"
                title="Manage Children"
                subtitle="Add, switch, or edit child profiles"
                onPress={() => router.push('/children')}
              />
              <View style={styles.divider} />
              <Row
                icon="📍"
                title="Your State"
                subtitle={profile?.state ? `Personalized for ${profile.state}` : 'Not set'}
                onPress={() => router.push('/(tabs)/start-here')}
              />
              <View style={styles.divider} />
              <Row
                icon="🚪"
                title="Sign Out"
                subtitle="You can sign back in anytime"
                onPress={handleSignOut}
              />
            </>
          )}
        </View>

        {/* NOTIFICATIONS */}
        <Text style={styles.sectionLabel}>NOTIFICATIONS</Text>
        <View style={styles.card}>
          {NOTIF_ITEMS.map((item, idx) => (
            <React.Fragment key={item.key}>
              <Row
                icon={item.icon}
                title={item.title}
                subtitle={item.desc}
                isSwitch
                value={notifs[item.key]}
                onPress={(v: boolean) => toggleNotif(item.key, v)}
              />
              {idx < NOTIF_ITEMS.length - 1 && <View style={styles.divider} />}
            </React.Fragment>
          ))}
        </View>
        <Text style={styles.notifNote}>
          Notifications will be sent as local reminders on your device. You can change these anytime.
        </Text>

        {/* PRIVACY & CONSENT */}
        <Text style={styles.sectionLabel}>PRIVACY & CONSENT</Text>
        <View style={styles.card}>
          <Row
            icon="✉️"
            title={CONSENT_COPY.email_updates.settingsLabel}
            subtitle={CONSENT_COPY.email_updates.settingsDesc}
            isSwitch
            value={consents.email_updates}
            onPress={((v: boolean) => toggleEmailUpdates(v)) as any}
          />
          <View style={styles.divider} />
          <Row
            icon="☁️"
            title={CONSENT_COPY.cloud_backup.settingsLabel}
            subtitle={CONSENT_COPY.cloud_backup.settingsDesc}
            isSwitch
            value={consents.cloud_backup}
            onPress={((v: boolean) => toggleBackup(v)) as any}
          />
          <View style={styles.divider} />
          {(['ocr', 'ai_translator', 'safe_space', 'provider_connection'] as ConsentPurpose[]).map(
            (p, idx, arr) => (
              <React.Fragment key={p}>
                <Row
                  icon="🔒"
                  title={CONSENT_COPY[p].settingsLabel}
                  subtitle={CONSENT_COPY[p].settingsDesc}
                  isSwitch
                  value={consents[p]}
                  onPress={((v: boolean) => toggleConsent(p, v)) as any}
                />
                {idx < arr.length - 1 && <View style={styles.divider} />}
              </React.Fragment>
            )
          )}
        </View>
        <Text style={styles.notifNote}>
          We ask before anything is shared, and you're always in control here.
        </Text>

        {/* DASHBOARD */}
        <Text style={styles.sectionLabel}>{t('DASHBOARD', 'PANEL')}</Text>
        <View style={styles.card}>
          <Row
            icon="🧭"
            title={t('Profound autism tools up front', 'Herramientas de autismo profundo al frente')}
            subtitle={t('Puts SOS+ and the high support tools at the top of your dashboard.', 'Pone SOS+ y las herramientas de alto apoyo al inicio de tu panel.')}
            isSwitch
            value={profoundOn}
            onPress={toggleProfound}
          />
        </View>

        {/* YOUR JOURNEY */}
        <Text style={styles.sectionLabel}>YOUR JOURNEY</Text>
        <View style={styles.card}>
          <Row
            icon="🗺️"
            title="Medicaid Pathway"
            subtitle="View your progress"
            onPress={() => router.push('/medicaid')}
          />
          <View style={styles.divider} />
          <Row
            icon="✅"
            title="Waiver Checklist"
            subtitle="View your progress"
            onPress={() => router.push('/waiver')}
          />
          <View style={styles.divider} />
          <Row
            icon="📋"
            title="Disability Quiz"
            subtitle="Check your readiness score"
            onPress={() => router.push('/disability-quiz')}
          />
          <View style={styles.divider} />
          <Row
            icon="🔄"
            title="Reset Journey Progress"
            subtitle="Start your pathway over from the beginning"
            onPress={() => Alert.alert(
              'Reset Journey Progress',
              'This will clear all pathway progress. Your observations, IEP notes, and diary entries will be kept.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Reset Progress',
                  style: 'destructive',
                  onPress: async () => {
                    await AsyncStorage.multiRemove([
                      'ap_medicaid_progress',
                      'ap_diagnosis_step',
                      'ap_diagnosis_outcome',
                      'ap_potty_quiz_result',
                      'ap_potty_quiz_answers',
                    ]);
                    Alert.alert('Done', 'Journey progress has been reset.');
                  },
                },
              ]
            )}
          />
        </View>

        {/* PRIVACY & DATA */}
        <Text style={styles.sectionLabel}>PRIVACY & DATA</Text>
        <View style={styles.card}>
          <Row
            icon="🔒"
            title="Privacy Policy"
            subtitle="How we protect your data"
            onPress={() => Linking.openURL('https://info.autismpathways.app/privacy-policy/')}
          />
          <View style={styles.divider} />
          <Row
            icon="📄"
            title="Terms of Service"
            subtitle="Our terms and conditions"
            onPress={() => Linking.openURL('https://info.autismpathways.app/terms-of-service/')}
          />
          <View style={styles.divider} />
          <Row
            icon="🕵️"
            title="Anonymize My Data"
            subtitle="Replace identifying info with anonymous placeholders"
            onPress={handleAnonymizeData}
          />
          <View style={styles.divider} />
          <Row
            icon="🗑️"
            title="Delete My Data"
            subtitle="Permanently remove all your data"
            onPress={handleDeleteData}
            destructive
          />
        </View>
        <View style={styles.privacyNote}>
          <Text style={styles.privacyNoteText}>
            🛡️ Your data is private and encrypted — kept on your device with a secure, encrypted backup to your account, and never sold. You have the right to access, correct, or delete your data at any time under GDPR, CCPA, and COPPA.
          </Text>
        </View>

        {/* ABOUT */}
        <Text style={styles.sectionLabel}>ABOUT</Text>
        <View style={styles.card}>
          <Row
            icon="📚"
            title="Sources & Citations"
            subtitle="All sources used in this app"
            onPress={() => router.push('/settings/sources')}
          />
          <View style={styles.divider} />
          <Row
            icon="🌐"
            title="Blog & Resources"
            subtitle="info.autismpathways.app"
            onPress={() => Linking.openURL('https://info.autismpathways.app')}
          />
          <View style={styles.divider} />
          <Row
            icon="✉️"
            title="Contact Support"
            subtitle="contact@autismpathways.app"
            onPress={() => Linking.openURL('mailto:contact@autismpathways.app')}
          />
          <View style={styles.divider} />
          <Row
            icon="⭐"
            title="Rate the App"
            subtitle="Help other families find us"
            onPress={() => Linking.openURL('https://apps.apple.com/app/id6744808065?action=write-review')}
          />
        </View>

        {/* ADMIN — visible to jessienrabe@gmail.com OR after 7-tap unlock */}
        {(userEmail?.toLowerCase() === 'jessienrabe@gmail.com' || showAdmin) && !impersonating && (
          <>
            <Text style={styles.sectionLabel}>ADMIN</Text>
            <View style={styles.card}>
              <Row
                icon="🛡️"
                title="Admin Dashboard"
                subtitle="Provider submissions, hardship apps, forum"
                onPress={() => router.push('/admin/dashboard' as any)}
              />
            </View>
          </>
        )}

        {/* DONATE CALLOUT — hidden on iOS (Apple Guideline 3.1.1: external
            donation links aren't allowed until we're a registered nonprofit). */}
        {Platform.OS !== 'ios' && (
          <TouchableOpacity
            style={styles.donateCallout}
            onPress={() => Linking.openURL('https://givebutter.com/untitled-campaign-lirzg0')}
            activeOpacity={0.9}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.donateCalloutTitle}>🫶 Support the Mission</Text>
              <Text style={styles.donateCalloutSub}>Help keep Autism Pathways free for every family who needs it. Donate in 30 seconds.</Text>
            </View>
            <Text style={styles.donateCalloutArrow}>→</Text>
          </TouchableOpacity>
        )}

        {/* FAMILY NAVIGATION CALLOUT — always visible */}
        <TouchableOpacity
          style={styles.supportCallout}
          onPress={() => router.push('/support' as any)}
          activeOpacity={0.9}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.supportCalloutTitle}>🧭 Family Navigation</Text>
            <Text style={styles.supportCalloutSub}>Free 1:1 guidance from Jessie & Marshall — an ear, a second opinion, or a next step. Reach out anytime.</Text>
          </View>
          <Text style={styles.supportCalloutArrow}>→</Text>
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={1} onPress={() => {
          adminTaps.current += 1;
          if (adminTaps.current >= 7) {
            if (impersonating) {
              // Escape hatch: exit View as User mode
              setImpersonatingUser(false);
            } else {
              setShowAdmin(true);
            }
          }
        }}>
          <Text style={styles.version}>Autism Pathways v1.0</Text>
        </TouchableOpacity>
        <Text style={styles.copyright}>© 2026 Autism Pathways LLC</Text>

        {deleting && (
          <View style={styles.deletingOverlay}>
            <ActivityIndicator color={COLORS.purple} size="large" />
            <Text style={styles.deletingText}>Deleting your data...</Text>
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      <EmailUpdatesSheet
        visible={emailSheet}
        source="settings"
        onClose={(granted) => {
          setEmailSheet(false);
          setConsents((prev) => ({ ...prev, email_updates: granted }));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    paddingHorizontal: SPACING.lg,
    
    paddingBottom: SPACING.sm,
  },
  backBtn: { paddingVertical: 6 },
  backText: { color: COLORS.purple, fontSize: FONT_SIZES.sm, fontWeight: '600' },
  scrollContainer: { flex: 1 },
  scroll: { paddingHorizontal: SPACING.lg, paddingBottom: 40 },
  title: {
    fontSize: FONT_SIZES.xxl,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 2,
  },
  email: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textLight,
    marginBottom: SPACING.lg,
  },

  // Premium banner
  premiumBanner: {
    backgroundColor: '#FFF8E1',
    borderWidth: 1.5,
    borderColor: '#FFD54F',
    borderRadius: RADIUS.md,
    padding: SPACING.xl,
    alignItems: 'center',
    marginBottom: SPACING.xxl,
    ...SHADOWS.sm,
  },
  freeBanner: {
    backgroundColor: COLORS.lavender,
    borderColor: COLORS.lavenderAccent,
  },
  premiumStar: { fontSize: 28, marginBottom: SPACING.sm },
  premiumTitle: {
    fontSize: FONT_SIZES.lg,
    fontWeight: '700',
    color: COLORS.purpleDark,
    marginBottom: SPACING.xs,
  },
  premiumSub: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textMid,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: SPACING.sm,
  },
  premiumCheck: {
    fontSize: FONT_SIZES.sm,
    fontWeight: '700',
    color: COLORS.successText,
  },
  manageSubBtn: {
    marginTop: SPACING.sm,
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.md,
  },
  manageSubText: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.purple,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },

  // Sections
  sectionLabel: {
    fontSize: FONT_SIZES.xs,
    fontWeight: '700',
    color: COLORS.textLight,
    letterSpacing: 1,
    marginBottom: SPACING.sm,
    marginTop: SPACING.lg,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.sm,
  },
  divider: { height: 1, backgroundColor: COLORS.border, marginLeft: 56 },

  // Row
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.lg,
  },
  rowIcon: { fontSize: 22, width: 36, textAlign: 'center', marginRight: SPACING.md },
  rowContent: { flex: 1 },
  rowTitle: { fontSize: FONT_SIZES.base, fontWeight: '600', color: COLORS.text },
  rowSub: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, marginTop: 2 },
  rowChevron: { fontSize: 20, color: COLORS.textLight, fontWeight: '300' },

  // Notes
  notifNote: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textLight,
    lineHeight: 17,
    marginTop: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  privacyNote: {
    backgroundColor: COLORS.infoBg,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    borderRadius: RADIUS.sm,
    padding: SPACING.md,
    marginTop: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  privacyNoteText: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.infoText,
    lineHeight: 17,
  },

  // Donate callout
  donateCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF8E7',
    borderRadius: RADIUS.sm,
    padding: SPACING.lg,
    marginTop: SPACING.xl,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: '#F5D87A',
    ...SHADOWS.sm,
  },
  donateCalloutTitle: {
    fontSize: FONT_SIZES.sm,
    fontWeight: '800',
    color: '#7A5200',
    marginBottom: SPACING.xs,
  },
  donateCalloutSub: {
    fontSize: FONT_SIZES.xs,
    color: '#9A6800',
    lineHeight: 16,
  },
  donateCalloutArrow: {
    fontSize: 20,
    color: '#C88A00',
    marginLeft: SPACING.md,
  },

  // 1:1 Support callout
  supportCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E9E3FF',
    borderRadius: RADIUS.sm,
    padding: SPACING.lg,
    marginTop: SPACING.xl,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: '#C5B8F0',
  },
  supportCalloutTitle: {
    fontSize: FONT_SIZES.sm,
    fontWeight: '800',
    color: '#4a3f8f',
    marginBottom: SPACING.xs,
  },
  supportCalloutSub: {
    fontSize: FONT_SIZES.xs,
    color: '#6b6490',
    lineHeight: 16,
  },
  supportCalloutArrow: {
    fontSize: 20,
    color: '#7c6fd4',
    marginLeft: SPACING.md,
  },

  // Footer
  version: {
    textAlign: 'center',
    fontSize: FONT_SIZES.xs,
    color: COLORS.textLight,
    marginTop: SPACING.xxl,
    marginBottom: SPACING.xs,
  },
  copyright: {
    textAlign: 'center',
    fontSize: FONT_SIZES.xs,
    color: COLORS.textLight,
    marginBottom: SPACING.lg,
  },

  // Language toggle
  langBtn: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: RADIUS.sm,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  langBtnActive: {
    borderColor: COLORS.purple,
    backgroundColor: COLORS.purple,
  },
  langBtnText: {
    fontSize: FONT_SIZES.xs,
    fontWeight: '700',
    color: COLORS.textLight,
  },
  langBtnTextActive: {
    color: COLORS.white,
  },

  // Deleting overlay
  deletingOverlay: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(255,255,255,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: SPACING.md,
  },
  deletingText: {
    fontSize: FONT_SIZES.md,
    color: COLORS.purple,
    fontWeight: '600',
  },
});
