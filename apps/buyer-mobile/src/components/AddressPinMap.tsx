import type { ReactNode } from 'react';

export interface AddressPinMapPoint {
  lat: number;
  lng: number;
}

export interface AddressPinMapProps {
  initialLocation: AddressPinMapPoint;
  onConfirm: (point: AddressPinMapPoint) => void;
  onCancel: () => void;
}

/**
 * Platform resolution keeps react-native-maps out of the web bundle.
 * Native iOS/Android implementation is AddressPinMap.native.tsx.
 */
export default function AddressPinMap(_props: AddressPinMapProps): ReactNode {
  return null;
}
