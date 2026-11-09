// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AddressBookPage } from './AddressBookPage';
import { setState } from '../state/store';

const geolocation = {
  getCurrentPosition: vi.fn(),
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  setState({
    addressBook: [],
    bootLoading: false,
    saveAddress: undefined,
    removeAddress: undefined,
  });
});

describe('buyer-web delivery location UX', () => {
  it('uses blank location state and obtains a valid pin through browser geolocation', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: geolocation,
    });
    geolocation.getCurrentPosition.mockImplementation((success) => {
      success({ coords: { latitude: 25.5941, longitude: 85.1376 } });
    });

    setState({ addressBook: [], bootLoading: false, saveAddress: vi.fn().mockResolvedValue(undefined) });
    render(<AddressBookPage />);
    fireEvent.click(screen.getByRole('button', { name: /add location/i }));
    expect(screen.getByRole('button', { name: 'Save location' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Use current location' }));
    await waitFor(() => expect(screen.getByText(/Pin selected · 25.5941, 85.1376/)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Save location' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Address line'), { target: { value: 'Ward 4, near market' } });
    expect(screen.getByRole('button', { name: 'Save location' })).toBeEnabled();
  });

  it('shows a useful permission error and does not allow saving without a location', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: geolocation,
    });
    geolocation.getCurrentPosition.mockImplementation((_success, failure) => {
      failure({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2 });
    });

    setState({ addressBook: [], bootLoading: false, saveAddress: vi.fn() });
    render(<AddressBookPage />);
    fireEvent.click(screen.getByRole('button', { name: /add location/i }));
    fireEvent.change(screen.getByLabelText('Address line'), { target: { value: 'Near main road' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use current location' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/permission was denied/i);
    expect(screen.getByRole('button', { name: 'Save location' })).toBeDisabled();
  });

  it('stores the label and address line together using the existing pin contract', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: geolocation,
    });
    geolocation.getCurrentPosition.mockImplementation((success) => {
      success({ coords: { latitude: 25.5941, longitude: 85.1376 } });
    });
    const saveAddress = vi.fn().mockResolvedValue(undefined);
    setState({ addressBook: [], bootLoading: false, saveAddress });

    render(<AddressBookPage />);
    fireEvent.click(screen.getByRole('button', { name: /add location/i }));
    fireEvent.change(screen.getByLabelText('Address line'), { target: { value: 'Ward 4, near market' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use current location' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save location' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save location' }));

    await waitFor(() => expect(saveAddress).toHaveBeenCalledWith({
      lat: 25.5941,
      lng: 85.1376,
      label: 'Home — Ward 4, near market',
    }));
  });

  it('keeps coordinates secondary to the saved human-readable location in checkout', async () => {
    const source = await import('./CheckoutPage');
    expect(source.CheckoutPage).toBeTypeOf('function');
    const addressSource = await import('node:fs/promises');
    const text = await addressSource.readFile(new URL('./CheckoutPage.tsx', import.meta.url), 'utf8');
    expect(text).toContain("a.label?.trim() || 'Saved delivery pin'");
    expect(text).toContain('checkout-address-coordinates');
    expect(text).toContain('aria-pressed={selected}');
    expect(text).toContain('selectedCheckoutAddressId');
    expect(text).not.toMatch(/checkout-address-text.*a\.lat\.toFixed/);
  });
});
