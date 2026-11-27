/**
 * A request may publish only while it is the newest request for its surface.
 * Callers advance the id when a request starts, is cleared, or its owner unmounts.
 */
export function isLatestRequest(requestId: number, latestRequestId: number): boolean {
  return requestId === latestRequestId;
}

/**
 * Shared per-surface read ownership. A caller must supply its captured session
 * predicate; retired callbacks cannot even acquire a new read identity.
 */
export async function runLatestRead<T>(
  sequence: { current: number },
  isCurrent: () => boolean,
  read: () => Promise<T>,
  publish: (value: T) => void,
  onError: (error: unknown) => void,
): Promise<void> {
  if (!isCurrent()) return;
  const requestId = ++sequence.current;
  const ownsRead = () => isCurrent() && isLatestRequest(requestId, sequence.current);
  let value: T;
  try {
    value = await read();
  } catch (error) {
    if (ownsRead()) onError(error);
    return;
  }
  if (ownsRead()) publish(value);
}

/** Keep inbox reads quiet while any mark-read write is still outstanding.
 *  Reset pending on session change; retired completions cannot alter it.
 */
export async function runInboxMutation(
  pending: { current: number },
  sequence: { current: number },
  isCurrent: () => boolean,
  mutate: () => Promise<unknown>,
  reconcile: () => Promise<void>,
): Promise<void> {
  if (!isCurrent()) return;
  pending.current += 1;
  sequence.current += 1;
  let mutationFailed = false;
  try {
    await mutate();
  } catch (error) {
    mutationFailed = true;
    if (isCurrent()) throw error;
  } finally {
    if (isCurrent()) {
      pending.current -= 1;
      if (pending.current === 0) {
        try {
          await reconcile();
        } catch (error) {
          // Do not replace the original mutation failure with a GET failure.
          if (!mutationFailed && isCurrent()) throw error;
        }
      }
    }
  }
}
