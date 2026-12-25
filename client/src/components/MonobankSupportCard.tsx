import { useEffect, useRef, useState } from 'react';
import { Check, Coffee, Copy, ExternalLink, X } from 'lucide-react';
import { api } from '../api';
import { SUPPORT_JAR_URL } from '../constants';
import { haptic, openExternalLink } from '../telegram';
import type { User } from '../types';

const HIDE_STORAGE_KEY = 'moki_fund_hidden_until';
const HIDE_DAYS = 7;

export function isFundCardHidden(): boolean {
  try {
    const until = Number(localStorage.getItem(HIDE_STORAGE_KEY) || 0);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

export function hideFundCardForWeek(): void {
  try {
    localStorage.setItem(HIDE_STORAGE_KEY, String(Date.now() + HIDE_DAYS * 24 * 60 * 60 * 1000));
  } catch {
    // Ignore storage errors
  }
}

function getUserHandle(user: User): string {
  const uname = (user.username || '').replace(/^@/, '').trim();
  if (uname) return `@${uname}`;
  if (user.telegram_id) return `id:${user.telegram_id}`;
  return user.display_name || `user#${user.id}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

const DEFAULT_TIERS = [
  {
    amount: 50,
    desc: 'бейджик "Меценат" + унікальний скін профілю (назавжди)',
  },
  {
    amount: 150,
    desc: 'всі попередні нагороди + Преміум-статус на 1 місяць (блог, посилання, челенджі)',
  },
  {
    amount: 500,
    desc: 'всі попередні нагороди + ротація твого арту на головній сторінці Мокі з підписом автора (посиланням на профіль/ТГК автора)',
  },
];

const TIER_STYLES = [
  {
    accent: 'bg-[#FFF5E8] border-[#F3B76B]/60 text-[#7A4B0C]',
    badgeBg: 'bg-[#F3B76B] text-[#2B243A]',
  },
  {
    accent: 'bg-[#F3ECFC] border-[#6C53A8]/45 text-[#4E3B7D]',
    badgeBg: 'bg-[#6C53A8] text-white',
  },
  {
    accent: 'bg-[#FFF0F4] border-[#FF3D77]/45 text-[#9C1B44]',
    badgeBg: 'bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] text-white',
  },
];

interface Props {
  user: User;
  dismissible?: boolean;
  onDismiss?: () => void;
  compact?: boolean;
  showLogo?: boolean;
}

export function MonobankSupportCard({
  user,
  dismissible = false,
  onDismiss,
  compact = false,
  showLogo = false,
}: Props) {
  const [fund, setFund] = useState<{
    fund_current: number;
    fund_goal: number;
    fund_goal_text: string;
    fund_tiers: { amount: number; desc: string }[];
  }>({
    fund_current: 1500,
    fund_goal: 7000,
    fund_goal_text: 'реклама та сервер Мокі',
    fund_tiers: DEFAULT_TIERS,
  });
  const [copiedOnly, setCopiedOnly] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getFundProgress()
      .then((res) => {
        if (active && res) {
          setFund({
            fund_current: res.fund_current,
            fund_goal: res.fund_goal,
            fund_goal_text: res.fund_goal_text || 'реклама та сервер Мокі',
            fund_tiers: res.fund_tiers && res.fund_tiers.length > 0 ? res.fund_tiers : DEFAULT_TIERS,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handle = getUserHandle(user);
  const pct = Math.min(100, Math.max(0, Math.round((fund.fund_current / Math.max(1, fund.fund_goal)) * 100)));

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  };

  const handleCopyOnly = async () => {
    haptic('light');
    await copyText(handle);
    setCopiedOnly(true);
    showToast(`${handle} скопійовано - встав у коментар до банки`);
    window.setTimeout(() => setCopiedOnly(false), 1800);
  };

  const handleTierClick = async (amount: number) => {
    haptic('medium');
    await copyText(handle);
    showToast(`${handle} скопійовано - встав у коментар до банки`);
    const url = `${SUPPORT_JAR_URL}?a=${amount}`;
    window.setTimeout(() => {
      openExternalLink(url);
    }, 300);
  };

  const handleDismiss = () => {
    haptic('light');
    hideFundCardForWeek();
    onDismiss?.();
  };

  return (
    <div
      className={`relative w-full rounded-2xl bg-white border border-[#E4DAD0] text-left space-y-2.5 ${
        compact ? 'p-3' : 'p-3.5'
      }`}
    >
      {/* Optional MOKI Logo in card header */}
      {showLogo && (
        <div className="flex justify-center pt-0.5 pb-1">
          <img
            src="/moki_logo_big.svg"
            alt="MOKI"
            className="h-8 object-contain"
            loading="lazy"
            decoding="async"
          />
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <Coffee className="w-4 h-4 text-[#FF5468] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-[#2B243A] leading-tight">
              Підтримка проєкту Мокі (Monobank)
            </div>
            <div className="text-[11px] text-[#6F6680] mt-0.5">
              Ціль: {fund.fund_goal_text}
            </div>
          </div>
        </div>
        {dismissible && (
          <button
            type="button"
            onClick={handleDismiss}
            title="Приховати на 7 днів"
            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-[#F5EFE9] text-[#6F6680] hover:text-[#2B243A] text-[10px] font-bold cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
            <span>Приховати</span>
          </button>
        )}
      </div>

      {/* Dynamic Progress Bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] font-extrabold text-[#2B243A]">
          <span>
            {fund.fund_current.toLocaleString('uk-UA')} / {fund.fund_goal.toLocaleString('uk-UA')} грн
          </span>
          <span className="text-[#6C53A8]">{pct}%</span>
        </div>
        <div className="w-full h-2 rounded-full bg-[#EDE6F7] overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#6C53A8] to-[#FF3D77] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Support Tiers */}
      <div className="space-y-1.5">
        {fund.fund_tiers.map((tier, idx) => {
          const st = TIER_STYLES[idx % TIER_STYLES.length];
          return (
            <button
              key={`${tier.amount}-${idx}`}
              type="button"
              onClick={() => handleTierClick(tier.amount)}
              className={`w-full rounded-xl border px-2.5 py-2 flex items-center gap-2 text-left transition active:scale-[0.99] cursor-pointer ${st.accent}`}
            >
              <span className={`px-2 py-1 rounded-lg text-[11px] font-extrabold shrink-0 ${st.badgeBg}`}>
                {tier.amount} ₴
              </span>
              {idx === 0 && (
                <img
                  src="/badges/badge_mecenat.svg"
                  alt="Меценат"
                  className="w-6 h-6 object-contain shrink-0"
                  loading="lazy"
                  decoding="async"
                />
              )}
              <span className="text-[11px] font-semibold leading-snug flex-1 min-w-0">{tier.desc}</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
            </button>
          );
        })}
      </div>

      {/* Mandatory handle reminder + copy button */}
      <div className="rounded-xl bg-[#FBF7F2] border border-[#E4DAD0] p-2.5 space-y-2">
        <p className="text-[11px] font-bold text-[#2B243A] leading-snug">
          Обов'язково вкажи свій <span className="text-[#6C53A8]">{handle}</span> у коментарі до банки, щоб ми бачили, кому видати нагороду.
        </p>
        <button
          type="button"
          onClick={handleCopyOnly}
          className="w-full py-1.5 px-3 rounded-lg bg-[#2B243A] hover:bg-[#3A314F] text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition active:scale-[0.98]"
        >
          {copiedOnly ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5 text-[#F3B76B]" />}
          <span>{copiedOnly ? `Скопійовано: ${handle}` : `Скопіювати мій ${handle}`}</span>
        </button>
      </div>

      {/* Inline Toast */}
      {toastMsg && (
        <div className="px-3 py-1.5 rounded-xl bg-[#2B243A] text-[#FBF7F2] text-[11px] font-bold text-center">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
