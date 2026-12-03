/**
 * ScreenHeader — the shared top bar for tool screens.
 *
 * Left: a clear way back to the dashboard. Centre: the screen title.
 * Right: an optional action. Used so every tool screen opens the same way.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, FONT_SIZES } from '../lib/theme';

type Props = {
  title: string;
  /** Label next to the back chevron. Defaults to "Dashboard". */
  backLabel?: string;
  /** Defaults to opening the dashboard. Pass a handler to go somewhere else (for example, one step back). */
  onBack?: () => void;
  /** Optional control on the right, such as an "Add" button. */
  right?: React.ReactNode;
  /** Draw a hairline under the bar. Turn off when tabs sit directly beneath it. */
  border?: boolean;
};

export default function ScreenHeader({ title, backLabel = 'Dashboard', onBack, right, border = true }: Props) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[styles.bar, { paddingTop: insets.top + SPACING.xs }, border && styles.barBorder]}>
      <TouchableOpacity
        style={styles.back}
        onPress={onBack || (() => router.push('/(tabs)/dashboard'))}
        accessibilityRole="button" accessibilityLabel={`Back to ${backLabel}`}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="chevron-back" size={20} color={COLORS.purpleDark} />
        <Text style={styles.backText} numberOfLines={1}>{backLabel}</Text>
      </TouchableOpacity>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

/** A text button sized for the right side of the header. */
export function HeaderAction({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.action} onPress={onPress} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
      <Text style={styles.actionText} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.md, paddingBottom: SPACING.xs, backgroundColor: COLORS.white,
  },
  barBorder: { borderBottomWidth: 1, borderBottomColor: COLORS.border },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, width: 108 },
  backText: { flexShrink: 1, fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.purpleDark, marginLeft: 2 },
  title: { flex: 1, textAlign: 'center', fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  right: { width: 108, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  action: { minHeight: 44, justifyContent: 'center' },
  actionText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.purpleDark },
});
