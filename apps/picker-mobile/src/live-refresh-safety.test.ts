import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./hooks/usePicker.ts', import.meta.url), 'utf8');

describe('live read scheduling wiring', () => {
  it('bounds overlapping background requests and retains one trailing refresh', () => {
    expect(source).toContain('if (inFlight) { queued = true; return; }');
    expect(source).toContain('if (queued && isCurrent()) {');
    expect(source).toContain('queued = false;\n          void refreshLive();');
    expect(source).toContain('setInterval(() => void refreshLive(), POLL_MS)');
  });

  it('retires old callbacks and reruns the effect when its scope changes', () => {
    expect(source).toContain('const generation = liveGeneration;');
    expect(source).toContain('generation === sessionGeneration.current');
    expect(source).toContain('sessionGeneration.current += 1;');
    expect(source).toContain('[token, refresh, liveGeneration]');
    expect(source).toContain('getToken: () => isCurrent() ? token : null');
    expect(source).toContain('stopped = true;\n      queued = false;');
    // Mark-read's follow-up GET must not publish a retired session's inbox.
    const alerts = source.slice(source.indexOf('  const markAlertsRead ='), source.indexOf('  const actions: PickerActions'));
    expect(alerts).toContain('!!token && liveGeneration === sessionGeneration.current');
    expect(alerts).toContain('if (!isCurrent()) return;');
    expect(alerts).toContain('if (!isCurrent()) return;\n      const notes = await api.listNotifications');
    expect(alerts).toContain('if (isCurrent()) setNotifications(notes)');
    expect(alerts).toContain('if (isCurrent()) throw e;');
  });
});
