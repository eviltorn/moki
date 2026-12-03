import { useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'moki_bionic_reading';
const EVENT_NAME = 'moki:bionic-change';

export function getBionicReading(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setBionicReading(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent<boolean>(EVENT_NAME, { detail: enabled }));
}

export function useBionicReading(): boolean {
  const [enabled, setEnabled] = useState<boolean>(getBionicReading);

  useEffect(() => {
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      setEnabled(Boolean(detail));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setEnabled(e.newValue === '1');
      }
    };
    window.addEventListener(EVENT_NAME, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVENT_NAME, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return enabled;
}

const WORD_SPLIT_RE = /([\p{L}0-9]+(?:['’][\p{L}]+)*)/gu;
const HAS_LETTER_RE = /\p{L}/u;

function fixationLength(len: number): number {
  if (len <= 1) return 1;
  if (len === 2) return 1;
  if (len <= 5) return 2;
  return Math.ceil(len * 0.44);
}

interface Props {
  text: string;
  force?: boolean;
}

export function BionicText({ text, force = false }: Props) {
  const enabled = useBionicReading();
  const active = force || enabled;

  const rendered = useMemo(() => {
    if (!active || !text) return text;
    const parts = text.split(WORD_SPLIT_RE);
    return parts.map((part, idx) => {
      if (!part) return null;
      // Split keeps captured groups at odd indices
      if (idx % 2 === 1 && HAS_LETTER_RE.test(part)) {
        const chars = Array.from(part);
        const cut = fixationLength(chars.length);
        const lead = chars.slice(0, cut).join('');
        const tail = chars.slice(cut).join('');
        return (
          <span key={idx}>
            <b className="bionic-lead">{lead}</b>
            {tail ? <span className="bionic-tail">{tail}</span> : null}
          </span>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  }, [active, text]);

  if (!active || !text) return <>{text}</>;
  return <span className="bionic-text">{rendered}</span>;
}
