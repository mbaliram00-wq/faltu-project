import React, { useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Constants from 'expo-constants';
import MapView from 'react-native-maps';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useLocale } from '../i18n/LocaleProvider';
import type { AddressPinMapProps } from './AddressPinMap';

export default function AddressPinMap({
  initialLocation,
  onConfirm,
  onCancel,
}: AddressPinMapProps) {
  const { colors, radius } = useTheme();
  const { t } = useLocale();
  const [region, setRegion] = useState({
    latitude: initialLocation.lat,
    longitude: initialLocation.lng,
    latitudeDelta: 0.006,
    longitudeDelta: 0.006,
  });

  // iOS uses Apple Maps. Android Google tiles require the existing restricted
  // Maps SDK key at prebuild; never render an empty map as if it were usable.
  const androidConfig = Constants.expoConfig?.android?.config as
    | { googleMaps?: { apiKey?: string } }
    | undefined;
  const androidMapKey = androidConfig?.googleMaps?.apiKey;
  const mapReady = Platform.OS !== 'android' || Boolean(androidMapKey);

  return (
    <View style={[styles.root, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}>
      {mapReady ? (
        <>
          <View style={styles.mapFrame}>
            <MapView
              style={StyleSheet.absoluteFill}
              initialRegion={region}
              onRegionChangeComplete={(next: { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number }) => setRegion({
                latitude: next.latitude,
                longitude: next.longitude,
                latitudeDelta: next.latitudeDelta,
                longitudeDelta: next.longitudeDelta,
              })}
              rotateEnabled={false}
              pitchEnabled={false}
              showsCompass={false}
              showsMyLocationButton={false}
              showsUserLocation={false}
              toolbarEnabled={false}
            />
            <View pointerEvents="none" style={styles.centerPin}>
              <Feather name="map-pin" size={34} color={colors.danger}  importantForAccessibility="no" />
            </View>
          </View>
          <Text style={[type.caption, { color: colors.textMuted, paddingHorizontal: 12, paddingTop: 10 }]}>
            {t('addr.moveMap')}
          </Text>
          <Text style={[type.caption, { color: colors.textMuted, paddingHorizontal: 12, paddingTop: 4 }]} accessibilityLabel={t('map.selectedCoordinates')}>
            {region.latitude.toFixed(5)}, {region.longitude.toFixed(5)}
          </Text>
          <View style={styles.actions}>
            <TouchableOpacity
              onPress={onCancel}
              style={[styles.secondary, { borderColor: colors.border, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel={t('addr.mapCancel')}
            >
              <Text style={[type.label, { color: colors.text }]}>{t('addr.mapCancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onConfirm({ lat: region.latitude, lng: region.longitude })}
              style={[styles.primary, { backgroundColor: colors.accent, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel={t('addr.useMapPin')}
            >
              <Text style={[type.label, { color: colors.textOnAccentPrimary }]}>{t('addr.useMapPin')}</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : (
        <View style={styles.unavailable}>
          <Feather name="map" size={24} color={colors.textMuted}  importantForAccessibility="no" />
          <Text style={[type.body, { color: colors.text, textAlign: 'center' }]}>
            {t('addr.mapUnavailable')}
          </Text>
          <TouchableOpacity
            onPress={onCancel}
            style={[styles.secondary, { borderColor: colors.border, borderRadius: radius.sm }]}
            accessibilityRole="button"
          >
            <Text style={[type.label, { color: colors.text }]}>{t('addr.mapCancel')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, marginBottom: 12 },
  mapFrame: { height: 280, position: 'relative' },
  centerPin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -17, marginTop: -34 },
  actions: { flexDirection: 'row', gap: 8, padding: 12 },
  primary: { flex: 1, minHeight: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  secondary: { minHeight: MIN_TAP_TARGET, minWidth: 84, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1 },
  unavailable: { minHeight: 180, padding: 18, alignItems: 'center', justifyContent: 'center', gap: 12 },
});
