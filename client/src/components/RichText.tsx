import type { ReactNode, RefObject } from 'react';

export type RichColorKey = 'yellow' | 'red' | 'blue' | 'lime' | 'pink';

export const RICH_COLOR_PRESETS: { key: RichColorKey; label: string; dot: string }[] = [
  { key: 'yellow', label: 'Жовтий', dot: '#EAB308' },
  { key: 'red', label: 'Червоний', dot: '#EF4444' },
  { key: 'blue', label: 'Блакитний', dot: '#0EA5E9' },
  { key: 'lime', label: 'Салатовий', dot: '#22C55E' },
  { key: 'pink', label: 'Рожевий', dot: '#EC4899' },
];

const COLOR_CLASS: Record<RichColorKey, string> = {
  yellow: 'moki-rt-yellow',
  red: 'moki-rt-red',
  blue: 'moki-rt-blue',
  lime: 'moki-rt-lime',
  pink: 'moki-rt-pink',
};

function renderWaveText(text: string, keyPrefix: string, counter: { n: number }): ReactNode[] {
  const chars = Array.from(text);
  return chars.map((ch, i) => {
    if (ch === ' ' || ch === '\n') {
      return <span key={`${keyPrefix}-s${i}`}>{ch}</span>;
    }
    const idx = counter.n++;
    return (
      <span
        key={`${keyPrefix}-c${i}`}
        className="moki-wave-char"
        style={{ animationDelay: `${(idx % 24) * 70}ms` }}
      >
        {ch}
      </span>
    );
  });
}

export function stripRichText(input: string): string {
  return input
    .replace(/\[quote\]([\s\S]*?)\[\/quote\]/gi, '$1')
    .replace(/\[c:(yellow|red|blue|lime|pink)\]([\s\S]*?)\[\/c\]/gi, '$2')
    .replace(/\[type\]([\s\S]*?)\[\/type\]/gi, '$1')
    .replace(/\*\*([\s\S]*?)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1');
}

const TOKEN_RE =
  /\[quote\]([\s\S]*?)\[\/quote\]|\[c:(yellow|red|blue|lime|pink)\]([\s\S]*?)\[\/c\]|\[type\]([\s\S]*?)\[\/type\]|\*\*([\s\S]+?)\*\*|\*([^*\n]+)\*/i;

function parseNodes(
  input: string,
  keyPrefix: string,
  depth = 0,
  inWave = false,
  waveCounter: { n: number } = { n: 0 }
): ReactNode[] {
  if (!input || depth > 8) {
    return inWave ? renderWaveText(input, keyPrefix, waveCounter) : [input];
  }
  const out: ReactNode[] = [];
  let rest = input;
  let idx = 0;

  while (rest.length > 0) {
    const m = TOKEN_RE.exec(rest);
    if (!m) {
      if (inWave) {
        out.push(...renderWaveText(rest, `${keyPrefix}-end`, waveCounter));
      } else {
        out.push(rest);
      }
      break;
    }
    if (m.index > 0) {
      const plain = rest.slice(0, m.index);
      if (inWave) {
        out.push(...renderWaveText(plain, `${keyPrefix}-p${idx}`, waveCounter));
      } else {
        out.push(plain);
      }
    }
    const k = `${keyPrefix}-${idx++}`;
    if (m[1] !== undefined) {
      out.push(
        <span key={k} className="moki-rt-quote">
          {parseNodes(m[1].trim(), k, depth + 1, inWave, waveCounter)}
        </span>
      );
    } else if (m[2] && m[3] !== undefined) {
      const colorKey = m[2].toLowerCase() as RichColorKey;
      out.push(
        <span key={k} className={COLOR_CLASS[colorKey] || ''}>
          {parseNodes(m[3], k, depth + 1, inWave, waveCounter)}
        </span>
      );
    } else if (m[4] !== undefined) {
      const nextCounter = inWave ? waveCounter : { n: 0 };
      out.push(
        <span key={k} className="inline">
          {parseNodes(m[4], k, depth + 1, true, nextCounter)}
        </span>
      );
    } else if (m[5] !== undefined) {
      out.push(
        <strong key={k} className="font-extrabold">
          {parseNodes(m[5], k, depth + 1, inWave, waveCounter)}
        </strong>
      );
    } else if (m[6] !== undefined) {
      out.push(
        <em key={k} className="italic">
          {parseNodes(m[6], k, depth + 1, inWave, waveCounter)}
        </em>
      );
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

export function RichText({ text, plainPreview = false }: { text: string; plainPreview?: boolean }) {
  if (!text) return null;
  if (plainPreview) return <>{stripRichText(text)}</>;
  return <>{parseNodes(text, 'rt')}</>;
}

interface ToolbarProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
  maxLength?: number;
}

export function RichTextToolbar({ textareaRef, value, onChange, maxLength }: ToolbarProps) {
  const wrapSelection = (before: string, after: string, placeholder: string) => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const hasSelection = end > start;
    const selected = hasSelection ? value.slice(start, end) : placeholder;
    const wrapped = `${before}${selected}${after}`;
    const next = `${value.slice(0, start)}${wrapped}${value.slice(end)}`;
    if (maxLength && next.length > maxLength) return;
    onChange(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      if (hasSelection) {
        // Keep full wrapped fragment selected so user can stack multiple styles in a row
        el.setSelectionRange(start, start + wrapped.length);
      } else {
        const selStart = start + before.length;
        el.setSelectionRange(selStart, selStart + selected.length);
      }
    });
  };

  return (
    <div className="flex items-center gap-1 flex-wrap px-2 py-1.5 rounded-xl bg-[#EFE8F6] border border-[#E4DAD0]">
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => wrapSelection('**', '**', 'жирний текст')}
        title="Жирний текст"
        className="px-2 py-1 rounded-lg bg-white border border-[#E4DAD0] text-[11px] font-black text-[#2B243A] hover:border-[#6C53A8] cursor-pointer"
      >
        B
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => wrapSelection('*', '*', 'курсив')}
        title="Нахилений текст"
        className="px-2 py-1 rounded-lg bg-white border border-[#E4DAD0] text-[12px] italic font-serif font-bold text-[#2B243A] hover:border-[#6C53A8] cursor-pointer leading-none"
      >
        і
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => wrapSelection('[quote]', '[/quote]', 'цитата або виділений блок')}
        title="Блок цитати / вставка"
        className="px-2 py-1 rounded-lg bg-white border border-[#E4DAD0] text-[10px] font-extrabold text-[#5B4196] hover:border-[#6C53A8] cursor-pointer"
      >
        ❝ Блок
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => wrapSelection('[type]', '[/type]', 'анімований текст')}
        title="Хвиляста анімація літер"
        className="px-2 py-1 rounded-lg bg-white border border-[#E4DAD0] text-[10px] font-extrabold text-[#5B4196] hover:border-[#6C53A8] cursor-pointer"
      >
        ✨ Анім
      </button>
      <div className="w-px h-4 bg-[#D8CEE4] mx-0.5" />
      <div className="flex items-center gap-1.5">
        {RICH_COLOR_PRESETS.map((c) => (
          <button
            key={c.key}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => wrapSelection(`[c:${c.key}]`, '[/c]', 'кольоровий текст')}
            title={`Колір: ${c.label}`}
            className="w-5 h-5 rounded-full border-2 border-white shadow-xs hover:scale-110 active:scale-95 transition cursor-pointer"
            style={{ backgroundColor: c.dot }}
          />
        ))}
      </div>
    </div>
  );
}
