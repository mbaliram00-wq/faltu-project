import { useState } from 'react';
import { useStore } from '../state/store';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { Skeleton } from './ui/Skeleton';
import { PageContainer } from './ui/PageContainer';

function parseCoordinate(value: string, min: number, max: number): number | null {
  const parsed = Number(value.trim());
  return value.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

export function AddressBookPage() {
  const addressBook = useStore((s) => s.addressBook ?? []);
  const bootLoading = useStore((s) => s.bootLoading ?? false);
  const saveAddress = useStore((s) => s.saveAddress);
  const removeAddress = useStore((s) => s.removeAddress);
  const [adding, setAdding] = useState(false);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [label, setLabel] = useState('Home');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (bootLoading) {
    return <PageContainer narrow><Skeleton /><Skeleton /></PageContainer>;
  }

  const parsedLat = parseCoordinate(lat, -90, 90);
  const parsedLng = parseCoordinate(lng, -180, 180);
  const canSave = parsedLat !== null && parsedLng !== null && label.trim().length > 0 && !saving;

  async function submitAddress(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (parsedLat === null || parsedLng === null) {
      setError('Enter a valid latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }
    if (!label.trim()) {
      setError('Add a label such as Home or Work.');
      return;
    }
    if (!saveAddress) {
      setError('Address saving is unavailable right now. Please retry later.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await saveAddress({ lat: parsedLat, lng: parsedLng, label: label.trim() });
      setAdding(false);
      setLat('');
      setLng('');
      setLabel('Home');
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
        <Button variant="primary" onClick={() => { setAdding((v) => !v); setError(''); }}>
          {adding ? 'Cancel' : '+ Add location'}
        </Button>
      </div>

      {adding && (
        <form className="card address-editor" onSubmit={(e) => void submitAddress(e)} noValidate>
          <h2>Add delivery location</h2>
          <p className="muted">Give this pin a familiar name, then enter its coordinates from your map pin.</p>
          <label htmlFor="address-label">Location label</label>
          <input id="address-label" value={label} onChange={(e) => setLabel(e.target.value)} autoComplete="off" placeholder="Home, Work, Hostel…" required maxLength={40} />
          <div className="address-coordinate-grid">
            <div>
              <label htmlFor="address-lat">Latitude</label>
              <input id="address-lat" value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" autoComplete="off" placeholder="e.g. 25.5941" aria-describedby="address-coordinate-help" required />
            </div>
            <div>
              <label htmlFor="address-lng">Longitude</label>
              <input id="address-lng" value={lng} onChange={(e) => setLng(e.target.value)} inputMode="decimal" autoComplete="off" placeholder="e.g. 85.1376" aria-describedby="address-coordinate-help" required />
            </div>
          </div>
          <p id="address-coordinate-help" className="muted">Coordinates identify the delivery pin; they are not a street address. Check the pin carefully before saving.</p>
          {error && <p className="address-form-error" role="alert">{error}</p>}
          <Button variant="primary" type="submit" disabled={!canSave}>{saving ? 'Saving…' : 'Save location'}</Button>
        </form>
      )}

      {addressBook.length === 0 && !adding ? (
        <EmptyState title="No saved locations yet" subtitle="Add a delivery pin so checkout can confirm where your order should go." action={<Button variant="primary" onClick={() => setAdding(true)}>+ Add location</Button>} />
      ) : (
        <div className="address-book-list" aria-label="Saved delivery locations">
          {addressBook.map((addr) => (
            <Card key={addr.id}>
              <div className="address-book-card">
                <div className="address-book-card__icon" aria-hidden="true">⌖</div>
                <div className="address-book-card__details">
                  <div className="address-book-card__title">{addr.label?.trim() || 'Saved delivery pin'}</div>
                  <div className="muted">{addr.citySlug ? addr.citySlug.replace(/-/g, ' ') : 'Saved location'}</div>
                  <div className="address-book-card__coordinates}>>
                    {Number(addr.lat).toFixed(4)}, {Number(addr.lng).toFixed(4)}
                  </div>
                  <div className="address-book-card__hint">Map pin coordinates</div>
                </div>
                <Button variant="subtle" onClick={() => void removeAddress?.(addr.id)} aria-label={`Remove ${addr.label || 'saved location'}`}>Remove</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </PageContainer>
  );
}
