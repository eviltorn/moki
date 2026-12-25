import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Flame, Lock, Palette, Pin, Sparkles, Trophy, X } from 'lucide-react';
import { api } from '../api';
import { haptic } from '../telegram';
import type { AchievementItem } from '../types';
import { SKIN_CATALOG } from '../utils/profileSkins';

interface Props {
  activeSkin?: string;
  onSkinUpdated?: (skinId: string) => void;
  onClose: () => void;
}

export function AchievementsModal({ activeSkin = '', onSkinUpdated, onClose }: Props) {
  const [tab, setTab] = useState<'achieves' | 'skins' | 'stickers'>('achieves');
  const [items, setItems] = useState<AchievementItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSkinId, setSelectedSkinId] = useState<string>(SKIN_CATALOG[0].id);
  const [equippedSkin, setEquippedSkin] = useState<string>(activeSkin);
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
    } else {
      nextPinned = currentPinned.length >= 5 ? [...currentPinned.slice(1), item.id] : [...currentPinned, item.id];
    }

    setSaving(true);
    try {
      const res = await api.updatePinnedBadges(nextPinned);
      if (res.rainbow_unlocked || res.gray_cardinal_unlocked) {
        haptic('heavy');
        const refreshed = await api.getAchievements();
        setItems(refreshed.achievements);
      } else {
        const pinnedSet = new Set(res.pinned_badges);
        setItems((prev) => prev.map((a) => ({ ...a, pinned: pinnedSet.has(a.id) })));
      }
      const toastText = res.rainbow_unlocked
        ? '🌈 Відкрито ачівку "Веселка"!'
        : res.gray_cardinal_unlocked
        ? '👑 Відкрито ачівку "Сірий кардинал"!'
        : undefined;
      window.dispatchEvent(new CustomEvent('moki:achievement-unlocked', { detail: { text: toastText } }));
    } catch {
      // Ignore
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="absolute inset-0 z-50 bg-[#2B243A]/90 flex items-center justify-center p-3">
      <motion.div
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        className="w-full h-full max-w-[380px] max-h-full bg-[#FBF7F2] text-[#2B243A] rounded-[28px] border border-[#6C53A8]/35 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top bar with 3 tabs: Ачівки / Скіни / Стікери */}
        <div className="px-3.5 pt-3.5 pb-1.5 flex items-center justify-between gap-1.5 shrink-0">
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setTab('achieves')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wide cursor-pointer transition ${
                tab === 'achieves' ? 'bg-[#6C53A8] text-white' : 'bg-[#EDE6F7] text-[#5B4196]'
              }`}
            >
              <Trophy className="w-3 h-3" />
              АЧІВКИ
            </button>
            <button
              type="button"
              onClick={() => setTab('skins')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wide cursor-pointer transition ${
                tab === 'skins' ? 'bg-[#6C53A8] text-white' : 'bg-[#EDE6F7] text-[#5B4196]'
              }`}
            >
              <Palette className="w-3 h-3" />
              СКІНИ
            </button>
            <button
              type="button"
              onClick={() => setTab('stickers')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wide cursor-pointer transition ${
                tab === 'stickers' ? 'bg-[#6C53A8] text-white' : 'bg-[#EDE6F7] text-[#5B4196]'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              СТІКЕРИ
            </button>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Title & progress summary */}
        <div className="px-4 pb-2.5 text-center space-y-0.5 shrink-0">
          <h2 className="text-base font-extrabold leading-tight text-[#2B243A]">
            <span className="text-[#6C53A8]">MOKI</span> - твоя творча спільнота
          </h2>
          <p className="text-[11px] text-[#6F6680]">
            {tab === 'achieves'
              ? 'Галерея Досягнень'
              : tab === 'skins'
              ? 'Галерея Скінів'
              : 'Галерея Наліпок'}
          </p>
          {tab === 'achieves' && (
            <div className="flex items-center justify-center gap-3 pt-1 text-xs font-extrabold">
              <span className="text-[#5B4196]">
                Здобуто {unlockedCount} / {items.length}
              </span>
              <span className="text-[#D9822B] inline-flex items-center gap-1">
                <Flame className="w-3.5 h-3.5" />
                {streak} дн. (макс {maxStreak})
              </span>
            </div>
          )}
        </div>

        {/* Scrollable 4-column tiles grid with generous top/side padding so ring never clips */}
        {tab === 'stickers' ? (
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center">
              <Sparkles className="w-7 h-7" />
            </div>
            <div className="text-sm font-extrabold text-[#2B243A]">Колекції наліпок</div>
            <p className="text-xs text-[#6F6680] leading-relaxed">
              Незабаром тут з'являться тематичні колекції наліпок MOKI!
            </p>
          </div>
        ) : tab === 'skins' ? (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 pt-2 pb-2">
              <div className="grid grid-cols-4 gap-2 pt-1 pb-2 px-0.5">
                {SKIN_CATALOG.map((skin) => {
                  const ach = items.find((a) => a.id === skin.id);
                  const unlocked = skin.id === 'astroart' ? Boolean(ach && ach.current >= 3) : Boolean(ach?.unlocked);
                  const isEquipped = equippedSkin === skin.id;
                  const isSelected = selectedSkinId === skin.id;
                  return (
                    <button
                      key={skin.id}
                      type="button"
                      onClick={() => {
                        haptic('light');
                        setSelectedSkinId(skin.id);
                      }}
                      className={`relative rounded-2xl p-1.5 flex flex-col items-center justify-center gap-1 border transition aspect-square cursor-pointer ${
                        unlocked
                          ? 'bg-[#EDE6F7] border-[#6C53A8]/65 text-[#4E3B7D]'
                          : 'bg-white border-[#EAE1D7] text-[#8C829E]'
                      } ${
                        isSelected
                          ? 'ring-2 ring-[#6C53A8] ring-offset-1 ring-offset-transparent scale-[1.03]'
                          : 'hover:border-[#6C53A8]/50'
                      }`}
                    >
                      {isEquipped && (
                        <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                        </span>
                      )}
                      {unlocked ? (
                        <img src={skin.preview} alt={skin.title} className="w-9 h-9 object-contain" loading="lazy" decoding="async" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-[#F3ECE3] text-[#8C829E] flex items-center justify-center">
                          <Lock className="w-4 h-4" />
                        </div>
                      )}
                      <span className="text-[9px] font-extrabold leading-tight text-center line-clamp-2 w-full">
                        {unlocked ? skin.title : '???'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {(() => {
              const skin = SKIN_CATALOG.find((s) => s.id === selectedSkinId) ?? SKIN_CATALOG[0];
              const ach = items.find((a) => a.id === skin.id);
              const unlocked = skin.id === 'astroart' ? Boolean(ach && ach.current >= 3) : Boolean(ach?.unlocked);
              const isEquipped = equippedSkin === skin.id;
              return (
                <div className="px-3.5 pb-3.5 pt-2 shrink-0 border-t border-[#EAE1D7]">
                  <div className="rounded-2xl bg-white border border-[#EAE1D7] p-3 text-center space-y-2">
                    <h3 className="text-sm font-extrabold text-[#5B4196]">
                      {unlocked ? `Скін "${skin.title}"` : 'Секретний скін (???)'}
                    </h3>
                    <p className="text-xs text-[#4A415D] leading-snug">
                      {unlocked
                        ? 'Оформлення шапки та аватарки профілю. Працює незалежно від закріплених бейджів!'
                        : 'Скін розблокується автоматично після отримання відповідної ачівки.'}
                    </p>
                    {unlocked && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={async () => {
                          setSaving(true);
                          const nextSkin = isEquipped ? 'none' : skin.id;
                          try {
                            const res = await api.setMySkin(nextSkin);
                            setEquippedSkin(res.active_skin);
                            onSkinUpdated?.(res.active_skin);
                            haptic('light');
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className={`px-4 py-1.5 rounded-full text-xs font-extrabold cursor-pointer transition disabled:opacity-50 ${
                          isEquipped
                            ? 'bg-rose-500/15 text-rose-600 hover:bg-rose-500/25'
                            : 'bg-[#6C53A8] text-white hover:brightness-110'
                        }`}
                      >
                        {isEquipped ? 'Зняти скін' : 'Одягнути скін'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </>
        ) : (
        <>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 pt-2 pb-2">
          {loading ? (
            <div className="text-center py-12 text-xs text-[#6F6680]">Завантаження...</div>
          ) : error ? (
            <div className="text-center py-8 text-xs text-rose-500 font-bold">{error}</div>
          ) : (
            <div className="grid grid-cols-4 gap-2 pt-1 pb-2 px-0.5">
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
                    className={`relative rounded-2xl p-1.5 flex flex-col items-center justify-center gap-1 border transition aspect-square cursor-pointer ${
                      item.unlocked
                        ? 'bg-[#EDE6F7] border-[#6C53A8]/65 text-[#4E3B7D]'
                        : 'bg-white border-[#EAE1D7] text-[#6F6680]'
                    } ${
                      isSelected
                        ? 'ring-2 ring-[#6C53A8] ring-offset-1 ring-offset-transparent scale-[1.03]'
                        : 'hover:border-[#6C53A8]/50'
                    }`}
                  >
                    {item.pinned && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#6C53A8] text-white flex items-center justify-center shadow">
                        <Pin className="w-2.5 h-2.5" />
                      </span>
                    )}
                    {item.secret && !item.unlocked ? (
                      <div
                        aria-label="Секретна ачівка"
                        className="w-8 h-8 shrink-0 rounded-full bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center font-black text-base opacity-80"
                      >
                        ?
                      </div>
                    ) : (
                      <div
                        aria-label={item.title}
                        className={`w-8 h-8 shrink-0 ${
                          item.unlocked ? 'achieve-icon-unlocked' : 'achieve-icon-locked opacity-60'
                        }`}
                        style={{
                          WebkitMaskImage: `url(${item.icon})`,
                          maskImage: `url(${item.icon})`,
                          WebkitMaskRepeat: 'no-repeat',
                          maskRepeat: 'no-repeat',
                          WebkitMaskPosition: 'center',
                          maskPosition: 'center',
                          WebkitMaskSize: 'contain',
                          maskSize: 'contain',
                        }}
                      />
                    )}
                    <span className="text-[9px] font-extrabold leading-tight text-center line-clamp-2 w-full">
                      {item.secret && !item.unlocked ? '???' : item.title}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Fixed Bottom Selected Achievement Detail Card */}
        {selected && (
          <div className="px-3.5 pb-3.5 pt-2 shrink-0 border-t border-[#EAE1D7]">
            <div className="rounded-2xl bg-white border border-[#EAE1D7] p-3 text-center space-y-1.5">
              <div className="flex items-center justify-center gap-1.5">
                {selected.pinnable !== false && !(selected.secret && !selected.unlocked) && (
                  <img
                    src={selected.badge_icon}
                    alt=""
                    className={`w-5 h-5 object-contain ${selected.unlocked ? '' : 'opacity-60'}`}
                    loading="lazy" decoding="async"
                  />
                )}
                <h3 className="text-sm font-extrabold text-[#5B4196]">{selected.title}</h3>
              </div>
              <p className="text-xs text-[#4A415D] leading-snug">{selected.description}</p>

              {selected.unlocked ? (
                <div className="flex items-center justify-center gap-2 pt-0.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-600">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Здобуто!
                  </span>
                  {selected.pinnable !== false ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleTogglePin(selected)}
                      className={`px-3 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                        selected.pinned
                          ? 'bg-[#6C53A8] text-white'
                          : 'bg-[#EDE6F7] text-[#4E3B7D] hover:brightness-95'
                      }`}
                    >
                      <Pin className="w-3 h-3" />
                      {selected.pinned ? `У профілі (${pinnedCount}/5)` : `Закріпити (${pinnedCount}/5)`}
                    </button>
                  ) : (
                    <span className="text-[10px] font-bold text-[#6F6680]">
                      (не закріплюється як бейдж)
                    </span>
                  )}
                </div>
              ) : selected.secret ? (
                <div className="text-[11px] font-extrabold text-[#6F6680] pt-0.5">
                  Секретне досягнення
                </div>
              ) : (
                <div className="space-y-1 pt-0.5">
                  <div className="w-full h-1.5 rounded-full bg-[#EDE6F7] overflow-hidden">
                    <div
                      className="h-full bg-[#6C53A8] rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.round((selected.current / Math.max(1, selected.target)) * 100))}%`,
                      }}
                    />
                  </div>
                  <div className="text-[11px] font-extrabold text-[#6F6680]">
                    Прогрес: {selected.current} / {selected.target}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        </>
        )}
      </motion.div>
    </div>
  );
}
