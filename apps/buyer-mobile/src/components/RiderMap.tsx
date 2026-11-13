import { Platform } from 'react-native';

/**
 * Live rider fix on a real map (Swiggy-style tracking strip).
 *
 * Platform split: the MapView implementation lives in RiderMap.native.tsx so
 * web bundles never pull react-native-maps (no web target). On web the
 * existing "Open in Maps" link stays the map affordance.
 */
export interface RiderMapProps { lat: number; lng: number; height?: number }

export default function RiderMap(_props: RiderMapProps): null {
  void Platform.OS; // web no-op
  return null;
}
