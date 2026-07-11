/**
 * PolicyWatch
 *
 * Small badge that shows the app's live policy-monitoring status for a topic
 * (Medicaid / Waivers / IEP). Reads /api/policy/status, which only ever returns
 * founder-approved notes — unvetted AI flags are hidden as "reviewing".
 *
 * Fails silent: if the status can't be fetched, it renders nothing so it can
 * never break a screen.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AP_API_BASE } from '../services/api';
import { COLORS, FONT_SIZES, RADIUS, SPACING } from '../lib/theme';

export type PolicyTopic = 'medicaid' | 'waivers' | 'iep';

interface PolicyItem {
  id: string;
  label: string;
  lastCheckedAt: string;
  status: 'current' | 'reviewing' | 'update_flagged' | string;
  note: string;
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

export default function PolicyWatch({ topic }: { topic: PolicyTopic }) {
  const [item, setItem] = useState<PolicyItem | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`${AP_API_BASE}/api/policy/status`)
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        const found = (d.items || []).find((i: PolicyItem) => i.id === topic);
        if (found?.lastCheckedAt) setItem(found);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [topic]);

  if (!item) return null;

  const date = fmtDate(item.lastCheckedAt);
  const isUpdate = item.status === 'update_flagged' && !!item.note;

  return (
    <View style={[styles.card, isUpdate && styles.cardUpdate]}>
      <View style={styles.row}>
        <Text style={styles.shield}>🛡️</Text>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, isUpdate && styles.titleUpdate]}>
            Policy Watch{isUpdate ? ' — update' : ''}
          </Text>
          {isUpdate ? (
            <Text style={styles.note}>{item.note}</Text>
          ) : item.status === 'reviewing' ? (
            <Text style={styles.body}>
              We're actively monitoring {item.label.toLowerCase()} for policy changes.
            </Text>
          ) : (
            <Text style={styles.body}>
              We monitor {item.label.toLowerCase()} for policy changes — verified current.
            </Text>
          )}
          <Text style={styles.meta}>Automatically checked · last verified {date}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.lavender,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.lavenderAccent,
  },
  cardUpdate: {
    backgroundColor: COLORS.yellow,
    borderColor: COLORS.yellowAccent,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  shield: { fontSize: 18, marginTop: 1 },
  title: {
    fontSize: FONT_SIZES.xs,
    fontWeight: '800',
    color: COLORS.purple,
    letterSpacing: 0.5,
    marginBottom: 3,
  },
  titleUpdate: { color: COLORS.warningText },
  body: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 18 },
  note: { fontSize: FONT_SIZES.sm, color: COLORS.warningText, lineHeight: 18, fontWeight: '600' },
  meta: { fontSize: 11, color: COLORS.textLight, marginTop: 4 },
});
