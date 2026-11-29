import type { Context, Next } from 'hono';

interface Bucket {
  timestamps: number[];
}

/**
 * Lightweight in-memory sliding-window rate limiter keyed by Telegram user ID or IP.
 */
export function rateLimit(opts: { windowMs: number; max: number; keyPrefix: string; message?: string }) {
  const buckets = new Map<string, Bucket>();

  // Periodic cleanup so memory never grows unbounded
  setInterval(() => {
    const cutoff = Date.now() - opts.windowMs;
    for (const [key, b] of buckets.entries()) {
      b.timestamps = b.timestamps.filter((t) => t > cutoff);
      if (b.timestamps.length === 0) buckets.delete(key);
    }
  }, Math.max(60_000, opts.windowMs)).unref();

  return async (c: Context, next: Next) => {
    const user = c.get('user') as { id?: number } | undefined;
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const key = `${opts.keyPrefix}:${user?.id ?? ip}`;

    const now = Date.now();
    const cutoff = now - opts.windowMs;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      buckets.set(key, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= opts.max) {
      return c.json(
        { error: opts.message ?? 'Забагато запитів. Зачекайте трохи і спробуйте знову.' },
        429
      );
    }

    bucket.timestamps.push(now);
    await next();
  };
}
