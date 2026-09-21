import { describe, expect, it } from 'vitest';
import {
  availabilityLabel,
  elapsedSinceAssigned,
  isActiveDelivery,
  isClosedDelivery,
  nextStep,
  offerUrgencyLabel,
  offerView,
  phaseOf,
  secondaryActions,
  timeBand,
  timelineIndex,
  TIME_ATTENTION_MIN,
  TIME_LATE_MIN,
  type ArrivalState,
} from './delivery';

const NOW = Date.parse('2026-09-20T12:00:00Z');
const fresh: ArrivalState = { arrivedAtPickup: false, arrivedAtCustomer: false };
const atPickup: ArrivalState = { arrivedAtPickup: true, arrivedAtCustomer: false };
const atCustomer: ArrivalState = { arrivedAtPickup: true, arrivedAtCustomer: true };

describe('isActiveDelivery / isClosedDelivery', () => {
  it('treats the rider-owned in-flight statuses as active', () => {
    for (const s of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']) expect(isActiveDelivery(s), s).toBe(true);
  });

  it('treats terminal statuses as closed', () => {
    for (const s of ['DELIVERED', 'FAILED_DELIVERY', 'RETURNED', 'CANCELLED']) expect(isClosedDelivery(s), s).toBe(true);
  });

  it('does not treat an unrelated status as either', () => {
    expect(isActiveDelivery('PACKED')).toBe(false);
    expect(isClosedDelivery('PACKED')).toBe(false);
  });
});

describe('phaseOf', () => {
  it('splits the trip by the local arrival waypoints', () => {
    expect(phaseOf('ASSIGNED', fresh)).toBe('TO_PICKUP');
    expect(phaseOf('ASSIGNED', atPickup)).toBe('AT_PICKUP');
    expect(phaseOf('PICKED_UP', atPickup)).toBe('TO_CUSTOMER');
    expect(phaseOf('IN_TRANSIT', atCustomer)).toBe('AT_CUSTOMER');
  });

  it('is DONE for a closed delivery', () => {
    expect(phaseOf('DELIVERED', atCustomer)).toBe('DONE');
    expect(phaseOf('CANCELLED', fresh)).toBe('DONE');
  });
});

describe('nextStep', () => {
  it('asks the rider to navigate before they have arrived', () => {
    const s = nextStep('ASSIGNED', fresh);
    expect(s.action).toBe('navigatePickup');
    expect(s.local).toBe(true);
    expect(s.to).toBeNull();
  });

  it('asks for pickup confirmation only once at the store', () => {
    const s = nextStep('ASSIGNED', atPickup);
    expect(s.action).toBe('confirmPickup');
    expect(s.to).toBe('PICKED_UP');
    expect(s.local).toBe(false);
  });

  it('advances to transit once picked up', () => {
    const s = nextStep('PICKED_UP', atPickup);
    expect(s.action).toBe('startTransit');
    expect(s.to).toBe('IN_TRANSIT');
  });

  it('asks for delivery confirmation only once at the customer', () => {
    const s = nextStep('IN_TRANSIT', atCustomer);
    expect(s.action).toBe('confirmDelivery');
    expect(s.to).toBe('DELIVERED');
  });

  it('offers no action for a closed delivery', () => {
    expect(nextStep('DELIVERED', atCustomer).action).toBeNull();
    expect(nextStep('CANCELLED', fresh).action).toBeNull();
  });

  it('never proposes a transition the rider role cannot make', () => {
    const allowed = new Set(['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'FAILED_DELIVERY', 'RETURNED', 'RE_ATTEMPT']);
    for (const status of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
      const s = nextStep(status, atCustomer);
      if (s.to) expect(allowed.has(s.to), `${status} → ${s.to}`).toBe(true);
    }
  });
});

describe('secondaryActions', () => {
  it('offers arrival as a subordinate action before arrival', () => {
    expect(secondaryActions('ASSIGNED', fresh)).toContain('arrivedPickup');
    expect(secondaryActions('ASSIGNED', atPickup)).not.toContain('arrivedPickup');
  });

  it('always allows reporting a problem while carrying the order', () => {
    expect(secondaryActions('PICKED_UP', atPickup)).toContain('reportFailed');
    expect(secondaryActions('IN_TRANSIT', atCustomer)).toContain('reportFailed');
  });

  it('offers nothing on a closed delivery', () => {
    expect(secondaryActions('DELIVERED', atCustomer)).toEqual([]);
  });
});

describe('timelineIndex', () => {
  it('advances only on a real status or a rider tap', () => {
    expect(timelineIndex('ASSIGNED', fresh)).toBe(1);
    expect(timelineIndex('ASSIGNED', atPickup)).toBe(2);
    expect(timelineIndex('PICKED_UP', atPickup)).toBe(3);
    expect(timelineIndex('IN_TRANSIT', atPickup)).toBe(4);
    expect(timelineIndex('IN_TRANSIT', atCustomer)).toBe(5);
    expect(timelineIndex('DELIVERED', atCustomer)).toBe(6);
  });

  it('is monotonic as the delivery progresses', () => {
    const seq = [
      timelineIndex('ASSIGNED', fresh),
      timelineIndex('ASSIGNED', atPickup),
      timelineIndex('PICKED_UP', atPickup),
      timelineIndex('IN_TRANSIT', atPickup),
      timelineIndex('IN_TRANSIT', atCustomer),
      timelineIndex('DELIVERED', atCustomer),
    ];
    for (let i = 1; i < seq.length; i += 1) expect(seq[i]!).toBeGreaterThan(seq[i - 1]!);
  });
});

describe('offerView', () => {
  const offer = { orderId: 'o1', expiresAt: new Date(NOW + 60_000).toISOString() };

  it('counts down from the server expiry', () => {
    const v = offerView(offer, NOW);
    expect(v.secondsLeft).toBe(60);
    expect(v.expired).toBe(false);
    expect(v.urgency).toBe('calm');
  });

  it('escalates as the offer closes', () => {
    expect(offerView(offer, NOW + 35_000).urgency).toBe('soon');
    expect(offerView(offer, NOW + 55_000).urgency).toBe('critical');
  });

  it('marks an expired offer and never reports negative time', () => {
    const v = offerView(offer, NOW + 120_000);
    expect(v.expired).toBe(true);
    expect(v.secondsLeft).toBe(0);
    expect(v.urgency).toBe('expired');
  });

  it('treats an unparseable expiry as expired rather than open-ended', () => {
    const v = offerView({ orderId: 'o1', expiresAt: 'nonsense' }, NOW);
    expect(v.expired).toBe(true);
  });

  it('labels every urgency', () => {
    expect(offerUrgencyLabel('calm')).toBe('Open');
    expect(offerUrgencyLabel('soon')).toBe('Closing');
    expect(offerUrgencyLabel('critical')).toBe('Expiring');
    expect(offerUrgencyLabel('expired')).toBe('Expired');
  });
});

describe('elapsedSinceAssigned', () => {
  it('measures from the server timestamp', () => {
    expect(elapsedSinceAssigned({ updatedAt: new Date(NOW - 5 * 60_000).toISOString() }, NOW)).toBe(5);
  });

  it('prefers updatedAt and falls back to createdAt', () => {
    expect(
      elapsedSinceAssigned(
        { updatedAt: new Date(NOW - 60_000).toISOString(), createdAt: new Date(NOW - 600_000).toISOString() },
        NOW,
      ),
    ).toBe(1);
    expect(elapsedSinceAssigned({ createdAt: new Date(NOW - 120_000).toISOString() }, NOW)).toBe(2);
  });

  it('is null without a usable timestamp, and clamps skew', () => {
    expect(elapsedSinceAssigned({}, NOW)).toBeNull();
    expect(elapsedSinceAssigned({ updatedAt: 'nonsense' }, NOW)).toBeNull();
    expect(elapsedSinceAssigned({ updatedAt: new Date(NOW + 60_000).toISOString() }, NOW)).toBe(0);
  });
});

describe('timeBand', () => {
  it('bands elapsed time without inventing an ETA', () => {
    expect(timeBand(null)).toBe('calm');
    expect(timeBand(TIME_ATTENTION_MIN - 1)).toBe('calm');
    expect(timeBand(TIME_ATTENTION_MIN)).toBe('attention');
    expect(timeBand(TIME_LATE_MIN)).toBe('late');
  });
});

describe('availabilityLabel', () => {
  it('describes the local device state, not a server state', () => {
    expect(availabilityLabel('online')).toBe('Accepting deliveries');
    expect(availabilityLabel('offline')).toBe('Not accepting deliveries');
  });
});
