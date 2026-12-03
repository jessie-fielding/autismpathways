import PremiumLockSheet from '../../components/PremiumLockSheet';
import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, SPACING, FONT_SIZES, RADIUS } from '../../lib/theme';
import { Ionicons } from '@expo/vector-icons';
import ScreenHeader from '../../components/ScreenHeader';
import { useIsPremium } from '../../hooks/useIsPremium';
import { scheduleStage1FollowUp, cancelStage1FollowUp } from '../../lib/transitionNotification';
import { trackPathwayStep, logScreenView, useScreenTime } from '../../lib/analytics';

const CHECKLIST_KEY = 'ap_transition_stage1_checklist';

const CHECKLIST_ITEMS = [
  { id: 'request_transition_iep', emoji: '📋', title: 'Request transition goals be added to the IEP', desc: 'At age 14, IDEA requires transition planning to begin. If your IEP doesn\'t include it, request it in writing.', free: true },
  { id: 'strengths_assessment', emoji: '💪', title: 'Complete a strengths & interests assessment', desc: 'Transition planning must be based on your child\'s interests, preferences, and strengths — not just deficits.', free: true },
  { id: 'course_of_study', emoji: '📚', title: 'Discuss course of study', desc: 'What classes will prepare your child for their post-secondary goals? This should be documented in the IEP.', free: true },
  { id: 'post_secondary_goals', emoji: '🎯', title: 'Start thinking about post-secondary goals', desc: 'Education, employment, and independent living goals don\'t have to be final — but the conversation should start now.', free: true },
  { id: 'agency_connections', emoji: '🤝', title: 'Connect with your state\'s DD agency', desc: 'If you haven\'t applied for the waiver yet, do it now. Also ask about Pre-ETS (Pre-Employment Transition Services). We\'ll remind you to follow up in 60 days.', free: false, triggersFollowUp: true },
];

const TOPICS = [
  { emoji: '📋', title: 'What changes at 14 in the IEP', desc: 'IDEA requires transition planning to begin at 14 (or earlier in some states). The IEP must include measurable post-secondary goals and the services needed to achieve them.' },
  { emoji: '🎯', title: 'The 3 post-secondary goal areas', desc: 'Every transition IEP must address: (1) Education/Training, (2) Employment, and (3) Independent Living. Goals must be measurable and based on assessment.' },
  { emoji: '💼', title: 'Pre-Employment Transition Services (Pre-ETS)', desc: 'Students with disabilities ages 14-21 may be eligible for Pre-ETS through Vocational Rehabilitation — job exploration, work-based learning, workplace readiness, and self-advocacy training.' },
  { emoji: '🏫', title: 'Talking to your school team', desc: 'Ask your IEP team: "What transition assessments have been done? What are the post-secondary goals? What services are in place to support them?"' },
];

export default function Stage1StartConversation() {
  useEffect(() => { trackPathwayStep('transition', 2, 'start_conversation'); }, []);
  useScreenTime('transition_stage_1');
  useEffect(() => { logScreenView('transition_stage_1'); }, []);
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
      if (nowChecked) scheduleStage1FollowUp().catch(() => {});
      else cancelStage1FollowUp().catch(() => {});
    }
  };

  const completedCount = CHECKLIST_ITEMS.filter((i) => checked[i.id]).length;

  return (
    <View style={styles.container}>
      <ScreenHeader title="Start the Conversation" backLabel="Back" onBack={() => router.back()} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Stage 1 · Ages 14–15</Text>
          <Text style={styles.heroTitle}>Transition planning starts at 14.</Text>
          <Text style={styles.heroDesc}>Most families don't find out until it's too late. The IEP must include transition goals — and if it doesn't, you have the right to request them.</Text>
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
                  <View style={notifBadgeStyle}><Text style={notifBadgeTextStyle}>60-day follow-up reminder set</Text></View>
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

        <TouchableOpacity style={styles.nextStageBtn} onPress={() => router.push('/transition/stage-2-build-plan' as any)} activeOpacity={0.85}>
          <Text style={styles.nextStageBtnText}>Next: Build the Plan (Ages 16–17)</Text>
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

const ACCENT = '#5B9BD5';
const notifBadgeStyle = { marginTop: 8, backgroundColor: COLORS.mint, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' as const };
const notifBadgeTextStyle = { fontSize: 12, color: '#0A7A5A', fontWeight: '700' as const };
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg },
  heroCard: { backgroundColor: COLORS.blue, borderRadius: 20, padding: SPACING.xl, marginBottom: SPACING.lg },
  heroTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, lineHeight: 26, marginBottom: SPACING.sm },
  heroDesc: { fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 22 },
  progressRow: { marginBottom: SPACING.lg },
  progressLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.textMid, marginBottom: 6 },
  progressBar: { height: 8, backgroundColor: COLORS.border, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#2C5F8A', borderRadius: 4 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: SPACING.sm, marginBottom: SPACING.md },
  checkItem: { flexDirection: 'row', backgroundColor: COLORS.white, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  checkItemDone: { backgroundColor: COLORS.blue, borderColor: COLORS.blue },
  checkbox: { width: 28, height: 28, borderRadius: 9, borderWidth: 2, borderColor: COLORS.textMid, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center', marginRight: SPACING.md, flexShrink: 0 },
  checkboxDone: { backgroundColor: '#2C5F8A', borderColor: '#2C5F8A' },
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
  heroEyebrow: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: '#2C5F8A', marginBottom: 6 },
});
