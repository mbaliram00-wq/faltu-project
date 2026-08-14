/**
 * S2.19 — Team scheduling drag-drop: move a shift block to a position,
 * validating same-rider overlap after the move.
 */

export interface ShiftBlock {
  id: string;
  riderId: string;
  startLocal: string;
  endLocal: string;
}

export interface ShiftMoveResult {
  blocks: ShiftBlock[];
  moved: boolean;
}

function overlaps(a: ShiftBlock, b: ShiftBlock): boolean {
  return (
    a.riderId === b.riderId &&
    new Date(a.startLocal).getTime() < new Date(b.endLocal).getTime() &&
    new Date(b.startLocal).getTime() < new Date(a.endLocal).getTime()
  );
}

export function shiftBlockMove(
  blocks: ShiftBlock[],
  blockId: string,
  targetIndex: number,
): ShiftMoveResult {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) throw new Error(`unknown shift block: ${blockId}`);
  if (targetIndex < 0 || targetIndex >= blocks.length) throw new Error(`drop index out of range: ${targetIndex}`);
  if (idx === targetIndex) return { blocks, moved: false };
  const next = [...blocks];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIndex, 0, moved!);
  for (let i = 0; i < next.length; i++) {
    for (let j = i + 1; j < next.length; j++) {
      if (overlaps(next[i]!, next[j]!)) throw new Error(`shift overlap for rider ${next[i]!.riderId}`);
    }
  }
  return { blocks: next, moved: true };
}
