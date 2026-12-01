import type { AppCategory, GenderOption } from './types';

export const CATEGORY_META: Record<
  AppCategory,
  { label: string; short: string; description: string; badgeBg: string; cardBg: string }
> = {
  art_friend: {
    label: 'Пошук арт-друга',
    short: 'Арт-друг',
    description: 'Для спілкування, підтримки та обміну досвідом',
    badgeBg: 'bg-[#EDE6F7] text-[#5B4196]',
    cardBg: 'bg-[#F8EAE0]',
  },
  collab: {
    label: 'Колаборація / арт-трейд',
    short: 'Колаборація',
    description: 'Створюйте арт разом або обмінюйтеся роботами',
    badgeBg: 'bg-[#E9DDF8] text-[#5F43A3]',
    cardBg: 'bg-[#F3E7F7]',
  },
  team: {
    label: 'Пошук команди для проєкту',
    short: 'Команда',
    description: 'Зберіть команду для свого творчого проєкту',
    badgeBg: 'bg-[#FBEAD6] text-[#8E5520]',
    cardBg: 'bg-[#F7EBDC]',
  },
  join_project: {
    label: 'Участь у чужому проєкті',
    short: 'У проєкт',
    description: 'Приєднуйтесь до чужих креативних проєктів',
    badgeBg: 'bg-[#E3EFF5] text-[#2F5B73]',
    cardBg: 'bg-[#F8EAE4]',
  },
  showcase: {
    label: 'Портфоліо / Самопрезентація',
    short: 'Портфоліо',
    description: 'Покажіть свій стиль, розкажіть про творчий шлях та поділіться улюбленими роботами',
    badgeBg: 'bg-[#FFE5EC] text-[#B82952]',
    cardBg: 'bg-[#FCEAEF]',
  },
  resume: {
    label: 'Резюме / Послуги',
    short: 'Резюме',
    description: 'Картка виконавця: прайс-грейди, терміни, програми та пошук замовників',
    badgeBg: 'bg-[#E2F5EB] text-[#1D7A4F]',
    cardBg: 'bg-[#F8EAE0]',
  },
};

export const SOFTWARE_TAGS = [
  'Photoshop',
  'Procreate',
  'Clip Studio Paint',
  'Blender',
  'ZBrush',
  'Illustrator',
  'Figma',
  'After Effects',
  'Krita',
  'Aseprite',
  'Live2D',
  'Spine',
  'Maya',
  'Cinema 4D',
  'Substance 3D',
  'Paint Tool SAI',
  'Animate',
  'CapCut',
  'Affinity',
];

export const AVAILABILITY_META: Record<'open' | 'queue' | 'closed', { label: string; dot: string; badge: string }> = {
  open: { label: 'Відкрито', dot: 'bg-emerald-500', badge: 'bg-emerald-500/15 text-emerald-600' },
  queue: { label: 'Є черга', dot: 'bg-amber-500', badge: 'bg-amber-500/15 text-amber-600' },
  closed: { label: 'Закрито', dot: 'bg-stone-400', badge: 'bg-stone-500/15 text-stone-500' },
};

export const CATEGORY_DETAILS: Record<AppCategory, { title: string; options: string[] }> = {
  art_friend: {
    title: 'Формат спілкування',
    options: ['Скетч-вечори', 'Голосові / Discord', 'Фідбек по артам', 'Просто переписка', 'Спільні ігри'],
  },
  collab: {
    title: 'Формат колаборації',
    options: ['Арт-трейд', 'Спільний арт', 'Короткий комікс', 'DTIYS / Челендж', 'Обмін скетчами'],
  },
  team: {
    title: 'Кого шукаєте в команду?',
    options: ['2D-художник', 'Лайнер / Колір', 'Фоновик', 'Аніматор', '3D-моделлер', 'Сценарист', 'Геймдев / Код'],
  },
  join_project: {
    title: 'Формат участі',
    options: ['За ідею / Некомерційний', 'Ревшар / Частка', 'Оплачуваний', 'Геймджем', 'Довготривалий'],
  },
  showcase: {
    title: 'Що хочете показати?',
    options: ['Ділюсь стилем', 'Мій арт-прогрес', 'Шукаю фідбек', 'Відкритий(-а) до ідей'],
  },
  resume: {
    title: 'Умови співпраці',
    options: ['Особисте використання', 'Комерційна ліцензія', 'Передоплата 50%', 'Безкоштовні правки', 'Термінові замовлення'],
  },
};

export interface TagGroup {
  id: string;
  title: string;
  defaultOpen?: boolean;
  isAdult?: boolean;
  tags: string[];
}

export const TAG_GROUPS: TagGroup[] = [
  {
    id: 'formats',
    title: '🎨 Формати та техніка',
    defaultOpen: true,
    tags: [
      '2D',
      '3D',
      'Digital Art',
      'Традиційний арт',
      'Скетчі',
      'Акварель',
      'Олія / Акрил',
      'Графіка / Туш',
      'Піксель-арт',
      'Вектор',
      'Скульпт / Глина',
    ],
  },
  {
    id: 'styles',
    title: '✨ Стилі та жанри',
    defaultOpen: false,
    tags: [
      'Аніме / Манга',
      'Напівреалізм',
      'Реалізм',
      'Стилізація',
      'Фентезі',
      'Темне фентезі',
      'Sci-Fi / Кіберпанк',
      'Хоррор / Готика',
      'Фуррі / Антро',
      'Чібі',
      'Мультяшний',
    ],
  },
  {
    id: 'industry',
    title: '🚀 Напрямки та індустрія',
    defaultOpen: false,
    tags: [
      'Дизайн персонажів',
      'Ілюстрація',
      'Комікси / Вебтуни',
      'Концепт-арт',
      'Анімація',
      'Motion Design',
      'Геймдев / UI',
      'Фони / Енвайронмент',
      'Портрети',
      'Фанарт',
      'ОС (власні персонажі)',
    ],
  },
  {
    id: 'other_craft',
    title: '🧵 Інша творчість та медіа',
    defaultOpen: false,
    tags: [
      'Рукоділля / Ляльки',
      'Косплей',
      'Фотографія',
      'Музика / Звук',
      'Письменництво / Сценарії',
      'Відеомонтаж',
      'Кераміка / Ліплення',
      'Тату-ескізи',
    ],
  },
  {
    id: 'fandoms',
    title: '🌟 Фандоми',
    defaultOpen: false,
    tags: [
      'Genshin / HSR',
      'Аніме-фандоми',
      'Ігри / Інді',
      'D&D / НРІ',
      'Фільми / Серіали',
      'Книги / Комікси',
      'Оригінальні світи (OC)',
    ],
  },
  {
    id: 'adult',
    title: '🔞 Вікові теги (16+ / 18+)',
    defaultOpen: false,
    isAdult: true,
    tags: ['16+ Легка еротика', '16+ Гор / Кров', '18+ NSFW', '18+ Еротика / Хентай', '18+ Гуро', '18+ Фуррі NSFW'],
  },
];

export const ALL_TAGS = TAG_GROUPS.flatMap((g) => g.tags);

export const GENDER_OPTIONS: { value: GenderOption; label: string; short: string }[] = [
  { value: 'unspecified', label: 'Не вказувати', short: '' },
  { value: 'female', label: 'Жіноча (вона/її)', short: 'вона/її' },
  { value: 'male', label: 'Чоловіча (він/його)', short: 'він/його' },
  { value: 'nonbinary', label: 'Небінарна (вони/їх)', short: 'вони/їх' },
  { value: 'other', label: 'Інше', short: 'інше' },
];

export const CURRENCY_SYMBOLS: Record<'UAH' | 'USD' | 'EUR', string> = {
  UAH: '₴',
  USD: '$',
  EUR: '€',
};

export const EXPERIENCE_LEVELS = ['Будь-який', 'Початківець', 'Середній', 'Просунутий', 'Профі'];

export const TIMEZONES = ['Будь-який', 'Київ (UTC+2)', 'Львів (UTC+2)', 'Одеса (UTC+2)', 'Європа (UTC+1)', 'Інший'];

export const SUPPORT_JAR_URL = 'https://send.monobank.ua/jar/7mwnv2yWKq';

export interface PatchNote {
  version: string;
  date: string;
  items: string[];
}

export const PATCH_NOTES: PatchNote[] = [
  {
    version: 'v0.4.1',
    date: '30.11.2026',
    items: [
      'Оновлення чату: повідомлення тепер багаторядкові та не обрізаються під час написання.',
      'Свої повідомлення в чаті можна редагувати (затисни повідомлення та обери олівець; відредаговані позначаються як "(ред.)"), а також ставити реакції.',
      'Можна надсилати картинки й арти прямо в чат із повноекранним зумом по кліку.',
      'Додано перші фірмові стікери MOKI в чаті (намальовані нашвидкуруч - якщо маєш ідеї чи свої стікери для спільноти, радо приймемо в дар!).',
    ],
  },
  {
    version: 'v0.4',
    date: '30.11.2026',
    items: [
      'Нова система ачівок і бейджів: шукай іконку кубка у своєму профілі - 24 досягнення з прогресом, щоденна серія візитів (Джун, Міддл, Сіньор, Артдір) та можливість закріпити до 4 бейджів у своєму профілі.',
      'Індикатори непрочитаних повідомлень у відкритих чатах із підсвіткою та лічильником нових повідомлень.',
      'У перегляді профілю будь-якого митця тепер видно всі його активні анкети та закріплені бейджі.',
    ],
  },
  {
    version: 'v0.3 · Анонс',
    date: '29.11.2026',
    items: [
      'Арт-челенджі вже на головній: перемикайтеся зверху на вкладку "Челенджі" - зовсім скоро стартують перші тематичні арт-челенджі з виставленням робіт, голосуванням спільноти та таблицею лідерів Топ-3.',
      'Унікальні швидкі параметри для кожної категорії заявок та вільне переміщення по арту при наближенні.',
      'У внутрішньому чаті кнопка "Дати TG" тепер відкривається після 6 повідомлень, щоб спочатку познайомитися тут.',
    ],
  },
  {
    version: 'v0.2',
    date: '29.11.2026',
    items: [
      'Внутрішній чат у MOKI після метчу з реакціями (дабл-тап - ❤️, затискання - усі реакції) та безпечним обміном Telegram.',
      'Окрема вкладка "Чати" у розділі Відгуки.',
      'Тихий лайк в 1 тап для інтровертів (без тексту).',
      'Повне редагування заявок: можна змінювати опис, теги та видаляти/додавати роботи (до 9 артів).',
      'Нова категорія "Портфоліо / Самопрезентація" для демонстрації власного стилю та робіт.',
      'Фільтр за віком, нові групи тегів (Фандоми та Інша творчість), ліміт тегів розширено до 15.',
      'Прискорено стрічку: автостиснення фото у WebP, прелоад картинок та плавне перелистування в галереї.',
      'Додано вимкнення сповіщень у Налаштуваннях, сторінку "Що нового" та підтримку проєкту.',
    ],
  },
  {
    version: 'v0.1',
    date: '29.11.2026',
    items: [
      'Запуск MOKI в Telegram Mini Apps: свайп-стрічка, пошук, фільтри, контакти (друзі, відсіяні, блок), темна і світла теми.',
      'Захист спільноти: премодерація 18+, автодетектор ШІ-арту, антимат-фільтр тегів та заборона сторонніх посилань в анкетах.',
    ],
  },
];

const CLIENT_BAD_WORDS = /хуй|хуя|хує|хуе|пизд|пізд|єбат|ебат|їбат|йоб|бляд|блять|сука|пидар|підар|пидор|підор|гандон|мудак|шлюх|fuck|shit|bitch|cunt|nigg|faggot/i;

export function hasProfanity(text: string): boolean {
  const norm = text
    .toLowerCase()
    .replace(/0/g, 'о')
    .replace(/3/g, 'з')
    .replace(/1/g, 'і')
    .replace(/@/g, 'а')
    .replace(/[\s_.*\-/\\]+/g, '');
  return CLIENT_BAD_WORDS.test(text) || CLIENT_BAD_WORDS.test(norm);
}
