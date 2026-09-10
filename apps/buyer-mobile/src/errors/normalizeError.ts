export interface AppError {
  code: string;
  message: string;
  retryable: boolean;
  cause?: unknown;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export function normalizeError(e: unknown): AppError {
  if (isObject(e) && typeof e.message === 'string' && 'code' in e) {
    return {
      code: String((e as Record<string, unknown>).code),
      message: String(e.message),
      retryable: Boolean((e as Record<string, unknown>).retryable),
      cause: (e as Record<string, unknown>).cause,
    };
  }
  if (e instanceof Error) {
    const msg = e.message.toLowerCase();
    const retryable =
      msg.includes('network') ||
      msg.includes('timeout') ||
      msg.includes('econnrefused') ||
      msg.includes('enotfound') ||
      msg.includes('503') ||
      msg.includes('502') ||
      msg.includes('429');
    return { code: 'UNKNOWN', message: e.message, retryable, cause: e };
  }
  return { code: 'UNKNOWN', message: String(e), retryable: false };
}

export function errorMessage(e: unknown): string {
  return normalizeError(e).message;
}
