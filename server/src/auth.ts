import crypto from 'node:crypto';

export interface TelegramInitUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

const MAX_INIT_DATA_AGE_SECONDS = 24 * 60 * 60; // 24 hours

/**
 * Verifies Telegram WebApp `initData` using HMAC-SHA256 + timingSafeEqual + auth_date check.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyTelegramInitData(initData: string, botToken: string): TelegramInitUser | null {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;

    // Prevent indefinite replay of old captured initData
    const authDate = Number(params.get('auth_date') ?? '0');
    const nowSec = Math.floor(Date.now() / 1000);
    if (!authDate || Math.abs(nowSec - authDate) > MAX_INIT_DATA_AGE_SECONDS) {
      return null;
    }

    params.delete('hash');
    const dataCheckString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const calculatedBuf = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest();
    const providedBuf = Buffer.from(hash, 'hex');

    if (calculatedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(calculatedBuf, providedBuf)) {
      return null;
    }

    const userRaw = params.get('user');
    if (!userRaw) return null;
    return JSON.parse(userRaw) as TelegramInitUser;
  } catch {
    return null;
  }
}
