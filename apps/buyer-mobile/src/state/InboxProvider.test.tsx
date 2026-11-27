import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: { token: 'account-a' },
  loadInbox: vi.fn(),
}));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('../hooks/useBuyerApi', () => ({ useBuyerApi: () => ({ loadInbox: mocks.loadInbox }) }));

import { InboxProvider, useInbox, type InboxContextValue } from './InboxProvider';

const notice = (id: string, read = false) => ({
  id, userId: 'synthetic', title: id, body: '', type: 'order',
  createdAt: '2026-11-26T00:00:00Z', read, data: {},
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

let snapshot: InboxContextValue;
function Probe() {
  snapshot = useInbox();
  return null;
}
const tree = () => <InboxProvider><Probe /></InboxProvider>;

beforeEach(() => {
  mocks.auth.token = 'account-a';
  mocks.loadInbox.mockReset();
});
afterEach(cleanup);

describe('InboxProvider account scope', () => {
  it('clears unread badges and private rows on sign-out without a new request', async () => {
    mocks.loadInbox.mockResolvedValue([notice('private')]);
    const ui = render(tree());
    await waitFor(() => expect(snapshot.unreadCount).toBe(1));
    mocks.auth.token = '';
    ui.rerender(tree());
    expect(snapshot.notifications).toEqual([]);
    expect(snapshot.unreadCount).toBe(0);
    await act(async () => { await snapshot.refresh(); });
    expect(mocks.loadInbox).toHaveBeenCalledTimes(1);
  });

  it('ignores an old account response after a new account loads', async () => {
    const old = deferred<ReturnType<typeof notice>[]>();
    mocks.loadInbox.mockReturnValueOnce(old.promise).mockResolvedValueOnce([notice('new', true)]);
    const ui = render(tree());
    await waitFor(() => expect(mocks.loadInbox).toHaveBeenCalledTimes(1));
    mocks.auth.token = 'account-b';
    ui.rerender(tree());
    await waitFor(() => expect(snapshot.notifications.map((n) => n.id)).toEqual(['new']));
    await act(async () => { old.resolve([notice('old')]); });
    expect(snapshot.notifications.map((n) => n.id)).toEqual(['new']);
    expect(snapshot.unreadCount).toBe(0);
  });

  it('ignores a late failure from a retired session', async () => {
    const old = deferred<ReturnType<typeof notice>[]>();
    mocks.loadInbox.mockReturnValueOnce(old.promise).mockResolvedValueOnce([notice('new')]);
    const ui = render(tree());
    await waitFor(() => expect(mocks.loadInbox).toHaveBeenCalledTimes(1));
    mocks.auth.token = 'account-b';
    ui.rerender(tree());
    await waitFor(() => expect(snapshot.unreadCount).toBe(1));
    await act(async () => { old.reject(Object.assign(new Error('denied'), { status: 401 })); });
    expect(snapshot.notifications.map((n) => n.id)).toEqual(['new']);
  });

  it.each([401, 403])('clears private rows and unread badges after HTTP %s', async (status) => {
    mocks.loadInbox.mockResolvedValueOnce([notice('private')]);
    render(tree());
    await waitFor(() => expect(snapshot.unreadCount).toBe(1));
    mocks.loadInbox.mockRejectedValueOnce(Object.assign(new Error('denied'), { status }));
    await act(async () => { await snapshot.refresh(); });
    expect(snapshot.notifications).toEqual([]);
    expect(snapshot.unreadCount).toBe(0);
    mocks.loadInbox.mockResolvedValueOnce([notice('recovered')]);
    await act(async () => { await snapshot.refresh(); });
    expect(snapshot.notifications.map((n) => n.id)).toEqual(['recovered']);
    expect(snapshot.unreadCount).toBe(1);
  });

  it('coalesces overlapping reads and preserves confirmed rows on refresh failure', async () => {
    const initial = deferred<ReturnType<typeof notice>[]>();
    mocks.loadInbox.mockReturnValueOnce(initial.promise);
    render(tree());
    await waitFor(() => expect(mocks.loadInbox).toHaveBeenCalledTimes(1));
    const a = snapshot.refresh();
    const b = snapshot.refresh();
    expect(a).toBe(b);
    await act(async () => { initial.resolve([notice('confirmed'), notice('read', true)]); await a; });
    expect(snapshot.unreadCount).toBe(1);
    mocks.loadInbox.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { await snapshot.refresh(); });
    expect(snapshot.notifications).toHaveLength(2);
    expect(snapshot.unreadCount).toBe(1);
    mocks.loadInbox.mockResolvedValueOnce([]);
    await act(async () => { await snapshot.refresh(); });
    expect(snapshot.notifications).toEqual([]);
    expect(snapshot.unreadCount).toBe(0);
  });
});
