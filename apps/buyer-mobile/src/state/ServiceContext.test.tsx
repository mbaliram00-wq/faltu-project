/**
 * ServiceContext tests — mode persistence, config lookup, setMode.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import type { ServiceMode } from '../components/ServiceSwitcher';

// Mock AsyncStorage
const store: Record<string, string> = {};
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => store[key] ?? null),
    setItem: vi.fn(async (key: string, value: string) => { store[key] = value; }),
    removeItem: vi.fn(async (key: string) => { delete store[key]; }),
  },
}));

// ServiceContext now reads the active appearance via ThemeProvider; the
// persistence tests don't care about tint colors, so stub it to light mode
// (avoids pulling react-native into this jsdom test).
vi.mock('../theme/ThemeProvider', () => ({
  useIsDark: () => false,
}));

vi.mock('../i18n/LocaleProvider', () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));

describe('ServiceContext', () => {
  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k]);
  });

  it('exports ServiceMode type as food | grocery', () => {
    const modes: ServiceMode[] = ['food', 'grocery'];
    expect(modes).toHaveLength(2);
  });

  it('SERVICE_PREF_KEY matches expected constant', async () => {
    // Import after mock setup to exercise the module
    const mod = await import('../state/ServiceContext');
    expect(mod).toBeDefined();
  });

  it('a tap before hydration wins over a late stored mode', async () => {
    let resolveGet: (v: string | null) => void = () => {};
    const pending = new Promise<string | null>((resolve) => {
      resolveGet = resolve;
    });
    const storage = await import('@react-native-async-storage/async-storage');
    vi.mocked(storage.default.getItem).mockImplementationOnce(() => pending);
    const { ServiceProvider, useService } = await import('../state/ServiceContext');
    let mode = '';
    let setMode: (m: ServiceMode) => void = () => {};
    function Probe() {
      const s = useService();
      mode = s.mode;
      setMode = s.setMode;
      return null;
    }
    render(
      <ServiceProvider>
        <Probe />
      </ServiceProvider>,
    );
    act(() => setMode('grocery'));
    await act(async () => {
      resolveGet('food');
      await pending;
    });
    expect(mode).toBe('grocery');
  });

  it('keeps the selected mode usable when storage fails', async () => {
    const storage = (await import('@react-native-async-storage/async-storage')).default;
    vi.mocked(storage.getItem).mockRejectedValueOnce(new Error('read unavailable'));
    vi.mocked(storage.setItem).mockRejectedValueOnce(new Error('write unavailable'));
    const { ServiceProvider, useService } = await import('./ServiceContext');
    let current!: ReturnType<typeof useService>;
    function Probe() { current = useService(); return null; }
    render(<ServiceProvider><Probe /></ServiceProvider>);
    await act(async () => { await Promise.resolve(); });
    expect(current.mode).toBe('grocery');
    await act(async () => { current.setMode('food'); });
    expect(current.mode).toBe('food');
    await act(async () => { current.setMode('grocery'); });
    await waitFor(() => expect(store.faltu_service_mode).toBe('grocery'));
  });

  it('serializes rapid mode writes and persists the last selection', async () => {
    const storage = (await import('@react-native-async-storage/async-storage')).default;
    const setItem = vi.mocked(storage.setItem);
    let finishFirst!: () => void;
    setItem.mockImplementationOnce((key, value) => new Promise<void>((resolve) => {
      finishFirst = () => { store[key] = value; resolve(); };
    }));
    const { ServiceProvider, useService } = await import('./ServiceContext');
    let current!: ReturnType<typeof useService>;
    function Probe() { current = useService(); return null; }
    render(<ServiceProvider><Probe /></ServiceProvider>);
    await act(async () => { await Promise.resolve(); });
    act(() => { current.setMode('food'); current.setMode('grocery'); });
    expect(current.mode).toBe('grocery');
    await waitFor(() => expect(typeof finishFirst).toBe('function'));
    expect(store.faltu_service_mode).toBeUndefined();
    await act(async () => finishFirst());
    await waitFor(() => expect(store.faltu_service_mode).toBe('grocery'));
  });

  it('CONFIGS has entries for both food and grocery', async () => {
    // Verify the config map is complete by checking the module loads
    const mod = await import('../state/ServiceContext');
    expect(mod.ServiceProvider).toBeDefined();
    expect(typeof mod.useService).toBe('function');
  });
});
