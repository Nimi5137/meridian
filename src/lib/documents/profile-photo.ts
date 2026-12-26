export const MAX_PROFILE_PHOTO_BYTES = 4 * 1024 * 1024;

export type ProfilePhotoAsset = {
  bytes: Uint8Array;
  mimeType: 'image/jpeg' | 'image/png';
  extension: 'jpg' | 'png';
  width: number;
  height: number;
};

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function joinBytes(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function validDimensions(width: number, height: number): boolean {
  return Number.isInteger(width) && Number.isInteger(height) &&
    width > 0 && height > 0 && width <= 4096 && height <= 4096 &&
    width * height <= 16_777_216;
}

function scrubJpeg(bytes: Uint8Array): ProfilePhotoAsset | null {
  if (bytes.length < 20 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [bytes.slice(0, 2)];
  const sofMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let width = 0;
  let height = 0;
  let sawScan = false;
  let offset = 2;

  while (offset < bytes.length) {
    const markerStart = offset;
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset++];
    if (marker === 0xd9) {
      parts.push(bytes.slice(markerStart, offset));
      break;
    }
    if (marker === 0xda) {
      sawScan = true;
      parts.push(bytes.slice(markerStart));
      break;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(bytes.slice(markerStart, offset));
      continue;
    }
    if (offset + 2 > bytes.length) return null;
    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return null;
    if (sofMarkers.has(marker)) {
      if (segmentLength < 7) return null;
      height = (bytes[offset + 3] << 8) | bytes[offset + 4];
      width = (bytes[offset + 5] << 8) | bytes[offset + 6];
    }
    // Remove EXIF/XMP/IPTC/comment metadata, including common GPS coordinates.
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) {
      parts.push(bytes.slice(markerStart, offset + segmentLength));
    }
    offset += segmentLength;
  }

  if (!sawScan || !validDimensions(width, height)) return null;
  const clean = joinBytes(parts);
  if (clean.length < 4 || clean[clean.length - 2] !== 0xff || clean[clean.length - 1] !== 0xd9) return null;
  return { bytes: clean, mimeType: 'image/jpeg', extension: 'jpg', width, height };
}

function scrubPng(bytes: Uint8Array): ProfilePhotoAsset | null {
  if (bytes.length < 45 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return null;
  const parts: Uint8Array[] = [bytes.slice(0, 8)];
  let width = 0;
  let height = 0;
  let sawHeader = false;
  let sawImageData = false;
  let sawEnd = false;
  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const length = (bytes[offset] * 0x1000000) + (bytes[offset + 1] << 16) +
      (bytes[offset + 2] << 8) + bytes[offset + 3];
    if (length < 0 || offset + 12 + length > bytes.length) return null;
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    const end = offset + 12 + length;
    if (!sawHeader) {
      if (type !== 'IHDR' || length !== 13) return null;
      width = (bytes[offset + 8] * 0x1000000) + (bytes[offset + 9] << 16) +
        (bytes[offset + 10] << 8) + bytes[offset + 11];
      height = (bytes[offset + 12] * 0x1000000) + (bytes[offset + 13] << 16) +
        (bytes[offset + 14] << 8) + bytes[offset + 15];
      if (!validDimensions(width, height)) return null;
      sawHeader = true;
    }
    if (type === 'IDAT') sawImageData = true;
    if (type === 'IEND') {
      sawEnd = true;
      parts.push(bytes.slice(offset, end));
      offset = end;
      break;
    }
    // Drop PNG EXIF and text/time metadata while preserving image and colour chunks.
    if (!['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(type)) {
      parts.push(bytes.slice(offset, end));
    }
    offset = end;
  }

  if (!sawHeader || !sawImageData || !sawEnd || offset !== bytes.length) return null;
  const clean = joinBytes(parts);
  return { bytes: clean, mimeType: 'image/png', extension: 'png', width, height };
}

/** Validate a JPG/PNG file and remove common EXIF, XMP, IPTC and text metadata. */
export function sanitizeProfilePhoto(input: Uint8Array): ProfilePhotoAsset | null {
  if (input.length < 45 || input.length > MAX_PROFILE_PHOTO_BYTES) return null;
  if (input[0] === 0xff && input[1] === 0xd8) return scrubJpeg(input);
  if (input.length >= 8 && PNG_SIGNATURE.every((value, index) => input[index] === value)) return scrubPng(input);
  return null;
}
