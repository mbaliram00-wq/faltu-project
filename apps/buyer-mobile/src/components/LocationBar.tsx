/**
 * LocationBar — header address bar showing current location + serviceability.
 * Taps open the address picker. Shows red banner when not serviceable.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useLocation } from '../state/LocationContext';
import { useNavigation } from '@react-navigation/native';

export function LocationBar() {
  const { colors, radius, space } = useTheme();
  const navigation = useNavigation();
  const { lat, lng, label, citySlug, serviceable, loading, error, serviceError, requestLocation, recheckServiceability } = useLocation();

  const displayLabel =
    label ?? citySlug ?? (lat != null && lng != null ? `${lat.toFixed(3)}, ${lng.toFixed(3)}` : null);

  return (
    <TouchableOpacity
      style={[styles.bar, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space.sm }]}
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
      accessibilityLabel={displayLabel ? `Delivering to ${displayLabel}` : 'Set delivery location'}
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
          ) : citySlug ? (
            <Text style={[type.caption, { color: serviceable === false ? colors.danger : colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.6}>
              {serviceable === false ? 'Not delivering here' : citySlug}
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
    paddingVertical: 10,
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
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
