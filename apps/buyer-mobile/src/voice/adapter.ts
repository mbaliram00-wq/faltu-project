/**
 * SpeechAdapter — thin seam over expo-speech-recognition so the session
 * reducer never touches the native module directly (unit-testable, and the
 * fake adapter doubles as the E2E/MOCKED lane).
 *
 * Real device: Android SpeechRecognizer (Google service) / iOS SFSpeechRecognizer.
 * No cloud AI service is involved on our side.
 */
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import type {
  ExpoSpeechRecognitionNativeEventMap,
} from 'expo-speech-recognition';
import type { VoiceErrorCode } from './types';

export interface VoiceEvents {
  onStart?: () => void;
  onPartial?: (text: string) => void;
  onFinal?: (text: string, confidence: number) => void;
  onError?: (kind: VoiceErrorCode) => void;
  onEnd?: () => void;
}

export interface SpeechAdapter {
  /** Resolves true when mic (and recognizer) permission is granted. */
  requestPermission(): Promise<boolean>;
  start(lang: string): void;
  /** Graceful stop — waits for a final result. */
  stop(): void;
  /** Hard cancel — suppresses the in-flight utterance. */
  abort(): void;
  subscribe(events: VoiceEvents): () => void;
}

function mapError(code: string): VoiceErrorCode {
  switch (code) {
    case 'no-speech':
    case 'speech-timeout':
    case 'not-allowed':
    case 'language-not-supported':
    case 'network':
    case 'service-not-allowed':
    case 'busy':
    case 'aborted':
      return code;
    case 'client':
    case 'unknown':
      return 'unknown';
    default:
      return 'unknown';
  }
}

export const prodAdapter: SpeechAdapter = {
  async requestPermission() {
    const res = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    return Boolean(res.granted);
  },
  start(lang) {
    ExpoSpeechRecognitionModule.start({
      lang,
      interimResults: true,
      continuous: false,
      maxAlternatives: 1,
    });
  },
  stop() {
    ExpoSpeechRecognitionModule.stop();
  },
  abort() {
    ExpoSpeechRecognitionModule.abort();
  },
  subscribe(events) {
    // ponytail: addListener exists at runtime (expo-modules-core EventEmitter)
    // but the published .d.ts aliases NativeModule as `typeof …`, dropping
    // instance members — cast the listener seam only.
    const mod = ExpoSpeechRecognitionModule as unknown as {
      addListener<K extends keyof ExpoSpeechRecognitionNativeEventMap>(
        name: K,
        cb: (e: ExpoSpeechRecognitionNativeEventMap[K]) => void,
      ): { remove(): void };
    };
    const subs = [
      mod.addListener('start', () => events.onStart?.()),
      mod.addListener('result', (e) => {
        const first = e.results[0];
        if (!first) return;
        if (e.isFinal) events.onFinal?.(first.transcript, first.confidence);
        else events.onPartial?.(first.transcript);
      }),
      mod.addListener('error', (e) => events.onError?.(mapError(e.error))),
      mod.addListener('nomatch', () => events.onError?.('nomatch')),
      mod.addListener('end', () => events.onEnd?.()),
    ];
    return () => {
      for (const s of subs) s.remove();
    };
  },
};

/** Deterministic adapter for unit tests and the dev-build E2E seam. */
export interface FakeSpeechAdapter extends SpeechAdapter {
  emitStart(): void;
  emitPartial(text: string): void;
  emitFinal(text: string, confidence?: number): void;
  emitError(kind: VoiceErrorCode): void;
  emitEnd(): void;
  /** What the session actually asked for — assert permission flow. */
  granted: boolean;
  startedWith?: string;
  running: boolean;
}

export function createFakeAdapter(granted = true): FakeSpeechAdapter {
  let events: VoiceEvents = {};
  return {
    granted,
    running: false,
    async requestPermission() {
      return this.granted;
    },
    start(lang) {
      this.startedWith = lang;
      this.running = true;
      events.onStart?.();
    },
    stop() {
      this.running = false;
    },
    abort() {
      this.running = false;
      events.onError?.('aborted');
    },
    subscribe(next) {
      events = next;
      return () => {
        events = {};
      };
    },
    emitStart() {
      events.onStart?.();
    },
    emitPartial(text) {
      events.onPartial?.(text);
    },
    emitFinal(text, confidence = 1) {
      this.running = false;
      events.onFinal?.(text, confidence);
    },
    emitError(kind) {
      this.running = false;
      events.onError?.(kind);
    },
    emitEnd() {
      events.onEnd?.();
    },
  };
}
