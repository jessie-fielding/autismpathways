/**
 * Provider profile
 *
 * One layout for every listing, whether it is a built-in directory entry or a
 * provider who registered through the portal: banner, logo, verified badge,
 * availability, one main action, "At a glance", about, family reviews, tips.
 * Everything is free to read and reviews are open to every signed-in family.
 */
import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Share,
  Linking, Alert, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, FONT_SIZES, RADIUS } from '../../lib/theme';
import { PROVIDERS, MEDICAL_PROVIDERS, Provider } from '../../lib/providerData';
import { trackProviderProfileViewed, logScreenView, useScreenTime } from '../../lib/analytics';
import { fetchLiveProviders } from '../../services/api';
import { lambdaFetch } from '../../services/useAuth';

const ALL_PROVIDERS_DETAIL = [...PROVIDERS, ...MEDICAL_PROVIDERS];
const API_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';
const INK = COLORS.purpleDark;
const MUTED = COLORS.textMid;
const MAX_REVIEW_CHARS = 700; // the server caps a stored review at 1000 characters including its details

const LOOKS: { test: (s: string) => boolean; label: string; tint: string; ink: string }[] = [
  { test: (s) => s.includes('aba') || s.includes('behavior'), label: 'ABA therapy', tint: COLORS.lavender, ink: COLORS.purpleDark },
  { test: (s) => s.includes('speech') || s.includes('occupational'), label: 'Speech and OT', tint: COLORS.mint, ink: '#0A7A5A' },
  { test: (s) => s.includes('psych'), label: 'Psychiatry', tint: COLORS.yellow, ink: '#7A6020' },
  { test: (s) => s.includes('advoc'), label: 'Advocacy', tint: COLORS.blue, ink: '#2C5F8A' },
  { test: (s) => s.includes('national'), label: 'National resources', tint: COLORS.lavender, ink: COLORS.purpleDark },
  { test: (s) => s.includes('medical') || s.includes('pediatric') || s.includes('dent'), label: 'Doctors and dentists', tint: COLORS.peach, ink: '#9A4A1E' },
];
function lookFor(specialty: string) {
  const s = (specialty || '').toLowerCase();
  return LOOKS.find((l) => l.test(s)) || { label: specialty || 'Provider', tint: COLORS.lavender, ink: COLORS.purpleDark };
}

function initialsOf(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(' ').filter(Boolean);
  return ((words[0]?.[0] || '') + (words[1]?.[0] || '')).toUpperCase() || '?';
}

// ── One shape for both kinds of listing ──────────────────────────────────────
type Profile = {
  name: string;
  subName: string;            // e.g. the clinician behind a practice
  specialty: string;
  location: string;
  logoUrl: string;
  bannerUrl: string;
  accepting: boolean;
  waitlistNote: string;
  verifiedLabel: string;      // '' = not verified
  phone: string;
  website: string;
  about: string;
  tags: string[];
  tips: string[];
  facts: { label: string; value: string }[];
  connect: null | { providerId: string; county: string };
};

function fromStatic(p: Provider): Profile {
  const nationwide = p.states.includes('ALL');
  const facts = [
    { label: 'Type', value: p.type || '' },
    { label: 'Serves', value: nationwide ? 'Nationwide' : p.states.join(', ') },
    { label: 'City', value: p.city || '' },
    { label: 'Medicaid', value: p.medicaidAccepted ? 'Accepted' : 'Not listed' },
    { label: 'Focus', value: p.medicalType || '' },
  ].filter((f) => f.value);
  return {
    name: p.name, subName: '', specialty: p.specialty,
    location: nationwide ? 'Nationwide' : (p.city ? `${p.city}, ${p.states[0]}` : p.states.slice(0, 3).join(', ')),
    logoUrl: '', bannerUrl: '',
    accepting: !!p.acceptingPatients, waitlistNote: p.waitlistNote || '',
    verifiedLabel: p.caregiverVerified ? 'Caregiver verified' : '',
    phone: p.phone || '', website: p.website || '', about: p.description || '',
    tags: p.tags || [], tips: p.tipsForGettingIn || [], facts, connect: null,
  };
}

function fromRegistered(rp: any): Profile {
  const location = [rp.city, rp.state].filter(Boolean).join(', ') || 'Nationwide';
  const insurance = [rp.medicaidAccepted ? 'Medicaid' : '', ...((rp.insurances as string[]) || [])].filter(Boolean);
  const facts = [
    { label: 'Ages served', value: rp.agesServed || '' },
    { label: 'Location', value: [rp.city, rp.county, rp.state].filter(Boolean).join(', ') },
    { label: 'Insurance', value: [...new Set(insurance)].join(', ') },
    { label: 'Languages', value: ((rp.languages as string[]) || []).join(', ') },
    { label: 'Hours', value: rp.hoursText || '' },
    { label: 'Telehealth', value: rp.telehealth ? 'Offered' : '' },
  ].filter((f) => f.value);
  const verified = rp.verificationStatus === 'verified' || rp.source === 'admin_approved';
  return {
    name: rp.practiceName || rp.providerName || 'Provider',
    subName: rp.practiceName && rp.providerName ? rp.providerName : '',
    specialty: rp.specialty || '', location,
    logoUrl: rp.logoUrl || '', bannerUrl: rp.bannerUrl || '',
    accepting: !!rp.acceptingNew, waitlistNote: '',
    verifiedLabel: verified ? 'Verified by Autism Pathways' : '',
    phone: rp.phone ? String(rp.phone) : '', website: rp.website || '', about: rp.bio || rp.description || '',
    tags: rp.tags || [], tips: [], facts,
    connect: rp.openToConnect ? { providerId: rp.deviceId || String(rp.id), county: rp.county || '' } : null,
  };
}

type Review = { id: string; content: string; rating: number; authorName: string; authorState: string; createdAt: string };

function Stars({ rating, onRate, size = 18 }: { rating: number; onRate?: (n: number) => void; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: onRate ? 6 : 2 }} accessibilityLabel={onRate ? undefined : `${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const star = <Ionicons name={n <= rating ? 'star' : 'star-outline'} size={size} color={n <= rating ? '#B7791F' : MUTED} />;
        return onRate ? (
          <TouchableOpacity key={n} onPress={() => onRate(n)} accessibilityRole="button" accessibilityLabel={`${n} ${n === 1 ? 'star' : 'stars'}`}
            hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}>
            {star}
          </TouchableOpacity>
        ) : <View key={n}>{star}</View>;
      })}
    </View>
  );
}

export default function ProviderDetailScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const builtIn: Provider | undefined = ALL_PROVIDERS_DETAIL.find((p) => p.id === id);
  const [registered, setRegistered] = useState<any | null>(null);
  const [loading, setLoading] = useState(!builtIn);

  const [reviews, setReviews] = useState<Review[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [myRating, setMyRating] = useState(0);
  const [myText, setMyText] = useState('');
  const [myName, setMyName] = useState('');
  const [myState, setMyState] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [hasReviewed, setHasReviewed] = useState(false);

  const reviewPostId = `provider_review_${id}`;
  const profile: Profile | null = builtIn ? fromStatic(builtIn) : registered ? fromRegistered(registered) : null;

  useScreenTime('provider_detail');
  useEffect(() => {
    logScreenView('provider_detail');
    // A business name, not a person: tells us which listings families actually want.
    if (profile) trackProviderProfileViewed(profile.name);
  }, [profile?.name]);

  // Not a built-in listing: it belongs to a registered provider, so fetch it.
  useEffect(() => {
    if (builtIn || !id) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const { openToConnect, adminApproved } = await fetchLiveProviders();
        const found = [...openToConnect, ...adminApproved]
          .find((p: any) => String(p.id) === String(id) || String(p.deviceId) === String(id));
        if (!cancelled) setRegistered(found || null);
      } catch {}
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [id]);

  const loadReviews = useCallback(async () => {
    if (!id) return;
    setLoadingReviews(true);
    try {
      const res = await fetch(`${API_BASE}/api/forum/comments?postId=${encodeURIComponent(reviewPostId)}`);
      if (res.ok) {
        const data = await res.json();
        setReviews((data.comments || []).map((c: any) => {
          // The server stores the review under "body"; older code read "content".
          const raw = c.body ?? c.content ?? '';
          const base = { id: c.id, createdAt: c.createdAt };
          try {
            const meta = JSON.parse(raw);
            return { ...base, content: meta.text || '', rating: meta.rating || 5, authorName: meta.authorName || 'AP Parent', authorState: meta.authorState || '' };
          } catch {
            return { ...base, content: String(raw), rating: 5, authorName: 'AP Parent', authorState: '' };
          }
        }));
      }
    } catch {
      // Reviews are a bonus; the profile still works without them.
    } finally {
      setLoadingReviews(false);
    }
  }, [id, reviewPostId]);

  useEffect(() => {
    loadReviews();
    AsyncStorage.getItem(`reviewed_provider_${id}`).then((v) => { if (v) setHasReviewed(true); });
    AsyncStorage.getItem('ap_reviewer_name').then((v) => { if (v) setMyName(v); });
    AsyncStorage.getItem('ap_reviewer_state').then((v) => { if (v) setMyState(v); });
  }, [loadReviews, id]);

  const submitReview = async () => {
    if (myRating === 0) { Alert.alert('Please choose a star rating'); return; }
    if (!myText.trim()) { Alert.alert('Please write a short review'); return; }
    setSubmitting(true);
    try {
      const payload = JSON.stringify({
        rating: myRating,
        text: myText.trim().slice(0, MAX_REVIEW_CHARS),
        authorName: myName.trim().slice(0, 40) || 'AP Parent',
        authorState: myState.trim().slice(0, 2),
      });
      // lambdaFetch refreshes an expired session and retries once.
      const res = await lambdaFetch(`${API_BASE}/api/forum/comments`, {
        method: 'POST',
        body: JSON.stringify({ postId: reviewPostId, body: payload, anonymous: true }),
      });
      if (res.ok) {
        await AsyncStorage.setItem(`reviewed_provider_${id}`, '1');
        await AsyncStorage.setItem('ap_reviewer_name', myName.trim());
        await AsyncStorage.setItem('ap_reviewer_state', myState.trim());
        setHasReviewed(true);
        setShowReviewForm(false);
        setMyRating(0);
        setMyText('');
        Alert.alert('Thank you', 'Your review helps other families find great providers.');
        loadReviews();
      } else {
        Alert.alert('Could not submit review', 'Please try again later.');
      }
    } catch (e: any) {
      if (e?.tokenExpired) {
        Alert.alert('Session expired', 'Please sign in again to leave a review.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign In', onPress: () => router.replace('/') },
        ]);
      } else {
        Alert.alert('Could not submit review', 'Please check your connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <View style={[styles.container, styles.centered]}><ActivityIndicator color={INK} /></View>;
  }
  if (!profile) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text style={styles.body}>We could not find that provider.</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.textBtn} accessibilityRole="button">
          <Text style={styles.textBtnLabel}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const look = lookFor(profile.specialty);
  const avgRating = reviews.length ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 : null;
  const call = () => Linking.openURL(`tel:${profile.phone.replace(/[^0-9+]/g, '')}`);
  const visit = () => Linking.openURL(profile.website).catch(() => Alert.alert('Could not open link'));
  const share = () => Share.share({
    message: `${profile.name} (${look.label})${profile.website ? `\n${profile.website}` : ''}\nFound in the Autism Pathways provider directory.`,
  }).catch(() => {});
  const connect = () => profile.connect && router.push({
    pathname: '/request-connection',
    params: { providerId: profile.connect.providerId, providerName: profile.name, providerSpecialty: profile.specialty, providerCounty: profile.connect.county },
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + SPACING.xxxl }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* Banner with navigation on top of it */}
        <View style={[styles.banner, { backgroundColor: look.tint }]}>
          {!!profile.bannerUrl && (
            <Image source={{ uri: profile.bannerUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
          )}
          <View style={[styles.bannerBar, { paddingTop: insets.top + SPACING.xs }]}>
            <TouchableOpacity style={styles.roundBtn} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to providers">
              <Ionicons name="chevron-back" size={22} color={COLORS.text} />
            </TouchableOpacity>
            <View style={styles.bannerBarRight}>
              <TouchableOpacity style={styles.roundBtn} onPress={() => router.push('/(tabs)/dashboard')} accessibilityRole="button" accessibilityLabel="Go to dashboard">
                <Ionicons name="home-outline" size={20} color={INK} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.roundBtn} onPress={share} accessibilityRole="button" accessibilityLabel="Share this provider">
                <Ionicons name="share-outline" size={20} color={COLORS.text} />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        <View style={styles.content}>
          {/* Identity */}
          <View style={styles.identity}>
            {profile.logoUrl ? (
              <Image source={{ uri: profile.logoUrl }} style={styles.logo} resizeMode="cover" accessibilityLabel={`${profile.name} logo`} />
            ) : (
              <View style={[styles.logo, styles.logoFallback]} accessible={false}>
                <Text style={[styles.logoInitials, { color: look.ink }]}>{initialsOf(profile.name)}</Text>
              </View>
            )}
            <View>
              <Text style={styles.name} accessibilityRole="header">{profile.name}</Text>
              {!!profile.subName && <Text style={styles.subName}>{profile.subName}</Text>}
              <Text style={styles.meta}>{look.label} · {profile.location}</Text>
            </View>
            {avgRating !== null && (
              <View style={styles.ratingRow}>
                <Stars rating={Math.round(avgRating)} size={16} />
                <Text style={styles.meta}>{avgRating} from {reviews.length} {reviews.length === 1 ? 'family' : 'families'}</Text>
              </View>
            )}
            {!!profile.verifiedLabel && (
              <View style={styles.verified}>
                <Ionicons name="checkmark-circle" size={18} color={INK} />
                <Text style={styles.verifiedText}>{profile.verifiedLabel}</Text>
              </View>
            )}
          </View>

          {/* Availability */}
          <View style={[styles.availability, { backgroundColor: profile.accepting ? COLORS.successBg : COLORS.warningBg }]}>
            <View style={[styles.availabilityDot, { backgroundColor: profile.accepting ? COLORS.teal : '#E0A92E' }]} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.availabilityTitle, { color: profile.accepting ? COLORS.successText : COLORS.warningText }]}>
                {profile.accepting ? 'Accepting new families' : 'Currently has a waitlist'}
              </Text>
              {!!profile.waitlistNote && (
                <Text style={[styles.availabilityNote, { color: profile.accepting ? '#1F5C4B' : COLORS.warningText }]}>{profile.waitlistNote}</Text>
              )}
            </View>
          </View>

          {/* Actions: one main action, the rest secondary */}
          <View style={styles.actions}>
            {profile.connect ? (
              <>
                <TouchableOpacity style={styles.primaryBtn} onPress={connect} activeOpacity={0.85} accessibilityRole="button">
                  <Text style={styles.primaryBtnText}>Request a connection</Text>
                </TouchableOpacity>
                <Text style={styles.actionHint}>Sends a private introduction. {profile.name} can accept or decline.</Text>
              </>
            ) : !!profile.phone ? (
              <TouchableOpacity style={styles.primaryBtn} onPress={call} activeOpacity={0.85} accessibilityRole="button">
                <Text style={styles.primaryBtnText}>Call {profile.phone}</Text>
              </TouchableOpacity>
            ) : !!profile.website ? (
              <TouchableOpacity style={styles.primaryBtn} onPress={visit} activeOpacity={0.85} accessibilityRole="button">
                <Text style={styles.primaryBtnText}>Visit website</Text>
              </TouchableOpacity>
            ) : null}
            <View style={styles.secondaryRow}>
              {!!profile.phone && !!profile.connect && (
                <TouchableOpacity style={styles.secondaryBtn} onPress={call} accessibilityRole="button">
                  <Ionicons name="call-outline" size={17} color={INK} />
                  <Text style={styles.secondaryBtnText}>Call</Text>
                </TouchableOpacity>
              )}
              {!!profile.website && (!!profile.phone || !!profile.connect) && (
                <TouchableOpacity style={styles.secondaryBtn} onPress={visit} accessibilityRole="button">
                  <Ionicons name="globe-outline" size={17} color={INK} />
                  <Text style={styles.secondaryBtnText}>Website</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.push('/services-tracker')} accessibilityRole="button">
                <Ionicons name="clipboard-outline" size={17} color={INK} />
                <Text style={styles.secondaryBtnText}>Track</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* At a glance */}
          {profile.facts.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.h2} accessibilityRole="header">At a glance</Text>
              <View style={styles.factGrid}>
                {profile.facts.map((f) => (
                  <View key={f.label} style={styles.fact}>
                    <Text style={styles.factLabel}>{f.label}</Text>
                    <Text style={styles.factValue}>{f.value}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* About */}
          {!!profile.about && (
            <View style={styles.section}>
              <Text style={styles.h2} accessibilityRole="header">About</Text>
              <Text style={styles.body}>{profile.about}</Text>
              {profile.tags.length > 0 && (
                <View style={styles.tagRow}>
                  {profile.tags.map((tag, i) => (
                    <View key={`${tag}-${i}`} style={styles.tag}><Text style={styles.tagText}>{tag}</Text></View>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Reviews */}
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={styles.h2} accessibilityRole="header">What families say</Text>
              {!hasReviewed && (
                <TouchableOpacity style={styles.textBtn} onPress={() => setShowReviewForm(!showReviewForm)} accessibilityRole="button">
                  <Text style={styles.textBtnLabel}>{showReviewForm ? 'Cancel' : 'Write a review'}</Text>
                </TouchableOpacity>
              )}
            </View>

            {showReviewForm && (
              <View style={styles.card}>
                <Text style={styles.fieldLabel}>Your rating</Text>
                <Stars rating={myRating} onRate={setMyRating} size={28} />
                <Text style={[styles.fieldLabel, { marginTop: SPACING.md }]}>Your review</Text>
                <TextInput
                  style={[styles.input, styles.inputArea]} multiline textAlignVertical="top" maxLength={MAX_REVIEW_CHARS}
                  placeholder="What should another family know?" placeholderTextColor={MUTED}
                  value={myText} onChangeText={setMyText} accessibilityLabel="Your review"
                />
                <View style={styles.inlineFields}>
                  <View style={{ flex: 2 }}>
                    <Text style={styles.fieldLabel}>Name (optional)</Text>
                    <TextInput style={styles.input} placeholder="Sarah M." placeholderTextColor={MUTED} maxLength={40}
                      value={myName} onChangeText={setMyName} accessibilityLabel="Your name, optional" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>State</Text>
                    <TextInput style={styles.input} placeholder="CO" placeholderTextColor={MUTED} maxLength={2} autoCapitalize="characters"
                      value={myState} onChangeText={setMyState} accessibilityLabel="Your state, optional" />
                  </View>
                </View>
                <TouchableOpacity style={[styles.primaryBtn, submitting && { opacity: 0.6 }]} onPress={submitReview} disabled={submitting} accessibilityRole="button">
                  {submitting ? <ActivityIndicator color={COLORS.white} size="small" /> : <Text style={styles.primaryBtnText}>Post review</Text>}
                </TouchableOpacity>
              </View>
            )}

            {hasReviewed && <Text style={styles.thanks}>You reviewed this provider. Thank you.</Text>}

            {loadingReviews ? (
              <ActivityIndicator color={INK} style={{ marginVertical: SPACING.lg }} />
            ) : reviews.length === 0 ? (
              !showReviewForm && <Text style={styles.muted}>No reviews yet. If your family has worked with them, yours would be the first.</Text>
            ) : (
              reviews.map((review) => (
                <View key={review.id} style={styles.card}>
                  <Stars rating={review.rating} size={15} />
                  <Text style={styles.body}>{review.content}</Text>
                  <Text style={styles.muted}>
                    {review.authorName}{review.authorState ? ` · ${review.authorState}` : ''}
                    {review.createdAt ? ` · ${new Date(review.createdAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}` : ''}
                  </Text>
                </View>
              ))
            )}
          </View>

          {/* Tips */}
          {profile.tips.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.h2} accessibilityRole="header">Tips for getting in</Text>
              {profile.tips.map((tip, i) => (
                <View key={i} style={styles.tipRow}>
                  <View style={styles.tipNum}><Text style={styles.tipNumText}>{i + 1}</Text></View>
                  <Text style={[styles.body, { flex: 1 }]}>{tip}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  centered: { alignItems: 'center', justifyContent: 'center', padding: SPACING.xl },

  banner: { height: 168, overflow: 'hidden' },
  bannerBar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: SPACING.lg },
  bannerBarRight: { flexDirection: 'row', gap: SPACING.sm },
  roundBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },

  content: { paddingHorizontal: SPACING.xl, gap: SPACING.xl },
  identity: { marginTop: -40, gap: SPACING.md },
  logo: { width: 80, height: 80, borderRadius: 24, borderWidth: 4, borderColor: COLORS.bg, backgroundColor: COLORS.white },
  logoFallback: { alignItems: 'center', justifyContent: 'center' },
  logoInitials: { fontSize: 26, fontWeight: '800' },
  name: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: COLORS.text, letterSpacing: -0.3 },
  subName: { marginTop: 2, fontSize: FONT_SIZES.md, fontWeight: '600', color: COLORS.text },
  meta: { marginTop: 4, fontSize: FONT_SIZES.base, color: MUTED },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  verified: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderRadius: 12, backgroundColor: '#F4F0FF' },
  verifiedText: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: INK },

  availability: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.lg, borderRadius: 16 },
  availabilityDot: { width: 10, height: 10, borderRadius: 5 },
  availabilityTitle: { fontSize: FONT_SIZES.md, fontWeight: '700' },
  availabilityNote: { marginTop: 2, fontSize: FONT_SIZES.sm, lineHeight: 18 },

  actions: { gap: SPACING.sm },
  primaryBtn: { minHeight: 52, borderRadius: 16, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.lg },
  primaryBtnText: { color: COLORS.white, fontSize: FONT_SIZES.lg, fontWeight: '700' },
  actionHint: { fontSize: FONT_SIZES.sm, lineHeight: 18, color: MUTED, textAlign: 'center' },
  secondaryRow: { flexDirection: 'row', gap: SPACING.sm },
  secondaryBtn: {
    flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white,
  },
  secondaryBtnText: { fontSize: FONT_SIZES.base, fontWeight: '600', color: COLORS.text },

  section: { gap: SPACING.md },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  h2: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  body: { fontSize: FONT_SIZES.base, lineHeight: 22, color: COLORS.text },
  muted: { fontSize: FONT_SIZES.sm, lineHeight: 18, color: MUTED },
  thanks: { fontSize: FONT_SIZES.base, fontWeight: '600', color: COLORS.successText },

  factGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: SPACING.sm },
  fact: { width: '48.6%', padding: SPACING.md, borderRadius: 14, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border },
  factLabel: { fontSize: FONT_SIZES.xs, fontWeight: '600', color: MUTED },
  factValue: { marginTop: 3, fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.text },

  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  tag: { paddingHorizontal: SPACING.md, paddingVertical: 6, borderRadius: RADIUS.sm, backgroundColor: '#F4F2FA' },
  tagText: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.text },

  card: { padding: SPACING.lg, borderRadius: 16, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.sm },
  fieldLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: MUTED },
  input: { minHeight: 46, paddingHorizontal: SPACING.md, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bg, fontSize: FONT_SIZES.md, color: COLORS.text },
  inputArea: { minHeight: 96, paddingTop: SPACING.md },
  inlineFields: { flexDirection: 'row', gap: SPACING.md },

  textBtn: { minHeight: 44, justifyContent: 'center', paddingLeft: SPACING.md },
  textBtnLabel: { fontSize: FONT_SIZES.base, fontWeight: '700', color: INK },

  tipRow: { flexDirection: 'row', gap: SPACING.md },
  tipNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#F4F0FF', alignItems: 'center', justifyContent: 'center' },
  tipNumText: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: INK },
});
