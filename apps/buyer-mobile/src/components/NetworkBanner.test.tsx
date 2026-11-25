import React, { type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

// Vitest's happy-dom environment cannot render native React Native through
// @testing-library/react-native reliably: its native entry needs the Metro
// transformer and the renderer peer. Follow the existing a11y-labels.test.tsx
// host-element contract pattern without altering the production component.
vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  StyleSheet: { create: <T,>(styles: T): T => styles },
  Text: () => null,
  TouchableOpacity: () => null,
  View: () => null,
}));

vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({
    colors: {
      networkOffline: '#B42318',
      networkSlow: '#B54708',
      textOnAccent: '#FFFFFF',
      textOnWarning: '#FFFFFF',
    },
    isDark: false,
  }),
}));

vi.mock('../i18n/LocaleProvider', () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));

vi.mock('@expo/vector-icons', () => ({ Feather: () => null }));

import { NetworkBanner } from './NetworkBanner';

interface HostProps {
  accessibilityRole?: string;
  accessibilityLabel?: string;
  accessibilityLiveRegion?: string;
  testID?: string;
  onPress?: () => void;
  children?: ReactNode;
}

function getBanner(state: 'slow' | 'api_unreachable', onRetry?: () => void): ReactElement<HostProps> {
  const element = NetworkBanner({ state, onRetry });
  if (!React.isValidElement<HostProps>(element)) throw new Error('Expected network status banner');
  return element;
}

function getRetry(banner: ReactElement<HostProps>): ReactElement<HostProps> | undefined {
  return React.Children.toArray(banner.props.children)
    .filter((child): child is ReactElement<HostProps> => React.isValidElement<HostProps>(child))
    .find((child) => child.props.testID === 'network-retry');
}

describe('NetworkBanner static accessibility and retry contract', () => {
  it('describes an unreachable Faltu API without calling it a device internet outage', () => {
    const onRetry = vi.fn();
    const banner = getBanner('api_unreachable', onRetry);
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(banner.props.accessibilityLabel).toBe('network.unreachable');
    expect(banner.props.accessibilityLiveRegion).toBe('assertive');

    const retry = getRetry(banner);
    expect(retry?.props.accessibilityRole).toBe('button');
    expect(retry?.props.accessibilityLabel).toBe('network.retry');
    expect(retry?.props.onPress).toBe(onRetry);
    retry?.props.onPress?.();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the slow-API state distinct and announces it politely', () => {
    const banner = getBanner('slow', () => undefined);
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(banner.props.accessibilityLabel).toBe('network.slow');
    expect(banner.props.accessibilityLiveRegion).toBe('polite');
    expect(getRetry(banner)?.props.accessibilityLabel).toBe('network.retry');
  });

  it('omits a retry control if the caller cannot retry', () => {
    expect(getRetry(getBanner('api_unreachable'))).toBeUndefined();
  });

  it('renders nothing when the Faltu API is reachable', () => {
    expect(NetworkBanner({ state: 'online', onRetry: vi.fn() })).toBeNull();
  });
});
