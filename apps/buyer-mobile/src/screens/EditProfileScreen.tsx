/**
 * EditProfileScreen — display name + email only.
 * Phone is identity: change needs OTP flow (not built), shown read-only.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { ScreenHeader } from '../components/ScreenHeader';
import { AppButton } from '../components/AppButton';
import { DialogModal } from '../components/DialogModal';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';
import { isValidEmail } from '../utils/email';
import { useLocale } from '../i18n/LocaleProvider';

export function EditProfileScreen() {
  const { token } = useAuth();
  // Follow the existing FavoritesScreen pattern; never use the token as a key.
  const [scope, setScope] = useState({ token, revision: 0 });
  if (scope.token !== token) {
    setScope({ token, revision: scope.revision + 1 });
    return null;
  }
  return <EditProfileContent key={scope.revision} signedIn={Boolean(token)} />;
}

function EditProfileContent({ signedIn }: { signedIn: boolean }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState({ name: '', email: '' });
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadRetry, setLoadRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [leaveAction, setLeaveAction] = useState<any | null>(null);
  const dirty = name !== saved.name || email !== saved.email;
  const allowLeave = useRef(false);
  const saveScope = useRef({ active: false, generation: 0, pending: false });

  useLayoutEffect(() => {
    const scope = saveScope.current;
    scope.active = true;
    return () => {
      scope.active = false;
      scope.generation += 1;
      scope.pending = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoaded(false);
    setStatus('');
    if (!signedIn) {
      setLoading(false);
      setStatus(t('aux.signInTitle'));
      return;
    }
    void api
      .me()
      .then((me) => {
        if (!alive) return;
        const next = {
          name: typeof me.name === 'string' ? me.name : '',
          email: typeof me.email === 'string' ? me.email : '',
        };
        setName(next.name);
        setEmail(next.email);
        setSaved(next);
        setPhone(typeof me.phone === 'string' ? me.phone : '');
        setLoaded(true);
      })
      .catch(() => { if (alive) setStatus(t('edit.loadFailed')); })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api, loadRetry, signedIn, t]);

  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e) => {
      if (!dirty || saving || allowLeave.current) return;
      e.preventDefault();
      setLeaveAction(e.data.action);
    });
    return unsub;
  }, [navigation, dirty, saving, t]);

  const save = useCallback(async () => {
    const scope = saveScope.current;
    if (!signedIn || !scope.active || scope.pending || saving || loading || !loaded) return;
    const nextName = name.trim().replace(/\s+/g, ' ');
    const nextEmail = email.trim();
    if (!isValidEmail(nextEmail)) {
      setStatus(t('edit.invalidEmail'));
      return;
    }
    scope.pending = true;
    const owner = scope.generation;
    const current = () => scope.active && scope.generation === owner;
    setSaving(true);
    setStatus('');
    try {
      await api.updateMe({ name: nextName, email: nextEmail });
      if (!current()) return;
      setSaved({ name: nextName, email: nextEmail });
      toast('success', t('edit.profileUpdated'));
      allowLeave.current = true;
      navigation.goBack();
    } catch (e) {
      if (current()) setStatus(errorMessage(e));
    } finally {
      if (current()) {
        scope.pending = false;
        setSaving(false);
      }
    }
  }, [api, name, email, navigation, saving, loading, loaded, signedIn, t]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <ScreenHeader title={t('edit.title')} onBack={() => navigation.goBack()} />
      {status ? (
        <Text
          style={[type.caption, styles.status, { color: colors.statusError }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {status}
        </Text>
      ) : null}

      {signedIn && !loading && !loaded ? (
        <AppButton title={t('tracking.retry')} onPress={() => setLoadRetry((n) => n + 1)} testID="edit-load-retry" />
      ) : null}
      <Text style={styles.label} accessibilityRole="text">
        {t('edit.name')}
      </Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={t('edit.fullName')}
        placeholderTextColor={colors.textMuted}
        maxLength={60}
        autoCapitalize="words"
        editable={loaded && !loading && !saving}
        accessibilityLabel={t('edit.nameA11y')}
        testID="edit-name-input"
      />

      <Text style={styles.label} accessibilityRole="text">
        {t('edit.email')}
      </Text>
      <TextInput
        style={styles.input}
        value={email}
        onChangeText={setEmail}
        placeholder="you@example.com"
        placeholderTextColor={colors.textMuted}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        editable={loaded && !loading && !saving}
        accessibilityLabel={t('edit.emailA11y')}
        testID="edit-email-input"
      />
      <Text style={[type.caption, { color: colors.textMuted }]}>{t('edit.emailNote')}</Text>
      {email && !isValidEmail(email) ? (
        <Text style={[type.caption, { color: colors.statusError, marginTop: 4 }]} accessibilityRole="alert">
          {t('edit.invalidEmail')}
        </Text>
      ) : null}

      <Text style={styles.label} accessibilityRole="text">
        {t('edit.phone')}
      </Text>
      <View style={[styles.input, styles.readonly]} accessibilityLabel={`${t('edit.phone')}: ${phone || t('edit.notSet')}`}>
        <Text style={[type.body, { color: colors.textMuted }]}>{phone || t('edit.notSet')}</Text>
      </View>
      <Text style={[type.caption, { color: colors.textMuted }]}>{t('edit.phoneNote')}</Text>

      <View style={styles.actions}>
        <AppButton title={loading ? t('edit.loading') : saving ? t('edit.saving') : t('edit.save')} onPress={() => void save()} disabled={!loaded || loading || saving || !dirty || (email.trim() !== '' && !isValidEmail(email))} testID="edit-save" />
      </View>
      <DialogModal
        visible={leaveAction !== null}
        title={t('edit.discardTitle')}
        body={t('edit.discardBody')}
        onClose={() => setLeaveAction(null)}
        actions={[
          { label: t('addr.cancel'), kind: 'secondary', onPress: () => setLeaveAction(null) },
          {
            label: t('edit.discard'),
            kind: 'destructive',
            onPress: () => {
              const action = leaveAction;
              allowLeave.current = true;
              setLeaveAction(null);
              if (action) navigation.dispatch(action);
            },
          },
        ]}
      />
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised },
    content: { padding: 16, paddingBottom: 40, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    status: { marginTop: 4, marginBottom: 8 },
    label: { ...type.caption, color: colors.textMuted, fontWeight: '700', marginTop: 14, marginBottom: 6 },
    input: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 10,
      padding: 12,
      minHeight: 48,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 16,
    },
    readonly: { justifyContent: 'center' },
    actions: { marginTop: 24 },
  });
}
