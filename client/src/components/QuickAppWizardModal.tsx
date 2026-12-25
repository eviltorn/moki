import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Compass, ImagePlus, Palette, Sparkles, Users, X } from 'lucide-react';
import { api } from '../api';
import { CATEGORY_META } from '../constants';
import { haptic, hapticSuccess } from '../telegram';
import type { AppCategory } from '../types';
import { TagSelector } from './TagSelector';

interface Props {
  canPreview: boolean;
  remainingPreview: number;
  onPreview: () => void;
  onCreated: () => void;
}

const WIZARD_CATEGORIES: AppCategory[] = ['art_friend', 'collab', 'team', 'join_project'];

const ICONS: Record<string, React.ReactNode> = {
  art_friend: <Sparkles className="w-5 h-5 text-[#6C53A8]" />,
  collab: <Palette className="w-5 h-5 text-[#7A5EB8]" />,
  team: <Users className="w-5 h-5 text-[#9C632B]" />,
  join_project: <Compass className="w-5 h-5 text-[#3B6D88]" />,
};

export function QuickAppWizardModal({ canPreview, remainingPreview, onPreview, onCreated }: Props) {
  const [step, setStep] = useState<1 | 2>(1);
  const [category, setCategory] = useState<AppCategory>('art_friend');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [artwork, setArtwork] = useState('');
  const [tags, setTags] = useState<string[]>(['2D', 'Digital Art', 'Скетчі']);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const res = await api.uploadImage(file);
      setArtwork(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося завантажити арт');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async () => {
    if (!artwork) {
      setError('Додай хоча б 1 свою роботу (зображення)');
      return;
    }
    if (!title.trim() || !description.trim()) {
      setError('Напиши короткий заголовок та пару слів про себе');
      return;
    }
    if (tags.length < 3) {
      setError('Обери щонайменше 3 теги, щоб тебе легше знайшли');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await api.createApp({
        category,
        title: title.trim(),
        description: description.trim(),
        tags,
        artworks: [artwork],
        is_ai: false,
      });
      await api.updateMe({ tags }).catch(() => {});
      hapticSuccess();
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося створити анкету');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-50 bg-[#2B243A]/90 flex items-center justify-center p-3">
      <motion.div
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        className="w-full h-full max-w-[390px] max-h-full bg-[#FBF7F2] rounded-[28px] border border-[#6C53A8]/35 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 pt-4 pb-2 flex items-center justify-between gap-2 shrink-0 border-b border-[#EAE1D7]">
          {step === 2 ? (
            <button
              onClick={() => setStep(1)}
              className="w-8 h-8 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-8" />
          )}
          <div className="text-center">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#6C53A8]">
              Крок {step} з 2 · Базова анкета
            </div>
            <h2 className="text-sm font-extrabold text-[#2B243A]">
              {step === 1 ? 'Яка твоя ціль у MOKI?' : CATEGORY_META[category].label}
            </h2>
          </div>
          {canPreview ? (
            <button
              onClick={onPreview}
              className="w-8 h-8 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
              title="Переглянути пізніше"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-8" />
          )}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
          {!canPreview && (
            <div className="p-3 rounded-2xl bg-[#EDE6F7] border border-[#6C53A8]/30 text-xs font-bold text-[#4E3B7D] leading-snug">
              Ти вже переглянув(-ла) 5 анкет! Створи свою базову анкету за 30 секунд, щоб відкрити всю стрічку та чати.
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {error}
            </div>
          )}

          {step === 1 ? (
            <div className="space-y-2.5">
              <p className="text-xs text-[#6F6680] text-center leading-snug">
                Обери, кого шукаєш - система автоматично створить твою першу анкету в потрібній категорії!
              </p>

              {WIZARD_CATEGORIES.map((cat) => {
                const meta = CATEGORY_META[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      haptic('light');
                      setCategory(cat);
                      setStep(2);
                    }}
                    className={`w-full text-left p-3.5 rounded-2xl ${meta.cardBg} border border-[#E8DFD3] hover:border-[#6C53A8] flex items-center justify-between gap-3 active:scale-[0.98] transition cursor-pointer`}
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-extrabold text-[#2B243A]">{meta.label}</div>
                      <div className="text-[11px] font-semibold text-[#5E5470] leading-snug">{meta.description}</div>
                    </div>
                    <div className="w-11 h-11 rounded-2xl bg-white/80 flex items-center justify-center shrink-0">
                      {ICONS[cat]}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {/* 1 Required Artwork */}
              <div>
                <label className="text-xs font-extrabold text-[#6F6680] block mb-1">
                  1. Додай хоча б 1 свою роботу *
                </label>
                {artwork ? (
                  <div className="relative rounded-2xl overflow-hidden border border-[#E4DAD0] h-36 bg-[#2B243A]">
                    <img src={artwork} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                    <button
                      type="button"
                      onClick={() => setArtwork('')}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <label className="w-full py-5 rounded-2xl border-2 border-dashed border-[#CFC4B8] bg-white hover:border-[#6C53A8] flex flex-col items-center justify-center gap-1 text-[#6F6680] cursor-pointer">
                    <ImagePlus className="w-6 h-6 text-[#6C53A8]" />
                    <span className="text-xs font-bold">
                      {uploading ? 'Завантаження...' : 'Обрати арт із галереї'}
                    </span>
                    <input type="file" accept="image/*" onChange={handleUpload} className="sr-only" />
                  </label>
                )}
              </div>

              {/* Title + Short Description */}
              <div>
                <label className="text-xs font-extrabold text-[#6F6680]">2. Короткий заголовок *</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Напр.: Шукаю арт-друга для скетчів та спілкування"
                  maxLength={100}
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold focus:outline-none focus:border-[#6C53A8]"
                />
              </div>

              <div>
                <label className="text-xs font-extrabold text-[#6F6680]">3. Пару слів про себе *</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Що малюєш, що любиш і кого хочеш знайти..."
                  rows={2}
                  maxLength={500}
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs focus:outline-none focus:border-[#6C53A8]"
                />
              </div>

              {/* Min 3 Tags */}
              <div>
                <label className="text-xs font-extrabold text-[#6F6680] block mb-1">
                  4. Обери щонайменше 3 теги ({tags.length}/3+) *
                </label>
                <TagSelector selected={tags} onChange={setTags} maxTags={10} maxPerGroup={5} />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#EAE1D7] space-y-1.5 shrink-0">
          {step === 2 && (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || uploading}
              className="w-full py-3 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-sm shadow-md active:scale-95 transition cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Створення...' : '✨ Створити анкету і почати'}
            </button>
          )}
          {canPreview && (
            <button
              type="button"
              onClick={onPreview}
              className="w-full py-1.5 text-xs font-bold text-[#8C829E] hover:text-[#2B243A] cursor-pointer"
            >
              Спочатку глянути {remainingPreview} анкет
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
