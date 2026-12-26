import sharp from 'sharp';

export const MAX_PROFILE_PHOTO_BYTES = 4 * 1024 * 1024;
export const MAX_PROFILE_PHOTO_UPLOAD_BYTES = MAX_PROFILE_PHOTO_BYTES;

const MAX_PROFILE_PHOTO_PIXELS = 16_777_216;
const MAX_PROFILE_PHOTO_EDGE = 4096;
const MAX_NORMALIZED_EDGE = 2000;
const SUPPORTED_IMAGE_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif', 'gif', 'tiff', 'heif']);
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heif', 'heis']);
const AVIF_BRANDS = new Set(['avif', 'avis']);

export type ProfilePhotoAsset = {
  bytes: Uint8Array;
  mimeType: 'image/jpeg';
  extension: 'jpg';
  width: number;
  height: number;
};

type HeifImage = {
  is_primary(): boolean;
  get_width(): number;
  get_height(): number;
  display(
    target: { data: Uint8ClampedArray; width: number; height: number },
    callback: (displayed: unknown) => void,
  ): void;
};

type HeifModule = {
  HeifDecoder: new () => {
    decode(input: Uint8Array): HeifImage[];
  };
};

let heifModulePromise: Promise<HeifModule> | null = null;

function fourCc(input: Uint8Array, offset: number): string {
  return String.fromCharCode(input[offset], input[offset + 1], input[offset + 2], input[offset + 3]);
}

function getHeifBrands(input: Uint8Array): Set<string> {
  if (input.length < 16 || fourCc(input, 4) !== 'ftyp') return new Set();

  const boxSize = (input[0] * 0x1000000) + (input[1] << 16) + (input[2] << 8) + input[3];
  const boxEnd = boxSize >= 16 ? Math.min(input.length, boxSize) : input.length;
  const brands = new Set([fourCc(input, 8)]);

  for (let offset = 16; offset + 4 <= boxEnd; offset += 4) {
    brands.add(fourCc(input, offset));
  }

  return brands;
}

function isAvif(input: Uint8Array): boolean {
  return [...getHeifBrands(input)].some((brand) => AVIF_BRANDS.has(brand));
}

function isHeicOrHeif(input: Uint8Array): boolean {
  const brands = getHeifBrands(input);
  return ![...brands].some((brand) => AVIF_BRANDS.has(brand)) &&
    [...brands].some((brand) => HEIC_BRANDS.has(brand));
}

function validDimensions(width: number, height: number): boolean {
  return Number.isInteger(width) && Number.isInteger(height) &&
    width > 0 && height > 0 &&
    width <= MAX_PROFILE_PHOTO_EDGE &&
    height <= MAX_PROFILE_PHOTO_EDGE &&
    width * height <= MAX_PROFILE_PHOTO_PIXELS;
}

async function loadHeifModule(): Promise<HeifModule> {
  if (!heifModulePromise) {
    // libheif-js currently ships CommonJS code without TypeScript declarations.
    // @ts-expect-error The package exposes the documented HeifDecoder API at runtime.
    heifModulePromise = import('libheif-js/wasm-bundle').then((loaded: unknown) => {
      const moduleValue = loaded as { default?: unknown };
      const api = (moduleValue.default ?? loaded) as HeifModule;
      if (typeof api.HeifDecoder !== 'function') {
        throw new Error('HEIF decoder is unavailable');
      }
      return api;
    });
  }

  return heifModulePromise;
}

async function decodeHeic(input: Uint8Array): Promise<{
  source: ReturnType<typeof sharp>;
  width: number;
  height: number;
} | null> {
  const heif = await loadHeifModule();
  const images = new heif.HeifDecoder().decode(input);
  const image = images.find((candidate) => candidate.is_primary()) ?? images[0];
  if (!image) return null;

  const width = image.get_width();
  const height = image.get_height();
  if (!validDimensions(width, height)) return null;

  const pixels = new Uint8ClampedArray(width * height * 4);
  await new Promise<void>((resolve, reject) => {
    try {
      image.display({ data: pixels, width, height }, (displayed) => {
        if (displayed) resolve();
        else reject(new Error('HEIF image could not be decoded'));
      });
    } catch (error) {
      reject(error);
    }
  });

  const rgba = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  return {
    source: sharp(rgba, {
      raw: { width, height, channels: 4 },
      limitInputPixels: MAX_PROFILE_PHOTO_PIXELS,
    }),
    width,
    height,
  };
}

/**
 * Decode common raster photo formats and re-encode a clean JPEG.
 * Re-encoding removes EXIF/GPS and other embedded metadata before storage.
 * HEIC/HEIF uses libheif because the standard Sharp prebuilt binaries do not
 * include the patent-encumbered HEVC decoder.
 */
export async function sanitizeProfilePhoto(input: Uint8Array): Promise<ProfilePhotoAsset | null> {
  if (!(input instanceof Uint8Array) || input.length < 12 || input.length > MAX_PROFILE_PHOTO_UPLOAD_BYTES) {
    return null;
  }

  try {
    let source: ReturnType<typeof sharp>;

    if (isHeicOrHeif(input)) {
      const decoded = await decodeHeic(input);
      if (!decoded) return null;
      source = decoded.source;
    } else {
      source = sharp(Buffer.from(input), {
        failOn: 'error',
        limitInputPixels: MAX_PROFILE_PHOTO_PIXELS,
        animated: false,
      });

      const metadata = await source.metadata();
      if (!metadata.format || !SUPPORTED_IMAGE_FORMATS.has(metadata.format)) return null;
      if (metadata.format === 'heif' && !isAvif(input)) return null;
      if (!metadata.width || !metadata.height || !validDimensions(metadata.width, metadata.height)) return null;
    }

    const prepared = source
      .rotate()
      .resize({
        width: MAX_NORMALIZED_EDGE,
        height: MAX_NORMALIZED_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' });

    for (const quality of [86, 80, 74, 68]) {
      const normalized = await prepared.clone().jpeg({
        quality,
        mozjpeg: true,
        progressive: true,
      }).toBuffer({ resolveWithObject: true });

      if (normalized.data.length > MAX_PROFILE_PHOTO_BYTES) continue;
      if (!validDimensions(normalized.info.width, normalized.info.height)) return null;

      return {
        bytes: new Uint8Array(normalized.data),
        mimeType: 'image/jpeg',
        extension: 'jpg',
        width: normalized.info.width,
        height: normalized.info.height,
      };
    }
  } catch {
    // Invalid images, unsupported codecs, resource limits and decoder failures fail closed.
  }

  return null;
}
