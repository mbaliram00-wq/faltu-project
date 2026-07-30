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

/** Rider GPS ping (Stage 2 lite — no map-match). */
export const locationBodySchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Phase 2: EV/vehicle type for fleet telemetry. */
  vehicleType: z.string().max(32).optional(),
});
