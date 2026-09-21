import type { HTMLAttributes, ReactNode } from 'react';

type CardVariant = 'default' | 'elevated' | 'interactive' | 'flat';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  children: ReactNode;
}

const classMap: Record<CardVariant, string> = {
  default: 'card',
  elevated: 'card card-elevated',
  interactive: 'card card-interactive',
  flat: 'card card-flat',
};

export function Card({ variant = 'default', className, children, ...props }: CardProps) {
  return (
    <div className={`${classMap[variant]} ${className ?? ''}`.trim()} {...props}>
      {children}
    </div>
  );
}
