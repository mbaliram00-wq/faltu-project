import { prisma } from '@faltu/db';
import { badRequest, conflict, forbidden, notFound } from '@faltu/utils/error';
import { SUPPORT_CASE_STATUSES } from './types.js';
const OPEN = 'OPEN';
const TERMINAL = 'CLOSED';
export async function createCase(input, deps) {
    if (!input.buyerId && !input.riderId) {
        throw badRequest('buyerId or riderId is required');
    }
    let intent = 'other';
    try {
        const c = await deps.classify(`${input.subject} ${input.message}`);
        intent = c.intent;
    }
    catch {
        intent = 'other';
    }
    return prisma.$transaction(async (tx) => {
        const created = await tx.supportCase.create({
            data: {
                buyerId: input.buyerId ?? null,
                riderId: input.riderId ?? null,
                orderId: input.orderId ?? null,
                subject: input.subject,
                intent,
            },
        });
        await tx.supportCaseMessage.create({
            data: {
                caseId: created.id,
                authorId: input.buyerId ?? input.riderId ?? '',
                authorRole: input.riderId ? 'rider' : 'buyer',
                body: input.message,
            },
        });
        return created;
    });
}
export async function listCases(opts) {
    const rows = await prisma.supportCase.findMany({
        where: {
            ...(opts.buyerId ? { buyerId: opts.buyerId } : {}),
            ...(opts.riderId ? { riderId: opts.riderId } : {}),
            ...(opts.status ? { status: opts.status } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: opts.limit ?? 50,
    });
    return rows;
}
export async function getCase(id) {
    const row = await prisma.supportCase.findUnique({
        where: { id },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    return row;
}
export async function replyToCase(id, opts) {
    const existing = await prisma.supportCase.findUnique({ where: { id } });
    if (!existing)
        throw notFound('Support case not found');
    if (existing.status === TERMINAL)
        throw conflict('Support case is closed');
    if (opts.authorRole === 'buyer' && existing.buyerId !== opts.authorId) {
        throw forbidden('Only the case owner may reply as buyer');
    }
    if (opts.authorRole === 'rider' && existing.riderId !== opts.authorId) {
        throw forbidden('Only the case owner may reply as rider');
    }
    if ((opts.authorRole === 'buyer' || opts.authorRole === 'rider') &&
        existing.status !== OPEN) {
        throw conflict('Support case is not open for replies');
    }
    const msg = await prisma.supportCaseMessage.create({
        data: {
            caseId: id,
            authorId: opts.authorId,
            authorRole: opts.authorRole,
            body: opts.body,
        },
    });
    if (opts.authorRole !== 'buyer' && opts.authorRole !== 'rider') {
        await prisma.supportCase.update({
            where: { id },
            data: { agentId: opts.authorId },
        });
    }
    return msg;
}
export async function updateCase(id, opts) {
    const existing = await prisma.supportCase.findUnique({ where: { id } });
    if (!existing)
        throw notFound('Support case not found');
    if (existing.status === TERMINAL)
        throw conflict('Support case is closed');
    if (opts.status && !SUPPORT_CASE_STATUSES.includes(opts.status)) {
        throw badRequest('Invalid status');
    }
    const updated = await prisma.supportCase.update({
        where: { id },
        data: {
            ...(opts.status ? { status: opts.status } : {}),
            ...(opts.intent ? { intent: opts.intent } : {}),
            agentId: opts.agentId,
            ...(opts.status
                ? {
                    resolvedAt: opts.status === 'RESOLVED' || opts.status === 'CLOSED' ? new Date() : null,
                }
                : {}),
        },
    });
    return updated;
}
//# sourceMappingURL=service.js.map