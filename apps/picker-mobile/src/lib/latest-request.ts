/**
 * A request may publish only while it is the newest request for its surface.
 * Callers advance the id when a request starts, is cleared, or its owner unmounts.
 */
export function isLatestRequest(requestId: number, latestRequestId: number): boolean {
  return requestId === latestRequestId;
}
