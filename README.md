# ArtLink☆ — Telegram Mini App для української спільноти митців

Сучасний Telegram Mini App на **React + TypeScript + Tailwind CSS + Framer Motion** (фронт) та **Node.js + TypeScript + Hono + grammY + SQLite** (бекенд і бот).

## Швидкий запуск локально

1. Скопіюйте `.env.example` у `server/.env` (за бажанням додайте `BOT_TOKEN` від `@BotFather`).
2. Запустіть бекенд:
   ```powershell
   npm run dev:server
   ```
3. В окремому терміналі запустіть фронтенд:
   ```powershell
   npm run dev:client
   ```
4. Відкрийте `http://localhost:5173` у браузері (у режимі `DEV_MODE=true` ви автоматично авторизовані як адмін `Олексій (EvilTorn)`).

## Підключення до Telegram
1. Створіть бота через `@BotFather` і отримайте `BOT_TOKEN`.
2. Впишіть `BOT_TOKEN`, `WEBAPP_URL` (HTTPS-домен або тунель `cloudflared` / `ngrok`) та свій `ADMIN_TELEGRAM_IDS` у `server/.env`.
3. Налаштуйте кнопку меню в `@BotFather` (`/setmenubutton`) на ваш `WEBAPP_URL`.
