import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Linking, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * FREE FOREVER (2026-08-14)
 *
 * Autism Pathways is now a free, nonprofit-run app under Guiding Pathways
 * Foundation. There is no subscription, trial, or in-app purchase. This screen
 * used to be the paywall; it now simply thanks the family and invites support.
 * Kept at the same route so any lingering links still land somewhere warm.
 */
export default function PaywallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12 }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.emoji}>💜</Text>
        <Text style={styles.title}>It's all free</Text>

        <Text style={styles.body}>
          Every tool in Autism Pathways is completely free. No subscription, no trial, no catch.
        </Text>
        <Text style={styles.body}>
          We're becoming a nonprofit so families never have to choose between getting support and
          one more bill. The pathways, guides, provider directory, and every premium tool are yours.
        </Text>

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
  content: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 28 },
  emoji: { fontSize: 56, marginBottom: 12 },
  title: { fontSize: 30, fontWeight: '800', color: '#4A2C7A', marginBottom: 18, textAlign: 'center' },
  body: { fontSize: 17, lineHeight: 26, color: '#3A3A44', textAlign: 'center', marginBottom: 16 },
  supportBtn: {
    marginTop: 14,
    backgroundColor: '#6B3FA0',
    paddingVertical: 15,
    paddingHorizontal: 28,
    borderRadius: 16,
  },
  supportText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  backBtn: { marginTop: 18, paddingVertical: 10 },
  backText: { color: '#6B3FA0', fontSize: 15, fontWeight: '600' },
});
