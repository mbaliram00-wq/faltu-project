/**
 * Foreground order ringer (P2) — expo-av loop, never throws into the app.
 * Not a notification channel: silent mode, backgrounding or OS audio focus
 * simply stop it. The durable background path is FCM push (src/push.ts).
 */
import { Audio } from 'expo-av';

let sound: Audio.Sound | null = null;
let creating: Promise<Audio.Sound | null> | null = null;
let ringing = false;

async function ensureSound(): Promise<Audio.Sound | null> {
  if (sound) return sound;
  if (!creating) {
    creating = (async () => {
      try {
        await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
        const created = await Audio.Sound.createAsync(require('../assets/order-alert.wav'), {
          isLooping: true,
          volume: 1,
        });
        sound = created.sound;
        return sound;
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
  try {
    const s = await ensureSound();
    if (!s || ringing) return;
    ringing = true;
    await s.replayAsync();
  } catch {
    ringing = false;
  }
}

/** Stop the loop. Idempotent while already silent. */
export async function silence(): Promise<void> {
  ringing = false;
  try {
    await sound?.pauseAsync();
  } catch {
    /* audio teardown must never crash the board */
  }
}
