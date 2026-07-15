/**
 * NotificationPrimer
 *
 * A friendly, one-time modal that explains WHY notifications help before we fire
 * the real OS permission prompt (iOS only lets us show that prompt once, so the
 * priming step is what lifts opt-in). Presentational only — the parent wires the
 * actual permission request via lib/notificationPrimer's enableNotifications().
 */

import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';

type Props = {
  visible: boolean;
  variant?: 'default' | 'premium';
  onEnable: () => void;
  onDismiss: () => void;
};

const BENEFITS = [
  { icon: '📓', text: 'A gentle nudge to jot down what you noticed each day' },
  { icon: '💬', text: 'Know right away when someone replies to you in the Safe Space' },
  { icon: '📅', text: 'Reminders before appointments and appeal deadlines' },
];

export default function NotificationPrimer({ visible, variant = 'default', onEnable, onDismiss }: Props) {
  const isPremium = variant === 'premium';
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.emoji}>{isPremium ? '💜' : '🔔'}</Text>
          <Text style={styles.title}>
            {isPremium ? 'One more thing' : 'Stay in the loop'}
          </Text>
          <Text style={styles.subtitle}>
            {isPremium
              ? "You're all set with Premium. Want Autism Pathways to let you know when it matters?"
              : 'Let Autism Pathways reach you when something needs you.'}
          </Text>

          <View style={styles.benefits}>
            {BENEFITS.map((b) => (
              <View key={b.text} style={styles.benefitRow}>
                <Text style={styles.benefitIcon}>{b.icon}</Text>
                <Text style={styles.benefitText}>{b.text}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity style={styles.primaryBtn} onPress={onEnable} activeOpacity={0.85}>
            <Text style={styles.primaryText}>Turn them on</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryBtn} onPress={onDismiss} activeOpacity={0.7}>
            <Text style={styles.secondaryText}>Maybe later</Text>
          </TouchableOpacity>

          <Text style={styles.footnote}>You can change this anytime in Settings.</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(40, 30, 60, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingVertical: 28,
    paddingHorizontal: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  emoji: { fontSize: 44, marginBottom: 8 },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#3A2E55',
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 21,
    color: '#6B6480',
    textAlign: 'center',
    marginBottom: 20,
  },
  benefits: { alignSelf: 'stretch', marginBottom: 22, gap: 12 },
  benefitRow: { flexDirection: 'row', alignItems: 'flex-start' },
  benefitIcon: { fontSize: 18, marginRight: 10, marginTop: 1 },
  benefitText: { flex: 1, fontSize: 14.5, lineHeight: 20, color: '#43405A' },
  primaryBtn: {
    alignSelf: 'stretch',
    backgroundColor: '#7C5CBF',
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: 10,
  },
  primaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  secondaryBtn: { alignSelf: 'stretch', paddingVertical: 11, alignItems: 'center' },
  secondaryText: { color: '#8A8399', fontSize: 15, fontWeight: '600' },
  footnote: { fontSize: 12, color: '#A7A1B5', textAlign: 'center', marginTop: 6 },
});
