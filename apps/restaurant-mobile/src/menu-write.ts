/** In-memory restaurant menu write ownership. A retired request may still be on the wire. */
export interface MenuWriteOwner {
  key: string;
  retired: boolean;
}

type MenuWriteRef = { current: MenuWriteOwner | null };

/** Temporary access/board retirement fences publication, not the pending request. */
export function retireMenuWrite(ref: MenuWriteRef, resetScope: boolean): MenuWriteOwner | null {
  const owner = ref.current;
  if (!owner) return null;
  owner.retired = true;
  if (!resetScope) return null;
  ref.current = null;
  return owner;
}

export function isCurrentMenuWrite(ref: MenuWriteRef, owner: MenuWriteOwner): boolean {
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
