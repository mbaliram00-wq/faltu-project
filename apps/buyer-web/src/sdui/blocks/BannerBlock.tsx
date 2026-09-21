import type { BannerBlock } from '../schema';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

export default function BannerBlockComponent(props: BannerBlock) {
  const handleClick = () => {
    if (props.target) {
      window.dispatchEvent(new CustomEvent('faltu:navigate', { detail: { target: props.target } }));
    }
  };

  return (
    <section className="discovery-rail" aria-label={props.title}>
      <button
        type="button"
        onClick={handleClick}
        style={{
          width: '100%',
          padding: '1.5rem',
          background: props.gradient,
          border: 'none',
          borderRadius: 'var(--radius-lg)',
          cursor: props.target ? 'pointer' : 'default',
          textAlign: 'left',
          color: '#fff',
        }}
      >
        <div style={{ fontSize: '1.125rem', fontWeight: 700, marginBottom: '0.25rem' }}>
          {props.title}
        </div>
        <div style={{ fontSize: '0.875rem', opacity: 0.9 }}>
          {props.subtitle}
        </div>
        {props.cta && (
          <div style={{
            marginTop: '0.75rem',
            display: 'inline-block',
            padding: '0.375rem 1rem',
            background: 'rgba(255,255,255,0.2)',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.8125rem',
            fontWeight: 600,
          }}>
            {props.cta}
          </div>
        )}
      </button>
    </section>
  );
}
