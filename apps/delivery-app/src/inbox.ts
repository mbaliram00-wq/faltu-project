/**
 * Inbox / message helpers — dispatch and support messages.
 */

export interface InboxMessage {
  id: string;
  from: 'dispatch' | 'support' | 'system';
  subject: string;
  body: string;
  timestamp: string;
  read: boolean;
}

export function unreadCount(messages: InboxMessage[]): number {
  return messages.filter((m) => !m.read).length;
}

export function sortMessagesByTime(messages: InboxMessage[]): InboxMessage[] {
  return [...messages].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}

export function messagePreview(body: string, maxLen = 80): string {
  const clean = body.replace(/\s+/g, ' ').trim();
  return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1) + '…';
}
