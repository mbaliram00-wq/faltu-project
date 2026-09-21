import type { HTMLAttributes } from 'react';

interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** Shorthand width (e.g. "80px", "100%"). */
  width?: string;
  /** Shorthand height (e.g. "16px"). */
  height?: string;
  variant?: 'row' | 'circle' | 'card';
}

const variantClass: Record<string, string> = {
  row: 'skeleton-row',
  circle: 'skeleton-circle',
  card: 'skeleton-card',
};

export function Skeleton({ variant = 'row', width, height, style, ...props }: SkeletonProps) {
  return (
    <div
      className={variantClass[variant]}
      style={{ width, height, ...style }}
      {...props}
    />
  );
}
