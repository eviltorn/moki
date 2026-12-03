import { db } from './db.js';
import type { AchievementItem, BadgePreview, User } from './types.js';

export function computeUserAchievements(user: User): AchievementItem[] {
  const isFemale = user.gender === 'female';
  const pinnedSet = new Set(user.pinned_badges ?? []);

  // 1. Profile completeness (avatar, age, bio, >= 2 tags)
  let profileFields = 0;
  if (user.avatar_url && !user.avatar_url.includes('artlink_logo')) profileFields += 1;
  if (user.age !== null && user.age >= 12) profileFields += 1;
  if (user.bio.trim().length >= 5) profileFields += 1;
  if (user.tags.length >= 2) profileFields += 1;

  // 2. Applications & artworks count
  const allAppRows = db
    .prepare('SELECT artworks, status, category FROM applications WHERE user_id = ?')
    .all(user.id) as { artworks?: string; status?: string; category?: string }[];
  const totalAppsCreated = allAppRows.length;
  const activeOrPendingApps = allAppRows.filter((r) => r.status !== 'archived');
  const appsCount = activeOrPendingApps.length;
  const activeResumesCount = allAppRows.filter((r) => r.category === 'resume' && r.status === 'active').length;
  let maxArtworksInApp = 0;
  for (const r of allAppRows) {
    try {
      const parsed = JSON.parse(String(r.artworks || '[]'));
      if (Array.isArray(parsed) && parsed.length > maxArtworksInApp) {
        maxArtworksInApp = parsed.length;
      }
    } catch {
      // Ignore
    }
  }

  // 3. Outgoing likes/responses, accepted matches, chat messages, friends
  const likesSent = (
    db.prepare('SELECT COUNT(*) as c FROM responses WHERE from_user_id = ?').get(user.id) as { c: number }
  ).c;
  const matchesCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM responses WHERE (from_user_id = ? OR to_user_id = ?) AND status = 'accepted'")
      .get(user.id, user.id) as { c: number }
  ).c;
  // Count meaningful messages (>= 4 chars) with per-chat cap so achievements require multiple chats
  const dmRows = db
    .prepare(
      'SELECT response_id, COUNT(*) as c FROM chat_messages WHERE sender_id = ? AND LENGTH(TRIM(text)) >= 4 GROUP BY response_id'
    )
    .all(user.id) as { response_id: number; c: number }[];
  const messagesSent = dmRows.reduce((sum, r) => sum + Math.min(10, Number(r.c)), 0);
  const friendsCount = (
    db.prepare('SELECT COUNT(*) as c FROM user_friends WHERE user_id = ?').get(user.id) as { c: number }
  ).c;
  const groupRows = db
    .prepare(
      'SELECT group_id, COUNT(*) as c FROM group_chat_messages WHERE sender_id = ? AND LENGTH(TRIM(text)) >= 4 GROUP BY group_id'
    )
    .all(user.id) as { group_id: number; c: number }[];
  const groupMessagesSent = groupRows.reduce((sum, r) => sum + Math.min(50, Number(r.c)), 0);
  const tgSharesCount = (
    db
      .prepare(
        'SELECT COUNT(*) as c FROM responses WHERE (from_user_id = ? AND from_shared_tg = 1) OR (to_user_id = ? AND to_shared_tg = 1)'
      )
      .get(user.id, user.id) as { c: number }
  ).c;

  // 4. Art challenges (entries, votes, top-3 finished wins)
  const challengeEntries = (
    db.prepare('SELECT COUNT(*) as c FROM challenge_entries WHERE user_id = ?').get(user.id) as { c: number }
  ).c;
  const challengeVotes = (
    db.prepare('SELECT COUNT(*) as c FROM challenge_votes WHERE user_id = ?').get(user.id) as { c: number }
  ).c;

  const finishedChallenges = db
    .prepare("SELECT id FROM challenges WHERE status = 'finished'")
    .all() as { id: number }[];
  let challengeWins = 0;
  for (const ch of finishedChallenges) {
    const top3 = db
      .prepare(
        `SELECT e.user_id, COUNT(v.id) as vc
         FROM challenge_entries e
         LEFT JOIN challenge_votes v ON v.entry_id = e.id
         WHERE e.challenge_id = ?
         GROUP BY e.id
         ORDER BY vc DESC, e.id ASC
         LIMIT 3`
      )
      .all(ch.id) as { user_id: number }[];
    if (top3.some((row) => Number(row.user_id) === user.id)) {
      challengeWins += 1;
    }
  }

  // 5. Feedback & reports
  const feedbackCount = (
    db.prepare('SELECT COUNT(*) as c FROM feedback WHERE user_id = ?').get(user.id) as { c: number }
  ).c;
  const totalReports = (
    db.prepare('SELECT COUNT(*) as c FROM reports WHERE reporter_id = ?').get(user.id) as { c: number }
  ).c;
  const resolvedReports = (
    db
      .prepare("SELECT COUNT(*) as c FROM reports WHERE reporter_id = ? AND status = 'resolved'")
      .get(user.id) as { c: number }
  ).c;

  const hasCustomCover = Boolean(user.cover_url && user.cover_url !== '/uploads/covers/cover_3.png');

  const maxStreak = Math.max(user.max_streak ?? 0, user.visit_streak ?? 0, 1);
  const isPioneer = user.id <= 300 ? 1 : 0;
  const isPatron = user.is_patron ? 1 : 0;
  const guardianCurrent = user.is_admin ? 3 : Math.min(3, resolvedReports);

  const items: Omit<AchievementItem, 'unlocked' | 'pinned'>[] = [
    // Start
    {
      id: 'first_stroke',
      title: 'Перший штрих',
      description: 'Заповни профіль: аватар, вік, "Про себе" та теги',
      category: 'start',
      icon: '/achieves/first_stroke.svg',
      badge_icon: '/badges/badge_palitra.svg',
      current: profileFields,
      target: 4,
    },
    {
      id: 'debut',
      title: 'Дебют',
      description: 'Створи свою першу анкету у MOKI',
      category: 'start',
      icon: '/achieves/debut.svg',
      badge_icon: '/badges/badge_foto.svg',
      current: Math.min(1, appsCount),
      target: 1,
    },
    {
      id: 'portfolio',
      title: 'Портфель',
      description: 'Заповни всі 9 слотів робіт в одній анкеті',
      category: 'start',
      icon: '/achieves/portfolio.svg',
      badge_icon: '/badges/badge_portfel.svg',
      current: Math.min(9, maxArtworksInApp),
      target: 9,
    },
    {
      id: 'multitask',
      title: 'Архіваріус',
      description: 'Створи загалом 5 або більше заявок у MOKI',
      category: 'start',
      icon: '/achieves/multitask.svg',
      badge_icon: '/badges/badge_archive.svg',
      current: Math.min(5, totalAppsCreated),
      target: 5,
    },
    {
      id: 'profi',
      title: 'Профі',
      description: 'Створи своє перше активне резюме у розділі Резюме',
      category: 'start',
      icon: '/achieves/profi.svg',
      badge_icon: '/badges/badge_profi.svg?v=2',
      current: Math.min(1, activeResumesCount),
      target: 1,
    },

    // Streak ranks (gender-specific icons; female -> girl, male/nonbinary/unspecified -> boy)
    {
      id: 'streak_junior',
      title: 'Джун',
      description: 'Заходь у MOKI 2 дні підряд',
      category: 'streak',
      icon: isFemale ? '/achieves/junior_girl.svg' : '/achieves/junior_boy.svg',
      badge_icon: '/badges/star.png',
      current: Math.min(2, maxStreak),
      target: 2,
    },
    {
      id: 'streak_middle',
      title: 'Міддл',
      description: 'Заходь у MOKI 7 днів підряд',
      category: 'streak',
      icon: isFemale ? '/achieves/middle_girl.svg' : '/achieves/middle_boy.svg',
      badge_icon: '/badges/star.png',
      current: Math.min(7, maxStreak),
      target: 7,
    },
    {
      id: 'streak_senior',
      title: 'Сіньор',
      description: 'Заходь у MOKI 14 днів підряд',
      category: 'streak',
      icon: isFemale ? '/achieves/senior_girl.svg' : '/achieves/senior_boy.svg',
      badge_icon: '/badges/crown.png',
      current: Math.min(14, maxStreak),
      target: 14,
    },
    {
      id: 'streak_artdir',
      title: 'Артдір',
      description: 'Заходь у MOKI 30 днів підряд',
      category: 'streak',
      icon: isFemale ? '/achieves/artdir_girl.svg' : '/achieves/artdir_boy.svg',
      badge_icon: '/badges/crown.png',
      current: Math.min(30, maxStreak),
      target: 30,
    },

    // Social
    {
      id: 'appreciator',
      title: 'Поціновувач',
      description: 'Постав 10 лайків або відгуків іншим митцям',
      category: 'social',
      icon: '/achieves/appreciator.svg',
      badge_icon: '/badges/heart.png',
      current: Math.min(10, likesSent),
      target: 10,
    },
    {
      id: 'mutual_vibe',
      title: 'Взаємний вайб',
      description: 'Отримай 3 взаємні метчі',
      category: 'social',
      icon: '/achieves/mutual_vibe.svg',
      badge_icon: '/badges/badge_vibe.svg',
      current: Math.min(3, matchesCount),
      target: 3,
    },
    {
      id: 'super_match',
      title: 'Суперметч',
      description: 'Зловити суперметч',
      category: 'social',
      icon: '/achieves/super_match.svg',
      badge_icon: '/badges/badge_super_match.svg',
      current: user.ach_super_match ? 1 : 0,
      target: 1,
    },
    {
      id: 'soul_of_company',
      title: 'Душа компанії',
      description: 'Напиши 25 змістовних повідомлень у різних приватних чатах (до 10 з одного чату)',
      category: 'social',
      icon: '/achieves/soul_of_company.svg',
      badge_icon: '/badges/badge_dusha.svg',
      current: Math.min(25, messagesSent),
      target: 25,
    },
    {
      id: 'friends_circle',
      title: 'Коло друзів',
      description: 'Додай 3 митців у друзі в контактах',
      category: 'social',
      icon: '/achieves/friends_circle.svg',
      badge_icon: '/badges/badge_lider.svg',
      current: Math.min(3, friendsCount),
      target: 3,
    },
    {
      id: 'flood_master',
      title: 'Флуд-майстер',
      description: 'Напиши 100 змістовних повідомлень у різних групових чатах (до 50 з одного чату)',
      category: 'social',
      icon: '/achieves/flood_master.svg',
      badge_icon: '/badges/badge_flood_master.svg?v=2',
      current: Math.min(100, groupMessagesSent),
      target: 100,
    },
    {
      id: 'spam_master',
      title: 'Спам-майстер',
      description: 'Поділися своїм Telegram у 10 різних чатах',
      category: 'social',
      icon: '/achieves/spam_master.svg',
      badge_icon: '/badges/badge_spam_master.svg?v=2',
      current: Math.min(10, tgSharesCount),
      target: 10,
    },

    // Challenges
    {
      id: 'bold_brush',
      title: 'Сміливий пензель',
      description: 'Вистав свою роботу в арт-челенджі',
      category: 'challenges',
      icon: '/achieves/bold_brush.svg',
      badge_icon: '/badges/star.png',
      current: Math.min(1, challengeEntries),
      target: 1,
    },
    {
      id: 'jury',
      title: 'Журі',
      description: 'Проголосуй за 10 робіт у челенджах',
      category: 'challenges',
      icon: '/achieves/jury.svg',
      badge_icon: '/badges/star.png',
      current: Math.min(10, challengeVotes),
      target: 10,
    },
    {
      id: 'winner',
      title: 'Переможець',
      description: 'Увійди в Топ-3 таблиці лідерів завершеного челенджу',
      category: 'challenges',
      icon: '/achieves/winner.svg',
      badge_icon: '/badges/trophy.png',
      current: Math.min(1, challengeWins),
      target: 1,
    },

    // Special
    {
      id: 'pioneer',
      title: 'Піонер МОКІ',
      description: 'Серед перших 300 учасників спільноти MOKI',
      category: 'special',
      icon: '/achieves/pioneer.svg',
      badge_icon: '/badges/rocket.png',
      current: isPioneer,
      target: 1,
    },
    {
      id: 'community_voice',
      title: 'Голос спільноти',
      description: 'Залиш відгук про застосунок MOKI',
      category: 'special',
      icon: '/achieves/community_voice.svg',
      badge_icon: '/badges/badge_golos_spilnoty.svg',
      current: Math.min(1, feedbackCount),
      target: 1,
    },
    {
      id: 'patron',
      title: 'Меценат',
      description: 'Підтримка розвитку проєкту MOKI',
      category: 'special',
      icon: '/achieves/patron.svg',
      badge_icon: '/badges/badge_mecenat.svg',
      current: isPatron,
      target: 1,
    },
    {
      id: 'bug_hunter',
      title: 'Багхантер',
      description: 'За знаходження багів і допомогу в покращенні MOKI (видається адміном)',
      category: 'special',
      icon: '/achieves/bug.svg',
      badge_icon: '/badges/badge_bug.svg',
      current: user.is_bug_hunter ? 1 : 0,
      target: 1,
    },
    {
      id: 'idea_maker',
      title: 'Ідейник',
      description: 'За круті ідеї для розвитку застосунку MOKI (видається адміном)',
      category: 'special',
      icon: '/achieves/bot.svg',
      badge_icon: '/badges/badge_bot.svg',
      current: user.is_idea_maker ? 1 : 0,
      target: 1,
    },
    {
      id: 'guardian',
      title: 'Вартовий',
      description: 'Модератор спільноти або 3 підтверджені скарги на порушення',
      category: 'special',
      icon: '/achieves/guardian.svg',
      badge_icon: '/badges/layer1.png',
      current: guardianCurrent,
      target: 3,
    },
    {
      id: 'reincarnation',
      title: 'Реінкарнація',
      description: 'Побувати в бані та успішно реабілітуватися',
      category: 'special',
      icon: '/achieves/reincarnation.svg',
      badge_icon: '/badges/badge_skull.svg',
      current: user.was_reincarnated ? 1 : 0,
      target: 1,
    },
    {
      id: 'new_year',
      title: 'Новорічна',
      description: 'Зайди у MOKI 31 грудня або 1 січня',
      category: 'special',
      icon: '/achieves/christmas_tree.svg',
      badge_icon: '/badges/badge_christmas_tree.svg',
      current: user.visited_new_year ? 1 : 0,
      target: 1,
    },
    {
      id: 'ghost_ponies',
      title: 'Примарні поні',
      description: 'Злови всіх 9 примарних поні, що ховаються у застосунку',
      category: 'special',
      icon: '/achieves/pony.svg',
      badge_icon: '/badges/badge_pony.svg',
      current: Math.min(9, user.ponies_caught ?? 0),
      target: 9,
    },
    {
      id: 'rainbow',
      title: 'Веселка',
      description: 'Приміряй різні барви на свій профіль знову і знову',
      category: 'special',
      icon: '/achieves/rainbow.svg',
      badge_icon: '/badges/badge_rainbow.svg?v=2',
      current: Math.min(10, user.badge_changes_count ?? 0),
      target: 10,
    },
    {
      id: 'indecisive',
      title: 'Нерішучість',
      description: 'Почни, передумай, скасуй... і повтори так кілька разів поспіль',
      category: 'special',
      icon: '/achieves/indecisive.svg',
      badge_icon: '/badges/badge_indecisive.svg?v=2',
      current: user.ach_indecisive ? 1 : 0,
      target: 1,
    },
    {
      id: 'witching_hour',
      title: 'Час відьом',
      description: 'Знаходься у застосунку в "годину відьом" рівно о 03:33',
      category: 'special',
      icon: '/achieves/witching_hour.svg',
      badge_icon: '/badges/badge_witching_hour.svg?v=2',
      current: user.ach_witching_hour ? 1 : 0,
      target: 1,
    },
    {
      id: 'disco',
      title: 'Дискотека',
      description: 'Увімкни світломузику у застосунку - день, ніч, день, ніч... і так дуже швидко!',
      category: 'special',
      icon: '/achieves/disco.svg',
      badge_icon: '/badges/badge_disco.svg?v=2',
      current: user.ach_disco ? 1 : 0,
      target: 1,
    },
    {
      id: 'matrix',
      title: 'Матриця',
      description: 'Вияви 9 збоїв у матриці та встигни їх виправити',
      category: 'special',
      icon: '/achieves/matrix.svg',
      badge_icon: '/badges/badge_matrix.svg?v=2',
      current: Math.min(9, user.matrix_glitches ?? 0),
      target: 9,
    },
    {
      id: 'alchemist',
      title: 'Алхімік',
      description: 'Секретна комбінація: збери "Примарні поні", "Дискотека" та "Час відьом"',
      category: 'special',
      icon: '/achieves/alchemist.svg',
      badge_icon: '/badges/badge_alchemist.svg?v=2',
      current:
        ((user.ponies_caught ?? 0) >= 9 ? 1 : 0) +
        (user.ach_disco ? 1 : 0) +
        (user.ach_witching_hour ? 1 : 0),
      target: 3,
      secret: true,
    },
    {
      id: 'virus',
      title: 'Вірус',
      description: 'Обережно: у спільноті MOKI ходить щось заразне... достатньо лише зазирнути не в той профіль',
      category: 'special',
      icon: '/achieves/virus.svg',
      badge_icon: '/badges/badge_virus.svg?v=2',
      current: user.ach_virus ? 1 : 0,
      target: 1,
      secret: true,
    },
    {
      id: 'astroart',
      title: 'Астроарт',
      description:
        (user.astroart_tier ?? 0) >= 3
          ? 'Шукай шлях до зірок. Всі нагороди розблоковано!'
          : 'Шукай шлях до зірок. Продовжуй шлях...',
      category: 'special',
      icon: '/achieves/astroart.svg',
      badge_icon: '/badges/badge_astroart.svg',
      current: Math.min(3, user.astroart_tier ?? (user.ach_astroart ? 1 : 0)),
      target: 1,
      pinnable: (user.astroart_tier ?? 0) >= 2,
      secret: true,
    },

    // UI discovery / onboarding achievements (cannot be pinned as profile badges)
    {
      id: 'read_news',
      title: 'В курсі подій',
      description: 'Знайди розділ "Що нового" в налаштуваннях та прочитай новини',
      category: 'start',
      icon: '/achieves/read_news.svg',
      badge_icon: '/badges/star.png',
      current: user.read_news ? 1 : 0,
      target: 1,
      pinnable: false,
    },
    {
      id: 'change_cover',
      title: 'Свій стиль',
      description: 'Зміни стандартну обкладинку профілю на іншу в налаштуваннях',
      category: 'start',
      icon: '/achieves/change_cover.svg',
      badge_icon: '/badges/star.png',
      current: hasCustomCover ? 1 : 0,
      target: 1,
      pinnable: false,
    },
    {
      id: 'read_rules',
      title: 'Знавець правил',
      description: 'Знайди кнопку правил спільноти у профілі та ознайомся з ними',
      category: 'start',
      icon: '/achieves/read_rules.svg',
      badge_icon: '/badges/star.png',
      current: user.read_rules ? 1 : 0,
      target: 1,
      pinnable: false,
    },
    {
      id: 'first_report',
      title: 'Пильне око',
      description: 'Надішли першу скаргу на порушення правил спільноти',
      category: 'special',
      icon: '/achieves/first_report.svg',
      badge_icon: '/badges/layer1.png',
      current: Math.min(1, totalReports),
      target: 1,
      pinnable: false,
    },
  ];

  // Compute how many other achievements are unlocked for "Gray Cardinal"
  const otherUnlockedCount = items.filter((item) => item.current >= item.target).length;
  let grayCardinalUnlocked = Boolean(user.ach_gray_cardinal);
  if (!grayCardinalUnlocked && otherUnlockedCount >= 10 && pinnedSet.size === 0) {
    grayCardinalUnlocked = true;
    try {
      db.prepare('UPDATE users SET ach_gray_cardinal = 1 WHERE id = ?').run(user.id);
    } catch {
      // Ignore
    }
  }
  items.push({
    id: 'gray_cardinal',
    title: 'Сірий кардинал',
    description: 'Мати безліч заслуг, але тримати свій профіль у тіні без жодної нагороди на виду',
    category: 'special',
    icon: '/achieves/gray_cardinal.svg',
    badge_icon: '/badges/badge_gray_cardinal.svg?v=2',
    current: grayCardinalUnlocked ? 10 : Math.min(9, otherUnlockedCount),
    target: 10,
  });

  return items.map((item) => {
    const unlocked = item.current >= item.target;
    const pinnable = item.pinnable !== false;
    return {
      ...item,
      pinnable,
      unlocked,
      pinned: pinnable && unlocked && pinnedSet.has(item.id),
    };
  });
}

export function getUserDisplayBadges(user: User, max = 5): BadgePreview[] {
  const all = computeUserAchievements(user).filter((a) => a.unlocked && a.pinnable !== false);
  const pinnedOrder = user.pinned_badges ?? [];
  const pinned = all
    .filter((a) => a.pinned)
    .sort((a, b) => pinnedOrder.indexOf(a.id) - pinnedOrder.indexOf(b.id));
  // If user intentionally edited badges and left slots empty, respect empty slots
  const intentionallyEmpty = pinned.length === 0 && (user.badge_changes_count ?? 0) > 0;
  const chosen = intentionallyEmpty
    ? []
    : (pinned.length > 0 ? pinned : all.slice(0, Math.min(3, max))).slice(0, max);
  return chosen.map((b) => ({
    id: b.id,
    title: b.title,
    badge_icon: b.badge_icon,
  }));
}
