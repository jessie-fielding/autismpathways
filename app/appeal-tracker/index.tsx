/**
 * Appeal Tracker — Premium Only
 *
 * Shows a full-featured premium gate with a preview of what's inside.
 * When isPremium is true, renders the full tracker UI.
 */
import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  Platform, Modal, TextInput, Alert, KeyboardAvoidingView, Switch, Share,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { COLORS, SPACING, FONT_SIZES } from '../../lib/theme';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import ScreenHeader, { HeaderAction } from '../../components/ScreenHeader';
import { useIsPremium } from '../../hooks/useIsPremium';
import { useChildChanged } from '../../hooks/useChildChanged';
import {trackPaywallViewed, trackAppealTrackerOpened, logScreenView, useScreenTime} from '../../lib/analytics';

type IonName = React.ComponentProps<typeof Ionicons>['name'];

/** Reads a saved day ("2026-12-05") as that day on this phone, not as midnight UTC. */
function parseDay(iso: string): Date | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

function isoToUS(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[2]}/${m[3]}/${m[1]}` : (iso || '');
}

function usToIso(us: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(us);
  if (!m) return null;
  const mo = Number(m[1]), day = Number(m[2]), y = Number(m[3]);
  const dt = new Date(y, mo - 1, day);
  if (dt.getMonth() !== mo - 1 || dt.getDate() !== day) return null;
  return `${m[3]}-${m[1]}-${m[2]}`;
}

/** Date box that types as MM/DD/YYYY and saves the same format the tracker always used. */
function DateField({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const [text, setText] = useState(isoToUS(value));
  useEffect(() => {
    if ((usToIso(text) || '') !== (value || '')) setText(isoToUS(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextInput
      style={styles.formInput}
      value={text}
      onChangeText={raw => {
        const d = raw.replace(/\D/g, '').slice(0, 8);
        const t = d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`
          : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
        setText(t);
        onChange(usToIso(t) || '');
      }}
      placeholder="MM/DD/YYYY"
      placeholderTextColor={COLORS.textMid}
      keyboardType="number-pad"
      maxLength={10}
    />
  );
}

function RainbowBar() {
  return (
    <LinearGradient
      colors={[COLORS.peachAccent, COLORS.yellowAccent, COLORS.mintAccent, COLORS.blueAccent, COLORS.lavenderAccent]}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
      style={{ height: 4 }}
    />
  );
}

// ── Notification helpers ──────────────────────────────────────────────────────
async function requestNotifPermission(): Promise<boolean> {
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

async function scheduleDeadlineReminder(appeal: { id: string; title: string; deadlineDate: string }) {
  if (!appeal.deadlineDate) return;
  const deadline = parseDay(appeal.deadlineDate);
  if (!deadline) return;
  // Cancel any existing notifications for this appeal first
  await cancelDeadlineReminder(appeal.id);
  // 3 days before
  const threeDaysBefore = new Date(deadline);
  threeDaysBefore.setDate(threeDaysBefore.getDate() - 3);
  threeDaysBefore.setHours(9, 0, 0, 0);
  if (threeDaysBefore > new Date()) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '⏰ Appeal Deadline in 3 Days',
        body: `"${appeal.title}" is due ${deadline.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}. Don't miss your window!`,
        data: { appealId: appeal.id },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: threeDaysBefore },
    });
  }
  // Day-of at 9am
  const dayOf = new Date(deadline);
  dayOf.setHours(9, 0, 0, 0);
  if (dayOf > new Date()) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '🚨 Appeal Deadline TODAY',
        body: `Your appeal for "${appeal.title}" is due today. Open the app to check your status.`,
        data: { appealId: appeal.id },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: dayOf },
    });
  }
}

async function cancelDeadlineReminder(appealId: string) {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of all) {
    if ((n.content.data as any)?.appealId === appealId) {
      await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  }
}

// ── Types ─────────────────────────────────────────────────────────────────────
type AppealStatus = 'preparing' | 'submitted' | 'pending' | 'approved' | 'denied' | 'escalated';

interface Appeal {
  id: string;
  title: string;
  insurer: string;
  serviceType: string;
  denialDate: string;
  deadlineDate: string;
  submittedDate: string;
  status: AppealStatus;
  notes: string;
  claimNumber: string;
  createdAt: string;
  updatedAt: string;
}

const STORE_KEY = 'ap_appeals';

const STATUS_META: Record<AppealStatus, { label: string; color: string; bg: string; icon: IonName }> = {
  preparing:  { label: 'Preparing',  color: '#5C3EA8', bg: '#F0EBFF', icon: 'create-outline' },
  submitted:  { label: 'Submitted',  color: '#2C5F8A', bg: '#DCEEFF', icon: 'paper-plane-outline' },
  pending:    { label: 'Pending',    color: '#7A6020', bg: '#FFF6D6', icon: 'hourglass-outline' },
  approved:   { label: 'Approved',   color: '#0A7A5A', bg: '#DDF5EC', icon: 'checkmark-circle-outline' },
  denied:     { label: 'Denied',     color: '#C0392B', bg: '#FFF0EE', icon: 'close-circle-outline' },
  escalated:  { label: 'Escalated',  color: '#9A4A1E', bg: '#FFEBDD', icon: 'alert-circle-outline' },
};

const EMPTY_FORM: Omit<Appeal, 'id' | 'createdAt' | 'updatedAt'> = {
  title: '', insurer: '', serviceType: '', denialDate: '',
  deadlineDate: '', submittedDate: '', status: 'preparing',
  notes: '', claimNumber: '',
};

function fmtDate(iso: string): string {
  const d = parseDay(iso);
  if (!d) return iso || '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function daysUntil(iso: string): number | null {
  const d = parseDay(iso);
  if (!d) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

// ── Premium Gate Screen ───────────────────────────────────────────────────────
function PremiumGateView() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const FEATURES: { icon: IonName; title: string; desc: string }[] = [
    { icon: 'clipboard-outline', title: 'Track every appeal', desc: 'Log insurance denials with claim numbers, service types, and denial dates.' },
    { icon: 'alarm-outline', title: 'Deadline alerts', desc: 'Never miss an appeal window — see exactly how many days you have left.' },
    { icon: 'git-branch-outline', title: 'Status pipeline', desc: 'Move appeals through Preparing, Submitted, Pending, then Approved, Denied or Escalated.' },
    { icon: 'document-text-outline', title: 'Notes per appeal', desc: 'Keep a running log of calls, names, and what was said — all in one place.' },
    { icon: 'notifications-outline', title: 'Deadline reminders', desc: 'Get push notifications before appeal deadlines expire.' },
    { icon: 'share-outline', title: 'Export your appeals', desc: 'Share a summary with your attorney, advocate, or state insurance commissioner.' },
  ];

  return (
    <View style={styles.container}>
      <ScreenHeader title="Appeal Tracker" border={false} />
      <RainbowBar />

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={styles.gateHero}>
          <View style={styles.gateHeroIcon}>
            <Ionicons name="scale-outline" size={30} color={COLORS.purpleDark} />
          </View>
          <View style={styles.gatePremiumBadge}>
            <Text style={styles.gatePremiumBadgeText}>Premium feature</Text>
          </View>
          <Text style={styles.gateHeroTitle}>Appeal Tracker</Text>
          <Text style={styles.gateHeroSub}>
            Insurance denials are not the final word. The Appeal Tracker keeps every deadline, document, and decision in one place so you never lose track of a fight you deserve to win.
          </Text>
        </View>

        {/* Feature list */}
        <View style={styles.gateFeatures}>
          <Text style={styles.gateFeaturesTitle}>What's included</Text>
          {FEATURES.map((f, i) => (
            <View key={i} style={styles.gateFeatureRow}>
              <View style={styles.gateFeatureIcon}>
                <Ionicons name={f.icon} size={22} color={COLORS.purpleDark} />
              </View>
              <View style={styles.gateFeatureBody}>
                <Text style={styles.gateFeatureTitle}>{f.title}</Text>
                <Text style={styles.gateFeatureDesc}>{f.desc}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Stat callout */}
        <View style={styles.gateStatCard}>
          <Text style={styles.gateStatNumber}>40–60%</Text>
          <Text style={styles.gateStatLabel}>of insurance appeals are overturned when properly filed</Text>
          <Text style={styles.gateStatSource}>Source: American Medical Association</Text>
        </View>

        {/* CTA */}
        <View style={styles.gateCTA}>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => (trackPaywallViewed('appeal_tracker'), router.push('/paywall'))}
            activeOpacity={0.85}
          >
            <Text style={styles.primaryBtnText}>Unlock Appeal Tracker</Text>
          </TouchableOpacity>
          <Text style={styles.gateUpgradeNote}>
            Includes all premium tools — Talking Points, Contacts, and more.
          </Text>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

// ── Full Tracker (Premium) ────────────────────────────────────────────────────
function FullTracker() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [appeals, setAppeals]         = useState<Appeal[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [editId, setEditId]           = useState<string | null>(null);
  const [form, setForm]               = useState({ ...EMPTY_FORM });
  const [remindMe, setRemindMe]        = useState(false);
  const [expandedId, setExpandedId]   = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<AppealStatus | 'all'>('all');
  const [toast, setToast]             = useState('');
  const toastTimer = React.useRef<any>(null);

  useFocusEffect(useCallback(() => { loadAppeals(); }, []));
  useChildChanged(() => { loadAppeals(); });

  const loadAppeals = async () => {
    try {
      const raw = await AsyncStorage.getItem(STORE_KEY);
      if (raw) setAppeals(JSON.parse(raw));
    } catch {}
  };

  const saveAppeals = async (updated: Appeal[]) => {
    try {
      await AsyncStorage.setItem(STORE_KEY, JSON.stringify(updated));
      setAppeals(updated);
    } catch {}
  };

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2400);
  };

  const openModal = (appeal?: Appeal) => {
    if (appeal) {
      setEditId(appeal.id);
      const { id, createdAt, updatedAt, ...rest } = appeal;
      setForm(rest);
    } else {
      setEditId(null);
      setForm({ ...EMPTY_FORM });
    }
    setRemindMe(false);
    setModalVisible(true);
  };

  const closeModal = () => {
    setModalVisible(false);
    setEditId(null);
    setForm({ ...EMPTY_FORM });
  };

  const handleSave = async () => {
    if (!form.title.trim()) { Alert.alert('Add a name', 'Give this appeal a name so you can find it later.'); return; }
    const now = new Date().toISOString();
    const appealId = editId ?? `ap_${Date.now()}`;
    let updated: Appeal[];
    if (editId) {
      updated = appeals.map(a => a.id === editId ? { ...a, ...form, updatedAt: now } : a);
    } else {
      updated = [{ id: appealId, ...form, createdAt: now, updatedAt: now }, ...appeals];
    }
    await saveAppeals(updated);
    // Schedule or cancel push notification
    if (remindMe && form.deadlineDate) {
      const granted = await requestNotifPermission();
      if (granted) {
        await scheduleDeadlineReminder({ id: appealId, title: form.title, deadlineDate: form.deadlineDate });
        showToast((editId ? 'Appeal updated.' : 'Appeal added.') + ' Reminder set.');
      } else {
        Alert.alert('Notifications Off', 'Enable notifications in Settings to receive deadline reminders.');
        showToast(editId ? 'Appeal updated.' : 'Appeal added.');
      }
    } else {
      await cancelDeadlineReminder(appealId);
      showToast(editId ? 'Appeal updated.' : 'Appeal added.');
    }
    closeModal();
  };

  const handleDelete = (id: string) => {
    Alert.alert('Delete this appeal?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        await saveAppeals(appeals.filter(a => a.id !== id));
        setExpandedId(null);
        showToast('Appeal deleted.');
      }},
    ]);
  };

  // Plain-text summary a parent can send to an advocate, attorney or the state insurance office.
  const appealText = (a: Appeal) => {
    const lines = [a.title];
    if (a.insurer) lines.push(`Insurer: ${a.insurer}`);
    if (a.serviceType) lines.push(`Service: ${a.serviceType}`);
    if (a.claimNumber) lines.push(`Claim number: ${a.claimNumber}`);
    lines.push(`Status: ${STATUS_META[a.status].label}`);
    if (a.denialDate) lines.push(`Denial date: ${fmtDate(a.denialDate)}`);
    if (a.deadlineDate) lines.push(`Appeal deadline: ${fmtDate(a.deadlineDate)}`);
    if (a.submittedDate) lines.push(`Submitted: ${fmtDate(a.submittedDate)}`);
    if (a.notes) lines.push(`Notes: ${a.notes}`);
    return lines.join('\n');
  };

  const shareAppeals = async (list: Appeal[]) => {
    if (list.length === 0) return;
    const title = list.length === 1 ? `Insurance appeal: ${list[0].title}` : 'Insurance appeals summary';
    const message = `${title}\nAs of ${fmtDate(new Date().toISOString())}\n\n${list.map(appealText).join('\n\n')}`;
    try {
      await Share.share({ message, title });
    } catch {
      Alert.alert('Could not share', 'Please try again.');
    }
  };

  const filtered = appeals.filter(a => filterStatus === 'all' || a.status === filterStatus);

  // Stats
  const stats = {
    total:    appeals.length,
    approved: appeals.filter(a => a.status === 'approved').length,
    pending:  appeals.filter(a => ['submitted', 'pending', 'preparing'].includes(a.status)).length,
    urgent:   appeals.filter(a => {
      const d = daysUntil(a.deadlineDate);
      return d !== null && d <= 7 && d >= 0 && a.status !== 'approved' && a.status !== 'denied';
    }).length,
  };

  const openCount = appeals.length;

  return (
    <View style={styles.container}>
      <ScreenHeader
        title="Appeal Tracker"
        border={false}
        right={<HeaderAction label="Add" onPress={() => openModal()} />}
      />
      <RainbowBar />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {/* Stats row */}
        <View style={styles.statsRow}>
          {[
            { label: 'Total', value: stats.total, color: COLORS.purpleDark },
            { label: 'Active', value: stats.pending, color: '#2C5F8A' },
            { label: 'Won', value: stats.approved, color: '#0A7A5A' },
            { label: 'Due soon', value: stats.urgent, color: COLORS.errorText },
          ].map((s, i) => (
            <View key={i} style={styles.statCard}>
              <Text style={[styles.statNumber, { color: s.color }]}>{s.value}</Text>
              <Text style={styles.statLabel} numberOfLines={1}>{s.label}</Text>
            </View>
          ))}
        </View>

        {/* Status filter */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterBar}
          contentContainerStyle={styles.filterScroll}
        >
          {[ 'all', 'preparing', 'submitted', 'pending', 'approved', 'denied', 'escalated' ].map(s => {
            const on = filterStatus === s;
            return (
              <TouchableOpacity
                key={s}
                style={[styles.filterBtn, on && styles.filterBtnActive]}
                onPress={() => setFilterStatus(s as AppealStatus | 'all')}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.filterBtnText, on && styles.filterBtnTextActive]} numberOfLines={1}>
                  {s === 'all' ? 'All' : STATUS_META[s as AppealStatus].label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Appeal list */}
        <View style={styles.appealList}>
          {filtered.length === 0 ? (
            openCount === 0 ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="scale-outline" size={28} color={COLORS.purpleDark} />
                </View>
                <Text style={styles.emptyTitle}>No appeals yet</Text>
                <Text style={styles.emptyText}>
                  Got a denial letter? Add it here so the deadline, claim number and your notes stay in one place.
                </Text>
                <TouchableOpacity style={styles.primaryBtn} onPress={() => openModal()} accessibilityRole="button">
                  <Text style={styles.primaryBtnText}>Add an appeal</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>No appeals with this status.</Text>
              </View>
            )
          ) : (
            filtered.map(appeal => {
              const meta = STATUS_META[appeal.status];
              const open = expandedId === appeal.id;
              const d = daysUntil(appeal.deadlineDate);
              const closed = appeal.status === 'approved' || appeal.status === 'denied';
              const sub = [appeal.insurer, appeal.serviceType].filter(Boolean).join(' · ');
              return (
                <View key={appeal.id} style={styles.appealCard}>
                  <TouchableOpacity
                    onPress={() => setExpandedId(open ? null : appeal.id)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                  >
                    <View style={styles.appealSummary}>
                      <View style={styles.appealSummaryLeft}>
                        <Text style={styles.appealTitle}>{appeal.title}</Text>
                        {!!sub && <Text style={styles.appealMeta}>{sub}</Text>}
                        <View style={styles.badgeRow}>
                          <View style={[styles.statusBadge, { backgroundColor: meta.bg }]}>
                            <Ionicons name={meta.icon} size={14} color={meta.color} />
                            <Text style={[styles.statusBadgeText, { color: meta.color }]}>{meta.label}</Text>
                          </View>
                          {d !== null && !closed && (
                            <Text style={[styles.deadlineText, d > 7 && styles.deadlineTextCalm]}>
                              {d === 0 ? 'Due today' : d > 0 ? `${d} day${d === 1 ? '' : 's'} left` : `${Math.abs(d)} day${d === -1 ? '' : 's'} overdue`}
                            </Text>
                          )}
                        </View>
                      </View>
                      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={COLORS.textMid} />
                    </View>
                  </TouchableOpacity>

                  {open && (
                    <View style={styles.appealDetails}>
                      {[
                        ['Claim number', appeal.claimNumber || '—'],
                        ['Denial date', fmtDate(appeal.denialDate)],
                        ['Appeal deadline', fmtDate(appeal.deadlineDate)],
                        ['Submitted', fmtDate(appeal.submittedDate)],
                        ['Notes', appeal.notes || '—'],
                        ['Last updated', fmtDate(appeal.updatedAt)],
                      ].map(([label, value]) => (
                        <View key={label} style={styles.detailRow}>
                          <Text style={styles.detailLabel}>{label}</Text>
                          <Text style={styles.detailValue}>{value}</Text>
                        </View>
                      ))}

                      <View style={styles.appealActions}>
                        <TouchableOpacity style={styles.actionBtn} onPress={() => openModal(appeal)} accessibilityRole="button">
                          <Text style={styles.actionBtnText}>Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.actionBtn} onPress={() => shareAppeals([appeal])} accessibilityRole="button">
                          <Text style={styles.actionBtnText}>Share</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.actionBtn, styles.actionBtnDestructive]} onPress={() => handleDelete(appeal.id)} accessibilityRole="button">
                          <Text style={[styles.actionBtnText, styles.actionBtnTextDestructive]}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              );
            })
          )}

          {appeals.length > 1 && (
            <TouchableOpacity style={styles.shareAllBtn} onPress={() => shareAppeals(appeals)} accessibilityRole="button">
              <Ionicons name="share-outline" size={20} color={COLORS.purpleDark} />
              <Text style={styles.shareAllBtnText}>Share all {appeals.length} appeals</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Toast */}
      {!!toast && (
        <View style={[styles.toastContainer, { bottom: insets.bottom + 24 }]} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

      {/* Add / edit sheet */}
      <Modal animationType="slide" transparent visible={modalVisible} onRequestClose={closeModal}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
          <View style={[styles.modalContent, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editId ? 'Edit appeal' : 'New appeal'}</Text>
              <TouchableOpacity style={styles.modalClose} onPress={closeModal} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={20} color={COLORS.textMid} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.formLabel}>Appeal name</Text>
              <TextInput
                style={styles.formInput}
                value={form.title}
                onChangeText={t => setForm({ ...form, title: t })}
                placeholder="For example, ABA therapy denial"
                placeholderTextColor={COLORS.textMid}
              />

              <Text style={styles.formLabel}>Insurer</Text>
              <TextInput
                style={styles.formInput}
                value={form.insurer}
                onChangeText={t => setForm({ ...form, insurer: t })}
                placeholder="For example, Blue Cross Blue Shield"
                placeholderTextColor={COLORS.textMid}
              />

              <Text style={styles.formLabel}>Service</Text>
              <TextInput
                style={styles.formInput}
                value={form.serviceType}
                onChangeText={t => setForm({ ...form, serviceType: t })}
                placeholder="For example, speech therapy"
                placeholderTextColor={COLORS.textMid}
              />

              <Text style={styles.formLabel}>Claim number</Text>
              <TextInput
                style={styles.formInput}
                value={form.claimNumber}
                onChangeText={t => setForm({ ...form, claimNumber: t })}
                placeholder="From your denial letter"
                placeholderTextColor={COLORS.textMid}
              />

              <Text style={styles.formLabel}>Denial date</Text>
              <DateField value={form.denialDate} onChange={v => setForm(f => ({ ...f, denialDate: v }))} />

              <Text style={styles.formLabel}>Appeal deadline</Text>
              <DateField value={form.deadlineDate} onChange={v => setForm(f => ({ ...f, deadlineDate: v }))} />

              <Text style={styles.formLabel}>Date you submitted</Text>
              <DateField value={form.submittedDate} onChange={v => setForm(f => ({ ...f, submittedDate: v }))} />

              <Text style={styles.formLabel}>Status</Text>
              <View style={styles.statusPicker}>
                {(Object.keys(STATUS_META) as AppealStatus[]).map(key => {
                  const meta = STATUS_META[key];
                  const on = form.status === key;
                  return (
                    <TouchableOpacity
                      key={key}
                      style={[styles.statusPickerBtn, on && { backgroundColor: meta.bg, borderColor: meta.color }]}
                      onPress={() => setForm({ ...form, status: key })}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                    >
                      <Ionicons name={meta.icon} size={16} color={on ? meta.color : COLORS.textMid} />
                      <Text style={[styles.statusPickerBtnText, on && { color: meta.color }]}>{meta.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.formLabel}>Notes</Text>
              <TextInput
                style={[styles.formInput, { minHeight: 96, textAlignVertical: 'top' }]}
                value={form.notes}
                onChangeText={t => setForm({ ...form, notes: t })}
                placeholder="Calls, names, what was said"
                placeholderTextColor={COLORS.textMid}
                multiline
              />

              {/* Remind me toggle */}
              <View style={styles.remindRow}>
                <View style={styles.remindRowLeft}>
                  <Ionicons name="notifications-outline" size={22} color={COLORS.purpleDark} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.remindLabel}>Remind me before the deadline</Text>
                    <Text style={styles.remindSub}>
                      {form.deadlineDate ? '3 days before and the day of, at 9am' : 'Add an appeal deadline above to turn this on'}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={remindMe}
                  onValueChange={(val) => {
                    if (val && !form.deadlineDate) {
                      Alert.alert('Add a deadline', 'Add an appeal deadline above to turn on reminders.');
                      return;
                    }
                    setRemindMe(val);
                  }}
                  trackColor={{ false: COLORS.border, true: COLORS.purpleDark }}
                  thumbColor={COLORS.white}
                  disabled={!form.deadlineDate}
                />
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={closeModal} accessibilityRole="button">
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} onPress={handleSave} accessibilityRole="button">
                  <Text style={styles.primaryBtnText}>{editId ? 'Save changes' : 'Add appeal'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

export default function AppealTrackerScreen() {
  useScreenTime('appeal_tracker');
  useEffect(() => { logScreenView('appeal_tracker'); trackAppealTrackerOpened(); }, []);
  const { isPremium, loading } = useIsPremium();

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>Loading...</Text>
      </View>
    );
  }

  return isPremium ? <FullTracker /> : <PremiumGateView />;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { paddingBottom: SPACING.xl },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg },
  loadingText: { fontSize: FONT_SIZES.lg, color: COLORS.textMid },

  // Stats
  statsRow: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg },
  statCard: {
    flex: 1, alignItems: 'center', backgroundColor: COLORS.white,
    borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, paddingVertical: SPACING.md,
  },
  statNumber: { fontSize: 22, fontWeight: '800' },
  statLabel: { fontSize: FONT_SIZES.xs, fontWeight: '600', color: COLORS.textMid, marginTop: 2 },

  // Filter chips (never shrink, never clip)
  filterBar: { flexGrow: 0 },
  filterScroll: { paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md, gap: SPACING.sm, alignItems: 'center' },
  filterBtn: {
    flexShrink: 0, minHeight: 44, justifyContent: 'center', paddingHorizontal: SPACING.lg,
    borderRadius: 22, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white,
  },
  filterBtnActive: { backgroundColor: COLORS.purpleDark, borderColor: COLORS.purpleDark },
  filterBtnText: { fontSize: FONT_SIZES.base, fontWeight: '600', color: COLORS.text },
  filterBtnTextActive: { color: COLORS.white, fontWeight: '700' },

  // List
  appealList: { paddingHorizontal: SPACING.xl },
  appealCard: {
    backgroundColor: COLORS.white, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border,
    marginBottom: SPACING.md, overflow: 'hidden',
  },
  appealSummary: { flexDirection: 'row', alignItems: 'center', padding: SPACING.lg, gap: SPACING.md },
  appealSummaryLeft: { flex: 1 },
  appealTitle: { fontSize: FONT_SIZES.lg, fontWeight: '700', color: COLORS.text },
  appealMeta: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, marginTop: 2 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.sm },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingVertical: 5, paddingHorizontal: 10, borderRadius: 12,
  },
  statusBadgeText: { fontSize: FONT_SIZES.sm, fontWeight: '700' },
  deadlineText: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.errorText },
  deadlineTextCalm: { color: COLORS.textMid },
  appealDetails: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.lg, borderTopWidth: 1, borderTopColor: COLORS.border },
  detailRow: { paddingTop: SPACING.md },
  detailLabel: { fontSize: FONT_SIZES.xs, fontWeight: '700', color: COLORS.textMid },
  detailValue: { fontSize: FONT_SIZES.md, color: COLORS.text, marginTop: 2, lineHeight: 21 },
  appealActions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg },
  actionBtn: {
    flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center',
    borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white,
  },
  actionBtnText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.purpleDark },
  shareAllBtn: {
    flexDirection: 'row', gap: SPACING.sm, minHeight: 52, justifyContent: 'center', alignItems: 'center',
    borderRadius: 16, borderWidth: 1.5, borderColor: COLORS.purpleDark, backgroundColor: COLORS.white, marginTop: SPACING.xs,
  },
  shareAllBtnText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.purpleDark },
  actionBtnDestructive: { borderColor: '#F3C9C3', backgroundColor: COLORS.errorBg },
  actionBtnTextDestructive: { color: COLORS.errorText },

  // Empty state
  emptyState: {
    alignItems: 'center', backgroundColor: COLORS.white, borderRadius: 20,
    borderWidth: 1, borderColor: COLORS.border, padding: SPACING.xl,
  },
  emptyIcon: {
    width: 56, height: 56, borderRadius: 18, backgroundColor: COLORS.lavender,
    alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.md,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.xs },
  emptyText: { fontSize: FONT_SIZES.base, color: COLORS.textMid, textAlign: 'center', lineHeight: 21 },

  primaryBtn: {
    minHeight: 52, justifyContent: 'center', alignItems: 'center', alignSelf: 'stretch',
    borderRadius: 16, backgroundColor: COLORS.purpleDark, paddingHorizontal: SPACING.xl, marginTop: SPACING.lg,
  },
  primaryBtnText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.white },

  // Toast
  toastContainer: {
    position: 'absolute', left: SPACING.xl, right: SPACING.xl,
    backgroundColor: COLORS.text, borderRadius: 14, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg,
  },
  toastText: { color: COLORS.white, fontSize: FONT_SIZES.base, fontWeight: '600', textAlign: 'center' },

  // Sheet
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  modalContent: {
    backgroundColor: COLORS.white, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg, maxHeight: '92%',
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.xs },
  modalTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.text },
  modalClose: {
    width: 44, height: 44, borderRadius: 14, backgroundColor: COLORS.bg,
    alignItems: 'center', justifyContent: 'center',
  },
  formLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text, marginBottom: 6, marginTop: SPACING.md },
  formInput: {
    minHeight: 48, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 14,
    paddingHorizontal: SPACING.md, paddingVertical: Platform.OS === 'ios' ? 12 : 9,
    fontSize: FONT_SIZES.md, color: COLORS.text, backgroundColor: COLORS.white,
  },
  statusPicker: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  statusPickerBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: SPACING.md,
    borderRadius: 22, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white,
  },
  statusPickerBtnText: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.text },
  remindRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.md,
    backgroundColor: COLORS.lavender, borderRadius: 16, padding: SPACING.md, marginTop: SPACING.lg,
  },
  remindRowLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, flex: 1 },
  remindLabel: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.purpleDark },
  remindSub: { fontSize: FONT_SIZES.xs, color: COLORS.textMid, marginTop: 2 },
  modalActions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  cancelBtn: {
    minHeight: 52, justifyContent: 'center', paddingHorizontal: SPACING.xl, marginTop: SPACING.lg,
    borderRadius: 16, borderWidth: 1.5, borderColor: COLORS.border,
  },
  cancelBtnText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },

  // Premium gate
  gateHero: {
    alignItems: 'center', backgroundColor: COLORS.white, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border,
    marginHorizontal: SPACING.xl, marginTop: SPACING.lg, padding: SPACING.xl,
  },
  gateHeroIcon: {
    width: 64, height: 64, borderRadius: 20, backgroundColor: COLORS.lavender,
    justifyContent: 'center', alignItems: 'center', marginBottom: SPACING.md,
  },
  gatePremiumBadge: {
    backgroundColor: '#FFF6D6', paddingVertical: 5, paddingHorizontal: 12, borderRadius: 12, marginBottom: SPACING.sm,
  },
  gatePremiumBadgeText: { color: COLORS.warningText, fontWeight: '700', fontSize: FONT_SIZES.xs },
  gateHeroTitle: { fontSize: 22, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.xs },
  gateHeroSub: { color: COLORS.textMid, fontSize: FONT_SIZES.md, textAlign: 'center', lineHeight: 22 },
  gateFeatures: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl },
  gateFeaturesTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.md },
  gateFeatureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md, marginBottom: SPACING.lg },
  gateFeatureIcon: {
    width: 44, height: 44, borderRadius: 14, backgroundColor: COLORS.lavender,
    alignItems: 'center', justifyContent: 'center',
  },
  gateFeatureBody: { flex: 1 },
  gateFeatureTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, marginBottom: 2 },
  gateFeatureDesc: { fontSize: FONT_SIZES.base, color: COLORS.textMid, lineHeight: 20 },
  gateStatCard: {
    backgroundColor: COLORS.blue, padding: SPACING.lg, borderRadius: 20,
    marginHorizontal: SPACING.xl, marginBottom: SPACING.md, alignItems: 'center',
  },
  gateStatNumber: { fontSize: 26, fontWeight: '800', color: '#2C5F8A' },
  gateStatLabel: { fontSize: FONT_SIZES.md, color: '#2C5F8A', textAlign: 'center', marginTop: SPACING.xs },
  gateStatSource: { fontSize: FONT_SIZES.xs, color: '#2C5F8A', marginTop: SPACING.sm },
  gateCTA: { paddingHorizontal: SPACING.xl, alignItems: 'center' },
  gateUpgradeNote: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, textAlign: 'center', marginTop: SPACING.md },
});
