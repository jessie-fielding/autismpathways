/**
 * Safe Space — Private Journal
 *
 * Fully free. No premium gate.
 *
 * Three views:
 *  - list:   all journal entries, newest first
 *  - editor: write / edit an entry (title, body, mood, prompts)
 *  - read:   read a saved entry with edit/delete actions
 */
import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  TextInput, Alert, Platform, Animated, KeyboardAvoidingView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SPACING, RADIUS, FONT_SIZES, SHADOWS } from '../../lib/theme';
import { useChildChanged } from '../../hooks/useChildChanged';
import { lambdaFetch } from '../../services/useAuth';
import { trackSafeSpaceOpened, trackSafeSpacePostCreated, logScreenView, useScreenTime } from '../../lib/analytics';
import { useConsent } from '../../components/ConsentProvider';

// ── Constants ─────────────────────────────────────────────────────────────────
const STORE_KEY = 'ap_journal_entries';
const API_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';
const TOKEN_KEY = 'authToken';

// ── Mood metadata ─────────────────────────────────────────────────────────────
const MOODS = [
  { key: 'hard',     emoji: '😔', label: 'Hard day',    bg: '#ffe0e0', color: '#c0392b' },
  { key: 'good',     emoji: '😊', label: 'Good moment', bg: '#d4edda', color: '#2e7d32' },
  { key: 'grateful', emoji: '💛', label: 'Grateful',    bg: '#fff9c4', color: '#a07800' },
  { key: 'angry',    emoji: '😤', label: 'Angry',       bg: '#fff0e0', color: '#c45a00' },
  { key: 'scared',   emoji: '😰', label: 'Scared',      bg: '#e0f0ff', color: '#1864ab' },
  { key: 'proud',    emoji: '🌟', label: 'Proud',       cls: '#f5e8fd', color: '#862e9c' },
];

// ── Writing prompts ───────────────────────────────────────────────────────────
const PROMPTS = [
  "What's weighing on me today...",
  "Something I'm proud of...",
  "What I wish someone understood...",
  "A win, no matter how small...",
  "What I need right now...",
  "Something that surprised me...",
  "What I want to remember...",
  "A moment that was hard but...",
];

// ── Community weekly prompts (rotating) — shown on the Safe Space home ─────────
const COMMUNITY_PROMPTS = [
  'What is one thing you wish other parents knew about being a special needs parent?',
  "What's one thing you'd love the community's advice on — toileting, school, therapy?",
  'What is something we should celebrate that your child did this week?',
  'Tell us about you and your family.',
  'What has been the most difficult challenge this week?',
  "Looking back, what's one thing you'd tell yourself after your child's diagnosis?",
  'What is one phrase or piece of advice from this journey that could help other parents?',
];
function currentWeeklyPromptIndex(): number {
  const week = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000));
  return week % COMMUNITY_PROMPTS.length;
}
function currentWeeklyPrompt(): string {
  return COMMUNITY_PROMPTS[currentWeeklyPromptIndex()];
}

// ── Types ─────────────────────────────────────────────────────────────────────
interface JournalEntry {
  id: string;
  title: string;
  body: string;
  mood: string | null;
  createdAt: string;
  updatedAt: string;
}

type ScreenView = 'home' | 'list' | 'editor' | 'read';

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) +
      ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  } catch { return ''; }
}

function fmtDateFull(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) +
      ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  } catch { return ''; }
}

function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;
}

function getMood(key: string | null) {
  return MOODS.find(m => m.key === key) ?? null;
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function SafeSpaceScreen() {
  useScreenTime('safe_space');
  useEffect(() => { logScreenView('safe_space'); trackSafeSpaceOpened(); }, []);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { requestConsent } = useConsent();

  const [view, setView]             = useState<ScreenView>('home');
  const [preview, setPreview]       = useState<any[]>([]);
  const [entries, setEntries]       = useState<JournalEntry[]>([]);
  const [currentId, setCurrentId]   = useState<string | null>(null);
  const [title, setTitle]           = useState('');
  const [body, setBody]             = useState('');
  const [mood, setMood]             = useState<string | null>(null);
  const [toast, setToast]           = useState('');
  const [shareEntry, setShareEntry]  = useState<JournalEntry | null>(null);
  const [shareAnon, setShareAnon]    = useState(false);
  const [sharing, setSharing]        = useState(false);
  const [sharePublic, setSharePublic] = useState<'none' | 'named' | 'anon'>('none');
  const toastTimer = useRef<any>(null);

  useFocusEffect(useCallback(() => {
    loadEntries();
  }, []));

  useChildChanged(() => { loadEntries(); });

  // Fetch a small community preview for the Safe Space home
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/forum/posts`);
        const data = await res.json();
        const posts = Array.isArray(data?.posts) ? data.posts : Array.isArray(data) ? data : [];
        setPreview(posts.slice(0, 2));
      } catch {}
    })();
  }, []);

  // ── Storage ────────────────────────────────────────────────────────────────
  const loadEntries = async () => {
    try {
      const raw = await AsyncStorage.getItem(STORE_KEY);
      if (raw) setEntries(JSON.parse(raw));
    } catch {}
  };

  const persistEntries = async (updated: JournalEntry[]) => {
    try {
      await AsyncStorage.setItem(STORE_KEY, JSON.stringify(updated));
      setEntries(updated);
    } catch {
      showToast('Could not save — please try again.');
    }
  };

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2400);
  };

  // ── Navigation ─────────────────────────────────────────────────────────────
  const goList = () => {
    setView('list');
    loadEntries();
  };

  const openNewEntry = () => {
    setCurrentId(null);
    setTitle('');
    setBody('');
    setMood(null);
    setSharePublic('none');
    setView('editor');
  };

  const openEditEntry = (entry: JournalEntry) => {
    setCurrentId(entry.id);
    setTitle(entry.title);
    setBody(entry.body);
    setMood(entry.mood);
    setSharePublic('none');
    setView('editor');
  };

  const openReadEntry = (entry: JournalEntry) => {
    setCurrentId(entry.id);
    setView('read');
  };

  const confirmDiscard = () => {
    if (title.trim() || body.trim()) {
      Alert.alert(
        'Discard Entry?',
        'Your writing will be lost.',
        [
          { text: 'Keep Writing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: goList },
        ]
      );
    } else {
      goList();
    }
  };

  // ── Save ───────────────────────────────────────────────────────────────────
  const saveEntry = async () => {
    if (!title.trim() && !body.trim()) {
      showToast('Write something first.');
      return;
    }
    const now = new Date().toISOString();
    let updated: JournalEntry[];

    if (currentId) {
      updated = entries.map(e =>
        e.id === currentId
          ? { ...e, title: title.trim() || 'Untitled', body, mood, updatedAt: now }
          : e
      );
    } else {
      const newEntry: JournalEntry = {
        id:        `j_${Date.now()}`,
        title:     title.trim() || 'Untitled',
        body,
        mood,
        createdAt: now,
        updatedAt: now,
      };
      updated = [newEntry, ...entries]; // newest first
    }

    await persistEntries(updated);
    // If user chose to share, post to community right away
    const savedEntry = currentId
      ? updated.find(e => e.id === currentId)
      : updated[0];
    if (sharePublic !== 'none' && savedEntry) {
      await shareToForum(savedEntry, sharePublic === 'anon');
    } else {
      showToast('Entry saved 🔒');
    }
    setSharePublic('none');
    goList();
  };

  // ── Delete ─────────────────────────────────────────────────────────────────
  const deleteEntry = (id: string) => {
    Alert.alert(
      'Delete Entry?',
      'This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const updated = entries.filter(e => e.id !== id);
            await persistEntries(updated);
            showToast('Entry deleted.');
            goList();
          },
        },
      ]
    );
  };

  // ── Share to community ─────────────────────────────────────────────────────
  const shareToForum = async (entry: JournalEntry, anonymous: boolean) => {
    if (!(await requestConsent('safe_space'))) return;
    setSharing(true);
    try {
      const res = await lambdaFetch(`${API_BASE}/api/forum/posts`, {
        method: 'POST',
        body: JSON.stringify({ title: entry.title || 'Untitled', body: entry.body, anonymous }),
      });
      if (res.ok) {
        trackSafeSpacePostCreated(anonymous, 'journal');
        showToast(anonymous ? 'Shared anonymously 🌸' : 'Shared with the community 🌸');
        setShareEntry(null);
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Could not share. Please try again.');
      }
    } catch (e: any) {
      if (e?.tokenExpired) {
        Alert.alert(
          'Session expired',
          'Your session has expired. Please sign in again to continue.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sign In', onPress: () => router.replace('/') },
          ]
        );
      } else {
        showToast('Network error. Please try again.');
      }
    }
    setSharing(false);
  };

  // ── Use prompt ─────────────────────────────────────────────────────────────
  const usePrompt = (prompt: string) => {
    const prefix = body.trim() ? body + '\n\n' : '';
    setBody(prefix + prompt + '\n\n');
  };

  // ── Render: List ───────────────────────────────────────────────────────────
  const renderList = () => (
    <View style={{ flex: 1 }}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + SPACING.sm }]}>
        <TouchableOpacity onPress={() => setView('home')} style={styles.backBtn} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>My Journal</Text>
        <View style={{ width: 60 }} />
      </View>
      <View style={styles.rainbow} />

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Banner */}
        <View style={styles.banner}>
          <View style={styles.bannerIcon}>
            <Text style={styles.bannerIconText}>📓</Text>
          </View>
          <Text style={styles.bannerEyebrow}>Private Journal</Text>
          <Text style={styles.bannerTitle}>Your <Text style={styles.bannerTitlePurple}>Safe Space</Text></Text>
          <Text style={styles.bannerSub}>
            This is just for you. Write anything — the hard days, the wins, the things you can't say out loud.
          </Text>
          <View style={styles.privacyBadge}>
            <Text style={styles.privacyBadgeText}>🔒 Private & encrypted</Text>
          </View>
        </View>

        {/* Section heading */}
        <View style={styles.sectionHeading}>
          <Text style={styles.sectionHeadingText}>My Journal ({entries.length} total)</Text>
        </View>

        {/* New entry button */}
        <TouchableOpacity style={styles.newEntryBtn} onPress={openNewEntry} activeOpacity={0.8}>
          <Text style={styles.newEntryBtnText}>✏️ New Entry</Text>
        </TouchableOpacity>

        {/* Entries */}
        {entries.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>📓</Text>
            <Text style={styles.emptyTitle}>Your journal is empty</Text>
            <Text style={styles.emptySub}>
              This is a private space just for you. Write anything — the hard days, the wins, the things you can't say out loud.
            </Text>
          </View>
        ) : (
          <View style={styles.entriesList}>
            {entries.map(entry => {
              const m = getMood(entry.mood);
              const preview = entry.body.replace(/\n/g, ' ').trim();
              return (
                <TouchableOpacity
                  key={entry.id}
                  style={styles.entryCard}
                  onPress={() => openReadEntry(entry)}
                  activeOpacity={0.85}
                >
                  <View style={styles.ecTop}>
                    <Text style={styles.ecTitle} numberOfLines={2}>{entry.title || 'Untitled'}</Text>
                    <Text style={styles.ecLock}>🔒</Text>
                  </View>
                  <Text style={styles.ecDate}>{fmtDate(entry.createdAt)}</Text>
                  <Text style={styles.ecPreview} numberOfLines={2}>{preview}</Text>
                  <View style={styles.ecFooter}>
                    {m ? (
                      <View style={[styles.moodTag, { backgroundColor: m.bg }]}>
                        <Text style={[styles.moodTagText, { color: m.color }]}>{m.emoji} {m.label}</Text>
                      </View>
                    ) : <View />}
                    <Text style={styles.ecRead}>Read →</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Toast */}
      {toast ? (
        <View style={styles.toast}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}
    </View>
  );

  // ── Render: Editor ─────────────────────────────────────────────────────────
  const renderEditor = () => (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1 }}
    >
      <View style={{ flex: 1 }}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + SPACING.sm }]}>
          <TouchableOpacity onPress={confirmDiscard} style={styles.backBtn} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
            <Text style={styles.backText}>← Discard</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{currentId ? 'Edit Entry' : 'New Entry'}</Text>
          <TouchableOpacity onPress={saveEntry} style={styles.saveBtn}>
            <Text style={styles.saveBtnText}>Save</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.rainbow} />

        <ScrollView style={styles.editorScroll} showsVerticalScrollIndicator={false}>
          <Text style={styles.editorDate}>
            {currentId ? 'Last updated' : 'Created'}: <Text style={styles.editorDatePurple}>{fmtDateFull(new Date().toISOString())}</Text>
          </Text>
          <TextInput
            style={styles.editorTitle}
            placeholder="Title (optional)"
            placeholderTextColor={COLORS.textLight}
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={styles.editorBody}
            placeholder="What's on your mind?"
            placeholderTextColor={COLORS.textLight}
            multiline
            textAlignVertical="top"
            value={body}
            onChangeText={setBody}
          />
          <Text style={styles.wordCount}>{wordCount(body)} words</Text>

          {/* Mood section */}
          <View style={styles.moodSection}>
            <Text style={styles.moodLabel}>How are you feeling?</Text>
            <View style={styles.moodRow}>
              {MOODS.map(m => (
                <TouchableOpacity
                  key={m.key}
                  style={[styles.moodChip, mood === m.key && { borderColor: m.color, backgroundColor: m.bg }]}
                  onPress={() => setMood(mood === m.key ? null : m.key)}
                >
                  <Text style={styles.moodChipEmoji}>{m.emoji}</Text>
                  <Text style={[styles.moodChipLabel, mood === m.key && { color: m.color, fontWeight: '600' }]}>{m.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Share to community */}
          <View style={styles.editorShareSection}>
            <Text style={styles.editorShareLabel}>Share with community?</Text>
            <Text style={styles.editorShareSub}>Optional — your entry will be posted to the Safe Space forum when you save.</Text>
            <View style={styles.editorShareRow}>
              <TouchableOpacity
                style={[styles.editorShareBtn, sharePublic === 'none' && styles.editorShareBtnActive]}
                onPress={() => setSharePublic('none')}
                activeOpacity={0.8}
              >
                <Text style={[styles.editorShareBtnText, sharePublic === 'none' && styles.editorShareBtnTextActive]}>🔒 Private</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editorShareBtn, sharePublic === 'named' && styles.editorShareBtnActive]}
                onPress={() => setSharePublic('named')}
                activeOpacity={0.8}
              >
                <Text style={[styles.editorShareBtnText, sharePublic === 'named' && styles.editorShareBtnTextActive]}>👤 As me</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editorShareBtn, sharePublic === 'anon' && styles.editorShareBtnActive]}
                onPress={() => setSharePublic('anon')}
                activeOpacity={0.8}
              >
                <Text style={[styles.editorShareBtnText, sharePublic === 'anon' && styles.editorShareBtnTextActive]}>🙈 Anonymous</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Prompt section */}
          <View style={styles.promptSection}>
            <Text style={styles.promptLabel}>Need a prompt?</Text>
            <View style={styles.promptChips}>
              {PROMPTS.map(p => (
                <TouchableOpacity
                  key={p}
                  style={styles.promptChip}
                  onPress={() => usePrompt(p)}
                >
                  <Text style={styles.promptChipText}>{p}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={{ height: insets.bottom + SPACING.xl }} />
        </ScrollView>

        {/* Toast */}
        {toast ? (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );

  // ── Render: Read ───────────────────────────────────────────────────────────
  const renderRead = () => {
    const entry = entries.find(e => e.id === currentId);
    if (!entry) return null; // Should not happen
    const m = getMood(entry.mood);

    return (
      <View style={{ flex: 1 }}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + SPACING.sm }]}>
          <TouchableOpacity onPress={goList} style={styles.backBtn} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
            <Text style={styles.backText}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Read Entry</Text>
          <View style={{ width: 60 }} />
        </View>
        <View style={styles.rainbow} />

        <ScrollView style={styles.readScroll} showsVerticalScrollIndicator={false}>
          <View style={styles.readingHeader}>
            <Text style={styles.readingDate}>{fmtDateFull(entry.createdAt)}</Text>
            <Text style={styles.readingTitle}>{entry.title}</Text>
          </View>

          {m ? (
            <View style={[styles.moodSection, { backgroundColor: m.bg, borderColor: m.color }]}>
              <Text style={[styles.moodLabel, { color: m.color }]}>Mood</Text>
              <View style={styles.moodRow}>
                <View style={[styles.moodChip, { borderColor: m.color, backgroundColor: m.bg }]}>
                  <Text style={styles.moodChipEmoji}>{m.emoji}</Text>
                  <Text style={[styles.moodChipLabel, { color: m.color, fontWeight: '600' }]}>{m.label}</Text>
                </View>
              </View>
            </View>
          ) : null}

          <View style={styles.readingDivider} />

          <Text style={styles.readingBody}>{entry.body}</Text>

          {/* Share to community */}
          <View style={styles.shareSection}>
            <Text style={styles.shareSectionTitle}>Share with Community</Text>
            <Text style={styles.shareSectionSub}>
              Post this entry to the moderated AP parent community — share a win or ask for support. You choose named or anonymous.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <TouchableOpacity
                style={[styles.viewCommunityBtn, { flex: 1, opacity: sharing ? 0.6 : 1 }]}
                disabled={sharing}
                onPress={() => shareToForum(entry, false)}
              >
                <Text style={styles.viewCommunityBtnText}>👤 Share as me</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.viewCommunityBtn, { flex: 1, opacity: sharing ? 0.6 : 1 }]}
                disabled={sharing}
                onPress={() => shareToForum(entry, true)}
              >
                <Text style={styles.viewCommunityBtnText}>🙈 Anonymously</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={[styles.viewCommunityBtn, { marginTop: 8 }]}
              onPress={openCommunity}
            >
              <Text style={styles.viewCommunityBtnText}>🌸 View Community Feed →</Text>
            </TouchableOpacity>
          </View>

          {/* Entry actions */}
          <View style={styles.entryActions}>
            <TouchableOpacity style={styles.entryActionBtn} onPress={() => openEditEntry(entry)}>
              <Text style={styles.entryActionBtnText}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.entryActionBtn, styles.entryActionBtnDanger]} onPress={() => deleteEntry(entry.id)}>
              <Text style={[styles.entryActionBtnText, { color: COLORS.errorText }]}>Delete</Text>
            </TouchableOpacity>
          </View>

          <View style={{ height: insets.bottom + SPACING.xl }} />
        </ScrollView>

        {/* Toast */}
        {toast ? (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  // Gate community entry on having a community profile (first-run setup)
  const openCommunity = async () => {
    try {
      const res = await lambdaFetch(`${API_BASE}/api/safespace/profile`, { method: 'GET' });
      if (res.ok) {
        const d = await res.json();
        if (!d?.profile) { router.push('/safe-space/profile-setup' as any); return; }
      }
    } catch {}
    router.push('/safe-space/community' as any);
  };

  // Open this week's prompt as a collapsible thread (same profile gate).
  const openPrompt = async () => {
    const promptId = `weekly_${currentWeeklyPromptIndex()}`;
    const prompt = currentWeeklyPrompt();
    try {
      const res = await lambdaFetch(`${API_BASE}/api/safespace/profile`, { method: 'GET' });
      if (res.ok) {
        const d = await res.json();
        if (!d?.profile) { router.push('/safe-space/profile-setup' as any); return; }
      }
    } catch {}
    router.push({ pathname: '/safe-space/prompt-thread', params: { promptId, prompt } } as any);
  };

  // ── Render: Home (two-door landing) ────────────────────────────────────────
  const renderHome = () => (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: insets.bottom + SPACING.xxl }}
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.homeHero, { paddingTop: insets.top + SPACING.lg }]}>
        <Text style={styles.homeGreet}>Hi 🌸</Text>
        <Text style={styles.homeTitle}>Welcome to your safe space</Text>
        <Text style={styles.homeSub}>Take a breath. Reflect on your own, or lean on parents who get it.</Text>
      </View>

      <View style={styles.doors}>
        <TouchableOpacity style={[styles.door, styles.doorJournal]} activeOpacity={0.85} onPress={() => setView('list')}>
          <View style={styles.doorBubble}><Text style={styles.doorEmoji}>📔</Text></View>
          <Text style={[styles.doorTitle, { color: COLORS.purpleDark }]}>My journal</Text>
          <Text style={styles.doorSub}>A private space, just for you.</Text>
          <View style={styles.doorTag}><Text style={[styles.doorTagText, { color: COLORS.purple }]}>🔒 Only you</Text></View>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.door, styles.doorComm]} activeOpacity={0.85} onPress={openCommunity}>
          <View style={styles.doorBubble}><Text style={styles.doorEmoji}>🫶</Text></View>
          <Text style={[styles.doorTitle, { color: '#B85A32' }]}>Community</Text>
          <Text style={styles.doorSub}>Parents who truly get it.</Text>
          <View style={styles.doorTag}><Text style={[styles.doorTagText, { color: '#B85A32' }]}>💬 Talk & read</Text></View>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.promptCard} activeOpacity={0.9} onPress={openPrompt}>
        <Text style={styles.promptEye}>🫶 This week's prompt</Text>
        <Text style={styles.promptQ}>{currentWeeklyPrompt()}</Text>
        <View style={styles.promptBtn}><Text style={styles.promptBtnText}>Read & respond →</Text></View>
      </TouchableOpacity>

      <View style={styles.feedHead}>
        <Text style={styles.feedHeadText}>From the community</Text>
        <TouchableOpacity onPress={openCommunity}>
          <Text style={styles.feedSeeAll}>See all →</Text>
        </TouchableOpacity>
      </View>

      {preview.length === 0 ? (
        <TouchableOpacity style={styles.previewEmpty} activeOpacity={0.9} onPress={openCommunity}>
          <Text style={styles.previewEmptyText}>Be one of the first to share something 🌸</Text>
        </TouchableOpacity>
      ) : preview.map((p, i) => (
        <TouchableOpacity key={p.id || i} style={styles.previewPost} activeOpacity={0.9} onPress={openCommunity}>
          <View style={styles.previewRow}>
            <View style={styles.previewAv}><Text style={styles.previewAvText}>{String(p.authorDisplay || 'A').slice(0, 1).toUpperCase()}</Text></View>
            <Text style={styles.previewWho}>{p.authorDisplay || 'Anonymous'}</Text>
          </View>
          <Text style={styles.previewBody} numberOfLines={2}>{p.body || p.title || ''}</Text>
          <Text style={styles.previewReact}>💛 {p.heartCount || 0}   💬 {p.commentCount || 0}</Text>
        </TouchableOpacity>
      ))}

      <Text style={styles.homeFoot}>You're not doing this alone. 💜</Text>
    </ScrollView>
  );

  // ── Render: Main ───────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      {view === 'home' && renderHome()}
      {view === 'list' && renderList()}
      {view === 'editor' && renderEditor()}
      {view === 'read' && renderRead()}
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  // ── Home: two-door landing ──
  homeHero: {
    backgroundColor: COLORS.purple,
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.xl,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
  },
  homeGreet: { fontSize: 14, fontWeight: '700', color: 'rgba(255,255,255,0.9)', marginBottom: 4 },
  homeTitle: { fontSize: 24, fontWeight: '800', color: COLORS.white, marginBottom: 6, letterSpacing: -0.3 },
  homeSub: { fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.85)', maxWidth: 300 },
  doors: { flexDirection: 'row', gap: 12, paddingHorizontal: SPACING.lg, marginTop: SPACING.lg },
  door: { flex: 1, borderRadius: 22, padding: SPACING.lg, ...SHADOWS.md },
  doorJournal: { backgroundColor: COLORS.lavender },
  doorComm: { backgroundColor: COLORS.peach },
  doorBubble: { width: 46, height: 46, borderRadius: 16, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center', marginBottom: 11 },
  doorEmoji: { fontSize: 24 },
  doorTitle: { fontSize: 16, fontWeight: '800', marginBottom: 3 },
  doorSub: { fontSize: 12.5, lineHeight: 17, color: COLORS.textMid },
  doorTag: { alignSelf: 'flex-start', backgroundColor: COLORS.white, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, marginTop: 10 },
  doorTagText: { fontSize: 11, fontWeight: '700' },
  promptCard: { backgroundColor: '#FCEAC5', borderRadius: 22, padding: SPACING.lg, marginHorizontal: SPACING.lg, marginTop: SPACING.md, ...SHADOWS.sm },
  promptEye: { fontSize: 12, fontWeight: '800', letterSpacing: 0.3, color: '#8A6A1E', textTransform: 'uppercase' },
  promptQ: { fontSize: 17, fontWeight: '700', lineHeight: 23, color: '#5A4410', marginVertical: 9 },
  promptBtn: { backgroundColor: '#5A4410', borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
  promptBtnText: { color: '#FFF3D6', fontSize: 14.5, fontWeight: '700' },
  feedHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SPACING.lg, marginTop: SPACING.xl, marginBottom: SPACING.md },
  feedHeadText: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  feedSeeAll: { fontSize: 13, fontWeight: '700', color: COLORS.purple },
  previewPost: { backgroundColor: COLORS.white, borderRadius: 20, padding: 15, marginHorizontal: SPACING.lg, marginBottom: 11, borderWidth: 1, borderColor: '#F0ECF7', ...SHADOWS.sm },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  previewAv: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.purpleLight, alignItems: 'center', justifyContent: 'center' },
  previewAvText: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  previewWho: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  previewBody: { fontSize: 14, lineHeight: 20, color: COLORS.textMid, marginBottom: 8 },
  previewReact: { fontSize: 12.5, fontWeight: '700', color: COLORS.textLight },
  previewEmpty: { backgroundColor: COLORS.lavender, borderRadius: 20, padding: SPACING.xl, marginHorizontal: SPACING.lg, alignItems: 'center' },
  previewEmptyText: { fontSize: 14, fontWeight: '700', color: COLORS.purpleDark },
  homeFoot: { textAlign: 'center', color: COLORS.textMid, fontSize: 12.5, fontWeight: '600', marginTop: SPACING.lg },
  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
    backgroundColor: COLORS.white,
    zIndex: 1,
  },
  headerTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.text },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 5,
    paddingRight: 10,
  },
  backText: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.purple },
  saveBtn: {
    paddingVertical: 5,
    paddingLeft: 10,
  },
  saveBtnText: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.purple },
  rainbow: {
    height: 2,
    width: '100%',
    backgroundColor: COLORS.purple,
    marginBottom: SPACING.md,
  },
  // Banner
  banner: {
    backgroundColor: COLORS.lavender,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    marginHorizontal: SPACING.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.xl,
  },
  bannerIcon: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  bannerIconText: { fontSize: 24 },
  bannerEyebrow: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, color: COLORS.textLight, marginBottom: 3 },
  bannerTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.text, lineHeight: 28, marginBottom: SPACING.xs },
  bannerTitlePurple: { color: COLORS.purple },
  bannerSub: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 22, marginBottom: SPACING.md },
  privacyBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.purpleLight,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  privacyBadgeText: { fontSize: 10, fontWeight: '700', color: COLORS.white },
  // Section heading
  sectionHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  sectionHeadingText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  // New entry button
  newEntryBtn: {
    backgroundColor: COLORS.purple,
    marginHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    marginBottom: SPACING.xl,
  },
  newEntryBtnText: { fontSize: FONT_SIZES.md, fontWeight: '600', color: COLORS.white },
  // Empty state
  emptyState: {
    marginHorizontal: SPACING.lg,
    padding: SPACING.lg,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.lavender,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    marginBottom: SPACING.xl,
  },
  emptyIcon: { fontSize: 48, marginBottom: SPACING.sm },
  emptyTitle: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.xs },
  emptySub: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 22, textAlign: 'center' },
  // Entries list
  entriesList: {
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.xl,
  },
  entryCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    ...SHADOWS.sm,
  },
  ecTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.xs },
  ecTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, flex: 1, paddingRight: SPACING.sm },
  ecLock: { fontSize: 12, color: COLORS.border },
  ecDate: { fontSize: 11, color: COLORS.textLight, fontWeight: '500', marginBottom: 6 },
  ecPreview: { fontSize: FONT_SIZES.xs, color: COLORS.textMid, lineHeight: 18 },
  ecFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: SPACING.md },
  ecRead: { fontSize: 12, fontWeight: '600', color: COLORS.purple },
  // Mood tag
  moodTag: {
    alignSelf: 'flex-start',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  moodTagText: { fontSize: 11, fontWeight: '600' },
  // Editor
  editorScroll: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg },
  editorDate: { fontSize: 12, color: COLORS.textLight, fontWeight: '500', marginBottom: SPACING.lg },
  editorDatePurple: { color: COLORS.purple, fontWeight: '600' },
  editorPrivate: { color: COLORS.textLight },
  editorTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.text,
    borderBottomWidth: 2,
    borderBottomColor: COLORS.border,
    paddingBottom: SPACING.md,
    marginBottom: SPACING.lg,
  },
  editorBody: {
    fontSize: FONT_SIZES.md,
    color: COLORS.text,
    lineHeight: 26,
    minHeight: 200,
  },
  wordCount: { fontSize: 11, color: COLORS.textLight, textAlign: 'right', marginTop: SPACING.sm, marginBottom: SPACING.xl },
  // Mood section
  moodSection: {
    backgroundColor: COLORS.lavender,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  moodLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, color: COLORS.textLight, marginBottom: SPACING.md },
  moodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  moodChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  moodChipEmoji: { fontSize: 14 },
  moodChipLabel: { fontSize: 12, fontWeight: '500', color: COLORS.textMid },
  // Prompt section
  promptSection: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    marginBottom: SPACING.lg,
  },
  promptLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, color: COLORS.textLight, marginBottom: SPACING.md },
  promptChips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  promptChip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  promptChipText: { fontSize: 12, fontWeight: '500', color: COLORS.textMid },
  // Editor share section
  editorShareSection: {
    backgroundColor: '#f5f0ff',
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    borderWidth: 1.5,
    borderColor: COLORS.lavenderAccent,
    marginBottom: SPACING.lg,
  },
  editorShareLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, color: COLORS.purple, marginBottom: 4 },
  editorShareSub: { fontSize: FONT_SIZES.xs, color: COLORS.textMid, lineHeight: 17, marginBottom: SPACING.md },
  editorShareRow: { flexDirection: 'row', gap: SPACING.sm },
  editorShareBtn: {
    flex: 1, paddingVertical: 8, borderRadius: RADIUS.pill,
    borderWidth: 1.5, borderColor: COLORS.border,
    backgroundColor: COLORS.white, alignItems: 'center',
  },
  editorShareBtnActive: { backgroundColor: COLORS.purple, borderColor: COLORS.purple },
  editorShareBtnText: { fontSize: 11, fontWeight: '600', color: COLORS.textMid },
  editorShareBtnTextActive: { color: COLORS.white },
  // Read view
  readScroll: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg },
  readingHeader: { marginBottom: SPACING.lg },
  readingDate: { fontSize: 12, color: COLORS.textLight, fontWeight: '500', marginBottom: SPACING.sm },
  readingTitle: { fontSize: FONT_SIZES.xxl, fontWeight: '800', color: COLORS.text, lineHeight: 30 },
  readingDivider: { height: 2, backgroundColor: COLORS.border, marginVertical: SPACING.lg },
  readingBody: { fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 26, marginBottom: SPACING.xl },
  // Share section (coming soon)
  shareSection: {
    backgroundColor: COLORS.lavender,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  shareSectionHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm },
  shareSectionTitle: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text },
  comingSoonBadge: {
    backgroundColor: COLORS.purpleLight,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  comingSoonText: { fontSize: 10, fontWeight: '700', color: COLORS.white },
  shareSectionSub: { fontSize: FONT_SIZES.xs, color: COLORS.textMid, lineHeight: 18, marginBottom: SPACING.sm },
  shareButtons: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm },
  shareBtn: {
    flex: 1, paddingVertical: SPACING.sm, borderRadius: RADIUS.lg,
    backgroundColor: COLORS.purple, alignItems: 'center',
  },
  shareBtnAnon: { backgroundColor: '#f5f0ff', borderWidth: 1, borderColor: COLORS.purple },
  shareBtnText: { fontSize: FONT_SIZES.xs, fontWeight: '700', color: COLORS.white },
  viewCommunityBtn: {
    paddingVertical: SPACING.sm, borderRadius: RADIUS.lg,
    borderWidth: 1, borderColor: COLORS.purple,
    alignItems: 'center',
  },
  viewCommunityBtnText: { fontSize: FONT_SIZES.xs, fontWeight: '600', color: COLORS.purple },
  // Entry actions
  entryActions: { flexDirection: 'row', gap: SPACING.md, marginBottom: SPACING.lg },
  entryActionBtn: {
    flex: 1,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.pill,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    alignItems: 'center',
  },
  entryActionBtnDanger: { borderColor: COLORS.errorBorder },
  entryActionBtnText: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.textMid },
  // Toast
  toast: {
    position: 'absolute',
    bottom: 90,
    alignSelf: 'center',
    backgroundColor: COLORS.text,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.pill,
    ...SHADOWS.md,
  },
  toastText: { color: COLORS.white, fontSize: FONT_SIZES.xs, fontWeight: '600' },
});
