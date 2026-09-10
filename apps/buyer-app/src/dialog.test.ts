import { describe, it, expect } from 'vitest';
import { dialog } from './dialog.js';

describe('dialog', () => {
  it('returns a modal dialog with title + body ids', () => {
    const d = dialog({
      id: 'signout',
      title: 'Sign out?',
      body: 'You will need to sign in again.',
      actions: [{ label: 'Cancel', kind: 'secondary' }, { label: 'Sign out', kind: 'destructive' }],
    });
    expect(d.modal).toBe(true);
    expect(d.titleId).toBe('signout-title');
    expect(d.bodyId).toBe('signout-body');
  });

  it('default focus points at the primary action', () => {
    const d = dialog({
      id: 'x',
      title: 't',
      body: 'b',
      actions: [{ label: 'Cancel', kind: 'secondary' }, { label: 'OK', kind: 'primary' }],
    });
    expect(d.defaultFocusId).toBe('dlg-primary');
  });

  it('rejects empty titles', () => {
    expect(() =>
      dialog({ id: 'x', title: '', body: 'b', actions: [{ label: 'OK', kind: 'primary' }] })
    ).toThrow();
  });

  it('rejects dialogs with no actions', () => {
    expect(() => dialog({ id: 'x', title: 't', body: 'b', actions: [] })).toThrow();
  });

  it('rejects dialogs with more than 2 actions (forces the consumer to simplify)', () => {
    expect(() =>
      dialog({
        id: 'x',
        title: 't',
        body: 'b',
        actions: [
          { label: 'a', kind: 'primary' },
          { label: 'b', kind: 'secondary' },
          { label: 'c', kind: 'destructive' },
        ],
      })
    ).toThrow();
  });

  it('statusText is stable copy for screen readers', () => {
    const d = dialog({
      id: 'x',
      title: 'Reset cart?',
      body: 'Items will be removed.',
      actions: [{ label: 'OK', kind: 'primary' }],
    });
    expect(d.statusText).toBe('Dialog: Reset cart?');
  });
});
