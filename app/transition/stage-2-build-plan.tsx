import PremiumLockSheet from '../../components/PremiumLockSheet';
import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, SPACING, FONT_SIZES, RADIUS } from '../../lib/theme';
import { Ionicons } from '@expo/vector-icons';
import ScreenHeader from '../../components/ScreenHeader';
import { useIsPremium } from '../../hooks/useIsPremium';
import { scheduleStage2FollowUp, cancelStage2FollowUp } from '../../lib/transitionNotification';
import { trackPathwayStep, logScreenView, useScreenTime } from '../../lib/analytics';

const CHECKLIST_KEY = 'ap_transition_stage2_checklist';

const CHECKLIST_ITEMS = [
  { id: 'measurable_goals', emoji: '🎯', title: 'Ensure IEP has measurable post-secondary goals', desc: 'Goals must be specific, measurable, and address education/training, employment, and independent living.', free: true },
  { id: 'vr_application', emoji: '💼', title: 'Apply to Vocational Rehabilitation (VR)', desc: 'VR provides job training, education support, assistive technology, and more. Apply at 16 — don\'t wait. We\'ll remind you to follow up in 45 days.', free: true, triggersFollowUp: true },
  { id: 'pre_ets', emoji: '🏢', title: 'Explore Pre-Employment Transition Services', desc: 'Pre-ETS through VR includes job exploration, work-based learning, and workplace readiness training.', free: true },
  { id: 'ssi_prep', emoji: '💰', title: 'Prepare for SSI application at 17y 9m', desc: 'You can apply for SSI 3 months before your child\'s 18th birthday. Gather documentation now.', free: true },
  { id: 'waiver_status', emoji: '📋', title: 'Check waiver waitlist status', desc: 'Call your state DD agency to confirm your child is still on the list and ask about current wait times.', free: false },
  { id: 'adult_providers', emoji: '🏥', title: 'Start researching adult service providers', desc: 'Adult day programs, supported employment providers, and residential options often have their own waitlists.', free: false },
];

const TOPICS = [
  { emoji: '💼', title: 'Vocational Rehabilitation (VR)', desc: 'VR is a federally funded program that helps people with disabilities prepare for, find, and keep employment. Services include job coaching, education support, assistive technology, and more. Apply as early as 16 — there can be waitlists.' },
  { emoji: '💰', title: 'SSI Application Timeline', desc: 'You can apply for Supplemental Security Income (SSI) 3 months before your child turns 18. At 18, SSA re-evaluates using adult disability criteria. Apply at 17 years 9 months. Gather: diagnosis documentation, medical records, school records, and financial information.' },
  { emoji: '🎓', title: 'Post-Secondary Education Options', desc: 'Options include: community college with disability services, vocational/trade programs, Transition and Postsecondary Programs for Students with Intellectual Disabilities (TPSID), and supported education programs.' },
  { emoji: '📋', title: 'Transition IEP Requirements at 16', desc: 'By age 16 (or earlier), the IEP must include: measurable post-secondary goals, transition services to achieve those goals, and a course of study. The student must be invited to their own IEP meeting.' },
];

export default function Stage2BuildPlan() {
  useEffect(() => { trackPathwayStep('transition', 3, 'build_plan'); }, []);
  useScreenTime('transition_stage_2');
  useEffect(() => { logScreenView('transition_stage_2'); }, []);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isPremium } = useIsPremium();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [lockSheet, setLockSheet] = useState<{ title: string; desc: string; emoji: string } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(CHECKLIST_KEY).then((raw) => { if (raw) setChecked(JSON.parse(raw)); });
  }, []);

  const toggleItem = async (id: string, free: boolean, triggersFollowUp?: boolean) => {
    if (!free && !isPremium) {
      const item = CHECKLIST_ITEMS.find((i) => i.id === id);
      setLockSheet({ title: item?.title ?? 'Premium Feature', desc: item?.desc ?? '', emoji: item?.emoji ?? '⭐' });
      return;
    }
    const nowChecked = !checked[id];
    const updated = { ...checked, [id]: nowChecked };
    setChecked(updated);
    await AsyncStorage.setItem(CHECKLIST_KEY, JSON.stringify(updated));
    if (triggersFollowUp && isPremium) {
      if (nowChecked) scheduleStage2FollowUp().catch(() => {});
      else cancelStage2FollowUp().catch(() => {});
    }
  };

  const completedCount = CHECKLIST_ITEMS.filter((i) => checked[i.id]).length;

  return (
    <View style={styles.container}>
      <ScreenHeader title="Build the Plan" backLabel="Back" onBack={() => router.back()} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Stage 2 · Ages 16–17</Text>
          <Text style={styles.heroTitle}>This is the most action-dense stage.</Text>
          <Text style={styles.heroDesc}>Vocational Rehab, SSI preparation, and measurable IEP goals all need to happen now. Don't wait — VR and adult providers often have their own waitlists.</Text>
        </View>

        {/* SSI countdown alert */}
        <View style={styles.alertCard}>
          <Text style={styles.alertTitle}>⏰  SSI Application Window</Text>
          <Text style={styles.alertDesc}>Apply for SSI at 17 years, 9 months — exactly 3 months before your child's 18th birthday. SSA re-evaluates using adult criteria at 18, so timing matters.</Text>
        </View>

        <View style={styles.progressRow}>
          <Text style={styles.progressLabel}>{completedCount} of {CHECKLIST_ITEMS.length} steps complete</Text>
          <View style={styles.progressBar}>
            <View style={[styles.progressFill, { width: `${(completedCount / CHECKLIST_ITEMS.length) * 100}%` }]} />
          </View>
        </View>

        <Text style={styles.sectionTitle}>Your Action Checklist</Text>
        {CHECKLIST_ITEMS.map((item) => {
          const isChecked = !!checked[item.id];
          const locked = !item.free && !isPremium;
          return (
            <TouchableOpacity key={item.id} style={[styles.checkItem, isChecked && styles.checkItemDone]} onPress={() => toggleItem(item.id, item.free, (item as any).triggersFollowUp)} activeOpacity={0.8}>
              <View style={[styles.checkbox, isChecked && styles.checkboxDone]}>
                {isChecked && <Ionicons name="checkmark" size={18} color={COLORS.white} />}
              </View>
              <View style={styles.checkContent}>
                <View style={styles.checkTitleRow}>
                  <Text style={[styles.checkTitle, isChecked && styles.checkTitleDone]}>{item.title}</Text>
                  {locked && <Ionicons name="lock-closed-outline" size={16} color={COLORS.textMid} />}
                </View>
                <Text style={styles.checkDesc}>{item.desc}</Text>
                {(item as any).triggersFollowUp && isChecked && isPremium && (
                  <View style={notifBadgeStyle}><Text style={notifBadgeTextStyle}>45-day VR follow-up reminder set</Text></View>
                )}
              </View>
            </TouchableOpacity>
          );
        })}

        <Text style={styles.sectionTitle}>Key Topics</Text>
        {TOPICS.map((topic) => (
          <TouchableOpacity key={topic.title} style={styles.topicCard} onPress={() => setExpanded(expanded === topic.title ? null : topic.title)} activeOpacity={0.85}>
            <View style={styles.topicHeader}>
              <Text style={styles.topicTitle}>{topic.title}</Text>
              <Ionicons name={expanded === topic.title ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.textMid} />
            </View>
            {expanded === topic.title && <Text style={styles.topicDesc}>{topic.desc}</Text>}
          </TouchableOpacity>
        ))}

        <TouchableOpacity style={styles.vrBtn} onPress={() => Linking.openURL('https://rsa.ed.gov/about/states')} activeOpacity={0.85}>
          <Text style={styles.vrBtnText}>Find Your State VR Agency</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.nextStageBtn} onPress={() => router.push('/transition/stage-3-senior-year' as any)} activeOpacity={0.85}>
          <Text style={styles.nextStageBtnText}>Next: Senior Year Countdown (Age 18)</Text>
        </TouchableOpacity>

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

const ACCENT = '#7C5CBF';
const notifBadgeStyle = { marginTop: 8, backgroundColor: COLORS.mint, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' as const };
const notifBadgeTextStyle = { fontSize: 12, color: '#0A7A5A', fontWeight: '700' as const };
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg },
  heroCard: { backgroundColor: COLORS.lavender, borderRadius: 20, padding: SPACING.xl, marginBottom: SPACING.lg },
  heroTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, lineHeight: 26, marginBottom: SPACING.sm },
  heroDesc: { fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 22 },
  alertCard: { backgroundColor: COLORS.yellow, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.lg },
  alertTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: '#5C4712', marginBottom: 4 },
  alertDesc: { fontSize: FONT_SIZES.base, color: '#5C4712', lineHeight: 21 },
  progressRow: { marginBottom: SPACING.lg },
  progressLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.textMid, marginBottom: 6 },
  progressBar: { height: 8, backgroundColor: COLORS.border, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: COLORS.purpleDark, borderRadius: 4 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: SPACING.sm, marginBottom: SPACING.md },
  checkItem: { flexDirection: 'row', backgroundColor: COLORS.white, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  checkItemDone: { backgroundColor: COLORS.lavender, borderColor: COLORS.lavender },
  checkbox: { width: 28, height: 28, borderRadius: 9, borderWidth: 2, borderColor: COLORS.textMid, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center', marginRight: SPACING.md, flexShrink: 0 },
  checkboxDone: { backgroundColor: COLORS.purpleDark, borderColor: COLORS.purpleDark },
  checkContent: { flex: 1 },
  checkTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 3 },
  checkTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, flex: 1, lineHeight: 21 },
  checkTitleDone: { color: COLORS.textMid, textDecorationLine: 'line-through' },
  checkDesc: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 19 },
  topicCard: { backgroundColor: COLORS.white, borderRadius: 20, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  topicHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 36 },
  topicTitle: { flex: 1, fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, lineHeight: 21 },
  topicDesc: { fontSize: FONT_SIZES.base, color: COLORS.text, lineHeight: 21, marginTop: SPACING.md, paddingTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border },
  vrBtn: { minHeight: 52, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.white, borderRadius: 16, borderWidth: 1.5, borderColor: COLORS.purpleDark, paddingHorizontal: SPACING.lg, marginTop: SPACING.md },
  vrBtnText: { color: COLORS.purpleDark, fontSize: FONT_SIZES.md, fontWeight: '700' },
  nextStageBtn: { minHeight: 52, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.purpleDark, borderRadius: 16, paddingHorizontal: SPACING.lg, marginTop: SPACING.md, marginBottom: SPACING.md },
  nextStageBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '700', textAlign: 'center' },
  heroEyebrow: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: COLORS.purpleDark, marginBottom: 6 },
});
