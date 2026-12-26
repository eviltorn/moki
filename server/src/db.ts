import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Application, AppResponse, ModerationLog, Report, User } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(__dirname, '..');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'artlink.db');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id TEXT UNIQUE NOT NULL,
    username TEXT NOT NULL DEFAULT '',
    display_name TEXT NOT NULL,
    age INTEGER,
    bio TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    experience TEXT NOT NULL DEFAULT 'Середній',
    timezone TEXT NOT NULL DEFAULT 'Київ (UTC+2)',
    portfolio_url TEXT NOT NULL DEFAULT '',
    is_online INTEGER NOT NULL DEFAULT 1,
    is_admin INTEGER NOT NULL DEFAULT 0,
    is_banned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    artworks TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    from_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(application_id, from_user_id)
  );

  CREATE TABLE IF NOT EXISTS favorites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, application_id)
  );

  CREATE TABLE IF NOT EXISTS skips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, application_id)
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS moderation_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER NOT NULL,
    admin_name TEXT NOT NULL,
    action TEXT NOT NULL,
    target_info TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, blocked_user_id)
  );

  CREATE TABLE IF NOT EXISTS user_friends (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, friend_user_id)
  );

  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    functionality INTEGER NOT NULL,
    usability INTEGER NOT NULL,
    usefulness INTEGER NOT NULL,
    performance INTEGER NOT NULL,
    mood INTEGER NOT NULL,
    reasons TEXT NOT NULL DEFAULT '[]',
    comment TEXT NOT NULL DEFAULT '',
    screenshots TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    response_id INTEGER NOT NULL REFERENCES responses(id) ON DELETE CASCADE,
    sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    theme_tag TEXT NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL DEFAULT '',
    ends_at TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS challenge_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    prompt_id INTEGER DEFAULT NULL,
    image_url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS challenge_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id INTEGER NOT NULL REFERENCES challenge_entries(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(entry_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS polls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    options TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS poll_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    option_index INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(poll_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS pinned_chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    peer_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, peer_user_id)
  );

  CREATE TABLE IF NOT EXISTS group_chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    challenge_id INTEGER DEFAULT NULL,
    creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    is_closed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS group_chat_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES group_chats(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_msg_id INTEGER NOT NULL DEFAULT 0,
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(group_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS group_chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES group_chats(id) ON DELETE CASCADE,
    sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    reactions TEXT NOT NULL DEFAULT '{}',
    edited_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Safe incremental migrations for existing databases
function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('users', 'gender', "TEXT NOT NULL DEFAULT 'unspecified'");
ensureColumn('users', 'show_nsfw', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'notifications_enabled', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('users', 'group_notifications_enabled', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('users', 'notify_news', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('users', 'bot_blocked', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'role', "TEXT NOT NULL DEFAULT 'user'");
ensureColumn('users', 'last_visit_date', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'visit_streak', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'max_streak', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'is_patron', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'is_bug_hunter', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'is_idea_maker', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'was_reincarnated', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'read_news', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'read_rules', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'visited_new_year', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'ponies_caught', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'last_pony_caught_at', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'last_seen_at', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'pinned_badges', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('users', 'max_resume_slots', 'INTEGER NOT NULL DEFAULT 2');
ensureColumn('users', 'ach_gray_cardinal', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'ach_indecisive', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'ach_witching_hour', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'ach_disco', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'ach_matrix', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'ach_virus', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'ach_super_match', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'ach_astroart', 'INTEGER NOT NULL DEFAULT 0');
db.exec(`
  CREATE TABLE IF NOT EXISTS astroart_scores (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    best_score INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
ensureColumn('users', 'badge_changes_count', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'initial_age', 'INTEGER DEFAULT NULL');
ensureColumn('users', 'is_verified', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'premium_until', 'TEXT DEFAULT NULL');
ensureColumn('users', 'links_blocked', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'last_active_at', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'last_ip', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'active_skin', "TEXT NOT NULL DEFAULT ''");
ensureColumn('group_chats', 'is_news', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('group_chats', 'pinned_msg_id', 'INTEGER DEFAULT NULL');
ensureColumn('group_chats', 'pinned_msg_ids', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('responses', 'pinned_msg_id', 'INTEGER DEFAULT NULL');
ensureColumn('responses', 'pinned_msg_ids', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('applications', 'artwork_marks', "TEXT NOT NULL DEFAULT '{}'");

// Repair avatars/covers that accidentally point to WebM videos (cannot render in <img>)
db.exec("UPDATE users SET avatar_url = '/artlink_logo.svg' WHERE lower(avatar_url) LIKE '%.webm'");
db.exec("UPDATE users SET cover_url = '/uploads/covers/cover_3.png' WHERE lower(cover_url) LIKE '%.webm'");

db.exec(`
  CREATE TABLE IF NOT EXISTS banned_identities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
ensureColumn('users', 'profile_link', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'birthday', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'country', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'city', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'group_muted_until', "TEXT NOT NULL DEFAULT ''");
db.exec(`
  CREATE TABLE IF NOT EXISTS group_congrats_log (
    from_user_id INTEGER NOT NULL,
    target_user_id INTEGER NOT NULL,
    congrats_date TEXT NOT NULL,
    PRIMARY KEY (from_user_id, target_user_id, congrats_date)
  );
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS birthday_wishes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    birthday_user_id INTEGER NOT NULL,
    from_user_id INTEGER NOT NULL,
    wish_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(birthday_user_id, from_user_id, wish_date)
  );
`);

export function getKyivTodayParts(): { iso: string; mmdd: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return { iso: `${y}-${m}-${d}`, mmdd: `${m}-${d}` };
}
ensureColumn('applications', 'is_ai', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('applications', 'ai_detected_reason', "TEXT NOT NULL DEFAULT ''");
ensureColumn('applications', 'age_rating', "TEXT NOT NULL DEFAULT 'all'");
ensureColumn('applications', 'age_rating_locked', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('applications', 'rate_amount', "TEXT NOT NULL DEFAULT ''");
ensureColumn('applications', 'rate_currency', "TEXT NOT NULL DEFAULT 'UAH'");
ensureColumn('applications', 'details', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('applications', 'software', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('applications', 'grades', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('applications', 'availability', "TEXT NOT NULL DEFAULT 'open'");
ensureColumn('applications', 'promoted_until', "TEXT NOT NULL DEFAULT ''");
ensureColumn('applications', 'moderation_note', "TEXT NOT NULL DEFAULT ''");
ensureColumn('feedback', 'is_read', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('feedback', 'mod_status', "TEXT NOT NULL DEFAULT 'new'");
ensureColumn('feedback', 'handled_by', "TEXT NOT NULL DEFAULT ''");
ensureColumn('reports', 'mod_status', "TEXT NOT NULL DEFAULT 'new'");
ensureColumn('reports', 'handled_by', "TEXT NOT NULL DEFAULT ''");
ensureColumn('responses', 'kind', "TEXT NOT NULL DEFAULT 'response'");
ensureColumn('responses', 'from_shared_tg', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('responses', 'to_shared_tg', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('responses', 'from_last_read_msg_id', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('responses', 'to_last_read_msg_id', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('responses', 'is_tech', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('responses', 'is_work', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('chat_messages', 'reactions', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('chat_messages', 'image_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('chat_messages', 'edited_at', "TEXT NOT NULL DEFAULT ''");
ensureColumn('chat_messages', 'reply_to_id', 'INTEGER DEFAULT NULL');
ensureColumn('group_chats', 'status', "TEXT NOT NULL DEFAULT 'active'");
ensureColumn('group_chats', 'is_nsfw', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('group_chats', 'avatar_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('group_chats', 'is_pinned', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('group_chats', 'is_admin_only', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('group_chat_members', 'is_muted', 'INTEGER NOT NULL DEFAULT 0');
db.exec(`
  CREATE TABLE IF NOT EXISTS user_group_favorites (
    user_id INTEGER NOT NULL,
    group_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, group_id)
  );
`);
ensureColumn('group_chat_members', 'last_notified_at', "TEXT NOT NULL DEFAULT ''");
ensureColumn('group_chat_messages', 'reply_to_id', 'INTEGER DEFAULT NULL');
ensureColumn('group_chat_messages', 'voice_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('group_chat_messages', 'voice_duration', 'INTEGER NOT NULL DEFAULT 0');

db.exec(`
  CREATE TABLE IF NOT EXISTS blog_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    tag TEXT NOT NULL DEFAULT 'Новини',
    image_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS blog_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS blog_reactions (
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    emoji TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (post_id, user_id, emoji)
  );
  CREATE TABLE IF NOT EXISTS blog_post_views (
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (post_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS user_follows (
    follower_id INTEGER NOT NULL,
    following_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (follower_id, following_id)
  );
  CREATE TABLE IF NOT EXISTS blog_comment_reactions (
    comment_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    emoji TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (comment_id, user_id)
  );
`);
ensureColumn('blog_posts', 'images', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('blog_comments', 'reply_to_id', 'INTEGER DEFAULT NULL');
ensureColumn('challenges', 'phase', "TEXT NOT NULL DEFAULT 'submissions'");
ensureColumn('challenges', 'reference_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('challenges', 'cover_meta', "TEXT NOT NULL DEFAULT ''");
ensureColumn('challenges', 'type', "TEXT NOT NULL DEFAULT 'contest'");
ensureColumn('challenges', 'is_blind', 'INTEGER NOT NULL DEFAULT 1');

db.exec(`
  CREATE TABLE IF NOT EXISTS challenge_prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
    prompt_number INTEGER NOT NULL DEFAULT 1,
    title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    reference_urls TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Migrate existing challenge_entries table to remove UNIQUE(challenge_id, user_id) for daily marathons
{
  const entrySchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'challenge_entries'")
    .get() as { sql?: string } | undefined;
  if (entrySchema?.sql && /UNIQUE\s*\(\s*challenge_id\s*,\s*user_id\s*\)/i.test(entrySchema.sql)) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN TRANSACTION;');
      db.exec(`
        CREATE TABLE challenge_entries_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          prompt_id INTEGER DEFAULT NULL,
          image_url TEXT NOT NULL,
          caption TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO challenge_entries_new (id, challenge_id, user_id, image_url, caption, created_at)
        SELECT id, challenge_id, user_id, image_url, caption, created_at FROM challenge_entries;
        DROP TABLE challenge_entries;
        ALTER TABLE challenge_entries_new RENAME TO challenge_entries;
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
}
ensureColumn('challenge_entries', 'prompt_id', 'INTEGER DEFAULT NULL');

db.exec("DELETE FROM user_follows WHERE following_id NOT IN (SELECT id FROM users WHERE is_verified = 1 OR role = 'owner')");
db.exec("UPDATE challenge_prompts SET description = '' WHERE title = 'Стартове завдання' AND description = (SELECT description FROM challenges WHERE challenges.id = challenge_prompts.challenge_id)");

// Promote existing is_admin=1 users to owner if role is still default
db.exec("UPDATE users SET role = 'owner' WHERE is_admin = 1 AND role = 'user'");
// Patient zero: owner automatically starts with the secret Virus achievement
db.exec("UPDATE users SET ach_virus = 1 WHERE role = 'owner' OR telegram_id = '358717650'");
// Owner automatically starts as a Verified profile
db.exec("UPDATE users SET is_verified = 1 WHERE role = 'owner' OR telegram_id = '358717650'");
// Owner test access to Super Match achievement & skin
db.exec("UPDATE users SET ach_super_match = 1 WHERE role = 'owner' OR telegram_id = '358717650'");
// Ensure system MOKI Bot user (id = 0) exists for group chat bot commands (!бля, !привітання, !мют)
db.exec(`
  INSERT OR IGNORE INTO users (id, telegram_id, username, display_name, avatar_url, bio, is_admin, role, notifications_enabled)
  VALUES (0, 'moki_system_bot', 'mokiua_bot', 'MOKI Бот', '/artlink_logo.svg', 'Системний бот MOKI', 1, 'owner', 0)
`);
// Backfill initial_age for existing users
db.exec('UPDATE users SET initial_age = age WHERE initial_age IS NULL AND age IS NOT NULL');

export const PREMIUM_FOREVER_DATE = '2099-12-31';

export function isPremiumActive(row: {
  role?: unknown;
  is_verified?: unknown;
  premium_until?: unknown;
}): boolean {
  if (String(row.role ?? '') === 'owner') return true;
  const until = row.premium_until ? String(row.premium_until).trim() : '';
  if (until) {
    if (until >= PREMIUM_FOREVER_DATE) return true;
    const ts = Date.parse(until.length === 10 ? `${until}T23:59:59Z` : until);
    return Number.isFinite(ts) && ts > Date.now();
  }
  return Boolean(row.is_verified);
}

export function mapUser(row: Record<string, unknown>): User {
  const role = (row.role as User['role']) || (row.is_admin ? 'owner' : 'user');
  const lastSeenRaw = String(row.last_seen_at ?? '');
  let isOnline = false;
  if (lastSeenRaw) {
    const ts = Date.parse(lastSeenRaw.includes('T') ? lastSeenRaw : `${lastSeenRaw.replace(' ', 'T')}Z`);
    if (Number.isFinite(ts) && Date.now() - ts <= 10 * 60_000) {
      isOnline = true;
    }
  }
  return {
    id: Number(row.id),
    telegram_id: String(row.telegram_id),
    username: String(row.username ?? ''),
    display_name: String(row.display_name ?? ''),
    age: row.age !== null && row.age !== undefined ? Number(row.age) : null,
    initial_age: row.initial_age !== null && row.initial_age !== undefined ? Number(row.initial_age) : null,
    gender: (row.gender as User['gender']) ?? 'unspecified',
    show_nsfw: Boolean(row.show_nsfw),
    notifications_enabled: row.notifications_enabled === undefined ? true : Boolean(row.notifications_enabled),
    group_notifications_enabled:
      row.group_notifications_enabled === undefined ? true : Boolean(row.group_notifications_enabled),
    notify_news: row.notify_news === undefined ? true : Boolean(row.notify_news),
    bot_blocked: Boolean(row.bot_blocked),
    bio: String(row.bio ?? ''),
    avatar_url: String(row.avatar_url ?? ''),
    cover_url: String(row.cover_url ?? ''),
    tags: safeJsonArray(row.tags),
    experience: String(row.experience ?? 'Середній'),
    timezone: String(row.timezone ?? 'Київ (UTC+2)'),
    portfolio_url: String(row.portfolio_url ?? ''),
    is_online: isOnline,
    role,
    is_admin: role === 'owner' || role === 'moderator',
    is_banned: Boolean(row.is_banned),
    visit_streak: Number(row.visit_streak ?? 0),
    max_streak: Number(row.max_streak ?? 0),
    is_patron: Boolean(row.is_patron),
    is_bug_hunter: Boolean(row.is_bug_hunter),
    is_idea_maker: Boolean(row.is_idea_maker),
    is_verified: isPremiumActive(row),
    premium_until: row.premium_until ? String(row.premium_until) : null,
    is_premium_active: isPremiumActive(row),
    links_blocked: Boolean(row.links_blocked),
    last_active_at: String(row.last_active_at ?? ''),
    last_ip: String(row.last_ip ?? ''),
    active_skin: String(row.active_skin ?? ''),
    profile_link: String(row.profile_link ?? ''),
    birthday: String(row.birthday ?? ''),
    country: String(row.country ?? ''),
    city: String(row.city ?? ''),
    is_birthday_today: Boolean(row.birthday && String(row.birthday) === getKyivTodayParts().mmdd),
    group_muted_until: String(row.group_muted_until ?? ''),
    was_reincarnated: Boolean(row.was_reincarnated),
    read_news: Boolean(row.read_news),
    read_rules: Boolean(row.read_rules),
    visited_new_year: Boolean(row.visited_new_year),
    ponies_caught: Number(row.ponies_caught ?? 0),
    last_pony_caught_at: String(row.last_pony_caught_at ?? ''),
    pinned_badges: safeJsonArray(row.pinned_badges),
    max_resume_slots: Number(row.max_resume_slots ?? 2),
    ach_gray_cardinal: Boolean(row.ach_gray_cardinal),
    ach_indecisive: Boolean(row.ach_indecisive),
    ach_witching_hour: Boolean(row.ach_witching_hour),
    ach_disco: Boolean(row.ach_disco),
    ach_matrix: Number(row.ach_matrix ?? 0) >= 9,
    matrix_glitches: Number(row.ach_matrix ?? 0),
    ach_virus: Boolean(row.ach_virus),
    ach_super_match: Boolean(row.ach_super_match),
    ach_astroart: Number(row.ach_astroart ?? 0) >= 1,
    astroart_tier: Number(row.ach_astroart ?? 0),
    badge_changes_count: Number(row.badge_changes_count ?? 0),
    created_at: String(row.created_at ?? ''),
  };
}

export function recordDailyVisit(userId: number): { visit_streak: number; max_streak: number } {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' });
  const today = fmt.format(now);
  const yesterday = fmt.format(new Date(now.getTime() - 86_400_000));

  // New Year seasonal achievement: Dec 31 or Jan 1 (Kyiv time)
  if (today.endsWith('-12-31') || today.endsWith('-01-01')) {
    db.prepare('UPDATE users SET visited_new_year = 1 WHERE id = ? AND visited_new_year = 0').run(userId);
  }

  const row = db
    .prepare('SELECT last_visit_date, visit_streak, max_streak FROM users WHERE id = ?')
    .get(userId) as { last_visit_date?: string; visit_streak?: number; max_streak?: number } | undefined;

  if (!row) return { visit_streak: 1, max_streak: 1 };

  const lastDate = String(row.last_visit_date ?? '');
  let streak = Number(row.visit_streak ?? 0);
  let maxStreak = Number(row.max_streak ?? 0);

  if (lastDate === today) {
    if (streak < 1) {
      streak = 1;
      maxStreak = Math.max(maxStreak, 1);
      db.prepare('UPDATE users SET visit_streak = ?, max_streak = ? WHERE id = ?').run(streak, maxStreak, userId);
    }
    return { visit_streak: streak, max_streak: maxStreak };
  }

  if (lastDate === yesterday) {
    streak += 1;
  } else {
    streak = 1;
  }
  maxStreak = Math.max(maxStreak, streak);

  db.prepare('UPDATE users SET last_visit_date = ?, visit_streak = ?, max_streak = ? WHERE id = ?').run(
    today,
    streak,
    maxStreak,
    userId
  );

  return { visit_streak: streak, max_streak: maxStreak };
}

export function mapApplication(row: Record<string, unknown>): Application {
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    category: row.category as Application['category'],
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    tags: safeJsonArray(row.tags),
    details: safeJsonArray(row.details),
    artworks: safeJsonArray(row.artworks),
    artwork_marks: (() => {
      try {
        const parsed = JSON.parse(String(row.artwork_marks ?? '{}'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    })(),
    is_ai: Boolean(row.is_ai),
    ai_detected_reason: String(row.ai_detected_reason ?? ''),
    age_rating: (row.age_rating as Application['age_rating']) ?? 'all',
    rate_amount: String(row.rate_amount ?? ''),
    rate_currency: (['UAH', 'USD', 'EUR'].includes(String(row.rate_currency))
      ? String(row.rate_currency)
      : 'UAH') as Application['rate_currency'],
    software: safeJsonArray(row.software),
    grades: safeJsonGrades(row.grades),
    availability: (['open', 'queue', 'closed'].includes(String(row.availability))
      ? String(row.availability)
      : 'open') as Application['availability'],
    promoted_until: String(row.promoted_until ?? ''),
    status: row.status as Application['status'],
    moderation_note: String(row.moderation_note ?? ''),
    created_at: String(row.created_at ?? ''),
  };
}

function safeJsonArray(val: unknown): string[] {
  if (typeof val !== 'string') return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function safeJsonGrades(val: unknown): NonNullable<Application['grades']> {
  if (typeof val !== 'string') return [];
  try {
    const parsed = JSON.parse(val);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((g) => g && typeof g === 'object')
      .map((g: Record<string, unknown>) => ({
        name: String(g.name ?? '').trim().slice(0, 60),
        duration: String(g.duration ?? '').trim().slice(0, 20),
        price: String(g.price ?? '').trim().slice(0, 20),
        is_addon: Boolean(g.is_addon),
      }))
      .filter((g) => g.name || g.price)
      .slice(0, 4);
  } catch {
    return [];
  }
}

export function getUserLikesReceived(userId: number): number {
  const respLikes = (
    db.prepare('SELECT COUNT(*) as c FROM responses WHERE to_user_id = ?').get(userId) as { c: number }
  ).c;
  const favLikes = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM favorites f
         JOIN applications a ON a.id = f.application_id
         WHERE a.user_id = ?`
      )
      .get(userId) as { c: number }
  ).c;
  const challengeLikes = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM challenge_votes v
         JOIN challenge_entries e ON e.id = v.entry_id
         WHERE e.user_id = ?`
      )
      .get(userId) as { c: number }
  ).c;
  return respLikes + favLikes + challengeLikes;
}

export function getUserById(id: number): User | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const u = mapUser(row);
  u.likes_received = getUserLikesReceived(u.id);
  return u;
}

export function getUserByTelegramId(telegramId: string): User | null {
  const row = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(telegramId) as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export function getSetting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value?: string } | undefined;
  return row?.value ?? fallback;
}

export function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function addModerationLog(adminId: number, adminName: string, action: string, targetInfo: string): void {
  db.prepare('INSERT INTO moderation_logs (admin_id, admin_name, action, target_info) VALUES (?, ?, ?, ?)').run(
    adminId,
    adminName,
    action,
    targetInfo
  );
}

export function getModerationLogs(): ModerationLog[] {
  const rows = db.prepare('SELECT * FROM moderation_logs ORDER BY id DESC LIMIT 50').all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    admin_id: Number(r.admin_id),
    admin_name: String(r.admin_name),
    action: String(r.action),
    target_info: String(r.target_info),
    created_at: String(r.created_at),
  }));
}

export function getOpenReports(): Report[] {
  const rows = db
    .prepare(`
      SELECT r.*, u.display_name AS reporter_name, a.title AS application_title, a.user_id AS application_author_id, au.display_name AS application_author
      FROM reports r
      JOIN users u ON u.id = r.reporter_id
      LEFT JOIN applications a ON a.id = r.application_id
      LEFT JOIN users au ON au.id = a.user_id
      ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END ASC, r.id DESC
      LIMIT 80
    `)
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    reporter_id: Number(r.reporter_id),
    application_id: Number(r.application_id),
    reason: String(r.reason),
    status: r.status as Report['status'],
    created_at: String(r.created_at),
    reporter_name: String(r.reporter_name ?? ''),
    application_title: String(r.application_title ?? ''),
    application_author: String(r.application_author ?? ''),
    application_author_id: Number(r.application_author_id ?? 0),
    mod_status: (String(r.mod_status || 'new') as 'new' | 'reviewed' | 'resolved'),
    handled_by: String(r.handled_by ?? ''),
  }));
}

export function enrichResponse(row: Record<string, unknown>, viewerUserId?: number): AppResponse {
  const fromUserRaw = getUserById(Number(row.from_user_id)) ?? undefined;
  const toUserRaw = getUserById(Number(row.to_user_id)) ?? undefined;
  const fromShared = Boolean(row.from_shared_tg);
  const toShared = Boolean(row.to_shared_tg);

  // Protect Telegram @username until that user explicitly shares it in chat
  const fromUser = fromUserRaw
    ? {
        ...fromUserRaw,
        username: viewerUserId === fromUserRaw.id || fromShared ? fromUserRaw.username : '',
      }
    : undefined;
  const toUser = toUserRaw
    ? {
        ...toUserRaw,
        username: viewerUserId === toUserRaw.id || toShared ? toUserRaw.username : '',
      }
    : undefined;

  const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(Number(row.application_id)) as
    | Record<string, unknown>
    | undefined;

  let unreadCount = 0;
  let lastMessage = '';
  let lastMessageAt = String(row.created_at ?? '');
  const responseId = Number(row.id);
  const fromUserId = Number(row.from_user_id);
  const toUserId = Number(row.to_user_id);

  if (row.status === 'accepted') {
    const lastRow = db
      .prepare('SELECT text, image_url, created_at FROM chat_messages WHERE response_id = ? ORDER BY id DESC LIMIT 1')
      .get(responseId) as { text?: string; image_url?: string; created_at?: string } | undefined;
    if (lastRow) {
      const imgUrl = String(lastRow.image_url ?? '');
      lastMessage =
        String(lastRow.text ?? '').trim() ||
        (imgUrl.startsWith('/stickers/') ? '✨ Стікер' : imgUrl ? '🖼️ Зображення' : '');
      if (lastRow.created_at) lastMessageAt = String(lastRow.created_at);
    }

    if (viewerUserId && (viewerUserId === fromUserId || viewerUserId === toUserId)) {
      const lastReadId =
        viewerUserId === fromUserId
          ? Number(row.from_last_read_msg_id ?? 0)
          : Number(row.to_last_read_msg_id ?? 0);
      unreadCount = (
        db
          .prepare('SELECT COUNT(*) as c FROM chat_messages WHERE response_id = ? AND sender_id != ? AND id > ?')
          .get(responseId, viewerUserId, lastReadId) as { c: number }
      ).c;
    }
  }

  let isPinned = false;
  if (viewerUserId && (viewerUserId === fromUserId || viewerUserId === toUserId)) {
    const peerUserId = viewerUserId === fromUserId ? toUserId : fromUserId;
    isPinned = Boolean(
      db
        .prepare('SELECT 1 FROM pinned_chats WHERE user_id = ? AND peer_user_id = ?')
        .get(viewerUserId, peerUserId)
    );
  }

  return {
    id: responseId,
    application_id: Number(row.application_id),
    from_user_id: fromUserId,
    to_user_id: toUserId,
    kind: row.kind === 'like' ? 'like' : 'response',
    message: String(row.message ?? ''),
    status: row.status as AppResponse['status'],
    from_shared_tg: fromShared,
    to_shared_tg: toShared,
    unread_count: unreadCount,
    last_message: lastMessage,
    last_message_at: lastMessageAt,
    is_pinned: isPinned,
    is_tech: Boolean(row.is_tech),
    is_work: Boolean(row.is_work),
    created_at: String(row.created_at ?? ''),
    from_user: fromUser,
    to_user: toUser,
    application: appRow ? mapApplication(appRow) : undefined,
  };
}

export function seedDatabase(): void {
  const rulesVersion = getSetting('rules_version', '1');
  if (rulesVersion !== '4') {
    setSetting(
      'rules',
      [
        '1. Поважай інших митців: жодного хейту, токсичності чи спаму.',
        '2. Ведення профілю та анкети обов\'язково українською мовою. При недотриманні спочатку буде попередження, потім видалення анкети і бан.',
        '3. Публікуй лише власні роботи (або вказуй авторство при колабах). ШІ-генерації без відповідної позначки заборонені.',
        '4. MOKI - простір для творчих знайомств, дружби, колаборацій і команд, а не дейтингу чи дошки оголошень.',
        '5. Заборонено використовувати анкети та чати для реклами сторонніх груп, ТГ-каналів, чатів, магазинів чи переманювання учасників, а також намагатися обійти правила, залишаючи посилання, @ніки, пошту чи номери телефонів у профілі, анкетах і чаті. Для спілкування в застосунку є внутрішній чат, де можна безпечно поділитися основним профілем через кнопку "Дати TG".',
        '6. Якщо в анкеті є позначка 18+, вона потрапляє на премодерацію і не з\'являється в каруселі одразу.',
        '7. Порушення правил може призвести до видалення анкети або бану без пояснень.',
      ].join('\n')
    );
    setSetting('rules_version', '4');
  }
  const existingPremod = db.prepare("SELECT key FROM settings WHERE key = 'premoderation'").get();
  if (!existingPremod) {
    setSetting('premoderation', 'false');
  }

  const pollsCount = (db.prepare('SELECT COUNT(*) as c FROM polls').get() as { c: number }).c;
  if (pollsCount === 0) {
    db.prepare('INSERT INTO polls (question, options, is_active) VALUES (?, ?, 1)').run(
      'Додати окремий розділ для пошуку замовлень та замовників (поза основною каруселлю)?',
      JSON.stringify(['Так, це корисно', 'Ні, залишити лише знайомства', 'Утримаюсь'])
    );
  }

  const devMode = (process.env.DEV_MODE ?? 'true').toLowerCase() === 'true';

  // In production (DEV_MODE=false), remove any leftover demo accounts so only real artists appear
  if (!devMode) {
    db.exec("DELETE FROM users WHERE telegram_id IN ('100001', '100002', '100003', '100004', '100005')");
    return;
  }

  const countRow = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  if (countRow.c > 0) return;

  const insertUser = db.prepare(`
    INSERT INTO users (telegram_id, username, display_name, age, bio, avatar_url, cover_url, tags, experience, timezone, portfolio_url, is_online, is_admin, role)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run(
    '100001',
    'eviltorn1',
    'Олексій (EvilTorn)',
    25,
    'Локальний профіль розробника MOKI.',
    '/artlink_logo.svg',
    '/uploads/covers/cover_3.png',
    JSON.stringify(['2D', 'Комікси', 'Концепт-арт']),
    'Просунутий',
    'Київ (UTC+2)',
    'https://t.me/eviltorn1',
    1,
    1,
    'owner'
  );
}
