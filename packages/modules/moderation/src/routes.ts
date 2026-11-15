import { Router } from 'express';
import { requireAuth, requireRole } from '@faltu/utils/auth';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import * as service from './service.js';
import type { ModerationServiceDeps } from './service.js';

export type ModerationRouteDeps = ModerationServiceDeps;

/** Content moderation surface (admin/moderator). */
export function createModerationRoutes(deps: ModerationRouteDeps): Router {
  const moderationRoutes = Router();

  moderationRoutes.post(
    '/moderate',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const out = await service.moderateText(deps, service.parseModerateInput(req.body));
      res.json(out);
    }),
  );

  moderationRoutes.post(
    '/reply-suggestions',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const { text } = service.parseReplySuggestions(req.body);
      res.json({ drafts: await service.suggestReplyDrafts(text, deps) });
    }),
  );

  moderationRoutes.post(
    '/classify',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const { text } = service.parseClassifyInput(req.body);
      res.json(await service.classifyForReview(text, deps));
    }),
  );

  moderationRoutes.get(
    '/blocklist',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      res.json(await service.listBlocklistEntries(deps));
    }),
  );

  moderationRoutes.post(
    '/blocklist',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const input = service.parseBlocklistCreate(req.body);
      if (input.type === 'regex') await service.assertAdminRegexPatternSafe(input.pattern);
      const entry = await service.createBlocklistEntry(deps, input);
      res.status(201).json(entry);
    }),
  );

  moderationRoutes.delete(
    '/blocklist/:id',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      await service.deleteBlocklistEntry(deps, String(req.params['id'] ?? ''));
      res.status(204).end();
    }),
  );

  moderationRoutes.get(
    '/rules',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      res.json(await service.listAllRules(deps));
    }),
  );

  moderationRoutes.post(
    '/rules',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const input = service.parseRuleCreate(req.body);
      await service.assertAdminRegexPatternSafe(input.pattern);
      const rule = await service.createRule(deps, input);
      res.status(201).json(rule);
    }),
  );

  moderationRoutes.patch(
    '/rules/:id',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const input = service.parseRulePatch(req.body);
      if (input.pattern !== undefined) await service.assertAdminRegexPatternSafe(input.pattern);
      const rule = await service.updateRule(deps, String(req.params['id'] ?? ''), input);
      res.json(rule);
    }),
  );

  moderationRoutes.delete(
    '/rules/:id',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      await service.deleteRule(deps, String(req.params['id'] ?? ''));
      res.status(204).end();
    }),
  );

  moderationRoutes.get(
    '/queue',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const status = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;
      if (status !== undefined && !['PENDING', 'APPROVED', 'REJECTED', 'ESCALATED', 'ALL'].includes(status)) {
        throw badRequest('status must be PENDING, APPROVED, REJECTED, ESCALATED or ALL');
      }
      res.json(await service.listReviews(deps, status));
    }),
  );

  moderationRoutes.post(
    '/sla-scan',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const escalated = await service.escalateOverdueReviews(deps, service.parseSlaScan(req.body));
      res.json({ escalated, count: escalated.length });
    }),
  );

  moderationRoutes.patch(
    '/queue/:id',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const action = service.parseReviewAction(req.body);
      const user = (req as unknown as Record<string, unknown>)['user'] as
        | Record<string, unknown>
        | undefined;
      const reviewerId = typeof user?.['sub'] === 'string' ? user['sub'] : undefined;
      const review = await service.reviewQueueItem(deps, String(req.params['id'] ?? ''), action, reviewerId);
      res.json(review);
    }),
  );

  return moderationRoutes;
}
