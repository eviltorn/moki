import {
  addModerationLog,
  db,
  getUserById,
  recordDailyVisit,
} from '../db.js';
import { computeUserAchievements, getUserDisplayBadges } from '../achievements.js';
import { containsLinksOrMentions } from '../moderation.js';
import type { ApiRouter } from './shared.js';

function parseRefUrls(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 3);
  } catch {
    // Fallback single URL
  }
  return [raw.trim()];
}

export function registerChallengeRoutes(api: ApiRouter): void {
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

    const challenges = rows.map((r) => {
      const creator = getUserById(Number(r.creator_id));
      return {
        id: Number(r.id),
        creator_id: Number(r.creator_id),
        creator_name: creator?.display_name ?? String(r.creator_name ?? ''),
        creator_avatar: creator?.avatar_url ?? '',
        creator_skin: creator?.active_skin ?? '',
        creator_verified: Boolean(creator?.is_verified),
        title: String(r.title ?? ''),
        description: String(r.description ?? ''),
        theme_tag: String(r.theme_tag ?? ''),
        cover_url: String(r.cover_url ?? ''),
        cover_meta: String(r.cover_meta ?? ''),
        reference_urls: parseRefUrls(r.reference_url),
        ends_at: String(r.ends_at ?? ''),
        status: String(r.status ?? 'active') as 'active' | 'finished',
        phase: String(r.phase ?? (r.status === 'finished' ? 'finished' : 'submissions')),
        entries_count: Number(r.entries_count ?? 0),
        votes_count: Number(r.votes_count ?? 0),
        my_entry_id: r.my_entry_id ? Number(r.my_entry_id) : null,
        created_at: String(r.created_at ?? ''),
      };
    });

    return c.json({ challenges });
  });

  api.post('/challenges', async (c) => {
    const me = c.get('user');
    if (!me.is_admin && !me.is_verified) {
      return c.json({ error: 'Створювати челенджі можуть адміністратори та перевірені автори' }, 403);
    }
    if (!me.is_admin) {
      const activeOwn = (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM challenges WHERE creator_id = ? AND status = 'active'")
          .get(me.id) as { cnt: number }
      ).cnt;
      if (activeOwn >= 1) {
        return c.json({ error: 'Перевірені автори можуть мати лише 1 активний челендж одночасно' }, 400);
      }
    }
    const body = await c.req.json();
    const title = String(body.title ?? '').trim().slice(0, 100);
    const description = String(body.description ?? '').trim().slice(0, 800);
    const themeTag = String(body.theme_tag ?? '').trim().slice(0, 40);
    const coverUrl = String(body.cover_url ?? '').trim().slice(0, 300);
    const coverMeta = String(body.cover_meta ?? '').trim().slice(0, 120);
    const referenceUrl = String(body.reference_url ?? '').trim().slice(0, 1000);
    const endsAt = String(body.ends_at ?? '').trim().slice(0, 40);

    if (!title) return c.json({ error: 'Вкажіть назву челенджу' }, 400);

    const info = db
      .prepare(
        `INSERT INTO challenges (creator_id, title, description, theme_tag, cover_url, cover_meta, reference_url, ends_at, status, phase)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 'submissions')`
      )
      .run(me.id, title, description, themeTag, coverUrl, coverMeta, referenceUrl, endsAt);

    addModerationLog(me.id, me.display_name, 'Створено арт-челендж', title);
    return c.json({ id: Number(info.lastInsertRowid) }, 201);
  });

  api.put('/challenges/:id', async (c) => {
    const me = c.get('user');
    const id = Number(c.req.param('id'));
    const existing = db.prepare('SELECT * FROM challenges WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return c.json({ error: 'Челендж не знайдено' }, 404);
    if (!me.is_admin && Number(existing.creator_id) !== me.id) {
      return c.json({ error: 'Немає прав на редагування' }, 403);
    }
    const body = await c.req.json();
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : String(existing.title ?? '');
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 800) : String(existing.description ?? '');
    const themeTag =
      typeof body.theme_tag === 'string' ? body.theme_tag.trim().slice(0, 40) : String(existing.theme_tag ?? '');
    const coverUrl =
      typeof body.cover_url === 'string' ? body.cover_url.trim().slice(0, 300) : String(existing.cover_url ?? '');
    const coverMeta =
      typeof body.cover_meta === 'string' ? body.cover_meta.trim().slice(0, 120) : String(existing.cover_meta ?? '');
    const referenceUrl =
      typeof body.reference_url === 'string'
        ? body.reference_url.trim().slice(0, 1000)
        : String(existing.reference_url ?? '');
    const endsAt =
      typeof body.ends_at === 'string' ? body.ends_at.trim().slice(0, 40) : String(existing.ends_at ?? '');
    if (!title) return c.json({ error: 'Вкажіть назву челенджу' }, 400);

    db.prepare(
      `UPDATE challenges
       SET title = ?, description = ?, theme_tag = ?, cover_url = ?, cover_meta = ?, reference_url = ?, ends_at = ?
       WHERE id = ?`
    ).run(title, description, themeTag, coverUrl, coverMeta, referenceUrl, endsAt, id);

    return c.json({ ok: true });
  });

  api.post('/challenges/:id/phase', async (c) => {
    const me = c.get('user');
    const id = Number(c.req.param('id'));
    const ch = db.prepare('SELECT id, creator_id FROM challenges WHERE id = ?').get(id) as
      | { id: number; creator_id: number }
      | undefined;
    if (!ch) return c.json({ error: 'Челендж не знайдено' }, 404);
    if (!me.is_admin && Number(ch.creator_id) !== me.id) {
      return c.json({ error: 'Немає прав' }, 403);
    }
    const body = await c.req.json();
    const phase = ['submissions', 'voting', 'finished'].includes(body.phase) ? body.phase : 'voting';
    const nextStatus = phase === 'finished' ? 'finished' : 'active';
    db.prepare('UPDATE challenges SET phase = ?, status = ? WHERE id = ?').run(phase, nextStatus, id);
    return c.json({ ok: true, phase, status: nextStatus });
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

    const phase = String(chRow.phase ?? (chRow.status === 'finished' ? 'finished' : 'submissions'));
    const isOrganizer = me.is_admin || Number(chRow.creator_id) === me.id;
    const allEntries = entryRows.map((r) => ({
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
    const entries =
      phase === 'submissions' && !isOrganizer
        ? allEntries.filter((e) => e.user_id === me.id)
        : allEntries;
    const hiddenEntriesCount = allEntries.length - entries.length;

    const creator = getUserById(Number(chRow.creator_id));
    return c.json({
      challenge: {
        id: Number(chRow.id),
        creator_id: Number(chRow.creator_id),
        creator_name: creator?.display_name ?? String(chRow.creator_name ?? ''),
        creator_avatar: creator?.avatar_url ?? '',
        creator_skin: creator?.active_skin ?? '',
        creator_verified: Boolean(creator?.is_verified),
        title: String(chRow.title ?? ''),
        description: String(chRow.description ?? ''),
        theme_tag: String(chRow.theme_tag ?? ''),
        cover_url: String(chRow.cover_url ?? ''),
        cover_meta: String(chRow.cover_meta ?? ''),
        reference_urls: parseRefUrls(chRow.reference_url),
        ends_at: String(chRow.ends_at ?? ''),
        status: String(chRow.status ?? 'active') as 'active' | 'finished',
        phase,
        hidden_entries_count: hiddenEntriesCount,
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

  // --- Secret Arcade Minigame: Astroart ---
  const buildAstroartLeaderboard = (meId: number, meName: string, meTier: number) => {
    const topRows = db
      .prepare(
        `SELECT s.user_id, s.best_score, u.display_name
         FROM astroart_scores s
         JOIN users u ON u.id = s.user_id
         WHERE u.is_banned = 0 AND s.best_score > 0
         ORDER BY s.best_score DESC, s.updated_at ASC
         LIMIT 10`
      )
      .all() as { user_id: number; best_score: number; display_name: string }[];

    const leaders = topRows.map((r, i) => ({
      rank: i + 1,
      user_id: Number(r.user_id),
      display_name: String(r.display_name ?? 'Пілот'),
      score: Number(r.best_score ?? 0),
    }));

    const myRow = db
      .prepare('SELECT best_score FROM astroart_scores WHERE user_id = ?')
      .get(meId) as { best_score: number } | undefined;
    const myScore = Number(myRow?.best_score ?? 0);
    const higherCount =
      myScore > 0
        ? (
            db
              .prepare(
                `SELECT COUNT(*) as c FROM astroart_scores s
                 JOIN users u ON u.id = s.user_id
                 WHERE u.is_banned = 0 AND s.best_score > ?`
              )
              .get(myScore) as { c: number }
          ).c
        : 0;

    return {
      leaders,
      me: {
        rank: myScore > 0 ? higherCount + 1 : null,
        display_name: meName,
        score: myScore,
        achievement_unlocked: meTier >= 1,
        reward_tier: meTier,
      },
    };
  };

  api.get('/astroart/leaderboard', (c) => {
    const me = c.get('user');
    return c.json(buildAstroartLeaderboard(me.id, me.display_name, me.astroart_tier ?? 0));
  });

  api.post('/astroart/score', async (c) => {
    const me = c.get('user');
    const body = await c.req.json();
    const rawScore = Math.floor(Number(body.score ?? 0));
    const durationSec = Math.max(1, Math.min(3600, Number(body.duration_sec ?? 1) || 1));
    const claimedTier = Math.max(0, Math.min(3, Math.floor(Number(body.claimed_tier ?? 0) || 0)));
    if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 250000) {
      return c.json({ error: 'Некоректний рахунок' }, 400);
    }
    const maxPlausible = Math.max(250, Math.ceil(durationSec * 140));
    const score = Math.min(rawScore, maxPlausible);

    const prev = db
      .prepare('SELECT best_score FROM astroart_scores WHERE user_id = ?')
      .get(me.id) as { best_score: number } | undefined;
    const prevBest = Number(prev?.best_score ?? 0);
    const isNewRecord = score > prevBest;
    const nextBest = Math.max(prevBest, score);

    if (score > 0) {
      db.prepare(
        `INSERT INTO astroart_scores (user_id, best_score, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(user_id) DO UPDATE SET
           best_score = CASE WHEN excluded.best_score > astroart_scores.best_score THEN excluded.best_score ELSE astroart_scores.best_score END,
           updated_at = CASE WHEN excluded.best_score > astroart_scores.best_score THEN datetime('now') ELSE astroart_scores.updated_at END`
      ).run(me.id, score);
    }

    // 3-tier crate progression: Tier 1 @ 1000 (achievement), Tier 2 @ 2500 (badge), Tier 3 @ 5000 (skin)
    let curTier = me.astroart_tier ?? 0;
    let newlyUnlockedTier = 0;
    const thresholds = [0, 1000, 2500, 5000];
    if (claimedTier === curTier + 1 && score >= thresholds[claimedTier]) {
      curTier = claimedTier;
      newlyUnlockedTier = claimedTier;
      db.prepare('UPDATE users SET ach_astroart = ? WHERE id = ?').run(curTier, me.id);

      // If Tier 3 (skin) is unlocked and user ALREADY has astroart badge pinned, auto-replace any other skin badge
      if (curTier >= 3) {
        const currentPinned = me.pinned_badges ?? [];
        if (currentPinned.includes('astroart')) {
          const otherSkins = new Set(['virus', 'matrix', 'super_match']);
          const cleaned = currentPinned.filter((id) => !otherSkins.has(id));
          db.prepare('UPDATE users SET pinned_badges = ? WHERE id = ?').run(JSON.stringify(cleaned), me.id);
        }
      }
    }

    const board = buildAstroartLeaderboard(me.id, me.display_name, curTier);
    return c.json({
      best_score: nextBest,
      is_new_record: isNewRecord,
      reward_tier: curTier,
      newly_unlocked_tier: newlyUnlockedTier,
      achievement_unlocked: curTier >= 1,
      achievement_unlocked_now: newlyUnlockedTier > 0,
      ...board,
    });
  });

}
