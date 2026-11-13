import { Prisma } from '@faltu/db';
import { prisma } from '@faltu/db';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import type {
  PayoutSettlement,
  PayoutSettlementStatement,
  StalePayoutSettlement,
  Payout,
  PayoutClawback,
  FinancialDiscrepancies,

  PayoutStatus,

  PayoutSettlementCreateInput,
  PayoutCreateInput,
  PayoutClawbackCreateInput,
} from './types.js';

function isoWeek(date = new Date()): string {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 4 - (d.getDay() || 7));
  const yearStart = new Date(d.getFullYear(), 0, 1);
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** ISO-8601 week → [Monday 00:00, next Monday 00:00). Week 1 contains Jan 4. */
function weekToDateRange(week: string): { start: Date; end: Date } {
  const [yearStr, weekStr] = week.split('-W');
  const year = Number(yearStr);
  const weekNum = Number(weekStr ?? '1');
  const jan4 = new Date(year, 0, 4);
  const mondayOfWeek1 = new Date(jan4);
  mondayOfWeek1.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7));
  const start = new Date(mondayOfWeek1);
  start.setDate(mondayOfWeek1.getDate() + (weekNum - 1) * 7);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return { start, end };
}

/** C1.2: Weekly batch - fail closed when a delivered rider order lacks an approved rate. */
export async function calculateWeeklySettlements(
  week?: string,
): Promise<PayoutSettlement[]> {
  const targetWeek = week ?? isoWeek(new Date(Date.now() - 7 * 86400000)); // previous week
  const { start: weekStart, end: weekEnd } = weekToDateRange(targetWeek);
  const settlements: PayoutSettlement[] = [];

  const byPayee = new Map<string, { payeeType: 'partner'; grossPaisa: number; orderIds: string[] }>();

  // Do not manufacture rider earnings from an unapproved placeholder rate.
  // Block the whole weekly batch before any settlement writes so partners are
  // not partially settled while rider compensation is still undefined.
  const riderAssignments = await prisma.dispatchAssignment.findMany({
    where: {
      order: {
        status: 'DELIVERED',
        deliveredAt: { gte: weekStart, lt: weekEnd },
      },
      riderId: { not: null },
    },
    select: { riderId: true, order: { select: { id: true } } },
  });
  if (riderAssignments.length > 0) {
    throw conflict(
      'Rider settlements are disabled until an approved rate card is configured',
      {
        code: 'RIDER_RATE_CARD_NOT_CONFIGURED',
        week: targetWeek,
        affectedDeliveryCount: riderAssignments.length,
      },
    );
  }

  // Partner leg: menu stores only (cuisine set). Dark stores (cuisine null) are
  // platform-owned inventory — no GMV line. Food gross excludes delivery fee.
  const partnerOrders = await prisma.order.findMany({
    where: {
      status: 'DELIVERED',
      deliveredAt: { gte: weekStart, lt: weekEnd },
      store: { partnerId: { not: null } },
    },
    select: {
      id: true,
      totalPaisa: true,
      deliveryFeePaisa: true,
      store: { select: { partnerId: true, cuisine: true } },
    },
  });
  for (const o of partnerOrders) {
    const partnerId = o.store.partnerId;
    if (!partnerId) continue;
    if (o.store.cuisine == null) continue; // dark store — platform owns the stock
    const food = Math.max(0, o.totalPaisa - (o.deliveryFeePaisa ?? 0));
    const key = `partner:${partnerId}`;
    const acc = byPayee.get(key) ?? { payeeType: 'partner' as const, grossPaisa: 0, orderIds: [] };
    acc.grossPaisa += food;
    acc.orderIds.push(o.id);
    byPayee.set(key, acc);
  }
  if (byPayee.size === 0) return settlements;

  // One bulk read of existing settlements for the week (was findUnique per payee).
  const payees = [...byPayee.entries()];
  const existingByPayee = new Map(
    (
      await prisma.payoutSettlement.findMany({
        where: {
          week: targetWeek,
          OR: payees.map(([key, { payeeType }]) => ({
            payeeId: key.slice(key.indexOf(':') + 1),
            payeeType,
          })),
        },
      })
    ).map((s) => [`${s.payeeId}:${s.payeeType}`, s]),
  );

  for (const [key, { payeeType, grossPaisa, orderIds }] of byPayee) {
    const payeeId = key.slice(key.indexOf(':') + 1);
    const deductionsPaisa = Math.floor((grossPaisa * 15) / 100); // 15% platform fee on partner food gross only
    const netPaisa = grossPaisa - deductionsPaisa;

    const existing = existingByPayee.get(`${payeeId}:${payeeType}`);
    if (existing) {
      if (existing.status === 'READY' || existing.status === 'PAYOUT_CREATED') continue;
    }

    const input: PayoutSettlementCreateInput = {
      payeeId,
      payeeType,
      week: targetWeek,
      grossPaisa,
      deductionsPaisa,
      netPaisa,
      orderIds,
    };

    let settlement: unknown;
    try {
      settlement = existing
        ? await prisma.payoutSettlement.update({
            where: { id: existing.id },
            data: {
              grossPaisa,
              deductionsPaisa,
              netPaisa,
              status: 'READY',
              readiedAt: new Date(),
              orderIds,
            },
          })
        : await prisma.payoutSettlement.create({
            data: {
              ...input,
              status: 'READY',
              readiedAt: new Date(),
            },
          });
    } catch (err: unknown) {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      const winner = await prisma.payoutSettlement.findUnique({
        where: { payeeId_payeeType_week: { payeeId, payeeType, week: targetWeek } },
      });
      if (!winner) throw err;
      settlement = await prisma.payoutSettlement.update({
        where: { id: (winner as { id: string }).id },
        data: { grossPaisa, deductionsPaisa, netPaisa, status: 'READY', readiedAt: new Date(), orderIds },
      });
    }

    settlements.push(settlement as PayoutSettlement);
  }

  return settlements;
}

/** C1.3: Get settlements for a payee. */
export async function getSettlementsForPayee(
  payeeId: string,
  payeeType: 'rider' | 'partner',
  limit = 50,
): Promise<PayoutSettlementStatement[]> {
  const rows = await prisma.payoutSettlement.findMany({
    where: { payeeId, payeeType },
    orderBy: { week: 'desc' },
    take: limit,
  });
  if (rows.length === 0) return [];

  // PayoutSettlement intentionally has no Prisma relation to Payout. Join the
  // one-to-one settlement link explicitly and constrain both recipient fields
  // so a malformed cross-payee payout can never appear in another payee's UI.
  const payouts = await prisma.payout.findMany({
    where: {
      settlementId: { in: rows.map((row) => row.id) },
      payeeId,
      payeeType,
    },
    select: {
      id: true,
      settlementId: true,
      amountPaisa: true,
      method: true,
      status: true,
      gatewayPayoutId: true,
      createdAt: true,
      processedAt: true,
    },
  });
  const payoutBySettlementId = new Map<string, (typeof payouts)[number]>();
  for (const payout of payouts) {
    if (payout.settlementId) payoutBySettlementId.set(payout.settlementId, payout);
  }

  return rows.map((row) => {
    const payout = payoutBySettlementId.get(row.id);
    return {
      ...(row as PayoutSettlement),
      orderCount: Array.isArray(row.orderIds) ? row.orderIds.length : null,
      payout: payout
        ? {
            id: payout.id,
            amountPaisa: payout.amountPaisa,
            method: payout.method,
            status: payout.status as PayoutStatus,
            gatewayPayoutId: payout.gatewayPayoutId,
            createdAt: payout.createdAt,
            processedAt: payout.processedAt,
          }
        : null,
    };
  });
}

/**
 * Settlements left READY for more than `days` with no live payout — money
 * owed but never disbursed. Ops attention list (derived, no runner).
 * Keyed on `readiedAt` (time spent in READY — a FAILED→READY re-open restarts
 * the clock), falling back to `createdAt` for pre-readiedAt rows.
 */
export async function getStaleSettlements(
  days = 7,
  limit = 50,
): Promise<StalePayoutSettlement[]> {
  const cut = new Date(Date.now() - days * 86400000);
  const rows = await prisma.payoutSettlement.findMany({
    where: {
      status: 'READY',
      OR: [
        { readiedAt: { lt: cut } },
        { readiedAt: null, createdAt: { lt: cut } },
      ],
    },
    select: {
      id: true,
      payeeType: true,
      week: true,
      grossPaisa: true,
      deductionsPaisa: true,
      netPaisa: true,
      status: true,
      readiedAt: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  if (rows.length === 0) return [];

  // PayoutSettlement has no relation to Payout in the schema — exclude
  // settlements with a live payout (PENDING/PROCESSING/SUCCESS/REVERSED) in
  // one follow-up query. A FAILED payout is still money owed → stays stale.
  const paid = await prisma.payout.findMany({
    where: { settlementId: { in: rows.map((row) => row.id) }, status: { not: 'FAILED' } },
    select: { settlementId: true },
  });
  const paidIds = new Set(paid.map((p) => p.settlementId).filter(Boolean) as string[]);
  return rows
    .filter((row) => !paidIds.has(row.id) && (row.payeeType === 'rider' || row.payeeType === 'partner'))
    .map((row) => ({
      id: row.id,
      payeeType: row.payeeType === 'rider' ? 'rider' as const : 'partner' as const,
      week: row.week,
      grossPaisa: row.grossPaisa,
      deductionsPaisa: row.deductionsPaisa,
      netPaisa: row.netPaisa,
      status: 'READY' as const,
      readiedAt: row.readiedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
}

/** C1.6: Create payout ledger entry (idempotent); unverified PSP destinations fail closed. */
export async function createPayout(
  input: PayoutCreateInput,
): Promise<Payout> {
  const existing = await prisma.payout.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) return existing as Payout;

  let payeeId = input.payeeId;
  let payeeType = input.payeeType;
  if (input.settlementId) {
    const settlement = await prisma.payoutSettlement.findUnique({
      where: { id: input.settlementId },
    });
    if (!settlement) throw notFound('Settlement');
    // A settlement is the source of truth for its recipient. Never allow a
    // caller to attach the settlement to a different payee, even with admin
    // privileges; that would make the ledger and destination disagree.
    if (
      (input.payeeId !== undefined && input.payeeId !== settlement.payeeId) ||
      (input.payeeType !== undefined && input.payeeType !== settlement.payeeType)
    ) {
      throw conflict('Payout payee must match the linked settlement', {
        code: 'PAYOUT_PAYEE_MISMATCH',
        settlementPayeeId: settlement.payeeId,
        settlementPayeeType: settlement.payeeType,
      });
    }
    payeeId = settlement.payeeId;
    payeeType = settlement.payeeType as 'rider' | 'partner';
    if (input.amountPaisa !== settlement.netPaisa) {
      throw conflict('Payout amount must equal the settlement net', {
        code: 'PAYOUT_AMOUNT_MISMATCH',
        settlementNetPaisa: settlement.netPaisa,
      });
    }
    if (settlement.status !== 'READY') {
      throw conflict(`Settlement ${input.settlementId} is not READY for payout`, {
        code: 'SETTLEMENT_NOT_READY',
        status: settlement.status,
      });
    }
  }

  if (!payeeId || !payeeType) {
    throw badRequest('payeeId/payeeType required when no settlementId');
  }

  if (Object.prototype.hasOwnProperty.call(input.accountSnapshot, 'razorpayFundAccountId')) {
    throw conflict(
      'Payout destination must be resolved from a verified server-side beneficiary',
      { code: 'PAYOUT_DESTINATION_UNVERIFIED' },
    );
  }

  // The conditional READY→PAYOUT_CREATED claim and payout ledger insert are
  // one transaction. Concurrent fresh-key requests cannot both claim the
  // same settlement, and a failed insert rolls the claim back to READY.
  let payout: Payout;
  try {
    payout = await prisma.$transaction(async (tx) => {
      if (input.settlementId) {
        const claim = await tx.payoutSettlement.updateMany({
          where: {
            id: input.settlementId,
            status: 'READY',
            payeeId,
            payeeType,
            netPaisa: input.amountPaisa,
          },
          data: { status: 'PAYOUT_CREATED' },
        });
        if (claim.count !== 1) {
          // The same idempotency key may have won a concurrent request after
          // the initial read. Reuse it rather than surfacing a false conflict.
          const winner = await tx.payout.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
          });
          if (winner) return winner as Payout;
          throw conflict(`Settlement ${input.settlementId} is not READY for payout`, {
            code: 'SETTLEMENT_NOT_READY',
          });
        }
      }

      return tx.payout.create({
        data: {
          payeeId,
          payeeType,
          settlementId: input.settlementId,
          amountPaisa: input.amountPaisa,
          method: input.method,
          accountSnapshot: input.accountSnapshot,
          status: 'PENDING',
          idempotencyKey: input.idempotencyKey,
        },
      }) as Promise<Payout>;
    });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code !== 'P2002') throw err;

    // Idempotency-key uniqueness: return the committed winner.
    const idempotencyWinner = await prisma.payout.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (idempotencyWinner) return idempotencyWinner as Payout;

    // Settlement uniqueness: translate an existing ledger row into a
    // deterministic conflict instead of leaking a raw Prisma P2002 as HTTP 500.
    if (input.settlementId) {
      const settlementWinner = await prisma.payout.findUnique({
        where: { settlementId: input.settlementId },
      });
      if (settlementWinner) {
        throw conflict('A payout ledger entry already exists for this settlement', {
          code: 'PAYOUT_ALREADY_CREATED',
          payoutId: settlementWinner.id,
        });
      }
    }
    throw err;
  }

  // Payout creation is ledger-only. Live PSP transfers are intentionally
  // unavailable until a server-managed beneficiary registry and verification
  // lifecycle are implemented and reviewed.
  return {
    ...payout,
    status: 'PENDING',
    gatewayPayoutId: null,
    failureReason: null,
    processedAt: null,
  };
}

/** C1.4: Get earnings (read-only accrual) for a payee. */
export async function getEarnings(
  payeeId: string,
  payeeType: 'rider' | 'partner',
): Promise<{
  currentWeek: { grossPaisa: number; netPaisa: number; orderCount: number };
  lastSettledWeek: { week: string; netPaisa: number } | null;
  pendingPayouts: number;
}> {
  const currentWeek = isoWeek();
  const settlements = await prisma.payoutSettlement.findMany({
    where: { payeeId, payeeType },
    orderBy: { week: 'desc' },
  });

  const current = settlements.find((s) => s.week === currentWeek);
  const lastSettled = settlements.find((s) => s.status === 'PAYOUT_CREATED');

  const payouts = await prisma.payout.findMany({
    where: { payeeId, payeeType, status: { in: ['PENDING', 'PROCESSING'] } },
  });

  return {
    currentWeek: current
      ? { grossPaisa: current.grossPaisa, netPaisa: current.netPaisa, orderCount: (current.orderIds as string[] | null)?.length ?? 0 }
      : { grossPaisa: 0, netPaisa: 0, orderCount: 0 },
    lastSettledWeek: lastSettled ? { week: lastSettled.week, netPaisa: lastSettled.netPaisa } : null,
    pendingPayouts: payouts.reduce((sum: number, p: { amountPaisa: number }) => sum + p.amountPaisa, 0),
  };
}

/** C1.5: Create clawback for fraud. */
export async function createClawback(
  input: PayoutClawbackCreateInput,
): Promise<PayoutClawback> {
  const payout = await prisma.payout.findUnique({ where: { id: input.payoutId } });
  if (!payout) throw notFound('Payout');
  if (payout.status !== 'SUCCESS') {
    throw conflict('Clawbacks can only originate from a successfully paid payout', {
      code: 'CLAWBACK_ORIGIN_NOT_PAID',
      status: payout.status,
    });
  }
  if (input.amountPaisa > payout.amountPaisa) {
    throw conflict('Clawback cannot exceed the original paid amount', {
      code: 'CLAWBACK_EXCEEDS_ORIGINAL',
      originalAmountPaisa: payout.amountPaisa,
    });
  }

  // CONTEXT.md §Payout (exception — Payout Reversal): legal escalation for
  // amounts > ₹10,000 — clawback needs a demand-notice reference first.
  const DEMAND_NOTICE_THRESHOLD_PAISA = 1_000_000;
  if (input.amountPaisa > DEMAND_NOTICE_THRESHOLD_PAISA && !input.demandNoticeRef) {
    throw conflict('Clawback above Rs 10,000 requires a demand notice reference', {
      code: 'CLAWBACK_DEMAND_REQUIRED',
      thresholdPaisa: DEMAND_NOTICE_THRESHOLD_PAISA,
    });
  }

  const clawback = await prisma.payoutClawback.create({
    data: {
      payoutId: input.payoutId,
      amountPaisa: input.amountPaisa,
      reason: input.reason,
      status: 'PENDING',
      ...(input.demandNoticeRef ? { demandNoticeRef: input.demandNoticeRef } : {}),
    },
  });

  return clawback as PayoutClawback;
}

/** C1.5: Apply clawback to a future, not-yet-submitted payout. */
export async function applyClawback(
  clawbackId: string,
  nextPayoutId: string,
): Promise<PayoutClawback> {
  // The transaction plus conditional updateMany claims make this safe against
  // concurrent retries: only one request can move a PENDING clawback to APPLIED.
  const updated = await prisma.$transaction(async (tx) => {
    const clawback = await tx.payoutClawback.findUnique({ where: { id: clawbackId } });
    if (!clawback) throw notFound('Clawback');
    if (clawback.status !== 'PENDING') {
      throw conflict('Clawback already processed', { code: 'CLAWBACK_NOT_PENDING' });
    }

    const nextPayout = await tx.payout.findUnique({ where: { id: nextPayoutId } });
    if (!nextPayout) throw notFound('Next payout');
    const originPayout = await tx.payout.findUnique({ where: { id: clawback.payoutId } });
    if (!originPayout) throw notFound('Origin payout');

    // Re-check the origin at apply time; it may have been reversed after the
    // clawback was created.
    if (originPayout.status !== 'SUCCESS') {
      throw conflict('Clawback origin is no longer a successfully paid payout', {
        code: 'CLAWBACK_ORIGIN_NOT_PAID',
        status: originPayout.status,
      });
    }
    // Never rewrite an already submitted, processed, failed or reversed payout.
    // A clawback only adjusts a future payout before it is sent to the PSP.
    if (nextPayout.status !== 'PENDING') {
      throw conflict('Clawback target must be a pending payout that has not been submitted', {
        code: 'CLAWBACK_TARGET_NOT_PENDING',
        status: nextPayout.status,
      });
    }
    if (
      nextPayout.payeeId !== originPayout.payeeId ||
      nextPayout.payeeType !== originPayout.payeeType
    ) {
      throw conflict('Clawback payout and next payout must be to the same recipient', {
        code: 'CLAWBACK_RECIPIENT_MISMATCH',
      });
    }
    if (nextPayout.amountPaisa < clawback.amountPaisa) {
      throw conflict('Clawback exceeds next payout amount', { code: 'CLAWBACK_EXCEEDS_PAYOUT' });
    }

    // Compare-and-set both records inside one DB transaction. If either record
    // changed after it was read, throw so the transaction rolls back both writes.
    const claimed = await tx.payoutClawback.updateMany({
      where: { id: clawbackId, status: 'PENDING' },
      data: { status: 'APPLIED', appliedToPayoutId: nextPayoutId },
    });
    if (claimed.count !== 1) {
      throw conflict('Clawback already processed', { code: 'CLAWBACK_NOT_PENDING' });
    }

    const adjusted = await tx.payout.updateMany({
      where: {
        id: nextPayoutId,
        status: 'PENDING',
        payeeId: originPayout.payeeId,
        payeeType: originPayout.payeeType,
        amountPaisa: { gte: clawback.amountPaisa },
      },
      data: { amountPaisa: { decrement: clawback.amountPaisa } },
    });
    if (adjusted.count !== 1) {
      throw conflict('Clawback target changed before it could be adjusted', {
        code: 'CLAWBACK_TARGET_CHANGED',
      });
    }

    return { ...clawback, status: 'APPLIED', appliedToPayoutId: nextPayoutId };
  });

  return updated as PayoutClawback;
}

/** C2.1: Ingest PSP settlement report. */
export async function ingestFinancialSettlement(
  reportDate: string,
  provider: string,
  pspBatchId: string,
  pspGrossPaisa: number,
  pspFeesPaisa: number,
  pspNetPaisa: number,
  rawReport: Prisma.InputJsonValue,
): Promise<{
  status: string;
  variancePaisa: number;
  discrepancies?: FinancialDiscrepancies;
}> {
  const parts = reportDate.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1] ?? '1');
  const day = Number(parts[2] ?? '1');
  // reportDate is a UTC calendar day; Payment.createdAt is stored as
  // timestamptz (UTC), so boundaries must be UTC — local-midnight bounds
  // drift with the server timezone and miss payments near midnight.
  const start = new Date(Date.UTC(year, month - 1, day));
  const end = new Date(Date.UTC(year, month - 1, day + 1));

  const internal = await prisma.payment.aggregate({
    where: {
      status: 'CONFIRMED',
      provider,
      createdAt: { gte: start, lt: end },
    },
    _sum: { amountPaisa: true },
  });

  const internalGrossPaisa = internal._sum.amountPaisa ?? 0;
  const variancePaisa = pspGrossPaisa - internalGrossPaisa;

  // PAYMENT_ARCHITECTURE.md §Reconciliation: mismatch ≤ ₹10 (1000 paisa) →
  // rounding tolerance, treat as matched (auto-adjust semantics); > ₹10 →
  // flag MISMATCH_OVER/UNDER for manual review + escalation.
  const TOLERANCE_PAISA = 1000;
  let status = 'MATCHED';
  if (variancePaisa > TOLERANCE_PAISA) status = 'MISMATCH_OVER';
  else if (variancePaisa < -TOLERANCE_PAISA) status = 'MISMATCH_UNDER';

  // Per-transaction reconciliation: when beyond tolerance and the report carries
  // line items, list which internal payments have no PSP match and vice versa.
  // Tolerant to non-array rawReport (e2e/dev uses { source } markers) → skip.
  // Always written back (null when absent) so a re-ingest that now matches
  // clears any stale detail from a previous mismatch.
  let discrepancies: FinancialDiscrepancies | null = null;
  if (status !== 'MATCHED' && Array.isArray(rawReport)) {
    const pspLines = (rawReport as unknown[])
      .map((line) => {
        const l = line as { id?: string | null; paymentId?: string | null; amountPaisa?: number; amount?: number };
        return {
          id: String(l.paymentId ?? l.id ?? ''),
          amount: l.amountPaisa ?? l.amount,
        };
      })
      .filter((l) => l.id !== '');

    const internal = await prisma.payment.findMany({
      where: {
        status: 'CONFIRMED',
        provider,
        createdAt: { gte: start, lt: end },
      },
      select: { gatewayTxId: true },
    });
    const internalIds = new Set(internal.map((p) => p.gatewayTxId).filter(Boolean) as string[]);
    const pspIds = new Set(pspLines.map((l) => l.id));

    discrepancies = {
      internalCount: internal.length,
      pspCount: pspLines.length,
      unmatchedInternal: internal
        .map((p) => p.gatewayTxId)
        .filter((id): id is string => typeof id === 'string' && id !== '' && !pspIds.has(id)),
      unmatchedPsp: pspLines
        .map((l) => l.id)
        .filter((id) => id !== '' && !internalIds.has(id)),
    };
  }

  await prisma.financialSettlement.upsert({
    where: { provider_pspBatchId: { provider, pspBatchId } },
    create: {
      reportDate,
      provider,
      pspBatchId,
      pspGrossPaisa,
      pspFeesPaisa,
      pspNetPaisa,
      internalGrossPaisa,
      variancePaisa,
      status,
      rawReport,
      discrepancies: discrepancies ?? Prisma.DbNull,
    },
    update: {
      pspGrossPaisa,
      pspFeesPaisa,
      pspNetPaisa,
      internalGrossPaisa,
      variancePaisa,
      status,
      rawReport,
      discrepancies: discrepancies ?? Prisma.DbNull,
    },
  });

  return { status, variancePaisa, discrepancies: discrepancies ?? undefined };
}

/** C2.2: Get reconciliation mismatches. */
export async function getMismatches(
  limit = 50,
): Promise<{
  id: string;
  reportDate: string;
  provider: string;
  pspBatchId: string;
  variancePaisa: number;
  status: string;
}[]> {
  const rows = await prisma.financialSettlement.findMany({
    where: { status: { in: ['MISMATCH_OVER', 'MISMATCH_UNDER', 'PENDING_REVIEW'] } },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  return rows.map((r) => ({
    id: r.id,
    reportDate: r.reportDate,
    provider: r.provider,
    pspBatchId: r.pspBatchId,
    variancePaisa: r.variancePaisa,
    status: r.status,
  }));
}