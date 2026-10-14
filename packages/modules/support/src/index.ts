export { createSupportRoutes } from './routes.js';
export {
  createCase,
  listCases,
  getCase,
  replyToCase,
  updateCase,
  type SupportServiceDeps,
  type CreateCaseInput,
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
} from './types.js';
export {
  createCaseSchema,
  replySchema,
  updateCaseSchema,
} from './validators.js';
