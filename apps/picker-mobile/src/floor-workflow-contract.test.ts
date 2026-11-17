/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const api = readFileSync(new URL('../../../packages/api-client/src/index.ts', import.meta.url), 'utf8');
const hook = readFileSync(new URL('./hooks/usePicker.ts', import.meta.url), 'utf8');
const screen = readFileSync(new URL('./screens/PickingScreen.tsx', import.meta.url), 'utf8');
const lineRow = readFileSync(new URL('./components/LineRow.tsx', import.meta.url), 'utf8');
const orderCard = readFileSync(new URL('./components/OrderCard.tsx', import.meta.url), 'utf8');
const scanSheet = readFileSync(new URL('./components/ScanSheet.tsx', import.meta.url), 'utf8');

describe('picker floor workflow contracts', () => {
  it('uses the authoritative picklist returned by PATCH without a redundant GET', () => {
    expect(api).toContain('export interface OrderPicklistResponse');
    expect(api).toContain('getOrderPicklist: (orderId: string) => Promise<OrderPicklistResponse>');
    expect(api).toContain('setPickItemPickedQty: (orderId: string, productId: string, pickedQty: number, reason?:');
    expect(api).toContain('=> Promise<OrderPicklistResponse>');
    expect(hook).toContain('const picklist = await api.setPickItemPickedQty(orderId, productId, pickedQty, reason)');
    expect(hook).toContain('progressFromPicklist(order.items ?? [], picklist.items ?? [])');
    expect(hook).not.toContain('await reloadPicklist(orderId)');
  });

  it('isolates pick writes and errors by order, and blocks pack while a line write is active', () => {
    expect(hook).toContain('pendingOrderLocks.current.has(orderId)');
    expect(hook).toContain('pendingOrderLocks.current.set(orderId, lockId)');
    expect(hook).toContain('new Set(prev).add(orderId)');
    expect(hook).toContain('pickLineMutationKey(orderId, productId)');
    expect(hook).toContain('lineErrors: Record<string, string>');
    expect(screen).toContain('state.pendingOrders.has(id)');
    expect(screen).toContain('state.lineErrors[pickLineMutationKey(id, r.line.productId)]');
  });

  it('fences stale refresh and picklist responses across request and session changes', () => {
    expect(hook).toContain('refreshRequestId.current');
    expect(hook).toContain('sessionGeneration.current');
    expect(hook).toContain('picklistReadIds.current.get(orderId) !== requestId');
    expect(hook).toContain('pendingOrderLocks.current.has(orderId)');
  });

  it('does not assume zero picked or permit pack before the server picklist loads', () => {
    expect(lineRow).toContain('const known = progressReady && progress != null');
    expect(screen).toContain('progressStats.remainingLines === 0');
    expect(screen).toContain("lineStateOf(r.line.quantity, progress?.[r.key]) === 'PENDING'");
    expect(screen).toContain("const canPick = stage === 'PICKING' && job === 'picker'");
    expect(screen).toContain("const canStartPick = stage === 'TO_START' && job === 'picker'");
    expect(screen).toContain("canStartPick={canStartPick}");
    expect(lineRow).toContain("canStartPick && needsDecision");
    expect(screen).toContain("lineStateOf(r.line.quantity, progress?.[r.key]) !== 'PENDING'");
    expect(screen).toContain("lineStateOf(r.line.quantity, progress?.[r.key]) === 'PENDING'");
    expect(screen).toContain("missingProgressLines > 0");
    expect(screen).toContain("t('progressIncomplete')");
    expect(hook).toContain('progressFromPicklist(order.items ?? [], picklist.items ?? [])');
    expect(lineRow).toContain('{t(\'picked\')} {known ? picked : \'—\'}');
    expect(screen).toContain('if (!line || !progressReady) return false;');
    expect(screen).toContain('progressStats.remainingLines === 0');
    expect(screen).toContain('transition.action === \'pack\' && !progressReady');
    expect(orderCard).toContain('transition?.action === \'pack\' && progress === undefined');
    expect(orderCard).toContain('progress !== undefined');
    expect(orderCard).toContain('progressStats.remainingLines === 0');
  });

  it('reports barcode success only after the server confirms the picked quantity', () => {
    expect(scanSheet).toContain('onConfirm: (qty: number) => Promise<boolean>');
    expect(scanSheet).toContain('const saved = await onConfirm(scannedQty(target.quantity))');
    expect(scanSheet).toContain("if (saved) setFeedback({ kind: 'match'");
    expect(scanSheet).toContain("setFeedback({ kind: 'error', message: t('pickSaveFailed') })");
    expect(scanSheet).toContain("setFeedback({ kind: 'idle' })");
    expect(scanSheet).toContain('t(\'scanAgain\')');
  });

  it('labels queue progress as server-recorded line decisions, not guessed local counts', () => {
    expect(orderCard).toContain('progressSummary(summary.lines, keysFor(summary.lines), progress ?? {})');
    expect(orderCard).toContain("t('recorded')");
    expect(orderCard).toContain('progress !== undefined');
  });

  it('ignores stale substitution candidate results after a newer request or session reset', () => {
    expect(hook).toContain('const candidateRequestId = useRef(0)');
    expect(hook).toContain('isLatestRequest(requestId, candidateRequestId.current)');
    expect(hook).toContain('generation === sessionGeneration.current');
    expect(hook).toContain('candidateRequestId.current += 1');
    expect(hook).toContain('if (!isCurrent()) return;');
  });

  it('keeps order history scoped to the active order and invalidates reads on cleanup', () => {
    expect(screen).toContain('const eventRequestId = useRef(0)');
    expect(screen).toContain('isLatestRequest(requestId, eventRequestId.current)');
    expect(screen).toContain('eventRequestId.current += 1');
    expect(screen).toContain('eventState?.orderId === id');
    expect(screen).toContain('actions.clearCandidates();');
  });
});
