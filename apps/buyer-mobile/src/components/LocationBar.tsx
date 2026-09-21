/**
 * LocationBar — header address bar showing current location + serviceability.
 * Taps open the address picker. Shows red banner when not serviceable.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useLocation } from '../state/LocationContext';
import { useNavigation } from '@react-navigation/native';

export function LocationBar() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { lat, lng, label, citySlug, serviceable, loading, error, requestLocation } = useLocation();

  const displayLabel = label ?? citySlug ?? (lat != null ? `${lat.toFixed(3)}, ${lng?.toFixed(3)}` : null);

  return (
    <TouchableOpacity
      style={[styles.bar, { backgroundColor: colors.surface, borderColor: colors.border }]}
      onPress={() => {
        if (!lat) {
          void requestLocation();
        } else {
          navigation.navigate('addressPicker' as never);
        }
      }}
      accessibilityRole="button"
      accessibilityLabel={displayLabel ? `Delivering to ${displayLabel}` : 'Set delivery location'}
    >
      <Feather name="map-pin" size={16} color={serviceable === false ? colors.danger : colors.accent} />
      {loading ? (
        <ActivityIndicator size="small" color={colors.accent} style={{ marginLeft: 6 }} />
      ) : error ? (
        <Text style={[styles.label, { color: colors.danger }]} numberOfLines={1}>
          {error} — tap to set address
        </Text>
      ) : displayLabel ? (
        <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>
          {displayLabel}{serviceable === false ? ' — not delivering here' : ''}
        </Text>
      ) : (
        <Text style={[styles.label, { color: colors.textMuted }]}>Set location</Text>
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '500',
    flex: 1,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
