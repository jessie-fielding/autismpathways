/**
 * Family Navigation — Landing Screen
 *
 * Free 1:1 guidance from Jessie & Marshall Fielding under Violet Bridge Foundation.
 * No tiers, no pricing, no scheduling — one button opens the request form, which
 * emails both of them so either can follow up.
 */
import React, { useEffect } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SPACING, RADIUS, FONT_SIZES, SHADOWS } from '../../lib/theme';
import { trackSupportOpened, logScreenView, useScreenTime } from '../../lib/analytics';

const HELP_WITH = [
  { emoji: '📋', text: 'IEPs, evaluations, and school meetings' },
  { emoji: '🏥', text: 'Diagnosis and what comes next' },
  { emoji: '🧩', text: 'Medicaid, waivers, and funding' },
  { emoji: '💛', text: 'Just needing someone who gets it' },
];

export default function FamilyNavigationScreen() {
  useScreenTime('support');
  useEffect(() => { logScreenView('support'); trackSupportOpened(); }, []);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Family Navigation</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={styles.hero}>
          <View style={styles.heroLeft}>
            <View style={styles.freeBadge}><Text style={styles.freeBadgeText}>ALWAYS FREE</Text></View>
            <Text style={styles.heroTitle}>You don't have to figure this out alone.</Text>
            <Text style={styles.heroBody}>
              Family Navigation is free, one-on-one guidance from us — Jessie and Marshall.
              Not a hotline, not a Google search. Just two people who have lived this and researched it deeply,
              here to help you find your next step.
            </Text>
            <View style={styles.heroBadges}>
              <View style={styles.heroBadge}><Text style={styles.heroBadgeText}>✉️ Email</Text></View>
              <View style={styles.heroBadge}><Text style={styles.heroBadgeText}>📞 Phone</Text></View>
              <View style={styles.heroBadge}><Text style={styles.heroBadgeText}>📹 Video</Text></View>
            </View>
          </View>
          <View style={styles.heroPhotoWrap}>
            <Image
              source={require('../../assets/jessie_and_ellie.jpg')}
              style={styles.heroPhoto}
            />
          </View>
        </View>

        <View style={styles.content}>
          {/* Org line */}
          <View style={styles.orgRow}>
            <Text style={styles.orgText}>A free program of the </Text>
            <Text style={styles.orgTextBold}>Violet Bridge Foundation</Text>
          </View>

          <Text style={styles.sectionHeading}>What we can help with</Text>
          <View style={styles.helpCard}>
            {HELP_WITH.map((h, i) => (
              <View key={i} style={[styles.helpRow, i < HELP_WITH.length - 1 && styles.helpRowBorder]}>
                <Text style={styles.helpEmoji}>{h.emoji}</Text>
                <Text style={styles.helpText}>{h.text}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity
            style={styles.ctaBtn}
            onPress={() => router.push('/support/book' as any)}
            activeOpacity={0.85}
          >
            <Text style={styles.ctaBtnText}>Request Family Navigation →</Text>
          </TouchableOpacity>
          <Text style={styles.ctaSub}>Tell us how to reach you and one of us will follow up.</Text>

          {/* Disclaimer */}
          <Text style={styles.disclaimer}>
            Everything is confidential and completely free. We are parents and advocates, not licensed therapists.
          </Text>
        </View>

        <View style={{ height: insets.bottom + 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md,
    backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  backBtn: { paddingVertical: 4, minWidth: 60 },
  backText: { color: COLORS.purple, fontSize: FONT_SIZES.sm, fontWeight: '600' },
  headerTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.text },

  // Hero
  hero: {
    flexDirection: 'row', alignItems: 'flex-start',
    backgroundColor: COLORS.purple, margin: SPACING.lg,
    borderRadius: RADIUS.lg, padding: SPACING.lg, ...SHADOWS.md,
    gap: SPACING.md,
  },
  heroLeft: { flex: 1 },
  freeBadge: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.22)', borderRadius: RADIUS.pill, paddingVertical: 3, paddingHorizontal: SPACING.sm, marginBottom: SPACING.sm },
  freeBadgeText: { fontSize: 10, fontWeight: '800', color: COLORS.white, letterSpacing: 0.6 },
  heroTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.white, marginBottom: SPACING.sm, lineHeight: 26 },
  heroBody: { fontSize: FONT_SIZES.xs, color: 'rgba(255,255,255,0.9)', lineHeight: 19, marginBottom: SPACING.md },
  heroBadges: { flexDirection: 'row', gap: SPACING.sm, flexWrap: 'wrap' },
  heroBadge: {
    backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: RADIUS.pill,
    paddingVertical: 4, paddingHorizontal: SPACING.md,
  },
  heroBadgeText: { fontSize: FONT_SIZES.xs, color: COLORS.white, fontWeight: '600' },
  heroPhotoWrap: {
    width: 90, height: 90, borderRadius: 45,
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.8)',
    overflow: 'hidden', alignSelf: 'center',
    ...SHADOWS.sm,
  },
  heroPhoto: { width: '100%', height: '100%' },

  // Content
  content: { paddingHorizontal: SPACING.lg },
  orgRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: SPACING.lg },
  orgText: { fontSize: FONT_SIZES.sm, color: COLORS.textMid },
  orgTextBold: { fontSize: FONT_SIZES.sm, color: COLORS.purple, fontWeight: '800' },
  sectionHeading: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.md },

  helpCard: {
    backgroundColor: COLORS.white, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SPACING.lg, marginBottom: SPACING.xl, ...SHADOWS.sm,
  },
  helpRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingVertical: SPACING.md },
  helpRowBorder: { borderBottomWidth: 1, borderBottomColor: COLORS.border },
  helpEmoji: { fontSize: 20 },
  helpText: { flex: 1, fontSize: FONT_SIZES.sm, color: COLORS.text, lineHeight: 19 },

  ctaBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.pill, paddingVertical: SPACING.md + 2, alignItems: 'center', marginBottom: SPACING.sm, ...SHADOWS.md },
  ctaBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '800' },
  ctaSub: { fontSize: FONT_SIZES.xs, color: COLORS.textMid, textAlign: 'center', marginBottom: SPACING.xl },

  disclaimer: {
    fontSize: FONT_SIZES.xs, color: COLORS.textLight,
    textAlign: 'center', lineHeight: 17, marginBottom: SPACING.xl,
  },
});
