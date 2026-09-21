import { Suspense } from 'react';
import { resolveBlock } from './registry';
import type { SDUILayout, SDUIBlock } from './schema';

/**
 * Recursive SDUI renderer — walks the config tree and renders
 * corresponding React components from the registry.
 */
export function SDUIRenderer({ layout }: { layout: SDUILayout }) {
  if (!layout.blocks?.length) return null;

  return (
    <div className="sdui-layout">
      {layout.blocks
        .filter((block) => block.visible !== false)
        .map((block) => (
          <SDUIBlockWrapper key={block.id} block={block} />
        ))}
    </div>
  );
}

function SDUIBlockWrapper({ block }: { block: SDUIBlock }) {
  const Component = resolveBlock(block.type);
  if (!Component) {
    if (import.meta.env.DEV) {
      console.warn(`[SDUI] Unknown block type: ${block.type}`);
    }
    return null;
  }

  return (
    <Suspense fallback={<div className="sdui-block-loading" style={{ minHeight: 40 }} />}>
      <Component {...block} />
    </Suspense>
  );
}
