import {
  addModerationLog,
  db,
  enrichResponse,
  getUserById,
} from '../db.js';
import { notifyUser } from '../bot.js';
import { containsLinksOrMentions } from '../moderation.js';
import type { ApiRouter, RouteContext } from './shared.js';

export function registerChatRoutes(api: ApiRouter, ctx: RouteContext): void {
  const { dmTypingMap, checkChatAntiSpam, parseChatImages, serializeChatImages } = ctx;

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

      // Grant Super Match achievement & profile skin to BOTH participants
      db.prepare('UPDATE users SET ach_super_match = 1 WHERE id IN (?, ?)').run(user.id, toUserId);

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

    const rawPinnedId = respRow.pinned_msg_id ? Number(respRow.pinned_msg_id) : null;
    let pinnedMsgIds: number[] = [];
    try {
      const parsed = JSON.parse(String(respRow.pinned_msg_ids ?? '[]'));
      if (Array.isArray(parsed)) {
        pinnedMsgIds = parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0);
      }
    } catch {
      pinnedMsgIds = [];
    }
    if (pinnedMsgIds.length === 0 && rawPinnedId) pinnedMsgIds = [rawPinnedId];

    return c.json({
      response: enrichResponse(respRow, me.id),
      messages,
      peer_typing: peerTyping,
      peer_last_read_msg_id: peerLastReadMsgId,
      pinned_msg_id: pinnedMsgIds.length > 0 ? pinnedMsgIds[pinnedMsgIds.length - 1] : null,
      pinned_msg_ids: pinnedMsgIds,
    });
  });

  api.post('/chats/:responseId/pin', async (c) => {
    const me = c.get('user');
    const responseId = Number(c.req.param('responseId'));
    const body = await c.req.json();
    const msgId = body.msg_id ? Number(body.msg_id) : null;
    const respRow = db
      .prepare('SELECT from_user_id, to_user_id, pinned_msg_id, pinned_msg_ids FROM responses WHERE id = ?')
      .get(responseId) as
      | { from_user_id: number; to_user_id: number; pinned_msg_id: number | null; pinned_msg_ids: string | null }
      | undefined;
    if (!respRow || (respRow.from_user_id !== me.id && respRow.to_user_id !== me.id)) {
      return c.json({ error: 'Немає доступу' }, 403);
    }
    let currentIds: number[] = [];
    try {
      const parsed = JSON.parse(String(respRow.pinned_msg_ids ?? '[]'));
      if (Array.isArray(parsed)) {
        currentIds = parsed.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0);
      }
    } catch {
      currentIds = [];
    }
    if (currentIds.length === 0 && respRow.pinned_msg_id) currentIds = [Number(respRow.pinned_msg_id)];

    let nextIds: number[];
    if (msgId === null) {
      nextIds = [];
    } else if (currentIds.includes(msgId)) {
      nextIds = currentIds.filter((id) => id !== msgId);
    } else {
      nextIds = [...currentIds, msgId].slice(-20);
    }
    const nextLatest = nextIds.length > 0 ? nextIds[nextIds.length - 1] : null;
    db.prepare('UPDATE responses SET pinned_msg_id = ?, pinned_msg_ids = ? WHERE id = ?').run(
      nextLatest,
      JSON.stringify(nextIds),
      responseId
    );
    return c.json({ pinned_msg_id: nextLatest, pinned_msg_ids: nextIds });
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
    if (me.links_blocked && text && containsLinksOrMentions(text)) {
      return c.json({ error: 'Вам обмежено надсилання посилань та контактів у чатах.' }, 403);
    }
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
    if (me.links_blocked && containsLinksOrMentions(text)) {
      return c.json({ error: 'Вам обмежено надсилання посилань та контактів у чатах.' }, 403);
    }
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
    const allowed = ['❤️', '👍', '🔥', '😂', '😢', '🥰', '🌗', '✨'];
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

    if (me.links_blocked) {
      return c.json({ error: 'Вам обмежено надсилання Telegram-контакту та посилань у чатах.' }, 403);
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
  api.post('/chats/:peerUserId/pin-chat', (c) => {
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
    const row = db.prepare('SELECT id FROM responses WHERE id = ?').get(responseId) as
      | { id: number }
      | undefined;
    if (!row) return c.json({ ok: true });
    db.prepare('DELETE FROM responses WHERE id = ?').run(responseId);
    return c.json({ ok: true });
  });

}
