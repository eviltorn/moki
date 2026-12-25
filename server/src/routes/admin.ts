import fs from 'node:fs';
import path from 'node:path';
import {
  addModerationLog,
  db,
  getKyivTodayParts,
  getModerationLogs,
  getOpenReports,
  getSetting,
  getUserById,
  mapApplication,
  mapUser,
  setSetting,
} from '../db.js';
import { isBotRunning, notifyUser, sendBotMessage } from '../bot.js';
import { DATA_DIR, detectRealImageExt, optimizeImageFileInPlace, uploadMediaBuffer, UPLOADS_DIR } from '../storage.js';
import type { ApiRouter, RouteContext } from './shared.js';

export function registerAdminRoutes(api: ApiRouter, ctx: RouteContext): void {
  const { enrichApps } = ctx;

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
         WHERE u.id > 0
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
      faq: getSetting('faq', ''),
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
      db.prepare('DELETE FROM banned_identities WHERE telegram_id = ? OR (? != "" AND ip = ?)').run(
        target.telegram_id,
        target.last_ip ?? '',
        target.last_ip ?? ''
      );
    } else {
      db.prepare('UPDATE users SET is_banned = 1 WHERE id = ?').run(id);
      db.prepare('INSERT INTO banned_identities (telegram_id, ip) VALUES (?, ?)').run(
        target.telegram_id,
        target.last_ip ?? ''
      );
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
    if (typeof body.faq === 'string') {
      setSetting('faq', body.faq);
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

  api.post('/admin/users/:id/premium', async (c) => {
    const admin = c.get('user');
    if (admin.role !== 'owner') {
      return c.json({ error: 'Лише головний адмін може керувати преміум-статусом' }, 403);
    }
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const mode = String(body.mode ?? '');
    if (!['+7', '+30', 'forever', 'revoke'].includes(mode)) {
      return c.json({ error: 'Невідомий режим преміуму' }, 400);
    }

    const row = db
      .prepare('SELECT id, telegram_id, display_name, role, is_verified, premium_until, notifications_enabled FROM users WHERE id = ?')
      .get(id) as
      | {
          id: number;
          telegram_id: string;
          display_name: string;
          role: string;
          is_verified: number;
          premium_until: string | null;
          notifications_enabled: number;
        }
      | undefined;
    if (!row) return c.json({ error: 'Користувача не знайдено' }, 404);

    let nextUntil: string | null = null;
    let nextVerified = 0;
    let logAction = 'Знято преміум';

    if (mode === '+7' || mode === '+30') {
      const days = mode === '+7' ? 7 : 30;
      const nowMs = Date.now();
      let baseMs = nowMs;
      if (row.premium_until && row.premium_until < '2099-12-31') {
        const curMs = Date.parse(row.premium_until.length === 10 ? `${row.premium_until}T23:59:59Z` : row.premium_until);
        if (Number.isFinite(curMs) && curMs > nowMs) baseMs = curMs;
      }
      nextUntil = new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString();
      nextVerified = 1;
      logAction = `Преміум ${mode} дн. (до ${nextUntil.slice(0, 10)})`;
    } else if (mode === 'forever') {
      nextUntil = '2099-12-31';
      nextVerified = 1;
      logAction = 'Преміум: Назавжди';
    } else {
      nextUntil = null;
      nextVerified = 0;
      logAction = 'Знято преміум';
    }

    db.prepare('UPDATE users SET premium_until = ?, is_verified = ? WHERE id = ?').run(nextUntil, nextVerified, id);
    addModerationLog(admin.id, admin.display_name, logAction, row.display_name);

    if (nextVerified === 1 && row.notifications_enabled) {
      const untilLabel = nextUntil === '2099-12-31' ? 'назавжди' : `до ${nextUntil?.slice(0, 10)}`;
      await notifyUser(
        row.telegram_id,
        `⭐ <b>Ваш Преміум-статус у MOKI активовано (${untilLabel})!</b>\nВідкрито створення блогів, челенджів та слот посилання у профілі.`,
        process.env.WEBAPP_URL
      );
    }

    return c.json({
      premium_until: nextUntil,
      is_verified: Boolean(nextVerified),
      is_premium_active: Boolean(nextVerified),
    });
  });

  api.post('/admin/users/:id/birthday', async (c) => {
    const admin = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json();
    const target = getUserById(id);
    if (!target) return c.json({ error: 'Користувача не знайдено' }, 404);
    const { mmdd } = getKyivTodayParts();
    let nextBirthday = '';
    if (body.birthday === 'today') {
      nextBirthday = target.birthday === mmdd ? '' : mmdd;
    } else if (typeof body.birthday === 'string') {
      const b = body.birthday.trim();
      if (b && !/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(b)) {
        return c.json({ error: 'Формат дати: MM-DD' }, 400);
      }
      nextBirthday = b;
    }
    db.prepare('UPDATE users SET birthday = ? WHERE id = ?').run(nextBirthday, id);
    addModerationLog(
      admin.id,
      admin.display_name,
      nextBirthday ? `Встановлено ДН (${nextBirthday})` : 'Знято дату ДН',
      target.display_name
    );
    return c.json({ birthday: nextBirthday, is_birthday_today: nextBirthday === mmdd });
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
        from_user_id: Number(r.from_user_id),
        to_user_id: Number(r.to_user_id),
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
        `SELECT m.id, m.sender_id, u.display_name AS sender_name, m.text, m.image_url, m.created_at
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
        image_urls: ctx.parseChatImages(r.image_url),
        created_at: String(r.created_at ?? ''),
      })),
    });
  });

  // --- Storage Diagnostics & Optimization ---
  const collectReferencedUploads = (): Set<string> => {
    const refs = new Set<string>();
    const addRaw = (raw: unknown) => {
      if (typeof raw !== 'string' || !raw) return;
      const matches = raw.match(/\/uploads\/[^\s"',\]]+/g);
      if (!matches) return;
      for (const m of matches) {
        refs.add(m.replace(/^\/uploads\//, '').replace(/\\/g, '/'));
      }
    };
    const queries = [
      'SELECT avatar_url, cover_url FROM users',
      'SELECT artworks FROM applications',
      'SELECT screenshots FROM feedback',
      'SELECT image_url FROM chat_messages',
      'SELECT avatar_url FROM group_chats',
      'SELECT image_url, voice_url FROM group_chat_messages',
      'SELECT cover_url FROM challenges',
      'SELECT image_url FROM challenge_entries',
      'SELECT value FROM settings',
    ];
    for (const sql of queries) {
      try {
        const rows = db.prepare(sql).all() as Record<string, unknown>[];
        for (const r of rows) {
          for (const val of Object.values(r)) addRaw(val);
        }
      } catch {
        // Ignore if a column does not exist on an older DB
      }
    }
    return refs;
  };

  const computeStorageStats = async () => {
    const refs = collectReferencedUploads();
    const statSize = (p: string) => {
      try {
        return fs.statSync(p).size;
      } catch {
        return 0;
      }
    };
    const dbBytes = statSize(path.join(DATA_DIR, 'artlink.db'));
    const walBytes =
      statSize(path.join(DATA_DIR, 'artlink.db-wal')) + statSize(path.join(DATA_DIR, 'artlink.db-shm'));

    let imagesBytes = 0;
    let imagesCount = 0;
    let voicesBytes = 0;
    let voicesCount = 0;
    let orphanBytes = 0;
    let orphanCount = 0;
    let heavyImagesBytes = 0;
    let heavyImagesCount = 0;

    const scanDir = async (dir: string, relPrefix: string, isVoice: boolean) => {
      if (!fs.existsSync(dir)) return;
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (entry.name.endsWith('.opt.tmp')) continue;
        const full = path.join(dir, entry.name);
        const st = await fs.promises.stat(full);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (isVoice) {
          voicesBytes += st.size;
          voicesCount += 1;
        } else {
          imagesBytes += st.size;
          imagesCount += 1;
          if (st.size > 350 * 1024 && !entry.name.toLowerCase().endsWith('.gif')) {
            heavyImagesBytes += st.size;
            heavyImagesCount += 1;
          }
        }
        if (!refs.has(rel)) {
          orphanBytes += st.size;
          orphanCount += 1;
        }
      }
    };

    await scanDir(UPLOADS_DIR, '', false);
    await scanDir(path.join(UPLOADS_DIR, 'voices'), 'voices', true);

    return {
      db_bytes: dbBytes,
      wal_bytes: walBytes,
      images_bytes: imagesBytes,
      images_count: imagesCount,
      voices_bytes: voicesBytes,
      voices_count: voicesCount,
      orphan_bytes: orphanBytes,
      orphan_count: orphanCount,
      heavy_images_bytes: heavyImagesBytes,
      heavy_images_count: heavyImagesCount,
      total_bytes: dbBytes + walBytes + imagesBytes + voicesBytes,
    };
  };

  api.get('/admin/storage', async (c) => {
    const stats = await computeStorageStats();
    return c.json({ stats });
  });

  let storageOptimizeRunning = false;
  api.post('/admin/storage/optimize', async (c) => {
    if (storageOptimizeRunning) {
      return c.json({ error: 'Оптимізація вже виконується, зачекайте кілька секунд' }, 409);
    }
    storageOptimizeRunning = true;
    try {
      const refs = collectReferencedUploads();
      const cutoffMs = Date.now() - 10 * 60 * 1000;
      let deletedOrphans = 0;
      let freedOrphanBytes = 0;
      let compressedImages = 0;
      let freedCompressBytes = 0;

      const cleanOrphansInDir = async (dir: string, relPrefix: string) => {
        if (!fs.existsSync(dir)) return;
        const entries = await fs.promises.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const full = path.join(dir, entry.name);
          const st = await fs.promises.stat(full);
          if (entry.name.endsWith('.opt.tmp')) {
            await fs.promises.unlink(full).catch(() => {});
            continue;
          }
          const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          if (!refs.has(rel) && st.mtimeMs < cutoffMs) {
            await fs.promises.unlink(full).catch(() => {});
            deletedOrphans += 1;
            freedOrphanBytes += st.size;
          }
        }
      };

      await cleanOrphansInDir(UPLOADS_DIR, '');
      await cleanOrphansInDir(path.join(UPLOADS_DIR, 'voices'), 'voices');

      // Compress remaining non-GIF images in-place (keeps exact same URLs!)
      if (fs.existsSync(UPLOADS_DIR)) {
        const entries = await fs.promises.readdir(UPLOADS_DIR, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile() || entry.name.endsWith('.opt.tmp')) continue;
          const full = path.join(UPLOADS_DIR, entry.name);
          try {
            const head = Buffer.alloc(12);
            const fh = await fs.promises.open(full, 'r');
            await fh.read(head, 0, 12, 0);
            await fh.close();
            const realExt = detectRealImageExt(head);
            if (!realExt || realExt === '.gif') continue;
            const saved = await optimizeImageFileInPlace(full);
            if (saved > 0) {
              compressedImages += 1;
              freedCompressBytes += saved;
            }
          } catch {
            // Skip unreadable file
          }
        }
      }

      // Shrink SQLite WAL file
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Ignore
      }

      const stats = await computeStorageStats();
      return c.json({
        deleted_orphans: deletedOrphans,
        freed_orphan_bytes: freedOrphanBytes,
        compressed_images: compressedImages,
        freed_compress_bytes: freedCompressBytes,
        total_freed_bytes: freedOrphanBytes + freedCompressBytes,
        stats,
      });
    } finally {
      storageOptimizeRunning = false;
    }
  });

  // --- Toggle Links Ban for Individual User ---
  api.post('/admin/users/:id/toggle-links-ban', (c) => {
    const admin = c.get('user');
    const targetId = Number(c.req.param('id'));
    const target = getUserById(targetId);
    if (!target) return c.json({ error: 'Користувача не знайдено' }, 404);
    const nextVal = target.links_blocked ? 0 : 1;
    db.prepare('UPDATE users SET links_blocked = ? WHERE id = ?').run(nextVal, targetId);
    addModerationLog(
      admin.id,
      admin.display_name,
      nextVal ? 'Заборонив посилання' : 'Дозволив посилання',
      `${target.display_name} (#${targetId})`
    );
    return c.json({ links_blocked: Boolean(nextVal) });
  });

  // --- Custom Patch Notes (editable from Admin) ---
  api.put('/admin/patch-notes', async (c) => {
    const admin = c.get('user');
    const body = await c.req.json();
    const notes = Array.isArray(body.notes) ? body.notes : null;
    if (!notes) return c.json({ error: 'Некоректний формат патчноутів' }, 400);
    const cleaned = notes
      .slice(0, 30)
      .map((n: Record<string, unknown>) => ({
        version: String(n.version ?? '').trim().slice(0, 32),
        date: String(n.date ?? '').trim().slice(0, 32),
        title: String(n.title ?? '').trim().slice(0, 100),
        items: Array.isArray(n.items)
          ? n.items.map((it) => String(it ?? '').trim().slice(0, 260)).filter(Boolean).slice(0, 25)
          : [],
      }))
      .filter((n: { version: string; title: string }) => n.version && n.title);
    setSetting('custom_patch_notes', JSON.stringify(cleaned));
    addModerationLog(admin.id, admin.display_name, 'Оновив патчноути', `Версій: ${cleaned.length}`);
    return c.json({ notes: cleaned });
  });

  // --- Custom Stickers Pool & Packs (upload/delete by Admin) ---
  api.post('/admin/sticker-packs', async (c) => {
    const admin = c.get('user');
    const body = await c.req.json();
    const name = String(body.name ?? '').trim().slice(0, 40);
    if (!name) return c.json({ error: 'Вкажіть назву стікерпаку' }, 400);
    let packs: { id: string; name: string }[] = [];
    try {
      const raw = getSetting('custom_sticker_packs', '');
      if (raw) packs = JSON.parse(raw);
    } catch {
      packs = [];
    }
    const id = `pack_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    packs.push({ id, name });
    setSetting('custom_sticker_packs', JSON.stringify(packs));
    addModerationLog(admin.id, admin.display_name, 'Створив стікерпак', name);
    return c.json({ pack: { id, name }, packs }, 201);
  });

  api.delete('/admin/sticker-packs/:id', (c) => {
    const admin = c.get('user');
    const pid = c.req.param('id');
    let packs: { id: string; name: string }[] = [];
    try {
      const raw = getSetting('custom_sticker_packs', '');
      if (raw) packs = JSON.parse(raw);
    } catch {
      packs = [];
    }
    const target = packs.find((p) => p.id === pid);
    const next = packs.filter((p) => p.id !== pid);
    setSetting('custom_sticker_packs', JSON.stringify(next));
    addModerationLog(admin.id, admin.display_name, 'Видалив стікерпак', target?.name ?? pid);
    return c.json({ packs: next });
  });

  api.post('/admin/stickers', async (c) => {
    const admin = c.get('user');
    const formData = await c.req.formData();
    const file = formData.get('file');
    const label = String(formData.get('label') ?? '').trim().slice(0, 40) || 'Стікер';
    const packId = String(formData.get('pack_id') ?? '').trim() || 'moki_classic';
    if (!(file instanceof File)) {
      return c.json({ error: 'Файл стікера не передано' }, 400);
    }
    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) {
      return c.json({ error: 'Стікер завеликий (максимум 4 МБ)' }, 400);
    }
    const isSvg = file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml';
    const ext = isSvg ? '.svg' : detectRealImageExt(buf);
    if (!ext) {
      return c.json({ error: 'Підтримуються лише SVG, PNG, WebP або GIF' }, 400);
    }

    let list: { id: string; url: string; label: string; pack_id?: string }[] = [];
    try {
      const raw = getSetting('custom_stickers', '');
      if (raw) list = JSON.parse(raw);
    } catch {
      list = [];
    }
    const inPackCount = list.filter((s) => (s.pack_id || 'moki_classic') === packId).length;
    if (inPackCount >= 48) {
      return c.json({ error: 'У цьому стікерпаку вже максимум (48 стікерів)' }, 400);
    }

    const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const filename = `${id}${ext}`;
    const url = await uploadMediaBuffer(buf, 'stickers', filename);

    list.push({ id, url, label, pack_id: packId });
    setSetting('custom_stickers', JSON.stringify(list));
    addModerationLog(admin.id, admin.display_name, 'Додав стікер', `${label} (${packId})`);
    return c.json({ sticker: { id, url, label, pack_id: packId }, stickers: list }, 201);
  });

  api.delete('/admin/stickers/:id', (c) => {
    const admin = c.get('user');
    const sid = c.req.param('id');
    let list: { id: string; url: string; label: string }[] = [];
    try {
      const raw = getSetting('custom_stickers', '');
      if (raw) list = JSON.parse(raw);
    } catch {
      list = [];
    }
    const target = list.find((s) => s.id === sid);
    const next = list.filter((s) => s.id !== sid);
    setSetting('custom_stickers', JSON.stringify(next));
    if (target?.url.startsWith('/uploads/stickers/')) {
      const filePath = path.join(UPLOADS_DIR, 'stickers', path.basename(target.url));
      fs.promises.unlink(filePath).catch(() => {});
    }
    addModerationLog(admin.id, admin.display_name, 'Видалив стікер', target?.label ?? sid);
    return c.json({ stickers: next });
  });

  // --- Onboarding Start Screen Arts ---
  api.post('/admin/onboarding-art', async (c) => {
    const admin = c.get('user');
    const body = await c.req.parseBody();
    const file = body.file;
    const author = typeof body.author === 'string' && body.author.trim() ? body.author.trim().slice(0, 60) : 'EvilTorn';

    if (!(file instanceof File)) {
      return c.json({ error: 'Оберіть файл арту' }, 400);
    }
    if (file.size > 5 * 1024 * 1024) {
      return c.json({ error: 'Файл занадто великий (макс 5 МБ)' }, 400);
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const headStr = buf.subarray(0, 256).toString('utf8').trim();
    const isSvg = headStr.startsWith('<svg') || (headStr.startsWith('<?xml') && headStr.includes('<svg'));
    const ext = isSvg ? '.svg' : detectRealImageExt(buf);
    if (!ext || !['.svg', '.png', '.webp', '.jpg', '.gif'].includes(ext)) {
      return c.json({ error: 'Підтримуються лише PNG, WebP, JPG, GIF або SVG' }, 400);
    }

    let list: { id: string; url: string; author: string }[] = [];
    try {
      const raw = getSetting('onboarding_arts', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
      }
    } catch {
      list = [];
    }

    const id = `onb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const filename = `${id}${ext}`;
    const url = await uploadMediaBuffer(buf, 'onboarding', filename);

    list.push({ id, url, author });
    setSetting('onboarding_arts', JSON.stringify(list));
    addModerationLog(admin.id, admin.display_name, 'Додав арт стартового екрана', author);
    return c.json({ item: { id, url, author }, items: list }, 201);
  });

  api.delete('/admin/onboarding-art/:id', (c) => {
    const admin = c.get('user');
    const aid = c.req.param('id');
    let list: { id: string; url: string; author: string }[] = [];
    try {
      const raw = getSetting('onboarding_arts', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
      }
    } catch {
      list = [];
    }
    const target = list.find((item) => item.id === aid);
    const next = list.filter((item) => item.id !== aid);
    setSetting('onboarding_arts', JSON.stringify(next));
    if (target?.url.startsWith('/uploads/onboarding/')) {
      const filePath = path.join(UPLOADS_DIR, 'onboarding', path.basename(target.url));
      fs.promises.unlink(filePath).catch(() => {});
    }
    addModerationLog(admin.id, admin.display_name, 'Видалив арт стартового екрана', target?.author ?? aid);
    return c.json({ items: next });
  });

  api.post('/admin/fund-progress', async (c) => {
    const admin = c.get('user');
    const body = await c.req.json();
    const rawCurrent = Number(body.fund_current);
    const rawGoal = Number(body.fund_goal);
    if (!Number.isFinite(rawCurrent) || rawCurrent < 0 || !Number.isFinite(rawGoal) || rawGoal <= 0) {
      return c.json({ error: 'Некоректні значення збору' }, 400);
    }
    const fund_current = Math.round(rawCurrent);
    const fund_goal = Math.round(rawGoal);
    const fund_goal_text =
      typeof body.fund_goal_text === 'string' && body.fund_goal_text.trim()
        ? body.fund_goal_text.trim().slice(0, 140)
        : getSetting('fund_goal_text', 'реклама та сервер Мокі');

    setSetting('fund_current', String(fund_current));
    setSetting('fund_goal', String(fund_goal));
    setSetting('fund_goal_text', fund_goal_text);

    let savedTiers: { amount: number; desc: string }[] | undefined;
    if (Array.isArray(body.fund_tiers) && body.fund_tiers.length > 0) {
      const cleaned = body.fund_tiers
        .slice(0, 5)
        .map((t: { amount?: unknown; desc?: unknown }) => ({
          amount: Math.max(1, Math.round(Number(t.amount) || 50)),
          desc: String(t.desc ?? '').trim().slice(0, 220),
        }))
        .filter((t: { amount: number; desc: string }) => t.desc.length > 0);
      if (cleaned.length > 0) {
        savedTiers = cleaned;
        setSetting('fund_tiers', JSON.stringify(cleaned));
      }
    }

    addModerationLog(admin.id, admin.display_name, 'Оновив збір Monobank', `${fund_current} / ${fund_goal} грн`);
    return c.json({ fund_current, fund_goal, fund_goal_text, ...(savedTiers ? { fund_tiers: savedTiers } : {}) });
  });

  api.get('/admin/broadcast/preview', (c) => {
    const admin = c.get('user');
    if (admin.role !== 'owner') {
      return c.json({ error: 'Лише головний адмін може робити розсилку' }, 403);
    }
    const eligible = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM users WHERE notify_news = 1 AND bot_blocked = 0 AND is_banned = 0 AND telegram_id != '' AND telegram_id NOT LIKE '10000%'"
        )
        .get() as { c: number }
    ).c;
    const blocked = (
      db.prepare('SELECT COUNT(*) as c FROM users WHERE bot_blocked = 1').get() as { c: number }
    ).c;
    return c.json({ recipients_count: eligible, blocked_count: blocked, bot_running: isBotRunning() });
  });

  api.post('/admin/broadcast', async (c) => {
    const admin = c.get('user');
    if (admin.role !== 'owner') {
      return c.json({ error: 'Лише головний адмін може робити розсилку' }, 403);
    }
    const body = await c.req.json();
    const text = String(body.text ?? '').trim().slice(0, 3800);
    const buttonText = String(body.button_text ?? '').trim().slice(0, 64);
    if (!text) {
      return c.json({ error: 'Введіть текст повідомлення для розсилки' }, 400);
    }

    const recipients = db
      .prepare(
        "SELECT id, telegram_id FROM users WHERE notify_news = 1 AND bot_blocked = 0 AND is_banned = 0 AND telegram_id != '' AND telegram_id NOT LIKE '10000%'"
      )
      .all() as { id: number; telegram_id: string }[];

    let sent = 0;
    let blocked = 0;
    let failed = 0;
    let skipped = 0;

    const markBlockedStmt = db.prepare('UPDATE users SET bot_blocked = 1 WHERE id = ?');

    for (let i = 0; i < recipients.length; i++) {
      const u = recipients[i];
      const res = await sendBotMessage(u.telegram_id, text, {
        webAppUrl: process.env.WEBAPP_URL,
        buttonText: buttonText || '✨ Відкрити MOKI',
      });
      if (res === 'sent') {
        sent += 1;
      } else if (res === 'blocked') {
        blocked += 1;
        markBlockedStmt.run(u.id);
      } else if (res === 'skipped') {
        skipped += 1;
      } else {
        failed += 1;
      }
      // ~25 msg/sec throttle to respect Telegram rate limits
      if (i < recipients.length - 1) {
        await new Promise((r) => setTimeout(r, 40));
      }
    }

    addModerationLog(
      admin.id,
      admin.display_name,
      'Розсилка в бот',
      `Надіслано: ${sent}, помилок: ${failed}, заблоковано: ${blocked}`
    );

    return c.json({
      total: recipients.length,
      sent,
      blocked,
      failed,
      skipped,
      bot_running: isBotRunning(),
    });
  });

}
