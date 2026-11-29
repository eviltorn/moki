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

/**
 * Storage abstraction — currently stores files locally in `server/uploads/`.
 * To switch to Cloudflare R2 / S3 in production, implement this same interface
 * with `@aws-sdk/client-s3` and swap `storage`.
 */
export interface StorageProvider {
  saveFile(buffer: Buffer, originalName: string, mimeType: string): Promise<string>;
}

const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

class LocalStorageProvider implements StorageProvider {
  async saveFile(buffer: Buffer, _originalName: string, mimeType: string): Promise<string> {
    const ext = ALLOWED_MIME[mimeType];
    if (!ext) {
      throw new Error('Підтримуються лише JPG, PNG, WebP або GIF');
    }
    if (buffer.length > 8 * 1024 * 1024) {
      throw new Error('Файл завеликий (максимум 8 МБ)');
    }
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    const fullPath = path.join(UPLOADS_DIR, filename);
    await fs.promises.writeFile(fullPath, buffer);
    return `/uploads/${filename}`;
  }
}

export const storage: StorageProvider = new LocalStorageProvider();
