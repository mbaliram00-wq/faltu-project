/**
 * Privacy & security — sessions, passkeys, sign-in history, account deletion
 * (POST confirm → DELETE /auth/me, then the session ends).
 */
import React, { useCallback, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { ScreenHeader } from '../components/ScreenHeader';
import { SettingsRow, SettingsGroup } from '../components/SettingsRow';
import { SkeletonView } from '../components/SkeletonView';
import { useLocale } from '../i18n/LocaleProvider';
import { maxContentWidth } from '../theme/adaptive';

interface Session { sessionId: string; deviceType: string; lastActiveAt: string; revoked: boolean }
interface Credential { credentialId: string; createdAt: string }
interface History { deviceId: string; ip: string; at: string }

function maskIp(ip: string): string {
  const parts = ip.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  return '';
}

export function PrivacyScreen() {
  const { colors } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { clearToken } = useSecureAuth();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [keys, setKeys] = useState<Credential[] | null>(null);
  const [history, setHistory] = useState<History[] | null>(null);
  const [sessionsError, setSessionsError] = useState('');
  const [keysError, setKeysError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [keysLoading, setKeysLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState('');
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError('');
    try {
      const rows = await api.listSessions();
      setSessions(rows.filter((row) => !row.revoked));
    } catch (e) {
      setSessionsError(errorMessage(e));
    } finally {
      setSessionsLoading(false);
    }
  }, [api]);

  const loadKeys = useCallback(async () => {
    setKeysLoading(true);
    setKeysError('');
    try {
      setKeys(await api.listCredentials());
    } catch (e) {
      setKeysError(errorMessage(e));
    } finally {
      setKeysLoading(false);
    }
  }, [api]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      setHistory((await api.loginHistory()).slice(0, 8));
    } catch (e) {
      setHistoryError(errorMessage(e));
    } finally {
      setHistoryLoading(false);
    }
  }, [api]);

  const load = useCallback(() => {
    setError('');
    void Promise.all([loadSessions(), loadKeys(), loadHistory()]);
  }, [loadSessions, loadKeys, loadHistory]);

  const sectionLoadError = (retry: () => void, testID: string) => (
    <View style={{ marginTop: 6, marginBottom: 8 }}>
      <Text style={styles.hint} accessibilityRole="alert">{t('privacy.loadError')}</Text>
      <TouchableOpacity
        onPress={retry}
        accessibilityRole="button"
        accessibilityLabel={t('privacy.retry')}
        testID={testID}
        style={{ alignSelf: 'flex-start', minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 8 }}
      >
        <Text style={{ color: colors.accent, fontWeight: '600' }}>{t('privacy.retry')}</Text>
      </TouchableOpacity>
    </View>
  );

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const revoke = (id: string) => {
    Alert.alert(t('privacy.revoke'), id, [
      { text: t('addr.cancel'), style: 'cancel' },
      {
        text: t('privacy.revoke'),
        style: 'destructive',
        onPress: () => {
          void api.revokeSession(id).then(load).catch((e) => setError(errorMessage(e)));
        },
      },
    ]);
  };

  const dropKey = (id: string) => {
    Alert.alert(t('privacy.deleteKey'), undefined, [
      { text: t('addr.cancel'), style: 'cancel' },
      {
        text: t('privacy.deleteKey'),
        style: 'destructive',
        onPress: () => {
          void api.deleteCredential(id).then(load).catch((e) => setError(errorMessage(e)));
        },
      },
    ]);
  };

  const deleteAccount = () => {
    Alert.alert(t('privacy.deleteAccount'), t('privacy.deleteAccountBody'), [
      { text: t('addr.cancel'), style: 'cancel' },
      {
        text: t('privacy.deleteAccount'),
        style: 'destructive',
        onPress: () => {
          // Server anonymizes the account; dropping the local token ends the
          // session so the app gates back to sign-in even if the call payload
          // lingers on screen.
          void api
            .deleteAccount()
            .then(() => clearToken())
            .catch((e) => setError(errorMessage(e)));
        },
      },
    ]);
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <ScreenHeader title={t('privacy.title')} onBack={() => navigation.goBack()} />
      {error ? <Text style={[type.caption, { color: colors.statusError }]} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}

      <Text style={styles.section} accessibilityRole="header">{t('privacy.sessions')}</Text>
      {sessions === null && sessionsLoading ? (
        <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.6, heightPx: 16 }]} />
      ) : null}
      {sessionsError ? sectionLoadError(() => void loadSessions(), 'privacy-retry-sessions') : null}
      {sessions !== null ? (sessions.length === 0 ? (
        <Text style={styles.hint}>{t('privacy.emptySessions')}</Text>
      ) : (
        <SettingsGroup>
          {sessions.map((s) => (
            <SettingsRow
              key={s.sessionId}
              icon="smartphone"
              title={s.deviceType || 'Device'}
              description={new Date(s.lastActiveAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
              interaction="action"
              destructive
              onPress={() => revoke(s.sessionId)}
              hint={t('privacy.revoke')}
            />
          ))}
        </SettingsGroup>
      )) : null}

      <Text style={styles.section} accessibilityRole="header">{t('privacy.passkeys')}</Text>
      {keys === null && keysLoading ? (
        <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.6, heightPx: 16 }]} />
      ) : null}
      {keysError ? sectionLoadError(() => void loadKeys(), 'privacy-retry-keys') : null}
      {keys !== null ? (keys.length === 0 ? (
        <Text style={styles.hint}>{t('privacy.emptyKeys')}</Text>
      ) : (
        <SettingsGroup>
          {keys.map((k) => (
            <SettingsRow
              key={k.credentialId}
              icon="key"
              title={k.credentialId.slice(0, 8)}
              description={new Date(k.createdAt).toLocaleDateString('en-IN')}
              interaction="action"
              destructive
              onPress={() => dropKey(k.credentialId)}
              hint={t('privacy.deleteKey')}
            />
          ))}
        </SettingsGroup>
      )) : null}

      <Text style={styles.section} accessibilityRole="header">{t('privacy.history')}</Text>
      {history === null && historyLoading ? (
        <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.6, heightPx: 16 }]} />
      ) : null}
      {historyError ? sectionLoadError(() => void loadHistory(), 'privacy-retry-history') : null}
      {history !== null ? (history.length === 0 ? (
        <Text style={styles.hint}>{t('privacy.emptyHistory')}</Text>
      ) : (
        <View>
          {history.map((h) => (
            <Text key={`${h.at}-${h.deviceId}`} style={[type.body, { color: colors.text, marginBottom: 8 }]}>
              {h.deviceId || 'Device'}
              {'\n'}
              <Text style={styles.hint}>
                {[new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }), maskIp(h.ip)].filter(Boolean).join(' · ')}
              </Text>
            </Text>
          ))}
        </View>
      )) : null}

      <Text style={styles.section} accessibilityRole="header">{t('privacy.deleteAccount')}</Text>
      <SettingsGroup>
        <SettingsRow
          icon="trash"
          title={t('privacy.deleteAccount')}
          description={t('privacy.deleteAccountBody')}
          interaction="action"
          destructive
          onPress={deleteAccount}
          hint={t('privacy.deleteAccount')}
        />
      </SettingsGroup>
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised },
    content: { padding: 16, paddingBottom: 40, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    section: { ...type.caption, color: colors.textMuted, fontWeight: '700', marginTop: 20, marginBottom: 4 },
    hint: { ...type.body, color: colors.textMuted },
  });
}
