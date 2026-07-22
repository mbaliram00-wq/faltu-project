export interface WsMessage {
  type: 'subscribe' | 'unsubscribe' | 'event';
  channel?: string;
  event?: string;
  data?: unknown;
}

export interface WsEvent {
  channel: string;
  event: string;
  data: unknown;
}
