import { type HTMLAttributes } from 'react';

interface SpinnerProps extends HTMLAttributes<HTMLDivElement> {
  size?: number;
}

export function Spinner({ size = 40, style, ...props }: SpinnerProps) {
  return (
    <div
      style={{
        width: size,
        height: size,
        border: '3px solid var(--color-border)',
        borderTopColor: 'var(--color-accent)',
        borderRadius: '50%',
        animation: 'faltu-spin 1s linear infinite',
        ...style,
      }}
      {...props}
    />
  );
}

// Inject keyframes once
if (typeof document !== 'undefined' && !document.getElementById('faltu-spinner-keyframes')) {
  const style = document.createElement('style');
  style.id = 'faltu-spinner-keyframes';
  style.textContent = `@keyframes faltu-spin { to { transform: rotate(360deg) } }`;
  document.head.appendChild(style);
}
