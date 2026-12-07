import type { ButtonHTMLAttributes } from 'react';
import { useWebLocale } from './LocaleProvider';

interface StepperProps {
  value: number;
  onChange?: (v: number) => void;
  min?: number;
  max?: number;
  className?: string;
  disabled?: boolean;
  canInc?: boolean;
}

interface StepperBtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: string;
}

function StepperBtn({ children, ...props }: StepperBtnProps) {
  return <button type="button" {...props}>{children}</button>;
}

export function Stepper({ value, onChange, min = 1, max = 99, className, disabled = false, canInc = true }: StepperProps) {
  const { t } = useWebLocale();
  return (
    <div className={`stepper ${className ?? ''}`.trim()}>
      <StepperBtn
        onClick={() => onChange?.(Math.max(min, value - 1))}
        disabled={disabled || value <= min}
        aria-label={t('cart.decrease')}
      >
        −
      </StepperBtn>
      <span className="stepper-qty" aria-live="polite">{value}</span>
      <StepperBtn
        onClick={() => onChange?.(Math.min(max, value + 1))}
        disabled={disabled || !canInc || value >= max}
        aria-label={t('cart.increase')}
      >
        +
      </StepperBtn>
    </div>
  );
}
