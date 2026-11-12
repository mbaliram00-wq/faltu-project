import type { SupportTimelineEntry } from '@faltu/api-client';
/** Short label of a timeline entry: the order status, or the message role. */
export declare function timelineLabel(entry: SupportTimelineEntry): string;
/** The kind word shown next to the label — an agent must never mix them up. */
export declare function timelineKind(entry: SupportTimelineEntry): string;
export declare function renderCaseTimeline(entries: SupportTimelineEntry[]): string;
//# sourceMappingURL=case-timeline.d.ts.map