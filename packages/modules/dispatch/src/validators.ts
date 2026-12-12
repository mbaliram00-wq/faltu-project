import { z } from 'zod';

export const assignBodySchema = z.object({
  orderId: z.string().uuid(),
  /** Optional; seed/demo rider if omitted. */
  riderId: z.string().uuid().optional(),
});

/** Empty body allowed; optional riderId override for batch auto-assign. */
export const autoAssignBodySchema = z
  .object({
    riderId: z.string().uuid().optional(),
  })
  .default({});

/** Open offers for one PACKED order; optional riderId forces a single offer. */
export const createOffersBodySchema = z.object({
  orderId: z.string().uuid(),
  riderId: z.string().uuid().optional(),
});

/** Offer acceptance has no body. */
export const acceptOfferBodySchema = z.object({}).default({});

/** Rider availability toggle (online/offline). */
export const availabilityBodySchema = z.object({
  online: z.boolean(),
  /**
   * Legacy renewal flag kept for already-installed clients; prefer `intent`.
   * It never creates or revives presence.
   */
  heartbeat: z.boolean().optional(),
  /**
   * `explicit` is a rider toggle; `heartbeat` is a TTL renewal. Online requests
   * without either are legacy and may only renew an already-online record.
   */
  intent: z.enum(['explicit', 'heartbeat']).optional(),
});

/** Rider GPS ping (Stage 2 lite — no map-match). */
export const locationBodySchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Client capture time (ISO). Optional — guard rejects stale/future samples. */
  at: z.string().datetime({ offset: true }).optional(),
  /** Phase 2: EV/vehicle type for fleet telemetry. */
  vehicleType: z.string().max(32).optional(),
  /** Client-reported GPS speed, km/h (LOCATION_INGESTION.md). >250 rejected as anomaly. */
  speed: z.number().min(0).optional(),
  /** Degrees clockwise from north. */
  heading: z.number().min(0).max(360).optional(),
  /** GPS accuracy radius, meters. */
  accuracy: z.number().min(0).optional(),
  /** Device battery percent. */
  batteryLevel: z.number().int().min(0).max(100).optional(),
});

/** Batch location ingest (LOCATION_INGESTION.md B1.1) — up to 20 pings per call. */
export const locationBatchBodySchema = z.object({
  locations: z
    .array(locationBodySchema)
    .min(1)
    .max(20),
});
