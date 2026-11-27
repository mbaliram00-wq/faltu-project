import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

// The Node/happy-dom TSX gate cannot transform React Native's Flow sources.
// Keep real React rendering and event dispatch, mocking only the native hosts.
vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  return {
    AppState: { currentState: 'active', addEventListener: () => ({ remove: vi.fn() }) },
    StyleSheet: { create: <T,>(styles: T): T => styles },
    View: ({ children, accessibilityRole, accessibilityLabel, accessibilityLiveRegion }: {
      children?: React.ReactNode;
      accessibilityRole?: string;
      accessibilityLabel?: string;
      accessibilityLiveRegion?: 'polite' | 'assertive';
    }) => createElement('div', {
      role: accessibilityRole,
      'aria-label': accessibilityLabel,
      'aria-live': accessibilityLiveRegion,
    }, children),
    Text: ({ children }: { children?: React.ReactNode }) =>
      createElement('span', null, children),
    TouchableOpacity: ({ children, onPress, testID, accessibilityRole, accessibilityLabel, style }: {
      children?: React.ReactNode;
      onPress?: () => void;
      testID?: string;
      style?: React.CSSProperties;
      accessibilityRole?: string;
      accessibilityLabel?: string;
    }) => createElement('button', {
      type: 'button',
      onClick: onPress,
      'data-testid': testID,
      style,
      role: accessibilityRole,
      'aria-label': accessibilityLabel,
    }, children),
  };
});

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

vi.mock('@expo/vector-icons', () => ({
  Feather: () => null,
}));

vi.mock('../infrastructure/networkProbe', () => ({ probeApiHealth: vi.fn() }));
import { probeApiHealth, type NetworkState } from '../infrastructure/networkProbe';
import { NetworkBanner, useNetworkStatus } from './NetworkBanner';
import { MIN_TAP_TARGET } from '../theme/type';

afterEach(cleanup);

describe('NetworkBanner', () => {
  it('labels an unreachable API accurately and offers an immediate retry', () => {
    const onRetry = vi.fn();
    const { getByText, getByTestId, getByRole } = render(
      <NetworkBanner state="api_unreachable" onRetry={onRetry} />,
    );

    expect(getByText('network.unreachable')).toBeTruthy();
    expect(getByRole('alert', { name: 'network.unreachable' }).getAttribute('aria-live')).toBe('assertive');
    const retry = getByRole('button', { name: 'network.retry' });
    expect(retry).toBe(getByTestId('network-retry'));
    expect(onRetry).not.toHaveBeenCalled();
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the slow-API state distinct from an unreachable API', () => {
    const { getByText, getByRole, queryByText } = render(
      <NetworkBanner state="slow" onRetry={() => undefined} />,
    );
    expect(getByText('network.slow')).toBeTruthy();
    expect(queryByText('network.unreachable')).toBeNull();
    expect(getByRole('alert', { name: 'network.slow' }).getAttribute('aria-live')).toBe('polite');
  });

  it.each(['slow', 'api_unreachable'] as const)('provides a full-size retry touch target when %s', (state) => {
    const { getByRole } = render(<NetworkBanner state={state} onRetry={vi.fn()} />);
    const retry = getByRole('button', { name: 'network.retry' });
    expect(Number.parseFloat(retry.style.minHeight)).toBeGreaterThanOrEqual(MIN_TAP_TARGET);
    expect(Number.parseFloat(retry.style.minWidth)).toBeGreaterThanOrEqual(MIN_TAP_TARGET);
  });

  it('does not offer a retry when no retry handler was supplied', () => {
    const { queryByRole, queryByTestId } = render(<NetworkBanner state="api_unreachable" />);
    expect(queryByRole('button')).toBeNull();
    expect(queryByTestId('network-retry')).toBeNull();
  });

  it('renders no banner when the API is reachable', () => {
    const { container, queryByRole } = render(<NetworkBanner state="online" onRetry={vi.fn()} />);
    expect(container.firstChild).toBeNull();
    expect(queryByRole('alert')).toBeNull();
  });
});

describe('network retry lifecycle', () => {
  it('queues a replacement probe behind an abandoned in-flight probe', async () => {
    let resolveOld!: (state: NetworkState) => void;
    const probe = vi.mocked(probeApiHealth);
    probe.mockReset().mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce('slow');
    function Probe({ retry }: { retry: number }) {
      return <span>{useNetworkStatus(retry)}</span>;
    }
    const view = render(<Probe retry={0} />);
    expect(probe).toHaveBeenCalledTimes(1);
    view.rerender(<Probe retry={1} />);
    view.rerender(<Probe retry={2} />);
    expect(probe).toHaveBeenCalledTimes(1);
    await act(async () => { resolveOld('api_unreachable'); });
    expect(probe).toHaveBeenCalledTimes(2);
    expect(view.getByText('slow')).toBeTruthy();
  });
});
