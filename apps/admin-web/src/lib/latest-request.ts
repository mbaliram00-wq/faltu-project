/**
 * A monotonically increasing request generation.
 *
 * A caller keeps the predicate returned by begin() and checks it after every
 * await before writing state. Starting a newer request or invalidating the
 * guard makes every older predicate false.
 */
export function createLatestRequestGuard() {
  let generation = 0;

  return {
    begin(): () => boolean {
      const requestGeneration = ++generation;
      return () => requestGeneration === generation;
    },
    invalidate(): void {
      generation += 1;
    },
  };
}
