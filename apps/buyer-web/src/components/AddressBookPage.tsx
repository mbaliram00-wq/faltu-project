import { useState } from 'react';
import { useStore } from '../state/store';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { Skeleton } from './ui/Skeleton';
import { PageContainer } from './ui/PageContainer';

export function AddressBookPage() {
  const addressBook = useStore((s) => s.addressBook ?? []);
  const bootLoading = useStore((s) => s.bootLoading ?? false);
  const saveAddress = useStore((s) => s.saveAddress);
  const removeAddress = useStore((s) => s.removeAddress);
  const [adding, setAdding] = useState(false);
  const [lat, setLat] = useState('28.46');
  const [lng, setLng] = useState('77.03');
  const [label, setLabel] = useState('Home');

  if (bootLoading) {
    return <PageContainer narrow><Skeleton /><Skeleton /></PageContainer>;
  }

  return (
    <PageContainer narrow>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <h1 style={{ fontSize: '1.25rem', margin: 0 }}>Saved addresses</h1>
        <Button variant="primary" onClick={() => setAdding((v) => !v)}>{adding ? 'Cancel' : '+ Add'}</Button>
      </div>

      {adding && (
        <form
          className="card"
          style={{ marginBottom: '1rem' }}
          onSubmit={(e) => {
            e.preventDefault();
            void saveAddress?.({ lat: Number(lat), lng: Number(lng), label });
            setAdding(false);
          }}
        >
          <label>Label<input value={label} onChange={(e) => setLabel(e.target.value)} /></label>
          <label>Lat<input value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" /></label>
          <label>Lng<input value={lng} onChange={(e) => setLng(e.target.value)} inputMode="decimal" /></label>
          <Button variant="primary" type="submit">Save</Button>
        </form>
      )}

      {addressBook.length === 0 && !adding ? (
        <EmptyState title="No saved addresses" subtitle="Add an address for faster checkout" action={<Button variant="primary" onClick={() => setAdding(true)}>+ Add</Button>} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '.75rem' }}>
          {addressBook.map((addr) => (
            <Card key={addr.id}>
              <div className="row u-row-between u-m0">
                <div>
                  <div style={{ fontWeight: 600 }}>{addr.label ?? 'Saved address'}</div>
                  <div className="muted" style={{ fontSize: '.8rem' }}>
                    {addr.lat.toFixed(3)}, {addr.lng.toFixed(3)}
                    {addr.citySlug ? ` · ${addr.citySlug}` : ''}
                  </div>
                </div>
                <Button variant="subtle" onClick={() => void removeAddress?.(addr.id)}>Remove</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </PageContainer>
  );
}
