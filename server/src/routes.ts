import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import type { Context, Next } from 'hono';
import {
  db,
  getKyivTodayParts,
  getSetting,
  getUserById,
  getUserByTelegramId,
  getUserLikesReceived,
  mapApplication,
  recordDailyVisit,
} from './db.js';
import { computeUserAchievements, getUserDisplayBadges } from './achievements.js';
import { verifyTelegramInitData } from './auth.js';
import { detectRealImageExt, storage, UPLOADS_DIR } from './storage.js';
import { notifyUser } from './bot.js';
import {
  containsLinksOrMentions,
  detectAgeRatingFromTags,
  inspectImageBuffer,
  validateCustomTags,
} from './moderation.js';
import { rateLimit } from './rateLimit.js';
import { registerBlogRoutes } from './routes/blogs.js';
import type { Application, User } from './types.js';
import { createRouteContext, type ApiEnv as Env } from './routes/shared.js';
import { registerChatRoutes } from './routes/chats.js';
import { registerGroupRoutes } from './routes/groups.js';
import { registerChallengeRoutes } from './routes/challenges.js';
import { registerAdminRoutes } from './routes/admin.js';

export function createApiRoutes(): Hono<Env> {
  const api = new Hono<Env>();
  const lastSeenCache = new Map<number, number>();
  const ctx = createRouteContext();
  const { enrichApps } = ctx;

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

    const rawFwd = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
    const clientIp = rawFwd.split(',')[0].trim().slice(0, 64);

    if (initData && botToken) {
      const tgUser = verifyTelegramInitData(initData, botToken);
      if (tgUser) {
        const tgId = String(tgUser.id);
        user = getUserByTelegramId(tgId);
        if (!user) {
          const bannedHit = db
            .prepare(
              "SELECT id FROM banned_identities WHERE telegram_id = ? OR (? != '' AND ip = ?) LIMIT 1"
            )
            .get(tgId, clientIp, clientIp) as { id: number } | undefined;
          if (bannedHit && !adminIds.includes(tgId)) {
            return c.json({ error: 'Ваш акаунт заблоковано модерацією' }, 403);
          }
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
    if (!user.is_admin && clientIp) {
      const ipBanned = db.prepare('SELECT id FROM banned_identities WHERE ip = ? LIMIT 1').get(clientIp) as
        | { id: number }
        | undefined;
      if (ipBanned) {
        return c.json({ error: 'Ваш акаунт заблоковано модерацією' }, 403);
      }
    }

    // Track real online status, activity date & IP (throttled to 1 DB write per 60s per user)
    const nowMs = Date.now();
    const prevSeen = lastSeenCache.get(user.id) ?? 0;
    if (nowMs - prevSeen > 60_000) {
      lastSeenCache.set(user.id, nowMs);
      db.prepare("UPDATE users SET last_seen_at = datetime('now'), last_active_at = datetime('now'), last_ip = ? WHERE id = ?").run(
        clientIp,
        user.id
      );
    }
    user.is_online = true;

    c.set('user', user);
    await next();
  });

  // Global API rate limit: 300 req / min per user
  api.use(
    '*',
    rateLimit({
      windowMs: 60_000,
      max: 300,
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
      faq: getSetting('faq', ''),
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
    const notifyNews =
      typeof body.notify_news === 'boolean'
        ? body.notify_news
          ? 1
          : 0
        : user.notify_news === false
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
    let birthday = user.birthday ?? '';
    if (typeof body.birthday === 'string') {
      const b = body.birthday.trim();
      if (!b) {
        birthday = '';
      } else if (/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(b)) {
        birthday = b;
      } else {
        return c.json({ error: 'Некоректна дата народження' }, 400);
      }
    }
    const country = typeof body.country === 'string' ? body.country.trim().slice(0, 60) : (user.country ?? '');
    const city = typeof body.city === 'string' ? body.city.trim().slice(0, 60) : (user.city ?? '');
    const avatarUrl = typeof body.avatar_url === 'string' && body.avatar_url ? body.avatar_url : user.avatar_url;
    const coverUrl = typeof body.cover_url === 'string' && body.cover_url ? body.cover_url : user.cover_url;
    const isOnline = typeof body.is_online === 'boolean' ? (body.is_online ? 1 : 0) : user.is_online ? 1 : 0;

    db.prepare(
      `UPDATE users
       SET display_name = ?, username = ?, age = ?, initial_age = ?, gender = ?, show_nsfw = ?, notifications_enabled = ?, group_notifications_enabled = ?, notify_news = ?, bio = ?, tags = ?, experience = ?, timezone = ?, portfolio_url = ?, profile_link = ?, birthday = ?, country = ?, city = ?, avatar_url = ?, cover_url = ?, is_online = ?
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
      notifyNews,
      bio,
      JSON.stringify(tags),
      experience,
      timezone,
      portfolioUrl,
      profileLink,
      birthday,
      country,
      city,
      avatarUrl,
      coverUrl,
      isOnline,
      user.id
    );

    return c.json({ user: getUserById(user.id) });
  });

  // --- Birthdays (Community Celebration) ---
  api.get('/birthdays/today', (c) => {
    const me = c.get('user');
    const { iso, mmdd } = getKyivTodayParts();
    const rows = db
      .prepare(
        `SELECT u.id, u.display_name, u.avatar_url,
                (SELECT COUNT(*) FROM birthday_wishes w WHERE w.birthday_user_id = u.id AND w.wish_date = ?) AS wishes_count,
                EXISTS(SELECT 1 FROM birthday_wishes w WHERE w.birthday_user_id = u.id AND w.from_user_id = ? AND w.wish_date = ?) AS wished_by_me
         FROM users u
         WHERE u.is_banned = 0 AND u.birthday = ?
         ORDER BY wishes_count DESC, u.id ASC`
      )
      .all(iso, me.id, iso, mmdd) as Record<string, unknown>[];

    const birthdays = rows.map((r) => ({
      id: Number(r.id),
      display_name: String(r.display_name ?? 'Митець'),
      avatar_url: String(r.avatar_url ?? ''),
      wishes_count: Number(r.wishes_count ?? 0),
      wished_by_me: Boolean(r.wished_by_me),
    }));
    return c.json({ birthdays, today: iso });
  });

  api.post('/birthdays/:userId/wish', async (c) => {
    const me = c.get('user');
    const targetId = Number(c.req.param('userId'));
    if (targetId === me.id) return c.json({ error: 'Себе вітати не можна' }, 400);
    const target = getUserById(targetId);
    if (!target || target.is_banned) return c.json({ error: 'Користувача не знайдено' }, 404);
    const { iso, mmdd } = getKyivTodayParts();
    if (target.birthday !== mmdd) return c.json({ error: 'Сьогодні не день народження цього користувача' }, 400);

    const ins = db
      .prepare('INSERT OR IGNORE INTO birthday_wishes (birthday_user_id, from_user_id, wish_date) VALUES (?, ?, ?)')
      .run(targetId, me.id, iso);

    const wishesCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM birthday_wishes WHERE birthday_user_id = ? AND wish_date = ?')
        .get(targetId, iso) as { c: number }
    ).c;

    // Notify birthday user on milestones (1, 3, 5, 10, 20, 30...) to avoid spamming TG DMs
    if (
      Number(ins.changes) > 0 &&
      target.notifications_enabled &&
      (wishesCount === 1 || wishesCount === 3 || wishesCount === 5 || wishesCount % 10 === 0)
    ) {
      await notifyUser(
        target.telegram_id,
        `🎂 <b>${me.display_name}</b> привітав(ла) тебе з Днем народження у MOKI! У тебе вже <b>${wishesCount}</b> привітань від спільноти 🎉`,
        process.env.WEBAPP_URL
      );
    }

    return c.json({ wished: true, wishes_count: wishesCount });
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
    const artworkMarks = body.artwork_marks && typeof body.artwork_marks === 'object' ? body.artwork_marks : {};

    const info = db
      .prepare(
        `INSERT INTO applications (user_id, category, title, description, tags, details, artworks, artwork_marks, is_ai, ai_detected_reason, age_rating, rate_amount, rate_currency, software, grades, availability, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        category,
        title,
        description,
        JSON.stringify(tags),
        JSON.stringify(details),
        JSON.stringify(artworks),
        JSON.stringify(artworkMarks),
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
    const artworkMarks =
      body.artwork_marks && typeof body.artwork_marks === 'object'
        ? JSON.stringify(body.artwork_marks)
        : String(existing.artwork_marks ?? '{}');
    db.prepare(
      `UPDATE applications
       SET title = ?, description = ?, tags = ?, details = ?, artworks = ?, artwork_marks = ?, is_ai = ?, age_rating = ?, rate_amount = ?, rate_currency = ?, software = ?, grades = ?, availability = ?, status = ?, moderation_note = ?
       WHERE id = ?`
    ).run(
      title,
      description,
      JSON.stringify(tags),
      JSON.stringify(details),
      JSON.stringify(artworks),
      artworkMarks,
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


  registerChatRoutes(api, ctx);
  registerGroupRoutes(api, ctx);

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
      if (detectRealImageExt(buf) === '.webm' && c.req.query('video') !== '1') {
        return c.json({ error: 'WebM-відео можна надсилати лише в чатах. Для аватарок, шапок та робіт оберіть зображення.' }, 400);
      }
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

  // --- Admin-only Voice Upload (for technical admin/moderator group chats) ---
  api.post('/upload-voice', async (c) => {
    const user = c.get('user');
    if (!user.is_admin) return c.json({ error: 'Голосові доступні лише в адмінських чатах' }, 403);
    const formData = await c.req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) return c.json({ error: 'Аудіофайл не передано' }, 400);
    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
      return c.json({ error: 'Розмір голосового має бути до 5 МБ' }, 400);
    }
    const mime = (file.type || '').toLowerCase();
    let ext = '.webm';
    if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) ext = '.m4a';
    else if (mime.includes('ogg')) ext = '.ogg';
    else if (mime.includes('mpeg') || mime.includes('mp3')) ext = '.mp3';
    else if (mime.includes('wav')) ext = '.wav';

    const voicesDir = path.join(UPLOADS_DIR, 'voices');
    fs.mkdirSync(voicesDir, { recursive: true });
    const filename = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
    await fs.promises.writeFile(path.join(voicesDir, filename), buf);
    return c.json({ url: `/uploads/voices/${filename}` }, 201);
  });

  // --- Dynamic Patch Notes & Custom Stickers ---
  api.get('/patch-notes', (c) => {
    let notes = null;
    try {
      const raw = getSetting('custom_patch_notes', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) notes = parsed;
      }
    } catch {
      // Ignore
    }
    return c.json({ notes });
  });

  api.get('/stickers', (c) => {
    let stickers: { id: string; url: string; label: string; pack_id?: string }[] = [];
    let packs: { id: string; name: string }[] = [];
    try {
      const raw = getSetting('custom_stickers', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) stickers = parsed;
      }
    } catch {
      stickers = [];
    }
    try {
      const rawPacks = getSetting('custom_sticker_packs', '');
      if (rawPacks) {
        const parsed = JSON.parse(rawPacks);
        if (Array.isArray(parsed)) packs = parsed;
      }
    } catch {
      packs = [];
    }
    return c.json({ packs, stickers });
  });

  api.get('/onboarding-art', (c) => {
    let items: { id: string; url: string; author: string }[] = [];
    try {
      const raw = getSetting('onboarding_arts', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) items = parsed;
      }
    } catch {
      items = [];
    }
    return c.json({ items });
  });

  api.get('/fund-progress', (c) => {
    const rawCurrent = Number(getSetting('fund_current', '1500'));
    const rawGoal = Number(getSetting('fund_goal', '7000'));
    const fund_current = Number.isFinite(rawCurrent) && rawCurrent >= 0 ? Math.round(rawCurrent) : 1500;
    const fund_goal = Number.isFinite(rawGoal) && rawGoal > 0 ? Math.round(rawGoal) : 7000;
    const fund_goal_text = getSetting('fund_goal_text', 'реклама та сервер Мокі') || 'реклама та сервер Мокі';
    const defaultTiers = [
      { amount: 50, desc: 'бейджик "Меценат" + унікальний скін профілю (назавжди)' },
      { amount: 150, desc: 'всі попередні нагороди + Преміум-статус на 1 місяць (блог, посилання, челенджі)' },
      { amount: 500, desc: 'всі попередні нагороди + ротація твого арту на головній сторінці Мокі з підписом автора (посиланням на профіль/ТГК автора)' },
    ];
    let fund_tiers = defaultTiers;
    try {
      const rawTiers = getSetting('fund_tiers', '');
      if (rawTiers) {
        const parsed = JSON.parse(rawTiers);
        if (Array.isArray(parsed) && parsed.length > 0) {
          fund_tiers = parsed
            .map((t: { amount?: unknown; desc?: unknown }) => ({
              amount: Math.max(1, Math.round(Number(t.amount) || 50)),
              desc: String(t.desc ?? '').trim(),
            }))
            .filter((t) => t.desc.length > 0);
          if (fund_tiers.length === 0) fund_tiers = defaultTiers;
        }
      }
    } catch {
      fund_tiers = defaultTiers;
    }
    return c.json({ fund_current, fund_goal, fund_goal_text, fund_tiers });
  });

  api.post('/me/skin', async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const skinId = String(body.skin_id ?? '').trim();
    const allowed = ['none', 'virus', 'matrix', 'super_match', 'astroart'];
    if (!allowed.includes(skinId)) {
      return c.json({ error: 'Невідомий скін' }, 400);
    }
    if (skinId !== 'none') {
      const achs = computeUserAchievements(user);
      const unlocked = achs.some((a) => a.id === skinId && a.unlocked);
      const astroOk = skinId === 'astroart' && (user.astroart_tier ?? 0) >= 3;
      if (!unlocked && !astroOk) {
        return c.json({ error: 'Скін ще не розблоковано!' }, 403);
      }
    }
    db.prepare('UPDATE users SET active_skin = ? WHERE id = ?').run(skinId, user.id);
    return c.json({ active_skin: skinId });
  });

  registerAdminRoutes(api, ctx);
  registerBlogRoutes(api);
  registerChallengeRoutes(api);

  return api;
}
