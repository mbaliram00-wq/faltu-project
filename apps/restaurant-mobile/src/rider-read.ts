/** A rider detail response belongs to the currently expanded order snapshot. */
export function riderOrderKey(rows: readonly { id: string; storeId?: string | null; status: string }[], orderId: string | null): string | null {
  if (!orderId) return null;
  const row = rows.find((order) => order.id === orderId);
  return row ? JSON.stringify([row.id, row.storeId ?? null, row.status]) : null;
}

export type RiderReadState = 'loading' | 'error' | { status: string; riderId: string | null };

/** Missing and denied assignment reads share a 404; neither proves no rider. */
export async function readScopedRider(
  orderId: string,
  current: () => boolean,
  read: () => Promise<{ orderId: string; status: string; riderId: string | null }>,
  publish: (state: RiderReadState) => void,
): Promise<void> {
  if (!current()) return;
  publish('loading');
  try {
    const result = await read();
    if (!current()) return;
    if (result.orderId !== orderId || typeof result.status !== 'string' || !result.status.trim() ||
        (result.riderId !== null && (typeof result.riderId !== 'string' || !result.riderId.trim()))) {
      publish('error');
      return;
    }
    publish({ status: result.status, riderId: result.riderId });
  } catch {
    if (current()) publish('error');
  }
}
