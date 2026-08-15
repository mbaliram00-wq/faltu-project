import { describe, it, expect } from 'vitest';
import { cxAutonomousDecision } from './cx-autonomous.js';

describe('B.5 — autonomous CX action decision', () => {
  it('no consent → never act', () => {
    expect(
      cxAutonomousDecision({ consent: false, slaBreachSeconds: 500, delaySeconds: 500, escalationCount: 0 }),
    ).toBe('noop');
  });

  it('deep SLA breach → notify_delay before anything else', () => {
    expect(
      cxAutonomousDecision({ consent: true, slaBreachSeconds: 95, delaySeconds: 120, escalationCount: 0 }),
    ).toBe('notify_delay');
  });

  it('moderate delay → push_eta', () => {
    expect(
      cxAutonomousDecision({ consent: true, slaBreachSeconds: 40, delaySeconds: 45, escalationCount: 0 }),
    ).toBe('push_eta');
  });

  it('repeated escalations → hand to human', () => {
    expect(
      cxAutonomousDecision({ consent: true, slaBreachSeconds: 20, delaySeconds: 5, escalationCount: 2 }),
    ).toBe('escalate');
  });

  it('open order, nothing wrong → explain_status', () => {
    expect(
      cxAutonomousDecision({ consent: true, slaBreachSeconds: 0, delaySeconds: 0, escalationCount: 0 }),
    ).toBe('explain_status');
  });
});
describe('B.5 — metric isolation (dual-lag ladder)', () => {
  it('delay-only > 90s → notify_delay without sla breach', () => {
    expect(
      cxAutonomousDecision({ consent: true, slaBreachSeconds: 0, delaySeconds: 95, escalationCount: 0 }),
    ).toBe('notify_delay');
  });

  it('sla-only > 90s → notify_delay without raw delay', () => {
    expect(
      cxAutonomousDecision({ consent: true, slaBreachSeconds: 95, delaySeconds: 0, escalationCount: 0 }),
    ).toBe('notify_delay');
  });
});
