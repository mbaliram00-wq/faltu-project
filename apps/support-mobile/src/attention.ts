/**
 * Needs-attention derivation from data the shell already loads.
 * Client heuristic only — no SLA/priority backend.
 */

export type AttentionKind = 'case' | 'return' | 'order' | 'alert';

export interface AttentionItem {
  kind: AttentionKind;
  id: string;
  title: string;
  detail: string;
  /** Higher = more urgent. */
  weight: number;
}

export interface AttentionInput {
  openCases: { id: string; subject: string; updatedAt: string | Date; intent: string }[];
  pendingReturns: { id: string; orderId: string; reasonCode: string }[];
  activeOrders: { id: string; status: string; updatedAt?: string | Date }[];
  unreadAlerts: { id: string; title: string }[];
}

function ageMs(v: string | Date | undefined): number {
  if (!v) return 0;
  const t = typeof v === 'string' ? Date.parse(v) : v.getTime();
  return Number.isFinite(t) ? Date.now() - t : 0;
}

/** Sort by weight desc, then age desc. Cap so the overview stays scannable. */
export function buildAttention(input: AttentionInput, limit = 8): AttentionItem[] {
  const items: AttentionItem[] = [
    ...input.openCases.map((c) => ({
      kind: 'case' as const,
      id: c.id,
      title: c.subject || 'Untitled case',
      detail: c.intent,
      weight: 40 + Math.min(30, Math.floor(ageMs(c.updatedAt) / 3_600_000)),
    })),
    ...input.pendingReturns.map((r) => ({
      kind: 'return' as const,
      id: r.id,
      title: `Return ${r.id.slice(0, 8)}…`,
      detail: `${r.reasonCode} · order ${r.orderId.slice(0, 8)}…`,
      weight: 30,
    })),
    ...input.activeOrders.map((o) => ({
      kind: 'order' as const,
      id: o.id,
      title: `${o.status} ${o.id.slice(0, 8)}…`,
      detail: o.status,
      weight: 10 + (String(o.status) === 'IN_TRANSIT' ? 5 : 0),
    })),
    ...input.unreadAlerts.slice(0, 3).map((n) => ({
      kind: 'alert' as const,
      id: n.id,
      title: n.title || 'Notification',
      detail: 'unread',
      weight: 5,
    })),
  ];
  return items.sort((a, b) => b.weight - a.weight || a.title.localeCompare(b.title)).slice(0, limit);
}
