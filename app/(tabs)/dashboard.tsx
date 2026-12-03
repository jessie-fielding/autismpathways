/**
 * dashboard.tsx — Autism Pathways main dashboard (redesigned)
 *
 * Layout:
 *  1. Header: "Good Morning / Hello, [parent]! / How can we help [child] today?"
 *  2. Brand rainbow accent bar
 *  3. Search bar
 *  4. Priority chips (from onboarding concerns, brand-colored)
 *  5. Upcoming Reminders (next 7 days from stored appointment dates)
 *  6. Your Pathways (transition-style blocks, Observations first)
 *  7. Pinned Tools (3 quick-access tiles)
 *  8. Upgrade banner (non-premium)
 *  9. 1:1 Support callout
 * 10. Bottom nav bar with raised SOS button
 */
import React, { useState, useCallback, useEffect } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Platform,
  Linking,
  Modal,
  Alert,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../../lib/LanguageContext';
import { trackPathwayOpened } from '../../lib/analytics';
import { useActiveChild } from '../../services/childManager';
import { nextAppointmentDate } from '../../lib/serviceNotifications';
import HamburgerMenu from '../../components/HamburgerMenu';
import NotificationPrimer from '../../components/NotificationPrimer';
import { shouldShowPrimer, markPrimerShown, consumePremiumReoffer, enableNotifications } from '../../lib/notificationPrimer';
import EmailUpdatesSheet from '../../components/EmailUpdatesSheet';
import { getConsent } from '../../lib/consent';

// ─── Brand palette (aligned with lib/theme.ts) ────────────────────────────────
const C = {
  bg:             '#FAFAFC',
  white:          '#FFFFFF',
  purple:         '#7C5CBF',
  purpleDark:     '#5C3EA8',
  purpleLight:    '#B8A0E8',
  lavender:       '#E9E3FF',
  lavenderAccent: '#C5B8F0',
  teal:           '#3BBFA3',
  tealLight:      '#E3F7F1',
  mint:           '#E3F7F1',
  mintAccent:     '#7DD9C0',
  blue:           '#DCEEFF',
  blueAccent:     '#A8CFFF',
  peach:          '#FFE8DC',
  peachAccent:    '#FFBB9A',
  yellow:         '#FFF6D8',
  yellowAccent:   '#FFD97A',
  text:           '#2F2F3A',
  textMid:        '#5A5A72',
  textLight:      '#9090A8',
  border:         '#E8E8F0',
  sos:            '#E05252',
  sosDark:        '#C43A3A',
  // Pathway accent colors (from explore.tsx CAT_META)
  diagnosisAccent: '#5B9BD5',
  medicaidAccent:  '#7C5CBF',
  waiverAccent:    '#3BBFA3',
  iepAccent:       '#D97706',
  pottyAccent:     '#E07B54',
  transitionAccent:'#9D84B7',
};

// Brand rainbow in the pastel brand colours (the accent set from lib/theme.ts).
const SOS_INK = '#9A2E2E'; // deep red that passes contrast on white and on the peach card
const PASTEL_RAINBOW = [C.peachAccent, C.yellowAccent, C.mintAccent, C.blueAccent, C.lavenderAccent];

type IonName = keyof typeof Ionicons.glyphMap;

// Profound autism mode: when a family has chosen "Profound Autism or Extreme
// Behaviors", these tools sit on the dashboard itself instead of behind one row.
// (ABC Logger is not listed until it is released.)
const PROFOUND_GROUPS: { en: string; es: string; tint: string; ink: string; tools: { id: string; en: string; es: string; ion: IonName; route: string }[] }[] = [
  { en: 'In the moment', es: 'En el momento', tint: C.peach, ink: '#9A4A1E', tools: [
    { id: 'sos_plus',     en: 'SOS+',           es: 'SOS+',                ion: 'help-buoy-outline',  route: '/profound-autism/sos-plus' },
    { id: 'is_it_pain',   en: 'Is it pain?',    es: '¿Es dolor?',          ion: 'pulse-outline',      route: '/profound-autism/is-it-pain' },
    { id: 'bigger',       en: 'Bigger than me', es: 'Más grande que yo',   ion: 'shield-outline',     route: '/profound-autism/bigger-than-me' },
  ] },
  { en: 'At home', es: 'En casa', tint: C.blue, ink: '#2C5F8A', tools: [
    { id: 'safety',       en: 'Safety at home',   es: 'Seguridad en casa',   ion: 'home-outline',      route: '/profound-autism/safety-at-home' },
    { id: 'smearing',     en: 'Smearing tracker', es: 'Registro de embarre', ion: 'clipboard-outline', route: '/profound-autism/poop-smearing' },
    { id: 'medication',   en: 'Medication guide', es: 'Guía de medicamentos', ion: 'medical-outline',  route: '/profound-autism/medication-guide' },
  ] },
  { en: 'Finding help', es: 'Buscar ayuda', tint: C.mint, ink: '#0A7A5A', tools: [
    { id: 'programs',     en: 'Program finder',    es: 'Buscar programas',      ion: 'search-outline',    route: '/profound-autism/program-finder' },
    { id: 'waitlist',     en: 'Waitlist survival', es: 'Sobrevivir la espera',  ion: 'hourglass-outline', route: '/profound-autism/waitlist-survival' },
    { id: 'community',    en: 'Community',         es: 'Comunidad',             ion: 'people-outline',    route: '/profound-autism/community' },
  ] },
];

// Tints for the date tiles in "Coming up", cycled per row.
const EVENT_LOOKS = [
  { tint: C.mint, ink: '#0A7A5A' },
  { tint: C.yellow, ink: '#7A6020' },
  { tint: C.blue, ink: '#2C5F8A' },
  { tint: C.peach, ink: '#9A4A1E' },
  { tint: C.lavender, ink: C.purpleDark },
];

const SP = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 };
const R  = { xs: 6, sm: 10, md: 18, lg: 24, pill: 99 };

// ─── Pathway totals ────────────────────────────────────────────────────────────
const DIAGNOSIS_TOTAL = 8;
const MEDICAID_TOTAL  = 6;
const WAIVER_TOTAL    = 7;
const IEP_TOTAL       = 5;

// ─── Concern → chip config (matches start-here.tsx concerns list) ──────────────
const CONCERN_CHIPS: Record<string, { label: string; icon: string; bg: string; border: string; textColor: string }> = {
  // IDs match profile-setup.tsx journey option IDs exactly
  diagnosis:  { label: 'Diagnosis',  icon: '🔍', bg: C.blue,      border: C.blueAccent,     textColor: '#2C5F8A' },
  medicaid:   { label: 'Medicaid',   icon: '💳', bg: C.lavender,  border: C.lavenderAccent, textColor: C.purpleDark },
  waivers:    { label: 'Waiver',     icon: '🛡️', bg: C.mint,      border: C.mintAccent,     textColor: '#0A7A5A' },
  school:     { label: 'IEP/School', icon: '🏫', bg: C.yellow,    border: C.yellowAccent,   textColor: '#7A6020' },
  behavior:   { label: 'Behavior',   icon: '🧠', bg: C.lavender,  border: C.lavenderAccent, textColor: C.purpleDark },
  speech:     { label: 'Speech',     icon: '🗣️', bg: C.blue,      border: C.blueAccent,     textColor: '#2C5F8A' },
  sensory:    { label: 'Sensory',    icon: '🌊', bg: C.tealLight, border: C.mintAccent,     textColor: '#0A7A5A' },
  sleep:      { label: 'Sleep',      icon: '🌙', bg: C.yellow,    border: C.yellowAccent,   textColor: '#7A6020' },
  transition: { label: 'Transition', icon: '🎓', bg: C.peach,     border: C.peachAccent,    textColor: '#8A2C4A' },
  family:     { label: 'Family',     icon: '❤️', bg: C.peach,     border: C.peachAccent,    textColor: '#8A2C4A' },
  profound:   { label: 'Profound',   icon: '🆘', bg: '#FFF0EF',  border: '#E8A0A0',        textColor: '#C0392B' },
  // legacy keys from old start-here flow (backwards compat)
  providers:  { label: 'Providers',  icon: '🩺', bg: C.blue,      border: C.blueAccent,     textColor: '#2C5F8A' },
  denied:     { label: 'Appeals',    icon: '📁', bg: C.peach,     border: C.peachAccent,    textColor: '#8A2C4A' },
};
const DEFAULT_CHIPS = ['diagnosis', 'medicaid', 'waivers', 'school', 'behavior'];

// ─── Tool tiles config ─────────────────────────────────────────────────────────
const ALL_TOOLS = [
  { id: 'sos',        icon: '🆘', ion: 'help-buoy-outline' as IonName, name: 'In the moment',      route: '/parenting-pathways', bg: C.peach,   border: C.peachAccent,    textColor: '#9A4A1E' },
  { id: 'translator', icon: '💬', ion: 'chatbubbles-outline' as IonName, name: 'Provider Translator', route: '/provider-translator', bg: C.blue,  border: C.blueAccent,     textColor: '#2C5F8A' },
  { id: 'safespace',  icon: '🧘', ion: 'people-outline' as IonName, name: 'Safe Space',          route: '/safe-space',          bg: C.mint,  border: C.mintAccent,     textColor: '#0A7A5A' },
  { id: 'prep',       icon: '🩺', ion: 'medkit-outline' as IonName, name: 'Provider Prep',       route: '/provider-prep',       bg: C.lavender, border: C.lavenderAccent, textColor: C.purpleDark },
  { id: 'learning',   icon: '📚', ion: 'book-outline' as IonName, name: 'Learning',            route: '/(tabs)/explore',      bg: C.yellow, border: C.yellowAccent,  textColor: '#7A6020' },
];
const DEFAULT_PINNED = ['sos', 'translator', 'safespace'];

// ─── Greeting helper ───────────────────────────────────────────────────────────
function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good Morning,';
  if (h < 17) return 'Good Afternoon,';
  return 'Good Evening,';
}

// ─── Component ────────────────────────────────────────────────────────────────
export default function DashboardScreen() {
  const router        = useRouter();
  const insets        = useSafeAreaInsets();
  const { t }         = useLanguage();
  const { child, childId } = useActiveChild();
  const [menuOpen, setMenuOpen] = useState(false);

  // ── Data state ──────────────────────────────────────────────────────────────
  const [parentName,       setParentName]       = useState('');
  const [profile,          setProfile]          = useState<any>(null);
  const [diagnosisStep,    setDiagnosisStep]    = useState(0);
  const [medicaidProgress, setMedicaidProgress] = useState(0);
  const [waiverProgress,   setWaiverProgress]   = useState(0);
  const [iepProgress,      setIepProgress]      = useState(0);
  const [obsCount,         setObsCount]         = useState(0);
  const [concerns,         setConcerns]         = useState<string[]>([]);
  const [diagApptDate,     setDiagApptDate]     = useState<string | null>(null);
  const [searchQuery,      setSearchQuery]      = useState('');
  const [pinnedTools,      setPinnedTools]      = useState<string[]>(DEFAULT_PINNED);
  const [serviceEvents,    setServiceEvents]    = useState<{ title: string; date: Date; icon: string; color: string }[]>([]);
  const [showPinManager,   setShowPinManager]   = useState(false);
  const [lastPathway,      setLastPathway]      = useState<string | null>(null);
  const [draftPinned,      setDraftPinned]      = useState<string[]>(DEFAULT_PINNED);

  // ── Notification permission primer ───────────────────────────────────────────
  const [primerVisible, setPrimerVisible] = useState(false);
  const [primerVariant, setPrimerVariant] = useState<'default' | 'premium'>('default');
  const [emailAskVisible, setEmailAskVisible] = useState(false);

  // Ask about email updates once, only if the family has never answered. Called
  // after the notification primer resolves so the two prompts never stack.
  const maybeAskEmail = useCallback(async () => {
    try {
      if ((await getConsent('email_updates')) === null) setEmailAskVisible(true);
    } catch {}
  }, []);

  // Decide whether to surface the primer. Premium re-offer (armed at purchase)
  // takes priority; otherwise the one-time general primer for anyone never asked.
  // Runs once on mount — new users land here straight from onboarding, existing
  // users see it on their next open.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (await consumePremiumReoffer()) {
          if (!cancelled) { setPrimerVariant('premium'); setPrimerVisible(true); }
          return;
        }
        if (await shouldShowPrimer()) {
          if (!cancelled) { setPrimerVariant('default'); setPrimerVisible(true); }
          return;
        }
        // No notification prompt to show — offer the email opt-in instead.
        if (!cancelled) await maybeAskEmail();
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [maybeAskEmail]);

  const onPrimerEnable = useCallback(async () => {
    setPrimerVisible(false);
    await markPrimerShown();
    await enableNotifications();
    await maybeAskEmail();
  }, [maybeAskEmail]);

  const onPrimerDismiss = useCallback(async () => {
    setPrimerVisible(false);
    await markPrimerShown();
    await maybeAskEmail();
  }, [maybeAskEmail]);

  // ── Load all data ────────────────────────────────────────────────────────────
  const loadData = useCallback(async (overrideChildId?: string) => {
    try {
      const resolvedId = overrideChildId ?? childId;
      const ck = (base: string) => resolvedId ? `${base}_${resolvedId}` : base;
      const obsKey = resolvedId ? `ap_observations_${resolvedId}` : 'ap_observations';

      const [
        rawProfile,
        rawParentName,
        rawDiag,      rawDiagFb,
        rawMedicaid,  rawMedicaidFb,
        rawWaiver,    rawWaiverFb,
        rawIep,       rawIepFb,
        rawObs,       rawObsFb,
        rawDiagAppt,
        rawPinned,
      ] = await Promise.all([
        AsyncStorage.getItem('profile'),
        AsyncStorage.getItem('ap_parent_first_name'),
        AsyncStorage.getItem(ck('ap_diagnosis_step')),    AsyncStorage.getItem('ap_diagnosis_step'),
        AsyncStorage.getItem(ck('ap_medicaid_progress')), AsyncStorage.getItem('ap_medicaid_progress'),
        AsyncStorage.getItem(ck('ap_waiver_progress')),   AsyncStorage.getItem('ap_waiver_progress'),
        AsyncStorage.getItem(ck('ap_iep_progress')),      AsyncStorage.getItem('ap_iep_progress'),
        AsyncStorage.getItem(obsKey),                     AsyncStorage.getItem('ap_observations'),
        AsyncStorage.getItem('diagnosis_appointment_date'),
        AsyncStorage.getItem('ap_pinned_tools'),
      ]);

      if (rawParentName) setParentName(rawParentName);
      AsyncStorage.getItem('ap_last_pathway').then((v) => { if (v) setLastPathway(v); }).catch(() => {});

      // Provider Mode: redirect to provider dashboard
      // Cross-check against stored profile to prevent stale flag from affecting parent accounts
      const isProvider = await AsyncStorage.getItem('ap_is_provider');
      const profileIsProvider = rawProfile ? JSON.parse(rawProfile)?.isProvider === true : false;
      if (isProvider === 'true' && profileIsProvider) {
        router.replace('/provider-dashboard' as any);
        return;
      } else if (isProvider === 'true' && !profileIsProvider) {
        // Stale flag — clean it up
        await AsyncStorage.multiRemove(['ap_is_provider', 'ap_provider_visibility', 'ap_provider_connect_requested']);
      }

      if (rawProfile) {
        const p = JSON.parse(rawProfile);
        setProfile(p);
        if (p.concerns && Array.isArray(p.concerns)) setConcerns(p.concerns);
      }

      setDiagnosisStep(    (rawDiag     ?? rawDiagFb)     ? parseInt((rawDiag     ?? rawDiagFb)!,     10) : 0);
      setMedicaidProgress( (rawMedicaid  ?? rawMedicaidFb) ? parseInt((rawMedicaid  ?? rawMedicaidFb)!, 10) : 0);
      setWaiverProgress(   (rawWaiver   ?? rawWaiverFb)   ? parseInt((rawWaiver   ?? rawWaiverFb)!,   10) : 0);
      setIepProgress(      (rawIep      ?? rawIepFb)      ? parseInt((rawIep      ?? rawIepFb)!,      10) : 0);

      // Observations: count this week's entries
      const obsRaw = rawObs ?? rawObsFb;
      if (obsRaw) {
        try {
          const entries: any[] = JSON.parse(obsRaw);
          const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
          const thisWeek = entries.filter((e) => new Date(e.savedAt || e.date || 0) >= weekAgo);
          setObsCount(thisWeek.length);
        } catch { setObsCount(0); }
      } else {
        setObsCount(0);
      }

      if (rawDiagAppt) setDiagApptDate(rawDiagAppt);
      if (rawPinned) {
        try { setPinnedTools(JSON.parse(rawPinned)); } catch { /* keep default */ }
      }

      // Load service tracker events for the next 30 days
      try {
        const rawServices = await AsyncStorage.getItem('ap_services_tracker_v2');
        if (rawServices) {
          const services: any[] = JSON.parse(rawServices);
          const now = new Date();
          const thirtyDays = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
          const events: { title: string; date: Date; icon: string; color: string }[] = [];
          for (const svc of services) {
            if (svc.status === 'ended' || svc.status === 'paused') continue;
            const nextDate = nextAppointmentDate(
              svc.scheduleMode,
              svc.scheduleDays || [],
              svc.scheduleTime || '09:00',
              svc.occasionalDate,
              svc.scheduleTimes,
            );
            if (nextDate && nextDate <= thirtyDays) {
              events.push({
                title: svc.customType || svc.type || 'Service',
                date: nextDate,
                icon: '📅',
                color: C.teal,
              });
            }
          }
          events.sort((a, b) => a.date.getTime() - b.date.getTime());
          setServiceEvents(events.slice(0, 5));
        }
      } catch { /* ignore */ }
    } catch (_) {}
  }, [childId]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));
  useEffect(() => { if (childId) loadData(childId); }, [childId]);

  // ── Derived display values ───────────────────────────────────────────────────
  const displayName    = child?.name || profile?.childName || t('your child', 'tu hijo/a');
  const parentFirst    = parentName || '';
  const greeting       = getGreeting();
  const activeConcerns = concerns.length > 0 ? concerns : DEFAULT_CHIPS;

  // ── Upcoming reminders (next 30 days) ──────────────────────────────────────────
  const upcomingReminders: { title: string; date: Date; icon: string; color: string }[] = [];
  if (diagApptDate && diagApptDate !== 'pending') {
    const apptDate = new Date(diagApptDate);
    const thirtyDays = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    if (apptDate <= thirtyDays && apptDate >= new Date()) {
      upcomingReminders.push({
        title: t('Diagnosis Appointment', 'Cita de Diagnóstico'),
        date: apptDate,
        icon: '\uD83D\uDD0D',
        color: C.diagnosisAccent,
      });
    }
  }
  for (const evt of serviceEvents) {
    upcomingReminders.push(evt);
  }
  upcomingReminders.sort((a, b) => a.date.getTime() - b.date.getTime());

  const formatReminderDate = (d: Date) => {
    const today = new Date();
    const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
    if (d.toDateString() === today.toDateString()) return t('Today', 'Hoy') + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === tomorrow.toDateString()) return t('Tomorrow', 'Mañana') + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const addToCalendar = (title: string, date: Date) => {
    const start = date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const end = new Date(date.getTime() + 60 * 60 * 1000).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const url = Platform.OS === 'ios'
      ? `calshow:${Math.floor(date.getTime() / 1000)}`
      : `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${start}/${end}`;
    Linking.openURL(url).catch(() => {});
  };

  // ── Pathway cards ─────────────────────────────────────────────────────────────
  const PATHWAY_CARDS = [
    {
      id: 'observations',
      icon: '📓',
      ion: 'create-outline' as IonName,
      ink: C.purpleDark as string,
      name: t('Observations', 'Observaciones'),
      route: '/observations',
      progress: Math.min(obsCount, 7),
      total: 7,
      sub: obsCount > 0
        ? t(`${obsCount} logged this week`, `${obsCount} registradas esta semana`)
        : t('Tap + to log today', 'Toca + para registrar hoy'),
      accent: 'rainbow' as const,
      iconBg: C.lavender,
      quickAdd: '/observations/new-entry',
    },
    ...(diagnosisStep > 0 ? [{
      id: 'diagnosis',
      icon: '🔍',
      ion: 'search-outline' as IonName,
      ink: '#2C5F8A' as string,
      name: t('Diagnosis Journey', 'Camino al Diagnóstico'),
      route: '/diagnosis',
      progress: diagnosisStep,
      total: DIAGNOSIS_TOTAL,
      sub: t(`Step ${Math.min(diagnosisStep + 1, DIAGNOSIS_TOTAL)} of ${DIAGNOSIS_TOTAL}`, `Paso ${Math.min(diagnosisStep + 1, DIAGNOSIS_TOTAL)} de ${DIAGNOSIS_TOTAL}`),
      accent: C.diagnosisAccent,
      iconBg: C.blue,
      quickAdd: null as null,
    }] : []),
    ...(medicaidProgress > 0 ? [{
      id: 'medicaid',
      icon: '💳',
      ion: 'card-outline' as IonName,
      ink: C.purpleDark as string,
      name: t('Medicaid', 'Medicaid'),
      route: '/medicaid',
      progress: medicaidProgress,
      total: MEDICAID_TOTAL,
      sub: t(`Step ${Math.min(medicaidProgress + 1, MEDICAID_TOTAL)} of ${MEDICAID_TOTAL}`, `Paso ${Math.min(medicaidProgress + 1, MEDICAID_TOTAL)} de ${MEDICAID_TOTAL}`),
      accent: C.medicaidAccent,
      iconBg: C.lavender,
      quickAdd: null as null,
    }] : []),
    ...(iepProgress > 0 ? [{
      id: 'iep',
      icon: '🏫',
      ion: 'school-outline' as IonName,
      ink: '#7A6020' as string,
      name: t('IEP Journey', 'Camino IEP'),
      route: '/iep',
      progress: iepProgress,
      total: IEP_TOTAL,
      sub: t(`Step ${Math.min(iepProgress + 1, IEP_TOTAL)} of ${IEP_TOTAL}`, `Paso ${Math.min(iepProgress + 1, IEP_TOTAL)} de ${IEP_TOTAL}`),
      accent: C.iepAccent,
      iconBg: C.yellow,
      quickAdd: null as null,
    }] : []),
    ...(waiverProgress > 0 ? [{
      id: 'waiver',
      icon: '🛡️',
      ion: 'shield-checkmark-outline' as IonName,
      ink: '#0A7A5A' as string,
      name: t('Waiver Programs', 'Programas de Waiver'),
      route: '/waiver',
      progress: waiverProgress,
      total: WAIVER_TOTAL,
      sub: t(`Step ${Math.min(waiverProgress + 1, WAIVER_TOTAL)} of ${WAIVER_TOTAL}`, `Paso ${Math.min(waiverProgress + 1, WAIVER_TOTAL)} de ${WAIVER_TOTAL}`),
      accent: C.waiverAccent,
      iconBg: C.mint,
      quickAdd: null as null,
    }] : []),    {
      id: 'transition',
      icon: '🎓',
      ion: 'trail-sign-outline' as IonName,
      ink: '#9A4A1E' as string,
      name: t('Plan Ahead & Transition', 'Planifica el Futuro'),
      route: '/transition',
      progress: 0,
      total: 0,
      sub: t('Teen years to adult life', 'De la adolescencia a la vida adulta'),
      accent: C.transitionAccent,
      iconBg: C.peach,
      quickAdd: null as null,
    },
  ];

  const profoundMode = concerns.includes('profound');

  // The card at the top: the pathway opened most recently from here, if it is still
  // in progress; otherwise the in-progress pathway that is furthest along.
  const inProgress = PATHWAY_CARDS.filter((p) => p.id !== 'observations' && p.total > 0 && p.progress > 0 && p.progress < p.total);
  const heroPathway = inProgress.find((p) => p.id === lastPathway)
    || [...inProgress].sort((a, b) => (b.progress / b.total) - (a.progress / a.total))[0]
    || null;
  const openPathway = (p: { id: string; route: string }) => {
    trackPathwayOpened(p.id);
    if (p.id !== 'observations') {
      setLastPathway(p.id);
      AsyncStorage.setItem('ap_last_pathway', p.id).catch(() => {});
    }
    router.push(p.route as any);
  };

  // ── Pinned tool tiles ─────────────────────────────────────────────────────────
  const pinnedTileData = pinnedTools
    .map((id) => ALL_TOOLS.find((tool) => tool.id === id))
    .filter(Boolean)
    .slice(0, 3) as typeof ALL_TOOLS;

  // ── Manage Pinned Tools ──────────────────────────────────────────────────────
  const openPinManager = () => {
    setDraftPinned([...pinnedTools]);
    setShowPinManager(true);
  };

  const toggleDraftPin = (id: string) => {
    setDraftPinned((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) {
        Alert.alert('Limit reached', 'You can pin up to 3 tools. Remove one first.');
        return prev;
      }
      return [...prev, id];
    });
  };

  const savePinnedTools = async () => {
    if (draftPinned.length === 0) {
      Alert.alert('Select at least one tool', 'Please pick at least 1 tool to pin.');
      return;
    }
    setPinnedTools(draftPinned);
    await AsyncStorage.setItem('ap_pinned_tools', JSON.stringify(draftPinned));
    setShowPinManager(false);
  };

  // ── Search handler ────────────────────────────────────────────────────────────
  const handleSearch = (q: string) => {
    if (!q.trim()) return;
    const lower = q.toLowerCase();
    if (lower.includes('medicaid') || lower.includes('insurance'))
      router.push('/medicaid' as any);
    else if (lower.includes('diagnosis') || lower.includes('eval'))
      router.push('/diagnosis' as any);
    else if (lower.includes('iep') || lower.includes('school'))
      router.push('/iep' as any);
    else if (lower.includes('waiver') || lower.includes('hcbs'))
      router.push('/waiver' as any);
    else if (lower.includes('transition') || lower.includes('adult'))
      router.push('/transition' as any);
    else if (lower.includes('observation') || lower.includes('log') || lower.includes('track'))
      router.push('/observations' as any);
    else if (lower.includes('sos') || lower.includes('moment') || lower.includes('meltdown'))
      router.push('/parenting-pathways' as any);
    else if (lower.includes('provider') || lower.includes('translator') || lower.includes('script'))
      router.push('/provider-translator' as any);
    else if (lower.includes('safe') || lower.includes('calm'))
      router.push('/safe-space' as any);
    else if (lower.includes('potty') || lower.includes('toilet'))
      router.push('/potty' as any);
    else if (lower.includes('profound') || lower.includes('extreme') || lower.includes('severe') || lower.includes('crisis'))
      router.push('/profound-autism' as any);
    else
      router.push('/tools' as any);
  };

  // ─── Render ──────────────────────────────────────────────────────────────────
  const hasAvatarImage = !!child?.avatar && (child.avatar.startsWith('file://') || child.avatar.startsWith('content://') || child.avatar.startsWith('http'));

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + SP.lg }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Greeting ─────────────────────────────────────────────────────── */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.greetingSmall}>{greeting}</Text>
            <Text style={styles.greetingName} accessibilityRole="header">
              {t(`Hello, ${parentFirst || 'there'}`, `Hola, ${parentFirst || 'amigo/a'}`)}
            </Text>
            <Text style={styles.greetingSub}>
              {t(`How can we help ${displayName} today?`, `¿Cómo podemos ayudar a ${displayName} hoy?`)}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.avatar} onPress={() => setMenuOpen(true)}
            accessibilityRole="button" accessibilityLabel={t('Open menu and switch child', 'Abrir menú y cambiar de niño')}
          >
            {hasAvatarImage ? (
              <Image source={{ uri: child!.avatar! }} style={styles.avatarImage} />
            ) : child?.avatar && /\p{Emoji}/u.test(child.avatar) ? (
              <Text style={styles.avatarEmoji}>{child.avatar}</Text>
            ) : (
              <Text style={styles.avatarText}>
                {child?.name ? child.name.slice(0, 2).toUpperCase() : (parentFirst || 'A').charAt(0).toUpperCase()}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Brand rainbow, in the pastel brand colours */}
        <View style={styles.rainbow} accessible={false}>
          {PASTEL_RAINBOW.map((c) => <View key={c} style={[styles.rainbowSeg, { backgroundColor: c }]} />)}
        </View>

        {/* ── Search ───────────────────────────────────────────────────────── */}
        <View style={styles.search}>
          <Ionicons name="search-outline" size={18} color={C.textMid} />
          <TextInput
            style={styles.searchInput}
            placeholder={t('Search pathways, tools, resources', 'Buscar caminos, herramientas, recursos')}
            placeholderTextColor={C.textMid}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={() => handleSearch(searchQuery)}
            returnKeyType="search"
            accessibilityLabel={t('Search', 'Buscar')}
          />
        </View>

        {/* ── Pick up where you left off / start here ──────────────────────── */}
        {profoundMode ? (
          <>
            <View style={styles.sosCard}>
              <View style={styles.sosCardTop}>
                <View style={styles.sosCardIcon}><Ionicons name="help-buoy-outline" size={24} color={SOS_INK} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sosCardTitle} accessibilityRole="header">{t('Hard moment right now?', '¿Un momento difícil ahora?')}</Text>
                  <Text style={styles.sosCardSub}>{t('SOS+ walks you through it one step at a time.', 'SOS+ te guía paso a paso.')}</Text>
                </View>
              </View>
              <TouchableOpacity style={styles.sosCardBtn} onPress={() => router.push('/profound-autism/sos-plus' as any)} activeOpacity={0.85} accessibilityRole="button">
                <Text style={styles.sosCardBtnText}>{t('Open SOS+', 'Abrir SOS+')}</Text>
              </TouchableOpacity>
            </View>

            {PROFOUND_GROUPS.map((g, gi) => (
              <View key={g.en} style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle} accessibilityRole="header">{t(g.en, g.es)}</Text>
                  {gi === 0 && (
                    <TouchableOpacity style={styles.sectionLink} onPress={() => router.push('/profound-autism' as any)} accessibilityRole="button">
                      <Text style={styles.sectionLinkText}>{t('See all', 'Ver todo')}</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <View style={styles.toolRow}>
                  {g.tools.map((tool) => (
                    <TouchableOpacity key={tool.id} style={styles.toolTile} onPress={() => router.push(tool.route as any)} activeOpacity={0.85} accessibilityRole="button">
                      <View style={[styles.toolIcon, { backgroundColor: g.tint }]}>
                        <Ionicons name={tool.ion} size={20} color={g.ink} />
                      </View>
                      <Text style={styles.toolLabel}>{t(tool.en, tool.es)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
          </>
        ) : heroPathway ? (
          <View style={styles.hero}>
            <Text style={styles.heroEyebrow}>{t('Pick up where you left off', 'Continúa donde lo dejaste')}</Text>
            <View>
              <Text style={styles.heroTitle} accessibilityRole="header">{heroPathway.name}</Text>
              <Text style={styles.heroSub}>{heroPathway.sub}</Text>
            </View>
            <View style={styles.heroSteps} accessible accessibilityLabel={heroPathway.sub}>
              {Array.from({ length: heroPathway.total }).map((_, i) => (
                <View
                  key={i}
                  style={[styles.heroStep, { backgroundColor: i < heroPathway.progress ? PASTEL_RAINBOW[i % PASTEL_RAINBOW.length] : 'rgba(255,255,255,0.28)' }]}
                />
              ))}
            </View>
            <TouchableOpacity style={styles.heroBtn} onPress={() => openPathway(heroPathway)} activeOpacity={0.85} accessibilityRole="button">
              <Text style={styles.heroBtnText}>{t('Continue', 'Continuar')}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.hero}>
            <Text style={styles.heroEyebrow}>{t('Start here', 'Empieza aquí')}</Text>
            <View>
              <Text style={styles.heroTitle} accessibilityRole="header">{t('Choose your first step', 'Elige tu primer paso')}</Text>
              <Text style={styles.heroSub}>
                {t('Every tool is free. Pick whichever fits today.', 'Todas las herramientas son gratis. Elige la que te sirva hoy.')}
              </Text>
            </View>
            <View style={styles.heroStarts}>
              {[
                { ion: 'map-outline' as IonName, label: t('Start a pathway', 'Iniciar un camino'), route: '/tools' },
                { ion: 'create-outline' as IonName, label: t('Log an observation', 'Registrar una observación'), route: '/observations/new-entry' },
                { ion: 'medkit-outline' as IonName, label: t('Find a provider', 'Buscar un proveedor'), route: '/provider-directory' },
              ].map((a) => (
                <TouchableOpacity key={a.route} style={styles.heroStart} onPress={() => router.push(a.route as any)} activeOpacity={0.85} accessibilityRole="button">
                  <Ionicons name={a.ion} size={20} color={C.purpleDark} />
                  <Text style={styles.heroStartText}>{a.label}</Text>
                  <Ionicons name="chevron-forward" size={18} color={C.purpleDark} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* ── Coming up (next 30 days) ─────────────────────────────────────── */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle} accessibilityRole="header">{t('Coming up', 'Próximamente')}</Text>
            <TouchableOpacity style={styles.sectionLink} onPress={() => router.push('/services-tracker' as any)} accessibilityRole="button">
              <Text style={styles.sectionLinkText}>{t('See all', 'Ver todo')}</Text>
            </TouchableOpacity>
          </View>
          {upcomingReminders.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>
                {t('Nothing scheduled in the next 30 days. Add therapy sessions, evaluations or IEP meetings to see them here.',
                   'Nada programado en los próximos 30 días. Agrega terapias, evaluaciones o reuniones IEP para verlas aquí.')}
              </Text>
              <TouchableOpacity style={styles.outlineBtn} onPress={() => router.push('/services-tracker' as any)} accessibilityRole="button">
                <Ionicons name="add" size={18} color={C.purpleDark} />
                <Text style={styles.outlineBtnText}>{t('Add to Services Tracker', 'Agregar al Rastreador')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            upcomingReminders.map((r, i) => {
              const look = EVENT_LOOKS[i % EVENT_LOOKS.length];
              return (
                <View key={`${r.title}-${i}`} style={styles.eventRow}>
                  <TouchableOpacity style={styles.eventMain} onPress={() => router.push('/services-tracker' as any)} activeOpacity={0.85} accessibilityRole="button">
                    <View style={[styles.dateTile, { backgroundColor: look.tint }]}>
                      <Text style={[styles.dateMonth, { color: look.ink }]}>{r.date.toLocaleDateString([], { month: 'short' })}</Text>
                      <Text style={[styles.dateDay, { color: look.ink }]}>{r.date.getDate()}</Text>
                    </View>
                    <View style={styles.eventBody}>
                      <Text style={styles.eventTitle} numberOfLines={1}>{r.title}</Text>
                      <Text style={styles.eventWhen}>{formatReminderDate(r.date)}</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.eventCal} onPress={() => addToCalendar(r.title, r.date)}
                    accessibilityRole="button" accessibilityLabel={t(`Add ${r.title} to calendar`, `Agregar ${r.title} al calendario`)}
                  >
                    <Ionicons name="calendar-outline" size={20} color={C.purpleDark} />
                  </TouchableOpacity>
                </View>
              );
            })
          )}
        </View>

        {/* ── Daily observation ────────────────────────────────────────────── */}
        <TouchableOpacity style={styles.logBtn} onPress={() => router.push('/observations/new-entry' as any)} activeOpacity={0.85} accessibilityRole="button">
          <Ionicons name="add" size={20} color={C.purpleDark} />
          <View>
            <Text style={styles.logBtnText}>{t("Add today's observation", 'Agregar la observación de hoy')}</Text>
            {obsCount > 0 && (
              <Text style={styles.logBtnSub}>{t(`${obsCount} logged this week`, `${obsCount} registradas esta semana`)}</Text>
            )}
          </View>
        </TouchableOpacity>

        {/* ── Your pathways ────────────────────────────────────────────────── */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle} accessibilityRole="header">{t('Your pathways', 'Tus caminos')}</Text>
            <TouchableOpacity style={styles.sectionLink} onPress={() => router.push('/tools' as any)} accessibilityRole="button">
              <Text style={styles.sectionLinkText}>{t('See all', 'Ver todo')}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.listCard}>
            {PATHWAY_CARDS.map((p, i) => {
              const pct = p.total > 0 ? Math.round((p.progress / p.total) * 100) : 0;
              return (
                <TouchableOpacity
                  key={p.id} style={[styles.pathwayRow, i > 0 && styles.pathwayRowRule]}
                  onPress={() => openPathway(p)} activeOpacity={0.85}
                  accessibilityRole="button" accessibilityLabel={`${p.name}. ${p.sub}`}
                >
                  <View style={[styles.iconTile, { backgroundColor: p.iconBg }]}>
                    <Ionicons name={p.ion} size={21} color={p.ink} />
                  </View>
                  <View style={styles.pathwayBody}>
                    <View style={styles.pathwayTop}>
                      <Text style={styles.pathwayName} numberOfLines={1}>{p.name}</Text>
                      <Text style={styles.pathwayStep} numberOfLines={1}>{p.sub}</Text>
                    </View>
                    {p.total > 0 && (
                      <View style={styles.track}>
                        <View style={[styles.trackFill, { width: `${Math.max(pct, 4)}%` as any, backgroundColor: p.ink }]} />
                      </View>
                    )}
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={C.textMid} />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* ── Quick tools (the tool groups above replace these in profound mode) ── */}
        {!profoundMode && <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle} accessibilityRole="header">{t('Quick tools', 'Herramientas rápidas')}</Text>
            <TouchableOpacity style={styles.sectionLink} onPress={openPinManager} accessibilityRole="button">
              <Text style={styles.sectionLinkText}>{t('Edit', 'Editar')}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.toolRow}>
            {pinnedTileData.map((tool) => (
              <TouchableOpacity key={tool.id} style={styles.toolTile} onPress={() => router.push(tool.route as any)} activeOpacity={0.85} accessibilityRole="button">
                <View style={[styles.toolIcon, { backgroundColor: tool.bg }]}>
                  <Ionicons name={tool.ion} size={20} color={tool.textColor} />
                </View>
                <Text style={styles.toolLabel}>{tool.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>}

        {/* ── Family Navigation ────────────────────────────────────────────── */}
        <TouchableOpacity style={styles.navCard} onPress={() => router.push('/support' as any)} activeOpacity={0.9} accessibilityRole="button">
          <View style={{ flex: 1 }}>
            <Text style={styles.navCardTitle}>{t('Family Navigation', 'Navegación Familiar')}</Text>
            <Text style={styles.navCardSub}>
              {t('Free 1:1 guidance from parents who have lived this. Reach out anytime.', 'Orientación gratuita de padres que lo han vivido. Escríbenos cuando quieras.')}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={C.purpleDark} />
        </TouchableOpacity>
      </ScrollView>

      {/* ── Bottom bar ─────────────────────────────────────────────────────── */}
      <View style={[styles.bottomNav, { paddingBottom: insets.bottom + SP.xs }]}>
        <TouchableOpacity style={styles.navItem} onPress={() => {}} activeOpacity={0.7} accessibilityRole="button" accessibilityState={{ selected: true }}>
          <Ionicons name="home" size={22} color={C.purpleDark} />
          <Text style={[styles.navLabel, { color: C.purpleDark, fontWeight: '700' }]}>{t('Home', 'Inicio')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem} onPress={() => router.push('/tools' as any)} activeOpacity={0.7} accessibilityRole="button">
          <Ionicons name="map-outline" size={22} color={C.textMid} />
          <Text style={styles.navLabel}>{t('Pathways', 'Caminos')}</Text>
        </TouchableOpacity>
        <View style={styles.navSosWrap}>
          <TouchableOpacity
            style={styles.sosBtn}
            onPress={() => router.push((concerns.includes('profound') ? '/profound-autism' : '/parenting-pathways') as any)}
            activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={t('SOS, help in the moment', 'SOS, ayuda en el momento')}
          >
            <Text style={styles.sosBtnText}>SOS</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.navItem} onPress={() => router.push('/tools' as any)} activeOpacity={0.7} accessibilityRole="button">
          <Ionicons name="grid-outline" size={22} color={C.textMid} />
          <Text style={styles.navLabel}>{t('Tools', 'Herramientas')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem} onPress={() => router.push('/settings' as any)} activeOpacity={0.7} accessibilityRole="button">
          <Ionicons name="person-outline" size={22} color={C.textMid} />
          <Text style={styles.navLabel}>{t('Profile', 'Perfil')}</Text>
        </TouchableOpacity>
      </View>

      <HamburgerMenu visible={menuOpen} onClose={() => setMenuOpen(false)} />

      <NotificationPrimer
        visible={primerVisible}
        variant={primerVariant}
        onEnable={onPrimerEnable}
        onDismiss={onPrimerDismiss}
      />

      <EmailUpdatesSheet
        visible={emailAskVisible}
        source="onboarding"
        onClose={() => setEmailAskVisible(false)}
      />

      {/* ── MANAGE PINNED TOOLS MODAL ───────────────────────────────────────────────────── */}
      <Modal visible={showPinManager} animationType="slide" transparent>
        <View style={styles.pinModalOverlay}>
          <View style={styles.pinModalCard}>
            <Text style={styles.pinModalTitle}>{t('Manage Pinned Tools', 'Administrar Herramientas')}</Text>
            <Text style={styles.pinModalSub}>
              {t('Pick up to 3 tools to pin to your dashboard.', 'Elige hasta 3 herramientas para fijar.')}
            </Text>
            {ALL_TOOLS.map((tool) => {
              const isPinned = draftPinned.includes(tool.id);
              return (
                <TouchableOpacity
                  key={tool.id}
                  style={[styles.pinToolRow, isPinned && styles.pinToolRowSelected, { borderColor: isPinned ? C.purple : C.border }]}
                  onPress={() => toggleDraftPin(tool.id)}
                  activeOpacity={0.8}
                >
                  <View style={[styles.pinToolIcon, { backgroundColor: tool.bg }]}>
                    <Ionicons name={tool.ion} size={22} color={tool.textColor} />
                  </View>
                  <Text style={[styles.pinToolName, isPinned && { color: C.purple }]}>{tool.name}</Text>
                  <View style={[styles.pinToolCheck, isPinned && styles.pinToolCheckSelected]}>
                    {isPinned && <Ionicons name="checkmark" size={15} color={C.white} />}
                  </View>
                </TouchableOpacity>
              );
            })}
            <View style={styles.pinModalBtns}>
              <TouchableOpacity style={styles.pinModalCancel} onPress={() => setShowPinManager(false)}>
                <Text style={styles.pinModalCancelText}>{t('Cancel', 'Cancelar')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.pinModalSave} onPress={savePinnedTools}>
                <Text style={styles.pinModalSaveText}>{t('Save', 'Guardar')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: SP.xl, paddingBottom: SP.xxl, gap: SP.xl },

  // Greeting
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: SP.md },
  headerLeft: { flex: 1 },
  greetingSmall: { fontSize: 14, fontWeight: '600', color: C.textMid },
  greetingName: { marginTop: 2, fontSize: 28, lineHeight: 34, fontWeight: '800', color: C.text, letterSpacing: -0.5 },
  greetingSub: { marginTop: 6, fontSize: 14, color: C.textMid },
  avatar: {
    width: 52, height: 52, borderRadius: 18, backgroundColor: C.lavender, borderWidth: 2, borderColor: C.white,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  avatarImage: { width: 52, height: 52 },
  avatarEmoji: { fontSize: 26 },
  avatarText: { fontSize: 17, fontWeight: '800', color: C.purpleDark },

  rainbow: { flexDirection: 'row', gap: 4, marginTop: -SP.sm },
  rainbowSeg: { flex: 1, height: 5, borderRadius: 3 },

  // Search
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 14,
    borderRadius: 14, backgroundColor: C.white, borderWidth: 1, borderColor: C.border,
  },
  searchInput: { flex: 1, fontSize: 15, color: C.text, paddingVertical: SP.sm },

  // Hero
  hero: { padding: SP.lg, borderRadius: 20, backgroundColor: C.purpleDark, gap: SP.md },
  heroEyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: C.lavender },
  heroTitle: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: C.white },
  heroSub: { marginTop: 4, fontSize: 14, lineHeight: 20, color: C.lavender },
  heroSteps: { flexDirection: 'row', gap: 5 },
  heroStep: { flex: 1, height: 6, borderRadius: 3 },
  heroBtn: { minHeight: 48, borderRadius: 14, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  heroBtnText: { fontSize: 15, fontWeight: '700', color: C.purpleDark },
  heroStarts: { gap: SP.sm },
  heroStart: {
    minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: SP.md, paddingHorizontal: 14,
    borderRadius: 14, backgroundColor: C.white,
  },
  heroStartText: { flex: 1, fontSize: 15, fontWeight: '700', color: C.purpleDark },

  // SOS+ card (profound autism mode)
  sosCard: { padding: SP.lg, borderRadius: 20, backgroundColor: C.peach, gap: SP.md },
  sosCardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: SP.md },
  sosCardIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  sosCardTitle: { fontSize: 19, lineHeight: 24, fontWeight: '800', color: '#5E1F1F' },
  sosCardSub: { marginTop: 4, fontSize: 14, lineHeight: 20, color: '#5E1F1F' },
  sosCardBtn: { minHeight: 50, borderRadius: 14, backgroundColor: SOS_INK, alignItems: 'center', justifyContent: 'center' },
  sosCardBtnText: { fontSize: 15, fontWeight: '700', color: C.white },

  // Sections
  section: { gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: C.text },
  sectionLink: { minHeight: 44, justifyContent: 'center', paddingLeft: SP.md },
  sectionLinkText: { fontSize: 14, fontWeight: '700', color: C.purpleDark },

  // Coming up
  eventRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, backgroundColor: C.white, borderWidth: 1, borderColor: C.border },
  eventMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SP.md, paddingVertical: SP.md, paddingLeft: 14 },
  dateTile: { width: 46, paddingVertical: 6, borderRadius: 12, alignItems: 'center' },
  dateMonth: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  dateDay: { fontSize: 18, lineHeight: 21, fontWeight: '800' },
  eventBody: { flex: 1 },
  eventTitle: { fontSize: 15, fontWeight: '700', color: C.text },
  eventWhen: { marginTop: 2, fontSize: 13, color: C.textMid },
  eventCal: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  emptyCard: { padding: SP.lg, borderRadius: 16, backgroundColor: C.white, borderWidth: 1, borderColor: C.border, gap: SP.md },
  emptyText: { fontSize: 14, lineHeight: 20, color: C.textMid },
  outlineBtn: {
    minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderRadius: 14, borderWidth: 1.5, borderColor: C.purpleDark, backgroundColor: C.white,
  },
  outlineBtnText: { fontSize: 14, fontWeight: '700', color: C.purpleDark },

  // Daily observation
  logBtn: {
    minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: SP.lg, paddingVertical: SP.sm,
    borderRadius: 16, borderWidth: 1.5, borderColor: C.purpleDark, backgroundColor: '#F4F0FF',
  },
  logBtnText: { fontSize: 15, fontWeight: '700', color: C.purpleDark },
  logBtnSub: { marginTop: 1, fontSize: 12, color: C.purpleDark },

  // Pathways list
  listCard: { borderRadius: 20, backgroundColor: C.white, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  pathwayRow: { flexDirection: 'row', alignItems: 'center', gap: SP.md, padding: 14 },
  pathwayRowRule: { borderTopWidth: 1, borderTopColor: C.border },
  iconTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pathwayBody: { flex: 1 },
  pathwayTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: SP.sm },
  pathwayName: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: C.text },
  pathwayStep: { flexShrink: 0, maxWidth: '55%', fontSize: 12, fontWeight: '600', color: C.textMid },
  track: { marginTop: SP.sm, height: 6, borderRadius: 3, backgroundColor: '#ECEAF4', overflow: 'hidden' },
  trackFill: { height: 6, borderRadius: 3 },

  // Quick tools
  toolRow: { flexDirection: 'row', gap: 10 },
  toolTile: {
    flex: 1, minHeight: 96, paddingVertical: SP.md, paddingHorizontal: SP.sm, borderRadius: 18,
    backgroundColor: C.white, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center', gap: SP.sm,
  },
  toolIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  toolLabel: { fontSize: 13, lineHeight: 16, fontWeight: '700', color: C.text, textAlign: 'center' },

  // Family Navigation
  navCard: {
    flexDirection: 'row', alignItems: 'center', gap: SP.md, padding: SP.lg,
    borderRadius: 18, backgroundColor: C.white, borderWidth: 1, borderColor: C.border,
  },
  navCardTitle: { fontSize: 15, fontWeight: '700', color: C.text },
  navCardSub: { marginTop: 3, fontSize: 13, lineHeight: 19, color: C.textMid },

  // Bottom bar
  bottomNav: {
    flexDirection: 'row', alignItems: 'center', paddingTop: SP.sm, paddingHorizontal: SP.sm,
    backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.border,
  },
  navItem: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3 },
  navLabel: { fontSize: 11, fontWeight: '600', color: C.textMid },
  navSosWrap: { flex: 1, alignItems: 'center' },
  sosBtn: {
    width: 60, height: 60, borderRadius: 30, marginTop: -30, backgroundColor: C.sosDark,
    borderWidth: 4, borderColor: C.white, alignItems: 'center', justifyContent: 'center',
    shadowColor: C.sosDark, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 6,
  },
  sosBtnText: { fontSize: 14, fontWeight: '800', color: C.white, letterSpacing: 0.5 },

  // Manage Pinned Tools modal
  pinModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  pinModalCard: {
    backgroundColor: C.white, borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg,
    padding: SP.xl, paddingBottom: 40,
  },
  pinModalTitle: { fontSize: 18, fontWeight: '700', color: C.text, marginBottom: SP.xs, textAlign: 'center' },
  pinModalSub: { fontSize: 13, color: C.textMid, textAlign: 'center', marginBottom: SP.lg },
  pinToolRow: {
    flexDirection: 'row', alignItems: 'center', gap: SP.md,
    borderWidth: 1.5, borderRadius: R.md, padding: SP.md, marginBottom: SP.sm,
    backgroundColor: C.bg,
  },
  pinToolRowSelected: { backgroundColor: '#F0EDFF' },
  pinToolIcon: { width: 44, height: 44, borderRadius: R.sm, alignItems: 'center', justifyContent: 'center' },
  pinToolName: { flex: 1, fontSize: 15, fontWeight: '600', color: C.text },
  pinToolCheck: {
    width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.border,
    alignItems: 'center', justifyContent: 'center', backgroundColor: C.white,
  },
  pinToolCheckSelected: { backgroundColor: C.purple, borderColor: C.purple },
  pinToolCheckText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  pinModalBtns: { flexDirection: 'row', gap: SP.md, marginTop: SP.xl },
  pinModalCancel: {
    flex: 1, paddingVertical: SP.md, borderRadius: R.sm,
    backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, alignItems: 'center',
  },
  pinModalCancelText: { fontSize: 15, color: C.textMid, fontWeight: '600' },
  pinModalSave: {
    flex: 2, paddingVertical: SP.md, borderRadius: R.sm,
    backgroundColor: C.purple, alignItems: 'center',
  },
  pinModalSaveText: { fontSize: 15, color: '#fff', fontWeight: '700' },
});
