import { useService } from './ServiceProvider';
import { useStore } from '../../state/store';
import { useWebLocale } from './LocaleProvider';

export function ServiceModeToggle() {
  const { mode } = useService();
  const { t } = useWebLocale();
  const setMode = useStore((s) => s.setServiceMode);

  return (
    <div className="service-switcher" data-mode={mode} role="tablist" aria-label={t('service.label')}>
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
