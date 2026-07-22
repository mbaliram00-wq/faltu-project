export interface TransportEvent {
  channel: string;
  event: string;
  data: unknown;
}

export interface Transport {
  connect(userId: string): void;
  subscribe(channel: string): void;
  unsubscribe(channel: string): void;
  onEvent(cb: (event: TransportEvent) => void): void;
  disconnect(): void;
}

// ponytail: WebSocket primary, Firestore fallback. Add Firestore channel when offline-support needed.
export function createClient(wsUrl: string): Transport {
  let ws: WebSocket | null = null;
  const listeners: ((event: TransportEvent) => void)[] = [];

  function connect(uid: string): void {
    ws = new WebSocket(`${wsUrl}?userId=${uid}`);
    ws.onmessage = (msg) => {
      const parsed = JSON.parse(msg.data as string) as TransportEvent;
      for (const cb of listeners) cb(parsed);
    };
  }

  function subscribe(channel: string): void {
    ws?.send(JSON.stringify({ type: 'subscribe', channel }));
  }

  function unsubscribe(channel: string): void {
    ws?.send(JSON.stringify({ type: 'unsubscribe', channel }));
  }

  function onEvent(cb: (event: TransportEvent) => void): void {
    listeners.push(cb);
  }

  function disconnect(): void {
    ws?.close();
    ws = null;
    listeners.length = 0;
  }

  return { connect, subscribe, unsubscribe, onEvent, disconnect };
}
