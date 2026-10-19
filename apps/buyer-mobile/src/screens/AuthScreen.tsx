/**
 * AuthScreen — phone number + OTP verification flow (wired to /auth/otp/send + /auth/otp/verify).
 * Current backend only supports JWT paste (dev); this screen is the consumer-ready replacement.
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
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { apiBaseUrl } from '../config/apiBaseUrl';

type Phase = 'phone' | 'otp';

export function AuthScreen() {
  const { colors } = useTheme();
  const { setToken } = useSecureAuth();
  const [phase, setPhase] = useState<Phase>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => { if (cooldownRef.current) clearInterval(cooldownRef.current); };
  }, []);

  const startCooldown = useCallback(() => {
    if (cooldownRef.current) clearInterval(cooldownRef.current);
    setCooldown(60);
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
    const clean = phone.replace(/\D/g, '');
    if (clean.length < 10) { setError('Enter a valid 10-digit number'); return; }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${apiBaseUrl()}/auth/otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: clean }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error?.message ?? body.message ?? `Request failed (${res.status})`);
      }
      setPhase('otp');
      startCooldown();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to send OTP');
    } finally {
      setLoading(false);
    }
  }, [phone, startCooldown]);

  const verifyOtp = useCallback(async () => {
    if (otp.length < 4) { setError('Enter the OTP'); return; }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${apiBaseUrl()}/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Server contract: { phone, code } → { token, refreshToken, userId, role }
        body: JSON.stringify({ phone: phone.replace(/\D/g, ''), code: otp }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error?.message ?? body.message ?? `Verification failed (${res.status})`);
      }
      const { token, refreshToken } = await res.json();
      await setToken(token, refreshToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  }, [phone, otp, setToken]);

  const devLoginEnabled = __DEV__ && process.env.EXPO_PUBLIC_DEV_LOGIN === '1';
  const [devLoading, setDevLoading] = useState(false);
  const devLogin = useCallback(async () => {
    setDevLoading(true);
    setError('');
    try {
      const res = await fetch(`${apiBaseUrl()}/auth/dev-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: '11111111-1111-4111-8111-111111111111', role: 'buyer' }),
      });
      if (!res.ok) throw new Error(`Dev login failed (${res.status})`);
      const { token, refreshToken } = await res.json();
      await setToken(token, refreshToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Dev login failed');
    } finally {
      setDevLoading(false);
    }
  }, [setToken]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const phoneDigits = phone.replace(/\D/g, '');
  const phoneReady = phoneDigits.length === 10;

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Feather name="lock" size={40} color={colors.accent} style={styles.lockIcon} />
        <Text style={styles.title}>Sign in to Faltu</Text>
        <Text style={styles.subtitle}>
          {phase === 'phone' ? 'Enter your phone number' : `OTP sent to ${phone}`}
        </Text>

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
                accessibilityLabel="Phone number"
                testID="auth-phone-input"
              />
            </View>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: colors.accent }, (loading || !phoneReady) && styles.btnDisabled]}
              onPress={() => void requestOtp()}
              disabled={loading || !phoneReady}
              testID="auth-send-otp"
              accessibilityRole="button"
              accessibilityLabel="Send OTP"
              accessibilityState={{ disabled: loading || !phoneReady, busy: loading }}
            >
              {loading ? <ActivityIndicator size="small" color={colors.textOnAccent} /> : <Text style={styles.btnText}>Send OTP</Text>}
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.form}>
            <TextInput
              style={styles.input}
              value={otp}
              onChangeText={(t: string) => setOtp(t.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit OTP"
              keyboardType="number-pad"
              maxLength={6}
              autoFocus
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="One-time password"
              testID="auth-otp-input"
            />
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: colors.accent }, loading && styles.btnDisabled]}
              onPress={() => void verifyOtp()}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel="Verify OTP"
              accessibilityState={{ disabled: loading, busy: loading }}
            >
              {loading ? <ActivityIndicator size="small" color={colors.textOnAccent} /> : <Text style={styles.btnText}>Verify</Text>}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border }, cooldown > 0 && styles.btnDisabled]}
              onPress={() => void requestOtp()}
              disabled={cooldown > 0 || loading}
              accessibilityRole="button"
              accessibilityLabel={cooldown > 0 ? `Resend OTP in ${cooldown} seconds` : 'Resend OTP'}
              accessibilityState={{ disabled: cooldown > 0 || loading }}
            >
              <Text style={[styles.btnText, { color: cooldown > 0 ? colors.textMuted : colors.text }]}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: 'transparent' }]}
              onPress={() => { setPhase('phone'); setOtp(''); setError(''); }}
              accessibilityRole="button"
              accessibilityLabel="Change phone number"
            >
              <Text style={[styles.btnText, { color: colors.textMuted }]}>Change number</Text>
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

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 24, paddingTop: 72, flexGrow: 1 },
    title: { ...type.title, color: colors.text, textAlign: 'center', marginBottom: 4 },
    subtitle: { ...type.body, color: colors.textMuted, textAlign: 'center', marginBottom: 24 },
    error: { ...type.label, textAlign: 'center', marginBottom: 12 },
    form: { gap: 12 },
    phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    prefix: { fontSize: 16, fontWeight: '600' },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 10, padding: 12,
      minHeight: 48, backgroundColor: colors.surface, color: colors.text, fontSize: 16,
    },
    btn: { paddingVertical: 14, borderRadius: 10, alignItems: 'center', minHeight: 48, justifyContent: 'center' },
    btnDisabled: { opacity: DISABLED_OPACITY },
    btnText: { color: colors.textOnAccent, fontWeight: '600', fontSize: 16 },
    container: { flex: 1 },
    lockIcon: { alignSelf: 'center', marginBottom: 16 },
    errorCol: { color: colors.statusError },
  });
}
