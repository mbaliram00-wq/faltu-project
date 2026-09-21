import type { RailBlock } from '../schema';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

export default function RailBlockComponent(props: RailBlock) {
  if (!props.items?.length) return null;

  const handleStoreClick = (storeId: string) => {
    window.dispatchEvent(new CustomEvent('faltu:select-store', { detail: { storeId } }));
  };

  return (
    <section className="discovery-rail" aria-label={props.title}>
      <h2 className="discovery-rail-title">
        {props.emoji && <span aria-hidden="true">{props.emoji} </span>}
        {props.title}
      </h2>
      <div className="discovery-rail-track" role="list">
        {props.items.map((s) => (
          <button
            key={s.id}
            type="button"
            className="rail-card"
            data-store-id={s.id}
            title={s.name}
            onClick={() => handleStoreClick(s.id)}
          >
            <span className="rail-card-img" aria-hidden="true">
              {s.imageUrl ? (
                <img
                  src={API_BASE + s.imageUrl}
                  alt=""
                  width="48"
                  height="48"
                  loading="lazy"
                  className="u-rail-img"
                />
              ) : (
                '🍴'
              )}
            </span>
            <span className="rail-card-name">{s.name}</span>
            <span className="rail-card-meta">
              {s.rating != null && `⭐ ${s.rating.toFixed(1)}`}
              {' · '}
              {s.etaMinutes} min
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
