import { describe, it, expect } from 'vitest';
import { createShortPickFlow, type ShortPickFlow, type ShortPickEvent } from './short-pick.js';
import { scanConfirm, CANNOT_CONFIRM_REASON } from './scan-confirm.js';

function flow(deps: Partial<ShortPickFlow['deps']> = {}): ShortPickFlow {
  return createShortPickFlow({
    events: [],
    onEvent: () => undefined,
    ...deps,
  });
}

describe('S1.11 — short pick flow (item not found)', () => {
  it('starts a pick, an item-not-found moves it to photo capture', () => {
    const f = flow();
    f.begin('order-1', 'item-1', 'Amul Butter');
    f.itemNotFound();
    expect(f.state()).toBe('photo_capture');
  });

  it('submitting a photo queues the item for manager review', () => {
    const f = flow();
    f.begin('order-1', 'item-1', 'Amul Butter');
    f.itemNotFound();
    f.attachPhoto('data:image/jpeg;base64,xxx');
    expect(f.state()).toBe('manager_queue');
  });

  it('logs every transition for ML training', () => {
    const events: ShortPickEvent[] = [];
    const f = createShortPickFlow({ events, onEvent: () => undefined });
    f.begin('order-1', 'item-1', 'Amul Butter');
    f.itemNotFound();
    f.attachPhoto('data:image/jpeg;base64,xxx');
    f.managerDecision('skip');
    expect(events.map((e) => e.type)).toEqual([
      'begin',
      'item_not_found',
      'photo_attached',
      'manager_decision',
    ]);
    expect(events.at(-1)).toMatchObject({ decision: 'skip', orderId: 'order-1', itemId: 'item-1' });
  });

  it('supports manager approve (substitute allowed)', () => {
    const f = flow();
    f.begin('order-1', 'item-1', 'Amul Butter');
    f.itemNotFound();
    f.attachPhoto('data:image/jpeg;base64,xxx');
    f.managerDecision('approve_skip');
    expect(f.state()).toBe('done_skipped');
  });

  it('rejects actions out of order', () => {
    const f = flow();
    expect(() => f.managerDecision('skip')).toThrow(/cannot move/);
  });

  it('a rejected mid-flow begin does not clobber the active pick', () => {
    const f = flow();
    f.begin('order-1', 'item-1', 'Amul Butter');
    f.itemNotFound();
    // begin() during photo_capture must throw AND keep the original context
    expect(() => f.begin('order-9', 'item-9', 'Interloper')).toThrow(/cannot move/);
    f.attachPhoto('data:image/jpeg;base64,xxx');
    f.managerDecision('skip');
    expect(f.deps.events.at(-1)).toMatchObject({ orderId: 'order-1', itemId: 'item-1' });
  });
});

describe('S1.12 — haptic + voice confirm on barcode scan', () => {
  it('builds the readback phrase for a scanned line', () => {
    const phrase = scanConfirm({ name: 'Amul Butter', quantity: 3 }).phrase;
    expect(phrase).toBe('Confirm: 3 × Amul Butter');
  });

  it('flags scan/order mismatch as unconfirmable', () => {
    const r = scanConfirm({ name: 'Amul Butter', quantity: 3, expectedName: 'Amul Tazza' });
    expect(r.phrase).toBeNull();
    expect(r.reason).toBe(CANNOT_CONFIRM_REASON);
  });

  it('is confirmable on match with full haptic payload', () => {
    const r = scanConfirm({ name: 'Amul Butter', quantity: 3, expectedName: 'Amul Butter' });
    expect(r.ok).toBe(true);
    expect(r.phrase).toBe('Confirm: 3 × Amul Butter');
    expect(r.haptic).toBe('impact-medium');
  });
});