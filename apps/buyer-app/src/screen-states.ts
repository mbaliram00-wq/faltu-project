/**
 * Screen state machine — discriminated union of {loading, ready, empty, error}.
 * Skill requires "loading, error, empty states all handled" per screen.
 * A consumer can switch on `kind` and render the right view-model.
 */

import type { EmptyKind } from './empty-state.js';
import type { ScreenId } from './screens.js';

export type ScreenStateKind = 'loading' | 'ready' | 'empty' | 'error';

export type ScreenState<T> =
  | { kind: 'loading'; screenId: ScreenId; statusText: string }
  | { kind: 'ready'; screenId: ScreenId; data: T; statusText: string }
  | { kind: 'empty'; screenId: ScreenId; emptyKind: EmptyKind; statusText: string }
  | { kind: 'error'; screenId: ScreenId; code: string; message: string; statusText: string };

export function loading<T>(screenId: ScreenId): ScreenState<T> {
  return { kind: 'loading', screenId, statusText: `Loading ${screenId}` };
}

export function ready<T>(screenId: ScreenId, data: T, statusText = 'Ready'): ScreenState<T> {
  return { kind: 'ready', screenId, data, statusText };
}

export function empty<T>(screenId: ScreenId, emptyKind: EmptyKind): ScreenState<T> {
  return { kind: 'empty', screenId, emptyKind, statusText: `Empty: ${emptyKind}` };
}

export function error<T>(screenId: ScreenId, code: string, message: string): ScreenState<T> {
  return { kind: 'error', screenId, code, message, statusText: `Error ${code}: ${message}` };
}

/** Predicate helpers so consumers do not need to discriminate. */
export function isLoading<T>(s: ScreenState<T>): boolean { return s.kind === 'loading'; }
export function isReady<T>(s: ScreenState<T>): boolean { return s.kind === 'ready'; }
export function isEmpty<T>(s: ScreenState<T>): boolean { return s.kind === 'empty'; }
export function isError<T>(s: ScreenState<T>): boolean { return s.kind === 'error'; }
