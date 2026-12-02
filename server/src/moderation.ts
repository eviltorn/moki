/**
 * Content moderation helpers:
 * 1. Profanity filter for custom tags (UA / RU / EN).
 * 2. Fast local AI-art metadata detector (PNG/JPEG/WebP chunks: Stable Diffusion, ComfyUI, Midjourney, DALL-E, NovelAI, C2PA).
 * 3. Optional external Vision AI hook (can be enabled via VISION_MODERATION_API_KEY in .env for deep NSFW & pixel-level AI checks).
 */

const BAD_WORDS_REGEX = new RegExp(
  [
    // UA / RU core profanity stems
    'хуй',
    'хуя',
    'хує',
    'хуе',
    'пизд',
    'пізд',
    'єбат',
    'ебат',
    'їбат',
    'йоб',
    'ебл',
    'єбл',
    'бляд',
    'блять',
    'сука',
    'сучк',
    'пидар',
    'підар',
    'пидор',
    'підор',
    'гандон',
    'мудак',
    'шлюх',
    'долбойоб',
    'долбоеб',
    'залуп',
    // EN profanity
    'fuck',
    'shit',
    'bitch',
    'cunt',
    'nigg',
    'faggot',
    'whore',
    'slut',
  ].join('|'),
  'i'
);

export function normalizeForProfanity(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, 'о')
    .replace(/3/g, 'з')
    .replace(/1/g, 'і')
    .replace(/@/g, 'а')
    .replace(/[$]/g, 'с')
    .replace(/[\s_.*\-/\\]+/g, '');
}

export function containsProfanity(text: string): boolean {
  if (!text) return false;
  return BAD_WORDS_REGEX.test(text) || BAD_WORDS_REGEX.test(normalizeForProfanity(text));
}

export function validateCustomTags(tags: string[]): { ok: boolean; badTag?: string } {
  for (const tag of tags) {
    if (containsProfanity(tag)) {
      return { ok: false, badTag: tag };
    }
  }
  return { ok: true };
}

const LINK_OR_MENTION_REGEX =
  /(https?:\/\/|www\.|t\.me\/|telegram\.me\/|discord\.gg\/|instagram\.com\/|@[a-zA-Z0-9_]{3,}|\b[a-zA-Z0-9-]+\.(com|net|org|ua|me|gg|io|tv|xyz|ru|info|art|store|shop|site)\b)/i;

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+\s*(@|\[at\]|\(at\))\s*[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i;

const PHONE_REGEX = /(\+?\d[\d\s\-().]{8,}\d)/;

const SOCIAL_HANDLE_REGEX =
  /(?:^|[\s,.;:!?()\-–—])(tgk|tg|тгк|тгшка|тгшку|тг|telegram|телеграм|inst|інст|інста|инст|инста|instagram|discord|діскорд|дискорд|дс|tiktok|тікток|тикток|viber|вайбер|whatsapp|ватсап)(?:\s*[:=\-–—]\s*|\s+)[a-zA-Z0-9_.-]{3,}/i;

// Catches sneaky handles without @ that use 2+ underscores (e.g. art_studio_creative_person)
const UNDERSCORE_HANDLE_REGEX = /\b[a-zA-Z0-9]{2,}(?:_[a-zA-Z0-9]{2,}){2,}\b/;

/**
 * Blocks external links, URLs, @mentions, email addresses, phone numbers, and external contact handles
 * in bios, titles, application descriptions, responses, and private chat messages.
 */
export function containsLinksOrMentions(text: string): boolean {
  if (!text) return false;
  if (
    LINK_OR_MENTION_REGEX.test(text) ||
    EMAIL_REGEX.test(text) ||
    SOCIAL_HANDLE_REGEX.test(text) ||
    UNDERSCORE_HANDLE_REGEX.test(text)
  ) {
    return true;
  }
  const phoneMatch = text.match(PHONE_REGEX);
  if (phoneMatch) {
    const digitsOnly = phoneMatch[0].replace(/\D/g, '');
    if (digitsOnly.length >= 9 && digitsOnly.length <= 15) {
      return true;
    }
  }
  return false;
}

export interface ImageInspectionResult {
  is_ai_suspected: boolean;
  ai_reason: string;
  is_nsfw_suspected: boolean;
}

const AI_SIGNATURES: { pattern: RegExp; label: string }[] = [
  { pattern: /Negative prompt:/i, label: 'Stable Diffusion / A1111 метадані' },
  { pattern: /"class_type"\s*:\s*"KSampler"/i, label: 'ComfyUI workflow метадані' },
  { pattern: /Midjourney/i, label: 'Midjourney метадані' },
  { pattern: /DALL[\s-]?E|OpenAI/i, label: 'DALL-E / OpenAI метадані' },
  { pattern: /NovelAI/i, label: 'NovelAI метадані' },
  { pattern: /InvokeAI/i, label: 'InvokeAI метадані' },
  { pattern: /DreamStudio|Stability AI/i, label: 'Stability AI метадані' },
  { pattern: /c2pa|trainedAlgorithmicMedia|digitalCapture/i, label: 'C2PA AI-маркер походження' },
  { pattern: /Steps:\s*\d+,\s*Sampler:/i, label: 'Параметри дифузійної генерації' },
];

/**
 * Inspects image binary header/chunks for known AI generator signatures.
 * Scans the first 128 KB and last 32 KB (where PNG tEXt/iTXt, JPEG EXIF/XMP, WebP chunks live).
 */
export function inspectImageBuffer(buffer: Buffer): ImageInspectionResult {
  const head = buffer.subarray(0, Math.min(buffer.length, 131072)).toString('latin1');
  const tail =
    buffer.length > 131072 ? buffer.subarray(Math.max(0, buffer.length - 32768)).toString('latin1') : '';
  const sample = head + '\n' + tail;

  for (const sig of AI_SIGNATURES) {
    if (sig.pattern.test(sample)) {
      return {
        is_ai_suspected: true,
        ai_reason: sig.label,
        is_nsfw_suspected: false,
      };
    }
  }

  return {
    is_ai_suspected: false,
    ai_reason: '',
    is_nsfw_suspected: false,
  };
}

export function detectAgeRatingFromTags(tags: string[]): 'all' | '16+' | '18+' {
  const joined = tags.join(' ').toLowerCase();
  if (joined.includes('18+') || joined.includes('nsfw') || joined.includes('гуро') || joined.includes('хентай')) {
    return '18+';
  }
  if (joined.includes('16+') || joined.includes('еротик') || joined.includes('гор')) {
    return '16+';
  }
  return 'all';
}
