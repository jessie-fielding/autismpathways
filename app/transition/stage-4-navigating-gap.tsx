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
import { scheduleStage4FollowUp, cancelStage4FollowUp } from '../../lib/transitionNotification';
import { trackPathwayStep, logScreenView, useScreenTime } from '../../lib/analytics';

const CHECKLIST_KEY = 'ap_transition_stage4_checklist';

const CHECKLIST_ITEMS = [
  { id: 'confirm_ssi', emoji: '💰', title: 'Confirm SSI is active and correct', desc: 'Verify SSI payments started and the amount is correct. Report any changes in income or living situation to SSA.', free: true },
  { id: 'confirm_medicaid', emoji: '🏥', title: 'Confirm adult Medicaid is active', desc: 'Ensure there is no gap in Medicaid coverage after leaving school. Contact your state Medicaid office if needed.', free: true },
  { id: 'waiver_status_check', emoji: '📋', title: 'Check waiver waitlist status again', desc: 'Call your state DD agency. Ask your current position on the waitlist and estimated wait time. We\'ll remind you to call again in 12 months.', free: true, triggersFollowUp: true },
  { id: 'day_program', emoji: '🏢', title: 'Research day programs and adult day services', desc: 'Adult day programs provide structured activities, skill-building, and social connection. Many have waitlists.', free: true },
  { id: 'supported_employment', emoji: '💼', title: 'Explore supported employment options', desc: 'Supported employment helps people with disabilities find and keep competitive integrated employment with job coaching support.', free: false },
  { id: 'college_options', emoji: '🎓', title: 'Explore college/vocational programs', desc: 'Many community colleges and universities have inclusive programs for students with intellectual and developmental disabilities.', free: false },
];

const TOPICS = [
  { emoji: '🏢', title: 'Adult Day Programs', desc: 'Adult day programs (also called day habilitation or day services) provide structured daytime activities for adults with disabilities. Services vary widely: some focus on life skills, others on community integration or employment readiness. Many have waitlists — apply early.' },
  { emoji: '💼', title: 'Supported Employment', desc: 'Supported employment (SE) helps people with significant disabilities obtain and maintain competitive integrated employment. Job coaches provide on-the-job support. SE is funded through VR, Medicaid waivers, or state DD agencies. It\'s one of the most effective pathways to meaningful work.' },
  { emoji: '🎓', title: 'College Options for Autistic Young Adults', desc: 'Options include: Think College programs (TPSID), community college disability services, vocational/trade programs, and university-based transition programs. Many offer supported enrollment, job placement, and life skills training alongside academic coursework.' },
  { emoji: '📋', title: 'What Ends at 22 (and What Doesn\'t)', desc: 'What ends: IDEA-funded special education services, school-based therapies, transition IEP. What continues: SSI (if still eligible), Medicaid (if still eligible), ABLE account, waiver services (if approved), VR services (if still receiving).' },
];

export default function Stage4NavigatingGap() {
  useEffect(() => { trackPathwayStep('transition', 5, 'navigating_gap'); }, []);
  useScreenTime('transition_stage_4');
  useEffect(() => { logScreenView('transition_stage_4'); }, []);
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
      if (nowChecked) scheduleStage4FollowUp().catch(() => {});
      else cancelStage4FollowUp().catch(() => {});
    }
  };

  const completedCount = CHECKLIST_ITEMS.filter((i) => checked[i.id]).length;

  return (
    <View style={styles.container}>
      <ScreenHeader title="Navigating the Gap" backLabel="Back" onBack={() => router.back()} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Stage 4 · Ages 18–22</Text>
          <Text style={styles.heroTitle}>School ends. The work continues.</Text>
          <Text style={styles.heroDesc}>The gap between school services and adult services is real. But with the right plan, you can bridge it. Focus on what's in place, not what's missing.</Text>
        </View>

        <View style={styles.alertCard}>
          <Text style={styles.alertTitle}>You are not alone</Text>
          <Text style={styles.alertDesc}>Hundreds of thousands of families navigate this gap every year. Connect with your local Arc chapter, autism society, or parent support group for community and resources.</Text>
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
                  <View style={notifBadgeStyle}><Text style={notifBadgeTextStyle}>Annual waitlist check-in reminder set</Text></View>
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

        <TouchableOpacity style={styles.nextStageBtn} onPress={() => router.push('/transition/stage-5-adult-life' as any)} activeOpacity={0.85}>
          <Text style={styles.nextStageBtnText}>Next: Adult Life (Age 22+)</Text>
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

const ACCENT = '#D97706';
const notifBadgeStyle = { marginTop: 8, backgroundColor: COLORS.mint, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' as const };
const notifBadgeTextStyle = { fontSize: 12, color: '#0A7A5A', fontWeight: '700' as const };
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg },
  heroCard: { backgroundColor: COLORS.yellow, borderRadius: 20, padding: SPACING.xl, marginBottom: SPACING.lg },
  heroTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, lineHeight: 26, marginBottom: SPACING.sm },
  heroDesc: { fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 22 },
  alertCard: { backgroundColor: COLORS.blue, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.lg },
  alertTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: '#1E3A5F', marginBottom: 4 },
  alertDesc: { fontSize: FONT_SIZES.base, color: '#1E3A5F', lineHeight: 21 },
  progressRow: { marginBottom: SPACING.lg },
  progressLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.textMid, marginBottom: 6 },
  progressBar: { height: 8, backgroundColor: COLORS.border, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#7A6020', borderRadius: 4 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: SPACING.sm, marginBottom: SPACING.md },
  checkItem: { flexDirection: 'row', backgroundColor: COLORS.white, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  checkItemDone: { backgroundColor: COLORS.yellow, borderColor: COLORS.yellow },
  checkbox: { width: 28, height: 28, borderRadius: 9, borderWidth: 2, borderColor: COLORS.textMid, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center', marginRight: SPACING.md, flexShrink: 0 },
  checkboxDone: { backgroundColor: '#7A6020', borderColor: '#7A6020' },
  checkContent: { flex: 1 },
  checkTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 3 },
  checkTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, flex: 1, lineHeight: 21 },
  checkTitleDone: { color: COLORS.textMid, textDecorationLine: 'line-through' },
  checkDesc: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 19 },
  topicCard: { backgroundColor: COLORS.white, borderRadius: 20, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  topicHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 36 },
  topicTitle: { flex: 1, fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, lineHeight: 21 },
  topicDesc: { fontSize: FONT_SIZES.base, color: COLORS.text, lineHeight: 21, marginTop: SPACING.md, paddingTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border },
  nextStageBtn: { minHeight: 52, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.purpleDark, borderRadius: 16, paddingHorizontal: SPACING.lg, marginTop: SPACING.md, marginBottom: SPACING.md },
  nextStageBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '700', textAlign: 'center' },
  heroEyebrow: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: '#7A6020', marginBottom: 6 },
});
