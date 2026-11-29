import { useState } from 'react';
import {
  ArrowLeft,
  Bot,
  ChevronLeft,
  ChevronRight,
  Compass,
  ImagePlus,
  Lock,
  Megaphone,
  Palette,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../api';
import { CATEGORY_DETAILS, CATEGORY_META } from '../constants';
import type { AppCategory, Application } from '../types';
import { TagSelector } from './TagSelector';

interface Props {
  editingApp?: Application;
  hasNonShowcaseApp?: boolean;
  isAdmin?: boolean;
  onCreated: (sentToModeration: boolean) => void;
  onCancel: () => void;
}

const CATEGORY_ICONS: Record<AppCategory, React.ReactNode> = {
  art_friend: <Sparkles className="w-7 h-7 text-[#6C53A8]" />,
  collab: <Palette className="w-7 h-7 text-[#7A5EB8]" />,
  team: <Users className="w-7 h-7 text-[#9C632B]" />,
  join_project: <Compass className="w-7 h-7 text-[#3B6D88]" />,
  showcase: <Megaphone className="w-7 h-7 text-[#E83A65]" />,
};

export function CreateAppScreen({
  editingApp,
  hasNonShowcaseApp = true,
  isAdmin = false,
  onCreated,
  onCancel,
}: Props) {
  const [category, setCategory] = useState<AppCategory | null>(editingApp?.category ?? null);
  const [title, setTitle] = useState(editingApp?.title ?? '');
  const [description, setDescription] = useState(editingApp?.description ?? '');
  const [details, setDetails] = useState<string[]>(editingApp?.details ?? []);
  const [tags, setTags] = useState<string[]>(editingApp?.tags ?? ['2D', 'Digital Art']);
  const [artworks, setArtworks] = useState<string[]>(editingApp?.artworks ?? []);
  const [rateAmount, setRateAmount] = useState(editingApp?.rate_amount ?? '');
  const [rateCurrency, setRateCurrency] = useState<'UAH' | 'USD' | 'EUR'>(editingApp?.rate_currency ?? 'UAH');
  const [isAi, setIsAi] = useState(editingApp?.is_ai ?? false);
  const [aiDetectedReason, setAiDetectedReason] = useState(editingApp?.ai_detected_reason ?? '');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const toggleDetail = (opt: string) => {
    setDetails((prev) =>
      prev.includes(opt) ? prev.filter((item) => item !== opt) : prev.length < 6 ? [...prev, opt] : prev
    );
  };

  const moveArtwork = (from: number, to: number) => {
    if (to < 0 || to >= artworks.length || from === to) return;
    setArtworks((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const has18PlusTag = tags.some((t) => /18\+|nsfw|гуро|хентай/i.test(t));

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setError('');
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files).slice(0, 9 - artworks.length)) {
        const res = await api.uploadImage(file);
        uploaded.push(res.url);
        if (res.is_ai_suspected) {
          setIsAi(true);
          setAiDetectedReason(res.ai_reason);
        }
      }
      setArtworks((prev) => [...prev, ...uploaded].slice(0, 9));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка завантаження фото');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async () => {
    if (!category || !title.trim() || !description.trim()) {
      setError('Заповніть заголовок та опис заявки');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      if (editingApp) {
        await api.updateApp(editingApp.id, {
          title: title.trim(),
          description: description.trim(),
          details,
          tags,
          artworks,
          is_ai: isAi,
          rate_amount: category === 'showcase' ? rateAmount.trim() : '',
          rate_currency: rateCurrency,
        });
        onCreated(false);
      } else {
        const res = await api.createApp({
          category,
          title: title.trim(),
          description: description.trim(),
          details,
          tags,
          artworks,
          is_ai: isAi,
          ai_detected_reason: aiDetectedReason,
          rate_amount: category === 'showcase' ? rateAmount.trim() : '',
          rate_currency: rateCurrency,
        });
        onCreated(Boolean(res.sent_to_moderation));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося створити заявку');
    } finally {
      setSubmitting(false);
    }
  };

  if (!category) {
    return (
      <div className="flex flex-col h-full bg-[#FBF7F2]">
        <div className="px-4 py-4 flex items-center gap-3">
          <button onClick={onCancel} className="p-1.5 rounded-full hover:bg-[#EDE6F7] cursor-pointer">
            <ArrowLeft className="w-5 h-5 text-[#2B243A]" />
          </button>
          <h1 className="text-lg font-extrabold text-[#2B243A]">Категорії заявок</h1>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-3">
          {(Object.keys(CATEGORY_META) as AppCategory[]).map((cat) => {
            const meta = CATEGORY_META[cat];
            const isLocked = cat === 'showcase' && !hasNonShowcaseApp && !isAdmin;
            return (
              <button
                key={cat}
                type="button"
                disabled={isLocked}
                onClick={() => {
                  if (isLocked) return;
                  setCategory(cat);
                  setDetails([]);
                }}
                className={`w-full text-left p-4 rounded-3xl ${meta.cardBg} border border-[#E8DFD3] flex items-center justify-between gap-4 transition shadow-sm ${
                  isLocked
                    ? 'opacity-60 cursor-not-allowed'
                    : 'hover:brightness-[0.98] active:scale-[0.99] cursor-pointer'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-base font-extrabold text-[#2B243A]">{meta.label}</h2>
                    {isLocked && <Lock className="w-4 h-4 text-[#B82952] shrink-0" />}
                  </div>
                  <p className="text-xs font-semibold text-[#5E5470] leading-snug">{meta.description}</p>
                  {isLocked && (
                    <p className="text-[11px] font-extrabold text-[#B82952] pt-0.5">
                      Спочатку створіть хоча б 1 заявку для знайомства або співпраці
                    </p>
                  )}
                </div>
                <div className="w-14 h-14 rounded-2xl bg-white/75 flex items-center justify-center shrink-0 shadow-sm">
                  {CATEGORY_ICONS[cat]}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#FBF7F2]">
      <div className="px-4 py-3.5 border-b border-[#EAE1D7] flex items-center gap-3">
        <button
          onClick={() => (editingApp ? onCancel() : setCategory(null))}
          className="p-1.5 rounded-full hover:bg-[#EDE6F7] cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5 text-[#2B243A]" />
        </button>
        <div>
          <h1 className="text-base font-extrabold text-[#2B243A]">
            {editingApp ? 'Редагувати заявку' : 'Нова заявка'}
          </h1>
          <p className="text-xs font-bold text-[#6C53A8]">{CATEGORY_META[category].label}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {error && (
          <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">{error}</div>
        )}

        <div>
          <label className="text-xs font-extrabold text-[#6F6680]">Короткий заголовок *</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Напр.: Шукаю художника для спільного коміксу"
            maxLength={120}
            className="w-full mt-1 px-3.5 py-2.5 rounded-2xl bg-white border border-[#E4DAD0] text-sm font-semibold focus:outline-none focus:border-[#6C53A8]"
          />
        </div>

        <div>
          <label className="text-xs font-extrabold text-[#6F6680]">Опис заявки *</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Розкажіть детальніше про ідею, формат співпраці або кого саме шукаєте..."
            rows={3}
            maxLength={1000}
            className="w-full mt-1 px-3.5 py-2.5 rounded-2xl bg-white border border-[#E4DAD0] text-sm focus:outline-none focus:border-[#6C53A8]"
          />
        </div>

        {/* Category-specific quick detail chips */}
        {CATEGORY_DETAILS[category] && (
          <div>
            <label className="text-xs font-extrabold text-[#6F6680] block mb-1.5">
              {CATEGORY_DETAILS[category].title} (за бажанням)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_DETAILS[category].options.map((opt) => {
                const active = details.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleDetail(opt)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      active
                        ? 'bg-[#6C53A8] text-white border-[#6C53A8] shadow-xs'
                        : 'bg-white text-[#4E3B7D] border-[#E4DAD0] hover:border-[#6C53A8]'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Rate / Price input for Portfolio / Self-presentation */}
        {category === 'showcase' && (
          <div>
            <label className="text-xs font-extrabold text-[#6F6680] block mb-1">
              Рейт / вартість робіт (за бажанням)
            </label>
            <div className="flex gap-2">
              <input
                value={rateAmount}
                onChange={(e) => setRateAmount(e.target.value)}
                placeholder="Напр.: від 500 або 20-50"
                maxLength={40}
                className="flex-1 px-3.5 py-2.5 rounded-2xl bg-white border border-[#E4DAD0] text-sm font-semibold focus:outline-none focus:border-[#6C53A8]"
              />
              <div className="flex rounded-2xl bg-[#EFE8F6] p-1 gap-0.5 shrink-0">
                {(
                  [
                    { code: 'UAH', sym: '₴' },
                    { code: 'USD', sym: '$' },
                    { code: 'EUR', sym: '€' },
                  ] as const
                ).map((cur) => (
                  <button
                    key={cur.code}
                    type="button"
                    onClick={() => setRateCurrency(cur.code)}
                    className={`w-9 rounded-xl text-sm font-extrabold transition cursor-pointer ${
                      rateCurrency === cur.code
                        ? 'bg-[#6C53A8] text-white shadow-sm'
                        : 'text-[#5B4196] hover:bg-white/40'
                    }`}
                  >
                    {cur.sym}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Grouped Tags with Custom Tags & Profanity Filter */}
        <div>
          <label className="text-xs font-extrabold text-[#6F6680] block mb-1.5">
            Теги напрямків (до 15 · можна додати свої)
          </label>
          <TagSelector selected={tags} onChange={setTags} allowCustom maxTags={15} maxPerGroup={5} />
        </div>

        {/* Artworks Upload with Drag-and-Drop + 1-Tap Reorder */}
        <div>
          <label className="text-xs font-extrabold text-[#6F6680] block mb-1.5">
            Приклади робіт ({artworks.length}/9 · перший арт - головний)
          </label>
          <div className="grid grid-cols-3 gap-2">
            {artworks.map((url, idx) => (
              <div
                key={`${url}-${idx}`}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null) moveArtwork(dragIdx, idx);
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                className={`relative aspect-square rounded-2xl overflow-hidden border transition ${
                  dragIdx === idx ? 'border-[#6C53A8] opacity-60 scale-95' : 'border-[#E4DAD0]'
                }`}
              >
                <img src={url} alt="" className="w-full h-full object-cover" draggable={false} />
                {idx === 0 && (
                  <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-[#6C53A8]/90 text-white text-[9px] font-extrabold">
                    #1
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setArtworks((prev) => prev.filter((_, i) => i !== idx))}
                  className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                {artworks.length > 1 && (
                  <div className="absolute inset-x-1 bottom-1 flex justify-between pointer-events-none">
                    <button
                      type="button"
                      onClick={() => moveArtwork(idx, idx - 1)}
                      disabled={idx === 0}
                      className="pointer-events-auto w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer"
                      title="Вліво"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveArtwork(idx, idx + 1)}
                      disabled={idx === artworks.length - 1}
                      className="pointer-events-auto w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer"
                      title="Вправо"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}

            {artworks.length < 9 && (
              <label className="relative aspect-square rounded-2xl border-2 border-dashed border-[#CFC4B8] bg-white hover:border-[#6C53A8] flex flex-col items-center justify-center gap-1 text-[#6F6680] cursor-pointer">
                <ImagePlus className="w-6 h-6 text-[#6C53A8]" />
                <span className="text-[10px] font-bold">{uploading ? 'Перевірка...' : 'Додати арт'}</span>
                <input type="file" accept="image/*" multiple onChange={handleUpload} className="sr-only" />
              </label>
            )}
          </div>
        </div>

        {/* AI Art Detection & Manual Toggle */}
        <div className="rounded-2xl bg-white border border-[#E4DAD0] p-3.5 space-y-2">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="text-xs font-extrabold text-[#2B243A]">Роботи створені / містять ШІ-арт</span>
            </div>
            <input
              type="checkbox"
              checked={isAi}
              onChange={(e) => setIsAi(e.target.checked)}
              className="w-4 h-4 accent-[#6C53A8]"
            />
          </label>
          {aiDetectedReason && (
            <div className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
              🤖 Автодетектор виявив: {aiDetectedReason}. На анкету буде додано маркер "ШІ-арт".
            </div>
          )}
        </div>

        {has18PlusTag && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex gap-2 text-xs text-rose-800 font-bold">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Обрано тег 18+ NSFW. Заявка отримає маркер "🔞 18+" та буде відправлена на премодерацію перед публікацією.
            </span>
          </div>
        )}
      </div>

      <div className="p-4 border-t border-[#EAE1D7]">
        <button
          onClick={handleSubmit}
          disabled={submitting || uploading}
          className="w-full py-3.5 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-sm shadow-md active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
        >
          {submitting ? 'Збереження...' : editingApp ? 'Зберегти зміни' : 'Опублікувати заявку'}
        </button>
      </div>
    </div>
  );
}
