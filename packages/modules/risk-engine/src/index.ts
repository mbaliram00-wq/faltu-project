/**
 * Risk engine seams. Order fraud (velocity/card/LLM advisory) is live — see
 * order-fraud.ts. The login-risk scoring half (RiskEngine/scoreRisk) was
 * deleted 2026-10: zero consumers ever wired it (docs/audit/architecture-2-gap-analysis.md).
 */

export {
  scoreOrderFraud,
  evaluateOrderFraud,
  fraudDecision,
  recordVelocity,
  deviceVelocityScore,
  cardVelocityScore,
  ensembleFraudScore,
  buildTier3Prompt,
  parseLlmAdvisory,
  LLM_TRIGGER_SCORE,
} from './order-fraud.js';
export type {
  FraudDecision,
  OrderFraudInput,
  OrderFraudVerdict,
  VelocityKv,
  DeviceEvent,
  Tier3Context,
  LlmAdvisoryOutput,
} from './order-fraud.js';
