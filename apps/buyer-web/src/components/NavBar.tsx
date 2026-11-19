import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useService } from './ui/ServiceProvider';
import { useTheme } from './ui/ThemeProvider';
import { useStore } from '../state/store';
import { SearchAutocomplete } from './ui/SearchAutocomplete';
import { ServiceModeToggle } from './ui/ServiceModeToggle';
import { useWebLocale } from './ui/LocaleProvider';

export function NavBar() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { mode } = useService();
  const { locale, setLocale, t } = useWebLocale();
  const { theme, toggle: toggleTheme } = useTheme();
  const cart = useStore((s) => s.cart);
  const cities = useStore((s) => s.cities ?? []);
  const addressBook = useStore((s) => s.addressBook ?? []);
  const selectedAddressId = useStore((s) => s.selectedCheckoutAddressId ?? '');
  const citySlug = useStore((s) => s.selectedCitySlug ?? 'gurgaon');
  const selectCity = useStore((s) => s.selectCity);
  const token = useStore((s) => s.token);
  const logout = useStore((s) => s.logout);
  const [q, setQ] = useState(() => new URLSearchParams(search).get('q') ?? '');
  const [locOpen, setLocOpen] = useState(false);

  useEffect(() => {
    if (pathname === '/search') setQ(new URLSearchParams(search).get('q') ?? '');
  }, [pathname, search]);

  useEffect(() => {
    if (!locOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setLocOpen(false); };
    const onClick = () => setLocOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', onClick);
    };
  }, [locOpen]);

  const cartCount = cart?.items?.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
  const city = cities.find((c) => c.slug === citySlug) ?? cities[0];
  const cityLabel = city?.name ?? (citySlug ? citySlug.charAt(0).toUpperCase() + citySlug.slice(1) : 'Location');
  const selectedAddress = addressBook.find((address) => address.id === selectedAddressId);
  const deliveryLabel = selectedAddress?.label?.split(' — ')[0]?.trim() || selectedAddress?.street || selectedAddress?.city || '';
  const hideSearch = pathname === '/checkout';
  const signedIn = Boolean(token);

  const runSearch = (query: string) => {
    setQ(query);
    // URL is the fetch driver: SearchPage's effect calls searchProducts, so
    // calling it here fired the search twice (once now, once on mount/update).
    navigate(`/search?q=${encodeURIComponent(query)}`);
  };

  return (
    <header role="banner" className="app-header">
      <a href="#main" className="skip-link">{t('nav.skip')}</a>
      <nav className="app-header__inner" aria-label={t('nav.primary')}>
        <Link to="/" className="app-header__brand">Faltu</Link>

        <div
          className="app-header__loc"
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '.15rem' }}
        >
          <span className="muted" style={{ fontSize: '.65rem' }}>{t('nav.browseCity')}</span>
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="ghost"
              aria-haspopup="listbox"
              aria-expanded={locOpen}
              aria-label={t('nav.changeCity')}
              onClick={(e) => { e.stopPropagation(); setLocOpen((o) => !o); }}
            >
              {cityLabel}
            </button>
            {locOpen && (
              <ul role="listbox" className="app-header__loc-menu" onClick={(e) => e.stopPropagation()}>
                {cities.length === 0 && <li className="muted" style={{ padding: '.4rem .6rem' }}>{t('nav.noCities')}</li>}
                {cities.map((c) => (
                  <li key={c.slug}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={c.slug === citySlug}
                      onClick={() => { void selectCity?.(c.slug); setLocOpen(false); }}
                    >
                      {c.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <span className="muted" style={{ fontSize: '.65rem' }}>{t('nav.deliveringTo')}</span>
          <Link
            to="/addresses"
            aria-label={deliveryLabel ? deliveryLabel ? `Change delivery address, ${deliveryLabel}` : t('nav.chooseAddress')}
            style={{ fontSize: '.8rem' }}
          >
            {deliveryLabel || t('nav.chooseAddress')}
          </Link>
        </div>

        <ServiceModeToggle />

        {!hideSearch && (
          <div className="app-header__search">
            <SearchAutocomplete
              value={q}
              onChange={setQ}
              onSearch={runSearch}
              placeholder={mode === 'restaurants' ? t('nav.searchFood') : t('nav.searchGrocery')}
            />
          </div>
        )}

        <div className="app-header__links">
          <label className="app-header__desk" style={{ display: 'inline-flex', alignItems: 'center', gap: '.3rem', fontSize: '.75rem' }}>
            <span className="sr-only">{t('locale.label')}</span>
            <select
              aria-label={t('locale.label')}
              value={locale}
              onChange={(event) => setLocale(event.target.value as typeof locale)}
              style={{ maxWidth: '7rem', minHeight: 36 }}
            >
              <option value="en">{t('locale.english')}</option>
              <option value="hi">{t('locale.hindi')}</option>
              <option value="bho">{t('locale.bhojpuri')}</option>
            </select>
          </label>

          <Link to="/orders" className={`app-header__desk${pathname.startsWith('/orders') ? ' is-active' : ''}`}>{t('nav.orders')}</Link>
          <Link to="/addresses" className={`app-header__desk${pathname === '/addresses' ? ' is-active' : ''}`}>{t('nav.account')}</Link>
          <Link to="/cart" className={pathname === '/cart' ? 'is-active' : undefined} aria-label={`${t('nav.cart')}, ${cartCount}`}>
            {t('nav.cart')}{cartCount > 0 ? ` (${cartCount})` : ''}
          </Link>
          {signedIn ? (
            <button type="button" className="ghost" onClick={() => void logout?.()}>{t('nav.signOut')}</button>
          ) : (
            <button type="button" className="ghost" onClick={() => navigate(`/login?next=${encodeURIComponent(pathname + search)}`)}>{t('nav.signIn')}</button>
          )}
          <button
            type="button"
            className="ghost app-header__desk"
            onClick={toggleTheme}
            aria-label={`${theme === 'dark' ? t('nav.light') : t('nav.dark')}`}
          >
            {theme === 'dark' ? t('nav.light') : t('nav.dark')}
          </button>
        </div>
      </nav>
    </header>
  );
}
