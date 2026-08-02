/**
 * ConsentProvider
 *
 * App-root provider that exposes `requestConsent(purpose)` returning a Promise.
 * At a data-sharing moment a screen calls:
 *
 *   const ok = await requestConsent('ocr');
 *   if (!ok) return;   // family said "Not now" — do nothing, no penalty
 *
 * If consent was already granted, it resolves true immediately (asked once).
 * Otherwise it shows a plain-language sheet with an equal-weight "Not now".
 */
import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { COLORS, FONT_SIZES, RADIUS, SPACING } from '../lib/theme';
import { ConsentPurpose, CONSENT_COPY, getConsent, setConsent } from '../lib/consent';

interface ConsentContextValue {
  requestConsent: (purpose: ConsentPurpose) => Promise<boolean>;
}

const ConsentContext = createContext<ConsentContextValue>({
  requestConsent: async () => true,
});

export function ConsentProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [purpose, setPurpose] = useState<ConsentPurpose | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const requestConsent = useCallback(async (p: ConsentPurpose) => {
    const existing = await getConsent(p);
    if (existing === true) return true; // already agreed — don't nag
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setPurpose(p);
      setVisible(true);
    });
  }, []);

  const finish = useCallback(
    async (granted: boolean) => {
      const p = purpose;
      setVisible(false);
      setPurpose(null);
      if (p) await setConsent(p, granted);
      const r = resolver.current;
      resolver.current = null;
      r?.(granted);
    },
    [purpose]
  );

  const copy = purpose ? CONSENT_COPY[purpose] : null;

  return (
    <ConsentContext.Provider value={{ requestConsent }}>
      {children}
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={() => finish(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.card}>
            {copy && (
              <>
                <Text style={styles.title}>{copy.title}</Text>
                <Text style={styles.body}>{copy.body}</Text>
                <TouchableOpacity
                  style={styles.allow}
                  onPress={() => finish(true)}
                  accessibilityRole="button"
                >
                  <Text style={styles.allowText}>{copy.allowLabel}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.deny}
                  onPress={() => finish(false)}
                  accessibilityRole="button"
                >
                  <Text style={styles.denyText}>{copy.denyLabel}</Text>
                </TouchableOpacity>
                <Text style={styles.footnote}>
                  You can change this any time in Settings.
                </Text>
              </>
            )}
          </View>
        </View>
      </Modal>
    </ConsentContext.Provider>
  );
}

export function useConsent() {
  return useContext(ConsentContext);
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
  },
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
  allow: {
    backgroundColor: COLORS.purple,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  allowText: { color: COLORS.white, fontWeight: '700', fontSize: FONT_SIZES.md },
  deny: {
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: SPACING.xs,
  },
  denyText: { color: COLORS.textMid, fontWeight: '600', fontSize: FONT_SIZES.md },
  footnote: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textLight,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
});
