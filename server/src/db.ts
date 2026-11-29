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
ensureColumn('users', 'role', "TEXT NOT NULL DEFAULT 'user'");
ensureColumn('applications', 'is_ai', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('applications', 'ai_detected_reason', "TEXT NOT NULL DEFAULT ''");
ensureColumn('applications', 'age_rating', "TEXT NOT NULL DEFAULT 'all'");
ensureColumn('feedback', 'is_read', 'INTEGER NOT NULL DEFAULT 0');

// Promote existing is_admin=1 users to owner if role is still default
db.exec("UPDATE users SET role = 'owner' WHERE is_admin = 1 AND role = 'user'");

export function mapUser(row: Record<string, unknown>): User {
  const role = (row.role as User['role']) || (row.is_admin ? 'owner' : 'user');
  return {
    id: Number(row.id),
    telegram_id: String(row.telegram_id),
    username: String(row.username ?? ''),
    display_name: String(row.display_name ?? ''),
    age: row.age !== null && row.age !== undefined ? Number(row.age) : null,
    gender: (row.gender as User['gender']) ?? 'unspecified',
    show_nsfw: Boolean(row.show_nsfw),
    bio: String(row.bio ?? ''),
    avatar_url: String(row.avatar_url ?? ''),
    cover_url: String(row.cover_url ?? ''),
    tags: safeJsonArray(row.tags),
    experience: String(row.experience ?? 'Середній'),
    timezone: String(row.timezone ?? 'Київ (UTC+2)'),
    portfolio_url: String(row.portfolio_url ?? ''),
    is_online: Boolean(row.is_online),
    role,
    is_admin: role === 'owner' || role === 'moderator',
    is_banned: Boolean(row.is_banned),
    created_at: String(row.created_at ?? ''),
  };
}

export function mapApplication(row: Record<string, unknown>): Application {
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    category: row.category as Application['category'],
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    tags: safeJsonArray(row.tags),
    artworks: safeJsonArray(row.artworks),
    is_ai: Boolean(row.is_ai),
    ai_detected_reason: String(row.ai_detected_reason ?? ''),
    age_rating: (row.age_rating as Application['age_rating']) ?? 'all',
    status: row.status as Application['status'],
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

export function getUserById(id: number): User | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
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
      SELECT r.*, u.display_name AS reporter_name, a.title AS application_title, au.display_name AS application_author
      FROM reports r
      JOIN users u ON u.id = r.reporter_id
      JOIN applications a ON a.id = r.application_id
      JOIN users au ON au.id = a.user_id
      WHERE r.status = 'open'
      ORDER BY r.id DESC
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
  }));
}

export function enrichResponse(row: Record<string, unknown>): AppResponse {
  const fromUser = getUserById(Number(row.from_user_id)) ?? undefined;
  const toUser = getUserById(Number(row.to_user_id)) ?? undefined;
  const appRow = db.prepare('SELECT * FROM applications WHERE id = ?').get(Number(row.application_id)) as
    | Record<string, unknown>
    | undefined;
  return {
    id: Number(row.id),
    application_id: Number(row.application_id),
    from_user_id: Number(row.from_user_id),
    to_user_id: Number(row.to_user_id),
    message: String(row.message ?? ''),
    status: row.status as AppResponse['status'],
    created_at: String(row.created_at ?? ''),
    from_user: fromUser,
    to_user: toUser,
    application: appRow ? mapApplication(appRow) : undefined,
  };
}

export function seedDatabase(): void {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  if (countRow.c > 0) return;

  setSetting(
    'rules',
    [
      '1. Поважай інших митців: жодного хейту, токсичності чи спаму.',
      '2. Публікуй лише власні роботи (або вказуй авторство при колабах). AI-генерації без позначки заборонені.',
      '3. MOKI - простір для творчих знайомств, дружби, колаборацій і команд, а не дейтингу.',
      '4. NSFW-контент заборонений у відкритих картках анкет.',
      '5. За порушення правил анкета видаляється, а акаунт може бути заблокований.',
    ].join('\n')
  );
  setSetting('premoderation', 'false');

  const insertUser = db.prepare(`
    INSERT INTO users (telegram_id, username, display_name, age, bio, avatar_url, cover_url, tags, experience, timezone, portfolio_url, is_online, is_admin)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // 1. Default dev user (Admin) - Олексій (EvilTorn)
  insertUser.run(
    '100001',
    'EvilTorn',
    'Олексій (EvilTorn)',
    25,
    'Малюю 2D-концепти, комікси та збираю команду для короткої анімації. Завжди відкритий до крутих ідей!',
    '/uploads/seed/artist_male.jpg',
    '/uploads/covers/cover_3.png',
    JSON.stringify(['2D', 'Комікси', 'Концепт-арт', 'Анімація']),
    'Просунутий',
    'Київ (UTC+2)',
    'https://t.me/EvilTorn',
    1,
    1
  );

  // 2. Міра, 24
  insertUser.run(
    '100002',
    'mira_draws',
    'Міра',
    24,
    'Ілюстраторка, люблю фентезі, персонажів і затишні колаби. Відкрита до арт-трейдів та спільних проєктів! ✨',
    '/uploads/seed/artist_mira.jpg',
    '/uploads/covers/cover_1.png',
    JSON.stringify(['2D', 'Digital Art', 'Скетчі', 'Дизайн персонажів', 'Фентезі', 'Комікси']),
    'Просунутий',
    'Київ (UTC+2)',
    'https://t.me/mira_draws',
    1,
    0
  );

  // 3. Каел, 27
  insertUser.run(
    '100003',
    'kael_concept',
    'Каел',
    27,
    'Концепт-художник і 3D-ентузіаст. Обожнюю темне фентезі, кіберпанк і спільні джеми.',
    '/uploads/seed/artist_male.jpg',
    '/uploads/covers/cover_2.png',
    JSON.stringify(['Концепт-арт', '3D', 'Digital Art', 'Дизайн персонажів']),
    'Профі',
    'Львів (UTC+2)',
    'https://t.me/kael_concept',
    1,
    0
  );

  // 4. Сол, 19
  insertUser.run(
    '100004',
    'sol_sketches',
    'Сол',
    19,
    'Малюю затишних персонажів, котів і локації для інді-ігор. Шукаю друзів по малюванню та інді-команду!',
    '/uploads/seed/studio_cat.jpg',
    '/uploads/covers/cover_6.png',
    JSON.stringify(['2D', 'Скетчі', 'Ілюстрація', 'Анімація']),
    'Середній',
    'Київ (UTC+2)',
    'https://t.me/sol_sketches',
    1,
    0
  );

  // 5. Ліра, 21
  insertUser.run(
    '100005',
    'lira_comics',
    'Ліра',
    21,
    'Вебтун-художниця й сценаристка. Малюю емоційні історії, люблю арт-трейди та розбори скетчів у голосових.',
    '/uploads/seed/artist_mira.jpg',
    '/uploads/covers/cover_5.png',
    JSON.stringify(['Комікси', '2D', 'Ілюстрація', 'Традиційний арт']),
    'Середній',
    'Одеса (UTC+2)',
    'https://t.me/lira_comics',
    0,
    0
  );

  const insertApp = db.prepare(`
    INSERT INTO applications (user_id, category, title, description, tags, artworks, status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  // Own active app for Олексій (user 1)
  insertApp.run(
    1,
    'team',
    'Шукаю команду для короткої анімації',
    'Збираю невелику дружну команду (лайнер, фоновик, аніматор) для 2-хвилинного фанового ролика у фентезі-сеттингу.',
    JSON.stringify(['Анімація', '2D', 'Концепт-арт']),
    JSON.stringify(['/uploads/seed/onboarding_hero.jpg', '/uploads/seed/artist_male.jpg']),
    'active'
  );

  // Міра (user 2) — main card from mockup!
  insertApp.run(
    2,
    'collab',
    'Шукаю художника для спільного короткого коміксу',
    'Ілюстраторка, люблю фентезі, персонажів і затишні колаби. Відкрита до арт-трейдів та спільних проєктів! Хочу зробити короткий 6-сторінковий комікс у теплій палітрі.',
    JSON.stringify(['2D', 'Комікси', 'Дизайн персонажів']),
    JSON.stringify([
      '/uploads/seed/artist_mira.jpg',
      '/uploads/seed/onboarding_hero.jpg',
      '/uploads/seed/studio_cat.jpg',
    ]),
    'active'
  );

  // Каел (user 3)
  insertApp.run(
    3,
    'team',
    'Збираємо міні-команду на український GameJam',
    'Потрібен 2D-художник по персонажам або UI-дизайнер. Програміст і 3D-моделлер вже є, плануємо атмосферну гру у стилі нуар-фентезі.',
    JSON.stringify(['Концепт-арт', '3D', 'Digital Art']),
    JSON.stringify(['/uploads/seed/artist_male.jpg', '/uploads/seed/onboarding_hero.jpg']),
    'active'
  );

  // Сол (user 4)
  insertApp.run(
    4,
    'art_friend',
    'Шукаю арт-друга для спільних скетч-вечорів',
    'Люблю малювати котів, затишні кімнати й своїх ОС. Хочеться знайти людину, з якою можна ділитися WIP-ами, мотивувати одне одного і робити трейди.',
    JSON.stringify(['Скетчі', 'Ілюстрація', '2D']),
    JSON.stringify(['/uploads/seed/studio_cat.jpg', '/uploads/seed/onboarding_hero.jpg']),
    'active'
  );

  // Ліра (user 5)
  insertApp.run(
    5,
    'join_project',
    'Приєднаюся до комікс- або інді-проєкту як лайнер',
    'Маю досвід у вебтунах, швидко роблю розкадровку та чистий лайн. Готова долучитися до цікавої некомерційної або комерційної історії.',
    JSON.stringify(['Комікси', 'Ілюстрація', 'Традиційний арт']),
    JSON.stringify(['/uploads/seed/onboarding_hero.jpg', '/uploads/seed/artist_mira.jpg']),
    'active'
  );

  // Pending application for Admin Panel demo
  insertApp.run(
    4,
    'collab',
    'Арт-трейд по ваших ОС (тепла палітра)',
    'Хочу попрактикувати портрети! Намалюю вашого персонажа по плечі у своєму стилі в обмін на арт мого котика.',
    JSON.stringify(['Digital Art', 'Скетчі', 'Дизайн персонажів']),
    JSON.stringify(['/uploads/seed/studio_cat.jpg']),
    'pending'
  );

  // Incoming responses for Олексій (user 1) — matching the mockup!
  const insertResp = db.prepare(`
    INSERT INTO responses (application_id, from_user_id, to_user_id, message, status)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertResp.run(1, 3, 1, 'Привіт! Дуже подобається твоя ідея з анімацією, можу допомогти з фонами.', 'pending');
  insertResp.run(1, 5, 1, 'Можемо обговорити колабу? Маю досвід з розкадровками!', 'pending');
  insertResp.run(1, 4, 1, 'Я теж шукаю команду для інді-анімації, глянь мій профіль ✨', 'pending');

  // One sample open report for Admin Panel demo
  db.prepare('INSERT INTO reports (reporter_id, application_id, reason) VALUES (?, ?, ?)').run(
    2,
    5,
    'Перевірте, будь ласка, теги заявки (демо-скарга для адмін-панелі)'
  );

  addModerationLog(1, 'Олексій (EvilTorn)', 'Схвалено анкету', 'Міра - "Шукаю художника для спільного короткого коміксу"');
}
