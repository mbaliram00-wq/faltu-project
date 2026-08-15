export type CxAutonomousAction = 'notify_delay' | 'push_eta' | 'explain_status' | 'escalate' | 'noop';

export interface CxAutonomousCtx {
  /** user has opted into autonomous proactive messaging */
  consent: boolean;
  /** seconds the order is past its SLA point-of-promise */
  slaBreachSeconds: number;
  /** seconds the last known ETA is beyond the promise */
  delaySeconds: number;
  /** how many times this order already reached a human */
  escalationCount: number;
}

/** B.5 — Decide whether the system can self-serve a CX event:
 *  consent gates everything; deeper problems escalate the action.
 *  notify_delay → push_eta → escalate → explain_status → noop.
 *  (slaBreachSeconds and delaySeconds are the same promise-lag signal;
 *  notify_delay fires on whichever metric crosses 90s.)
 */
export function cxAutonomousDecision(ctx: CxAutonomousCtx): CxAutonomousAction {
  if (!ctx.consent) return 'noop';
  if (ctx.slaBreachSeconds > 90 || ctx.delaySeconds > 90) return 'notify_delay';
  if (ctx.delaySeconds >= 30 || ctx.slaBreachSeconds >= 30) return 'push_eta';
  if (ctx.escalationCount >= 2) return 'escalate';
  return 'explain_status';
}