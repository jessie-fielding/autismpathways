/**
 * Talking Points Screen
 *
 * Freemium model:
 *  - Free: first 2 audience types (Diagnostician + School/IEP) + first 5 scripts per audience
 *  - Premium: all 5 audiences + all scripts + pushback responses + follow-up scripts
 */
import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  Alert, Share, Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SPACING, FONT_SIZES } from '../../lib/theme';
import { Ionicons } from '@expo/vector-icons';
import ScreenHeader from '../../components/ScreenHeader';
import { loadChildren, getActiveChildId } from '../../services/childManager';

type IonName = React.ComponentProps<typeof Ionicons>['name'];
import { useIsPremium } from '../../hooks/useIsPremium';
import { useChildChanged } from '../../hooks/useChildChanged';
import {trackPaywallViewed, trackTalkingPointsOpened, logScreenView, useScreenTime} from '../../lib/analytics';

// ── Freemium limits ────────────────────────────────────────────────────────────
const FREE_AUDIENCES   = 2;  // first N audience types unlocked
const FREE_SCRIPTS     = 5;  // first N scripts per audience unlocked

// ── Types ─────────────────────────────────────────────────────────────────────
interface Pushback { objection: string; response: string; }
interface TalkingPoint { script: string; pushbacks?: Pushback[]; }
interface FollowUpStep { title: string; script: string; timing?: string; }
interface AudienceData {
  title: string;
  subtitle: string;
  points: TalkingPoint[];
  followup: FollowUpStep[];
}
interface Profile { childName?: string; childAge?: string; diagnosis?: string; }

// ── Content library ────────────────────────────────────────────────────────────
const TP_CONTENT: Record<string, AudienceData> = {
  diagnostician: {
    title: 'Talking to a Diagnostician',
    subtitle: 'Getting a timely, thorough autism evaluation',
    points: [
      {
        script: "I'm seeking a comprehensive autism evaluation for [CHILD], who is [AGE]. I've observed specific, consistent behaviors over an extended period and I want to document them formally.",
        pushbacks: [
          { objection: '"Kids develop at different rates — this might just be a phase."', response: "I understand development varies, but the patterns I'm seeing have been consistent for over six months across multiple settings — home, school, and public. I'm not asking you to diagnose today. I'm asking for a formal evaluation so we have an accurate picture." },
          { objection: '"They seem fine to me in this office."', response: "That's actually very common with autism — many children can mask in a structured, one-on-one setting. The challenges show up most in unstructured environments, transitions, and sensory-heavy situations. I'd be happy to share my written observations." },
          { objection: '"We have a long waitlist."', response: "I understand you're busy. Can you add [CHILD] to the waitlist today? In the meantime, can you recommend another provider we can pursue in parallel so we're not waiting without options?" },
        ],
      },
      {
        script: "I have written observations documenting [CHILD]'s behavior. May I share these with you now, or submit them in advance so your team can review before our evaluation appointment?",
        pushbacks: [
          { objection: `"We do our own assessment — parental notes aren\'t part of our process."`, response: "I'd like to understand your process better. Research shows parent-reported observations are clinically significant in autism diagnosis. Can you tell me how parent input is factored into your evaluation?" },
        ],
      },
      {
        script: "We're concerned about a potential autism diagnosis. Early identification is important for accessing services — especially school supports and Medicaid-funded therapies. Time matters for [CHILD].",
        pushbacks: [
          { objection: `"A diagnosis isn\'t always necessary to get services."`, response: "In our experience and from what we've researched, many of the most effective services — ABA therapy, certain school accommodations, and waiver programs — require a formal diagnosis. Can you help us understand what [CHILD] could access with and without a diagnosis?" },
        ],
      },
      {
        script: "What specific evaluations will be conducted? I want to make sure the assessment covers speech and language, cognitive, adaptive behavior, and sensory processing — not just a checklist.",
        pushbacks: [
          { objection: '"Our standard evaluation covers everything necessary."', response: "Can you walk me through exactly what's included? I want to make sure we're not missing any domain that could affect [CHILD]'s eligibility for services down the road." },
        ],
      },
      {
        script: "How long will results take, and what happens after? I want to understand the timeline for receiving the written report and what next steps look like for accessing services.",
        pushbacks: [
          { objection: '"It usually takes 6–8 weeks for the report."', response: "Is there any way to expedite that? We're trying to get [CHILD] connected to services before the school year starts, and the report is required for the IEP process." },
        ],
      },
      {
        script: "I'd like to request a copy of all raw test scores and assessments, not just the summary. I want to be able to share the full report with [CHILD]'s school and other providers.",
        pushbacks: [],
      },
      {
        script: "If [CHILD] doesn't meet the full criteria for autism, will you document any related findings — like sensory processing differences, ADHD, or language delays — that could still support service access?",
        pushbacks: [],
      },
    ],
    followup: [
      { title: "Same-day follow-up", timing: "Within 2 hours", script: "Hi, I wanted to follow up on our conversation today about scheduling an evaluation for [CHILD]. Can you confirm I'm on the waitlist and let me know the estimated wait time?" },
      { title: "One-week check-in", timing: "7 days later", script: "Hi, this is [CHILD]'s parent. I'm following up on the evaluation request I submitted last week. I haven't received confirmation yet — can you check the status and let me know where we are in the process?" },
      { title: "Escalation call", timing: "If no response after 2 weeks", script: "I'd like to speak with the clinical director or office manager. I submitted an evaluation request for [CHILD] two weeks ago and haven't received any response. I need to understand what's causing the delay and what I can do to move this forward." },
    ],
  },

  school: {
    title: 'Talking to Your School / IEP Team',
    subtitle: 'Advocating for the right supports and services',
    points: [
      {
        script: "I'm requesting a formal evaluation for [CHILD] under IDEA. I'd like this in writing. Please confirm the date my written request was received, as the 60-day evaluation timeline begins from that date.",
        pushbacks: [
          { objection: '"We can just do a pre-referral intervention first."', response: "I understand the RTI process, but I'm making a formal written request for a special education evaluation under IDEA. The school is required to respond within a specific timeframe regardless of prior interventions. Can you confirm you've received my request?" },
          { objection: '"[CHILD] is doing fine academically."', response: "Academic performance is just one area IDEA considers. I'm concerned about [CHILD]'s social-emotional development, sensory needs, and ability to access the curriculum in a way that doesn't cause significant stress. I'd like the evaluation to cover all areas of suspected disability." },
        ],
      },
      {
        script: "I want to ensure [CHILD]'s IEP goals are specific, measurable, and tied to their present levels of performance. Can we review each goal and confirm how progress will be measured and reported to me?",
        pushbacks: [
          { objection: '"These are standard goals we use for all students at this level."', response: "IEP goals are required to be individualized to [CHILD]'s specific needs and present levels. I'd like to go through each goal and make sure it reflects [CHILD]'s unique profile, not a template." },
        ],
      },
      {
        script: "I'm requesting that [CHILD]'s IEP include a Behavior Support Plan. The behaviors we're seeing are communication-based, and I want to make sure the team is addressing the underlying cause, not just the behavior.",
        pushbacks: [
          { objection: `"The behaviors aren\'t severe enough to warrant a BSP."`, response: "A BSP isn't just for severe behaviors — it's for any behavior that's impeding learning. [CHILD]'s behaviors are impacting their ability to access instruction. I'd like this formally assessed and addressed in the IEP." },
        ],
      },
      {
        script: "I'd like to discuss [CHILD]'s least restrictive environment. I want to understand what supports would allow [CHILD] to be successful in a general education setting before we consider a more restrictive placement.",
        pushbacks: [],
      },
      {
        script: "I'm requesting an independent educational evaluation at the district's expense. I disagree with the school's evaluation findings and I believe an outside evaluator would give us a more complete picture.",
        pushbacks: [
          { objection: `"You\'d need to pay for that yourself."`, response: "Under IDEA, if I disagree with the school's evaluation, I have the right to request an IEE at public expense. I'm formally making that request now. Can you provide me with the district's IEE policy in writing?" },
        ],
      },
      {
        script: "I want all communications about [CHILD]'s IEP documented in writing. Going forward, please follow up any verbal conversations with an email summary so we have a shared record.",
        pushbacks: [],
      },
      {
        script: "I'm invoking my right to an IEP meeting. I'd like to schedule one within the next two weeks to review [CHILD]'s current progress and discuss whether the current services are meeting their needs.",
        pushbacks: [],
      },
    ],
    followup: [
      { title: "Post-meeting summary request", timing: "Within 24 hours", script: "Thank you for today's IEP meeting. Can you please send me a copy of the meeting notes and any documents that were reviewed? I'd also like to confirm the timeline for implementing the updated goals." },
      { title: "Progress check-in", timing: "6 weeks after IEP", script: "Hi, I'm following up on [CHILD]'s IEP goals. I haven't received a progress report yet. Can you tell me how [CHILD] is progressing on each goal and whether any adjustments are needed?" },
      { title: "Escalation to Special Ed Director", timing: "If concerns aren't addressed", script: "I'd like to request a meeting with the Special Education Director. I have unresolved concerns about [CHILD]'s IEP that haven't been addressed at the building level, and I'd like to discuss them with district leadership." },
    ],
  },

  insurance: {
    title: 'Talking to Insurance',
    subtitle: 'Getting coverage for therapies and services',
    points: [
      {
        script: "I'm calling to verify [CHILD]'s benefits for autism-related therapies, specifically ABA, speech, and occupational therapy. Can you confirm coverage details, including deductibles, co-pays, and out-of-pocket maximums?",
        pushbacks: [
          { objection: '"Autism is not a covered diagnosis."', response: "My state has an autism insurance mandate. Can you confirm that you are in compliance with [STATE]'s autism insurance laws? I'd like to speak with a supervisor if you're unable to confirm this." },
          { objection: '"We only cover in-network providers."', response: "Can you provide me with a list of in-network providers for ABA, speech, and occupational therapy in my area? If there are no in-network providers available, what is the process for obtaining an out-of-network exception?" },
        ],
      },
      {
        script: "I'm requesting a copy of [CHILD]'s Explanation of Benefits (EOB) for recent therapy sessions. I want to ensure that claims are being processed correctly and that benefits are being applied as expected.",
        pushbacks: [],
      },
      {
        script: "I'm appealing a denial for [CHILD]'s therapy services. I believe this denial was made in error and I have documentation to support the medical necessity of these services. Can you guide me through the appeals process?",
        pushbacks: [
          { objection: '"You need to submit a written appeal."', response: "I understand. Can you tell me exactly what documentation is required for a written appeal and where I need to send it? Is there a specific form I need to use?" },
        ],
      },
      {
        script: "I'm requesting a single case agreement for an out-of-network provider. This provider offers specialized services that are not available in-network, and I believe it's medically necessary for [CHILD].",
        pushbacks: [],
      },
      {
        script: "What are the requirements for prior authorization for [CHILD]'s ABA therapy? I want to make sure we have all the necessary documentation in place to avoid any delays or denials.",
        pushbacks: [],
      },
      {
        script: "I'm requesting a peer-to-peer review for a denied service. I'd like [CHILD]'s treating physician to speak directly with your medical reviewer to discuss the medical necessity of the service.",
        pushbacks: [],
      },
    ],
    followup: [
      { title: "Follow-up on benefits verification", timing: "Within 24 hours", script: "Hi, I'm following up on my call yesterday regarding [CHILD]'s autism benefits. Can you confirm the information you provided and send me a written summary of benefits?" },
      { title: "Follow-up on appeal", timing: "2 weeks after appeal submission", script: "Hi, I'm following up on the appeal I submitted for [CHILD]'s therapy services two weeks ago. Can you provide an update on the status of the appeal and the expected timeline for a decision?" },
      { title: "Escalation to State Department of Insurance", timing: "If insurance is non-compliant", script: "I'd like to file a complaint with the State Department of Insurance regarding my insurance company's denial of [CHILD]'s autism services. I believe they are not complying with state mandates." },
    ],
  },

  therapist: {
    title: 'Talking to Your Therapist',
    subtitle: 'Maximizing the effectiveness of therapy sessions',
    points: [
      {
        script: "I'd like to discuss [CHILD]'s therapy goals. I want to make sure they are aligned with our family's priorities and that we're seeing measurable progress in key areas.",
        pushbacks: [
          { objection: `"We're already working on these goals."`, response: "I understand, but I'd like to review them in detail. Can you explain how each goal is being addressed in sessions and what progress you're observing?" },
        ],
      },
      {
        script: "What strategies can we implement at home to support [CHILD]'s progress in therapy? I want to ensure consistency between sessions and our home environment.",
        pushbacks: [],
      },
      {
        script: "I'm concerned about [CHILD]'s motivation in therapy. Are there ways we can make sessions more engaging or incorporate [CHILD]'s interests to improve participation?",
        pushbacks: [],
      },
      {
        script: "I'd like to understand the rationale behind the therapy techniques you're using. Can you explain how these methods are supported by research and how they're tailored to [CHILD]'s specific needs?",
        pushbacks: [],
      },
      {
        script: "Can we schedule a regular check-in to discuss [CHILD]'s progress and adjust therapy goals as needed? I want to ensure we're continuously optimizing the therapy plan.",
        pushbacks: [],
      },
      {
        script: "I'm noticing some challenging behaviors at home. Can we discuss how these might be related to [CHILD]'s therapy and what strategies we can use to address them?",
        pushbacks: [],
      },
    ],
    followup: [
      { title: "Therapy progress check-in", timing: "Monthly", script: "Hi, I'm checking in on [CHILD]'s therapy progress. Can we schedule a brief call to discuss how things are going and if any adjustments are needed to the therapy plan?" },
      { title: "Behavior strategy discussion", timing: "As needed", script: "I'd like to discuss some recent challenging behaviors we're seeing at home with [CHILD]. Can we talk about potential strategies to address these in therapy and at home?" },
    ],
  },

  family: {
    title: 'Talking to Family & Friends',
    subtitle: 'Building a supportive network',
    points: [
      {
        script: "[CHILD] has recently been diagnosed with autism. We're still learning a lot, but we wanted to share this with you so you can better understand [CHILD]'s needs and how to best support them.",
        pushbacks: [
          { objection: '"But [CHILD] seems so normal!"', response: "Autism is a spectrum, and it presents differently in everyone. [CHILD]'s autism might not be immediately obvious, but it impacts how they experience the world and interact with others. We're learning to understand their unique perspective." },
          { objection: '"All kids do that."', response: "While some behaviors might seem typical, for [CHILD], these behaviors are part of a larger pattern that impacts their daily life and development. It's not just a phase; it's how their brain is wired." },
          { objection: '"Have you tried [unsolicited advice]?"', response: "We appreciate your suggestions, and we're working closely with professionals who are guiding us. Right now, the most helpful thing you can do is to learn about autism and how it affects [CHILD] specifically." },
        ],
      },
      {
        script: "We're trying to create a consistent and predictable environment for [CHILD]. It would be really helpful if you could follow these routines when you're with them.",
        pushbacks: [],
      },
      {
        script: "[CHILD] communicates differently. Sometimes they might not make eye contact or respond verbally, but they are still listening and understanding. Here are some ways you can interact with them.",
        pushbacks: [],
      },
      {
        script: "We're focusing on [specific skill] with [CHILD] right now. If you could reinforce this when you're together, it would be a huge help.",
        pushbacks: [],
      },
      {
        script: "[CHILD] has some sensory sensitivities. Loud noises or certain textures can be overwhelming for them. We'll try to avoid those situations, and it would be great if you could too.",
        pushbacks: [],
      },
      {
        script: "We might need to leave social gatherings early if [CHILD] gets overwhelmed. Please understand that we're doing what's best for them, and it's not a reflection on you or your event.",
        pushbacks: [],
      },
    ],
    followup: [
      { title: "Share resources", timing: "Ongoing", script: "Here are some resources about autism that we've found helpful. We'd love for you to take a look when you have a moment." },
      { title: "Discuss specific behaviors", timing: "As needed", script: "I wanted to chat about [specific behavior] that [CHILD] exhibited when we were together. Can we talk about how to best respond to that in the future?" },
    ],
  },
};

// ── Main component ────────────────────────────────────────────────────────────
const AUDIENCE_LOOKS: Record<string, { short: string; icon: IonName; tint: string; ink: string }> = {
  diagnostician: { short: 'Diagnostician', icon: 'clipboard-outline',        tint: COLORS.lavender, ink: COLORS.purpleDark },
  school:        { short: 'School',        icon: 'school-outline',           tint: COLORS.yellow,   ink: '#7A6020' },
  insurance:     { short: 'Insurance',     icon: 'shield-checkmark-outline', tint: COLORS.mint,     ink: '#0A7A5A' },
  therapist:     { short: 'Therapist',     icon: 'chatbubbles-outline',      tint: COLORS.peach,    ink: '#9A4A1E' },
  family:        { short: 'Family',        icon: 'home-outline',             tint: COLORS.blue,     ink: '#2C5F8A' },
};
const DEFAULT_LOOK = { short: '', icon: 'chatbubble-outline' as IonName, tint: COLORS.lavender, ink: COLORS.purpleDark };

function ageFromDob(dob?: string): string {
  if (!dob) return '';
  const d = new Date(dob);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  let years = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) years -= 1;
  return years >= 0 && years < 120 ? String(years) : '';
}

export default function TalkingPointsScreen() {
  useScreenTime('talking_points');
  useEffect(() => { logScreenView('talking_points'); trackTalkingPointsOpened(); }, []);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isPremium } = useIsPremium();

  const [selectedAudience, setSelectedAudience] = useState('diagnostician');
  const [expandedPushbacks, setExpandedPushbacks] = useState<Record<string, boolean>>({});
  const [profile, setProfile] = useState<Profile>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    loadProfile();
  }, []));

  useChildChanged(() => { loadProfile(); });

  // The child the family has selected comes first; the older saved profile fills any gaps.
  const loadProfile = async () => {
    try {
      const [kids, activeId, raw, legacy] = await Promise.all([
        loadChildren(), getActiveChildId(),
        AsyncStorage.getItem('profile'), AsyncStorage.getItem('ap_profile'),
      ]);
      const saved = raw ? JSON.parse(raw) : legacy ? JSON.parse(legacy) : {};
      const child = kids.find(c => c.id === activeId) ?? kids[0] ?? null;
      setProfile({
        childName: child?.name || saved?.childName || undefined,
        childAge: ageFromDob(child?.dob) || (saved?.childAge != null ? String(saved.childAge) : undefined),
        diagnosis: child?.diagnosis || saved?.diagnosis || undefined,
      });
    } catch {}
  };

  const currentAudience = TP_CONTENT[selectedAudience];
  const look = AUDIENCE_LOOKS[selectedAudience] ?? DEFAULT_LOOK;

  // Fills in the child's details. With nothing saved, the script still reads naturally.
  const getScript = (script: string) => {
    const age = profile.childAge
      ? (/^\d+$/.test(profile.childAge) ? `${profile.childAge} years old` : profile.childAge)
      : '(age)';
    return script
      .replace(/\[CHILD\]/g, profile.childName || 'my child')
      .replace(/\[AGE\]/g, age)
      .replace(/\[DIAGNOSIS\]/g, profile.diagnosis || 'autism');
  };

  const copyToClipboard = (text: string, key: string) => {
    Clipboard.setStringAsync(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(k => (k === key ? null : k)), 2000);
  };

  const openPaywall = () => { trackPaywallViewed('talking_points'); router.push('/paywall'); };

  const CopyButton = ({ text, id, label }: { text: string; id: string; label: string }) => {
    const done = copiedKey === id;
    return (
      <TouchableOpacity
        style={[styles.copyBtn, done && styles.copyBtnCopied]}
        onPress={() => copyToClipboard(text, id)}
        accessibilityRole="button"
        accessibilityLabel={done ? 'Copied' : label}
      >
        <Ionicons name={done ? 'checkmark' : 'copy-outline'} size={20} color={done ? COLORS.successText : COLORS.purpleDark} />
      </TouchableOpacity>
    );
  };

  const renderPremiumGate = () => (
    <View style={styles.gateCard}>
      <View style={styles.gateIcon}>
        <Ionicons name="lock-open-outline" size={24} color={COLORS.purpleDark} />
      </View>
      <Text style={styles.gateTitle}>Unlock all Talking Points</Text>
      <Text style={styles.gateSub}>
        Go Premium to access all 5 audience types, unlimited scripts, pushback responses, and follow-up plans.
      </Text>
      <TouchableOpacity style={styles.primaryBtn} onPress={openPaywall} accessibilityRole="button">
        <Text style={styles.primaryBtnText}>Go Premium</Text>
      </TouchableOpacity>
    </View>
  );

  const scriptsLocked = !isPremium && selectedAudience !== 'diagnostician' && selectedAudience !== 'school'
    && currentAudience.points.length > FREE_SCRIPTS;

  return (
    <View style={styles.container}>
      <ScreenHeader title="Talking Points" border={false} />
      <LinearGradient
        colors={[COLORS.peachAccent, COLORS.yellowAccent, COLORS.mintAccent, COLORS.blueAccent, COLORS.lavenderAccent]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
        style={styles.rainbow}
      />

      {/* Who are you talking to? Pills scroll sideways so none are ever cut off. */}
      <View style={styles.audienceBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.audienceScroll}
          contentContainerStyle={styles.audienceSelector}
        >
          {Object.keys(TP_CONTENT).map((key, index) => {
            const isLocked = !isPremium && index >= FREE_AUDIENCES;
            const isSelected = selectedAudience === key;
            const l = AUDIENCE_LOOKS[key] ?? { ...DEFAULT_LOOK, short: TP_CONTENT[key].title };
            return (
              <TouchableOpacity
                key={key}
                style={[styles.audienceBtn, isSelected && styles.audienceBtnSelected]}
                onPress={() => (isLocked ? openPaywall() : setSelectedAudience(key))}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={isLocked ? `${l.short}, Premium` : l.short}
              >
                <Ionicons
                  name={isLocked ? 'lock-closed-outline' : l.icon}
                  size={17}
                  color={isSelected ? COLORS.white : isLocked ? COLORS.textMid : COLORS.purpleDark}
                />
                <Text
                  style={[styles.audienceText, isSelected && styles.audienceTextSelected, isLocked && styles.audienceTextLocked]}
                  numberOfLines={1}
                >
                  {l.short}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.scrollViewContent, { paddingBottom: insets.bottom + SPACING.xl }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Audience heading */}
        <View style={styles.heading}>
          <View style={[styles.headingIcon, { backgroundColor: look.tint }]}>
            <Ionicons name={look.icon} size={24} color={look.ink} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.headingTitle}>{currentAudience.title}</Text>
            <Text style={styles.headingSub}>{currentAudience.subtitle}</Text>
          </View>
        </View>

        {/* Scripts */}
        {currentAudience.points.map((point, index) => {
          const scriptText = getScript(point.script);
          const pbKey = `${selectedAudience}-${index}`;
          const pbOpen = !!expandedPushbacks[pbKey];
          return (
            <View key={pbKey} style={styles.pointCard}>
              <View style={styles.pointHeader}>
                <View style={[styles.pointNumber, { backgroundColor: look.tint }]}>
                  <Text style={[styles.pointNumberText, { color: look.ink }]}>{index + 1}</Text>
                </View>
                <Text style={styles.pointScript}>{scriptText}</Text>
                <CopyButton text={scriptText} id={`p-${pbKey}`} label="Copy this script" />
              </View>

              {point.pushbacks && point.pushbacks.length > 0 && (
                <>
                  <TouchableOpacity
                    style={styles.pushbackToggle}
                    onPress={() => setExpandedPushbacks(prev => ({ ...prev, [pbKey]: !prev[pbKey] }))}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: pbOpen }}
                  >
                    <Text style={styles.pushbackToggleText}>
                      {pbOpen ? 'Hide pushback replies' : 'What if they push back?'}
                    </Text>
                    <Ionicons name={pbOpen ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.purpleDark} />
                  </TouchableOpacity>

                  {pbOpen && (
                    <View style={styles.pushbacksWrap}>
                      {point.pushbacks.map((pb, pbIdx) => (
                        <View key={pbIdx} style={[styles.pushbackItem, pbIdx > 0 && styles.pushbackItemBorder]}>
                          <Text style={styles.pushbackObjLabel}>If they say</Text>
                          <Text style={styles.pushbackObjText}>{getScript(pb.objection)}</Text>
                          <Text style={styles.pushbackRespLabel}>You can say</Text>
                          <View style={styles.pushbackRespRow}>
                            <Text style={styles.pushbackRespText}>{getScript(pb.response)}</Text>
                            <CopyButton text={getScript(pb.response)} id={`pb-${pbKey}-${pbIdx}`} label="Copy this reply" />
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                </>
              )}
            </View>
          );
        })}

        {scriptsLocked && renderPremiumGate()}

        {/* Follow-up plans */}
        {currentAudience.followup && currentAudience.followup.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>After the conversation</Text>
            <Text style={styles.sectionSub}>Follow-up steps, with words you can send</Text>

            {!isPremium ? (
              <View style={styles.gateCard}>
                <View style={styles.gateIcon}>
                  <Ionicons name="calendar-outline" size={24} color={COLORS.purpleDark} />
                </View>
                <Text style={styles.gateTitle}>Unlock follow-up plans</Text>
                <Text style={styles.gateSub}>
                  Go Premium to access detailed follow-up plans for every audience, ensuring you never miss a step.
                </Text>
                <TouchableOpacity style={styles.primaryBtn} onPress={openPaywall} accessibilityRole="button">
                  <Text style={styles.primaryBtnText}>Go Premium</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.followupCard}>
                {currentAudience.followup.map((step, index) => (
                  <View key={index} style={[styles.followupItem, index > 0 && styles.followupItemBorder]}>
                    <View style={styles.followupTop}>
                      <View style={styles.followupStep}><Text style={styles.followupStepText}>{index + 1}</Text></View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.followupTitle}>{step.title}</Text>
                        {!!step.timing && <Text style={styles.followupTiming}>{step.timing}</Text>}
                      </View>
                      <CopyButton text={getScript(step.script)} id={`f-${selectedAudience}-${index}`} label="Copy this message" />
                    </View>
                    <Text style={styles.followupScript}>{getScript(step.script)}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  rainbow: { height: 4 },

  // Audience pills
  audienceBar: { backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  audienceScroll: { flexGrow: 0 },
  audienceSelector: { paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md, gap: SPACING.sm, alignItems: 'center' },
  audienceBtn: {
    flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 6,
    minHeight: 44, paddingHorizontal: SPACING.lg, borderRadius: 22,
    borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white,
  },
  audienceBtnSelected: { backgroundColor: COLORS.purpleDark, borderColor: COLORS.purpleDark },
  audienceText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.text },
  audienceTextSelected: { color: COLORS.white },
  audienceTextLocked: { color: COLORS.textMid },

  scrollView: { flex: 1 },
  scrollViewContent: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl },

  heading: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.lg },
  headingIcon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  headingTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: COLORS.text },
  headingSub: { fontSize: FONT_SIZES.base, color: COLORS.textMid, marginTop: 2, lineHeight: 20 },

  // Script cards
  pointCard: {
    backgroundColor: COLORS.white, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border,
    marginBottom: SPACING.md, overflow: 'hidden',
  },
  pointHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md, padding: SPACING.lg },
  pointNumber: {
    width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 1,
  },
  pointNumberText: { fontSize: FONT_SIZES.sm, fontWeight: '800' },
  pointScript: { flex: 1, fontSize: FONT_SIZES.md, color: COLORS.text, lineHeight: 23 },
  copyBtn: {
    width: 44, height: 44, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  copyBtnCopied: { backgroundColor: COLORS.successBg, borderColor: COLORS.successBorder },

  // Pushbacks
  pushbackToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    minHeight: 48, paddingHorizontal: SPACING.lg, borderTopWidth: 1, borderTopColor: COLORS.border,
  },
  pushbackToggleText: { fontSize: FONT_SIZES.base, fontWeight: '700', color: COLORS.purpleDark },
  pushbacksWrap: { borderTopWidth: 1, borderTopColor: COLORS.border, backgroundColor: COLORS.bg },
  pushbackItem: { padding: SPACING.lg },
  pushbackItemBorder: { borderTopWidth: 1, borderTopColor: COLORS.border },
  pushbackObjLabel: { fontSize: FONT_SIZES.xs, fontWeight: '700', color: COLORS.textMid, marginBottom: 3 },
  pushbackObjText: { fontSize: FONT_SIZES.base, fontStyle: 'italic', color: COLORS.textMid, lineHeight: 20, marginBottom: SPACING.md },
  pushbackRespLabel: { fontSize: FONT_SIZES.xs, fontWeight: '700', color: COLORS.purpleDark, marginBottom: 3 },
  pushbackRespRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md },
  pushbackRespText: { flex: 1, fontSize: FONT_SIZES.base, color: COLORS.text, lineHeight: 21 },

  // Sections
  section: { marginTop: SPACING.lg },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  sectionSub: { fontSize: FONT_SIZES.base, color: COLORS.textMid, marginTop: 2, marginBottom: SPACING.md },

  // Premium
  gateCard: {
    backgroundColor: COLORS.white, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border,
    padding: SPACING.xl, alignItems: 'center', marginBottom: SPACING.md,
  },
  gateIcon: {
    width: 52, height: 52, borderRadius: 16, backgroundColor: COLORS.lavender,
    alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.md,
  },
  gateTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginBottom: SPACING.xs, textAlign: 'center' },
  gateSub: { fontSize: FONT_SIZES.base, color: COLORS.textMid, textAlign: 'center', lineHeight: 21, marginBottom: SPACING.lg },
  primaryBtn: {
    minHeight: 52, alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center',
    borderRadius: 16, backgroundColor: COLORS.purpleDark, paddingHorizontal: SPACING.xl,
  },
  primaryBtnText: { color: COLORS.white, fontWeight: '700', fontSize: FONT_SIZES.md },

  // Follow-up
  followupCard: {
    backgroundColor: COLORS.white, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden',
  },
  followupItem: { padding: SPACING.lg },
  followupItemBorder: { borderTopWidth: 1, borderTopColor: COLORS.border },
  followupTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.md },
  followupStep: {
    width: 30, height: 30, borderRadius: 10, backgroundColor: COLORS.lavender,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  followupStepText: { fontSize: FONT_SIZES.sm, fontWeight: '800', color: COLORS.purpleDark },
  followupTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text },
  followupTiming: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: '#0A7A5A', marginTop: 2 },
  followupScript: {
    fontSize: FONT_SIZES.base, color: COLORS.text, lineHeight: 21,
    backgroundColor: COLORS.bg, borderRadius: 14, padding: SPACING.md,
  },
});
