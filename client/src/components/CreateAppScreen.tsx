import { useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Compass,
  ImagePlus,
  Lock,
  Megaphone,
  Palette,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../api';
import { AVAILABILITY_META, CATEGORY_DETAILS, CATEGORY_META, SOFTWARE_TAGS } from '../constants';
import type { AppCategory, Application, ResumeAvailability, ResumeGrade } from '../types';
import { TagSelector } from './TagSelector';

interface Props {
  editingApp?: Application;
  initialCategory?: AppCategory | null;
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
  resume: <Briefcase className="w-7 h-7 text-[#1D7A4F]" />,
};

export function CreateAppScreen({
  editingApp,
  initialCategory = null,
  hasNonShowcaseApp = true,
  isAdmin = false,
  onCreated,
  onCancel,
}: Props) {
  const [category, setCategory] = useState<AppCategory | null>(editingApp?.category ?? initialCategory ?? null);
  const [title, setTitle] = useState(editingApp?.title ?? '');
  const [description, setDescription] = useState(editingApp?.description ?? '');
  const [details, setDetails] = useState<string[]>(editingApp?.details ?? []);
  const [tags, setTags] = useState<string[]>(editingApp?.tags ?? ['2D', 'Digital Art']);
  const [software, setSoftware] = useState<string[]>(editingApp?.software ?? []);
  const [rateCurrency, setRateCurrency] = useState<'UAH' | 'USD' | 'EUR'>(editingApp?.rate_currency ?? 'UAH');
  const [availability, setAvailability] = useState<ResumeAvailability>(editingApp?.availability ?? 'open');
  const [grades, setGrades] = useState<ResumeGrade[]>(
    editingApp?.grades && editingApp.grades.length > 0
      ? editingApp.grades
      : [{ name: '', duration: '2д', price: '', is_addon: false }]
  );
  const [artworks, setArtworks] = useState<string[]>(editingApp?.artworks ?? []);
  const [artworkMarks, setArtworkMarks] = useState<Record<string, ('ai' | 'reart' | 'study')[]>>(
    editingApp?.artwork_marks ?? {}
  );
  const [isAi, setIsAi] = useState(editingApp?.is_ai ?? false);

  const toggleArtworkMark = (url: string, mark: 'ai' | 'reart' | 'study') => {
    setArtworkMarks((prev) => {
      const cur = prev[url] ?? [];
      const has = cur.includes(mark);
      const next = has ? cur.filter((m) => m !== mark) : [...cur, mark];
      if (!has && mark === 'ai') setIsAi(true);
      return { ...prev, [url]: next };
    });
  };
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

  const toggleSoftware = (sw: string) => {
    setSoftware((prev) =>
      prev.includes(sw) ? prev.filter((item) => item !== sw) : prev.length < 10 ? [...prev, sw] : prev
    );
  };

  const updateGrade = (idx: number, patch: Partial<ResumeGrade>) => {
    setGrades((prev) => prev.map((g, i) => (i === idx ? { ...g, ...patch } : g)));
  };

  const addGrade = () => {
    if (grades.length >= 4) return;
    setGrades((prev) => [...prev, { name: '', duration: '4д', price: '', is_addon: prev.length > 0 }]);
  };

  const removeGrade = (idx: number) => {
    if (grades.length <= 1) return;
    setGrades((prev) => prev.filter((_, i) => i !== idx));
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
    const batch = Array.from(files).slice(0, Math.max(0, 9 - artworks.length));
    if (batch.length === 0) return;
    setUploading(true);
    setError('');
    try {
      for (const file of batch) {
        try {
          const res = await api.uploadImage(file);
          setArtworks((prev) => (prev.length < 9 ? [...prev, res.url] : prev));
          if (res.is_ai_suspected) {
            setIsAi(true);
            setAiDetectedReason(res.ai_reason);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Помилка завантаження одного з фото');
        }
      }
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
      const cleanGrades =
        category === 'resume'
          ? grades
              .map((g) => ({
                name: g.name.trim(),
                duration: g.duration.trim(),
                price: g.price.trim(),
                is_addon: Boolean(g.is_addon),
              }))
              .filter((g) => g.name || g.price)
          : [];
      const baseRate = cleanGrades[0]?.price ?? '';

      if (editingApp) {
        await api.updateApp(editingApp.id, {
          title: title.trim(),
          description: description.trim(),
          details,
          tags,
          artworks,
          artwork_marks: artworkMarks,
          is_ai: isAi,
          rate_amount: baseRate,
          rate_currency: rateCurrency,
          software: category === 'resume' ? software : [],
          grades: cleanGrades,
          availability: category === 'resume' ? availability : 'open',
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
          artwork_marks: artworkMarks,
          is_ai: isAi,
          ai_detected_reason: aiDetectedReason,
          rate_amount: baseRate,
          rate_currency: rateCurrency,
          software: category === 'resume' ? software : [],
          grades: cleanGrades,
          availability: category === 'resume' ? availability : 'open',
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
        <div className="px-4 py-4 relative flex items-center justify-center">
          <button onClick={onCancel} className="absolute left-4 p-1.5 rounded-full hover:bg-[#EDE6F7] cursor-pointer">
            <ArrowLeft className="w-5 h-5 text-[#2B243A]" />
          </button>
          <h1 className="text-lg font-extrabold text-[#2B243A] text-center">Категорії заявок</h1>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-3">
          {(['art_friend', 'collab', 'team'] as AppCategory[]).map((cat) => {
            const meta = CATEGORY_META[cat];
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setCategory(cat);
                  setDetails([]);
                }}
                className={`w-full text-left p-4 rounded-3xl ${meta.cardBg} border border-[#E8DFD3] flex items-center justify-between gap-4 transition shadow-sm hover:brightness-[0.98] active:scale-[0.99] cursor-pointer`}
              >
                <div className="space-y-1">
                  <h2 className="text-base font-extrabold text-[#2B243A]">{meta.label}</h2>
                  <p className="text-xs font-semibold text-[#5E5470] leading-snug">{meta.description}</p>
                </div>
                <div className="w-14 h-14 rounded-2xl bg-white/75 flex items-center justify-center shrink-0 shadow-sm">
                  {CATEGORY_ICONS[cat]}
                </div>
              </button>
            );
          })}

          {/* Visual horizontal divider between community/free and self-promo/paid */}
          <div className="flex items-center gap-3 py-1.5">
            <div className="flex-1 h-px bg-[#D9CEE2]" />
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6F6680]">
              Самопіар, проєкти та послуги
            </span>
            <div className="flex-1 h-px bg-[#D9CEE2]" />
          </div>

          {(['join_project', 'showcase'] as AppCategory[]).map((cat) => {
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
      <div className="px-4 py-3.5 border-b border-[#EAE1D7] relative flex items-center justify-center">
        <button
          onClick={() => (editingApp || initialCategory ? onCancel() : setCategory(null))}
          className="absolute left-4 p-1.5 rounded-full hover:bg-[#EDE6F7] cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5 text-[#2B243A]" />
        </button>
        <div className="text-center">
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
            placeholder={
              category === 'resume'
                ? 'Напр.: Створення персонажів / Ігрові фони / 3D-пропси'
                : 'Напр.: Шукаю художника для спільного коміксу'
            }
            maxLength={120}
            className="w-full mt-1 px-3.5 py-2.5 rounded-2xl bg-white border border-[#E4DAD0] text-sm font-semibold focus:outline-none focus:border-[#6C53A8]"
          />
        </div>

        {/* Resume-only Universal Price Grades Builder + Software + Availability */}
        {category === 'resume' && (
          <div className="space-y-4">
            {/* Price Grades */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-[#6F6680]">
                  Грейди, терміни та ціна (до 4)
                </label>
                <div className="flex items-center gap-1 p-0.5 rounded-xl bg-[#EFE8F6]">
                  {(['UAH', 'USD', 'EUR'] as const).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setRateCurrency(cur)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold cursor-pointer transition ${
                        rateCurrency === cur ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {grades.map((g, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      value={g.name}
                      onChange={(e) => updateGrade(idx, { name: e.target.value })}
                      placeholder={
                        idx === 0
                          ? 'Напр.: скетч / простий пропс'
                          : idx === 1
                          ? 'Напр.: по пояс / деталізація'
                          : 'Напр.: фуллсайз / складний фон'
                      }
                      maxLength={60}
                      className="flex-1 min-w-0 px-3 py-2 rounded-2xl bg-white border border-[#E4DAD0] text-xs font-semibold focus:outline-none focus:border-[#6C53A8]"
                    />
                    <input
                      value={g.duration}
                      onChange={(e) => updateGrade(idx, { duration: e.target.value })}
                      placeholder="2д"
                      maxLength={14}
                      title="Термін виконання"
                      className="w-14 px-2 py-2 rounded-2xl bg-white border border-[#E4DAD0] text-xs font-bold text-center focus:outline-none focus:border-[#6C53A8]"
                    />
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => updateGrade(idx, { is_addon: !g.is_addon })}
                        title="Перемкнути: фіксована ціна або + доплата"
                        className={`w-6 h-8 rounded-xl text-xs font-extrabold shrink-0 cursor-pointer transition ${
                          g.is_addon ? 'bg-[#EDE6F7] text-[#5B4196]' : 'bg-white border border-[#E4DAD0] text-[#8C829E]'
                        }`}
                      >
                        {g.is_addon ? '+' : '='}
                      </button>
                    )}
                    <input
                      value={g.price}
                      onChange={(e) => updateGrade(idx, { price: e.target.value })}
                      placeholder={`1200`}
                      maxLength={14}
                      className="w-20 px-2.5 py-2 rounded-2xl bg-white border border-[#E4DAD0] text-xs font-bold text-right focus:outline-none focus:border-[#6C53A8]"
                    />
                    {grades.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeGrade(idx)}
                        className="p-1.5 text-rose-400 hover:text-rose-600 cursor-pointer shrink-0"
                        title="Видалити рядок"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {grades.length < 4 && (
                <button
                  type="button"
                  onClick={addGrade}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-[#6C53A8] hover:opacity-80 cursor-pointer pt-0.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  додати грейд ({grades.length}/4)
                </button>
              )}
            </div>

            {/* Availability */}
            <div>
              <label className="text-xs font-extrabold text-[#6F6680] block mb-1.5">Статус замовлень</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['open', 'queue', 'closed'] as ResumeAvailability[]).map((st) => {
                  const meta = AVAILABILITY_META[st];
                  const active = availability === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setAvailability(st)}
                      className={`py-2 px-2 rounded-2xl text-[11px] font-extrabold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                        active
                          ? 'bg-[#6C53A8] text-white border-[#6C53A8]'
                          : 'bg-white text-[#2B243A] border-[#E4DAD0]'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${active ? 'bg-white' : meta.dot}`} />
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Software tags */}
            <div>
              <label className="text-xs font-extrabold text-[#6F6680] block mb-1.5">
                Програми / софт ({software.length}/10)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {SOFTWARE_TAGS.map((sw) => {
                  const active = software.includes(sw);
                  return (
                    <button
                      key={sw}
                      type="button"
                      onClick={() => toggleSoftware(sw)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                        active
                          ? 'bg-[#1D7A4F] text-white border-[#1D7A4F]'
                          : 'bg-white text-[#4A415D] border-[#E4DAD0] hover:border-[#1D7A4F]'
                      }`}
                    >
                      {sw}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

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
                {/* Small per-image markers: ШІ / Реарт / Стадік */}
                <div className="absolute top-1 left-1 flex flex-col gap-0.5 z-10">
                  {(
                    [
                      { id: 'ai', label: 'ШІ' },
                      { id: 'reart', label: 'Реарт' },
                      { id: 'study', label: 'Стадік' },
                    ] as const
                  ).map((mk) => {
                    const active = (artworkMarks[url] ?? []).includes(mk.id);
                    return (
                      <button
                        key={mk.id}
                        type="button"
                        onClick={() => toggleArtworkMark(url, mk.id)}
                        className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold leading-none cursor-pointer transition ${
                          active
                            ? mk.id === 'ai'
                              ? 'bg-amber-500 text-white'
                              : mk.id === 'reart'
                              ? 'bg-[#6C53A8] text-white'
                              : 'bg-emerald-600 text-white'
                            : 'bg-black/55 text-white/80 hover:bg-black/75'
                        }`}
                      >
                        {mk.label}
                      </button>
                    );
                  })}
                </div>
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
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
                  multiple
                  onChange={handleUpload}
                  className="sr-only"
                />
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
