/** In-memory restaurant store-control write ownership. A retired request may still be on the wire. */
export interface StoreWriteOwner {
  key: string;
  retired: boolean;
}

type StoreWriteRef = { current: StoreWriteOwner | null };

/** Temporary access/board retirement fences publication, not the pending request. */
export function retireStoreWrite(ref: StoreWriteRef, resetScope: boolean): StoreWriteOwner | null {
  const owner = ref.current;
  if (!owner) return null;
  owner.retired = true;
  if (!resetScope) return null;
  ref.current = null;
  return owner;
}

export function isCurrentStoreWrite(ref: StoreWriteRef, owner: StoreWriteOwner): boolean {
  return ref.current === owner && !owner.retired;
}

/** Never replay a failed write or continue a batch after retirement. */
export async function restockMenuBatch(
  ids: readonly string[],
  isCurrent: () => boolean,
  restore: (id: string) => Promise<unknown>,
): Promise<boolean> {
  for (const id of ids) {
    if (!isCurrent()) return false;
    await restore(id);
  }
  return isCurrent();
}
