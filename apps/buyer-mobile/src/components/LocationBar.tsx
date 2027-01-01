/**
 * LocationBar — address as operational fact, not a card.
 * Taps open the address picker. Danger color when not serviceable.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useLocation } from '../state/LocationContext';
import { useNavigation } from '@react-navigation/native';
import { locationSubtitle } from '../utils/locationPromise';
import { useLocale } from '../i18n/LocaleProvider';

export function LocationBar() {
  const { colors, space } = useTheme();
  const navigation = useNavigation();
  const { t } = useLocale();
  const { lat, lng, label, citySlug, serviceable, delivery, loading, error, serviceError, requestLocation, recheckServiceability } = useLocation();

  const displayLabel =
    label ?? citySlug ?? (lat != null && lng != null ? t('location.current') : null);
  // The promise belongs here (next to the address), not in a chip below it.
  const promise = locationSubtitle({ serviceable, serviceError, delivery });

  return (
    <TouchableOpacity
      style={[styles.bar, { paddingHorizontal: space['2xs'] }]}
      onPress={() => {
        // After a failed lookup, go straight to manual entry instead of retrying the same call.
        if (serviceError && lat != null && lng != null) {
          // Check failed with a fix already on hand — retry the check, not
          // the address book (the sub-line promises a retry).
          recheckServiceability();
        } else if ((lat == null || lng == null) && !error) {
          void requestLocation();
        } else {
          navigation.navigate('addressPicker' as never);
        }
      }}
      testID="home-location-bar"
      accessibilityRole="button"
      accessibilityLabel={
        displayLabel ? `${t('location.deliveringTo').replace('{address}', displayLabel)}${promise ? `, ${promise}` : ''}` : t('location.set')
      }
      accessibilityLiveRegion="polite"
    >
      <Feather name="map-pin" size={16} color={serviceable === false ? colors.danger : colors.accent} importantForAccessibility="no" />
      {loading ? (
        <ActivityIndicator size="small" color={colors.accent} style={{ marginLeft: 6 }} />
      ) : error ? (
        <Text style={[type.label, styles.label, { color: colors.danger }]} numberOfLines={2}>
          {error} — {t('location.tapSet')}
        </Text>
      ) : displayLabel ? (
        <View style={styles.label}>
          <Text style={[type.bodyStrong, { color: colors.text, flexShrink: 1 }]} numberOfLines={2}>{displayLabel}</Text>
          {serviceError ? (
            // The check failed — never claimed as "not delivering here".
            <Text style={[type.caption, { color: colors.danger }]} numberOfLines={2}>
              {t('location.serviceCheckFailed')}
            </Text>
          ) : serviceable === false ? (
            <Text style={[type.caption, { color: colors.danger }]} numberOfLines={2}>
              {t('location.notDelivering')}
            </Text>
          ) : promise ? (
            <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={2}>
              {promise}
            </Text>
          ) : citySlug ? (
            <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={2}>
              {citySlug}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={[type.label, styles.label, { color: colors.textMuted }]}>{t('location.set')}</Text>
      )}
      {serviceable === false && (
        <View style={[styles.dot, { backgroundColor: colors.danger }]} />
      )}
      <Feather name="chevron-right" size={14} color={colors.textMuted} style={{ marginLeft: 'auto' }} importantForAccessibility="no" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    minHeight: 48,
    gap: 8,
  },
  label: {
    flex: 1,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
