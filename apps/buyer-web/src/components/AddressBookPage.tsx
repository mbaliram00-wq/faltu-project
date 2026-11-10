import { useState, type FormEvent } from 'react';
import { useStore } from '../state/store';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { Skeleton } from './ui/Skeleton';
import { PageContainer } from './ui/PageContainer';

/** One saved pin has one string label; coordinates are never an address. */
export function composePinLabel(label: string, line1: string): string {
  const l = label.trim();
  const line = line1.trim();
  const value = l && line && l !== line ? `${l} — ${line}` : l || line;
  return value.slice(0, 80); // matches buyer-mobile composePinLabel contract
}
export function AddressBookPage() {
  const addressBook = useStore((s) => s.addressBook ?? []);
  const bootLoading = useStore((s) => s.bootLoading ?? false);
  const saveAddress = useStore((s) => s.saveAddress);
  const removeAddress = useStore((s) => s.removeAddress);
  const selectAddress = useStore((s) => s.selectCheckoutAddress);
  const selectedAddressId = useStore((s) => s.selectedCheckoutAddressId ?? '');
  const addressSelectionBusy = useStore((s) => s.addressSelectionBusy ?? false);
  const addressBookError = useStore((s) => s.addressBookError ?? null);
  const addressBookLoading = useStore((s) => s.addressBookLoading ?? false);
  const refreshAddressBook = useStore((s) => s.refreshAddressBook);
  const [adding, setAdding] = useState(false);
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const [label, setLabel] = useState('Home');
  const [line1, setLine1] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (bootLoading || (addressBookLoading && addressBook.length === 0)) {
    return <PageContainer narrow><Skeleton /><Skeleton /></PageContainer>;
  }

  const parsedLat = lat !== null && Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : null;
  const parsedLng = lng !== null && Number.isFinite(lng) && lng >= -180 && lng <= 180 ? lng : null;
  const canSave = parsedLat !== null && parsedLng !== null && label.trim().length > 0 && line1.trim().length > 0 && !saving && !locating;

  function captureCurrentLocation() {
    if (!navigator.geolocation) {
      setError('Location is not available in this browser. Open Faltu on your phone or use a supported browser.');
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nextLat = position.coords.latitude;
        const nextLng = position.coords.longitude;
        if (!Number.isFinite(nextLat) || nextLat < -90 || nextLat > 90 || !Number.isFinite(nextLng) || nextLng < -180 || nextLng > 180) {
          setError('Your device returned an invalid location. Try again.');
          setLocating(false);
          return;
        }
        setLat(nextLat);
        setLng(nextLng);
        setLocating(false);
      },
      (cause) => {
        const message = cause.code === cause.PERMISSION_DENIED
          ? 'Location permission was denied. Enable it in your browser settings and try again.'
          : cause.code === cause.POSITION_UNAVAILABLE
            ? 'Your current location could not be determined. Move to an area with a better GPS signal and retry.'
            : 'Location request timed out. Please try again.';
        setError(message);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  }

  async function submitAddress(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (parsedLat === null || parsedLng === null) {
      setError('Choose your delivery pin using the current-location button.');
      return;
    }
    if (!label.trim() || !line1.trim()) {
      setError('Add a label and delivery address line.');
      return;
    }
    if (!saveAddress) {
      setError('Address saving is unavailable right now. Please retry later.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const savedLabel = composePinLabel(label, line1);
      await saveAddress({ lat: parsedLat, lng: parsedLng, label: savedLabel });
      setAdding(false);
      setLat(null);
      setLng(null);
      setLabel('Home');
      setLine1('');
    } catch {
      setError('Could not save this delivery pin. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageContainer narrow>
      <div className="address-book-header">
        <div>
          <h1>Saved delivery locations</h1>
          <p className="muted">Save a map pin for faster, more accurate checkout.</p>
        </div>
        <Button variant="primary" disabled={Boolean(addressBookError) || addressBookLoading} onClick={() => { setAdding((v) => !v); setError(''); }}>
          {adding ? 'Cancel' : '+ Add location'}
        </Button>
      </div>

      {adding && (
        <form className="card address-editor" onSubmit={(e) => void submitAddress(e)} noValidate>
          <h2>Add delivery location</h2>
          <p className="muted">Name this location and add its delivery address. We’ll use your current delivery pin.</p>
          <label htmlFor="address-label">Label</label>
          <input id="address-label" value={label} onChange={(e) => { setLabel(e.target.value); setError(''); }} autoComplete="off" placeholder="Home, Work, Hostel…" required maxLength={40} />
          <label htmlFor="address-line1">Address line</label>
          <input id="address-line1" value={line1} onChange={(e) => { setLine1(e.target.value); setError(''); }} autoComplete="street-address" placeholder="Flat, house, street or nearby landmark" required maxLength={60} aria-describedby="address-location-help" />
          <button type="button" className="secondary address-location-button" onClick={captureCurrentLocation} disabled={locating || saving}>
            {locating ? 'Getting current location…' : lat !== null && lng !== null ? 'Refresh delivery pin' : 'Use current location'}
          </button>
          <p id="address-location-help" className="muted">{lat !== null && lng !== null ? `Pin selected · ${lat.toFixed(4)}, ${lng.toFixed(4)}` : 'Use your device location to set the delivery pin. Your browser may ask for permission.'}</p>
          {error && <p className="address-form-error" role="alert">{error}</p>}
          <Button variant="primary" type="submit" disabled={!canSave}>{saving ? 'Saving…' : 'Save location'}</Button>
        </form>
      )}

      {addressBook.length === 0 && !adding ? (
        addressBookError ? (
          <EmptyState
            title="Saved locations unavailable"
            subtitle={addressBookError}
            action={<Button variant="secondary" disabled={addressBookLoading} onClick={() => void refreshAddressBook?.()}>{addressBookLoading ? 'Retrying…' : 'Retry'}</Button>}
          />
        ) : (
          <EmptyState title="No saved locations yet" subtitle="Add a delivery pin so checkout can confirm where your order should go." action={<Button variant="primary" onClick={() => setAdding(true)}>+ Add location</Button>} />
        )
      ) : (
        <>
          {addressBookError ? (
            <div role="alert" className="address-book-load-warning">
              <p>Could not refresh saved locations. Showing the last confirmed list.</p>
              <Button variant="secondary" disabled={addressBookLoading} onClick={() => void refreshAddressBook?.()}>{addressBookLoading ? 'Retrying…' : 'Retry'}</Button>
            </div>
          ) : null}
          <div className="address-book-list" aria-label="Saved delivery locations">
            {addressBook.map((addr) => (
            <Card key={addr.id}>
              <div className="address-book-card">
                <div className="address-book-card__icon" aria-hidden="true">⌖</div>
                <div className="address-book-card__details">
                  <div className="address-book-card__title">{addr.label?.trim() || 'Saved delivery pin'}</div>
                  <div className="muted">{addr.citySlug ? addr.citySlug.replace(/-/g, ' ') : 'Saved location'}</div>
                  <div className="address-book-card__detail">{addr.label?.includes(' — ') ? addr.label.split(' — ').slice(1).join(' — ') : 'Delivery location saved'}</div>
                  <div className="address-book-card__hint" title="Map pin coordinates">{Number(addr.lat).toFixed(4)}, {Number(addr.lng).toFixed(4)} · map pin</div>
                </div>
                <div className="address-book-card__actions">
                  <Button
                    variant={selectedAddressId === addr.id ? 'subtle' : 'secondary'}
                    disabled={addressSelectionBusy || selectedAddressId === addr.id}
                    onClick={() => void selectAddress?.(addr.id)}
                  >
                    {addressSelectionBusy ? 'Selecting…' : selectedAddressId === addr.id ? 'Selected' : 'Use for delivery'}
                  </Button>
                  <Button variant="subtle" onClick={() => void removeAddress?.(addr.id)} disabled={addressSelectionBusy} aria-label={`Remove ${addr.label || 'saved location'}`}>Remove</Button>
                </div>
              </div>
            </Card>
            ))}
          </div>
        </>
      )}
    </PageContainer>
  );
}
