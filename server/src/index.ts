import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { seedDatabase } from './db.js';
import { createApiRoutes } from './routes.js';
import { startBot } from './bot.js';
import { COVERS_DIR, detectRealImageMime, SEED_DIR, UPLOADS_DIR } from './storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

// Initialize seed data on first launch
seedDatabase();

const app = new Hono();

// Security headers on all responses
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
});

const allowedOrigin = process.env.WEBAPP_URL?.trim();
app.use(
  '/api/*',
  cors({
    origin: allowedOrigin && allowedOrigin.startsWith('https://') ? [allowedOrigin, 'http://localhost:5173'] : '*',
  })
);

// Serve uploaded artworks (supports bundled seed/covers + persistent DATA_DIR uploads)
app.get('/uploads/*', async (c) => {
  const relPath = c.req.path.replace(/^\/uploads\//, '');
  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');

  let fullPath = path.join(UPLOADS_DIR, safePath);
  if (!fs.existsSync(fullPath)) {
    const bundledSeed = path.join(SEED_DIR, safePath.replace(/^seed[\\/]/, ''));
    const bundledCover = path.join(COVERS_DIR, safePath.replace(/^covers[\\/]/, ''));
    if (safePath.startsWith('seed') && fs.existsSync(bundledSeed)) {
      fullPath = bundledSeed;
    } else if (safePath.startsWith('covers') && fs.existsSync(bundledCover)) {
      fullPath = bundledCover;
    }
  }

  if (!fs.existsSync(fullPath)) {
    return c.notFound();
  }

  const ext = path.extname(fullPath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.webm': safePath.startsWith('voices') ? 'audio/webm' : 'video/webm',
    '.m4a': 'audio/mp4',
    '.mp4': 'audio/mp4',
    '.ogg': 'audio/ogg',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
  };
  const contentType = mimeMap[ext] ?? 'application/octet-stream';

  // Support HTTP Range requests (required for iOS Safari / WebView <audio> playback & seeking)
  const rangeHeader = c.req.header('range');
  if (rangeHeader) {
    const stat = await fs.promises.stat(fullPath);
    const total = stat.size;
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
      if (start <= end && start < total) {
        const chunkSize = end - start + 1;
        const fh = await fs.promises.open(fullPath, 'r');
        const buf = Buffer.alloc(chunkSize);
        await fh.read(buf, 0, chunkSize, start);
        await fh.close();
        return new Response(buf, {
          status: 206,
          headers: {
            'Content-Type': contentType,
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
      }
    }
  }

  const data = await fs.promises.readFile(fullPath);
  // Detect actual image MIME from magic bytes so in-place WebP-optimized files keep old URLs seamlessly
  const resolvedContentType = detectRealImageMime(data) ?? contentType;
  return new Response(data, {
    headers: {
      'Content-Type': resolvedContentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
});

// Mount API routes
app.route('/api', createApiRoutes());

// In production, serve built React Mini App (disable cache on index.html so Telegram WebView updates immediately)
if (fs.existsSync(CLIENT_DIST)) {
  const sendIndex = async (c: Context) => {
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    const html = await fs.promises.readFile(path.join(CLIENT_DIST, 'index.html'), 'utf-8');
    return c.html(html);
  };
  app.get('/', sendIndex);
  app.use('/*', serveStatic({ root: path.relative(process.cwd(), CLIENT_DIST) }));
  app.get('*', sendIndex);
}

const port = Number(process.env.PORT ?? 3001);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[MOKI Server] API запущено на http://localhost:${info.port}`);
});

// Start Telegram bot if BOT_TOKEN is configured
const botToken = process.env.BOT_TOKEN?.trim();
if (botToken) {
  startBot(botToken, process.env.WEBAPP_URL ?? '');
} else {
  console.log('[MOKI Bot] BOT_TOKEN не задано, працюємо в локальному веб-режимі (додайте BOT_TOKEN у .env для Telegram-бота)');
}
