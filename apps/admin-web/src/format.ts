/** Shared HTML/text formatting helpers — used across admin-web sections. */

export function short(id: string) {
  return id.slice(0, 8);
}

export function escapeHtml(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
