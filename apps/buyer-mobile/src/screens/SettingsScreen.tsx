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
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme, type AppearanceMode } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { getApiClient } from '../infrastructure/apiClient';
import { SettingsRow, SettingsGroup } from '../components/SettingsRow';
import { ScreenHeader } from '../components/ScreenHeader';
import { SkeletonView } from '../components/SkeletonView';
import { DialogModal } from '../components/DialogModal';
import { toast } from '../components/ToastContainer';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { maxContentWidth } from '../theme/adaptive';

const APPEARANCE_OPTIONS: { mode: AppearanceMode; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { mode: 'system', label: 'System', icon: 'smartphone' },
  { mode: 'light', label: 'Light', icon: 'sun' },
  { mode: 'dark', label: 'Dark', icon: 'moon' },
];

export function SettingsScreen() {
  const { colors, appearance, setAppearance } = useTheme();
  const navigation = useNavigation();
  const { token, setToken } = useAuth();
  const { clearToken } = useSecureAuth();
  const api = useBuyerApi();

  const [me, setMe] = useState<any>(null);
  const [pinLabel, setPinLabel] = useState<string | null>(null);
  const [pushOn, setPushOn] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [locationPerm, setLocationPerm] = useState<string | null>(null);

  // Rows must show the truth, so every open re-reads. Failures degrade per row
  // instead of blanking the whole screen.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void Promise.allSettled([
        api.me(),
        api.listDeliveryPins().catch(() => ({ items: [] })),
        getApiClient().getNotificationPreferences(),
      ]).then(([meR, pinsR, notifR]) => {
        if (!alive) return;
        if (meR.status === 'fulfilled') setMe(meR.value);
        if (pinsR.status === 'fulfilled') setPinLabel(pinsR.value.items?.[0]?.label ?? null);
        if (notifR.status === 'fulfilled') setPushOn(notifR.value.push);
        void Location.getForegroundPermissionsAsync().then((p) => setLocationPerm(p.status));
        setLoading(false);
      });
      return () => {
        alive = false;
      };
    }, [api]),
  );

  const handleLogout = useCallback(async () => {
    setLogoutOpen(false);
    await clearToken();
  }, [clearToken]);

  const onReportIssue = useCallback(() => {
    const subject = encodeURIComponent('Faltu app issue');
    void Linking.openURL(`mailto:help@faltu.app?subject=${subject}`);
  }, []);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);
  const displayName = me?.name?.trim() || me?.phone || 'Your account';
  // One line only — a wrapped email pushes the Edit chip out of the card.
  const identitySub = me?.email || me?.phone || 'Add your name and email';

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingBottom: bottomPad + 24 }]}>
      <ScreenHeader title="Settings" onBack={() => navigation.goBack()} />

      {/* Account summary — the entry point to editing yourself. */}
      <TouchableOpacity
        onPress={() => (navigation as any).navigate('editProfile')}
        accessibilityRole="button"
        accessibilityLabel={`Account: ${displayName}. ${identitySub}. Edit profile`}
        testID="settings-identity"
        style={[styles.identity, { borderColor: colors.border, backgroundColor: colors.surface }]}
      >
        {loading && !me ? (
          <View style={styles.identityLoading}>
            <SkeletonView blocks={[{ kind: 'avatar', widthRatio: 0.12, heightPx: 48 }, { kind: 'text', widthRatio: 0.5, heightPx: 16 }]} />
          </View>
        ) : (
          <>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={styles.identityBody}>
              <Text style={[type.bodyStrong, { color: colors.text }]} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={styles.identitySub} numberOfLines={2}>
                {identitySub}
              </Text>
            </View>
            <View style={styles.editChip}>
              <Feather name="edit-2" size={14} color={colors.accentDeep} />
              <Text style={[type.caption, { color: colors.accentDeep }]}>Edit</Text>
            </View>
          </>
        )}
      </TouchableOpacity>

      <Text style={styles.section} accessibilityRole="header">Preferences</Text>
      <SettingsGroup>
        <SettingsRow
          icon="bell"
          title="Notifications"
          description="Channels and quiet hours"
          value={pushOn === null ? undefined : pushOn ? 'Push on' : 'Push off'}
          interaction="navigation"
          onPress={() => (navigation as any).navigate('notificationSettings')}
          hint="Opens notification settings"
          testID="settings-notifications"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">Appearance</Text>
      <SettingsGroup>
        {APPEARANCE_OPTIONS.map((opt) => (
          <AppearanceRow
            key={opt.mode}
            label={opt.label}
            icon={opt.icon}
            selected={appearance === opt.mode}
            onPress={() => setAppearance(opt.mode)}
          />
        ))}
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">Delivery & payments</Text>
      <SettingsGroup>
        <SettingsRow
          icon="map-pin"
          title="Addresses"
          description="Delivery pins"
          value={pinLabel ?? 'Add a delivery pin'}
          interaction="navigation"
          onPress={() => (navigation as any).navigate('addressPicker')}
          hint="Opens address management"
          testID="settings-addresses"
        />
        <SettingsRow
          icon="credit-card"
          title="Wallet"
          description="Balance and payouts"
          interaction="navigation"
          onPress={() => (navigation as any).navigate('wallet')}
          hint="Opens your wallet"
          testID="settings-wallet"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">Privacy</Text>
      <SettingsGroup>
        <SettingsRow
          icon="navigation"
          title="Location access"
          description={
            locationPerm === 'granted'
              ? 'Faltu can find your delivery location'
              : locationPerm === 'denied'
                ? 'Blocked — delivery pin must be picked on the map'
                : 'Not asked yet'
          }
          value={
            locationPerm === 'granted' ? 'Allowed' : locationPerm === 'denied' ? 'Blocked' : locationPerm ? 'Ask' : undefined
          }
          interaction="action"
          onPress={() => {
            if (locationPerm === 'granted' || locationPerm === 'denied') void Linking.openSettings();
            else void Location.requestForegroundPermissionsAsync().then((p) => setLocationPerm(p.status));
          }}
          hint="Opens Android location settings, or asks for permission"
          testID="settings-location-permission"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">Support</Text>
      <SettingsGroup>
        <SettingsRow
          icon="help-circle"
          title="Help center"
          description="Answers about orders, returns and delivery"
          interaction="navigation"
          onPress={() => (navigation as any).navigate('help')}
          hint="Opens the help center"
          testID="settings-help"
        />
        <SettingsRow
          icon="message-circle"
          title="Report an issue"
          description="Email the team — help@faltu.app"
          interaction="action"
          onPress={onReportIssue}
          hint="Opens your email app"
          testID="settings-report"
        />
      </SettingsGroup>

      <Text style={styles.section} accessibilityRole="header">Account</Text>
      <SettingsGroup>
        <SettingsRow
          icon="log-out"
          title="Log out"
          description="Signs out this device only"
          interaction="action"
          destructive
          onPress={() => setLogoutOpen(true)}
          hint="Asks for confirmation before signing out"
          testID="settings-logout"
        />
      </SettingsGroup>

      {__DEV__ ? (
        <View>
          <Text style={styles.section} accessibilityRole="header">Developer</Text>
          <TextInput
            style={styles.input}
            multiline
            value={token}
            onChangeText={setToken}
            placeholder="JWT from pnpm mint-token…"
            autoCapitalize="none"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="JWT authentication token"
          />
        </View>
      ) : null}

      <DialogModal
        visible={logoutOpen}
        title="Log out?"
        body="You will need to sign in again to order. Your cart and saved addresses stay on this device."
        onClose={() => setLogoutOpen(false)}
        actions={[
          { label: 'Stay signed in', kind: 'secondary', onPress: () => {} },
          { label: 'Log out', kind: 'destructive', onPress: () => void handleLogout() },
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
}: {
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected }}
      accessibilityHint={`${selected ? 'Currently selected' : 'Selects'} ${label.toLowerCase()} appearance`}
      testID={`settings-appearance-${label.toLowerCase()}`}
      style={rowStyles.row}
    >
      <View style={[rowStyles.icon, { backgroundColor: colors.accentPale }]}>
        <Feather name={icon} size={16} color={colors.accentDeep} />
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
    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 12,
      borderRadius: 12,
      borderWidth: StyleSheet.hairlineWidth,
      minHeight: MIN_TAP_TARGET + 8,
    },
    identityLoading: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
    identityBody: { flex: 1, gap: 2 },
    identitySub: { color: colors.textMuted, fontSize: 13 },
    avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
    avatarText: { color: colors.textOnAccent, fontSize: 20, fontWeight: '700' },
    editChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.accentPale, minHeight: MIN_TAP_TARGET - 16 },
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
