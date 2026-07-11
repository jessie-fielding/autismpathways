/**
 * SOS+ Trends
 *
 * Reads the episodes logged from the SOS+ tool (device-local) and surfaces
 * patterns so parents can see what happens most, where, and — most importantly —
 * which strategies actually helped their child regulate.
 */
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, FONT_SIZES, RADIUS, SHADOWS, SPACING } from '../../../lib/theme';
import {
  SOS_LOG_KEY,
  BEHAVIORS,
  LOCATIONS,
  INTENSITIES,
  type SosEpisode,
} from './index';

const BEHAVIOR_LABEL: Record<string, string> = Object.fromEntries(
  BEHAVIORS.map((b) => [b.id, `${b.emoji} ${b.label.replace(/\n/g, ' ')}`])
);
const LOCATION_LABEL: Record<string, string> = Object.fromEntries(
  LOCATIONS.map((l) => [l.id, `${l.emoji} ${l.label}`])
);
const INTENSITY_LABEL: Record<string, string> = Object.fromEntries(
  INTENSITIES.map((i) => [i.id, `${i.emoji} ${i.label}`])
);
const INTENSITY_COLOR: Record<string, string> = Object.fromEntries(
  INTENSITIES.map((i) => [i.id, i.color])
);

const TIME_BUCKETS = [
  { id: 'morning', label: '🌅 Morning', from: 5, to: 11 },
  { id: 'afternoon', label: '☀️ Afternoon', from: 12, to: 16 },
  { id: 'evening', label: '🌆 Evening', from: 17, to: 20 },
  { id: 'night', label: '🌙 Night', from: 21, to: 4 },
];

function bucketForHour(h: number): string {
  if (h >= 5 && h <= 11) return 'morning';
  if (h >= 12 && h <= 16) return 'afternoon';
  if (h >= 17 && h <= 20) return 'evening';
  return 'night';
}

function rank(counts: Record<string, number>): [string, number][] {
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}

function BarRow({ label, count, max, color }: { label: string; count: number; max: number; color: string }) {
  const pct = max > 0 ? Math.max(6, Math.round((count / max) * 100)) : 0;
  return (
    <View style={styles.barRow}>
      <Text style={styles.barLabel} numberOfLines={2}>{label}</Text>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.barCount}>{count}</Text>
    </View>
  );
}

export default function SosTrends() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [episodes, setEpisodes] = useState<SosEpisode[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      AsyncStorage.getItem(SOS_LOG_KEY).then((raw) => {
        try {
          setEpisodes(raw ? JSON.parse(raw) : []);
        } catch {
          setEpisodes([]);
        }
      });
    }, [])
  );

  const clearLog = () => {
    Alert.alert(
      'Clear SOS history?',
      'This permanently deletes every logged episode on this device. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete all',
          style: 'destructive',
          onPress: async () => {
            await AsyncStorage.removeItem(SOS_LOG_KEY);
            setEpisodes([]);
          },
        },
      ]
    );
  };

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
        <Text style={styles.backText}>← Back</Text>
      </TouchableOpacity>
      <Text style={styles.headerTitle}>SOS Trends</Text>
      <View style={{ width: 44 }} />
    </View>
  );

  // Loading
  if (episodes === null) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <View style={styles.centered}>
          <Text style={styles.loadingText}>Loading your trends…</Text>
        </View>
      </View>
    );
  }

  // Empty state
  if (episodes.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <View style={styles.centered}>
          <Text style={styles.emptyEmoji}>📈</Text>
          <Text style={styles.emptyTitle}>No episodes logged yet</Text>
          <Text style={styles.emptyBody}>
            Each time you use SOS+, we quietly log what happened and what helped. After a few
            uses, this page will show you your child’s patterns — the behaviors you see most,
            where they happen, and which strategies actually work.
          </Text>
          <TouchableOpacity style={styles.emptyBtn} onPress={() => router.back()} activeOpacity={0.85}>
            <Text style={styles.emptyBtnText}>Go to SOS+</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // Aggregate
  const behaviorCounts: Record<string, number> = {};
  const locationCounts: Record<string, number> = {};
  const intensityCounts: Record<string, number> = {};
  const helpedCounts: Record<string, number> = {};
  const timeCounts: Record<string, number> = {};

  for (const e of episodes) {
    behaviorCounts[e.behavior] = (behaviorCounts[e.behavior] ?? 0) + 1;
    locationCounts[e.location] = (locationCounts[e.location] ?? 0) + 1;
    intensityCounts[e.intensity] = (intensityCounts[e.intensity] ?? 0) + 1;
    const h = new Date(e.at).getHours();
    const b = bucketForHour(h);
    timeCounts[b] = (timeCounts[b] ?? 0) + 1;
    for (const s of e.helped ?? []) {
      helpedCounts[s] = (helpedCounts[s] ?? 0) + 1;
    }
  }

  const behaviors = rank(behaviorCounts);
  const locations = rank(locationCounts);
  const helped = rank(helpedCounts).slice(0, 5);
  const times = rank(timeCounts);

  const behaviorMax = behaviors[0]?.[1] ?? 1;
  const locationMax = locations[0]?.[1] ?? 1;
  const timeMax = times[0]?.[1] ?? 1;
  const helpedMax = helped[0]?.[1] ?? 1;

  const dates = episodes.map((e) => new Date(e.at).getTime()).sort((a, b) => a - b);
  const firstDate = new Date(dates[0]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const lastDate = new Date(dates[dates.length - 1]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {header}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Summary */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryNum}>{episodes.length}</Text>
          <Text style={styles.summaryLabel}>
            episode{episodes.length !== 1 ? 's' : ''} logged · {firstDate}–{lastDate}
          </Text>
        </View>

        {/* What's helped most — the most valuable insight, so it goes first */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>💚 What’s helped most</Text>
          {helped.length === 0 ? (
            <Text style={styles.sectionEmpty}>
              Tap “This helped” on strategies during your next episode and they’ll show up here —
              so you can see what actually works for your child.
            </Text>
          ) : (
            helped.map(([text, count]) => (
              <BarRow key={text} label={text} count={count} max={helpedMax} color={COLORS.mintAccent} />
            ))
          )}
        </View>

        {/* Behaviors */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>What you see most</Text>
          {behaviors.map(([id, count]) => (
            <BarRow key={id} label={BEHAVIOR_LABEL[id] ?? id} count={count} max={behaviorMax} color={COLORS.peachAccent} />
          ))}
        </View>

        {/* Locations */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Where it happens most</Text>
          {locations.map(([id, count]) => (
            <BarRow key={id} label={LOCATION_LABEL[id] ?? id} count={count} max={locationMax} color={COLORS.lavenderAccent} />
          ))}
        </View>

        {/* Time of day */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>When it happens</Text>
          {TIME_BUCKETS.filter((t) => timeCounts[t.id]).map((t) => (
            <BarRow key={t.id} label={t.label} count={timeCounts[t.id]} max={timeMax} color={COLORS.blueAccent} />
          ))}
        </View>

        {/* Intensity */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Intensity</Text>
          {INTENSITIES.filter((i) => intensityCounts[i.id]).map((i) => (
            <BarRow
              key={i.id}
              label={INTENSITY_LABEL[i.id]}
              count={intensityCounts[i.id]}
              max={episodes.length}
              color={INTENSITY_COLOR[i.id]}
            />
          ))}
        </View>

        {/* Share note + clear */}
        <View style={styles.noteCard}>
          <Text style={styles.noteText}>
            📋 These patterns are gold for your BCBA or provider. Screenshot this page to bring to
            your next appointment — it shows the antecedents (where/when) and what’s working.
          </Text>
        </View>
        <Text style={styles.privacyNote}>🔒 This history stays only on your device.</Text>
        <TouchableOpacity onPress={clearLog} style={styles.clearBtn} activeOpacity={0.7}>
          <Text style={styles.clearBtnText}>Clear SOS history</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backText: { fontSize: FONT_SIZES.sm, color: COLORS.purple, fontWeight: '600' },
  headerTitle: { fontSize: FONT_SIZES.lg, fontWeight: '700', color: COLORS.text },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.xxl },
  loadingText: { fontSize: FONT_SIZES.md, color: COLORS.textLight },

  emptyEmoji: { fontSize: 48, marginBottom: SPACING.md },
  emptyTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.md, textAlign: 'center' },
  emptyBody: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 21, textAlign: 'center', marginBottom: SPACING.xl },
  emptyBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.md, paddingVertical: SPACING.md, paddingHorizontal: SPACING.xxl },
  emptyBtnText: { color: COLORS.white, fontWeight: '700', fontSize: FONT_SIZES.md },

  scroll: { flex: 1 },
  scrollContent: { padding: SPACING.lg },

  summaryCard: {
    backgroundColor: COLORS.lavender,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  summaryNum: { fontSize: 40, fontWeight: '800', color: COLORS.purpleDark },
  summaryLabel: { fontSize: FONT_SIZES.sm, color: COLORS.purpleDark, marginTop: 2 },

  section: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.sm,
  },
  sectionTitle: { fontSize: FONT_SIZES.md, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.md },
  sectionEmpty: { fontSize: FONT_SIZES.sm, color: COLORS.textLight, lineHeight: 20, fontStyle: 'italic' },

  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.sm, gap: SPACING.sm },
  barLabel: { width: 110, fontSize: FONT_SIZES.xs, color: COLORS.textMid, fontWeight: '600' },
  barTrack: { flex: 1, height: 18, backgroundColor: COLORS.bg, borderRadius: 9, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 9, minWidth: 6 },
  barCount: { width: 24, textAlign: 'right', fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text },

  noteCard: {
    backgroundColor: COLORS.yellow,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.yellowAccent,
    marginTop: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  noteText: { fontSize: FONT_SIZES.sm, color: COLORS.warningText, lineHeight: 20 },
  privacyNote: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, textAlign: 'center', marginBottom: SPACING.md },
  clearBtn: { alignItems: 'center', paddingVertical: SPACING.md },
  clearBtnText: { fontSize: FONT_SIZES.sm, color: '#C0392B', fontWeight: '600' },
});
