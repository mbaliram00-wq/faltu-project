// @vitest-environment jsdom
/**
 * Voice session: pure reducer transitions + hook wiring against the fake
 * adapter (MOCKED lane — real-device ASR is verified separately).
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

// The native module pulls Expo runtime that vitest can't load; these tests
// exercise the reducer + hook against the fake adapter only.
vi.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    start: vi.fn(),
    stop: vi.fn(),
    abort: vi.fn(),
    requestPermissionsAsync: vi.fn(async () => ({ granted: true })),
    addListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

import { voiceReducer, useVoiceSession } from './useVoiceSession';
import { createFakeAdapter } from './adapter';
import { IDLE_VOICE, type VoiceState } from './types';

const listening: VoiceState = { ...IDLE_VOICE, status: 'listening' };

describe('voiceReducer', () => {
  it('walks the happy path: tap → permission → start → final → commit', () => {
    let s = voiceReducer(IDLE_VOICE, { type: 'TAP' });
    expect(s.status).toBe('requesting_permission');
    s = voiceReducer(s, { type: 'PERMISSION', granted: true });
    expect(s.status).toBe('starting');
    s = voiceReducer(s, { type: 'NATIVE_START' });
    expect(s.status).toBe('listening');
    s = voiceReducer(s, { type: 'PARTIAL', text: 'but' });
    expect(s.status).toBe('listening');
    expect(s.partial).toBe('but');
    s = voiceReducer(s, { type: 'FINAL', text: 'butter', confidence: 0.9 });
    expect(s.status).toBe('finalizing');
    expect(s.partial).toBe('');
    expect(s.finalText).toBe('butter');
    s = voiceReducer(s, { type: 'COMMIT_DONE' });
    expect(s).toEqual(IDLE_VOICE);
  });

  it('parks low-confidence finals instead of submitting', () => {
    let s = voiceReducer(listening, {
      type: 'FINAL',
      text: 'blurr',
      confidence: 0.2,
    });
    expect(s.status).toBe('low_confidence');
    expect(s.finalText).toBe('blurr');
    s = voiceReducer(s, { type: 'CONFIRM' });
    expect(s.status).toBe('finalizing');
  });

  it('treats unavailable confidence (-1) as normal', () => {
    const s = voiceReducer(listening, {
      type: 'FINAL',
      text: 'milk',
      confidence: -1,
    });
    expect(s.status).toBe('finalizing');
  });

  it('maps granted=false to denied', () => {
    let s = voiceReducer(IDLE_VOICE, { type: 'TAP' });
    s = voiceReducer(s, { type: 'PERMISSION', granted: false });
    expect(s.status).toBe('denied');
  });

  it('maps not-allowed errors to denied regardless of status', () => {
    const s = voiceReducer(listening, { type: 'ERROR', kind: 'not-allowed' });
    expect(s.status).toBe('denied');
  });

  it('keeps error kind for retry copy', () => {
    const s = voiceReducer(listening, { type: 'ERROR', kind: 'no-speech' });
    expect(s.status).toBe('error');
    expect(s.errorKind).toBe('no-speech');
  });

  it('aborted errors and cancel both land on cancelled', () => {
    let s = voiceReducer(listening, { type: 'CANCEL' });
    expect(s.status).toBe('cancelled');
    s = voiceReducer(listening, { type: 'ERROR', kind: 'aborted' });
    expect(s.status).toBe('cancelled');
    // Late aborted error after idle must not resurrect state.
    s = voiceReducer(IDLE_VOICE, { type: 'ERROR', kind: 'aborted' });
    expect(s).toEqual(IDLE_VOICE);
  });

  it('end-without-final while listening is a no-speech error', () => {
    const s = voiceReducer(listening, { type: 'NATIVE_END' });
    expect(s.status).toBe('error');
    expect(s.errorKind).toBe('no-speech');
  });

  it('ignores transcript events outside listening', () => {
    const s = voiceReducer(IDLE_VOICE, { type: 'FINAL', text: 'milk', confidence: 1 });
    expect(s).toEqual(IDLE_VOICE);
  });

  it('retry clears the parked transcript and restarts', () => {
    let s = voiceReducer(listening, {
      type: 'FINAL',
      text: 'blurr',
      confidence: 0.1,
    });
    s = voiceReducer(s, { type: 'RETRY' });
    expect(s.status).toBe('starting');
    expect(s.finalText).toBe('');
  });

  it('late native errors never hijack a parked or committing transcript', () => {
    // Real recognizers emit a trailing no-speech/end error right after
    // delivering a final — the human confirm/retry decision must survive it.
    let s = voiceReducer(listening, {
      type: 'FINAL',
      text: 'blurr',
      confidence: 0.2,
    });
    expect(s.status).toBe('low_confidence');
    s = voiceReducer(s, { type: 'ERROR', kind: 'no-speech' });
    expect(s.status).toBe('low_confidence');
    expect(s.finalText).toBe('blurr');
    s = voiceReducer(s, { type: 'CONFIRM' });
    expect(s.status).toBe('finalizing');
    s = voiceReducer(s, { type: 'ERROR', kind: 'no-speech' });
    expect(s.status).toBe('finalizing');
    s = voiceReducer(s, { type: 'NATIVE_END' });
    expect(s.status).toBe('finalizing');
  });
});

describe('useVoiceSession (fake adapter)', () => {
  it('grants permission, starts, and commits a confident final', async () => {
    const fake = createFakeAdapter(true);
    const onCommit = vi.fn();
    const { result } = renderHook(() =>
      useVoiceSession({ adapter: fake, onCommit }),
    );

    act(() => result.current.start());
    await waitFor(() => expect(result.current.state.status).toBe('listening'));
    expect(fake.startedWith).toBe('en-IN');

    act(() => fake.emitPartial('but'));
    expect(result.current.state.partial).toBe('but');

    act(() => fake.emitFinal('butter 500ml', 0.9));
    await waitFor(() => expect(onCommit).toHaveBeenCalledWith('butter 500ml'));
    await waitFor(() => expect(result.current.state.status).toBe('idle'));
  });

  it('never commits a low-confidence final without confirm', async () => {
    const fake = createFakeAdapter(true);
    const onCommit = vi.fn();
    const { result } = renderHook(() =>
      useVoiceSession({ adapter: fake, onCommit }),
    );

    act(() => result.current.start());
    await waitFor(() => expect(result.current.state.status).toBe('listening'));
    act(() => fake.emitFinal('blurr', 0.2));

    expect(result.current.state.status).toBe('low_confidence');
    expect(onCommit).not.toHaveBeenCalled();

    act(() => result.current.confirm());
    await waitFor(() => expect(onCommit).toHaveBeenCalledWith('blurr'));
  });

  it('requires Bhojpuri transcript review even when Hindi recognizer confidence is high', async () => {
    const fake = createFakeAdapter(true);
    const onCommit = vi.fn();
    const { result } = renderHook(() =>
      useVoiceSession({
        adapter: fake,
        lang: 'hi-IN',
        confirmBeforeCommit: true,
        onCommit,
      }),
    );

    act(() => result.current.start());
    await waitFor(() => expect(result.current.state.status).toBe('listening'));
    act(() => fake.emitFinal('लिट्टी चोखा', 0.99));

    expect(result.current.state.status).toBe('low_confidence');
    expect(result.current.state.requiresReview).toBe(true);
    expect(onCommit).not.toHaveBeenCalled();

    act(() => result.current.confirm());
    await waitFor(() => expect(onCommit).toHaveBeenCalledWith('लिट्टी चोखा'));
  });

  it('denies when permission is refused (no start attempted)', async () => {
    const fake = createFakeAdapter(false);
    const onCommit = vi.fn();
    const { result } = renderHook(() =>
      useVoiceSession({ adapter: fake, onCommit }),
    );

    act(() => result.current.start());
    await waitFor(() => expect(result.current.state.status).toBe('denied'));
    expect(fake.startedWith).toBeUndefined();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('cancel aborts the adapter and parks the session', async () => {
    const fake = createFakeAdapter(true);
    const onCommit = vi.fn();
    const { result } = renderHook(() =>
      useVoiceSession({ adapter: fake, onCommit }),
    );

    act(() => result.current.start());
    await waitFor(() => expect(result.current.state.status).toBe('listening'));
    act(() => result.current.cancel());
    expect(result.current.state.status).toBe('cancelled');
    expect(fake.running).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
