/**
 * Foreground order ringer (P2) — expo-audio loop, never throws into the app.
 * Not a notification channel: silent mode, backgrounding or OS audio focus
 * simply stop it. The durable background path is FCM push (src/push.ts).
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

let sound: AudioPlayer | null = null;
let creating: Promise<AudioPlayer | null> | null = null;
let ringing = false;

async function waitUntilLoaded(player: AudioPlayer): Promise<void> {
  if (player.isLoaded) return;

  await new Promise<void>((resolve, reject) => {
    let subscription: { remove: () => void } | null = null;
    const finish = (error?: Error) => {
      subscription?.remove();
      if (error) reject(error);
      else resolve();
    };

    subscription = player.addListener('playbackStatusUpdate', (status) => {
      if (status.isLoaded) finish();
      else if (status.error) finish(new Error(status.error));
    });

    // Close the small race between the initial isLoaded check and listener
    // registration without leaving a listener attached.
    if (player.isLoaded) finish();
  });
}

async function ensureSound(): Promise<AudioPlayer | null> {
  if (sound) return sound;
  if (!creating) {
    creating = (async () => {
      let created: AudioPlayer | null = null;
      try {
        await setAudioModeAsync({ playsInSilentMode: true });
        created = createAudioPlayer(require('../assets/order-alert.wav'));
        created.loop = true;
        created.volume = 1;
        await waitUntilLoaded(created);
        sound = created;
        return sound;
      } catch {
        created?.remove();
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
    const player = await ensureSound();
    if (!player || ringing) return;
    ringing = true;
    await player.seekTo(0);
    if (!ringing) return; // silence() may have been called during the seek
    player.play();
  } catch {
    ringing = false;
  }
}

/** Stop the loop. Idempotent while already silent. */
export async function silence(): Promise<void> {
  ringing = false;
  try {
    sound?.pause();
  } catch {
    /* audio teardown must never crash the board */
  }
}
