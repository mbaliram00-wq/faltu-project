import { describe, it, expect } from 'vitest';
import { createSocialMonitor, draftReply, SUBS_PER_DAY_CAP } from './social-listen.js';

describe('D.2 — compliance-first social listening monitor', () => {
  it('drafts a grounded reply with disclosure, always needs human approval', () => {
    const draft = draftReply('delivery late in bangalore', 'r/bangalore');
    expect(draft.body).toContain('Faltu');
    expect(draft.disclosure).toBe(true);
    const mon = createSocialMonitor({});
    const out = mon.handleMention({ threadId: 't1', subreddit: 'r/bangalore', text: 'delivery late in bangalore' });
    expect(out.needsApproval).toBe(true);
  });

  it('caps replies at 2 per subreddit per 24h', () => {
    const mon = createSocialMonitor({});
    mon.handleMention({ threadId: 'a', subreddit: 'r/bangalore', text: 'x' });
    mon.handleMention({ threadId: 'b', subreddit: 'r/bangalore', text: 'y' });
    const third = mon.handleMention({ threadId: 'c', subreddit: 'r/bangalore', text: 'z' });
    expect(third.blocked).toBe(true);
    expect(third.reason).toContain('cap');
  });

  it('cap is per-subreddit, not global', () => {
    const mon = createSocialMonitor({});
    mon.handleMention({ threadId: 'a', subreddit: 'r/bangalore', text: 'x' });
    mon.handleMention({ threadId: 'b', subreddit: 'r/bangalore', text: 'y' });
    const other = mon.handleMention({ threadId: 'c', subreddit: 'r/mumbai', text: 'z' });
    expect(other.blocked).toBe(false);
  });

  it('approval posts the reply; removal or mod reply pauses the account', () => {
    const mon = createSocialMonitor({});
    const m = mon.handleMention({ threadId: 't1', subreddit: 'r/bangalore', text: 'x' });
    expect(m.posted).toBe(false);
    mon.approvePost(m.draftId!);
    expect(mon.state.postedCount['r/bangalore']).toBe(1);
    mon.handleRemoval('r/bangalore', 'removed by mod');
    const next = mon.handleMention({ threadId: 't2', subreddit: 'r/bangalore', text: 'y' });
    expect(next.blocked).toBe(true);
    expect(mon.state.paused.has('r/bangalore')).toBe(true);
  });
});
describe('D.2 — 24h window edges', () => {
  it('cap decays after 24h (injected clock)', () => {
    let t = 1_000_000;
    const mon = createSocialMonitor({ now: () => t });
    mon.handleMention({ threadId: 'a', subreddit: 'r/bangalore', text: 'x' });
    mon.approvePost(mon.state.pending.keys().next().value as string);
    mon.handleMention({ threadId: 'b', subreddit: 'r/bangalore', text: 'y' });
    mon.approvePost(mon.state.pending.keys().next().value as string);
    t += 24 * 60 * 60 * 1000 + 1;
    const fresh = mon.handleMention({ threadId: 'c', subreddit: 'r/bangalore', text: 'z' });
    expect(fresh.blocked).toBe(false);
  });

  it('approving after a removal does not post to a paused account', () => {
    const mon = createSocialMonitor({});
    const m = mon.handleMention({ threadId: 't1', subreddit: 'r/bangalore', text: 'x' });
    mon.handleRemoval('r/bangalore', 'removed');
    mon.approvePost(m.draftId!);
    expect(mon.state.postedCount['r/bangalore'] ?? 0).toBe(0);
  });
});
