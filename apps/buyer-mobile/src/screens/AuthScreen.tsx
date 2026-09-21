/**
 * AuthScreen — phone number + OTP verification flow.
 * Stubs requestOtp/verifyOtp — wire to Firebase Auth or backend OTP endpoint when available.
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
      const res = await fetch(`${apiBaseUrl()}/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: clean }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? `Request failed (${res.status})`);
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
        body: JSON.stringify({ phone: phone.replace(/\D/g, ''), otp }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? `Verification failed (${res.status})`);
      }
      const { accessToken, refreshToken } = await res.json();
      await setToken(accessToken, refreshToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  }, [phone, otp, setToken]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Feather name="lock" size={40} color={colors.accent} style={styles.lockIcon} />
        <Text style={styles.title}>Sign in to Faltu</Text>
        <Text style={styles.subtitle}>
          {phase === 'phone' ? 'Enter your phone number' : `OTP sent to ${phone}`}
        </Text>

        {error ? <Text style={[styles.error, styles.errorCol]} accessibilityRole="alert">{error}</Text> : null}

        {phase === 'phone' ? (
          <View style={styles.form}>
            <View style={styles.phoneRow}>
              <Text style={[styles.prefix, { color: colors.text }]}>+91</Text>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={phone}
                onChangeText={setPhone}
                placeholder="98765 43210"
                keyboardType="phone-pad"
                maxLength={10}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Phone number"
              />
            </View>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: colors.accent }, loading && styles.btnDisabled]}
              onPress={() => void requestOtp()}
              disabled={loading}
              accessibilityRole="button"
            >
              {loading ? <ActivityIndicator size="small" color={colors.textOnAccent} /> : <Text style={styles.btnText}>Send OTP</Text>}
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.form}>
            <TextInput
              style={styles.input}
              value={otp}
              onChangeText={setOtp}
              placeholder="Enter OTP"
              keyboardType="number-pad"
              maxLength={6}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="One-time password"
            />
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: colors.accent }, loading && styles.btnDisabled]}
              onPress={() => void verifyOtp()}
              disabled={loading}
              accessibilityRole="button"
            >
              {loading ? <ActivityIndicator size="small" color={colors.textOnAccent} /> : <Text style={styles.btnText}>Verify</Text>}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border }]}
              onPress={() => { setPhase('phone'); setOtp(''); setError(''); }}
              disabled={cooldown > 0}
              accessibilityRole="button"
            >
              <Text style={[styles.btnText, { color: cooldown > 0 ? colors.textMuted : colors.text }]}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Change number'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 24, justifyContent: 'center', minHeight: 400 },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, textAlign: 'center', marginBottom: 4 },
    subtitle: { fontSize: 14, color: colors.textMuted, textAlign: 'center', marginBottom: 24 },
    error: { fontSize: 13, textAlign: 'center', marginBottom: 12 },
    form: { gap: 12 },
    phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    prefix: { fontSize: 16, fontWeight: '600' },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 12,
      minHeight: 48, backgroundColor: colors.surface, color: colors.text, fontSize: 16,
    },
    btn: { paddingVertical: 14, borderRadius: 8, alignItems: 'center', minHeight: 48, justifyContent: 'center' },
    btnDisabled: { opacity: DISABLED_OPACITY },
    btnText: { color: colors.textOnAccent, fontWeight: '600', fontSize: 16 },
    container: { flex: 1 },
    lockIcon: { alignSelf: 'center', marginBottom: 16 },
    errorCol: { color: colors.statusError },
  });
}
