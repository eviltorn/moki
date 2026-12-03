import type { Hono } from 'hono';
import { db, getUserById, mapApplication } from '../db.js';
import { getUserDisplayBadges } from '../achievements.js';
import { detectAgeRatingFromTags } from '../moderation.js';
import type { Application, User } from '../types.js';

export type ApiEnv = {
  Variables: {
    user: User;
  };
};

export type ApiRouter = Hono<ApiEnv>;

export interface RouteContext {
  dmTypingMap: Map<number, Map<number, number>>;
  groupTypingMap: Map<number, Map<number, { name: string; expiresAt: number }>>;
  markGroupViewing: (gid: number, uid: number) => void;
  isActivelyViewingGroup: (gid: number, uid: number) => boolean;
  checkChatAntiSpam: (userId: number, scopeKey: string, text: string, isAdmin: boolean) => string | null;
  parseChatImages: (raw: unknown) => string[];
  serializeChatImages: (body: Record<string, unknown>) => { stored: string; urls: string[] };
  enrichApps: (rows: Record<string, unknown>[], currentUserId: number) => Application[];
}

export function createRouteContext(): RouteContext {
  // In-memory typing indicators (TTL 5.5s, zero DB load)
  const dmTypingMap = new Map<number, Map<number, number>>();
  const groupTypingMap = new Map<number, Map<number, { name: string; expiresAt: number }>>();
  // In-memory active group chat viewers (groupId -> (userId -> lastPollMs))
  const groupViewingMap = new Map<number, Map<number, number>>();

  const markGroupViewing = (gid: number, uid: number) => {
    let m = groupViewingMap.get(gid);
    if (!m) {
      m = new Map();
      groupViewingMap.set(gid, m);
    }
    m.set(uid, Date.now());
  };

  const isActivelyViewingGroup = (gid: number, uid: number): boolean => {
    const ts = groupViewingMap.get(gid)?.get(uid);
    return ts !== undefined && Date.now() - ts <= 10_000;
  };

  // In-memory anti-flood / anti-spam guard for DM & Group chats (15s temporary mute)
  type SpamEntry = {
    recent: { ts: number; norm: string; shortOrMedia: boolean }[];
    mutedUntil: number;
  };
  const chatSpamTracker = new Map<string, SpamEntry>();

  const checkChatAntiSpam = (userId: number, scopeKey: string, text: string, isAdmin: boolean): string | null => {
    if (isAdmin) return null;
    const now = Date.now();
    const key = `${userId}:${scopeKey}`;
    let entry = chatSpamTracker.get(key);
    if (!entry) {
      entry = { recent: [], mutedUntil: 0 };
      chatSpamTracker.set(key, entry);
    }
    if (now < entry.mutedUntil) {
      const secs = Math.max(1, Math.ceil((entry.mutedUntil - now) / 1000));
      return `Занадто багато повідомлень поспіль. Зачекай ${secs} сек.`;
    }
    entry.recent = entry.recent.filter((r) => now - r.ts <= 20_000);
    const norm = text.trim().toLowerCase().replace(/\s+/g, ' ');
    const shortOrMedia = norm.length <= 4;
    const inLast8s = entry.recent.filter((r) => now - r.ts <= 8_000);
    const inLast15s = entry.recent.filter((r) => now - r.ts <= 15_000);
    const sameIn15s = inLast15s.filter((r) => r.norm === norm).length;
    const shortIn15s = inLast15s.filter((r) => r.shortOrMedia).length;

    if (
      inLast8s.length >= 4 ||
      sameIn15s >= 2 ||
      (shortOrMedia && shortIn15s >= 3) ||
      entry.recent.length >= 6
    ) {
      entry.mutedUntil = now + 15_000;
      entry.recent = [];
      return 'Занадто часті або однотипні повідомлення. Чат тимчасово призупинено на 15 сек.';
    }

    entry.recent.push({ ts: now, norm, shortOrMedia });
    if (chatSpamTracker.size > 5000) {
      for (const [k, v] of chatSpamTracker) {
        if (now >= v.mutedUntil && v.recent.every((r) => now - r.ts > 20_000)) {
          chatSpamTracker.delete(k);
        }
      }
    }
    return null;
  };

  function parseChatImages(raw: unknown): string[] {
    const s = String(raw ?? '').trim();
    if (!s) return [];
    if (s.startsWith('[')) {
      try {
        const arr = JSON.parse(s);
        if (Array.isArray(arr)) {
          return arr.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 4);
        }
      } catch {
        // Fallback to single string
      }
    }
    return [s];
  }

  function serializeChatImages(body: Record<string, unknown>): { stored: string; urls: string[] } {
    let urls: string[] = [];
    if (Array.isArray(body.image_urls)) {
      urls = body.image_urls
        .map((x) => String(x ?? '').trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 4);
    } else if (typeof body.image_url === 'string' && body.image_url.trim()) {
      urls = [body.image_url.trim().slice(0, 300)];
    }
    const stored = urls.length === 0 ? '' : urls.length === 1 ? urls[0] : JSON.stringify(urls);
    return { stored, urls };
  }

  function enrichApps(rows: Record<string, unknown>[], currentUserId: number): Application[] {
    const favAuthorRows = db
      .prepare(
        `SELECT DISTINCT a.user_id FROM favorites f
         JOIN applications a ON a.id = f.application_id
         WHERE f.user_id = ?`
      )
      .all(currentUserId) as { user_id: number }[];
    const favAuthorSet = new Set(favAuthorRows.map((f) => Number(f.user_id)));

    const friendRows = db
      .prepare('SELECT friend_user_id FROM user_friends WHERE user_id = ?')
      .all(currentUserId) as { friend_user_id: number }[];
    const friendSet = new Set(friendRows.map((f) => Number(f.friend_user_id)));

    const chatRows = db
      .prepare(
        `SELECT CASE WHEN from_user_id = ? THEN to_user_id ELSE from_user_id END AS peer_id
         FROM responses
         WHERE status = 'accepted' AND (from_user_id = ? OR to_user_id = ?)`
      )
      .all(currentUserId, currentUserId, currentUserId) as { peer_id: number }[];
    const chatSet = new Set(chatRows.map((c) => Number(c.peer_id)));

    return rows.map((r) => {
      const app = mapApplication(r);
      const author = getUserById(app.user_id) ?? undefined;
      if (author) {
        author.display_badges = getUserDisplayBadges(author, 5);
      }
      app.author = author;
      // Honor 18+/16+ tags from the application itself unless an admin explicitly locked the rating
      if (app.age_rating === 'all' && !Number(r.age_rating_locked) && app.tags.length > 0) {
        const inferred = detectAgeRatingFromTags(app.tags);
        if (inferred !== 'all') app.age_rating = inferred;
      }
      app.is_favorited = favAuthorSet.has(app.user_id);
      app.has_chat = chatSet.has(app.user_id);
      app.is_friend = friendSet.has(app.user_id);
      return app;
    });
  }

  return {
    dmTypingMap,
    groupTypingMap,
    markGroupViewing,
    isActivelyViewingGroup,
    checkChatAntiSpam,
    parseChatImages,
    serializeChatImages,
    enrichApps,
  };
}
