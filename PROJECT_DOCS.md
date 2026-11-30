# MOKI (@mokiua_bot) - Технічна та продуктова документація

> Дата актуалізації: 2026-11-30  
> Версія: v0.4.2 (перед запуском великих нових розділів)  
> Репозиторій: https://github.com/eviltorn/moki (гілка `main`)  
> Продакшн URL: https://mokiua.up.railway.app

---

## 1. Огляд проєкту та стек

**MOKI** - український Telegram Mini App + Telegram-бот для митців, ілюстраторів, 3D-художників, аніматорів та креативних команд. Основний функціонал: стрічка свайпів анкет, пошук, портфоліо, арт-челенджі, внутрішній месенджер, система ачівок і баджів, опитування спільноти та адмін-панель.

### Технологічний стек
- **Frontend (`client/`):** React 19, TypeScript, Vite 6, Tailwind CSS v4, Framer Motion, Lucide Icons.
- **Backend (`server/`):** Node.js 24, TypeScript, Hono (REST API), grammY (Telegram Bot), вбудований `node:sqlite` (DatabaseSync).
- **Хостинг та інфраструктура:** Railway (EU West / Amsterdam) з автоматичним деплоєм із гілки `main` (~30-45 сек).
- **Постійне сховище (Persistent Volume):** змонтовано в `/data` (`DATA_DIR=/data`), там зберігаються:
  - `/data/artlink.db` (база даних SQLite)
  - `/data/uploads/` (завантажені користувачами артові зображення, аватарки, обкладинки, фото в чаті та челенджах).

### Основні змінні середовища на Railway
- `BOT_TOKEN` - токен Telegram-бота `@mokiua_bot`
- `WEBAPP_URL` - `https://mokiua.up.railway.app`
- `DATA_DIR` - `/data`
- `DEV_MODE` - `false` (на проді), `true` (локально для dev-авторизації без Telegram)
- `ADMIN_TELEGRAM_IDS` - список Telegram ID власників (напр. `358717650`)
- `PORT` - задається автоматично Railway (локально `3001`).

---

## 2. Структура файлів проєкту

### Backend (`server/src/`)
- `index.ts` - точка входу сервера Hono, роздача статичних файлів (`client/dist`, `/uploads`), запуск бота.
- `db.ts` - ініціалізація SQLite, інкрементальні міграції (`ensureColumn`), мапінг сутностей (`mapUser`, `mapApplication`, `enrichResponse`), підрахунок стріків (`recordDailyVisit`) і загальних лайків (`getUserLikesReceived`).
- `routes.ts` - усі REST API маршрути (`/api/*`), авторизація через Telegram `initData`, модерація, чати, челенджі, опитування, адмін-статистика.
- `achievements.ts` - обчислення всіх 28 ачівок користувача (`computeUserAchievements`) та вибірка баджів для профілю (`getUserDisplayBadges`).
- `auth.ts` - криптографічна перевірка Telegram WebApp `initData` (HMAC-SHA256).
- `bot.ts` - grammY бот: команда `/start` з кнопкою WebApp та функція `notifyUser` для TG-сповіщень.
- `moderation.ts` - фільтр контактів/посилань (`containsLinksOrMentions`), автовизначення вікового рейтингу `16+`/`18+` за тегами, базова перевірка зображень та валідація кастомних тегів.
- `storage.ts` - збереження та читання завантажених файлів у `DATA_DIR/uploads`.
- `rateLimit.ts` - rate limiter для API, завантажень, скарг і відгуків.
- `types.ts` - спільні серверні типи даних.

### Frontend (`client/src/`)
- `App.tsx` - головний контейнер застосунку, навігація, глобальний стан (`me`, `feed`, `responses`, `contacts`), полінг сповіщень, модальні вікна.
- `api.ts` - типізований HTTP-клієнт для всіх запитів до `/api/*`.
- `telegram.ts` - інтеграція з Telegram WebApp SDK (`initTelegramApp`, `haptic`, `hapticSuccess`, `shareAppInvite`).
- `constants.ts` - категорії анкет, списки тегів, рівні досвіду, часові пояси, патчноути "Що нового" (`v0.x`).
- `imageCompress.ts` - клієнтське стиснення зображень перед завантаженням.
- `types.ts` - клієнтські типи даних.

### Компоненти (`client/src/components/`)
- `OnboardingScreen.tsx` - стартовий онбординг при першому запуску.
- `FeedScreen.tsx` - стрічка свайпів (карусель анкет) + перемикач `Стрічка | Челенджі`, кнопка повернення (`Undo`), відсоток сумісності (пазл), картка опитування спільноти, показ баджів біля ніку.
- `ChallengesPanel.tsx` - арт-челенджі, подання робіт, голосування, таблиця лідерів Топ-3.
- `SearchScreen.tsx` - пошук по анкетах з фільтром категорій і тегів.
- `CreateAppScreen.tsx` - створення та редагування анкет (до 9 робіт, категорійні деталі, віковий рейтинг, AI-позначка).
- `QuickAppWizardModal.tsx` - швидкий майстер створення базової анкети (після 5 переглядів у стрічці).
- `ProfileDetailModal.tsx` - детальний перегляд профілю іншого митця (перемикач усіх його анкет, кнопка "Повідомлення" якщо вже є чат, загальні лайки, баджі з плаваючими підказками, панель швидкої модерації для адмінів).
- `MyProfileScreen.tsx` - власний профіль (обкладинка-банер, аватар, лічильник лайків, 5 баджів, статистика, вкладки "Мої заявки", "Контакти" з фільтрами Обране/Друзі/Лайки/Скіпи/Заблоковані, "Про себе").
- `ResponsesScreen.tsx` - 3 вкладки: `Чати` (із закріпленням обраних чатів зірочкою, дедуплікацією та лічильником непрочитаних), `Вхідні`, `Вихідні`.
- `ChatModal.tsx` - внутрішній чат MOKI: багаторядкове поле вводу, фото та вставка з буферу (`Ctrl+V`), власні SVG-стікери, реакції, редагування своїх повідомлень `(ред.)`, захист від дублів, кнопка "Дати TG" (розблоковується після 10 повідомлень).
- `RespondModal.tsx` - форма надсилання першого відгуку на анкету.
- `AchievementsModal.tsx` - вікно ачівок і закріплення до 5 баджів у профіль.
- `GhostPonyOverlay.tsx` - великодка "Примарні поні" (випадкові появи поверх інтерфейсу з таймером, не показується в адмінці).
- `AdminPanelScreen.tsx` - адмін-панель: модерація анкет, скарги, відгуки користувачів, список користувачів (ролі, бани, видача спец-ачівок Меценат/Багхантер/Ідейник), статистика, опитування спільноти, аудит чатів (тільки для власника).
- `SettingsModal.tsx` - налаштування: тема (світла/темна), NSFW-фільтр, сповіщення, вибір/завантаження шапки, розділ "Що нового".
- `FiltersModal.tsx` - фільтри стрічки (категорії, теги, вік, стать, досвід, часовий пояс, онлайн, приховати AI).
- `FeedbackModal.tsx` - форма зворотного зв'язку з оцінками та скріншотами.
- `InviteFriendsModal.tsx` - запрошення друзів у MOKI.
- `TagSelector.tsx` - вибір і додавання тегів.
- `ZoomableLightbox.tsx` - повноекранний перегляд зображень із зумом і панорамуванням.

### Публічні ассети (`client/public/`)
- `achieves/` - монохромні SVG-іконки для всіх ачівок (маскуються через CSS `mask-image`).
- `badges/` - кольорові SVG/PNG іконки баджів для профілю і каруселі.
- `stickers/` - 8 кастомних SVG-стікерів для чату.
- `uploads/covers/` - стандартні обкладинки профілів.

---

## 3. Схема бази даних SQLite (`artlink.db`)

Усі міграції нових колонок виконуються автоматично при старті сервера через `ensureColumn()` у `server/src/db.ts`.

### Основні таблиці
1. **`users`** - профілі користувачів:
   - ідентифікація: `id`, `telegram_id`, `username`, `display_name`, `role` (`user`/`moderator`/`owner`), `is_admin`, `is_banned`
   - профіль: `age`, `gender`, `bio`, `avatar_url`, `cover_url`, `tags` (JSON), `experience`, `timezone`, `portfolio_url`, `show_nsfw`, `notifications_enabled`
   - активність і ачівки: `last_seen_at`, `last_visit_date`, `visit_streak`, `max_streak`, `is_patron`, `is_bug_hunter`, `is_idea_maker`, `was_reincarnated`, `read_news`, `read_rules`, `visited_new_year`, `ponies_caught`, `last_pony_caught_at`, `pinned_badges` (JSON, до 5 ID).
2. **`applications`** - анкети митців:
   - `id`, `user_id`, `category` (`art_friend`/`collab`/`team`/`join_project`/`showcase`), `title`, `description`, `tags` (JSON), `details` (JSON), `artworks` (JSON, до 9 URL), `is_ai`, `ai_detected_reason`, `age_rating` (`all`/`16+`/`18+`), `age_rating_locked`, `rate_amount`, `rate_currency`, `status` (`active`/`pending`/`rejected`/`revision`/`archived`), `moderation_note`.
   - **Важливо:** при видаленні анкети використовується м'яке видалення (`status = 'archived'`), щоб не спрацьовував `ON DELETE CASCADE` на `responses` і не ламалися активні чати!
3. **`responses`** - відгуки, лайки та метчі (чати):
   - `id`, `application_id`, `from_user_id`, `to_user_id`, `kind` (`like`/`response`), `message`, `status` (`pending`/`accepted`/`rejected`), `from_shared_tg`, `to_shared_tg`, `from_last_read_msg_id`, `to_last_read_msg_id`.
4. **`chat_messages`** - повідомлення внутрішніх чатів:
   - `id`, `response_id`, `sender_id`, `text`, `image_url`, `edited_at`, `reactions` (JSON), `created_at`.
5. **`pinned_chats`** - обрані (закріплені нагорі) чати користувача (`user_id`, `peer_user_id`).
6. **`favorites`** - обрані анкети/автори (`user_id`, `application_id`).
7. **`skips`** - пропущені анкети у стрічці (`user_id`, `application_id`).
8. **`user_friends`** / **`user_blocks`** - друзі та чорний список.
9. **`challenges`**, **`challenge_entries`**, **`challenge_votes`** - арт-челенджі, роботи та голоси.
10. **`polls`**, **`poll_votes`** - опитування спільноти в каруселі.
11. **`reports`**, **`moderation_logs`**, **`feedback`**, **`settings`** - скарги, логи дій модераторів, відгуки про аппку та глобальні налаштування.

---

## 4. Система ачівок та баджів (28 ачівок)

- **Старт:** `first_stroke` (Перший штрих), `debut` (Дебют), `portfolio` (Портфель), `multitask` (Архіваріус).
- **Стріки (залежать від статі):** `streak_junior` (2 дні), `streak_middle` (7 днів), `streak_senior` (14 днів), `streak_artdir` (30 днів).
- **Соціальні:** `appreciator` (10 лайків/відгуків), `mutual_vibe` (3 метчі), `soul_of_company` (25 повідомлень у чатах), `friends_circle` (3 друзів).
- **Челенджі:** `bold_brush` (участь), `jury` (10 голосів), `winner` (Топ-3 завершеного челенджу).
- **Особливі:** `pioneer` (перші 300), `community_voice` (відгук про MOKI), `patron` (Меценат - адмін), `bug_hunter` (Багхантер - адмін), `idea_maker` (Ідейник - адмін), `guardian` (Вартовий - модератор або 3 скарги), `reincarnation` (Реінкарнація), `new_year` (Новорічна - вхід 31.12 або 01.01 за Києвом), `ghost_ponies` (Примарні поні - 9 шт., серверний кулдаун 3 години).
- **Ознайомчі (`pinnable: false`, без баджа):** `read_news`, `change_cover`, `read_rules`, `first_report`.

---

## 5. Ключові API-ендпоінти (`/api/*`)

- **Профіль:** `GET /me`, `PUT /me`, `POST /me/track-event`, `POST /me/catch-pony`, `GET /me/achievements`, `PUT /me/pinned-badges`, `GET /users/:id/profile`.
- **Стрічка і пошук:** `GET /feed`, `POST /feed/reset-skips`, `GET /search`, `POST /applications/:id/skip`, `DELETE /applications/:id/skip`.
- **Анкети:** `GET /applications/mine`, `POST /applications`, `PUT /applications/:id`, `DELETE /applications/:id` (soft-delete в `archived`).
- **Обране і контакти:** `GET /favorites`, `POST /favorites/:appId/toggle`, `GET /contacts`, `POST /contacts/:userId/friend`, `POST /contacts/:userId/block`.
- **Відгуки і чати:** `GET /responses`, `POST /responses`, `PATCH /responses/:id`, `GET /chats/:responseId/messages`, `POST /chats/:responseId/messages` (з 3-сек захистом від дублів), `PATCH /chats/:responseId/messages/:msgId`, `POST /chats/:responseId/messages/:msgId/react`, `POST /chats/:responseId/share-telegram`, `POST /chats/:peerUserId/pin`.
- **Челенджі та опитування:** `GET /challenges`, `POST /challenges/:id/entries`, `POST /challenges/entries/:entryId/vote`, `GET /polls/active`, `POST /polls/:id/vote`.
- **Інше:** `POST /upload`, `POST /reports`, `POST /feedback`.
- **Адмін (`/admin/*`):** модерація анкет (`approve`, `reject`, `revision`, `ai`, `age-rating`, видалення окремої роботи), управління користувачами (`ban`, `role`, спец-ачівки), `stats`, `chat-audit` (тільки owner), `challenges`, `polls`, `feedback`, `reports`, `logs`, `settings`.

---

## 6. Локальний запуск, збірка та деплой

### Локальна розробка (Windows PowerShell)
```powershell
# Збірка клієнта та сервера
npm.cmd run build --prefix "F:\Games\ArtMetchUA\client"
npm.cmd run build --prefix "F:\Games\ArtMetchUA\server"

# Запуск у dev-режимі (в окремих терміналах)
npm.cmd run dev --prefix "F:\Games\ArtMetchUA\server"
npm.cmd run dev --prefix "F:\Games\ArtMetchUA\client"
```

### Деплой на продакшн
Кожен `git push origin main` автоматично запускає білд і деплой на Railway.
- Ніколи не комітити `server/.env`, `artlink.db*`, `UI/`, `Res/`.

---

## 7. Бекапи та відновлення

### 1. Git-теги (точки відновлення коду)
Перед великими оновленнями створюємо тег, наприклад `v0.4.2-backup-2026-11-30`.
Щоб відкотитися до цієї версії:
```powershell
git checkout v0.4.2-backup-2026-11-30
```

### 2. Локальний ZIP-архів
Архів усього коду, публічних ресурсів та `UI/`-вихідників (без `node_modules` і `dist`) зберігається у:
`F:\Games\ArtMetchUA_Backups\MOKI_backup_YYYY-MM-DD.zip`

### 3. Бекап продакшн-бази даних (`artlink.db`) на Railway
База даних користувачів живе на Railway Volume у `/data/artlink.db`.
Для безпеки перед великими міграціями БД рекомендується:
- Або зайти через Railway CLI (`railway run ...`) / панель Volume і зберегти копію `/data/artlink.db`,
- Або використовувати кнопку завантаження бекапу БД в адмін-панелі (можна додати за потреби для ролі `owner`).
