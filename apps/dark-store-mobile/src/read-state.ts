export type SettledRead<T> =
  | { status: 'available'; data: T }
  | { status: 'unavailable'; error: unknown };

/**
 * Converts one independent read into a result value so a failure in one
 * operational surface cannot reject Promise.all for unrelated surfaces.
 * Unauthorized/session failures should still be handled by the caller.
 */
export async function settleRead<T>(read: () => Promise<T>): Promise<SettledRead<T>> {
  try {
    return { status: 'available', data: await read() };
  } catch (error) {
    return { status: 'unavailable', error };
  }
}
