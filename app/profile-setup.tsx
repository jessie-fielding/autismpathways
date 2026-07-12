/**
 * Tell Us About Your Family / Tell Us About You
 *
 * Optional onboarding screen — collects parent/provider info.
 * When "Provider" is selected as role, the form dynamically switches to
 * provider-specific fields (specialty chips, "What brings you here?" chips)
 * and hides the family/child sections.
 * All fields are optional. Skippable. Warm, low-pressure tone.
 *
 * Flow: create-account → profile-setup → onboarding
 */
import React, { useState, useCallback, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView,
  KeyboardAvoidingView, Platform, StyleSheet, Image, Alert,
  Modal, FlatList, Switch,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, SPACING, FONT_SIZES, RADIUS, SHADOWS } from '../lib/theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { storage } from '../services/storage';
import { addChild, setActiveChildId, loadChildren } from '../services/childManager';
import { scheduleBackup } from '../services/cloudSync';
import { uploadProviderLogo, registerProviderProfile } from '../services/api';
import { logEvent } from '../lib/analytics';
import CityCountyAutocomplete from '../components/CityCountyAutocomplete';
import { getValidToken } from '../services/useAuth';

const LOGO_API_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

const AVATAR_EMOJIS = [
  '🦋', '🌈', '🦄', '🐻',
  '⭐', '🎨', '🚀', '🦁',
  '🐬', '🌸', '🎯', '⚡',
];

// Journey / concern options — drive dashboard personalisation (parent/caregiver)
const JOURNEY_OPTIONS = [
  { id: 'diagnosis',   icon: '🔍', label: 'Getting a Diagnosis',      sub: 'Evaluations, waitlists & next steps' },
  { id: 'medicaid',   icon: '💳', label: 'Medicaid / Insurance',       sub: 'Applying, appealing, or understanding coverage' },
  { id: 'waivers',    icon: '🛡️', label: 'Waiver Programs',            sub: 'HCBS, DD waivers, and state programs' },
  { id: 'school',     icon: '🏫', label: 'IEP / School Support',       sub: 'IEP meetings, 504 plans, and school rights' },
  { id: 'behavior',   icon: '🧠', label: 'Behavior & Daily Life',      sub: 'Meltdowns, routines, sensory needs' },
  { id: 'speech',     icon: '🗣️', label: 'Speech & Communication',     sub: 'AAC, speech therapy, and language goals' },
  { id: 'sensory',    icon: '🌊', label: 'Sensory Processing',         sub: 'OT, sensory diets, and environment' },
  { id: 'sleep',      icon: '🌙', label: 'Sleep Challenges',           sub: 'Sleep studies, melatonin, bedtime routines' },
  { id: 'transition', icon: '🎓', label: 'Transition to Adulthood',    sub: 'Adult services, employment, housing' },
  { id: 'family',     icon: '❤️', label: 'Family & Self-Care',         sub: 'Sibling support, caregiver burnout, community' },
  { id: 'profound',   icon: '🆘', label: 'Profound Autism or Extreme Behaviors', sub: 'Severe behaviors, crisis support & specialized programs', featured: true },
];

// Provider "What brings you here?" options
const PROVIDER_REASONS = [
  { id: 'resources',     label: 'Finding resources for patients' },
  { id: 'research',      label: 'Staying current on research' },
  { id: 'connecting',    label: 'Connecting with families' },
  { id: 'iep',           label: 'IEP & school advocacy' },
  { id: 'waivers',       label: 'Waiver navigation' },
  { id: 'professional',  label: 'Professional development' },
];

// Provider specialty chips
const PROVIDER_SPECIALTIES = [
  'ABA Therapy',
  'Speech & Language',
  'Occupational Therapy (OT)',
  'Physical Therapy (PT)',
  'Behavioral Health',
  'Pediatrician',
  'Psychologist / Neuropsychologist',
  'BCBA',
  'Social Worker',
  'Educator / Special Ed',
  'Advocacy',
  'Non-Profit / Support Services',
  'Transition Services',
  'Respite Care',
  'Telehealth',
  'Other',
];

const RELATIONSHIPS = [
  'Parent', 'Guardian', 'Caregiver', 'Grandparent',
  'Foster Parent', 'Provider', 'Therapist', 'Teacher', 'Other',
];

const STATES = [
  'National (Serves All States)',
  'Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut',
  'Delaware','Florida','Georgia','Hawaii','Idaho','Illinois','Indiana','Iowa',
  'Kansas','Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan',
  'Minnesota','Mississippi','Missouri','Montana','Nebraska','Nevada',
  'New Hampshire','New Jersey','New Mexico','New York','North Carolina',
  'North Dakota','Ohio','Oklahoma','Oregon','Pennsylvania','Rhode Island',
  'South Carolina','South Dakota','Tennessee','Texas','Utah','Vermont',
  'Virginia','Washington','West Virginia','Wisconsin','Wyoming',
];

interface ChildForm {
  name: string;
  age: string;
  emoji: string;
  photoUri: string | null;
}

function makeChild(): ChildForm {
  return { name: '', age: '', emoji: '', photoUri: null };
}

export default function ProfileSetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // Parent / user info
  const [parentName, setParentName]       = useState('');
  const [relationship, setRelationship]   = useState('');
  const [state, setState]                 = useState('');
  const [county, setCounty]               = useState('');

  // Provider-specific
  const [providerTitle, setProviderTitle]         = useState('');
  const [providerFirstName, setProviderFirstName] = useState('');
  const [providerLastName, setProviderLastName]   = useState('');
  const [providerSpecialty, setProviderSpecialty] = useState('');
  const [providerReasons, setProviderReasons]     = useState<string[]>([]);
  const [practiceName, setPracticeName]           = useState('');
  const [practiceAddress, setPracticeAddress]     = useState('');
  const [providerPhone, setProviderPhone]         = useState('');
  const [providerWebsite, setProviderWebsite]     = useState('');
  const [providerBio, setProviderBio]             = useState('');
  const [providerTags, setProviderTags]           = useState('');
  const [providerHours, setProviderHours]         = useState('');
  const [providerAges, setProviderAges]           = useState('');
  const [providerLanguages, setProviderLanguages] = useState('');
  const [providerInsurances, setProviderInsurances] = useState('');
  const [providerLogo, setProviderLogo]           = useState('');
  const [logoUploading, setLogoUploading]         = useState(false);

  const pickLogo = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') { Alert.alert('Permission needed', 'Please allow photo access to add your logo.'); return; }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: true, aspect: [1, 1], quality: 0.7 });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setLogoUploading(true);
      const mimeType = asset.mimeType || 'image/jpeg';
      const url = await uploadProviderLogo(asset.uri, mimeType);
      if (url) setProviderLogo(url);
      else Alert.alert('Upload failed', 'Could not upload your logo. Please try again.');
    } catch {
      Alert.alert('Upload failed', 'Could not upload your logo. Please try again.');
    } finally {
      setLogoUploading(false);
    }
  };
  const [acceptingNew, setAcceptingNew]           = useState(true);
  const [telehealth, setTelehealth]               = useState(false);
  // Verification
  const [npiNumber, setNpiNumber]                 = useState('');
  const [credentialPhotoUri, setCredentialPhotoUri] = useState<string | null>(null);
  const [orgWebsite, setOrgWebsite]               = useState('');
  // 'browse' = Browse Only, 'connect' = Open to Connections
  const [providerVisibility, setProviderVisibility] = useState<'browse' | 'connect'>('browse');
  const [medicaidAccepted, setMedicaidAccepted] = useState(false);

  // Pre-load existing profile data when opened from Settings (update mode)
  useEffect(() => {
    (async () => {
      const raw = await AsyncStorage.getItem('profile');
      if (!raw) return;
      try {
        const p = JSON.parse(raw);
        if (p.parentName) setParentName(p.parentName);
        if (p.relationship) setRelationship(p.relationship);
        else if (p.isProvider) setRelationship('Provider');
        if (p.state) setState(p.state);
        if (p.county) setCounty(p.county);
        if (p.providerTitle) setProviderTitle(p.providerTitle);
        if (p.providerFirstName) setProviderFirstName(p.providerFirstName);
        if (p.providerLastName) setProviderLastName(p.providerLastName);
        if (p.providerSpecialty) setProviderSpecialty(p.providerSpecialty);
        if (p.providerReasons) setProviderReasons(p.providerReasons);
        if (p.practiceName) setPracticeName(p.practiceName);
        if (p.practiceAddress) setPracticeAddress(p.practiceAddress);
        if (p.providerVisibility) setProviderVisibility(p.providerVisibility);
        if (p.medicaidAccepted !== undefined) setMedicaidAccepted(!!p.medicaidAccepted);
        if (p.providerPhone) setProviderPhone(p.providerPhone);
        if (p.providerWebsite) setProviderWebsite(p.providerWebsite);
        if (p.providerBio) setProviderBio(p.providerBio);
        if (p.providerTags) setProviderTags(p.providerTags);
        if (p.providerHours) setProviderHours(p.providerHours);
        if (p.providerAges) setProviderAges(p.providerAges);
        if (p.providerLanguages) setProviderLanguages(p.providerLanguages);
        if (p.providerInsurances) setProviderInsurances(p.providerInsurances);
        if (p.providerLogo) setProviderLogo(p.providerLogo);
        if (p.acceptingNew !== undefined) setAcceptingNew(!!p.acceptingNew);
        if (p.telehealth !== undefined) setTelehealth(!!p.telehealth);
        if (p.npiNumber) setNpiNumber(p.npiNumber);
        if (p.orgWebsite) setOrgWebsite(p.orgWebsite);
        if (p.credentialPhotoUri) setCredentialPhotoUri(p.credentialPhotoUri);
        if (p.concerns) setSelectedJourneys(p.concerns);
      } catch {}
    })();
  }, []);
  const toggleProviderReason = (id: string) => {
    setProviderReasons((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]
    );
  };

  // Journey / priorities (parent mode)
  const [selectedJourneys, setSelectedJourneys] = useState<string[]>([]);
  const toggleJourney = (id: string) => {
    setSelectedJourneys((prev) =>
      prev.includes(id) ? prev.filter((j) => j !== id) : [...prev, id]
    );
  };

  // Dynamic children (parent mode)
  const [childCount, setChildCount]       = useState(1);
  const [children, setChildren]           = useState<ChildForm[]>([makeChild()]);

  const [loading, setLoading]             = useState(false);
  const [showRelPicker, setShowRelPicker] = useState(false);
  const [showStatePicker, setShowStatePicker] = useState(false);
  const [showCountyPicker, setShowCountyPicker] = useState(false);
  const [countySearch, setCountySearch] = useState('');

  // Derived: is this a provider?
  const isProvider = relationship === 'Provider';

  // County list derived from selected state (uses waiver-data.json)
  const countyOptions = React.useMemo(() => {
    if (!state) return [];
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const waiverData = require('../data/waiver-data.json') as Record<string, { stateName?: string; counties: Record<string, { countyDisplay: string }> }>;
      // Support both abbreviation ("CO") and full name ("Colorado")
      const stateKey = Object.keys(waiverData).find(
        (k) => k.toLowerCase() === state.toLowerCase() ||
               waiverData[k]?.stateName?.toLowerCase() === state.toLowerCase()
      );
      const stateData = stateKey ? waiverData[stateKey] : null;
      if (!stateData?.counties) return [];
      return Object.values(stateData.counties)
        .map((c) => c.countyDisplay)
        .sort((a, b) => a.localeCompare(b));
    } catch { return []; }
  }, [state]);

  const filteredCounties = React.useMemo(() => {
    if (!countySearch.trim()) return countyOptions;
    return countyOptions.filter((c) => c.toLowerCase().includes(countySearch.toLowerCase()));
  }, [countyOptions, countySearch]);

  // Adjust children array when count changes
  const handleChildCountChange = (count: number) => {
    setChildCount(count);
    setChildren((prev) => {
      if (count > prev.length) {
        return [...prev, ...Array.from({ length: count - prev.length }, makeChild)];
      }
      return prev.slice(0, count);
    });
  };

  const updateChild = useCallback((index: number, patch: Partial<ChildForm>) => {
    setChildren((prev) => prev.map((c, i) => i === index ? { ...c, ...patch } : c));
  }, []);

  const pickPhoto = useCallback(async (index: number) => {
    Alert.alert(
      "Child's Photo",
      'Choose how to add a photo',
      [
        {
          text: 'Take Photo',
          onPress: async () => {
            const { status } = await ImagePicker.requestCameraPermissionsAsync();
            if (status !== 'granted') {
              Alert.alert('Permission needed', 'Camera access is required to take a photo.');
              return;
            }
            const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.7 });
            if (!result.canceled && result.assets[0]) {
              updateChild(index, { photoUri: result.assets[0].uri, emoji: '' });
            }
          },
        },
        {
          text: 'Choose from Library',
          onPress: async () => {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (status !== 'granted') {
              Alert.alert('Permission needed', 'Photo library access is required.');
              return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.7 });
            if (!result.canceled && result.assets[0]) {
              updateChild(index, { photoUri: result.assets[0].uri, emoji: '' });
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }, [updateChild]);

  const seedDefaults = async () => {
    await storage.setPathway('medicaid', { title: 'Medicaid Pathway', currentStep: 1, totalSteps: 8, progress: 12.5 });
    await storage.setPathway('diagnosis', { title: 'Diagnosis Pathway', currentStep: 1, totalSteps: 6, progress: 16.7 });
    await storage.setTasks([
      { id: 1, title: 'Verify contact info with waiver office', completed: false },
      { id: 2, title: 'Submit annual waiver check-in', completed: false },
      { id: 3, title: 'Complete the ICD support quiz', completed: false },
    ]);
  };

  const handleSave = async () => {
    setLoading(true);
    try {
      if (isProvider) {
        // Save provider profile
        const existingOnboarding = await AsyncStorage.getItem('ap_onboarding_complete');
        const isUpdate = existingOnboarding === 'true';
        await storage.setProfile({
          parentName: parentName.trim() || null,
          relationship: 'Provider',
          state: state || null,
          county: county.trim() || null,
          isProvider: true,
          providerTitle: providerTitle.trim() || null,
          providerFirstName: providerFirstName.trim() || null,
          providerLastName: providerLastName.trim() || null,
          providerSpecialty: providerSpecialty || null,
          providerReasons: providerReasons.length > 0 ? providerReasons : null,
          practiceName: practiceName.trim() || null,
          practiceAddress: practiceAddress.trim() || null,
          providerVisibility,
          medicaidAccepted,
          providerPhone: providerPhone.trim() || null,
          providerWebsite: providerWebsite.trim() || null,
          providerBio: providerBio.trim() || null,
          providerTags: providerTags.trim() || null,
          providerHours: providerHours.trim() || null,
          providerAges: providerAges.trim() || null,
          providerLanguages: providerLanguages.trim() || null,
          providerInsurances: providerInsurances.trim() || null,
          providerLogo: providerLogo || null,
          acceptingNew,
          telehealth,
          npiNumber: npiNumber.trim() || null,
          orgWebsite: orgWebsite.trim() || null,
          credentialPhotoUri: credentialPhotoUri || null,
          verificationStatus: (npiNumber.trim() || orgWebsite.trim() || credentialPhotoUri) ? 'pending' : 'unverified',
          createdAt: new Date().toISOString(),
        });

        // Push the profile straight to the live directory backend so edits (and
        // the logo) show up immediately — previously this only synced via the
        // provider dashboard, so profile-setup edits never reached the directory.
        const nameParts = [providerTitle.trim(), providerFirstName.trim(), providerLastName.trim()].filter(Boolean);
        const displayName = nameParts.length > 0 ? nameParts.join(' ') : (parentName.trim() || 'Provider');
        try {
          await registerProviderProfile({
            providerName: displayName,
            practiceName: practiceName.trim() || null,
            specialty: providerSpecialty || 'General',
            state: state || null,
            county: county.trim() || null,
            phone: providerPhone.trim() || null,
            website: providerWebsite.trim() || null,
            logoUrl: providerLogo || null,
            bio: providerBio.trim() || null,
            tags: providerTags.trim()
              ? providerTags.split(',').map((t) => t.trim()).filter(Boolean)
              : (providerReasons || []),
            hoursText: providerHours.trim() || null,
            agesServed: providerAges.trim() || null,
            languages: providerLanguages.trim() ? providerLanguages.split(',').map((s) => s.trim()).filter(Boolean) : [],
            insurances: providerInsurances.trim() ? providerInsurances.split(',').map((s) => s.trim()).filter(Boolean) : [],
            openToConnect: providerVisibility === 'connect',
            acceptingNew: acceptingNew !== undefined ? !!acceptingNew : true,
            medicaidAccepted: !!medicaidAccepted,
            telehealth: !!telehealth,
            npiNumber: npiNumber.trim() || null,
          });
        } catch { /* local save already succeeded; directory sync is best-effort */ }
        logEvent('provider_listing_saved', {
          has_logo: !!providerLogo,
          open_to_connect: providerVisibility === 'connect',
          has_bio: !!providerBio.trim(),
        });

        // Store provider flag and visibility for routing + badge
        await AsyncStorage.setItem('ap_is_provider', 'true');
        await AsyncStorage.setItem('ap_provider_visibility', providerVisibility);
        if (providerVisibility === 'connect') {
          // Flag for On the App! badge — admin will review and activate listing
          await AsyncStorage.setItem('ap_provider_connect_requested', 'true');
        }
        // Schedule cloud backup so provider data is saved
        const userId = await AsyncStorage.getItem('authUserEmail');
        if (userId) scheduleBackup(userId);
        // If updating (onboarding already done), go back to settings; otherwise go to onboarding
        if (isUpdate) {
          router.back();
        } else {
          router.replace('/onboarding');
        }
      } else {
        // Save parent profile using first child's info for legacy compat
        const firstChild = children[0];
        await storage.setProfile({
          parentName: parentName.trim() || null,
          relationship: relationship || null,
          state: state || null,
          county: county.trim() || null,
          childName: firstChild.name.trim() || null,
          childAge: firstChild.age ? parseInt(firstChild.age) : null,
          concerns: selectedJourneys.length > 0 ? selectedJourneys : null,
          isProvider: false,
          createdAt: new Date().toISOString(),
        });

        // Add all children to the child manager
        const existingChildren = await loadChildren();
        if (existingChildren.length === 0) {
          let firstChildId: string | null = null;
          for (let i = 0; i < children.length; i++) {
            const c = children[i];
            const name = c.name.trim() || `Child ${i + 1}`;
            const avatarValue = c.photoUri || c.emoji || name.slice(0, 2).toUpperCase();
            const newChild = await addChild({ name, avatar: avatarValue });
            if (i === 0) firstChildId = newChild.id;
          }
          if (firstChildId) await setActiveChildId(firstChildId);
        }

        // Clear any stale provider flags so parent accounts don't get routed to provider dashboard
        await AsyncStorage.multiRemove([
          'ap_is_provider',
          'ap_provider_visibility',
          'ap_provider_connect_requested',
        ]);

        await seedDefaults();
        // Schedule cloud backup so parent/child data is saved
        const userId = await AsyncStorage.getItem('authUserEmail');
        if (userId) scheduleBackup(userId);
        router.replace('/onboarding');
      }
    } catch (err) {
      console.error('Failed to save profile:', err);
      Alert.alert('Error', 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSkip = async () => {
    try { await seedDefaults(); } catch {}
    router.replace('/onboarding');
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: COLORS.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + SPACING.sm }]}>
        <Text style={styles.headerTitle}>
          {isProvider ? 'Tell Us About You' : 'Tell Us About Your Family'}
        </Text>
        <Text style={styles.headerSub}>Everything here is optional — share only what you're comfortable with 💜</Text>
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 80 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* About You */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>About You</Text>
          <Text style={styles.sectionSub}>We'll use this to personalise your experience</Text>
          <Text style={styles.label}>Your Name or Nickname</Text>
          <TextInput style={styles.input} placeholder="Whatever you'd like us to call you" placeholderTextColor={COLORS.textLight} value={parentName} onChangeText={setParentName} autoCapitalize="words" />
          <Text style={styles.label}>Your Role</Text>
          <TouchableOpacity style={styles.picker} onPress={() => setShowRelPicker(true)} activeOpacity={0.8}>
            <Text style={[styles.pickerText, !relationship && styles.pickerPlaceholder]}>{relationship || 'Parent, Guardian, Caregiver…'}</Text>
            <Text style={styles.pickerChevron}>›</Text>
          </TouchableOpacity>
          <Text style={styles.label}>State</Text>
          <TouchableOpacity style={styles.picker} onPress={() => setShowStatePicker(true)} activeOpacity={0.8}>
            <Text style={[styles.pickerText, !state && styles.pickerPlaceholder]}>{state || 'Select your state'}</Text>
            <Text style={styles.pickerChevron}>›</Text>
          </TouchableOpacity>
          <Text style={styles.label}>City / County</Text>
          {countyOptions.length > 0 ? (
            <TouchableOpacity style={styles.picker} onPress={() => { setCountySearch(''); setShowCountyPicker(true); }} activeOpacity={0.8}>
              <Text style={[styles.pickerText, !county && styles.pickerPlaceholder]}>{county || 'Select your county'}</Text>
              <Text style={styles.pickerChevron}>›</Text>
            </TouchableOpacity>
          ) : (
            <TextInput
              style={styles.input}
              value={county}
              onChangeText={setCounty}
              placeholder="e.g. Franklin County or Columbus"
              placeholderTextColor={COLORS.textLight}
              autoCapitalize="words"
            />
          )}
        </View>

        {/* ── PROVIDER MODE: Specialty + Practice + Visibility ── */}
        {isProvider && (
          <>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Your Name</Text>
              <Text style={styles.sectionSub}>How you’ll appear to families in the directory</Text>
              <Text style={styles.label}>Title (optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Dr., BCBA, LCSW"
                placeholderTextColor={COLORS.textLight}
                value={providerTitle}
                onChangeText={setProviderTitle}
                autoCapitalize="words"
              />
              <View style={{ flexDirection: 'row', gap: SPACING.sm }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>First Name</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="First"
                    placeholderTextColor={COLORS.textLight}
                    value={providerFirstName}
                    onChangeText={setProviderFirstName}
                    autoCapitalize="words"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Last Name</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Last"
                    placeholderTextColor={COLORS.textLight}
                    value={providerLastName}
                    onChangeText={setProviderLastName}
                    autoCapitalize="words"
                  />
                </View>
              </View>
            </View>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Your Specialty</Text>
              <Text style={styles.sectionSub}>Helps us show the most relevant resources</Text>
              <View style={styles.chipWrap}>
                {PROVIDER_SPECIALTIES.map((spec) => {
                  const selected = providerSpecialty === spec;
                  return (
                    <TouchableOpacity
                      key={spec}
                      style={[styles.chip, selected && styles.chipSelected]}
                      onPress={() => setProviderSpecialty(selected ? '' : spec)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{spec}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Your Practice</Text>
              <Text style={styles.sectionSub}>Optional — only needed if you want to appear in the directory</Text>
              <Text style={styles.label}>Practice Logo</Text>
              <TouchableOpacity
                onPress={pickLogo}
                activeOpacity={0.8}
                disabled={logoUploading}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: COLORS.bg, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.lavenderAccent, padding: SPACING.md, marginBottom: SPACING.md }}
              >
                {providerLogo ? (
                  <Image source={{ uri: providerLogo }} style={{ width: 64, height: 64, borderRadius: 14, backgroundColor: COLORS.white }} />
                ) : (
                  <View style={{ width: 64, height: 64, borderRadius: 14, backgroundColor: COLORS.lavender, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontSize: 30, color: COLORS.purple, fontWeight: '300' }}>＋</Text>
                  </View>
                )}
                <Text style={{ flex: 1, fontSize: FONT_SIZES.sm, color: COLORS.textMid, fontWeight: '600' }}>
                  {logoUploading ? 'Uploading…' : (providerLogo ? 'Tap to change your logo' : 'Add your practice logo — a square image works best')}
                </Text>
              </TouchableOpacity>
              <Text style={styles.label}>Practice or Organization Name</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Bright Futures Therapy"
                placeholderTextColor={COLORS.textLight}
                value={practiceName}
                onChangeText={setPracticeName}
                autoCapitalize="words"
              />
              <Text style={styles.label}>Practice Address (optional)</Text>
              <CityCountyAutocomplete
                value={practiceAddress}
                onChangeText={setPracticeAddress}
                onSelect={({ address, city, county: selCounty, state: selState }) => {
                  setPracticeAddress(address || '');
                  // Auto-fill state and county from the selected address if not already set
                  if (selState && !state) setState(selState);
                  if (selCounty && !county) setCounty(selCounty + ' County');
                }}
                placeholder="Start typing your practice address…"
              />
              <Text style={styles.label}>Phone Number</Text>
              <TextInput
                style={styles.input}
                placeholder="(555) 000-0000"
                placeholderTextColor={COLORS.textLight}
                value={providerPhone}
                onChangeText={setProviderPhone}
                keyboardType="phone-pad"
                autoComplete="tel"
              />
              <Text style={styles.label}>Website</Text>
              <TextInput
                style={styles.input}
                placeholder="https://yourpractice.com"
                placeholderTextColor={COLORS.textLight}
                value={providerWebsite}
                onChangeText={setProviderWebsite}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Text style={styles.label}>About Your Practice</Text>
              <TextInput
                style={[styles.input, { height: 100, textAlignVertical: 'top' }]}
                placeholder="Describe your practice, who you serve, and what makes you unique…"
                placeholderTextColor={COLORS.textLight}
                value={providerBio}
                onChangeText={setProviderBio}
                multiline
                maxLength={500}
              />
              <Text style={styles.label}>Ages Served</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 18 months – adult"
                placeholderTextColor={COLORS.textLight}
                value={providerAges}
                onChangeText={setProviderAges}
              />
              <Text style={styles.label}>Hours</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Mon–Fri, 8am–5pm"
                placeholderTextColor={COLORS.textLight}
                value={providerHours}
                onChangeText={setProviderHours}
              />
              <Text style={styles.label}>Insurances Accepted (comma-separated)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Medicaid, Aetna, BCBS, Private pay"
                placeholderTextColor={COLORS.textLight}
                value={providerInsurances}
                onChangeText={setProviderInsurances}
                autoCapitalize="words"
              />
              <Text style={styles.label}>Languages (comma-separated)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. English, Spanish, ASL"
                placeholderTextColor={COLORS.textLight}
                value={providerLanguages}
                onChangeText={setProviderLanguages}
                autoCapitalize="words"
              />
              <Text style={styles.label}>Tags (comma-separated)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Children, Telehealth, In-home ABA"
                placeholderTextColor={COLORS.textLight}
                value={providerTags}
                onChangeText={setProviderTags}
                autoCapitalize="words"
              />
              {/* Toggles */}
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Currently Accepting</Text>
                  <Text style={styles.toggleSub}>Show families you have openings</Text>
                </View>
                <Switch
                  value={acceptingNew}
                  onValueChange={setAcceptingNew}
                  trackColor={{ false: COLORS.border, true: COLORS.teal }}
                  thumbColor="#fff"
                />
              </View>
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Telehealth Available</Text>
                  <Text style={styles.toggleSub}>You offer virtual appointments</Text>
                </View>
                <Switch
                  value={telehealth}
                  onValueChange={setTelehealth}
                  trackColor={{ false: COLORS.border, true: COLORS.teal }}
                  thumbColor="#fff"
                />
              </View>
              {/* Medicaid toggle */}
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Medicaid Accepted</Text>
                  <Text style={styles.toggleSub}>Show families you accept Medicaid</Text>
                </View>
                <Switch
                  value={medicaidAccepted}
                  onValueChange={setMedicaidAccepted}
                  trackColor={{ false: COLORS.border, true: COLORS.teal }}
                  thumbColor={medicaidAccepted ? '#fff' : '#fff'}
                />
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>How do you want to show up? 💜</Text>
              <Text style={styles.sectionSub}>You can change this anytime in Settings</Text>

              <TouchableOpacity
                style={[styles.visibilityOption, providerVisibility === 'browse' && styles.visibilityOptionSelected]}
                onPress={() => setProviderVisibility('browse')}
                activeOpacity={0.8}
              >
                <View style={styles.visibilityIconWrap}>
                  <Text style={styles.visibilityIcon}>🔍</Text>
                </View>
                <View style={styles.visibilityBody}>
                  <Text style={[styles.visibilityTitle, providerVisibility === 'browse' && styles.visibilityTitleSelected]}>Browse Only</Text>
                  <Text style={styles.visibilitySub}>I want to explore resources and stay informed. Don't show me in the directory.</Text>
                </View>
                <View style={[styles.visibilityCheck, providerVisibility === 'browse' && styles.visibilityCheckSelected]}>
                  {providerVisibility === 'browse' && <Text style={styles.visibilityCheckMark}>✓</Text>}
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.visibilityOption, providerVisibility === 'connect' && styles.visibilityOptionSelected]}
                onPress={() => setProviderVisibility('connect')}
                activeOpacity={0.8}
              >
                <View style={styles.visibilityIconWrap}>
                  <Text style={styles.visibilityIcon}>💜</Text>
                </View>
                <View style={styles.visibilityBody}>
                  <Text style={[styles.visibilityTitle, providerVisibility === 'connect' && styles.visibilityTitleSelected]}>Open to Connections</Text>
                  <Text style={styles.visibilitySub}>Show me in the provider directory with the "On the App!" badge. Families can send me intro requests.</Text>
                </View>
                <View style={[styles.visibilityCheck, providerVisibility === 'connect' && styles.visibilityCheckSelected]}>
                  {providerVisibility === 'connect' && <Text style={styles.visibilityCheckMark}>✓</Text>}
                </View>
              </TouchableOpacity>
            </View>

            {/* Verification section — shown when Open to Connections is selected */}
            {providerVisibility === 'connect' && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Verify Your Identity 🔐</Text>
                <Text style={styles.sectionSub}>Required to appear in the directory. Your info is reviewed by the Autism Pathways team before your listing goes live.</Text>

                {/* NPI or EIN */}
                <Text style={styles.label}>NPI Number (for clinicians)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="10-digit NPI number"
                  placeholderTextColor={COLORS.textLight}
                  value={npiNumber}
                  onChangeText={setNpiNumber}
                  keyboardType="number-pad"
                  maxLength={10}
                />
                <Text style={[styles.label, { marginTop: SPACING.sm }]}>Organization Website or EIN (for non-profits)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="https://yourorg.org or EIN: 12-3456789"
                  placeholderTextColor={COLORS.textLight}
                  value={orgWebsite}
                  onChangeText={setOrgWebsite}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                {/* Credential photo */}
                <Text style={[styles.label, { marginTop: SPACING.sm }]}>Credential or License Photo</Text>
                <Text style={styles.toggleSub}>Upload a photo of your license, certification, or official letterhead</Text>
                <TouchableOpacity
                  style={[styles.input, { height: 80, justifyContent: 'center', alignItems: 'center', borderStyle: 'dashed' }]}
                  onPress={async () => {
                    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
                    if (!perm.granted) { Alert.alert('Permission needed', 'Please allow photo access to upload a credential.'); return; }
                    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.7 });
                    if (!result.canceled && result.assets[0]) setCredentialPhotoUri(result.assets[0].uri);
                  }}
                  activeOpacity={0.7}
                >
                  {credentialPhotoUri ? (
                    <Image source={{ uri: credentialPhotoUri }} style={{ width: 60, height: 60, borderRadius: 8 }} />
                  ) : (
                    <Text style={{ color: COLORS.textLight, fontSize: FONT_SIZES.sm }}>📎 Tap to upload photo</Text>
                  )}
                </TouchableOpacity>

                <View style={[styles.toggleRow, { backgroundColor: '#F0FDF4', borderRadius: RADIUS.md, padding: SPACING.sm, marginTop: SPACING.sm }]}>
                  <Text style={{ fontSize: FONT_SIZES.xs, color: '#166534', flex: 1 }}>
                    🔒 Your verification documents are only seen by the Autism Pathways admin team and are never shared with families. Your listing will show as "Pending Review" until approved.
                  </Text>
                </View>
              </View>
            )}

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>What brings you here? 🗺️</Text>
              <Text style={styles.sectionSub}>Select all that apply</Text>
              <View style={styles.chipWrap}>
                {PROVIDER_REASONS.map((opt) => {
                  const selected = providerReasons.includes(opt.id);
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.chip, selected && styles.chipSelected]}
                      onPress={() => toggleProviderReason(opt.id)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </>
        )}

        {/* ── PARENT/CAREGIVER MODE: Kids + Journey ── */}
        {!isProvider && (
          <>
            {/* How many kids */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>How many kids are on this journey?</Text>
              <Text style={styles.sectionSub}>You can always add more children later in Settings</Text>
              <View style={styles.countRow}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <TouchableOpacity
                    key={n}
                    style={[styles.countBtn, childCount === n && styles.countBtnSelected]}
                    onPress={() => handleChildCountChange(n)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.countBtnText, childCount === n && styles.countBtnTextSelected]}>{n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Child profile blocks */}
            {children.map((child, index) => (
              <View key={index} style={styles.section}>
                <Text style={styles.sectionTitle}>
                  {childCount === 1 ? 'About Your Child' : `Child ${index + 1}`}
                </Text>
                <Text style={styles.sectionSub}>You can always update this later in Settings</Text>
                <Text style={styles.label}>Photo or Avatar</Text>
                <View style={styles.avatarRow}>
                  <TouchableOpacity style={styles.photoBtn} onPress={() => pickPhoto(index)} activeOpacity={0.8}>
                    {child.photoUri ? (
                      <Image source={{ uri: child.photoUri }} style={styles.photoPreview} />
                    ) : (
                      <View style={styles.photoBtnInner}>
                        <Text style={styles.photoBtnIcon}>📷</Text>
                        <Text style={styles.photoBtnText}>Add Photo</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                  <View style={styles.emojiGrid}>
                    {AVATAR_EMOJIS.map((emoji) => (
                      <TouchableOpacity
                        key={emoji}
                        style={[styles.emojiBtn, child.emoji === emoji && styles.emojiBtnSelected]}
                        onPress={() => updateChild(index, { emoji, photoUri: null })}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.emojiText}>{emoji}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <Text style={styles.label}>Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="First name or nickname"
                  placeholderTextColor={COLORS.textLight}
                  value={child.name}
                  onChangeText={(v) => updateChild(index, { name: v })}
                  autoCapitalize="words"
                />
                <Text style={styles.label}>Age</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Age in years"
                  placeholderTextColor={COLORS.textLight}
                  value={child.age}
                  onChangeText={(v) => updateChild(index, { age: v })}
                  keyboardType="number-pad"
                  maxLength={2}
                />
              </View>
            ))}

            {/* What journey are you on? */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>What journey are you on? 🗺️</Text>
              <Text style={styles.sectionSub}>Pick all that apply — this personalises your dashboard and pathways</Text>
              {JOURNEY_OPTIONS.map((opt) => {
                const selected = selectedJourneys.includes(opt.id);
                const isFeatured = (opt as any).featured;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[
                      styles.journeyRow,
                      selected && styles.journeyRowSelected,
                      isFeatured && styles.journeyRowFeatured,
                      isFeatured && selected && styles.journeyRowFeaturedSelected,
                    ]}
                    onPress={() => toggleJourney(opt.id)}
                    activeOpacity={0.8}
                  >
                    <View style={[
                      styles.journeyIconWrap,
                      selected && styles.journeyIconWrapSelected,
                      isFeatured && styles.journeyIconWrapFeatured,
                      isFeatured && selected && styles.journeyIconWrapFeaturedSelected,
                    ]}>
                      <Text style={[styles.journeyIcon, isFeatured && { fontSize: 24 }]}>{opt.icon}</Text>
                    </View>
                    <View style={styles.journeyBody}>
                      <Text style={[
                        styles.journeyLabel,
                        selected && styles.journeyLabelSelected,
                        isFeatured && styles.journeyLabelFeatured,
                        isFeatured && selected && { color: '#C0392B' },
                      ]}>{opt.label}</Text>
                      <Text style={[styles.journeySub, isFeatured && { color: '#888', lineHeight: 17 }]}>{opt.sub}</Text>
                    </View>
                    <View style={[styles.journeyCheck, selected && styles.journeyCheckSelected, isFeatured && selected && { backgroundColor: '#C0392B', borderColor: '#C0392B' }]}>
                      {selected && <Text style={styles.journeyCheckText}>✓</Text>}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        <TouchableOpacity style={[styles.saveBtn, loading && styles.saveBtnDisabled]} onPress={handleSave} disabled={loading} activeOpacity={0.85}>
          <Text style={styles.saveBtnText}>{loading ? 'Saving…' : "Let's Get Started →"}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.skipBtn} onPress={handleSkip} activeOpacity={0.7}>
          <Text style={styles.skipBtnText}>Skip for now — I'll fill this in later</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Role picker */}
      <Modal visible={showRelPicker} transparent animationType="slide">
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowRelPicker(false)}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Your Role</Text>
            {RELATIONSHIPS.map((r) => (
              <TouchableOpacity key={r} style={[styles.modalOption, relationship === r && styles.modalOptionSelected]} onPress={() => { setRelationship(r); setShowRelPicker(false); }}>
                <Text style={[styles.modalOptionText, relationship === r && styles.modalOptionTextSelected]}>{r}</Text>
                {relationship === r && <Text style={styles.modalCheck}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* State picker */}
      <Modal visible={showStatePicker} transparent animationType="slide">
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowStatePicker(false)}>
          <View style={[styles.modalSheet, { maxHeight: '70%' }]}>
            <Text style={styles.modalTitle}>Select Your State</Text>
            <FlatList
              data={STATES}
              keyExtractor={(s) => s}
              renderItem={({ item: s }) => (
                <TouchableOpacity style={[styles.modalOption, state === s && styles.modalOptionSelected]} onPress={() => { setState(s); setShowStatePicker(false); }}>
                  <Text style={[styles.modalOptionText, state === s && styles.modalOptionTextSelected]}>{s}</Text>
                  {state === s && <Text style={styles.modalCheck}>✓</Text>}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>

      {/* County Picker Modal */}
      <Modal visible={showCountyPicker} transparent animationType="slide">
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowCountyPicker(false)}>
          <View style={[styles.modalSheet, { maxHeight: '75%' }]}>
            <Text style={styles.modalTitle}>Select Your County</Text>
            <TextInput
              style={[styles.input, { marginHorizontal: SPACING.md, marginBottom: SPACING.sm }]}
              placeholder="Search counties..."
              placeholderTextColor={COLORS.textLight}
              value={countySearch}
              onChangeText={setCountySearch}
              autoCapitalize="none"
            />
            <FlatList
              data={filteredCounties}
              keyExtractor={(c) => c}
              renderItem={({ item: c }) => (
                <TouchableOpacity
                  style={[styles.modalOption, county === c && styles.modalOptionSelected]}
                  onPress={() => { setCounty(c); setShowCountyPicker(false); }}
                >
                  <Text style={[styles.modalOptionText, county === c && styles.modalOptionTextSelected]}>{c}</Text>
                  {county === c && <Text style={styles.modalCheck}>✓</Text>}
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <Text style={{ textAlign: 'center', color: COLORS.textLight, padding: SPACING.lg }}>
                  No counties found. Try a different search.
                </Text>
              }
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: COLORS.purple, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xl },
  headerTitle: { fontSize: FONT_SIZES.xl, fontWeight: '800', color: '#fff', marginBottom: SPACING.xs },
  headerSub: { fontSize: FONT_SIZES.sm, color: 'rgba(255,255,255,0.85)', lineHeight: 20 },
  content: { padding: SPACING.lg, gap: SPACING.md },
  section: { backgroundColor: COLORS.white, borderRadius: RADIUS.lg, padding: SPACING.lg, gap: SPACING.sm, ...SHADOWS.sm },
  sectionTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, marginBottom: 2 },
  sectionSub: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, marginBottom: SPACING.sm },
  label: { fontSize: FONT_SIZES.sm, fontWeight: '600', color: COLORS.text, marginTop: SPACING.xs },
  input: { backgroundColor: COLORS.bg, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, fontSize: FONT_SIZES.sm, color: COLORS.text, letterSpacing: 0 },
  picker: { backgroundColor: COLORS.bg, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pickerText: { fontSize: FONT_SIZES.sm, color: COLORS.text, flex: 1 },
  pickerPlaceholder: { color: COLORS.textLight },
  pickerChevron: { fontSize: 18, color: COLORS.textLight },
  // Provider chips
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: SPACING.xs },
  chip: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs + 2, borderRadius: 20, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.bg },
  chipSelected: { borderColor: COLORS.purple, backgroundColor: COLORS.lavender ?? '#EDE9FF' },
  chipText: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, fontWeight: '500' },
  chipTextSelected: { color: COLORS.purple, fontWeight: '700' },
  // Child count stepper
  countRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.xs },
  countBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },
  countBtnSelected: { borderColor: COLORS.purple, backgroundColor: COLORS.lavender ?? '#EDE9FF' },
  countBtnText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.textMid },
  countBtnTextSelected: { color: COLORS.purple },
  // Avatar
  avatarRow: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'flex-start' },
  photoBtn: { width: 80, height: 80, borderRadius: RADIUS.lg, backgroundColor: COLORS.bg, borderWidth: 2, borderColor: COLORS.border, borderStyle: 'dashed', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photoPreview: { width: 80, height: 80, borderRadius: RADIUS.lg },
  photoBtnInner: { alignItems: 'center', gap: 4 },
  photoBtnIcon: { fontSize: 22 },
  photoBtnText: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, textAlign: 'center' },
  emojiGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  emojiBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.bg, borderWidth: 1.5, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  emojiBtnSelected: { borderColor: COLORS.purple, backgroundColor: COLORS.lavender ?? '#EDE9FF' },
  emojiText: { fontSize: 18 },
  // Buttons
  saveBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.lg, paddingVertical: SPACING.md, alignItems: 'center', marginTop: SPACING.sm, ...SHADOWS.md },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: '#fff' },
  skipBtn: { alignItems: 'center', paddingVertical: SPACING.sm },
  skipBtnText: { fontSize: FONT_SIZES.sm, color: COLORS.textLight, textDecorationLine: 'underline' },
  // Journey selector
  journeyRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.bg, paddingHorizontal: SPACING.sm, marginBottom: 6 },
  journeyRowSelected: { borderColor: COLORS.purple, backgroundColor: '#F0EDFF' },
  journeyIconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  journeyIconWrapSelected: { backgroundColor: COLORS.purple, borderColor: COLORS.purple },
  journeyIcon: { fontSize: 20 },
  journeyBody: { flex: 1 },
  journeyLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text },
  journeyLabelSelected: { color: COLORS.purple },
  journeySub: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, marginTop: 1 },
  journeyCheck: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.white },
  journeyCheckSelected: { backgroundColor: COLORS.purple, borderColor: COLORS.purple },
  journeyCheckText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  // Featured journey row (Profound Autism)
  journeyRowFeatured: { borderColor: '#E8A0A0', backgroundColor: '#FFF5F5', paddingVertical: SPACING.md, marginTop: SPACING.sm, borderWidth: 2 },
  journeyRowFeaturedSelected: { borderColor: '#C0392B', backgroundColor: '#FFF0EF' },
  journeyIconWrapFeatured: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFF0EF', borderColor: '#E8A0A0' },
  journeyIconWrapFeaturedSelected: { backgroundColor: '#C0392B', borderColor: '#C0392B' },
  journeyLabelFeatured: { fontSize: FONT_SIZES.md, fontWeight: '800', color: '#C0392B' },
  // Medicaid toggle row
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm, marginTop: SPACING.xs },
  toggleSub: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, marginTop: 1 },
  // Visibility toggle (provider)
  visibilityOption: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, paddingVertical: SPACING.sm + 2, borderRadius: RADIUS.md, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.bg, paddingHorizontal: SPACING.sm, marginBottom: 8 },
  visibilityOptionSelected: { borderColor: COLORS.purple, backgroundColor: '#F0EDFF' },
  visibilityIconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, marginTop: 2 },
  visibilityIcon: { fontSize: 20 },
  visibilityBody: { flex: 1 },
  visibilityTitle: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text },
  visibilityTitleSelected: { color: COLORS.purple },
  visibilitySub: { fontSize: FONT_SIZES.xs, color: COLORS.textLight, marginTop: 2, lineHeight: 17 },
  visibilityCheck: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.white, marginTop: 2 },
  visibilityCheckSelected: { backgroundColor: COLORS.purple, borderColor: COLORS.purple },
  visibilityCheckMark: { color: '#fff', fontSize: 13, fontWeight: '800' },
  // Modals
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.white, borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg, paddingTop: SPACING.lg, paddingBottom: SPACING.xxxl, paddingHorizontal: SPACING.lg, maxHeight: '50%' },
  modalTitle: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.md, textAlign: 'center' },
  modalOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  modalOptionSelected: { backgroundColor: COLORS.lavender ?? '#EDE9FF', borderRadius: RADIUS.sm, paddingHorizontal: SPACING.sm },
  modalOptionText: { fontSize: FONT_SIZES.sm, color: COLORS.text },
  modalOptionTextSelected: { color: COLORS.purple, fontWeight: '600' },
  modalCheck: { fontSize: 16, color: COLORS.purple, fontWeight: '700' },
});
