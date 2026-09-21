import type { InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export function Input({ label, error, className, id, ...props }: InputProps) {
  const inputId = id ?? (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
  return (
    <div className="field" style={{ marginBottom: error ? '0.25rem' : undefined }}>
      {label && <label htmlFor={inputId}>{label}</label>}
      <input id={inputId} className={className} {...props} />
      {error && <p className="muted" style={{ color: 'var(--color-danger)', fontSize: '0.8rem' }}>{error}</p>}
    </div>
  );
}
