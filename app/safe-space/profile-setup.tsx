/**
 * Safe Space — Community profile setup
 *
 * First-run screen when entering Community: pick a friendly username + a preset
 * avatar (emoji + color). Saved server-side (safespace_profile). Users can still
 * post anonymously anytime — this is just how they show up when they DON'T.
 */
import React, { useState } from 'react';
import {
  View, Text, ScrollView, TextInput, TouchableOpacity,
  StyleSheet, ActivityIndicator, Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SPACING, RADIUS, FONT_SIZES, SHADOWS } from '../../lib/theme';
import { lambdaFetch } from '../../services/useAuth';

const API_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';
const EMOJIS = ['🌸', '🦋', '🌻', '🌙', '⭐', '🐢', '🦉', '🌈', '🕊️', '🐝', '🌷', '🍀'];
const AVATAR_COLORS = ['#E9E3FF', '#FFE8DC', '#FCEAC5', '#D4EDDA', '#E0F0FF', '#FBEAF0'];

export default function ProfileSetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [username, setUsername] = useState('');
  const [emoji, setEmoji] = useState('🌸');
  const [color, setColor] = useState('#E9E3FF');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const name = username.trim();
    if (name.length < 2) { setError('Please pick a name — at least 2 characters.'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await lambdaFetch(`${API_BASE}/api/safespace/profile`, {
        method: 'POST',
        body: JSON.stringify({ username: name, avatarEmoji: emoji, avatarColor: color }),
      });
      if (res.ok) {
        router.replace('/safe-space/community' as any);
      } else {
        const d = await res.json().catch(() => ({}));
        setError(d.error || 'Could not save. Please try again.');
      }
    } catch (e: any) {
      if (e?.tokenExpired) Alert.alert('Session expired', 'Please sign in again to continue.');
      else setError('Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + SPACING.sm }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Your profile</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: SPACING.lg, paddingBottom: insets.bottom + SPACING.xxl }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hero}>
          <View style={[styles.previewAvatar, { backgroundColor: color }]}>
            <Text style={styles.previewEmoji}>{emoji}</Text>
          </View>
          <Text style={styles.title}>Set up your community profile</Text>
          <Text style={styles.sub}>Pick a name and a little avatar — this is how other parents will see you. You can still post anonymously anytime. 🫶</Text>
        </View>

        <Text style={styles.label}>Your name</Text>
        <TextInput
          style={styles.input}
          placeholder="Ellie's mom, SunflowerMama…"
          placeholderTextColor={COLORS.textLight}
          value={username}
          onChangeText={(t) => { setUsername(t); if (error) setError(''); }}
          maxLength={30}
        />

        <Text style={styles.label}>Pick an avatar</Text>
        <View style={styles.grid}>
          {EMOJIS.map((e) => (
            <TouchableOpacity key={e} style={[styles.emojiCell, emoji === e && styles.emojiCellActive]} onPress={() => setEmoji(e)} activeOpacity={0.8}>
              <Text style={styles.emojiCellText}>{e}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Pick a color</Text>
        <View style={styles.colorRow}>
          {AVATAR_COLORS.map((c) => (
            <TouchableOpacity key={c} style={[styles.colorDot, { backgroundColor: c }, color === c && styles.colorDotActive]} onPress={() => setColor(c)} activeOpacity={0.8} />
          ))}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <TouchableOpacity style={[styles.saveBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving} activeOpacity={0.85}>
          {saving ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.saveBtnText}>Join the community 🫶</Text>}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.white },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md, backgroundColor: COLORS.white,
  },
  headerTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.text },
  backBtn: { paddingVertical: 6, width: 60 },
  backText: { color: COLORS.purple, fontSize: FONT_SIZES.sm, fontWeight: '700' },
  hero: { alignItems: 'center', marginBottom: SPACING.xl },
  previewAvatar: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.md, ...SHADOWS.md },
  previewEmoji: { fontSize: 44 },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.text, textAlign: 'center', marginBottom: 6 },
  sub: { fontSize: 14, lineHeight: 20, color: COLORS.textMid, textAlign: 'center', maxWidth: 320 },
  label: { fontSize: 13, fontWeight: '800', color: COLORS.textMid, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: SPACING.sm, marginTop: SPACING.lg },
  input: {
    backgroundColor: COLORS.bg, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.lavenderAccent,
    paddingHorizontal: SPACING.md, paddingVertical: 14, fontSize: FONT_SIZES.md, color: COLORS.text,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  emojiCell: {
    width: 52, height: 52, borderRadius: 16, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'transparent',
  },
  emojiCellActive: { borderColor: COLORS.purple, backgroundColor: COLORS.lavender },
  emojiCellText: { fontSize: 26 },
  colorRow: { flexDirection: 'row', gap: 12 },
  colorDot: { width: 44, height: 44, borderRadius: 22, borderWidth: 3, borderColor: 'transparent' },
  colorDotActive: { borderColor: COLORS.purple },
  error: { color: '#C0392B', fontSize: FONT_SIZES.sm, fontWeight: '600', marginTop: SPACING.lg, textAlign: 'center' },
  saveBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.md, paddingVertical: SPACING.lg, alignItems: 'center', marginTop: SPACING.xl, ...SHADOWS.md },
  saveBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '800' },
});
