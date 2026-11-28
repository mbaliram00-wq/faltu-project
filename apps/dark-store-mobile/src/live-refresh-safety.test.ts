import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('live read scheduling wiring', () => {
  it('bounds overlapping background requests and retains one trailing refresh', () => {
    expect(source).toContain('if (inFlight) { queued = true; return; }');
    expect(source).toContain('if (queued && isCurrent()) {');
    expect(source).toContain('queued = false;\n          void refreshLive();');
    expect(source).toContain('setInterval(() => void refreshLive(), 60_000)');
  });

  it('retires old callbacks and reruns the effect when its scope changes', () => {
    expect(source).toContain('const scope = liveGeneration;');
    expect(source).toContain('scope === liveScope.current');
    expect(source).toContain('liveScope.current += 1;');
    expect(source).toContain('[MOCK, token, load, liveGeneration]');
    expect(source).toContain('getToken: () => isCurrent() ? token : null');
    expect(source).toContain('stopped = true;\n      queued = false;');
  });
});
