// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { createOpsSection } from './sections/ops-section.js';
import type { OpsMetrics } from '@faltu/api-client';

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('admin-web boot', () => {
  it('renders the secure admin sign-in shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('faltu');
    expect(html).toContain('OPERATIONS CONSOLE');
    expect(html).toContain('Administrator sign in');
    expect(html).toContain('Verify your identity');
    expect(html).toContain('Secure administrator access');
    expect(html).toContain('class="admin-brand" href="#"');
    // Global operations data and privileged controls stay hidden until an admin session is valid.
    expect(html).not.toContain('panel-overview');
    expect(html).not.toContain('panel-support');
    expect(html).not.toContain('panel-audit');
    expect(html).not.toContain('panel-moderation');
    expect(html).not.toContain('id="signout"');
    expect(html).not.toContain('id="reload"');
    expect(html).not.toContain('Dispatch queue');
    expect(html.length).toBeGreaterThan(100);
  });
});

describe('admin operations dashboard', () => {
  it('renders KPIs and fits the current rider set without a hard-coded city anchor', async () => {
    const metrics = {
      velocity: { perMinute: 3 },
      fleet: { availableRiders: 4, poolSize: 7, surgeMultiplier: 1 },
      activeByStatus: { PICKING: 2 },
      topSurgeZones: [],
      errors: null,
    } as unknown as OpsMetrics;
    const section = createOpsSection({
      fetchMetrics: vi.fn(async () => metrics),
      fetchAlerts: vi.fn(async () => ({ slaBreaches: [], moneyExceptions: [] })),
    });
    await section.load();
    section.recordFix({ riderId: 'rider-1', lat: 25.6, lng: 85.1 });
    const html = section.render(new Set());
    expect(html).toContain('Orders / min');
    expect(html).toContain('Available riders');
    expect(html).toContain('Money exceptions');
    expect(html).toContain('Fleet position spread');
    expect(html).toContain('rider-1');
    expect(html).not.toContain('Gurgaon');
  });
});
