import { Link } from 'react-router-dom';

export function Footer() {
  return (
    <footer style={{
      background: 'var(--color-surface)',
      borderTop: '1px solid var(--color-border)',
      padding: '2rem 1rem',
      marginTop: '2rem',
    }}>
      <div style={{
        maxWidth: 1200,
        margin: '0 auto',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        gap: '1.5rem',
      }}>
        <div>
          <h4 style={{ margin: '0 0 .5rem', fontSize: '.9rem', fontWeight: 700 }}>Faltu</h4>
          <p className="muted" style={{ fontSize: '.8rem', lineHeight: 1.5 }}>
            Hyperlocal 10-minute delivery. Grocery & restaurants.
          </p>
        </div>
        <div>
          <h4 style={{ margin: '0 0 .5rem', fontSize: '.9rem', fontWeight: 700 }}>Explore</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '.35rem' }}>
            <Link to="/search" style={{ color: 'var(--color-text)', textDecoration: 'none', fontSize: '.8rem' }}>Search</Link>
            <Link to="/orders" style={{ color: 'var(--color-text)', textDecoration: 'none', fontSize: '.8rem' }}>Orders</Link>
            <Link to="/cart" style={{ color: 'var(--color-text)', textDecoration: 'none', fontSize: '.8rem' }}>Cart</Link>
          </div>
        </div>
        <div>
          <h4 style={{ margin: '0 0 .5rem', fontSize: '.9rem', fontWeight: 700 }}>Account</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '.35rem' }}>
            <Link to="/addresses" style={{ color: 'var(--color-text)', textDecoration: 'none', fontSize: '.8rem' }}>Addresses</Link>
            <Link to="/orders" style={{ color: 'var(--color-text)', textDecoration: 'none', fontSize: '.8rem' }}>Order History</Link>
          </div>
        </div>
        <div>
          <h4 style={{ margin: '0 0 .5rem', fontSize: '.9rem', fontWeight: 700 }}>Legal</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '.35rem' }}>
            <span className="muted" style={{ fontSize: '.8rem' }}>Terms of Service</span>
            <span className="muted" style={{ fontSize: '.8rem' }}>Privacy Policy</span>
          </div>
        </div>
      </div>
      <div style={{
        maxWidth: 1200,
        margin: '1.5rem auto 0',
        paddingTop: '1rem',
        borderTop: '1px solid var(--color-border)',
        textAlign: 'center',
      }}>
        <span className="muted" style={{ fontSize: '.75rem' }}>
          © {new Date().getFullYear()} Faltu. All rights reserved.
        </span>
      </div>
    </footer>
  );
}
