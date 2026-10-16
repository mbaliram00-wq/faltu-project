/**
 * Printable kitchen ticket (P3) — plain HTML handed to the browser/OS print
 * dialog. No printer SDK in v1: device discovery, paper size and drivers stay
 * with the OS. Printing is independent of order state, so any row can be
 * (re)printed at any time.
 */
import { ticketLines } from './labels.js';

const esc = (s: unknown): string =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function ticketPrintHtml(
  order: {
    id: unknown;
    status: unknown;
    createdAt?: unknown;
    items?: readonly {
      productId: string | number;
      name?: string | null;
      quantity?: number | null;
      veg?: boolean | null;
      customizations?: readonly { name?: string | null; value?: string | null }[] | null;
    }[] | null;
    deliveryNote?: unknown;
  },
  opts: { storeName?: string | null; now?: Date } = {},
): string {
  const lines = ticketLines(order);
  const now = opts.now ?? new Date();
  const shortId = String(order.id).slice(0, 8);
  const created = typeof order.createdAt === 'string' ? new Date(order.createdAt) : null;
  const at = created && !Number.isNaN(created.getTime()) ? created : now;
  const note = typeof order.deliveryNote === 'string' && order.deliveryNote ? order.deliveryNote : '';
  const itemRows = lines.length
    ? lines
        .map(
          (l) =>
            `<li>${l.veg === null ? '' : `<span class="veg">${l.veg ? 'VEG' : 'NONVEG'}</span> `}<strong>${l.qty}×</strong> ${esc(
              l.name ?? l.productId,
            )}${l.mods.length ? `<div class="mods">${esc(l.mods.join(' · '))}</div>` : ''}</li>`,
        )
        .join('')
    : '<li class="muted">No item details on this read</li>';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Ticket ${esc(shortId)}</title>
<style>
  body { font: 13px/1.45 ui-monospace, Menlo, Consolas, monospace; margin: 12px; color: #000; background: #fff; }
  h1 { font-size: 15px; margin: 0 0 4px; }
  .muted { color: #555; }
  ul { list-style: none; margin: 10px 0; padding: 0; }
  li { margin: 3px 0; }
  .mods { margin-left: 1.2em; color: #333; }
  .veg { border: 1px solid #000; padding: 0 3px; font-size: 10px; }
  .note { border: 1px solid #000; padding: 6px; margin: 8px 0; }
  .meta { margin: 0; }
</style>
</head>
<body>
<h1>${esc(opts.storeName ?? 'Kitchen ticket')}</h1>
<p class="meta muted">Order ${esc(shortId)} · ${esc(at.toLocaleString())} · <strong>${esc(order.status)}</strong></p>
<ul>${itemRows}</ul>
${note ? `<div class="note"><strong>Delivery note:</strong> ${esc(note)}</div>` : ''}
<p class="muted">Printed ${esc(now.toLocaleString())}</p>
</body>
</html>`;
}
