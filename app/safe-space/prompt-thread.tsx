/**
 * Prompt Thread
 *
 * A weekly community prompt shown as a container, with everyone's responses as
 * COLLAPSIBLE cards beneath it. Collapsed = avatar + name + one-line peek +
 * heart/reply counts. Expanded = full response, react, and replies (one level).
 *
 * Responses are forum posts tagged with this prompt's promptId; replies are
 * forum comments on that response.
 */
import React, { useCallback, useRef, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet,
  ActivityIndicator, Alert, RefreshControl, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SPACING, RADIUS, FONT_SIZES, SHADOWS } from '../../lib/theme';
import { lambdaFetch } from '../../services/useAuth';
import { logScreenView, useScreenTime, trackSafeSpacePostCreated, trackSafeSpaceCommentAdded } from '../../lib/analytics';
import { useConsent } from '../../components/ConsentProvider';

const API_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

interface ForumPost {
  id: string;
  title: string;
  body: string;
  promptId?: string | null;
  authorDisplay: string;
  anonymous: boolean;
  createdAt: string;
  commentCount: number;
  heartCount: number;
}

interface Comment {
  id: string;
  postId: string;
  parentId: string | null;
  body: string;
  authorDisplay: string;
  anonymous: boolean;
  createdAt: string;
  heartCount: number;
}

function fmtDate(iso: string): string {
  try {
    const d = new Date(iso);
    const diffH = Math.floor((Date.now() - d.getTime()) / 3600000);
    if (diffH < 1) return 'Just now';
    if (diffH < 24) return `${diffH}h ago`;
    const diffD = Math.floor(diffH / 24);
    if (diffD < 7) return `${diffD}d ago`;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch { return ''; }
}

function initial(post: { anonymous: boolean; authorDisplay: string }): string {
  return post.anonymous ? '?' : (post.authorDisplay?.charAt(0).toUpperCase() || '·');
}

export default function PromptThreadScreen() {
  useScreenTime('safe_space_prompt_thread');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { requestConsent } = useConsent();
  const params = useLocalSearchParams<{ promptId: string; prompt: string }>();
  const promptId = params.promptId || '';
  const promptText = params.prompt || 'This week’s prompt';

  const [responses, setResponses] = useState<ForumPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [repliesByPost, setRepliesByPost] = useState<Record<string, Comment[]>>({});
  const [heartedPosts, setHeartedPosts] = useState<Set<string>>(new Set());
  const [heartedComments, setHeartedComments] = useState<Set<string>>(new Set());

  // Response composer
  const [showComposer, setShowComposer] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftAnon, setDraftAnon] = useState(false);
  const [posting, setPosting] = useState(false);

  // Reply composer (per expanded card)
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replyAnon, setReplyAnon] = useState<Record<string, boolean>>({});
  const [replyPosting, setReplyPosting] = useState<string | null>(null);

  const [toast, setToast] = useState('');
  const toastTimer = useRef<any>(null);
  const showToast = (m: string) => {
    setToast(m);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2400);
  };

  const loadResponses = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/forum/posts`);
      if (res.ok) {
        const data = await res.json();
        const all: ForumPost[] = data.posts || [];
        setResponses(all.filter(p => p.promptId && p.promptId === promptId));
      }
    } catch {}
    setLoading(false);
    setRefreshing(false);
  }, [promptId]);

  useFocusEffect(useCallback(() => {
    logScreenView('safe_space_prompt_thread');
    loadResponses();
  }, [loadResponses]));

  const loadReplies = async (postId: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/forum/comments?postId=${postId}`);
      if (res.ok) {
        const data = await res.json();
        const top: Comment[] = (data.comments || []).filter((c: Comment) => !c.parentId);
        setRepliesByPost(prev => ({ ...prev, [postId]: top }));
      }
    } catch {}
  };

  const toggleExpand = (postId: string) => {
    const next = new Set(expanded);
    if (next.has(postId)) {
      next.delete(postId);
    } else {
      next.add(postId);
      if (!repliesByPost[postId]) loadReplies(postId);
    }
    setExpanded(next);
  };

  const submitResponse = async () => {
    const text = draft.trim();
    if (!text) return;
    if (!(await requestConsent('safe_space'))) return;
    setPosting(true);
    try {
      const res = await lambdaFetch(`${API_BASE}/api/forum/posts`, {
        method: 'POST',
        body: JSON.stringify({
          title: promptText.slice(0, 200),
          body: text,
          anonymous: draftAnon,
          promptId,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        trackSafeSpacePostCreated(draftAnon, 'prompt');
        if (data.post) setResponses(prev => [data.post, ...prev]);
        setDraft('');
        setDraftAnon(false);
        setShowComposer(false);
        showToast('Shared with the community 💜');
      } else if (res.status === 401) {
        showToast('Please sign in again to share.');
      } else {
        showToast('Could not share. Please try again.');
      }
    } catch {
      showToast('Could not share. Please try again.');
    }
    setPosting(false);
  };

  const submitReply = async (postId: string) => {
    const text = (replyText[postId] || '').trim();
    if (!text) return;
    setReplyPosting(postId);
    try {
      const res = await lambdaFetch(`${API_BASE}/api/forum/comments`, {
        method: 'POST',
        body: JSON.stringify({
          postId,
          body: text,
          parentId: null,
          anonymous: !!replyAnon[postId],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        trackSafeSpaceCommentAdded(!!replyAnon[postId], 'prompt');
        if (data.comment) {
          setRepliesByPost(prev => ({ ...prev, [postId]: [...(prev[postId] || []), data.comment] }));
          setResponses(prev => prev.map(p => p.id === postId ? { ...p, commentCount: p.commentCount + 1 } : p));
        }
        setReplyText(prev => ({ ...prev, [postId]: '' }));
      } else if (res.status === 401) {
        showToast('Please sign in again to reply.');
      } else {
        showToast('Could not reply. Please try again.');
      }
    } catch {
      showToast('Could not reply. Please try again.');
    }
    setReplyPosting(null);
  };

  const heartPost = async (post: ForumPost) => {
    const already = heartedPosts.has(post.id);
    const next = new Set(heartedPosts);
    already ? next.delete(post.id) : next.add(post.id);
    setHeartedPosts(next);
    setResponses(prev => prev.map(p => p.id === post.id ? { ...p, heartCount: p.heartCount + (already ? -1 : 1) } : p));
    try {
      await lambdaFetch(`${API_BASE}/api/forum/heart`, {
        method: 'POST',
        body: JSON.stringify({ type: 'post', id: post.id }),
      });
    } catch {}
  };

  const heartComment = async (postId: string, comment: Comment) => {
    const already = heartedComments.has(comment.id);
    const next = new Set(heartedComments);
    already ? next.delete(comment.id) : next.add(comment.id);
    setHeartedComments(next);
    setRepliesByPost(prev => ({
      ...prev,
      [postId]: (prev[postId] || []).map(c => c.id === comment.id ? { ...c, heartCount: c.heartCount + (already ? -1 : 1) } : c),
    }));
    try {
      await lambdaFetch(`${API_BASE}/api/forum/heart`, {
        method: 'POST',
        body: JSON.stringify({ type: 'comment', id: comment.id, postId }),
      });
    } catch {}
  };

  const reportResponse = (post: ForumPost) => {
    Alert.alert('Report this response?', 'Our team will review it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report', style: 'destructive',
        onPress: async () => {
          try {
            await lambdaFetch(`${API_BASE}/api/forum/report`, {
              method: 'POST',
              body: JSON.stringify({ type: 'post', id: post.id, reason: 'User reported' }),
            });
            showToast('Reported. Thank you for keeping our community safe. 💙');
          } catch { showToast('Could not submit report.'); }
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={{ paddingTop: insets.top }}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
            <Text style={styles.backText}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Weekly Prompt</Text>
          <TouchableOpacity onPress={() => router.push('/(tabs)/dashboard')} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
            <Text style={styles.dashText}>🏠</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.rainbow} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadResponses(true)} tintColor={COLORS.purple} />}
        contentContainerStyle={{ paddingBottom: insets.bottom + SPACING.xxl }}
      >
        {/* Prompt container */}
        <View style={styles.promptCard}>
          <Text style={styles.promptLabel}>🫶 THIS WEEK’S PROMPT</Text>
          <Text style={styles.promptText}>{promptText}</Text>
          <Text style={styles.promptCount}>
            {responses.length === 0 ? 'Be the first to respond' : `${responses.length} response${responses.length !== 1 ? 's' : ''}`}
          </Text>
        </View>

        {/* Response composer */}
        {showComposer ? (
          <View style={styles.composer}>
            <TextInput
              style={styles.composerInput}
              placeholder="Share your response…"
              placeholderTextColor={COLORS.textLight}
              value={draft}
              onChangeText={setDraft}
              multiline
              textAlignVertical="top"
              autoFocus
            />
            <View style={styles.composerRow}>
              <TouchableOpacity style={styles.anonToggle} onPress={() => setDraftAnon(a => !a)}>
                <Text style={styles.anonToggleText}>{draftAnon ? '🙈 Anonymous' : '👤 As you'}</Text>
              </TouchableOpacity>
              <View style={{ flex: 1 }} />
              <TouchableOpacity onPress={() => { setShowComposer(false); setDraft(''); }} style={styles.cancelBtn}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.postBtn, (!draft.trim() || posting) && styles.postBtnDisabled]}
                onPress={submitResponse}
                disabled={!draft.trim() || posting}
              >
                <Text style={styles.postBtnText}>{posting ? '…' : 'Share'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <TouchableOpacity style={styles.addResponseBtn} onPress={() => setShowComposer(true)} activeOpacity={0.85}>
            <Text style={styles.addResponseText}>✍️  Share your response</Text>
          </TouchableOpacity>
        )}

        {/* Responses */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={COLORS.purple} />
            <Text style={styles.loadingText}>Loading responses…</Text>
          </View>
        ) : responses.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>🌱</Text>
            <Text style={styles.emptySub}>No responses yet — yours could be the one that helps someone feel less alone.</Text>
          </View>
        ) : (
          <View style={styles.feed}>
            {responses.map(post => {
              const isOpen = expanded.has(post.id);
              const replies = repliesByPost[post.id] || [];
              return (
                <View key={post.id} style={styles.card}>
                  {/* Collapsed header (always visible, tap to toggle) */}
                  <TouchableOpacity style={styles.cardHead} onPress={() => toggleExpand(post.id)} activeOpacity={0.7}>
                    <View style={styles.avatar}><Text style={styles.avatarText}>{initial(post)}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.authorName}>{post.authorDisplay}</Text>
                      <Text style={styles.date}>{fmtDate(post.createdAt)}</Text>
                    </View>
                    <Text style={styles.chevron}>{isOpen ? '▲' : '▼'}</Text>
                  </TouchableOpacity>

                  {/* Body: peek when collapsed, full when open */}
                  <Text style={styles.body} numberOfLines={isOpen ? undefined : 1}>{post.body}</Text>

                  {/* Footer counts (always) */}
                  <View style={styles.cardFooter}>
                    <TouchableOpacity style={styles.footBtn} onPress={() => heartPost(post)}>
                      <Text style={styles.footIcon}>{heartedPosts.has(post.id) ? '❤️' : '🤍'}</Text>
                      <Text style={styles.footCount}>{post.heartCount}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.footBtn} onPress={() => toggleExpand(post.id)}>
                      <Text style={styles.footIcon}>💬</Text>
                      <Text style={styles.footCount}>{post.commentCount}</Text>
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                    {!isOpen ? (
                      <Text style={styles.tapHint}>Tap to read →</Text>
                    ) : (
                      <TouchableOpacity onPress={() => reportResponse(post)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Text style={styles.reportBtn}>⋯</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Expanded: replies + reply composer */}
                  {isOpen && (
                    <View style={styles.repliesWrap}>
                      {replies.map(c => (
                        <View key={c.id} style={styles.reply}>
                          <View style={styles.replyAvatar}><Text style={styles.replyAvatarText}>{initial(c)}</Text></View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.replyAuthor}>{c.authorDisplay} · <Text style={styles.replyDate}>{fmtDate(c.createdAt)}</Text></Text>
                            <Text style={styles.replyBody}>{c.body}</Text>
                            <TouchableOpacity style={styles.replyHeart} onPress={() => heartComment(post.id, c)}>
                              <Text style={styles.replyHeartText}>{heartedComments.has(c.id) ? '❤️' : '🤍'} {c.heartCount}</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      ))}

                      <View style={styles.replyComposer}>
                        <TextInput
                          style={styles.replyInput}
                          placeholder="Write a reply…"
                          placeholderTextColor={COLORS.textLight}
                          value={replyText[post.id] || ''}
                          onChangeText={t => setReplyText(prev => ({ ...prev, [post.id]: t }))}
                          multiline
                        />
                        <View style={styles.replyComposerRow}>
                          <TouchableOpacity onPress={() => setReplyAnon(prev => ({ ...prev, [post.id]: !prev[post.id] }))}>
                            <Text style={styles.replyAnonText}>{replyAnon[post.id] ? '🙈 Anon' : '👤 As you'}</Text>
                          </TouchableOpacity>
                          <View style={{ flex: 1 }} />
                          <TouchableOpacity
                            style={[styles.replyPostBtn, (!(replyText[post.id] || '').trim() || replyPosting === post.id) && styles.postBtnDisabled]}
                            onPress={() => submitReply(post.id)}
                            disabled={!(replyText[post.id] || '').trim() || replyPosting === post.id}
                          >
                            <Text style={styles.replyPostText}>{replyPosting === post.id ? '…' : 'Reply'}</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {toast ? (
        <View style={styles.toast}><Text style={styles.toastText}>{toast}</Text></View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.white },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, backgroundColor: COLORS.white,
  },
  backBtn: { width: 60 },
  backText: { color: COLORS.purple, fontSize: FONT_SIZES.sm, fontWeight: '600' },
  headerTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  dashText: { fontSize: FONT_SIZES.md },
  rainbow: { height: 3, backgroundColor: COLORS.purple, opacity: 0.3 },

  promptCard: {
    backgroundColor: '#f9f5ff', margin: SPACING.md, borderRadius: RADIUS.lg,
    padding: SPACING.lg, borderWidth: 1, borderColor: '#e8ddfa',
  },
  promptLabel: { fontSize: FONT_SIZES.xs, fontWeight: '800', color: COLORS.purple, letterSpacing: 1, marginBottom: SPACING.sm },
  promptText: { fontSize: FONT_SIZES.lg, fontWeight: '700', color: COLORS.text, lineHeight: 26 },
  promptCount: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, marginTop: SPACING.sm },

  addResponseBtn: {
    marginHorizontal: SPACING.md, marginBottom: SPACING.md,
    backgroundColor: COLORS.purple, borderRadius: RADIUS.lg,
    paddingVertical: SPACING.md, alignItems: 'center', ...SHADOWS.sm,
  },
  addResponseText: { color: COLORS.white, fontWeight: '700', fontSize: FONT_SIZES.md },

  composer: {
    marginHorizontal: SPACING.md, marginBottom: SPACING.md, backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg, borderWidth: 1.5, borderColor: '#e0d4f7', padding: SPACING.md, ...SHADOWS.sm,
  },
  composerInput: { minHeight: 90, fontSize: FONT_SIZES.base, color: COLORS.text, lineHeight: 22 },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.sm },
  anonToggle: { backgroundColor: '#f5f0ff', borderRadius: RADIUS.pill, paddingHorizontal: SPACING.md, paddingVertical: 6 },
  anonToggleText: { fontSize: FONT_SIZES.xs, color: COLORS.purple, fontWeight: '600' },
  cancelBtn: { paddingHorizontal: SPACING.sm, paddingVertical: 6 },
  cancelText: { color: COLORS.textLight, fontSize: FONT_SIZES.sm, fontWeight: '600' },
  postBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.pill, paddingHorizontal: SPACING.lg, paddingVertical: 8 },
  postBtnDisabled: { opacity: 0.4 },
  postBtnText: { color: COLORS.white, fontWeight: '700', fontSize: FONT_SIZES.sm },

  loadingContainer: { alignItems: 'center', paddingVertical: SPACING.xxl, gap: SPACING.sm },
  loadingText: { color: COLORS.textLight, fontSize: FONT_SIZES.sm },
  emptyState: { alignItems: 'center', paddingHorizontal: SPACING.xl, paddingVertical: SPACING.xl },
  emptyIcon: { fontSize: 44, marginBottom: SPACING.sm },
  emptySub: { fontSize: FONT_SIZES.sm, color: COLORS.textLight, textAlign: 'center', lineHeight: 20 },

  feed: { paddingHorizontal: SPACING.md, gap: SPACING.md },
  card: {
    backgroundColor: COLORS.white, borderRadius: RADIUS.lg, padding: SPACING.md,
    borderWidth: 1, borderColor: '#f0e8ff', ...SHADOWS.sm,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.purple, justifyContent: 'center', alignItems: 'center' },
  avatarText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '700' },
  authorName: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.text },
  date: { fontSize: FONT_SIZES.xs, color: COLORS.textLight },
  chevron: { fontSize: FONT_SIZES.xs, color: COLORS.textLight },
  body: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 21, marginTop: SPACING.sm },
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginTop: SPACING.sm, paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: '#f5f0ff' },
  footBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footIcon: { fontSize: 15 },
  footCount: { fontSize: FONT_SIZES.sm, color: COLORS.textLight },
  tapHint: { fontSize: FONT_SIZES.xs, color: COLORS.purple, fontWeight: '600' },
  reportBtn: { fontSize: 18, color: COLORS.textLight },

  repliesWrap: { marginTop: SPACING.md, paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: '#f5f0ff', gap: SPACING.md },
  reply: { flexDirection: 'row', gap: SPACING.sm },
  replyAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.lavenderAccent, justifyContent: 'center', alignItems: 'center' },
  replyAvatarText: { color: COLORS.white, fontSize: FONT_SIZES.xs, fontWeight: '700' },
  replyAuthor: { fontSize: FONT_SIZES.xs, fontWeight: '700', color: COLORS.text },
  replyDate: { fontWeight: '400', color: COLORS.textLight },
  replyBody: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 20, marginTop: 2 },
  replyHeart: { marginTop: 4 },
  replyHeartText: { fontSize: FONT_SIZES.xs, color: COLORS.textLight },
  replyComposer: { backgroundColor: '#faf8ff', borderRadius: RADIUS.md, padding: SPACING.sm },
  replyInput: { minHeight: 40, fontSize: FONT_SIZES.sm, color: COLORS.text, lineHeight: 20 },
  replyComposerRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACING.xs, gap: SPACING.sm },
  replyAnonText: { fontSize: FONT_SIZES.xs, color: COLORS.purple, fontWeight: '600' },
  replyPostBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.pill, paddingHorizontal: SPACING.md, paddingVertical: 6 },
  replyPostText: { color: COLORS.white, fontWeight: '700', fontSize: FONT_SIZES.xs },

  toast: {
    position: 'absolute', bottom: 32, left: SPACING.lg, right: SPACING.lg,
    backgroundColor: COLORS.text, borderRadius: RADIUS.lg, paddingVertical: SPACING.sm, paddingHorizontal: SPACING.md, alignItems: 'center',
  },
  toastText: { color: COLORS.white, fontSize: FONT_SIZES.sm, fontWeight: '600' },
});
