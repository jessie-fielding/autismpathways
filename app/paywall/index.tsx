/**
 * Paywall screen — Premium subscription purchase.
 * Uses react-native-iap v15.2.3 for iOS (StoreKit).
 *
 * Product IDs:
 *   app.autismpathways.premium.sub.annual
 *   app.autismpathways.premium.sub.monthly
 *
 * react-native-iap v15 API notes:
 *   - getSubscriptions({ skus }) to fetch subscription products
 *   - requestPurchase({ type: 'subs', request: { apple: { sku } } }) to purchase
 *   - requestSubscription does NOT exist in v15 — do not import it
 */
import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator, Alert, Linking, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import {
  initConnection,
  endConnection,
  fetchProducts,
  requestPurchase,
  getAvailablePurchases,
  finishTransaction,
  purchaseErrorListener,
  purchaseUpdatedListener,
  presentCodeRedemptionSheetIOS,
  ErrorCode,
  type Purchase,
  type PurchaseError,
} from 'react-native-iap';
import { COLORS, SPACING, RADIUS, FONT_SIZES, SHADOWS } from '../../lib/theme';
import { BETA_MODE, IAP_PURCHASED_KEY } from '../../hooks/useIsPremium';
import { flagPremiumReoffer } from '../../lib/notificationPrimer';
import {
  trackPaywallViewed,
  trackPaywallDismissed,
  trackPaywallSubscribeTapped,
  trackPurchaseCompleted,
  trackPurchaseFailed,
  trackHardshipApplicationStarted,
  logEvent,
  useScreenTime,
} from '../../lib/analytics';


const PRODUCT_ID_ANNUAL  = 'app.autismpathways.premium.sub.annual';
const PRODUCT_ID_MONTHLY = 'app.autismpathways.premium.sub.monthly';
const PRODUCT_IDS = [PRODUCT_ID_ANNUAL, PRODUCT_ID_MONTHLY];
// One-time "Founding Supporter" lifetime unlock (non-consumable in-app product).
// Create this product in App Store Connect + Google Play with this exact ID.
// Until it exists in the stores, fetchProducts returns nothing and the button
// stays hidden — so this is safe to ship before the product is approved.
const PRODUCT_ID_LIFETIME = 'app.autismpathways.premium.lifetime';

const FEATURES = [
  { icon: '🎙️', title: 'IEP Meeting Recorder',           sub: 'Record, transcribe & AI-summarize IEP meetings' },
  { icon: '📋', title: 'Full IEP Goal Tracker',           sub: 'Unlimited goals, meeting notes, and progress logs' },
  { icon: '✨', title: 'AI Transition Guide',             sub: "Personalized action plan based on your child's profile" },
  { icon: '🏥', title: '891+ Provider Directory',         sub: 'All 50 states · 5 specialties · Caregiver Verified' },
  { icon: '🏠', title: 'Group Home & Housing Finder',     sub: 'Waitlist status, contacts, and application tips' },
  { icon: '🎓', title: 'College & Vocational Lookup',     sub: 'Think College programs + VR services by state' },
  { icon: '💼', title: 'Special Needs Jobs Finder',       sub: 'Supported employment, Project SEARCH, and more' },
  { icon: '🏦', title: 'ABLE Account Finder',             sub: 'All 50 states — open an account, save tax-free' },
  { icon: '🔔', title: 'Smart Reminders & Leave Alerts',  sub: 'Services Tracker with drive-time departure alerts' },
  { icon: '🗺️', title: 'All 50-State Waiver & Waivers',  sub: 'Find agencies and waitlist data in every state' },
  { icon: '📰', title: 'Full Article Library',            sub: 'Unlimited access to all guides and explainers' },
];

export default function PaywallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [selectedPlan, setSelectedPlan] = useState<'annual' | 'monthly'>('monthly');
  const [annualPrice, setAnnualPrice]   = useState<string | null>(null);
  const [monthlyPrice, setMonthlyPrice] = useState<string | null>(null);
  const [purchasing, setPurchasing]     = useState(false);
  const [restoring, setRestoring]       = useState(false);
  const [iapReady, setIapReady]         = useState(false);
  const [lifetimePrice, setLifetimePrice] = useState<string | null>(null);
  // Tracks which product the in-flight purchase is, so the shared success
  // listener can show the right message/analytics (refs avoid stale closures).
  const purchaseKindRef = React.useRef<'sub' | 'lifetime'>('sub');

  const currentPrice = selectedPlan === 'annual' ? annualPrice : monthlyPrice;
  const priceLoaded  = currentPrice !== null;

  const onPurchaseSuccess = useCallback(async () => {
    await AsyncStorage.setItem(IAP_PURCHASED_KEY, 'true');
    // Arm the notification re-offer: on the dashboard we'll ask a premium user to
    // turn on notifications if they don't already have them (so reply/lead alerts
    // and reminders can reach them). Consumed once, only if permission isn't on.
    await flagPremiumReoffer();
    const isLifetime = purchaseKindRef.current === 'lifetime';
    if (isLifetime) logEvent('founding_supporter_purchased');
    else trackPurchaseCompleted(selectedPlan);
    setPurchasing(false);
    Alert.alert(
      isLifetime ? '💜 You’re a Founding Supporter!' : '🎉 Welcome to Premium!',
      isLifetime
        ? 'Everything is unlocked for life — no subscription, ever. Thank you for helping keep Autism Pathways alive for every family.'
        : 'You now have full access to all Autism Pathways features.',
      [{ text: 'Start Exploring', onPress: () => router.replace('/(tabs)/dashboard') }]
    );
  }, [router]);

  useEffect(() => {
    if (BETA_MODE) return;

    let purchaseUpdateSub: ReturnType<typeof purchaseUpdatedListener> | null = null;
    let purchaseErrorSub: ReturnType<typeof purchaseErrorListener> | null = null;

    const setup = async () => {
      try {
        await initConnection();

        purchaseUpdateSub = purchaseUpdatedListener(async (purchase: Purchase) => {
          try {
            await finishTransaction({ purchase, isConsumable: false });
            await onPurchaseSuccess();
          } catch (e) {
            console.log('finishTransaction error', e);
            setPurchasing(false);
          }
        });

        purchaseErrorSub = purchaseErrorListener((error: PurchaseError) => {
          setPurchasing(false);
          if (error.code !== ErrorCode.UserCancelled) {
            Alert.alert('Purchase Failed', error.message || 'Something went wrong. Please try again.');
          }
        });

        const subs = await fetchProducts({ skus: PRODUCT_IDS, type: 'subs' });
        (subs ?? []).forEach((sub: any) => {
          const price = sub.localizedPrice ?? sub.displayPrice ?? null;
          if (sub.productId === PRODUCT_ID_ANNUAL)  setAnnualPrice(price  ?? '$79.99');
          if (sub.productId === PRODUCT_ID_MONTHLY) setMonthlyPrice(price ?? '$14.99');
        });
        // Founding Supporter lifetime (one-time). If the product isn't live in the
        // stores yet, this returns nothing and the button simply stays hidden.
        try {
          const life = await fetchProducts({ skus: [PRODUCT_ID_LIFETIME], type: 'in-app' });
          const lifeProduct: any = (life ?? [])[0];
          const lp = lifeProduct?.localizedPrice ?? lifeProduct?.displayPrice ?? null;
          if (lp) { setLifetimePrice(lp); logEvent('founding_supporter_viewed'); }
        } catch { /* product not configured yet — keep hidden */ }
        setIapReady(true);
      } catch (e) {
        console.log('IAP setup error', e);
        setAnnualPrice('$79.99');
        setMonthlyPrice('$14.99');
        setIapReady(true);
      }
    };

    setup();

    const fallbackTimer = setTimeout(() => {
      setAnnualPrice(prev => prev ?? '$79.99');
      setMonthlyPrice(prev => prev ?? '$14.99');
      setIapReady(true);
    }, 4000);

    return () => {
      clearTimeout(fallbackTimer);
      purchaseUpdateSub?.remove();
      purchaseErrorSub?.remove();
      endConnection();
    };
  }, [onPurchaseSuccess]);

  // Track paywall view on mount and screen time
  useScreenTime('paywall');
  useEffect(() => { trackPaywallViewed('paywall_screen'); }, []);

  const handlePurchase = async () => {
    if (!iapReady) {
      Alert.alert('Not Ready', 'Store connection is still loading. Please try again in a moment.');
      return;
    }
    const productId = selectedPlan === 'annual' ? PRODUCT_ID_ANNUAL : PRODUCT_ID_MONTHLY;
    purchaseKindRef.current = 'sub';
    trackPaywallSubscribeTapped(selectedPlan);
    setPurchasing(true);
    try {
      await requestPurchase({
        type: 'subs',
        request: {
          apple: { sku: productId },
          google: { skus: [productId] },
        },
      });
    } catch (e: any) {
      setPurchasing(false);
      if (e?.code !== ErrorCode.UserCancelled && e?.code !== 'E_USER_CANCELLED') {
        trackPurchaseFailed(selectedPlan, e?.message || 'unknown');
        Alert.alert('Error', e?.message || 'Could not start purchase. Please try again.');
      } else {
        trackPaywallDismissed('paywall_screen');
      }
    }
  };

  const handleBuyLifetime = async () => {
    if (!iapReady || !lifetimePrice) return;
    purchaseKindRef.current = 'lifetime';
    logEvent('founding_supporter_tapped');
    setPurchasing(true);
    try {
      await requestPurchase({
        type: 'in-app',
        request: {
          apple: { sku: PRODUCT_ID_LIFETIME },
          google: { skus: [PRODUCT_ID_LIFETIME] },
        },
      });
    } catch (e: any) {
      setPurchasing(false);
      if (e?.code !== ErrorCode.UserCancelled && e?.code !== 'E_USER_CANCELLED') {
        Alert.alert('Error', e?.message || 'Could not start purchase. Please try again.');
      }
    }
  };

  const handleRestore = async () => {
    setRestoring(true);
    try {
      const purchases = await getAvailablePurchases();
      const hasPremium = purchases.some(
        p => p.productId === PRODUCT_ID_ANNUAL || p.productId === PRODUCT_ID_MONTHLY || p.productId === PRODUCT_ID_LIFETIME
      );
      if (hasPremium) {
        await AsyncStorage.setItem(IAP_PURCHASED_KEY, 'true');
        Alert.alert('Purchase Restored', 'Your premium access has been restored.',
          [{ text: 'Continue', onPress: () => router.replace('/(tabs)/dashboard') }]
        );
      } else {
        Alert.alert('No Purchase Found', 'We could not find a previous premium purchase on this Apple ID.');
      }
    } catch (e) {
      Alert.alert('Error', 'Could not restore purchases. Please try again.');
    } finally {
      setRestoring(false);
    }
  };

  if (BETA_MODE) {
    return (
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + SPACING.sm }]}>
          <TouchableOpacity onPress={() => { trackPaywallDismissed('back_button'); router.back(); }} style={styles.backBtn} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
            <Text style={styles.backText}>← Back</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.betaContainer}>
          <Text style={styles.betaIcon}>🌟</Text>
          <Text style={styles.betaTitle}>Beta Access Active</Text>
          <Text style={styles.betaSub}>All premium features are fully unlocked for free. Thank you for helping us build Autism Pathways!</Text>
          <TouchableOpacity style={styles.betaBtn} onPress={() => router.replace('/(tabs)/dashboard')} activeOpacity={0.85}>
            <Text style={styles.betaBtnText}>Back to Dashboard</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + SPACING.sm }]}>
        <TouchableOpacity onPress={() => { trackPaywallDismissed('back_button'); router.back(); }} style={styles.backBtn} hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
      </View>
      <ScrollView style={styles.scrollContainer} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

        {/* ── FREE-FIRST PROMISE BANNER ── */}
        <View style={styles.freePromiseBanner}>
          <Text style={styles.freePromiseText}>
            💜 Everything you need to work through the process is{' '}
            <Text style={styles.freePromiseBold}>free — that’s a promise.</Text>
          </Text>
        </View>

        <View style={styles.hero}>
          <Text style={styles.heroIcon}>✨</Text>
          <Text style={styles.heroTitle}>Make the journey easier</Text>
          <Text style={styles.heroSub}>
            The pathways, guides, and provider directory are always free. Premium gives you the tools that save you time and keep you organised.
          </Text>

          {/* Trial price pill — reflects the SELECTED plan so it matches the charge */}
          <View style={styles.trialPill}>
            <Text style={styles.trialPillText}>7 days free · then {selectedPlan === 'annual' ? `${annualPrice ?? '$79.99'}/year` : `${monthlyPrice ?? '$14.99'}/month`}</Text>
          </View>

          <TouchableOpacity
            style={[styles.purchaseBtn, (purchasing || !iapReady) && styles.purchaseBtnDisabled]}
            onPress={() => handlePurchase()}
            activeOpacity={0.85}
            disabled={purchasing || !iapReady}
          >
            {purchasing ? (
              <ActivityIndicator color={COLORS.white} />
            ) : !iapReady ? (
              <Text style={styles.purchaseBtnText}>Connecting…</Text>
            ) : (
              <Text style={styles.purchaseBtnText}>Try Premium Free for 7 Days</Text>
            )}
          </TouchableOpacity>
          <Text style={styles.priceNote}>No charge today · cancel before day 7 and pay nothing</Text>

          {/* Full auto-renewing subscription terms — App Store & Google Play compliance */}
          <Text style={styles.subTerms}>
            Your 7-day free trial starts when you subscribe. If you do not cancel before it ends, it
            automatically becomes a {selectedPlan === 'annual'
              ? `${annualPrice ?? '$79.99'}/year`
              : `${monthlyPrice ?? '$14.99'}/month`} subscription that renews automatically until you
            cancel. Cancel anytime, at least 24 hours before the trial ends, in your App Store or
            Google Play subscription settings.
          </Text>
          <View style={styles.subLegalRow}>
            <Text style={styles.subLegalLink} onPress={() => Linking.openURL('https://autismpathways.app/terms')}>Terms of Use</Text>
            <Text style={styles.subLegalDot}>  ·  </Text>
            <Text style={styles.subLegalLink} onPress={() => Linking.openURL('https://info.autismpathways.app/privacy-policy')}>Privacy Policy</Text>
          </View>

          {/* Annual option — fine print */}
          <TouchableOpacity
            style={styles.annualFineprint}
            onPress={() => setSelectedPlan(p => p === 'annual' ? 'monthly' : 'annual')}
            activeOpacity={0.7}
          >
            <Text style={styles.annualFineprintText}>
              {selectedPlan === 'annual'
                ? `✓ Annual plan selected — ${annualPrice ?? '$79.99'}/yr (~$6.67/mo) · tap to switch to monthly`
                : `Save with annual — ${annualPrice ?? '$79.99'}/yr (~$6.67/mo) · tap to select`}
            </Text>
          </TouchableOpacity>

          {/* Founding Supporter — one-time lifetime unlock (hidden until the
              store product is live, so it's safe to ship before approval) */}
          {lifetimePrice && (
            <TouchableOpacity
              style={styles.foundingCard}
              onPress={handleBuyLifetime}
              activeOpacity={0.9}
              disabled={purchasing || !iapReady}
            >
              <Text style={styles.foundingTitle}>⭐ Become a Founding Supporter</Text>
              <Text style={styles.foundingSub}>
                Unlock everything for life with a one-time {lifetimePrice} — no subscription, ever. And you help keep Autism Pathways free for families who can’t pay.
              </Text>
              <View style={styles.foundingBtn}>
                <Text style={styles.foundingBtnText}>
                  {purchasing ? 'Please wait…' : `Unlock Lifetime — ${lifetimePrice}`}
                </Text>
              </View>
            </TouchableOpacity>
          )}

          {/* Hardship callout */}
          <TouchableOpacity
            style={styles.hardshipCallout}
            onPress={() => { trackHardshipApplicationStarted(); router.push('/paywall/hardship-application' as any); }}
            activeOpacity={0.8}
          >
            <Text style={styles.hardshipCalloutText}>
              💙 I believe everyone deserves affordable access — if you’re experiencing difficulty paying,{' '}
              <Text style={styles.hardshipCalloutLink}>there are options for you.</Text>
            </Text>
          </TouchableOpacity>

          {/* Donate link */}
          <TouchableOpacity
            style={styles.donateLink}
            onPress={() => Linking.openURL('https://info.autismpathways.app/donate/')}
            activeOpacity={0.7}
          >
            <Text style={styles.donateLinkText}>
              🫶 Want to help keep this free for every family?{' '}
              <Text style={styles.donateLinkUnderline}>Donate here.</Text>
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>What premium unlocks</Text>
          {FEATURES.map((f, i) => (
            <View key={i} style={styles.featureRow}>
              <View style={styles.featureIconBox}><Text style={styles.featureIcon}>{f.icon}</Text></View>
              <View style={styles.featureBody}>
                <Text style={styles.featureTitle}>{f.title}</Text>
                <Text style={styles.featureSub}>{f.sub}</Text>
              </View>
              <Text style={styles.featureCheck}>✓</Text>
            </View>
          ))}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Questions</Text>
          <View style={styles.faqCard}>
            <Text style={styles.faqQ}>Can I cancel anytime?</Text>
            <Text style={styles.faqA}>Yes. On iPhone, cancel through Settings → Apple ID → Subscriptions. On Android, cancel through the Play Store → Subscriptions. You can cancel any time, no questions asked.</Text>
          </View>
          <View style={styles.faqCard}>
            <Text style={styles.faqQ}>Is my data safe?</Text>
            <Text style={styles.faqA}>Your data is private and encrypted — kept on your device with a secure, encrypted backup to your account. We never sell your information.</Text>
          </View>
          <View style={styles.faqCard}>
            <Text style={styles.faqQ}>Can I use it on multiple devices?</Text>
            <Text style={styles.faqA}>Yes — tap "Restore Purchase" on any iPhone signed in to the same Apple ID.</Text>
          </View>
        </View>

        <View style={styles.ctaSection}>
          <TouchableOpacity
            style={[styles.purchaseBtn, (purchasing || !iapReady) && styles.purchaseBtnDisabled]}
            onPress={handlePurchase}
            activeOpacity={0.85}
            disabled={purchasing || !iapReady}
          >
            {purchasing ? (
              <ActivityIndicator color={COLORS.white} />
            ) : !iapReady ? (
              <Text style={styles.purchaseBtnText}>Connecting…</Text>
            ) : (
              <Text style={styles.purchaseBtnText}>Start Free Trial</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.restoreBtn} onPress={handleRestore} disabled={restoring} activeOpacity={0.7}>
            {restoring ? <ActivityIndicator color={COLORS.purple} size="small" /> : <Text style={styles.restoreBtnText}>Restore Purchase</Text>}
          </TouchableOpacity>

          {Platform.OS === 'ios' && (
            <TouchableOpacity
              style={styles.promoBtn}
              onPress={async () => {
                try {
                  await presentCodeRedemptionSheetIOS();
                } catch {
                  // Fallback: open App Store offer code redemption URL
                  const url = 'https://apps.apple.com/redeem?ctx=offercodes&id=6744286148&code=';
                  const canOpen = await Linking.canOpenURL(url);
                  if (canOpen) {
                    await Linking.openURL(url);
                  } else {
                    Alert.alert(
                      'Redeem Promo Code',
                      'To redeem your promo code:\n\n1. Open the App Store\n2. Tap your profile icon (top right)\n3. Tap \'Redeem Gift Card or Code\'\n4. Enter your promo code',
                      [{ text: 'OK' }]
                    );
                  }
                }
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.promoBtnText}>🎟️ Redeem Promo Code</Text>
            </TouchableOpacity>
          )}

          <Text style={styles.legalText}>
            {selectedPlan === 'annual'
              ? `After your 7-day free trial, subscription auto-renews annually at ${annualPrice ?? '$79.99'} unless cancelled at least 24 hours before the renewal date.`
              : `After your 7-day free trial, subscription auto-renews monthly at ${monthlyPrice ?? '$14.99'} unless cancelled at least 24 hours before the renewal date.`}
          </Text>
          <View style={styles.legalLinks}>
            <TouchableOpacity onPress={() => Linking.openURL('https://info.autismpathways.app/privacy-policy/')}><Text style={styles.legalLink}>Privacy Policy</Text></TouchableOpacity>
            <Text style={styles.legalSep}>·</Text>
            <TouchableOpacity onPress={() => Linking.openURL('https://info.autismpathways.app/terms-of-service/')}><Text style={styles.legalLink}>Terms of Use</Text></TouchableOpacity>
          </View>
        </View>
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scrollContainer: { flex: 1 },
  scroll: { paddingBottom: 40 },
  header: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.sm, backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backBtn: { paddingVertical: 6 },
  backText: { color: COLORS.purple, fontSize: FONT_SIZES.sm, fontWeight: '600' },
  freePromiseBanner: {
    backgroundColor: '#F0FDF4',
    borderBottomWidth: 1,
    borderBottomColor: '#BBF7D0',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    alignItems: 'center',
  },
  freePromiseText: {
    fontSize: 13,
    color: '#166534',
    textAlign: 'center',
    lineHeight: 19,
  },
  freePromiseBold: {
    fontWeight: '800',
    color: '#15803D',
  },
  donateLink: {
    marginTop: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  donateLinkText: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
    lineHeight: 18,
  },
  donateLinkUnderline: {
    color: 'rgba(255,255,255,0.85)',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  hardshipCallout: {
    backgroundColor: '#E8F4FD',
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: '#B3D9F0',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    marginTop: SPACING.md,
    width: '100%',
  },
  hardshipCalloutText: {
    fontSize: 12,
    color: '#1A5276',
    textAlign: 'center',
    lineHeight: 18,
  },
  hardshipCalloutLink: {
    color: '#1A7FC1',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  hero: { backgroundColor: COLORS.purpleDark, paddingHorizontal: SPACING.xl, paddingTop: SPACING.xxxl, paddingBottom: SPACING.xl, alignItems: 'center' },
  heroIcon: { fontSize: 48, marginBottom: SPACING.md },
  heroTitle: { fontSize: FONT_SIZES.xxl, fontWeight: '800', color: COLORS.white, textAlign: 'center', marginBottom: SPACING.sm },
  heroSub: { fontSize: FONT_SIZES.sm, color: 'rgba(255,255,255,0.75)', textAlign: 'center', lineHeight: 20, marginBottom: SPACING.lg },
  priceNote: { fontSize: FONT_SIZES.xs, color: 'rgba(255,255,255,0.55)', marginTop: SPACING.sm },
  subTerms: { fontSize: 11, lineHeight: 16, color: 'rgba(255,255,255,0.6)', marginTop: SPACING.md, textAlign: 'center' },
  subLegalRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: SPACING.xs },
  subLegalLink: { fontSize: 11, color: 'rgba(255,255,255,0.85)', textDecorationLine: 'underline' },
  subLegalDot: { fontSize: 11, color: 'rgba(255,255,255,0.5)' },
  planToggle: { flexDirection: 'row', gap: SPACING.sm, width: '100%', marginTop: SPACING.sm, marginBottom: SPACING.lg },
  planOption: { flex: 1, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: RADIUS.md, paddingVertical: SPACING.md, paddingHorizontal: SPACING.sm, alignItems: 'center', borderWidth: 2, borderColor: 'transparent' },
  planOptionActive: { backgroundColor: COLORS.white, borderColor: COLORS.white },
  planBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  planLabel: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  planLabelActive: { color: COLORS.purpleDark },
  planPrice: { fontSize: FONT_SIZES.lg, fontWeight: '800', color: COLORS.white },
  planPriceActive: { color: COLORS.purpleDark },
  planSub: { fontSize: 10, color: 'rgba(255,255,255,0.65)', marginTop: 2 },
  planSubActive: { color: COLORS.textMid },
  saveBadge: { backgroundColor: '#22c55e', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  saveBadgeText: { fontSize: 9, fontWeight: '800', color: COLORS.white },
  section: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.xl },
  sectionTitle: { fontSize: FONT_SIZES.lg, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.lg },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: SPACING.lg, gap: SPACING.md },
  featureIconBox: { width: 44, height: 44, borderRadius: RADIUS.sm, backgroundColor: COLORS.lavender, alignItems: 'center', justifyContent: 'center' },
  featureIcon: { fontSize: 22 },
  featureBody: { flex: 1 },
  featureTitle: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text, marginBottom: 2 },
  featureSub: { fontSize: FONT_SIZES.xs, color: COLORS.textMid, lineHeight: 17 },
  featureCheck: { fontSize: 18, color: COLORS.successText, fontWeight: '700', marginTop: 2 },
  faqCard: { backgroundColor: COLORS.white, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: COLORS.border, padding: SPACING.lg, marginBottom: SPACING.sm },
  faqQ: { fontSize: FONT_SIZES.sm, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.xs },
  faqA: { fontSize: FONT_SIZES.sm, color: COLORS.textMid, lineHeight: 19 },
  ctaSection: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.xl, alignItems: 'center' },
  purchaseBtn: { width: '100%', backgroundColor: COLORS.purple, borderRadius: RADIUS.sm, paddingVertical: SPACING.lg, alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.md, ...SHADOWS.lg },
  purchaseBtnDisabled: { opacity: 0.6 },
  purchaseBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '800' },
  restoreBtn: { paddingVertical: SPACING.md, alignItems: 'center', marginBottom: SPACING.xs },
  restoreBtnText: { color: COLORS.purple, fontSize: FONT_SIZES.sm, fontWeight: '600' },
  promoBtn: { paddingVertical: SPACING.md, alignItems: 'center', marginBottom: SPACING.lg },
  promoBtnText: { color: COLORS.purple, fontSize: FONT_SIZES.sm, fontWeight: '600' },
  legalText: { fontSize: 11, color: COLORS.textLight, textAlign: 'center', lineHeight: 16, marginBottom: SPACING.sm },
  legalLinks: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'center' },
  legalLink: { fontSize: 11, color: COLORS.purple, fontWeight: '600' },
  legalSep: { fontSize: 11, color: COLORS.textLight },
  trialPill: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 20, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm, marginBottom: SPACING.lg, marginTop: SPACING.xs },
  trialPillText: { fontSize: FONT_SIZES.md, fontWeight: '700', color: COLORS.white, textAlign: 'center' },
  annualFineprint: { marginTop: SPACING.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  annualFineprintText: { fontSize: 11, color: 'rgba(255,255,255,0.5)', textAlign: 'center', lineHeight: 16, textDecorationLine: 'underline' },
  foundingCard: { width: '100%', backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1.5, borderColor: '#FFD87A', borderRadius: RADIUS.md, padding: SPACING.lg, marginTop: SPACING.lg },
  foundingTitle: { fontSize: FONT_SIZES.md, fontWeight: '800', color: '#FFE9A8', textAlign: 'center', marginBottom: SPACING.xs },
  foundingSub: { fontSize: 12, color: 'rgba(255,255,255,0.82)', textAlign: 'center', lineHeight: 18, marginBottom: SPACING.md },
  foundingBtn: { backgroundColor: '#FFCE54', borderRadius: RADIUS.sm, paddingVertical: SPACING.md, alignItems: 'center' },
  foundingBtnText: { color: '#5B4A17', fontSize: FONT_SIZES.sm, fontWeight: '800' },
  betaContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.xl },
  betaIcon: { fontSize: 56, marginBottom: SPACING.lg },
  betaTitle: { fontSize: FONT_SIZES.xxl, fontWeight: '800', color: COLORS.text, textAlign: 'center', marginBottom: SPACING.md },
  betaSub: { fontSize: FONT_SIZES.md, color: COLORS.textMid, textAlign: 'center', lineHeight: 22, marginBottom: SPACING.lg },
  betaBtn: { backgroundColor: COLORS.purple, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.xxxl, paddingVertical: SPACING.lg, ...SHADOWS.md },
  betaBtnText: { color: COLORS.white, fontSize: FONT_SIZES.md, fontWeight: '700' },
});
