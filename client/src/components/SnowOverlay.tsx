import { memo } from 'react';

interface Props {
  theme: 'light' | 'dark';
}

interface Flake {
  id: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
  drift: number;
  char: string;
}

const CHARS = ['❄', '❅', '•', '•', '✻', '•'];

const FLAKES: Flake[] = Array.from({ length: 26 }, (_, i) => {
  // Deterministic spread so snow looks natural and never resets on re-render
  const left = ((i * 37 + 13) % 96) + 2;
  const isDot = i % 2 === 0;
  const size = isDot ? 6 + (i % 4) * 2 : 10 + (i % 4) * 3;
  const duration = 9 + (i % 7) * 1.8;
  const delay = -((i * 1.7) % 14);
  const opacity = isDot ? 0.35 + (i % 4) * 0.1 : 0.42 + (i % 3) * 0.14;
  const drift = (i % 2 === 0 ? 1 : -1) * (14 + (i % 4) * 8);
  const char = isDot ? '•' : CHARS[i % CHARS.length];
  return { id: i, left, size, duration, delay, opacity, drift, char };
});

export const SnowOverlay = memo(function SnowOverlay({ theme }: Props) {
  const isDark = theme === 'dark';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[35] overflow-hidden select-none"
      style={{ contain: 'strict' }}
    >
      {FLAKES.map((f) => (
        <span
          key={f.id}
          className="moki-snowflake"
          style={
            {
              left: `${f.left}%`,
              fontSize: `${f.size}px`,
              opacity: isDark ? f.opacity : Math.min(0.7, f.opacity + 0.08),
              color: isDark ? '#FFFFFF' : '#7C93D6',
              textShadow: isDark
                ? '0 0 6px rgba(255,255,255,0.55)'
                : '0 0 4px rgba(255,255,255,0.9)',
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              '--snow-drift': `${f.drift}px`,
            } as React.CSSProperties
          }
        >
          {f.char}
        </span>
      ))}
    </div>
  );
});
