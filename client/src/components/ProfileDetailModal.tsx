import { useEffect, useState } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import { ArrowLeft, Bot, ChevronLeft, ChevronRight, Eye, Flag, Star, X } from 'lucide-react';
import { CATEGORY_META, CURRENCY_SYMBOLS, GENDER_OPTIONS } from '../constants';
import { haptic } from '../telegram';
import type { Application } from '../types';

interface Props {
  application: Application;
  isOwn?: boolean;
  onClose: () => void;
  onRespond: (app: Application) => void;
  onToggleFavorite: (app: Application) => void;
  onReport: (app: Application, reason: string) => void;
}

export function ProfileDetailModal({
  application,
  isOwn = false,
  onClose,
  onRespond,
  onToggleFavorite,
  onReport,
}: Props) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [slideDir, setSlideDir] = useState<number>(1);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [revealedNsfw, setRevealedNsfw] = useState(false);

  const totalArtworks = application.artworks.length;

  const goNextArt = () => {
    if (lightboxIndex === null || totalArtworks <= 1) return;
    haptic('light');
    setSlideDir(1);
    setLightboxIndex((i) => (i === null ? 0 : (i + 1) % totalArtworks));
  };

  const goPrevArt = () => {
    if (lightboxIndex === null || totalArtworks <= 1) return;
    haptic('light');
    setSlideDir(-1);
    setLightboxIndex((i) => (i === null ? 0 : (i - 1 + totalArtworks) % totalArtworks));
  };

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goNextArt();
      else if (e.key === 'ArrowLeft') goPrevArt();
      else if (e.key === 'Escape') setLightboxIndex(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightboxIndex, totalArtworks]);

  const handleLightboxDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.x < -55 || info.velocity.x < -300) {
      goNextArt();
    } else if (info.offset.x > 55 || info.velocity.x > 300) {
      goPrevArt();
    }
  };

  const author = application.author;
  const genderShort = GENDER_OPTIONS.find((g) => g.value === author?.gender)?.short ?? '';
  const isBlurred = application.age_rating === '18+' && !revealedNsfw;

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      className="absolute inset-0 z-40 bg-[#FBF7F2] flex flex-col overflow-hidden"
    >
      {/* FIXED HEADER: Cover (recommended 3:1, e.g. 1200x400) + Avatar + Base Info + CTA */}
      <div className="shrink-0 bg-[#FBF7F2] border-b border-[#EAE1D7] shadow-[0_4px_14px_rgba(43,36,58,0.06)] z-20">
        {/* Cover */}
        <div className="relative h-28 bg-[#2B243A] overflow-hidden">
          <img
            src={author?.cover_url || '/uploads/covers/cover_3.png'}
            alt="Cover"
            className="w-full h-full object-cover opacity-90"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#2B243A]/55 via-transparent to-[#2B243A]/45" />

          <button
            onClick={onClose}
            className="absolute top-3 left-3 w-9 h-9 rounded-full bg-[#2B243A]/65 backdrop-blur text-white flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            onClick={() => setShowReport(true)}
            className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#2B243A]/65 backdrop-blur text-white flex items-center justify-center cursor-pointer"
            title="Поскаржитися"
          >
            <Flag className="w-4 h-4" />
          </button>
        </div>

        {/* Fixed Identity + Action Row (overflow-visible so avatar never clips!) */}
        <div className="px-4 pb-3.5 relative">
          <div className="flex items-end gap-3 -mt-9">
            <div className="w-20 h-20 rounded-full border-4 border-[#FBF7F2] overflow-hidden shadow-md bg-[#2B243A] shrink-0 relative z-10">
              <img
                src={author?.avatar_url || '/artlink_logo.svg'}
                alt={author?.display_name}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="pt-10 pb-0.5 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-lg font-extrabold text-[#2B243A] leading-tight truncate">
                  {author?.display_name}
                  {author?.age ? `, ${author.age}` : ''}
                </h2>
                {genderShort && (
                  <span className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-extrabold">
                    {genderShort}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#6F6680] mt-0.5">
                <span className={`w-2 h-2 rounded-full ${author?.is_online ? 'bg-emerald-500' : 'bg-stone-400'}`} />
                <span>{author?.is_online ? 'Онлайн' : 'Офлайн'}</span>
                {author?.experience && <span>· {author.experience}</span>}
              </div>
            </div>
          </div>

          {/* Action buttons */}
          {!isOwn && (
            <div className="grid grid-cols-2 gap-2.5 mt-3">
              <button
                onClick={() => onRespond(application)}
                className="py-2.5 rounded-xl bg-[#6C53A8] hover:bg-[#5D4696] text-white font-bold text-sm shadow-sm active:scale-95 transition cursor-pointer"
              >
                Відгукнутися
              </button>
              <button
                onClick={() => onToggleFavorite(application)}
                className={`py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 border transition active:scale-95 cursor-pointer ${
                  application.is_favorited
                    ? 'bg-[#F8E7CE] border-[#F3B76B] text-[#8E5520]'
                    : 'bg-white border-[#E4DAD0] text-[#2B243A]'
                }`}
              >
                <Star className={`w-4 h-4 text-[#F3B76B] ${application.is_favorited ? 'fill-current' : ''}`} />
                {application.is_favorited ? 'В обраному' : 'В обране'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* SCROLLABLE BODY underneath fixed header */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Category & Safety Markers */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center px-3 py-1 rounded-xl bg-[#EDE6F7] text-[#5B4196] text-xs font-extrabold">
            {CATEGORY_META[application.category]?.label}
          </span>

          {application.rate_amount && (
            <span className="inline-flex items-center px-3 py-1 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-extrabold">
              Рейт: {application.rate_amount} {CURRENCY_SYMBOLS[application.rate_currency ?? 'UAH']}
            </span>
          )}

          {application.is_ai && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-100 text-amber-900 text-xs font-extrabold">
              <Bot className="w-3.5 h-3.5" />
              ШІ-арт
            </span>
          )}

          {application.age_rating !== 'all' && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-xl bg-rose-100 text-rose-700 text-xs font-extrabold">
              🔞 {application.age_rating}
            </span>
          )}
        </div>

        {/* Application Title & Description */}
        <div className="bg-white rounded-2xl p-3.5 border border-[#EAE1D7]">
          <h3 className="font-extrabold text-[#2B243A] text-base">{application.title}</h3>
          <p className="text-sm text-[#4A415D] mt-1.5 leading-relaxed whitespace-pre-line">
            {application.description}
          </p>
        </div>

        {/* About Author */}
        {author?.bio && (
          <div>
            <div className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider mb-1">Про себе</div>
            <p className="text-sm text-[#4A415D] leading-relaxed">{author.bio}</p>
          </div>
        )}

        {/* Tags */}
        <div>
          <div className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider mb-1.5">Теги</div>
          <div className="flex flex-wrap gap-1.5">
            {Array.from(new Set([...application.tags, ...(author?.tags ?? [])])).map((tag) => (
              <span
                key={tag}
                className="px-3 py-1 rounded-full bg-[#EDE6F7] text-[#4E3B7D] text-xs font-bold"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        {/* Artworks Grid */}
        <div className="pb-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-[#2B243A]">Роботи</span>
              <span className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#6C53A8] text-xs font-extrabold">
                {application.artworks.length}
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
            {application.artworks.map((img, i) => (
              <button
                key={i}
                onClick={() => (isBlurred ? setRevealedNsfw(true) : setLightboxIndex(i))}
                className="relative aspect-square rounded-2xl overflow-hidden bg-[#2B243A] border border-[#E4DAD0] cursor-pointer"
              >
                <img
                  src={img}
                  alt={`Art ${i + 1}`}
                  className={`w-full h-full object-cover transition ${
                    isBlurred ? 'blur-xl scale-110 opacity-70' : 'hover:scale-105'
                  }`}
                />
                {isBlurred && (
                  <span className="absolute inset-0 flex items-center justify-center text-white text-xs font-extrabold">
                    🔞 18+
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Swipeable Gallery Lightbox */}
      {lightboxIndex !== null && (
        <div
          onClick={() => setLightboxIndex(null)}
          className="absolute inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-4 select-none"
        >
          {/* Top bar: counter + close */}
          <div className="absolute top-4 inset-x-4 z-20 flex items-center justify-between">
            <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur text-white text-xs font-extrabold">
              {lightboxIndex + 1} / {totalArtworks}
            </span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex(null);
              }}
              className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Swipeable image container */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full flex-1 flex items-center justify-center overflow-hidden my-12"
          >
            <AnimatePresence mode="popLayout" initial={false} custom={slideDir}>
              <motion.img
                key={lightboxIndex}
                src={application.artworks[lightboxIndex]}
                alt={`Art ${lightboxIndex + 1}`}
                drag={totalArtworks > 1 ? 'x' : false}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.75}
                onDragEnd={handleLightboxDragEnd}
                initial={{ x: slideDir > 0 ? 220 : -220, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: slideDir > 0 ? -220 : 220, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                draggable={false}
                className="max-w-full max-h-full rounded-2xl object-contain cursor-grab active:cursor-grabbing"
              />
            </AnimatePresence>

            {totalArtworks > 1 && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    goPrevArt();
                  }}
                  className="absolute left-1 w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer backdrop-blur"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    goNextArt();
                  }}
                  className="absolute right-1 w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer backdrop-blur"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Bottom dots */}
          {totalArtworks > 1 && (
            <div className="absolute bottom-5 flex items-center gap-1.5 z-20" onClick={(e) => e.stopPropagation()}>
              {application.artworks.map((_, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    setSlideDir(idx > lightboxIndex ? 1 : -1);
                    setLightboxIndex(idx);
                  }}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === lightboxIndex ? 'w-6 bg-[#D7BFE8]' : 'w-2 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Report Dialog */}
      {showReport && (
        <div className="absolute inset-0 z-50 bg-[#2B243A]/60 backdrop-blur-sm flex items-center justify-center p-4">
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
                  onReport(application, reportReason.trim());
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
    </motion.div>
  );
}
