// QWERTY <-> Ukrainian keyboard layout converter for !бля command
const EN_TO_UK: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ї',
  a: 'ф', s: 'і', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'є',
  z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю', '/': '.', '`': 'ґ',
  Q: 'Й', W: 'Ц', E: 'У', R: 'К', T: 'Е', Y: 'Н', U: 'Г', I: 'Ш', O: 'Щ', P: 'З', '{': 'Х', '}': 'Ї',
  A: 'Ф', S: 'І', D: 'В', F: 'А', G: 'П', H: 'Р', J: 'О', K: 'Л', L: 'Д', ':': 'Ж', '"': 'Є',
  Z: 'Я', X: 'Ч', C: 'С', V: 'М', B: 'И', N: 'Т', M: 'Ь', '<': 'Б', '>': 'Ю', '?': ',', '~': 'Ґ',
  '&': '?', '@': '"', '#': '№', '$': ';', '^': ':',
};

const UK_TO_EN: Record<string, string> = {};
for (const [en, uk] of Object.entries(EN_TO_UK)) {
  if (!(uk in UK_TO_EN)) UK_TO_EN[uk] = en;
}

export function convertKeyboardLayout(input: string): string {
  const latinCount = (input.match(/[a-zA-Z]/g) ?? []).length;
  const cyrCount = (input.match(/[а-яА-ЯіїєґІЇЄҐ]/g) ?? []).length;
  const map = latinCount >= cyrCount ? EN_TO_UK : UK_TO_EN;
  return Array.from(input)
    .map((ch) => map[ch] ?? ch)
    .join('');
}

export function parseMuteMinutes(raw: string): number {
  const s = raw.trim().toLowerCase();
  if (!s) return 15;
  const m = s.match(/^(\d+)\s*(хв|м|m|min|г|год|h|hr|д|дн|d)?$/i);
  if (!m) return 15;
  const val = Number(m[1]);
  if (!Number.isFinite(val)) return 15;
  if (val === 0) return 0;
  const unit = (m[2] ?? '').toLowerCase();
  let minutes = val;
  if (unit.startsWith('г') || unit.startsWith('h')) minutes = val * 60;
  else if (unit.startsWith('д') || unit.startsWith('d')) minutes = val * 1440;
  return Math.min(10080, Math.max(1, minutes)); // max 7 days
}

export function formatMuteDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} хв`;
  const h = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (rem === 0) return `${h} год`;
  return `${h} год ${rem} хв`;
}
