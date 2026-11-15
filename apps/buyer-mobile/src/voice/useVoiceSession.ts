/**
 * useVoiceSession — voice → search for SearchScreen.
 *
 * Pure reducer first (unit-tested), effects are thin adapter plumbing:
 *   TAP → permission → start → [partial]* → final → commit (setQuery)
 *
 * Partial never commits. Low-confidence finals park for confirm/retry.
 * Cancel/error always land back where typed search still works.
 */
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { prodAdapter, type SpeechAdapter } from './adapter';
import {
  IDLE_VOICE,
  LOW_CONFIDENCE,
  type VoiceErrorCode,
  type VoiceState,
} from './types';
import { logEvent } from '../observability/logger';

export const DEFAULT_VOICE_LANG = 'en-IN';

export type VoiceAction =
  | { type: 'TAP' }
  | { type: 'PERMISSION'; granted: boolean }
  | { type: 'NATIVE_START' }
  | { type: 'PARTIAL'; text: string }
  | { type: 'FINAL'; text: string; confidence: number; requiresReview?: boolean }
  | { type: 'COMMIT_DONE' }
  | { type: 'CONFIRM' }
  | { type: 'RETRY' }
  | { type: 'CANCEL' }
  | { type: 'ERROR'; kind: VoiceErrorCode }
  | { type: 'NATIVE_END' }
  | { type: 'RESET' };

export function voiceReducer(state: VoiceState, action: VoiceAction): VoiceState {
  switch (action.type) {
    case 'TAP':
      if (state.status === 'requesting_permission') return state;
      return { ...IDLE_VOICE, status: 'requesting_permission' };
    case 'PERMISSION':
      if (state.status !== 'requesting_permission') return state;
      return action.granted
        ? { ...state, status: 'starting' }
        : { ...state, status: 'denied' };
    case 'NATIVE_START':
      if (state.status !== 'starting') return state;
      return { ...state, status: 'listening', partial: '' };
    case 'PARTIAL':
      if (state.status !== 'listening') return state;
      return { ...state, partial: action.text };
    case 'FINAL': {
      if (state.status !== 'listening') return state;
      const requiresReview = action.requiresReview ?? false;
      const low = requiresReview || (action.confidence >= 0 && action.confidence < LOW_CONFIDENCE);
      return {
        ...state,
        partial: '',
        finalText: action.text,
        requiresReview,
        status: low ? 'low_confidence' : 'finalizing',
      };
    }
    case 'COMMIT_DONE':
      if (state.status !== 'finalizing') return state;
      return { ...IDLE_VOICE };
    case 'CONFIRM':
      if (state.status !== 'low_confidence') return state;
      return { ...state, status: 'finalizing' };
    case 'RETRY':
      if (state.status !== 'low_confidence') return state;
      return { ...state, status: 'starting', partial: '', finalText: '' };
    case 'CANCEL':
      if (state.status === 'idle' || state.status === 'cancelled') return state;
      return { ...state, status: 'cancelled', partial: '' };
    case 'ERROR':
      if (action.kind === 'aborted') {
        return state.status === 'idle'
          ? state
          : { ...state, status: 'cancelled', partial: '' };
      }
      if (
        state.status === 'idle' ||
        state.status === 'cancelled' ||
        // Parked/finalizing already made the transcript decision — the native
        // recognizer often emits a trailing no-speech/end error right after
        // delivering a final, which must not hijack the human decision.
        state.status === 'low_confidence' ||
        state.status === 'finalizing'
      ) {
        return state;
      }
      if (action.kind === 'not-allowed') {
        return { ...state, status: 'denied', partial: '' };
      }
      return { ...state, status: 'error', partial: '', errorKind: action.kind };
    case 'NATIVE_END':
      // Final usually precedes end; end-without-final while still listening
      // means the utterance produced nothing.
      if (state.status !== 'listening') return state;
      return { ...state, status: 'error', partial: '', errorKind: 'no-speech' };
    case 'RESET':
      return { ...IDLE_VOICE };
    default:
      return state;
  }
}

export interface UseVoiceSessionOptions {
  adapter?: SpeechAdapter;
  lang?: string;
  /** Park every final transcript for confirmation, regardless of ASR confidence. */
  confirmBeforeCommit?: boolean;
  /** Commit the accepted transcript (SearchScreen: setQuery + recents). */
  onCommit: (text: string) => void;
}

export function useVoiceSession(opts: UseVoiceSessionOptions) {
  const adapter = opts.adapter ?? prodAdapter;
  const lang = opts.lang ?? DEFAULT_VOICE_LANG;
  const confirmBeforeCommit = opts.confirmBeforeCommit ?? false;
  const onCommitRef = useRef(opts.onCommit);
  onCommitRef.current = opts.onCommit;

  const [state, dispatch] = useReducer(voiceReducer, IDLE_VOICE);
  const startedAtRef = useRef(0);

  useEffect(() => {
    return adapter.subscribe({
      onStart: () => dispatch({ type: 'NATIVE_START' }),
      onPartial: (text) => dispatch({ type: 'PARTIAL', text }),
      onFinal: (text, confidence) => {
        logEvent('voice.final', { lang, confidence });
        dispatch({ type: 'FINAL', text, confidence, requiresReview: confirmBeforeCommit });
      },
      onError: (kind) => {
        if (kind !== 'aborted') logEvent('voice.error', { kind });
        dispatch({ type: 'ERROR', kind });
      },
      onEnd: () => dispatch({ type: 'NATIVE_END' }),
    });
  }, [adapter, lang, confirmBeforeCommit]);

  // Permission gate.
  useEffect(() => {
    if (state.status !== 'requesting_permission') return;
    let alive = true;
    void adapter.requestPermission().then((granted) => {
      if (!alive) return;
      if (!granted) logEvent('voice.error', { kind: 'not-allowed' });
      dispatch({ type: 'PERMISSION', granted });
    });
    return () => {
      alive = false;
    };
  }, [state.status, adapter]);

  // Kick the recognizer.
  useEffect(() => {
    if (state.status !== 'starting') return;
    try {
      startedAtRef.current = Date.now();
      adapter.start(lang);
      logEvent('voice.start', { lang });
    } catch (err) {
      logEvent('voice.error', { kind: 'start_failed' });
      dispatch({ type: 'ERROR', kind: 'unknown' });
    }
  }, [state.status, adapter, lang]);

  // Accepted final → commit transcript into typed search.
  useEffect(() => {
    if (state.status !== 'finalizing') return;
    onCommitRef.current(state.finalText);
    logEvent('voice.success', {
      lang,
      ms: startedAtRef.current ? Date.now() - startedAtRef.current : 0,
    });
    dispatch({ type: 'COMMIT_DONE' });
  }, [state.status, state.finalText, lang]);

  const start = useCallback(() => dispatch({ type: 'TAP' }), []);
  const cancel = useCallback(() => {
    logEvent('voice.cancel', {});
    try {
      adapter.abort();
    } catch {
      /* adapter already stopped */
    }
    dispatch({ type: 'CANCEL' });
  }, [adapter]);
  const confirm = useCallback(() => dispatch({ type: 'CONFIRM' }), []);
  const retry = useCallback(() => dispatch({ type: 'RETRY' }), []);
  const reset = useCallback(() => dispatch({ type: 'RESET' }), []);
  /** Raw action sender — dev-build E2E seam for transcript lifecycle states. */
  const send = useCallback((action: VoiceAction) => dispatch(action), []);

  return { state, start, cancel, confirm, retry, reset, send };
}

export { createFakeAdapter } from './adapter';
