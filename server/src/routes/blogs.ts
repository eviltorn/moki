import fs from 'node:fs';
import path from 'node:path';
import { db, getUserById } from '../db.js';
import { detectRealImageExt, uploadMediaBuffer, UPLOADS_DIR } from '../storage.js';
import type { ApiRouter } from './shared.js';

const ALLOWED_EMOJIS = ['❤️', '🔥', '👏', '🎨', '😮', '😢', '🥰', '🌗'];

function parseImagesJson(raw: unknown, fallbackUrl: unknown): string[] {
  try {
    if (typeof raw === 'string' && raw.trim()) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 4);
      }
    }
  } catch {
    // Ignore
  }
  if (typeof fallbackUrl === 'string' && fallbackUrl.trim()) return [fallbackUrl.trim()];
  return [];
}

async function saveBlogImageFiles(files: File[]): Promise<string[]> {
  const saved: string[] = [];
  for (const file of files.slice(0, 4)) {
    if (file.size <= 0 || file.size > 8 * 1024 * 1024) continue;
    const buf = Buffer.from(await file.arrayBuffer());
    const ext = detectRealImageExt(buf);
    if (!ext || !['.jpg', '.png', '.webp', '.gif'].includes(ext)) continue;
    const filename = `blog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`;
    const url = await uploadMediaBuffer(buf, 'blogs', filename);
    saved.push(url);
  }
  return saved;
}

function getCommentReactions(commentId: number, currentUserId: number) {
  const rows = db
    .prepare(
      `SELECT emoji, COUNT(*) AS cnt,
              MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS reacted
       FROM blog_comment_reactions
       WHERE comment_id = ?
       GROUP BY emoji`
    )
    .all(currentUserId, commentId) as { emoji: string; cnt: number; reacted: number }[];
  return rows.map((rr) => ({
    emoji: rr.emoji,
    count: Number(rr.cnt),
    reacted: Boolean(rr.reacted),
  }));
}

function enrichBlogPosts(rows: Record<string, unknown>[], currentUserId: number) {
  return rows.map((r) => {
    const postId = Number(r.id);
    const authorId = Number(r.author_id);
    const author = getUserById(authorId);

    const reactionRows = db
      .prepare(
        `SELECT emoji, COUNT(*) AS cnt,
                MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS reacted
         FROM blog_reactions
         WHERE post_id = ?
         GROUP BY emoji`
      )
      .all(currentUserId, postId) as { emoji: string; cnt: number; reacted: number }[];

    const commentsCountRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM blog_comments WHERE post_id = ?')
      .get(postId) as { cnt: number };

    const followRow = db
      .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
      .get(currentUserId, authorId);
    const viewsRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM blog_post_views WHERE post_id = ?')
      .get(postId) as { cnt: number } | undefined;

    const images = parseImagesJson(r.images, r.image_url);

    return {
      id: postId,
      author_id: authorId,
      author_name: author?.display_name ?? 'Автор',
      author_username: author?.username ?? '',
      author_avatar: author?.avatar_url ?? '',
      author_verified: Boolean(author?.is_verified),
      author_skin: author?.active_skin ?? '',
      title: String(r.title ?? ''),
      content: String(r.content ?? ''),
      tag: String(r.tag ?? 'Новини'),
      image_url: images[0] ?? '',
      images,
      created_at: String(r.created_at ?? ''),
      updated_at: String(r.updated_at ?? ''),
      comments_count: Number(commentsCountRow?.cnt ?? 0),
      views_count: Number(viewsRow?.cnt ?? 0),
      is_following_author: Boolean(followRow),
      reactions: reactionRows.map((rr) => ({
        emoji: rr.emoji,
        count: Number(rr.cnt),
        reacted: Boolean(rr.reacted),
      })),
    };
  });
}

export function registerBlogRoutes(api: ApiRouter): void {
  api.get('/blogs', (c) => {
    const user = c.get('user');
    const filter = c.req.query('filter') || 'all';
    const tag = (c.req.query('tag') || '').trim();
    const authorIdParam = Number(c.req.query('author_id') || 0);
    const q = (c.req.query('q') || '').trim().toLowerCase();

    let sql = 'SELECT p.* FROM blog_posts p WHERE 1=1';
    const params: (string | number)[] = [];

    if (filter === 'mine') {
      sql += ' AND p.author_id = ?';
      params.push(user.id);
    } else if (filter === 'following') {
      sql += ' AND p.author_id IN (SELECT following_id FROM user_follows WHERE follower_id = ?)';
      params.push(user.id);
    }

    if (authorIdParam > 0) {
      sql += ' AND p.author_id = ?';
      params.push(authorIdParam);
    }

    if (tag && tag !== 'Усі') {
      sql += ' AND p.tag = ?';
      params.push(tag);
    }

    sql += ' ORDER BY p.id DESC LIMIT 80';

    const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
    let posts = enrichBlogPosts(rows, user.id);

    if (q) {
      posts = posts.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.content.toLowerCase().includes(q) ||
          p.author_name.toLowerCase().includes(q) ||
          p.tag.toLowerCase().includes(q)
      );
    }

    return c.json({ posts });
  });

  api.get('/blogs/:id', (c) => {
    const user = c.get('user');
    const postId = Number(c.req.param('id'));
    const row = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(postId) as Record<string, unknown> | undefined;
    if (!row) return c.json({ error: 'Пост не знайдено' }, 404);

    db.prepare('INSERT OR IGNORE INTO blog_post_views (post_id, user_id) VALUES (?, ?)').run(postId, user.id);
    const [post] = enrichBlogPosts([row], user.id);

    const commentRows = db
      .prepare('SELECT * FROM blog_comments WHERE post_id = ? ORDER BY id ASC LIMIT 200')
      .all(postId) as Record<string, unknown>[];

    const comments = commentRows.map((cr) => {
      const cid = Number(cr.id);
      const u = getUserById(Number(cr.user_id));
      return {
        id: cid,
        post_id: Number(cr.post_id),
        user_id: Number(cr.user_id),
        reply_to_id: cr.reply_to_id ? Number(cr.reply_to_id) : null,
        user_name: u?.display_name ?? 'Користувач',
        user_avatar: u?.avatar_url ?? '',
        user_verified: Boolean(u?.is_verified),
        text: String(cr.text ?? ''),
        created_at: String(cr.created_at ?? ''),
        reactions: getCommentReactions(cid, user.id),
      };
    });

    const moreRows = db
      .prepare('SELECT * FROM blog_posts WHERE author_id = ? AND id != ? ORDER BY id DESC LIMIT 3')
      .all(post.author_id, postId) as Record<string, unknown>[];
    const more_from_author = enrichBlogPosts(moreRows, user.id);

    const postsCount = (
      db.prepare('SELECT COUNT(*) AS cnt FROM blog_posts WHERE author_id = ?').get(post.author_id) as { cnt: number }
    ).cnt;
    const reactionsCount = (
      db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM blog_reactions r JOIN blog_posts p ON p.id = r.post_id WHERE p.author_id = ?'
        )
        .get(post.author_id) as { cnt: number }
    ).cnt;
    const commentsCount = (
      db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM blog_comments c JOIN blog_posts p ON p.id = c.post_id WHERE p.author_id = ?'
        )
        .get(post.author_id) as { cnt: number }
    ).cnt;
    const followersCount = (
      db.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?').get(post.author_id) as {
        cnt: number;
      }
    ).cnt;

    return c.json({
      post,
      comments,
      more_from_author,
      author_stats: {
        posts: Number(postsCount),
        reactions: Number(reactionsCount),
        comments: Number(commentsCount),
        followers: Number(followersCount),
      },
    });
  });

  api.post('/blogs', async (c) => {
    const user = c.get('user');
    if (!user.is_verified && user.role !== 'owner') {
      return c.json({ error: 'Публікувати пости можуть лише перевірені автори' }, 403);
    }

    const contentType = c.req.header('content-type') || '';
    let title = '';
    let content = '';
    let tag = 'Новини';
    let images: string[] = [];

    if (contentType.includes('multipart/form-data')) {
      const body = await c.req.parseBody({ all: true });
      title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      content = typeof body.content === 'string' ? body.content.trim().slice(0, 4000) : '';
      tag = typeof body.tag === 'string' && body.tag.trim() ? body.tag.trim().slice(0, 30) : 'Новини';

      const rawImages = body.images ?? body.image;
      const files = (Array.isArray(rawImages) ? rawImages : [rawImages]).filter(
        (f): f is File => f instanceof File
      );
      if (files.length > 0) {
        images = await saveBlogImageFiles(files);
      }
    } else {
      const body = await c.req.json();
      title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      content = typeof body.content === 'string' ? body.content.trim().slice(0, 4000) : '';
      tag = typeof body.tag === 'string' && body.tag.trim() ? body.tag.trim().slice(0, 30) : 'Новини';
    }

    if (!content) {
      return c.json({ error: 'Напишіть текст поста' }, 400);
    }

    const res = db
      .prepare('INSERT INTO blog_posts (author_id, title, content, tag, image_url, images) VALUES (?, ?, ?, ?, ?, ?)')
      .run(user.id, title, content, tag, images[0] ?? '', JSON.stringify(images));

    const row = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    const [post] = enrichBlogPosts([row], user.id);
    return c.json({ post }, 201);
  });

  api.put('/blogs/:id', async (c) => {
    const user = c.get('user');
    const postId = Number(c.req.param('id'));
    const existing = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(postId) as Record<string, unknown> | undefined;
    if (!existing) return c.json({ error: 'Пост не знайдено' }, 404);
    if (Number(existing.author_id) !== user.id && user.role !== 'owner') {
      return c.json({ error: 'Немає прав на редагування' }, 403);
    }

    const contentType = c.req.header('content-type') || '';
    let title = String(existing.title ?? '');
    let content = String(existing.content ?? '');
    let tag = String(existing.tag ?? 'Новини');
    let nextImages = parseImagesJson(existing.images, existing.image_url);

    if (contentType.includes('multipart/form-data')) {
      const body = await c.req.parseBody({ all: true });
      if (typeof body.title === 'string') title = body.title.trim().slice(0, 120);
      if (typeof body.content === 'string') content = body.content.trim().slice(0, 4000);
      if (typeof body.tag === 'string' && body.tag.trim()) tag = body.tag.trim().slice(0, 30);

      let kept: string[] = nextImages;
      if (typeof body.existing_images === 'string') {
        try {
          const parsed = JSON.parse(body.existing_images);
          if (Array.isArray(parsed)) {
            kept = parsed.filter((x): x is string => typeof x === 'string' && x.length > 0);
          }
        } catch {
          // Ignore
        }
      }
      const rawImages = body.images ?? body.image;
      const files = (Array.isArray(rawImages) ? rawImages : [rawImages]).filter(
        (f): f is File => f instanceof File
      );
      const uploaded = files.length > 0 ? await saveBlogImageFiles(files) : [];
      nextImages = [...kept, ...uploaded].slice(0, 4);
    } else {
      const body = await c.req.json();
      if (typeof body.title === 'string') title = body.title.trim().slice(0, 120);
      if (typeof body.content === 'string') content = body.content.trim().slice(0, 4000);
      if (typeof body.tag === 'string' && body.tag.trim()) tag = body.tag.trim().slice(0, 30);
    }

    if (!content) return c.json({ error: 'Текст поста не може бути порожнім' }, 400);

    db.prepare(
      "UPDATE blog_posts SET title = ?, content = ?, tag = ?, image_url = ?, images = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(title, content, tag, nextImages[0] ?? '', JSON.stringify(nextImages), postId);

    const updated = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(postId) as Record<string, unknown>;
    const [post] = enrichBlogPosts([updated], user.id);
    return c.json({ post });
  });

  api.delete('/blogs/:id', (c) => {
    const user = c.get('user');
    const postId = Number(c.req.param('id'));
    const existing = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(postId) as Record<string, unknown> | undefined;
    if (!existing) return c.json({ error: 'Пост не знайдено' }, 404);
    if (Number(existing.author_id) !== user.id && !user.is_admin) {
      return c.json({ error: 'Немає прав на видалення' }, 403);
    }

    const imgs = parseImagesJson(existing.images, existing.image_url);
    for (const imgUrl of imgs) {
      if (imgUrl.startsWith('/uploads/blogs/')) {
        fs.promises.unlink(path.join(UPLOADS_DIR, 'blogs', path.basename(imgUrl))).catch(() => {});
      }
    }
    db.prepare('DELETE FROM blog_comment_reactions WHERE comment_id IN (SELECT id FROM blog_comments WHERE post_id = ?)').run(postId);
    db.prepare('DELETE FROM blog_comments WHERE post_id = ?').run(postId);
    db.prepare('DELETE FROM blog_reactions WHERE post_id = ?').run(postId);
    db.prepare('DELETE FROM blog_posts WHERE id = ?').run(postId);
    return c.json({ ok: true });
  });

  // 1 user = 1 reaction per post
  api.post('/blogs/:id/react', async (c) => {
    const user = c.get('user');
    const postId = Number(c.req.param('id'));
    const body = await c.req.json();
    const emoji = String(body.emoji ?? '');
    if (!ALLOWED_EMOJIS.includes(emoji)) {
      return c.json({ error: 'Непідтримувана реакція' }, 400);
    }

    const existingSame = db
      .prepare('SELECT 1 FROM blog_reactions WHERE post_id = ? AND user_id = ? AND emoji = ?')
      .get(postId, user.id, emoji);

    // Remove any previous reaction by this user on this post
    db.prepare('DELETE FROM blog_reactions WHERE post_id = ? AND user_id = ?').run(postId, user.id);

    if (!existingSame) {
      db.prepare('INSERT INTO blog_reactions (post_id, user_id, emoji) VALUES (?, ?, ?)').run(postId, user.id, emoji);
    }

    const row = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(postId) as Record<string, unknown> | undefined;
    if (!row) return c.json({ error: 'Пост не знайдено' }, 404);
    const [post] = enrichBlogPosts([row], user.id);
    return c.json({ reactions: post.reactions });
  });

  api.post('/blogs/:id/comments', async (c) => {
    const user = c.get('user');
    const postId = Number(c.req.param('id'));
    const body = await c.req.json();
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 500) : '';
    const replyToId = body.reply_to_id ? Number(body.reply_to_id) : null;
    if (!text) return c.json({ error: 'Напишіть коментар' }, 400);

    const res = db
      .prepare('INSERT INTO blog_comments (post_id, user_id, reply_to_id, text) VALUES (?, ?, ?, ?)')
      .run(postId, user.id, replyToId, text);
    const cr = db.prepare('SELECT * FROM blog_comments WHERE id = ?').get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    return c.json(
      {
        comment: {
          id: Number(cr.id),
          post_id: Number(cr.post_id),
          user_id: Number(cr.user_id),
          reply_to_id: cr.reply_to_id ? Number(cr.reply_to_id) : null,
          user_name: user.display_name,
          user_avatar: user.avatar_url,
          user_verified: Boolean(user.is_verified),
          text: String(cr.text ?? ''),
          created_at: String(cr.created_at ?? ''),
          reactions: [],
        },
      },
      201
    );
  });

  api.post('/blogs/:id/comments/:commentId/react', async (c) => {
    const user = c.get('user');
    const commentId = Number(c.req.param('commentId'));
    const body = await c.req.json();
    const emoji = String(body.emoji ?? '❤️');
    if (!ALLOWED_EMOJIS.includes(emoji)) {
      return c.json({ error: 'Непідтримувана реакція' }, 400);
    }

    const existing = db
      .prepare('SELECT emoji FROM blog_comment_reactions WHERE comment_id = ? AND user_id = ?')
      .get(commentId, user.id) as { emoji?: string } | undefined;

    db.prepare('DELETE FROM blog_comment_reactions WHERE comment_id = ? AND user_id = ?').run(commentId, user.id);
    if (existing?.emoji !== emoji) {
      db.prepare('INSERT INTO blog_comment_reactions (comment_id, user_id, emoji) VALUES (?, ?, ?)').run(
        commentId,
        user.id,
        emoji
      );
    }

    return c.json({ reactions: getCommentReactions(commentId, user.id) });
  });

  api.delete('/blogs/:id/comments/:commentId', (c) => {
    const user = c.get('user');
    const commentId = Number(c.req.param('commentId'));
    const existing = db.prepare('SELECT * FROM blog_comments WHERE id = ?').get(commentId) as Record<string, unknown> | undefined;
    if (!existing) return c.json({ error: 'Коментар не знайдено' }, 404);
    if (Number(existing.user_id) !== user.id && !user.is_admin) {
      return c.json({ error: 'Немає прав' }, 403);
    }
    db.prepare('DELETE FROM blog_comment_reactions WHERE comment_id = ?').run(commentId);
    db.prepare('DELETE FROM blog_comments WHERE id = ?').run(commentId);
    return c.json({ ok: true });
  });

  // --- User Follows ---
  api.post('/users/:id/follow', (c) => {
    const user = c.get('user');
    const targetId = Number(c.req.param('id'));
    if (targetId === user.id) return c.json({ error: 'Не можна підписатися на себе' }, 400);
    const target = getUserById(targetId);
    if (!target) return c.json({ error: 'Користувача не знайдено' }, 404);
    if (!target.is_verified && target.role !== 'owner') {
      return c.json({ error: 'Підписатися можна лише на перевірених авторів' }, 403);
    }

    const exists = db
      .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
      .get(user.id, targetId);
    let following = false;
    if (exists) {
      db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(user.id, targetId);
      following = false;
    } else {
      db.prepare('INSERT INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(user.id, targetId);
      following = true;
    }

    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?')
      .get(targetId) as { cnt: number };

    return c.json({ following, followers_count: Number(cntRow?.cnt ?? 0) });
  });

  api.get('/users/:id/follows', (c) => {
    const me = c.get('user');
    const targetId = Number(c.req.param('id'));

    const followerRows = db
      .prepare(
        `SELECT u.id, u.display_name, u.username, u.avatar_url, u.is_verified
         FROM user_follows f
         JOIN users u ON u.id = f.follower_id
         WHERE f.following_id = ?
         ORDER BY f.created_at DESC`
      )
      .all(targetId) as Record<string, unknown>[];

    const followingRows = db
      .prepare(
        `SELECT u.id, u.display_name, u.username, u.avatar_url, u.is_verified
         FROM user_follows f
         JOIN users u ON u.id = f.following_id
         WHERE f.follower_id = ?
         ORDER BY f.created_at DESC`
      )
      .all(targetId) as Record<string, unknown>[];

    const isFollowing = Boolean(
      db.prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?').get(me.id, targetId)
    );

    const mapSimple = (r: Record<string, unknown>) => ({
      id: Number(r.id),
      display_name: String(r.display_name ?? ''),
      username: String(r.username ?? ''),
      avatar_url: String(r.avatar_url ?? ''),
      is_verified: Boolean(r.is_verified),
    });

    return c.json({
      followers: followerRows.map(mapSimple),
      following: followingRows.map(mapSimple),
      followers_count: followerRows.length,
      following_count: followingRows.length,
      is_following: isFollowing,
    });
  });
}
