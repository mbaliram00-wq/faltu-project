import { prisma } from '@faltu/db';
function asJson(value) {
    return value;
}
function toRecord(row) {
    const content = row.content && typeof row.content === 'object' && !Array.isArray(row.content)
        ? row.content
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
export async function recordNotification(input, opts = {}) {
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
function typeFilter(type) {
    if (!type)
        return undefined;
    const t = String(type).trim().slice(0, 64);
    return t || undefined;
}
/** Stage 120: prefix match on type (case-sensitive startsWith). */
function typePrefixFilter(prefix) {
    if (!prefix)
        return undefined;
    const t = String(prefix).trim().slice(0, 64);
    return t || undefined;
}
function listSkip(offset) {
    const n = offset === undefined ? 0 : Math.floor(Number(offset));
    if (!Number.isFinite(n) || n < 0)
        return 0;
    return Math.min(10_000, n);
}
function isoDate(raw) {
    if (!raw)
        return undefined;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime()))
        return undefined;
    return d;
}
function createdAtWhere(opts) {
    const gte = isoDate(opts.since);
    const lte = isoDate(opts.until);
    if (!gte && !lte)
        return undefined;
    return { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) };
}
export async function listForUser(userId, limitOrOpts = 50) {
    const opts = typeof limitOrOpts === 'number' ? { limit: limitOrOpts } : (limitOrOpts ?? {});
    const cap = Math.min(Math.max(opts.limit ?? 50, 1), 100);
    const type = typeFilter(opts.type);
    const typePrefix = type ? undefined : typePrefixFilter(opts.typePrefix);
    const typeSuffix = !type && !typePrefix && opts.typeSuffix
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
        orderBy: opts.sort === 'type_asc'
            ? { type: 'asc' }
            : opts.sort === 'type_desc'
                ? { type: 'desc' }
                : { createdAt: opts.sort === 'created_asc' ? 'asc' : 'desc' },
        take: cap,
        skip: listSkip(opts.offset),
    });
    let out = rows.map(toRecord);
    // Stage 148: lite title/body contains on page
    if (opts.q) {
        const q = opts.q.trim().toLowerCase();
        if (q) {
            out = out.filter((n) => (n.title ?? '').toLowerCase().includes(q) ||
                (n.body ?? '').toLowerCase().includes(q));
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
        if (sub)
            out = out.filter((n) => !n.type.toLowerCase().includes(sub));
    }
    // Stage 360
    if (opts.excludeTitleContains) {
        const sub = opts.excludeTitleContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => !(n.title ?? '').toLowerCase().includes(sub));
    }
    // Stage 370
    if (opts.excludeBodyContains) {
        const sub = opts.excludeBodyContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => !(n.body ?? '').toLowerCase().includes(sub));
    }
    // Stage 380
    if (opts.typeContains) {
        const sub = opts.typeContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => n.type.toLowerCase().includes(sub));
    }
    // Stage 390
    if (opts.titleContains) {
        const sub = opts.titleContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => (n.title ?? '').toLowerCase().includes(sub));
    }
    // Stage 400
    if (opts.bodyContains) {
        const sub = opts.bodyContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => (n.body ?? '').toLowerCase().includes(sub));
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
        if (d)
            out = out.filter((n) => (n.title ?? '').toLowerCase() === d);
    }
    if (opts.body) {
        const d = opts.body.trim().toLowerCase();
        if (d)
            out = out.filter((n) => (n.body ?? '').toLowerCase() === d);
    }
    // Stage 496/497
    if (opts.excludeTitle) {
        const d = opts.excludeTitle.trim().toLowerCase();
        if (d)
            out = out.filter((n) => (n.title ?? '').toLowerCase() !== d);
    }
    if (opts.excludeBody) {
        const d = opts.excludeBody.trim().toLowerCase();
        if (d)
            out = out.filter((n) => (n.body ?? '').toLowerCase() !== d);
    }
    // Stage 460
    if (opts.sort === 'title_asc') {
        out = [...out].sort((a, b) => a.title.localeCompare(b.title));
    }
    else if (opts.sort === 'title_desc') {
        out = [...out].sort((a, b) => b.title.localeCompare(a.title));
    }
    else if (opts.sort === 'body_asc') {
        out = [...out].sort((a, b) => a.body.localeCompare(b.body));
    }
    else if (opts.sort === 'body_desc') {
        out = [...out].sort((a, b) => b.body.localeCompare(a.body));
    }
    return out;
}
/** Admin/support: newest first. */
export async function listAll(limitOrOpts = 50) {
    const opts = typeof limitOrOpts === 'number' ? { limit: limitOrOpts } : (limitOrOpts ?? {});
    const cap = Math.min(Math.max(opts.limit ?? 50, 1), 100);
    const type = typeFilter(opts.type);
    const typePrefix = type ? undefined : typePrefixFilter(opts.typePrefix);
    const typeSuffix = !type && !typePrefix && opts.typeSuffix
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
        orderBy: opts.sort === 'type_asc'
            ? { type: 'asc' }
            : opts.sort === 'type_desc'
                ? { type: 'desc' }
                : { createdAt: opts.sort === 'created_asc' ? 'asc' : 'desc' },
        take: cap,
        skip: listSkip(opts.offset),
    });
    let out = rows.map(toRecord);
    if (opts.q) {
        const q = opts.q.trim().toLowerCase();
        if (q) {
            out = out.filter((n) => (n.title ?? '').toLowerCase().includes(q) ||
                (n.body ?? '').toLowerCase().includes(q));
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
        if (sub)
            out = out.filter((n) => !n.type.toLowerCase().includes(sub));
    }
    // Stage 360
    if (opts.excludeTitleContains) {
        const sub = opts.excludeTitleContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => !(n.title ?? '').toLowerCase().includes(sub));
    }
    // Stage 370
    if (opts.excludeBodyContains) {
        const sub = opts.excludeBodyContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => !(n.body ?? '').toLowerCase().includes(sub));
    }
    // Stage 380
    if (opts.typeContains) {
        const sub = opts.typeContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => n.type.toLowerCase().includes(sub));
    }
    // Stage 390
    if (opts.titleContains) {
        const sub = opts.titleContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => (n.title ?? '').toLowerCase().includes(sub));
    }
    // Stage 400
    if (opts.bodyContains) {
        const sub = opts.bodyContains.trim().toLowerCase();
        if (sub)
            out = out.filter((n) => (n.body ?? '').toLowerCase().includes(sub));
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
        if (d)
            out = out.filter((n) => (n.title ?? '').toLowerCase() === d);
    }
    if (opts.body) {
        const d = opts.body.trim().toLowerCase();
        if (d)
            out = out.filter((n) => (n.body ?? '').toLowerCase() === d);
    }
    // Stage 496/497
    if (opts.excludeTitle) {
        const d = opts.excludeTitle.trim().toLowerCase();
        if (d)
            out = out.filter((n) => (n.title ?? '').toLowerCase() !== d);
    }
    if (opts.excludeBody) {
        const d = opts.excludeBody.trim().toLowerCase();
        if (d)
            out = out.filter((n) => (n.body ?? '').toLowerCase() !== d);
    }
    // Stage 460
    if (opts.sort === 'title_asc') {
        out = [...out].sort((a, b) => a.title.localeCompare(b.title));
    }
    else if (opts.sort === 'title_desc') {
        out = [...out].sort((a, b) => b.title.localeCompare(a.title));
    }
    else if (opts.sort === 'body_asc') {
        out = [...out].sort((a, b) => a.body.localeCompare(b.body));
    }
    else if (opts.sort === 'body_desc') {
        out = [...out].sort((a, b) => b.body.localeCompare(a.body));
    }
    return out;
}
export async function getById(id) {
    const row = await prisma.notification.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
}
export async function markRead(id, userId) {
    const row = await prisma.notification.findUnique({ where: { id } });
    if (!row || row.userId !== userId)
        return null;
    const prev = row.content && typeof row.content === 'object' && !Array.isArray(row.content)
        ? row.content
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
export async function countUnread(userId, opts = {}) {
    const type = typeFilter(opts.type);
    const typePrefix = type ? undefined : typePrefixFilter(opts.typePrefix);
    const since = isoDate(opts.since);
    const until = isoDate(opts.until);
    const createdAt = since || until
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
export async function markAllRead(userId) {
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
export async function deleteForUser(id, userId) {
    const row = await prisma.notification.findUnique({ where: { id } });
    if (!row || row.userId !== userId)
        return null;
    await prisma.notification.delete({ where: { id } });
    return { deleted: true, id };
}
/** Stage 65: hard-delete all notifications for user. */
export async function deleteAllForUser(userId) {
    const result = await prisma.notification.deleteMany({ where: { userId } });
    return { deleted: result.count };
}
/** Stage 60: reverse mark-read → PENDING + content.read false. */
export async function markUnread(id, userId) {
    const row = await prisma.notification.findUnique({ where: { id } });
    if (!row || row.userId !== userId)
        return null;
    const prev = row.content && typeof row.content === 'object' && !Array.isArray(row.content)
        ? row.content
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
export async function upsertDeviceToken(userId, token, platform) {
    return prisma.deviceToken.upsert({
        where: { userId_token: { userId, token } },
        create: { userId, token, platform },
        update: { platform },
    });
}
export async function deviceTokenOf(userId) {
    const rows = await prisma.deviceToken.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        take: 1,
    });
    return rows[0] ?? null;
}
const DEFAULT_PREFS = {
    push: true,
    sms: true,
    email: true,
};
/**
 * Preference center (NOTIFICATIONS.md §4): per-user channel toggles + quiet
 * hours ("HH:MM", local wall-clock in `timezone`). Defaults = all channels on.
 */
export async function getPreference(userId) {
    const row = await prisma.notificationPreference.findUnique({ where: { userId } });
    if (!row) {
        return { userId, channels: { ...DEFAULT_PREFS }, quietStart: null, quietEnd: null, timezone: 'Asia/Kolkata' };
    }
    const raw = row.channels && typeof row.channels === 'object' ? row.channels : {};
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
export async function setPreference(userId, prefs) {
    const current = await getPreference(userId);
    const channels = { ...current.channels, ...(prefs.channels ?? {}) };
    const data = {
        channels: channels,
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
//# sourceMappingURL=store.js.map