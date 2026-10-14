/**
 * Content moderation (CONTENT_MODERATION.md lite): Stage 1 pre-filter +
 * Stage 3 policy engine, FLAG/BLOCK → review queue. Deterministic only —
 * ML classifiers (DistilBERT/CLIP/XGBoost), image hashing, gRPC and support
 * ticket PII redaction are target design, not live.
 */
import { badRequest, notFound } from '@faltu/utils/error';
import { classifyText, llmClassify, } from './classifier.js';
import { llmClassifyTicket, } from './ticket-classifier.js';
import { CONTENT_TYPES, blocklistPrefilter, builtinPrefilter, decide, policyPrefilter, priorityFor, rulePrefilter, } from './prefilter.js';
export const MODERATION_TEXT_LIMIT = 10_000;
function store(deps) {
    if (!deps.prisma)
        throw new Error('moderation service requires prisma deps');
    const p = deps.prisma;
    return {
        upsertResult: p.moderationResult.upsert,
        listBlocklist: p.blocklistEntry.findMany,
        createBlocklist: p.blocklistEntry.create,
        deleteBlocklist: p.blocklistEntry.delete,
        listRules: p.moderationRule.findMany,
        createRule: p.moderationRule.create,
        updateRule: p.moderationRule.update,
        deleteRule: p.moderationRule.delete,
        createReview: p.moderationReview.create,
        listReviews: p.moderationReview.findMany,
        updateReview: p.moderationReview.update,
    };
}
function toReviewView(row) {
    return {
        id: row.id,
        contentId: row.contentId,
        contentType: row.contentType,
        priority: row.priority,
        status: row.status,
        rule: row.rule,
        reasons: row.reasons,
        reviewedBy: row.reviewedBy,
        escalatedAt: row.escalatedAt ? row.escalatedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}
export function parseModerateInput(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw badRequest('JSON body required');
    }
    const o = body;
    if (typeof o['contentId'] !== 'string' || o['contentId'].length === 0 || o['contentId'].length > 200) {
        throw badRequest('contentId required (string ≤ 200)');
    }
    if (typeof o['contentType'] !== 'string' || !CONTENT_TYPES.includes(o['contentType'])) {
        throw badRequest(`contentType must be one of: ${CONTENT_TYPES.join(', ')}`);
    }
    if (typeof o['text'] !== 'string' || o['text'].length === 0 || o['text'].length > MODERATION_TEXT_LIMIT) {
        throw badRequest(`text required (≤ ${MODERATION_TEXT_LIMIT} chars)`);
    }
    if (o['category'] !== undefined && typeof o['category'] !== 'string') {
        throw badRequest('category must be a string');
    }
    return {
        contentId: o['contentId'],
        contentType: o['contentType'],
        text: o['text'],
        category: typeof o['category'] === 'string' ? o['category'] : undefined,
    };
}
/**
 * Moderate text: built-ins + DB blocklist (hard gate), then policy rules.
 * BLOCK → result + P0 review (appeal surface); FLAG → result + P2 review
 * (24h review SLA); ALLOW → result only.
 */
export async function moderateText(deps, input) {
    const s = store(deps);
    const hits = [
        ...builtinPrefilter(input.text),
        ...blocklistPrefilter(input.text, await s.listBlocklist({ where: { enabled: true } })),
        ...policyPrefilter(input.text, input.category),
        ...rulePrefilter(input.text, input.category, await s.listRules()),
    ];
    const { decision, rule, reasons } = decide(hits);
    const classes = classifyText(input.text);
    await s.upsertResult({
        where: { contentId: input.contentId },
        update: {
            contentType: input.contentType,
            decision,
            rule,
            reasons,
            scores: classes,
            reviewedAt: null,
            reviewerId: null,
        },
        create: {
            contentId: input.contentId,
            contentType: input.contentType,
            decision,
            rule,
            reasons,
            scores: classes,
        },
    });
    if (decision === 'ALLOW') {
        return { decision, rule, reasons, reviewId: null, classes, llm: undefined };
    }
    const review = await s.createReview({
        data: {
            contentId: input.contentId,
            contentType: input.contentType,
            priority: priorityFor(decision),
            status: 'PENDING',
            rule,
            reasons,
        },
    });
    // LLM only on review-worthy content: cost bounded to FLAG/BLOCK.
    const llm = deps.llm ? await llmClassify(input.text, { llm: deps.llm }) : undefined;
    return { decision, rule, reasons, reviewId: review.id, classes, llm };
}
export function parseBlocklistCreate(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw badRequest('JSON body required');
    }
    const o = body;
    if (typeof o['pattern'] !== 'string' || o['pattern'].length === 0 || o['pattern'].length > 256) {
        throw badRequest('pattern required (string ≤ 256)');
    }
    if (o['type'] !== 'exact' && o['type'] !== 'regex') {
        throw badRequest('type must be exact or regex');
    }
    if (o['reason'] !== undefined && typeof o['reason'] !== 'string') {
        throw badRequest('reason must be a string');
    }
    if (o['action'] !== undefined && o['action'] !== 'BLOCK' && o['action'] !== 'FLAG') {
        throw badRequest('action must be BLOCK or FLAG');
    }
    return {
        pattern: o['pattern'],
        type: o['type'],
        reason: typeof o['reason'] === 'string' ? o['reason'] : undefined,
        action: o['action'] === 'FLAG' ? 'FLAG' : o['action'] === 'BLOCK' ? 'BLOCK' : undefined,
    };
}
export async function listBlocklistEntries(deps) {
    return store(deps).listBlocklist({ where: { enabled: true } });
}
export async function createBlocklistEntry(deps, input) {
    return store(deps).createBlocklist({
        data: {
            pattern: input.pattern,
            type: input.type,
            reason: input.reason,
            action: input.action ?? 'BLOCK',
        },
    });
}
export async function deleteBlocklistEntry(deps, id) {
    try {
        await store(deps).deleteBlocklist({ where: { id } });
    }
    catch {
        throw notFound('blocklist entry not found');
    }
}
const RULE_NAME_RE = /^[a-z0-9_]{1,64}$/;
export function parseRuleCreate(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw badRequest('JSON body required');
    }
    const o = body;
    if (typeof o['name'] !== 'string' || !RULE_NAME_RE.test(o['name'])) {
        throw badRequest('name required (lowercase letters, digits, _; ≤ 64)');
    }
    if (typeof o['pattern'] !== 'string' || o['pattern'].length === 0 || o['pattern'].length > 256) {
        throw badRequest('pattern required (string ≤ 256)');
    }
    try {
        new RegExp(o['pattern']);
    }
    catch {
        throw badRequest('pattern must be a valid regex');
    }
    if (o['action'] !== undefined && o['action'] !== 'BLOCK' && o['action'] !== 'FLAG') {
        throw badRequest('action must be BLOCK or FLAG');
    }
    if (o['reason'] !== undefined && typeof o['reason'] !== 'string') {
        throw badRequest('reason must be a string');
    }
    if (o['excludeCategories'] !== undefined && !Array.isArray(o['excludeCategories'])) {
        throw badRequest('excludeCategories must be an array of strings');
    }
    return {
        name: o['name'],
        pattern: o['pattern'],
        action: o['action'] === 'FLAG' ? 'FLAG' : 'BLOCK',
        reason: typeof o['reason'] === 'string' ? o['reason'] : undefined,
        excludeCategories: Array.isArray(o['excludeCategories'])
            ? o['excludeCategories'].filter((x) => typeof x === 'string')
            : undefined,
    };
}
export function parseRulePatch(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw badRequest('JSON body required');
    }
    const o = body;
    const patch = {};
    if ('pattern' in o) {
        if (typeof o['pattern'] !== 'string' || o['pattern'].length === 0 || o['pattern'].length > 256) {
            throw badRequest('pattern must be a string ≤ 256');
        }
        try {
            new RegExp(o['pattern']);
        }
        catch {
            throw badRequest('pattern must be a valid regex');
        }
        patch.pattern = o['pattern'];
    }
    if ('action' in o) {
        if (o['action'] !== 'BLOCK' && o['action'] !== 'FLAG')
            throw badRequest('action must be BLOCK or FLAG');
        patch.action = o['action'];
    }
    if ('reason' in o) {
        if (o['reason'] !== null && typeof o['reason'] !== 'string')
            throw badRequest('reason must be a string or null');
        patch.reason = o['reason'];
    }
    if ('excludeCategories' in o) {
        if (!Array.isArray(o['excludeCategories']))
            throw badRequest('excludeCategories must be an array of strings');
        patch.excludeCategories = o['excludeCategories'].filter((x) => typeof x === 'string');
    }
    if ('enabled' in o) {
        if (typeof o['enabled'] !== 'boolean')
            throw badRequest('enabled must be boolean');
        patch.enabled = o['enabled'];
    }
    if (Object.keys(patch).length === 0) {
        throw badRequest('at least one of pattern, action, reason, excludeCategories, enabled required');
    }
    return patch;
}
export async function listRules(deps) {
    return store(deps).listRules({ where: { enabled: true } });
}
export async function listAllRules(deps) {
    return store(deps).listRules({});
}
export async function createRule(deps, input) {
    return store(deps).createRule({
        data: {
            name: input.name,
            pattern: input.pattern,
            action: input.action,
            reason: input.reason,
            excludeCategories: input.excludeCategories ?? [],
        },
    });
}
export async function updateRule(deps, id, patch) {
    try {
        return await store(deps).updateRule({ where: { id }, data: { ...patch } });
    }
    catch {
        throw notFound('moderation rule not found');
    }
}
export async function deleteRule(deps, id) {
    try {
        await store(deps).deleteRule({ where: { id } });
    }
    catch {
        throw notFound('moderation rule not found');
    }
}
export const SLA_MS = {
    P0: 24 * 60 * 60 * 1000,
    P2: 48 * 60 * 60 * 1000,
};
export function parseSlaScan(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw badRequest('JSON body required');
    }
    const raw = body['olderThanMs'];
    if (raw === undefined)
        return {};
    const n = Math.floor(Number(raw));
    if (!Number.isInteger(n) || n < 0) {
        throw badRequest('olderThanMs must be a non-negative integer (ms)');
    }
    return { olderThanMs: n };
}
/**
 * SLA cron hook: PENDING reviews past their priority SLA (P0 = 24h, P2 = 48h)
 * get status → ESCALATED + escalatedAt. Idempotent — only PENDING rows move.
 */
export async function escalateOverdueReviews(deps, input = {}) {
    const s = store(deps);
    const now = deps.now?.() ?? new Date();
    const rows = await s.listReviews({ where: { status: 'PENDING' } });
    const cutoffFor = (p) => {
        const sla = SLA_MS[p];
        return input.olderThanMs ?? (sla !== undefined ? sla : SLA_MS['P2']);
    };
    const escalated = [];
    for (const row of rows) {
        const cutoff = now.getTime() - cutoffFor(row.priority);
        if (row.createdAt.getTime() >= cutoff)
            continue;
        const next = await s.updateReview({
            where: { id: row.id },
            data: { status: 'ESCALATED', escalatedAt: now },
        });
        escalated.push(toReviewView(next));
    }
    return escalated;
}
export async function listReviews(deps, status) {
    const rows = await store(deps).listReviews({
        where: status && status !== 'ALL' ? { status } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 100,
    });
    return rows.map(toReviewView);
}
export function parseReviewAction(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw badRequest('JSON body required');
    }
    const action = body['action'];
    if (action !== 'APPROVE' && action !== 'REJECT' && action !== 'ESCALATE') {
        throw badRequest('action must be APPROVE, REJECT or ESCALATE');
    }
    return action;
}
/**
 * Reviewer action: APPROVE overrules (result → ALLOW); REJECT keeps the
 * moderation decision; ESCALATE marks escalatedAt for ops.
 */
export async function reviewQueueItem(deps, id, action, reviewerId) {
    const s = store(deps);
    const data = { reviewedBy: reviewerId ?? null };
    const at = deps.now?.() ?? new Date();
    if (action === 'APPROVE') {
        data['status'] = 'APPROVED';
        data['reviewedAt'] = at;
    }
    else if (action === 'REJECT') {
        data['status'] = 'REJECTED';
        data['reviewedAt'] = at;
    }
    else {
        data['status'] = 'ESCALATED';
        data['escalatedAt'] = at;
    }
    let row;
    try {
        row = await s.updateReview({ where: { id }, data });
    }
    catch {
        throw notFound('review not found');
    }
    if (action === 'APPROVE') {
        await s.upsertResult({
            where: { contentId: row.contentId },
            update: { decision: 'ALLOW', reviewedAt: deps.now?.() ?? new Date() },
            create: {
                contentId: row.contentId,
                contentType: row.contentType,
                decision: 'ALLOW',
                rule: null,
                reasons: [],
            },
        });
    }
    return toReviewView(row);
}
export function parseReplySuggestions(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw badRequest('JSON body required');
    }
    const text = body['text'];
    if (typeof text !== 'string' || text.length === 0 || text.length > MODERATION_TEXT_LIMIT) {
        throw badRequest(`text required (≤ ${MODERATION_TEXT_LIMIT} chars)`);
    }
    return { text };
}
export function parseClassifyInput(body) {
    return parseReplySuggestions(body);
}
const REPLY_DRAFTS_JSON_RE = /\[[^\]]*\]/;
/**
 * AI reply suggestions (ai-integration-plan.md B.6): LLM drafts when the
 * seam is wired, deterministic canned templates otherwise. Always 3.
 */
export async function suggestReplyDrafts(text, deps = {}) {
    if (deps.llm) {
        try {
            const raw = await deps.llm(text);
            const match = raw.match(REPLY_DRAFTS_JSON_RE);
            if (match) {
                const parsed = JSON.parse(match[0]);
                if (Array.isArray(parsed)) {
                    const drafts = parsed.filter((x) => typeof x === 'string' && x.length > 0);
                    if (drafts.length === 3)
                        return drafts;
                }
            }
        }
        catch {
            // fall through to deterministic fallback
        }
    }
    const quote = text.length > 120 ? `${text.slice(0, 120)}…` : text;
    return [
        `Thanks for reaching out. We've noted: "${quote}". We're looking into it and will get back to you shortly.`,
        `Sorry for the trouble. To help resolve "${quote}", please share your order ID and we'll investigate right away.`,
        `This needs a closer look. We're escalating "${quote}" to our senior support team — expect an update within 24 hours.`,
    ];
}
/** Classifier for review queue (deterministic + LLM seam when wired). */
export async function classifyForReview(text, deps = {}) {
    const classes = classifyText(text);
    const llm = deps.llm ? await llmClassify(text, deps) : undefined;
    const ticket = await llmClassifyTicket(text, deps);
    return { classes, llm, ticket };
}
//# sourceMappingURL=service.js.map