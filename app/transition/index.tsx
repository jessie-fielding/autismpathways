import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useLanguage } from '../../lib/LanguageContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SPACING, FONT_SIZES } from '../../lib/theme';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import ScreenHeader from '../../components/ScreenHeader';
import { useIsPremium } from '../../hooks/useIsPremium';
import { useActiveChild } from '../../services/childManager';
import {trackPaywallViewed, trackTransitionPathwayOpened, logScreenView, useScreenTime} from '../../lib/analytics';

const STAGES = [
  {
    id: 'stage-0',
    emoji: '🌱',
    label: 'Under 13',
    title: 'Get on the List Now',
    desc: 'Waiver waitlists are 10+ years. Apply now.',
    accent: '#4CAF82',
    route: '/transition/stage-0-get-on-list',
    badge: 'Start Here',
    badgeBg: '#DCFCE7',
    badgeText: '#166534',
  },
  {
    id: 'stage-1',
    emoji: '💬',
    label: 'Ages 14–15',
    title: 'Start the Conversation',
    desc: 'Transition IEP begins. Know your rights.',
    accent: '#5B9BD5',
    route: '/transition/stage-1-start-conversation',
    badge: null,
  },
  {
    id: 'stage-2',
    emoji: '📋',
    label: 'Ages 16–17',
    title: 'Build the Plan',
    desc: 'VR, SSI prep, and measurable IEP goals.',
    accent: '#7C5CBF',
    route: '/transition/stage-2-build-plan',
    badge: null,
  },
  {
    id: 'stage-3',
    emoji: '🎓',
    label: 'Age 18',
    title: 'Senior Year Countdown',
    desc: 'Guardianship, adult Medicaid, and SSI.',
    accent: '#E07B54',
    route: '/transition/stage-3-senior-year',
    badge: null,
  },
  {
    id: 'stage-4',
    emoji: '🌉',
    label: 'Ages 18–22',
    title: 'Navigating the Gap',
    desc: 'Day programs, employment, college options.',
    accent: '#D97706',
    route: '/transition/stage-4-navigating-gap',
    badge: null,
  },
  {
    id: 'stage-5',
    emoji: '🏡',
    label: 'Age 22+',
    title: 'Adult Life',
    desc: 'Housing, employment, trusts, and community.',
    accent: '#059669',
    route: '/transition/stage-5-adult-life',
    badge: null,
  },
];

const PREMIUM_TOOLS = [
  {
    id: 'able',
    emoji: '💰',
    title: 'ABLE Account Finder',
    desc: 'Find your state\'s ABLE program. Save up to $18K/year without affecting SSI.',
    route: '/transition/able-account-finder',
    accent: '#059669',
    badge: '',
  },
  {
    id: 'preets',
    emoji: '🛠️',
    title: 'Pre-ETS Tool',
    desc: 'Find Pre-Employment Transition Services in your state. Available at age 14.',
    route: '/transition/pre-ets-tool',
    accent: '#5B9BD5',
    badge: '',
  },
  {
    id: 'dayprograms',
    emoji: '🏢',
    title: 'Day Program Finder',
    desc: 'Adult day programs with life skills, vocational training & community access.',
    route: '/transition/day-program-finder',
    accent: '#2D6A4F',
    badge: '',
  },
  {
    id: 'grouphomes',
    emoji: '🏡',
    title: 'Group Home Finder',
    desc: 'State-funded group homes with waitlist status. Apply early — lists are long.',
    route: '/transition/group-home-finder',
    accent: '#4A1942',
    badge: '',
  },
  {
    id: 'jobs',
    emoji: '💼',
    title: 'Special Needs Jobs',
    desc: 'Supported employment, job boards, and employer programs by state.',
    route: '/transition/special-needs-jobs',
    accent: '#1E3A5F',
    badge: '',
  },
  {
    id: 'college',
    emoji: '🎓',
    title: 'College & Vocational',
    desc: 'Inclusive college programs and vocational training options by state.',
    route: '/transition/college-vocational-lookup',
    accent: '#1E3A5F',
    badge: '',
  },
  {
    id: 'apartments',
    emoji: '🔑',
    title: 'Apartment & Housing Finder',
    desc: 'Supported living and affordable housing options for adults with disabilities.',
    route: '/transition/apartment-lookup',
    accent: '#1A3C34',
    badge: '',
  },
];


const TOOL_GROUPS = [
  {
    id: 'financial',
    emoji: '💰',
    title: 'Financial & Benefits',
    accent: '#059669',
    tools: ['able'],
  },
  {
    id: 'employment',
    emoji: '💼',
    title: 'Employment & Education',
    accent: '#5B9BD5',
    tools: ['preets', 'jobs', 'college'],
  },
  {
    id: 'housing',
    emoji: '🏡',
    title: 'Housing & Day Programs',
    accent: '#4A1942',
    tools: ['dayprograms', 'grouphomes', 'apartments'],
  },
];

type IonName = React.ComponentProps<typeof Ionicons>['name'];

const STAGE_ICONS: Record<string, IonName> = {
  'stage-0': 'leaf-outline', 'stage-1': 'chatbubbles-outline', 'stage-2': 'clipboard-outline',
  'stage-3': 'school-outline', 'stage-4': 'swap-horizontal-outline', 'stage-5': 'home-outline',
};
const TOOL_ICONS: Record<string, IonName> = {
  able: 'cash-outline', preets: 'construct-outline', dayprograms: 'business-outline', grouphomes: 'home-outline',
  jobs: 'briefcase-outline', college: 'school-outline', apartments: 'key-outline',
};
const GROUP_ICONS: Record<string, IonName> = {
  financial: 'cash-outline', employment: 'briefcase-outline', housing: 'home-outline',
};
// Pastel brand tints, each with a dark ink that stays readable on it.
const LOOKS = [
  { tint: COLORS.mint,     ink: '#0A7A5A' },
  { tint: COLORS.blue,     ink: '#2C5F8A' },
  { tint: COLORS.lavender, ink: COLORS.purpleDark },
  { tint: COLORS.peach,    ink: '#9A4A1E' },
  { tint: COLORS.yellow,   ink: '#7A6020' },
];

function AccordionGroup({
  group, look, isPremium, openGroupId, setOpenGroupId, onToolPress, onPaywall,
}: {
  group: typeof TOOL_GROUPS[0];
  look: { tint: string; ink: string };
  isPremium: boolean;
  openGroupId: string | null;
  setOpenGroupId: (id: string | null) => void;
  onToolPress: (route: string) => void;
  onPaywall: () => void;
}) {
  const isOpen = openGroupId === group.id;
  const tools = PREMIUM_TOOLS.filter((t) => group.tools.includes(t.id));
  return (
    <View style={styles.groupCard}>
      <TouchableOpacity
        style={styles.groupHeader}
        onPress={() => setOpenGroupId(isOpen ? null : group.id)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
      >
        <View style={[styles.iconTile, { backgroundColor: look.tint }]}>
          <Ionicons name={GROUP_ICONS[group.id] ?? 'folder-outline'} size={21} color={look.ink} />
        </View>
        <Text style={styles.groupTitle}>{group.title}</Text>
        <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={COLORS.textMid} />
      </TouchableOpacity>
      {isOpen && tools.map((tool) => (
        <TouchableOpacity
          key={tool.id}
          style={styles.toolRow}
          onPress={() => (isPremium ? onToolPress(tool.route) : onPaywall())}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={isPremium ? tool.title : `${tool.title}, Premium`}
        >
          <Ionicons name={TOOL_ICONS[tool.id] ?? 'ellipse-outline'} size={21} color={look.ink} style={styles.toolIcon} />
          <View style={styles.toolText}>
            <Text style={styles.toolTitle}>{tool.title}</Text>
            <Text style={styles.toolDesc}>{tool.desc}</Text>
          </View>
          <Ionicons name={isPremium ? 'chevron-forward' : 'lock-closed-outline'} size={18} color={COLORS.textMid} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function TransitionHub() {
  useScreenTime('transition_hub');
  useEffect(() => { logScreenView('transition_hub'); trackTransitionPathwayOpened(); }, []);
  const router = useRouter();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { isPremium } = useIsPremium();
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const { child } = useActiveChild();
  const childName = child?.name ?? null;

  return (
    <View style={styles.container}>
      <ScreenHeader title={t('Plan Ahead', 'Planifica')} border={false} />
      <LinearGradient
        colors={[COLORS.peachAccent, COLORS.yellowAccent, COLORS.mintAccent, COLORS.blueAccent, COLORS.lavenderAccent]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
        style={styles.rainbow}
      />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Text style={styles.pageTitle} accessibilityRole="header">{t('Plan Ahead & Transition', 'Planifica el Futuro')}</Text>
        <Text style={styles.pageSub}>The earlier you start, the better the outcome.</Text>

        {/* Personalized guide */}
        <TouchableOpacity
          style={styles.aiGuideCard}
          onPress={() => router.push('/transition/ai-guide' as any)}
          activeOpacity={0.9}
          accessibilityRole="button"
        >
          <View style={styles.aiGuideIcon}>
            <Ionicons name="sparkles-outline" size={22} color={COLORS.purpleDark} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.aiGuideTitleRow}>
              <Text style={styles.aiGuideTitle}>Get {childName ? `${childName}'s` : 'a'} personalized transition guide</Text>
              <View style={styles.aiGuideBadge}><Text style={styles.aiGuideBadgeText}>AI</Text></View>
            </View>
            <Text style={styles.aiGuideDesc}>Custom action plan based on {childName ? `${childName}'s` : "your child's"} age, state, and goals — with deep links to every tool.</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={COLORS.white} />
        </TouchableOpacity>

        {/* Stages */}
        <Text style={styles.sectionTitle} accessibilityRole="header">Where is {childName ? childName : 'your child'} right now?</Text>
        <Text style={styles.sectionSub}>Select a stage to see your action plan</Text>

        <View style={styles.listCard}>
          {STAGES.map((stage, i) => {
            const look = LOOKS[i % LOOKS.length];
            return (
              <TouchableOpacity
                key={stage.id}
                style={[styles.stageRow, i > 0 && styles.rowRule]}
                onPress={() => router.push(stage.route as any)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`${stage.label}. ${stage.title}. ${stage.desc}`}
              >
                <View style={[styles.iconTile, { backgroundColor: look.tint }]}>
                  <Ionicons name={STAGE_ICONS[stage.id] ?? 'flag-outline'} size={21} color={look.ink} />
                </View>
                <View style={styles.stageText}>
                  <View style={styles.stageLabelRow}>
                    <Text style={[styles.stageLabel, { color: look.ink }]}>{stage.label}</Text>
                    {!!stage.badge && (
                      <View style={[styles.stageBadge, { backgroundColor: look.tint }]}>
                        <Text style={[styles.stageBadgeText, { color: look.ink }]}>{stage.badge}</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.stageTitle}>{stage.title}</Text>
                  <Text style={styles.stageDesc}>{stage.desc}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMid} />
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Waitlist notice */}
        <View style={styles.urgencyBanner}>
          <Ionicons name="alert-circle-outline" size={22} color="#7A6020" />
          <View style={{ flex: 1 }}>
            <Text style={styles.urgencyTitle}>In CO, CA, TX & many other states, waitlists are 10+ years. Apply NOW even if your child is 8.</Text>
            <TouchableOpacity
              style={styles.checkStateBtn}
              onPress={() => router.push('/transition/state-waivers' as any)}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.checkStateBtnText}>Check your state</Text>
              <Ionicons name="chevron-forward" size={18} color={COLORS.purpleDark} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Lookup tools */}
        <View style={styles.lookupHeader}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Lookup tools</Text>
          {!isPremium && (
            <View style={styles.premiumPill}><Text style={styles.premiumPillText}>Premium</Text></View>
          )}
        </View>
        <Text style={styles.sectionSub}>Tap a category to expand</Text>
        {TOOL_GROUPS.map((group, i) => (
          <AccordionGroup
            key={group.id}
            group={group}
            look={LOOKS[(i + 2) % LOOKS.length]}
            isPremium={isPremium}
            openGroupId={openGroupId}
            setOpenGroupId={setOpenGroupId}
            onToolPress={(route) => router.push(route as any)}
            onPaywall={() => (trackPaywallViewed('transition'), router.push('/paywall' as any))}
          />
        ))}

        <View style={{ height: insets.bottom + SPACING.xl }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  rainbow: { height: 4 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl },
  pageTitle: { fontSize: 24, fontWeight: '800', color: COLORS.text },
  pageSub: { fontSize: FONT_SIZES.md, color: COLORS.textMid, marginTop: 4, marginBottom: SPACING.lg, lineHeight: 21 },

  aiGuideCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.purpleDark, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.xl,
  },
  aiGuideIcon: {
    width: 44, height: 44, borderRadius: 14, backgroundColor: COLORS.lavender,
    alignItems: 'center', justifyContent: 'center',
  },
  aiGuideTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.sm },
  aiGuideTitle: { flexShrink: 1, fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.white },
  aiGuideBadge: { backgroundColor: COLORS.lavender, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  aiGuideBadgeText: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: COLORS.purpleDark },
  aiGuideDesc: { fontSize: FONT_SIZES.sm, color: '#EFEAFF', marginTop: 4, lineHeight: 19 },

  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  sectionSub: { fontSize: FONT_SIZES.base, color: COLORS.textMid, marginTop: 2, marginBottom: SPACING.md },

  listCard: {
    backgroundColor: COLORS.white, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border,
    overflow: 'hidden', marginBottom: SPACING.lg,
  },
  rowRule: { borderTopWidth: 1, borderTopColor: COLORS.border },
  iconTile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stageRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.lg },
  stageText: { flex: 1 },
  stageLabelRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.sm },
  stageLabel: { fontSize: FONT_SIZES.xs, fontWeight: '800' },
  stageBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  stageBadgeText: { fontSize: FONT_SIZES.xs, fontWeight: '800' },
  stageTitle: { fontSize: FONT_SIZES.lg, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  stageDesc: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, marginTop: 2, lineHeight: 18 },

  urgencyBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md,
    backgroundColor: COLORS.yellow, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.xl,
  },
  urgencyTitle: { fontSize: FONT_SIZES.base, fontWeight: '700', color: '#5C4712', lineHeight: 21 },
  checkStateBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, alignSelf: 'flex-start',
    minHeight: 44, paddingHorizontal: SPACING.lg, borderRadius: 14, backgroundColor: COLORS.white, marginTop: SPACING.md,
  },
  checkStateBtnText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.purpleDark },

  lookupHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  premiumPill: { backgroundColor: COLORS.yellow, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  premiumPillText: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: '#7A6020' },
  groupCard: {
    backgroundColor: COLORS.white, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border,
    overflow: 'hidden', marginBottom: SPACING.md,
  },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.lg },
  groupTitle: { flex: 1, fontSize: FONT_SIZES.lg, fontWeight: '700', color: COLORS.text },
  toolRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 56,
    paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg, borderTopWidth: 1, borderTopColor: COLORS.border,
  },
  toolIcon: { width: 44, textAlign: 'center' },
  toolText: { flex: 1 },
  toolTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  toolDesc: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, marginTop: 2, lineHeight: 18 },
});
