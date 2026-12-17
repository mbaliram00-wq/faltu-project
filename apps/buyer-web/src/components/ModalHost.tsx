import { useEffect, useState, useRef } from 'react';
import { useStore } from '../state/store';
import { AddToCartButton } from './ui/AddToCartButton';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

interface ModalState {
  type: 'itemDetail' | 'rating' | 'confirm' | 'inlineForm';
  props: Record<string, unknown>;
}

/**
 * React portal that renders modals triggered by vanilla code.
 * Listens for custom events dispatched from main.ts and renders
 * the appropriate modal component.
 */
export function ModalHost() {
  const [modal, setModal] = useState<ModalState | null>(null);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent).detail as ModalState;
      setModal(detail);
    };
    const onClose = () => setModal(null);

    window.addEventListener('faltu:modal-open', onOpen);
    window.addEventListener('faltu:modal-close', onClose);
    return () => {
      window.removeEventListener('faltu:modal-open', onOpen);
      window.removeEventListener('faltu:modal-close', onClose);
    };
  }, []);

  if (!modal) return null;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={String(modal.props.label ?? 'Dialog')}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          window.dispatchEvent(new CustomEvent('faltu:modal-close'));
        }
      }}
    >
      {modal.type === 'confirm' && (
        <ConfirmModal
          message={String(modal.props.message ?? '')}
          onConfirm={() => {
            (modal.props.onConfirm as () => void)?.();
            window.dispatchEvent(new CustomEvent('faltu:modal-close'));
          }}
          onCancel={() => {
            (modal.props.onCancel as () => void)?.();
            window.dispatchEvent(new CustomEvent('faltu:modal-close'));
          }}
        />
      )}
      {modal.type === 'itemDetail' && (
        <ItemDetailModal
          productId={String(modal.props.productId ?? '')}
          onClose={() => window.dispatchEvent(new CustomEvent('faltu:modal-close'))}
        />
      )}
      {modal.type === 'rating' && (
        <RatingModal
          orderId={String(modal.props.orderId ?? '')}
          onClose={() => window.dispatchEvent(new CustomEvent('faltu:modal-close'))}
        />
      )}
      {modal.type === 'inlineForm' && (
        <InlineFormModal
          title={String(modal.props.title ?? '')}
          fields={modal.props.fields as Array<{ name: string; label: string; type?: string; value?: string; options?: string[]; placeholder?: string }>}
          onSubmit={(data) => {
            (modal.props.onSubmit as (data: Record<string, string>) => void)?.(data);
            window.dispatchEvent(new CustomEvent('faltu:modal-close'));
          }}
          onCancel={() => {
            (modal.props.onCancel as () => void)?.();
            window.dispatchEvent(new CustomEvent('faltu:modal-close'));
          }}
        />
      )}
    </div>
  );
}

function ConfirmModal({ message, onConfirm, onCancel }: { message: string; onConfirm: () => void; onCancel: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancelRef.current?.focus(); }, []);
  return (
    <div className="card" style={{ maxWidth: '20rem', width: 'calc(100% - 2rem)', margin: 0 }}>
      <p style={{ margin: '0 0 1rem', fontSize: '0.9375rem' }}>{message}</p>
      <div className="row" style={{ justifyContent: 'flex-end', gap: '.5rem' }}>
        <button type="button" className="ghost" ref={cancelRef} onClick={onCancel}>Cancel</button>
        <button type="button" onClick={onConfirm}>Confirm</button>
      </div>
    </div>
  );
}

function ItemDetailModal({ productId, onClose }: { productId: string; onClose: () => void }) {
  const products = useStore((s) => s.products ?? []);
  const product = products.find((p) => p.id === productId);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!product) return null;

  const images = ((product as any).images?.length ? (product as any).images : (product.imageUrl ? [product.imageUrl] : [])) as string[];

  return (
    <div className="card" style={{ maxWidth: '24rem', width: 'calc(100% - 2rem)', margin: 0, maxHeight: '80vh', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '1rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.125rem' }}>{product.name}</h2>
        <button type="button" className="ghost" onClick={onClose} aria-label="Close">×</button>
      </div>
      {images.length > 0 && (
        <div className="product-carousel">
          <div className="product-carousel__track">
            {images.map((img, i) => (
              <img key={i} src={API_BASE + img} alt={product.name} className={`product-carousel__slide${i === 0 ? ' active' : ''}`} loading={i === 0 ? 'eager' : 'lazy'} />
            ))}
          </div>
        </div>
      )}
      <div className="u-header-row">
        {(product.savingsPaisa ?? 0) > 0 && (
          <span style={{ fontSize: '1rem', fontWeight: 500, color: 'var(--color-text-muted)', textDecoration: 'line-through', marginRight: '0.5rem' }}>
            ₹{((product.pricePaisa + (product.savingsPaisa ?? 0)) / 100).toFixed(0)}
          </span>
        )}
        <span style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--color-text-strong)' }}>
          ₹{(product.pricePaisa / 100).toFixed(0)}
        </span>
      </div>
      {product.description && (
        <p style={{ margin: '0 0 0.75rem', color: 'var(--color-text-secondary)', fontSize: '0.875rem', lineHeight: 1.5 }}>
          {product.description}
        </p>
      )}
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
        {product.available === 0
          ? <span className="muted">Out of stock</span>
          : <AddToCartButton productId={productId} storeId={product.storeId} />}
      </div>
    </div>
  );
}

function RatingModal({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const [stars, setStars] = useState(0);
  const [hoverStar, setHoverStar] = useState(0);
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const categories = ['Food Quality', 'Packaging', 'Delivery Time', 'Value for Money', 'Restaurant Hygiene'];
  const [selectedCats, setSelectedCats] = useState<Set<string>>(new Set());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggleCat = (cat: string) => {
    setSelectedCats((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const handleSubmit = () => {
    if (stars === 0 || submitted) return;
    setSubmitted(true);
    const feedback = [...selectedCats, comment].filter(Boolean).join('. ');
    window.dispatchEvent(new CustomEvent('faltu:rating-submit', { detail: { orderId, stars, comment: feedback || 'buyer-web' } }));
    onClose();
  };

  return (
    <div className="card rating-modal" style={{ maxWidth: '24rem', width: 'calc(100% - 2rem)', margin: 0, textAlign: 'center' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '1rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.125rem' }}>Rate your order</h2>
        <button type="button" className="ghost" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginBottom: '1rem' }}>
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            type="button"
            className="rating-modal__star"
            style={{
              fontSize: '2rem',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: s <= (hoverStar || stars) ? 'var(--color-rating)' : 'var(--color-text-muted)',
              transform: s <= (hoverStar || stars) ? 'scale(1.1)' : 'scale(1)',
              transition: 'all 150ms ease',
            }}
            onClick={() => setStars(s)}
            onMouseEnter={() => setHoverStar(s)}
            onMouseLeave={() => setHoverStar(0)}
            aria-label={`${s} stars`}
          >
            ★
          </button>
        ))}
      </div>
      {stars > 0 && (
        <div>
          <p style={{ margin: '0 0 0.5rem', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>What did you like or dislike?</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: '1rem' }}>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className="rating-modal__category"
                style={{
                  padding: '6px 12px',
                  borderRadius: 20,
                  fontSize: '0.8125rem',
                  border: `1px solid ${selectedCats.has(cat) ? 'var(--color-rating)' : 'var(--color-border)'}`,
                  background: selectedCats.has(cat) ? 'var(--color-rating-surface)' : 'var(--color-surface)',
                  cursor: 'pointer',
                  transition: 'all 150ms ease',
                }}
                onClick={() => toggleCat(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
          <textarea
            placeholder="Add a comment (optional)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            style={{ width: '100%', minHeight: 80, padding: '0.5rem', border: '1px solid var(--color-border)', borderRadius: 8, fontSize: '0.875rem', resize: 'vertical', boxSizing: 'border-box' }}
          />
        </div>
      )}
      <button type="button" className="primary" style={{ width: '100%', marginTop: '1rem' }} disabled={stars === 0 || submitted} onClick={handleSubmit}>
        {submitted ? 'Submitted!' : 'Submit Rating'}
      </button>
    </div>
  );
}

function InlineFormModal({ title, fields, onSubmit, onCancel }: {
  title: string;
  fields: Array<{ name: string; label: string; type?: string; value?: string; options?: string[]; placeholder?: string }>;
  onSubmit: (data: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const data: Record<string, string> = {};
    const fd = new FormData(e.target as HTMLFormElement);
    fd.forEach((v, k) => { data[k] = String(v); });
    onSubmit(data);
  };

  return (
    <form ref={formRef} className="card" style={{ maxWidth: '24rem', width: 'calc(100% - 2rem)', margin: 0 }} onSubmit={handleSubmit}>
      <h2 style={{ margin: '0 0 .75rem' }}>{title}</h2>
      {fields.map((f) => (
        <label key={f.name}>
          {f.label}
          {f.options ? (
            <select name={f.name} defaultValue={f.value ?? ''}>
              {f.options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          ) : (
            <input name={f.name} type={f.type ?? 'text'} defaultValue={f.value ?? ''} placeholder={f.placeholder ?? ''} />
          )}
        </label>
      ))}
      <div className="row" style={{ margin: '.75rem 0 0', justifyContent: 'flex-end', gap: '.5rem' }}>
        <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
        <button type="submit">Confirm</button>
      </div>
    </form>
  );
}
