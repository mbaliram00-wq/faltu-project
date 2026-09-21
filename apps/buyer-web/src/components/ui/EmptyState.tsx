import type { HTMLAttributes, ReactNode } from 'react';

interface EmptyStateProps extends HTMLAttributes<HTMLDivElement> {
  icon?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, subtitle, action, ...props }: EmptyStateProps) {
  return (
    <div className="empty-state" {...props}>
      {icon && <div className="empty-state__icon">{icon.length === 1 ? '' : icon}</div>}
      <div className="empty-state__title">{title}</div>
      {subtitle && <div className="empty-state__subtitle">{subtitle}</div>}
      {action}
    </div>
  );
}
