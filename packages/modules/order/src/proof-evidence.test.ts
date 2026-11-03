import { describe, expect, it } from 'vitest';
import { decodeProofImage, sniffProofImageType, MAX_PROOF_IMAGE_BYTES } from './proof-evidence.js';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const webp = Buffer.from('RIFF0000WEBP', 'ascii');

describe('sniffProofImageType', () => {
  it('classifies supported raster bytes and rejects untrusted HTML/SVG payloads', () => {
    expect(sniffProofImageType(jpeg)).toBe('image/jpeg');
    expect(sniffProofImageType(png)).toBe('image/png');
    expect(sniffProofImageType(webp)).toBe('image/webp');
    expect(sniffProofImageType(Buffer.from('<html>unsafe</html>'))).toBeNull();
    expect(sniffProofImageType(Buffer.from('<svg></svg>'))).toBeNull();
  });
});

describe('decodeProofImage', () => {
  it('accepts JPEG, PNG and WebP signatures', () => {
    expect(decodeProofImage(jpeg.toString('base64')).contentType).toBe('image/jpeg');
    expect(decodeProofImage(png.toString('base64'), 'image/png').contentType).toBe('image/png');
    expect(decodeProofImage(webp.toString('base64'), 'image/webp').contentType).toBe('image/webp');
  });
  it('rejects malformed and non-canonical base64', () => {
    expect(() => decodeProofImage('a===')).toThrow();
    expect(() => decodeProofImage('not base64')).toThrow();
    expect(() => decodeProofImage('')).toThrow();
  });
  it('rejects SVG, HTML and arbitrary binary', () => {
    for (const payload of ['<html>unsafe</html>', '<svg></svg>', 'plain text']) {
      expect(() => decodeProofImage(Buffer.from(payload).toString('base64'), 'image/jpeg')).toThrow();
    }
  });
  it('rejects mismatched and unsupported MIME types', () => {
    expect(() => decodeProofImage(jpeg.toString('base64'), 'text/html')).toThrow();
    expect(() => decodeProofImage(png.toString('base64'), 'image/jpeg')).toThrow();
  });
  it('rejects payloads over the decoded 5MB cap', () => {
    const tooLarge = Buffer.alloc(MAX_PROOF_IMAGE_BYTES + 1);
    tooLarge.set([0xff, 0xd8, 0xff]);
    expect(() => decodeProofImage(tooLarge.toString('base64'), 'image/jpeg')).toThrow();
  });
});
