/**
 * AuthScreen — phone number + OTP verification flow (wired to /auth/otp/send + /auth/otp/verify).
 */
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { toPhoneE164 } from '@faltu/utils/phone';
import { LoginOtpError, sendLoginOtp, verifyLoginOtp } from '@faltu/utils/login-otp';
import { useLocale } from '../i18n/LocaleProvider';
import { useNavigation, useRoute } from '@react-navigation/native';
import { checkoutResumeParams } from '../utils/authContinuation';
import { useBottomChrome } from '../hooks/useBottomChrome';

type Phase = 'phone' | 'otp';

const SEED_BUYER_ID = '11111111-1111-4111-8111-111111111111';
const E2E_BUYER_ID = process.env.EXPO_PUBLIC_E2E_BUYER_ID;

export function AuthScreen() {
  const { colors } = useTheme();
  const { t } = useLocale();
  const { setToken } = useSecureAuth();
  const { width } = useWindowDimensions();
  const compact = width < 360;
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const resumeCheckout = useMemo(() => checkoutResumeParams(route.params), [route.params]);

  const completeSignIn = useCallback(async (accessToken: string, refreshToken?: string, buyerId?: string) => {
    await setToken(accessToken, refreshToken, buyerId);
    if (resumeCheckout) {
      // This screen is inside CartStack only for the checkout continuation.
      // Replace it so Back returns to the cart, not the sign-in form.
      navigation.replace('checkout', resumeCheckout);
    }
  }, [navigation, resumeCheckout, setToken]);
  const [phase, setPhase] = useState<Phase>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [otpLength, setOtpLength] = useState(6);
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const otpInputRef = useRef<any>(null);

  useEffect(() => {
    return () => { if (cooldownRef.current) clearInterval(cooldownRef.current); };
  }, []);

  const startCooldown = useCallback((seconds = 60) => {
    if (cooldownRef.current) clearInterval(cooldownRef.current);
    setCooldown(seconds > 0 ? seconds : 60);
    cooldownRef.current = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          if (cooldownRef.current) clearInterval(cooldownRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  const requestOtp = useCallback(async () => {
    if (!toPhoneE164(phone)) { setError(t('auth.invalidPhone')); return; }
    setLoading(true);
    setError('');
    try {
      const policy = await sendLoginOtp(apiBaseUrl(), phone);
      setOtpLength(policy.otpLength);
      setPhase('otp');
      startCooldown(policy.resendAfter);
    } catch (e) {
      setError(e instanceof LoginOtpError ? e.message : t('auth.sendFailed'));
    } finally {
      setLoading(false);
    }
  }, [phone, startCooldown, t]);

  const verifyOtp = useCallback(async () => {
    if (otp.length < otpLength) { setError(t('auth.otpShort')); return; }
    setLoading(true);
    setError('');
    try {
      const session = await verifyLoginOtp(apiBaseUrl(), phone, otp);
      await completeSignIn(session.token, session.refreshToken, session.role === 'buyer' ? session.userId : undefined);
    } catch (e) {
      setError(e instanceof LoginOtpError ? e.message : t('auth.verifyFailed'));
    } finally {
      setLoading(false);
    }
  }, [phone, otp, otpLength, completeSignIn, t]);

  const devLoginEnabled = __DEV__ && process.env.EXPO_PUBLIC_DEV_LOGIN === '1';
  const [devLoading, setDevLoading] = useState(false);
  const devLogin = useCallback(async () => {
    setDevLoading(true);
    setError('');
    try {
      const res = await fetch(`${apiBaseUrl()}/auth/dev-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: __DEV__ && E2E_BUYER_ID && E2E_BUYER_ID.trim()
            ? E2E_BUYER_ID.trim()
            : SEED_BUYER_ID,
          role: 'buyer',
        }),
      });
      if (!res.ok) throw new Error(`Dev login failed (${res.status})`);
      const { token, refreshToken } = await res.json();
      await completeSignIn(token, refreshToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Dev login failed');
    } finally {
      setDevLoading(false);
    }
  }, [completeSignIn]);

  const styles = useMemo(() => makeStyles(colors, compact), [colors, compact]);
  const bottomChrome = useBottomChrome(false);
  const phoneDigits = phone.replace(/\D/g, '');
  const phoneReady = phoneDigits.length === 10;

  // OTP cells
  const otpCells = useMemo(() => {
    const cells = [];
    for (let i = 0; i < otpLength; i++) {
      cells.push(otp[i] || '');
    }
    return cells;
  }, [otp, otpLength]);

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingBottom: resumeCheckout ? 24 : bottomChrome }]} keyboardShouldPersistTaps="handled">
        {resumeCheckout ? (
          <TouchableOpacity
            style={styles.backToCart}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel={t('auth.backToCart')}
            testID="auth-back-to-cart"
          >
            <Feather name="arrow-left" size={16} color={colors.accent}  importantForAccessibility="no" />
            <Text style={[type.label, { color: colors.accent }]}>{t('auth.backToCart')}</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.header}>
          <Feather name="lock" size={32} color={colors.accent}  importantForAccessibility="no" />
          <Text style={styles.title}>{t('auth.title')}</Text>
          <Text style={styles.subtitle}>
            {phase === 'phone'
              ? (resumeCheckout ? t('auth.checkoutSubtitle') : t('auth.subtitle'))
              : `${t('auth.otpSent')} ${toPhoneE164(phone) ?? phone}`}
          </Text>
        </View>

        {error ? <Text style={[styles.error, styles.errorCol]} accessibilityRole="alert" testID="auth-error">{error}</Text> : null}

        {phase === 'phone' ? (
          <View style={styles.form}>
            <View style={styles.phoneRow}>
              <Text style={[styles.prefix, { color: colors.text }]}>+91</Text>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={phone}
                onChangeText={(t: string) => setPhone(t.replace(/\D/g, '').slice(0, 10))}
                placeholder="9876543210"
                keyboardType="phone-pad"
                maxLength={10}
                autoComplete="tel"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t('auth.phoneLabel')}
                testID="auth-phone-input"
              />
            </View>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: colors.accent }, (loading || !phoneReady) && styles.btnDisabled]}
              onPress={() => void requestOtp()}
              disabled={loading || !phoneReady}
              testID="auth-send-otp"
              accessibilityRole="button"
              accessibilityLabel={t('auth.continue')}
              accessibilityState={{ disabled: loading || !phoneReady, busy: loading }}
            >
              {loading ? <ActivityIndicator size="small" color={colors.textOnAccentPrimary} /> : <Text style={[styles.btnText, { color: colors.textOnAccentPrimary }]}>{t('auth.continue')}</Text>}
            </TouchableOpacity>
            <Text style={styles.legal}>{t('auth.legal')}</Text>
          </View>
        ) : (
          <View style={styles.form}>
            <View style={styles.otpContainer}>
              <TextInput
                ref={otpInputRef}
                style={styles.otpInputOverlay}
                value={otp}
                onChangeText={(value: string) => setOtp(value.replace(/\D/g, '').slice(0, otpLength))}
                keyboardType="number-pad"
                maxLength={otpLength}
                autoFocus
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                caretHidden
                accessibilityLabel={t('auth.otpLabel')}
                accessibilityHint={t('auth.otpShort')}
                testID="auth-otp-input"
              />
              <View
                style={styles.otpCells}
                pointerEvents="none"
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                {otpCells.map((digit, i) => (
                  <View
                    key={i}
                    style={[styles.otpCell, { borderColor: i === otp.length ? colors.accent : colors.borderStrong, backgroundColor: colors.surface }]}
                  >
                    <Text style={[styles.otpDigit, { color: colors.text }]}>{digit}</Text>
                  </View>
                ))}
              </View>
            </View>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: colors.accent }, (loading || otp.length < otpLength) && styles.btnDisabled]}
              onPress={() => void verifyOtp()}
              disabled={loading || otp.length < otpLength}
              testID="auth-verify-otp"
              accessibilityRole="button"
              accessibilityLabel={t('auth.verify')}
              accessibilityState={{ disabled: loading || otp.length < otpLength, busy: loading }}
            >
              {loading ? <ActivityIndicator size="small" color={colors.textOnAccentPrimary} /> : <Text style={[styles.btnText, { color: colors.textOnAccentPrimary }]}>{t('auth.verify')}</Text>}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border }, (cooldown > 0 || loading) && styles.btnDisabled]}
              onPress={() => void requestOtp()}
              disabled={cooldown > 0 || loading}
              testID="auth-resend-otp"
              accessibilityRole="button"
              accessibilityLabel={cooldown > 0 ? t('auth.resendInSeconds').replace('{seconds}', String(cooldown)) : t('auth.resend')}
              accessibilityState={{ disabled: cooldown > 0 || loading, busy: loading }}
            >
              <Text style={[styles.btnText, { color: cooldown > 0 ? colors.textMuted : colors.text }]}>
                {cooldown > 0 ? t('auth.resendInSeconds').replace('{seconds}', String(cooldown)) : t('auth.resend')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: 'transparent' }]}
              onPress={() => { setPhase('phone'); setOtp(''); setError(''); }}
              accessibilityRole="button"
              accessibilityLabel={t('auth.changeNumber')}
            >
              <Text style={[styles.btnText, { color: colors.textMuted }]}>{t('auth.changeNumber')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {devLoginEnabled ? (
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border, marginTop: 20 }, devLoading && styles.btnDisabled]}
            onPress={() => void devLogin()}
            disabled={devLoading}
            testID="auth-dev-login"
            accessibilityRole="button"
            accessibilityLabel="Continue as seed buyer (dev)"
            accessibilityState={{ disabled: devLoading, busy: devLoading }}
          >
            <Text style={[styles.btnText, { color: colors.textMuted, fontSize: 14 }]}>
              {devLoading ? 'Signing in…' : 'Continue as seed buyer (dev)'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors'], compact: boolean) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    root: { flex: 1 },
    content: { padding: compact ? 16 : 24, paddingTop: 64, flexGrow: 1 },
    backToCart: { minHeight: 48, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, marginBottom: 12 },
    header: { alignItems: 'center', marginBottom: 32 },
    title: { ...type.title, color: colors.text, textAlign: 'center', marginTop: 12, marginBottom: 4 },
    subtitle: { ...type.body, color: colors.textMuted, textAlign: 'center' },
    error: { ...type.label, textAlign: 'center', marginBottom: 12, color: colors.danger },
    errorCol: {},
    form: { gap: 16 },
    phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    prefix: { fontSize: 16, fontWeight: '600' },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 10, padding: 12,
      minHeight: 48, backgroundColor: colors.surface, color: colors.text, fontSize: 16,
    },
    btn: {
      minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8,
    },
    btnDisabled: { opacity: 0.5 },
    btnText: { ...type.label, fontSize: 16, fontWeight: '600', textAlign: 'center' },
    legal: { ...type.caption, color: colors.textMuted, textAlign: 'center', marginTop: 8 },
    otpContainer: { position: 'relative', marginBottom: 8 },
    otpInputOverlay: {
      position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1,
      color: 'transparent', backgroundColor: 'transparent', fontSize: 1, padding: 0,
    },
    otpCells: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
    otpCell: {
      flex: 1, height: 48, maxWidth: 48, borderRadius: 10, borderWidth: 1,
      alignItems: 'center', justifyContent: 'center',
    },
    otpDigit: { fontSize: 20, fontWeight: '600' },
  });
}
