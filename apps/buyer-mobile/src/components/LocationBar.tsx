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

export function LocationBar() {
  const { colors, space } = useTheme();
  const navigation = useNavigation();
  const { lat, lng, label, citySlug, serviceable, delivery, loading, error, serviceError, requestLocation, recheckServiceability } = useLocation();

  const displayLabel =
    label ?? citySlug ?? (lat != null && lng != null ? 'Current location' : null);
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
        } else if (!lat && !error) {
          void requestLocation();
        } else {
          navigation.navigate('addressPicker' as never);
        }
      }}
      testID="home-location-bar"
      accessibilityRole="button"
      accessibilityLabel={
        displayLabel ? `Delivering to ${displayLabel}${promise ? `, ${promise}` : ''}` : 'Set delivery location'
      }
      accessibilityLiveRegion="polite"
    >
      <Feather name="map-pin" size={16} color={serviceable === false ? colors.danger : colors.accent} />
      {loading ? (
        <ActivityIndicator size="small" color={colors.accent} style={{ marginLeft: 6 }} />
      ) : error ? (
        <Text style={[type.label, styles.label, { color: colors.danger }]} numberOfLines={1} maxFontSizeMultiplier={1.6}>
          {error} — tap to set address
        </Text>
      ) : displayLabel ? (
        <View style={styles.label}>
          <Text style={[type.bodyStrong, { color: colors.text }]} numberOfLines={1} maxFontSizeMultiplier={1.6}>{displayLabel}</Text>
          {serviceError ? (
            // The check failed — never claimed as "not delivering here".
            <Text style={[type.caption, { color: colors.danger }]} numberOfLines={1} maxFontSizeMultiplier={1.6}>
              Can't check delivery — tap to retry
            </Text>
          ) : serviceable === false ? (
            <Text style={[type.caption, { color: colors.danger }]} numberOfLines={1} maxFontSizeMultiplier={1.6}>
              Not delivering here
            </Text>
          ) : promise ? (
            <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.6}>
              {promise}
            </Text>
          ) : citySlug ? (
            <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.6}>
              {citySlug}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={[type.label, styles.label, { color: colors.textMuted }]}>Set location</Text>
      )}
      {serviceable === false && (
        <View style={[styles.dot, { backgroundColor: colors.danger }]} />
      )}
      <Feather name="chevron-right" size={14} color={colors.textMuted} style={{ marginLeft: 'auto' }} />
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
