import { badRequest } from '@faltu/utils/error';

export const MAX_PROOF_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PROOF_IMAGE_BASE64_CHARS = Math.ceil(MAX_PROOF_IMAGE_BYTES / 3) * 4;
const CANONICAL_BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export interface DecodedProofImage {
  bytes: Buffer;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
}

function invalidEvidence(message: string): never {
  throw badRequest(message, { code: 'INVALID_EVIDENCE' });
}

export function sniffProofImageType(bytes: Buffer | Uint8Array): DecodedProofImage['contentType'] | null {
  const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

/** Decode canonical image evidence and verify its signature against the declared MIME type. */
export function decodeProofImage(data: unknown, declaredContentType?: unknown): DecodedProofImage {
  if (typeof data !== 'string' || data.length === 0 || data.length > MAX_PROOF_IMAGE_BASE64_CHARS || !CANONICAL_BASE64_RE.test(data)) {
    return invalidEvidence('data must be canonical base64 within the 5MB image limit');
  }
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_PROOF_IMAGE_BYTES || bytes.toString('base64') !== data) {
    return invalidEvidence('evidence is empty, malformed or exceeds 5MB');
  }
  const detected = sniffProofImageType(bytes);
  if (!detected) return invalidEvidence('evidence must be a JPEG, PNG or WebP image');
  const declared = typeof declaredContentType === 'string' && declaredContentType.trim()
    ? declaredContentType.trim().toLowerCase()
    : detected;
  if (declared !== detected) return invalidEvidence('contentType does not match the uploaded image');
  return { bytes, contentType: detected };
}
