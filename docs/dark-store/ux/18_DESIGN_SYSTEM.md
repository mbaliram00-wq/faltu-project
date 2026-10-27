# 18 — Design system

**Status:** Partial
**Date:** 2026-10-07

Requirements only. No code this phase.

Reuse `ui.tsx` primitives when implementation is approved: Btn, Card, Pill, Empty, SkeletonList, Toast. Do not add a second kit. Do not add NativeWind for this.

Color: status never alone. Pair with text. Danger for over-SLA and out-of-stock text, not as the only cue.

Type: existing ops scale. Support system font scale. Do not lock a px size that clips at 200% font.

Space: compact. Floor line is one screen. Sticky primary at the bottom, above the gesture inset.

Radius / elevation: existing tokens. No new elevation scale.

Icons: Feather, plus a text label on any status.

Buttons: one primary per screen. Destructive (decline, close store, post count) confirms.

Lists: row = name, pack, qty or status text. No 10k mount.

Search: server q. Debounce already 300ms on stock. Keep.

Sheets: confirm and substitute. Not for navigation.

Skeletons: loading. Empty is a sentence, not a skeleton.

Errors: what happened, what to do. friendlyError pattern stays.

Motion: none required. Reduced motion: no extra work if there is no motion. Liquid Glass: reject. It does not reduce taps or errors.

Sticky action: one. Thumb zone. One-handed.
