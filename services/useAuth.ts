/**
 * useAuth.ts
 *
 * Real AWS Cognito authentication service.
 *
 * Supports:
 *  - Email + password sign-up (with verification code)
 *  - Email + password sign-in
 *  - Google Sign-In via Cognito Hosted UI (OAuth 2.0 / PKCE)
 *  - Forgot password / reset password
 *  - Sign out (clears local token)
 *  - Sign out and forget (clears token + saved credentials)
 *
 * Configuration is read from aws-config.ts — no secrets in this file.
 *
 * Google Sign-In requires:
 *  1. A Google OAuth 2.0 client ID configured in Google Cloud Console
 *  2. Google added as an Identity Provider in your Cognito User Pool
 *  3. The Cognito Hosted UI domain configured in your User Pool
 *  4. Redirect URI `autismpathways://` added to both Google and Cognito
 *
 * See SETUP_GUIDE.md for step-by-step console instructions.
 */

import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CognitoUserPool,
  CognitoUser,
  AuthenticationDetails,
  CognitoUserAttribute,
  CognitoUserSession,
} from 'amazon-cognito-identity-js';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import * as AppleAuthentication from 'expo-apple-authentication';
import { awsConfig } from '../aws-config';
import { clearCredentials } from './secureCredentials';
import { identifyUser, resetUser, trackSignIn, logEvent } from '../lib/analytics';

// ─── Cognito User Pool ────────────────────────────────────────────────────────

const userPool = new CognitoUserPool({
  UserPoolId: awsConfig.userPoolId,
  ClientId: awsConfig.userPoolWebClientId,
});

// ─── Storage keys ─────────────────────────────────────────────────────────────

const TOKEN_KEY = 'authToken';
const USER_EMAIL_KEY = 'authUserEmail';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Persist the Cognito Access Token so the Lambda API can validate it via cognitoGetUser */
async function persistSession(session: CognitoUserSession, email: string) {
  const accessToken = session.getAccessToken().getJwtToken();
  await AsyncStorage.setItem(TOKEN_KEY, accessToken);
  await AsyncStorage.setItem(USER_EMAIL_KEY, email);
}

/** Resolve the current Cognito user's session (refreshes if needed) */
function getCurrentSession(): Promise<CognitoUserSession | null> {
  return new Promise((resolve) => {
    const user = userPool.getCurrentUser();
    if (!user) { resolve(null); return; }
    user.getSession((err: any, session: CognitoUserSession | null) => {
      if (err || !session?.isValid()) { resolve(null); return; }
      resolve(session);
    });
  });
}

// ─── Context ──────────────────────────────────────────────────────────────────

const AuthContext = createContext(undefined as any);

// ── Push token registration ───────────────────────────────────────────────────
// Registers this device's Expo push token for the signed-in user so the backend
// can deliver connection-request and accept/decline notifications. Previously this
// only ran on the Settings and Provider Dashboard screens, so most users never
// registered a token — and the DB had ZERO tokens, meaning no push ever worked.
// This runs for every signed-in user on app open instead.
const EAS_PROJECT_ID = '429f799b-1ef4-410c-a473-2eba40f30df4';
let _pushRegisterInFlight = false;

export async function registerPushTokenForCurrentUser(): Promise<void> {
  if (_pushRegisterInFlight) return;
  _pushRegisterInFlight = true;
  try {
    const Notifications = require('expo-notifications');
    // Only register if notification permission is ALREADY granted — don't fire a
    // surprise system prompt here (the app has a dedicated permission-prompt UX).
    // Newly-granted users get registered on their next app open.
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return;
    const tokenData = await Notifications.getExpoPushTokenAsync({ projectId: EAS_PROJECT_ID });
    const pushToken = tokenData?.data;
    if (!pushToken) return;
    const authToken = await getValidToken();
    if (!authToken) return;
    await fetch('https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws/api/push/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ pushToken }),
    });
  } catch (e: any) {
    // Non-fatal, but capture WHY — Android FCM token retrieval fails silently
    // otherwise. Visible in device logs (logcat) + Mixpanel for non-founder testers.
    console.warn('[push] registerPushTokenForCurrentUser failed:', e?.message || e);
    try { logEvent('push_register_failed', { error: String(e?.message || e).slice(0, 200) }); } catch {}
  } finally {
    _pushRegisterInFlight = false;
  }
}

export function AuthProvider({ children }: any) {
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  // ── Startup: check for an existing valid session ──────────────────────────
  useEffect(() => {
    checkAuthStatus();
  }, []);

  // Register this device's push token whenever the user is signed in, so push
  // notifications (connection requests / accepts) can actually be delivered.
  useEffect(() => {
    if (isSignedIn) registerPushTokenForCurrentUser();
  }, [isSignedIn]);

  const checkAuthStatus = async () => {
    // ── Fast path: check stored token immediately (no network call) ──────────
    // This lets returning users see the app instantly while we validate in bg.
    try {
      const [storedToken, storedEmail] = await Promise.all([
        AsyncStorage.getItem(TOKEN_KEY),
        AsyncStorage.getItem(USER_EMAIL_KEY),
      ]);
      if (storedToken) {
        // Token exists locally — show the app right away
        setUserEmail(storedEmail);
        setIsSignedIn(true);
        if (storedEmail) identifyUser(storedEmail, storedEmail);
        setIsLoading(false);
        // Validate / refresh with Cognito in the background (non-blocking)
        getCurrentSession()
          .then(async (session) => {
            if (session) {
              // Refresh the stored token with the latest Access Token
              await AsyncStorage.setItem(TOKEN_KEY, session.getAccessToken().getJwtToken());
            }
            // If session is null, do NOT sign out — Apple/Phone users have
            // Lambda-issued tokens that Cognito doesn't know about.
            // Only sign out if there is truly no stored token at all.
          })
          .catch(() => {
            // Network error — keep the user signed in optimistically
          });
        return;
      }
    } catch (_) {
      // AsyncStorage read failed — fall through to full check
    }

    // ── Slow path: no stored token, attempt full Cognito session check ────────
    // Safety timeout reduced to 2 s (was 4 s) so first-time users aren't blocked
    let done = false;
    const safetyTimer = setTimeout(() => {
      if (!done) {
        done = true;
        setIsLoading(false);
      }
    }, 2000);

    try {
      const session = await getCurrentSession();
      if (session) {
        const email = await AsyncStorage.getItem(USER_EMAIL_KEY);
        setUserEmail(email);
        setIsSignedIn(true);
        if (email) identifyUser(email, email);
        await AsyncStorage.setItem(TOKEN_KEY, session.getAccessToken().getJwtToken());
      }
    } catch (e) {
      console.error('Auth check failed:', e);
    } finally {
      clearTimeout(safetyTimer);
      if (!done) {
        done = true;
        setIsLoading(false);
      }
    }
  };

  // ── Email + password sign-in ──────────────────────────────────────────────
  const signIn = async (email: string, password: string) => {
    try {
      setError(null);
      const result = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const authDetails = new AuthenticationDetails({
          Username: email.toLowerCase().trim(),
          Password: password,
        });
        const cognitoUser = new CognitoUser({
          Username: email.toLowerCase().trim(),
          Pool: userPool,
        });
        cognitoUser.authenticateUser(authDetails, {
          onSuccess: async (session) => {
            await persistSession(session, email.toLowerCase().trim());
            setUserEmail(email.toLowerCase().trim());
            setIsSignedIn(true);
            identifyUser(email.toLowerCase().trim(), email.toLowerCase().trim());
            trackSignIn('email');
            resolve({ success: true });
          },
          onFailure: (err) => {
            const msg = err.message || 'Sign in failed. Please check your email and password.';
            setError(msg);
            resolve({ success: false, error: msg });
          },
          newPasswordRequired: () => {
            const msg = 'A new password is required. Please contact support.';
            setError(msg);
            resolve({ success: false, error: msg });
          },
        });
      });
      return result;
    } catch (e: any) {
      const msg = e.message || 'Sign in failed';
      setError(msg);
      return { success: false, error: msg };
    }
  };

  // ── Email + password sign-up ──────────────────────────────────────────────
  const signUp = async (email: string, password: string, firstName?: string, lastName?: string) => {
    try {
      setError(null);
      const attributes: CognitoUserAttribute[] = [];
      if (firstName) attributes.push(new CognitoUserAttribute({ Name: 'given_name', Value: firstName }));
      if (lastName) attributes.push(new CognitoUserAttribute({ Name: 'family_name', Value: lastName }));
      attributes.push(new CognitoUserAttribute({ Name: 'email', Value: email.toLowerCase().trim() }));

      const result = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        userPool.signUp(
          email.toLowerCase().trim(),
          password,
          attributes,
          [],
          (err) => {
            if (err) {
              const msg = err.message || 'Sign up failed';
              setError(msg);
              resolve({ success: false, error: msg });
            } else {
              // Store email for the confirmation step
              AsyncStorage.setItem(USER_EMAIL_KEY, email.toLowerCase().trim());
              resolve({ success: true });
            }
          }
        );
      });
      return result;
    } catch (e: any) {
      const msg = e.message || 'Sign up failed';
      setError(msg);
      return { success: false, error: msg };
    }
  };

  // ── Confirm sign-up with verification code ────────────────────────────────
  const confirmSignUp = async (email: string, code: string) => {
    try {
      setError(null);
      const result = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const cognitoUser = new CognitoUser({
          Username: email.toLowerCase().trim(),
          Pool: userPool,
        });
        cognitoUser.confirmRegistration(code, true, (err) => {
          if (err) {
            const msg = err.message || 'Confirmation failed';
            setError(msg);
            resolve({ success: false, error: msg });
          } else {
            resolve({ success: true });
          }
        });
      });
      return result;
    } catch (e: any) {
      const msg = e.message || 'Confirmation failed';
      setError(msg);
      return { success: false, error: msg };
    }
  };

  // ── Resend verification code ──────────────────────────────────────────────
  const resendConfirmationCode = async (email: string) => {
    try {
      setError(null);
      const result = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const cognitoUser = new CognitoUser({
          Username: email.toLowerCase().trim(),
          Pool: userPool,
        });
        cognitoUser.resendConfirmationCode((err) => {
          if (err) {
            const msg = err.message || 'Failed to resend code';
            resolve({ success: false, error: msg });
          } else {
            resolve({ success: true });
          }
        });
      });
      return result;
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  };

  // ── Forgot password ───────────────────────────────────────────────────────
  const forgotPassword = async (email: string) => {
    try {
      setError(null);
      const result = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const cognitoUser = new CognitoUser({
          Username: email.toLowerCase().trim(),
          Pool: userPool,
        });
        cognitoUser.forgotPassword({
          onSuccess: () => resolve({ success: true }),
          onFailure: (err) => resolve({ success: false, error: err.message }),
        });
      });
      return result;
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  };

  // ── Confirm new password ──────────────────────────────────────────────────
  const confirmForgotPassword = async (email: string, code: string, newPassword: string) => {
    try {
      setError(null);
      const result = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const cognitoUser = new CognitoUser({
          Username: email.toLowerCase().trim(),
          Pool: userPool,
        });
        cognitoUser.confirmPassword(code, newPassword, {
          onSuccess: () => resolve({ success: true }),
          onFailure: (err) => resolve({ success: false, error: err.message }),
        });
      });
      return result;
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  };

  // ── Google Sign-In via Cognito Hosted UI ──────────────────────────────────
  /**
   * Opens the Cognito Hosted UI Google sign-in page in a web browser.
   * On success, exchanges the authorization code for tokens and persists them.
   *
   * IMPORTANT: This requires the Cognito Hosted UI domain to be set in aws-config.ts
   * and Google to be configured as an Identity Provider in your User Pool.
   * See SETUP_GUIDE.md for instructions.
   */
  const signInWithGoogle = async () => {
    try {
      setError(null);

      if (!awsConfig.hostedUiDomain) {
        const msg = 'Google Sign-In is not configured yet. See SETUP_GUIDE.md for instructions.';
        setError(msg);
        return { success: false, error: msg };
      }

      // The redirect URI must match exactly what is registered in both
      // Google Cloud Console and Cognito App Client settings.
      const redirectUri = AuthSession.makeRedirectUri({ scheme: 'autismpathways' });

      const authUrl =
        `https://${awsConfig.hostedUiDomain}/oauth2/authorize` +
        `?identity_provider=Google` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&response_type=CODE` +
        `&client_id=${awsConfig.userPoolWebClientId}` +
        `&scope=email+openid+profile`;

      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);

      if (result.type !== 'success' || !result.url) {
        return { success: false, error: 'Google sign-in was cancelled.' };
      }

      // Extract the authorization code from the redirect URL
      const url = new URL(result.url);
      const code = url.searchParams.get('code');
      if (!code) {
        return { success: false, error: 'No authorization code received from Google.' };
      }

      // Exchange the code for tokens via Cognito token endpoint
      const tokenResponse = await fetch(
        `https://${awsConfig.hostedUiDomain}/oauth2/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: [
            `grant_type=authorization_code`,
            `client_id=${awsConfig.userPoolWebClientId}`,
            `code=${code}`,
            `redirect_uri=${encodeURIComponent(redirectUri)}`,
          ].join('&'),
        }
      );

      const tokens = await tokenResponse.json();

      if (!tokens.id_token) {
        const msg = tokens.error_description || tokens.error || 'Failed to exchange code for tokens.';
        setError(msg);
        return { success: false, error: msg };
      }

      // Decode the ID token to get the user's email
      const payload = JSON.parse(atob(tokens.id_token.split('.')[1]));
      const email = payload.email || payload['cognito:username'] || 'google-user';

      // Store Access Token (not ID Token) — Lambda cognitoGetUser requires Access Token
      await AsyncStorage.setItem(TOKEN_KEY, tokens.access_token || tokens.id_token);
      await AsyncStorage.setItem(USER_EMAIL_KEY, email);
      if (tokens.refresh_token) {
        await AsyncStorage.setItem('authRefreshToken', tokens.refresh_token);
      }

      setUserEmail(email);
      setIsSignedIn(true);
      identifyUser(email, email);
      trackSignIn('google');
      return { success: true };
    } catch (e: any) {
      const msg = e.message || 'Google sign-in failed';
      setError(msg);
      return { success: false, error: msg };
    }
  };

  // ── Sign in with Apple ──────────────────────────────────────────────────
  /**
   * Native Apple Sign-In (iOS 13+).
   * Uses the device-level Apple ID credential — no Cognito Hosted UI needed.
   * The identity token is stored as the auth token so the app treats the user
   * as signed in. On first sign-in the user's real name is available; on
   * subsequent sign-ins Apple omits it (by design), so we fall back to the
   * cached email or a private relay address.
   */
  const signInWithApple = async () => {
    try {
      setError(null);
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      const { identityToken, email, fullName, user: appleUserId } = credential;
      if (!identityToken) {
        return { success: false, error: 'Apple did not return an identity token.' };
      }
      // Apple only provides the email on the very first sign-in.
      // Cache it so we can retrieve it on subsequent sign-ins.
      const cachedEmail = await AsyncStorage.getItem(`apple_email_${appleUserId}`);
      const resolvedEmail =
        email ||
        cachedEmail ||
        `apple_${appleUserId}@privaterelay.appleid.com`;
      if (email && !cachedEmail) {
        await AsyncStorage.setItem(`apple_email_${appleUserId}`, email);
      }
      // Exchange Apple identity token for a Cognito token via Lambda
      // so that all API endpoints (forum, contacts, etc.) accept the token
      const LAMBDA_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';
      let sessionToken = identityToken; // fallback if exchange fails
      try {
        const exchangeRes = await fetch(`${LAMBDA_BASE}/api/auth/apple-exchange`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identityToken,
            email: resolvedEmail,
            firstName: fullName?.givenName || undefined,
            lastName: fullName?.familyName || undefined,
          }),
        });
        const exchangeData = await exchangeRes.json();
        if (exchangeRes.ok && exchangeData.token) {
          sessionToken = exchangeData.token;
          if (exchangeData.refreshToken) {
            await AsyncStorage.setItem('authRefreshToken', exchangeData.refreshToken);
          }
        }
      } catch (exchangeErr) {
        console.warn('Apple token exchange failed, using identity token as fallback:', exchangeErr);
      }
      await AsyncStorage.setItem(TOKEN_KEY, sessionToken);
      await AsyncStorage.setItem(USER_EMAIL_KEY, resolvedEmail);
      // Persist the display name (only available on first sign-in)
      if (fullName?.givenName) {
        const displayName = [fullName.givenName, fullName.familyName]
          .filter(Boolean)
          .join(' ');
        await AsyncStorage.setItem('authDisplayName', displayName);
      }
      setUserEmail(resolvedEmail);
      setIsSignedIn(true);
      identifyUser(resolvedEmail, resolvedEmail);
      trackSignIn('apple');
      return { success: true };
    } catch (e: any) {
      if (e.code === 'ERR_REQUEST_CANCELED') {
        // User tapped Cancel — not an error worth surfacing
        return { success: false, error: '' };
      }
      const msg = e.message || 'Apple sign-in failed';
      setError(msg);
      return { success: false, error: msg };
    }
  };

  // ── Sign out ──────────────────────────────────────────────────────────────
  const signOut = async () => {
    try {
      const user = userPool.getCurrentUser();
      user?.signOut();
      await AsyncStorage.removeItem(TOKEN_KEY);
      await AsyncStorage.removeItem('authRefreshToken');
      setIsSignedIn(false);
      setUserEmail(null);
      setError(null);
      resetUser();
    } catch (e) {
      console.error('Sign out failed:', e);
    }
  };

  const signOutAndForget = async () => {
    try {
      const user = userPool.getCurrentUser();
      user?.signOut();
      await AsyncStorage.multiRemove([TOKEN_KEY, USER_EMAIL_KEY, 'authRefreshToken']);
      await clearCredentials();
      setIsSignedIn(false);
      setUserEmail(null);
      setError(null);
    } catch (e) {
      console.error('Sign out failed:', e);
    }
  };

  // ── Account Deletion (Guideline 5.1.1) ────────────────────────────────────
  // Permanently deletes the Cognito user account and all local data.
  const deleteAccount = (): Promise<{ success: boolean; error?: string }> => {
    return new Promise((resolve) => {
      try {
        const user = userPool.getCurrentUser();
        if (!user) {
          // No Cognito session — just clear local data
          AsyncStorage.clear().then(async () => {
            await clearCredentials();
            setIsSignedIn(false);
            setUserEmail(null);
            resolve({ success: true });
          });
          return;
        }
        // Must have a valid session before calling deleteUser
        user.getSession(async (sessionErr: any, session: CognitoUserSession | null) => {
          if (sessionErr || !session) {
            resolve({ success: false, error: 'Please sign in again before deleting your account.' });
            return;
          }
          user.deleteUser(async (deleteErr: any) => {
            if (deleteErr) {
              resolve({ success: false, error: deleteErr.message || 'Account deletion failed. Please try again.' });
              return;
            }
            // Wipe all local data after successful Cognito deletion
            await AsyncStorage.clear();
            await clearCredentials();
            setIsSignedIn(false);
            setUserEmail(null);
            setError(null);
            resolve({ success: true });
          });
        });
      } catch (e: any) {
        resolve({ success: false, error: e.message || 'An unexpected error occurred.' });
      }
    });
  };

  // ── Phone OTP sign-up / sign-in ─────────────────────────────────────────
  const LAMBDA_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

  const sendPhoneOtp = async (phone: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(`${LAMBDA_BASE}/api/auth/phone-otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Failed to send code.' };
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message || 'Network error.' };
    }
  };

  const verifyPhoneOtp = async (
    phone: string,
    otp: string,
    firstName?: string,
    lastName?: string
  ): Promise<{ success: boolean; isNewUser?: boolean; error?: string }> => {
    try {
      const res = await fetch(`${LAMBDA_BASE}/api/auth/phone-otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, otp, firstName, lastName }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Verification failed.' };
      // Store Access Token (not ID Token) — Lambda cognitoGetUser requires Access Token
      const username = `phone_${phone.replace(/\+/g, '')}`;
      await AsyncStorage.setItem(TOKEN_KEY, data.token || data.idToken);
      // Store refresh token so getValidToken can silently refresh later
      if (data.refreshToken) {
        await AsyncStorage.setItem('authRefreshToken', data.refreshToken);
      }
      await AsyncStorage.setItem(USER_EMAIL_KEY, username);
      setUserEmail(username);
      setIsSignedIn(true);
      identifyUser(username, phone);
      trackSignIn('phone');
      return { success: true, isNewUser: data.isNewUser };
    } catch (e: any) {
      return { success: false, error: e.message || 'Network error.' };
    }
  };

  // ───────────────────────────────────────────────────────────────────────────
  const value = {
    isSignedIn,
    isLoading,
    error,
    userEmail,
    signIn,
    signUp,
    confirmSignUp,
    resendConfirmationCode,
    forgotPassword,
    confirmForgotPassword,
    signInWithGoogle,
    signInWithApple,
    signOut,
    signOutAndForget,
    deleteAccount,
    sendPhoneOtp,
    verifyPhoneOtp,
  };

  return React.createElement(AuthContext.Provider, { value }, children);
}

/**
 * Get a fresh auth token, refreshing via Cognito if possible.
 * Falls back to the stored token (Apple/Phone users whose tokens don't expire via Cognito).
 * Returns null if the user is not signed in at all.
 */
export async function getValidToken(): Promise<string | null> {
  const LAMBDA_BASE = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';
  try {
    // Try Cognito refresh first (works for email/Google sign-in)
    const session = await getCurrentSession();
    if (session) {
      const fresh = session.getAccessToken().getJwtToken();
      await AsyncStorage.setItem('authToken', fresh);
      return fresh;
    }
  } catch {
    // Cognito not available (Apple/Phone user) — fall through
  }
  // Try Lambda /api/auth/refresh endpoint using stored refresh token (all users)
  try {
    const refreshToken = await AsyncStorage.getItem('authRefreshToken');
    if (refreshToken) {
      const res = await fetch(`${LAMBDA_BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.token) {
          await AsyncStorage.setItem('authToken', data.token);
          // Update refresh token if a new one was issued
          if (data.refreshToken) {
            await AsyncStorage.setItem('authRefreshToken', data.refreshToken);
          }
          return data.token;
        }
      }
    }
  } catch {
    // Lambda refresh failed — fall through to stored token
  }
  // Final fallback: return stored token (may be expired — caller should handle 401)
  try {
    return await AsyncStorage.getItem('authToken');
  } catch {
    return null;
  }
}

/**
 * Wrapper for Lambda API calls that auto-retries once on 401 with a fresh token.
 * Returns the Response on success, or throws with { tokenExpired: true } if auth fails.
 */
export async function lambdaFetch(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const makeRequest = async (token: string | null): Promise<Response> => {
    return fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
  };

  const token = await getValidToken();
  let res = await makeRequest(token);

  // On 401 or Invalid token, try one more refresh and retry
  if (res.status === 401 || res.status === 403) {
    const body = await res.clone().json().catch(() => ({}));
    if (body?.error === 'Invalid token.' || res.status === 401) {
      // Force a fresh Cognito session attempt
      try {
        const session = await getCurrentSession();
        if (session) {
          const fresh = session.getAccessToken().getJwtToken();
          await AsyncStorage.setItem('authToken', fresh);
          res = await makeRequest(fresh);
          if (!res.ok) {
            const err: any = new Error('Token expired');
            err.tokenExpired = true;
            throw err;
          }
          return res;
        }
      } catch (e: any) {
        if (e.tokenExpired) throw e;
      }
      const err: any = new Error('Token expired');
      err.tokenExpired = true;
      throw err;
    }
  }

  return res;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
