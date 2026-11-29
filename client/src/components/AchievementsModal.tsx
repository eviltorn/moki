import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Flame, Pin, Trophy, X } from 'lucide-react';
import { api } from '../api';
import { haptic } from '../telegram';
import type { AchievementItem } from '../types';

interface Props {
  onClose: () => void;
}

export function AchievementsModal({ onClose }: Props) {
  const [items, setItems] = useState<AchievementItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [streak, setStreak] = useState(1);
  const [maxStreak, setMaxStreak] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getAchievements()
      .then((res) => {
        if (cancelled) return;
        setItems(res.achievements);
        setStreak(res.visit_streak);
        setMaxStreak(res.max_streak);
        const firstUnlocked = res.achievements.find((a) => a.unlocked) ?? res.achievements[0];
        if (firstUnlocked) setSelectedId(firstUnlocked.id);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Не вдалося завантажити ачівки');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = items.find((a) => a.id === selectedId) ?? items[0] ?? null;
  const unlockedCount = items.filter((a) => a.unlocked).length;
  const pinnedCount = items.filter((a) => a.pinned).length;

  const handleTogglePin = async (item: AchievementItem) => {
    if (!item.unlocked || saving) return;
    haptic('light');
    const currentPinned = items.filter((a) => a.pinned).map((a) => a.id);
    let nextPinned: string[];
    if (item.pinned) {
      nextPinned = currentPinned.filter((id) => id !== item.id);
    } else if (currentPinned.length >= 3) {
      nextPinned = [...currentPinned.slice(1), item.id];
    } else {
      nextPinned = [...currentPinned, item.id];
    }

    setSaving(true);
    try {
      const res = await api.updatePinnedBadges(nextPinned);
      const pinnedSet = new Set(res.pinned_badges);
      setItems((prev) => prev.map((a) => ({ ...a, pinned: pinnedSet.has(a.id) })));
    } catch {
      // Ignore
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
      <motion.div
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        className="w-full max-w-[380px] max-h-[88vh] bg-[#1E1929] text-[#FBF7F2] rounded-[28px] border border-[#FF4F79]/40 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top bar */}
        <div className="px-4 pt-4 pb-2 flex items-center justify-between shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FF4F79]/20 text-[#FF7A99] text-[11px] font-extrabold tracking-wider">
            <Trophy className="w-3.5 h-3.5" />
            АЧІВКИ
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 text-white/80 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Title & progress summary */}
        <div className="px-4 pb-3 text-center space-y-1 shrink-0">
          <h2 className="text-base font-extrabold leading-tight">
            <span className="text-[#FF4F79]">MOKI</span> - твоя творча спільнота
          </h2>
          <p className="text-[11px] text-white/65">
            Знайомся, малюй та виконуй завдання!
          </p>
          <div className="flex items-center justify-center gap-3 pt-1 text-xs font-extrabold">
            <span className="text-[#FF7A99]">
              Здобуто {unlockedCount} / {items.length}
            </span>
            <span className="text-[#F3B76B] inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              {streak} дн. (макс {maxStreak})
            </span>
          </div>
        </div>

        {/* Scrollable 4-column tiles grid */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-3">
          {loading ? (
            <div className="text-center py-12 text-xs text-white/60">Завантаження...</div>
          ) : error ? (
            <div className="text-center py-8 text-xs text-rose-400 font-bold">{error}</div>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {items.map((item) => {
                const isSelected = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      haptic('light');
                      setSelectedId(item.id);
                    }}
                    className={`relative rounded-2xl p-2 flex flex-col items-center justify-center gap-1.5 border transition aspect-square cursor-pointer ${
                      item.unlocked
                        ? 'bg-[#FF4F79]/15 border-[#FF4F79]/55 text-[#FF99B2]'
                        : 'bg-white/[0.04] border-white/10 text-white/45'
                    } ${isSelected ? 'ring-2 ring-white/85 scale-[1.03]' : 'hover:border-white/30'}`}
                  >
                    {item.pinned && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#6C53A8] text-white flex items-center justify-center shadow">
                        <Pin className="w-2.5 h-2.5" />
                      </span>
                    )}
                    <img
                      src={item.icon}
                      alt={item.title}
                      className={`w-9 h-9 object-contain ${item.unlocked ? '' : 'grayscale opacity-40'}`}
                    />
                    <span className="text-[9.5px] font-extrabold leading-tight text-center line-clamp-2 w-full">
                      {item.title}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Fixed Bottom Selected Achievement Detail Card */}
        {selected && (
          <div className="p-3.5 pt-2 shrink-0">
            <div className="rounded-2xl bg-[#15111D] border border-white/10 p-3.5 text-center space-y-2">
              <div className="flex items-center justify-center gap-1.5">
                {selected.unlocked && (
                  <img src={selected.badge_icon} alt="" className="w-4 h-4 object-contain" />
                )}
                <h3 className="text-sm font-extrabold text-[#FF7A99]">{selected.title}</h3>
              </div>
              <p className="text-xs text-white/75 leading-snug">{selected.description}</p>

              {selected.unlocked ? (
                <div className="flex items-center justify-center gap-2 pt-0.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Здобуто!
                  </span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleTogglePin(selected)}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                      selected.pinned
                        ? 'bg-[#6C53A8] text-white'
                        : 'bg-white/10 hover:bg-white/15 text-[#D7BFE8]'
                    }`}
                  >
                    <Pin className="w-3 h-3" />
                    {selected.pinned ? `У профілі (${pinnedCount}/3)` : `Закріпити (${pinnedCount}/3)`}
                  </button>
                </div>
              ) : (
                <div className="space-y-1 pt-0.5">
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#8B6FC9] to-[#FF4F79] rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.round((selected.current / Math.max(1, selected.target)) * 100))}%`,
                      }}
                    />
                  </div>
                  <div className="text-[11px] font-extrabold text-white/60">
                    Прогрес: {selected.current} / {selected.target}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
