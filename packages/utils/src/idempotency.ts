export interface IdempotencyKeyStore {
  keyFor(scope: string): string;
  begin(scope: string): boolean;
  finish(scope: string): void;
  complete(scope: string): void;
  clear(): void;
}

function makeDefaultKey(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  // This is an operation identifier, not an authentication secret. Keep a
  // collision-resistant fallback for runtimes without Web Crypto support.
  return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Retains a key after an ambiguous network failure so an exact retry replays
 * the original server mutation. A confirmed success clears the key, allowing
 * a later, intentionally repeated operation to receive a new key.
 */
export function createIdempotencyKeyStore(generateKey: () => string = makeDefaultKey): IdempotencyKeyStore {
  const keys = new Map<string, string>();
  const inFlight = new Set<string>();

  return {
    keyFor(scope) {
      const existing = keys.get(scope);
      if (existing) return existing;
      const next = generateKey();
      keys.set(scope, next);
      return next;
    },
    begin(scope) {
      if (inFlight.has(scope)) return false;
      inFlight.add(scope);
      return true;
    },
    finish(scope) {
      inFlight.delete(scope);
    },
    complete(scope) {
      inFlight.delete(scope);
      keys.delete(scope);
    },
    clear() {
      inFlight.clear();
      keys.clear();
    },
  };
}

/**
 * Run one idempotent mutation. A concurrent identical action is ignored;
 * failures preserve the key for a safe retry, while success consumes it.
 */
export async function runIdempotentMutation<T>(
  store: IdempotencyKeyStore,
  scope: string,
  operation: (idempotencyKey: string) => Promise<T>,
): Promise<T | undefined> {
  if (!store.begin(scope)) return undefined;
  const key = store.keyFor(scope);
  try {
    const result = await operation(key);
    store.complete(scope);
    return result;
  } finally {
    store.finish(scope);
  }
}
