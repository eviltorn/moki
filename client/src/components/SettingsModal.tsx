import { useEffect, useState } from 'react';
import { ImageCropModal } from './ImageCropModal';
import { motion } from 'framer-motion';
import { BookOpen, Coffee, ExternalLink, ImagePlus, MessageSquareHeart, Moon, Share2, Snowflake, Sparkles, Sun, X } from 'lucide-react';
import { api } from '../api';
import { PATCH_NOTES, SUPPORT_JAR_URL } from '../constants';
import { openExternalLink, openTelegramChat } from '../telegram';
import type { User } from '../types';
import { BionicText, setBionicReading, useBionicReading } from './BionicText';

interface Props {
  user: User;
  theme: 'light' | 'dark';
  snowEnabled: boolean;
  onChangeTheme: (next: 'light' | 'dark') => void;
  onToggleSnow: (next: boolean) => void;
  onUpdateUser: (data: Partial<User>) => Promise<void>;
  onShareInvite: () => void;
  onOpenFeedback: () => void;
  onClose: () => void;
}

const COVER_PRESETS = [
  '/uploads/covers/cover_1.png',
  '/uploads/covers/cover_2.png',
  '/uploads/covers/cover_3.png',
  '/uploads/covers/cover_4.png',
  '/uploads/covers/cover_5.png',
  '/uploads/covers/cover_6.png',
];

export function SettingsModal({
  user,
  theme,
  snowEnabled,
  onChangeTheme,
  onToggleSnow,
  onUpdateUser,
  onShareInvite,
  onOpenFeedback,
  onClose,
}: Props) {
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [showNsfw, setShowNsfw] = useState(user.show_nsfw);
  const [isOnline, setIsOnline] = useState(user.is_online);
  const [notificationsEnabled, setNotificationsEnabled] = useState(user.notifications_enabled ?? true);
  const [groupNotificationsEnabled, setGroupNotificationsEnabled] = useState(
    user.group_notifications_enabled ?? true
  );
  const [showChangelog, setShowChangelog] = useState(false);
  const [patchNotes, setPatchNotes] = useState<{ version: string; date: string; title?: string; items: string[] }[]>(
    () => PATCH_NOTES.map((p) => ({ ...p, items: [...p.items] }))
  );
  const bionicEnabled = useBionicReading();

  useEffect(() => {
    api
      .getPatchNotes()
      .then((res) => {
        if (res.notes && res.notes.length > 0) setPatchNotes(res.notes);
      })
      .catch(() => {});
  }, []);

  const [cropTask, setCropTask] = useState<{ file: File; kind: 'cover' | 'avatar' } | null>(null);

  const handleUploadCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type === 'image/gif') {
      uploadCroppedFile(file, 'cover');
      return;
    }
    setCropTask({ file, kind: 'cover' });
  };

  const handleUploadAvatar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type === 'image/gif') {
      uploadCroppedFile(file, 'avatar');
      return;
    }
    setCropTask({ file, kind: 'avatar' });
  };

  const uploadCroppedFile = async (file: File, kind: 'cover' | 'avatar') => {
    setCropTask(null);
    setUploadError('');
    if (kind === 'cover') setUploadingCover(true);
    else setUploadingAvatar(true);
    try {
      const res = await api.uploadImage(file);
      await onUpdateUser(kind === 'cover' ? { cover_url: res.url } : { avatar_url: res.url });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Не вдалося оновити зображення');
    } finally {
      if (kind === 'cover') setUploadingCover(false);
      else setUploadingAvatar(false);
    }
  };

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      className="absolute inset-0 z-50 bg-[#FBF7F2] flex flex-col"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[#EAE1D7] flex items-center justify-between">
        <div className="w-8" />
        <h2 className="text-base font-extrabold text-[#2B243A]">Налаштування</h2>
        <button
          onClick={onClose}
          className="w-8 h-8 rounded-full hover:bg-[#EDE6F7] flex items-center justify-center text-[#2B243A] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Theme */}
        <div>
          <h3 className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider mb-2">
            Оформлення
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={() => onChangeTheme('light')}
              className={`p-3 rounded-2xl border flex items-center justify-center gap-2 text-xs font-extrabold transition cursor-pointer ${
                theme === 'light'
                  ? 'bg-[#6C53A8] border-[#6C53A8] text-white shadow-sm'
                  : 'bg-white border-[#E4DAD0] text-[#3B3250]'
              }`}
            >
              <Sun className="w-4 h-4" /> Світла (Скетчбук)
            </button>
            <button
              onClick={() => onChangeTheme('dark')}
              className={`p-3 rounded-2xl border flex items-center justify-center gap-2 text-xs font-extrabold transition cursor-pointer ${
                theme === 'dark'
                  ? 'bg-[#6C53A8] border-[#6C53A8] text-white shadow-sm'
                  : 'bg-white border-[#E4DAD0] text-[#3B3250]'
              }`}
            >
              <Moon className="w-4 h-4" /> Темна (Студія)
            </button>
          </div>

          <button
            type="button"
            onClick={() => onToggleSnow(!snowEnabled)}
            className="mt-2.5 w-full p-3 rounded-2xl border border-[#E4DAD0] bg-white flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-left">
              <div className="w-8 h-8 rounded-xl bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center shrink-0">
                <Snowflake className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-extrabold text-[#2B243A]">Снігопад</div>
                <div className="text-[11px] text-[#6F6680]">Зимові сніжинки на фоні</div>
              </div>
            </div>
            <div
              className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                snowEnabled ? 'bg-[#6C53A8]' : 'bg-[#D6CFC7]'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  snowEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setBionicReading(!bionicEnabled)}
            className="mt-2.5 w-full p-3 rounded-2xl border border-[#E4DAD0] bg-white text-left space-y-2 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-[#2B243A]">Біонічний текст</div>
                  <div className="text-[11px] text-[#6F6680]">
                    Полегшує читання в чатах, анкетах і профілях для людей з РДУГ
                  </div>
                </div>
              </div>
              <div
                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                  bionicEnabled ? 'bg-[#6C53A8]' : 'bg-[#D6CFC7]'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    bionicEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </div>
            </div>
            <div className="px-2.5 py-2 rounded-xl bg-[#FBF7F2] border border-[#EAE1D7] text-[11px] text-[#3B3250] leading-relaxed">
              <BionicText
                force
                text="Початок кожного слова виділяється помітніше, щоб очам і мозку було легше читати тексти."
              />
            </div>
          </button>
        </div>

        {/* Profile Cover & Avatar */}
        <div className="space-y-3">
          <h3 className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider">
            Вигляд профілю
          </h3>
          {uploadError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {uploadError}
            </div>
          )}

          {/* Live mini preview of cover + avatar */}
          <div className="rounded-2xl overflow-hidden border border-[#E4DAD0] bg-white">
            <div className="relative h-24 bg-[#2B243A]">
              <img
                src={user.cover_url || '/uploads/covers/cover_3.png'}
                alt="Cover"
                className="w-full h-full object-cover"
                loading="lazy" decoding="async"
              />
              <label className="absolute right-2.5 bottom-2.5 px-2.5 py-1 rounded-xl bg-[#2B243A]/90 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" />
                {uploadingCover ? 'Завантаження...' : 'Змінити шапку (3:1)'}
                <input type="file" accept="image/*" onChange={handleUploadCover} className="sr-only" />
              </label>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src={user.avatar_url || '/artlink_logo.svg'}
                  alt=""
                  className="w-11 h-11 rounded-full object-cover border-2 border-[#D7BFE8]"
                />
                <div className="text-xs">
                  <div className="font-extrabold text-[#2B243A]">Аватар профілю</div>
                  <div className="text-[10px] text-[#6F6680]">Підтягується з Telegram або свій арт</div>
                </div>
              </div>
              <label className="px-2.5 py-1.5 rounded-xl bg-[#EDE6F7] text-[#5B4196] text-[11px] font-extrabold cursor-pointer">
                {uploadingAvatar ? '...' : 'Змінити'}
                <input type="file" accept="image/*" onChange={handleUploadAvatar} className="sr-only" />
              </label>
            </div>
          </div>

          {/* Preset Covers (ProfileBacks) */}
          <div>
            <div className="text-[11px] font-bold text-[#6F6680] mb-1.5">Або оберіть готову шапку:</div>
            <div className="grid grid-cols-3 gap-2">
              {COVER_PRESETS.map((preset) => (
                <button
                  key={preset}
                  onClick={() => onUpdateUser({ cover_url: preset })}
                  className={`h-14 rounded-xl overflow-hidden border-2 cursor-pointer transition ${
                    user.cover_url === preset ? 'border-[#6C53A8] scale-[1.02]' : 'border-transparent opacity-85 hover:opacity-100'
                  }`}
                >
                  <img src={preset} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Privacy & Content */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider">
            Приватність і контент
          </h3>
          <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white border border-[#E4DAD0] cursor-pointer">
            <span className="text-xs font-extrabold text-[#2B243A]">Сповіщення в Telegram-боті</span>
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={(e) => {
                setNotificationsEnabled(e.target.checked);
                onUpdateUser({ notifications_enabled: e.target.checked });
              }}
              className="w-4 h-4 accent-[#6C53A8]"
            />
          </label>
          {notificationsEnabled && (
            <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white border border-[#E4DAD0] cursor-pointer">
              <div>
                <div className="text-xs font-extrabold text-[#2B243A]">Сповіщення з групових чатів</div>
                <div className="text-[10px] text-[#6F6680]">Тільки з груп, до яких ви приєдналися (не частіше 1 разу на 15 хв)</div>
              </div>
              <input
                type="checkbox"
                checked={groupNotificationsEnabled}
                onChange={(e) => {
                  setGroupNotificationsEnabled(e.target.checked);
                  onUpdateUser({ group_notifications_enabled: e.target.checked });
                }}
                className="w-4 h-4 accent-[#6C53A8] shrink-0"
              />
            </label>
          )}
          <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white border border-[#E4DAD0] cursor-pointer">
            <span className="text-xs font-extrabold text-[#2B243A]">Показувати статус "Онлайн"</span>
            <input
              type="checkbox"
              checked={isOnline}
              onChange={(e) => {
                setIsOnline(e.target.checked);
                onUpdateUser({ is_online: e.target.checked });
              }}
              className="w-4 h-4 accent-[#6C53A8]"
            />
          </label>
          {(user.age === null || user.age >= 16) && (
            <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white border border-[#E4DAD0] cursor-pointer">
              <span className="text-xs font-extrabold text-[#2B243A]">Показувати 18+ NSFW анкети (мені є 18)</span>
              <input
                type="checkbox"
                checked={showNsfw}
                onChange={(e) => {
                  setShowNsfw(e.target.checked);
                  onUpdateUser({ show_nsfw: e.target.checked });
                }}
                className="w-4 h-4 accent-[#6C53A8]"
              />
            </label>
          )}
        </div>

        {/* Invite & Feedback */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-extrabold text-[#6F6680] uppercase tracking-wider">
            Спільнота та проєкти
          </h3>
          <button
            onClick={onOpenFeedback}
            className="w-full p-3.5 rounded-2xl bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] hover:brightness-105 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-sm"
          >
            <MessageSquareHeart className="w-4 h-4" />
            Залишити відгук про MOKI
          </button>

          <button
            onClick={onShareInvite}
            className="w-full p-3.5 rounded-2xl bg-[#EDE6F7] hover:bg-[#DFD2F2] text-[#4E3B7D] font-extrabold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            Запросити друзів у MOKI
          </button>

          <button
            onClick={() => {
              setShowChangelog(true);
              api.trackEvent('read_news').catch(() => {});
            }}
            className="w-full p-3.5 rounded-2xl bg-white border border-[#E4DAD0] hover:border-[#6C53A8]/60 text-[#2B243A] font-extrabold text-xs flex items-center justify-between transition cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#F3B76B]" />
              Що нового в MOKI (Патчноути)
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px]">
              {patchNotes[0]?.version ?? PATCH_NOTES[0].version}
            </span>
          </button>

          {/* Other Projects: Artotron */}
          <button
            type="button"
            onClick={() => openTelegramChat('artotron_bot')}
            className="artotron-card w-full p-3.5 rounded-2xl border hover:brightness-[0.98] text-left space-y-1.5 transition cursor-pointer shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-[#2589F5] text-white text-xs font-black flex items-center justify-center shrink-0 shadow-xs">
                  🎨
                </span>
                <span className="text-xs font-extrabold text-[#2B243A]">Артотрон</span>
              </div>
              <span className="artotron-badge inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2589F5]/15 text-[#1B6EC2] text-[10px] font-extrabold">
                @artotron_bot
                <ExternalLink className="w-3 h-3" />
              </span>
            </div>
            <p className="artotron-desc text-xs text-[#4A5568] leading-snug">
              Генератор ідей для художників - ще один творчий проєкт у Telegram.
            </p>
          </button>

          {/* Support Project (Monobank Jar) */}
          <button
            type="button"
            onClick={() => openExternalLink(SUPPORT_JAR_URL)}
            className="w-full p-3.5 rounded-2xl bg-white border border-[#E4DAD0] hover:border-[#6C53A8]/60 text-left space-y-2.5 transition cursor-pointer"
          >
            <div className="flex items-start gap-2.5">
              <Coffee className="w-4 h-4 text-[#FF5468] shrink-0 mt-0.5" />
              <div className="text-xs">
                <div className="font-extrabold text-[#2B243A]">Підтримка проєкту MOKI</div>
                <p className="text-[#6F6680] mt-0.5 leading-snug">
                  MOKI працює безкоштовно і без реклами. Донати на банку йдуть на оплату сервера та розвиток спільноти.
                </p>
              </div>
            </div>
            <div className="w-full py-2.5 rounded-xl bg-[#2B243A] text-white font-extrabold text-xs flex items-center justify-center gap-1.5">
              <span>Підтримати на Monobank</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#F3B76B]" />
            </div>
          </button>
        </div>
      </div>

      {/* Patch Notes Modal */}
      {showChangelog && (
        <div className="absolute inset-0 z-50 bg-[#1B1626]/88 flex items-center justify-center p-3">
          <div className="w-full max-w-sm h-[86%] max-h-[88%] bg-[#FBF7F2] rounded-3xl border border-[#EAE1D7] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 pt-3.5 pb-2.5 border-b border-[#EAE1D7] flex items-start justify-between gap-2 shrink-0">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <img src="/moki_logo_big.svg" alt="MOKI" className="h-6 object-contain" loading="lazy" decoding="async" />
                  <span className="text-[11px] font-extrabold text-[#6C53A8]">Твоя творча спільнота</span>
                </div>
                <div className="flex items-center gap-1.5 font-extrabold text-xs text-[#2B243A]">
                  <Sparkles className="w-3.5 h-3.5 text-[#F3B76B]" />
                  <span>Що нового в MOKI</span>
                </div>
              </div>
              <button
                onClick={() => setShowChangelog(false)}
                className="p-1 rounded-full hover:bg-[#EDE6F7] text-[#2B243A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {patchNotes.map((patch) => (
                <div key={patch.version} className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#6C53A8] text-white text-xs font-extrabold">
                      {patch.version}
                    </span>
                    <span className="text-[11px] font-bold text-[#8C829E]">{patch.date}</span>
                  </div>
                  <ul className="space-y-1.5 pt-1">
                    {patch.items.map((item, idx) => (
                      <li key={idx} className="text-xs text-[#3B3250] leading-relaxed flex gap-2">
                        <span className="text-[#FF5468] font-bold">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="p-3.5 border-t border-[#EAE1D7]">
              <button
                onClick={() => setShowChangelog(false)}
                className="w-full py-2.5 rounded-xl bg-[#6C53A8] text-white font-extrabold text-xs cursor-pointer"
              >
                Закрити
              </button>
            </div>
          </div>
        </div>
      )}
      {cropTask && (
        <ImageCropModal
          file={cropTask.file}
          aspect={cropTask.kind === 'cover' ? 3 : 1}
          outputWidth={cropTask.kind === 'cover' ? 1200 : 512}
          outputHeight={cropTask.kind === 'cover' ? 400 : 512}
          circle={cropTask.kind === 'avatar'}
          title={cropTask.kind === 'cover' ? 'Налаштувати шапку (3:1)' : 'Налаштувати аватар'}
          onCancel={() => setCropTask(null)}
          onConfirm={(cropped) => uploadCroppedFile(cropped, cropTask.kind)}
        />
      )}
    </motion.div>
  );
}
