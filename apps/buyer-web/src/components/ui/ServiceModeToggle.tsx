import { useService } from './ServiceProvider';
import { useStore } from '../../state/store';

export function ServiceModeToggle() {
  const { mode } = useService();
  const setMode = useStore((s) => s.setServiceMode);

  return (
    <div className="service-switcher" data-mode={mode} role="tablist" aria-label="Service mode">
      <button
        type="button"
        className={`service-switcher-btn ${mode === 'grocery' ? 'service-switcher-btn--active' : ''}`}
        role="tab"
        aria-selected={mode === 'grocery'}
        onClick={() => void setMode?.('grocery')}
      >
        Grocery
        <span className="service-switcher-tag service-switcher-tag--new">10 min</span>
      </button>
      <button
        type="button"
        className={`service-switcher-btn ${mode === 'restaurants' ? 'service-switcher-btn--active' : ''}`}
        role="tab"
        aria-selected={mode === 'restaurants'}
        onClick={() => void setMode?.('restaurants')}
      >
        Restaurants
      </button>
    </div>
  );
}
