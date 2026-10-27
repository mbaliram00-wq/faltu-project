/**
 * Partner sign-in screen — Swiggy partner-app parity.
 *
 * Measured off the live Swiggy partner console (partner.swiggy.com/food/#!/login,
 * 2026-10-21): a wordmark + rotating headline over a dark surface, a white
 * "Get Started" card (radius 20, padding 20/27) holding the identifier field
 * (radius 16, 56px tall), a full-width "Continue" (radius 5, 46px tall, grey
 * until the field is valid), the terms line, then the 3-step panel and the
 * "documents handy" list.
 */
import { Text, TextInput, View, ScrollView, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import {
  SWIGGY_AUTH,
  SWIGGY_DOCUMENTS,
  SWIGGY_HEADLINES,
  SWIGGY_STEPS,
  isValidIdentifier,
} from './auth-copy';

export interface AuthScreenProps {
  apiBase: string;
  stage: 'phone' | 'otp';
  phone: string;
  code: string;
  busy: boolean;
  error: string;
  policy: { otpLength: number; expiresIn: number; resendAfter?: number; remainingAttempts: number } | null;
  onPhone: (value: string) => void;
  onCode: (value: string) => void;
  onContinue: () => void;
  onVerify: () => void;
  onResend: () => void;
  onChangeNumber: () => void;
  /** Dev-only sign-in (token paste / seeded logins) below the main card. */
  children?: ReactNode;
}

export function AuthScreen(props: AuthScreenProps) {
  const { apiBase, stage, phone, code, busy, error, policy } = props;
  const canContinue = isValidIdentifier(phone);
  const [resendIn, setResendIn] = useState(0);
  useEffect(() => {
    if (stage !== 'otp') return;
    setResendIn(props.policy?.resendAfter ?? 60);
  }, [stage, props.policy?.resendAfter]);
  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setInterval(() => setResendIn((n) => (n <= 1 ? 0 : n - 1)), 1000);
    return () => clearInterval(id);
  }, [resendIn]);
  const ctaLabel = stage === 'phone' ? 'Continue' : 'Verify & sign in';
  const ctaEnabled = stage === 'phone' ? canContinue : code.trim().length >= 6;

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: '#141924' }]}
      contentContainerStyle={styles.scroll}
      keyboardShouldPersistTaps="handled"
    >
      {/* Wordmark + headline (Swiggy: "PARTNER WITH SWIGGY!" over a photo). */}
      <View style={styles.brand}>
        <Text style={styles.wordmark}>PARTNER WITH FALTU</Text>
        <View style={styles.brandRule} />
        <Text style={styles.headline}>{SWIGGY_HEADLINES[0]}</Text>
        <Text style={styles.subheadline}>Reach customers far away from you</Text>
      </View>

      {/* The white "Get Started" card. */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{stage === 'phone' ? 'Get Started' : 'Enter the OTP'}</Text>
        <View style={styles.helperRow}>
          <Text style={styles.helper}>
            {stage === 'phone'
              ? 'Enter a mobile number to continue'
              : `We texted a ${policy?.otpLength ?? 6}-digit code to ${phone}`}
          </Text>
          <Feather name="info" size={14} color={SWIGGY_AUTH.muted} />
        </View>
        {policy && stage === 'otp' ? (
          <Text style={styles.policy}>
            Expires in {Math.round(policy.expiresIn / 60)} min · {policy.remainingAttempts} attempt(s) left
          </Text>
        ) : null}

        {stage === 'phone' ? (
          <View style={styles.phoneRow}>
            <Text style={styles.prefix} accessibilityLabel="Country code India">+91</Text>
            <TextInput
              style={[styles.input, styles.phoneInput]}
              keyboardType="phone-pad"
              autoCapitalize="none"
              autoCorrect={false}
              value={phone}
              onChangeText={props.onPhone}
              placeholder="9876543210"
              placeholderTextColor={SWIGGY_AUTH.placeholder}
              accessibilityLabel="Phone number"
              maxLength={10}
            />
          </View>
        ) : (
          <TextInput
            style={styles.input}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            maxLength={6}
            autoCapitalize="none"
            autoCorrect={false}
            value={code}
            onChangeText={props.onCode}
            placeholder="6-digit OTP"
            placeholderTextColor={SWIGGY_AUTH.placeholder}
            accessibilityLabel="OTP code"
          />
        )}

        {error ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        <Pressable
          onPress={() => (stage === 'phone' ? props.onContinue() : props.onVerify())}
          disabled={!ctaEnabled || busy}
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
          accessibilityState={{ disabled: !ctaEnabled || busy }}
          style={[
            styles.cta,
            { backgroundColor: ctaEnabled && !busy ? SWIGGY_AUTH.cta : SWIGGY_AUTH.ctaDisabled },
          ]}
        >
          {busy ? (
            <ActivityIndicator color={SWIGGY_AUTH.onCta} />
          ) : (
            <Text
              style={[
                styles.ctaText,
                { color: ctaEnabled && !busy ? SWIGGY_AUTH.onCta : SWIGGY_AUTH.ctaDisabledText },
              ]}
            >
              {ctaLabel}
            </Text>
          )}
        </Pressable>

        {stage === 'otp' ? (
          <View style={styles.row}>
            <Pressable
              onPress={() => {
                if (resendIn > 0 || busy) return;
                setResendIn(props.policy?.resendAfter ?? 60);
                props.onResend();
              }}
              disabled={resendIn > 0 || busy}
              accessibilityRole="button"
              accessibilityLabel={resendIn > 0 ? `Resend OTP in ${resendIn} seconds` : 'Resend OTP'}
              accessibilityState={{ disabled: resendIn > 0 || busy }}
            >
              <Text style={styles.link}>{resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend OTP'}</Text>
            </Pressable>
            <Pressable onPress={props.onChangeNumber} accessibilityRole="button" accessibilityLabel="Change number">
              <Text style={styles.link}>Change number</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={styles.terms}>
          By logging in, I agree to Faltu's <Text style={styles.termsLink}>terms &amp; conditions</Text>
        </Text>
      </View>

      {/* "In just 3 easy steps" — the onboarding panel. */}
      <View style={styles.steps}>
        <Text style={styles.stepsKicker}>In just 3 easy steps</Text>
        <Text style={styles.stepsTitle}>Get your restaurant live in minutes!</Text>
        {SWIGGY_STEPS.map((s) => (
          <View key={s.step} style={styles.step}>
            <View style={styles.stepDot} />
            <View style={styles.stepBody}>
              <Text style={styles.stepLabel}>{s.step}</Text>
              <Text style={styles.stepText}>{s.title}</Text>
            </View>
          </View>
        ))}
      </View>

      {/* "Keep these documents handy" — the paperwork an onboarding needs. */}
      <View style={styles.docs}>
        <Text style={styles.docsKicker}>For an easy form filling process, you can keep these documents handy.</Text>
        {SWIGGY_DOCUMENTS.map((d) => (
          <View key={d} style={styles.docRow}>
            <Text style={styles.docBullet}>•</Text>
            <Text style={styles.docText}>{d}</Text>
          </View>
        ))}
      </View>

      {props.children}
      <Text style={styles.api}>Partner console · {apiBase}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 20, gap: 16, paddingBottom: 40 },
  brand: { alignItems: 'center', gap: 8, paddingTop: 18, paddingBottom: 4 },
  wordmark: { color: '#e7e9ee', fontSize: 12, letterSpacing: 2, fontWeight: '600' },
  brandRule: { width: 44, height: 3, borderRadius: 2, backgroundColor: SWIGGY_AUTH.cta },
  headline: { color: '#ffffff', fontSize: 26, fontWeight: '800', textAlign: 'center' },
  subheadline: { color: 'rgba(255,255,255,0.6)', fontSize: 13, textAlign: 'center' },
  card: { backgroundColor: SWIGGY_AUTH.card, borderRadius: SWIGGY_AUTH.radiusCard, paddingHorizontal: 27, paddingVertical: 20, gap: 10 },
  cardTitle: { color: SWIGGY_AUTH.heading, fontSize: 24, fontWeight: '700' },
  helperRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  helper: { color: SWIGGY_AUTH.body, fontSize: 13, flexShrink: 1 },
  policy: { color: SWIGGY_AUTH.muted, fontSize: 12 },
  input: {
    height: SWIGGY_AUTH.inputHeight,
    borderRadius: SWIGGY_AUTH.radiusInput,
    borderWidth: 1,
    borderColor: SWIGGY_AUTH.inputBorder,
    paddingHorizontal: 20,
    fontSize: 16,
    color: 'rgba(2, 6, 12, 0.92)',
    backgroundColor: '#ffffff',
  },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  prefix: { fontSize: 16, fontWeight: '700', color: 'rgba(2, 6, 12, 0.75)' },
  phoneInput: { flex: 1 },
  error: { color: '#c0392b', fontSize: 13 },
  cta: {
    height: SWIGGY_AUTH.ctaHeight,
    borderRadius: SWIGGY_AUTH.radiusCta,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  ctaText: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 18 },
  link: { color: '#2f5fd0', fontSize: 13, textDecorationLine: 'underline' },
  terms: { color: SWIGGY_AUTH.body, fontSize: 13, marginTop: 2 },
  termsLink: { color: '#2f5fd0', textDecorationLine: 'underline' },
  steps: { backgroundColor: SWIGGY_AUTH.steps, borderRadius: 16, padding: 16, gap: 10 },
  stepsKicker: { color: SWIGGY_AUTH.muted, fontSize: 13 },
  stepsTitle: { color: SWIGGY_AUTH.stepTitle, fontSize: 17, fontWeight: '700' },
  step: { flexDirection: 'row', gap: 10 },
  stepDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: SWIGGY_AUTH.cta, marginTop: 5 },
  stepBody: { flex: 1, gap: 1 },
  stepLabel: { color: SWIGGY_AUTH.stepLabel, fontSize: 12 },
  stepText: { color: SWIGGY_AUTH.stepTitle, fontSize: 14, fontWeight: '600' },
  docs: { gap: 6, paddingHorizontal: 2 },
  docsKicker: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginBottom: 2 },
  docRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  docBullet: { color: SWIGGY_AUTH.cta, fontSize: 14, lineHeight: 18 },
  docText: { color: 'rgba(255,255,255,0.78)', fontSize: 13 },
  api: { color: 'rgba(255,255,255,0.35)', fontSize: 11, textAlign: 'center', marginTop: 4 },
});
