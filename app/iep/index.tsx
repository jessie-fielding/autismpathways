import React, { useEffect, useCallback, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useActiveChild } from '../../services/childManager';
import {
  Alert,
  Clipboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, FONT_SIZES, RADIUS, SHADOWS, SPACING } from '../../lib/theme';
import { useChildChanged } from '../../hooks/useChildChanged';
import { Ionicons } from '@expo/vector-icons';
import { PathwayDisclaimer } from '../../components/PathwayDisclaimer';
import { trackIEPOpened, logScreenView, useScreenTime } from '../../lib/analytics';
import PolicyWatch from '../../components/PolicyWatch';

// IEP goal and meeting tracking is unlimited for all users — IEP documentation is a legal right.
// (caps removed June 2026)

// ─── Types ────────────────────────────────────────────────────────────────────
interface IEPGoal {
  id: string;
  area: string;
  text: string;
  baseline: string;
  target: string;
  progress: number;
  year: string;
  notes: string;
  archived: boolean;
  createdAt: string;
}

interface IEPMeeting {
  id: string;
  date: string;
  type: string;
  attendees: string;
  discussed: string;
  decisions: string;
  actions: string;
  docs: string;
  nextDate: string;
  feeling: string;
  savedAt: string;
}

interface IEPSetup {
  grade: string;
  status: string;
  district: string;
  nextMeetingDate?: string; // YYYY-MM-DD
  nextMeetingType?: string;
}

interface FlaggedObs {
  date: string;
  mood: string;
  summary: string;
  tags: string[];
  savedAt: string;
}

// ─── Data ─────────────────────────────────────────────────────────────────────
const RIGHTS_TERMS = [
  {
    term: 'FAPE — Free Appropriate Public Education',
    def: 'Your child is entitled to special education and related services at no cost to you. "Appropriate" means designed for your child\'s unique needs — not the best possible education, but one that provides meaningful benefit.',
    tip: '💡 If the school says they "can\'t afford" a service your child needs — that\'s not a valid reason under IDEA.',
  },
  {
    term: 'LRE — Least Restrictive Environment',
    def: 'Your child must be educated alongside non-disabled peers to the maximum extent appropriate. Removal from general education must be justified.',
    tip: '💡 You can push back if your child is being placed in a more restrictive setting than necessary.',
  },
  {
    term: 'PWN — Prior Written Notice',
    def: 'The school must give you written notice before changing (or refusing to change) your child\'s placement, evaluation, or services. This is a legal document.',
    tip: '💡 Always request a PWN in writing any time the school proposes or refuses a change.',
  },
  {
    term: 'ESY — Extended School Year',
    def: 'If your child regresses significantly during summer breaks, they may be entitled to ESY services at no cost. You can request this evaluation.',
    tip: null,
  },
  {
    term: 'Triennial Evaluation',
    def: 'Every 3 years the school must re-evaluate your child\'s eligibility and needs. You can request an evaluation at any time if you believe your child\'s needs have changed.',
    tip: '💡 You don\'t have to wait 3 years. You can request an evaluation in writing at any time.',
  },
  {
    term: 'Transition Planning',
    def: 'By age 16 (age 14 in some states), the IEP must include transition goals for post-secondary education, employment, and independent living.',
    tip: '💡 This is where the Medicaid/waiver pathway connects — start early!',
  },
];

const SCHOOL_SAYS_NO = [
  { term: 'Step 1 — Request a PWN (Prior Written Notice)', def: 'Any time the school refuses or delays a service, evaluation, or placement change, ask for the refusal IN WRITING. Schools are legally required to provide this under IDEA. It documents exactly what they denied and why — this is your paper trail.', tip: 'Go to the "Write" tab for a ready-to-send PWN request template.' },
  { term: 'Step 2 — Request an IEP meeting in writing', def: 'You can call an IEP meeting at any time. Submit the request in writing (email is fine) and keep a copy. State your specific concerns clearly. Schools must respond within a reasonable time — typically 10 school days.', tip: null },
  { term: 'Step 3 — File a state complaint (SEA) — FASTEST ROUTE', def: 'Each state has a complaint process through the State Education Agency (SEA). This is FREE, faster than due process, and does not require an attorney. The SEA must investigate and resolve within 60 days. As of June 2026, this is the most reliable federal-level option.', tip: 'As of June 16, 2026, civil rights enforcement moved from the Dept. of Education OCR to the Dept. of Justice. The SEA complaint process is unaffected and remains your fastest path.' },
  { term: 'Step 4 — File a complaint with the Dept. of Justice (formerly OCR)', def: 'As of June 16, 2026, the Office for Civil Rights (OCR) functions transferred to the Department of Justice. You can still file disability discrimination complaints — now handled by DOJ. Advocates warn response times may be slower during the transition. File at civilrights.justice.gov.', tip: null },
  { term: 'Step 5 — Due process hearing', def: 'A formal legal proceeding where an impartial hearing officer decides the dispute. You can have an attorney represent you. This is the most powerful but most time-consuming option.', tip: null },
  { term: 'Step 6 — Contact your PTI Center (free advocacy)', def: 'Every state has a federally-funded Parent Training and Information (PTI) center that provides FREE advocacy support, helps you understand your rights, and can attend IEP meetings with you. Find yours at parentcenterhub.org. PTI centers are independent of school districts — they work for YOU.', tip: null },
];

const PREP_CHECKLIST = [
  'Review current IEP document before meeting',
  'Collect recent progress reports on each goal',
  'Review flagged observations from home',
  'Request recent therapy notes from providers',
  'Write down your top 3 questions/concerns',
  'Review notes from previous IEP meeting',
  'Bring copies of any private evaluations',
  'Invite a support person or advocate if needed',
  'Check state law on recording meetings',
  'Remember: you do NOT have to sign anything today',
];

const PUSHBACK_SCRIPTS = [
  {
    icon: '💰',
    title: '"We don\'t have the budget for that"',
    script: 'I understand budget constraints are real, but under IDEA, the school district is required to provide the services my child needs regardless of cost. Can you show me the evaluation data that supports the current level of service being appropriate?',
    callout: { type: 'purple', label: 'Know this', text: 'Budget is never a valid reason to deny services under IDEA. Document this statement in writing.' },
  },
  {
    icon: '✅',
    title: '"Your child is making progress"',
    script: 'I\'m glad to hear about progress, but progress alone doesn\'t mean the current level of service is appropriate. Can we look at the rate of progress and whether my child is closing the gap with peers?',
    callout: { type: 'blue', label: 'Key point', text: 'Progress must be meaningful and at a rate that allows your child to be involved in and make progress in the general curriculum.' },
  },
  {
    icon: '❌',
    title: '"Your child doesn\'t qualify for that service"',
    script: 'Can you walk me through the specific evaluation data that led to that determination? I\'d like to understand the criteria used and whether an independent educational evaluation might be appropriate.',
    callout: { type: 'amber', label: 'Your right', text: 'You have the right to request an Independent Educational Evaluation (IEE) at the school\'s expense if you disagree with their evaluation.' },
  },
  {
    icon: '⏰',
    title: '"We need you to sign today"',
    script: 'I appreciate the team\'s time today, but I never sign IEP documents at the meeting. I need time to review everything carefully. I\'ll have my response to you within 10 days. The current IEP remains in place while I review.',
    callout: { type: 'amber', label: 'Important', text: 'You are NEVER required to sign at the meeting. Take the document home. You have the right to review it.' },
  },
  {
    icon: '🏫',
    title: '"This is our standard program"',
    script: 'I understand you have standard programs, but my child\'s IEP must be individualized based on their unique needs — not based on what programs are available. Can we discuss what my child specifically needs first, and then look at how those needs can be met?',
    callout: null,
  },
];

const GOAL_AREAS = [
  'Communication', 'Social Skills', 'Academics — Reading', 'Academics — Math',
  'Academics — Writing', 'Behavior', 'Adaptive Skills', 'Motor Skills',
  'Sensory', 'Transition', 'Other',
];

const MEETING_TYPES = [
  'Annual Review', 'Initial IEP', 'Triennial Re-evaluation', 'Amendment',
  'Transition Planning', 'Manifestation Determination', 'Other',
];

const MEETING_FEELINGS = [
  { value: 'positive', label: '😊 Positive — good progress' },
  { value: 'neutral', label: '😐 Neutral — mixed results' },
  { value: 'concerned', label: '😟 Concerned — need to follow up' },
  { value: 'disputed', label: '⚠️ Disputed — I disagree with decisions' },
];

const GRADE_OPTIONS = [
  { value: 'prek', label: 'Pre-K' }, { value: 'k', label: 'Kindergarten' },
  { value: '1', label: '1st Grade' }, { value: '2', label: '2nd Grade' },
  { value: '3', label: '3rd Grade' }, { value: '4', label: '4th Grade' },
  { value: '5', label: '5th Grade' }, { value: '6', label: '6th Grade' },
  { value: '7', label: '7th Grade' }, { value: '8', label: '8th Grade' },
  { value: '9', label: '9th Grade' }, { value: '10', label: '10th Grade' },
  { value: '11', label: '11th Grade' }, { value: '12', label: '12th Grade' },
  { value: 'transition', label: 'Transition (18-21)' },
];

const IEP_STATUS_OPTIONS = [
  { value: 'first', label: 'First IEP / Initial eligibility' },
  { value: 'annual', label: 'Annual review' },
  { value: 'triennial', label: 'Triennial re-evaluation' },
  { value: 'transition', label: 'Transition planning' },
  { value: 'dispute', label: 'In dispute / due process' },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmtDate(d: string) {
  if (!d) return '';
  try { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  catch { return d; }
}

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }

// ─── Look ────────────────────────────────────────────────────────────────────
const INK = COLORS.purpleDark;
const MUTED = COLORS.textMid;
const PASTEL_RAINBOW = [COLORS.peachAccent, COLORS.yellowAccent, COLORS.mintAccent, COLORS.blueAccent, COLORS.lavenderAccent];
type IonName = keyof typeof Ionicons.glyphMap;

const TABS: { id: string; label: string }[] = [
  { id: 'prep', label: 'Prepare' },
  { id: 'goals', label: 'Goals' },
  { id: 'meetings', label: 'Meetings' },
  { id: 'writing', label: 'Letters' },
  { id: 'flagged', label: 'From home' },
];

const TOOLS: { name: string; sub: string; ion: IonName; route: string; tint: string; ink: string }[] = [
  { name: 'Meeting recorder', sub: 'Record and get a summary', ion: 'mic-outline', route: '/iep/meeting-recorder', tint: COLORS.lavender, ink: COLORS.purpleDark },
  { name: 'District lookup', sub: 'Contacts and policies', ion: 'school-outline', route: '/iep/district-lookup', tint: COLORS.blue, ink: '#2C5F8A' },
  { name: 'Evaluator directory', sub: 'Independent evaluators', ion: 'search-outline', route: '/iep/evaluator-lookup', tint: COLORS.mint, ink: '#0A7A5A' },
  { name: 'Telehealth evaluations', sub: 'Does your district accept them?', ion: 'videocam-outline', route: '/iep/telehealth-lookup', tint: COLORS.peach, ink: '#9A4A1E' },
];

const LETTERS: { id: string; title: string; sub: string; tint: string; ink: string }[] = [
  { id: 'denial', title: 'Service or evaluation denied', sub: 'The school refused a service, evaluation or accommodation', tint: COLORS.peach, ink: '#9A4A1E' },
  { id: 'delay', title: 'IEP meeting delayed', sub: 'A required meeting is not being scheduled in time', tint: COLORS.yellow, ink: '#7A6020' },
  { id: 'pwn', title: 'Request Prior Written Notice', sub: 'Ask the school to put its refusal in writing', tint: COLORS.lavender, ink: COLORS.purpleDark },
  { id: 'iee', title: 'Request an independent evaluation', sub: 'You disagree with the school evaluation', tint: COLORS.mint, ink: '#0A7A5A' },
  { id: 'sea', title: 'File a state complaint', sub: 'Escalate to your State Education Agency', tint: COLORS.blue, ink: '#2C5F8A' },
  { id: 'meeting', title: 'Request an IEP meeting', sub: 'You can ask for one at any time', tint: COLORS.lavender, ink: COLORS.purpleDark },
];

const FEELINGS: Record<string, { label: string; long: string; bg: string; ink: string }> = {
  positive:  { label: 'Positive',  long: 'Positive: good progress',             bg: COLORS.successBg, ink: COLORS.successText },
  neutral:   { label: 'Mixed',     long: 'Mixed results',                       bg: COLORS.blue,      ink: '#2C5F8A' },
  concerned: { label: 'Concerned', long: 'Concerned: need to follow up',        bg: COLORS.warningBg, ink: COLORS.warningText },
  disputed:  { label: 'Disputed',  long: 'Disputed: I disagree with decisions', bg: COLORS.errorBg,   ink: COLORS.errorText },
};

const AREA_LOOKS = [
  { tint: COLORS.mint, ink: '#0A7A5A' }, { tint: COLORS.blue, ink: '#2C5F8A' }, { tint: COLORS.lavender, ink: COLORS.purpleDark },
  { tint: COLORS.yellow, ink: '#7A6020' }, { tint: COLORS.peach, ink: '#9A4A1E' },
];
const lookForArea = (area: string) => AREA_LOOKS[Math.max(0, GOAL_AREAS.indexOf(area)) % AREA_LOOKS.length];

// ─── Dates ───────────────────────────────────────────────────────────────────
// Stored as YYYY-MM-DD; typed and shown as MM/DD/YYYY.
function isoToUs(iso?: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}
function usToIso(us: string) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(us);
  if (!m) return '';
  const [mm, dd, yyyy] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(yyyy, mm - 1, dd);
  if (d.getFullYear() !== yyyy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return '';
  return `${m[3]}-${m[1]}-${m[2]}`;
}
function daysUntil(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return null;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}
function fmtLongDate(iso: string) {
  try { return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }); }
  catch { return iso; }
}

/** A date typed as MM/DD/YYYY. Slashes are added while typing; onChange gets YYYY-MM-DD, or '' until the date is complete and real. */
function DateField({ label, value, onChange }: { label: string; value?: string; onChange: (iso: string) => void }) {
  const [text, setText] = useState(isoToUs(value));
  useEffect(() => {
    if (value && value !== usToIso(text)) setText(isoToUs(value));
    if (!value && usToIso(text)) setText('');
  }, [value]);
  const onType = (raw: string) => {
    const d = raw.replace(/\D/g, '').slice(0, 8);
    const next = d.slice(0, 2) + (d.length > 2 ? '/' : '') + d.slice(2, 4) + (d.length > 4 ? '/' : '') + d.slice(4);
    setText(next);
    onChange(usToIso(next));
  };
  const invalid = text.length === 10 && !usToIso(text);
  return (
    <View>
      <Text style={cs.formLabel}>{label}</Text>
      <TextInput
        style={[cs.input, invalid && cs.inputInvalid]} value={text} onChangeText={onType}
        placeholder="MM/DD/YYYY" placeholderTextColor={MUTED} keyboardType="number-pad" maxLength={10}
        accessibilityLabel={`${label}, month, day and year`}
      />
      {invalid && <Text style={cs.inputError}>That is not a real date. Use month, day, year.</Text>}
    </View>
  );
}

// ─── Small pieces ────────────────────────────────────────────────────────────
function Callout({ type, label, text }: { type: string; label: string; text: string }) {
  const look = type === 'green' ? { bg: COLORS.successBg, ink: COLORS.successText }
    : type === 'blue' ? { bg: COLORS.blue, ink: '#1F4566' }
    : type === 'purple' ? { bg: '#F4F0FF', ink: COLORS.purpleDark }
    : { bg: COLORS.warningBg, ink: '#5C4710' };
  return (
    <View style={[cs.callout, { backgroundColor: look.bg }]}>
      <Text style={[cs.calloutLabel, { color: look.ink }]}>{label.replace(/^[^A-Za-z0-9]+/, '')}</Text>
      <Text style={[cs.calloutText, { color: look.ink }]}>{text}</Text>
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <Text style={cs.h2} accessibilityRole="header">{children}</Text>;
}

function Empty({ title, sub, action, onAction }: { title: string; sub: string; action?: string; onAction?: () => void }) {
  return (
    <View style={cs.empty}>
      <Text style={cs.emptyTitle}>{title}</Text>
      <Text style={cs.emptySub}>{sub}</Text>
      {!!action && (
        <TouchableOpacity style={cs.outlineBtn} onPress={onAction} accessibilityRole="button">
          <Text style={cs.outlineBtnText}>{action}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/** One row of a list card that opens to show more. */
function Expander({ title, first, children }: { title: string; first: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={!first && cs.rowRule}>
      <TouchableOpacity style={cs.expanderHead} onPress={() => setOpen((o) => !o)} activeOpacity={0.7}
        accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={cs.expanderTitle}>{title}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={MUTED} />
      </TouchableOpacity>
      {open && <View style={cs.expanderBody}>{children}</View>}
    </View>
  );
}

// ─── Letter templates ────────────────────────────────────────────────────────
function buildLetter(id: string, child: string, district: string): string {
  const templates: Record<string, string> = {
    denial: `Dear IEP Team,\n\nI am writing to formally document that on [DATE], the school denied my request for [DESCRIBE SERVICE/EVALUATION] for my child, ${child}.\n\nUnder the Individuals with Disabilities Education Act (IDEA), I am requesting Prior Written Notice (PWN) explaining:\n1. The specific action proposed or refused\n2. Why the school is refusing this request\n3. Each evaluation, procedure, assessment, record, or report used as a basis for this decision\n4. Other options considered and why they were rejected\n\nPlease provide this PWN within 10 school days. I am keeping a copy of this letter for my records.\n\nSincerely,\n[YOUR NAME]\n[DATE]\n[PHONE / EMAIL]`,
    delay: `Dear [PRINCIPAL / SPECIAL EDUCATION DIRECTOR],\n\nI am writing to formally document that ${child}'s IEP meeting has not been scheduled as required. Under IDEA, annual IEP reviews must occur within 12 months of the previous IEP date.\n\n${child}'s current IEP was dated [PREVIOUS IEP DATE]. A meeting should have been scheduled by [DUE DATE].\n\nI am requesting that an IEP meeting be scheduled within the next 10 school days. Please confirm the meeting date in writing.\n\nIf a meeting cannot be scheduled within this timeframe, please provide written explanation. I am prepared to file a complaint with the ${district} State Education Agency if necessary.\n\nSincerely,\n[YOUR NAME]\n[DATE]`,
    pwn: `Dear Special Education Director,\n\nOn [DATE], the school [proposed / refused] to [DESCRIBE ACTION] for my child, ${child}.\n\nUnder IDEA (34 CFR 300.503), I am formally requesting Prior Written Notice (PWN) for this decision. The PWN must include:\n\n- A description of the action proposed or refused\n- An explanation of why the school proposes or refuses to take the action\n- A description of each evaluation, procedure, assessment, record, or report the school used\n- A statement that parents have protections under IDEA procedural safeguards\n- Sources for parents to obtain assistance\n- A description of other options considered and why they were rejected\n- A description of other factors relevant to the proposal or refusal\n\nPlease provide the PWN within 10 school days. Failure to provide PWN is a procedural violation of IDEA.\n\nSincerely,\n[YOUR NAME]\n[DATE]`,
    iee: `Dear Special Education Director,\n\nI disagree with the [TYPE OF EVALUATION] conducted by ${district} on [DATE] for my child, ${child}.\n\nUnder IDEA (34 CFR 300.502), I am requesting an Independent Educational Evaluation (IEE) at public expense in the area of [EVALUATION AREA].\n\nPlease respond within 10 school days with either:\n1. Approval of the IEE at public expense, OR\n2. A due process hearing request to defend the school's evaluation\n\nIf you approve the IEE, please provide the criteria for the evaluator so I can select an appropriate professional.\n\nI am keeping a copy of this letter for my records.\n\nSincerely,\n[YOUR NAME]\n[DATE]`,
    sea: `[YOUR STATE] Department of Education\nSpecial Education Complaint Unit\n[SEA ADDRESS - find at your state's DOE website]\n\nRe: Formal Complaint - ${child} / ${district}\n\nI am filing a formal complaint under IDEA against ${district} for the following violation:\n\n[DESCRIBE THE VIOLATION IN DETAIL - include dates, names, what was requested, what was denied]\n\nSpecific IDEA provision(s) violated: [e.g., 34 CFR 300.503 - Failure to provide Prior Written Notice]\n\nRelief requested:\n- [e.g., Immediate provision of the requested service]\n- [e.g., Compensatory services for the period of denial]\n- [e.g., Written confirmation of corrective action]\n\nSupporting documentation attached: [LIST DOCUMENTS]\n\nI understand the SEA must investigate and resolve this complaint within 60 days.\n\nSincerely,\n[YOUR NAME]\n[ADDRESS]\n[PHONE / EMAIL]\n[DATE]`,
    meeting: `Dear [SPECIAL EDUCATION COORDINATOR / PRINCIPAL],\n\nI am formally requesting an IEP meeting for my child, ${child}, as soon as possible.\n\nReason for request: [DESCRIBE YOUR CONCERN - e.g., I believe the current IEP is not meeting my child's needs / I want to discuss a change in services / I have new evaluation information to share]\n\nUnder IDEA, parents have the right to request an IEP meeting at any time. I am requesting this meeting be scheduled within 10 school days of this letter.\n\nPlease confirm the meeting date, time, and location in writing.\n\nThank you,\n[YOUR NAME]\n[DATE]\n[PHONE / EMAIL]`,
  };
  return templates[id] || '';
}

// ─── Main Component ──────────────────────────────────────────────────────────
export default function IEPScreen() {
  useScreenTime('iep_hub');
  useEffect(() => { logScreenView('iep_hub'); trackIEPOpened(); }, []);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { child: activeChild } = useActiveChild();

  const [activeTab, setActiveTab] = useState('prep');
  const tabScroll = useRef<ScrollView>(null);
  const tabX = useRef<Record<string, number>>({});

  const [goals, setGoals] = useState<IEPGoal[]>([]);
  const [meetings, setMeetings] = useState<IEPMeeting[]>([]);
  const [setup, setSetup] = useState<IEPSetup>({ grade: '', status: '', district: '' });
  const [flagged, setFlagged] = useState<FlaggedObs[]>([]);
  const [prepChecks, setPrepChecks] = useState<number[]>([]);
  const [showAllPrep, setShowAllPrep] = useState(false);
  const [openRight, setOpenRight] = useState<number | null>(null);

  const [writingType, setWritingType] = useState<string | null>(null);
  const [writingText, setWritingText] = useState('');
  const [writingCopied, setWritingCopied] = useState(false);

  const [showSetup, setShowSetup] = useState(false);
  const [draftSetup, setDraftSetup] = useState<IEPSetup>({ grade: '', status: '', district: '' });

  const [showGoalModal, setShowGoalModal] = useState(false);
  const [editingGoal, setEditingGoal] = useState<IEPGoal | null>(null);
  const [draftGoal, setDraftGoal] = useState<Partial<IEPGoal>>({});

  const [showMeetingModal, setShowMeetingModal] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState<IEPMeeting | null>(null);
  const [draftMeeting, setDraftMeeting] = useState<Partial<IEPMeeting>>({});

  const [showArchived, setShowArchived] = useState(false);
  const [expandedMeeting, setExpandedMeeting] = useState<string | null>(null);

  const key = (name: string) => `iep_${activeChild!.id}_${name}`;

  // Flagged observations are stored globally, so load them even before a child resolves.
  const loadFlagged = useCallback(async () => {
    setFlagged(JSON.parse(await AsyncStorage.getItem('ap_iep_flagged_obs') || '[]'));
  }, []);

  const loadData = async () => {
    loadFlagged();
    if (!activeChild) return;
    const [g, m, s, c] = await Promise.all([
      AsyncStorage.getItem(key('goals')), AsyncStorage.getItem(key('meetings')),
      AsyncStorage.getItem(key('setup')), AsyncStorage.getItem(key('prep_checks')),
    ]);
    const loadedGoals: IEPGoal[] = JSON.parse(g || '[]');
    const loadedMeetings: IEPMeeting[] = JSON.parse(m || '[]');
    setGoals(loadedGoals.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
    setMeetings(loadedMeetings.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
    setSetup(JSON.parse(s || 'null') || { grade: '', status: '', district: '' });
    try { setPrepChecks(JSON.parse(c || '[]')); } catch { setPrepChecks([]); }
  };

  useFocusEffect(useCallback(() => { loadData(); }, [activeChild]));
  useChildChanged(() => { loadData(); });

  // Recalculate the IEP progress score (0-5) the dashboard reads.
  const updateIepProgress = async (updatedGoals: IEPGoal[], updatedMeetings: IEPMeeting[], hasSetup: boolean) => {
    if (!activeChild) return;
    let score = 0;
    if (hasSetup) score += 1;
    if (updatedGoals.length > 0) score += 1;
    if (updatedMeetings.length > 0) score += 1;
    if (updatedGoals.some((g) => g.progress >= 50)) score += 1;
    if (updatedGoals.some((g) => g.progress >= 100)) score += 1;
    await AsyncStorage.setItem(`ap_iep_progress_${activeChild.id}`, String(score));
    await AsyncStorage.setItem('ap_iep_progress', String(score));
  };

  const saveGoals = async (newGoals: IEPGoal[]) => {
    if (!activeChild) return;
    await AsyncStorage.setItem(key('goals'), JSON.stringify(newGoals));
    setGoals([...newGoals].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
    await updateIepProgress(newGoals, meetings, !!(setup.grade || setup.status || setup.district || setup.nextMeetingDate));
  };

  const saveMeetings = async (newMeetings: IEPMeeting[]) => {
    if (!activeChild) return;
    await AsyncStorage.setItem(key('meetings'), JSON.stringify(newMeetings));
    setMeetings([...newMeetings].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
    await updateIepProgress(goals, newMeetings, !!(setup.grade || setup.status || setup.district || setup.nextMeetingDate));
  };

  const persistSetup = async (next: IEPSetup) => {
    if (!activeChild) return;
    await AsyncStorage.setItem(key('setup'), JSON.stringify(next));
    setSetup(next);
    await updateIepProgress(goals, meetings, true);
  };
  const saveSetup = async () => { await persistSetup(draftSetup); setShowSetup(false); };

  const togglePrep = async (i: number) => {
    if (!activeChild) return;
    const next = prepChecks.includes(i) ? prepChecks.filter((x) => x !== i) : [...prepChecks, i];
    setPrepChecks(next);
    await AsyncStorage.setItem(key('prep_checks'), JSON.stringify(next));
  };

  const clearFlags = async () => {
    Alert.alert(
      'Clear flagged observations?',
      'This removes all flagged items from this screen. It is usually done after an IEP meeting.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear flags', style: 'destructive', onPress: async () => {
          await AsyncStorage.setItem('ap_iep_flagged_obs', JSON.stringify([]));
          const raw = await AsyncStorage.getItem('ap_observations');
          if (raw) {
            const obs = JSON.parse(raw);
            await AsyncStorage.setItem('ap_observations', JSON.stringify(obs.map((o: any) => ({ ...o, iepFlag: false }))));
          }
          setFlagged([]);
        } },
      ],
    );
  };

  // ── Goals ──
  const openAddGoal = () => {
    setEditingGoal(null);
    setDraftGoal({ progress: 0, archived: false, year: new Date().getFullYear().toString() });
    setShowGoalModal(true);
  };
  const openEditGoal = (goal: IEPGoal) => { setEditingGoal(goal); setDraftGoal(goal); setShowGoalModal(true); };
  const saveGoal = () => {
    if (!(draftGoal.text || '').trim()) { Alert.alert('Add the goal', 'Type the goal as it is written in the IEP.'); return; }
    if (editingGoal) saveGoals(goals.map((g) => (g.id === editingGoal.id ? { ...g, ...draftGoal } : g)));
    else saveGoals([...goals, { area: 'Other', baseline: '', target: '', notes: '', ...draftGoal, id: uid(), createdAt: new Date().toISOString() } as IEPGoal]);
    setShowGoalModal(false);
  };
  const deleteGoal = (id: string) => {
    Alert.alert('Delete goal?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => saveGoals(goals.filter((g) => g.id !== id)) },
    ]);
  };
  const archiveGoal = (id: string) => saveGoals(goals.map((g) => (g.id === id ? { ...g, archived: !g.archived } : g)));
  const goalMenu = (g: IEPGoal) => {
    Alert.alert('Goal options', undefined, [
      { text: 'Edit', onPress: () => openEditGoal(g) },
      { text: 'Archive', onPress: () => archiveGoal(g.id) },
      { text: 'Delete', style: 'destructive', onPress: () => deleteGoal(g.id) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  // ── Meetings ──
  // The next meeting comes from Set up, or from the "next meeting" noted on the latest logged meeting.
  const nextMeetingDate = setup.nextMeetingDate || meetings.find((m) => m.nextDate && (daysUntil(m.nextDate) ?? -1) >= 0)?.nextDate || '';
  const nextIn = nextMeetingDate ? daysUntil(nextMeetingDate) : null;

  const openAddMeeting = (prefill?: Partial<IEPMeeting>) => {
    setEditingMeeting(null);
    setDraftMeeting({ date: new Date().toISOString().split('T')[0], ...prefill });
    setShowMeetingModal(true);
  };
  const openEditMeeting = (m: IEPMeeting) => { setEditingMeeting(m); setDraftMeeting(m); setShowMeetingModal(true); };
  const saveMeeting = async () => {
    if (!draftMeeting.date) { Alert.alert('Add the date', 'Enter the meeting date as month, day, year.'); return; }
    if (editingMeeting) {
      await saveMeetings(meetings.map((m) => (m.id === editingMeeting.id ? { ...m, ...draftMeeting } : m)));
    } else {
      const blank = { type: 'Other', attendees: '', discussed: '', decisions: '', actions: '', docs: '', nextDate: '', feeling: '' };
      await saveMeetings([...meetings, { ...blank, ...draftMeeting, id: uid(), savedAt: new Date().toISOString() } as IEPMeeting]);
      // That meeting is done: the countdown moves to the next date (or asks for one),
      // and the "Before the meeting" checklist starts fresh.
      await persistSetup({ ...setup, nextMeetingDate: draftMeeting.nextDate || '', nextMeetingType: '' });
      if (activeChild) { setPrepChecks([]); await AsyncStorage.setItem(key('prep_checks'), '[]'); }
    }
    setShowMeetingModal(false);
  };

  const selectTab = (id: string) => {
    setActiveTab(id);
    // Keep the chosen pill fully on screen on narrow phones.
    tabScroll.current?.scrollTo({ x: Math.max(0, (tabX.current[id] ?? 0) - SPACING.xl), animated: true });
  };

  const openLetter = (id: string) => {
    setWritingType(id);
    setWritingCopied(false);
    setWritingText(buildLetter(id, activeChild?.name || "[CHILD'S NAME]", setup?.district || '[SCHOOL DISTRICT NAME]'));
  };

  const activeGoals = goals.filter((g) => !g.archived);
  const archivedGoals = goals.filter((g) => g.archived);
  const gradeLabel = GRADE_OPTIONS.find((g) => g.value === setup.grade)?.label || '';
  const prepDone = prepChecks.filter((i) => i < PREP_CHECKLIST.length).length;
  const prepShown = showAllPrep ? PREP_CHECKLIST : PREP_CHECKLIST.slice(0, 6);

  // ── Next meeting card ──
  const meetingType = setup.nextMeetingType || 'IEP meeting';
  const hero = (() => {
    if (nextIn === null) {
      return { title: 'When is your next IEP meeting?', sub: 'Add the date and we will count down and help you get ready.', action: 'Add the date',
        onAction: () => { setDraftSetup(setup); setShowSetup(true); }, showPrep: false };
    }
    if (nextIn < 0) {
      return { title: 'How did the meeting go?', sub: `${meetingType} was ${fmtLongDate(nextMeetingDate)}. Log it and add your next date.`, action: 'Log the meeting',
        onAction: () => openAddMeeting({ date: nextMeetingDate, type: setup.nextMeetingType || undefined }), showPrep: false };
    }
    const whenText = nextIn === 0 ? 'today' : nextIn === 1 ? 'tomorrow' : `in ${nextIn} days`;
    return { title: `${meetingType} ${whenText}`, sub: [fmtLongDate(nextMeetingDate), gradeLabel].filter(Boolean).join(' · '),
      action: nextIn === 0 ? 'We had this meeting' : '', onAction: () => openAddMeeting({ date: nextMeetingDate, type: setup.nextMeetingType || undefined }), showPrep: true };
  })();

  return (
    <View style={cs.container}>
      {/* Top bar */}
      <View style={[cs.topBar, { paddingTop: insets.top + SPACING.xs }]}>
        <TouchableOpacity style={cs.topBarBack} onPress={() => router.push('/(tabs)/dashboard')} accessibilityRole="button" accessibilityLabel="Back to dashboard"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="chevron-back" size={20} color={INK} />
          <Text style={cs.topBarBackText}>Dashboard</Text>
        </TouchableOpacity>
        <Text style={cs.topBarTitle}>IEP</Text>
        <TouchableOpacity style={cs.topBarAction} onPress={() => { setDraftSetup(setup); setShowSetup(true); }} accessibilityRole="button">
          <Text style={cs.topBarActionText}>Set up</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs: a scrolling row of pills sized to their labels, so none is ever squeezed or cut off */}
      <View style={cs.tabBar}>
        <ScrollView ref={tabScroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={cs.tabRow}>
          {TABS.map((tab) => {
            const on = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id} style={[cs.pill, on && cs.pillOn]} onPress={() => selectTab(tab.id)}
                onLayout={(e) => { tabX.current[tab.id] = e.nativeEvent.layout.x; }}
                accessibilityRole="tab" accessibilityState={{ selected: on }}
              >
                <Text style={[cs.pillText, on && cs.pillTextOn]} numberOfLines={1}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView style={cs.scroll} contentContainerStyle={[cs.content, { paddingBottom: insets.bottom + SPACING.xxxl }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* ── PREPARE ── */}
        {activeTab === 'prep' && (
          <>
            <PolicyWatch topic="iep" />

            <View style={cs.hero}>
              <Text style={cs.heroEyebrow}>Next meeting</Text>
              <View>
                <Text style={cs.heroTitle} accessibilityRole="header">{hero.title}</Text>
                {!!hero.sub && <Text style={cs.heroSub}>{hero.sub}</Text>}
              </View>
              {hero.showPrep && (
                <View>
                  <View style={cs.heroPrepRow}>
                    <Text style={cs.heroPrepText}>Getting ready</Text>
                    <Text style={cs.heroPrepText}>{prepDone} of {PREP_CHECKLIST.length} done</Text>
                  </View>
                  <View style={cs.heroSteps} accessible accessibilityLabel={`${prepDone} of ${PREP_CHECKLIST.length} done`}>
                    {PREP_CHECKLIST.map((_, i) => (
                      <View key={i} style={[cs.heroStep, { backgroundColor: i < prepDone ? PASTEL_RAINBOW[i % PASTEL_RAINBOW.length] : 'rgba(255,255,255,0.28)' }]} />
                    ))}
                  </View>
                </View>
              )}
              {!!hero.action && (
                <TouchableOpacity style={cs.heroBtn} onPress={hero.onAction} activeOpacity={0.85} accessibilityRole="button">
                  <Text style={cs.heroBtnText}>{hero.action}</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={cs.section}>
              <SectionTitle>Before the meeting</SectionTitle>
              <View style={cs.listCard}>
                {prepShown.map((item, i) => {
                  const done = prepChecks.includes(i);
                  return (
                    <TouchableOpacity key={item} style={[cs.checkRow, i > 0 && cs.rowRule]} onPress={() => togglePrep(i)} activeOpacity={0.7}
                      accessibilityRole="checkbox" accessibilityState={{ checked: done }}>
                      <View style={[cs.checkBox, done && cs.checkBoxOn]}>{done && <Ionicons name="checkmark" size={16} color={COLORS.white} />}</View>
                      <Text style={[cs.checkText, done && cs.checkTextDone]}>{item}</Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity style={[cs.listFooter, cs.rowRule]} onPress={() => setShowAllPrep((v) => !v)} accessibilityRole="button">
                  <Text style={cs.linkText}>{showAllPrep ? 'Show fewer' : `Show all ${PREP_CHECKLIST.length}`}</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={cs.section}>
              <SectionTitle>Tools</SectionTitle>
              <View style={cs.toolGrid}>
                {TOOLS.map((tool) => (
                  <TouchableOpacity key={tool.route} style={cs.toolTile} onPress={() => router.push(tool.route as any)} activeOpacity={0.85} accessibilityRole="button">
                    <View style={[cs.iconTile, { backgroundColor: tool.tint }]}><Ionicons name={tool.ion} size={20} color={tool.ink} /></View>
                    <View>
                      <Text style={cs.toolName}>{tool.name}</Text>
                      <Text style={cs.toolSub}>{tool.sub}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={cs.section}>
              <SectionTitle>When the school says…</SectionTitle>
              <View style={cs.listCard}>
                {PUSHBACK_SCRIPTS.map((item, i) => (
                  <Expander key={item.title} title={item.title.replace(/"/g, '').replace(/^/, '“').replace(/$/, '”')} first={i === 0}>
                    <Text style={cs.scriptLabel}>You can say</Text>
                    <Text style={cs.body}>{item.script}</Text>
                    <TouchableOpacity style={cs.outlineBtn} onPress={() => { Clipboard.setString(item.script); Alert.alert('Copied', 'The response is on your clipboard.'); }} accessibilityRole="button">
                      <Ionicons name="copy-outline" size={16} color={INK} />
                      <Text style={cs.outlineBtnText}>Copy</Text>
                    </TouchableOpacity>
                    {item.callout && <Callout type={item.callout.type} label={item.callout.label} text={item.callout.text} />}
                  </Expander>
                ))}
              </View>
            </View>

            <View style={cs.section}>
              <SectionTitle>Know your rights</SectionTitle>
              <View style={cs.wrapRow}>
                {RIGHTS_TERMS.map((item, i) => {
                  const on = openRight === i;
                  return (
                    <TouchableOpacity key={item.term} style={[cs.chip, on && cs.chipOn]} onPress={() => setOpenRight(on ? null : i)}
                      accessibilityRole="button" accessibilityState={{ expanded: on }}>
                      <Text style={[cs.chipText, on && cs.chipTextOn]}>{item.term.split(' — ')[0]}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {openRight !== null && (
                <View style={cs.card}>
                  <Text style={cs.cardTitle}>{RIGHTS_TERMS[openRight].term.replace(' — ', ': ')}</Text>
                  <Text style={cs.body}>{RIGHTS_TERMS[openRight].def}</Text>
                  {!!RIGHTS_TERMS[openRight].tip && <Callout type="purple" label="Tip" text={(RIGHTS_TERMS[openRight].tip as string).replace(/^[^A-Za-z]+/, '')} />}
                </View>
              )}
            </View>

            <View style={cs.section}>
              <SectionTitle>If the school says no</SectionTitle>
              <View style={cs.listCard}>
                {SCHOOL_SAYS_NO.map((item, i) => (
                  <Expander key={item.term} title={item.term.replace(' — ', ': ')} first={i === 0}>
                    <Text style={cs.body}>{item.def}</Text>
                    {!!item.tip && <Callout type="purple" label="Tip" text={String(item.tip).replace(/^[^A-Za-z]+/, '')} />}
                  </Expander>
                ))}
              </View>
            </View>

            <TouchableOpacity style={cs.infoCard} onPress={() => selectTab('writing')} activeOpacity={0.85} accessibilityRole="button">
              <View style={{ flex: 1 }}>
                <Text style={cs.infoTitle}>June 2026: federal oversight changed</Text>
                <Text style={cs.infoText}>Your child's IEP rights are unchanged, but getting things in writing matters more. Open the letter templates.</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#1F4566" />
            </TouchableOpacity>

            <PathwayDisclaimer type="educational" />
          </>
        )}

        {/* ── GOALS ── */}
        {activeTab === 'goals' && (
          <>
            <View style={cs.pageHead}>
              <View style={{ flex: 1 }}>
                <Text style={cs.h1} accessibilityRole="header">{activeGoals.length} active {activeGoals.length === 1 ? 'goal' : 'goals'}</Text>
                {!!gradeLabel && <Text style={cs.muted}>{gradeLabel}</Text>}
              </View>
              <TouchableOpacity style={cs.primaryBtnSmall} onPress={openAddGoal} accessibilityRole="button">
                <Text style={cs.primaryBtnText}>Add goal</Text>
              </TouchableOpacity>
            </View>

            {activeGoals.length === 0 && (
              <Empty title="No goals yet" sub="Add the goals from your child's IEP to track progress on each one." action="Add a goal" onAction={openAddGoal} />
            )}
            {activeGoals.map((g) => {
              const look = lookForArea(g.area);
              return (
                <View key={g.id} style={cs.card}>
                  <View style={cs.goalTop}>
                    <View style={[cs.areaTag, { backgroundColor: look.tint }]}><Text style={[cs.areaTagText, { color: look.ink }]}>{g.area || 'Goal'}</Text></View>
                    <TouchableOpacity style={cs.menuBtn} onPress={() => goalMenu(g)} accessibilityRole="button" accessibilityLabel="Goal options">
                      <Ionicons name="ellipsis-horizontal" size={20} color={MUTED} />
                    </TouchableOpacity>
                  </View>
                  <Text style={cs.goalText}>{g.text}</Text>
                  <View>
                    <View style={cs.heroPrepRow}>
                      <Text style={cs.mutedStrong}>Progress{g.year ? ` · ${g.year}` : ''}</Text>
                      <Text style={cs.mutedStrong}>{g.progress || 0}%</Text>
                    </View>
                    <View style={cs.track} accessible accessibilityLabel={`${g.progress || 0} percent progress`}>
                      <View style={[cs.trackFill, { width: `${Math.max(g.progress || 0, 3)}%` as any, backgroundColor: look.ink }]} />
                    </View>
                  </View>
                  {(!!g.baseline || !!g.target) && (
                    <View style={cs.factRow}>
                      {!!g.baseline && <View style={cs.fact}><Text style={cs.factLabel}>Baseline</Text><Text style={cs.factValue}>{g.baseline}</Text></View>}
                      {!!g.target && <View style={cs.fact}><Text style={cs.factLabel}>Target</Text><Text style={cs.factValue}>{g.target}</Text></View>}
                    </View>
                  )}
                  {!!g.notes && <Text style={cs.muted}>{g.notes}</Text>}
                </View>
              );
            })}

            {archivedGoals.length > 0 && (
              <>
                <TouchableOpacity style={cs.linkBtn} onPress={() => setShowArchived((a) => !a)} accessibilityRole="button">
                  <Text style={cs.linkText}>{showArchived ? 'Hide' : 'Show'} {archivedGoals.length} archived {archivedGoals.length === 1 ? 'goal' : 'goals'}</Text>
                </TouchableOpacity>
                {showArchived && archivedGoals.map((g) => (
                  <View key={g.id} style={[cs.card, cs.cardQuiet]}>
                    <Text style={cs.mutedStrong}>{g.area}</Text>
                    <Text style={cs.body}>{g.text}</Text>
                    <TouchableOpacity style={cs.outlineBtn} onPress={() => archiveGoal(g.id)} accessibilityRole="button">
                      <Text style={cs.outlineBtnText}>Restore</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </>
            )}
          </>
        )}

        {/* ── MEETINGS ── */}
        {activeTab === 'meetings' && (
          <>
            <View style={cs.pageHead}>
              <View style={{ flex: 1 }}>
                <Text style={cs.h1} accessibilityRole="header">Meeting history</Text>
                <Text style={cs.muted}>{meetings.length === 0 ? 'Nothing logged yet' : `${meetings.length} logged`}</Text>
              </View>
              <TouchableOpacity style={cs.primaryBtnSmall} onPress={() => openAddMeeting()} accessibilityRole="button">
                <Text style={cs.primaryBtnText}>Log meeting</Text>
              </TouchableOpacity>
            </View>

            {meetings.length === 0 && (
              <Empty title="No meetings logged yet" sub="Log each IEP meeting to keep a record of what was discussed and decided." action="Log a meeting" onAction={() => openAddMeeting()} />
            )}
            {meetings.map((m) => {
              const expanded = expandedMeeting === m.id;
              const feeling = FEELINGS[m.feeling];
              return (
                <View key={m.id} style={cs.card}>
                  <TouchableOpacity style={cs.meetingHead} onPress={() => setExpandedMeeting(expanded ? null : m.id)} activeOpacity={0.7}
                    accessibilityRole="button" accessibilityState={{ expanded }}>
                    <View style={{ flex: 1 }}>
                      <Text style={cs.cardTitle}>{fmtDate(m.date)}</Text>
                      <Text style={cs.muted}>{m.type}</Text>
                    </View>
                    {!!feeling && <View style={[cs.areaTag, { backgroundColor: feeling.bg }]}><Text style={[cs.areaTagText, { color: feeling.ink }]}>{feeling.label}</Text></View>}
                    <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={MUTED} />
                  </TouchableOpacity>
                  {expanded && (
                    <View style={cs.meetingBody}>
                      {!!m.attendees && (
                        <View><Text style={cs.fieldHead}>Attendees</Text>
                          <View style={cs.wrapRow}>{m.attendees.split(',').map((a) => a.trim()).filter(Boolean).map((a) => (
                            <View key={a} style={cs.smallTag}><Text style={cs.smallTagText}>{a}</Text></View>
                          ))}</View>
                        </View>
                      )}
                      {!!m.discussed && <View><Text style={cs.fieldHead}>Discussed</Text><Text style={cs.body}>{m.discussed}</Text></View>}
                      {!!m.decisions && <View><Text style={cs.fieldHead}>Decisions</Text><Text style={cs.body}>{m.decisions}</Text></View>}
                      {!!m.actions && (
                        <View><Text style={cs.fieldHead}>Action items</Text>
                          {m.actions.split('\n').filter(Boolean).map((a, i) => (
                            <View key={i} style={cs.bulletRow}><View style={cs.bullet} /><Text style={[cs.body, { flex: 1 }]}>{a}</Text></View>
                          ))}
                        </View>
                      )}
                      {!!m.docs && <View><Text style={cs.fieldHead}>Documents signed</Text><Text style={cs.body}>{m.docs}</Text></View>}
                      {!!m.nextDate && <View><Text style={cs.fieldHead}>Next meeting</Text><Text style={cs.body}>{fmtDate(m.nextDate)}</Text></View>}
                      <TouchableOpacity style={cs.outlineBtn} onPress={() => openEditMeeting(m)} accessibilityRole="button">
                        <Text style={cs.outlineBtnText}>Edit</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
          </>
        )}

        {/* ── LETTERS ── */}
        {activeTab === 'writing' && (
          <>
            <View>
              <Text style={cs.h1} accessibilityRole="header">Put it in writing</Text>
              <Text style={[cs.muted, { marginTop: 6 }]}>Pick the situation. We fill in a letter you can edit, copy and send.</Text>
            </View>
            <View style={cs.listCard}>
              {LETTERS.map((item, i) => {
                const on = writingType === item.id;
                return (
                  <TouchableOpacity key={item.id} style={[cs.letterRow, i > 0 && cs.rowRule, on && cs.letterRowOn]} onPress={() => openLetter(item.id)} activeOpacity={0.7}
                    accessibilityRole="button" accessibilityState={{ selected: on }}>
                    <View style={[cs.iconTile, { backgroundColor: item.tint }]}><Ionicons name="document-text-outline" size={20} color={item.ink} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={cs.rowTitle}>{item.title}</Text>
                      <Text style={cs.rowSub}>{item.sub}</Text>
                    </View>
                    <Ionicons name={on ? 'checkmark-circle' : 'chevron-forward'} size={on ? 20 : 18} color={on ? INK : MUTED} />
                  </TouchableOpacity>
                );
              })}
            </View>

            {!!writingType && !!writingText && (
              <View style={cs.card}>
                <View style={cs.sectionHead}>
                  <Text style={cs.cardTitle}>Your letter</Text>
                  <TouchableOpacity style={cs.primaryBtnSmall} accessibilityRole="button"
                    onPress={() => { Clipboard.setString(writingText); setWritingCopied(true); Alert.alert('Copied', 'Paste it into an email or document.'); }}>
                    <Text style={cs.primaryBtnText}>{writingCopied ? 'Copied' : 'Copy all'}</Text>
                  </TouchableOpacity>
                </View>
                <TextInput style={cs.letterInput} value={writingText} onChangeText={setWritingText} multiline scrollEnabled={false} accessibilityLabel="Letter text" />
                <Callout type="green" label="How to use this" text="Fill in the [BRACKETED] parts with your details. Send it by email so there is a timestamp, and keep a copy. You do not need an attorney to send these letters." />
              </View>
            )}

            <Callout type="blue" label="Since June 2026" text="Disability discrimination complaints now go to the Department of Justice at civilrights.justice.gov. State complaints still go to your State Education Agency. Your child's IEP rights have not changed." />
          </>
        )}

        {/* ── FROM HOME ── */}
        {activeTab === 'flagged' && (
          <>
            <View>
              <Text style={cs.h1} accessibilityRole="header">From home</Text>
              <Text style={[cs.muted, { marginTop: 6 }]}>Observations you flagged for the IEP. Bring these to your next meeting.</Text>
            </View>
            {flagged.length === 0 ? (
              <Empty title="Nothing flagged yet" sub='Open Observations and tap "Flag for IEP" on any entry to add it here.' action="Go to Observations" onAction={() => router.push('/observations')} />
            ) : (
              <>
                {flagged.map((f) => (
                  <View key={f.savedAt} style={cs.card}>
                    <Text style={cs.mutedStrong}>{fmtDate(f.date)}</Text>
                    <Text style={cs.body}>{f.summary}</Text>
                    {(f.tags || []).length > 0 && (
                      <View style={cs.wrapRow}>{f.tags.map((tag) => <View key={tag} style={cs.smallTag}><Text style={cs.smallTagText}>{tag}</Text></View>)}</View>
                    )}
                  </View>
                ))}
                <TouchableOpacity style={cs.outlineBtn} onPress={() => router.push('/observations')} accessibilityRole="button">
                  <Text style={cs.outlineBtnText}>Go to Observations</Text>
                </TouchableOpacity>
                <TouchableOpacity style={cs.linkBtn} onPress={clearFlags} accessibilityRole="button">
                  <Text style={[cs.linkText, { color: COLORS.errorText }]}>Clear all flags after the meeting</Text>
                </TouchableOpacity>
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* ── SET UP ── */}
      <Modal visible={showSetup} transparent animationType="slide" onRequestClose={() => setShowSetup(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={cs.modalOverlay}>
          <Pressable style={{ flex: 1 }} onPress={() => setShowSetup(false)} accessibilityLabel="Close" />
          <View style={[cs.modalCard, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <View style={cs.modalTitleRow}>
              <Text style={cs.modalTitle} accessibilityRole="header">IEP set up</Text>
              <TouchableOpacity style={cs.menuBtn} onPress={() => setShowSetup(false)} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={MUTED} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={cs.form}>
              <DateField label="Next IEP meeting date" value={draftSetup.nextMeetingDate} onChange={(v) => setDraftSetup((d) => ({ ...d, nextMeetingDate: v }))} />
              <View>
                <Text style={cs.formLabel}>What kind of meeting?</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={cs.chipScroll}>
                  {MEETING_TYPES.map((type) => {
                    const on = draftSetup.nextMeetingType === type;
                    return (
                      <TouchableOpacity key={type} style={[cs.chip, on && cs.chipOn]} onPress={() => setDraftSetup((d) => ({ ...d, nextMeetingType: on ? '' : type }))}
                        accessibilityRole="button" accessibilityState={{ selected: on }}>
                        <Text style={[cs.chipText, on && cs.chipTextOn]} numberOfLines={1}>{type}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
              <View>
                <Text style={cs.formLabel}>Grade level</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={cs.chipScroll}>
                  {GRADE_OPTIONS.map((g) => {
                    const on = draftSetup.grade === g.value;
                    return (
                      <TouchableOpacity key={g.value} style={[cs.chip, on && cs.chipOn]} onPress={() => setDraftSetup((d) => ({ ...d, grade: g.value }))}
                        accessibilityRole="button" accessibilityState={{ selected: on }}>
                        <Text style={[cs.chipText, on && cs.chipTextOn]} numberOfLines={1}>{g.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
              <View>
                <Text style={cs.formLabel}>Current IEP status</Text>
                {IEP_STATUS_OPTIONS.map((o) => {
                  const on = draftSetup.status === o.value;
                  return (
                    <TouchableOpacity key={o.value} style={cs.radioRow} onPress={() => setDraftSetup((d) => ({ ...d, status: o.value }))}
                      accessibilityRole="radio" accessibilityState={{ selected: on }}>
                      <View style={[cs.radio, on && cs.radioOn]}>{on && <View style={cs.radioDot} />}</View>
                      <Text style={cs.body}>{o.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View>
                <Text style={cs.formLabel}>School district (optional)</Text>
                <TextInput style={cs.input} value={draftSetup.district} onChangeText={(v) => setDraftSetup((d) => ({ ...d, district: v }))}
                  placeholder="Denver Public Schools" placeholderTextColor={MUTED} />
              </View>
              <TouchableOpacity style={cs.primaryBtn} onPress={saveSetup} accessibilityRole="button">
                <Text style={cs.primaryBtnText}>Save</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ── GOAL ── */}
      <Modal visible={showGoalModal} transparent animationType="slide" onRequestClose={() => setShowGoalModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={cs.modalOverlay}>
          <Pressable style={{ flex: 1 }} onPress={() => setShowGoalModal(false)} accessibilityLabel="Close" />
          <View style={[cs.modalCard, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <View style={cs.modalTitleRow}>
              <Text style={cs.modalTitle} accessibilityRole="header">{editingGoal ? 'Edit goal' : 'Add a goal'}</Text>
              <TouchableOpacity style={cs.menuBtn} onPress={() => setShowGoalModal(false)} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={MUTED} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={cs.form}>
              <View>
                <Text style={cs.formLabel}>Goal area</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={cs.chipScroll}>
                  {GOAL_AREAS.map((g) => {
                    const on = draftGoal.area === g;
                    return (
                      <TouchableOpacity key={g} style={[cs.chip, on && cs.chipOn]} onPress={() => setDraftGoal((d) => ({ ...d, area: g }))}
                        accessibilityRole="button" accessibilityState={{ selected: on }}>
                        <Text style={[cs.chipText, on && cs.chipTextOn]} numberOfLines={1}>{g.replace(' — ', ': ')}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
              <View>
                <Text style={cs.formLabel}>Goal, as written in the IEP</Text>
                <TextInput style={[cs.input, cs.inputArea]} multiline textAlignVertical="top" value={draftGoal.text} onChangeText={(v) => setDraftGoal((d) => ({ ...d, text: v }))}
                  placeholder="Will read a 3rd grade passage and answer 4 of 5 questions." placeholderTextColor={MUTED} />
              </View>
              <View>
                <Text style={cs.formLabel}>Baseline</Text>
                <TextInput style={cs.input} value={draftGoal.baseline} onChangeText={(v) => setDraftGoal((d) => ({ ...d, baseline: v }))} placeholder="Reads at a 1st grade level" placeholderTextColor={MUTED} />
              </View>
              <View>
                <Text style={cs.formLabel}>Target</Text>
                <TextInput style={cs.input} value={draftGoal.target} onChangeText={(v) => setDraftGoal((d) => ({ ...d, target: v }))} placeholder="3rd grade level by end of year" placeholderTextColor={MUTED} />
              </View>
              <View>
                <Text style={cs.formLabel}>Progress</Text>
                <View style={cs.stepper}>
                  <TouchableOpacity style={cs.stepBtn} onPress={() => setDraftGoal((d) => ({ ...d, progress: Math.max(0, (d.progress || 0) - 10) }))} accessibilityRole="button" accessibilityLabel="Decrease progress">
                    <Ionicons name="remove" size={22} color={INK} />
                  </TouchableOpacity>
                  <Text style={cs.stepValue}>{draftGoal.progress || 0}%</Text>
                  <TouchableOpacity style={cs.stepBtn} onPress={() => setDraftGoal((d) => ({ ...d, progress: Math.min(100, (d.progress || 0) + 10) }))} accessibilityRole="button" accessibilityLabel="Increase progress">
                    <Ionicons name="add" size={22} color={INK} />
                  </TouchableOpacity>
                </View>
              </View>
              <View>
                <Text style={cs.formLabel}>School year</Text>
                <TextInput style={cs.input} value={draftGoal.year} onChangeText={(v) => setDraftGoal((d) => ({ ...d, year: v }))} placeholder="2026-2027" placeholderTextColor={MUTED} />
              </View>
              <View>
                <Text style={cs.formLabel}>Notes (optional)</Text>
                <TextInput style={[cs.input, cs.inputArea]} multiline textAlignVertical="top" value={draftGoal.notes} onChangeText={(v) => setDraftGoal((d) => ({ ...d, notes: v }))}
                  placeholder="How it is measured, who tracks it" placeholderTextColor={MUTED} />
              </View>
              <TouchableOpacity style={cs.primaryBtn} onPress={saveGoal} accessibilityRole="button">
                <Text style={cs.primaryBtnText}>Save goal</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ── MEETING ── */}
      <Modal visible={showMeetingModal} transparent animationType="slide" onRequestClose={() => setShowMeetingModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={cs.modalOverlay}>
          <Pressable style={{ flex: 1 }} onPress={() => setShowMeetingModal(false)} accessibilityLabel="Close" />
          <View style={[cs.modalCard, { paddingBottom: insets.bottom + SPACING.lg }]}>
            <View style={cs.modalTitleRow}>
              <Text style={cs.modalTitle} accessibilityRole="header">{editingMeeting ? 'Edit meeting' : 'Log a meeting'}</Text>
              <TouchableOpacity style={cs.menuBtn} onPress={() => setShowMeetingModal(false)} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={MUTED} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={cs.form}>
              <DateField label="Meeting date" value={draftMeeting.date} onChange={(v) => setDraftMeeting((d) => ({ ...d, date: v }))} />
              <View>
                <Text style={cs.formLabel}>Meeting type</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={cs.chipScroll}>
                  {MEETING_TYPES.map((type) => {
                    const on = draftMeeting.type === type;
                    return (
                      <TouchableOpacity key={type} style={[cs.chip, on && cs.chipOn]} onPress={() => setDraftMeeting((d) => ({ ...d, type }))}
                        accessibilityRole="button" accessibilityState={{ selected: on }}>
                        <Text style={[cs.chipText, on && cs.chipTextOn]} numberOfLines={1}>{type}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
              <View>
                <Text style={cs.formLabel}>Who was there (separate with commas)</Text>
                <TextInput style={cs.input} value={draftMeeting.attendees} onChangeText={(v) => setDraftMeeting((d) => ({ ...d, attendees: v }))} placeholder="Mom, Dad, Ms. Smith, Dr. Jones" placeholderTextColor={MUTED} />
              </View>
              <View>
                <Text style={cs.formLabel}>What was discussed</Text>
                <TextInput style={[cs.input, cs.inputArea]} multiline textAlignVertical="top" value={draftMeeting.discussed} onChangeText={(v) => setDraftMeeting((d) => ({ ...d, discussed: v }))} />
              </View>
              <View>
                <Text style={cs.formLabel}>Decisions made</Text>
                <TextInput style={[cs.input, cs.inputArea]} multiline textAlignVertical="top" value={draftMeeting.decisions} onChangeText={(v) => setDraftMeeting((d) => ({ ...d, decisions: v }))} />
              </View>
              <View>
                <Text style={cs.formLabel}>Action items (one per line)</Text>
                <TextInput style={[cs.input, cs.inputArea]} multiline textAlignVertical="top" value={draftMeeting.actions} onChangeText={(v) => setDraftMeeting((d) => ({ ...d, actions: v }))} />
              </View>
              <View>
                <Text style={cs.formLabel}>How did it feel?</Text>
                {MEETING_FEELINGS.map((f) => {
                  const on = draftMeeting.feeling === f.value;
                  return (
                    <TouchableOpacity key={f.value} style={cs.radioRow} onPress={() => setDraftMeeting((d) => ({ ...d, feeling: f.value }))}
                      accessibilityRole="radio" accessibilityState={{ selected: on }}>
                      <View style={[cs.radio, on && cs.radioOn]}>{on && <View style={cs.radioDot} />}</View>
                      <Text style={cs.body}>{FEELINGS[f.value]?.long || f.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <DateField label="Next meeting date, if you have one" value={draftMeeting.nextDate} onChange={(v) => setDraftMeeting((d) => ({ ...d, nextDate: v }))} />
              <TouchableOpacity style={cs.primaryBtn} onPress={saveMeeting} accessibilityRole="button">
                <Text style={cs.primaryBtnText}>Save meeting</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const cs = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },

  // Top bar
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.md, paddingBottom: SPACING.xs, backgroundColor: COLORS.white },
  topBarBack: { flexDirection: 'row', alignItems: 'center', minHeight: 44, minWidth: 104 },
  topBarBackText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: INK, marginLeft: 2 },
  topBarTitle: { flex: 1, textAlign: 'center', fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  topBarAction: { minWidth: 104, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  topBarActionText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: INK },

  // Tabs and chips. Pills never shrink and their text never wraps or truncates.
  tabBar: { backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tabRow: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xs, paddingBottom: SPACING.md, gap: SPACING.sm, alignItems: 'center' },
  pill: { flexShrink: 0, height: 44, paddingHorizontal: SPACING.lg, borderRadius: 22, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: INK, borderColor: INK },
  pillText: { fontSize: FONT_SIZES.base, fontWeight: '600', color: COLORS.text },
  pillTextOn: { color: COLORS.white },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  chipScroll: { gap: SPACING.sm, paddingRight: SPACING.lg },
  chip: { flexShrink: 0, minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: '#F4F0FF', borderColor: INK },
  chipText: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text },
  chipTextOn: { color: INK },

  scroll: { flex: 1 },
  content: { padding: SPACING.xl, gap: SPACING.xl },
  section: { gap: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.md },
  pageHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },

  // Text
  h1: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: COLORS.text },
  h2: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  body: { fontSize: FONT_SIZES.base, lineHeight: 21, color: COLORS.text },
  muted: { fontSize: FONT_SIZES.base, lineHeight: 20, color: MUTED },
  mutedStrong: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: MUTED },
  linkText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: INK },
  linkBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },

  // Next meeting card
  hero: { padding: SPACING.lg, borderRadius: 20, backgroundColor: INK, gap: SPACING.md },
  heroEyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: COLORS.lavender },
  heroTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: COLORS.white },
  heroSub: { marginTop: 4, fontSize: FONT_SIZES.base, lineHeight: 20, color: COLORS.lavender },
  heroPrepRow: { flexDirection: 'row', justifyContent: 'space-between' },
  heroPrepText: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.lavender },
  heroSteps: { flexDirection: 'row', gap: 4, marginTop: 6 },
  heroStep: { flex: 1, height: 6, borderRadius: 3 },
  heroBtn: { minHeight: 48, borderRadius: 14, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  heroBtnText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: INK },

  // Cards and lists
  card: { padding: SPACING.lg, borderRadius: 20, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.md },
  cardQuiet: { backgroundColor: '#F4F2FA' },
  cardTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  listCard: { borderRadius: 20, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' },
  rowRule: { borderTopWidth: 1, borderTopColor: COLORS.border },
  listFooter: { minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  rowSub: { marginTop: 2, fontSize: FONT_SIZES.sm, lineHeight: 18, color: MUTED },
  iconTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },

  // Checklist
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 48, paddingVertical: SPACING.sm, paddingHorizontal: 14 },
  checkBox: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, borderColor: '#8C8CA6', backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { backgroundColor: INK, borderColor: INK },
  checkText: { flex: 1, fontSize: FONT_SIZES.base, lineHeight: 20, color: COLORS.text },
  checkTextDone: { color: MUTED },

  // Tools
  toolGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  toolTile: { width: '48.5%', minHeight: 108, padding: 14, borderRadius: 18, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, justifyContent: 'space-between', gap: 10 },
  toolName: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.text },
  toolSub: { marginTop: 2, fontSize: FONT_SIZES.xs, lineHeight: 16, color: MUTED },

  // Expanders
  expanderHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 52, paddingVertical: 10, paddingHorizontal: 14 },
  expanderTitle: { flex: 1, fontSize: FONT_SIZES.base, lineHeight: 20, fontWeight: '600', color: COLORS.text },
  expanderBody: { paddingHorizontal: 14, paddingBottom: 14, gap: SPACING.md },
  scriptLabel: { fontSize: FONT_SIZES.xs, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: MUTED },

  callout: { padding: 14, borderRadius: 14, gap: 4 },
  calloutLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700' },
  calloutText: { fontSize: FONT_SIZES.sm, lineHeight: 19 },
  infoCard: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.lg, borderRadius: 18, backgroundColor: COLORS.blue },
  infoTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: '#1F4566' },
  infoText: { marginTop: 3, fontSize: FONT_SIZES.sm, lineHeight: 19, color: '#1F4566' },

  // Goals
  goalTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  areaTag: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  areaTagText: { fontSize: FONT_SIZES.xs, fontWeight: '700' },
  menuBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -10, marginRight: -10 },
  goalText: { fontSize: FONT_SIZES.md, lineHeight: 22, fontWeight: '600', color: COLORS.text },
  track: { marginTop: 6, height: 8, borderRadius: 4, backgroundColor: '#ECEAF4', overflow: 'hidden' },
  trackFill: { height: 8, borderRadius: 4 },
  factRow: { flexDirection: 'row', gap: SPACING.sm },
  fact: { flex: 1, padding: 10, borderRadius: 12, backgroundColor: '#F4F2FA' },
  factLabel: { fontSize: 11, fontWeight: '600', color: MUTED },
  factValue: { marginTop: 2, fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text },

  // Meetings
  meetingHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 44 },
  meetingBody: { gap: SPACING.md, paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.border },
  fieldHead: { fontSize: FONT_SIZES.xs, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: MUTED, marginBottom: 4 },
  smallTag: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: '#F4F2FA' },
  smallTagText: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.text },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, marginTop: 2 },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: INK, marginTop: 8 },

  // Letters
  letterRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: 14 },
  letterRowOn: { backgroundColor: '#F4F0FF' },
  letterInput: { minHeight: 220, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bg, fontSize: FONT_SIZES.base, lineHeight: 21, color: COLORS.text, textAlignVertical: 'top' },

  // Empty
  empty: { padding: SPACING.xxl, borderRadius: 18, backgroundColor: COLORS.white, borderWidth: 1, borderStyle: 'dashed', borderColor: COLORS.lavenderAccent, alignItems: 'center', gap: SPACING.sm },
  emptyTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  emptySub: { fontSize: FONT_SIZES.base, lineHeight: 20, color: MUTED, textAlign: 'center' },

  // Buttons
  primaryBtn: { minHeight: 52, borderRadius: 16, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.lg },
  primaryBtnSmall: { minHeight: 46, borderRadius: 14, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.lg },
  primaryBtnText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.white },
  outlineBtn: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: SPACING.lg, borderRadius: 14, borderWidth: 1.5, borderColor: INK, backgroundColor: COLORS.white },
  outlineBtnText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: INK },

  // Sheets and forms
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { maxHeight: '88%', backgroundColor: COLORS.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: SPACING.xl, paddingTop: SPACING.lg },
  modalTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.md },
  modalTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.text },
  form: { gap: SPACING.lg, paddingBottom: SPACING.lg },
  formLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: MUTED, marginBottom: SPACING.sm },
  input: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bg, fontSize: FONT_SIZES.md, color: COLORS.text },
  inputArea: { minHeight: 96, paddingTop: SPACING.md },
  inputInvalid: { borderColor: COLORS.errorText },
  inputError: { marginTop: 4, fontSize: FONT_SIZES.sm, color: COLORS.errorText },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 46 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#8C8CA6', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: INK },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: INK },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  stepBtn: { width: 46, height: 46, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 56, textAlign: 'center', fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.text },
});
