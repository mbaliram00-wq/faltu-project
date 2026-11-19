import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ThemeProvider } from './components/ui/ThemeProvider';
import { ServiceProvider } from './components/ui/ServiceProvider';
import { LocaleProvider } from './components/ui/LocaleProvider';
import { Bootstrap } from './components/Bootstrap';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ModalHost } from './components/ModalHost';
import { ToastHost } from './components/ToastHost';
import { FloatingCartBar } from './components/FloatingCartBar';
import { Footer } from './components/Footer';
import { NavBar } from './components/NavBar';

const HomePage = lazy(() => import('./components/HomePage').then((m) => ({ default: m.HomePage })));
const CartPage = lazy(() => import('./components/CartPage').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./components/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const SearchPage = lazy(() => import('./components/SearchPage').then((m) => ({ default: m.SearchPage })));
const StoreDetailPage = lazy(() => import('./components/StoreDetailPage').then((m) => ({ default: m.StoreDetailPage })));
const OrderHistoryPage = lazy(() => import('./components/OrderHistoryPage').then((m) => ({ default: m.OrderHistoryPage })));
const OrderTrackingPage = lazy(() => import('./components/OrderTrackingPage').then((m) => ({ default: m.OrderTrackingPage })));
const AddressBookPage = lazy(() => import('./components/AddressBookPage').then((m) => ({ default: m.AddressBookPage })));
const LoginPage = lazy(() => import('./components/LoginPage').then((m) => ({ default: m.LoginPage })));

const Loading = () => <div style={{ padding: '2rem', textAlign: 'center' }}>Loading…</div>;

export function App() {
  return (
    <ThemeProvider>
      <LocaleProvider>
      <ServiceProvider>
        <BrowserRouter>
          <Bootstrap>
            <NavBar />
            <ErrorBoundary>
              <Suspense fallback={<Loading />}>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/cart" element={<CartPage />} />
                  <Route path="/checkout" element={<CheckoutPage />} />
                  <Route path="/search" element={<SearchPage />} />
                  <Route path="/store/:storeId" element={<StoreDetailPage />} />
                  <Route path="/orders/:orderId" element={<OrderTrackingPage />} />
                  <Route path="/orders" element={<OrderHistoryPage />} />
                  <Route path="/addresses" element={<AddressBookPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="*" element={<HomePage />} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
            <FloatingCartBar />
            <Footer />
            <ModalHost />
            <ToastHost />
          </Bootstrap>
        </BrowserRouter>
      </ServiceProvider>
      </LocaleProvider>
    </ThemeProvider>
  );
}
