import { useEffect, useState } from 'react';
import { Flame, Pin } from 'lucide-react';
import { api } from '../api';
import { haptic } from '../telegram';
import type { AchievementItem } from '../types';

const GROUPS: { key: AchievementItem['category']; label: string }[] = [
  { key: 'streak', label: '🔥 Щоденні візити' },
  { key: 'start', label: '🎨 Старт у MOKI' },
  { key: 'social', label: '💬 Спілкування та друзі' },
  { key: 'challenges', label: '🏆 Арт-челенджі' },
  { key: 'special', label: '✨ Особливі' },
];

export function AchievementsTab({ onPinnedChanged }: { onPinnedChanged?: () => void }) {
  const [items, setItems] = useState<AchievementItem[]>([]);
  const [streak, setStreak] = useState(1);
  const [maxStreak, setMaxStreak] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getAchievements();
      setItems(res.achievements);
      setStreak(res.visit_streak);
      setMaxStreak(res.max_streak);
    } catch {
      // Ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleTogglePin = async (item: AchievementItem) => {
    if (!item.unlocked || saving) return;
    haptic('light');
    const currentPinned = items.filter((a) => a.pinned).map((a) => a.id);
    let nextPinned: string[];
    if (item.pinned) {
      nextPinned = currentPinned.filter((id) => id !== item.id);
    } else {
      if (currentPinned.length >= 3) {
        nextPinned = [...currentPinned.slice(1), item.id];
      } else {
        nextPinned = [...currentPinned, item.id];
      }
    }

    setSaving(true);
    try {
      const res = await api.updatePinnedBadges(nextPinned);
      const pinnedSet = new Set(res.pinned_badges);
      setItems((prev) => prev.map((a) => ({ ...a, pinned: pinnedSet.has(a.id) })));
      onPinnedChanged?.();
    } catch {
      // Ignore
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="text-center py-8 text-xs text-[#6F6680]">Завантаження досягнень...</div>;
  }

  const unlockedCount = items.filter((a) => a.unlocked).length;
  const pinnedCount = items.filter((a) => a.pinned).length;

  return (
    <div className="space-y-4">
      {/* Summary banner */}
      <div className="rounded-2xl bg-[#2B243A] text-[#FBF7F2] p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-extrabold">
              Відкрито {unlockedCount} з {items.length}
            </div>
            <div className="text-[11px] text-white/70">
              Закріплено бейджів у профілі: {pinnedCount}/3
            </div>
          </div>
          <div className="px-2.5 py-1.5 rounded-xl bg-white/10 text-right shrink-0">
            <div className="text-xs font-extrabold text-[#F3B76B] flex items-center gap-1 justify-end">
              <Flame className="w-3.5 h-3.5" /> {streak} дн.
            </div>
            <div className="text-[10px] text-white/60">Рекорд: {maxStreak} дн.</div>
          </div>
        </div>

        <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#8B6FC9] to-[#F3B76B] rounded-full transition-all"
            style={{ width: `${Math.round((unlockedCount / Math.max(1, items.length)) * 100)}%` }}
          />
        </div>

        <p className="text-[10px] text-white/65 leading-snug">
          Натисни на відкриту ачівку, щоб закріпити її бейджем у своєму профілі (до 3 штук).
        </p>
      </div>

      {/* Grouped achievements */}
      {GROUPS.map((group) => {
        const groupItems = items.filter((a) => a.category === group.key);
        if (groupItems.length === 0) return null;
        return (
          <div key={group.key} className="space-y-2">
            <div className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider px-0.5">
              {group.label}
            </div>
            <div className="grid grid-cols-1 gap-2">
              {groupItems.map((item) => {
                const pct = Math.min(100, Math.round((item.current / Math.max(1, item.target)) * 100));
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTogglePin(item)}
                    disabled={!item.unlocked}
                    className={`w-full text-left rounded-2xl p-3 border flex items-center gap-3 transition ${
                      item.pinned
                        ? 'bg-[#F3ECFC] border-[#6C53A8] shadow-xs cursor-pointer'
                        : item.unlocked
                        ? 'bg-white border-[#E4DAD0] hover:border-[#6C53A8]/60 cursor-pointer'
                        : 'bg-white/65 border-[#EAE1D7] opacity-75 cursor-default'
                    }`}
                  >
                    <div
                      className={`relative w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 p-1.5 ${
                        item.unlocked ? 'bg-[#EDE6F7]' : 'bg-[#EFECE8]'
                      }`}
                    >
                      <img
                        src={item.icon}
                        alt={item.title}
                        className={`w-full h-full object-contain ${item.unlocked ? '' : 'grayscale opacity-45'}`}
                        loading="lazy" decoding="async"
                      />
                      {item.unlocked && (
                        <img
                          src={item.badge_icon}
                          alt=""
                          className="w-4 h-4 object-contain absolute -bottom-1 -right-1 drop-shadow"
                          loading="lazy" decoding="async"
                        />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#2B243A] truncate">{item.title}</span>
                        {item.pinned ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#6C53A8] text-white text-[10px] font-extrabold flex items-center gap-0.5 shrink-0">
                            <Pin className="w-2.5 h-2.5" /> У профілі
                          </span>
                        ) : item.unlocked ? (
                          <span className="text-[10px] font-extrabold text-emerald-600 shrink-0">✓ Відкрито</span>
                        ) : (
                          <span className="text-[10px] font-extrabold text-[#6F6680] shrink-0">
                            {item.current}/{item.target}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#5E5470] leading-snug mt-0.5">{item.description}</p>
                      {!item.unlocked && (
                        <div className="w-full h-1.5 rounded-full bg-[#EAE1D7] mt-1.5 overflow-hidden">
                          <div
                            className="h-full bg-[#8B6FC9] rounded-full transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
