/**
 * Case timeline renderer (Stage 1 W7).
 *
 * The support console shows the case's own messages and the ORDER's
 * authoritative event trail as ONE timeline — but the two must not be confused:
 * an order event is what happened to the order, a message is what the buyer
 * said about it. Every entry carries its kind, and the order trail is marked.
 *
 * Pure + unit-tested so the wording lives in one place (like action-safety.ts).
 */
import { escapeHtml } from '@faltu/utils/ui';
import type { SupportTimelineEntry } from '@faltu/api-client';

/** Short label of a timeline entry: the order status, or the message role. */
export function timelineLabel(entry: SupportTimelineEntry): string {
  return entry.label;
}

/** The kind word shown next to the label — an agent must never mix them up. */
export function timelineKind(entry: SupportTimelineEntry): string {
  return entry.kind === 'order' ? 'order event' : 'message';
}

export function renderCaseTimeline(entries: SupportTimelineEntry[]): string {
  if (entries.length === 0) return '';
  return `<h4 style="margin:.6rem 0 .3rem;font-size:.85rem">Timeline</h4>
  <div style="display:flex;flex-direction:column;gap:.25rem;margin-bottom:.6rem">
    ${entries
      .map(
        (e) =>
          `<div style="padding:.3rem .5rem;border-left:3px solid ${e.kind === 'order' ? 'var(--accent,#0f766e)' : 'var(--border,#ddd)'};background:${e.kind === 'order' ? 'transparent' : 'var(--bg-subtle,#f4f4f5)'};border-radius:4px"><strong>${escapeHtml(timelineLabel(e))}</strong> <span class="muted">${escapeHtml(timelineKind(e))} · ${escapeHtml(e.at)}</span>${e.note ? `<br/>${escapeHtml(e.note)}` : ''}</div>`,
      )
      .join('')}
  </div>`;
}
