import {
  addModerationLog,
  db,
  getKyivTodayParts,
  getUserById,
  isPremiumActive,
} from '../db.js';
import { notifyUser } from '../bot.js';
import { containsLinksOrMentions } from '../moderation.js';
import { convertKeyboardLayout, formatMuteDuration, parseMuteMinutes } from '../utils/groupCommands.js';
import type { User } from '../types.js';
import type { ApiRouter, RouteContext } from './shared.js';

export function registerGroupRoutes(api: ApiRouter, ctx: RouteContext): void {
  const {
    groupTypingMap,
    markGroupViewing,
    isActivelyViewingGroup,
    checkChatAntiSpam,
    parseChatImages,
    serializeChatImages,
  } = ctx;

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

    const visibleRows = rows.filter((g) => {
      if (g.is_admin_only && !me.is_admin) return false;
      if (g.is_nsfw && !allowNsfw) return false;
      return true;
    });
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
          `SELECT m.sender_id, m.text, m.image_url, m.voice_url, m.created_at, u.display_name as sender_name
           FROM group_chat_messages m
           LEFT JOIN users u ON u.id = m.sender_id
           WHERE m.group_id = ?
           ORDER BY m.id DESC LIMIT 1`
        )
        .get(gid) as { sender_id?: number; text?: string; image_url?: string; voice_url?: string; created_at?: string; sender_name?: string } | undefined;

      let lastMessage = '';
      let lastMessageAt = String(g.created_at ?? '');
      if (lastRow) {
        const imgUrl = String(lastRow.image_url ?? '');
        const voiceUrl = String(lastRow.voice_url ?? '');
        let bodyText =
          String(lastRow.text ?? '').trim() ||
          (voiceUrl ? '🎤 Голосове повідомлення' : imgUrl.startsWith('/stickers/') ? '✨ Стікер' : imgUrl ? '🖼️ Зображення' : '');
        if (bodyText.startsWith('🎉 ПРИВІТАННЯ|')) {
          const parts = bodyText.split('|');
          bodyText = `🎉 Привітання для ${parts[1] || 'митця'}!`;
        }
        const sName = Number(lastRow.sender_id) === 0 ? '🤖 MOKI Бот' : lastRow.sender_name;
        lastMessage = sName ? `${sName}: ${bodyText}` : bodyText;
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
        is_admin_only: Boolean(g.is_admin_only),
        is_news: Boolean(g.is_news),
        pinned_msg_id: g.pinned_msg_id ? Number(g.pinned_msg_id) : null,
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
    const isAdminOnly = body.is_admin_only ? 1 : 0;
    const isNews = body.is_news ? 1 : 0;
    const avatarUrl = String(body.avatar_url ?? '').trim().slice(0, 300);
    if (title.length < 2) return c.json({ error: 'Вкажіть назву групового чату' }, 400);

    const info = db
      .prepare(
        "INSERT INTO group_chats (title, description, challenge_id, creator_id, status, is_nsfw, is_admin_only, is_news, avatar_url) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)"
      )
      .run(title, description, challengeId, me.id, isNsfw, isAdminOnly, isNews, avatarUrl);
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
    const g = db.prepare('SELECT id, title, is_closed, status, is_nsfw, is_admin_only, is_news FROM group_chats WHERE id = ?').get(gid) as
      | { id: number; title?: string; is_closed: number; status?: string; is_nsfw?: number; is_admin_only?: number; is_news?: number }
      | undefined;
    if (!g || g.is_closed || (g.status && g.status !== 'active')) {
      return c.json({ error: 'Груповий чат недоступний' }, 404);
    }
    if (g.is_admin_only && !me.is_admin) {
      return c.json({ error: 'Цей технічний чат доступний лише для адмінів та модераторів' }, 403);
    }
    if (g.is_news && !me.is_admin) {
      return c.json({ error: 'У новинному каналі публікувати можуть лише адміни та модератори' }, 403);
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
    if (g.is_admin_only && !me.is_admin) {
      return c.json({ error: 'Цей технічний чат доступний лише для адмінів та модераторів' }, 403);
    }
    if (g.is_nsfw && !canSeeNsfwGroups(me)) {
      return c.json({ error: 'Цей груповий чат доступний лише для 18+' }, 403);
    }

    // Auto-join on open so clicking a group seamlessly enters it
    db.prepare('INSERT OR IGNORE INTO group_chat_members (group_id, user_id) VALUES (?, ?)').run(gid, me.id);
    markGroupViewing(gid, me.id);

    const resolveChatSkin = (activeRaw: unknown, pinnedRaw: unknown, astroTierRaw: unknown): string => {
      const explicit = String(activeRaw ?? '').trim();
      if (explicit === 'none') return '';
      if (explicit) return explicit;
      try {
        const arr = JSON.parse(String(pinnedRaw || '[]'));
        if (!Array.isArray(arr)) return '';
        const astroTier = Number(astroTierRaw ?? 0);
        const skinIds = new Set(['virus', 'matrix', 'super_match', 'astroart']);
        for (let i = arr.length - 1; i >= 0; i -= 1) {
          const id = String(arr[i] ?? '');
          if (!skinIds.has(id)) continue;
          if (id === 'astroart' && astroTier < 3) continue;
          return id;
        }
      } catch {
        // Ignore
      }
      return '';
    };

    const rows = db
      .prepare(
        `SELECT * FROM (
           SELECT m.*, u.display_name as sender_name, u.avatar_url as sender_avatar, u.role as sender_role, u.is_admin as sender_is_admin, u.is_verified as sender_verified, u.premium_until as sender_premium_until, u.active_skin as sender_active_skin, u.pinned_badges as sender_pinned_badges, u.ach_astroart as sender_ach_astroart
           FROM group_chat_messages m
           LEFT JOIN users u ON u.id = m.sender_id
           WHERE m.group_id = ?
           ORDER BY m.id DESC
           LIMIT 300
         ) sub ORDER BY sub.id ASC`
      )
      .all(gid) as Record<string, unknown>[];

    const byId = new Map<number, { id: number; sender_name: string; sender_avatar: string; text: string }>();
    for (const m of rows) {
      const isBot = Number(m.sender_id) === 0;
      const imgUrl = String(m.image_url ?? '');
      const voiceUrl = String(m.voice_url ?? '');
      let preview =
        String(m.text ?? '').trim() ||
        (voiceUrl ? '🎤 Голосове повідомлення' : imgUrl.startsWith('/stickers/') ? '✨ Стікер' : imgUrl ? '🖼️ Зображення' : '');
      if (preview.startsWith('🎉 ПРИВІТАННЯ|')) {
        const parts = preview.split('|');
        preview = `🎉 Привітання для ${parts[1] || 'митця'}!`;
      }
      byId.set(Number(m.id), {
        id: Number(m.id),
        sender_name: isBot ? 'MOKI Бот' : String(m.sender_name ?? 'Митець'),
        sender_avatar: isBot ? '/artlink_logo.svg' : String(m.sender_avatar ?? '/artlink_logo.svg'),
        text: preview.slice(0, 100),
      });
    }

    const messages = rows.map((m) => {
      const isBot = Number(m.sender_id) === 0;
      const replyId = m.reply_to_id !== null && m.reply_to_id !== undefined ? Number(m.reply_to_id) : null;
      return {
        id: Number(m.id),
        group_id: Number(m.group_id),
        sender_id: Number(m.sender_id),
        sender_name: isBot ? 'MOKI Бот' : String(m.sender_name ?? 'Митець'),
        sender_avatar: isBot ? '/artlink_logo.svg' : String(m.sender_avatar ?? '/artlink_logo.svg'),
        sender_is_admin:
          isBot || Boolean(m.sender_is_admin) || String(m.sender_role) === 'owner' || String(m.sender_role) === 'moderator',
        sender_verified:
          !isBot &&
          isPremiumActive({
            role: m.sender_role,
            is_verified: m.sender_verified,
            premium_until: m.sender_premium_until,
          }),
        sender_active_skin: isBot
          ? ''
          : resolveChatSkin(m.sender_active_skin, m.sender_pinned_badges, m.sender_ach_astroart),
        text: String(m.text ?? ''),
        image_url: parseChatImages(m.image_url)[0] ?? '',
        image_urls: parseChatImages(m.image_url),
        voice_url: String(m.voice_url ?? ''),
        voice_duration: Number(m.voice_duration ?? 0),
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
        `SELECT u.id, u.display_name, u.avatar_url, u.last_seen_at, u.role, u.is_admin, u.is_verified, u.premium_until, u.active_skin, u.pinned_badges, u.ach_astroart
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
          is_verified: isPremiumActive(u),
          active_skin: resolveChatSkin(u.active_skin, u.pinned_badges, u.ach_astroart),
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

    const rawPinnedId = (g as Record<string, unknown>).pinned_msg_id
      ? Number((g as Record<string, unknown>).pinned_msg_id)
      : null;
    let pinnedMsgIds: number[] = [];
    try {
      const parsed = JSON.parse(String((g as Record<string, unknown>).pinned_msg_ids ?? '[]'));
      if (Array.isArray(parsed)) {
        pinnedMsgIds = parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0);
      }
    } catch {
      pinnedMsgIds = [];
    }
    if (pinnedMsgIds.length === 0 && rawPinnedId) pinnedMsgIds = [rawPinnedId];

    return c.json({
      group: {
        id: gid,
        title: String(g.title ?? ''),
        description: String(g.description ?? ''),
        is_news: Boolean((g as Record<string, unknown>).is_news),
        pinned_msg_id: pinnedMsgIds.length > 0 ? pinnedMsgIds[pinnedMsgIds.length - 1] : null,
        pinned_msg_ids: pinnedMsgIds,
        member_count: members.length,
        message_count: totalMessageCount,
      },
      members,
      typing_users: typingUsers,
      max_other_read_msg_id: maxOtherReadMsgId,
      messages,
    });
  });

  api.post('/groups/:id/pin-message', async (c) => {
    const me = c.get('user');
    const gid = Number(c.req.param('id'));
    const body = await c.req.json();
    const msgId = body.msg_id ? Number(body.msg_id) : null;
    const g = db.prepare('SELECT id, creator_id, pinned_msg_id, pinned_msg_ids FROM group_chats WHERE id = ?').get(gid) as
      | { id: number; creator_id: number; pinned_msg_id: number | null; pinned_msg_ids: string | null }
      | undefined;
    if (!g) return c.json({ error: 'Групу не знайдено' }, 404);
    if (!me.is_admin && g.creator_id !== me.id) {
      return c.json({ error: 'Закріплювати повідомлення можуть лише адміни або творець чату' }, 403);
    }
    let currentIds: number[] = [];
    try {
      const parsed = JSON.parse(String(g.pinned_msg_ids ?? '[]'));
      if (Array.isArray(parsed)) {
        currentIds = parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0);
      }
    } catch {
      currentIds = [];
    }
    if (currentIds.length === 0 && g.pinned_msg_id) currentIds = [Number(g.pinned_msg_id)];

    let nextIds: number[];
    if (msgId === null) {
      nextIds = [];
    } else if (currentIds.includes(msgId)) {
      nextIds = currentIds.filter((id) => id !== msgId);
    } else {
      nextIds = [...currentIds, msgId].slice(-20);
    }
    const nextLatest = nextIds.length > 0 ? nextIds[nextIds.length - 1] : null;
    db.prepare('UPDATE group_chats SET pinned_msg_id = ?, pinned_msg_ids = ? WHERE id = ?').run(
      nextLatest,
      JSON.stringify(nextIds),
      gid
    );
    return c.json({ pinned_msg_id: nextLatest, pinned_msg_ids: nextIds });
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
    const rawVoiceUrl = typeof body.voice_url === 'string' ? body.voice_url.trim().slice(0, 300) : '';
    const voiceDuration = Math.max(0, Math.min(180, Math.round(Number(body.voice_duration ?? 0) || 0)));
    const replyToId = body.reply_to_id ? Number(body.reply_to_id) : null;
    if (!text && imageUrls.length === 0 && !rawVoiceUrl) return c.json({ error: 'Повідомлення порожнє' }, 400);
    if (me.links_blocked && text && containsLinksOrMentions(text)) {
      return c.json({ error: 'Вам обмежено надсилання посилань у чатах.' }, 403);
    }

    // Check global group mute (admins/moderators are exempt)
    if (!me.is_admin && me.group_muted_until) {
      const muteUntilMs = Date.parse(me.group_muted_until);
      if (Number.isFinite(muteUntilMs) && muteUntilMs > Date.now()) {
        const minsLeft = Math.max(1, Math.ceil((muteUntilMs - Date.now()) / 60_000));
        return c.json(
          { error: `🔇 Вам видано мовчанку в групових чатах ще на ${formatMuteDuration(minsLeft)}.` },
          403
        );
      }
    }

    const g = db.prepare('SELECT id, title, is_closed, status, is_nsfw, is_admin_only, is_news FROM group_chats WHERE id = ?').get(gid) as
      | { id: number; title?: string; is_closed: number; status?: string; is_nsfw?: number; is_admin_only?: number; is_news?: number }
      | undefined;
    if (!g || g.is_closed || (g.status && g.status !== 'active')) {
      return c.json({ error: 'Груповий чат недоступний' }, 404);
    }
    if (g.is_admin_only && !me.is_admin) {
      return c.json({ error: 'Цей технічний чат доступний лише для адмінів та модераторів' }, 403);
    }
    if (g.is_news && !me.is_admin) {
      return c.json({ error: 'У новинному каналі публікувати можуть лише адміни та модератори' }, 403);
    }
    if (g.is_nsfw && !canSeeNsfwGroups(me)) {
      return c.json({ error: 'Цей груповий чат доступний лише для 18+' }, 403);
    }

    let voiceUrl = '';
    if (rawVoiceUrl) {
      if (!me.is_admin || !g.is_admin_only) {
        return c.json({ error: 'Голосові повідомлення доступні лише в адмінських чатах' }, 403);
      }
      if (!rawVoiceUrl.startsWith('/uploads/voices/')) {
        return c.json({ error: 'Некоректне посилання голосового файлу' }, 400);
      }
      voiceUrl = rawVoiceUrl;
    }

    const spamErr = checkChatAntiSpam(me.id, `grp:${gid}`, text, me.is_admin);
    if (spamErr) return c.json({ error: spamErr }, 429);

    db.prepare('INSERT OR IGNORE INTO group_chat_members (group_id, user_id) VALUES (?, ?)').run(gid, me.id);

    // --- Group Chat Commands: !бля, !привітання, !мют / !розмут ---
    const lowerCmd = text.toLowerCase();
    const isBlyaCmd = lowerCmd === '!бля' || lowerCmd.startsWith('!бля ');
    const isCongratsCmd = lowerCmd === '!привітання' || lowerCmd.startsWith('!привітання ');
    const isMuteCmd =
      lowerCmd === '!мют' ||
      lowerCmd.startsWith('!мют ') ||
      lowerCmd === '!мут' ||
      lowerCmd.startsWith('!мут ');
    const isUnmuteCmd = lowerCmd === '!розмут' || lowerCmd.startsWith('!розмут ');

    const insertBotMessage = (botText: string, refId: number | null) => {
      const botInfo = db
        .prepare('INSERT INTO group_chat_messages (group_id, sender_id, text, image_url, reply_to_id) VALUES (?, 0, ?, ?, ?)')
        .run(gid, botText, '', refId);
      const botMsgId = Number(botInfo.lastInsertRowid);
      markGroupViewing(gid, me.id);
      db.prepare(
        'UPDATE group_chat_members SET last_read_msg_id = MAX(last_read_msg_id, ?) WHERE group_id = ? AND user_id = ?'
      ).run(botMsgId, gid, me.id);
      const botRow = db.prepare('SELECT * FROM group_chat_messages WHERE id = ?').get(botMsgId) as Record<string, unknown>;
      let botReplyPreview: { id: number; sender_name: string; sender_avatar: string; text: string } | null = null;
      if (refId) {
        const refRow = db
          .prepare(
            `SELECT m.id, m.sender_id, m.text, m.image_url, u.display_name, u.avatar_url
             FROM group_chat_messages m
             LEFT JOIN users u ON u.id = m.sender_id
             WHERE m.id = ? AND m.group_id = ?`
          )
          .get(refId, gid) as Record<string, unknown> | undefined;
        if (refRow) {
          botReplyPreview = {
            id: Number(refRow.id),
            sender_name: Number(refRow.sender_id) === 0 ? 'MOKI Бот' : String(refRow.display_name ?? 'Митець'),
            sender_avatar: Number(refRow.sender_id) === 0 ? '/artlink_logo.svg' : String(refRow.avatar_url ?? '/artlink_logo.svg'),
            text: String(refRow.text ?? '').trim().slice(0, 100),
          };
        }
      }
      return {
        id: Number(botRow.id),
        group_id: gid,
        sender_id: 0,
        sender_name: 'MOKI Бот',
        sender_avatar: '/artlink_logo.svg',
        sender_is_admin: true,
        text: String(botRow.text ?? ''),
        image_url: '',
        image_urls: [],
        edited_at: '',
        reactions: {},
        reply_to_id: refId,
        reply_to: botReplyPreview,
        created_at: String(botRow.created_at ?? ''),
      };
    };

    const resolveCommandTarget = (mentionArg: string): User | null => {
      if (replyToId) {
        const ref = db
          .prepare('SELECT sender_id FROM group_chat_messages WHERE id = ? AND group_id = ?')
          .get(replyToId, gid) as { sender_id?: number } | undefined;
        if (ref?.sender_id && Number(ref.sender_id) > 0) {
          return getUserById(Number(ref.sender_id));
        }
      }
      const clean = mentionArg.replace(/^@/, '').trim().toLowerCase();
      if (!clean) return null;
      const memberRows = db
        .prepare(
          `SELECT u.id, u.display_name, u.username
           FROM group_chat_members gm
           JOIN users u ON u.id = gm.user_id
           WHERE gm.group_id = ?`
        )
        .all(gid) as { id: number; display_name: string; username: string }[];
      const exact = memberRows.find(
        (m) => m.display_name.toLowerCase() === clean || m.username.toLowerCase() === clean
      );
      if (exact) return getUserById(exact.id);
      const partial = memberRows.find(
        (m) => m.display_name.toLowerCase().startsWith(clean) || (m.username && m.username.toLowerCase().startsWith(clean))
      );
      if (partial) return getUserById(partial.id);
      return null;
    };

    if (isBlyaCmd) {
      let sourceText = text.slice(4).trim();
      let authorName = me.display_name;
      if (!sourceText && replyToId) {
        const refRow = db
          .prepare(
            `SELECT m.text, m.sender_id, u.display_name
             FROM group_chat_messages m
             LEFT JOIN users u ON u.id = m.sender_id
             WHERE m.id = ? AND m.group_id = ?`
          )
          .get(replyToId, gid) as { text?: string; sender_id?: number; display_name?: string } | undefined;
        if (!refRow || !String(refRow.text ?? '').trim()) {
          return c.json({ error: 'Відповідайте командою !бля на текстове повідомлення (або напишіть: !бля текст)' }, 400);
        }
        sourceText = String(refRow.text ?? '').trim();
        authorName = Number(refRow.sender_id) === 0 ? 'MOKI Бот' : String(refRow.display_name ?? 'Користувач');
      }
      if (!sourceText) {
        return c.json({ error: 'Натисни "Відповісти" на повідомлення і напиши !бля (або: !бля текст)' }, 400);
      }
      const converted = convertKeyboardLayout(sourceText);
      const botText = `🔄 ${authorName} мав(ла) на увазі:\n${converted}`;
      return c.json({ message: insertBotMessage(botText, replyToId) }, 201);
    }

    if (isCongratsCmd) {
      const rest = text.slice('!привітання'.length).trim();
      let target: User | null = null;
      let customWish = '';
      if (replyToId) {
        target = resolveCommandTarget('');
        customWish = rest;
      } else {
        const parts = rest.split(/\s+/);
        const firstToken = parts[0] ?? '';
        target = resolveCommandTarget(firstToken);
        customWish = parts.slice(1).join(' ').trim();
      }
      if (!target) {
        return c.json(
          { error: 'Вкажи кого вітаємо: відповідай на повідомлення з !привітання або напиши !привітання @імʼя' },
          400
        );
      }
      if (target.id === me.id && !me.is_admin) {
        return c.json({ error: 'Себе вітати не можна :)' }, 400);
      }
      if (!me.is_admin) {
        const { iso } = getKyivTodayParts();
        const exists = db
          .prepare('SELECT 1 FROM group_congrats_log WHERE from_user_id = ? AND target_user_id = ? AND congrats_date = ?')
          .get(me.id, target.id, iso);
        if (exists) {
          return c.json({ error: `Ви вже надіслали привітання для ${target.display_name} сьогодні!` }, 400);
        }
        db.prepare(
          'INSERT OR IGNORE INTO group_congrats_log (from_user_id, target_user_id, congrats_date) VALUES (?, ?, ?)'
        ).run(me.id, target.id, iso);
      }
      const safeWish = customWish.replace(/\|/g, ' ').slice(0, 140);
      const botText = `🎉 ПРИВІТАННЯ|${target.display_name.replace(/\|/g, '')}|${me.display_name.replace(/\|/g, '')}|${safeWish}`;
      return c.json({ message: insertBotMessage(botText, replyToId) }, 201);
    }

    if (isMuteCmd || isUnmuteCmd) {
      if (!me.is_admin) {
        return c.json({ error: 'Команда !мют доступна лише адмінам та модераторам' }, 403);
      }
      const cmdWord = text.split(/\s+/)[0];
      const rest = text.slice(cmdWord.length).trim();
      let target: User | null = null;
      let durationArg = '';
      if (replyToId) {
        target = resolveCommandTarget('');
        durationArg = rest.split(/\s+/)[0] ?? '';
      } else {
        const parts = rest.split(/\s+/).filter(Boolean);
        if (parts.length >= 2 && /^\d+/.test(parts[parts.length - 1])) {
          durationArg = parts[parts.length - 1];
          target = resolveCommandTarget(parts.slice(0, -1).join(' '));
        } else {
          target = resolveCommandTarget(rest);
        }
      }
      if (!target) {
        return c.json({ error: 'Відповідай на повідомлення користувача з !мют 15 (або !мют @імʼя 30)' }, 400);
      }
      if (target.is_admin) {
        return c.json({ error: 'Не можна видати мовчанку адміну або модератору' }, 400);
      }
      const mins = isUnmuteCmd ? 0 : parseMuteMinutes(durationArg);
      if (mins === 0) {
        db.prepare("UPDATE users SET group_muted_until = '' WHERE id = ?").run(target.id);
        addModerationLog(me.id, me.display_name, 'Знято мовчанку в групах', target.display_name);
        return c.json({ message: insertBotMessage(`🔊 Мовчанку з ${target.display_name} знято.`, replyToId) }, 201);
      }
      const untilIso = new Date(Date.now() + mins * 60_000).toISOString();
      db.prepare('UPDATE users SET group_muted_until = ? WHERE id = ?').run(untilIso, target.id);
      addModerationLog(me.id, me.display_name, `Мовчанка в групах (${formatMuteDuration(mins)})`, target.display_name);
      return c.json(
        {
          message: insertBotMessage(
            `🔇 ${me.display_name} видав(ла) мовчанку користувачу ${target.display_name} на ${formatMuteDuration(mins)} у всіх групових чатах.`,
            replyToId
          ),
        },
        201
      );
    }

    // Links & external @mentions are blocked for non-admins, but in-group @MemberName mentions are allowed
    if (!me.is_admin && text) {
      let textForLinkCheck = text;
      if (text.includes('@')) {
        const groupMemberNames = db
          .prepare(
            `SELECT u.display_name
             FROM group_chat_members gm
             JOIN users u ON u.id = gm.user_id
             WHERE gm.group_id = ?`
          )
          .all(gid) as { display_name: string }[];
        const sortedNames = groupMemberNames
          .map((r) => r.display_name.trim())
          .filter(Boolean)
          .sort((a, b) => b.length - a.length);
        for (const name of sortedNames) {
          const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          textForLinkCheck = textForLinkCheck.replace(new RegExp(`@${escaped}(?=$|\\s|[.,!?:;])`, 'gi'), '');
        }
      }
      if (containsLinksOrMentions(textForLinkCheck)) {
        return c.json(
          {
            error:
              'Посилання та сторонні @згадки у груповому чаті заборонені. Використовуйте @ лише для згадки учасників цього чату.',
          },
          400
        );
      }
    }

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
      .prepare(
        'INSERT INTO group_chat_messages (group_id, sender_id, text, image_url, voice_url, voice_duration, reply_to_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(gid, me.id, text, imageUrl, voiceUrl, voiceUrl ? voiceDuration : 0, replyToId);
    groupTypingMap.get(gid)?.delete(me.id);
    const newId = Number(info.lastInsertRowid);
    markGroupViewing(gid, me.id);
    db.prepare(
      'UPDATE group_chat_members SET last_read_msg_id = MAX(last_read_msg_id, ?) WHERE group_id = ? AND user_id = ?'
    ).run(newId, gid, me.id);

    const preview = text
      ? text.slice(0, 120)
      : voiceUrl
      ? '🎤 Голосове повідомлення'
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
          `SELECT m.id, m.sender_id, m.text, m.image_url, u.display_name, u.avatar_url
           FROM group_chat_messages m
           LEFT JOIN users u ON u.id = m.sender_id
           WHERE m.id = ? AND m.group_id = ?`
        )
        .get(replyToId, gid) as Record<string, unknown> | undefined;
      if (refRow) {
        const isBotRef = Number(refRow.sender_id) === 0;
        const refImg = String(refRow.image_url ?? '');
        let refText =
          String(refRow.text ?? '').trim() ||
          (refImg.startsWith('/stickers/') ? '✨ Стікер' : refImg ? '🖼️ Зображення' : '');
        if (refText.startsWith('🎉 ПРИВІТАННЯ|')) {
          const parts = refText.split('|');
          refText = `🎉 Привітання для ${parts[1] || 'митця'}!`;
        }
        replyPreview = {
          id: Number(refRow.id),
          sender_name: isBotRef ? 'MOKI Бот' : String(refRow.display_name ?? 'Митець'),
          sender_avatar: isBotRef ? '/artlink_logo.svg' : String(refRow.avatar_url ?? '/artlink_logo.svg'),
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
          voice_url: String(row.voice_url ?? ''),
          voice_duration: Number(row.voice_duration ?? 0),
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
    if (me.links_blocked && containsLinksOrMentions(text)) {
      return c.json({ error: 'Вам обмежено надсилання посилань у чатах.' }, 403);
    }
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
    const allowed = ['❤️', '👍', '🔥', '😂', '😢', '🥰', '🌗', '✨'];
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

}
