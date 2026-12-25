import { Bot, InlineKeyboard } from 'grammy';

let botInstance: Bot | null = null;

export function startBot(token: string, webAppUrl: string): Bot {
  const bot = new Bot(token);

  bot.command('start', async (ctx) => {
    const kb = new InlineKeyboard();
    if (webAppUrl && webAppUrl.startsWith('https://')) {
      kb.webApp('✨ Відкрити MOKI', webAppUrl);
    }
    await ctx.reply(
      [
        '🎨 *Ласкаво просимо до MOKI!*',
        "Малюй. Об'єднуйся. Колаборуй. Імпровізуй.",
        '',
        'Твоя творча спільнота в Telegram:',
        '• Знаходь арт-друзів та однодумців',
        '• Роби колаборації й арт-трейди',
        '• Збирай команду або долучайся до проєктів',
        '',
        'Автор проєкту та підтримка: @zloytorn',
        '',
        'Натисни кнопку нижче, щоб відкрити додаток 👇',
      ].join('\n'),
      {
        parse_mode: 'Markdown',
        reply_markup: kb,
      }
    );
  });

  bot.catch((err) => {
    console.error('[MOKI Bot] Error:', err.message);
  });

  bot.start({
    onStart: (info) => {
      console.log(`[MOKI Bot] Запущено як @${info.username}`);
    },
  });

  botInstance = bot;
  return bot;
}

export function isBotRunning(): boolean {
  return botInstance !== null;
}

export async function sendBotMessage(
  telegramId: string,
  text: string,
  opts?: { webAppUrl?: string; buttonText?: string }
): Promise<'sent' | 'blocked' | 'skipped' | 'error'> {
  if (!botInstance || !telegramId || telegramId.startsWith('10000')) return 'skipped';
  try {
    const webAppUrl = opts?.webAppUrl;
    const kb = new InlineKeyboard();
    if (webAppUrl && webAppUrl.startsWith('https://')) {
      kb.webApp(opts?.buttonText?.trim() || '✨ Відкрити MOKI', webAppUrl);
    }
    await botInstance.api.sendMessage(Number(telegramId), text, {
      parse_mode: 'HTML',
      reply_markup: webAppUrl?.startsWith('https://') ? kb : undefined,
    });
    return 'sent';
  } catch (err: unknown) {
    const e = err as { error_code?: number; description?: string; message?: string };
    const desc = `${e?.description ?? ''} ${e?.message ?? ''}`.toLowerCase();
    if (e?.error_code === 403 || desc.includes('403') || desc.includes('blocked by the user') || desc.includes('user is deactivated')) {
      return 'blocked';
    }
    console.warn('[MOKI Bot] Не вдалося надіслати сповіщення:', e?.message ?? err);
    return 'error';
  }
}

export async function notifyUser(telegramId: string, text: string, webAppUrl?: string): Promise<void> {
  await sendBotMessage(telegramId, text, { webAppUrl, buttonText: 'Відкрити MOKI' });
}
