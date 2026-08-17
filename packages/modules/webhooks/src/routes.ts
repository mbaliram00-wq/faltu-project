import { Router } from 'express';
import { requireAuth, requireRole } from '@faltu/utils/auth';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import { assertPublicWebhookUrl } from './url-guard.js';
import * as service from './service.js';
import type { WebhookServiceDeps } from './service.js';

export type WebhookRouteDeps = WebhookServiceDeps & {
  /** SSRF guard bypass — monolith enables only in non-production (loopback
   * receivers are how dev/demo smoke-test signed delivery). */
  allowPrivateHosts?: boolean;
};

const URL_LIMIT = 512;
const SECRET_MIN = 16;
const STORE_ID_LIMIT = 200;

function parseUrl(raw: unknown, allowPrivateHosts = false): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > URL_LIMIT) {
    throw badRequest(`url must be a string ≤ ${URL_LIMIT} chars`);
  }
  assertPublicWebhookUrl(raw, allowPrivateHosts); // audit H3: SSRF guard (no private/local hosts)
  return raw;
}

function parseSecret(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || raw.length < SECRET_MIN) {
    throw badRequest(`secret must be a string of ≥ ${SECRET_MIN} chars`);
  }
  return raw;
}

function parseCreate(body: unknown, deps: WebhookRouteDeps): service.CreateWebhookInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  if (typeof o['storeId'] !== 'string' || o['storeId'].length === 0 || o['storeId'].length > STORE_ID_LIMIT) {
    throw badRequest('storeId required');
  }
  return {
    storeId: o['storeId'],
    url: parseUrl(o['url'], deps.allowPrivateHosts),
    secret: parseSecret(o['secret']),
  };
}

function parsePatch(body: unknown, deps: WebhookRouteDeps): service.UpdateWebhookInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('JSON body required');
  }
  const o = body as Record<string, unknown>;
  const patch: service.UpdateWebhookInput = {};
  if ('url' in o) patch.url = parseUrl(o['url'], deps.allowPrivateHosts);
  if ('secret' in o) patch.secret = parseSecret(o['secret']);
  if ('enabled' in o) {
    if (typeof o['enabled'] !== 'boolean') throw badRequest('enabled must be boolean');
    patch.enabled = o['enabled'];
  }
  if (patch.url === undefined && patch.secret === undefined && patch.enabled === undefined) {
    throw badRequest('at least one of url, secret, enabled required');
  }
  return patch;
}

export function createWebhookRoutes(deps: WebhookRouteDeps): Router {
  const webhooksRoutes = Router();
  webhooksRoutes.use(requireAuth, requireRole('admin'));

  webhooksRoutes.post(
    '/',
    asyncHandler(async (req, res) => {
      const webhook = await service.createWebhook(deps, parseCreate(req.body, deps));
      res.status(201).json({ webhook });
    }),
  );

  webhooksRoutes.get(
    '/',
    asyncHandler(async (req, res) => {
      const storeId =
        typeof req.query['storeId'] === 'string' && req.query['storeId'].length > 0
          ? req.query['storeId']
          : undefined;
      const webhooks = await service.listWebhooks(deps, storeId);
      res.json({ webhooks });
    }),
  );

  webhooksRoutes.patch(
    '/:id',
    asyncHandler(async (req, res) => {
      const webhook = await service.updateWebhook(deps, String(req.params['id'] ?? ''), parsePatch(req.body, deps));
      res.json({ webhook });
    }),
  );

  webhooksRoutes.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      await service.deleteWebhook(deps, String(req.params['id'] ?? ''));
      res.status(204).end();
    }),
  );

  return webhooksRoutes;
}
