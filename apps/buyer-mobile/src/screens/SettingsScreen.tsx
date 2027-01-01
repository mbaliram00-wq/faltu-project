/**
 * SettingsScreen — control center, not a dump of every toggle.
 *
 * IA: account summary → preferences → delivery & payments → privacy & security
 * → support → account actions. Each row shows its current value and only the
 * affordance that matches the interaction (chevron for navigation, radio for
 * selection, danger styling for destructive, nothing for static).
 *
 * Only settings the product actually backs are exposed: notification channels
 * and quiet hours (server), passkeys/sessions/history (server), addresses,
 * wallet, help, appearance (device-local). No dead rows.
 */
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme, type AppearanceMode } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { getApiClient } from '../infrastructure/apiClient';
import { SettingsRow, SettingsGroup } from '../components/SettingsRow';
import { ScreenHeader } from '../components/ScreenHeader';
import { DialogModal } from '../components/DialogModal';
import { toast } from '../components/ToastContainer';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { maxContentWidth } from '../theme/adaptive';
import { useLocale } from '../i18n/LocaleProvider';

const APPEARANCE_OPTIONS: { mode: AppearanceMode; labelKey: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { mode: 'system', labelKey: 'settings.themeSystem', icon: 'smartphone' },
  { mode: 'light', labelKey: 'settings.themeLight', icon: 'sun' },
  { mode: 'dark', labelKey: 'settings.themeDark', icon: 'moon' },
];

export function SettingsScreen() {
  const { colors, appearance, setAppearance } = useTheme();
  const { t, locale, setLocale } = useLocale();
  const navigation = useNavigation();
  const { token, setToken } = useAuth();
  const { clearToken } = useSecureAuth();
  const api = useBuyerApi();

  const [me, setMe] = useState<any>(null);
  const [pinLabel, setPinLabel] = useState<string | null>(null);
  const [pinsKnown, setPinsKnown] = useState(false);
  const [pushOn, setPushOn] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [locationPerm, setLocationPerm] = useState<string | null>(null);
  // Clear private values in the same render cycle as an account change without
  // remounting the device settings or developer token input.
  const [accountScope, setAccountScope] = useState({ token });
  const activeScope = useRef<typeof accountScope | null>(null);
  if (accountScope.token !== token) {
    setAccountScope({ token });
    setMe(null);
    setPinLabel(null);
    setPinsKnown(false);
    setPushOn(null);
    setLoading(Boolean(token));
    setLogoutOpen(false);
    setLoggingOut(false);
  }
  useLayoutEffect(() => {
    activeScope.current = accountScope;
    return () => {
      if (activeScope.current === accountScope) activeScope.current = null;
    };
  }, [accountScope]);

  // Rows must show the truth, so every open re-reads. Failures degrade per row
  // instead of blanking the whole screen.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const current = () => alive && activeScope.current === accountScope;
      if (!current()) return;
      setMe(null);
      setPinLabel(null);
      setPinsKnown(false);
      setPushOn(null);
      setLocationPerm(null);
      void Location.getForegroundPermissionsAsync()
        .then((p) => { if (current()) setLocationPerm(p.status); })
        .catch(() => { if (current()) setLocationPerm(null); });
      if (!accountScope.token) {
        setLoading(false);
        return () => { alive = false; };
      }
      setLoading(true);
      void Promise.allSettled([
        api.me(),
        api.listDeliveryPins(),
        getApiClient().getNotificationPreferences(),
      ]).then(([meR, pinsR, notifR]) => {
        if (!current()) return;
        setMe(meR.status === 'fulfilled' ? meR.value : null);
        if (pinsR.status === 'fulfilled') {
          setPinLabel(pinsR.value.items?.[0]?.label ?? null);
          setPinsKnown(true);
        }
        if (notifR.status === 'fulfilled') setPushOn(notifR.value.push);
        setLoading(false);
      });
      return () => {
        alive = false;
      };
    }, [api, accountScope]),
  );

  const handleLogout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await clearToken();
    } finally {
      setLoggingOut(false);
      setLogoutOpen(false);
    }
  }, [clearToken, loggingOut]);

  const onReportIssue = useCallback(() => {
    const subject = encodeURIComponent('Faltu app issue');
    void Linking.openURL(`mailto:help@faltu.app?subject=${subject}`).catch(() => toast('error', t('profile.reportFailed')));
  }, [t]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);
  const profileName = me ? me.name?.trim() || t('profile.addName') : t('profile.unavailable');

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingBottom: bottomPad + 24 }]}>
      <ScreenHeader title={t('settings.title')} onBack={() => navigation.goBack()} />

      <SettingsGroup>
        <SettingsRow
          icon="user"
          title={t('settings.profile')}
          description={loading && !me ? undefined : profileName}
          interaction="navigation"
          onPress={() => (navigation as any).navigate('editProfile')}
          hint={t('settings.editProfile')}
          testID="settings-identity"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">{t('settings.preferences')}</Text>
      <SettingsGroup>
        <SettingsRow
          icon="bell"
          title={t('settings.notifications')}
          description={t('settings.notificationChannelsQuietHours')}
          value={pushOn === null ? undefined : pushOn ? t('settings.appPushOn') : t('settings.appPushOff')}
          interaction="navigation"
          onPress={() => (navigation as any).navigate('notificationSettings')}
          hint={t('settings.openNotificationSettings')}
          testID="settings-notifications"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">{t('settings.appearance')}</Text>
      <SettingsGroup>
        {APPEARANCE_OPTIONS.map((opt) => (
          <AppearanceRow
            key={opt.mode}
            label={t(opt.labelKey)}
            icon={opt.icon}
            selected={appearance === opt.mode}
            onPress={() => setAppearance(opt.mode)}
            hintContext={t('settings.appearanceSuffix')}
            testID={`settings-appearance-${opt.mode}`}
          />
        ))}
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">{t('settings.language')}</Text>
      <SettingsGroup>
        {(['en', 'hi', 'bho'] as const).map((id) => (
          <AppearanceRow
            key={id}
            label={id === 'en' ? 'English' : id === 'hi' ? 'हिन्दी' : 'भोजपुरी'}
            icon="type"
            selected={locale === id}
            onPress={() => setLocale(id)}
            hintContext={t('settings.languageSuffix')}
            testID={`settings-language-${id}`}
          />
        ))}
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">{t('settings.delivery')}</Text>
      <SettingsGroup>
        <SettingsRow
          icon="map-pin"
          title={t('settings.addresses')}
          description={t('settings.addressDescription')}
          value={loading ? t('profile.loading') : pinsKnown ? pinLabel ?? t('profile.addPin') : t('profile.unavailable')}
          interaction="navigation"
          onPress={() => (navigation as any).navigate('addressPicker')}
          hint={t('settings.addressHint')}
          testID="settings-addresses"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">{t('settings.privacy')}</Text>
      <SettingsGroup>
        <SettingsRow
          icon="navigation"
          title={t('settings.location')}
          description={
            locationPerm === 'granted'
              ? t('settings.locationGranted')
              : locationPerm === 'denied'
                ? t('settings.locationDenied')
                : locationPerm === null ? t('profile.unavailable') : t('settings.locationUndecided')
          }
          value={
            locationPerm === 'granted' ? t('notificationSettings.allowed') : locationPerm === 'denied' ? t('notificationSettings.blocked') : locationPerm ? t('notificationSettings.ask') : undefined
          }
          interaction="action"
          onPress={() => {
            if (locationPerm === 'granted' || locationPerm === 'denied') void Linking.openSettings().catch(() => toast('error', t('settings.permissionFailed')));
            else void Location.requestForegroundPermissionsAsync().then((p) => setLocationPerm(p.status)).catch(() => toast('error', t('settings.permissionFailed')));
          }}
          hint={t('settings.locationHint')}
          testID="settings-location-permission"
        />
        <SettingsRow
          icon="shield"
          title={t('settings.privacyRow')}
          description={t('settings.privacyDescription')}
          interaction="navigation"
          onPress={() => (navigation as any).navigate('privacy')}
          hint={t('settings.privacyHint')}
          testID="settings-privacy"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">{t('settings.support')}</Text>
      <SettingsGroup>
        <SettingsRow
          icon="help-circle"
          title={t('settings.help')}
          description={t('settings.helpDescription')}
          interaction="navigation"
          onPress={() => (navigation as any).navigate('help')}
          hint={t('settings.help')}
          testID="settings-help"
        />
        <SettingsRow
          icon="message-circle"
          title={t('settings.reportIssue')}
          description={t('settings.reportDescription')}
          interaction="action"
          onPress={onReportIssue}
          hint={t('settings.reportHint')}
          testID="settings-report"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">{t('settings.account')}</Text>
      <SettingsGroup>
        <SettingsRow
          icon="log-out"
          title={t('settings.logout')}
          description={t('settings.accountDeviceOnly')}
          interaction="action"
          destructive
          onPress={() => setLogoutOpen(true)}
          hint={t('settings.logoutHint')}
          testID="settings-logout"
        />
      </SettingsGroup>

      {__DEV__ ? (
        <View>
          <Text style={styles.section} accessibilityRole="header">{t('settings.developer')}</Text>
          <TextInput
            style={styles.input}
            multiline
            value={token}
            onChangeText={setToken}
            placeholder={t('settings.jwtPlaceholder')}
            autoCapitalize="none"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t('settings.jwtLabel')}
          />
        </View>
      ) : null}

      <DialogModal
        visible={logoutOpen}
        title={t('settings.logoutTitle')}
        body={t('settings.logoutBody')}
        loading={loggingOut}
        onClose={() => setLogoutOpen(false)}
        actions={[
          { label: t('settings.staySignedIn'), kind: 'secondary', onPress: () => undefined },
          { label: t('settings.logout'), kind: 'destructive', onPress: handleLogout },
        ]}
      />
    </ScrollView>
  );
}

function AppearanceRow({
  label,
  icon,
  selected,
  onPress,
  hintContext,
  testID,
}: {
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  selected: boolean;
  onPress: () => void;
  hintContext: string;
  testID: string;
}) {
  const { colors } = useTheme();
  const { t } = useLocale();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected }}
      accessibilityHint={`${t(selected ? 'settings.currentlySelected' : 'settings.select')} ${label.toLowerCase()} ${hintContext}`}
      testID={testID}
      style={rowStyles.row}
    >
      <View style={[rowStyles.icon, { backgroundColor: colors.accentPale }]}>
        <Feather name={icon} size={16} color={colors.accentDeep}  importantForAccessibility="no" />
      </View>
      <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]}>{label}</Text>
      <Feather
        name={selected ? 'check-circle' : 'circle'}
        size={20}
        color={selected ? colors.accent : colors.border}
        importantForAccessibility="no"
      />
    </TouchableOpacity>
  );
}

const rowStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: MIN_TAP_TARGET + 8,
  },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised },
    content: { padding: 16, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    section: { ...type.caption, color: colors.textMuted, fontWeight: '700', marginTop: 20, marginBottom: 4 },
    input: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      padding: 8,
      fontSize: 13,
      color: colors.text,
      backgroundColor: colors.surface,
      minHeight: 60,
    },
  });
}
