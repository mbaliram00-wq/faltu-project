/**
 * Foreground order ringer (P2) — expo-audio loop, never throws into the app.
 * Not a notification channel: silent mode, backgrounding or OS audio focus
 * simply stop it. The durable background path is FCM push (src/push.ts).
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

let player: AudioPlayer | null = null;
let creating: Promise<AudioPlayer | null> | null = null;
let ringing = false;
let requestId = 0;

async function ensurePlayer(): Promise<AudioPlayer | null> {
  if (player) return player;
  if (!creating) {
    creating = (async () => {
      try {
        await setAudioModeAsync({ playsInSilentMode: true });
        const created = createAudioPlayer(require('../assets/order-alert.wav'));
        created.loop = true;
        created.volume = 1;
        player = created;
        return player;
      } catch {
        return null; // device has no audio path — board still works
      } finally {
        creating = null;
      }
    })();
  }
  return creating;
}

/** Start the loop. Idempotent while already ringing. */
export async function ring(): Promise<void> {
  if (ringing) return;
  const request = ++requestId;
  try {
    const current = await ensurePlayer();
    if (!current || request !== requestId || ringing) return;
    ringing = true;
    await current.seekTo(0);
    if (request !== requestId) {
      ringing = false;
      return;
    }
    current.play();
  } catch {
    ringing = false;
  }
}

/** Stop the loop. Idempotent while already silent. */
export async function silence(): Promise<void> {
  ringing = false;
  requestId += 1;
  try {
    player?.pause();
    await player?.seekTo(0);
  } catch {
    /* audio teardown must never crash the board */
  }
}
