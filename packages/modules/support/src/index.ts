export { createSupportRoutes } from './routes.js';
export {
  createCase,
  listCases,
  getCase,
  getCaseTimeline,
  replyToCase,
  updateCase,
  withSupportRefundCaseAuthorization,
  type SupportServiceDeps,
  type CreateCaseInput,
  type SupportTimelineEntry,
} from './service.js';
export type {
  SupportAuthorRole,
  SupportCase,
  SupportCaseMessage,
  SupportCaseStatus,
  SupportIntent,
} from './types.js';
export {
  SUPPORT_AUTHOR_ROLES,
  SUPPORT_CASE_STATUSES,
  SUPPORT_INTENTS,
  SUPPORT_CASE_TRANSITIONS,
  canTransitionSupportCase,
} from './types.js';
export {
  createCaseSchema,
  replySchema,
  updateCaseSchema,
} from './validators.js';
