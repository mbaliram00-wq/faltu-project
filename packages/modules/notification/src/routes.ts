import { Router } from 'express';
import { requireAuth } from '@faltu/utils/auth';
import { AppError, asyncHandler, badRequest, forbidden, notFound } from '@faltu/utils/error';
import type { AuthPayload } from '@faltu/utils/auth';
import * as store from './store.js';

export interface NotificationRouteDeps {
  /** Re-check the current session after a token write to close logout races. */
  isSessionActive?: (user: AuthPayload) => Promise<boolean>;
}

export function createNotificationRoutes(deps: NotificationRouteDeps = {}): ReturnType<typeof Router> {
  // Name must stay `notificationRoutes.*` for docs/scripts/check-api-contract.mjs markers.
  const notificationRoutes: ReturnType<typeof Router> = Router();

  notificationRoutes.get(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const limit = req.query['limit'] ? Number(req.query['limit']) : 50;
      const cap = Number.isFinite(limit) ? limit : 50;
      // Stage 34: ?unreadOnly=true|1 filters status ≠ READ
      const rawUnread = String(req.query['unreadOnly'] ?? '').toLowerCase();
      const unreadOnly = rawUnread === 'true' || rawUnread === '1' || rawUnread === 'yes';
      // Stage 53: optional exact type filter
      const type =
        req.query['type'] !== undefined && req.query['type'] !== ''
          ? String(req.query['type'])
          : undefined;
      // Stage 120: optional typePrefix (ignored when type set)
      const typePrefix =
        !type &&
        req.query['typePrefix'] !== undefined &&
        req.query['typePrefix'] !== ''
          ? String(req.query['typePrefix']).slice(0, 64)
          : undefined;
      // Stage 62: optional offset skip
      let offset: number | undefined;
      if (req.query['offset'] !== undefined && req.query['offset'] !== '') {
        const n = Number(req.query['offset']);
        if (!Number.isInteger(n) || n < 0 || n > 10_000) {
          throw badRequest('offset must be an integer 0–10000');
        }
        offset = n;
      }
      // Stage 86/98: optional since/until ISO timestamps
      let since: string | undefined;
      if (req.query['since'] !== undefined && req.query['since'] !== '') {
        const raw = String(req.query['since']);
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) {
          throw badRequest('since must be a valid ISO date-time');
        }
        since = d.toISOString();
      }
      let until: string | undefined;
      if (req.query['until'] !== undefined && req.query['until'] !== '') {
        const raw = String(req.query['until']);
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) {
          throw badRequest('until must be a valid ISO date-time');
        }
        until = d.toISOString();
      }
      // Stage 138/260/460: optional ?sort=
      let sort:
        | 'created_asc'
        | 'created_desc'
        | 'type_asc'
        | 'type_desc'
        | 'title_asc'
        | 'title_desc'
        | 'body_asc'
        | 'body_desc'
        | undefined;
      if (req.query['sort'] !== undefined && req.query['sort'] !== '') {
        const s = String(req.query['sort']);
        if (
          s !== 'created_asc' &&
          s !== 'created_desc' &&
          s !== 'type_asc' &&
          s !== 'type_desc' &&
          s !== 'title_asc' &&
          s !== 'title_desc' &&
          s !== 'body_asc' &&
          s !== 'body_desc'
        ) {
          throw badRequest(
            'sort must be created_asc, created_desc, type_asc, type_desc, title_asc, title_desc, body_asc, or body_desc',
          );
        }
        sort = s;
      }
      // Stage 148: optional ?q=
      const q =
        req.query['q'] !== undefined && req.query['q'] !== ''
          ? String(req.query['q']).slice(0, 64)
          : undefined;
      // Stage 167: optional readOnly (ignored when unreadOnly)
      const rawRead = String(req.query['readOnly'] ?? '').toLowerCase();
      const readOnly =
        !unreadOnly &&
        (rawRead === 'true' || rawRead === '1' || rawRead === 'yes');
      // Stage 187/280
      const typeSuffix =
        !type &&
        !typePrefix &&
        req.query['typeSuffix'] !== undefined &&
        req.query['typeSuffix'] !== ''
          ? String(req.query['typeSuffix']).slice(0, 64)
          : undefined;
      const excludeType =
        !type &&
        req.query['excludeType'] !== undefined &&
        req.query['excludeType'] !== ''
          ? String(req.query['excludeType']).slice(0, 64)
          : undefined;
      // Stage 290
      const excludeTypePrefix =
        !type &&
        !typePrefix &&
        !typeSuffix &&
        !excludeType &&
        req.query['excludeTypePrefix'] !== undefined &&
        req.query['excludeTypePrefix'] !== ''
          ? String(req.query['excludeTypePrefix']).slice(0, 64)
          : undefined;
      // Stage 300
      const excludeTypeSuffix =
        !type &&
        !typePrefix &&
        !typeSuffix &&
        !excludeType &&
        !excludeTypePrefix &&
        req.query['excludeTypeSuffix'] !== undefined &&
        req.query['excludeTypeSuffix'] !== ''
          ? String(req.query['excludeTypeSuffix']).slice(0, 64)
          : undefined;
      // Stage 208/220
      const titlePrefix =
        req.query['titlePrefix'] !== undefined && req.query['titlePrefix'] !== ''
          ? String(req.query['titlePrefix']).slice(0, 64)
          : undefined;
      // Stage 310
      const excludeTitlePrefix =
        !titlePrefix &&
        req.query['excludeTitlePrefix'] !== undefined &&
        req.query['excludeTitlePrefix'] !== ''
          ? String(req.query['excludeTitlePrefix']).slice(0, 64)
          : undefined;
      const bodyPrefix =
        req.query['bodyPrefix'] !== undefined && req.query['bodyPrefix'] !== ''
          ? String(req.query['bodyPrefix']).slice(0, 64)
          : undefined;
      // Stage 320
      const excludeBodyPrefix =
        !bodyPrefix &&
        req.query['excludeBodyPrefix'] !== undefined &&
        req.query['excludeBodyPrefix'] !== ''
          ? String(req.query['excludeBodyPrefix']).slice(0, 64)
          : undefined;
      // Stage 229/240
      const titleSuffix =
        req.query['titleSuffix'] !== undefined && req.query['titleSuffix'] !== ''
          ? String(req.query['titleSuffix']).slice(0, 64)
          : undefined;
      // Stage 340
      const excludeTitleSuffix =
        !titleSuffix &&
        req.query['excludeTitleSuffix'] !== undefined &&
        req.query['excludeTitleSuffix'] !== ''
          ? String(req.query['excludeTitleSuffix']).slice(0, 64)
          : undefined;
      const bodySuffix =
        req.query['bodySuffix'] !== undefined && req.query['bodySuffix'] !== ''
          ? String(req.query['bodySuffix']).slice(0, 64)
          : undefined;
      // Stage 330
      const excludeBodySuffix =
        !bodySuffix &&
        req.query['excludeBodySuffix'] !== undefined &&
        req.query['excludeBodySuffix'] !== ''
          ? String(req.query['excludeBodySuffix']).slice(0, 64)
          : undefined;
      // Stage 350
      const excludeTypeContains =
        !type &&
        req.query['excludeTypeContains'] !== undefined &&
        req.query['excludeTypeContains'] !== ''
          ? String(req.query['excludeTypeContains']).slice(0, 64)
          : undefined;
      // Stage 360/370
      const excludeTitleContains =
        req.query['excludeTitleContains'] !== undefined &&
        req.query['excludeTitleContains'] !== ''
          ? String(req.query['excludeTitleContains']).slice(0, 64)
          : undefined;
      const excludeBodyContains =
        req.query['excludeBodyContains'] !== undefined &&
        req.query['excludeBodyContains'] !== ''
          ? String(req.query['excludeBodyContains']).slice(0, 64)
          : undefined;
      // Stage 380/390
      const typeContains =
        !type &&
        req.query['typeContains'] !== undefined &&
        req.query['typeContains'] !== ''
          ? String(req.query['typeContains']).slice(0, 64)
          : undefined;
      const titleContains =
        req.query['titleContains'] !== undefined &&
        req.query['titleContains'] !== ''
          ? String(req.query['titleContains']).slice(0, 64)
          : undefined;
      // Stage 400/410
      const bodyContains =
        req.query['bodyContains'] !== undefined &&
        req.query['bodyContains'] !== ''
          ? String(req.query['bodyContains']).slice(0, 64)
          : undefined;
      const status =
        !unreadOnly &&
        !readOnly &&
        req.query['status'] !== undefined &&
        req.query['status'] !== ''
          ? String(req.query['status']).slice(0, 32)
          : undefined;
      // Stage 420
      const excludeStatus =
        !status &&
        !unreadOnly &&
        !readOnly &&
        req.query['excludeStatus'] !== undefined &&
        req.query['excludeStatus'] !== ''
          ? String(req.query['excludeStatus']).slice(0, 32)
          : undefined;
      // Stage 440
      const statusContains =
        !status &&
        !excludeStatus &&
        !unreadOnly &&
        !readOnly &&
        req.query['statusContains'] !== undefined &&
        req.query['statusContains'] !== ''
          ? String(req.query['statusContains']).slice(0, 32)
          : undefined;
      // Stage 476
      const excludeStatusContains =
        !statusContains &&
        req.query['excludeStatusContains'] !== undefined &&
        req.query['excludeStatusContains'] !== ''
          ? String(req.query['excludeStatusContains']).slice(0, 32)
          : undefined;
      // Stage 486/487
      const titleExact =
        req.query['title'] !== undefined && req.query['title'] !== ''
          ? String(req.query['title']).slice(0, 128)
          : undefined;
      const bodyExact =
        req.query['body'] !== undefined && req.query['body'] !== ''
          ? String(req.query['body']).slice(0, 256)
          : undefined;
      // Stage 496/497
      const excludeTitle =
        !titleExact &&
        req.query['excludeTitle'] !== undefined &&
        req.query['excludeTitle'] !== ''
          ? String(req.query['excludeTitle']).slice(0, 128)
          : undefined;
      const excludeBody =
        !bodyExact &&
        req.query['excludeBody'] !== undefined &&
        req.query['excludeBody'] !== ''
          ? String(req.query['excludeBody']).slice(0, 256)
          : undefined;
      const opts = {
        limit: cap,
        unreadOnly,
        type,
        typePrefix,
        offset,
        since,
        until,
        sort,
        q,
        readOnly: readOnly || undefined,
        typeSuffix,
        titlePrefix,
        bodyPrefix,
        titleSuffix,
        bodySuffix,
        excludeType,
        excludeTypePrefix,
        excludeTypeSuffix,
        excludeTitlePrefix,
        excludeBodyPrefix,
        excludeBodySuffix,
        excludeTitleSuffix,
        excludeTypeContains,
        excludeTitleContains,
        excludeBodyContains,
        typeContains,
        titleContains,
        bodyContains,
        status,
        excludeStatus,
        statusContains,
        excludeStatusContains,
        title: titleExact,
        body: bodyExact,
        excludeTitle,
        excludeBody,
      };
      if (user.role === 'admin' || user.role === 'support') {
        res.json(await store.listAll(opts));
        return;
      }
      res.json(await store.listForUser(user.sub, opts));
    }),
  );

  /** Stage 21: must be before /:id so "unread-count" is not treated as an id. */
  notificationRoutes.get(
    '/unread-count',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      // Stage 128: optional type / typePrefix on count
      const type =
        req.query['type'] !== undefined && req.query['type'] !== ''
          ? String(req.query['type']).slice(0, 64)
          : undefined;
      const typePrefix =
        !type &&
        req.query['typePrefix'] !== undefined &&
        req.query['typePrefix'] !== ''
          ? String(req.query['typePrefix']).slice(0, 64)
          : undefined;
      // Stage 158/179: optional since/until
      let since: string | undefined;
      if (req.query['since'] !== undefined && req.query['since'] !== '') {
        const d = new Date(String(req.query['since']));
        if (Number.isNaN(d.getTime())) throw badRequest('since must be a valid ISO date-time');
        since = d.toISOString();
      }
      let until: string | undefined;
      if (req.query['until'] !== undefined && req.query['until'] !== '') {
        const d = new Date(String(req.query['until']));
        if (Number.isNaN(d.getTime())) throw badRequest('until must be a valid ISO date-time');
        until = d.toISOString();
      }
      const unread = await store.countUnread(user.sub, { type, typePrefix, since, until });
      res.json({ unread });
    }),
  );

  /** Stage 21: mark all of the caller's notifications as read. */
  notificationRoutes.post(
    '/read-all',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const result = await store.markAllRead(user.sub);
      res.json(result);
    }),
  );

  /** Stage 65: clear entire inbox (before /:id). */
  notificationRoutes.delete(
    '/',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await store.deleteAllForUser(user.sub));
    }),
  );

  /** Device token registry: app registers its FCM push token (NOTIFICATIONS.md). */
  notificationRoutes.put(
    '/devices',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token || token.length > 512) {
        throw badRequest('token must be a non-empty string (≤ 512 chars)');
      }
      const platform =
        typeof req.body?.platform === 'string' && req.body.platform.trim() !== ''
          ? req.body.platform.trim().slice(0, 32)
          : undefined;
      const registered = await store.upsertDeviceToken(user.sub, token, platform);
      // Authentication middleware ran before the database write. Re-check
      // session revocation after the write: a logout can race this request
      // after requireAuth but before the token is committed.
      if (deps.isSessionActive && !(await deps.isSessionActive(user))) {
        await store.deleteDeviceTokenOf(user.sub, token);
        throw new AppError(401, 'UNAUTHORIZED', 'Session revoked');
      }
      res.json(registered);
    }),
  );

  /** Remove the caller's own device-token registration (logout/account switch). */
  notificationRoutes.delete(
    '/devices',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token || token.length > 512) {
        throw badRequest('token must be a non-empty string (≤ 512 chars)');
      }
      // Store deletion is scoped to user.sub as well as the token; knowledge of
      // another account's FCM token never grants the caller authority to remove it.
      res.json(await store.deleteDeviceTokenOf(user.sub, token));
    }),
  );

  /** Preference center (NOTIFICATIONS.md §4): channel toggles + quiet hours. */
  notificationRoutes.get(
    '/preferences',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      res.json(await store.getPreference(user.sub));
    }),
  );

  notificationRoutes.put(
    '/preferences',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const body = req.body ?? {};
      const channels: Partial<{ push: boolean; sms: boolean; email: boolean }> = {};
      for (const ch of ['push', 'sms', 'email'] as const) {
        if (typeof body.channels?.[ch] === 'boolean') channels[ch] = body.channels[ch];
      }
      let quietStart: string | null | undefined;
      let quietEnd: string | null | undefined;
      if (body.quietStart !== undefined) {
        if (body.quietStart === null) quietStart = null;
        else if (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.quietStart))) quietStart = String(body.quietStart);
        else throw badRequest('quietStart must be "HH:MM" 24h or null');
      }
      if (body.quietEnd !== undefined) {
        if (body.quietEnd === null) quietEnd = null;
        else if (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.quietEnd))) quietEnd = String(body.quietEnd);
        else throw badRequest('quietEnd must be "HH:MM" 24h or null');
      }
      if (quietStart !== null && quietEnd !== null && quietStart === quietEnd) {
        throw badRequest('quietStart and quietEnd must differ (equal = no window)');
      }
      const timezone =
        typeof body.timezone === 'string' && body.timezone.trim() !== ''
          ? body.timezone.trim().slice(0, 64)
          : undefined;
      res.json(
        await store.setPreference(user.sub, { channels, quietStart, quietEnd, timezone }),
      );
    }),
  );

  notificationRoutes.get(
    '/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const n = await store.getById(id);
      if (!n) throw notFound('Notification');
      if (n.userId !== user.sub && user.role !== 'admin' && user.role !== 'support') {
        throw forbidden('Not your notification');
      }
      res.json(n);
    }),
  );

  notificationRoutes.patch(
    '/:id/read',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const n = await store.markRead(id, user.sub);
      if (!n) {
        const existing = await store.getById(id);
        if (existing && existing.userId !== user.sub) throw forbidden('Not your notification');
        throw notFound('Notification');
      }
      res.json(n);
    }),
  );

  /** Stage 60: mark unread (must be before DELETE /:id). */
  notificationRoutes.patch(
    '/:id/unread',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const n = await store.markUnread(id, user.sub);
      if (!n) {
        const existing = await store.getById(id);
        if (existing && existing.userId !== user.sub) throw forbidden('Not your notification');
        throw notFound('Notification');
      }
      res.json(n);
    }),
  );

  /** Stage 59: delete own notification. */
  notificationRoutes.delete(
    '/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = (req as unknown as Record<string, unknown>).user as AuthPayload;
      const id = req.params['id'] as string;
      const result = await store.deleteForUser(id, user.sub);
      if (!result) {
        const existing = await store.getById(id);
        if (existing && existing.userId !== user.sub) throw forbidden('Not your notification');
        throw notFound('Notification');
      }
      res.json(result);
    }),
  );

  return notificationRoutes;
}

export const notificationRoutes: ReturnType<typeof Router> = createNotificationRoutes();
