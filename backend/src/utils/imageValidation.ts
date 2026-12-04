import crypto from 'node:crypto';
import { BadRequestError } from './errors.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ValidatedImage {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
  extension: 'jpg' | 'png';
  filename: string;
}

function isJpeg(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isPng(buf: Buffer): boolean {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < sig.length) return false;
  return sig.every((byte, idx) => buf[idx] === byte);
}

/**
 * Strips EXIF / comment / metadata segments from a JPEG buffer.
 */
function stripJpegExif(buf: Buffer): Buffer {
  const chunks: Buffer[] = [buf.subarray(0, 2)]; // SOI 0xFFD8
  let offset = 2;

  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) {
      // Unexpected framing; return remaining bytes safely
      chunks.push(buf.subarray(offset));
      break;
    }

    const marker = buf[offset + 1];
    // Start of Scan (0xDA) or EOI (0xD9): copy rest of image entropy stream verbatim
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buf.subarray(offset));
      break;
    }

    // Standalone markers without length
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      chunks.push(buf.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }

    const segmentLength = buf.readUInt16BE(offset + 2);
    const nextOffset = offset + 2 + segmentLength;
    if (nextOffset > buf.length || segmentLength < 2) {
      throw new BadRequestError('Corrupted JPEG image data');
    }

    // Strip APP1 (EXIF/XMP: 0xE1), APP2..APP15 (0xE2..0xEF), and COM (0xFE)
    const isMetadataMarker = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadataMarker) {
      chunks.push(buf.subarray(offset, nextOffset));
    }

    offset = nextOffset;
  }

  return Buffer.concat(chunks);
}

/**
 * Strips EXIF and textual metadata chunks from a PNG buffer.
 */
function stripPngMetadata(buf: Buffer): Buffer {
  const chunks: Buffer[] = [buf.subarray(0, 8)]; // PNG signature
  let offset = 8;
  const stripTypes = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const totalChunkLength = 12 + length;

    if (offset + totalChunkLength > buf.length) {
      throw new BadRequestError('Corrupted PNG image data');
    }

    if (!stripTypes.has(type)) {
      chunks.push(buf.subarray(offset, offset + totalChunkLength));
    }

    offset += totalChunkLength;
    if (type === 'IEND') break;
  }

  return Buffer.concat(chunks);
}

export function validateAndSanitizeImage(rawBuffer: Buffer): ValidatedImage {
  if (!rawBuffer || rawBuffer.length === 0) {
    throw new BadRequestError('Image file is empty');
  }

  if (rawBuffer.length > MAX_IMAGE_BYTES) {
    throw new BadRequestError('Image exceeds maximum allowed size of 5 MB');
  }

  if (isJpeg(rawBuffer)) {
    return {
      buffer: stripJpegExif(rawBuffer),
      mimeType: 'image/jpeg',
      extension: 'jpg',
      filename: `${crypto.randomUUID()}.jpg`,
    };
  }

  if (isPng(rawBuffer)) {
    return {
      buffer: stripPngMetadata(rawBuffer),
      mimeType: 'image/png',
      extension: 'png',
      filename: `${crypto.randomUUID()}.png`,
    };
  }

  throw new BadRequestError('Only JPEG and PNG image files are allowed');
}

