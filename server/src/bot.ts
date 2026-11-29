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

export async function notifyUser(telegramId: string, text: string, webAppUrl?: string): Promise<void> {
  if (!botInstance || !telegramId || telegramId.startsWith('10000')) return;
  try {
    const kb = new InlineKeyboard();
    if (webAppUrl && webAppUrl.startsWith('https://')) {
      kb.webApp('Відкрити MOKI', webAppUrl);
    }
    await botInstance.api.sendMessage(Number(telegramId), text, {
      parse_mode: 'HTML',
      reply_markup: webAppUrl?.startsWith('https://') ? kb : undefined,
    });
  } catch (err) {
    console.warn('[MOKI Bot] Не вдалося надіслати сповіщення:', err);
  }
}
