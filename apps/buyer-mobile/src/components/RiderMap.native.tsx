import React from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';
import type { RiderMapProps } from './RiderMap';

/**
 * Real map strip for the tracking screen, centered on the rider's latest fix.
 * Android tiles need EXPO_PUBLIC_GOOGLE_MAPS_API_KEY at prebuild (app.config.ts);
 * iOS falls to Apple Maps — no key.
 */
export default function RiderMap({ lat, lng, height = 200 }: RiderMapProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  return (
    <View
      style={[styles.box, { borderColor: colors.border, height }]}
      testID="rider-map-card"
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('tracking.liveRiderMap')}
    >
      <MapView
        style={StyleSheet.absoluteFill}
        /* Controlled-ish region: each poll recenters on the newest fix. */
        region={{
          latitude: lat,
          longitude: lng,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        }}
        showsMyLocationButton={false}
        showsUserLocation={false}
        toolbarEnabled={false}
      >
        <Marker coordinate={{ latitude: lat, longitude: lng }} title={t('tracking.yourRider')} description={t('tracking.livePosition')} />
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: 12,
  },
});
