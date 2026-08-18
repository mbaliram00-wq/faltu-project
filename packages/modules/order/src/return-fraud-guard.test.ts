import { describe, it, expect } from 'vitest';
import { returnFraudGuard, AUTO_APPROVE_PAISA } from './return-fraud-guard.js';

describe('D.1 — return fraud guard (auto-approve / escalate / blacklist)', () => {
  it('genuine claim under ₹200 → auto-approve', () => {
    expect(returnFraudGuard({ verdict: 'genuine', confidence: 0.9, claimPaisa: 150_00, buyerFraudCount: 0 }).action).toBe('auto_approve');
  });

  it('fake_claim → reject regardless of amount', () => {
    expect(returnFraudGuard({ verdict: 'fake_claim', confidence: 0.8, claimPaisa: 50_00, buyerFraudCount: 0 }).action).toBe('reject');
  });

  it('used_damaged or unverifiable → human review', () => {
    expect(returnFraudGuard({ verdict: 'used_damaged', confidence: 0.7, claimPaisa: 500_00, buyerFraudCount: 0 }).action).toBe('human_review');
    expect(returnFraudGuard({ verdict: 'unverifiable', confidence: 0, claimPaisa: 100_00, buyerFraudCount: 0 }).action).toBe('human_review');
  });

  it('genuine over ₹200 → human review (money guard)', () => {
    expect(returnFraudGuard({ verdict: 'genuine', confidence: 0.95, claimPaisa: AUTO_APPROVE_PAISA + 1, buyerFraudCount: 0 }).action).toBe('human_review');
  });

  it('3+ past fraud events blacklist the buyer → hard review', () => {
    const out = returnFraudGuard({ verdict: 'genuine', confidence: 0.99, claimPaisa: 50_00, buyerFraudCount: 3 });
    expect(out.action).toBe('human_review');
    expect(out.blacklisted).toBe(true);
  });
});
describe('D.1 — guard edges', () => {
  it('fake_claim rejects even a blacklisted buyer (blacklist checked after verdict)', () => {
    const out = returnFraudGuard({ verdict: 'fake_claim', confidence: 0.9, claimPaisa: 50_00, buyerFraudCount: 5 });
    expect(out.action).toBe('reject');
  });

  it('low-confidence genuine never auto-approves', () => {
    const out = returnFraudGuard({ verdict: 'genuine', confidence: 0.5, claimPaisa: 50_00, buyerFraudCount: 0 });
    expect(out.action).toBe('human_review');
  });

  it('non-positive claim → human review', () => {
    const out = returnFraudGuard({ verdict: 'genuine', confidence: 0.99, claimPaisa: 0, buyerFraudCount: 0 });
    expect(out.action).toBe('human_review');
  });
});
