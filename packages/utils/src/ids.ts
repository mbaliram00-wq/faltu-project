/**
 * Compact display reference for internal ids in operator confirmation UI.
 *
 * This is presentation-only: do not use the shortened value for API requests,
 * authorization, lookup or persistence.
 */
export function shortTarget(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}
