/**
 * RiderMap contract: the rider's fix lands as a Marker coordinate inside a
 * MapView. Direct invocation + element-tree walk (same pattern as
 * a11y-labels.test.tsx — no test renderer in this package).
 */
import { describe, expect, it, vi } from 'vitest';
import React from 'react';

vi.mock('react-native', () => ({
  View: (_props: unknown) => null,
  StyleSheet: { create: <T,>(s: T): T => s, hairlineWidth: 1, absoluteFill: {} },
  Platform: { OS: 'android' },
}));

vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({ colors: { border: '#e5e5e5' } }),
}));

vi.mock('../i18n/LocaleProvider', async () => {
  const { t } = await vi.importActual<typeof import('../i18n/account')>('../i18n/account');
  return { useLocale: () => ({ locale: 'en', t: (key: string) => t('en', key) }) };
});

vi.mock('react-native-maps', () => ({
  default: (_props: unknown) => null,
  Marker: (_props: unknown) => null,
}));

import { Marker } from 'react-native-maps';
import RiderMap from './RiderMap.native';

function visit(
  node: unknown,
  fn: (el: { type: unknown; props: Record<string, unknown> }) => void,
): void {
  const el = node as { type?: unknown; props?: Record<string, unknown> } | null;
  if (!el || typeof el !== 'object' || !el.props) return;
  const props = el.props as Record<string, unknown>;
  fn({ type: el.type, props });
  const kids = props.children;
  if (Array.isArray(kids)) {
    for (const kid of kids) visit(kid, fn);
  } else {
    visit(kids, fn);
  }
}

describe('RiderMap.native', () => {
  it('centers the map and pins the rider fix', () => {
    const tree = RiderMap({ lat: 28.4595, lng: 77.0266 }) as React.ReactElement;
    let mapRegion: unknown;
    let markerCoord: unknown;
    visit(tree, (el) => {
      if (el.type === Marker) markerCoord = el.props.coordinate;
      if (el.props.region) mapRegion = el.props.region;
    });
    expect(mapRegion).toMatchObject({ latitude: 28.4595, longitude: 77.0266 });
    expect(markerCoord).toMatchObject({ latitude: 28.4595, longitude: 77.0266 });
  });
});
