// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { ticketPrintHtml } from './ticket-print.js';

const NOW = new Date('2026-10-16T10:05:00.000Z');

describe('ticketPrintHtml', () => {
  it('renders the kitchen ticket: qty × name, veg marker, mods, note, status', () => {
    const html = ticketPrintHtml(
      {
        id: 'abcdef12-3456-7890-abcd-ef1234567890',
        status: 'PAYMENT_CONFIRMED',
        createdAt: '2026-10-16T10:00:00.000Z',
        items: [
          {
            productId: 'p1',
            name: 'Paneer Tikka',
            quantity: 2,
            veg: true,
            customizations: [{ name: 'Spice', value: 'Mild' }],
          },
          { productId: 'p2', name: 'Chicken Roll', quantity: 1, veg: false },
        ],
        deliveryNote: 'Gate 4 — call on arrival',
      },
      { storeName: 'Burger Block', now: NOW },
    );

    expect(html).toContain('Burger Block');
    expect(html).toContain('abcdef12');
    expect(html).toContain('PAYMENT_CONFIRMED');
    expect(html).toContain('<strong>2×</strong> Paneer Tikka');
    expect(html).toContain('Spice: Mild');
    expect(html).toContain('>VEG<');
    expect(html).toContain('>NONVEG<');
    expect(html).toContain('Delivery note:</strong> Gate 4 — call on arrival');
  });

  it('escapes hostile item names and notes', () => {
    const html = ticketPrintHtml(
      {
        id: 'x1',
        status: 'PICKING',
        items: [{ productId: 'p1', name: '<script>alert(1)</script>', quantity: 1 }],
        deliveryNote: '<img src=x onerror=1>',
      },
      { now: NOW },
    );
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=1&gt;');
  });

  it('omits the note block and marks missing item detail', () => {
    const html = ticketPrintHtml({ id: 'y2', status: 'PACKED' }, { now: NOW });
    expect(html).not.toContain('Delivery note');
    expect(html).toContain('No item details on this read');
    expect(html).toContain('Printed ');
  });
});
