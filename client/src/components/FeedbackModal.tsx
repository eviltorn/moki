import { useState } from 'react';
import { motion } from 'framer-motion';
import { MessageSquarePlus, Paperclip, Star, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { haptic, hapticSuccess } from '../telegram';

interface Props {
  onClose: () => void;
  onSubmitted: () => void;
}

const CRITERIA = [
  { key: 'functionality', label: 'Функціонал' },
  { key: 'usability', label: 'Зручність' },
  { key: 'usefulness', label: 'Корисність' },
  { key: 'performance', label: 'Дієздатність' },
  { key: 'mood', label: 'Ваш настрій?' },
] as const;

const QUICK_REASONS = [
  'Мало анкет',
  'Незручний інтерфейс',
  'Знайшов баг',
  'Мало функцій',
];

export function FeedbackModal({ onClose, onSubmitted }: Props) {
  const [tab, setTab] = useState<'rate' | 'idea' | 'bug'>('rate');
  const [ratings, setRatings] = useState<Record<string, number>>({
    functionality: 2,
    usability: 2,
    usefulness: 2,
    performance: 2,
    mood: 4,
  });
  const [reasons, setReasons] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [screenshots, setScreenshots] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const hasLowRating = Object.values(ratings).some((r) => r <= 3);

  const toggleReason = (r: string) => {
    setReasons((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]));
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setError('');
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files).slice(0, 3 - screenshots.length)) {
        const res = await api.uploadImage(file);
        uploaded.push(res.url);
      }
      setScreenshots((prev) => [...prev, ...uploaded].slice(0, 3));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка завантаження скріншоту');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async () => {
    if (tab === 'rate') {
      if (hasLowRating && comment.trim().length < 8) {
        setError('Оцінка 1-3 зірки потребує короткого пояснення (від 8 символів)');
        return;
      }
    } else if (comment.trim().length < 5) {
      setError('Напишіть хоча б кілька слів (від 5 символів)');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await api.sendFeedback({
        functionality: tab === 'rate' ? ratings.functionality : 5,
        usability: tab === 'rate' ? ratings.usability : 5,
        usefulness: tab === 'rate' ? ratings.usefulness : 5,
        performance: tab === 'rate' ? ratings.performance : 5,
        mood: tab === 'rate' ? ratings.mood : 5,
        reasons:
          tab === 'idea'
            ? ['💡 Ідея', ...reasons]
            : tab === 'bug'
            ? ['🐞 Помилка', ...reasons]
            : reasons,
        comment: comment.trim(),
        screenshots,
      });
      hapticSuccess();
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося надіслати відгук');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-[60] bg-[#1B1626]/70 backdrop-blur-sm flex items-center justify-center p-3">
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 16 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.94, opacity: 0, y: 16 }}
        className="w-full max-h-[92%] bg-[#FBF7F2] text-[#2B243A] rounded-3xl border border-[#FF5E7E]/35 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top bar */}
        <div className="px-4 pt-4 pb-2 flex items-center justify-between shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FF4F79]/15 border border-[#FF4F79]/35 text-[#E83A65] text-[10px] font-extrabold tracking-wider uppercase">
            <MessageSquarePlus className="w-3.5 h-3.5" />
            Зворотній зв'язок
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#EFE8F6] hover:brightness-95 flex items-center justify-center text-[#2B243A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-3.5">
          <div className="text-center space-y-1">
            <img src="/moki_logo_big.svg" alt="MOKI" className="h-9 mx-auto object-contain" />
            <p className="text-xs font-semibold text-[#6F6680]">
              Ідея, помилка чи просто оцінка - ми читаємо все.
            </p>
          </div>

          {/* 3 Tabs: Оцінка / Ідея / Помилка */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#EFE8F6] border border-[#E4DAD0]">
            {[
              { id: 'rate', label: '⭐ Оцінка' },
              { id: 'idea', label: '💡 Ідея' },
              { id: 'bug', label: '🐞 Помилка' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  haptic('light');
                  setTab(t.id as 'rate' | 'idea' | 'bug');
                  setError('');
                }}
                className={`py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] text-white shadow-sm'
                    : 'text-[#5B4196] hover:bg-white/60'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'rate' && (
          <>
          {/* 5 Criteria Star Rows */}
          <div className="space-y-2">
            {CRITERIA.map((item) => {
              const score = ratings[item.key];
              const isMaxFive = score === 5;
              return (
                <div key={item.key} className="flex items-center justify-between gap-2">
                  <div className="px-3 py-1.5 rounded-xl bg-white border border-[#E6DDD2] text-xs font-extrabold text-[#E83A65] min-w-[116px] text-center">
                    {item.label}
                  </div>
                  <div className="flex-1 flex items-center justify-around px-2 py-1.5 rounded-xl bg-white border border-[#E6DDD2]">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = star <= score;
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() => {
                            haptic('light');
                            setRatings((prev) => ({ ...prev, [item.key]: star }));
                          }}
                          className="p-0.5 transition active:scale-90 cursor-pointer"
                        >
                          <Star
                            className={`w-5 h-5 transition ${
                              isMaxFive
                                ? 'text-[#FF5468] fill-current drop-shadow-[0_0_7px_rgba(255,84,104,0.55)]'
                                : active
                                ? 'text-[#2B243A] fill-current'
                                : 'text-[#CFC4B8]/55'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick reasons */}
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-bold text-[#E83A65]">
              {hasLowRating
                ? 'Оцінка 1-3 ★ потребує короткого пояснення:'
                : 'Що можна покращити? (за бажанням):'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((reason) => {
                const active = reasons.includes(reason);
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => toggleReason(reason)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                      active
                        ? 'bg-[#FF4F79] border-[#FF4F79] text-white'
                        : 'bg-white border-[#E6DDD2] text-[#3B3250] hover:border-[#FF5E7E]/60'
                    }`}
                  >
                    {reason}
                  </button>
                );
              })}
            </div>
          </div>
          </>
          )}

          {/* Comment */}
          <textarea
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
              if (error) setError('');
            }}
            placeholder={
              tab === 'idea'
                ? 'Що б ви покращили чи додали в MOKI?'
                : tab === 'bug'
                ? 'Опишіть помилку та де саме вона виникла...'
                : hasLowRating
                ? 'Опиши причину низької оцінки (від 8 символів)...'
                : 'Поділися враженнями, ідеями або побажаннями...'
            }
            rows={tab === 'rate' ? 3 : 5}
            maxLength={1000}
            className="w-full rounded-2xl bg-white border border-[#E6DDD2] p-3 text-xs text-[#2B243A] placeholder:text-[#8C829E] focus:outline-none focus:border-[#FF5E7E]"
          />

          {/* Screenshots (0/3) */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              {screenshots.length < 3 && (
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-[#FF5E7E]/50 bg-white hover:border-[#FF4F79] text-xs font-bold text-[#2B243A] cursor-pointer">
                  <Paperclip className="w-3.5 h-3.5 text-[#E83A65]" />
                  {uploading ? 'Завантаження...' : `Скріншоти (${screenshots.length}/3)`}
                  <input type="file" accept="image/*" multiple onChange={handleUpload} className="sr-only" />
                </label>
              )}
              {screenshots.map((url, idx) => (
                <div key={idx} className="relative w-12 h-12 rounded-xl overflow-hidden border border-[#E6DDD2]">
                  <img src={url} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setScreenshots((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute inset-0 bg-black/55 opacity-0 hover:opacity-100 flex items-center justify-center text-white transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-600 text-xs font-bold">
              {error}
            </div>
          )}

          {/* Submit CTA */}
          <button
            onClick={handleSubmit}
            disabled={submitting || uploading}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] hover:brightness-110 active:scale-[0.98] transition text-white font-extrabold text-sm tracking-wide uppercase shadow-[0_8px_22px_rgba(255,61,119,0.35)] cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Надсилання...' : 'Надіслати відгук'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
