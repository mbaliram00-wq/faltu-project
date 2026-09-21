import type { GridBlock } from '../schema';

export default function GridBlockComponent(props: GridBlock) {
  if (!props.items?.length) return null;

  const columns = props.columns ?? 4;

  const handleClick = (item: { id: string; target?: string }) => {
    if (item.target) {
      window.dispatchEvent(new CustomEvent('faltu:navigate', { detail: { target: item.target } }));
    } else {
      window.dispatchEvent(new CustomEvent('faltu:category-select', { detail: { category: item.id } }));
    }
  };

  return (
    <section className="category-grid-section" aria-label={props.title ?? 'Browse'}>
      {props.title && <h2 className="category-grid-title">{props.title}</h2>}
      <div
        className="category-grid"
        role="list"
        style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}
      >
        {props.items.map((item) => (
          <button
            key={item.id}
            type="button"
            className="category-item"
            data-category={item.id}
            role="listitem"
            onClick={() => handleClick(item)}
          >
            <div className="category-circle" aria-hidden="true">
              {item.imageUrl ? (
                <img src={item.imageUrl} alt="" width="32" height="32" loading="lazy" />
              ) : (
                item.icon ?? '🏷️'
              )}
            </div>
            <span className="category-label">{item.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
