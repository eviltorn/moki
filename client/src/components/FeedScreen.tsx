import { useEffect, useRef, useState } from 'react';
import { BionicText } from './BionicText';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from 'framer-motion';
import {
  BadgeCheck,
  BarChart3,
  Bookmark,
  Bot,
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  Puzzle,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import { CATEGORY_META, GENDER_OPTIONS } from '../constants';
import { haptic } from '../telegram';
import type { Application, CommunityPoll, User } from '../types';
import { ChallengesPanel } from './ChallengesPanel';
import { MonobankSupportCard, isFundCardHidden } from './MonobankSupportCard';
import { ResumePanel } from './ResumePanel';

interface Props {
  user: User;
  applications: Application[];
  activeFiltersCount: number;
  activePoll?: CommunityPoll | null;
  showPollCard?: boolean;
  onVotePoll?: (optionIndex: number) => Promise<void>;
  onDismissPoll?: () => void;
  onOpenFilters: () => void;
  onOpenProfile: (app: Application) => void;
  onOpenUserProfile: (userId: number) => void;
  onSkip: (app: Application) => void;
  canUndo?: boolean;
  onUndoSkip?: () => void;
  onToggleFavorite: (app: Application) => void;
  onRespond: (app: Application) => void;
  onOpenWorkChat?: (app: Application) => void;
  onResetSkips: () => void;
  onGoMyProfile: () => void;
  onCreateApp: () => void;
  onCreateResume?: () => void;
  homeMode?: 'feed' | 'challenges' | 'resumes';
  onChangeHomeMode?: (mode: 'feed' | 'challenges' | 'resumes') => void;
  onShareInvite: () => void;
  onOpenFeedback: () => void;
}

export function FeedScreen({
  user,
  applications,
  activeFiltersCount,
  activePoll,
  showPollCard = false,
  onVotePoll,
  onDismissPoll,
  onOpenFilters,
  onOpenProfile,
  onOpenUserProfile,
  onSkip,
  canUndo = false,
  onUndoSkip,
  onToggleFavorite,
  onRespond,
  onOpenWorkChat,
  onResetSkips,
  onGoMyProfile,
  onCreateApp,
  onCreateResume,
  homeMode: controlledHomeMode,
  onChangeHomeMode,
  onShareInvite,
  onOpenFeedback,
}: Props) {
  const [localHomeMode, setLocalHomeMode] = useState<'feed' | 'challenges' | 'resumes'>('feed');
  const homeMode = controlledHomeMode ?? localHomeMode;
  const setHomeMode = (m: 'feed' | 'challenges' | 'resumes') => {
    setLocalHomeMode(m);
    onChangeHomeMode?.(m);
  };
  const [flyDirection, setFlyDirection] = useState<'left' | 'right' | null>(null);
  const swipesSinceFundRef = useRef(0);
  const [showFundCard, setShowFundCard] = useState(false);

  useEffect(() => {
    const onShow = () => setShowFundCard(true);
    window.addEventListener('moki:show-fund', onShow);
    return () => window.removeEventListener('moki:show-fund', onShow);
  }, []);
  const current = applications[0];
  const nextCard = applications[1];

  const countSwipeForFund = () => {
    if (user.is_patron || isFundCardHidden()) return;
    swipesSinceFundRef.current += 1;
    if (swipesSinceFundRef.current >= 25) {
      swipesSinceFundRef.current = 0;
      setShowFundCard(true);
    }
  };

  // Preload upcoming artworks in background so swipes & carousel taps are instant (0ms)
  useEffect(() => {
    const urls: string[] = [];
    if (current?.artworks) urls.push(...current.artworks.slice(0, 4));
    if (nextCard?.artworks?.[0]) urls.push(nextCard.artworks[0]);
    if (applications[2]?.artworks?.[0]) urls.push(applications[2].artworks[0]);
    urls.forEach((src) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  }, [current, nextCard, applications]);

  const triggerSkip = () => {
    if (!current) return;
    haptic('light');
    setFlyDirection('left');
    countSwipeForFund();
    onSkip(current);
  };

  const triggerRespond = () => {
    if (!current) return;
    haptic('medium');
    setFlyDirection('right');
    countSwipeForFund();
    onRespond(current);
  };

  return (
    <div className="flex flex-col h-full bg-[#FBF7F2]">
      {/* Dark plum header */}
      <header className="bg-[#2B243A] text-[#FBF7F2] px-4 py-3 flex items-center justify-between shrink-0">
        <button
          onClick={onGoMyProfile}
          className="w-9 h-9 rounded-full overflow-hidden border-2 border-[#D7BFE8]/60 shrink-0 cursor-pointer"
          title="Мій профіль"
        >
          <img
            src={user.avatar_url || '/artlink_logo.svg'}
            alt={user.display_name}
            className="w-full h-full object-cover"
          />
        </button>

        <div className="flex items-center rounded-full bg-white/10 p-0.5 gap-0.5">
          <button
            onClick={() => {
              haptic('light');
              setHomeMode('feed');
            }}
            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold flex items-center gap-1 transition cursor-pointer ${
              homeMode === 'feed' ? 'bg-[#8B6FC9] text-white shadow-xs' : 'text-white/75 hover:text-white'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            Стрічка
          </button>
          <button
            onClick={() => {
              haptic('light');
              setHomeMode('challenges');
            }}
            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold flex items-center gap-1 transition cursor-pointer ${
              homeMode === 'challenges' ? 'bg-[#F3B76B] text-[#2B243A] shadow-xs' : 'text-white/75 hover:text-white'
            }`}
          >
            <Trophy className="w-3 h-3" />
            Челенджі
          </button>
          <button
            onClick={() => {
              haptic('light');
              setHomeMode('resumes');
            }}
            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold flex items-center gap-1 transition cursor-pointer ${
              homeMode === 'resumes' ? 'bg-[#2BB673] text-white shadow-xs' : 'text-white/75 hover:text-white'
            }`}
          >
            <Briefcase className="w-3 h-3" />
            Резюме
          </button>
        </div>

        <button
          onClick={onOpenFilters}
          className="relative w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center transition cursor-pointer shrink-0"
          title="Фільтри"
        >
          <SlidersHorizontal className="w-4 h-4 text-[#F7E3D4]" />
          {activeFiltersCount > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#E47982] text-[10px] font-extrabold text-white flex items-center justify-center">
              {activeFiltersCount}
            </span>
          )}
        </button>
      </header>

      {homeMode === 'challenges' ? (
        <ChallengesPanel user={user} onOpenUserProfile={onOpenUserProfile} />
      ) : homeMode === 'resumes' ? (
        <div className="flex-1 flex flex-col pt-3 overflow-hidden">
          <ResumePanel
            currentUserId={user.id}
            onOpenResume={onOpenProfile}
            onOpenWorkChat={onOpenWorkChat ?? onRespond}
            onCreateResume={onCreateResume ?? onCreateApp}
          />
        </div>
      ) : (
      /* Main Card Deck Area */
      <div className="flex-1 flex flex-col justify-between px-4 pt-3 pb-3 overflow-hidden">
        <div className="relative flex-1 min-h-0 flex items-center justify-center">
          {/* True 2-card Tinder Stack (next card stays mounted underneath -> zero mount/decode freeze!) */}
          <AnimatePresence initial={false} custom={flyDirection}>
            {showPollCard && activePoll ? (
              <motion.div
                key={`poll-${activePoll.id}`}
                initial={{ opacity: 0, scale: 0.94, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: -12 }}
                className="w-full max-h-[540px] bg-white rounded-[26px] border-2 border-[#6C53A8]/45 shadow-[0_14px_34px_rgba(43,36,58,0.14)] p-5 flex flex-col justify-between gap-4 z-10"
              >
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[11px] font-extrabold tracking-wide">
                    <BarChart3 className="w-3.5 h-3.5" />
                    ОПИТУВАННЯ СПІЛЬНОТИ
                  </div>
                  <h3 className="text-base font-extrabold text-[#2B243A] leading-snug">
                    {activePoll.question}
                  </h3>
                  <p className="text-xs text-[#6F6680]">
                    Твій голос допоможе вирішити, куди розвивати MOKI далі.
                  </p>
                </div>

                <div className="space-y-2">
                  {activePoll.options.map((opt, idx) => {
                    const voted = activePoll.my_vote !== null;
                    const isMine = activePoll.my_vote === idx;
                    const count = activePoll.counts[idx] ?? 0;
                    const pct =
                      activePoll.total_votes > 0 ? Math.round((count / activePoll.total_votes) * 100) : 0;

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          haptic('light');
                          onVotePoll?.(idx);
                        }}
                        className={`relative w-full text-left rounded-2xl p-3 border overflow-hidden transition cursor-pointer ${
                          isMine
                            ? 'border-[#6C53A8] bg-[#F3ECFC]'
                            : 'border-[#E4DAD0] bg-[#FBF7F2] hover:border-[#6C53A8]/60'
                        }`}
                      >
                        {voted && (
                          <div
                            className={`absolute inset-y-0 left-0 transition-all duration-500 ${
                              isMine ? 'bg-[#6C53A8]/20' : 'bg-[#6C53A8]/10'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        )}
                        <div className="relative flex items-center justify-between gap-2 text-xs font-extrabold text-[#2B243A]">
                          <span className="flex items-center gap-1.5">
                            {isMine && <Check className="w-3.5 h-3.5 text-[#6C53A8] shrink-0" />}
                            {opt}
                          </span>
                          {voted && <span className="text-[#5B4196] shrink-0">{pct}%</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-bold text-[#6F6680]">
                    {activePoll.my_vote !== null
                      ? `Усього голосів: ${activePoll.total_votes}`
                      : 'Обери варіант відповіді'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDismissPoll?.()}
                    className={`px-4 py-2 rounded-full text-xs font-extrabold transition cursor-pointer ${
                      activePoll.my_vote !== null
                        ? 'bg-[#6C53A8] text-white shadow-sm'
                        : 'text-[#8C829E] hover:text-[#2B243A]'
                    }`}
                  >
                    {activePoll.my_vote !== null ? 'Продовжити →' : 'Пропустити'}
                  </button>
                </div>
              </motion.div>
            ) : showFundCard ? (
              <motion.div
                key="monobank-fund-card"
                initial={{ opacity: 0, scale: 0.94, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: -12 }}
                className="w-full max-w-[360px] max-h-full overflow-y-auto z-20 space-y-2.5"
              >
                <MonobankSupportCard
                  user={user}
                  dismissible
                  compact
                  showLogo
                  onDismiss={() => setShowFundCard(false)}
                />
                <button
                  type="button"
                  onClick={() => setShowFundCard(false)}
                  className="w-full py-2.5 rounded-full bg-[#6C53A8] text-white text-xs font-extrabold shadow-sm cursor-pointer active:scale-[0.98] transition"
                >
                  Продовжити перегляд анкет →
                </button>
              </motion.div>
            ) : current ? (
              applications
                .slice(0, 2)
                .reverse()
                .map((app) => {
                  const isTop = app.id === current.id;
                  return (
                    <SwipeableLeafCard
                      key={app.id}
                      application={app}
                      viewer={user}
                      isTop={isTop}
                      flyDirection={flyDirection}
                      onOpenProfile={() => onOpenProfile(app)}
                      onToggleFavorite={() => onToggleFavorite(app)}
                      onSwipeLeft={() => {
                        setFlyDirection('left');
                        countSwipeForFund();
                        onSkip(app);
                      }}
                      onSwipeRight={() => {
                        setFlyDirection('right');
                        countSwipeForFund();
                        onRespond(app);
                      }}
                    />
                  );
                })
            ) : (
              <motion.div
                key="empty"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="text-center px-6 py-8 bg-white rounded-3xl border border-[#E8DFD3] shadow-sm max-w-xs z-10 space-y-3"
              >
                <img src="/moki_logo_big.svg" alt="MOKI" className="h-10 mx-auto object-contain" />
                <div>
                  <h3 className="text-base font-extrabold text-[#2B243A]">Анкет поки більше немає</h3>
                  <p className="text-xs text-[#6F6680] mt-1 leading-relaxed">
                    Створи власну заявку, щоб інші митці тебе знайшли, або запроси друзів у MOKI!
                  </p>
                </div>
                <div className="space-y-2 pt-1">
                  <button
                    onClick={onCreateApp}
                    className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] text-white font-extrabold text-xs shadow-sm active:scale-95 transition cursor-pointer"
                  >
                    + Створити свою заявку
                  </button>
                  <button
                    onClick={onShareInvite}
                    className="w-full py-2.5 rounded-full bg-[#EDE6F7] text-[#4E3B7D] font-extrabold text-xs active:scale-95 transition cursor-pointer"
                  >
                    Запросити друзів
                  </button>
                  <button
                    onClick={onOpenFeedback}
                    className="w-full py-2.5 rounded-full bg-[#FFF0F4] border border-[#F7C6D4] text-[#B82952] font-extrabold text-xs active:scale-95 transition cursor-pointer"
                  >
                    ⭐ Написати відгук про MOKI
                  </button>
                  <button
                    onClick={onResetSkips}
                    className="inline-flex items-center gap-1.5 pt-1 text-xs font-bold text-[#6F6680] hover:text-[#6C53A8] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Переглянути пропущені знову
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Action Buttons Row (Undo / X / Star / Heart / Right Spacer for exact symmetry) */}
        <div className="flex items-center justify-center gap-3.5 pt-3 shrink-0">
          <button
            onClick={() => onUndoSkip?.()}
            disabled={!canUndo || showFundCard}
            className="w-11 h-11 rounded-full bg-white border border-[#E4DAD0] text-[#5B4196] shadow-[0_4px_12px_rgba(43,36,58,0.1)] flex items-center justify-center hover:border-[#6C53A8] active:scale-90 disabled:opacity-40 transition cursor-pointer shrink-0"
            title="Повернути попередню анкету"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          <button
            onClick={triggerSkip}
            disabled={!current || showFundCard}
            className="w-14 h-14 rounded-full bg-[#E47982] text-white shadow-[0_6px_16px_rgba(228,121,130,0.4)] flex items-center justify-center hover:brightness-105 active:scale-90 disabled:opacity-40 transition cursor-pointer shrink-0"
            title="Далі"
          >
            <X className="w-7 h-7 stroke-[2.8]" />
          </button>

          <button
            onClick={() => {
              if (!current || showFundCard) return;
              haptic('light');
              onToggleFavorite(current);
            }}
            disabled={!current || showFundCard}
            className={`w-12 h-12 rounded-full shadow-[0_6px_16px_rgba(243,183,107,0.4)] flex items-center justify-center hover:brightness-105 active:scale-90 disabled:opacity-40 transition cursor-pointer shrink-0 ${
              current?.is_favorited ? 'bg-[#F3B76B] text-white' : 'bg-[#F8E7CE] text-[#D28A2E]'
            }`}
            title="В обране"
          >
            <Star className={`w-6 h-6 ${current?.is_favorited ? 'fill-current' : ''}`} />
          </button>

          <button
            onClick={triggerRespond}
            disabled={!current || showFundCard}
            className="w-14 h-14 rounded-full bg-[#7A5EB8] text-white shadow-[0_6px_16px_rgba(122,94,184,0.45)] flex items-center justify-center hover:brightness-105 active:scale-90 disabled:opacity-40 transition cursor-pointer shrink-0"
            title="Відгукнутися"
          >
            <Heart className="w-7 h-7 fill-current" />
          </button>

          {/* Symmetric placeholder slot (reserved for future Follow button) */}
          <div className="w-11 h-11 shrink-0" aria-hidden="true" />
        </div>
      </div>
      )}
    </div>
  );
}

function SwipeableLeafCard({
  application,
  viewer,
  isTop,
  flyDirection,
  onOpenProfile,
  onToggleFavorite,
  onSwipeLeft,
  onSwipeRight,
}: {
  application: Application;
  viewer: User;
  isTop: boolean;
  flyDirection: 'left' | 'right' | null;
  onOpenProfile: () => void;
  onToggleFavorite: () => void;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
}) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const [revealedNsfw, setRevealedNsfw] = useState(false);

  // Real Tinder leaf physics: x drives tilt rotation & LIKE/NOPE stamp opacity
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 0, 220], [-18, 0, 18]);
  const likeOpacity = useTransform(x, [25, 110], [0, 1]);
  const nopeOpacity = useTransform(x, [-110, -25], [1, 0]);

  const artworks = application.artworks?.length ? application.artworks : ['/uploads/covers/cover_3.png'];
  const safePhotoIndex = Math.min(photoIndex, artworks.length - 1);
  const genderShort = GENDER_OPTIONS.find((g) => g.value === application.author?.gender)?.short ?? '';
  const isBlurred = application.age_rating === '18+' && !revealedNsfw;

  // Puzzle compatibility % based on shared creative tags & experience
  const viewerTagSet = new Set((viewer.tags ?? []).map((t) => t.toLowerCase()));
  const targetTags = Array.from(
    new Set([...(application.tags ?? []), ...(application.author?.tags ?? [])].map((t) => t.toLowerCase()))
  );
  const commonCount = targetTags.filter((t) => viewerTagSet.has(t)).length;
  const matchPct =
    commonCount > 0 && viewerTagSet.size > 0
      ? Math.min(
          99,
          Math.max(
            20,
            Math.round(
              (commonCount / Math.min(viewerTagSet.size, targetTags.length)) * 85 +
                (viewer.experience && viewer.experience === application.author?.experience ? 12 : 0)
            )
          )
        )
      : null;

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const swipeThreshold = 95;
    const velocityThreshold = 450;
    if (info.offset.x < -swipeThreshold || info.velocity.x < -velocityThreshold) {
      haptic('light');
      onSwipeLeft();
    } else if (info.offset.x > swipeThreshold || info.velocity.x > velocityThreshold) {
      haptic('medium');
      onSwipeRight();
    }
  };

  return (
    <motion.div
      style={isTop ? { x, rotate, transformOrigin: '50% 90%' } : { transformOrigin: '50% 90%' }}
      drag={isTop ? 'x' : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.92}
      onDragEnd={isTop ? handleDragEnd : undefined}
      initial={{ scale: 0.94, y: 12, opacity: 0.85 }}
      animate={
        isTop
          ? { scale: 1, x: 0, y: 0, rotate: 0, opacity: 1 }
          : { scale: 0.96, x: 0, y: 8, rotate: 0, opacity: 0.92 }
      }
      exit={{
        x: flyDirection === 'right' ? 380 : -380,
        y: 24,
        rotate: flyDirection === 'right' ? 18 : -18,
        opacity: 0,
        transition: { duration: 0.19, ease: [0.22, 1, 0.36, 1] },
      }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={`absolute inset-0 m-auto w-full h-full max-h-[540px] bg-white rounded-[26px] shadow-[0_10px_24px_rgba(43,36,58,0.14)] border border-[#E8DFD3] overflow-hidden flex flex-col will-change-transform ${
        isTop ? 'cursor-grab active:cursor-grabbing z-20' : 'pointer-events-none z-0'
      }`}
    >
      {/* Dynamic Tinder Stamps while dragging (no backdrop-blur for 60fps mobile drag) */}
      <motion.div
        style={{ opacity: likeOpacity }}
        className="pointer-events-none absolute top-8 left-5 z-30 -rotate-12 border-4 border-emerald-400 bg-emerald-950/75 text-emerald-300 px-3.5 py-1 rounded-xl font-black text-xl tracking-wider shadow-md"
      >
        💜 ВІДГУК
      </motion.div>
      <motion.div
        style={{ opacity: nopeOpacity }}
        className="pointer-events-none absolute top-8 right-5 z-30 rotate-12 border-4 border-rose-400 bg-rose-950/75 text-rose-300 px-3.5 py-1 rounded-xl font-black text-xl tracking-wider shadow-md"
      >
        ✕ ДАЛІ
      </motion.div>

      {/* Artwork Carousel */}
      <div
        onClick={() => (isBlurred ? setRevealedNsfw(true) : onOpenProfile())}
        className="relative flex-1 min-h-[240px] bg-[#2B243A] overflow-hidden select-none cursor-pointer"
      >
        <img
          src={artworks[safePhotoIndex]}
          alt={application.title}
          decoding="async"
          className={`w-full h-full object-cover transition ${isBlurred ? 'blur-2xl scale-110 opacity-70' : ''}`}
          draggable={false}
        />
        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#2B243A]/75 to-transparent pointer-events-none" />

        {/* Story indicator bars */}
        {artworks.length > 1 && (
          <div className="absolute top-2.5 inset-x-3 flex gap-1.5 z-10">
            {artworks.map((_, idx) => (
              <div
                key={idx}
                className={`h-1 flex-1 rounded-full transition-all ${
                  idx === safePhotoIndex ? 'bg-white' : 'bg-white/35'
                }`}
              />
            ))}
          </div>
        )}

        {/* AI, Reart, Study & Age Rating Markers */}
        <div className="absolute top-5 left-3 flex flex-wrap gap-1 z-10">
          {application.is_ai && !(application.artwork_marks?.[artworks[safePhotoIndex]] ?? []).includes('ai') && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/90 text-[#2B243A] text-[10px] font-extrabold shadow">
              <Bot className="w-3 h-3" /> ШІ
            </span>
          )}
          {(application.artwork_marks?.[artworks[safePhotoIndex]] ?? []).map((mk) => (
            <span
              key={mk}
              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shadow ${
                mk === 'ai'
                  ? 'bg-amber-400/90 text-[#2B243A]'
                  : mk === 'reart'
                  ? 'bg-[#6C53A8]/90 text-white'
                  : 'bg-emerald-500/90 text-white'
              }`}
            >
              {mk === 'ai' ? 'ШІ' : mk === 'reart' ? 'Реарт' : 'Стадік'}
            </span>
          ))}
          {application.age_rating !== 'all' && (
            <span className="px-2 py-0.5 rounded-full bg-rose-500/90 text-white text-[10px] font-extrabold shadow">
              🔞 {application.age_rating}
            </span>
          )}
        </div>

        {/* Puzzle Compatibility Badge */}
        {matchPct !== null && (
          <div
            title={`Спільних інтересів: ${commonCount}`}
            className="absolute top-5 right-3 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2B243A]/90 text-white text-[11px] font-extrabold shadow border border-white/15"
          >
            <Puzzle className="w-3.5 h-3.5 text-[#D7BFE8]" />
            <span>{matchPct}%</span>
          </div>
        )}

        {/* 18+ Blur Overlay */}
        {isBlurred && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center text-white bg-[#2B243A]/40 px-6 text-center">
            <div className="text-2xl mb-1">🔞</div>
            <div className="font-extrabold text-sm">Контент 18+</div>
            <div className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#2B243A]/80 text-xs font-bold">
              <Eye className="w-3.5 h-3.5" /> Натисніть, щоб переглянути
            </div>
          </div>
        )}

        {/* Carousel controls */}
        {artworks.length > 1 && !isBlurred && (
          <>
            <button
              onClick={(e) => {
                e.stopPropagation();
                haptic('light');
                setPhotoIndex((i) => (i - 1 + artworks.length) % artworks.length);
              }}
              className="absolute left-2.5 bottom-3 w-8 h-8 rounded-full bg-[#2B243A]/85 text-white flex items-center justify-center hover:bg-[#2B243A]/95 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-[#2B243A]/85 text-white text-xs font-bold">
              {safePhotoIndex + 1} / {artworks.length}
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                haptic('light');
                setPhotoIndex((i) => (i + 1) % artworks.length);
              }}
              className="absolute right-2.5 bottom-3 w-8 h-8 rounded-full bg-[#2B243A]/85 text-white flex items-center justify-center hover:bg-[#2B243A]/95 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {/* Card Info */}
      <div onClick={onOpenProfile} className="p-4 bg-[#FBF7F2] shrink-0 cursor-pointer space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-xl font-extrabold text-[#2B243A] leading-tight inline-flex items-center gap-1">
                <span>
                  {application.author?.display_name ?? 'Митець'}
                  {application.author?.age ? `, ${application.author.age}` : ''}
                </span>
                {application.author?.is_birthday_today && (
                  <span title="Сьогодні день народження!" className="text-base leading-none">
                    🎂
                  </span>
                )}
                {application.author?.is_verified && (
                  <BadgeCheck className="w-4.5 h-4.5 text-[#38BDF8] shrink-0" aria-label="Перевірений профіль" />
                )}
              </h2>
              {application.author?.display_badges && application.author.display_badges.length > 0 && (
                <div className="inline-flex items-center gap-1 shrink-0">
                  {application.author.display_badges.slice(0, 5).map((b) => (
                    <img
                      key={b.id}
                      src={b.badge_icon}
                      alt={b.title}
                      title={b.title}
                      className="w-5 h-5 object-contain drop-shadow-[0_1px_2px_rgba(43,36,58,0.22)]"
                      loading="lazy" decoding="async"
                    />
                  ))}
                </div>
              )}
              {genderShort && (
                <span className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-bold">
                  {genderShort}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  application.author?.is_online ? 'bg-emerald-500' : 'bg-stone-400'
                }`}
              />
              <span className="text-xs font-semibold text-[#6F6680]">
                {application.author?.is_online ? 'Онлайн' : 'Нещодавно в мережі'}
              </span>
            </div>
          </div>

          <button
            onClick={(e) => {
              e.stopPropagation();
              haptic('light');
              onToggleFavorite();
            }}
            className={`p-1.5 rounded-xl transition cursor-pointer ${
              application.is_favorited
                ? 'bg-[#EDE6F7] text-[#6C53A8]'
                : 'text-[#8C829E] hover:bg-[#EDE6F7]/50'
            }`}
            title="В обране"
          >
            <Bookmark className={`w-5 h-5 ${application.is_favorited ? 'fill-current' : ''}`} />
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
              CATEGORY_META[application.category]?.badgeBg ?? 'bg-[#EDE6F7] text-[#5B4196]'
            }`}
          >
            {CATEGORY_META[application.category]?.short ?? application.category}
          </span>
          {application.is_friend && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-extrabold">
              ⭐ Друг
            </span>
          )}
          {application.has_chat && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-extrabold">
              💬 Вже є чат
            </span>
          )}
        </div>

        <p className="text-sm text-[#3B3250] font-semibold line-clamp-2 leading-snug">
          <BionicText text={application.title} />
        </p>

        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {application.tags.slice(0, 4).map((tag) => (
            <span
              key={tag}
              className="px-2.5 py-0.5 rounded-full bg-[#EDE6F7]/80 text-[#514273] text-[11px] font-bold"
            >
              {tag}
            </span>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
