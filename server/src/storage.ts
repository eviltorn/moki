import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(__dirname, '..');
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
function detectRealImageExt(buffer: Buffer): string | null {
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
  return null;
}

class LocalStorageProvider implements StorageProvider {
  async saveFile(buffer: Buffer, _originalName: string, _mimeType: string): Promise<string> {
    if (buffer.length > 20 * 1024 * 1024) {
      throw new Error('Файл завеликий (максимум 20 МБ)');
    }
    const ext = detectRealImageExt(buffer);
    if (!ext) {
      throw new Error('Підтримуються лише зображення JPG, PNG, WebP або GIF (HEIC iPhone конвертуйте або збережіть як JPG)');
    }
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    const fullPath = path.join(UPLOADS_DIR, filename);
    await fs.promises.writeFile(fullPath, buffer);
    return `/uploads/${filename}`;
  }
}

export const storage: StorageProvider = new LocalStorageProvider();
