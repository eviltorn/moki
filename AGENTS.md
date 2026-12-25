# AGENTS.md - Конституція для ШІ-агентів проєкту MOKI

> Telegram Mini App + бот `@mokiua_bot` для української спільноти митців.
> Прод: https://mokiua.up.railway.app | Репозиторій: https://github.com/eviltorn/moki (гілка `main`, автодеплой на Railway).
> Цей файл складено за реальним кодом репозиторію. Якщо код і цей файл розходяться, довіряй коду і онови файл мінімальною правкою.
> Старі `README.md` та `PROJECT_DOCS.md` (v0.4.2) частково застарілі (там немає блогів, R2, марафонів, підписок).

Власник проєкту: `@zloytorn` (Telegram ID у `ADMIN_TELEGRAM_IDS`). Мова інтерфейсу, коментарів у тексті для користувачів і відповідей власнику: **українська**.

---

## 1. Стек і архітектура

### 1.1 Загальна схема
Монорепо без workspaces: `client/` і `server/` мають окремі `package.json` та `node_modules`. У корені лише скрипти-обгортки.

| Шар | Технології | Де лежить |
|---|---|---|
| Фронтенд | React 19, TypeScript 5.7, Vite 6, Tailwind CSS v4 (`@tailwindcss/vite`), Framer Motion, lucide-react | `client/` |
| Бекенд | Node 24, TypeScript (ESM, `NodeNext`), Hono 4 (REST), grammY (Telegram-бот), `sharp` (оптимізація фото) | `server/` |
| База даних | Вбудований `node:sqlite` (`DatabaseSync`), режим WAL, `foreign_keys = ON`. Файл `artlink.db` | `server/src/db.ts` |
| Медіа | Cloudflare R2 (S3 API, `@aws-sdk/client-s3`) + локальний fallback у `UPLOADS_DIR` | `server/src/storage.ts` |
| Хостинг | Railway (Docker, Hobby-план). `Dockerfile` збирає клієнт і сервер, один Node-процес роздає і API, і `client/dist` | `Dockerfile` |
| Альтернативний деплой | `render.yaml` (не основний) | корінь |

### 1.2 Фронтенд (`client/src`)
- Точка входу: `main.tsx` -> `App.tsx` (одна велика кореневе компонента: стан, вкладки `feed | search | create | responses | profile`, модалки, опитування, екран помилки старту).
- `api.ts` - єдиний шар HTTP-запитів (`request<T>()`, об'єкт `api`). Кожен запит несе заголовок `x-telegram-init-data` (бере `getTelegramInitData()` з `telegram.ts`).
- `telegram.ts` - обгортка над Telegram WebApp SDK: `initTelegramApp`, `getTelegramInitData`, `haptic`, `hapticSuccess`, `openTelegramChat`, `openExternalLink`, `shareAppInvite`. Будь-яка робота з `window.Telegram.WebApp` має йти тільки через цей файл.
- `types.ts` - спільні інтерфейси (`User`, `Application`, `ArtChallenge`, `BlogPost` ...). Дзеркалить `server/src/types.ts`; змінюєш одне, перевір друге.
- `constants.ts` - категорії, теги, **`PATCH_NOTES`** (історія версій; нові версії додавати нагорі масиву).
- `imageCompress.ts` - `prepareImageForUpload()` (стискає до WebP, макс. 1600px, перед завантаженням).
- `utils/profileSkins.ts` - реєстр скінів аватарів і обкладинок (`getActiveProfileSkin`).
- `components/` - екрани й модалки (по одному файлу на екран). Ключові: `ChatModal.tsx` (особисті чати), `GroupChatModal.tsx` (групові), `ResponsesScreen.tsx` (вкладка «Спілкування»: Чати/Групи/Блоги/Запити), `BlogsSection.tsx`, `ChallengesPanel.tsx` (конкурси/марафони), `ProfileDetailModal.tsx`, `MyProfileScreen.tsx`, `AdminPanelScreen.tsx`, `MiniArtotronModal.tsx`, `FollowsModal.tsx`.
- Стилі: `index.css` (Tailwind `@theme`, темна тема через `.theme-dark` з `!important`-перевизначеннями кольорів, анімації `virusSlimeRise`, `menu-pop`, `slot-reel-tick`).
- Dev-проксі Vite: `/api` і `/uploads` -> `http://localhost:3001`.

### 1.3 Бекенд (`server/src`)
- `index.ts` - вхід: `seedDatabase()`, CORS для `/api/*`, роздача `/uploads/*` (з підтримкою HTTP Range для аудіо), монтування `app.route('/api', createApiRoutes())`, роздача `client/dist` з `index.html` без кешу, запуск `startBot()` якщо є `BOT_TOKEN`.
- `routes.ts` - `createApiRoutes()`: **глобальний auth-middleware**, rate-limit-и, ядро API (`/me`, `/feed`, `/search`, `/applications`, `/favorites`, `/contacts`, `/users/:id/profile`, `/stickers`, `/onboarding-art`, `/me/skin` ...) і підключення модулів роутів.
- `routes/` - модулі, що реєструються у `routes.ts`:
  - `chats.ts` - `registerChatRoutes` (особисті чати, закріплення чату `/chats/:peerUserId/pin-chat`, закріплення повідомлення `/chats/:responseId/pin`, реакції).
  - `groups.ts` - `registerGroupRoutes` (групові чати, повідомлення, голосові, мют, закріплення).
  - `admin.ts` - `registerAdminRoutes` (весь `/admin/*`).
  - `blogs.ts` - `registerBlogRoutes` (пости, реакції, коментарі, підписки `/users/:id/follow`).
  - `challenges.ts` - `registerChallengeRoutes` (ачівки, `infect-virus`, челенджі: `contest` і `daily`, промпти, роботи, голоси; AstroArt-рейтинг).
  - `shared.ts` - спільний контекст `RouteContext` (typing-мапи, anti-spam, `enrichApps`, парсинг зображень чату).
- `db.ts` - підключення, схема, **міграції через `ensureColumn(...)`**, `mapUser`, `getUserById`, `getSetting/setSetting`, `addModerationLog`, `seedDatabase`.
- `auth.ts` - `verifyTelegramInitData` (HMAC-SHA256 + `timingSafeEqual` + перевірка `auth_date`).
- `storage.ts` - R2/локальне сховище (`storage`, `uploadMediaBuffer`, `isR2Configured`, `detectRealImageExt`, `compressImageBuffer`, `optimizeImageFileInPlace`).
- `bot.ts` - `startBot`, `notifyUser`. `moderation.ts` - фільтри (`containsLinksOrMentions`, перевірка зображень, теги). `rateLimit.ts` - `rateLimit()`. `achievements.ts` - ачівки/бейджі/скіни. `utils/groupCommands.ts` - команди `!бля`, `!привітання`, `!мют` у групах.

### 1.4 База даних
- Файл: `${DATA_DIR}/artlink.db` (+ `-wal`, `-shm`). На Railway `DATA_DIR=/data` (Persistent Volume). Локально - `server/artlink.db`.
- Схема створюється `CREATE TABLE IF NOT EXISTS` у `db.ts`; нові колонки додаються **тільки** через `ensureColumn(table, column, definition)`. Складніші зміни - блок міграції в `db.ts` (приклад: перебудова `challenge_entries` зі зняттям `UNIQUE(challenge_id, user_id)`).
- Налаштування, що редагуються з адмінки (стікери, патчноути, арт стартового екрана) лежать у таблиці `settings` як JSON-рядки (`getSetting/setSetting`).
- Міграції виконуються при **кожному старті** сервера, тому мають бути **ідемпотентними**.

### 1.5 Cloudflare R2
- Бакет `moki-media`, публічний URL у `R2_PUBLIC_URL` (`https://pub-....r2.dev`).
- `storage.ts` вибирає провайдера при завантаженні модуля: якщо всі 5 змінних `R2_*` задані (`isR2Configured`), нові файли йдуть в R2 і в БД пишеться **повний URL**; інакше - у `UPLOADS_DIR` з відносним `/uploads/...`.
- Усі нові серверні завантаження мають проходити через `storage.saveFile(...)` або `uploadMediaBuffer(buffer, folder, filename)`. Не пиши `fs.writeFile` у `UPLOADS_DIR` напряму для нових фіч.
- Старі файли (`/uploads/...`) продовжують працювати: роут `/uploads/*` у `index.ts` лишається.
- Завантаження файлів клієнтом: `api.uploadImage(file)` після `prepareImageForUpload`.

### 1.6 Змінні середовища (Railway -> Variables; локально `server/.env`, у git не потрапляє)
`PORT`, `BOT_TOKEN`, `WEBAPP_URL`, `DEV_MODE` (**на проді має бути `false`**), `ADMIN_TELEGRAM_IDS`, `DATA_DIR`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`.
- **Не комміть** `server/.env`, `artlink.db*`, токени, ключі R2. Не вставляй секрети в код, логи, відповіді чи коміти.
- **Не запускай локальний бекенд із бойовим `BOT_TOKEN`**: два процеси з одним токеном дають `409 Conflict` у grammY і валять процес, а локальний бот забере апдейти в прод-бота. Локально: `$env:BOT_TOKEN=" "` перед стартом (бот пропуститься).

### 1.7 Telegram WebApp
- Аутентифікація - лише через `initData` (заголовок `x-telegram-init-data`), перевіряється на сервері. Сайт, відкритий як звичайне посилання (без `initData`), отримує 401 - клієнт показує екран помилки з кнопкою «Відкрити @mokiua_bot».
- Посилання «Поділитися» має вести на `https://t.me/mokiua_bot`, а **не** на `window.location.origin` (див. `shareAppInvite`).
- Фуллскрін/safe-area: змінні `--app-safe-top`, `--app-safe-bottom` виставляє `initTelegramApp`. Не прибирай відступи під них.

---

## 2. Священні корови (НЕ чіпати без прямого наказу власника)

Якщо завдання «стосується» цих місць лише дотично - зупинись і спитай. Правка допускається тільки за явним дозволом і лише мінімальна.

### 2.1 Авторизація і реєстрація
- `server/src/auth.ts` -> `verifyTelegramInitData` (HMAC, `MAX_INIT_DATA_AGE_SECONDS`, `timingSafeEqual`).
- `server/src/routes.ts` -> перший `api.use('*', ...)` (рядки ~41-128): читання `x-telegram-init-data`, `getUserByTelegramId`, **автореєстрація нового користувача** (`INSERT INTO users ...`, призначення `owner` за `ADMIN_TELEGRAM_IDS`), `DEV_MODE`-фолбек на користувача `100001`, перевірка `is_banned`, `c.set('user', user)`.
- `client/src/telegram.ts` -> `getTelegramInitData`, `initTelegramApp`; `client/src/api.ts` -> `request()` (передача заголовка, обробка помилок).
- Нюанс, на якому вже горіли: у SQL для SQLite рядкові літерали - **лише одинарні лапки** (`!= ''`). Подвійні лапки `""` дають `no such column: ""` і 500 при першому вході нових користувачів.

### 2.2 Робота з IP і банами
- `routes.ts` (той самий middleware): `clientIp` береться з `x-forwarded-for` / `x-real-ip` (перший елемент, до 64 символів), перевірка `banned_identities` (за `telegram_id` **або** `ip`) для нових і для існуючих (не-адмінів) користувачів, запис `users.last_ip` з throttling раз на 60с через `lastSeenCache`.
- `server/src/db.ts` -> таблиця `banned_identities`, колонка `users.last_ip`.
- `server/src/routes/admin.ts` -> `POST /admin/users/:id/toggle-ban` (запис/зняття запису в `banned_identities`).
- Не змінюй спосіб визначення IP, не логуй IP в публічні відповіді, не віддавай `last_ip` не-адмінам.

### 2.3 Груповий чат і long press
- `client/src/components/GroupChatModal.tsx`: `longPressTimer`, `didLongPress`, `menuOpenedAtRef`, `handleMsgPointerDown`, `clearLongPress`, `activeActionMsgId`, обробники `onPointerDown / onPointerUp / onPointerCancel / onContextMenu` на повідомленні, оверлей меню дій (`animate-menu-pop`), `handleSend` із `sendingRef` (захист від подвійної відправки).
- Дзеркальна логіка в `client/src/components/ChatModal.tsx` (`handleMsgPointerDown`, `handleMsgTap`, `activeReactionMsgId`).
- Поточні значення: затримка long press **650 мс**, захист від випадкового закриття `Date.now() - menuOpenedAtRef.current < 450`, меню біля нижнього краю (щоб палець не лежав над «Видалити»). Не знижуй затримку, не прибирай `menuOpenedAtRef`, не змінюй порядок подій pointer.
- Сервер: `server/src/routes/groups.ts` (повідомлення, реакції `allowed = [...]`, закріплення повідомлення, мют), `server/src/routes/shared.ts` (`checkChatAntiSpam`, typing-мапи), `server/src/utils/groupCommands.ts`.
- Інтервал опитування чату зараз 3 с (`setInterval(..., 3000)`). Не зменшуй без вимірювань.
- Закріплення **чату** (зірочка, `pin-chat`) і закріплення **повідомлення** (`/pin`) - це різні ендпоінти; колись їхня колізія ламала зірочку. Не повертай однакові шляхи.

### 2.4 Механіка зараження «зеленим слизом» (Virus)
- Сервер: `server/src/routes/challenges.ts` -> `POST /achievements/infect-virus` (заражає лише якщо джерело має `ach_virus`, ставить бейдж `virus` в 5-й слот `pinned_badges`, виставляє `ach_virus = 1`).
- БД: `server/src/db.ts` -> колонка `users.ach_virus`; «пацієнт нуль»: `UPDATE users SET ach_virus = 1 WHERE role = 'owner' OR telegram_id = '358717650'`.
- Ачівка/бейдж: `server/src/achievements.ts` (id `virus`, іконки `/achieves/virus.svg`, `/badges/badge_virus.svg`).
- Скін: `client/src/utils/profileSkins.ts` (ключ `virus`: `avatar_virus.svg`, `cover_left_virus.svg`, `cover_right_virus.svg`); перелік дозволених скінів у `routes.ts` (`POST /me/skin`, `allowed = [...]`) і у `groups.ts` (`skinIds`) та `challenges.ts` (`otherSkins`).
- Клієнт: `ProfileDetailModal.tsx` (авто-зараження при перегляді профілю з бейджем `virus`, виклик `api.infectVirus`, `localStorage['moki_virus_intro_pending']`), `MyProfileScreen.tsx` (`virusIntroAnim`), `index.css` (`@keyframes virusSlimeRise`, `.virus-slime-rise`), `api.ts` -> `infectVirus`.
- Скіни навколо аватарок (`getActiveProfileSkin`) використовуються в профілі, чатах, блогах, челенджах - зміна формату повертаного об'єкта зламає всі ці місця.

### 2.5 Адмінка
- Сервер: `server/src/routes/admin.ts` - `api.use('/admin/*', ...)` (рядок ~23, 403 для не-`is_admin`) - **цей guard не ослабляти**. Дії лише для `owner`: `toggle-award` (перевірений профіль, бейджі), `role`, `toggle-patron`, аудит чатів, оптимізація сховища. Модератори не мають видавати `is_verified`.
- Клієнт: `client/src/components/AdminPanelScreen.tsx` (секції: статистика, сховище, патчноути, стікери, арт стартового екрана, користувачі, репорти, логи).
- Журнал дій: `addModerationLog(...)` - викликай при нових адмін-діях.
- Власник `owner` автоматично `is_verified`; `ADMIN_TELEGRAM_IDS` керує ролями при реєстрації.

### 2.6 Підключення до бази
- `server/src/db.ts` рядки 1-20: `DATA_DIR`, `DB_PATH = path.join(DATA_DIR, 'artlink.db')`, `new DatabaseSync(DB_PATH)`, `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`.
- `server/src/storage.ts` дублює обчислення `DATA_DIR`/`UPLOADS_DIR` - обидва місця мають збігатися.
- Не змінюй шлях/ім'я БД, режим WAL, `DATA_DIR` (на проді це Railway Volume `/data`: помилка = втрата даних). Не роби `DROP TABLE` / `DELETE` без `WHERE`. Міграції з перебудовою таблиці (`PRAGMA foreign_keys = OFF` + транзакція + `RENAME`) копіюй за зразком у `db.ts` і обов'язково з відкатом.
- Існуючі користувачі й контент продакшну - недоторкані: ніколи не очищай таблиці `users`, `applications`, `responses`, `chat_messages`, `group_chat_messages`.

---

## 3. Правила внесення змін

1. **Мінімальні точкові правки.** Не переписуй файл цілком (особливо `App.tsx`, `routes.ts`, `db.ts`, `*Modal.tsx`, `AdminPanelScreen.tsx` - вони великі). Користуйся точковою заміною фрагмента. Не форматуй і не «причісуй» код, якого не стосується завдання. Не змінюй кінці рядків і відступи в чужих рядках.
2. **Нові великі фічі - в окремі модулі.** Новий серверний домен = новий файл `server/src/routes/<name>.ts` з `register<Name>Routes(api, ...)`, підключений одним рядком у `routes.ts`. Новий UI = новий компонент у `client/src/components/<Name>.tsx`, у `App.tsx`/сусідній компонент лише підключення (1-2 рядки). Це стосується стікерів, автоблогера, плашок і подібного. Нові колонки - через `ensureColumn`, нові таблиці - окремим `db.exec(CREATE TABLE IF NOT EXISTS ...)` блоком.
3. **Не ламай сумісність даних.** Старі записи в БД і старі `/uploads/...` URL мають продовжувати працювати. Нові поля - з `DEFAULT`. Нові API-поля - необов'язкові на клієнті (`?`).
4. **Не змінюй публічні контракти без потреби:** шляхи `/api/*`, форму JSON-відповідей, назви полів `User`/`Application`. Якщо змінюєш - оновлюй `client/src/types.ts` і `server/src/types.ts` разом і шукай усі використання.
5. **Маршрути Hono:** перед додаванням роуту перевір, що такого шляху+методу ще немає (`Select-String -Pattern "'/path'" server\src -Recurse`). Статичні шляхи оголошуй раніше за параметричні.
6. **SQL:** лише параметризовані запити (`?`), рядкові літерали - в одинарних лапках, безпечні `ON CONFLICT`. Не конкатенуй користувацький ввід у SQL.
7. **Безпека:** не ослабляй `moderation.ts`, `rateLimit`, перевірку типу файлів за магічними байтами (`detectRealImageExt`), ліміти розмірів. Не віддавай чужі `telegram_id`, `last_ip`.
8. **Кодування.** Усі файли - UTF-8 з українським текстом. **Не використовуй** `Set-Content`/`Out-File` без `-Encoding utf8` для перезапису файлів (так вже псувалась кирилиця). Редагуй файли інструментами точкової заміни, а не shell-перезаписом.
9. **Оболонка - Windows PowerShell:** використовуй `npm.cmd`/`npx.cmd`, розділяй команди через `;`, а не `&&`.
10. **Коміти:** змінюй лише ті файли, що стосуються завдання; `git add <конкретні файли>`; повідомлення у стилі `feat:/fix:/perf:/chore:`. Не комміть без прохання власника; пуш у `main` = автодеплой на Railway (витрачає ліміт тарифу), тому спершу перевір локально.
11. **Патчноути:** при релізній фічі додай запис нагорі `PATCH_NOTES` у `client/src/constants.ts` (формат `version`, `date`, `items[]`).

### 3.1 Оптимізація під Android WebView (Telegram Mini App)
Основна аудиторія - слабші Android-телефони; користувачі вже скаржилися на «ривки» через сніг/ефекти.
- **Не додавай** нових `backdrop-blur` / `backdrop-filter` (зараз 43 входження в `client/src`; нові - лише на малих, рідко перемальовуваних елементах і ніколи в списках, що скролляться, чи на повноекранних оверлеях). Замінюй напівпрозорим фоном (`bg-black/60`).
- **Не додавай** важкі SVG: великі path-и, фільтри `<filter>`/`feGaussianBlur`, тисячі вузлів. Існуючі скіни (`client/public/skins/*.svg`, до ~40 КБ) вже на межі; для нових декорацій - WebP/PNG або легкий SVG (до ~10 КБ) без SVG-фільтрів.
- **Зображення:** формат WebP; стиснення на клієнті через `prepareImageForUpload`, на сервері через `storage` (`sharp`, WebP quality + ресайз до 1600px). Для `<img>` у списках/стрічках/галереях додавай `loading="lazy"` і `decoding="async"` (зараз `loading="lazy"` лише у 4 місцях - не регрес, а точка росту), задавай `width/height` або `aspect-ratio`, щоб не було стрибків верстки.
- **Анімації:** тільки `transform` і `opacity` (GPU-friendly); без анімації `width/height/top/left/box-shadow/filter`. Не запускай нескінченні анімації (`infinite`) у списках. Фонові ефекти (`SnowOverlay`) мають лишатися вимикаваними в Налаштуваннях і не збільшувати кількість частинок.
- **Опитування/таймери:** не зменшуй інтервали `setInterval` (чати 3 с, нотифікації 25 с); завжди прибирай таймери в cleanup `useEffect`; не опитуй у фоновій вкладці (`document.visibilityState`).
- **Ререндери:** великий `App.tsx` ререндериться цілком - нові стани тримай у дочірніх компонентах, а не в `App`. Довгі списки не рендери без обмеження.
- **Дотики:** `touch-action: manipulation` вже задано глобально; для жестів на карточках/обкладинках додавай `touch-none select-none` лише на конкретний елемент.

### 3.2 Збірка і перевірка після КОЖНОЇ правки
Реальні команди з `package.json`:

| Що змінено | Команда (PowerShell) |
|---|---|
| Клієнт (`client/`) | `cd F:\Games\ArtMetchUA\client; npx.cmd tsc --noEmit` (швидка перевірка типів). Повна збірка: `npm.cmd run build` (`tsc -b && vite build`) |
| Сервер (`server/`) | `cd F:\Games\ArtMetchUA\server; npx.cmd tsc --noEmit`. Повна збірка: `npm.cmd run build` (`tsc`) |
| І те, і інше | З кореня: `npm.cmd run build` (клієнт, потім сервер) |

- Помилок TypeScript має бути **0**. Не лишай `any`/`// @ts-ignore` заради «зеленої» збірки.
- Для змін бекенду/БД додатково запусти локальний сервер і зроби хоча б один реальний запит: `cd server; $env:BOT_TOKEN=" "; npx.cmd tsx src/index.ts`, потім `Invoke-WebRequest http://localhost:3001/api/me -UseBasicParsing` (потрібен `DEV_MODE=true`). Клієнт: `cd client; npm.cmd run dev` (http://localhost:5173).
- Перед пушем: `git status --short` (немає зайвих файлів: `.env`, `*.db`, `dist/`).
- Автотестів у проєкті немає - `tsc` і ручна перевірка є мінімальним бар'єром.

### 3.3 Відомі пастки (вже траплялись)
- Подвійні лапки в SQLite-літералах -> 500 при першому вході (див. 2.1).
- Однакові шляхи роутів у різних місцях (`/chats/:id/pin`) -> одна функція «перехоплює» іншу.
- Локальний бекенд із бойовим `BOT_TOKEN` -> `409 Conflict` і падіння процесу.
- Перезапис файлу через PowerShell без `-Encoding utf8` -> зіпсована кирилиця.
- Додавання нового модального вікна всередині довгого скролл-блоку -> форма «не відкривається» (поза екраном); показуй модалки оверлеєм (`absolute/fixed inset-0`).
- `isOwn`-подібні прапорці у `ProfileDetailModal` приховують кнопки (була проблема з кнопкою «Підписатися»); використовуй окремий явний прапорець (`isSelf`), а не перевантажуй існуючий.
- Підписатися можна лише на перевірених авторів (`is_verified` або `owner`) - перевіряється і на клієнті, і на сервері (`blogs.ts`).
- Челенджі: `type` = `contest` | `daily`; для `daily` немає дедлайну, медалей і прихованих робіт; для `contest` діє «сліпий» режим до дедлайну (`is_blind`). Правила видимості - у `GET /challenges/:id` (`challenges.ts`), дублювати їх на клієнті не можна.

---

## 4. Формат звіту після правки

Після кожної завершеної правки відповідай власнику українською у такому вигляді (коротко, без води):

```
### Що зроблено
<1-3 речення: суть зміни і навіщо>

### Змінені файли
- `шлях/до/файлу.ts` (рядки ~NN-MM) - що саме змінено
- `шлях/до/іншого.tsx` - ...
(нові файли позначати «НОВИЙ»; видалені - «ВИДАЛЕНО»)

### Перевірка
- `npx.cmd tsc --noEmit` (client): OK / помилки: ...
- `npx.cmd tsc --noEmit` (server): OK / не запускалось (бо не чіпав)
- Ручна перевірка: що запускав і що побачив

### Ризики для сусідніх модулів
- <модуль/файл>: чому може зачепити (спільний тип, спільний роут, спільний CSS-клас, міграція БД, зміна контракту API) і що перевірити вручну
- Якщо ризиків немає - явно написати «Ризиків для сусідніх модулів не виявлено» і пояснити чому (зміна ізольована в ...)

### Деплой
- Закомічено/запушено: так/ні (хеш коміту). Чи потрібні нові змінні Railway: так/ні (які)
```

Обов'язково згадуй у ризиках, якщо чіпав щось із розділу 2 (священні корови), міграції БД (`db.ts`), `types.ts` (обох), `api.ts`, `index.css` (глобальні стилі), `profileSkins.ts`.

---

## 5. Швидка шпаргалка

- Типи користувача: `role` = `user | moderator | owner`; `is_admin` = owner або moderator; `is_verified` = «перевірений профіль» (видає лише owner).
- Версії/патчноути: `client/src/constants.ts` -> `PATCH_NOTES` (поточна `v0.6.5`).
- Адмін-налаштування в БД: `settings` (`custom_stickers`, `custom_sticker_packs`, `custom_patch_notes`, `onboarding_arts`, ...).
- Логи прод-помилок: Railway -> Deploy Logs. Стан плану: Railway -> Usage (Hobby, \$5/міс).
- Екран помилки старту (500/401/мережа): `App.tsx` (`startupError`), стікер `/stickers/scary.svg`, контакт `@zloytorn`.
