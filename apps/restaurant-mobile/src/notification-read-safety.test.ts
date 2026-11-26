import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('restaurant notification read lifecycle wiring', () => {
  it('scopes results and errors to the latest read and current session', () => {
    const start = source.indexOf('const openNotifications = useCallback(async () => {');
    const end = source.indexOf('const markAllNotificationsRead', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toContain('requestId === notificationReadId.current');
    expect(body).toContain('generation === authGenerationRef.current');
    expect(body).toContain('if (!isCurrentSession()) return;\n      setNotifications(rows);');
    expect(body).toContain('if (isCurrentSession() && unread) setUnreadCount(unread.unread);');
    expect(body).toContain('if (isCurrentSession()) setNotifBusy(false);');
    expect(body).not.toContain('setNotifications([])');
  });
});
