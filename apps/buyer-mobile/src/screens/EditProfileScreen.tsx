/**
 * EditProfileScreen — display name + email only.
 * Phone is identity: change needs OTP flow (not built), shown read-only.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { ScreenHeader } from '../components/ScreenHeader';
import { AppButton } from '../components/AppButton';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';
import { useLocale } from '../i18n/LocaleProvider';

export function EditProfileScreen() {
  const { colors } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState({ name: '', email: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const dirty = name !== saved.name;
  const allowLeave = useRef(false);

  useEffect(() => {
    let alive = true;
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
      })
      .catch((e) => alive && setStatus(errorMessage(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api]);

  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e) => {
      if (!dirty || saving || allowLeave.current) return;
      e.preventDefault();
      Alert.alert(t('edit.discardTitle'), undefined, [
        { text: t('addr.cancel'), style: 'cancel' },
        { text: t('edit.discard'), style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
      ]);
    });
    return unsub;
  }, [navigation, dirty, saving, t]);

  const save = useCallback(async () => {
    if (saving) return;
    const nextName = name.trim().replace(/\s+/g, ' ');
    setSaving(true);
    setStatus('');
    try {
      await api.updateMe({ name: nextName });
      toast('success', 'Profile updated');
      allowLeave.current = true;
      navigation.goBack();
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }, [api, name, navigation, saving]);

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
        editable={!saving}
        accessibilityLabel="Name"
        testID="edit-name-input"
      />

      <Text style={styles.label} accessibilityRole="text">
        {t('edit.email')}
      </Text>
      <View style={[styles.input, styles.readonly]} accessibilityLabel={`Email ${email || 'not set'}`} testID="edit-email-input">
        <Text style={[type.body, { color: colors.textMuted }]}>{email || 'Not set'}</Text>
      </View>
      <Text style={[type.caption, { color: colors.textMuted }]}>{t('edit.emailNote')}</Text>

      <Text style={styles.label} accessibilityRole="text">
        {t('edit.phone')}
      </Text>
      <View style={[styles.input, styles.readonly]} accessibilityLabel={`Phone ${phone || 'not set'}`}>
        <Text style={[type.body, { color: colors.textMuted }]}>{phone || 'Not set'}</Text>
      </View>
      <Text style={[type.caption, { color: colors.textMuted }]}>{t('edit.phoneNote')}</Text>

      <View style={styles.actions}>
        <AppButton title={loading ? 'Loading…' : t('edit.save')} onPress={() => void save()} disabled={loading || saving || !dirty} testID="edit-save" />
      </View>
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
