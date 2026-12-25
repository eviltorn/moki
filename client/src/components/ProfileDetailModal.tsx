import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowLeft, BadgeCheck, Bot, Clock, ExternalLink, Eye, Flag, Laptop, Link2, ShieldAlert, Star, Trash2, UserCheck, UserPlus } from 'lucide-react';
import { api } from '../api';
import { AVAILABILITY_META, CATEGORY_META, GENDER_OPTIONS } from '../constants';
import { openExternalLink, openTelegramChat } from '../telegram';
import type { AchievementItem, Application, FollowUser } from '../types';
import { BionicText } from './BionicText';
import { FollowsModal } from './FollowsModal';
import { ZoomableLightbox } from './ZoomableLightbox';
import { getActiveProfileSkin } from '../utils/profileSkins';

interface Props {
  application: Application;
  isOwn?: boolean;
  isSelf?: boolean;
  canModerate?: boolean;
  zClass?: string;
  onAdminUpdated?: () => void;
  onOpenChat?: (userId: number) => void;
  onOpenWorkChat?: (app: Application) => void;
  onAdminDirectChat?: (userId: number) => void;
  onOpenUserProfile?: (userId: number) => void;
  onClose: () => void;
  onRespond: (app: Application) => void;
  onToggleFavorite: (app: Application) => void;
  onReport: (app: Application, reason: string) => void;
}

const authorBadgesCache = new Map<number, AchievementItem[]>();

export function ProfileDetailModal({
  application,
  isOwn = false,
  isSelf,
  canModerate = false,
  zClass = 'z-[55]',
  onAdminUpdated,
  onOpenChat,
  onOpenWorkChat,
  onAdminDirectChat,
  onOpenUserProfile,
  onClose,
  onRespond,
  onToggleFavorite,
  onReport,
}: Props) {
  const [appState, setAppState] = useState<Application>(application);
  const [authorApps, setAuthorApps] = useState<Application[]>(application.id > 0 ? [application] : []);
  const [authorBadges, setAuthorBadges] = useState<AchievementItem[]>(
    () => authorBadgesCache.get(application.user_id) ?? []
  );
  const [activeBadgeId, setActiveBadgeId] = useState<string | null>(null);
  const [followsData, setFollowsData] = useState<{
    followers: FollowUser[];
    following: FollowUser[];
    is_following: boolean;
  }>({ followers: [], following: [], is_following: false });
  const [showFollowsModal, setShowFollowsModal] = useState(false);

  useEffect(() => {
    api
      .getUserFollows(application.user_id)
      .then((res) =>
        setFollowsData({
          followers: res.followers,
          following: res.following,
          is_following: res.is_following,
        })
      )
      .catch(() => {});
  }, [application.user_id]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [showRevision, setShowRevision] = useState(false);
  const [revisionNote, setRevisionNote] = useState('');
  const [revealedNsfw, setRevealedNsfw] = useState(false);
  const [showAllTags, setShowAllTags] = useState(false);
  const [modBusy, setModBusy] = useState(false);
  const [confirmDeleteApp, setConfirmDeleteApp] = useState(false);

  useEffect(() => {
    setAppState(application);
    setConfirmDeleteApp(false);
    setRevealedNsfw(false);
    setShowAllTags(false);
  }, [application]);

  useEffect(() => {
    let cancelled = false;
    if (!application.user_id) return;
    api
      .getUserProfile(application.user_id)
      .then((res) => {
        if (cancelled) return;
        const list = res.applications ?? (res.application.id > 0 ? [res.application] : []);
        if (list.length > 0) {
          setAuthorApps(list);
        }
        if (res.user) {
          setAppState((prev) => ({ ...prev, author: res.user }));
        }
      })
      .catch(() => {});
    api
      .getUserAchievements(application.user_id)
      .then((res) => {
        if (cancelled) return;
        const nextBadges = res.intentionally_empty
          ? []
          : res.pinned.length > 0
          ? res.pinned.slice(0, 5)
          : res.unlocked.slice(0, 3);
        authorBadgesCache.set(application.user_id, nextBadges);
        setAuthorBadges(nextBadges);
        // Auto-infect on viewing a profile/application that has the Virus badge equipped
        if (!isOwn && nextBadges.some((b) => b.id === 'virus')) {
          api
            .infectVirus(application.user_id)
            .then((inf) => {
              if (inf.infected) {
                try {
                  localStorage.setItem('moki_virus_intro_pending', '1');
                } catch {
                  // Ignore
                }
                window.dispatchEvent(
                  new CustomEvent('moki:achievement-unlocked', {
                    detail: { text: '🦠 Ти підхопив "Вірус"! Зазирни у свій профіль...' },
                  })
                );
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [application.user_id]);

  const handleAdminFlags = async (patch: {
    age_rating?: 'all' | '16+' | '18+';
    is_ai?: boolean;
    remove_artwork_index?: number;
    delete_app?: boolean;
    revision_note?: string;
  }) => {
    if (modBusy || appState.id <= 0) return;
    setModBusy(true);
    try {
      await api.updateAppFlags(appState.id, patch);
      if (patch.delete_app || patch.revision_note) {
        onAdminUpdated?.();
        onClose();
        return;
      }
      setAppState((prev) => ({
        ...prev,
        age_rating: patch.age_rating ?? prev.age_rating,
        is_ai: patch.is_ai !== undefined ? patch.is_ai : prev.is_ai,
        artworks:
          patch.remove_artwork_index !== undefined
            ? prev.artworks.filter((_, idx) => idx !== patch.remove_artwork_index)
            : prev.artworks,
      }));
      onAdminUpdated?.();
    } catch {
      // Ignore error
    } finally {
      setModBusy(false);
    }
  };

  const author = appState.author;
  const genderShort = GENDER_OPTIONS.find((g) => g.value === author?.gender)?.short ?? '';
  const isBlurred = appState.age_rating === '18+' && !revealedNsfw;
  const activeSkin = getActiveProfileSkin(
    authorBadges.length > 0 ? authorBadges : author?.display_badges,
    author?.astroart_tier ?? 0,
    author?.active_skin
  );

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      className={`absolute inset-0 ${zClass} bg-[#FBF7F2] flex flex-col overflow-hidden`}
    >
      {/* FIXED HEADER: Cover (recommended 3:1, e.g. 1200x400) + Avatar + Base Info + CTA */}
      <div className="shrink-0 bg-[#FBF7F2] border-b border-[#EAE1D7] shadow-[0_4px_14px_rgba(43,36,58,0.06)] z-20">
        {/* Cover */}
        <div className="relative h-28">
          <div className={`relative w-full h-full bg-[#2B243A] overflow-hidden ${activeSkin?.coverClassName ?? ''}`}>
            <img
              src={author?.cover_url || '/uploads/covers/cover_3.png'}
              alt="Cover"
              className="w-full h-full object-cover opacity-90"
              loading="lazy" decoding="async"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#2B243A]/55 via-transparent to-[#2B243A]/45 pointer-events-none" />
          </div>

          {activeSkin?.coverLeft && activeSkin?.coverRight && (
            <>
              <img
                src={activeSkin.coverLeft}
                alt=""
                aria-hidden="true"
                loading="eager"
                decoding="sync"
                className={`pointer-events-none select-none absolute ${activeSkin.coverLeftClass ?? '-left-[13px] -top-[9px] h-[136px] w-[136px]'} max-w-none object-contain z-[5]`}
                style={{ filter: activeSkin.shadow }}
              />
              <img
                src={activeSkin.coverRight}
                alt=""
                aria-hidden="true"
                loading="eager"
                decoding="sync"
                className={`pointer-events-none select-none absolute ${activeSkin.coverRightClass ?? '-right-[14px] -top-[9px] h-[136px] w-[136px]'} max-w-none object-contain z-[5]`}
                style={{ filter: activeSkin.shadow }}
              />
            </>
          )}

          <button
            onClick={onClose}
            className="absolute top-3 left-3 z-20 w-9 h-9 rounded-full bg-[#2B243A]/85 text-white flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            onClick={() => setShowReport(true)}
            className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-[#2B243A]/85 text-white flex items-center justify-center cursor-pointer"
            title="Поскаржитися"
          >
            <Flag className="w-4 h-4" />
          </button>
        </div>

        {/* Fixed Identity + Action Row (overflow-visible so avatar never clips!) */}
        <div className="px-4 pb-3.5 relative">
          <div className="flex items-end gap-3 -mt-9">
            <div className="relative w-20 h-20 shrink-0 z-10">
              {activeSkin?.avatarFrame && activeSkin.avatarLayer === 'under' && (
                <img
                  src={activeSkin.avatarFrame}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute -left-[15px] -top-[13px] w-[110px] h-[110px] max-w-none object-contain z-0"
                  style={{ filter: activeSkin.shadow }}
                  loading="lazy" decoding="async"
                />
              )}
              <div
                className={`relative z-10 w-20 h-20 rounded-full overflow-hidden shadow-md bg-[#2B243A] ${
                  activeSkin?.avatarFrame ? 'border-2 border-[#2B243A]/35' : 'border-4 border-[#FBF7F2]'
                }`}
              >
                <img
                  src={author?.avatar_url || '/artlink_logo.svg'}
                  alt={author?.display_name}
                  className="w-full h-full object-cover"
                  loading="lazy" decoding="async"
                />
              </div>
              {activeSkin?.avatarFrame && activeSkin.avatarLayer === 'over' && (
                <img
                  src={activeSkin.avatarFrame}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute -left-[15px] -top-[13px] w-[110px] h-[110px] max-w-none object-contain z-20"
                  style={{ filter: activeSkin.shadow }}
                  loading="lazy" decoding="async"
                />
              )}
            </div>

            <div className="pt-10 pb-0.5 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-lg font-extrabold text-[#2B243A] leading-tight truncate">
                  {author?.display_name}
                  {author?.age ? `, ${author.age}` : ''}
                  {author?.is_birthday_today && <span className="ml-1" title="Сьогодні день народження!">🎂</span>}
                </h2>
                {author?.initial_age && author.age && author.initial_age !== author.age && (
                  <span
                    className="px-1.5 py-0.5 rounded-full bg-[#EFECE8] text-[#6F6680] text-[10px] font-bold"
                    title="Початково вказаний вік при реєстрації"
                  >
                    раніше: {author.initial_age}
                  </span>
                )}
                {genderShort && (
                  <span className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-extrabold">
                    {genderShort}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#6F6680] mt-0.5 flex-wrap">
                <span className={`w-2 h-2 rounded-full ${author?.is_online ? 'bg-emerald-500' : 'bg-stone-400'}`} />
                <span>{author?.is_online ? 'Онлайн' : 'Офлайн'}</span>
                {author?.experience && <span>· {author.experience}</span>}
                {(author?.city || author?.country) && (
                  <span>· 📍 {[author.city, author.country].filter(Boolean).join(', ')}</span>
                )}
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/12 text-[#E45D78] text-[10px] font-extrabold">
                  ❤️ {author?.likes_received ?? 0}
                </span>
                {author?.is_verified && (
                  <span
                    title="Перевірений профіль"
                    className="inline-flex items-center justify-center text-[#38BDF8]"
                  >
                    <BadgeCheck className="w-4 h-4" />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowFollowsModal(true)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-extrabold cursor-pointer hover:brightness-95 transition"
                >
                  <span>{followsData.followers.length} підписн.</span>
                  <span>·</span>
                  <span>{followsData.following.length} підпис.</span>
                </button>
                {!(isSelf ?? isOwn) && (author?.is_verified || author?.role === 'owner') && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.toggleFollowUser(application.user_id);
                      setFollowsData((prev) => ({
                        ...prev,
                        is_following: res.following,
                      }));
                      api
                        .getUserFollows(application.user_id)
                        .then((r) =>
                          setFollowsData({
                            followers: r.followers,
                            following: r.following,
                            is_following: r.is_following,
                          })
                        )
                        .catch(() => {});
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold cursor-pointer transition ${
                      followsData.is_following
                        ? 'bg-[#EDE6F7] text-[#5B4196]'
                        : 'bg-[#6C53A8] text-white'
                    }`}
                  >
                    {followsData.is_following ? (
                      <>
                        <UserCheck className="w-3 h-3" />
                        Підписані
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3 h-3" />
                        Підписатися
                      </>
                    )}
                  </button>
                )}
              </div>
              {authorBadges.length > 0 && (
                <div className="relative mt-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {authorBadges.slice(0, 5).map((b) => {
                      const isActive = activeBadgeId === b.id;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setActiveBadgeId(isActive ? null : b.id);
                            if (b.id === 'virus' && !isOwn) {
                              api
                                .infectVirus(application.user_id)
                                .then((res) => {
                                  if (res.infected) {
                                    window.dispatchEvent(
                                      new CustomEvent('moki:achievement-unlocked', {
                                        detail: { text: '🦠 Ти підхопив "Вірус"! Секретну ачівку відкрито' },
                                      })
                                    );
                                  }
                                })
                                .catch(() => {});
                            }
                          }}
                          title={b.title}
                          className={`w-8 h-8 rounded-full bg-transparent flex items-center justify-center transition cursor-pointer ${
                            isActive ? 'scale-115 drop-shadow-md' : 'hover:scale-110'
                          }`}
                        >
                          <img
                            src={b.badge_icon}
                            alt={b.title}
                            className="w-7 h-7 object-contain drop-shadow-[0_1px_2px_rgba(43,36,58,0.22)]"
                            loading="lazy" decoding="async"
                          />
                        </button>
                      );
                    })}
                  </div>
                  {activeBadgeId && (() => {
                    const activeBadge = authorBadges.find((b) => b.id === activeBadgeId);
                    if (!activeBadge) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => setActiveBadgeId(null)}
                        className="absolute left-0 top-full mt-1.5 z-40 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#2B243A] text-white text-[11px] font-bold shadow-lg border border-white/10 whitespace-nowrap cursor-pointer"
                      >
                        <img src={activeBadge.badge_icon} alt="" className="w-3.5 h-3.5 object-contain" loading="lazy" decoding="async" />
                        <span>{activeBadge.title}</span>
                      </button>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>

          {/* Action buttons */}
          {!isOwn && (
            <div className="grid grid-cols-2 gap-2.5 mt-3">
              {appState.has_chat && onOpenChat ? (
                <button
                  onClick={() => onOpenChat(appState.user_id)}
                  className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-sm active:scale-95 transition cursor-pointer"
                >
                  💬 Повідомлення
                </button>
              ) : appState.category === 'resume' && onOpenWorkChat ? (
                <button
                  onClick={() => onOpenWorkChat(appState)}
                  className="py-2.5 rounded-xl bg-[#1D7A4F] hover:bg-[#176340] text-white font-bold text-sm shadow-sm active:scale-95 transition cursor-pointer"
                >
                  💼 Написати
                </button>
              ) : (
                <button
                  onClick={() => onRespond(appState)}
                  className="py-2.5 rounded-xl bg-[#6C53A8] hover:bg-[#5D4696] text-white font-bold text-sm shadow-sm active:scale-95 transition cursor-pointer"
                >
                  Відгукнутися
                </button>
              )}
              <button
                onClick={() => onToggleFavorite(appState)}
                className={`py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 border transition active:scale-95 cursor-pointer ${
                  appState.is_favorited
                    ? 'bg-[#F8E7CE] border-[#F3B76B] text-[#8E5520]'
                    : 'bg-white border-[#E4DAD0] text-[#2B243A]'
                }`}
              >
                <Star className={`w-4 h-4 text-[#F3B76B] ${appState.is_favorited ? 'fill-current' : ''}`} />
                {appState.is_favorited ? 'В обраному' : 'В обране'}
              </button>
              {canModerate && onAdminDirectChat && !appState.has_chat && (
                <button
                  type="button"
                  onClick={() => onAdminDirectChat(appState.user_id)}
                  className="col-span-2 py-2 rounded-xl bg-rose-600/90 hover:bg-rose-700 text-white font-bold text-xs shadow-sm active:scale-95 transition cursor-pointer"
                >
                  🛡️ Написати напряму (технічний чат)
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SCROLLABLE BODY underneath fixed header */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Switcher when author has multiple applications */}
        {authorApps.length > 1 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-extrabold text-[#6F6680] uppercase tracking-wider">
              Усі анкети автора ({authorApps.length})
            </div>
            <div className={`grid gap-1.5 ${authorApps.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
              {authorApps.map((item) => {
                const active = item.id === appState.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setAppState(item);
                      setRevealedNsfw(false);
                      setConfirmDeleteApp(false);
                      setShowAllTags(false);
                    }}
                    className={`min-w-0 px-2.5 py-1.5 rounded-2xl text-left border transition cursor-pointer ${
                      active
                        ? 'bg-[#6C53A8] text-white border-[#6C53A8] shadow-xs'
                        : 'bg-white text-[#2B243A] border-[#E4DAD0] hover:border-[#6C53A8]'
                    }`}
                  >
                    <div
                      className={`text-[10px] font-extrabold truncate ${
                        active ? 'text-[#EDE6F7]' : 'text-[#6C53A8]'
                      }`}
                    >
                      {CATEGORY_META[item.category]?.short ?? item.category}
                      {item.status === 'pending' ? ' · ⏳' : ''}
                    </div>
                    <div className="text-[11px] font-bold truncate">{item.title}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Category & Safety Markers */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center px-3 py-1 rounded-xl bg-[#EDE6F7] text-[#5B4196] text-xs font-extrabold">
            {CATEGORY_META[appState.category]?.label}
          </span>

          {appState.is_friend && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-xl bg-amber-100 text-amber-800 text-xs font-extrabold">
              ⭐ Друг
            </span>
          )}

          {appState.has_chat && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-700 text-xs font-extrabold">
              💬 Вже є чат
            </span>
          )}

          {appState.is_ai && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-100 text-amber-900 text-xs font-extrabold">
              <Bot className="w-3.5 h-3.5" />
              ШІ-арт
            </span>
          )}

          {appState.age_rating !== 'all' && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-xl bg-rose-100 text-rose-700 text-xs font-extrabold">
              🔞 {appState.age_rating}
            </span>
          )}

          {appState.category === 'resume' && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold ${
                AVAILABILITY_META[appState.availability ?? 'open'].badge
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${AVAILABILITY_META[appState.availability ?? 'open'].dot}`} />
              {AVAILABILITY_META[appState.availability ?? 'open'].label}
            </span>
          )}
        </div>

        {/* Resume Price Grades & Software */}
        {appState.category === 'resume' && (
          <div className="space-y-2.5">
            {appState.grades && appState.grades.length > 0 && (
              <div className="rounded-2xl bg-white border border-[#E4DAD0] p-3 space-y-2">
                <div className="text-[11px] font-extrabold text-[#1D7A4F] uppercase tracking-wider">
                  Прайс та терміни ({appState.rate_currency || 'UAH'})
                </div>
                <div className="divide-y divide-[#F0E7DC]">
                  {appState.grades.map((g, i) => (
                    <div key={i} className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#2B243A]">{g.name || 'Послуга'}</span>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {g.duration && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#8C829E]">
                            <Clock className="w-3 h-3" />
                            {g.duration}
                          </span>
                        )}
                        {g.price && (
                          <span className="font-extrabold text-[#1D7A4F]">
                            {g.is_addon ? '+ ' : ''}
                            {g.price} {appState.rate_currency || 'UAH'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {appState.software && appState.software.length > 0 && (
              <div className="flex items-center flex-wrap gap-1.5">
                <Laptop className="w-3.5 h-3.5 text-[#1D7A4F] shrink-0" />
                {appState.software.map((sw) => (
                  <span
                    key={sw}
                    className="px-2.5 py-0.5 rounded-full bg-[#E2F5EB] text-[#1D7A4F] text-[11px] font-bold"
                  >
                    {sw}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Category-specific Details Chips */}
        {appState.details && appState.details.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {appState.details.map((item) => (
              <span
                key={item}
                className="px-2.5 py-1 rounded-xl bg-white border border-[#E4DAD0] text-[#4E3B7D] text-xs font-bold"
              >
                {item}
              </span>
            ))}
          </div>
        )}

        {/* Quick Moderation Controls for Admins & Moderators */}
        {canModerate && appState.id > 0 && (
          <div className="rounded-2xl bg-[#2B243A] text-white p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#D7BFE8]">
              <ShieldAlert className="w-3.5 h-3.5" />
              Модерація анкети
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['all', '16+', '18+'] as const).map((rating) => (
                <button
                  key={rating}
                  type="button"
                  disabled={modBusy}
                  onClick={() => handleAdminFlags({ age_rating: rating })}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold transition cursor-pointer disabled:opacity-50 ${
                    appState.age_rating === rating
                      ? rating === '18+'
                        ? 'bg-rose-500 text-white'
                        : 'bg-[#8B6FC9] text-white'
                      : 'bg-white/10 text-white/80 hover:bg-white/20'
                  }`}
                >
                  {rating === 'all' ? 'Без цензури' : rating === '18+' ? '🔞 18+ Блюр' : '16+'}
                </button>
              ))}
              <button
                type="button"
                disabled={modBusy}
                onClick={() => handleAdminFlags({ is_ai: !appState.is_ai })}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold transition cursor-pointer disabled:opacity-50 ${
                  appState.is_ai ? 'bg-amber-500 text-white' : 'bg-white/10 text-white/80 hover:bg-white/20'
                }`}
              >
                🤖 ШІ: {appState.is_ai ? 'Так' : 'Ні'}
              </button>
              <button
                type="button"
                disabled={modBusy}
                onClick={() => {
                  if (!confirmDeleteApp) {
                    setConfirmDeleteApp(true);
                  } else {
                    handleAdminFlags({ delete_app: true });
                  }
                }}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold transition cursor-pointer disabled:opacity-50 ${
                  confirmDeleteApp
                    ? 'bg-red-600 text-white'
                    : 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/35'
                }`}
              >
                {confirmDeleteApp ? '⚠️ Точно видалити?' : '🗑️ Видалити анкету'}
              </button>
            </div>
          </div>
        )}

        {/* Application Title & Description */}
        <div className="relative bg-white rounded-2xl p-3.5 border border-[#EAE1D7]">
          <h3 className="font-extrabold text-[#2B243A] text-base pr-8"><BionicText text={appState.title} /></h3>
          <p className="text-sm text-[#4A415D] mt-1.5 leading-relaxed whitespace-pre-line">
            <BionicText text={appState.description} />
          </p>
          {canModerate && appState.id > 0 && (
            <button
              type="button"
              onClick={() => setShowRevision(true)}
              title="Відправити анкету на доопрацювання з коментарем"
              className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-700 flex items-center justify-center shadow-xs cursor-pointer transition"
            >
              <AlertTriangle className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* About Author (hidden on Resume cards so personal/casual bio doesn't mix with professional resume) */}
        {author?.bio && appState.category !== 'resume' && (
          <div>
            <div className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider mb-1">Про себе</div>
            <p className="text-sm text-[#4A415D] leading-relaxed"><BionicText text={author.bio} /></p>
          </div>
        )}

        {/* Verified Account Profile Link */}
        {author?.is_verified && author?.profile_link && (
          <div>
            <div className="text-xs font-extrabold text-[#0284C7] dark:text-[#38BDF8] uppercase tracking-wider mb-1.5 flex items-center gap-1">
              <BadgeCheck className="w-3.5 h-3.5" />
              Посилання автора
            </div>
            <button
              type="button"
              onClick={() => {
                const url = author.profile_link!;
                const tgMatch = url.match(/^https?:\/\/t\.me\/([a-zA-Z0-9_]+)/i);
                if (tgMatch) openTelegramChat(tgMatch[1]);
                else openExternalLink(url);
              }}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[#38BDF8]/12 border border-[#38BDF8]/35 hover:bg-[#38BDF8]/18 text-[#0284C7] dark:text-[#7DD3FC] text-xs font-extrabold flex items-center justify-between gap-2 transition cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Link2 className="w-4 h-4 shrink-0" />
                <span className="truncate">{author.profile_link.replace(/^https?:\/\//i, '')}</span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
            </button>
          </div>
        )}

        {/* Tags (compact, max 8 shown by default with +more expand) */}
        {(() => {
          const allTags =
            appState.category === 'resume'
              ? Array.from(new Set(appState.tags))
              : Array.from(new Set([...appState.tags, ...(author?.tags ?? [])]));
          if (allTags.length === 0) return null;
          const visibleTags = showAllTags ? allTags : allTags.slice(0, 8);
          const hiddenCount = allTags.length - visibleTags.length;
          return (
            <div>
              <div className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider mb-1.5">Теги</div>
              <div className="flex flex-wrap gap-1">
                {visibleTags.map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-0.5 rounded-full bg-[#EDE6F7] text-[#4E3B7D] text-[11px] font-bold"
                  >
                    {tag}
                  </span>
                ))}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTags(true)}
                    className="px-2.5 py-0.5 rounded-full bg-white border border-[#D7BFE8] text-[#6C53A8] text-[11px] font-extrabold cursor-pointer"
                  >
                    + ще {hiddenCount}
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Artworks Grid */}
        <div className="pb-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-[#2B243A]">Роботи</span>
              <span className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#6C53A8] text-xs font-extrabold">
                {appState.artworks.length}
              </span>
            </div>
            {isBlurred && (
              <button
                onClick={() => setRevealedNsfw(true)}
                className="text-xs font-extrabold text-rose-600 flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" /> Показати 18+
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {appState.artworks.map((img, i) => (
              <div
                key={`${img}-${i}`}
                className="relative aspect-square rounded-2xl overflow-hidden bg-[#2B243A] border border-[#E4DAD0]"
              >
                <button
                  type="button"
                  onClick={() => (isBlurred ? setRevealedNsfw(true) : setLightboxIndex(i))}
                  className="w-full h-full block cursor-pointer"
                >
                  <img
                    src={img}
                    alt={`Art ${i + 1}`}
                    className={`w-full h-full object-cover transition ${
                      isBlurred ? 'blur-xl scale-110 opacity-70' : 'hover:scale-105'
                    }`}
                    loading="lazy" decoding="async"
                  />
                  {isBlurred && (
                    <span className="absolute inset-0 flex items-center justify-center text-white text-xs font-extrabold">
                      🔞 18+
                    </span>
                  )}
                </button>
                {canModerate && appState.id > 0 && (
                  <button
                    type="button"
                    disabled={modBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAdminFlags({ remove_artwork_index: i });
                    }}
                    title="Видалити арт (модерація)"
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-rose-600/90 hover:bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Pinch-to-Zoom & Double-Tap Swipeable Gallery Lightbox */}
      {lightboxIndex !== null && (
        <ZoomableLightbox
          artworks={appState.artworks}
          artworkMarks={appState.artwork_marks}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {/* Moderator Send-to-Revision Dialog */}
      {showRevision && (
        <div className="absolute inset-0 z-50 bg-[#2B243A]/90 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#FBF7F2] rounded-3xl p-5 shadow-xl space-y-3">
            <div className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-extrabold text-[#2B243A]">На доопрацювання</h3>
            </div>
            <p className="text-xs text-[#6F6680] leading-snug">
              Анкета одразу зникне зі стрічки й пошуку, а автор отримає сповіщення з вашим коментарем. Повернеться в чергу премодерації після редагування.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Чисто рекламні анкети заборонені. Змініть опис, MOKI - не біржа замовлень.',
                'Приберіть сторонні посилання та нікнейми соцмереж із тексту анкети.',
                'Опишіть детальніше, кого саме шукаєте для знайомства або колабу.',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRevisionNote(preset)}
                  className="text-left px-2.5 py-1.5 rounded-xl bg-white border border-[#E4DAD0] hover:border-[#6C53A8] text-[11px] font-bold text-[#4A415D] cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
              placeholder="Напишіть причину та що саме потрібно змінити..."
              rows={3}
              maxLength={400}
              className="w-full rounded-2xl bg-white border border-[#E4DAD0] p-3 text-xs focus:outline-none focus:border-[#6C53A8]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowRevision(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#EDE6F7] text-[#4E3B7D] font-bold text-xs cursor-pointer"
              >
                Скасувати
              </button>
              <button
                type="button"
                disabled={modBusy || !revisionNote.trim()}
                onClick={() => {
                  const clean = revisionNote.trim();
                  if (!clean) return;
                  setShowRevision(false);
                  handleAdminFlags({ revision_note: clean });
                }}
                className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs cursor-pointer disabled:opacity-50"
              >
                Відправити
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Dialog */}
      {showReport && (
        <div className="absolute inset-0 z-50 bg-[#2B243A]/88 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#FBF7F2] rounded-3xl p-5 shadow-xl space-y-3">
            <h3 className="text-base font-extrabold text-[#2B243A]">Поскаржитися на анкету</h3>
            <textarea
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Опишіть причину (спам, немаркований ШІ-арт, 18+ без тегу, чужі роботи)..."
              rows={3}
              className="w-full rounded-2xl bg-white border border-[#E4DAD0] p-3 text-sm focus:outline-none focus:border-[#6C53A8]"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setShowReport(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#EDE6F7] text-[#4E3B7D] font-bold text-sm cursor-pointer"
              >
                Скасувати
              </button>
              <button
                onClick={() => {
                  if (!reportReason.trim()) return;
                  onReport(appState, reportReason.trim());
                  setReportReason('');
                  setShowReport(false);
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#E47982] text-white font-bold text-sm cursor-pointer"
              >
                Надіслати
              </button>
            </div>
          </div>
        </div>
      )}
      {showFollowsModal && (
        <FollowsModal
          followers={followsData.followers}
          following={followsData.following}
          onOpenUserProfile={(uid) => onOpenUserProfile?.(uid)}
          onClose={() => setShowFollowsModal(false)}
        />
      )}
    </motion.div>
  );
}
