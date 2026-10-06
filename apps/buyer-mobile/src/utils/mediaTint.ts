/**
 * mediaTint — deterministic pastel for a media tile that has no photo.
 *
 * Every image URL in the app today resolves to the server's generated
 * placeholder (`/images/:id`), which expo-image paints at its intrinsic
 * 400×300 — a grey letterbox inside every card frame. The tiles are therefore
 * drawn on-device instead, and this keeps the colour variety the placeholder
 * used to give (same store ⇒ same colour, every render, every session).
 */
const LIGHT = ['#f3e4dd', '#e2efe4', '#e5e7f6', '#f6edd8', '#e0eff3', '#f2e5ef'];
const DARK = ['#3a2f2b', '#26362d', '#272a3d', '#3a3324', '#233437', '#372a37'];

export function mediaTint(seed: string, isDark = false): string {
  const palette = isDark ? DARK : LIGHT;
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

/** True for the generated placeholder route — no real photo behind it.
 * ponytail: uploads would also land on /images/:id (no upload UI ships yet);
 * when one does, give it a distinct route so this gate can tell them apart. */
export function isPlaceholderImage(src?: string | null): boolean {
  return !src || src.includes('/images/');
}
