import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Linking, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * FREE FOREVER (2026-08-14)
 *
 * Formerly the "premium features" marketing screen. Autism Pathways is now free
 * for everyone under Guiding Pathways Foundation, so this simply lists what's
 * included (all of it) and invites support. No purchase, no subscription.
 */
const INCLUDED = [
  'Every Medicaid & waiver pathway',
  'Talking points & script generator',
  'Document vault',
  'Transition planning tools',
  'Provider directory & connections',
  'Safe Space community',
];

export default function PremiumFeaturesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12 }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.emoji}>💜</Text>
        <Text style={styles.title}>Everything's included, free</Text>
        <Text style={styles.subtitle}>
          No subscription, no trial. As a nonprofit-run app, every tool is yours.
        </Text>

        <View style={styles.list}>
          {INCLUDED.map((item) => (
            <View key={item} style={styles.row}>
              <Text style={styles.check}>✓</Text>
              <Text style={styles.rowText}>{item}</Text>
            </View>
          ))}
        </View>

        {/* Donations link out to an external page, which Apple disallows (Guideline 3.1.1)
            until we're a registered nonprofit. Hidden on iOS; kept on Android. */}
        {Platform.OS !== 'ios' && (
          <TouchableOpacity
            style={styles.supportBtn}
            activeOpacity={0.85}
            onPress={() => Linking.openURL('https://givebutter.com/untitled-campaign-lirzg0')}
          >
            <Text style={styles.supportText}>❤️  Donate to keep it free</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.backBtn} activeOpacity={0.7} onPress={() => router.back()}>
          <Text style={styles.backText}>Back to the app</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FBF9FF' },
  content: { flexGrow: 1, justifyContent: 'center', padding: 28 },
  emoji: { fontSize: 56, marginBottom: 12, textAlign: 'center' },
  title: { fontSize: 28, fontWeight: '800', color: '#4A2C7A', marginBottom: 10, textAlign: 'center' },
  subtitle: { fontSize: 16, lineHeight: 24, color: '#3A3A44', textAlign: 'center', marginBottom: 24 },
  list: { alignSelf: 'stretch', marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  check: { fontSize: 18, fontWeight: '800', color: '#6B3FA0', width: 28 },
  rowText: { fontSize: 16, color: '#3A3A44', flex: 1 },
  supportBtn: {
    marginTop: 20,
    backgroundColor: '#6B3FA0',
    paddingVertical: 15,
    paddingHorizontal: 28,
    borderRadius: 16,
    alignItems: 'center',
  },
  supportText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  backBtn: { marginTop: 16, paddingVertical: 10, alignItems: 'center' },
  backText: { color: '#6B3FA0', fontSize: 15, fontWeight: '600' },
});
