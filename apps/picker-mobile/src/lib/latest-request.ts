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
