/**
 * S1.11 — short pick flow: an item not found on the shelf triggers photo
 * capture → manager queue → approve skip / substitute. Every transition is
 * logged (analytics + ML training on skip/approve outcomes).
 */
export type ShortPickPhase =
  | 'idle'
  | 'picking'
  | 'photo_capture'
  | 'manager_queue'
  | 'done_skipped'
  | 'done_found';

export interface ShortPickEvent {
  type: 'begin' | 'item_not_found' | 'photo_attached' | 'manager_decision';
  orderId: string;
  itemId: string;
  itemName: string;
  at: string;
  decision?: 'skip' | 'approve_skip' | 'substitute';
}

export interface ShortPickDeps {
  events: ShortPickEvent[];
  onEvent: (e: ShortPickEvent) => void;
}

export interface ShortPickFlow {
  deps: ShortPickDeps;
  begin(orderId: string, itemId: string, itemName: string): void;
  itemNotFound(): void;
  attachPhoto(photoUri: string): void;
  managerDecision(decision: 'skip' | 'approve_skip' | 'substitute'): void;
  state(): ShortPickPhase;
}

const VALID_FROM: Record<ShortPickPhase, readonly ShortPickPhase[]> = {
  idle: ['picking'],
  picking: ['photo_capture', 'done_found'],
  photo_capture: ['manager_queue'],
  manager_queue: ['done_skipped', 'done_found'],
  done_skipped: [],
  done_found: [],
};

const DECISION_TO_PHASE: Record<string, ShortPickPhase> = {
  skip: 'done_skipped',
  approve_skip: 'done_skipped',
  substitute: 'done_found',
};

export function createShortPickFlow(deps: ShortPickDeps): ShortPickFlow {
  let phase: ShortPickPhase = 'idle';
  let ctx: { orderId: string; itemId: string; itemName: string } | null = null;

  const move = (next: ShortPickPhase, type: ShortPickEvent['type'], extra: Partial<ShortPickEvent> = {}) => {
    if (!VALID_FROM[phase]!.includes(next)) {
      throw new Error(`short-pick: cannot move ${phase} → ${next}`);
    }
    phase = next;
    const e: ShortPickEvent = {
      type,
      orderId: ctx!.orderId,
      itemId: ctx!.itemId,
      itemName: ctx!.itemName,
      at: new Date().toISOString(),
      ...extra,
    };
    deps.events.push(e);
    deps.onEvent(e);
  };

  return {
    deps,
    begin(orderId, itemId, itemName) {
      // Guard BEFORE mutating ctx — a mid-flow begin must not clobber the
      // active pick's context while throwing.
      if (!VALID_FROM[phase]!.includes('picking')) {
        throw new Error(`short-pick: cannot move ${phase} → picking`);
      }
      ctx = { orderId, itemId, itemName };
      move('picking', 'begin');
    },
    itemNotFound() {
      move('photo_capture', 'item_not_found');
    },
    attachPhoto(_photoUri) {
      move('manager_queue', 'photo_attached');
    },
    managerDecision(decision) {
      move(DECISION_TO_PHASE[decision] ?? 'done_skipped', 'manager_decision', { decision });
    },
    state: () => phase,
  };
}