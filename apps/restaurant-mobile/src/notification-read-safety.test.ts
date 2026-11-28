import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('restaurant notification read lifecycle wiring', () => {
  it('scopes results and errors to the latest read and current session', () => {
    const start = source.indexOf('const openNotifications = useCallback(async (show = true) => {');
    const end = source.indexOf('const mutateNotificationRead', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toContain('requestId === notificationReadId.current');
    expect(body).toContain('generation === authGenerationRef.current');
    expect(body).toContain('if (!isCurrentSession()) return;\n      setNotifications(rows);');
    expect(body).toContain('if (isCurrentSession() && countId === notificationCountId.current && unread) setUnreadCount(unread.unread);');
    expect(body).toContain('if (isCurrentSession()) setNotifBusy(false);');
    expect(body).not.toContain('setNotifications([])');
  });
});

describe('restaurant notification mutation lifecycle wiring', () => {
  it('serializes mutations, invalidates old reads and reconciles from the server', () => {
    const start = source.indexOf('const mutateNotificationRead = useCallback');
    const end = source.indexOf('const markAllNotificationsRead', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toContain('notificationWrite.current?.generation === generation');
    expect(body).toContain('notificationReadId.current += 1');
    expect(body).toContain('notificationCountId.current += 1');
    expect(body).toContain('notificationWrite.current === owner');
    expect(body).toContain('await openNotifications(false)');
    expect(body).not.toContain('setUnreadCount(0)');
    expect(body).not.toContain('setUnreadCount((c)');
  });
});
