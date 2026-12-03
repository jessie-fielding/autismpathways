/**
 * Provider Directory
 *
 * Two steps:
 *   1. "need"    — pick one or more kinds of help, what matters most, and where.
 *   2. "results" — large profile cards. "For you" is exactly what was picked;
 *                  "All providers" drops the filters; then one bubble per
 *                  specialty, the picked ones first in the order they were picked.
 *
 * The choices are remembered on the device, so a returning family lands on
 * their results. Everything here is free: there is no locked state.
 */
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  FlatList, Linking, Modal, Image, ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, FONT_SIZES, RADIUS, SHADOWS } from '../../lib/theme';
import { PROVIDERS, MEDICAL_PROVIDERS, Provider } from '../../lib/providerData';
import { fetchLiveProviders, LiveProvider } from '../../services/api';
import { useNearMeState } from '../../hooks/useNearMeState';
import { trackProviderDirectoryOpened, trackProviderDirectorySearched, trackProviderSearchNoResults, logScreenView, useScreenTime } from '../../lib/analytics';

const US_STATES = [
  { code: 'ALL', name: 'Any state' },
  { code: 'AL', name: 'Alabama' }, { code: 'AK', name: 'Alaska' }, { code: 'AZ', name: 'Arizona' },
  { code: 'AR', name: 'Arkansas' }, { code: 'CA', name: 'California' }, { code: 'CO', name: 'Colorado' },
  { code: 'CT', name: 'Connecticut' }, { code: 'DE', name: 'Delaware' }, { code: 'FL', name: 'Florida' },
  { code: 'GA', name: 'Georgia' }, { code: 'HI', name: 'Hawaii' }, { code: 'ID', name: 'Idaho' },
  { code: 'IL', name: 'Illinois' }, { code: 'IN', name: 'Indiana' }, { code: 'IA', name: 'Iowa' },
  { code: 'KS', name: 'Kansas' }, { code: 'KY', name: 'Kentucky' }, { code: 'LA', name: 'Louisiana' },
  { code: 'ME', name: 'Maine' }, { code: 'MD', name: 'Maryland' }, { code: 'MA', name: 'Massachusetts' },
  { code: 'MI', name: 'Michigan' }, { code: 'MN', name: 'Minnesota' }, { code: 'MS', name: 'Mississippi' },
  { code: 'MO', name: 'Missouri' }, { code: 'MT', name: 'Montana' }, { code: 'NE', name: 'Nebraska' },
  { code: 'NV', name: 'Nevada' }, { code: 'NH', name: 'New Hampshire' }, { code: 'NJ', name: 'New Jersey' },
  { code: 'NM', name: 'New Mexico' }, { code: 'NY', name: 'New York' }, { code: 'NC', name: 'North Carolina' },
  { code: 'ND', name: 'North Dakota' }, { code: 'OH', name: 'Ohio' }, { code: 'OK', name: 'Oklahoma' },
  { code: 'OR', name: 'Oregon' }, { code: 'PA', name: 'Pennsylvania' }, { code: 'RI', name: 'Rhode Island' },
  { code: 'SC', name: 'South Carolina' }, { code: 'SD', name: 'South Dakota' }, { code: 'TN', name: 'Tennessee' },
  { code: 'TX', name: 'Texas' }, { code: 'UT', name: 'Utah' }, { code: 'VT', name: 'Vermont' },
  { code: 'VA', name: 'Virginia' }, { code: 'WA', name: 'Washington' }, { code: 'WV', name: 'West Virginia' },
  { code: 'WI', name: 'Wisconsin' }, { code: 'WY', name: 'Wyoming' }, { code: 'DC', name: 'Washington D.C.' },
];

// ── Kinds of help (these are the specialties the directory data actually has) ──
type Need = 'ABA Therapy' | 'Speech & OT' | 'Psychiatry' | 'Advocacy' | 'Medical' | 'National Directory';
const NEEDS: { id: Need; label: string; icon: keyof typeof Ionicons.glyphMap; tint: string; ink: string }[] = [
  { id: 'ABA Therapy',        label: 'ABA therapy',          icon: 'extension-puzzle-outline', tint: COLORS.lavender, ink: COLORS.purpleDark },
  { id: 'Speech & OT',        label: 'Speech and OT',        icon: 'chatbubbles-outline',      tint: COLORS.mint,     ink: '#0A7A5A' },
  { id: 'Psychiatry',         label: 'Psychiatry',           icon: 'medkit-outline',           tint: COLORS.yellow,   ink: '#7A6020' },
  { id: 'Advocacy',           label: 'Advocacy',             icon: 'people-outline',           tint: COLORS.blue,     ink: '#2C5F8A' },
  { id: 'Medical',            label: 'Doctors and dentists', icon: 'pulse-outline',            tint: COLORS.peach,    ink: '#9A4A1E' },
  { id: 'National Directory', label: 'National resources',   icon: 'globe-outline',            tint: COLORS.lavender, ink: COLORS.purpleDark },
];
const NEED_BY_ID = Object.fromEntries(NEEDS.map((n) => [n.id, n])) as Record<Need, typeof NEEDS[number]>;

type PrefId = 'accepting' | 'medicaid' | 'verified';
const PREFS: { id: PrefId; label: string }[] = [
  { id: 'accepting', label: 'Accepting new families' },
  { id: 'medicaid',  label: 'Takes Medicaid' },
  { id: 'verified',  label: 'Verified' },
];

const MEDICAL_TYPES = ['All', 'Pediatrician', 'Dentist', 'Orthodontist'] as const;
type MedicalType = typeof MEDICAL_TYPES[number];

const STORAGE_KEY = 'ap_provider_dir_choices_v2';
const INK = COLORS.purpleDark;        // primary action colour (passes contrast on white)
const MUTED = COLORS.textMid;         // small grey text that still passes contrast

// ── One shape for every listing, whatever its source ─────────────────────────
type Listing = {
  key: string;
  id: string;
  name: string;
  need: Need | null;          // null = a specialty we have no bubble for
  specialtyLabel: string;
  medicalType?: string;
  states: string[];           // 'ALL' = nationwide
  city: string;
  accepting: boolean;
  medicaid: boolean;
  verified: boolean;
  canConnect: boolean;        // provider is on the app and open to connection requests
  county: string;
  phone: string;
  logoUrl: string;
  bannerUrl: string;
  blurb: string;
  searchText: string;
  facts: { label: string; value: string }[];
  rank: number;               // lower shows first
};

function toNeed(specialty: string | null | undefined): Need | null {
  const s = (specialty || '').toLowerCase();
  if (!s) return null;
  if (s.includes('aba') || s.includes('behavior')) return 'ABA Therapy';
  if (s.includes('speech') || s.includes('occupational') || /\bot\b/.test(s)) return 'Speech & OT';
  if (s.includes('psych')) return 'Psychiatry';
  if (s.includes('advoc')) return 'Advocacy';
  if (s.includes('national')) return 'National Directory';
  if (s.includes('medical') || s.includes('pediatric') || s.includes('dent')) return 'Medical';
  return null;
}

function initialsOf(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(' ').filter(Boolean);
  return ((words[0]?.[0] || '') + (words[1]?.[0] || '')).toUpperCase() || '?';
}

function fromStatic(p: Provider): Listing {
  const nationwide = p.states.includes('ALL');
  const where = nationwide ? 'Nationwide' : (p.city ? `${p.city}, ${p.states[0]}` : p.states.slice(0, 3).join(', '));
  return {
    key: `s-${p.id}`, id: p.id, name: p.name,
    need: p.specialty, specialtyLabel: NEED_BY_ID[p.specialty]?.label || p.specialty,
    medicalType: p.medicalType, states: p.states, city: p.city || '',
    accepting: !!p.acceptingPatients, medicaid: !!p.medicaidAccepted, verified: !!p.caregiverVerified,
    canConnect: false, county: '', phone: p.phone || '', logoUrl: '', bannerUrl: '',
    blurb: p.description || '',
    searchText: `${p.name} ${p.type} ${p.description} ${(p.tags || []).join(' ')}`.toLowerCase(),
    facts: [
      { label: 'Type', value: p.type || 'Provider' },
      { label: 'Location', value: where },
      { label: 'Medicaid', value: p.medicaidAccepted ? 'Accepted' : 'Not listed' },
    ],
    rank: p.featured ? 2 : 3,
  };
}

function fromLive(p: LiveProvider, canConnect: boolean): Listing {
  const need = toNeed(p.specialty);
  const state = p.state || '';
  const nationwide = !state || state === 'National';
  const where = nationwide ? 'Nationwide' : (p.city ? `${p.city}, ${state}` : state);
  const facts: { label: string; value: string }[] = [];
  if (p.agesServed) facts.push({ label: 'Ages', value: p.agesServed });
  facts.push({ label: 'Location', value: where });
  facts.push({ label: 'Medicaid', value: p.medicaidAccepted ? 'Accepted' : 'Not listed' });
  if (p.telehealth) facts.push({ label: 'Telehealth', value: 'Offered' });
  if (p.languages && p.languages.length) facts.push({ label: 'Languages', value: p.languages.join(', ') });
  const name = p.practiceName || p.providerName || 'Provider';
  return {
    key: `l-${p.id}`, id: String(p.id), name,
    need, specialtyLabel: need ? NEED_BY_ID[need].label : (p.specialty || 'Provider'),
    states: nationwide ? ['ALL'] : [state], city: p.city || '',
    accepting: !!p.acceptingNew, medicaid: !!p.medicaidAccepted,
    verified: p.verificationStatus === 'verified' || p.source === 'admin_approved',
    canConnect, county: p.county || '', phone: p.phone || '',
    logoUrl: p.logoUrl || '', bannerUrl: (p as any).bannerUrl || '',
    blurb: p.bio || (p as any).description || '',
    searchText: `${name} ${p.providerName || ''} ${p.specialty || ''} ${p.bio || ''} ${(p.tags || []).join(' ')}`.toLowerCase(),
    facts: facts.slice(0, 3),
    rank: canConnect ? 0 : 1,
  };
}

const STATIC_LISTINGS: Listing[] = [...PROVIDERS, ...MEDICAL_PROVIDERS].map(fromStatic);

type Choices = {
  needs: Need[];
  prefs: Record<PrefId, boolean>;
  where: 'near' | 'state';
  state: string;   // 2-letter code or 'ALL'
  city: string;    // only set by Near me
};
const DEFAULT_CHOICES: Choices = { needs: [], prefs: { accepting: false, medicaid: false, verified: false }, where: 'state', state: 'ALL', city: '' };

type Bubble = 'you' | 'all' | Need;

// ── Card ─────────────────────────────────────────────────────────────────────
function ProviderCard({ item, onOpen, onConnect }: { item: Listing; onOpen: () => void; onConnect: () => void }) {
  const look = item.need ? NEED_BY_ID[item.need] : NEEDS[0];
  return (
    <View style={styles.card}>
      {item.bannerUrl ? (
        <Image source={{ uri: item.bannerUrl }} style={styles.banner} resizeMode="cover" accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.banner, { backgroundColor: look.tint }]} />
      )}
      <View style={styles.cardBody}>
        <View style={styles.cardTopRow}>
          {item.logoUrl ? (
            <Image source={{ uri: item.logoUrl }} style={styles.logo} resizeMode="cover" accessibilityLabel={`${item.name} logo`} />
          ) : (
            <View style={[styles.logo, styles.logoFallback]} accessible={false}>
              <Text style={[styles.logoInitials, { color: look.ink }]}>{initialsOf(item.name)}</Text>
            </View>
          )}
          <View style={[styles.status, { backgroundColor: item.accepting ? COLORS.successBg : COLORS.warningBg }]}>
            <View style={[styles.statusDot, { backgroundColor: item.accepting ? COLORS.teal : '#E0A92E' }]} />
            <Text style={[styles.statusText, { color: item.accepting ? COLORS.successText : COLORS.warningText }]}>
              {item.accepting ? 'Accepting now' : 'Waitlist'}
            </Text>
          </View>
        </View>

        <View>
          <View style={styles.nameRow}>
            <Text style={styles.cardName} numberOfLines={2}>{item.name}</Text>
            {item.verified && (
              <Ionicons name="checkmark-circle" size={18} color={INK} style={{ marginLeft: 6 }} accessibilityLabel="Verified" />
            )}
          </View>
          <Text style={styles.cardMeta} numberOfLines={1}>
            {item.specialtyLabel}{item.canConnect ? ' · On the app' : ''}
          </Text>
        </View>

        {!!item.blurb && <Text style={styles.cardBlurb} numberOfLines={2}>{item.blurb}</Text>}

        <View style={styles.facts}>
          {item.facts.map((f) => (
            <View key={f.label} style={styles.fact}>
              <Text style={styles.factLabel} numberOfLines={1}>{f.label}</Text>
              <Text style={styles.factValue} numberOfLines={1}>{f.value}</Text>
            </View>
          ))}
        </View>

        <View style={styles.actions}>
          {item.canConnect ? (
            <TouchableOpacity style={styles.primaryBtn} onPress={onConnect} activeOpacity={0.85} accessibilityRole="button">
              <Text style={styles.primaryBtnText}>Request a connection</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.primaryBtn} onPress={onOpen} activeOpacity={0.85} accessibilityRole="button">
              <Text style={styles.primaryBtnText}>View profile</Text>
            </TouchableOpacity>
          )}
          {item.canConnect && (
            <TouchableOpacity style={styles.iconBtn} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`View ${item.name} profile`}>
              <Ionicons name="person-circle-outline" size={22} color={INK} />
            </TouchableOpacity>
          )}
          {!!item.phone && (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => Linking.openURL(`tel:${item.phone.replace(/[^0-9+]/g, '')}`)}
              accessibilityRole="button" accessibilityLabel={`Call ${item.name}`}
            >
              <Ionicons name="call-outline" size={20} color={INK} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

// ── Screen ───────────────────────────────────────────────────────────────────
export default function ProviderDirectoryScreen() {
  useScreenTime('provider_directory');
  useEffect(() => { logScreenView('provider_directory'); trackProviderDirectoryOpened(); }, []);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { detectState, isDetecting, locationError } = useNearMeState();

  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<'need' | 'results'>('need');
  const [choices, setChoices] = useState<Choices>(DEFAULT_CHOICES);
  const [bubble, setBubble] = useState<Bubble>('you');
  const [medicalType, setMedicalType] = useState<MedicalType>('All');
  const [searchText, setSearchText] = useState('');
  const [showStatePicker, setShowStatePicker] = useState(false);
  const [live, setLive] = useState<Listing[]>([]);

  // Restore the last choices. A family who has already told us what they need
  // goes straight to their results.
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
      if (raw) {
        try {
          const saved = JSON.parse(raw);
          const needs = (Array.isArray(saved.needs) ? saved.needs : []).filter((n: string) => n in NEED_BY_ID);
          setChoices({ ...DEFAULT_CHOICES, ...saved, needs, prefs: { ...DEFAULT_CHOICES.prefs, ...(saved.prefs || {}) } });
          if (needs.length > 0) setScreen('results');
        } catch {}
      }
    }).catch(() => {}).finally(() => setReady(true));
  }, []);

  const update = useCallback((patch: Partial<Choices>) => {
    setChoices((prev) => {
      const next = { ...prev, ...patch };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  // Providers who registered themselves or were approved by the admin.
  useEffect(() => {
    let cancelled = false;
    fetchLiveProviders(choices.state !== 'ALL' ? choices.state : undefined).then((resp) => {
      if (cancelled) return;
      setLive([
        ...resp.openToConnect.map((p) => fromLive(p, true)),
        ...resp.adminApproved.map((p) => fromLive(p, false)),
      ]);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [choices.state]);

  // Everything in the chosen place, before need and filters.
  const inPlace = useMemo(() => {
    const all = [...live, ...STATIC_LISTINGS];
    const city = choices.where === 'near' ? choices.city.toLowerCase() : '';
    return all.filter((p) => {
      if (choices.state !== 'ALL' && !p.states.includes(choices.state) && !p.states.includes('ALL')) return false;
      if (city && p.city && !p.states.includes('ALL') && !p.city.toLowerCase().includes(city)) return false;
      return true;
    });
  }, [live, choices.state, choices.city, choices.where]);

  const passesPrefs = useCallback((p: Listing) =>
    (!choices.prefs.accepting || p.accepting) && (!choices.prefs.medicaid || p.medicaid) && (!choices.prefs.verified || p.verified),
  [choices.prefs]);

  // "For you": the picked needs plus the picked filters, in the order the needs were picked.
  const forYou = useMemo(() => {
    const order = new Map(choices.needs.map((n, i) => [n, i]));
    return inPlace
      .filter((p) => p.need !== null && order.has(p.need) && passesPrefs(p))
      .sort((a, b) => (a.rank - b.rank) || ((order.get(a.need as Need) ?? 0) - (order.get(b.need as Need) ?? 0)));
  }, [inPlace, choices.needs, passesPrefs]);

  const activePrefCount = PREFS.filter((f) => choices.prefs[f.id]).length;

  const shown = useMemo(() => {
    let list: Listing[];
    if (bubble === 'you') list = forYou;
    else if (bubble === 'all') list = [...inPlace].sort((a, b) => a.rank - b.rank);      // no filters at all
    else list = inPlace.filter((p) => p.need === bubble && passesPrefs(p)).sort((a, b) => a.rank - b.rank);
    if (bubble === 'Medical' && medicalType !== 'All') list = list.filter((p) => p.medicalType === medicalType);
    const q = searchText.trim().toLowerCase();
    if (q) list = list.filter((p) => p.searchText.includes(q));
    return list;
  }, [bubble, forYou, inPlace, passesPrefs, medicalType, searchText]);

  // Count a search once the family stops typing; record the text only when nothing matched.
  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 3) return;
    const t = setTimeout(() => {
      trackProviderDirectorySearched(q.length, shown.length > 0);
      if (shown.length === 0) trackProviderSearchNoResults(q);
    }, 900);
    return () => clearTimeout(t);
  }, [searchText, shown.length]);

  const stateName = US_STATES.find((s) => s.code === choices.state)?.name || 'Any state';
  const placeLabel = choices.where === 'near' && choices.city ? `${choices.city}, ${choices.state}` : (choices.state === 'ALL' ? 'Any state' : stateName);

  const useNearMe = async () => {
    const result = await detectState();
    if (result) update({ where: 'near', state: result.stateCode, city: result.city || '' });
  };

  const toggleNeed = (id: Need) =>
    update({ needs: choices.needs.includes(id) ? choices.needs.filter((n) => n !== id) : [...choices.needs, id] });

  const openProfile = (item: Listing) => router.push({ pathname: '/provider-directory/detail', params: { id: item.id } });
  const requestConnection = (item: Listing) => router.push({
    pathname: '/request-connection',
    params: { providerId: item.id, providerName: item.name, providerSpecialty: item.specialtyLabel, providerCounty: item.county },
  });

  // Bubbles: For you, All providers, picked needs in pick order, then the rest.
  const bubbles: { id: Bubble; label: string }[] = [
    ...(choices.needs.length ? [{ id: 'you' as Bubble, label: 'For you' }] : []),
    { id: 'all', label: 'All providers' },
    ...choices.needs.map((n) => ({ id: n as Bubble, label: NEED_BY_ID[n].label })),
    ...NEEDS.filter((n) => !choices.needs.includes(n.id)).map((n) => ({ id: n.id as Bubble, label: n.label })),
  ];

  // ── Shared pieces ──────────────────────────────────────────────────────────
  const topBar = (
    <View style={[styles.topBar, { paddingTop: insets.top + SPACING.xs }]}>
      <TouchableOpacity
        style={styles.topBarBack}
        onPress={() => router.push('/(tabs)/dashboard')}
        accessibilityRole="button" accessibilityLabel="Back to dashboard"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="chevron-back" size={20} color={INK} />
        <Text style={styles.topBarBackText}>Dashboard</Text>
      </TouchableOpacity>
      <Text style={styles.topBarTitle} numberOfLines={1}>Provider Directory</Text>
      <TouchableOpacity
        style={styles.topBarAction}
        onPress={() => router.push('/provider-directory/submit')}
        accessibilityRole="button" accessibilityLabel="Suggest a provider"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="add-circle-outline" size={24} color={INK} />
      </TouchableOpacity>
    </View>
  );

  const placeRow = (
    <View>
      <View style={styles.placeRow}>
        <TouchableOpacity
          style={[styles.placeBtn, choices.where === 'near' && styles.placeBtnOn]}
          onPress={useNearMe} disabled={isDetecting}
          accessibilityRole="button" accessibilityState={{ selected: choices.where === 'near' }}
        >
          {isDetecting
            ? <ActivityIndicator size="small" color={choices.where === 'near' ? COLORS.white : INK} />
            : <Ionicons name="navigate-outline" size={16} color={choices.where === 'near' ? COLORS.white : INK} />}
          <Text style={[styles.placeBtnText, choices.where === 'near' && styles.placeBtnTextOn]} numberOfLines={1}>
            {choices.where === 'near' && choices.city ? choices.city : 'Near me'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.placeBtn, choices.where === 'state' && styles.placeBtnOn]}
          onPress={() => setShowStatePicker(true)}
          accessibilityRole="button" accessibilityState={{ selected: choices.where === 'state' }}
        >
          <Ionicons name="map-outline" size={16} color={choices.where === 'state' ? COLORS.white : INK} />
          <Text style={[styles.placeBtnText, choices.where === 'state' && styles.placeBtnTextOn]} numberOfLines={1}>
            {choices.where === 'state' ? stateName : 'Pick a state'}
          </Text>
          <Ionicons name="chevron-down" size={14} color={choices.where === 'state' ? COLORS.white : INK} />
        </TouchableOpacity>
      </View>
      {!!locationError && <Text style={styles.placeError}>{locationError}</Text>}
    </View>
  );

  const statePicker = (
    <Modal visible={showStatePicker} transparent animationType="slide" onRequestClose={() => setShowStatePicker(false)}>
      <TouchableOpacity style={styles.modalScrim} activeOpacity={1} onPress={() => setShowStatePicker(false)} accessibilityLabel="Close" />
      <View style={[styles.modalSheet, { paddingBottom: insets.bottom + SPACING.lg }]}>
        <View style={styles.modalHandle} />
        <Text style={styles.modalTitle}>Where are you looking?</Text>
        <ScrollView showsVerticalScrollIndicator={false}>
          {US_STATES.map((s) => {
            const on = choices.where === 'state' && choices.state === s.code;
            return (
              <TouchableOpacity
                key={s.code} style={[styles.stateOption, on && styles.stateOptionOn]}
                onPress={() => { update({ where: 'state', state: s.code, city: '' }); setShowStatePicker(false); }}
                accessibilityRole="button" accessibilityState={{ selected: on }}
              >
                <Text style={[styles.stateOptionText, on && styles.stateOptionTextOn]}>{s.name}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );

  if (!ready) return <View style={styles.container}>{topBar}</View>;

  // ── Step 1: what do you need ───────────────────────────────────────────────
  if (screen === 'need') {
    const n = forYou.length;
    const none = choices.needs.length === 0;
    return (
      <View style={styles.container}>
        {topBar}
        <ScrollView contentContainerStyle={styles.needContent} showsVerticalScrollIndicator={false}>
          <View>
            <Text style={styles.h1}>What kind of help are you looking for?</Text>
            <Text style={styles.lead}>Pick as many as you need.</Text>
          </View>

          <View style={styles.needGrid}>
            {NEEDS.map((need) => {
              const on = choices.needs.includes(need.id);
              return (
                <TouchableOpacity
                  key={need.id} style={[styles.needTile, on && styles.needTileOn]}
                  onPress={() => toggleNeed(need.id)} activeOpacity={0.85}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={need.label}
                >
                  <View style={styles.needTileTop}>
                    <View style={[styles.needIcon, { backgroundColor: need.tint }]}>
                      <Ionicons name={need.icon} size={17} color={need.ink} />
                    </View>
                    {on && <Ionicons name="checkmark-circle" size={22} color={INK} />}
                  </View>
                  <Text style={styles.needLabel}>{need.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View>
            <Text style={styles.sectionLabel}>What matters most</Text>
            <View style={styles.wrapRow}>
              {PREFS.map((f) => {
                const on = choices.prefs[f.id];
                return (
                  <TouchableOpacity
                    key={f.id} style={[styles.pill, on && styles.pillOn]}
                    onPress={() => update({ prefs: { ...choices.prefs, [f.id]: !on } })}
                    accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  >
                    <Text style={[styles.pillText, on && styles.pillTextOn]}>{f.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View>
            <Text style={styles.sectionLabel}>Where</Text>
            {placeRow}
            <Text style={styles.hint}>Willing to travel? Pick another state, or Any state to see everyone.</Text>
          </View>
        </ScrollView>

        <View style={[styles.needFooter, { paddingBottom: insets.bottom + SPACING.md }]}>
          <TouchableOpacity
            style={[styles.bigBtn, (none || n === 0) && styles.bigBtnOff]}
            disabled={none || n === 0}
            onPress={() => { setBubble('you'); setSearchText(''); setScreen('results'); }}
            accessibilityRole="button"
          >
            <Text style={styles.bigBtnText}>
              {none ? 'Pick at least one to continue' : n === 0 ? 'No matches yet. Loosen a filter.' : `Show ${n} ${n === 1 ? 'provider' : 'providers'}`}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={() => { setBubble('all'); setSearchText(''); setScreen('results'); }}
            accessibilityRole="button"
          >
            <Text style={styles.linkBtnText}>Browse all providers instead</Text>
          </TouchableOpacity>
        </View>
        {statePicker}
      </View>
    );
  }

  // ── Step 2: results ────────────────────────────────────────────────────────
  // "For you" only exists once a need is picked; fall back to everyone otherwise.
  const active: Bubble = bubble === 'you' && choices.needs.length === 0 ? 'all' : bubble;
  const title = active === 'you' ? 'For you' : active === 'all' ? 'All providers' : NEED_BY_ID[active].label;
  const filtersApply = active !== 'all' && activePrefCount > 0;
  const header = (
    <View style={styles.resultsHeader}>
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.h1}>{title}</Text>
          <Text style={styles.lead} numberOfLines={2}>
            {shown.length} {shown.length === 1 ? 'match' : 'matches'} · {placeLabel}
            {filtersApply ? ` · ${activePrefCount} ${activePrefCount === 1 ? 'filter' : 'filters'}` : ''}
          </Text>
        </View>
        <TouchableOpacity style={styles.changeBtn} onPress={() => setScreen('need')} accessibilityRole="button" accessibilityLabel="Change what you are looking for">
          <Text style={styles.changeBtnText}>Change</Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bubbleScroll} contentContainerStyle={styles.bubbleRow}>
        {bubbles.map((b) => {
          const on = active === b.id;
          return (
            <TouchableOpacity
              key={b.id} style={[styles.pill, on && styles.pillOn]}
              onPress={() => { setBubble(b.id); setMedicalType('All'); }}
              accessibilityRole="button" accessibilityState={{ selected: on }}
            >
              <Text style={[styles.pillText, on && styles.pillTextOn]}>{b.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {active === 'Medical' && (
        <View style={styles.wrapRow}>
          {MEDICAL_TYPES.map((t) => {
            const on = medicalType === t;
            return (
              <TouchableOpacity key={t} style={[styles.smallPill, on && styles.smallPillOn]} onPress={() => setMedicalType(t)}
                accessibilityRole="button" accessibilityState={{ selected: on }}>
                <Text style={[styles.smallPillText, on && styles.smallPillTextOn]}>{t}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {placeRow}

      <View style={styles.search}>
        <Ionicons name="search" size={18} color={MUTED} />
        <TextInput
          style={styles.searchInput} placeholder="Search these providers" placeholderTextColor={MUTED}
          value={searchText} onChangeText={setSearchText} returnKeyType="search" accessibilityLabel="Search providers"
        />
        {!!searchText && (
          <TouchableOpacity onPress={() => setSearchText('')} accessibilityRole="button" accessibilityLabel="Clear search"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Ionicons name="close-circle" size={18} color={MUTED} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      {topBar}
      <FlatList
        data={shown}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => (
          <ProviderCard item={item} onOpen={() => openProfile(item)} onConnect={() => requestConnection(item)} />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No providers match all of that yet</Text>
            <Text style={styles.emptyText}>
              {active === 'all' ? 'Try another state or a different search.' : 'Try All providers, another state, or fewer filters.'}
            </Text>
            {active !== 'all' && (
              <TouchableOpacity style={styles.emptyBtn} onPress={() => setBubble('all')} accessibilityRole="button">
                <Text style={styles.emptyBtnText}>Show all providers</Text>
              </TouchableOpacity>
            )}
          </View>
        }
        ListFooterComponent={
          <TouchableOpacity style={styles.suggest} onPress={() => router.push('/provider-directory/submit')} accessibilityRole="button">
            <View style={{ flex: 1 }}>
              <Text style={styles.suggestTitle}>Know a great provider?</Text>
              <Text style={styles.suggestText}>Suggest them and we will review the listing.</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={INK} />
          </TouchableOpacity>
        }
        contentContainerStyle={{ paddingHorizontal: SPACING.xl, paddingBottom: insets.bottom + SPACING.xxxl }}
        ItemSeparatorComponent={() => <View style={{ height: SPACING.lg }} />}
        initialNumToRender={6}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
      {statePicker}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },

  // Top bar
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.md, paddingBottom: SPACING.sm,
    backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  topBarBack: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: SPACING.sm, minWidth: 104 },
  topBarBackText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: INK, marginLeft: 2 },
  topBarTitle: { flex: 1, textAlign: 'center', fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  topBarAction: { minWidth: 104, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },

  // Text
  h1: { fontSize: 26, lineHeight: 32, fontWeight: '800', color: COLORS.text, letterSpacing: -0.4 },
  lead: { marginTop: 6, fontSize: FONT_SIZES.base, lineHeight: 20, color: MUTED },
  sectionLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: MUTED, marginBottom: SPACING.sm },
  hint: { marginTop: SPACING.sm, fontSize: FONT_SIZES.sm, lineHeight: 18, color: MUTED },

  // Step 1
  needContent: { padding: SPACING.xl, gap: SPACING.xl },
  needGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: SPACING.md },
  needTile: {
    width: '48.2%', minHeight: 84, padding: SPACING.md, borderRadius: RADIUS.md,
    borderWidth: 2, borderColor: COLORS.border, backgroundColor: COLORS.white, justifyContent: 'space-between', gap: SPACING.sm,
  },
  needTileOn: { borderColor: INK, backgroundColor: '#F4F0FF' },
  needTileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 30 },
  needIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  needLabel: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.text },
  needFooter: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.md, backgroundColor: COLORS.bg, borderTopWidth: 1, borderTopColor: COLORS.border },
  bigBtn: { minHeight: 52, borderRadius: 16, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.lg },
  bigBtnOff: { backgroundColor: '#6F6391' },
  bigBtnText: { color: COLORS.white, fontSize: FONT_SIZES.lg, fontWeight: '700', textAlign: 'center' },
  linkBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkBtnText: { fontSize: FONT_SIZES.base, fontWeight: '600', color: INK },

  // Pills and bubbles
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  pill: {
    minHeight: 44, paddingHorizontal: SPACING.lg, borderRadius: 22, borderWidth: 1.5, borderColor: COLORS.border,
    backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center',
  },
  pillOn: { backgroundColor: INK, borderColor: INK },
  pillText: { fontSize: FONT_SIZES.base, fontWeight: '600', color: COLORS.text },
  pillTextOn: { color: COLORS.white },
  smallPill: {
    minHeight: 44, paddingHorizontal: SPACING.md, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center',
  },
  smallPillOn: { backgroundColor: '#F4F0FF', borderColor: INK },
  smallPillText: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.text },
  smallPillTextOn: { color: INK },
  bubbleScroll: { marginHorizontal: -SPACING.xl, flexGrow: 0 },
  bubbleRow: { paddingHorizontal: SPACING.xl, gap: SPACING.sm },

  // Where
  placeRow: { flexDirection: 'row', gap: SPACING.sm },
  placeBtn: {
    flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingHorizontal: SPACING.md, borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white,
  },
  placeBtnOn: { backgroundColor: INK, borderColor: INK },
  placeBtnText: { flexShrink: 1, fontSize: FONT_SIZES.base, fontWeight: '600', color: INK },
  placeBtnTextOn: { color: COLORS.white },
  placeError: { marginTop: SPACING.sm, fontSize: FONT_SIZES.sm, color: COLORS.errorText },

  // Step 2 header
  resultsHeader: { paddingTop: SPACING.xl, paddingBottom: SPACING.lg, gap: SPACING.md },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.md },
  changeBtn: {
    minHeight: 44, paddingHorizontal: SPACING.lg, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center',
  },
  changeBtnText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: INK },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 48, paddingHorizontal: SPACING.md,
    borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white,
  },
  searchInput: { flex: 1, fontSize: FONT_SIZES.md, color: COLORS.text, paddingVertical: SPACING.sm },

  // Card
  card: { borderRadius: 22, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' },
  banner: { width: '100%', height: 84 },
  cardBody: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.lg, gap: SPACING.md },
  cardTopRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -30 },
  logo: { width: 62, height: 62, borderRadius: 18, borderWidth: 3, borderColor: COLORS.white, backgroundColor: COLORS.white },
  logoFallback: { alignItems: 'center', justifyContent: 'center' },
  logoInitials: { fontSize: 20, fontWeight: '800' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: FONT_SIZES.xs, fontWeight: '700' },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  cardName: { flexShrink: 1, fontSize: 18, lineHeight: 23, fontWeight: '800', color: COLORS.text },
  cardMeta: { marginTop: 2, fontSize: FONT_SIZES.sm, color: MUTED },
  cardBlurb: { fontSize: FONT_SIZES.base, lineHeight: 20, color: COLORS.text },
  facts: { flexDirection: 'row', gap: SPACING.sm },
  fact: { flex: 1, paddingHorizontal: 10, paddingVertical: SPACING.sm, borderRadius: 12, backgroundColor: '#F4F2FA' },
  factLabel: { fontSize: 11, fontWeight: '600', color: MUTED },
  factValue: { marginTop: 2, fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text },
  actions: { flexDirection: 'row', gap: SPACING.sm },
  primaryBtn: { flex: 1, minHeight: 46, borderRadius: 14, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: COLORS.white, fontSize: FONT_SIZES.base, fontWeight: '700' },
  iconBtn: { width: 46, height: 46, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },

  // Empty and footer
  empty: { padding: SPACING.xxl, borderRadius: RADIUS.md, backgroundColor: COLORS.white, borderWidth: 1, borderStyle: 'dashed', borderColor: COLORS.lavenderAccent, alignItems: 'center' },
  emptyTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  emptyText: { marginTop: 6, fontSize: FONT_SIZES.base, lineHeight: 20, color: MUTED, textAlign: 'center' },
  emptyBtn: { marginTop: SPACING.lg, minHeight: 44, paddingHorizontal: SPACING.xl, borderRadius: 14, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' },
  emptyBtnText: { color: COLORS.white, fontSize: FONT_SIZES.base, fontWeight: '700' },
  suggest: {
    marginTop: SPACING.xl, flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.lg,
    borderRadius: RADIUS.md, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border,
  },
  suggestTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  suggestText: { marginTop: 2, fontSize: FONT_SIZES.sm, color: MUTED },

  // State picker
  modalScrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: { maxHeight: '70%', backgroundColor: COLORS.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: SPACING.xl, paddingTop: SPACING.md },
  modalHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, marginBottom: SPACING.md },
  modalTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.md },
  stateOption: { minHeight: 46, justifyContent: 'center', paddingHorizontal: SPACING.md, borderRadius: 12 },
  stateOptionOn: { backgroundColor: '#F4F0FF' },
  stateOptionText: { fontSize: FONT_SIZES.md, color: COLORS.text },
  stateOptionTextOn: { fontWeight: '700', color: INK },
});
