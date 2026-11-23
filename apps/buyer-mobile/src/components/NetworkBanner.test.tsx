import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react-native';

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

import { NetworkBanner } from './NetworkBanner';

describe('NetworkBanner', () => {
  it('labels an unreachable API accurately and offers an immediate retry', async () => {
    const onRetry = vi.fn();
    const { getByText, getByTestId } = await render(
      <NetworkBanner state="api_unreachable" onRetry={onRetry} />,
    );

    expect(getByText('network.unreachable')).toBeTruthy();
    await fireEvent.press(getByTestId('network-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the slow-API state distinct from an unreachable API', async () => {
    const { getByText } = await render(<NetworkBanner state="slow" onRetry={() => undefined} />);
    expect(getByText('network.slow')).toBeTruthy();
  });
});
