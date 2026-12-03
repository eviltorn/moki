import { Hono } from 'hono';
import type { Context, Next } from 'hono';
import {
  addModerationLog,
  db,
  enrichResponse,
  getModerationLogs,
  getOpenReports,
  getSetting,
  getUserById,
  getUserByTelegramId,
  getUserLikesReceived,
  mapApplication,
  mapUser,
  recordDailyVisit,
  setSetting,
} from './db.js';
import { computeUserAchievements, getUserDisplayBadges } from './achievements.js';
import { verifyTelegramInitData } from './auth.js';
import { storage } from './storage.js';
import { notifyUser } from './bot.js';
import {
  containsLinksOrMentions,
  detectAgeRatingFromTags,
  inspectImageBuffer,
  validateCustomTags,
} from './moderation.js';
import { rateLimit } from './rateLimit.js';
import type { Application, User } from './types.js';

type Env = {
  Variables: {
    user: User;
  };
};

export function createApiRoutes(): Hono<Env> {
  const api = new Hono<Env>();
  const lastSeenCache = new Map<number, number>();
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

  // Auth middleware
  api.use('*', async (c: Context<Env>, next: Next) => {
    const botToken = process.env.BOT_TOKEN ?? '';
    const devMode = (process.env.DEV_MODE ?? 'true').toLowerCase() === 'true';
    const adminIds = (process.env.ADMIN_TELEGRAM_IDS ?? '100001')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const initData = c.req.header('x-telegram-init-data') ?? '';
    let user: User | null = null;

    if (initData && botToken) {
      const tgUser = verifyTelegramInitData(initData, botToken);
      if (tgUser) {
        const tgId = String(tgUser.id);
        user = getUserByTelegramId(tgId);
        if (!user) {
          const displayName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ') || 'Митець';
          const isOwner = adminIds.includes(tgId);
          const info = db
            .prepare(
              `INSERT INTO users (telegram_id, username, display_name, avatar_url, cover_url, is_admin, role)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              tgId,
              tgUser.username ?? '',
              displayName,
              tgUser.photo_url ?? '/artlink_logo.svg',
              '/uploads/covers/cover_3.png',
              isOwner ? 1 : 0,
              isOwner ? 'owner' : 'user'
            );
          user = getUserById(Number(info.lastInsertRowid));
        } else if (adminIds.includes(tgId) && user.role !== 'owner') {
          db.prepare("UPDATE users SET is_admin = 1, role = 'owner' WHERE id = ?").run(user.id);
          user.is_admin = true;
          user.role = 'owner';
        }
      }
    }

    if (!user && devMode) {
      user = getUserByTelegramId('100001') ?? getUserById(1);
    }

    if (!user) {
      return c.json({ error: 'Не вдалося авторизуватися через Telegram' }, 401);
    }
    if (user.is_banned) {
      return c.json({ error: 'Ваш акаунт заблоковано модерацією' }, 403);
    }

    // Track real online status (throttled to 1 DB write per 60s per user)
    const nowMs = Date.now();
    const prevSeen = lastSeenCache.get(user.id) ?? 0;
    if (nowMs - prevSeen > 60_000) {
      lastSeenCache.set(user.id, nowMs);
      db.prepare("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?").run(user.id);
    }
    user.is_online = true;

    c.set('user', user);
    await next();
  });

  // Global API rate limit: 90 req / min per user
  api.use(
    '*',
    rateLimit({
      windowMs: 60_000,
      max: 90,
      keyPrefix: 'api',
    })
  );

  // Stricter rate limits on uploads and content creation
  api.use(
    '/upload',
    rateLimit({
      windowMs: 5 * 60_000,
      max: 30,
      keyPrefix: 'upload',
      message: 'Забагато завантажень зображень. Спробуйте через кілька хвилин.',
    })
  );
  api.use(
    '/feedback',
    rateLimit({
      windowMs: 10 * 60_000,
      max: 3,
      keyPrefix: 'feedback',
      message: 'Ви вже надіслали відгук. Спробуйте пізніше.',
    })
  );
  api.use(
    '/reports',
    rateLimit({
      windowMs: 5 * 60_000,
      max: 8,
      keyPrefix: 'reports',
      message: 'Забагато скарг за короткий час.',
    })
  );

  // Helper to attach author, is_favorited, has_chat, is_friend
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

  // --- Profile / Me ---
  api.get('/me', (c) => {
    const user = c.get('user');
    const streakInfo = recordDailyVisit(user.id);
    user.visit_streak = streakInfo.visit_streak;
    user.max_streak = streakInfo.max_streak;
    user.likes_received = getUserLikesReceived(user.id);
    user.display_badges = getUserDisplayBadges(user, 5);
    const incomingCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM responses WHERE to_user_id = ? AND status = 'pending'")
        .get(user.id) as { c: number }
    ).c;
    const totalResponses = (
      db.prepare('SELECT COUNT(*) as c FROM responses WHERE to_user_id = ?').get(user.id) as { c: number }
    ).c;
    const favCount = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT a.user_id) as c
           FROM favorites f
           JOIN applications a ON a.id = f.application_id
           WHERE f.user_id = ?`
        )
        .get(user.id) as { c: number }
    ).c;
    const matchesCount = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM responses WHERE (from_user_id = ? OR to_user_id = ?) AND status = 'accepted'"
        )
        .get(user.id, user.id) as { c: number }
    ).c;

    const unreadMessages = (
      db
        .prepare(
          `SELECT COUNT(*) as c
           FROM chat_messages m
           JOIN responses r ON r.id = m.response_id
           WHERE r.status = 'accepted'
             AND m.sender_id != ?
             AND (
               (r.from_user_id = ? AND m.id > r.from_last_read_msg_id)
               OR (r.to_user_id = ? AND m.id > r.to_last_read_msg_id)
             )`
        )
        .get(user.id, user.id, user.id) as { c: number }
    ).c;

    return c.json({
      user,
      stats: {
        incoming_pending: incomingCount,
        unread_messages: unreadMessages,
        responses: totalResponses,
        favorites: favCount,
        collaborations: matchesCount,
      },
      rules: getSetting('rules', ''),
    });
  });

  api.post('/me/track-event', async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const event = String(body.event ?? '');
    if (event === 'read_news') {
      db.prepare('UPDATE users SET read_news = 1 WHERE id = ?').run(user.id);
    } else if (event === 'read_rules') {
      db.prepare('UPDATE users SET read_rules = 1 WHERE id = ?').run(user.id);
    }
    return c.json({ ok: true });
  });

  api.post('/me/catch-pony', (c) => {
    const user = c.get('user');
    const TARGET = 9;
    const COOLDOWN_MS = 3 * 60 * 60 * 1000; // 3 hours between catches

    const current = Number(user.ponies_caught ?? 0);
    if (current >= TARGET) {
      return c.json({
        ok: true,
        caught: TARGET,
        target: TARGET,
        unlocked: true,
        already_complete: true,
        last_pony_caught_at: user.last_pony_caught_at ?? '',
      });
    }

    const lastRaw = String(user.last_pony_caught_at ?? '');
    if (lastRaw) {
      const lastTs = Date.parse(lastRaw);
      if (Number.isFinite(lastTs) && Date.now() - lastTs < COOLDOWN_MS) {
        return c.json({
          ok: false,
          cooldown: true,
          caught: current,
          target: TARGET,
          unlocked: false,
          last_pony_caught_at: lastRaw,
        });
      }
    }

    const nextCaught = Math.min(TARGET, current + 1);
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE users SET ponies_caught = ?, last_pony_caught_at = ? WHERE id = ?').run(
      nextCaught,
      nowIso,
      user.id
    );

    return c.json({
      ok: true,
      caught: nextCaught,
      target: TARGET,
      unlocked: nextCaught >= TARGET,
      last_pony_caught_at: nowIso,
    });
  });

  api.put('/me', async (c) => {
    const user = c.get('user');
    const body = await c.req.json();

    const displayName = typeof body.display_name === 'string' ? body.display_name.trim().slice(0, 60) : user.display_name;
    const username = typeof body.username === 'string' ? body.username.replace(/^@/, '').trim().slice(0, 40) : user.username;
    const ageRaw = body.age === undefined || body.age === null || body.age === '' ? null : Number(body.age);
    if (ageRaw !== null && ageRaw !== user.age && !user.is_admin && (!Number.isFinite(ageRaw) || ageRaw < 13 || ageRaw > 70)) {
      return c.json({ error: 'Вкажіть реальний вік від 13 до 70 років.' }, 400);
    }
    const age = ageRaw !== null ? Math.floor(ageRaw) : user.age;
    const initialAge = user.initial_age !== null && user.initial_age !== undefined ? user.initial_age : age;
    const gender = typeof body.gender === 'string' ? body.gender : user.gender;
    const requestedNsfw = typeof body.show_nsfw === 'boolean' ? body.show_nsfw : user.show_nsfw;
    const showNsfw = age !== null && age < 16 ? 0 : requestedNsfw ? 1 : 0;
    const notificationsEnabled =
      typeof body.notifications_enabled === 'boolean'
        ? body.notifications_enabled
          ? 1
          : 0
        : user.notifications_enabled
        ? 1
        : 0;
    const groupNotificationsEnabled =
      typeof body.group_notifications_enabled === 'boolean'
        ? body.group_notifications_enabled
          ? 1
          : 0
        : user.group_notifications_enabled === false
        ? 0
        : 1;
    const bio = typeof body.bio === 'string' ? body.bio.trim().slice(0, 500) : user.bio;
    if (containsLinksOrMentions(displayName) || containsLinksOrMentions(bio)) {
      return c.json(
        { error: 'Посилання та @згадки заборонені в профілі. Поділитися контактом можна у внутрішньому чаті після метчу.' },
        400
      );
    }
    const tags = Array.isArray(body.tags)
      ? body.tags.map((t: unknown) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 15)
      : user.tags;
    const tagCheck = validateCustomTags(tags);
    if (!tagCheck.ok) {
      return c.json({ error: `Тег "${tagCheck.badTag}" містить неприпустиму лексику` }, 400);
    }

    const experience = typeof body.experience === 'string' ? body.experience : user.experience;
    const timezone = typeof body.timezone === 'string' ? body.timezone : user.timezone;
    const portfolioUrl = typeof body.portfolio_url === 'string' ? body.portfolio_url.trim().slice(0, 200) : user.portfolio_url;
    let profileLink = user.profile_link ?? '';
    if (typeof body.profile_link === 'string' && user.is_verified) {
      const rawLink = body.profile_link.trim().slice(0, 200);
      if (!rawLink) {
        profileLink = '';
      } else if (rawLink.startsWith('@')) {
        profileLink = `https://t.me/${rawLink.slice(1).trim()}`;
      } else if (/^https?:\/\//i.test(rawLink)) {
        profileLink = rawLink;
      } else if (rawLink.includes('.') && !/\s/.test(rawLink)) {
        profileLink = `https://${rawLink}`;
      } else {
        return c.json({ error: 'Вкажіть коректне посилання (наприклад https://... або @username)' }, 400);
      }
    }
    const avatarUrl = typeof body.avatar_url === 'string' && body.avatar_url ? body.avatar_url : user.avatar_url;
    const coverUrl = typeof body.cover_url === 'string' && body.cover_url ? body.cover_url : user.cover_url;
    const isOnline = typeof body.is_online === 'boolean' ? (body.is_online ? 1 : 0) : user.is_online ? 1 : 0;

    db.prepare(
      `UPDATE users
       SET display_name = ?, username = ?, age = ?, initial_age = ?, gender = ?, show_nsfw = ?, notifications_enabled = ?, group_notifications_enabled = ?, bio = ?, tags = ?, experience = ?, timezone = ?, portfolio_url = ?, profile_link = ?, avatar_url = ?, cover_url = ?, is_online = ?
       WHERE id = ?`
    ).run(
      displayName || user.display_name,
      username,
      age,
      initialAge,
      gender,
      showNsfw,
      notificationsEnabled,
      groupNotificationsEnabled,
      bio,
      JSON.stringify(tags),
      experience,
      timezone,
      portfolioUrl,
      profileLink,
      avatarUrl,
      coverUrl,
      isOnline,
      user.id
    );

    return c.json({ user: getUserById(user.id) });
  });

  // --- Feed (Swipe Deck) ---
  api.get('/feed', (c) => {
    const user = c.get('user');
    const categories = (c.req.query('categories') ?? '').split(',').filter(Boolean);
    const tags = (c.req.query('tags') ?? '').split(',').filter(Boolean);
    const experience = c.req.query('experience') ?? '';
    const timezone = c.req.query('timezone') ?? '';
    const gender = c.req.query('gender') ?? '';
    const activeOnly = c.req.query('active_only') === 'true';
    const hideAi = c.req.query('hide_ai') === 'true';
    const showNsfw = (user.age === null || user.age >= 16) && (c.req.query('show_nsfw') === 'true' || user.show_nsfw);
    const ageMin = Number(c.req.query('age_min') ?? '0') || 0;
    const ageMax = Number(c.req.query('age_max') ?? '0') || 0;

    // Skipped cards reappear after 7 days; already-matched users stay visible with a badge
    const rows = db
      .prepare(
        `SELECT a.* FROM applications a
         JOIN users u ON u.id = a.user_id
         WHERE a.status = 'active'
           AND a.category != 'resume'
           AND u.is_banned = 0
           AND a.user_id != ?
           AND a.user_id NOT IN (SELECT blocked_user_id FROM user_blocks WHERE user_id = ?)
           AND a.id NOT IN (
             SELECT application_id FROM skips
             WHERE user_id = ? AND created_at > datetime('now', '-7 days')
           )
           AND a.id NOT IN (SELECT application_id FROM responses WHERE from_user_id = ?)
         ORDER BY RANDOM()
         LIMIT 50`
      )
      .all(user.id, user.id, user.id, user.id) as Record<string, unknown>[];

    let apps = enrichApps(rows, user.id);

    if (!showNsfw) {
      apps = apps.filter((a) => a.age_rating !== '18+');
    }
    if (hideAi) {
      apps = apps.filter((a) => !a.is_ai);
    }
    if (gender && gender !== 'all') {
      apps = apps.filter((a) => a.author?.gender === gender);
    }
    if (categories.length > 0) {
      apps = apps.filter((a) => categories.includes(a.category));
    }
    if (tags.length > 0) {
      apps = apps.filter((a) => tags.some((t) => a.tags.includes(t) || a.author?.tags.includes(t)));
    }
    if (experience && experience !== 'Будь-який') {
      apps = apps.filter((a) => a.author?.experience === experience);
    }
    if (timezone && timezone !== 'Будь-який') {
      apps = apps.filter((a) => a.author?.timezone === timezone);
    }
    if (activeOnly) {
      apps = apps.filter((a) => a.author?.is_online);
    }
    if (ageMin > 0) {
      apps = apps.filter((a) => a.author?.age !== null && a.author?.age !== undefined && a.author.age >= ageMin);
    }
    if (ageMax > 0) {
      apps = apps.filter((a) => a.author?.age !== null && a.author?.age !== undefined && a.author.age <= ageMax);
    }

    // Never show an 18+ application first in the carousel if safe applications are available
    if (apps.length > 1 && apps[0].age_rating === '18+') {
      const firstSafeIdx = apps.findIndex((a) => a.age_rating !== '18+');
      if (firstSafeIdx > 0) {
        const [safeApp] = apps.splice(firstSafeIdx, 1);
        apps.unshift(safeApp);
      }
    }

    return c.json({ applications: apps });
  });

  // Reset skips so user can browse again
  api.post('/feed/reset-skips', (c) => {
    const user = c.get('user');
    db.prepare('DELETE FROM skips WHERE user_id = ?').run(user.id);
    return c.json({ ok: true });
  });

  // Skip card
  api.post('/applications/:id/skip', (c) => {
    const user = c.get('user');
    const appId = Number(c.req.param('id'));
    db.prepare('INSERT OR IGNORE INTO skips (user_id, application_id) VALUES (?, ?)').run(user.id, appId);
    return c.json({ ok: true });
  });

  // Undo last skip
  api.delete('/applications/:id/skip', (c) => {
    const user = c.get('user');
    const appId = Number(c.req.param('id'));
    db.prepare('DELETE FROM skips WHERE user_id = ? AND application_id = ?').run(user.id, appId);
    return c.json({ ok: true });
  });

  // --- Search / Catalog ---
  api.get('/search', (c) => {
    const user = c.get('user');
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const category = c.req.query('category') ?? '';
    const rawTags = c.req.query('tags') ?? c.req.query('tag') ?? '';
    const selectedTags = rawTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 5);
    const offset = Math.max(0, Number(c.req.query('offset') ?? '0') || 0);
    const limit = Math.min(60, Math.max(10, Number(c.req.query('limit') ?? '30') || 30));

    const rows = db
      .prepare(
        `SELECT a.* FROM applications a
         JOIN users u ON u.id = a.user_id
         WHERE a.status = 'active'
           AND a.category != 'resume'
           AND u.is_banned = 0
           AND a.user_id NOT IN (SELECT blocked_user_id FROM user_blocks WHERE user_id = ?)
         ORDER BY a.id DESC`
      )
      .all(user.id) as Record<string, unknown>[];

    let apps = enrichApps(rows, user.id);

    if (!user.show_nsfw) {
      apps = apps.filter((a) => a.age_rating !== '18+');
    }

    if (category && category !== 'all') {
      apps = apps.filter((a) => a.category === category);
    }
    if (selectedTags.length > 0) {
      apps = apps.filter((a) =>
        selectedTags.every((t) => a.tags.includes(t) || Boolean(a.author?.tags.includes(t)))
      );
    }
    if (q) {
      apps = apps.filter((a) => {
        const hay = [
          a.title,
          a.description,
          a.tags.join(' '),
          a.author?.display_name ?? '',
          a.author?.username ?? '',
          a.author?.bio ?? '',
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    const total = apps.length;
    const page = apps.slice(offset, offset + limit);
    return c.json({ applications: page, total, has_more: offset + page.length < total });
  });

  // --- My Applications ---
  api.get('/applications/mine', (c) => {
    const user = c.get('user');
    const rows = db
      .prepare("SELECT * FROM applications WHERE user_id = ? AND status != 'archived' ORDER BY id DESC")
      .all(user.id) as Record<string, unknown>[];
    return c.json({ applications: enrichApps(rows, user.id) });
  });

  // --- Resumes / Paid Commissions Catalog ---
  api.get('/resumes', (c) => {
    const user = c.get('user');
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const software = (c.req.query('software') ?? '').trim();
    const openOnly = c.req.query('open_only') === 'true';

    const rows = db
      .prepare(
        `SELECT a.* FROM applications a
         JOIN users u ON u.id = a.user_id
         WHERE (a.status = 'active' OR (a.status = 'pending' AND a.user_id = ?))
           AND a.category = 'resume'
           AND u.is_banned = 0
           AND a.user_id NOT IN (SELECT blocked_user_id FROM user_blocks WHERE user_id = ?)
         ORDER BY
           CASE WHEN a.promoted_until != '' AND a.promoted_until > datetime('now') THEN 1 ELSE 0 END DESC,
           RANDOM()`
      )
      .all(user.id, user.id) as Record<string, unknown>[];

    let apps = enrichApps(rows, user.id);

    if (!user.show_nsfw) {
      apps = apps.filter((a) => a.age_rating !== '18+' || a.user_id === user.id);
    }
    if (openOnly) {
      apps = apps.filter((a) => (a.availability ?? 'open') === 'open');
    }
    if (software) {
      const swLower = software.toLowerCase();
      apps = apps.filter((a) => (a.software ?? []).some((s) => s.toLowerCase() === swLower));
    }
    if (q) {
      apps = apps.filter((a) => {
        const hay = [
          a.title,
          a.description,
          a.author?.display_name ?? '',
          ...a.tags,
          ...(a.software ?? []),
          ...(a.grades ?? []).map((g) => g.name),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    return c.json({ resumes: apps });
  });

  api.post('/applications', async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const category = String(body.category ?? 'art_friend');

    if (category === 'resume') {
      const maxSlots = Number(user.max_resume_slots ?? 2);
      const resumeCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM applications WHERE user_id = ? AND category = 'resume' AND status IN ('active', 'pending')"
          )
          .get(user.id) as { c: number }
      ).c;
      if (resumeCount >= maxSlots && !user.is_admin) {
        return c.json(
          {
            error: `Можна створити не більше ${maxSlots} активних карток "Резюме / Послуги". Видаліть одну з поточних, щоб додати нову.`,
          },
          400
        );
      }
    } else {
      // Enforce max 3 active/pending regular applications per user
      const currentCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM applications WHERE user_id = ? AND category != 'resume' AND status IN ('active', 'pending')"
          )
          .get(user.id) as { c: number }
      ).c;
      if (currentCount >= 3) {
        return c.json(
          { error: 'Максимум 3 активні заявки від одного користувача. Видаліть одну з поточних, щоб створити нову.' },
          400
        );
      }
    }
    if (category === 'showcase') {
      const nonShowcaseCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM applications WHERE user_id = ? AND category != 'showcase' AND status IN ('active', 'pending')"
          )
          .get(user.id) as { c: number }
      ).c;
      if (nonShowcaseCount === 0 && !user.is_admin) {
        return c.json(
          {
            error:
              'Щоб створити Портфоліо, спочатку додайте хоча б одну заявку для знайомства (Арт-друг, Колаборація або Команда).',
          },
          400
        );
      }

      const showcaseCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM applications WHERE user_id = ? AND category = 'showcase' AND status IN ('active', 'pending')"
          )
          .get(user.id) as { c: number }
      ).c;
      if (showcaseCount >= 1) {
        return c.json(
          { error: 'Можна мати лише 1 активну заявку в категорії "Портфоліо / Самопрезентація".' },
          400
        );
      }
    }

    const title = String(body.title ?? '').trim().slice(0, 120);
    const description = String(body.description ?? '').trim().slice(0, 1000);
    if (containsLinksOrMentions(title) || containsLinksOrMentions(description)) {
      return c.json(
        { error: 'Посилання та @згадки заборонені в анкетах. Обмінятися Telegram можна в чаті після метчу.' },
        400
      );
    }
    const tags = Array.isArray(body.tags)
      ? body.tags.map((t: unknown) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 15)
      : [];
    const details = Array.isArray(body.details)
      ? body.details.map((d: unknown) => String(d).trim().slice(0, 40)).filter(Boolean).slice(0, 6)
      : [];

    const tagCheck = validateCustomTags(tags);
    if (!tagCheck.ok) {
      return c.json({ error: `Тег "${tagCheck.badTag}" містить неприпустиму лексику` }, 400);
    }

    const artworks =
      Array.isArray(body.artworks) && body.artworks.length > 0
        ? body.artworks.map(String).slice(0, 9)
        : [user.cover_url || '/uploads/covers/cover_3.png'];

    if (!title || !description) {
      return c.json({ error: 'Заповніть заголовок і опис заявки' }, 400);
    }

    const isAi = Boolean(body.is_ai);
    const aiDetectedReason = typeof body.ai_detected_reason === 'string' ? body.ai_detected_reason.slice(0, 120) : '';
    const rateAmount = typeof body.rate_amount === 'string' ? body.rate_amount.trim().slice(0, 40) : '';
    const rateCurrency = ['UAH', 'USD', 'EUR'].includes(String(body.rate_currency))
      ? String(body.rate_currency)
      : 'UAH';
    const software = Array.isArray(body.software)
      ? body.software.map((s: unknown) => String(s).trim().slice(0, 32)).filter(Boolean).slice(0, 12)
      : [];
    const grades = Array.isArray(body.grades)
      ? body.grades
          .filter((g: unknown) => g && typeof g === 'object')
          .map((g: Record<string, unknown>) => ({
            name: String(g.name ?? '').trim().slice(0, 60),
            duration: String(g.duration ?? '').trim().slice(0, 20),
            price: String(g.price ?? '').trim().slice(0, 20),
            is_addon: Boolean(g.is_addon),
          }))
          .filter((g: { name: string; price: string }) => g.name || g.price)
          .slice(0, 4)
      : [];
    if (grades.some((g: { name: string }) => containsLinksOrMentions(g.name))) {
      return c.json({ error: 'Посилання та @згадки заборонені в назвах грейдів.' }, 400);
    }
    const availability = ['open', 'queue', 'closed'].includes(String(body.availability))
      ? String(body.availability)
      : 'open';
    const tagRating = detectAgeRatingFromTags(tags);
    const ageRating =
      body.age_rating === '18+' || tagRating === '18+'
        ? '18+'
        : body.age_rating === '16+' || tagRating === '16+'
        ? '16+'
        : 'all';

    // Always route 18+ or AI-flagged submissions to pre-moderation (unless admin explicitly testing)
    const premod = getSetting('premoderation', 'false') === 'true';
    const needsModeration = premod || ageRating === '18+' || (isAi && Boolean(aiDetectedReason));
    const status = needsModeration && !user.is_admin ? 'pending' : 'active';

    const info = db
      .prepare(
        `INSERT INTO applications (user_id, category, title, description, tags, details, artworks, is_ai, ai_detected_reason, age_rating, rate_amount, rate_currency, software, grades, availability, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        category,
        title,
        description,
        JSON.stringify(tags),
        JSON.stringify(details),
        JSON.stringify(artworks),
        isAi ? 1 : 0,
        aiDetectedReason,
        ageRating,
        rateAmount,
        rateCurrency,
        JSON.stringify(software),
        JSON.stringify(grades),
        availability,
        status
      );

    const row = db.prepare('SELECT * FROM applications WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<
      string,
      unknown
    >;

    return c.json({ application: enrichApps([row], user.id)[0], sent_to_moderation: status === 'pending' }, 201);
  });

  api.put('/applications/:id', async (c) => {
    const user = c.get('user');
    const id = Number(c.req.param('id'));
    const existing = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return c.json({ error: 'Заявку не знайдено' }, 404);
    if (Number(existing.user_id) !== user.id && !user.is_admin) {
      return c.json({ error: 'Немає прав' }, 403);
    }

    const body = await c.req.json();
    const title = String(body.title ?? existing.title).trim().slice(0, 120);
    const description = String(body.description ?? existing.description).trim().slice(0, 1000);
    if (!title || !description) {
      return c.json({ error: 'Заповніть заголовок і опис заявки' }, 400);
    }
    if (containsLinksOrMentions(title) || containsLinksOrMentions(description)) {
      return c.json(
        { error: 'Посилання та @згадки заборонені в анкетах. Обмінятися Telegram можна в чаті після метчу.' },
        400
      );
    }

    const tags = Array.isArray(body.tags)
      ? body.tags.map((t: unknown) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 15)
      : JSON.parse(String(existing.tags || '[]'));
    const details = Array.isArray(body.details)
      ? body.details.map((d: unknown) => String(d).trim().slice(0, 40)).filter(Boolean).slice(0, 6)
      : JSON.parse(String(existing.details || '[]'));
    const tagCheck = validateCustomTags(tags);
    if (!tagCheck.ok) {
      return c.json({ error: `Тег "${tagCheck.badTag}" містить неприпустиму лексику` }, 400);
    }

    const artworks =
      Array.isArray(body.artworks) && body.artworks.length > 0
        ? body.artworks.map(String).slice(0, 9)
        : [user.cover_url || '/uploads/covers/cover_3.png'];

    const isAi = typeof body.is_ai === 'boolean' ? (body.is_ai ? 1 : 0) : Number(existing.is_ai ?? 0);
    const rateAmount =
      typeof body.rate_amount === 'string' ? body.rate_amount.trim().slice(0, 40) : String(existing.rate_amount ?? '');
    const rateCurrency = ['UAH', 'USD', 'EUR'].includes(String(body.rate_currency))
      ? String(body.rate_currency)
      : String(existing.rate_currency ?? 'UAH');
    const software = Array.isArray(body.software)
      ? body.software.map((s: unknown) => String(s).trim().slice(0, 32)).filter(Boolean).slice(0, 12)
      : JSON.parse(String(existing.software || '[]'));
    const grades = Array.isArray(body.grades)
      ? body.grades
          .filter((g: unknown) => g && typeof g === 'object')
          .map((g: Record<string, unknown>) => ({
            name: String(g.name ?? '').trim().slice(0, 60),
            duration: String(g.duration ?? '').trim().slice(0, 20),
            price: String(g.price ?? '').trim().slice(0, 20),
            is_addon: Boolean(g.is_addon),
          }))
          .filter((g: { name: string; price: string }) => g.name || g.price)
          .slice(0, 4)
      : JSON.parse(String(existing.grades || '[]'));
    if (grades.some((g: { name: string }) => containsLinksOrMentions(g.name))) {
      return c.json({ error: 'Посилання та @згадки заборонені в назвах грейдів.' }, 400);
    }
    const availability = ['open', 'queue', 'closed'].includes(String(body.availability))
      ? String(body.availability)
      : String(existing.availability ?? 'open');
    const tagRating = detectAgeRatingFromTags(tags);
    const ageRating = Number(existing.age_rating_locked)
      ? String(existing.age_rating ?? 'all')
      : body.age_rating === '18+' || tagRating === '18+'
      ? '18+'
      : body.age_rating === '16+' || tagRating === '16+'
      ? '16+'
      : 'all';

    const nextStatus = existing.status === 'revision' ? 'pending' : String(existing.status);
    db.prepare(
      `UPDATE applications
       SET title = ?, description = ?, tags = ?, details = ?, artworks = ?, is_ai = ?, age_rating = ?, rate_amount = ?, rate_currency = ?, software = ?, grades = ?, availability = ?, status = ?, moderation_note = ?
       WHERE id = ?`
    ).run(
      title,
      description,
      JSON.stringify(tags),
      JSON.stringify(details),
      JSON.stringify(artworks),
      isAi,
      ageRating,
      rateAmount,
      rateCurrency,
      JSON.stringify(software),
      JSON.stringify(grades),
      availability,
      nextStatus,
      existing.status === 'revision' ? '' : String(existing.moderation_note ?? ''),
      id
    );

    const updated = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as Record<string, unknown>;
    return c.json({ application: enrichApps([updated], user.id)[0] });
  });

  api.delete('/applications/:id', (c) => {
    const user = c.get('user');
    const id = Number(c.req.param('id'));
    const app = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!app) return c.json({ error: 'Заявку не знайдено' }, 404);
    if (Number(app.user_id) !== user.id && !user.is_admin) {
      return c.json({ error: 'Немає прав' }, 403);
    }
    // Soft-delete (archive) so active chats & responses bound to user profiles are NEVER deleted
    db.prepare("UPDATE applications SET status = 'archived' WHERE id = ?").run(id);
    return c.json({ ok: true });
  });

  // --- Favorites ---
  api.get('/favorites', (c) => {
    const user = c.get('user');
    const rows = db
      .prepare(
        `SELECT a.* FROM applications a
         JOIN favorites f ON f.application_id = a.id
         WHERE f.user_id = ? AND a.status = 'active'
         ORDER BY f.id DESC`
      )
      .all(user.id) as Record<string, unknown>[];
    return c.json({ applications: enrichApps(rows, user.id) });
  });

  api.post('/favorites/:appId/toggle', async (c) => {
    const user = c.get('user');
    const appId = Number(c.req.param('appId'));
    const body = await c.req.json().catch(() => ({} as Record<string, unknown>));

    const appRow = appId > 0
      ? (db.prepare('SELECT id, user_id FROM applications WHERE id = ?').get(appId) as
          | { id: number; user_id: number }
          | undefined)
      : undefined;
    const targetUserId = appRow ? Number(appRow.user_id) : Number(body.target_user_id || 0);

    if (targetUserId > 0) {
      const existingAny = db
        .prepare(
          `SELECT f.id FROM favorites f
           JOIN applications a ON a.id = f.application_id
           WHERE f.user_id = ? AND a.user_id = ?
           LIMIT 1`
        )
        .get(user.id, targetUserId);

      if (existingAny) {
        db.prepare(
          `DELETE FROM favorites
           WHERE user_id = ? AND application_id IN (SELECT id FROM applications WHERE user_id = ?)`
        ).run(user.id, targetUserId);
        return c.json({ is_favorited: false });
      }
      if (appRow) {
        db.prepare('INSERT OR IGNORE INTO favorites (user_id, application_id) VALUES (?, ?)').run(user.id, appRow.id);
        return c.json({ is_favorited: true });
      }
      return c.json({ is_favorited: false });
    }

    const existing = db
      .prepare('SELECT id FROM favorites WHERE user_id = ? AND application_id = ?')
      .get(user.id, appId);

    if (existing) {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND application_id = ?').run(user.id, appId);
      return c.json({ is_favorited: false });
    }
    db.prepare('INSERT OR IGNORE INTO favorites (user_id, application_id) VALUES (?, ?)').run(user.id, appId);
    return c.json({ is_favorited: true });
  });

  // --- Responses / Matches ---
  api.get('/responses', (c) => {
    const user = c.get('user');
    const incomingRows = db
      .prepare('SELECT * FROM responses WHERE to_user_id = ? ORDER BY id DESC')
      .all(user.id) as Record<string, unknown>[];
    const outgoingRows = db
      .prepare('SELECT * FROM responses WHERE from_user_id = ? ORDER BY id DESC')
      .all(user.id) as Record<string, unknown>[];

    return c.json({
      incoming: incomingRows.map((r) => enrichResponse(r, user.id)),
      outgoing: outgoingRows.map((r) => enrichResponse(r, user.id)),
    });
  });

  api.post('/responses', async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const appId = Number(body.application_id);
    const kind = body.kind === 'like' ? 'like' : 'response';
    const message = String(body.message ?? '').trim().slice(0, 400);

    if (message && containsLinksOrMentions(message)) {
      return c.json(
        { error: 'Посилання та @згадки заборонені у першому відгуку. Обмінятися Telegram можна в чаті після метчу.' },
        400
      );
    }

    const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(appId) as Record<string, unknown> | undefined;
    if (!appRow) return c.json({ error: 'Заявку не знайдено' }, 404);
    const toUserId = Number(appRow.user_id);
    if (toUserId === user.id) return c.json({ error: 'Не можна відгукнутися на власну заявку' }, 400);

    // Users without any application can only send a silent like (not a text response)
    if (kind === 'response') {
      const ownAppsCount = (
        db
          .prepare("SELECT COUNT(*) as c FROM applications WHERE user_id = ? AND status IN ('active', 'pending')")
          .get(user.id) as { c: number }
      ).c;
      if (ownAppsCount === 0) {
        return c.json(
          { error: 'Щоб написати відгук, спочатку створіть власну анкету. Поки що можна поставити лайк!' },
          400
        );
      }
      if (message && containsLinksOrMentions(message)) {
        return c.json(
          { error: 'Передача контактів, посилань, пошти та номерів телефону заборонена. Обмінятися Telegram можна в чаті кнопкою "Дати TG".' },
          400
        );
      }
    }

    // If an accepted chat ALREADY exists between these two users (in either direction), reuse it instead of creating a duplicate!
    const existingMatch = db
      .prepare(
        `SELECT * FROM responses
         WHERE status = 'accepted'
           AND ((from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?))
         ORDER BY id ASC LIMIT 1`
      )
      .get(user.id, toUserId, toUserId, user.id) as Record<string, unknown> | undefined;

    if (existingMatch) {
      if (kind === 'like') {
        db.prepare(
          `INSERT OR IGNORE INTO responses (application_id, from_user_id, to_user_id, kind, message, status)
           VALUES (?, ?, ?, 'like', '', 'accepted')`
        ).run(appId, user.id, toUserId);
      } else if (message) {
        db.prepare('INSERT INTO chat_messages (response_id, sender_id, text) VALUES (?, ?, ?)').run(
          Number(existingMatch.id),
          user.id,
          message
        );
      }
      return c.json({ response: enrichResponse(existingMatch, user.id), already_matched: true }, 200);
    }

    // Check for reverse pending request from target user -> instant SUPER MATCH!
    const reversePending = db
      .prepare(
        `SELECT * FROM responses
         WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'
         ORDER BY id DESC LIMIT 1`
      )
      .get(toUserId, user.id) as Record<string, unknown> | undefined;

    if (reversePending) {
      const matchId = Number(reversePending.id);
      db.prepare("UPDATE responses SET status = 'accepted' WHERE id = ?").run(matchId);
      // If the reverse pending had a text message, seed it into chat_messages
      const reverseMsg = String(reversePending.message ?? '').trim();
      if (reverseMsg && reversePending.kind === 'response') {
        const existingMsgs = (
          db.prepare('SELECT COUNT(*) as c FROM chat_messages WHERE response_id = ?').get(matchId) as { c: number }
        ).c;
        if (existingMsgs === 0) {
          db.prepare('INSERT INTO chat_messages (response_id, sender_id, text) VALUES (?, ?, ?)').run(
            matchId,
            toUserId,
            reverseMsg
          );
        }
      }
      if (message) {
        db.prepare('INSERT INTO chat_messages (response_id, sender_id, text) VALUES (?, ?, ?)').run(
          matchId,
          user.id,
          message
        );
      }
      // Also record the mutual like so likes_received increments fairly
      db.prepare(
        `INSERT OR IGNORE INTO responses (application_id, from_user_id, to_user_id, kind, message, status)
         VALUES (?, ?, ?, 'like', '', 'accepted')`
      ).run(appId, user.id, toUserId);

      const targetUser = getUserById(toUserId);
      if (targetUser && targetUser.notifications_enabled) {
        await notifyUser(
          targetUser.telegram_id,
          `✨🎉 <b>СУПЕР МЕТЧ у MOKI!</b>\nВи з <b>${user.display_name}</b> взаємно вподобали одне одного! Чат вже відкрито.`,
          process.env.WEBAPP_URL
        );
      }

      const updatedMatch = db.prepare('SELECT * FROM responses WHERE id = ?').get(matchId) as Record<string, unknown>;
      return c.json(
        {
          response: enrichResponse(updatedMatch, user.id),
          super_match: true,
        },
        200
      );
    }

    try {
      const storedMsg = kind === 'like' ? '' : message || 'Привіт! Мені дуже сподобалася твоя анкета ✨';
      const info = db
        .prepare(
          `INSERT INTO responses (application_id, from_user_id, to_user_id, kind, message, status)
           VALUES (?, ?, ?, ?, ?, 'pending')`
        )
        .run(appId, user.id, toUserId, kind, storedMsg);

      const targetUser = getUserById(toUserId);
      if (targetUser && targetUser.notifications_enabled) {
        const pushText =
          kind === 'like'
            ? `❤️ <b>У вас нове вподобання в MOKI від ${user.display_name}!</b>`
            : `💜 <b>У вас новий відгук у MOKI від ${user.display_name}!</b>`;
        await notifyUser(targetUser.telegram_id, pushText, process.env.WEBAPP_URL);
      }

      const respRow = db.prepare('SELECT * FROM responses WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<
        string,
        unknown
      >;
      return c.json({ response: enrichResponse(respRow, user.id) }, 201);
    } catch {
      return c.json({ error: 'Ви вже відгукнулися або лайкнули цю заявку' }, 409);
    }
  });

  api.delete('/responses/:id', (c) => {
    const user = c.get('user');
    const id = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT id, from_user_id, status FROM responses WHERE id = ?')
      .get(id) as { id: number; from_user_id: number; status: string } | undefined;
    if (!existing) return c.json({ error: 'Відгук не знайдено' }, 404);
    if (Number(existing.from_user_id) !== user.id) {
      return c.json({ error: 'Можна відкликати лише власний відгук' }, 403);
    }
    if (existing.status === 'accepted') {
      return c.json({ error: 'Прийнятий чат не можна відкликати як заявку' }, 400);
    }
    db.prepare('DELETE FROM responses WHERE id = ? AND from_user_id = ?').run(id, user.id);
    return c.json({ ok: true });
  });

  api.patch('/responses/:id', async (c) => {
    const user = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const status = body.status === 'accepted' ? 'accepted' : 'rejected';

    const row = db.prepare('SELECT * FROM responses WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) return c.json({ error: 'Відгук не знайдено' }, 404);
    if (Number(row.to_user_id) !== user.id) return c.json({ error: 'Немає прав' }, 403);

    if (status === 'accepted') {
      const fromId = Number(row.from_user_id);
      const toId = Number(row.to_user_id);

      // Check if an accepted match already exists between these two users; if so, merge into it
      const existingMatch = db
        .prepare(
          `SELECT * FROM responses
           WHERE status = 'accepted' AND id != ?
             AND ((from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?))
           ORDER BY id ASC LIMIT 1`
        )
        .get(id, fromId, toId, toId, fromId) as Record<string, unknown> | undefined;

      if (existingMatch) {
        const msg = String(row.message ?? '').trim();
        if (msg) {
          db.prepare('INSERT INTO chat_messages (response_id, sender_id, text) VALUES (?, ?, ?)').run(
            Number(existingMatch.id),
            fromId,
            msg
          );
        }
        db.prepare('DELETE FROM responses WHERE id = ?').run(id);
        return c.json({ response: enrichResponse(existingMatch, user.id), merged: true });
      }
    }

    db.prepare('UPDATE responses SET status = ? WHERE id = ?').run(status, id);

    if (status === 'accepted') {
      const fromUser = getUserById(Number(row.from_user_id));
      if (fromUser && fromUser.notifications_enabled) {
        await notifyUser(
          fromUser.telegram_id,
          `✨ <b>У вас новий метч у MOKI з ${user.display_name}!</b>\nВідкрий внутрішній чат у додатку.`,
          process.env.WEBAPP_URL
        );
      }
    }

    const updated = db.prepare('SELECT * FROM responses WHERE id = ?').get(id) as Record<string, unknown>;
    return c.json({ response: enrichResponse(updated, user.id) });
  });

  // --- Minor In-App Chat (for accepted matches, with explicit Telegram handle sharing) ---
  api.get('/chats/:responseId/messages', (c) => {
    const me = c.get('user');
    const responseId = Number(c.req.param('responseId'));
    const respRow = db.prepare('SELECT * FROM responses WHERE id = ?').get(responseId) as
      | Record<string, unknown>
      | undefined;
    if (!respRow) return c.json({ error: 'Чат не знайдено' }, 404);
    if (Number(respRow.from_user_id) !== me.id && Number(respRow.to_user_id) !== me.id) {
      return c.json({ error: 'Немає доступу до цього чату' }, 403);
    }
    if (respRow.status !== 'accepted') {
      return c.json({ error: 'Чат доступний лише після прийнятого метчу' }, 400);
    }

    const msgRows = db
      .prepare(
        `SELECT * FROM (
           SELECT * FROM chat_messages WHERE response_id = ? ORDER BY id DESC LIMIT 300
         ) sub ORDER BY sub.id ASC`
      )
      .all(responseId) as Record<string, unknown>[];

    const peerId = Number(respRow.from_user_id) === me.id ? Number(respRow.to_user_id) : Number(respRow.from_user_id);
    const peerUser = getUserById(peerId);
    const nameById = new Map<number, string>([
      [me.id, me.display_name],
      [peerId, peerUser?.display_name ?? 'Співрозмовник'],
    ]);

    const replyIds = Array.from(
      new Set(
        msgRows
          .map((m) => (m.reply_to_id ? Number(m.reply_to_id) : 0))
          .filter((rid) => rid > 0)
      )
    );
    const replyMap = new Map<
      number,
      { id: number; sender_id: number; sender_name: string; text: string; image_url: string }
    >();
    if (replyIds.length > 0) {
      const placeholders = replyIds.map(() => '?').join(',');
      const rRows = db
        .prepare(`SELECT id, sender_id, text, image_url FROM chat_messages WHERE id IN (${placeholders})`)
        .all(...replyIds) as Record<string, unknown>[];
      for (const rr of rRows) {
        const sid = Number(rr.sender_id);
        replyMap.set(Number(rr.id), {
          id: Number(rr.id),
          sender_id: sid,
          sender_name: nameById.get(sid) ?? 'Користувач',
          text: String(rr.text ?? ''),
          image_url: String(rr.image_url ?? ''),
        });
      }
    }

    const messages = msgRows.map((m) => {
      const replyToId = m.reply_to_id ? Number(m.reply_to_id) : null;
      const imgs = parseChatImages(m.image_url);
      return {
        id: Number(m.id),
        response_id: Number(m.response_id),
        sender_id: Number(m.sender_id),
        text: String(m.text ?? ''),
        image_url: imgs[0] ?? '',
        image_urls: imgs,
        edited_at: String(m.edited_at ?? ''),
        reactions: JSON.parse(String(m.reactions || '{}')) as Record<string, string>,
        reply_to_id: replyToId,
        reply_to: replyToId ? replyMap.get(replyToId) ?? null : null,
        created_at: String(m.created_at ?? ''),
      };
    });

    // Mark all currently loaded messages as read for the viewer (and clear any legacy duplicate match rows with same peer)
    const maxPeerMsg = (
      db
        .prepare(
          `SELECT COALESCE(MAX(m.id), 0) as mid
           FROM chat_messages m
           JOIN responses r ON r.id = m.response_id
           WHERE r.status = 'accepted'
             AND ((r.from_user_id = ? AND r.to_user_id = ?) OR (r.from_user_id = ? AND r.to_user_id = ?))`
        )
        .get(me.id, peerId, peerId, me.id) as { mid: number }
    ).mid;
    if (maxPeerMsg > 0) {
      db.prepare(
        `UPDATE responses SET from_last_read_msg_id = MAX(from_last_read_msg_id, ?)
         WHERE status = 'accepted' AND from_user_id = ? AND to_user_id = ?`
      ).run(maxPeerMsg, me.id, peerId);
      db.prepare(
        `UPDATE responses SET to_last_read_msg_id = MAX(to_last_read_msg_id, ?)
         WHERE status = 'accepted' AND to_user_id = ? AND from_user_id = ?`
      ).run(maxPeerMsg, me.id, peerId);
      if (Number(respRow.from_user_id) === me.id) {
        respRow.from_last_read_msg_id = Math.max(Number(respRow.from_last_read_msg_id ?? 0), maxPeerMsg);
      } else {
        respRow.to_last_read_msg_id = Math.max(Number(respRow.to_last_read_msg_id ?? 0), maxPeerMsg);
      }
    }

    const dmMap = dmTypingMap.get(responseId);
    const peerExp = dmMap?.get(peerId) ?? 0;
    const peerTyping = peerExp > Date.now();

    const peerLastReadMsgId =
      Number(respRow.from_user_id) === me.id
        ? Number(respRow.to_last_read_msg_id ?? 0)
        : Number(respRow.from_last_read_msg_id ?? 0);

    return c.json({
      response: enrichResponse(respRow, me.id),
      messages,
      peer_typing: peerTyping,
      peer_last_read_msg_id: peerLastReadMsgId,
    });
  });

  api.post('/chats/:responseId/typing', (c) => {
    const me = c.get('user');
    const responseId = Number(c.req.param('responseId'));
    let m = dmTypingMap.get(responseId);
    if (!m) {
      m = new Map();
      dmTypingMap.set(responseId, m);
    }
    m.set(me.id, Date.now() + 7000);
    return c.json({ ok: true });
  });

  api.post('/chats/:responseId/messages', async (c) => {
    const me = c.get('user');
    const responseId = Number(c.req.param('responseId'));
    const body = await c.req.json();
    const text = String(body.text ?? '').trim().slice(0, 600);
    const { stored: imageUrl, urls: imageUrls } = serializeChatImages(body);
    const rawReplyId = body.reply_to_id ? Number(body.reply_to_id) : null;
    if (!text && imageUrls.length === 0) return c.json({ error: 'Повідомлення порожнє' }, 400);
    if (!me.is_admin && text && containsLinksOrMentions(text)) {
      return c.json(
        {
          error:
            'Передача контактів, посилань, пошти та номерів телефону заборонена. Для обміну Telegram скористайтеся кнопкою "Дати TG" зверху.',
        },
        400
      );
    }

    const respRow = db.prepare('SELECT * FROM responses WHERE id = ?').get(responseId) as
      | Record<string, unknown>
      | undefined;
    if (!respRow || respRow.status !== 'accepted') return c.json({ error: 'Чат недоступний' }, 404);
    const fromId = Number(respRow.from_user_id);
    const toId = Number(respRow.to_user_id);
    if (fromId !== me.id && toId !== me.id) return c.json({ error: 'Немає доступу' }, 403);

    const spamErr = checkChatAntiSpam(me.id, `dm:${responseId}`, text, me.is_admin);
    if (spamErr) return c.json({ error: spamErr }, 429);

    // Server-side idempotency guard: prevent accidental double-sends within 3 seconds
    const recentDup = db
      .prepare(
        `SELECT * FROM chat_messages
         WHERE response_id = ? AND sender_id = ? AND text = ? AND image_url = ?
           AND created_at >= datetime('now', '-3 seconds')
         ORDER BY id DESC LIMIT 1`
      )
      .get(responseId, me.id, text, imageUrl) as Record<string, unknown> | undefined;
    if (recentDup) {
      return c.json(
        {
          message: {
            id: Number(recentDup.id),
            response_id: Number(recentDup.response_id),
            sender_id: Number(recentDup.sender_id),
            text: String(recentDup.text ?? ''),
            image_url: String(recentDup.image_url ?? ''),
            edited_at: String(recentDup.edited_at ?? ''),
            reactions: JSON.parse(String(recentDup.reactions || '{}')) as Record<string, string>,
            created_at: String(recentDup.created_at ?? ''),
          },
        },
        200
      );
    }

    let validReplyId: number | null = null;
    let replyToObj: { id: number; sender_id: number; sender_name: string; text: string; image_url: string } | null = null;
    if (rawReplyId && Number.isFinite(rawReplyId)) {
      const rRow = db
        .prepare('SELECT id, sender_id, text, image_url FROM chat_messages WHERE id = ? AND response_id = ?')
        .get(rawReplyId, responseId) as Record<string, unknown> | undefined;
      if (rRow) {
        validReplyId = Number(rRow.id);
        const rSenderId = Number(rRow.sender_id);
        const rSender = rSenderId === me.id ? me : getUserById(rSenderId);
        replyToObj = {
          id: validReplyId,
          sender_id: rSenderId,
          sender_name: rSender?.display_name ?? 'Користувач',
          text: String(rRow.text ?? ''),
          image_url: String(rRow.image_url ?? ''),
        };
      }
    }

    const info = db
      .prepare('INSERT INTO chat_messages (response_id, sender_id, text, image_url, reply_to_id) VALUES (?, ?, ?, ?, ?)')
      .run(responseId, me.id, text, imageUrl, validReplyId);
    dmTypingMap.get(responseId)?.delete(me.id);

    const newMsgId = Number(info.lastInsertRowid);
    if (fromId === me.id) {
      db.prepare('UPDATE responses SET from_last_read_msg_id = MAX(from_last_read_msg_id, ?) WHERE id = ?').run(
        newMsgId,
        responseId
      );
    } else {
      db.prepare('UPDATE responses SET to_last_read_msg_id = MAX(to_last_read_msg_id, ?) WHERE id = ?').run(
        newMsgId,
        responseId
      );
    }

    const peerId = fromId === me.id ? toId : fromId;
    // Smart anti-spam push: send TG notification if sender hasn't sent another message in this chat within the last 3 minutes
    const recentSentByMe = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM chat_messages
           WHERE response_id = ? AND sender_id = ? AND id < ?
             AND created_at >= datetime('now', '-3 minutes')`
        )
        .get(responseId, me.id, newMsgId) as { c: number }
    ).c;

    const peer = getUserById(peerId);
    if (peer && peer.notifications_enabled && recentSentByMe === 0) {
      const preview = text
        ? text.slice(0, 140)
        : imageUrl.startsWith('/stickers/')
        ? '✨ Стікер MOKI'
        : '🖼️ Зображення';
      const header = Number(respRow.is_tech)
        ? `🛡️ <b>Технічне повідомлення MOKI від ${me.display_name}:</b>`
        : Number(respRow.is_work)
        ? `💼 <b>Робоче повідомлення в MOKI від ${me.display_name}:</b>`
        : `💬 <b>У вас нове повідомлення в MOKI від ${me.display_name}:</b>`;
      await notifyUser(peer.telegram_id, `${header}\n${preview}`, process.env.WEBAPP_URL);
    }

    const row = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(newMsgId) as Record<
      string,
      unknown
    >;
    return c.json(
      {
        message: {
          id: Number(row.id),
          response_id: Number(row.response_id),
          sender_id: Number(row.sender_id),
          text: String(row.text ?? ''),
          image_url: imageUrls[0] ?? '',
          image_urls: imageUrls,
          edited_at: String(row.edited_at ?? ''),
          reactions: {},
          reply_to_id: validReplyId,
          reply_to: replyToObj,
          created_at: String(row.created_at),
        },
      },
      201
    );
  });

  // Edit own chat message
  api.patch('/chats/:responseId/messages/:msgId', async (c) => {
    const me = c.get('user');
    const responseId = Number(c.req.param('responseId'));
    const msgId = Number(c.req.param('msgId'));
    const body = await c.req.json();
    const text = String(body.text ?? '').trim().slice(0, 600);
    if (!text) return c.json({ error: 'Текст повідомлення не може бути порожнім' }, 400);
    if (containsLinksOrMentions(text)) {
      return c.json(
        {
          error:
            'Передача контактів, посилань, пошти та номерів телефону заборонена. Для обміну Telegram скористайтеся кнопкою "Дати TG" зверху.',
        },
        400
      );
    }

    const msgRow = db
      .prepare('SELECT * FROM chat_messages WHERE id = ? AND response_id = ?')
      .get(msgId, responseId) as Record<string, unknown> | undefined;
    if (!msgRow) return c.json({ error: 'Повідомлення не знайдено' }, 404);
    if (Number(msgRow.sender_id) !== me.id) return c.json({ error: 'Можна редагувати лише власні повідомлення' }, 403);

    db.prepare("UPDATE chat_messages SET text = ?, edited_at = datetime('now') WHERE id = ?").run(text, msgId);
    const updated = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(msgId) as Record<string, unknown>;
    return c.json({
      message: {
        id: Number(updated.id),
        response_id: Number(updated.response_id),
        sender_id: Number(updated.sender_id),
        text: String(updated.text ?? ''),
        image_url: String(updated.image_url ?? ''),
        edited_at: String(updated.edited_at ?? ''),
        reactions: JSON.parse(String(updated.reactions || '{}')) as Record<string, string>,
        created_at: String(updated.created_at ?? ''),
      },
    });
  });

  // Toggle emoji reaction on a chat message
  api.post('/chats/:responseId/messages/:msgId/react', async (c) => {
    const me = c.get('user');
    const responseId = Number(c.req.param('responseId'));
    const msgId = Number(c.req.param('msgId'));
    const body = await c.req.json();
    const allowed = ['❤️', '👍', '🔥', '😂', '😢', '✨'];
    const emoji = String(body.emoji ?? '');
    if (!allowed.includes(emoji)) return c.json({ error: 'Недопустима реакція' }, 400);

    const respRow = db.prepare('SELECT * FROM responses WHERE id = ?').get(responseId) as
      | Record<string, unknown>
      | undefined;
    if (!respRow || (Number(respRow.from_user_id) !== me.id && Number(respRow.to_user_id) !== me.id)) {
      return c.json({ error: 'Немає доступу' }, 403);
    }

    const msgRow = db
      .prepare('SELECT * FROM chat_messages WHERE id = ? AND response_id = ?')
      .get(msgId, responseId) as Record<string, unknown> | undefined;
    if (!msgRow) return c.json({ error: 'Повідомлення не знайдено' }, 404);

    const reactions: Record<string, string> = JSON.parse(String(msgRow.reactions || '{}'));
    const key = String(me.id);
    if (reactions[key] === emoji) {
      delete reactions[key];
    } else {
      reactions[key] = emoji;
    }

    db.prepare('UPDATE chat_messages SET reactions = ? WHERE id = ?').run(JSON.stringify(reactions), msgId);
    return c.json({ reactions });
  });

  api.post('/chats/:responseId/share-telegram', async (c) => {
    const me = c.get('user');
    const responseId = Number(c.req.param('responseId'));
    const respRow = db.prepare('SELECT * FROM responses WHERE id = ?').get(responseId) as
      | Record<string, unknown>
      | undefined;
    if (!respRow || respRow.status !== 'accepted') return c.json({ error: 'Чат недоступний' }, 404);

    const fromId = Number(respRow.from_user_id);
    const toId = Number(respRow.to_user_id);
    if (fromId !== me.id && toId !== me.id) return c.json({ error: 'Немає доступу' }, 403);
    if (!me.username) {
      return c.json({ error: 'У вашому профілі не вказано Telegram @username. Додайте його в редагуванні профілю.' }, 400);
    }

    const msgCount = (
      db.prepare('SELECT COUNT(*) as c FROM chat_messages WHERE response_id = ?').get(responseId) as { c: number }
    ).c;
    const MIN_MESSAGES_FOR_TG = 10;
    if (msgCount < MIN_MESSAGES_FOR_TG) {
      return c.json(
        {
          error: `Поділитися Telegram можна після ${MIN_MESSAGES_FOR_TG} повідомлень у чаті (зараз ${msgCount}/${MIN_MESSAGES_FOR_TG}). Поспілкуйтеся трохи тут!`,
        },
        400
      );
    }

    if (fromId === me.id) {
      db.prepare('UPDATE responses SET from_shared_tg = 1 WHERE id = ?').run(responseId);
    } else {
      db.prepare('UPDATE responses SET to_shared_tg = 1 WHERE id = ?').run(responseId);
    }

    db.prepare('INSERT INTO chat_messages (response_id, sender_id, text) VALUES (?, ?, ?)').run(
      responseId,
      me.id,
      `🔗 ${me.display_name} поділився(-лась) своїм контактом Telegram: @${me.username}`
    );

    const updated = db.prepare('SELECT * FROM responses WHERE id = ?').get(responseId) as Record<string, unknown>;
    return c.json({ response: enrichResponse(updated, me.id) });
  });

  // Pin / unpin favorite chat to top
  api.post('/chats/:peerUserId/pin', (c) => {
    const me = c.get('user');
    const peerUserId = Number(c.req.param('peerUserId'));
    if (!peerUserId || peerUserId === me.id) {
      return c.json({ error: 'Некоректний співрозмовник' }, 400);
    }
    const existing = db
      .prepare('SELECT id FROM pinned_chats WHERE user_id = ? AND peer_user_id = ?')
      .get(me.id, peerUserId);
    if (existing) {
      db.prepare('DELETE FROM pinned_chats WHERE user_id = ? AND peer_user_id = ?').run(me.id, peerUserId);
      return c.json({ is_pinned: false });
    }
    db.prepare('INSERT OR IGNORE INTO pinned_chats (user_id, peer_user_id) VALUES (?, ?)').run(me.id, peerUserId);
    return c.json({ is_pinned: true });
  });

  // --- Admin / Moderator Direct Technical Chat (no match required) ---
  api.post('/admin/direct-chat/:userId', (c) => {
    const me = c.get('user');
    if (!me.is_admin) return c.json({ error: 'Тільки для адмінів та модераторів' }, 403);
    const targetId = Number(c.req.param('userId'));
    if (!targetId || targetId === me.id) return c.json({ error: 'Некоректний користувач' }, 400);
    const targetUser = getUserById(targetId);
    if (!targetUser) return c.json({ error: 'Користувача не знайдено' }, 404);

    // Reuse existing accepted chat if present (and mark it technical if requested)
    const existing = db
      .prepare(
        `SELECT * FROM responses
         WHERE status = 'accepted'
           AND ((from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?))
         ORDER BY id ASC LIMIT 1`
      )
      .get(me.id, targetId, targetId, me.id) as Record<string, unknown> | undefined;

    if (existing) {
      return c.json({ response: enrichResponse(existing, me.id) });
    }

    // Find any application of target user, or create a hidden archived tech placeholder
    let appRow = db
      .prepare('SELECT id FROM applications WHERE user_id = ? ORDER BY id DESC LIMIT 1')
      .get(targetId) as { id: number } | undefined;

    if (!appRow) {
      const appInfo = db
        .prepare(
          `INSERT INTO applications (user_id, category, title, description, tags, artworks, status)
           VALUES (?, 'art_friend', 'Технічний чат MOKI', 'Службове звернення адміністрації', '[]', '[]', 'archived')`
        )
        .run(targetId);
      appRow = { id: Number(appInfo.lastInsertRowid) };
    }

    // Check if there was already a pending/rejected response on this app from me -> upgrade it
    const existingAny = db
      .prepare('SELECT * FROM responses WHERE application_id = ? AND from_user_id = ?')
      .get(appRow.id, me.id) as Record<string, unknown> | undefined;

    if (existingAny) {
      db.prepare("UPDATE responses SET status = 'accepted', is_tech = 1 WHERE id = ?").run(Number(existingAny.id));
      const updated = db.prepare('SELECT * FROM responses WHERE id = ?').get(Number(existingAny.id)) as Record<
        string,
        unknown
      >;
      return c.json({ response: enrichResponse(updated, me.id) });
    }

    const info = db
      .prepare(
        `INSERT INTO responses (application_id, from_user_id, to_user_id, kind, message, status, is_tech)
         VALUES (?, ?, ?, 'response', 'Технічний чат адміністрації MOKI', 'accepted', 1)`
      )
      .run(appRow.id, me.id, targetId);

    const created = db.prepare('SELECT * FROM responses WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<
      string,
      unknown
    >;
    return c.json({ response: enrichResponse(created, me.id) }, 201);
  });

  // --- Direct Work Chat from a Resume Card (no match wait) ---
  api.post('/resumes/:appId/work-chat', (c) => {
    const me = c.get('user');
    const appId = Number(c.req.param('appId'));
    const appRow = db
      .prepare("SELECT id, user_id, title FROM applications WHERE id = ? AND category = 'resume' AND status = 'active'")
      .get(appId) as { id: number; user_id: number; title: string } | undefined;
    if (!appRow) return c.json({ error: 'Резюме не знайдено' }, 404);
    const targetId = Number(appRow.user_id);
    if (targetId === me.id) return c.json({ error: 'Це ваше власне резюме' }, 400);

    // Reuse existing accepted chat with this user if one already exists
    const existing = db
      .prepare(
        `SELECT * FROM responses
         WHERE status = 'accepted'
           AND ((from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?))
         ORDER BY id ASC LIMIT 1`
      )
      .get(me.id, targetId, targetId, me.id) as Record<string, unknown> | undefined;

    if (existing) {
      if (!existing.is_tech && !existing.is_work) {
        db.prepare('UPDATE responses SET is_work = 1 WHERE id = ?').run(Number(existing.id));
        existing.is_work = 1;
      }
      return c.json({ response: enrichResponse(existing, me.id) });
    }

    const existingAny = db
      .prepare('SELECT * FROM responses WHERE application_id = ? AND from_user_id = ?')
      .get(appRow.id, me.id) as Record<string, unknown> | undefined;

    if (existingAny) {
      db.prepare("UPDATE responses SET status = 'accepted', is_work = 1 WHERE id = ?").run(Number(existingAny.id));
      const updated = db.prepare('SELECT * FROM responses WHERE id = ?').get(Number(existingAny.id)) as Record<
        string,
        unknown
      >;
      return c.json({ response: enrichResponse(updated, me.id) });
    }

    const info = db
      .prepare(
        `INSERT INTO responses (application_id, from_user_id, to_user_id, kind, message, status, is_work)
         VALUES (?, ?, ?, 'response', ?, 'accepted', 1)`
      )
      .run(appRow.id, me.id, targetId, `Робочий запит по резюме: ${appRow.title}`);

    const created = db.prepare('SELECT * FROM responses WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<
      string,
      unknown
    >;
    return c.json({ response: enrichResponse(created, me.id) }, 201);
  });

  api.delete('/admin/tech-chat/:responseId', (c) => {
    const me = c.get('user');
    if (!me.is_admin) return c.json({ error: 'Тільки для адмінів та модераторів' }, 403);
    const responseId = Number(c.req.param('responseId'));
    const row = db.prepare('SELECT id, is_tech FROM responses WHERE id = ?').get(responseId) as
      | { id: number; is_tech: number }
      | undefined;
    if (!row) return c.json({ ok: true });
    if (!row.is_tech) return c.json({ error: 'Можна видаляти лише технічні чати' }, 400);
    db.prepare('DELETE FROM responses WHERE id = ?').run(responseId);
    return c.json({ ok: true });
  });

  // --- Group Chats (Admin / Moderator created; no TG share, no TG push) ---
  function canSeeNsfwGroups(u: User): boolean {
    if (u.is_admin) return true;
    return Boolean(u.show_nsfw) && (u.age === null || u.age >= 18);
  }

  api.get('/groups', (c) => {
    const me = c.get('user');
    const allowNsfw = canSeeNsfwGroups(me);
    const rows = db
      .prepare("SELECT * FROM group_chats WHERE is_closed = 0 AND status = 'active' ORDER BY id DESC")
      .all() as Record<string, unknown>[];

    const visibleRows = allowNsfw ? rows : rows.filter((g) => !g.is_nsfw);
    const favGroupRows = db
      .prepare('SELECT group_id FROM user_group_favorites WHERE user_id = ?')
      .all(me.id) as { group_id: number }[];
    const favGroupSet = new Set(favGroupRows.map((r) => Number(r.group_id)));

    const groups = visibleRows.map((g) => {
      const gid = Number(g.id);
      const memberCount = (
        db.prepare('SELECT COUNT(*) as c FROM group_chat_members WHERE group_id = ?').get(gid) as { c: number }
      ).c;
      const messageCount = (
        db.prepare('SELECT COUNT(*) as c FROM group_chat_messages WHERE group_id = ?').get(gid) as { c: number }
      ).c;
      const myMember = db
        .prepare('SELECT last_read_msg_id, is_muted FROM group_chat_members WHERE group_id = ? AND user_id = ?')
        .get(gid, me.id) as { last_read_msg_id: number; is_muted?: number } | undefined;

      const lastRow = db
        .prepare(
          `SELECT m.text, m.image_url, m.created_at, u.display_name as sender_name
           FROM group_chat_messages m
           JOIN users u ON u.id = m.sender_id
           WHERE m.group_id = ?
           ORDER BY m.id DESC LIMIT 1`
        )
        .get(gid) as { text?: string; image_url?: string; created_at?: string; sender_name?: string } | undefined;

      let lastMessage = '';
      let lastMessageAt = String(g.created_at ?? '');
      if (lastRow) {
        const imgUrl = String(lastRow.image_url ?? '');
        const bodyText =
          String(lastRow.text ?? '').trim() ||
          (imgUrl.startsWith('/stickers/') ? '✨ Стікер' : imgUrl ? '🖼️ Зображення' : '');
        lastMessage = lastRow.sender_name ? `${lastRow.sender_name}: ${bodyText}` : bodyText;
        if (lastRow.created_at) lastMessageAt = String(lastRow.created_at);
      }

      let unreadCount = 0;
      if (myMember) {
        unreadCount = (
          db
            .prepare(
              'SELECT COUNT(*) as c FROM group_chat_messages WHERE group_id = ? AND sender_id != ? AND id > ?'
            )
            .get(gid, me.id, Number(myMember.last_read_msg_id ?? 0)) as { c: number }
        ).c;
      }

      return {
        id: gid,
        title: String(g.title ?? ''),
        description: String(g.description ?? ''),
        challenge_id: g.challenge_id !== null && g.challenge_id !== undefined ? Number(g.challenge_id) : null,
        creator_id: Number(g.creator_id),
        is_closed: Boolean(g.is_closed),
        is_nsfw: Boolean(g.is_nsfw),
        avatar_url: String(g.avatar_url ?? ''),
        status: (String(g.status || 'active') as 'pending' | 'active' | 'rejected'),
        member_count: memberCount,
        message_count: messageCount,
        is_member: Boolean(myMember),
        is_muted: Boolean(myMember?.is_muted),
        is_pinned: Boolean(g.is_pinned),
        is_favorite: favGroupSet.has(gid),
        unread_count: unreadCount,
        last_message: lastMessage,
        last_message_at: lastMessageAt,
        created_at: String(g.created_at ?? ''),
      };
    });

    groups.sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
      if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1;
      if (a.is_member !== b.is_member) return a.is_member ? -1 : 1;
      const uDiff = b.unread_count - a.unread_count;
      if (uDiff !== 0) return uDiff;
      return b.last_message_at.localeCompare(a.last_message_at);
    });

    return c.json({ groups });
  });

  api.post('/groups/:id/pin', (c) => {
    const me = c.get('user');
    if (!me.is_admin) return c.json({ error: 'Тільки адміни та модери можуть закріплювати групові чати' }, 403);
    const gid = Number(c.req.param('id'));
    const g = db.prepare('SELECT id, title, is_pinned FROM group_chats WHERE id = ?').get(gid) as
      | { id: number; title: string; is_pinned: number }
      | undefined;
    if (!g) return c.json({ error: 'Групу не знайдено' }, 404);
    const nextPinned = g.is_pinned ? 0 : 1;
    db.prepare('UPDATE group_chats SET is_pinned = ? WHERE id = ?').run(nextPinned, gid);
    addModerationLog(
      me.id,
      me.display_name,
      nextPinned ? 'Закріплено груповий чат' : 'Відкріплено груповий чат',
      g.title
    );
    return c.json({ is_pinned: Boolean(nextPinned) });
  });

  api.post('/groups/:id/favorite', (c) => {
    const me = c.get('user');
    const gid = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT 1 FROM user_group_favorites WHERE user_id = ? AND group_id = ?')
      .get(me.id, gid);
    if (existing) {
      db.prepare('DELETE FROM user_group_favorites WHERE user_id = ? AND group_id = ?').run(me.id, gid);
      return c.json({ is_favorite: false });
    }
    db.prepare('INSERT OR IGNORE INTO user_group_favorites (user_id, group_id) VALUES (?, ?)').run(me.id, gid);
    return c.json({ is_favorite: true });
  });

  api.post('/admin/groups', async (c) => {
    const me = c.get('user');
    if (!me.is_admin) return c.json({ error: 'Тільки для адмінів та модераторів' }, 403);
    const body = await c.req.json();
    const title = String(body.title ?? '').trim().slice(0, 80);
    const description = String(body.description ?? '').trim().slice(0, 240);
    const challengeId = body.challenge_id ? Number(body.challenge_id) : null;
    const isNsfw = body.is_nsfw ? 1 : 0;
    const avatarUrl = String(body.avatar_url ?? '').trim().slice(0, 300);
    if (title.length < 2) return c.json({ error: 'Вкажіть назву групового чату' }, 400);

    const info = db
      .prepare(
        "INSERT INTO group_chats (title, description, challenge_id, creator_id, status, is_nsfw, avatar_url) VALUES (?, ?, ?, ?, 'active', ?, ?)"
      )
      .run(title, description, challengeId, me.id, isNsfw, avatarUrl);
    const gid = Number(info.lastInsertRowid);
    db.prepare('INSERT OR IGNORE INTO group_chat_members (group_id, user_id) VALUES (?, ?)').run(gid, me.id);
    addModerationLog(me.id, me.display_name, 'create_group_chat', `Група #${gid}: ${title}${isNsfw ? ' (18+)' : ''}`);
    return c.json({ id: gid }, 201);
  });

  api.post('/groups/request', async (c) => {
    const me = c.get('user');
    const accessErr = checkGroupChatAccess(me);
    if (accessErr) return c.json({ error: accessErr }, 403);
    const body = await c.req.json().catch(() => ({}));
    const title = String(body.title ?? '').trim().slice(0, 80);
    const description = String(body.description ?? '').trim().slice(0, 240);
    const isNsfw = Boolean(body.is_nsfw);
    const avatarUrl = String(body.avatar_url ?? '').trim().slice(0, 300);
    if (title.length < 3) return c.json({ error: 'Назва чату має містити мінімум 3 символи' }, 400);
    if (description.length < 5) return c.json({ error: 'Опишіть тему чату (мінімум 5 символів)' }, 400);
    if (containsLinksOrMentions(title) || containsLinksOrMentions(description)) {
      return c.json({ error: 'Посилання та @згадки заборонені в запиті на чат' }, 400);
    }
    if (isNsfw && me.age !== null && me.age < 18) {
      return c.json({ error: 'Запропонувати чат 18+ можуть лише повнолітні користувачі' }, 400);
    }

    const pendingCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM group_chats WHERE creator_id = ? AND status = 'pending'")
        .get(me.id) as { c: number }
    ).c;
    if (pendingCount >= 2 && !me.is_admin) {
      return c.json({ error: 'У вас уже є 2 запити на модерації. Зачекайте на рішення.' }, 400);
    }

    const info = db
      .prepare(
        "INSERT INTO group_chats (title, description, creator_id, status, is_nsfw, avatar_url) VALUES (?, ?, ?, 'pending', ?, ?)"
      )
      .run(title, description, me.id, isNsfw ? 1 : 0, avatarUrl);
    return c.json({ id: Number(info.lastInsertRowid), status: 'pending' }, 201);
  });

  api.get('/admin/group-requests', (c) => {
    const me = c.get('user');
    if (!me.is_admin) return c.json({ error: 'Тільки для адмінів та модераторів' }, 403);
    const rows = db
      .prepare(
        `SELECT g.*, u.display_name as creator_name, u.avatar_url as creator_avatar
         FROM group_chats g
         JOIN users u ON u.id = g.creator_id
         WHERE g.status = 'pending' AND g.is_closed = 0
         ORDER BY g.id DESC`
      )
      .all() as Record<string, unknown>[];
    const requests = rows.map((g) => ({
      id: Number(g.id),
      title: String(g.title ?? ''),
      description: String(g.description ?? ''),
      challenge_id: null,
      creator_id: Number(g.creator_id),
      creator_name: String(g.creator_name ?? 'Митець'),
      creator_avatar: String(g.creator_avatar ?? ''),
      is_closed: Boolean(g.is_closed),
      is_nsfw: Boolean(g.is_nsfw),
      avatar_url: String(g.avatar_url ?? ''),
      status: 'pending' as const,
      member_count: 0,
      is_member: false,
      unread_count: 0,
      last_message: '',
      last_message_at: '',
      created_at: String(g.created_at ?? ''),
    }));
    return c.json({ requests });
  });

  api.patch('/admin/group-requests/:id', async (c) => {
    const me = c.get('user');
    if (!me.is_admin) return c.json({ error: 'Тільки для адмінів та модераторів' }, 403);
    const gid = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const action = String(body.action ?? '');
    const g = db
      .prepare("SELECT * FROM group_chats WHERE id = ? AND status = 'pending'")
      .get(gid) as Record<string, unknown> | undefined;
    if (!g) return c.json({ error: 'Запит не знайдено' }, 404);

    const creator = getUserById(Number(g.creator_id));
    const title = String(g.title ?? '');

    if (action === 'approve') {
      const nextNsfw = typeof body.is_nsfw === 'boolean' ? (body.is_nsfw ? 1 : 0) : Number(g.is_nsfw ? 1 : 0);
      db.prepare("UPDATE group_chats SET status = 'active', is_nsfw = ? WHERE id = ?").run(nextNsfw, gid);
      db.prepare('INSERT OR IGNORE INTO group_chat_members (group_id, user_id) VALUES (?, ?)').run(
        gid,
        Number(g.creator_id)
      );
      addModerationLog(me.id, me.display_name, 'approve_group_chat', `Схвалено групу #${gid}: ${title}${nextNsfw ? ' (18+)' : ''}`);
      if (creator && creator.notifications_enabled) {
        await notifyUser(
          creator.telegram_id,
          `🎉 <b>Твій запит на груповий чат "${title}" схвалено!</b>\nЗаходь спілкуватись у вкладку "Групи".`,
          process.env.WEBAPP_URL
        );
      }
      return c.json({ ok: true, status: 'active' });
    }

    if (action === 'reject') {
      db.prepare("UPDATE group_chats SET status = 'rejected', is_closed = 1 WHERE id = ?").run(gid);
      addModerationLog(me.id, me.display_name, 'reject_group_chat', `Відхилено групу #${gid}: ${title}`);
      if (creator && creator.notifications_enabled) {
        await notifyUser(
          creator.telegram_id,
          `Запит на створення групового чату "${title}" відхилено модератором.`,
          process.env.WEBAPP_URL
        );
      }
      return c.json({ ok: true, status: 'rejected' });
    }

    return c.json({ error: 'Невідома дія' }, 400);
  });

  api.delete('/admin/groups/:id', (c) => {
    const me = c.get('user');
    if (!me.is_admin) return c.json({ error: 'Тільки для адмінів та модераторів' }, 403);
    const gid = Number(c.req.param('id'));
    db.prepare('UPDATE group_chats SET is_closed = 1 WHERE id = ?').run(gid);
    addModerationLog(me.id, me.display_name, 'close_group_chat', `Закрито групу #${gid}`);
    return c.json({ ok: true });
  });

  function checkGroupChatAccess(u: User): string | null {
    if (u.is_admin) return null;
    const profileFilled = u.age !== null && u.age >= 12 && u.bio.trim().length >= 3;
    const appsCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM applications WHERE user_id = ? AND status IN ('active', 'pending')")
        .get(u.id) as { c: number }
    ).c;
    if (!profileFilled || appsCount === 0) {
      return 'Щоб читати та писати в групових чатах, заповніть профіль (вік та "Про себе") і створіть хоча б одну анкету.';
    }
    return null;
  }

  api.post('/groups/:id/join', (c) => {
    const me = c.get('user');
    const accessErr = checkGroupChatAccess(me);
    if (accessErr) return c.json({ error: accessErr }, 403);
    const gid = Number(c.req.param('id'));
    const g = db.prepare('SELECT id, title, is_closed, status, is_nsfw FROM group_chats WHERE id = ?').get(gid) as
      | { id: number; title?: string; is_closed: number; status?: string; is_nsfw?: number }
      | undefined;
    if (!g || g.is_closed || (g.status && g.status !== 'active')) {
      return c.json({ error: 'Груповий чат недоступний' }, 404);
    }
    if (g.is_nsfw && !canSeeNsfwGroups(me)) {
      return c.json({ error: 'Цей груповий чат доступний лише для 18+' }, 403);
    }
    db.prepare('INSERT OR IGNORE INTO group_chat_members (group_id, user_id) VALUES (?, ?)').run(gid, me.id);
    return c.json({ ok: true });
  });

  api.post('/groups/:id/leave', (c) => {
    const me = c.get('user');
    const gid = Number(c.req.param('id'));
    db.prepare('DELETE FROM group_chat_members WHERE group_id = ? AND user_id = ?').run(gid, me.id);
    return c.json({ ok: true });
  });

  api.post('/groups/:id/mute', (c) => {
    const me = c.get('user');
    const gid = Number(c.req.param('id'));
    db.prepare('INSERT OR IGNORE INTO group_chat_members (group_id, user_id) VALUES (?, ?)').run(gid, me.id);
    const cur = db
      .prepare('SELECT is_muted FROM group_chat_members WHERE group_id = ? AND user_id = ?')
      .get(gid, me.id) as { is_muted?: number } | undefined;
    const nextMuted = cur?.is_muted ? 0 : 1;
    db.prepare('UPDATE group_chat_members SET is_muted = ? WHERE group_id = ? AND user_id = ?').run(
      nextMuted,
      gid,
      me.id
    );
    return c.json({ is_muted: Boolean(nextMuted) });
  });

  api.get('/groups/:id/messages', (c) => {
    const me = c.get('user');
    const accessErr = checkGroupChatAccess(me);
    if (accessErr) return c.json({ error: accessErr }, 403);
    const gid = Number(c.req.param('id'));
    const g = db
      .prepare("SELECT * FROM group_chats WHERE id = ? AND is_closed = 0 AND status = 'active'")
      .get(gid) as Record<string, unknown> | undefined;
    if (!g) return c.json({ error: 'Груповий чат недоступний' }, 404);
    if (g.is_nsfw && !canSeeNsfwGroups(me)) {
      return c.json({ error: 'Цей груповий чат доступний лише для 18+' }, 403);
    }

    // Auto-join on open so clicking a group seamlessly enters it
    db.prepare('INSERT OR IGNORE INTO group_chat_members (group_id, user_id) VALUES (?, ?)').run(gid, me.id);
    markGroupViewing(gid, me.id);

    const rows = db
      .prepare(
        `SELECT * FROM (
           SELECT m.*, u.display_name as sender_name, u.avatar_url as sender_avatar, u.role as sender_role, u.is_admin as sender_is_admin
           FROM group_chat_messages m
           JOIN users u ON u.id = m.sender_id
           WHERE m.group_id = ?
           ORDER BY m.id DESC
           LIMIT 300
         ) sub ORDER BY sub.id ASC`
      )
      .all(gid) as Record<string, unknown>[];

    const byId = new Map<number, { id: number; sender_name: string; sender_avatar: string; text: string }>();
    for (const m of rows) {
      const imgUrl = String(m.image_url ?? '');
      const preview =
        String(m.text ?? '').trim() ||
        (imgUrl.startsWith('/stickers/') ? '✨ Стікер' : imgUrl ? '🖼️ Зображення' : '');
      byId.set(Number(m.id), {
        id: Number(m.id),
        sender_name: String(m.sender_name ?? 'Митець'),
        sender_avatar: String(m.sender_avatar ?? '/artlink_logo.svg'),
        text: preview.slice(0, 100),
      });
    }

    const messages = rows.map((m) => {
      const replyId = m.reply_to_id !== null && m.reply_to_id !== undefined ? Number(m.reply_to_id) : null;
      return {
        id: Number(m.id),
        group_id: Number(m.group_id),
        sender_id: Number(m.sender_id),
        sender_name: String(m.sender_name ?? 'Митець'),
        sender_avatar: String(m.sender_avatar ?? '/artlink_logo.svg'),
        sender_is_admin:
          Boolean(m.sender_is_admin) || String(m.sender_role) === 'owner' || String(m.sender_role) === 'moderator',
        text: String(m.text ?? ''),
        image_url: parseChatImages(m.image_url)[0] ?? '',
        image_urls: parseChatImages(m.image_url),
        edited_at: String(m.edited_at ?? ''),
        reactions: JSON.parse(String(m.reactions || '{}')) as Record<string, string>,
        reply_to_id: replyId,
        reply_to: replyId ? byId.get(replyId) ?? null : null,
        created_at: String(m.created_at ?? ''),
      };
    });

    const maxId = messages.length > 0 ? messages[messages.length - 1].id : 0;
    if (maxId > 0) {
      db.prepare(
        'UPDATE group_chat_members SET last_read_msg_id = MAX(last_read_msg_id, ?) WHERE group_id = ? AND user_id = ?'
      ).run(maxId, gid, me.id);
    }

    const memberRows = db
      .prepare(
        `SELECT u.id, u.display_name, u.avatar_url, u.last_seen_at, u.role, u.is_admin
         FROM group_chat_members gm
         JOIN users u ON u.id = gm.user_id
         WHERE gm.group_id = ? AND u.is_banned = 0`
      )
      .all(gid) as Record<string, unknown>[];

    const nowMs = Date.now();
    const gTyping = groupTypingMap.get(gid);
    const typingUsers: { id: number; name: string }[] = [];
    if (gTyping) {
      for (const [uid, info] of gTyping.entries()) {
        if (info.expiresAt <= nowMs) {
          gTyping.delete(uid);
        } else if (uid !== me.id) {
          typingUsers.push({ id: uid, name: info.name });
        }
      }
    }
    const typingSet = new Set(typingUsers.map((t) => t.id));

    const members = memberRows
      .map((u) => {
        const uid = Number(u.id);
        const lastSeenRaw = String(u.last_seen_at ?? '');
        let isOnline = uid === me.id || typingSet.has(uid);
        if (!isOnline && lastSeenRaw) {
          const ts = Date.parse(lastSeenRaw.includes('T') ? lastSeenRaw : `${lastSeenRaw.replace(' ', 'T')}Z`);
          if (Number.isFinite(ts) && nowMs - ts <= 10 * 60_000) isOnline = true;
        }
        return {
          id: uid,
          display_name: String(u.display_name ?? 'Митець'),
          avatar_url: String(u.avatar_url ?? '/artlink_logo.svg'),
          is_online: isOnline,
          is_typing: typingSet.has(uid),
          is_admin: Boolean(u.is_admin) || String(u.role) === 'owner' || String(u.role) === 'moderator',
        };
      })
      .sort(
        (a, b) =>
          Number(b.is_typing) - Number(a.is_typing) ||
          Number(b.is_online) - Number(a.is_online) ||
          a.display_name.localeCompare(b.display_name)
      );

    const totalMessageCount = (
      db.prepare('SELECT COUNT(*) as c FROM group_chat_messages WHERE group_id = ?').get(gid) as { c: number }
    ).c;
    const maxOtherReadMsgId = (
      db
        .prepare(
          'SELECT COALESCE(MAX(last_read_msg_id), 0) as mid FROM group_chat_members WHERE group_id = ? AND user_id != ?'
        )
        .get(gid, me.id) as { mid: number }
    ).mid;

    return c.json({
      group: {
        id: gid,
        title: String(g.title ?? ''),
        description: String(g.description ?? ''),
        member_count: members.length,
        message_count: totalMessageCount,
      },
      members,
      typing_users: typingUsers,
      max_other_read_msg_id: maxOtherReadMsgId,
      messages,
    });
  });

  api.post('/groups/:id/typing', (c) => {
    const me = c.get('user');
    const gid = Number(c.req.param('id'));
    let m = groupTypingMap.get(gid);
    if (!m) {
      m = new Map();
      groupTypingMap.set(gid, m);
    }
    m.set(me.id, { name: me.display_name, expiresAt: Date.now() + 7000 });
    return c.json({ ok: true });
  });

  api.post('/groups/:id/messages', async (c) => {
    const me = c.get('user');
    const accessErr = checkGroupChatAccess(me);
    if (accessErr) return c.json({ error: accessErr }, 403);
    const gid = Number(c.req.param('id'));
    const body = await c.req.json();
    const text = String(body.text ?? '').trim().slice(0, 600);
    const { stored: imageUrl, urls: imageUrls } = serializeChatImages(body);
    const replyToId = body.reply_to_id ? Number(body.reply_to_id) : null;
    if (!text && imageUrls.length === 0) return c.json({ error: 'Повідомлення порожнє' }, 400);

    // Links & @mentions are allowed ONLY for admins / moderators in group chats
    if (!me.is_admin && text && containsLinksOrMentions(text)) {
      return c.json(
        {
          error:
            'Посилання та @згадки у груповому чаті заборонені. Щоб перейти до приватного спілкування, натисніть на нік учасника.',
        },
        400
      );
    }

    const g = db.prepare('SELECT id, title, is_closed, status, is_nsfw FROM group_chats WHERE id = ?').get(gid) as
      | { id: number; title?: string; is_closed: number; status?: string; is_nsfw?: number }
      | undefined;
    if (!g || g.is_closed || (g.status && g.status !== 'active')) {
      return c.json({ error: 'Груповий чат недоступний' }, 404);
    }
    if (g.is_nsfw && !canSeeNsfwGroups(me)) {
      return c.json({ error: 'Цей груповий чат доступний лише для 18+' }, 403);
    }

    const spamErr = checkChatAntiSpam(me.id, `grp:${gid}`, text, me.is_admin);
    if (spamErr) return c.json({ error: spamErr }, 429);

    db.prepare('INSERT OR IGNORE INTO group_chat_members (group_id, user_id) VALUES (?, ?)').run(gid, me.id);

    // 3s duplicate message guard
    const recentDup = db
      .prepare(
        `SELECT * FROM group_chat_messages
         WHERE group_id = ? AND sender_id = ? AND text = ? AND image_url = ?
           AND created_at >= datetime('now', '-3 seconds')
         ORDER BY id DESC LIMIT 1`
      )
      .get(gid, me.id, text, imageUrl) as Record<string, unknown> | undefined;

    if (recentDup) {
      return c.json({
        message: {
          id: Number(recentDup.id),
          group_id: gid,
          sender_id: me.id,
          sender_name: me.display_name,
          sender_avatar: me.avatar_url || '/artlink_logo.svg',
          sender_is_admin: me.is_admin,
          text: String(recentDup.text ?? ''),
          image_url: String(recentDup.image_url ?? ''),
          edited_at: String(recentDup.edited_at ?? ''),
          reactions: JSON.parse(String(recentDup.reactions || '{}')) as Record<string, string>,
          created_at: String(recentDup.created_at ?? ''),
        },
      });
    }

    const info = db
      .prepare('INSERT INTO group_chat_messages (group_id, sender_id, text, image_url, reply_to_id) VALUES (?, ?, ?, ?, ?)')
      .run(gid, me.id, text, imageUrl, replyToId);
    groupTypingMap.get(gid)?.delete(me.id);
    const newId = Number(info.lastInsertRowid);
    markGroupViewing(gid, me.id);
    db.prepare(
      'UPDATE group_chat_members SET last_read_msg_id = MAX(last_read_msg_id, ?) WHERE group_id = ? AND user_id = ?'
    ).run(newId, gid, me.id);

    const preview = text
      ? text.slice(0, 120)
      : imageUrl.startsWith('/stickers/')
      ? '✨ Стікер MOKI'
      : '🖼️ Зображення';
    const groupName = String(g.title ?? 'Груповий чат');
    const updateNotified = db.prepare(
      "UPDATE group_chat_members SET last_notified_at = datetime('now') WHERE group_id = ? AND user_id = ?"
    );

    // 1. Priority notifications for direct reply or @/name mention (only if user does NOT have this chat open right now)
    const alreadyNotified = new Set<number>([me.id]);
    let repliedUserId: number | null = null;
    if (replyToId) {
      const refOwner = db
        .prepare('SELECT sender_id FROM group_chat_messages WHERE id = ? AND group_id = ?')
        .get(replyToId, gid) as { sender_id?: number } | undefined;
      if (refOwner?.sender_id && Number(refOwner.sender_id) !== me.id) {
        repliedUserId = Number(refOwner.sender_id);
      }
    }

    const memberCandidates = db
      .prepare(
        `SELECT m.user_id, u.telegram_id, u.display_name
         FROM group_chat_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.group_id = ?
           AND m.user_id != ?
           AND m.is_muted = 0
           AND u.is_banned = 0
           AND u.notifications_enabled = 1
           AND u.group_notifications_enabled = 1`
      )
      .all(gid, me.id) as { user_id: number; telegram_id: string; display_name: string }[];

    const textLower = text.toLowerCase();
    for (const cand of memberCandidates) {
      if (isActivelyViewingGroup(gid, cand.user_id)) continue;
      const nameLower = cand.display_name.trim().toLowerCase();
      const isReplyTarget = repliedUserId === cand.user_id;
      const isMentionTarget =
        nameLower.length >= 2 &&
        (textLower.startsWith(`${nameLower},`) ||
          textLower.includes(`@${nameLower}`) ||
          textLower.includes(` ${nameLower},`));

      if (isReplyTarget || isMentionTarget) {
        alreadyNotified.add(cand.user_id);
        updateNotified.run(gid, cand.user_id);
        const msgText = isReplyTarget
          ? `↩️ <b>${me.display_name}</b> відповів(-ла) тобі в групі <b>${groupName}</b>:\n${preview}`
          : `🔔 <b>${me.display_name}</b> згадав(-ла) тебе в групі <b>${groupName}</b>:\n${preview}`;
        notifyUser(cand.telegram_id, msgText, process.env.WEBAPP_URL).catch(() => {});
      }
    }

    // 2. General group TG push (15 min cooldown, offline > 2 min, not actively viewing)
    const recipients = db
      .prepare(
        `SELECT m.user_id, u.telegram_id
         FROM group_chat_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.group_id = ?
           AND m.user_id != ?
           AND m.is_muted = 0
           AND u.is_banned = 0
           AND u.notifications_enabled = 1
           AND u.group_notifications_enabled = 1
           AND (u.last_seen_at = '' OR u.last_seen_at < datetime('now', '-2 minutes'))
           AND (m.last_notified_at = '' OR m.last_notified_at < datetime('now', '-15 minutes'))`
      )
      .all(gid, me.id) as { user_id: number; telegram_id: string }[];

    for (const r of recipients) {
      if (alreadyNotified.has(r.user_id) || isActivelyViewingGroup(gid, r.user_id)) continue;
      updateNotified.run(gid, r.user_id);
      notifyUser(
        r.telegram_id,
        `👥 <b>${groupName}</b> · ${me.display_name}:\n${preview}`,
        process.env.WEBAPP_URL
      ).catch(() => {});
    }

    let replyPreview: { id: number; sender_name: string; sender_avatar: string; text: string } | null = null;
    if (replyToId) {
      const refRow = db
        .prepare(
          `SELECT m.id, m.text, m.image_url, u.display_name, u.avatar_url
           FROM group_chat_messages m
           JOIN users u ON u.id = m.sender_id
           WHERE m.id = ? AND m.group_id = ?`
        )
        .get(replyToId, gid) as Record<string, unknown> | undefined;
      if (refRow) {
        const refImg = String(refRow.image_url ?? '');
        const refText =
          String(refRow.text ?? '').trim() ||
          (refImg.startsWith('/stickers/') ? '✨ Стікер' : refImg ? '🖼️ Зображення' : '');
        replyPreview = {
          id: Number(refRow.id),
          sender_name: String(refRow.display_name ?? 'Митець'),
          sender_avatar: String(refRow.avatar_url ?? '/artlink_logo.svg'),
          text: refText.slice(0, 100),
        };
      }
    }

    const row = db.prepare('SELECT * FROM group_chat_messages WHERE id = ?').get(newId) as Record<string, unknown>;
    return c.json(
      {
        message: {
          id: Number(row.id),
          group_id: gid,
          sender_id: me.id,
          sender_name: me.display_name,
          sender_avatar: me.avatar_url || '/artlink_logo.svg',
          sender_is_admin: me.is_admin,
          text: String(row.text ?? ''),
          image_url: imageUrls[0] ?? '',
          image_urls: imageUrls,
          edited_at: String(row.edited_at ?? ''),
          reactions: {},
          reply_to_id: replyToId,
          reply_to: replyPreview,
          created_at: String(row.created_at ?? ''),
        },
      },
      201
    );
  });

  api.patch('/groups/:id/messages/:msgId', async (c) => {
    const me = c.get('user');
    const gid = Number(c.req.param('id'));
    const msgId = Number(c.req.param('msgId'));
    const body = await c.req.json();
    const text = String(body.text ?? '').trim().slice(0, 600);
    if (!text) return c.json({ error: 'Текст не може бути порожнім' }, 400);
    if (!me.is_admin && containsLinksOrMentions(text)) {
      return c.json({ error: 'Посилання та @згадки заборонені у груповому чаті.' }, 400);
    }
    const msgRow = db
      .prepare('SELECT * FROM group_chat_messages WHERE id = ? AND group_id = ?')
      .get(msgId, gid) as Record<string, unknown> | undefined;
    if (!msgRow) return c.json({ error: 'Повідомлення не знайдено' }, 404);
    if (Number(msgRow.sender_id) !== me.id) return c.json({ error: 'Можна редагувати лише власні повідомлення' }, 403);

    db.prepare("UPDATE group_chat_messages SET text = ?, edited_at = datetime('now') WHERE id = ?").run(text, msgId);
    const updated = db.prepare('SELECT * FROM group_chat_messages WHERE id = ?').get(msgId) as Record<string, unknown>;
    return c.json({
      message: {
        id: Number(updated.id),
        group_id: gid,
        sender_id: me.id,
        sender_name: me.display_name,
        sender_avatar: me.avatar_url || '/artlink_logo.svg',
        sender_is_admin: me.is_admin,
        text: String(updated.text ?? ''),
        image_url: String(updated.image_url ?? ''),
        edited_at: String(updated.edited_at ?? ''),
        reactions: JSON.parse(String(updated.reactions || '{}')) as Record<string, string>,
        created_at: String(updated.created_at ?? ''),
      },
    });
  });

  api.delete('/groups/:id/messages/:msgId', (c) => {
    const me = c.get('user');
    const gid = Number(c.req.param('id'));
    const msgId = Number(c.req.param('msgId'));
    const msgRow = db
      .prepare('SELECT sender_id FROM group_chat_messages WHERE id = ? AND group_id = ?')
      .get(msgId, gid) as { sender_id: number } | undefined;
    if (!msgRow) return c.json({ error: 'Повідомлення не знайдено' }, 404);
    if (Number(msgRow.sender_id) !== me.id && !me.is_admin) {
      return c.json({ error: 'Немає прав' }, 403);
    }
    db.prepare('DELETE FROM group_chat_messages WHERE id = ?').run(msgId);
    return c.json({ ok: true });
  });

  api.post('/groups/:id/messages/:msgId/react', async (c) => {
    const me = c.get('user');
    const gid = Number(c.req.param('id'));
    const msgId = Number(c.req.param('msgId'));
    const body = await c.req.json();
    const allowed = ['❤️', '👍', '🔥', '😂', '😢', '✨'];
    const emoji = String(body.emoji ?? '');
    if (!allowed.includes(emoji)) return c.json({ error: 'Недопустима реакція' }, 400);

    const msgRow = db
      .prepare('SELECT reactions FROM group_chat_messages WHERE id = ? AND group_id = ?')
      .get(msgId, gid) as { reactions?: string } | undefined;
    if (!msgRow) return c.json({ error: 'Повідомлення не знайдено' }, 404);

    const reactions: Record<string, string> = JSON.parse(String(msgRow.reactions || '{}'));
    const key = String(me.id);
    if (reactions[key] === emoji) delete reactions[key];
    else reactions[key] = emoji;

    db.prepare('UPDATE group_chat_messages SET reactions = ? WHERE id = ?').run(JSON.stringify(reactions), msgId);
    return c.json({ reactions });
  });

  // --- User Profile Preview (for Responses / Contacts / All User Applications) ---
  api.get('/users/:id/profile', (c) => {
    const me = c.get('user');
    const targetId = Number(c.req.param('id'));
    const targetUser = getUserById(targetId);
    if (!targetUser) return c.json({ error: 'Користувача не знайдено' }, 404);

    const statusClause =
      me.is_admin || me.id === targetId ? "status IN ('active', 'pending')" : "status = 'active'";
    const appRows = db
      .prepare(`SELECT * FROM applications WHERE user_id = ? AND ${statusClause} ORDER BY id DESC`)
      .all(targetId) as Record<string, unknown>[];

    const applications = enrichApps(appRows, me.id);
    let application: Application;
    if (applications.length > 0) {
      application = applications[0];
    } else {
      application = {
        id: 0,
        user_id: targetUser.id,
        category: 'art_friend',
        title: `Профіль ${targetUser.display_name}`,
        description: targetUser.bio || 'Користувач ще не додав активної заявки.',
        tags: targetUser.tags,
        details: [],
        artworks: targetUser.avatar_url ? [targetUser.avatar_url] : [],
        is_ai: false,
        ai_detected_reason: '',
        age_rating: 'all',
        rate_amount: '',
        rate_currency: 'UAH',
        status: 'active',
        created_at: targetUser.created_at,
        author: targetUser,
        is_favorited: Boolean(
          db
            .prepare(
              `SELECT 1 FROM favorites f
               JOIN applications a ON a.id = f.application_id
               WHERE f.user_id = ? AND a.user_id = ?
               LIMIT 1`
            )
            .get(me.id, targetUser.id)
        ),
      };
    }

    return c.json({ user: targetUser, application, applications });
  });

  // --- Contacts (Friends / Liked / Skipped / Blocked) ---
  api.get('/contacts', (c) => {
    const me = c.get('user');

    const friendRows = db
      .prepare('SELECT friend_user_id FROM user_friends WHERE user_id = ?')
      .all(me.id) as { friend_user_id: number }[];
    const friendSet = new Set(friendRows.map((r) => Number(r.friend_user_id)));

    const blockRows = db
      .prepare('SELECT blocked_user_id FROM user_blocks WHERE user_id = ?')
      .all(me.id) as { blocked_user_id: number }[];
    const blockSet = new Set(blockRows.map((r) => Number(r.blocked_user_id)));

    const favUserRows = db
      .prepare(
        `SELECT DISTINCT a.user_id FROM favorites f
         JOIN applications a ON a.id = f.application_id
         WHERE f.user_id = ?`
      )
      .all(me.id) as { user_id: number }[];
    const favUserSet = new Set(favUserRows.map((r) => Number(r.user_id)));

    const skippedRows = db
      .prepare(
        `SELECT DISTINCT a.user_id FROM skips s
         JOIN applications a ON a.id = s.application_id
         WHERE s.user_id = ?`
      )
      .all(me.id) as { user_id: number }[];
    const skippedSet = new Set(skippedRows.map((r) => Number(r.user_id)));

    const respRows = db
      .prepare('SELECT from_user_id, to_user_id, status FROM responses WHERE from_user_id = ? OR to_user_id = ?')
      .all(me.id, me.id) as { from_user_id: number; to_user_id: number; status: string }[];
    const likedSet = new Set<number>();
    const matchedSet = new Set<number>();
    for (const r of respRows) {
      const other = Number(r.from_user_id) === me.id ? Number(r.to_user_id) : Number(r.from_user_id);
      if (r.status === 'accepted') matchedSet.add(other);
      else likedSet.add(other);
    }

    const allIds = new Set<number>([
      ...friendSet,
      ...blockSet,
      ...favUserSet,
      ...skippedSet,
      ...likedSet,
      ...matchedSet,
    ]);
    allIds.delete(me.id);

    const contacts = Array.from(allIds)
      .map((uid) => {
        const u = getUserById(uid);
        if (!u) return null;
        const latestAppRow = db
          .prepare("SELECT * FROM applications WHERE user_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1")
          .get(uid) as Record<string, unknown> | undefined;
        return {
          user: u,
          application: latestAppRow ? enrichApps([latestAppRow], me.id)[0] : null,
          is_friend: friendSet.has(uid),
          is_blocked: blockSet.has(uid),
          is_matched: matchedSet.has(uid),
          is_favorited: favUserSet.has(uid),
          is_liked: likedSet.has(uid) || favUserSet.has(uid),
          is_skipped: skippedSet.has(uid),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => {
        // Pinned friends always on top, blocked at bottom
        if (a.is_friend !== b.is_friend) return a.is_friend ? -1 : 1;
        if (a.is_blocked !== b.is_blocked) return a.is_blocked ? 1 : -1;
        if (a.is_matched !== b.is_matched) return a.is_matched ? -1 : 1;
        return b.user.id - a.user.id;
      });

    return c.json({ contacts });
  });

  api.post('/contacts/:targetId/toggle-friend', (c) => {
    const me = c.get('user');
    const targetId = Number(c.req.param('targetId'));
    if (targetId === me.id) return c.json({ error: 'Некоректний користувач' }, 400);

    const exists = db
      .prepare('SELECT id FROM user_friends WHERE user_id = ? AND friend_user_id = ?')
      .get(me.id, targetId);
    if (exists) {
      db.prepare('DELETE FROM user_friends WHERE user_id = ? AND friend_user_id = ?').run(me.id, targetId);
      return c.json({ is_friend: false });
    }
    db.prepare('INSERT INTO user_friends (user_id, friend_user_id) VALUES (?, ?)').run(me.id, targetId);
    return c.json({ is_friend: true });
  });

  api.post('/contacts/:targetId/toggle-block', (c) => {
    const me = c.get('user');
    const targetId = Number(c.req.param('targetId'));
    if (targetId === me.id) return c.json({ error: 'Не можна заблокувати себе' }, 400);

    const exists = db
      .prepare('SELECT id FROM user_blocks WHERE user_id = ? AND blocked_user_id = ?')
      .get(me.id, targetId);
    if (exists) {
      db.prepare('DELETE FROM user_blocks WHERE user_id = ? AND blocked_user_id = ?').run(me.id, targetId);
      return c.json({ is_blocked: false });
    }
    // When blocking personally, also remove from friends
    db.prepare('DELETE FROM user_friends WHERE user_id = ? AND friend_user_id = ?').run(me.id, targetId);
    db.prepare('INSERT INTO user_blocks (user_id, blocked_user_id) VALUES (?, ?)').run(me.id, targetId);
    return c.json({ is_blocked: true });
  });

  // --- App Feedback (Artotron-style) ---
  api.post('/feedback', async (c) => {
    const user = c.get('user');
    const body = await c.req.json();

    const clamp = (v: unknown) => Math.max(1, Math.min(5, Math.round(Number(v) || 5)));
    const functionality = clamp(body.functionality);
    const usability = clamp(body.usability);
    const usefulness = clamp(body.usefulness);
    const performance = clamp(body.performance);
    const mood = clamp(body.mood);
    const reasons = Array.isArray(body.reasons) ? body.reasons.map(String).slice(0, 6) : [];
    const comment = String(body.comment ?? '').trim().slice(0, 1000);
    const screenshots = Array.isArray(body.screenshots) ? body.screenshots.map(String).slice(0, 3) : [];

    const hasLowRating = [functionality, usability, usefulness, performance, mood].some((r) => r <= 3);
    if (hasLowRating && comment.length < 8) {
      return c.json({ error: 'Для оцінки 1-3 зірки опишіть причину (мінімум 8 символів)' }, 400);
    }

    db.prepare(
      `INSERT INTO feedback (user_id, functionality, usability, usefulness, performance, mood, reasons, comment, screenshots)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      user.id,
      functionality,
      usability,
      usefulness,
      performance,
      mood,
      JSON.stringify(reasons),
      comment,
      JSON.stringify(screenshots)
    );

    const avg = ((functionality + usability + usefulness + performance + mood) / 5).toFixed(1);
    const ownerIds = (process.env.ADMIN_TELEGRAM_IDS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const ownerTgId of ownerIds) {
      await notifyUser(
        ownerTgId,
        `⭐ <b>Новий відгук про MOKI!</b>\nВід: <b>${user.display_name}</b>\nСередня оцінка: <b>${avg}/5</b>\n${comment ? `\n${comment}` : ''}`,
        process.env.WEBAPP_URL
      );
    }

    return c.json({ ok: true }, 201);
  });

  // --- Reports ---
  api.post('/reports', async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const appId = Number(body.application_id);
    const reason = String(body.reason ?? '').trim().slice(0, 300);
    if (!appId || !reason) return c.json({ error: 'Вкажіть причину скарги' }, 400);

    db.prepare('INSERT INTO reports (reporter_id, application_id, reason) VALUES (?, ?, ?)').run(user.id, appId, reason);
    return c.json({ ok: true }, 201);
  });

  // --- File Upload (with AI metadata inspection) ---
  api.post('/upload', async (c) => {
    const formData = await c.req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return c.json({ error: 'Файл не передано' }, 400);
    }
    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const inspection = inspectImageBuffer(buf);
      const url = await storage.saveFile(buf, file.name, file.type);
      return c.json(
        {
          url,
          is_ai_suspected: inspection.is_ai_suspected,
          ai_reason: inspection.ai_reason,
        },
        201
      );
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Помилка завантаження' }, 400);
    }
  });

  // --- Admin Panel ---
  api.use('/admin/*', async (c, next) => {
    const user = c.get('user');
    if (!user.is_admin) return c.json({ error: 'Доступ лише для адміністраторів' }, 403);
    await next();
  });

  api.get('/admin/overview', (c) => {
    const pendingRows = db
      .prepare("SELECT * FROM applications WHERE status = 'pending' ORDER BY id DESC")
      .all() as Record<string, unknown>[];
    const reports = getOpenReports();
    const usersRows = db
      .prepare(
        `SELECT u.*, (SELECT COUNT(*) FROM applications a WHERE a.user_id = u.id) AS apps_count
         FROM users u
         ORDER BY u.id DESC`
      )
      .all() as Record<string, unknown>[];
    const logs = getModerationLogs();
    const feedbackRows = db
      .prepare(
        `SELECT f.*, u.display_name AS user_name, u.username AS user_username,
                (SELECT COUNT(*) FROM applications a WHERE a.user_id = u.id) AS apps_count
         FROM feedback f
         JOIN users u ON u.id = f.user_id
         ORDER BY f.id DESC LIMIT 50`
      )
      .all() as Record<string, unknown>[];

    const feedback = feedbackRows.map((r) => ({
      id: Number(r.id),
      user_id: Number(r.user_id),
      user_name: String(r.user_name ?? ''),
      user_username: String(r.user_username ?? ''),
      apps_count: Number(r.apps_count ?? 0),
      functionality: Number(r.functionality),
      usability: Number(r.usability),
      usefulness: Number(r.usefulness),
      performance: Number(r.performance),
      mood: Number(r.mood),
      reasons: JSON.parse(String(r.reasons || '[]')) as string[],
      comment: String(r.comment ?? ''),
      screenshots: JSON.parse(String(r.screenshots || '[]')) as string[],
      is_read: Boolean(r.is_read),
      mod_status: (String(r.mod_status || 'new') as 'new' | 'reviewed' | 'resolved'),
      handled_by: String(r.handled_by ?? ''),
      created_at: String(r.created_at ?? ''),
    }));

    const totalUsers = usersRows.length;
    const usersWithApps = (
      db.prepare('SELECT COUNT(DISTINCT user_id) as c FROM applications').get() as { c: number }
    ).c;
    const activeApps = (
      db.prepare("SELECT COUNT(*) as c FROM applications WHERE status = 'active'").get() as { c: number }
    ).c;
    const totalResponses = (db.prepare('SELECT COUNT(*) as c FROM responses').get() as { c: number }).c;
    const totalLikes = (
      db.prepare("SELECT COUNT(*) as c FROM responses WHERE kind = 'like'").get() as { c: number }
    ).c;
    const totalMatches = (
      db.prepare("SELECT COUNT(*) as c FROM responses WHERE status = 'accepted'").get() as { c: number }
    ).c;
    const totalMessages = (db.prepare('SELECT COUNT(*) as c FROM chat_messages').get() as { c: number }).c;
    const activeChats = (
      db.prepare('SELECT COUNT(DISTINCT response_id) as c FROM chat_messages').get() as { c: number }
    ).c;

    const now = new Date();
    const kyivFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' });
    const todayStr = kyivFmt.format(now);
    const weekAgoStr = kyivFmt.format(new Date(now.getTime() - 6 * 86_400_000));

    const new24h = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE created_at >= datetime('now', '-1 day')").get() as { c: number }
    ).c;
    const new7d = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE created_at >= datetime('now', '-7 days')").get() as { c: number }
    ).c;
    const active24h = (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE last_visit_date = ? OR created_at >= datetime('now', '-1 day')")
        .get(todayStr) as { c: number }
    ).c;
    const active7d = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM users WHERE last_visit_date >= ? OR created_at >= datetime('now', '-7 days')"
        )
        .get(weekAgoStr) as { c: number }
    ).c;
    const filledProfiles = (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE (bio != '' OR age IS NOT NULL OR (tags != '[]' AND tags != ''))")
        .get() as { c: number }
    ).c;
    const usersWhoResponded = (
      db.prepare('SELECT COUNT(DISTINCT from_user_id) as c FROM responses').get() as { c: number }
    ).c;
    const ageUnder18 = (
      db.prepare('SELECT COUNT(*) as c FROM users WHERE age IS NOT NULL AND age < 18').get() as { c: number }
    ).c;
    const age18Plus = (
      db.prepare('SELECT COUNT(*) as c FROM users WHERE age IS NOT NULL AND age >= 18').get() as { c: number }
    ).c;
    const ageUnknown = (
      db.prepare('SELECT COUNT(*) as c FROM users WHERE age IS NULL').get() as { c: number }
    ).c;
    const genderFemale = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE gender = 'female'").get() as { c: number }
    ).c;
    const genderMale = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE gender = 'male'").get() as { c: number }
    ).c;
    const twoWayChats = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM (
             SELECT response_id FROM chat_messages
             GROUP BY response_id
             HAVING COUNT(DISTINCT sender_id) >= 2 AND COUNT(*) >= 6
           )`
        )
        .get() as { c: number }
    ).c;
    const longChats = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM (
             SELECT response_id FROM chat_messages
             GROUP BY response_id
             HAVING COUNT(DISTINCT sender_id) >= 2 AND COUNT(*) >= 15
           )`
        )
        .get() as { c: number }
    ).c;
    const tgSharedChats = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM responses WHERE status = 'accepted' AND (from_shared_tg = 1 OR to_shared_tg = 1)"
        )
        .get() as { c: number }
    ).c;

    const pollRows = db.prepare('SELECT * FROM polls ORDER BY id DESC LIMIT 10').all() as Record<string, unknown>[];
    const polls = pollRows.map((p) => {
      const pid = Number(p.id);
      const opts: string[] = JSON.parse(String(p.options || '[]'));
      const voteRows = db
        .prepare('SELECT option_index, COUNT(*) as c FROM poll_votes WHERE poll_id = ? GROUP BY option_index')
        .all(pid) as { option_index: number; c: number }[];
      const counts = opts.map((_, idx) => voteRows.find((v) => Number(v.option_index) === idx)?.c ?? 0);
      const total = counts.reduce((s, n) => s + n, 0);
      return {
        id: pid,
        question: String(p.question ?? ''),
        options: opts,
        counts,
        total_votes: total,
        is_active: Boolean(p.is_active),
        created_at: String(p.created_at ?? ''),
      };
    });

    return c.json({
      pending_applications: enrichApps(pendingRows, c.get('user').id),
      reports,
      users: usersRows.map((r) => ({ ...mapUser(r), apps_count: Number(r.apps_count ?? 0) })),
      logs,
      feedback,
      polls,
      analytics: {
        total_users: totalUsers,
        users_with_apps: usersWithApps,
        users_without_apps: Math.max(0, totalUsers - usersWithApps),
        active_apps: activeApps,
        total_responses: totalResponses,
        total_likes: totalLikes,
        total_matches: totalMatches,
        total_messages: totalMessages,
        active_chats: activeChats,
        two_way_chats: twoWayChats,
        long_chats: longChats,
        tg_shared_chats: tgSharedChats,
        new_24h: new24h,
        new_7d: new7d,
        active_24h: active24h,
        active_7d: active7d,
        filled_profiles: filledProfiles,
        users_who_responded: usersWhoResponded,
        age_under_18: ageUnder18,
        age_18_plus: age18Plus,
        age_unknown: ageUnknown,
        gender_female: genderFemale,
        gender_male: genderMale,
      },
      rules: getSetting('rules', ''),
      premoderation: getSetting('premoderation', 'false') === 'true',
    });
  });

  api.post('/admin/applications/:id/moderate', async (c) => {
    const admin = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const decision = body.decision === 'approve' ? 'active' : 'rejected';

    const row = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) return c.json({ error: 'Заявку не знайдено' }, 404);

    db.prepare('UPDATE applications SET status = ? WHERE id = ?').run(decision, id);
    const author = getUserById(Number(row.user_id));
    addModerationLog(
      admin.id,
      admin.display_name,
      decision === 'active' ? 'Схвалено анкету' : 'Відхилено анкету',
      `${author?.display_name ?? 'Юзер'} - "${String(row.title)}"`
    );

    return c.json({ ok: true });
  });

  api.post('/admin/applications/:id/flags', async (c) => {
    const admin = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const row = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) return c.json({ error: 'Заявку не знайдено' }, 404);

    if (typeof body.is_ai === 'boolean') {
      db.prepare('UPDATE applications SET is_ai = ? WHERE id = ?').run(body.is_ai ? 1 : 0, id);
    }
    if (typeof body.age_rating === 'string' && ['all', '16+', '18+'].includes(body.age_rating)) {
      db.prepare('UPDATE applications SET age_rating = ?, age_rating_locked = 1 WHERE id = ?').run(body.age_rating, id);
    }
    if (typeof body.remove_artwork_index === 'number') {
      const curArtworks = JSON.parse(String(row.artworks || '[]')) as string[];
      if (body.remove_artwork_index >= 0 && body.remove_artwork_index < curArtworks.length) {
        curArtworks.splice(body.remove_artwork_index, 1);
        db.prepare('UPDATE applications SET artworks = ? WHERE id = ?').run(JSON.stringify(curArtworks), id);
      }
    }
    if (typeof body.revision_note === 'string' && body.revision_note.trim()) {
      const note = body.revision_note.trim().slice(0, 400);
      db.prepare("UPDATE applications SET status = 'revision', moderation_note = ? WHERE id = ?").run(note, id);
      const author = getUserById(Number(row.user_id));
      if (author && author.notifications_enabled) {
        await notifyUser(
          author.telegram_id,
          `⚠️ <b>Анкету "${String(row.title)}" відправлено на доопрацювання</b>\n\nКоментар модератора: ${note}\n\nВідредагуйте опис у розділі "Профіль -> Мої заявки", і вона повернеться на перевірку.`,
          process.env.WEBAPP_URL
        );
      }
      addModerationLog(admin.id, admin.display_name, 'Відправлено на доопрацювання', `Заявка #${id}: ${note.slice(0, 80)}`);
      return c.json({ ok: true, sent_to_revision: true });
    }
    if (body.delete_app === true) {
      db.prepare("UPDATE applications SET status = 'archived' WHERE id = ?").run(id);
      addModerationLog(admin.id, admin.display_name, 'Видалено анкету модератором', `Заявка #${id} - "${String(row.title)}"`);
      return c.json({ ok: true, deleted: true });
    }
    addModerationLog(admin.id, admin.display_name, 'Оновлено маркери/роботи анкети', `Заявка #${id}`);
    return c.json({ ok: true });
  });

  api.patch('/admin/reports/:id/status', async (c) => {
    const admin = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const status = String(body.status ?? '');
    if (!['new', 'reviewed', 'resolved'].includes(status)) {
      return c.json({ error: 'Некоректний статус' }, 400);
    }
    const existing = db.prepare('SELECT id FROM reports WHERE id = ?').get(id);
    if (!existing) return c.json({ error: 'Скаргу не знайдено' }, 404);

    if (status === 'resolved') {
      db.prepare("UPDATE reports SET status = 'resolved', mod_status = 'resolved', handled_by = ? WHERE id = ?").run(
        admin.display_name,
        id
      );
      addModerationLog(admin.id, admin.display_name, 'report_resolved', `Скарга #${id} позначена як вирішена`);
    } else {
      db.prepare("UPDATE reports SET status = 'open', mod_status = ?, handled_by = ? WHERE id = ?").run(
        status,
        status === 'new' ? '' : admin.display_name,
        id
      );
      if (status === 'reviewed') {
        addModerationLog(admin.id, admin.display_name, 'report_reviewed', `Скарга #${id} переглянута`);
      }
    }
    return c.json({ ok: true, mod_status: status, handled_by: status === 'new' ? '' : admin.display_name });
  });

  api.post('/admin/reports/:id/resolve', async (c) => {
    const admin = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const action = body.action === 'remove_app' ? 'remove_app' : 'dismiss';

    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!report) return c.json({ error: 'Скаргу не знайдено' }, 404);

    if (action === 'remove_app') {
      db.prepare("UPDATE applications SET status = 'archived' WHERE id = ?").run(Number(report.application_id));
      db.prepare("UPDATE reports SET status = 'resolved' WHERE id = ?").run(id);
      addModerationLog(admin.id, admin.display_name, 'Видалено анкету за скаргою', `Заявка #${report.application_id}`);
    } else {
      db.prepare("UPDATE reports SET status = 'dismissed' WHERE id = ?").run(id);
      addModerationLog(admin.id, admin.display_name, 'Відхилено скаргу', `Скарга #${id}`);
    }

    return c.json({ ok: true });
  });

  api.post('/admin/users/:id/toggle-ban', (c) => {
    const admin = c.get('user');
    const id = Number(c.req.param('id'));
    const target = getUserById(id);
    if (!target) return c.json({ error: 'Користувача не знайдено' }, 404);
    if (target.id === admin.id) return c.json({ error: 'Не можна заблокувати себе' }, 400);
    if (target.role === 'owner') return c.json({ error: 'Не можна заблокувати власника' }, 403);
    if (target.role === 'moderator' && admin.role !== 'owner') {
      return c.json({ error: 'Лише головний адмін може блокувати модераторів' }, 403);
    }

    const nextBan = target.is_banned ? 0 : 1;
    if (nextBan === 0) {
      db.prepare('UPDATE users SET is_banned = 0, was_reincarnated = 1 WHERE id = ?').run(id);
    } else {
      db.prepare('UPDATE users SET is_banned = 1 WHERE id = ?').run(id);
    }
    addModerationLog(
      admin.id,
      admin.display_name,
      nextBan ? 'Заблоковано користувача' : 'Розблоковано користувача',
      target.display_name
    );

    return c.json({ is_banned: Boolean(nextBan) });
  });

  // Owner-only: assign or revoke moderator role
  api.post('/admin/users/:id/role', async (c) => {
    const admin = c.get('user');
    if (admin.role !== 'owner') {
      return c.json({ error: 'Лише головний адмін може призначати або знімати модераторів' }, 403);
    }
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const nextRole = body.role === 'moderator' ? 'moderator' : 'user';

    const target = getUserById(id);
    if (!target) return c.json({ error: 'Користувача не знайдено' }, 404);
    if (target.role === 'owner') return c.json({ error: 'Не можна змінити роль власника' }, 400);

    db.prepare('UPDATE users SET role = ?, is_admin = ? WHERE id = ?').run(
      nextRole,
      nextRole === 'moderator' ? 1 : 0,
      id
    );
    addModerationLog(
      admin.id,
      admin.display_name,
      nextRole === 'moderator' ? 'Призначено модератора' : 'Знято модератора',
      target.display_name
    );

    return c.json({ role: nextRole });
  });

  api.put('/admin/settings', async (c) => {
    const admin = c.get('user');
    const body = await c.req.json();
    if (typeof body.rules === 'string') {
      setSetting('rules', body.rules);
    }
    if (typeof body.premoderation === 'boolean') {
      setSetting('premoderation', String(body.premoderation));
    }
    addModerationLog(admin.id, admin.display_name, 'Оновлено налаштування', 'Правила / Премодерація');
    return c.json({ ok: true });
  });

  api.post('/admin/feedback/mark-read', (c) => {
    db.prepare('UPDATE feedback SET is_read = 1 WHERE is_read = 0').run();
    return c.json({ ok: true });
  });

  api.patch('/admin/feedback/:id/status', async (c) => {
    const admin = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const status = String(body.status ?? '');
    if (!['new', 'reviewed', 'resolved'].includes(status)) {
      return c.json({ error: 'Некоректний статус' }, 400);
    }
    const existing = db.prepare('SELECT id FROM feedback WHERE id = ?').get(id);
    if (!existing) return c.json({ error: 'Відгук не знайдено' }, 404);

    const handler = status === 'new' ? '' : admin.display_name;
    db.prepare('UPDATE feedback SET is_read = 1, mod_status = ?, handled_by = ? WHERE id = ?').run(
      status,
      handler,
      id
    );
    if (status !== 'new') {
      addModerationLog(
        admin.id,
        admin.display_name,
        `feedback_${status}`,
        `Відгук #${id} -> ${status === 'reviewed' ? 'Переглянуто' : 'Вирішено'}`
      );
    }
    return c.json({ ok: true, mod_status: status, handled_by: handler });
  });

  api.post('/admin/users/:id/toggle-patron', (c) => {
    const admin = c.get('user');
    if (admin.role !== 'owner') {
      return c.json({ error: 'Лише головний адмін може видавати бейдж Мецената' }, 403);
    }
    const id = Number(c.req.param('id'));
    const target = getUserById(id);
    if (!target) return c.json({ error: 'Користувача не знайдено' }, 404);
    const nextVal = target.is_patron ? 0 : 1;
    db.prepare('UPDATE users SET is_patron = ? WHERE id = ?').run(nextVal, id);
    addModerationLog(
      admin.id,
      admin.display_name,
      nextVal ? 'Видано ачівку Меценат' : 'Знято ачівку Меценат',
      target.display_name
    );
    return c.json({ is_patron: Boolean(nextVal) });
  });

  api.post('/admin/users/:id/toggle-award', async (c) => {
    const admin = c.get('user');
    if (admin.role !== 'owner') {
      return c.json({ error: 'Лише головний адмін може видавати спеціальні ачівки' }, 403);
    }
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const award = String(body.award ?? '');
    const map: Record<string, { col: string; label: string }> = {
      patron: { col: 'is_patron', label: 'Меценат' },
      bug_hunter: { col: 'is_bug_hunter', label: 'Багхантер' },
      idea_maker: { col: 'is_idea_maker', label: 'Ідейник' },
      verified: { col: 'is_verified', label: 'Перевірений профіль' },
    };
    const meta = map[award];
    if (!meta) return c.json({ error: 'Невідома нагорода' }, 400);

    const target = getUserById(id);
    if (!target) return c.json({ error: 'Користувача не знайдено' }, 404);

    const currentVal = Boolean((target as unknown as Record<string, unknown>)[meta.col]);
    const nextVal = currentVal ? 0 : 1;
    db.prepare(`UPDATE users SET ${meta.col} = ? WHERE id = ?`).run(nextVal, id);
    addModerationLog(
      admin.id,
      admin.display_name,
      nextVal ? `Видано статус: ${meta.label}` : `Знято статус: ${meta.label}`,
      target.display_name
    );
    if (nextVal === 1 && target.notifications_enabled) {
      const msg =
        award === 'verified'
          ? `☑️ <b>Вітаємо! Ваш профіль у MOKI отримав статус Перевіреного!</b>\nТепер у редагуванні профілю відкрито слот для вашого посилання - його бачитимуть інші користувачі у ваших анкетах.`
          : `🏅 <b>Вітаємо! Ви отримали особливу ачівку "${meta.label}" у MOKI!</b>\nЇї вже можна переглянути в розділі Ачівки та закріпити бейджем у профілі.`;
      await notifyUser(target.telegram_id, msg, process.env.WEBAPP_URL);
    }
    return c.json({ awarded: Boolean(nextVal) });
  });

  // --- Achievements & Pinned Badges ---
  api.get('/achievements', (c) => {
    const user = c.get('user');
    const streakInfo = recordDailyVisit(user.id);
    user.visit_streak = streakInfo.visit_streak;
    user.max_streak = streakInfo.max_streak;
    const rawAchievements = computeUserAchievements(user);
    const achievements = rawAchievements.map((a) => {
      if (a.secret && !a.unlocked) {
        return {
          ...a,
          title: 'Секретна ачівка',
          description:
            a.id === 'alchemist'
              ? 'Секретна комбінація трьох дивних досягнень. Знайди її самостійно!'
              : 'Секретне досягнення. Умова прихована!',
        };
      }
      return a;
    });
    return c.json({
      achievements,
      visit_streak: streakInfo.visit_streak,
      max_streak: streakInfo.max_streak,
      unlocked_count: rawAchievements.filter((a) => a.unlocked).length,
      total_count: rawAchievements.length,
    });
  });

  api.get('/users/:id/achievements', (c) => {
    const targetId = Number(c.req.param('id'));
    const target = getUserById(targetId);
    if (!target) return c.json({ error: 'Користувача не знайдено' }, 404);
    const all = computeUserAchievements(target);
    const pinned = all.filter((a) => a.pinned);
    const intentionally_empty = pinned.length === 0 && (target.badge_changes_count ?? 0) > 0;
    return c.json({
      unlocked: all.filter((a) => a.unlocked),
      pinned,
      intentionally_empty,
    });
  });

  api.put('/me/pinned-badges', async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const raw = Array.isArray(body.badges) ? body.badges.map(String) : [];
    const all = computeUserAchievements(user);
    const unlockedIds = new Set(all.filter((a) => a.unlocked && a.pinnable !== false).map((a) => a.id));
    const valid = Array.from(new Set(raw.filter((id: string) => unlockedIds.has(id)))).slice(0, 5);
    const prevPinned = Array.isArray(user.pinned_badges) ? user.pinned_badges : [];
    const changed = JSON.stringify(valid) !== JSON.stringify(prevPinned);
    const prevCount = Number(user.badge_changes_count ?? 0);
    const nextCount = changed ? prevCount + 1 : prevCount;

    db.prepare('UPDATE users SET pinned_badges = ?, badge_changes_count = ? WHERE id = ?').run(
      JSON.stringify(valid),
      nextCount,
      user.id
    );

    const rainbow_unlocked = changed && prevCount < 10 && nextCount >= 10;
    let gray_cardinal_unlocked = false;
    if (valid.length === 0 && !user.ach_gray_cardinal) {
      const otherUnlocked = all.filter((a) => a.id !== 'gray_cardinal' && a.unlocked).length;
      if (otherUnlocked >= 10) {
        db.prepare('UPDATE users SET ach_gray_cardinal = 1 WHERE id = ?').run(user.id);
        gray_cardinal_unlocked = true;
      }
    }

    return c.json({
      pinned_badges: valid,
      badge_changes_count: nextCount,
      rainbow_unlocked,
      gray_cardinal_unlocked,
    });
  });

  api.post('/achievements/trigger', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const id = String(body.id || '').trim();

    if (id === 'matrix') {
      const prev = Number(user.matrix_glitches ?? 0);
      if (prev >= 9) {
        return c.json({ ok: true, newly_unlocked: false, progress: 9, target: 9, title: 'Матриця' });
      }
      const next = prev + 1;
      db.prepare('UPDATE users SET ach_matrix = ? WHERE id = ?').run(next, user.id);
      return c.json({
        ok: true,
        newly_unlocked: next >= 9,
        progress: next,
        target: 9,
        title: 'Матриця',
      });
    }

    const map: Record<string, { col: string; title: string; had: boolean }> = {
      indecisive: { col: 'ach_indecisive', title: 'Нерішучість', had: Boolean(user.ach_indecisive) },
      witching_hour: { col: 'ach_witching_hour', title: 'Час відьом', had: Boolean(user.ach_witching_hour) },
      disco: { col: 'ach_disco', title: 'Дискотека', had: Boolean(user.ach_disco) },
    };
    const meta = map[id];
    if (!meta) return c.json({ error: 'Невідома ачівка' }, 400);

    let newly_unlocked = false;
    let alchemist_unlocked = false;
    if (!meta.had) {
      db.prepare(`UPDATE users SET ${meta.col} = 1 WHERE id = ?`).run(user.id);
      newly_unlocked = true;
      const hasPonies = (user.ponies_caught ?? 0) >= 9;
      const hasDisco = id === 'disco' ? true : Boolean(user.ach_disco);
      const hasWitch = id === 'witching_hour' ? true : Boolean(user.ach_witching_hour);
      if ((id === 'disco' || id === 'witching_hour') && hasPonies && hasDisco && hasWitch) {
        alchemist_unlocked = true;
      }
    }
    return c.json({ ok: true, newly_unlocked, title: meta.title, alchemist_unlocked });
  });

  api.post('/achievements/infect-virus', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const sourceUserId = Number(body.source_user_id);
    if (!sourceUserId || sourceUserId === user.id) {
      return c.json({ ok: false, infected: false });
    }
    const source = getUserById(sourceUserId);
    if (!source || !source.ach_virus) {
      return c.json({ ok: false, infected: false });
    }
    if (user.ach_virus) {
      return c.json({ ok: true, infected: false, already_had: true });
    }

    // Automatically equip the Virus badge into the last (5th) slot to infect the profile
    const prevPinned = Array.isArray(user.pinned_badges) ? user.pinned_badges.filter((id) => id !== 'virus') : [];
    const baseBadges =
      prevPinned.length > 0 || (user.badge_changes_count ?? 0) > 0
        ? prevPinned
        : getUserDisplayBadges(user, 4)
            .map((b) => b.id)
            .filter((id) => id !== 'virus');
    const nextPinned = [...baseBadges.slice(0, 4), 'virus'];

    db.prepare('UPDATE users SET ach_virus = 1, pinned_badges = ? WHERE id = ?').run(
      JSON.stringify(nextPinned),
      user.id
    );
    return c.json({ ok: true, infected: true, title: 'Вірус', pinned_badges: nextPinned });
  });

  // --- Art Challenges & Leaderboard ---
  api.get('/challenges', (c) => {
    const me = c.get('user');
    const rows = db
      .prepare(
        `SELECT ch.*, u.display_name AS creator_name,
                (SELECT COUNT(*) FROM challenge_entries e WHERE e.challenge_id = ch.id) AS entries_count,
                (SELECT COUNT(*) FROM challenge_votes v
                 JOIN challenge_entries e ON e.id = v.entry_id
                 WHERE e.challenge_id = ch.id) AS votes_count,
                (SELECT id FROM challenge_entries e WHERE e.challenge_id = ch.id AND e.user_id = ? LIMIT 1) AS my_entry_id
         FROM challenges ch
         JOIN users u ON u.id = ch.creator_id
         WHERE ch.status IN ('active', 'finished')
         ORDER BY CASE WHEN ch.status = 'active' THEN 0 ELSE 1 END, ch.id DESC`
      )
      .all(me.id) as Record<string, unknown>[];

    const challenges = rows.map((r) => ({
      id: Number(r.id),
      creator_id: Number(r.creator_id),
      creator_name: String(r.creator_name ?? ''),
      title: String(r.title ?? ''),
      description: String(r.description ?? ''),
      theme_tag: String(r.theme_tag ?? ''),
      cover_url: String(r.cover_url ?? ''),
      ends_at: String(r.ends_at ?? ''),
      status: String(r.status ?? 'active') as 'active' | 'finished',
      entries_count: Number(r.entries_count ?? 0),
      votes_count: Number(r.votes_count ?? 0),
      my_entry_id: r.my_entry_id ? Number(r.my_entry_id) : null,
      created_at: String(r.created_at ?? ''),
    }));

    return c.json({ challenges });
  });

  api.post('/challenges', async (c) => {
    const me = c.get('user');
    if (!me.is_admin) {
      return c.json({ error: 'Створювати офіційні челенджі можуть адміністратори та модератори' }, 403);
    }
    const body = await c.req.json();
    const title = String(body.title ?? '').trim().slice(0, 100);
    const description = String(body.description ?? '').trim().slice(0, 800);
    const themeTag = String(body.theme_tag ?? '').trim().slice(0, 40);
    const coverUrl = String(body.cover_url ?? '').trim().slice(0, 300);
    const endsAt = String(body.ends_at ?? '').trim().slice(0, 40);

    if (!title) return c.json({ error: 'Вкажіть назву челенджу' }, 400);

    const info = db
      .prepare(
        `INSERT INTO challenges (creator_id, title, description, theme_tag, cover_url, ends_at, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`
      )
      .run(me.id, title, description, themeTag, coverUrl, endsAt);

    addModerationLog(me.id, me.display_name, 'Створено арт-челендж', title);
    return c.json({ id: Number(info.lastInsertRowid) }, 201);
  });

  api.patch('/challenges/:id/status', async (c) => {
    const me = c.get('user');
    if (!me.is_admin) return c.json({ error: 'Немає прав' }, 403);
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const status = ['active', 'finished', 'deleted'].includes(body.status) ? body.status : 'finished';

    db.prepare('UPDATE challenges SET status = ? WHERE id = ?').run(status, id);
    addModerationLog(me.id, me.display_name, `Статус челенджу #${id}: ${status}`, `Челендж #${id}`);
    return c.json({ ok: true });
  });

  api.get('/challenges/:id', (c) => {
    const me = c.get('user');
    const id = Number(c.req.param('id'));
    const chRow = db
      .prepare(
        `SELECT ch.*, u.display_name AS creator_name
         FROM challenges ch
         JOIN users u ON u.id = ch.creator_id
         WHERE ch.id = ? AND ch.status != 'deleted'`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!chRow) return c.json({ error: 'Челендж не знайдено' }, 404);

    const entryRows = db
      .prepare(
        `SELECT e.*,
                (SELECT COUNT(*) FROM challenge_votes v WHERE v.entry_id = e.id) AS votes_count,
                (SELECT COUNT(*) FROM challenge_votes v WHERE v.entry_id = e.id AND v.user_id = ?) AS is_voted
         FROM challenge_entries e
         WHERE e.challenge_id = ?
         ORDER BY votes_count DESC, e.id ASC`
      )
      .all(me.id, id) as Record<string, unknown>[];

    const entries = entryRows.map((r) => ({
      id: Number(r.id),
      challenge_id: Number(r.challenge_id),
      user_id: Number(r.user_id),
      image_url: String(r.image_url ?? ''),
      caption: String(r.caption ?? ''),
      votes_count: Number(r.votes_count ?? 0),
      is_voted: Number(r.is_voted ?? 0) > 0,
      created_at: String(r.created_at ?? ''),
      author: getUserById(Number(r.user_id)) ?? undefined,
    }));

    return c.json({
      challenge: {
        id: Number(chRow.id),
        creator_id: Number(chRow.creator_id),
        creator_name: String(chRow.creator_name ?? ''),
        title: String(chRow.title ?? ''),
        description: String(chRow.description ?? ''),
        theme_tag: String(chRow.theme_tag ?? ''),
        cover_url: String(chRow.cover_url ?? ''),
        ends_at: String(chRow.ends_at ?? ''),
        status: String(chRow.status ?? 'active') as 'active' | 'finished',
        entries_count: entries.length,
        votes_count: entries.reduce((sum, e) => sum + e.votes_count, 0),
        my_entry_id: entries.find((e) => e.user_id === me.id)?.id ?? null,
        created_at: String(chRow.created_at ?? ''),
      },
      entries,
    });
  });

  api.post('/challenges/:id/entries', async (c) => {
    const me = c.get('user');
    const challengeId = Number(c.req.param('id'));
    const chRow = db.prepare('SELECT * FROM challenges WHERE id = ?').get(challengeId) as
      | Record<string, unknown>
      | undefined;
    if (!chRow || chRow.status !== 'active') {
      return c.json({ error: 'Челендж не активний або вже завершений' }, 400);
    }

    const body = await c.req.json();
    const imageUrl = String(body.image_url ?? '').trim();
    const caption = String(body.caption ?? '').trim().slice(0, 200);
    if (!imageUrl) return c.json({ error: 'Завантажте зображення для участі' }, 400);
    if (containsLinksOrMentions(caption)) {
      return c.json({ error: 'Посилання та @згадки заборонені в підписі до роботи' }, 400);
    }

    const existing = db
      .prepare('SELECT id FROM challenge_entries WHERE challenge_id = ? AND user_id = ?')
      .get(challengeId, me.id) as { id: number } | undefined;

    if (existing) {
      db.prepare('UPDATE challenge_entries SET image_url = ?, caption = ? WHERE id = ?').run(
        imageUrl,
        caption,
        existing.id
      );
      return c.json({ id: existing.id, updated: true });
    }

    const info = db
      .prepare('INSERT INTO challenge_entries (challenge_id, user_id, image_url, caption) VALUES (?, ?, ?, ?)')
      .run(challengeId, me.id, imageUrl, caption);

    return c.json({ id: Number(info.lastInsertRowid) }, 201);
  });

  api.delete('/challenges/:id/entries/:entryId', (c) => {
    const me = c.get('user');
    const entryId = Number(c.req.param('entryId'));
    const row = db.prepare('SELECT * FROM challenge_entries WHERE id = ?').get(entryId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return c.json({ error: 'Роботу не знайдено' }, 404);
    if (Number(row.user_id) !== me.id && !me.is_admin) {
      return c.json({ error: 'Немає прав на видалення' }, 403);
    }
    db.prepare('DELETE FROM challenge_entries WHERE id = ?').run(entryId);
    return c.json({ ok: true });
  });

  api.post('/challenges/entries/:entryId/vote', (c) => {
    const me = c.get('user');
    const entryId = Number(c.req.param('entryId'));
    const entry = db.prepare('SELECT * FROM challenge_entries WHERE id = ?').get(entryId) as
      | Record<string, unknown>
      | undefined;
    if (!entry) return c.json({ error: 'Роботу не знайдено' }, 404);
    if (Number(entry.user_id) === me.id) {
      return c.json({ error: 'Не можна голосувати за власну роботу' }, 400);
    }

    const existing = db
      .prepare('SELECT id FROM challenge_votes WHERE entry_id = ? AND user_id = ?')
      .get(entryId, me.id) as { id: number } | undefined;

    if (existing) {
      db.prepare('DELETE FROM challenge_votes WHERE id = ?').run(existing.id);
    } else {
      db.prepare('INSERT INTO challenge_votes (entry_id, user_id) VALUES (?, ?)').run(entryId, me.id);
    }

    const votesCount = (
      db.prepare('SELECT COUNT(*) as c FROM challenge_votes WHERE entry_id = ?').get(entryId) as { c: number }
    ).c;

    return c.json({ is_voted: !existing, votes_count: votesCount });
  });

  // --- Community Polls (shown inside Swipe Carousel) ---
  api.get('/polls/active', (c) => {
    const me = c.get('user');
    const pollRow = db
      .prepare('SELECT * FROM polls WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    if (!pollRow) return c.json({ poll: null });

    const pid = Number(pollRow.id);
    const opts: string[] = JSON.parse(String(pollRow.options || '[]'));
    const myVote = db
      .prepare('SELECT option_index FROM poll_votes WHERE poll_id = ? AND user_id = ?')
      .get(pid, me.id) as { option_index: number } | undefined;

    const voteRows = db
      .prepare('SELECT option_index, COUNT(*) as c FROM poll_votes WHERE poll_id = ? GROUP BY option_index')
      .all(pid) as { option_index: number; c: number }[];
    const counts = opts.map((_, idx) => voteRows.find((v) => Number(v.option_index) === idx)?.c ?? 0);
    const total = counts.reduce((s, n) => s + n, 0);

    return c.json({
      poll: {
        id: pid,
        question: String(pollRow.question ?? ''),
        options: opts,
        counts,
        total_votes: total,
        my_vote: myVote ? Number(myVote.option_index) : null,
      },
    });
  });

  api.post('/polls/:id/vote', async (c) => {
    const me = c.get('user');
    const pid = Number(c.req.param('id'));
    const body = await c.req.json();
    const optionIndex = Number(body.option_index);

    const pollRow = db.prepare('SELECT * FROM polls WHERE id = ? AND is_active = 1').get(pid) as
      | Record<string, unknown>
      | undefined;
    if (!pollRow) return c.json({ error: 'Опитування не знайдено або вже завершене' }, 404);

    const opts: string[] = JSON.parse(String(pollRow.options || '[]'));
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= opts.length) {
      return c.json({ error: 'Некоректний варіант відповіді' }, 400);
    }

    db.prepare(
      `INSERT INTO poll_votes (poll_id, user_id, option_index) VALUES (?, ?, ?)
       ON CONFLICT(poll_id, user_id) DO UPDATE SET option_index = excluded.option_index`
    ).run(pid, me.id, optionIndex);

    const voteRows = db
      .prepare('SELECT option_index, COUNT(*) as c FROM poll_votes WHERE poll_id = ? GROUP BY option_index')
      .all(pid) as { option_index: number; c: number }[];
    const counts = opts.map((_, idx) => voteRows.find((v) => Number(v.option_index) === idx)?.c ?? 0);
    const total = counts.reduce((s, n) => s + n, 0);

    return c.json({
      poll: {
        id: pid,
        question: String(pollRow.question ?? ''),
        options: opts,
        counts,
        total_votes: total,
        my_vote: optionIndex,
      },
    });
  });

  api.post('/admin/polls', async (c) => {
    const admin = c.get('user');
    const body = await c.req.json();
    const question = String(body.question ?? '').trim().slice(0, 200);
    const options = Array.isArray(body.options)
      ? body.options.map((o: unknown) => String(o).trim().slice(0, 80)).filter(Boolean).slice(0, 5)
      : [];
    if (question.length < 3 || options.length < 2) {
      return c.json({ error: 'Вкажіть питання та щонайменше 2 варіанти відповіді' }, 400);
    }
    // Deactivate previous active polls so the newly created one is shown in carousel
    db.prepare('UPDATE polls SET is_active = 0 WHERE is_active = 1').run();
    const info = db
      .prepare('INSERT INTO polls (question, options, is_active) VALUES (?, ?, 1)')
      .run(question, JSON.stringify(options));
    const pid = Number(info.lastInsertRowid);
    addModerationLog(admin.id, admin.display_name, 'Створив опитування', `#${pid}: ${question.slice(0, 50)}`);
    return c.json({ id: pid }, 201);
  });

  api.post('/admin/polls/:id/toggle', (c) => {
    const admin = c.get('user');
    const pid = Number(c.req.param('id'));
    const row = db.prepare('SELECT * FROM polls WHERE id = ?').get(pid) as Record<string, unknown> | undefined;
    if (!row) return c.json({ error: 'Опитування не знайдено' }, 404);
    const nextActive = row.is_active ? 0 : 1;
    if (nextActive === 1) {
      db.prepare('UPDATE polls SET is_active = 0 WHERE is_active = 1 AND id != ?').run(pid);
    }
    db.prepare('UPDATE polls SET is_active = ? WHERE id = ?').run(nextActive, pid);
    addModerationLog(admin.id, admin.display_name, nextActive ? 'Активував опитування' : 'Закрив опитування', `#${pid}`);
    return c.json({ is_active: Boolean(nextActive) });
  });

  api.delete('/admin/polls/:id', (c) => {
    const admin = c.get('user');
    const pid = Number(c.req.param('id'));
    const row = db.prepare('SELECT id, question FROM polls WHERE id = ?').get(pid) as
      | { id: number; question: string }
      | undefined;
    if (!row) return c.json({ ok: true });
    db.prepare('DELETE FROM polls WHERE id = ?').run(pid);
    addModerationLog(admin.id, admin.display_name, 'Видалив опитування', `#${pid}: ${row.question.slice(0, 50)}`);
    return c.json({ ok: true });
  });

  // --- Owner-only Chat Organicity Audit ---
  api.get('/admin/chat-audit', (c) => {
    const admin = c.get('user');
    if (admin.role !== 'owner') {
      return c.json({ error: 'Доступ лише для власника' }, 403);
    }

    const rows = db
      .prepare(
        `SELECT r.id, r.from_user_id, r.to_user_id, r.from_shared_tg, r.to_shared_tg,
                ua.display_name AS from_name, ub.display_name AS to_name,
                COUNT(m.id) AS msg_count,
                COUNT(DISTINCT m.sender_id) AS senders_count,
                ROUND(AVG(LENGTH(m.text))) AS avg_len,
                MAX(m.created_at) AS last_msg_at
         FROM responses r
         JOIN chat_messages m ON m.response_id = r.id
         JOIN users ua ON ua.id = r.from_user_id
         JOIN users ub ON ub.id = r.to_user_id
         WHERE r.status = 'accepted'
         GROUP BY r.id
         ORDER BY MAX(m.id) DESC
         LIMIT 60`
      )
      .all() as Record<string, unknown>[];

    const chats = rows.map((r) => {
      const msgCount = Number(r.msg_count ?? 0);
      const avgLen = Number(r.avg_len ?? 0);
      const tgShared = Boolean(r.from_shared_tg) || Boolean(r.to_shared_tg);
      return {
        id: Number(r.id),
        from_name: String(r.from_name ?? ''),
        to_name: String(r.to_name ?? ''),
        msg_count: msgCount,
        senders_count: Number(r.senders_count ?? 0),
        avg_len: avgLen,
        tg_shared: tgShared,
        is_suspicious: tgShared && msgCount <= 8 && avgLen < 12,
        last_msg_at: String(r.last_msg_at ?? ''),
      };
    });

    return c.json({ chats });
  });

  api.get('/admin/chat-audit/:responseId', (c) => {
    const admin = c.get('user');
    if (admin.role !== 'owner') {
      return c.json({ error: 'Доступ лише для власника' }, 403);
    }
    const responseId = Number(c.req.param('responseId'));
    const rows = db
      .prepare(
        `SELECT m.id, m.sender_id, u.display_name AS sender_name, m.text, m.created_at
         FROM chat_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.response_id = ?
         ORDER BY m.id ASC
         LIMIT 100`
      )
      .all(responseId) as Record<string, unknown>[];

    return c.json({
      messages: rows.map((r) => ({
        id: Number(r.id),
        sender_id: Number(r.sender_id),
        sender_name: String(r.sender_name ?? ''),
        text: String(r.text ?? ''),
        created_at: String(r.created_at ?? ''),
      })),
    });
  });

  return api;
}
