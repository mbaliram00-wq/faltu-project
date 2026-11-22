import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createOpsSection, type OpsSectionDeps } from './ops-section.js';
import type { FleetPoint } from '../fleet-map.js';
import type { OpsMetrics, SlaBreach } from '@faltu/api-client';

function metricsFixture(over: Partial<OpsMetrics> = {}): OpsMetrics {
  return {
    activeByStatus: { PACKED: 3, PICKING: 1 },
    velocity: { perMinute: 7, windowMinutes: 5, sampledAt: '2026-01-01T00:00:00Z' },
    fleet: { availableRiders: 4, poolSize: 10, surgeMultiplier: 1.5 },
    topSurgeZones: [{ cell: 'cell-abc', demand: 9, supply: 2, multiplier: 4.5 }],
    ...over,
  };
}

function breach(n: number): SlaBreach {
  return { orderId: `order-${String(n).padStart(2, '0')}-aaaa`, status: 'PICKING', storeId: 's1', minutesStuck: 50 + n };
}

function fix(over: Partial<FleetPoint> = {}): FleetPoint {
  return { riderId: 'rider-1', lat: 28.4595, lng: 77.0266, updatedAt: Date.now(), ...over };
}

function okRes(body: unknown) {
  return { ok: true, json: async () => body } as Response;
}

describe('ops-section', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('load success stores metrics + breaches', async () => {
    const fetchMetrics = vi.fn(async () => metricsFixture());
    const fetchAlerts = vi.fn(async () => ({ slaBreaches: [breach(1)] }));
    const s = createOpsSection({ fetchMetrics, fetchAlerts });
    await s.load();
    expect(fetchMetrics).toHaveBeenCalledOnce();
    expect(fetchAlerts).toHaveBeenCalledOnce();
    const html = s.render(new Set());
    expect(html).toContain('velocity <strong>7</strong>/min');
    expect(html).toContain('fleet <strong>4/10</strong>');
    expect(html).toContain('surge ×<strong>1.5</strong>');
    expect(html).toContain(`<code>${breach(1).orderId.slice(0, 8)}</code>`);
    expect(html).toContain('51 min');
    expect(html).not.toContain('metrics unavailable');
  });

  it('renders the money exceptions (Stage 1 W7) — the ledger vs the order', async () => {
    const fetchMetrics = vi.fn(async () => metricsFixture());
    const fetchAlerts = vi.fn(async () => ({
      slaBreaches: [],
      moneyExceptions: [
        {
          kind: 'REFUND_STUCK' as const,
          paymentId: 'pay-1',
          orderId: 'order-refund-aaaa',
          orderStatus: 'CANCELLED',
          amountPaisa: 4500,
          refundRetryCount: 2,
          minutesWaiting: 0,
        },
      ],
    }));
    const s = createOpsSection({ fetchMetrics, fetchAlerts });
    await s.load();
    const html = s.render(new Set());
    expect(html).toContain('Money exceptions');
    expect(html).toContain('REFUND_STUCK');
    expect(html).toContain('₹45.00');
    expect(html).toContain('refund unsettled after 2 attempt(s)');
  });

  it('an API without moneyExceptions (older server) still renders', async () => {
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [breach(1)] }),
    });
    await s.load();
    const html = s.render(new Set());
    expect(html).toContain('Money exceptions');
    expect(html).toContain('none 🎉');
  });

  it('load failure degrades to null metrics / empty breaches', async () => {
    const s = createOpsSection({
      fetchMetrics: async () => {
        throw new Error('down');
      },
      fetchAlerts: async () => {
        throw new Error('down');
      },
    });
    await s.load();
    const html = s.render(new Set());
    expect(html).toContain('metrics unavailable (admin token + API up required)');
    expect(html).toContain('none 🎉');
  });

  it('malformed-but-200 metrics degrade to unavailable instead of crashing render', async () => {
    const s = createOpsSection({
      fetchMetrics: async () => ({}) as unknown as OpsMetrics,
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await s.load();
    const html = s.render(new Set());
    expect(html).toContain('metrics unavailable');
    expect(html).toContain('Monolith API unreachable'); // health unknown → incident, no crash
  });

  it('alerts payload without slaBreaches degrades to empty instead of crashing render', async () => {
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({}) as unknown as { slaBreaches: SlaBreach[] },
    });
    await s.load();
    expect(s.render(new Set())).toContain('none 🎉');
  });

  it('empty breaches shows the none line; >10 breaches renders 10 rows + overflow', async () => {
    const empty = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await empty.load();
    expect(empty.render(new Set())).toContain('none 🎉');

    const many = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: Array.from({ length: 12 }, (_, i) => breach(i)) }),
    });
    await many.load();
    const html = many.render(new Set());
    expect((html.match(/<span class="badge">PICKING<\/span><\/td><td>\d+ min<\/td>/g) ?? []).length).toBe(10);
    expect(html).toContain('+2 more');
  });

  it('render with null metrics shows unavailable message and skips tables', async () => {
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    const html = s.render(new Set());
    expect(html).toContain('metrics unavailable (admin token + API up required)');
    expect(html).not.toContain('Top surge zones');
    expect(html).toContain('Fleet position spread');
  });

  it('recordFix draws a fresh fix; a fix older than 60s is pruned before drawing', async () => {
    vi.setSystemTime(1_000_000);
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    s.recordFix(fix()); // stamps updatedAt internally
    let html = s.render(new Set());
    expect(html).toContain('<circle cx=');
    expect(html).toContain('1 fresh rider fixes');

    vi.setSystemTime(1_000_000 + 61_000);
    html = s.render(new Set());
    expect(html).not.toContain('<circle');
    expect(html).toContain('no live fixes yet — waiting on ops:fleet');
  });

  it('busy rider gets amber fill, idle green', () => {
    vi.setSystemTime(0);
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    s.recordFix(fix({ riderId: 'rider-busy' }));
    s.recordFix(fix({ riderId: 'rider-idle' }));
    const html = s.render(new Set(['rider-busy']));
    expect(html).toContain('fill="#fbbf24"');
    expect(html).toContain('fill="#4ade80"');
  });

  it('pollServiceHealth ok/ok → both green', async () => {
    const f = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(okRes({}))
      .mockResolvedValueOnce(okRes({ status: 'ok' }));
    vi.stubGlobal('fetch', f);
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await s.pollServiceHealth({ apiBase: 'http://api', wsHttpBase: 'http://ws' });
    expect(s.render(new Set())).toContain('API healthy · Gateway healthy');
  });

  it('monolith readyz 500 → red', async () => {
    const f = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce({ ok: false } as Response)
      .mockResolvedValueOnce(okRes({ status: 'ok' }));
    vi.stubGlobal('fetch', f);
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await s.pollServiceHealth({ apiBase: 'http://api', wsHttpBase: 'http://ws' });
    expect(s.render(new Set())).toContain('API unavailable · Gateway healthy');
  });

  it('renders incident titles when a breach is present', async () => {
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [breach(200)] }), // 250 min → CRITICAL
    });
    await s.load();
    const html = s.render(new Set());
    expect(html).toContain('Incidents');
    expect(html).toContain('CRITICAL');
    expect(html).toContain('Order stuck in PICKING');
    expect(html).toContain('Open the order timeline');
  });

  it('renders "no active incidents" when calm', async () => {
    const f = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(okRes({}))
      .mockResolvedValueOnce(okRes({ status: 'ok' }));
    vi.stubGlobal('fetch', f);
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await s.load();
    await s.pollServiceHealth({ apiBase: 'http://api', wsHttpBase: 'http://ws' });
    const html = s.render(new Set());
    expect(html).toContain('no active incidents');
    expect(html).not.toContain('Order stuck');
    vi.unstubAllGlobals();
  });

  it('renders the 5xx error line when the ring has a ratio', async () => {
    const s = createOpsSection({
      fetchMetrics: async () =>
        metricsFixture({
          errors: {
            windowMinutes: 5,
            total: 200,
            serverErrors: 20,
            ratio: 0.1,
            top: [{ route: '/orders', count: 15 }],
            sampledAt: '2026-01-01T00:00:00Z',
          },
        }),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await s.load();
    const html = s.render(new Set());
    expect(html).toContain('5xx <strong>10.0%</strong> (20/200)');
    expect(html).toContain('/orders (15)');
    expect(html).toContain('HIGH'); // http:5xx incident badge
  });

  it('renders the floor line when ratio is null', async () => {
    const s = createOpsSection({
      fetchMetrics: async () =>
        metricsFixture({
          errors: { windowMinutes: 5, total: 3, serverErrors: 1, ratio: null, top: [], sampledAt: '2026-01-01T00:00:00Z' },
        }),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await s.load();
    const html = s.render(new Set());
    expect(html).toContain('below sample floor');
    expect(html).not.toContain('HIGH');
  });

  it('omits the error line entirely when metrics carry no errors', async () => {
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await s.load();
    expect(s.render(new Set())).not.toContain('5xx');
  });

  it('gateway fetch rejection → n/a (null), monolith still reported', async () => {
    const f = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(okRes({}))
      .mockRejectedValueOnce(new Error('CORS'));
    vi.stubGlobal('fetch', f);
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });
    await s.pollServiceHealth({ apiBase: 'http://api', wsHttpBase: 'http://ws' });
    expect(s.render(new Set())).toContain('API healthy · Gateway unknown');
    vi.unstubAllGlobals();
  });

  it('ignores metrics from an older load after a newer load has started', async () => {
    let resolveOlder!: (value: OpsMetrics) => void;
    const olderMetrics = new Promise<OpsMetrics>((resolve) => { resolveOlder = resolve; });
    let metricsCalls = 0;
    const s = createOpsSection({
      fetchMetrics: vi.fn(() => {
        metricsCalls += 1;
        return metricsCalls === 1
          ? olderMetrics
          : Promise.resolve(metricsFixture({ velocity: { perMinute: 99, windowMinutes: 5, sampledAt: '2026-11-15T00:00:00Z' } }));
      }),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });

    const olderLoad = s.load();
    await s.load();
    resolveOlder(metricsFixture({ velocity: { perMinute: 1, windowMinutes: 5, sampledAt: '2026-11-14T00:00:00Z' } }));
    await olderLoad;

    expect(s.render(new Set())).toContain('velocity <strong>99</strong>/min');
    expect(s.render(new Set())).not.toContain('velocity <strong>1</strong>/min');
  });

  it('ignores an older service-health response after a newer poll completes', async () => {
    let resolveOlder!: (value: Response) => void;
    const olderReady = new Promise<Response>((resolve) => { resolveOlder = resolve; });
    const f = vi.fn<typeof fetch>()
      .mockReturnValueOnce(olderReady)
      .mockResolvedValueOnce(okRes({}))
      .mockResolvedValueOnce(okRes({ status: 'ok' }));
    vi.stubGlobal('fetch', f);
    const s = createOpsSection({
      fetchMetrics: async () => metricsFixture(),
      fetchAlerts: async () => ({ slaBreaches: [] }),
    });

    const olderPoll = s.pollServiceHealth({ apiBase: 'http://old-api', wsHttpBase: 'http://old-ws' });
    await s.pollServiceHealth({ apiBase: 'http://new-api', wsHttpBase: 'http://new-ws' });
    resolveOlder({ ok: false } as Response);
    await olderPoll;

    expect(s.render(new Set())).toContain('API healthy · Gateway healthy');
    vi.unstubAllGlobals();
  });
});
