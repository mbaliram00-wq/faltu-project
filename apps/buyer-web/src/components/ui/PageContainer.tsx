import type { ReactNode } from 'react';

/**
 * Page wrapper — provides consistent max-width, centering, and fade-in animation.
 * Matches Swiggy's 1200px centered content pattern.
 */
export function PageContainer({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <div className="page-container" style={{
      maxWidth: narrow ? 640 : 1200,
      margin: '0 auto',
      padding: '0 1rem',
      animation: 'faltu-fade-in 0.3s ease-out',
    }}>
      {children}
    </div>
  );
}

// Inject keyframes once
if (typeof document !== 'undefined' && !document.getElementById('faltu-page-keyframes')) {
  const style = document.createElement('style');
  style.id = 'faltu-page-keyframes';
  style.textContent = `@keyframes faltu-fade-in { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }`;
  document.head.appendChild(style);
}
