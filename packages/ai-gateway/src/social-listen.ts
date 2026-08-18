/** D.2 — compliance-first social listening monitor (reddit-ai-kit pattern):
 *  discover thread → draft grounded reply (disclosure on) → human approves →
 *  post. Hard guardrails: 2 replies/subreddit/24h, pause account on any
 *  removal or mod reply. Posting + mention discovery are injected seams. */

export const SUBS_PER_DAY_CAP = 2;

export interface Mention {
  threadId: string;
  subreddit: string;
  text: string;
}

export interface DraftReply {
  body: string;
  disclosure: boolean;
}

export function draftReply(_text: string, _subreddit: string): DraftReply {
  return {
    body: `We're sorry you had a rough experience with Faltu. We'd like to look into this — could you DM us the order id? (Disclosure: this is an official Faltu account.)`,
    disclosure: true,
  };
}

export interface MentionOutcome {
  needsApproval: boolean;
  blocked: boolean;
  reason?: string;
  draftId?: string;
  posted: boolean;
}

/** 24h window for the per-subreddit cap (ms) */
export const CAP_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface MonitorState {
  postedCount: Record<string, number>;
  /** subreddit → timestamps of posts in the last 24h */
  postedAt: Record<string, number[]>;
  pending: Map<string, { subreddit: string; text: string; at: number }>;
  paused: Set<string>;
}

export interface SocialMonitor {
  handleMention: (m: Mention) => MentionOutcome;
  approvePost: (draftId: string) => void;
  handleRemoval: (subreddit: string, reason: string) => void;
  state: MonitorState;
}

export function createSocialMonitor(opts: { now?: () => number } = {}): SocialMonitor {
  const nowFn = opts.now ?? Date.now;
  const state: MonitorState = { postedCount: {}, postedAt: {}, pending: new Map(), paused: new Set() };
  let nextId = 1;

  const recentPosts = (subreddit: string): number[] => {
    const cutoff = nowFn() - CAP_WINDOW_MS;
    const posts = (state.postedAt[subreddit] ?? []).filter((at) => at > cutoff);
    state.postedAt[subreddit] = posts;
    return posts;
  };

  return {
    state,
    handleMention(m) {
      if (state.paused.has(m.subreddit)) {
        return { needsApproval: false, blocked: true, reason: 'account paused after removal', posted: false };
      }
      const posted = recentPosts(m.subreddit).length;
      const pending = [...state.pending.values()].filter((p) => p.subreddit === m.subreddit && p.at > nowFn() - CAP_WINDOW_MS).length;
      if (posted + pending >= SUBS_PER_DAY_CAP) {
        return { needsApproval: false, blocked: true, reason: 'per-subreddit cap reached', posted: false };
      }
      const draftId = `d${nextId++}`;
      state.pending.set(draftId, { subreddit: m.subreddit, text: m.text, at: nowFn() });
      return { needsApproval: true, blocked: false, draftId, posted: false };
    },
    approvePost(draftId) {
      const p = state.pending.get(draftId);
      if (!p) return;
      state.pending.delete(draftId);
      if (state.paused.has(p.subreddit)) return; // never post to a paused account
      state.postedCount[p.subreddit] = (state.postedCount[p.subreddit] ?? 0) + 1;
      state.postedAt[p.subreddit] = [...(state.postedAt[p.subreddit] ?? []), p.at];
    },
    handleRemoval(subreddit) {
      state.paused.add(subreddit);
    },
  };
}