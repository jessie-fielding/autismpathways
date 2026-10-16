/**
 * EmailUpdatesSheet
 *
 * The "want updates by email?" ask. Two screens, no dark patterns:
 *
 *   1. ASK      — what we send, how often, and an equal-weight "Not now".
 *   2. DETAILS  — the address (pre-filled but editable) and which topics.
 *
 * Saying no lands on a plain reassurance that Settings can turn it on later, so
 * "no" is a real answer rather than a thing to escape from.
 *
 * Why topics are chosen here rather than inferred later: a mailing-list segment
 * built from a checkbox is a stated preference. The same segment derived from
 * Mixpanel behaviour ("opened the Profound Autism pathway") is a health inference
 * about a child, sitting in a third-party system. Same targeting, very different
 * object. See lib/consent.ts.
 *
 * Usage:
 *   const [askEmail, setAskEmail] = useState(false);
 *   <EmailUpdatesSheet visible={askEmail} source="settings" onClose={() => setAskEmail(false)} />
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, FONT_SIZES, RADIUS, SPACING } from '../lib/theme';
import {
  CONSENT_COPY, setConsent, EMAIL_TOPICS, EmailTopic, getEmailTopics, setEmailTopics,
} from '../lib/consent';
import { trackEmailConsentAnswered, trackEmailTopicsChosen } from '../lib/analytics';

type Stage = 'ask' | 'details' | 'declined';

interface Props {
  visible: boolean;
  /** Where the ask came from — recorded so we can compare conversion by placement. */
  source: 'onboarding' | 'settings' | 'prompt';
  onClose: (granted: boolean) => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function EmailUpdatesSheet({ visible, source, onClose }: Props) {
  const copy = CONSENT_COPY.email_updates;
  const [stage, setStage] = useState<Stage>('ask');
  const [email, setEmail] = useState('');
  const [topics, setTopics] = useState<EmailTopic[]>([]);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  // Pre-fill from the account, but show it in an editable field — some families
  // want updates at a different address than the one they signed in with.
  useEffect(() => {
    if (!visible) return;
    setStage('ask');
    setTouched(false);
    AsyncStorage.getItem('authUserEmail').then((e) => setEmail(e ?? '')).catch(() => {});
    getEmailTopics().then(setTopics).catch(() => {});
  }, [visible]);

  const toggleTopic = useCallback((key: EmailTopic) => {
    setTopics((prev) => (prev.includes(key) ? prev.filter((t) => t !== key) : [...prev, key]));
  }, []);

  const decline = useCallback(async () => {
    await setConsent('email_updates', false);
    trackEmailConsentAnswered(false, source);
    setStage('declined');
  }, [source]);

  const confirm = useCallback(async () => {
    setTouched(true);
    if (!EMAIL_RE.test(email.trim())) return;
    setSaving(true);
    try {
      await setConsent('email_updates', true);
      await setEmailTopics(topics);
      trackEmailConsentAnswered(true, source);
      trackEmailTopicsChosen(topics.length);
    } catch {}
    // Send the address + topics to the backend so there is an actual, exportable
    // subscriber list (the consent above is device-only). Best-effort: a failure
    // here never blocks the opt-in.
    try {
      await fetch('https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws/api/email-consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), topics, source, appName: 'Autism Pathways' }),
      });
    } catch {}
    setSaving(false);
    onClose(true);
  }, [email, topics, source, onClose]);

  const emailValid = EMAIL_RE.test(email.trim());

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => onClose(false)}>
      <View style={styles.backdrop}>
        <View style={styles.card}>

          {stage === 'ask' && (
            <>
              <Text style={styles.title}>{copy.title}</Text>
              <Text style={styles.body}>{copy.body}</Text>
              <TouchableOpacity style={styles.allow} onPress={() => setStage('details')} accessibilityRole="button">
                <Text style={styles.allowText}>{copy.allowLabel}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.deny} onPress={decline} accessibilityRole="button">
                <Text style={styles.denyText}>{copy.denyLabel}</Text>
              </TouchableOpacity>
              <Text style={styles.footnote}>You can change this any time in Settings.</Text>
            </>
          )}

          {stage === 'details' && (
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll}>
              <Text style={styles.title}>Where should we send them?</Text>

              <Text style={styles.fieldLabel}>Email address</Text>
              <TextInput
                style={[styles.input, touched && !emailValid && styles.inputError]}
                value={email}
                onChangeText={setEmail}
                onBlur={() => setTouched(true)}
                placeholder="you@example.com"
                placeholderTextColor={COLORS.textLight}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                inputMode="email"
                accessibilityLabel="Email address for updates"
              />
              {touched && !emailValid && (
                <Text style={styles.error}>That address doesn&apos;t look right — please check it.</Text>
              )}

              <Text style={styles.fieldLabel}>What would you like to hear about?</Text>
              <Text style={styles.fieldHint}>
                Pick as many as you like. We only send what you choose, and you can change it in Settings.
              </Text>
              {EMAIL_TOPICS.map((t) => {
                const on = topics.includes(t.key);
                return (
                  <TouchableOpacity
                    key={t.key}
                    style={[styles.topic, on && styles.topicOn]}
                    onPress={() => toggleTopic(t.key)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.box, on && styles.boxOn]}>
                      {on && <Text style={styles.check}>✓</Text>}
                    </View>
                    <Text style={[styles.topicText, on && styles.topicTextOn]}>{t.label}</Text>
                  </TouchableOpacity>
                );
              })}

              <TouchableOpacity
                style={[styles.allow, saving && styles.allowDisabled]}
                onPress={confirm}
                disabled={saving}
                accessibilityRole="button"
              >
                <Text style={styles.allowText}>{saving ? 'Saving…' : 'Sign me up'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.deny} onPress={decline} accessibilityRole="button">
                <Text style={styles.denyText}>Actually, not now</Text>
              </TouchableOpacity>
              <Text style={styles.footnote}>
                We never include anything about your child. Leave any time from the link in every email.
              </Text>
            </ScrollView>
          )}

          {stage === 'declined' && (
            <>
              <Text style={styles.title}>No worries 💜</Text>
              <Text style={styles.body}>
                If you ever want email updates, you can turn them on any time in Settings.
              </Text>
              <TouchableOpacity style={styles.allow} onPress={() => onClose(false)} accessibilityRole="button">
                <Text style={styles.allowText}>Got it</Text>
              </TouchableOpacity>
            </>
          )}

        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20,16,32,0.45)',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    maxHeight: '85%',
  },
  scroll: { flexGrow: 0 },
  title: {
    fontSize: FONT_SIZES.lg,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: SPACING.sm,
  },
  body: {
    fontSize: FONT_SIZES.md,
    color: COLORS.textMid,
    lineHeight: 22,
    marginBottom: SPACING.lg,
  },
  fieldLabel: {
    fontSize: FONT_SIZES.sm,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: SPACING.md,
    marginBottom: SPACING.xs,
  },
  fieldHint: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textLight,
    lineHeight: 18,
    marginBottom: SPACING.sm,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: FONT_SIZES.md,
    color: COLORS.text,
    backgroundColor: COLORS.bg,
  },
  inputError: { borderColor: '#C0392B' },
  error: {
    fontSize: FONT_SIZES.xs,
    color: '#C0392B',
    marginTop: SPACING.xs,
  },
  topic: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACING.xs,
  },
  topicOn: { borderColor: COLORS.purple, backgroundColor: '#F6F3FF' },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    marginRight: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { borderColor: COLORS.purple, backgroundColor: COLORS.purple },
  check: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  topicText: { fontSize: FONT_SIZES.md, color: COLORS.textMid, flex: 1 },
  topicTextOn: { color: COLORS.text, fontWeight: '600' },
  allow: {
    backgroundColor: COLORS.purple,
    borderRadius: RADIUS.md,
    paddingVertical: SPACING.md,
    alignItems: 'center',
    marginTop: SPACING.md,
  },
  allowDisabled: { opacity: 0.6 },
  allowText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '700' },
  deny: {
    paddingVertical: SPACING.md,
    alignItems: 'center',
    marginTop: SPACING.xs,
  },
  denyText: { color: COLORS.textMid, fontSize: FONT_SIZES.md, fontWeight: '600' },
  footnote: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textLight,
    textAlign: 'center',
    marginTop: SPACING.sm,
    lineHeight: 18,
  },
});
