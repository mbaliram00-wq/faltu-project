/** Local single-flight tracking for monolith jobs. Cross-process correctness
 * still belongs to durable domain transactions and existing Redis leases.
 */
export function createBackgroundJobs(onError: (name: string, error: unknown) => void) {
  const active = new Map<string, Promise<void>>();
  let stopped = false;
  function run(name: string, work: () => Promise<void>): Promise<void> {
    if (stopped || active.has(name)) return Promise.resolve();
    // Register synchronously, then invoke work so a synchronous throw is also
    // tracked and a second tick cannot enter before registration.
    const pending = Promise.resolve().then(work).catch((error: unknown) => {
      onError(name, error);
    }).finally(() => { active.delete(name); });
    active.set(name, pending);
    return pending;
  }
  return {
    run,
    interval(name: string, work: () => Promise<void>, ms: number) {
      return setInterval(() => { void run(name, work); }, ms);
    },
    stop() { stopped = true; },
    async drain() {
      await Promise.all([...active.values()]);
    },
  };
}
