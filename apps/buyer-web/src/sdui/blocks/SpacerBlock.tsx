import type { SpacerBlock } from '../schema';

export default function SpacerBlockComponent(props: SpacerBlock) {
  return <div style={{ height: props.height ?? 16 }} aria-hidden="true" />;
}
