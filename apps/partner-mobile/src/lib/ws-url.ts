/** ws-gateway port (monolith :3000, gateway :3001). */
const GATEWAY_PORT = 3001;

/**
 * Derive the ws-gateway URL from the configured API base so the console needs
 * one env var, not two. `http://host:3000` → `ws://host:3001`.
 */
export function wsUrlFromApi(apiBase: string): string {
  const m = /^(https?):\/\/([^/:]+)(?::\d+)?/i.exec(apiBase);
  if (!m) return `ws://localhost:${GATEWAY_PORT}`;
  const scheme = m[1].toLowerCase() === 'https' ? 'wss' : 'ws';
  return `${scheme}://${m[2]}:${GATEWAY_PORT}`;
}
