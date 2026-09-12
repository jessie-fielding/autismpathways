/**
 * Family Navigation — Request Form
 *
 * Free 1:1 guidance from Jessie & Marshall Fielding under Violet Bridge Foundation.
 * The family fills out this form; it POSTs to /api/family-navigation, which emails
 * both of them so either can follow up. No payment, no Calendly, no scheduling.
 */
import React, { useState, useEffect } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  TextInput, Alert, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SPACING, RADIUS, FONT_SIZES, SHADOWS } from '../../lib/theme';
import AsyncStorage from '@react-native-async-storage/async-storage';

const API_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

type ContactPref = 'email' | 'phone' | 'video';

const CONTACT_OPTIONS: { key: ContactPref; icon: string; label: string; sub: string }[] = [
  { key: 'email', icon: '✉️', label: 'Email', sub: 'We reply by email' },
  { key: 'phone', icon: '📞', label: 'Phone', sub: 'We give you a call' },
  { key: 'video', icon: '📹', label: 'Video', sub: 'We send a video link' },
];

function FamilyNavigationForm() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [pref, setPref] = useState<ContactPref>('email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [state, setState] = useState('');
  const [county, setCounty] = useState('');
  const [topic, setTopic] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  // Prefill from the family's saved profile so they don't retype it.
  useEffect(() => {
    (async () => {
      try {
        const emailRaw = await AsyncStorage.getItem('ap_user_email');
        if (emailRaw) setEmail(emailRaw);
        const profileRaw = await AsyncStorage.getItem('profile');
        if (profileRaw) {
          const p = JSON.parse(profileRaw);
          if (p.parentName) setName(p.parentName);
          if (p.state) setState(p.state);
          if (p.county) setCounty(p.county);
        }
      } catch {}
    })();
  }, []);

  const handleSubmit = async () => {
    if (!email.trim() && !phone.trim()) {
      Alert.alert('One thing first', 'Please add an email or a phone number so we know how to reach you.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/api/family-navigation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          state: state.trim(),
          county: county.trim(),
          topic: topic.trim(),
          notes: notes.trim(),
          format: pref,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not send your request.');
      }
      setSent(true);
    } catch (e: any) {
      Alert.alert(
        'Hmm, that did not go through',
        (e?.message || 'Please try again in a moment.') +
          '\n\nYou can also email jfielding@violetbridgefoundation.org directly.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ── Success state ─────────────────────────────────────────────────────────
  if (sent) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <View style={{ width: 60 }} />
          <Text style={styles.headerTitle}>Family Navigation</Text>
          <View style={{ width: 60 }} />
        </View>
        <View style={styles.successWrap}>
          <Text style={styles.successEmoji}>💜</Text>
          <Text style={styles.successTitle}>We got it.</Text>
          <Text style={styles.successBody}>
            Your request is on its way to Jessie and Marshall. One of us will reach out
            {pref === 'phone' ? ' by phone' : pref === 'video' ? ' with a video link' : ' by email'} soon.
            {'\n\n'}There is no cost, ever. This is what we are here for.
          </Text>
          <TouchableOpacity style={styles.successBtn} onPress={() => router.back()} activeOpacity={0.85}>
            <Text style={styles.successBtnText}>Back to Family Navigation</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Family Navigation</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.summaryCard}>
          <View style={styles.summaryIcon}>
            <Text style={styles.summaryIconText}>🧭</Text>
          </View>
          <View style={styles.summaryInfo}>
            <Text style={styles.summaryTitle}>Family Navigation</Text>
            <Text style={styles.summaryMeta}>Free 1:1 guidance</Text>
            <Text style={styles.summaryWith}>with Jessie & Marshall Fielding</Text>
            <View style={styles.orgTag}><Text style={styles.orgTagText}>Violet Bridge Foundation</Text></View>
          </View>
        </View>

        {/* Preferred contact */}
        <Text style={styles.sectionLabel}>How should we reach you?</Text>
        <View style={styles.formatRow}>
          {CONTACT_OPTIONS.map((o) => (
            <TouchableOpacity
              key={o.key}
              style={[styles.formatChip, pref === o.key && styles.formatChipSelected]}
              onPress={() => setPref(o.key)}
              activeOpacity={0.85}
            >
              <Text style={styles.formatIcon}>{o.icon}</Text>
              <Text style={[styles.formatTitle, pref === o.key && styles.formatTitleSelected]}>{o.label}</Text>
              <Text style={styles.formatSub}>{o.sub}</Text>
              {pref === o.key && <View style={styles.formatCheck}><Text style={styles.formatCheckText}>✓</Text></View>}
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.sectionLabel}>Your Name <Text style={styles.optional}>(optional)</Text></Text>
        <TextInput
          style={styles.fieldInput}
          placeholder="First name"
          placeholderTextColor={COLORS.textLight}
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          returnKeyType="next"
        />

        <Text style={styles.sectionLabel}>Your Email</Text>
        <TextInput
          style={styles.fieldInput}
          placeholder="you@email.com"
          placeholderTextColor={COLORS.textLight}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          returnKeyType="next"
        />

        <Text style={styles.sectionLabel}>Your Phone <Text style={styles.optional}>(optional)</Text></Text>
        <TextInput
          style={styles.fieldInput}
          placeholder="(555) 555-5555"
          placeholderTextColor={COLORS.textLight}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          returnKeyType="next"
        />
        <Text style={styles.hint}>An email or a phone number is all we need — whichever you prefer.</Text>

        <Text style={styles.sectionLabel}>Your State <Text style={styles.optional}>(optional)</Text></Text>
        <TextInput
          style={styles.fieldInput}
          placeholder="e.g. Ohio"
          placeholderTextColor={COLORS.textLight}
          value={state}
          onChangeText={setState}
          autoCapitalize="words"
          returnKeyType="next"
        />

        <Text style={styles.sectionLabel}>Your City / County <Text style={styles.optional}>(optional)</Text></Text>
        <TextInput
          style={styles.fieldInput}
          placeholder="e.g. Franklin County or Columbus"
          placeholderTextColor={COLORS.textLight}
          value={county}
          onChangeText={setCounty}
          autoCapitalize="words"
          returnKeyType="next"
        />

        <Text style={styles.sectionLabel}>What would you like help with?</Text>
        <TextInput
          style={styles.fieldInput}
          placeholder="e.g. IEP help, diagnosis next steps, meltdowns…"
          placeholderTextColor={COLORS.textLight}
          value={topic}
          onChangeText={setTopic}
          returnKeyType="next"
          maxLength={200}
        />

        <Text style={styles.sectionLabel}>Anything else? <Text style={styles.optional}>(optional)</Text></Text>
        <TextInput
          style={styles.notesInput}
          placeholder="Anything you'd like us to know before we reach out."
          placeholderTextColor={COLORS.textLight}
          multiline
          numberOfLines={3}
          value={notes}
          onChangeText={setNotes}
          maxLength={500}
        />

        <TouchableOpacity
          style={[styles.confirmBtn, submitting && styles.confirmBtnDisabled]}
          onPress={handleSubmit}
          activeOpacity={0.85}
          disabled={submitting}
        >
          {submitting
            ? <ActivityIndicator color={COLORS.white} />
            : <Text style={styles.confirmBtnText}>Send Request →</Text>}
        </TouchableOpacity>

        <Text style={styles.disclaimer}>
          Completely free. We are parents and advocates who have lived this, not licensed therapists.
          Your request goes straight to Jessie and Marshall.
        </Text>
        <View style={{ height: insets.bottom + 40 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export default function FamilyNavigationBookScreen() {
  return <FamilyNavigationForm />;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },
  scrollContent: { padding: SPACING.lg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md,
    backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  backBtn: { paddingVertical: 4, minWidth: 60 },
  backText: { color: COLORS.purple, fontSize: FONT_SIZES.sm, fontWeight: '600' },
  headerTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.text },
  summaryCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.white, borderRadius: RADIUS.md,
    padding: SPACING.lg, marginBottom: SPACING.xl,
    borderWidth: 1, borderColor: COLORS.border, ...SHADOWS.sm,
  },
  summaryIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: COLORS.lavender, alignItems: 'center', justifyContent: 'center' },
  summaryIconText: { fontSize: 26 },
  summaryInfo: { flex: 1 },
  summaryTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.text },
  summaryMeta: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, marginTop: 2 },
  summaryWith: { fontSize: FONT_SIZES.sm, color: COLORS.purple, fontWeight: '600', marginTop: 2 },
  orgTag: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: COLORS.lavender, borderRadius: RADIUS.pill, paddingVertical: 3, paddingHorizontal: SPACING.sm },
  orgTagText: { fontSize: 11, color: COLORS.purple, fontWeight: '700' },
  sectionLabel: { fontSize: FONT_SIZES.md, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.sm, marginTop: SPACING.xs },
  optional: { fontSize: FONT_SIZES.sm, fontWeight: '400', color: COLORS.textMid },
  hint: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, marginTop: -SPACING.sm, marginBottom: SPACING.md, lineHeight: 16 },
  formatRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.xl },
  formatChip: { flex: 1, borderRadius: RADIUS.md, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, padding: SPACING.md, alignItems: 'center', ...SHADOWS.sm },
  formatChipSelected: { borderColor: COLORS.purple, backgroundColor: COLORS.lavender },
  formatIcon: { fontSize: 22, marginBottom: 4 },
  formatTitle: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text },
  formatTitleSelected: { color: COLORS.purple },
  formatSub: { fontSize: 10, color: COLORS.textMid, marginTop: 1, textAlign: 'center' },
  formatCheck: { position: 'absolute', top: SPACING.xs, right: SPACING.xs, width: 18, height: 18, borderRadius: 9, backgroundColor: COLORS.purple, alignItems: 'center', justifyContent: 'center' },
  formatCheckText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },
  fieldInput: { backgroundColor: COLORS.white, borderRadius: RADIUS.md, borderWidth: 1.5, borderColor: COLORS.border, padding: SPACING.md, fontSize: FONT_SIZES.sm, color: COLORS.text, marginBottom: SPACING.md, height: 48 },
  notesInput: { backgroundColor: COLORS.white, borderRadius: RADIUS.md, borderWidth: 1.5, borderColor: COLORS.border, padding: SPACING.md, fontSize: FONT_SIZES.sm, color: COLORS.text, minHeight: 90, textAlignVertical: 'top', marginBottom: SPACING.xl, lineHeight: 20 },
  confirmBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.pill, paddingVertical: SPACING.md + 2, alignItems: 'center', marginBottom: SPACING.md, ...SHADOWS.md },
  confirmBtnDisabled: { opacity: 0.6 },
  confirmBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '800' },
  disclaimer: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, textAlign: 'center', lineHeight: 17, marginBottom: SPACING.lg },
  // Success
  successWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.xl },
  successEmoji: { fontSize: 56, marginBottom: SPACING.md },
  successTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.md },
  successBody: { fontSize: FONT_SIZES.md, color: COLORS.textMid, textAlign: 'center', lineHeight: 23, marginBottom: SPACING.xl },
  successBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.pill, paddingVertical: SPACING.md, paddingHorizontal: SPACING.xl, ...SHADOWS.md },
  successBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '800' },
});
