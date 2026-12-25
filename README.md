# Мокі (Moki / ArtLink UA)

**Мокі** — Telegram Mini App для української спільноти митців: пошук арт-партнерів за анкетами, приватні та групові чати, арт-челенджі й марафони, мікроблоги перевірених авторів і профілі з портфоліо та скінами.  
**Стек:** React 19 + TypeScript + Vite + Tailwind CSS v4 + Framer Motion (фронт), Node.js 24 + TypeScript + Hono + grammY (бекенд і бот), хостинг **Railway** (Docker), медіа в **Cloudflare R2**, база даних **SQLite** (`node:sqlite`, WAL-режим).

> Правила для ШІ-агентів описані в [`AGENTS.md`](./AGENTS.md).

---

## Карта проєкту

```text
ArtMetchUA/
├── package.json                       # Кореневі npm-скрипти (install:all, dev, build, start)
├── Dockerfile                         # Docker-збірка для Railway (фронт + бекенд в одному сервісі)
├── AGENTS.md                          # Конституція та обмеження для ШІ-агентів
├── server/src/
│   ├── index.ts                       # Точка входу: Hono HTTP-сервер, CORS, роздача client/dist і запуск бота
│   ├── db.ts                          # База даних SQLite (artlink.db): схема таблиць, міграції, початковий сід
│   ├── auth.ts                        # Валідація Telegram WebApp initData (HMAC-SHA256)
│   ├── bot.ts                         # Telegram-бот на grammY: команди, меню та сповіщення
│   ├── storage.ts                     # Завантаження/видалення медіа у Cloudflare R2 (з фолбеком на диск) + WebP (sharp)
│   ├── routes.ts                      # Auth/IP middleware, rate-limit та базові роути (профіль, стрічка, анкети, стікери)
│   ├── routes/admin.ts                # API адмін-панелі (бани, ролі, нагороди, очищення R2, стікери, онбординг-арт)
│   ├── routes/chats.ts                # Приватні чати, реакції, закріплення повідомлень і чатів
│   ├── routes/groups.ts               # Групові чати, голосові, мути, закріплення
│   ├── routes/blogs.ts                # Мікроблоги перевірених авторів, коментарі, реакції, підписки
│   ├── routes/challenges.ts           # Челенджі (конкурси та марафони), архів тем, голосування, досягнення
│   ├── routes/shared.ts               # Спільний контекст роутів (typing-статус, антиспам, збагачення анкет)
│   ├── moderation.ts                  # Фільтри контенту та модерація
│   ├── rateLimit.ts                   # Обмеження частоти запитів
│   └── achievements.ts                # Словник і логіка досягнень/бейджів
└── client/src/
    ├── App.tsx                        # Коренева оболонка, навігація між вкладками, глобальні модалки, екран помилки
    ├── api.ts                         # HTTP-клієнт до /api з заголовком x-telegram-init-data
    ├── telegram.ts                    # Обгортка над Telegram WebApp SDK (вібрація, лінки, інвайти, safe-area)
    ├── types.ts                       # Спільні TypeScript-типи клієнта
    ├── constants.ts                   # Теги, налаштування інтерфейсу та список оновлень (PATCH_NOTES)
    ├── imageCompress.ts               # Стиснення зображень у WebP на клієнті перед відправкою
    ├── utils/profileSkins.ts          # Візуальні скіни рамок аватарів і шапок профілів
    └── components/
        ├── FeedScreen.tsx             # Стрічка анкет (свайпи, картки митців)
        ├── SearchScreen.tsx           # Пошук анкет за тегами та фільтрами
        ├── CreateAppScreen.tsx        # Створення й редагування анкети
        ├── ResponsesScreen.tsx        # Розділ «Спілкування» (приватні чати, групи, блоги, запити)
        ├── ChatModal.tsx              # Приватний чат (long press, реакції, стікери, голосові)
        ├── GroupChatModal.tsx         # Груповий чат (реплаї, команди, long press, закріплення)
        ├── BlogsSection.tsx           # Стрічка та сторінка мікроблогів, вкладені коментарі
        ├── ChallengesPanel.tsx        # Челенджі (конкурси з дедлайном і щоденні марафони з архівом)
        ├── MyProfileScreen.tsx        # Власний профіль, портфоліо, налаштування, кнопка Міні-Артотрону
        ├── ProfileDetailModal.tsx     # Перегляд чужого профілю, підписка, портфоліо, досягнення
        ├── FollowsModal.tsx           # Списки підписників і підписок
        ├── MiniArtotronModal.tsx      # Міні-генератор арт-ідей (барабани + палітра)
        └── AdminPanelScreen.tsx       # Адмін-панель (користувачі, скарги, нагороди, онбординг, сховище)
```

---

## Змінні середовища

Налаштовуються у `server/.env` (локально) або у **Railway -> Variables** (прод). У репозиторій реальні значення не комітяться.

### Основні
- `PORT` — порт HTTP-сервера (за замовчуванням `3001`, на Railway задається платформою)
- `BOT_TOKEN` — токен Telegram-бота від `@BotFather`
- `WEBAPP_URL` — публічний HTTPS-адрес Mini App
- `DEV_MODE` — `true` вмикає локальний режим розробки без Telegram `initData` (на проді завжди `false` або не задано)
- `ADMIN_TELEGRAM_IDS` — Telegram ID власників/адмінів через кому
- `DATA_DIR` — шлях до папки з базою `artlink.db` та локальним фолбеком `uploads/` (на Railway: `/data`)

### Сховище Cloudflare R2
- `R2_ACCOUNT_ID` — Account ID у Cloudflare
- `R2_ACCESS_KEY_ID` — Access Key ID токена R2
- `R2_SECRET_ACCESS_KEY` — Secret Access Key токена R2
- `R2_BUCKET_NAME` — назва бакета R2
- `R2_PUBLIC_URL` — публічний URL бакета (`https://pub-...r2.dev` або власний домен)

---

## Локальний запуск і перевірка збірки

Встановлення залежностей (один раз або після змін у `package.json`):
```powershell
npm.cmd run install:all
```

### Запуск локально (2 термінали PowerShell)

**Термінал 1 — бекенд (порт `3001`):**  
> Якщо в `server/.env` прописаний продовий `BOT_TOKEN`, обнуліть його в сесії, щоб не викликати `409 Conflict` із ботом на Railway.
```powershell
cd server
$env:BOT_TOKEN=" "
npx.cmd tsx src/index.ts
```
*(Або стандартно, якщо `BOT_TOKEN` у `.env` порожній / тестовий: `npm.cmd run dev:server`)*

**Термінал 2 — фронтенд (порт `5173`):**
```powershell
npm.cmd run dev:client
```
Відкрийте `http://localhost:5173`. З `DEV_MODE=true` вхід працює без Telegram.

### Перевірка типів і збірки (обов'язково перед комітом/деплоєм)
```powershell
# Повна продакшн-збірка клієнта та сервера
npm.cmd run build

# Окрема перевірка TypeScript без генерації файлів
cd client; npx.cmd tsc --noEmit
cd ..\server; npx.cmd tsc --noEmit
```

---

## Шпаргалка по Git і швидким відкатам

### 1. Бекап-коміт перед правкою від ШІ
Збережіть поточний робочий стан, щоб завжди було куди повернутися:
```powershell
git add -A
git commit -m "backup: working state before edit"
```

### 2. Окрема гілка для нової фічі
Щоб не ламати `main`, робіть експерименти в новій гілці:
```powershell
git checkout -b feat/my-feature
```
Повернутися назад на `main`:
```powershell
git checkout main
```

### 3. Подивитися, що саме змінилося
```powershell
git status              # список змінених і нових файлів
git diff                # детальний diff усіх незбережених змін
git diff path/to/file   # зміни лише в одному файлі
```

### 4. Безпечно відкотити один файл до останнього коміту
Скасовує всі незакомічені правки лише в конкретному файлі:
```powershell
git restore path/to/file
```
*(Старий еквівалент: `git checkout -- path/to/file`)*

### 5. Скасувати невдалий коміт

Подивитися останні коміти та їх хеші:
```powershell
git log --oneline -n 10
```

**Варіант А — м'який і безпечний відкат (рекомендовано, якщо вже робили `git push`):**  
Створює новий коміт, який скасовує зміни поганого коміту, не переписуючи історію:
```powershell
git revert <commit_hash>
git push origin main
```

**Варіант Б — жорсткий відкат (повне повернення до конкретного коміту):**  
> **Увага:** `git reset --hard` безповоротно видаляє всі коміти й незакомічені правки після вказаного хешу! Використовуйте тільки якщо точно впевнені, що ці зміни не потрібні.
```powershell
git reset --hard <good_commit_hash>
git push --force-with-lease origin main
```

---

## Відкат деплою в Railway

Якщо зламаний код уже потрапив на прод, найшвидше повернути робочу версію прямо в панелі Railway (без очікування нової збірки):

1. Відкрийте проєкт у **Railway** і клікніть на сервіс застосунку.
2. Перейдіть на вкладку **Deployments**.
3. Знайдіть останній стабільний деплой (із зеленою позначкою **Success**).
4. Натисніть меню **`...`** праворуч від нього та виберіть **Rollback**.
5. Railway миттєво підніме попередній Docker-образ (база даних на Volume `/data` при цьому не зачіпається).

Після цього спокійно відкотіть або виправте проблемний коміт у Git, щоб наступний `git push` не повернув баг назад.
