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
import { scheduleStage5FollowUp, cancelStage5FollowUp } from '../../lib/transitionNotification';
import { trackPathwayStep, logScreenView, useScreenTime } from '../../lib/analytics';

const CHECKLIST_KEY = 'ap_transition_stage5_checklist';

const CHECKLIST_ITEMS = [
  { id: 'housing_plan', emoji: '🏠', title: 'Create a housing plan', desc: 'Explore options: family home, supported living, group home, host home, or independent living. Each has different funding sources.', free: true },
  { id: 'employment_pathway', emoji: '💼', title: 'Establish an employment pathway', desc: 'Supported employment, competitive integrated employment, self-employment, or volunteer work — find what fits your child.', free: true },
  { id: 'special_needs_trust', emoji: '📜', title: 'Set up a Special Needs Trust', desc: 'A Special Needs Trust protects assets while preserving SSI and Medicaid eligibility. Consult a disability attorney. We\'ll remind you to review it in 6 months.', free: true, triggersFollowUp: true },
  { id: 'letter_of_intent', emoji: '📝', title: 'Complete your Letter of Intent', desc: 'Document your child\'s history, preferences, routines, medical needs, and your wishes for their future care.', free: true },
  { id: 'community_connections', emoji: '🤝', title: 'Build community connections', desc: 'Social isolation is a major risk for autistic adults. Seek out autism-friendly social groups, clubs, and activities.', free: false },
  { id: 'annual_review', emoji: '🔄', title: 'Schedule annual service reviews', desc: 'Review SSI, Medicaid, waiver services, and employment supports annually. Report changes promptly to avoid gaps.', free: false },
];

const HOUSING_OPTIONS = [
  { label: 'Family Home', desc: 'Living with family, with or without in-home supports funded by Medicaid waiver.' },
  { label: 'Supported Living', desc: 'Living in own home or apartment with paid support staff. Often funded by Medicaid HCBS waiver.' },
  { label: 'Host Home / Shared Living', desc: 'Living with a trained host family who provides support. Common in rural areas.' },
  { label: 'Group Home', desc: 'Shared residence with other adults with disabilities and 24/7 staff support.' },
  { label: 'Independent Living', desc: 'Living independently with minimal or no paid support. May use assistive technology.' },
];

const TOPICS = [
  { emoji: '📜', title: 'Special Needs Trust', desc: 'A Special Needs Trust (SNT) allows family members to leave money to a person with a disability without affecting their SSI or Medicaid eligibility. There are three types: first-party SNT, third-party SNT, and pooled trust. Consult a disability attorney to set one up correctly.' },
  { emoji: '💼', title: 'Employment Pathways', desc: 'Options include: Supported Employment (job coach, funded by VR or waiver), Competitive Integrated Employment (working alongside non-disabled peers), Customized Employment (job carved to match unique strengths), Self-Employment, and Volunteer/Community work.' },
  { emoji: '🔄', title: 'Ongoing Medicaid & SSI Management', desc: 'SSI and Medicaid require annual reviews and prompt reporting of changes. Report: changes in income, living situation, bank accounts, or marital status. Failure to report can result in overpayments that must be repaid.' },
  { emoji: '🌐', title: 'Finding Your Community', desc: 'The Autism Society, ASAN (Autistic Self Advocacy Network), local Arc chapters, and online communities like Wrong Planet and Reddit\'s r/autism can provide connection and support for autistic adults and their families.' },
];

export default function Stage5AdultLife() {
  useEffect(() => { trackPathwayStep('transition', 6, 'adult_life'); }, []);
  useScreenTime('transition_stage_5');
  useEffect(() => { logScreenView('transition_stage_5'); }, []);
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
      if (nowChecked) scheduleStage5FollowUp().catch(() => {});
      else cancelStage5FollowUp().catch(() => {});
    }
  };

  const completedCount = CHECKLIST_ITEMS.filter((i) => checked[i.id]).length;

  return (
    <View style={styles.container}>
      <ScreenHeader title="Adult Life" backLabel="Back" onBack={() => router.back()} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Stage 5 · Age 22+</Text>
          <Text style={styles.heroTitle}>Building a good life.</Text>
          <Text style={styles.heroDesc}>The school system is behind you. Now it's about building a life with meaning — work, community, housing, and connection — on your child's own terms.</Text>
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
                  <View style={notifBadgeStyle}><Text style={notifBadgeTextStyle}>6-month trust review reminder set</Text></View>
                )}
              </View>
            </TouchableOpacity>
          );
        })}

        <Text style={styles.sectionTitle}>Housing Options</Text>
        {HOUSING_OPTIONS.map((opt) => (
          <View key={opt.label} style={styles.housingCard}>
            <Text style={styles.housingLabel}>{opt.label}</Text>
            <Text style={styles.housingDesc}>{opt.desc}</Text>
          </View>
        ))}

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

        <View style={styles.stateWaiverCard}>
          <Text style={styles.stateWaiverTitle}>Still waiting for waiver services?</Text>
          <Text style={styles.stateWaiverDesc}>Check your state's current waitlist status and confirm your position annually.</Text>
          <TouchableOpacity style={styles.stateWaiverBtn} onPress={() => router.push('/transition/state-waivers' as any)} activeOpacity={0.85}>
            <Text style={styles.stateWaiverBtnText}>Check Your State</Text>
          </TouchableOpacity>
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

const ACCENT = '#059669';
const notifBadgeStyle = { marginTop: 8, backgroundColor: COLORS.mint, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' as const };
const notifBadgeTextStyle = { fontSize: 12, color: '#0A7A5A', fontWeight: '700' as const };
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg },
  heroCard: { backgroundColor: COLORS.mint, borderRadius: 20, padding: SPACING.xl, marginBottom: SPACING.lg },
  heroTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, lineHeight: 26, marginBottom: SPACING.sm },
  heroDesc: { fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 22 },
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
  housingCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  housingLabel: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, marginBottom: 3 },
  housingDesc: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 19 },
  topicCard: { backgroundColor: COLORS.white, borderRadius: 20, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  topicHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 36 },
  topicTitle: { flex: 1, fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, lineHeight: 21 },
  topicDesc: { fontSize: FONT_SIZES.base, color: COLORS.text, lineHeight: 21, marginTop: SPACING.md, paddingTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border },
  stateWaiverCard: { backgroundColor: COLORS.lavender, borderRadius: 20, padding: SPACING.lg, marginTop: SPACING.md, marginBottom: SPACING.md },
  stateWaiverTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.purpleDark, marginBottom: 4 },
  stateWaiverDesc: { fontSize: FONT_SIZES.base, color: COLORS.text, lineHeight: 21, marginBottom: SPACING.md },
  stateWaiverBtn: { minHeight: 48, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.purpleDark, borderRadius: 14 },
  stateWaiverBtnText: { color: COLORS.white, fontSize: FONT_SIZES.base, fontWeight: '700' },
  heroEyebrow: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: '#0A7A5A', marginBottom: 6 },
});
