import { prisma, type Prisma } from '@faltu/db';
import type { CreateNotificationInput, NotificationRecord } from './types.js';

interface ContentShape {
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
  read?: boolean;
}

/** Domain-event sink contract (structural match with @faltu/modules/event-bus). */
export interface BusEvents {
  emit(event: string, data: unknown): Promise<void>;
}

function asJson(value: ContentShape): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

function toRecord(row: {
  id: string;
  userId: string;
  type: string;
  content: unknown;
  status: string;
  createdAt: Date;
}): NotificationRecord {
  const content =
    row.content && typeof row.content === 'object' && !Array.isArray(row.content)
      ? (row.content as ContentShape)
      : {};
  return {
    id: row.id,
    userId: row.userId,
    type: row.type,
    title: String(content.title ?? row.type),
    body: String(content.body ?? ''),
    data: content.data && typeof content.data === 'object' ? content.data : {},
    createdAt: row.createdAt.toISOString(),
    read: Boolean(content.read) || row.status === 'READ',
  };
}

/**
 * Persist notification (Stage 1: channel=in_app, content holds title/body/data/read).
 * Optional bus sink (Redpanda integration): emits `notification.created` for
 * every persisted notification, regardless of channel preferences.
 */
export async function recordNotification(
  input: CreateNotificationInput,
  opts: { busEvents?: BusEvents } = {},
): Promise<NotificationRecord> {
  const row = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      channel: 'in_app',
      status: 'PENDING',
      content: asJson({
        title: input.title,
        body: input.body,
        data: input.data ?? {},
        read: false,
      }),
    },
  });
  const rec = toRecord(row);
  if (opts.busEvents) {
    await opts.busEvents.emit('notification.created', {
      notificationId: rec.id,
      userId: rec.userId,
      type: rec.type,
      createdAt: rec.createdAt,
    });
  }
  return rec;
}

export interface ListNotificationsOpts {
  limit?: number;
  /** Stage 34: only rows with status ≠ READ. */
  unreadOnly?: boolean;
  /** Stage 53: filter by notification.type (exact match). */
  type?: string;
  /** Stage 62: skip N rows (0–10000). */
  offset?: number;
  /** Stage 86: only rows created at/after this ISO timestamp. */
  since?: string;
  /** Stage 98: only rows created at/before this ISO timestamp. */
  until?: string;
  /** Stage 120: type startsWith prefix (ignored when type exact set). */
  typePrefix?: string;
  /** Stage 138/260: createdAt or type sort (default created_desc). */
  sort?:
    | 'created_asc'
    | 'created_desc'
    | 'type_asc'
    | 'type_desc'
    | 'title_asc'
    | 'title_desc'
    | 'body_asc'
    | 'body_desc';
  /** Stage 148: title/body contains (case-insensitive; in-memory filter after fetch). */
  q?: string;
  /** Stage 167: only READ (ignored when unreadOnly). */
  readOnly?: boolean;
  /** Stage 187: type endsWith (ignored when type/typePrefix set). */
  typeSuffix?: string;
  /** Stage 208: title startsWith (case-insensitive; page-local). */
  titlePrefix?: string;
  /** Stage 220: body startsWith (case-insensitive; page-local). */
  bodyPrefix?: string;
  /** Stage 229: title endsWith (page-local). */
  titleSuffix?: string;
  /** Stage 240: body endsWith (page-local). */
  bodySuffix?: string;
  /** Stage 280: exclude exact type (ignored when type set). */
  excludeType?: string;
  /** Stage 290: exclude type startsWith (ignored when type/excludeType set). */
  excludeTypePrefix?: string;
  /** Stage 300: exclude type endsWith (ignored when type/excludeType/excludeTypePrefix set). */
  excludeTypeSuffix?: string;
  /** Stage 310: exclude title startsWith (page-local). */
  excludeTitlePrefix?: string;
  /** Stage 320: exclude body startsWith (page-local). */
  excludeBodyPrefix?: string;
  /** Stage 330: exclude body endsWith (page-local). */
  excludeBodySuffix?: string;
  /** Stage 340: exclude title endsWith (page-local). */
  excludeTitleSuffix?: string;
  /** Stage 350: type does not contain (page-local after fetch). */
  excludeTypeContains?: string;
  /** Stage 360 */
  excludeTitleContains?: string;
  /** Stage 370 */
  excludeBodyContains?: string;
  /** Stage 380: type contains (page-local) */
  typeContains?: string;
  /** Stage 390: title contains (page-local) */
  titleContains?: string;
  /** Stage 400: body contains (page-local) */
  bodyContains?: string;
  /** Stage 410: exact status READ or other */
  status?: string;
  /** Stage 420 */
  excludeStatus?: string;
  /** Stage 440 */
  statusContains?: string;
  /** Stage 476 */
  excludeStatusContains?: string;
  /** Stage 486 */
  title?: string;
  /** Stage 487 */
  body?: string;
  /** Stage 496 */
  excludeTitle?: string;
  /** Stage 497 */
  excludeBody?: string;
}

function typeFilter(type?: string): string | undefined {
  if (!type) return undefined;
  const t = String(type).trim().slice(0, 64);
  return t || undefined;
}

/** Stage 120: prefix match on type (case-sensitive startsWith). */
function typePrefixFilter(prefix?: string): string | undefined {
  if (!prefix) return undefined;
  const t = String(prefix).trim().slice(0, 64);
  return t || undefined;
}

function listSkip(offset?: number): number {
  const n = offset === undefined ? 0 : Math.floor(Number(offset));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(10_000, n);
}

function isoDate(raw?: string): Date | undefined {
  if (!raw) return undefined;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return undefined;
  return d;
}

function createdAtWhere(opts: ListNotificationsOpts): { gte?: Date; lte?: Date } | undefined {
  const gte = isoDate(opts.since);
  const lte = isoDate(opts.until);
  if (!gte && !lte) return undefined;
  return { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) };
}

export async function listForUser(
  userId: string,
  limitOrOpts: number | ListNotificationsOpts = 50,
): Promise<NotificationRecord[]> {
  const opts =
    typeof limitOrOpts === 'number' ? { limit: limitOrOpts } : (limitOrOpts ?? {});
  const cap = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const type = typeFilter(opts.type);
  const typePrefix = type ? undefined : typePrefixFilter(opts.typePrefix);
  const typeSuffix =
    !type && !typePrefix && opts.typeSuffix
      ? String(opts.typeSuffix).trim().slice(0, 64) || undefined
      : undefined;
  const createdAt = createdAtWhere(opts);
  const rows = await prisma.notification.findMany({
    where: {
      userId,
      ...(opts.status
        ? { status: opts.status }
        : opts.excludeStatus
          ? { status: { not: opts.excludeStatus } }
          : opts.unreadOnly
            ? { status: { not: 'READ' } }
            : opts.readOnly
              ? { status: 'READ' }
              : {}),
      ...(type
        ? { type }
        : typePrefix
          ? { type: { startsWith: typePrefix } }
          : typeSuffix
            ? { type: { endsWith: typeSuffix } }
            : opts.excludeType
              ? { type: { not: opts.excludeType } }
              : opts.excludeTypePrefix
                ? { NOT: { type: { startsWith: opts.excludeTypePrefix } } }
                : opts.excludeTypeSuffix
                  ? { NOT: { type: { endsWith: opts.excludeTypeSuffix } } }
                  : {}),
      ...(createdAt ? { createdAt } : {}),
    },
    orderBy:
      opts.sort === 'type_asc'
        ? { type: 'asc' as const }
        : opts.sort === 'type_desc'
          ? { type: 'desc' as const }
          : { createdAt: opts.sort === 'created_asc' ? ('asc' as const) : ('desc' as const) },
    take: cap,
    skip: listSkip(opts.offset),
  });
  let out = rows.map(toRecord);
  // Stage 148: lite title/body contains on page
  if (opts.q) {
    const q = opts.q.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (n) =>
          (n.title ?? '').toLowerCase().includes(q) ||
          (n.body ?? '').toLowerCase().includes(q),
      );
    }
  }
  if (opts.titlePrefix) {
    const pref = opts.titlePrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((n) => (n.title ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 310
  if (!opts.titlePrefix && opts.excludeTitlePrefix) {
    const pref = opts.excludeTitlePrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((n) => !(n.title ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 340
  if (!opts.titleSuffix && opts.excludeTitleSuffix) {
    const suf = opts.excludeTitleSuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((n) => !(n.title ?? '').toLowerCase().endsWith(suf));
    }
  }
  if (opts.bodyPrefix) {
    const pref = opts.bodyPrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((n) => (n.body ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 320
  if (!opts.bodyPrefix && opts.excludeBodyPrefix) {
    const pref = opts.excludeBodyPrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((n) => !(n.body ?? '').toLowerCase().startsWith(pref));
    }
  }
  if (opts.titleSuffix) {
    const suf = opts.titleSuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((n) => (n.title ?? '').toLowerCase().endsWith(suf));
    }
  }
  if (opts.bodySuffix) {
    const suf = opts.bodySuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((n) => (n.body ?? '').toLowerCase().endsWith(suf));
    }
  }
  // Stage 330
  if (!opts.bodySuffix && opts.excludeBodySuffix) {
    const suf = opts.excludeBodySuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((n) => !(n.body ?? '').toLowerCase().endsWith(suf));
    }
  }
  // Stage 350
  if (opts.excludeTypeContains) {
    const sub = opts.excludeTypeContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => !n.type.toLowerCase().includes(sub));
  }
  // Stage 360
  if (opts.excludeTitleContains) {
    const sub = opts.excludeTitleContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => !(n.title ?? '').toLowerCase().includes(sub));
  }
  // Stage 370
  if (opts.excludeBodyContains) {
    const sub = opts.excludeBodyContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => !(n.body ?? '').toLowerCase().includes(sub));
  }
  // Stage 380
  if (opts.typeContains) {
    const sub = opts.typeContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => n.type.toLowerCase().includes(sub));
  }
  // Stage 390
  if (opts.titleContains) {
    const sub = opts.titleContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => (n.title ?? '').toLowerCase().includes(sub));
  }
  // Stage 400
  if (opts.bodyContains) {
    const sub = opts.bodyContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => (n.body ?? '').toLowerCase().includes(sub));
  }
  // Stage 440 — derive status from read flag (API record has no status field)
  if (opts.statusContains) {
    const sub = opts.statusContains.trim().toLowerCase();
    if (sub) {
      out = out.filter((n) => {
        const st = n.read ? 'read' : 'pending';
        return st.includes(sub);
      });
    }
  }
  // Stage 476
  if (opts.excludeStatusContains) {
    const sub = opts.excludeStatusContains.trim().toLowerCase();
    if (sub) {
      out = out.filter((n) => {
        const st = n.read ? 'read' : 'pending';
        return !st.includes(sub);
      });
    }
  }
  // Stage 486/487
  if (opts.title) {
    const d = opts.title.trim().toLowerCase();
    if (d) out = out.filter((n) => (n.title ?? '').toLowerCase() === d);
  }
  if (opts.body) {
    const d = opts.body.trim().toLowerCase();
    if (d) out = out.filter((n) => (n.body ?? '').toLowerCase() === d);
  }
  // Stage 496/497
  if (opts.excludeTitle) {
    const d = opts.excludeTitle.trim().toLowerCase();
    if (d) out = out.filter((n) => (n.title ?? '').toLowerCase() !== d);
  }
  if (opts.excludeBody) {
    const d = opts.excludeBody.trim().toLowerCase();
    if (d) out = out.filter((n) => (n.body ?? '').toLowerCase() !== d);
  }
  // Stage 460
  if (opts.sort === 'title_asc') {
    out = [...out].sort((a, b) => a.title.localeCompare(b.title));
  } else if (opts.sort === 'title_desc') {
    out = [...out].sort((a, b) => b.title.localeCompare(a.title));
  } else if (opts.sort === 'body_asc') {
    out = [...out].sort((a, b) => a.body.localeCompare(b.body));
  } else if (opts.sort === 'body_desc') {
    out = [...out].sort((a, b) => b.body.localeCompare(a.body));
  }
  return out;
}

/** Admin/support: newest first. */
export async function listAll(
  limitOrOpts: number | ListNotificationsOpts = 50,
): Promise<NotificationRecord[]> {
  const opts =
    typeof limitOrOpts === 'number' ? { limit: limitOrOpts } : (limitOrOpts ?? {});
  const cap = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const type = typeFilter(opts.type);
  const typePrefix = type ? undefined : typePrefixFilter(opts.typePrefix);
  const typeSuffix =
    !type && !typePrefix && opts.typeSuffix
      ? String(opts.typeSuffix).trim().slice(0, 64) || undefined
      : undefined;
  const createdAt = createdAtWhere(opts);
  const rows = await prisma.notification.findMany({
    where: {
      ...(opts.status
        ? { status: opts.status }
        : opts.excludeStatus
          ? { status: { not: opts.excludeStatus } }
          : opts.unreadOnly
            ? { status: { not: 'READ' } }
            : opts.readOnly
              ? { status: 'READ' }
              : {}),
      ...(type
        ? { type }
        : typePrefix
          ? { type: { startsWith: typePrefix } }
          : typeSuffix
            ? { type: { endsWith: typeSuffix } }
            : opts.excludeType
              ? { type: { not: opts.excludeType } }
              : opts.excludeTypePrefix
                ? { NOT: { type: { startsWith: opts.excludeTypePrefix } } }
                : opts.excludeTypeSuffix
                  ? { NOT: { type: { endsWith: opts.excludeTypeSuffix } } }
                  : {}),
      ...(createdAt ? { createdAt } : {}),
    },
    orderBy:
      opts.sort === 'type_asc'
        ? { type: 'asc' as const }
        : opts.sort === 'type_desc'
          ? { type: 'desc' as const }
          : { createdAt: opts.sort === 'created_asc' ? ('asc' as const) : ('desc' as const) },
    take: cap,
    skip: listSkip(opts.offset),
  });
  let out = rows.map(toRecord);
  if (opts.q) {
    const q = opts.q.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (n) =>
          (n.title ?? '').toLowerCase().includes(q) ||
          (n.body ?? '').toLowerCase().includes(q),
      );
    }
  }
  if (opts.titlePrefix) {
    const pref = opts.titlePrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((n) => (n.title ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 310
  if (!opts.titlePrefix && opts.excludeTitlePrefix) {
    const pref = opts.excludeTitlePrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((n) => !(n.title ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 340
  if (!opts.titleSuffix && opts.excludeTitleSuffix) {
    const suf = opts.excludeTitleSuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((n) => !(n.title ?? '').toLowerCase().endsWith(suf));
    }
  }
  if (opts.bodyPrefix) {
    const pref = opts.bodyPrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((n) => (n.body ?? '').toLowerCase().startsWith(pref));
    }
  }
  // Stage 320
  if (!opts.bodyPrefix && opts.excludeBodyPrefix) {
    const pref = opts.excludeBodyPrefix.trim().toLowerCase();
    if (pref) {
      out = out.filter((n) => !(n.body ?? '').toLowerCase().startsWith(pref));
    }
  }
  if (opts.titleSuffix) {
    const suf = opts.titleSuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((n) => (n.title ?? '').toLowerCase().endsWith(suf));
    }
  }
  if (opts.bodySuffix) {
    const suf = opts.bodySuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((n) => (n.body ?? '').toLowerCase().endsWith(suf));
    }
  }
  // Stage 330
  if (!opts.bodySuffix && opts.excludeBodySuffix) {
    const suf = opts.excludeBodySuffix.trim().toLowerCase();
    if (suf) {
      out = out.filter((n) => !(n.body ?? '').toLowerCase().endsWith(suf));
    }
  }
  // Stage 350
  if (opts.excludeTypeContains) {
    const sub = opts.excludeTypeContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => !n.type.toLowerCase().includes(sub));
  }
  // Stage 360
  if (opts.excludeTitleContains) {
    const sub = opts.excludeTitleContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => !(n.title ?? '').toLowerCase().includes(sub));
  }
  // Stage 370
  if (opts.excludeBodyContains) {
    const sub = opts.excludeBodyContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => !(n.body ?? '').toLowerCase().includes(sub));
  }
  // Stage 380
  if (opts.typeContains) {
    const sub = opts.typeContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => n.type.toLowerCase().includes(sub));
  }
  // Stage 390
  if (opts.titleContains) {
    const sub = opts.titleContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => (n.title ?? '').toLowerCase().includes(sub));
  }
  // Stage 400
  if (opts.bodyContains) {
    const sub = opts.bodyContains.trim().toLowerCase();
    if (sub) out = out.filter((n) => (n.body ?? '').toLowerCase().includes(sub));
  }
  // Stage 440 — derive status from read flag (API record has no status field)
  if (opts.statusContains) {
    const sub = opts.statusContains.trim().toLowerCase();
    if (sub) {
      out = out.filter((n) => {
        const st = n.read ? 'read' : 'pending';
        return st.includes(sub);
      });
    }
  }
  // Stage 476
  if (opts.excludeStatusContains) {
    const sub = opts.excludeStatusContains.trim().toLowerCase();
    if (sub) {
      out = out.filter((n) => {
        const st = n.read ? 'read' : 'pending';
        return !st.includes(sub);
      });
    }
  }
  // Stage 486/487
  if (opts.title) {
    const d = opts.title.trim().toLowerCase();
    if (d) out = out.filter((n) => (n.title ?? '').toLowerCase() === d);
  }
  if (opts.body) {
    const d = opts.body.trim().toLowerCase();
    if (d) out = out.filter((n) => (n.body ?? '').toLowerCase() === d);
  }
  // Stage 496/497
  if (opts.excludeTitle) {
    const d = opts.excludeTitle.trim().toLowerCase();
    if (d) out = out.filter((n) => (n.title ?? '').toLowerCase() !== d);
  }
  if (opts.excludeBody) {
    const d = opts.excludeBody.trim().toLowerCase();
    if (d) out = out.filter((n) => (n.body ?? '').toLowerCase() !== d);
  }
  // Stage 460
  if (opts.sort === 'title_asc') {
    out = [...out].sort((a, b) => a.title.localeCompare(b.title));
  } else if (opts.sort === 'title_desc') {
    out = [...out].sort((a, b) => b.title.localeCompare(a.title));
  } else if (opts.sort === 'body_asc') {
    out = [...out].sort((a, b) => a.body.localeCompare(b.body));
  } else if (opts.sort === 'body_desc') {
    out = [...out].sort((a, b) => b.body.localeCompare(a.body));
  }
  return out;
}

export async function getById(id: string): Promise<NotificationRecord | null> {
  const row = await prisma.notification.findUnique({ where: { id } });
  return row ? toRecord(row) : null;
}

export async function markRead(id: string, userId: string): Promise<NotificationRecord | null> {
  const row = await prisma.notification.findUnique({ where: { id } });
  if (!row || row.userId !== userId) return null;

  const prev =
    row.content && typeof row.content === 'object' && !Array.isArray(row.content)
      ? (row.content as ContentShape)
      : {};

  const updated = await prisma.notification.update({
    where: { id },
    data: {
      status: 'READ',
      content: asJson({
        title: prev.title,
        body: prev.body,
        data: prev.data ?? {},
        read: true,
      }),
      sentAt: row.sentAt ?? new Date(),
    },
  });
  return toRecord(updated);
}

/**
 * Stage 21 lite: count notifications not yet marked READ for a user.
 * Uses status column (toRecord already treats status=READ as read).
 * Stage 128: optional type / typePrefix filter.
 */
export async function countUnread(
  userId: string,
  opts: {
    type?: string;
    typePrefix?: string;
    /** Stage 158: createdAt ≥ ISO */
    since?: string;
    /** Stage 179: createdAt ≤ ISO */
    until?: string;
  } = {},
): Promise<number> {
  const type = typeFilter(opts.type);
  const typePrefix = type ? undefined : typePrefixFilter(opts.typePrefix);
  const since = isoDate(opts.since);
  const until = isoDate(opts.until);
  const createdAt =
    since || until
      ? { ...(since ? { gte: since } : {}), ...(until ? { lte: until } : {}) }
      : undefined;
  return prisma.notification.count({
    where: {
      userId,
      status: { not: 'READ' },
      ...(type ? { type } : {}),
      ...(typePrefix ? { type: { startsWith: typePrefix } } : {}),
      ...(createdAt ? { createdAt } : {}),
    },
  });
}

/**
 * Stage 21 lite: mark all of a user's non-READ notifications as READ.
 * Returns how many rows were updated.
 */
export async function markAllRead(userId: string): Promise<{ updated: number }> {
  const result = await prisma.notification.updateMany({
    where: { userId, status: { not: 'READ' } },
    data: {
      status: 'READ',
      sentAt: new Date(),
    },
  });
  return { updated: result.count };
}

/** Stage 59: hard-delete own notification. */
export async function deleteForUser(
  id: string,
  userId: string,
): Promise<{ deleted: true; id: string } | null> {
  const row = await prisma.notification.findUnique({ where: { id } });
  if (!row || row.userId !== userId) return null;
  await prisma.notification.delete({ where: { id } });
  return { deleted: true, id };
}

/** Stage 65: hard-delete all notifications for user. */
export async function deleteAllForUser(userId: string): Promise<{ deleted: number }> {
  const result = await prisma.notification.deleteMany({ where: { userId } });
  return { deleted: result.count };
}

/** Stage 60: reverse mark-read → PENDING + content.read false. */
export async function markUnread(
  id: string,
  userId: string,
): Promise<NotificationRecord | null> {
  const row = await prisma.notification.findUnique({ where: { id } });
  if (!row || row.userId !== userId) return null;

  const prev =
    row.content && typeof row.content === 'object' && !Array.isArray(row.content)
      ? (row.content as ContentShape)
      : {};

  const updated = await prisma.notification.update({
    where: { id },
    data: {
      status: 'PENDING',
      content: asJson({
        title: prev.title,
        body: prev.body,
        data: prev.data ?? {},
        read: false,
      }),
    },
  });
  return toRecord(updated);
}

/**
 * Device token registry (NOTIFICATIONS.md): latest token per user for FCM
 * push. Upsert on app launch; per-user latest-updated wins on resolve.
 */
export async function upsertDeviceToken(
  userId: string,
  token: string,
  platform?: string,
): Promise<{ id: string; userId: string; token: string; platform: string | null }> {
  return prisma.deviceToken.upsert({
    // The token is globally unique: registering from another authenticated
    // account atomically transfers ownership instead of leaving two recipients.
    where: { token },
    create: { userId, token, platform },
    update: { userId, platform },
  });
}

export async function deviceTokenOf(
  userId: string,
): Promise<{ id: string; userId: string; token: string; platform: string | null } | null> {
  const rows = await prisma.deviceToken.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    take: 1,
  });
  return rows[0] ?? null;
}

/** FCM reported this registration token dead — remove the stale mapping. */
export async function deleteDeviceTokenOf(userId: string, token: string): Promise<{ deleted: number }> {
  const result = await prisma.deviceToken.deleteMany({ where: { userId, token } });
  return { deleted: result.count };
}

export interface NotificationPreference {
  userId: string;
  channels: { push: boolean; sms: boolean; email: boolean };
  quietStart: string | null;
  quietEnd: string | null;
  timezone: string;
}

const DEFAULT_PREFS: NotificationPreference['channels'] = {
  push: true,
  sms: true,
  email: true,
};

/**
 * Preference center (NOTIFICATIONS.md §4): per-user channel toggles + quiet
 * hours ("HH:MM", local wall-clock in `timezone`). Defaults = all channels on.
 */
export async function getPreference(userId: string): Promise<NotificationPreference> {
  const row = await prisma.notificationPreference.findUnique({ where: { userId } });
  if (!row) {
    return { userId, channels: { ...DEFAULT_PREFS }, quietStart: null, quietEnd: null, timezone: 'Asia/Kolkata' };
  }
  const raw = row.channels && typeof row.channels === 'object' ? (row.channels as Record<string, unknown>) : {};
  return {
    userId,
    channels: {
      push: raw['push'] !== false,
      sms: raw['sms'] !== false,
      email: raw['email'] !== false,
    },
    quietStart: row.quietStart,
    quietEnd: row.quietEnd,
    timezone: row.timezone,
  };
}

export async function setPreference(
  userId: string,
  prefs: {
    channels?: Partial<NotificationPreference['channels']>;
    quietStart?: string | null;
    quietEnd?: string | null;
    timezone?: string;
  },
): Promise<NotificationPreference> {
  const current = await getPreference(userId);
  const channels = { ...current.channels, ...(prefs.channels ?? {}) };
  const data = {
    channels: channels as unknown as Prisma.InputJsonValue,
    quietStart: prefs.quietStart !== undefined ? prefs.quietStart : current.quietStart,
    quietEnd: prefs.quietEnd !== undefined ? prefs.quietEnd : current.quietEnd,
    timezone: prefs.timezone ?? current.timezone,
  };
  await prisma.notificationPreference.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  return { userId, channels, quietStart: data.quietStart, quietEnd: data.quietEnd, timezone: data.timezone };
}
