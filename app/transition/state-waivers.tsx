import React, { useState, useMemo } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput, Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SPACING, FONT_SIZES, RADIUS } from '../../lib/theme';
import { Ionicons } from '@expo/vector-icons';
import ScreenHeader from '../../components/ScreenHeader';
import { STATE_WAIVER_DATA, StateWaiverInfo } from '../../data/stateWaivers';
import NearMeButton from '../../components/NearMeButton';

const URGENCY_CONFIG = {
  critical: { label: 'Critical · 10+ yrs', bg: '#FEE2E2', text: '#991B1B', border: '#FECACA' },
  high: { label: 'High · 5–10 yrs', bg: '#FEF3C7', text: '#92400E', border: '#FDE68A' },
  moderate: { label: 'Moderate · 2–5 yrs', bg: '#DBEAFE', text: '#1E40AF', border: '#BFDBFE' },
  low: { label: 'Low · under 2 yrs', bg: '#D1FAE5', text: '#065F46', border: '#6EE7B7' },
};

function UrgencyBadge({ level }: { level: StateWaiverInfo['urgencyLevel'] }) {
  const cfg = URGENCY_CONFIG[level];
  return (
    <View style={[styles.urgencyBadge, { backgroundColor: cfg.bg, borderColor: cfg.border }]}>
      <Text style={[styles.urgencyBadgeText, { color: cfg.text }]}>{cfg.label}</Text>
    </View>
  );
}

export default function StateWaivers() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<StateWaiverInfo | null>(null);

  const filtered = useMemo(() => {
    if (!search.trim()) return STATE_WAIVER_DATA;
    const q = search.toLowerCase();
    return STATE_WAIVER_DATA.filter((s) => s.state.toLowerCase().includes(q));
  }, [search]);

  const criticalCount = STATE_WAIVER_DATA.filter((s) => s.urgencyLevel === 'critical').length;

  if (selected) {
    const cfg = URGENCY_CONFIG[selected.urgencyLevel];
    return (
      <View style={styles.container}>
        <ScreenHeader title={selected.state} backLabel="Back" onBack={() => setSelected(null)} />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Hero */}
          <View style={styles.stateHero}>
            <Text style={styles.stateHeroEyebrow}>Adult DD/ID waiver info</Text>
            <Text style={styles.stateHeroName}>{selected.state}</Text>
            <UrgencyBadge level={selected.urgencyLevel} />
            <Text style={styles.stateHeroWaiver}>{selected.primaryWaiverName}</Text>
          </View>

          {/* Key stats */}
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>⏳ Waitlist</Text>
              <Text style={styles.statValue}>{selected.waitlistYears}</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statLabel}>Apply By</Text>
              <Text style={styles.statValue}>{selected.recommendedApplyAge}</Text>
            </View>
          </View>

          {/* Admin agency */}
          <View style={styles.infoCard}>
            <Text style={styles.infoLabel}>Administering Agency</Text>
            <Text style={styles.infoValue}>{selected.adminAgency}</Text>
          </View>

          {/* How to apply */}
          <View style={styles.infoCard}>
            <Text style={styles.infoLabel}>How to Apply</Text>
            <Text style={styles.infoValue}>{selected.howToApply}</Text>
          </View>

          {/* Additional waivers */}
          {selected.additionalWaivers && selected.additionalWaivers.length > 0 && (
            <View style={styles.infoCard}>
              <Text style={styles.infoLabel}>Additional Waivers</Text>
              {selected.additionalWaivers.map((w, i) => (
                <Text key={i} style={styles.bulletItem}>{w}</Text>
              ))}
            </View>
          )}

          {/* Notes */}
          {selected.notes ? (
            <View style={styles.notesCard}>
              <Text style={styles.infoLabel}>Important Notes</Text>
              <Text style={styles.infoValue}>{selected.notes}</Text>
            </View>
          ) : null}

          {/* Official link */}
          <TouchableOpacity style={styles.officialBtn} onPress={() => Linking.openURL(selected.officialUrl)} activeOpacity={0.85}>
            <Text style={styles.officialBtnText}>Visit Official {selected.state} Waiver Page</Text>
          </TouchableOpacity>

          {/* Urgency warning for critical states */}
          {selected.urgencyLevel === 'critical' && (
            <View style={styles.criticalCard}>
              <Text style={styles.criticalTitle}>Apply Immediately</Text>
              <Text style={styles.criticalDesc}>
                {selected.state} has one of the longest waitlists in the country. Families who apply when their child is 8–10 years old have the best chance of receiving services by age 18. Do not wait.
              </Text>
            </View>
          )}

          <View style={{ height: insets.bottom + SPACING.xl }} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenHeader title="Waivers by State" backLabel="Back" onBack={() => router.back()} />

      <View style={styles.searchContainer}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: SPACING.sm }}>
          <NearMeButton
            onStateDetected={(code, name) => {
              const match = STATE_WAIVER_DATA.find((s) => s.state === name || s.state.toUpperCase().startsWith(code));
              if (match) setSelected(match);
              else setSearch(code);
            }}
          />
          <Text style={{ fontSize: FONT_SIZES.sm, color: COLORS.textMid }}>or search below</Text>
        </View>
        <TextInput
          style={styles.searchInput}
          placeholder="Search your state..."
          placeholderTextColor={COLORS.textMid}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
        />
      </View>

      {/* Summary banner */}
      {!search && (
        <View style={styles.summaryBanner}>
          <Text style={styles.summaryText}>
            <Text style={{ fontWeight: '700' }}>{criticalCount} states</Text> have waitlists of 10+ years. Apply as early as age 8.
          </Text>
        </View>
      )}

      {/* Legend */}
      {!search && (
        <View style={styles.legend}>
          {Object.entries(URGENCY_CONFIG).map(([key, cfg]) => (
            <View key={key} style={[styles.legendItem, { backgroundColor: cfg.bg, borderColor: cfg.border }]}>
              <Text style={[styles.legendText, { color: cfg.text }]}>{cfg.label}</Text>
            </View>
          ))}
        </View>
      )}

      <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: insets.bottom + SPACING.xl }} showsVerticalScrollIndicator={false}>
        {filtered.map((state) => {
          const cfg = URGENCY_CONFIG[state.urgencyLevel];
          return (
            <TouchableOpacity key={state.state} style={styles.stateRow} onPress={() => setSelected(state)} activeOpacity={0.8}>
              <View style={styles.stateRowContent}>
                <Text style={styles.stateName}>{state.state}</Text>
                <Text style={styles.stateWaiverName} numberOfLines={1}>{state.primaryWaiverName}</Text>
                <Text style={styles.stateApplyAge}>Apply by: {state.recommendedApplyAge}</Text>
              </View>
              <View style={styles.stateRowRight}>
                <UrgencyBadge level={state.urgencyLevel} />
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMid} />
              </View>
            </TouchableOpacity>
          );
        })}
        {filtered.length === 0 && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>No states found for "{search}"</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  searchContainer: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg, paddingBottom: SPACING.md },
  searchInput: { minHeight: 48, backgroundColor: COLORS.white, borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.border, paddingHorizontal: SPACING.md, fontSize: FONT_SIZES.md, color: COLORS.text },
  summaryBanner: { marginHorizontal: SPACING.xl, marginBottom: SPACING.md, backgroundColor: COLORS.yellow, borderRadius: 16, padding: SPACING.md },
  summaryText: { fontSize: FONT_SIZES.base, color: '#5C4712', lineHeight: 20 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: SPACING.xl, marginBottom: SPACING.md },
  legendItem: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1 },
  legendText: { fontSize: 12, fontWeight: '700' },
  scroll: { flex: 1 },
  stateRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.white, marginHorizontal: SPACING.xl, marginBottom: SPACING.sm, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' },
  stateRowContent: { flex: 1, padding: SPACING.lg },
  stateName: { fontSize: FONT_SIZES.lg, fontWeight: '700', color: COLORS.text },
  stateWaiverName: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, marginTop: 2 },
  stateApplyAge: { fontSize: FONT_SIZES.sm, color: COLORS.purpleDark, fontWeight: '700', marginTop: 3 },
  stateRowRight: { alignItems: 'flex-end', paddingRight: SPACING.md, gap: 6 },
  urgencyBadge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1 },
  urgencyBadgeText: { fontSize: 12, fontWeight: '700' },
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xl },
  emptyText: { fontSize: FONT_SIZES.base, color: COLORS.textMid },
  // Detail view
  stateHero: { backgroundColor: COLORS.lavender, borderRadius: 20, padding: SPACING.xl, marginBottom: SPACING.md, alignItems: 'flex-start' },
  stateHeroName: { fontSize: 26, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.sm },
  stateHeroWaiver: { fontSize: FONT_SIZES.base, color: COLORS.text, marginTop: SPACING.sm, lineHeight: 21 },
  statsRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.md },
  statCard: { flex: 1, backgroundColor: COLORS.white, borderRadius: 16, padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  statLabel: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, marginBottom: 4 },
  statValue: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.text },
  infoCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  infoLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.textMid, marginBottom: 6 },
  infoValue: { fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 22 },
  bulletItem: { fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 22, marginTop: 4 },
  notesCard: { backgroundColor: COLORS.yellow, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.md },
  officialBtn: { minHeight: 52, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.purpleDark, borderRadius: 16, paddingHorizontal: SPACING.lg, marginBottom: SPACING.md },
  officialBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '700', textAlign: 'center' },
  criticalCard: { backgroundColor: COLORS.peach, borderRadius: 20, padding: SPACING.lg, marginBottom: SPACING.md },
  criticalTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: '#6B2F14', marginBottom: 4 },
  criticalDesc: { fontSize: FONT_SIZES.base, color: '#6B2F14', lineHeight: 21 },
  scrollContent: { padding: SPACING.xl },
  stateHeroEyebrow: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: COLORS.purpleDark, marginBottom: 4 },
});
