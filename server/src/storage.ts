import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(__dirname, '..');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const SEED_DIR = path.resolve(__dirname, '../uploads/seed');
export const COVERS_DIR = path.resolve(__dirname, '../uploads/covers');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(SEED_DIR, { recursive: true });
fs.mkdirSync(COVERS_DIR, { recursive: true });

export interface StorageProvider {
  saveFile(buffer: Buffer, originalName: string, mimeType: string): Promise<string>;
}

/**
 * Validates actual file magic bytes so spoofed MIME types (e.g. HTML/JS disguised as JPG) are rejected.
 */
export function detectRealImageExt(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return '.png';
  }
  // GIF: GIF87a or GIF89a
  const gifHead = buffer.subarray(0, 6).toString('ascii');
  if (gifHead === 'GIF87a' || gifHead === 'GIF89a') return '.gif';
  // WebP: RIFF....WEBP
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return '.webp';
  }
  // WebM (EBML header: 1A 45 DF A3)
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return '.webm';
  }
  return null;
}

export function detectRealImageMime(buffer: Buffer): string | null {
  const ext = detectRealImageExt(buffer);
  if (ext === '.jpg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return null;
}

const MAX_IMAGE_DIM = 1920;
const WEBP_QUALITY = 84;

/**
 * Compresses JPG/PNG/WebP into optimized WebP (max 1920px, EXIF auto-rotated).
 * Keeps animated GIFs untouched and falls back safely if sharp fails.
 */
export async function compressImageBuffer(
  buffer: Buffer,
  ext: string
): Promise<{ data: Buffer; ext: string }> {
  if (ext === '.gif' || ext === '.webm') {
    return { data: buffer, ext };
  }
  try {
    // Keep animated WebP intact (sharp would flatten it to a single frame)
    if (ext === '.webp') {
      const meta = await sharp(buffer, { animated: true }).metadata();
      if ((meta.pages ?? 1) > 1) {
        return { data: buffer, ext };
      }
    }
    const out = await sharp(buffer, { failOn: 'none' })
      .rotate()
      .resize(MAX_IMAGE_DIM, MAX_IMAGE_DIM, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY, effort: 4 })
      .toBuffer();
    if (out.length > 0 && (ext !== '.webp' || out.length < buffer.length)) {
      return { data: out, ext: '.webp' };
    }
  } catch {
    // Fall back to original buffer if sharp cannot decode a malformed image
  }
  return { data: buffer, ext };
}

/**
 * Optimizes an existing image file on disk in-place (keeping the exact same filename so no DB URLs break).
 * Returns bytes saved (>0 if replaced, 0 if skipped).
 */
export async function optimizeImageFileInPlace(fullPath: string): Promise<number> {
  const buf = await fs.promises.readFile(fullPath);
  const ext = detectRealImageExt(buf);
  if (!ext || ext === '.gif' || ext === '.webm') return 0;
  // Already compact WebP under 350 KB - no need to re-encode
  if (ext === '.webp' && buf.length < 350 * 1024) return 0;

  try {
    if (ext === '.webp') {
      const meta = await sharp(buf, { animated: true }).metadata();
      if ((meta.pages ?? 1) > 1) return 0;
    }
    const out = await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize(MAX_IMAGE_DIM, MAX_IMAGE_DIM, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY, effort: 4 })
      .toBuffer();

    // Only replace if we actually save space (at least 10% or 20 KB)
    const saved = buf.length - out.length;
    if (out.length > 0 && saved > Math.max(20 * 1024, buf.length * 0.08)) {
      const tmpPath = `${fullPath}.opt.tmp`;
      await fs.promises.writeFile(tmpPath, out);
      await fs.promises.rename(tmpPath, fullPath);
      return saved;
    }
  } catch {
    // Ignore corrupted files without breaking cleanup
  }
  return 0;
}

class LocalStorageProvider implements StorageProvider {
  async saveFile(buffer: Buffer, _originalName: string, _mimeType: string): Promise<string> {
    if (buffer.length > 12 * 1024 * 1024) {
      throw new Error('Файл завеликий (максимум 12 МБ)');
    }
    const rawExt = detectRealImageExt(buffer);
    if (!rawExt) {
      throw new Error('Підтримуються лише зображення JPG, PNG, WebP або GIF (HEIC iPhone конвертуйте або збережіть як JPG)');
    }
    if (rawExt === '.gif' && buffer.length > 8 * 1024 * 1024) {
      throw new Error('GIF-анімація завелика (максимум 8 МБ)');
    }
    if (rawExt === '.webm' && buffer.length > 2 * 1024 * 1024) {
      throw new Error('WebM-відео завелике (максимум 2 МБ)');
    }
    const { data, ext } = await compressImageBuffer(buffer, rawExt);
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    const fullPath = path.join(UPLOADS_DIR, filename);
    await fs.promises.writeFile(fullPath, data);
    return `/uploads/${filename}`;
  }
}

export const storage: StorageProvider = new LocalStorageProvider();
