/**
 * Minimal Prometheus text-format registry — no external deps.
 * ponytail: hand-rolled counters instead of prom-client; only ~4 metric families
 * exist and the format is a flat text protocol. Swap for prom-client if families grow.
 */

export const DURATION_BUCKETS_S = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] as const;

type SeriesKey = string;

const counters = new Map<SeriesKey, number>();
const histBuckets = new Map<SeriesKey, number>();
const histSums = new Map<SeriesKey, number>();
const histCounts = new Map<SeriesKey, number>();
const gauges = new Map<SeriesKey, number>();

/* ── 5-minute error ring ────────────────────────────────────────────────────
 * Fixed 30 × 10s buckets so a single request cannot fabricate a 100 % error
 * rate.  Route label is the Express template (`req.route.path`), never the
 * raw URL — UUIDs would blow cardinality.  Unmatched routes collapse into one
 * "unmatched" bucket.  `ratio` is null below the sample floor so 1/1 never
 * reads as an incident.  The Prometheus scrape format is untouched: lifetime
 * counters still render via `renderMetrics()`.
 */

export const ERROR_WINDOW_S = 300;
export const ERROR_BUCKET_S = 10;
export const ERROR_BUCKETS = ERROR_WINDOW_S / ERROR_BUCKET_S;
export const ERROR_SAMPLE_FLOOR = 20;
export const ERROR_TOP_CAP = 5;

interface ErrorBucket {
  /** Absolute wall-clock slot (not modulo) — lets the reader discard stale entries. */
  stamp: number;
  total: number;
  serverErrors: number;
  byRoute: Map<string, number>;
}

function emptyBucket(stamp: number): ErrorBucket {
  return { stamp, total: 0, serverErrors: 0, byRoute: new Map() };
}

const errorRing: ErrorBucket[] = Array.from({ length: ERROR_BUCKETS }, (_, i) => emptyBucket(-1 - i));

/** Clear the ring — test isolation only; the process never needs this. */
export function resetHttpErrorRing(): void {
  for (let i = 0; i < ERROR_BUCKETS; i++) errorRing[i] = emptyBucket(-1 - i);
}

/**
 * Record one finished HTTP request into the ring.  Called beside
 * `incCounter('http_requests_total', …)` in the server's `finish` handler.
 * `route` should be `req.route?.path ?? 'unmatched'` — the Express template,
 * not the raw path.
 */
export function recordHttpRequest(route: string, statusCode: number, now: number = Date.now()): void {
  const slot = Math.floor(now / (ERROR_BUCKET_S * 1000)) % ERROR_BUCKETS;
  const b = errorRing[slot]!;
  // First write in a new wall-clock slot replaces the stale entry.
  if (b.stamp !== Math.floor(now / (ERROR_BUCKET_S * 1000))) {
    errorRing[slot] = emptyBucket(Math.floor(now / (ERROR_BUCKET_S * 1000)));
  }
  const bucket = errorRing[slot]!;
  bucket.total += 1;
  if (statusCode >= 500) {
    bucket.serverErrors += 1;
    const r = route === '' ? 'unmatched' : route;
    bucket.byRoute.set(r, (bucket.byRoute.get(r) ?? 0) + 1);
  }
}

/**
 * Aggregate the last 5 minutes.  `ratio` is null when `total < ERROR_SAMPLE_FLOOR`
 * so a cold start (1 request, 1 error) does not read as 100 %.
 */
export function httpErrorSnapshot(now: number = Date.now()): {
  windowMinutes: number;
  total: number;
  serverErrors: number;
  /** 5xx / total over the window; null when the sample floor is not met. */
  ratio: number | null;
  /** Top routes by 5xx count, worst first. */
  top: { route: string; count: number }[];
  sampledAt: string;
} {
  const currentSlot = Math.floor(now / (ERROR_BUCKET_S * 1000));
  const oldest = currentSlot - ERROR_BUCKETS + 1;
  let total = 0;
  let serverErrors = 0;
  const routeAgg = new Map<string, number>();
  for (const b of errorRing) {
    if (b.stamp < oldest || b.stamp > currentSlot) continue;
    total += b.total;
    serverErrors += b.serverErrors;
    for (const [r, c] of b.byRoute) routeAgg.set(r, (routeAgg.get(r) ?? 0) + c);
  }
  const top = [...routeAgg.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, ERROR_TOP_CAP)
    .map(([route, count]) => ({ route, count }));
  return {
    windowMinutes: ERROR_WINDOW_S / 60,
    total,
    serverErrors,
    ratio: total >= ERROR_SAMPLE_FLOOR ? Math.round((serverErrors / total) * 1000) / 1000 : null,
    top,
    sampledAt: new Date(now).toISOString(),
  };
}

function key(parts: string[]): string {
  return parts.join('\u0000');
}

export function incCounter(name: string, labels: Record<string, string>, by = 1): void {
  const k = key([name, ...Object.entries(labels).sort().flat()]);
  counters.set(k, (counters.get(k) ?? 0) + by);
}

/** Observe a duration: updates sum/count + bucket counters. */
export function observeDuration(name: string, labels: Record<string, string>, seconds: number): void {
  const base = key([name, ...Object.entries(labels).sort().flat()]);
  histSums.set(base, (histSums.get(base) ?? 0) + seconds);
  histCounts.set(base, (histCounts.get(base) ?? 0) + 1);
  for (const b of DURATION_BUCKETS_S) {
    if (seconds <= b) {
      const bk = key([name, ...Object.entries(labels).sort().flat(), String(b)]);
      histBuckets.set(bk, (histBuckets.get(bk) ?? 0) + 1);
      break;
    }
  }
}

/** Scrape-computed gauge (set fresh on every /metrics pull). */
export function setGauge(name: string, labels: Record<string, string>, value: number): void {
  gauges.set(key([name, ...Object.entries(labels).sort().flat()]), value);
}

function renderGauges(): string {
  const byName = new Map<string, [Record<string, string>, number][]>();
  for (const [k, v] of gauges) {
    const [name, ...rest] = k.split('\u0000');
    const labels: Record<string, string> = {};
    for (let i = 0; i < rest.length; i += 2) labels[rest[i]!] = rest[i + 1]!;
    const list = byName.get(name!) ?? [];
    list.push([labels, v]);
    byName.set(name!, list);
  }
  const out: string[] = [];
  for (const [name, list] of [...byName.entries()].sort()) {
    out.push(`# HELP ${name} ${name}`, `# TYPE ${name} gauge`);
    for (const [labels, v] of list) out.push(`${name}${labelString(labels)} ${v}`);
  }
  return out.join('\n');
}

function labelString(labels: Record<string, string>): string {
  const entries = Object.entries(labels).sort();
  if (entries.length === 0) return '';
  return `{${entries.map(([k, v]) => `${k}="${v.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')}}`;
}

function renderCounters(): string {
  const byName = new Map<string, [Record<string, string>, number][]>();
  for (const [k, v] of counters) {
    const [name, ...rest] = k.split('\u0000');
    const labels: Record<string, string> = {};
    for (let i = 0; i < rest.length; i += 2) labels[rest[i]!] = rest[i + 1]!;
    const list = byName.get(name!) ?? [];
    list.push([labels, v]);
    byName.set(name!, list);
  }
  const out: string[] = [];
  for (const [name, list] of [...byName.entries()].sort()) {
    out.push(`# HELP ${name} ${name}`, `# TYPE ${name} counter`);
    for (const [labels, v] of list) out.push(`${name}${labelString(labels)} ${v}`);
  }
  return out.join('\n');
}

function renderHistograms(): string {
  const byName = new Map<string, Map<string, { sum: number; count: number; buckets: Map<string, number> }>>();
  for (const [k, v] of histSums) {
    const [name, ...rest] = k.split('\u0000');
    const labels: Record<string, string> = {};
    for (let i = 0; i < rest.length; i += 2) labels[rest[i]!] = rest[i + 1]!;
    const lkey = JSON.stringify(labels);
    const m = byName.get(name!) ?? new Map();
    const entry = m.get(lkey) ?? { sum: 0, count: 0, buckets: new Map<string, number>() };
    entry.sum = v;
    m.set(lkey, entry);
    byName.set(name!, m);
  }
  for (const [k, v] of histCounts) {
    const [name, ...rest] = k.split('\u0000');
    const labels: Record<string, string> = {};
    for (let i = 0; i < rest.length; i += 2) labels[rest[i]!] = rest[i + 1]!;
    const entry = byName.get(name!)?.get(JSON.stringify(labels));
    if (entry) entry.count = v;
  }
  for (const [k, v] of histBuckets) {
    const [name, ...rest] = k.split('\u0000');
    const bucket = rest.pop()!;
    const labels: Record<string, string> = {};
    for (let i = 0; i < rest.length; i += 2) labels[rest[i]!] = rest[i + 1]!;
    const entry = byName.get(name!)?.get(JSON.stringify(labels));
    entry?.buckets.set(bucket, v);
  }
  const out: string[] = [];
  for (const [name, m] of [...byName.entries()].sort()) {
    out.push(`# HELP ${name} ${name}`, `# TYPE ${name} histogram`);
    for (const [lkey, e] of [...m.entries()].sort()) {
      const labels = JSON.parse(lkey) as Record<string, string>;
      const ls = labelString(labels);
      const prefix = ls === '' ? '{' : ls.slice(0, -1) + ',';
      let cumulative = 0;
      for (const b of DURATION_BUCKETS_S) {
        cumulative += e.buckets.get(String(b)) ?? 0;
        out.push(`${name}_bucket${prefix}le="${b}"} ${cumulative}`);
      }
      out.push(`${name}_bucket${prefix}le="+Inf"} ${e.count}`);
      out.push(`${name}_sum${ls} ${e.sum}`);
      out.push(`${name}_count${ls} ${e.count}`);
    }
  }
  return out.join('\n');
}

export function renderMetrics(): string {
  return `# faltu monolith metrics
${renderCounters()}
${renderGauges()}
${renderHistograms()}
`.trimEnd();
}
