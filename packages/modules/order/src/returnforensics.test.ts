import { describe, it, expect, vi } from 'vitest';
import {
  parseReturnVerdict,
  returnsPhotoVerdict,
  saveReturnPhotoVerdict,
  clearReturnPhotoMemory,
  UNVERIFIABLE,
  RETURN_PHOTO_PROMPT,
} from './returnforensics.js';

const photoUrl = 'https://cdn.faltu.app/images/abc';

describe('parseReturnVerdict', () => {
  it('parses a bare JSON object', () => {
    expect(parseReturnVerdict('{"verdict":"genuine","confidence":0.9,"reason":"sealed box"}')).toEqual({
      verdict: 'genuine',
      confidence: 0.9,
      reason: 'sealed box',
    });
  });

  it('extracts JSON from prose fences', () => {
    const text =
      'Here is my analysis:\n```json\n{"verdict":"fake_claim","confidence":0.75,"reason":"edited shadows"}\n```\nHope this helps.';
    expect(parseReturnVerdict(text)).toEqual({
      verdict: 'fake_claim',
      confidence: 0.75,
      reason: 'edited shadows',
    });
  });

  it('rejects unknown verdict / bad confidence / missing reason', () => {
    expect(parseReturnVerdict('{"verdict":"unknown","confidence":0.5,"reason":"x"}')).toBeNull();
    expect(parseReturnVerdict('{"verdict":"genuine","confidence":2,"reason":"x"}')).toBeNull();
    expect(parseReturnVerdict('{"verdict":"genuine","confidence":0.5}')).toBeNull();
    expect(parseReturnVerdict('not json')).toBeNull();
    expect(parseReturnVerdict('')).toBeNull();
  });
});

describe('returnsPhotoVerdict', () => {
  it('returns parsed verdict when vision seam responds', async () => {
    const vision = vi.fn(async () => '{"verdict":"used_damaged","confidence":0.6,"reason":"worn sole"}');
    const verdict = await returnsPhotoVerdict(photoUrl, { vision });
    expect(verdict).toEqual({
      verdict: 'used_damaged',
      confidence: 0.6,
      reason: 'worn sole',
    });
    expect(vision).toHaveBeenCalledWith(RETURN_PHOTO_PROMPT, photoUrl);
  });

  it('unverifiable when vision throws', async () => {
    const vision = vi.fn(async () => {
      throw new Error('model down');
    });
    const verdict = await returnsPhotoVerdict(photoUrl, { vision });
    expect(verdict).toEqual(UNVERIFIABLE);
  });

  it('unverifiable when vision output is unparsable', async () => {
    const vision = vi.fn(async () => 'I am unsure about this photo.');
    expect(await returnsPhotoVerdict(photoUrl, { vision })).toEqual(UNVERIFIABLE);
  });

  it('unverifiable when no vision seam', async () => {
    expect(await returnsPhotoVerdict(photoUrl, {})).toEqual(UNVERIFIABLE);
    expect(await returnsPhotoVerdict(photoUrl)).toEqual(UNVERIFIABLE);
  });
});

describe('saveReturnPhotoVerdict', () => {
  it('persists to kv and survives across calls', async () => {
    clearReturnPhotoMemory();
    const kv = {
      get: vi.fn(async () => null),
      set: vi.fn(async () => undefined),
    };
    const verdict = { verdict: 'genuine' as const, confidence: 0.8, reason: 'ok' };
    await saveReturnPhotoVerdict('order-1', verdict, kv);
    expect(kv.set).toHaveBeenCalledWith(
      'werone:returnphoto:order-1',
      JSON.stringify(verdict),
      30 * 24 * 60 * 60,
    );
  });

  it('kv throw does not fail persistence (memory holds)', async () => {
    clearReturnPhotoMemory();
    const kv = {
      get: vi.fn(async () => null),
      set: vi.fn(async () => {
        throw new Error('redis down');
      }),
    };
    await expect(
      saveReturnPhotoVerdict('order-2', UNVERIFIABLE, kv),
    ).resolves.toEqual(UNVERIFIABLE);
  });
});