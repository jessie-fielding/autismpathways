import React, { useState, useEffect } from 'react';
import PremiumLockSheet from '../../components/PremiumLockSheet';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, SPACING, FONT_SIZES, RADIUS } from '../../lib/theme';
import { Ionicons } from '@expo/vector-icons';
import ScreenHeader from '../../components/ScreenHeader';
import { useIsPremium } from '../../hooks/useIsPremium';
import { trackPathwayStep, logScreenView, useScreenTime } from '../../lib/analytics';
import {
  scheduleAdultWaitlistNudge,
  cancelAdultWaitlistNudge,
} from '../../lib/transitionNotification';

const CHECKLIST_KEY = 'ap_transition_stage0_checklist';

const CHECKLIST_ITEMS = [
  {
    id: 'get_diagnosis',
    emoji: '📄',
    title: 'Get a formal diagnosis on record',
    desc: 'Most waivers require documentation of an intellectual or developmental disability with onset before age 22.',
    free: true,
  },
  {
    id: 'find_waiver',
    emoji: '🗺️',
    title: "Find your state's DD/ID waiver program",
    desc: 'Every state has a different program name and application process. Tap "Find Waivers in Your State" below.',
    free: true,
  },
  {
    id: 'apply_waiver',
    emoji: '📝',
    title: 'Submit the waiver application NOW',
    desc: "Don't wait until your child is older. In CO, CA, TX and many other states, the waitlist is 10+ years.",
    free: true,
  },
  {
    id: 'open_able',
    emoji: '💰',
    title: 'Open an ABLE account',
    desc: 'ABLE accounts let families save money without affecting SSI or Medicaid eligibility. Open one early.',
    free: true,
  },
  {
    id: 'build_paper_trail',
    emoji: '🗂️',
    title: 'Start building the paper trail',
    desc: "Collect evaluations, IEPs, medical records, and therapy notes. You'll need them for every application.",
    free: true,
  },
  {
    id: 'waiver_approved',
    emoji: '✅',
    title: 'Waiver approved!',
    desc: "Mark this when your current waiver is approved. We'll remind you in 3 months to apply for the adult DD waitlist while the momentum is there.",
    free: false,
    // PREMIUM: checking this schedules the adult waitlist nudge notification
    triggersAdultNudge: true,
  },
  {
    id: 'set_reminder',
    emoji: '🔔',
    title: 'Set annual check-in reminders',
    desc: "Call your state's DD agency every year to confirm your child is still on the waitlist.",
    free: false,
  },
];

const URGENCY_STATES = ['Colorado', 'California', 'Texas', 'New York', 'Illinois', 'Florida', 'Ohio', 'Georgia', 'Michigan', 'New Jersey'];

export default function Stage0GetOnList() {
  useEffect(() => { trackPathwayStep('transition', 1, 'get_on_list'); }, []);
  useScreenTime('transition_stage_0');
  useEffect(() => { logScreenView('transition_stage_0'); }, []);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isPremium } = useIsPremium();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [lockSheet, setLockSheet] = useState<{ title: string; desc: string; emoji: string } | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(CHECKLIST_KEY).then((raw) => {
      if (raw) setChecked(JSON.parse(raw));
    });
  }, []);

  const toggleItem = async (id: string, free: boolean, triggersAdultNudge?: boolean) => {
    // Non-free items require premium
    if (!free && !isPremium) {
      const item = CHECKLIST_ITEMS.find((i) => i.id === id);
      setLockSheet({ title: item?.title ?? 'Premium Feature', desc: item?.desc ?? '', emoji: item?.emoji ?? '⭐' });
      return;
    }
    const nowChecked = !checked[id];
    const updated = { ...checked, [id]: nowChecked };
    setChecked(updated);
    await AsyncStorage.setItem(CHECKLIST_KEY, JSON.stringify(updated));

    // PREMIUM ONLY: wire the adult waitlist nudge to the "waiver_approved" item
    if (triggersAdultNudge && isPremium) {
      if (nowChecked) {
        scheduleAdultWaitlistNudge().catch(() => {});
      } else {
        cancelAdultWaitlistNudge().catch(() => {});
      }
    }
  };

  const completedCount = CHECKLIST_ITEMS.filter((i) => checked[i.id]).length;

  return (
    <View style={styles.container}>
      <ScreenHeader title="Get on the List Now" backLabel="Back" onBack={() => router.back()} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Hero urgency card */}
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Stage 0 · Under 13</Text>
          <Text style={styles.heroTitle}>The waitlist starts the day you apply.</Text>
          <Text style={styles.heroDesc}>
            In many states, families wait 10–15 years for adult DD services. If you apply when your child is 8, they may have services by 18. If you wait until 16, they may wait until their late 20s.
          </Text>
          <View style={styles.heroStats}>
            <View style={styles.heroStat}>
              <Text style={styles.heroStatNum}>10+</Text>
              <Text style={styles.heroStatLabel}>year wait in CO, CA, TX</Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStat}>
              <Text style={styles.heroStatNum}>700k+</Text>
              <Text style={styles.heroStatLabel}>people on waitlists nationwide</Text>
            </View>
          </View>
        </View>

        {/* Progress */}
        <View style={styles.progressRow}>
          <Text style={styles.progressLabel}>{completedCount} of {CHECKLIST_ITEMS.length} steps complete</Text>
          <View style={styles.progressBar}>
            <View style={[styles.progressFill, { width: `${(completedCount / CHECKLIST_ITEMS.length) * 100}%` }]} />
          </View>
        </View>

        {/* Checklist */}
        <Text style={styles.sectionTitle}>Your Action Checklist</Text>
        {CHECKLIST_ITEMS.map((item) => {
          const isChecked = !!checked[item.id];
          const locked = !item.free && !isPremium;
          return (
            <TouchableOpacity
              key={item.id}
              style={[styles.checkItem, isChecked && styles.checkItemDone]}
              onPress={() => toggleItem(item.id, item.free, (item as any).triggersAdultNudge)}
              activeOpacity={0.8}
            >
              <View style={[styles.checkbox, isChecked && styles.checkboxDone]}>
                {isChecked && <Ionicons name="checkmark" size={18} color={COLORS.white} />}
              </View>
              <View style={styles.checkContent}>
                <View style={styles.checkTitleRow}>
                  <Text style={[styles.checkTitle, isChecked && styles.checkTitleDone]}>{item.title}</Text>
                  {locked && <Ionicons name="lock-closed-outline" size={16} color={COLORS.textMid} />}
                </View>
                <Text style={styles.checkDesc}>{item.desc}</Text>
                {/* Notification badge shown when the waiver-approved item is checked (premium) */}
                {(item as any).triggersAdultNudge && isChecked && isPremium && (
                  <View style={styles.notifBadge}>
                    <Text style={styles.notifBadgeText}>Adult waitlist reminder set for 3 months from now</Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
          );
        })}

        {/* State lookup CTA */}
        <TouchableOpacity
          style={styles.stateBtn}
          onPress={() => router.push('/transition/state-waivers' as any)}
          activeOpacity={0.85}
        >
          <Text style={styles.stateBtnText}>Find Waivers in Your State</Text>
        </TouchableOpacity>

        {/* ABLE account link */}
        <TouchableOpacity
          style={styles.ableCard}
          onPress={() => Linking.openURL('https://www.ablenrc.org/open-an-able-account/')}
          activeOpacity={0.85}
        >
          <Text style={styles.ableTitle}>What is an ABLE Account?</Text>
          <Text style={styles.ableDesc}>
            ABLE accounts allow families to save up to $18,000/year without affecting SSI or Medicaid eligibility. Interest grows tax-free. Open one at any age after diagnosis.
          </Text>
          <Text style={styles.ableLink}>Learn more at ABLENRC.org</Text>
        </TouchableOpacity>

        {/* Urgency states */}
        <View style={styles.urgencyCard}>
          <Text style={styles.urgencyTitle}>States with Critical Waitlists</Text>
          <Text style={styles.urgencyDesc}>These states have waitlists of 7–15+ years. Apply immediately:</Text>
          <View style={styles.urgencyStates}>
            {URGENCY_STATES.map((s) => (
              <View key={s} style={styles.urgencyBadge}>
                <Text style={styles.urgencyBadgeText}>{s}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={{ height: insets.bottom + SPACING.xl }} />
      </ScrollView>

      {lockSheet && (
        <PremiumLockSheet
          visible={!!lockSheet}
          onClose={() => setLockSheet(null)}
          featureTitle={lockSheet.title}
          featureDesc={lockSheet.desc}
          featureEmoji={lockSheet.emoji}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg },
  heroCard: { backgroundColor: COLORS.mint, borderRadius: 20, padding: SPACING.xl, marginBottom: SPACING.lg },
  heroTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, lineHeight: 26, marginBottom: SPACING.sm },
  heroDesc: { fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 22 },
  heroStats: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.lg, marginTop: SPACING.lg },
  heroStat: { alignItems: 'flex-start' },
  heroStatNum: { fontSize: 26, fontWeight: '800', color: '#0A7A5A' },
  heroStatLabel: { fontSize: FONT_SIZES.xs, color: COLORS.text, maxWidth: 120, lineHeight: 16 },
  heroStatDivider: { width: 1, alignSelf: 'stretch', backgroundColor: 'rgba(0,0,0,0.12)' },
  progressRow: { marginBottom: SPACING.lg },
  progressLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.textMid, marginBottom: 6 },
  progressBar: { height: 8, backgroundColor: COLORS.border, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#0A7A5A', borderRadius: 4 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: SPACING.sm, marginBottom: SPACING.md },
  checkItem: { flexDirection: 'row', backgroundColor: COLORS.white, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  checkItemDone: { backgroundColor: COLORS.mint, borderColor: COLORS.mint },
  checkbox: { width: 28, height: 28, borderRadius: 9, borderWidth: 2, borderColor: COLORS.textMid, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center', marginRight: SPACING.md, flexShrink: 0 },
  checkboxDone: { backgroundColor: '#0A7A5A', borderColor: '#0A7A5A' },
  checkContent: { flex: 1 },
  checkTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 3 },
  checkTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, flex: 1, lineHeight: 21 },
  checkTitleDone: { color: COLORS.textMid, textDecorationLine: 'line-through' },
  checkDesc: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 19 },
  notifBadge: { marginTop: 8, backgroundColor: COLORS.white, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' },
  notifBadgeText: { fontSize: 12, color: '#0A7A5A', fontWeight: '700' },
  stateBtn: { minHeight: 52, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.purpleDark, borderRadius: 16, paddingHorizontal: SPACING.lg, marginTop: SPACING.md, marginBottom: SPACING.lg },
  stateBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '700' },
  ableCard: { backgroundColor: COLORS.yellow, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.md },
  ableTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: '#5C4712', marginBottom: 6 },
  ableDesc: { fontSize: FONT_SIZES.base, color: '#5C4712', lineHeight: 21, marginBottom: SPACING.sm },
  ableLink: { fontSize: FONT_SIZES.base, color: COLORS.purpleDark, fontWeight: '700' },
  urgencyCard: { backgroundColor: COLORS.peach, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.md },
  urgencyTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: '#6B2F14', marginBottom: 4 },
  urgencyDesc: { fontSize: FONT_SIZES.base, color: '#6B2F14', lineHeight: 21, marginBottom: SPACING.md },
  urgencyStates: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  urgencyBadge: { backgroundColor: COLORS.white, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  urgencyBadgeText: { fontSize: 12, color: '#9A4A1E', fontWeight: '700' },
  heroEyebrow: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: '#0A7A5A', marginBottom: 6 },
});
