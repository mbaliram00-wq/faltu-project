import { describe, expect, it } from 'vitest';
import { decodeProofImage, MAX_PROOF_IMAGE_BYTES } from './proof-evidence.js';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const webp = Buffer.from('RIFF0000WEBP', 'ascii');

describe('decodeProofImage', () => {
  it('accepts JPEG, PNG and WebP signatures and infers an omitted content type', () => {
    expect(decodeProofImage(jpeg.toString('base64'))).toMatchObject({ contentType: 'image/jpeg' });
    expect(decodeProofImage(png.toString('base64'), 'image/png')).toMatchObject({ contentType: 'image/png' });
    expect(decodeProofImage(webp.toString('base64'), 'image/webp')).toMatchObject({ contentType: 'image/webp' });
  });

  it('rejects malformed and non-canonical base64', () => {
    expect(() => decodeProofImage('a===')).toThrow();
    expect(() => decodeProofImage('not base64')).toThrow();
    expect(() => decodeProofImage('')).toThrow();
  });

  it('rejects HTML, SVG and arbitrary binary even when MIME claims an image', () => {
    for (const payload of ['<html>unsafe</html>', '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'plain text']) {
      expect(() => decodeProofImage(Buffer.from(payload).toString('base64'), 'image/jpeg')).toThrow();
    }
  });

  it('rejects unsupported or mismatched content types', () => {
    expect(() => decodeProofImage(jpeg.toString('base64'), 'text/html')).toThrow();
    expect(() => decodeProofImage(png.toString('base64'), 'image/jpeg')).toThrow();
    expect(() => decodeProofImage(jpeg.toString('base64'), 'image/svg+xml')).toThrow();
  });

  it('rejects payloads over the decoded 5MB cap before storage', () => {
    const tooLarge = Buffer.alloc(MAX_PROOF_IMAGE_BYTES + 1);
    tooLarge[0] = 0xff;
    tooLarge[1] = 0xd8;
    tooLarge[2] = 0xff;
    expect(() => decodeProofImage(tooLarge.toString('base64'), 'image/jpeg')).toThrow();
  });
});
