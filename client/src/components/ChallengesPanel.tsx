import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Calendar,
  ChevronDown,
  ChevronUp,
  Flame,
  ImagePlus,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import { haptic, hapticSuccess } from '../telegram';
import type { ArtChallenge, ChallengeEntry, ChallengePrompt, User } from '../types';
import { getActiveProfileSkin } from '../utils/profileSkins';
import { BionicText } from './BionicText';
import { ZoomableLightbox } from './ZoomableLightbox';
import { RichText, RichTextToolbar } from './RichText';

interface Props {
  user: User;
  onOpenUserProfile: (userId: number) => void;
}

function parseCoverMeta(raw?: string): { scale: number; x: number; y: number } {
  if (!raw) return { scale: 1, x: 50, y: 50 };
  try {
    const p = JSON.parse(raw);
    return {
      scale: typeof p.scale === 'number' ? p.scale : 1,
      x: typeof p.x === 'number' ? p.x : 50,
      y: typeof p.y === 'number' ? p.y : 50,
    };
  } catch {
    return { scale: 1, x: 50, y: 50 };
  }
}

function formatDateOnly(raw?: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return raw;
  return new Date(ts).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
}

function formatDeadlineShort(raw?: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return `До ${raw}`;
  const diff = ts - Date.now();
  const dateStr = new Date(ts).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' });
  if (diff <= 0) return `Дедлайн вийшов · ${dateStr}`;
  const days = Math.ceil(diff / 86400000);
  return `⏳ ${days} дн. · до ${dateStr}`;
}

function DeadlineCountdown({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const iv = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(iv);
  }, []);

  const target = Date.parse(endsAt);
  if (!Number.isFinite(target)) {
    return (
      <div className="rounded-2xl bg-[#F3ECE3] border border-[#EAE1D7] px-3 py-2 text-xs font-bold text-[#5B4196] flex items-center gap-1.5">
        <Calendar className="w-3.5 h-3.5" />
        <span>Дедлайн: {endsAt}</span>
      </div>
    );
  }

  const diff = Math.max(0, target - now);
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="rounded-2xl bg-[#2B243A] text-white p-3 space-y-2 border border-white/10">
      <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-[#F3B76B]">
        <span>⏳ Дедлайн</span>
        <span className="text-white/75 normal-case font-semibold">до {formatDateOnly(endsAt)}</span>
      </div>
      {diff === 0 ? (
        <div className="text-center text-xs font-extrabold text-emerald-300 py-1">
          Прийом завершено · Галерея відкрита!
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-1.5 text-center">
          {[
            { val: pad(days), label: 'днів' },
            { val: pad(hours), label: 'год' },
            { val: pad(mins), label: 'хв' },
            { val: pad(secs), label: 'сек' },
          ].map((tile) => (
            <div key={tile.label} className="rounded-xl bg-white/10 py-1.5 px-1">
              <div className="text-lg font-extrabold leading-none tabular-nums">{tile.val}</div>
              <div className="text-[9px] font-bold text-white/65 uppercase mt-0.5">{tile.label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChallengesPanel({ user, onOpenUserProfile }: Props) {
  const [challenges, setChallenges] = useState<ArtChallenge[]>([]);
  const [listTab, setListTab] = useState<'active' | 'finished'>('active');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{
    challenge: ArtChallenge;
    entries: ChallengeEntry[];
    prompts: ChallengePrompt[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Create / Edit challenge modal
  const [showCreate, setShowCreate] = useState(false);
  const [editingChallengeId, setEditingChallengeId] = useState<number | null>(null);
  const [newType, setNewType] = useState<'contest' | 'daily'>('contest');
  const [newIsBlind, setNewIsBlind] = useState(true);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const challengeDescRef = useRef<HTMLTextAreaElement | null>(null);
  const promptDescRef = useRef<HTMLTextAreaElement | null>(null);
  const [newTag, setNewTag] = useState('');
  const [newEndsAt, setNewEndsAt] = useState('7');
  const [newCover, setNewCover] = useState('');
  const [newCoverScale, setNewCoverScale] = useState(1);
  const [newCoverPosX, setNewCoverPosX] = useState(50);
  const [newCoverPosY, setNewCoverPosY] = useState(50);
  const [newRefs, setNewRefs] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Daily prompt creation + archive spoiler
  const [showAddPrompt, setShowAddPrompt] = useState(false);
  const [promptTitle, setPromptTitle] = useState('');
  const [promptDesc, setPromptDesc] = useState('');
  const [promptRefs, setPromptRefs] = useState<string[]>([]);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [showPromptArchive, setShowPromptArchive] = useState(false);
  const [promptFilter, setPromptFilter] = useState<number | 'all'>('all');

  // Submit entry form
  const [showSubmit, setShowSubmit] = useState(false);
  const [entryImage, setEntryImage] = useState('');
  const [entryCaption, setEntryCaption] = useState('');
  const [entryPromptId, setEntryPromptId] = useState<number | ''>('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState('');
  const [lightboxUrls, setLightboxUrls] = useState<string[] | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number>(0);

  const openLightbox = (urls: string[], index: number) => {
    setLightboxUrls(urls);
    setLightboxIdx(index);
  };

  const loadList = async () => {
    setLoading(true);
    try {
      const res = await api.getChallenges();
      setChallenges(res.challenges);
    } catch {
      // Ignore
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (id: number) => {
    setLoadingDetail(true);
    setError('');
    try {
      const res = await api.getChallengeDetail(id);
      setDetail({
        challenge: res.challenge,
        entries: res.entries,
        prompts: res.prompts ?? [],
      });
      const activeP = (res.prompts ?? []).find((p) => p.is_active);
      setEntryPromptId(activeP ? activeP.id : '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося завантажити челендж');
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  useEffect(() => {
    if (selectedId !== null) {
      loadDetail(selectedId);
    } else {
      setDetail(null);
      setShowSubmit(false);
      setShowAddPrompt(false);
      setShowPromptArchive(false);
      setPromptFilter('all');
    }
  }, [selectedId]);

  const handleUploadImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    onUrl: (url: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const res = await api.uploadImage(file);
      onUrl(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка завантаження');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const openCreateModal = () => {
    setEditingChallengeId(null);
    setNewType('contest');
    setNewIsBlind(true);
    setNewTitle('');
    setNewDesc('');
    setNewTag('');
    setNewEndsAt('7');
    setNewCover('');
    setNewCoverScale(1);
    setNewCoverPosX(50);
    setNewCoverPosY(50);
    setNewRefs([]);
    setError('');
    setShowCreate(true);
  };

  const openEditModal = (ch: ArtChallenge) => {
    const meta = parseCoverMeta(ch.cover_meta);
    setEditingChallengeId(ch.id);
    setNewType(ch.type === 'daily' ? 'daily' : 'contest');
    setNewIsBlind(ch.is_blind ?? true);
    setNewTitle(ch.title);
    setNewDesc(ch.description);
    setNewTag(ch.theme_tag);
    setNewEndsAt('');
    setNewCover(ch.cover_url);
    setNewCoverScale(meta.scale);
    setNewCoverPosX(meta.x);
    setNewCoverPosY(meta.y);
    setNewRefs(ch.reference_urls ?? []);
    setError('');
    setShowCreate(true);
  };

  const handleSaveChallenge = async () => {
    if (!newTitle.trim()) {
      setError('Вкажіть назву челенджу');
      return;
    }
    if (!editingChallengeId && newType === 'contest' && !newEndsAt) {
      setError('Для конкурсу потрібно обрати дедлайн');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const endsAtIso =
        newType === 'contest' && newEndsAt && /^\d+$/.test(newEndsAt) && Number(newEndsAt) > 0
          ? new Date(Date.now() + Number(newEndsAt) * 86400000).toISOString()
          : undefined;
      const coverMeta = JSON.stringify({ scale: newCoverScale, x: newCoverPosX, y: newCoverPosY });
      const refJson = JSON.stringify(newRefs);

      if (editingChallengeId !== null) {
        await api.updateChallenge(editingChallengeId, {
          title: newTitle.trim(),
          description: newDesc.trim(),
          theme_tag: newType === 'contest' ? newTag.trim() : '',
          cover_url: newCover,
          cover_meta: coverMeta,
          reference_url: refJson,
          is_blind: newType === 'contest' ? newIsBlind : false,
          ...(endsAtIso !== undefined ? { ends_at: endsAtIso } : {}),
        });
        hapticSuccess();
        setShowCreate(false);
        loadDetail(editingChallengeId);
        loadList();
      } else {
        await api.createChallenge({
          type: newType,
          is_blind: newType === 'contest' ? newIsBlind : false,
          title: newTitle.trim(),
          description: newDesc.trim(),
          theme_tag: newType === 'contest' ? newTag.trim() : '',
          cover_url: newCover,
          cover_meta: coverMeta,
          reference_url: refJson,
          ends_at: endsAtIso ?? '',
        });
        hapticSuccess();
        setShowCreate(false);
        loadList();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося зберегти челендж');
    } finally {
      setCreating(false);
    }
  };

  const handleAddPrompt = async () => {
    if (!detail) return;
    if (!promptTitle.trim() && !promptDesc.trim() && promptRefs.length === 0) {
      setError('Додайте опис завдання або референс');
      return;
    }
    setSavingPrompt(true);
    setError('');
    try {
      await api.createChallengePrompt(detail.challenge.id, {
        title: promptTitle.trim(),
        description: promptDesc.trim(),
        reference_urls: promptRefs,
      });
      hapticSuccess();
      setShowAddPrompt(false);
      setPromptTitle('');
      setPromptDesc('');
      setPromptRefs([]);
      await loadDetail(detail.challenge.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося додати завдання');
    } finally {
      setSavingPrompt(false);
    }
  };

  const handleSubmitEntry = async () => {
    if (!detail || !entryImage) {
      setError('Спочатку завантажте свій арт');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await api.submitChallengeEntry(
        detail.challenge.id,
        entryImage,
        entryCaption.trim(),
        detail.challenge.type === 'daily' && entryPromptId ? Number(entryPromptId) : null
      );
      hapticSuccess();
      setShowSubmit(false);
      setEntryImage('');
      setEntryCaption('');
      await loadDetail(detail.challenge.id);
      loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося додати роботу');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVote = async (entry: ChallengeEntry) => {
    if (entry.user_id === user.id) return;
    haptic('light');
    try {
      const res = await api.toggleChallengeVote(entry.id);
      setDetail((prev) => {
        if (!prev) return prev;
        const isDaily = prev.challenge.type === 'daily';
        const nextEntries = prev.entries.map((e) =>
          e.id === entry.id ? { ...e, is_voted: res.is_voted, votes_count: res.votes_count } : e
        );
        if (!isDaily) {
          nextEntries.sort((a, b) => b.votes_count - a.votes_count || a.id - b.id);
        }
        return { ...prev, entries: nextEntries };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося проголосувати');
    }
  };

  const handleDeleteEntry = async (entryId: number) => {
    if (!detail) return;
    try {
      await api.deleteChallengeEntry(detail.challenge.id, entryId);
      await loadDetail(detail.challenge.id);
      loadList();
    } catch {
      // Ignore
    }
  };

  const handleToggleStatus = async (status: 'active' | 'finished' | 'deleted') => {
    if (!detail) return;
    try {
      await api.updateChallengeStatus(detail.challenge.id, status);
      if (status === 'deleted') {
        setSelectedId(null);
        loadList();
      } else {
        await loadDetail(detail.challenge.id);
        loadList();
      }
    } catch {
      // Ignore
    }
  };

  function renderCreateEditModal() {
    return (
      <div className="absolute inset-0 z-50 bg-[#2B243A]/88 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-[#FBF7F2] rounded-3xl p-4 shadow-xl space-y-3 max-h-[86vh] overflow-y-auto">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-[#2B243A]">
              {editingChallengeId ? 'Редагувати челендж' : 'Новий арт-челендж'}
            </h3>
            <button
              onClick={() => setShowCreate(false)}
              className="w-7 h-7 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {error}
            </div>
          )}

          {/* Segmented Control: Contest vs Daily (when creating) */}
          {!editingChallengeId && (
            <div className="p-1 rounded-2xl bg-[#EFE8F6] grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  setNewType('contest');
                  setNewIsBlind(true);
                  if (!newEndsAt) setNewEndsAt('7');
                }}
                className={`py-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                  newType === 'contest' ? 'bg-[#6C53A8] text-white shadow-xs' : 'text-[#5B4196]'
                }`}
              >
                🏆 Конкурс
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewType('daily');
                  setNewIsBlind(false);
                }}
                className={`py-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                  newType === 'daily' ? 'bg-[#6C53A8] text-white shadow-xs' : 'text-[#5B4196]'
                }`}
              >
                🔥 Марафон / Дейлік
              </button>
            </div>
          )}

          <p className="text-[11px] text-[#6F6680] leading-snug">
            {newType === 'contest'
              ? 'Змагання з дедлайном: 1 робота від учасника, голосування та призові місця.'
              : 'Відкрита галерея без дедлайну: необмежена кількість робіт і оновлення референсів дня.'}
          </p>

          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Назва челенджу *"
            maxLength={100}
            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs font-bold focus:outline-none focus:border-[#6C53A8]"
          />

          <RichTextToolbar
            textareaRef={challengeDescRef}
            value={newDesc}
            onChange={setNewDesc}
            maxLength={800}
          />
          <textarea
            ref={challengeDescRef}
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder={
              newType === 'contest'
                ? 'Умови, тема та призи...'
                : 'Загальні правила марафону та опис стартового завдання...'
            }
            rows={3}
            maxLength={800}
            className="w-full px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs focus:outline-none focus:border-[#6C53A8]"
          />

          {/* Contest-only fields: Reward, Mandatory Deadline, Blind Mode checkbox */}
          {newType === 'contest' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Нагорода (необов'язково)"
                  maxLength={40}
                  className="px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold focus:outline-none focus:border-[#6C53A8]"
                />
                <select
                  value={newEndsAt}
                  onChange={(e) => setNewEndsAt(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold focus:outline-none focus:border-[#6C53A8]"
                >
                  {editingChallengeId && <option value="">Не змінювати дедлайн</option>}
                  <option value="3">Дедлайн: 3 дні</option>
                  <option value="5">Дедлайн: 5 днів</option>
                  <option value="7">Дедлайн: 7 днів</option>
                  <option value="14">Дедлайн: 14 днів</option>
                  <option value="30">Дедлайн: 30 днів</option>
                </select>
              </div>

              <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsBlind}
                  onChange={(e) => setNewIsBlind(e.target.checked)}
                  className="accent-[#6C53A8] w-4 h-4"
                />
                <span className="text-[11px] font-bold text-[#2B243A]">
                  Приховати роботи учасників до дедлайну
                </span>
              </label>
            </div>
          )}

          {/* Cover upload + X/Y pan + zoom */}
          {newCover ? (
            <div className="space-y-1.5">
              <div
                className="relative rounded-xl overflow-hidden border border-[#E4DAD0] h-28 touch-none select-none cursor-grab active:cursor-grabbing"
                onWheel={(e) => {
                  e.preventDefault();
                  setNewCoverScale((s) => Math.max(1, Math.min(2.5, Number((s - e.deltaY * 0.001).toFixed(2)))));
                }}
                onPointerMove={(e) => {
                  if (e.buttons !== 1) return;
                  setNewCoverPosX((x) => Math.max(0, Math.min(100, x - e.movementX * 0.45)));
                  setNewCoverPosY((y) => Math.max(0, Math.min(100, y - e.movementY * 0.6)));
                }}
                title="Тягни мишкою/пальцем по X/Y, колесо миші для зуму"
              >
                <img
                  src={newCover}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-cover pointer-events-none"
                  style={{
                    objectPosition: `${newCoverPosX}% ${newCoverPosY}%`,
                    transform: `scale(${newCoverScale})`,
                  }}
                  loading="lazy" decoding="async"
                />
                <span className="absolute bottom-1 left-1.5 px-1.5 py-0.5 rounded bg-black/55 text-white text-[9px] font-bold pointer-events-none">
                  Тягни X/Y · Зум: {Math.round(newCoverScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setNewCover('');
                    setNewCoverScale(1);
                    setNewCoverPosX(50);
                    setNewCoverPosY(50);
                  }}
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <label className="w-full py-3 rounded-xl border border-dashed border-[#CFC4B8] bg-white flex items-center justify-center gap-1.5 text-xs font-bold text-[#6F6680] cursor-pointer">
              <ImagePlus className="w-4 h-4 text-[#6C53A8]" />
              {uploading ? 'Завантаження...' : 'Додати обкладинку (за бажанням)'}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleUploadImage(e, setNewCover)}
                className="sr-only"
              />
            </label>
          )}

          {/* Up to 3 reference images */}
          <div className="space-y-1.5">
            {newRefs.length > 0 && (
              <div className="grid grid-cols-3 gap-1.5">
                {newRefs.map((url, idx) => (
                  <div key={idx} className="relative h-16 rounded-xl overflow-hidden border border-[#E4DAD0]">
                    <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                    <button
                      type="button"
                      onClick={() => setNewRefs((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center text-[10px] cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            {newRefs.length < 3 && (
              <label className="w-full py-2 rounded-xl border border-dashed border-[#CFC4B8] bg-white flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#6F6680] cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5 text-[#6C53A8]" />
                {newType === 'daily' ? `Стартовий референс (${newRefs.length}/3)` : `Додати референс (${newRefs.length}/3)`}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={async (e) => {
                    const files = Array.from(e.target.files ?? []).slice(0, 3 - newRefs.length);
                    e.target.value = '';
                    for (const file of files) {
                      try {
                        const res = await api.uploadImage(file);
                        setNewRefs((prev) => (prev.length < 3 ? [...prev, res.url] : prev));
                      } catch {
                        // Ignore
                      }
                    }
                  }}
                  className="sr-only"
                />
              </label>
            )}
          </div>

          <button
            onClick={handleSaveChallenge}
            disabled={creating || uploading}
            className="w-full py-2.5 rounded-xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-xs disabled:opacity-50 cursor-pointer"
          >
            {creating
              ? 'Збереження...'
              : editingChallengeId
              ? 'Зберегти зміни'
              : newType === 'daily'
              ? 'Запустити марафон'
              : 'Запустити конкурс'}
          </button>
        </div>
      </div>
    );
  }

  // --- Detail View ---
  if (selectedId !== null) {
    const ch = detail?.challenge;
    const entries = detail?.entries ?? [];
    const prompts = detail?.prompts ?? [];
    const isDaily = ch?.type === 'daily';
    const isOrganizer = Boolean(ch && (user.is_admin || ch.creator_id === user.id));
    const isRevealed = Boolean(ch?.is_revealed ?? isDaily);
    const myEntry = !isDaily ? entries.find((e) => e.user_id === user.id) ?? null : null;
    const totalCount = ch?.total_entries_count ?? entries.length;
    const activePrompt = prompts.find((p) => p.is_active) ?? prompts[0] ?? null;
    const archivedPrompts = prompts.filter((p) => p.id !== activePrompt?.id);

    const topThree = !isDaily && isRevealed ? entries.slice(0, 3) : [];
    const medals = ['🥇', '🥈', '🥉'];

    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#FBF7F2] relative">
        <div className="px-4 py-2.5 border-b border-[#EAE1D7] flex items-center justify-between gap-2 shrink-0 bg-white">
          <button
            onClick={() => setSelectedId(null)}
            className="flex items-center gap-1.5 text-xs font-extrabold text-[#5B4196] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Усі челенджі
          </button>

          {ch && isOrganizer && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => openEditModal(ch)}
                className="p-1.5 rounded-lg bg-[#EDE6F7] text-[#5B4196] cursor-pointer"
                title="Редагувати"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleToggleStatus(ch.status === 'active' ? 'finished' : 'active')}
                className="px-2.5 py-1 rounded-lg bg-[#EDE6F7] text-[#5B4196] text-[10px] font-extrabold cursor-pointer"
              >
                {ch.status === 'active' ? 'Завершити' : 'Відновити'}
              </button>
              <button
                onClick={() => handleToggleStatus('deleted')}
                className="p-1.5 rounded-lg bg-rose-100 text-rose-600 cursor-pointer"
                title="Видалити челендж"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {loadingDetail || !ch ? (
            <div className="text-center py-12 text-xs text-[#6F6680]">Завантаження челенджу...</div>
          ) : (
            <>
              {error && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                  {error}
                </div>
              )}

              {/* Challenge Hero Card */}
              <div className="rounded-3xl overflow-hidden bg-white border border-[#EAE1D7] shadow-sm">
                {ch.cover_url && (() => {
                  const meta = parseCoverMeta(ch.cover_meta);
                  return (
                    <div className="relative w-full h-36 overflow-hidden">
                      <img
                        src={ch.cover_url}
                        alt={ch.title}
                        className="w-full h-full object-cover"
                        style={{
                          objectPosition: `${meta.x}% ${meta.y}%`,
                          transform: `scale(${meta.scale})`,
                        }}
                        loading="lazy" decoding="async"
                      />
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-black/80 text-white text-[10px] font-extrabold">
                        {isDaily ? '🔥 Марафон / Дейлік' : '🏆 Конкурс'}
                      </span>
                    </div>
                  );
                })()}

                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      {!ch.cover_url && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-extrabold">
                          {isDaily ? '🔥 Марафон' : '🏆 Конкурс'}
                        </span>
                      )}
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                          ch.status === 'active'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-[#EDE6F7] text-[#5B4196]'
                        }`}
                      >
                        {ch.status === 'active' ? 'Активний' : '🏁 Завершено'}
                      </span>
                    </div>

                    {/* Organizer mini-profile with avatar skin */}
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile(ch.creator_id)}
                      className="flex items-center gap-2 px-2 py-1 rounded-full bg-[#F3ECE3] hover:bg-[#EDE6F7] transition cursor-pointer"
                    >
                      {(() => {
                        const skin = getActiveProfileSkin(undefined, 0, ch.creator_skin);
                        return (
                          <div className="relative w-6 h-6 shrink-0">
                            {skin?.avatarFrame && skin.avatarLayer === 'under' && (
                              <img
                                src={skin.avatarFrame}
                                alt=""
                                className="pointer-events-none select-none absolute -inset-[20%] w-[140%] h-[140%] max-w-none object-contain z-0"
                                loading="lazy" decoding="async"
                              />
                            )}
                            <img
                              src={ch.creator_avatar || '/artlink_logo.svg'}
                              alt={ch.creator_name}
                              className="relative z-10 w-6 h-6 rounded-full object-cover border border-[#EAE1D7]"
                              loading="lazy" decoding="async"
                            />
                            {skin?.avatarFrame && skin.avatarLayer === 'over' && (
                              <img
                                src={skin.avatarFrame}
                                alt=""
                                className="pointer-events-none select-none absolute -inset-[20%] w-[140%] h-[140%] max-w-none object-contain z-20"
                                loading="lazy" decoding="async"
                              />
                            )}
                          </div>
                        );
                      })()}
                      <span className="text-[11px] font-extrabold text-[#2B243A] truncate max-w-[120px]">
                        {ch.creator_name}
                      </span>
                      {ch.creator_verified && <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />}
                    </button>
                  </div>

                  <h2 className="text-base font-extrabold text-[#2B243A]">{ch.title}</h2>

                  {!isDaily && ch.theme_tag && (
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[11px] font-extrabold">
                      🏆 Нагорода: {ch.theme_tag}
                    </span>
                  )}

                  {ch.description && (
                    <p className="text-xs text-[#4A415D] leading-relaxed whitespace-pre-line">
                      <RichText text={ch.description} />
                    </p>
                  )}

                  {/* Contest: Live Deadline Countdown + Static References */}
                  {!isDaily && ch.ends_at && <DeadlineCountdown endsAt={ch.ends_at} />}

                  {!isDaily && ch.reference_urls && ch.reference_urls.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[11px] font-extrabold text-[#6F6680] uppercase">
                        Референси ({ch.reference_urls.length})
                      </div>
                      <div className={`grid gap-1.5 ${ch.reference_urls.length === 1 ? 'grid-cols-1' : 'grid-cols-3'}`}>
                        {ch.reference_urls.map((url, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => openLightbox(ch.reference_urls!, idx)}
                            className="rounded-xl overflow-hidden border border-[#EAE1D7] cursor-pointer hover:opacity-90 transition"
                          >
                            <img
                              src={url}
                              alt={`Референс ${idx + 1}`}
                              className={`w-full object-cover ${
                                ch.reference_urls!.length === 1 ? 'max-h-48 object-contain bg-black/5' : 'h-20'
                              }`}
                              loading="lazy" decoding="async"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Primary Submit CTA */}
                  {ch.status === 'active' && (isDaily || !ch.is_deadline_passed) && (
                    <button
                      onClick={() => setShowSubmit((v) => !v)}
                      className="w-full mt-2 py-2.5 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-xs shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      {isDaily ? (
                        <>
                          <Plus className="w-4 h-4" />
                          Додати роботу
                        </>
                      ) : ch.my_entry_id ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5" />
                          Оновити свою роботу
                        </>
                      ) : (
                        '🎨 Виставити роботу на конкурс'
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* DAILY MODE: Active Prompt of the Day + Update button + Archive */}
              {isDaily && (
                <div className="rounded-3xl bg-white border border-[#EAE1D7] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#2B243A]">
                      ✨ Актуальне завдання / Референс дня
                    </span>
                    {isOrganizer && ch.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => setShowAddPrompt((v) => !v)}
                        className="px-2.5 py-1 rounded-xl bg-[#6C53A8] text-white text-[10px] font-extrabold cursor-pointer"
                      >
                        + Оновити завдання
                      </button>
                    )}
                  </div>

                  {showAddPrompt && isOrganizer && (
                    <div className="rounded-2xl bg-[#F3ECE3] border border-[#EAE1D7] p-3 space-y-2">
                      <input
                        value={promptTitle}
                        onChange={(e) => setPromptTitle(e.target.value)}
                        placeholder="Назва завдання (напр. Портрет у контровому світлі)"
                        maxLength={100}
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#EAE1D7] text-xs font-bold"
                      />
                      <RichTextToolbar
                        textareaRef={promptDescRef}
                        value={promptDesc}
                        onChange={setPromptDesc}
                        maxLength={600}
                      />
                      <textarea
                        ref={promptDescRef}
                        value={promptDesc}
                        onChange={(e) => setPromptDesc(e.target.value)}
                        placeholder="Короткий опис або підказка..."
                        rows={2}
                        maxLength={600}
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#EAE1D7] text-xs"
                      />
                      {promptRefs.length > 0 && (
                        <div className="grid grid-cols-3 gap-1.5">
                          {promptRefs.map((url, idx) => (
                            <div key={idx} className="relative h-14 rounded-lg overflow-hidden border border-[#EAE1D7]">
                              <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                              <button
                                type="button"
                                onClick={() => setPromptRefs((p) => p.filter((_, i) => i !== idx))}
                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white text-[10px] cursor-pointer"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {promptRefs.length < 3 && (
                        <label className="w-full py-2 rounded-xl border border-dashed border-[#CFC4B8] bg-white flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#6F6680] cursor-pointer">
                          <ImagePlus className="w-3.5 h-3.5 text-[#6C53A8]" />
                          Додати реф ({promptRefs.length}/3)
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={async (e) => {
                              const files = Array.from(e.target.files ?? []).slice(0, 3 - promptRefs.length);
                              e.target.value = '';
                              for (const f of files) {
                                try {
                                  const r = await api.uploadImage(f);
                                  setPromptRefs((prev) => (prev.length < 3 ? [...prev, r.url] : prev));
                                } catch {
                                  // Ignore
                                }
                              }
                            }}
                            className="sr-only"
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={savingPrompt}
                        onClick={handleAddPrompt}
                        className="w-full py-2 rounded-xl bg-[#6C53A8] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        {savingPrompt ? 'Публікація...' : 'Опублікувати завдання дня'}
                      </button>
                    </div>
                  )}

                  {activePrompt ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-[#6C53A8] text-white text-[10px] font-extrabold">
                          Реф #{activePrompt.prompt_number}
                        </span>
                        <span className="text-xs font-extrabold text-[#2B243A]">{activePrompt.title}</span>
                      </div>
                      {activePrompt.description && (
                        <p className="text-xs text-[#4A415D] whitespace-pre-line">
                          <RichText text={activePrompt.description} />
                        </p>
                      )}
                      {activePrompt.reference_urls.length > 0 && (
                        <div
                          className={`grid gap-1.5 ${
                            activePrompt.reference_urls.length === 1 ? 'grid-cols-1' : 'grid-cols-3'
                          }`}
                        >
                          {activePrompt.reference_urls.map((url, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => openLightbox(activePrompt.reference_urls, idx)}
                              className="rounded-xl overflow-hidden border border-[#EAE1D7] cursor-pointer"
                            >
                              <img
                                src={url}
                                alt=""
                                className={`w-full object-cover ${
                                  activePrompt.reference_urls.length === 1
                                    ? 'max-h-48 object-contain bg-black/5'
                                    : 'h-20'
                                }`}
                                loading="lazy" decoding="async"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-[#6F6680]">Завдання дня ще не додано.</p>
                  )}

                  {archivedPrompts.length > 0 && (
                    <div className="pt-2 border-t border-[#EAE1D7] space-y-2">
                      <button
                        type="button"
                        onClick={() => setShowPromptArchive((v) => !v)}
                        className="w-full flex items-center justify-between text-xs font-extrabold text-[#5B4196] cursor-pointer"
                      >
                        <span>Архів завдань ({archivedPrompts.length})</span>
                        {showPromptArchive ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      {showPromptArchive && (
                        <div className="space-y-2.5">
                          {archivedPrompts.map((p) => {
                            const promptEntries = entries.filter((e) => e.prompt_id === p.id);
                            return (
                              <div key={p.id} className="rounded-xl bg-[#F3ECE3] p-2.5 space-y-2">
                                <div className="flex items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="px-1.5 py-0.5 rounded bg-[#EDE6F7] text-[#5B4196] text-[9px] font-extrabold shrink-0">
                                      Реф #{p.prompt_number}
                                    </span>
                                    <span className="text-[11px] font-bold text-[#2B243A] truncate">{p.title}</span>
                                  </div>
                                  <span className="text-[10px] font-bold text-[#6F6680] shrink-0">
                                    🎨 {promptEntries.length}
                                  </span>
                                </div>
                                {p.description && <p className="text-[11px] text-[#5E5470]"><RichText text={p.description} /></p>}
                                {p.reference_urls.length > 0 && (
                                  <div className="space-y-1">
                                    <div className="text-[9px] font-extrabold uppercase text-[#8C829E]">Референси</div>
                                    <div className="grid grid-cols-3 gap-1">
                                      {p.reference_urls.map((url, idx) => (
                                        <button
                                          key={idx}
                                          type="button"
                                          onClick={() => openLightbox(p.reference_urls, idx)}
                                          className="h-14 rounded-lg overflow-hidden border border-[#EAE1D7] cursor-pointer"
                                        >
                                          <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                                {promptEntries.length > 0 && (
                                  <div className="space-y-1 pt-1 border-t border-[#EAE1D7]">
                                    <div className="text-[9px] font-extrabold uppercase text-[#8C829E]">
                                      Роботи учасників ({promptEntries.length})
                                    </div>
                                    <div className="grid grid-cols-3 gap-1.5">
                                      {promptEntries.map((pe, peIdx) => (
                                        <button
                                          key={pe.id}
                                          type="button"
                                          onClick={() =>
                                            openLightbox(
                                              promptEntries.map((x) => x.image_url),
                                              peIdx
                                            )
                                          }
                                          className="relative aspect-square rounded-lg overflow-hidden border border-[#EAE1D7] cursor-pointer group"
                                        >
                                          <img src={pe.image_url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                                          <span className="absolute bottom-0.5 left-0.5 right-0.5 px-1 py-0.5 rounded bg-black/60 text-white text-[8px] font-bold truncate">
                                            {pe.author?.display_name ?? 'Митець'}
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* CONTEST BLIND MODE: My Entry Box + Hidden Stub */}
              {!isDaily && !isRevealed && (
                <div className="space-y-3">
                  {myEntry && (
                    <div className="rounded-3xl bg-white border border-[#6C53A8]/40 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#2B243A]">Ваша конкурсна робота</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-bold">
                          <Lock className="w-3 h-3" />
                          Приховано від інших до дедлайну
                        </span>
                      </div>
                      <div className="relative rounded-2xl overflow-hidden border border-[#EAE1D7]">
                        <img
                          src={myEntry.image_url}
                          alt=""
                          onClick={() => openLightbox([myEntry.image_url], 0)}
                          className="w-full max-h-56 object-contain bg-black/5 cursor-pointer"
                          loading="lazy" decoding="async"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(myEntry.id)}
                          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                          title="Видалити роботу"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {myEntry.caption && (
                        <p className="text-xs text-[#5E5470]">{myEntry.caption}</p>
                      )}
                    </div>
                  )}

                  {!isOrganizer ? (
                    <div className="rounded-3xl bg-white border border-[#EAE1D7] p-5 text-center space-y-2">
                      <div className="w-10 h-10 mx-auto rounded-2xl bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center">
                        <Lock className="w-5 h-5" />
                      </div>
                      <div className="text-xs font-extrabold text-[#2B243A]">
                        Роботи інших учасників приховані до завершення прийому
                      </div>
                      <p className="text-[11px] text-[#6F6680] leading-relaxed">
                        Вже подано робіт: <strong className="text-[#2B243A]">{totalCount}</strong>.
                        {ch.ends_at
                          ? ` Галерея відкриється автоматично після дедлайну (${formatDateOnly(ch.ends_at)}).`
                          : ' Галерея відкриється після завершення прийому.'}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-[#EDE6F7] border border-[#D7BFE8] p-3 flex items-center justify-between gap-2">
                      <div className="text-[11px] font-bold text-[#5B4196]">
                        🔒 Сліпий режим активний (ви бачите роботи як організатор). Подано: {totalCount}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.setChallengePhase(ch.id, 'voting');
                          await loadDetail(ch.id);
                        }}
                        className="px-2.5 py-1 rounded-xl bg-[#6C53A8] text-white text-[10px] font-extrabold shrink-0 cursor-pointer"
                      >
                        Відкрити зараз
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* CONTEST LEADERBOARD (Only for contest & after reveal) */}
              {!isDaily && isRevealed && topThree.length > 0 && (
                <div className="rounded-2xl bg-[#2B243A] text-white p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#F3B76B]">
                    <Trophy className="w-4 h-4" />
                    Таблиця лідерів
                  </div>
                  <div className="space-y-1.5">
                    {topThree.map((entry, idx) => (
                      <button
                        key={entry.id}
                        onClick={() => openLightbox(entries.map((e) => e.image_url), idx)}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 transition text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-base shrink-0">{medals[idx]}</span>
                          <img
                            src={entry.author?.avatar_url || '/artlink_logo.svg'}
                            alt=""
                            className="w-7 h-7 rounded-full object-cover shrink-0"
                            loading="lazy" decoding="async"
                          />
                          <span className="text-xs font-extrabold truncate">
                            {entry.author?.display_name ?? 'Митець'}
                          </span>
                        </div>
                        <span className="text-xs font-extrabold text-[#FF6B4A] shrink-0">
                          🔥 {entry.votes_count}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* ENTRIES GALLERY (Shown in Daily mode, or after reveal in Contest, or to Organizer) */}
              {(isDaily || isRevealed || isOrganizer) && (() => {
                const visibleEntries =
                  isDaily && promptFilter !== 'all'
                    ? entries.filter((e) => e.prompt_id === promptFilter)
                    : entries;
                return (
                <div className="space-y-2.5 pb-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-extrabold text-[#6F6680] uppercase">
                      Роботи учасників ({visibleEntries.length})
                    </div>
                  </div>

                  {isDaily && prompts.length > 1 && (
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                      <button
                        type="button"
                        onClick={() => setPromptFilter('all')}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0 cursor-pointer transition ${
                          promptFilter === 'all'
                            ? 'bg-[#6C53A8] text-white'
                            : 'bg-white border border-[#EAE1D7] text-[#6F6680]'
                        }`}
                      >
                        Усі ({entries.length})
                      </button>
                      {prompts.map((p) => {
                        const cnt = entries.filter((e) => e.prompt_id === p.id).length;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setPromptFilter(p.id)}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0 cursor-pointer transition ${
                              promptFilter === p.id
                                ? 'bg-[#6C53A8] text-white'
                                : 'bg-white border border-[#EAE1D7] text-[#6F6680]'
                            }`}
                          >
                            Реф #{p.prompt_number} ({cnt})
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {visibleEntries.length === 0 ? (
                    <div className="rounded-2xl bg-white border border-[#EAE1D7] p-6 text-center text-xs text-[#6F6680]">
                      Поки немає робіт. Будь першим! 🎨
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      {visibleEntries.map((entry, idx) => {
                        const canDelete = entry.user_id === user.id || isOrganizer;
                        const canVote = (isDaily || isRevealed) && entry.user_id !== user.id;
                        return (
                          <div
                            key={entry.id}
                            className="rounded-2xl overflow-hidden bg-white border border-[#EAE1D7] flex flex-col"
                          >
                            <div className="relative aspect-square bg-[#EDE6F7]">
                              <img
                                src={entry.image_url}
                                alt=""
                                onClick={() => openLightbox(visibleEntries.map((e) => e.image_url), idx)}
                                className="w-full h-full object-cover cursor-pointer"
                                loading="lazy" decoding="async"
                              />
                              {/* Medals ONLY for revealed Contests, NEVER for Daily */}
                              {!isDaily && isRevealed && idx < 3 && entry.votes_count > 0 && (
                                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/60 text-xs">
                                  {medals[idx]}
                                </span>
                              )}
                              {/* Prompt badge for Daily */}
                              {isDaily && entry.prompt_number && (
                                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/65 text-white text-[9px] font-extrabold">
                                  Реф #{entry.prompt_number}
                                </span>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteEntry(entry.id)}
                                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
                                  title="Видалити роботу"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>

                            <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                              <div>
                                <button
                                  onClick={() => onOpenUserProfile(entry.user_id)}
                                  className="flex items-center gap-1.5 text-left w-full cursor-pointer"
                                >
                                  <img
                                    src={entry.author?.avatar_url || '/artlink_logo.svg'}
                                    alt=""
                                    className="w-5 h-5 rounded-full object-cover shrink-0"
                                    loading="lazy" decoding="async"
                                  />
                                  <span className="text-[11px] font-extrabold text-[#2B243A] truncate">
                                    {entry.author?.display_name ?? 'Митець'}
                                  </span>
                                </button>
                                {entry.caption && (
                                  <p className="text-[11px] text-[#5E5470] line-clamp-2 mt-1">
                                    <BionicText text={entry.caption} />
                                  </p>
                                )}
                              </div>

                              {(isDaily || isRevealed) && (
                                <button
                                  onClick={() => handleVote(entry)}
                                  disabled={!canVote}
                                  className={`w-full py-1.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-60 ${
                                    entry.is_voted
                                      ? 'bg-[#6C53A8] text-white'
                                      : 'bg-[#EDE6F7] text-[#5B4196] hover:bg-[#E1D5F4]'
                                  }`}
                                >
                                  <Flame className="w-3.5 h-3.5" />
                                  {entry.votes_count}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                );
              })()}
            </>
          )}
        </div>

        {/* Submit Entry Modal Overlay */}
        {showSubmit && ch && ch.status === 'active' && (
          <div
            className="absolute inset-0 z-50 bg-[#2B243A]/88 flex items-center justify-center p-4"
            onClick={() => setShowSubmit(false)}
          >
            <div
              className="w-full max-w-sm bg-[#FBF7F2] rounded-3xl p-4 shadow-xl space-y-3 max-h-[85vh] overflow-y-auto border border-[#EAE1D7]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[#2B243A]">
                  {isDaily ? 'Нова робота у марафон' : 'Твоя конкурсна робота'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowSubmit(false)}
                  className="w-7 h-7 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {error && (
                <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                  {error}
                </div>
              )}

              {isDaily && prompts.length > 0 && (
                <select
                  value={entryPromptId}
                  onChange={(e) => setEntryPromptId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold"
                >
                  <option value="">Без прив'язки до рефу</option>
                  {prompts.map((p) => (
                    <option key={p.id} value={p.id}>
                      Реф #{p.prompt_number}: {p.title} {p.is_active ? '(актуальний)' : ''}
                    </option>
                  ))}
                </select>
              )}

              {entryImage ? (
                <div className="relative rounded-2xl overflow-hidden border border-[#E4DAD0]">
                  <img src={entryImage} alt="" className="w-full max-h-56 object-contain bg-black/5" loading="lazy" decoding="async" />
                  <button
                    type="button"
                    onClick={() => setEntryImage('')}
                    className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="w-full py-7 rounded-2xl border-2 border-dashed border-[#D7BFE8] bg-white flex flex-col items-center justify-center gap-1.5 text-xs font-bold text-[#5B4196] cursor-pointer">
                  <ImagePlus className="w-6 h-6" />
                  {uploading ? 'Завантаження...' : 'Обрати зображення'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleUploadImage(e, setEntryImage)}
                    className="sr-only"
                  />
                </label>
              )}

              <input
                value={entryCaption}
                onChange={(e) => setEntryCaption(e.target.value)}
                placeholder="Короткий підпис (необов'язково)"
                maxLength={200}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs focus:outline-none focus:border-[#6C53A8]"
              />

              <button
                type="button"
                onClick={handleSubmitEntry}
                disabled={submitting || uploading || !entryImage}
                className="w-full py-2.5 rounded-xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-xs disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Публікація...' : 'Опублікувати роботу'}
              </button>
            </div>
          </div>
        )}

        {lightboxUrls && lightboxUrls.length > 0 && (
          <ZoomableLightbox
            artworks={lightboxUrls}
            initialIndex={lightboxIdx}
            onClose={() => setLightboxUrls(null)}
          />
        )}
        {showCreate && renderCreateEditModal()}
      </div>
    );
  }

  // --- Challenges List View ---
  const filteredChallenges = challenges.filter((c) => c.status === listTab);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#FBF7F2] relative">
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#2B243A]">Арт-челенджі MOKI</h2>
            <p className="text-[11px] text-[#6F6680]">Конкурси з дедлайном та відкриті щоденні марафони</p>
          </div>
          {(user.is_admin || user.is_verified) && (
            <button
              onClick={openCreateModal}
              className="px-3 py-1.5 rounded-xl bg-[#6C53A8] text-white text-xs font-extrabold flex items-center gap-1 shrink-0 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Створити
            </button>
          )}
        </div>

        {/* Active / Archive tabs */}
        <div className="p-1 rounded-2xl bg-[#EFE8F6] grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => setListTab('active')}
            className={`py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
              listTab === 'active' ? 'bg-[#6C53A8] text-white shadow-xs' : 'text-[#5B4196]'
            }`}
          >
            🔥 Активні ({challenges.filter((c) => c.status === 'active').length})
          </button>
          <button
            type="button"
            onClick={() => setListTab('finished')}
            className={`py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
              listTab === 'finished' ? 'bg-[#6C53A8] text-white shadow-xs' : 'text-[#5B4196]'
            }`}
          >
            🏁 Архів ({challenges.filter((c) => c.status === 'finished').length})
          </button>
        </div>

        {loading ? (
          <div className="text-center py-12 text-xs text-[#6F6680]">Завантаження челенджів...</div>
        ) : filteredChallenges.length === 0 ? (
          <div className="rounded-3xl bg-white border border-[#EAE1D7] p-6 text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center">
              <Trophy className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-extrabold text-[#2B243A]">
              {listTab === 'finished' ? 'Архів порожній' : 'Перший челендж уже скоро!'}
            </h3>
            <p className="text-xs text-[#6F6680] leading-relaxed">
              {listTab === 'finished'
                ? 'Завершені челенджі з’являться тут.'
                : 'Тут з’являться тематичні арт-конкурси та щоденні марафони спільноти.'}
            </p>
          </div>
        ) : (
          filteredChallenges.map((ch) => {
            const meta = parseCoverMeta(ch.cover_meta);
            const isDaily = ch.type === 'daily';
            return (
              <button
                key={ch.id}
                onClick={() => setSelectedId(ch.id)}
                className="w-full text-left rounded-3xl overflow-hidden bg-white border border-[#EAE1D7] hover:border-[#6C53A8]/60 shadow-sm transition cursor-pointer"
              >
                {ch.cover_url && (
                  <div className="relative w-full h-28 overflow-hidden">
                    <img
                      src={ch.cover_url}
                      alt={ch.title}
                      className="w-full h-full object-cover"
                      style={{
                        objectPosition: `${meta.x}% ${meta.y}%`,
                        transform: `scale(${meta.scale})`,
                      }}
                      loading="lazy" decoding="async"
                    />
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/80 text-white text-[10px] font-extrabold">
                      {isDaily ? '🔥 Марафон' : '🏆 Конкурс'}
                    </span>
                  </div>
                )}
                <div className="p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {!ch.cover_url && (
                        <span className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-extrabold">
                          {isDaily ? '🔥 Марафон' : '🏆 Конкурс'}
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          ch.status === 'active'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-[#EDE6F7] text-[#5B4196]'
                        }`}
                      >
                        {ch.status === 'active' ? 'Активний' : '🏁 Завершено'}
                      </span>
                    </div>
                    {!isDaily && ch.ends_at && (
                      <span className="text-[10px] font-bold text-[#6F6680]">
                        {formatDeadlineShort(ch.ends_at)}
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm font-extrabold text-[#2B243A]">{ch.title}</h3>
                  {ch.description && (
                    <p className="text-xs text-[#5E5470] line-clamp-2">
                      <RichText text={ch.description} plainPreview />
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1 text-[11px] font-bold text-[#6C53A8]">
                    <span className="flex items-center gap-3">
                      <span className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> {ch.entries_count} робіт
                      </span>
                      <span className="flex items-center gap-1">
                        <Flame className="w-3.5 h-3.5" /> {ch.votes_count} голосів
                      </span>
                    </span>
                    <span>Відкрити →</span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {showCreate && renderCreateEditModal()}
    </div>
  );
}
