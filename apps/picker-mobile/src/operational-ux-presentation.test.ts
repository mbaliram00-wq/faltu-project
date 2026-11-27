// @vitest-environment node
// Source contracts, not native interaction tests.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const queue = read('./screens/QueueScreen.tsx');
const stock = read('./screens/StockScreen.tsx');
const picking = read('./screens/PickingScreen.tsx');
const scan = read('./components/ScanSheet.tsx');
describe('picker recovery presentation', () => {
  it('does not describe a failed or stale queue as clear', () => {
    expect(queue).toContain('!state.errors.queue');
    expect(queue).toContain("state.errors.queue || state.freshness === 'OFFLINE'");
    expect(queue).toContain('Queue not confirmed');
    expect(queue).toContain('Showing last loaded work');
  });
  it('exposes stock and progress retry controls with larger touch targets', () => {
    expect(stock).toContain('!state.errors.stock && !state.stockLevelsError');
    expect(stock).toContain('disabled={state.refreshing}');
    for (const source of [stock, picking]) {
      expect(source).toContain('retryTarget: { minHeight: 48, minWidth: 48');
    }
  });
  it('keeps the scan sheet and its feedback stable while a check or save is pending', () => {
    expect(scan).toContain("const busy = feedback.kind === 'busy' || feedback.kind === 'saving';");
    expect(scan).toContain('onRequestClose={() => { if (!busy) close(); }}');
    expect(scan).toContain('editable={!busy}');
    expect(scan).toContain('accessibilityState={{ disabled: busy, busy }}');
    expect(scan).toContain('const saved = await onConfirm(nextPickedQty)');
    expect(scan).toContain('if (processingRef.current) return;');
    expect(scan).toContain('if (!visible || !target || !scope.active || processingRef.current) return;');
    expect(scan).toContain('scope.generation += 1;');
    expect(scan).toContain('if (!current()) return;\n        const verdict');
    expect(scan).toContain('const saved = await onConfirm(nextPickedQty);\n          if (!current()) return;');
    expect(scan).toContain('if (current()) processingRef.current = false;');
    expect(picking).toContain('key={JSON.stringify([id, state.storeId, scanFor, canPick])}');
    expect(picking).toContain('visible={canPick && scanFor != null}');
  });
});
