import { useEffect, useState } from 'react';
import { BadgeCheck, Ban, BookOpen, Dices, ExternalLink, Link2, Lock, MessageSquarePlus, Pencil, Settings, Shield, Star, Trash2, Trophy, X } from 'lucide-react';
import { api } from '../api';
import { CATEGORY_META, EXPERIENCE_LEVELS, GENDER_OPTIONS } from '../constants';
import { openExternalLink, openTelegramChat } from '../telegram';
import type { Application, ContactItem, FollowUser, GenderOption, MePayload, User } from '../types';
import { AchievementsModal } from './AchievementsModal';
import { BionicText } from './BionicText';
import { FollowsModal } from './FollowsModal';
import { MiniArtotronModal } from './MiniArtotronModal';
import { getActiveProfileSkin } from '../utils/profileSkins';
import { TagSelector } from './TagSelector';

interface Props {
  me: MePayload;
  myApps: Application[];
  contacts: ContactItem[];
  onUpdateProfile: (data: Partial<User>) => Promise<void>;
  onEditApp: (app: Application) => void;
  onDeleteApp: (id: number) => Promise<void>;
  onOpenMyApp: (app: Application) => void;
  onOpenUserProfile: (userId: number) => void;
  onToggleFriend: (userId: number) => void;
  onToggleBlock: (userId: number) => void;
  onOpenAdmin: () => void;
  onOpenSettings: () => void;
  onOpenFeedback: () => void;
}

export function MyProfileScreen({
  me,
  myApps,
  contacts,
  onUpdateProfile,
  onEditApp,
  onDeleteApp,
  onOpenMyApp,
  onOpenUserProfile,
  onToggleFriend,
  onToggleBlock,
  onOpenAdmin,
  onOpenSettings,
  onOpenFeedback,
}: Props) {
  const [subTab, setSubTab] = useState<'apps' | 'contacts' | 'stats'>('apps');
  const [contactFilter, setContactFilter] = useState<'all' | 'favorites' | 'friends' | 'liked' | 'skipped' | 'blocked'>('all');
  const [editing, setEditing] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [rulesTab, setRulesTab] = useState<'rules' | 'faq'>('rules');
  const [showAchieves, setShowAchieves] = useState(false);
  const [showMiniArtotron, setShowMiniArtotron] = useState(false);
  const [followsData, setFollowsData] = useState<{ followers: FollowUser[]; following: FollowUser[] }>({
    followers: [],
    following: [],
  });
  const [showFollowsModal, setShowFollowsModal] = useState(false);
  const [activeBadgeId, setActiveBadgeId] = useState<string | null>(null);

  useEffect(() => {
    api
      .getUserFollows(me.user.id)
      .then((res) => setFollowsData({ followers: res.followers, following: res.following }))
      .catch(() => {});
  }, [me.user.id]);

  const [displayName, setDisplayName] = useState(me.user.display_name);
  const [username, setUsername] = useState(me.user.username);
  const [age, setAge] = useState(me.user.age ? String(me.user.age) : '');
  const [gender, setGender] = useState<GenderOption>(me.user.gender || 'unspecified');
  const [showNsfw, setShowNsfw] = useState(me.user.show_nsfw);
  const [bio, setBio] = useState(me.user.bio);
  const [profileLink, setProfileLink] = useState(me.user.profile_link ?? '');
  const [bdayMonth, setBdayMonth] = useState(() => (me.user.birthday ? me.user.birthday.split('-')[0] || '' : ''));
  const [bdayDay, setBdayDay] = useState(() => (me.user.birthday ? me.user.birthday.split('-')[1] || '' : ''));
  const [country, setCountry] = useState(me.user.country ?? '');
  const [city, setCity] = useState(me.user.city ?? '');
  const [timezone, setTimezone] = useState(me.user.timezone || 'Europe/Kyiv');
  const [experience, setExperience] = useState(me.user.experience);
  const [tags, setTags] = useState<string[]>(me.user.tags);
  const [saving, setSaving] = useState(false);
  const [profileError, setProfileError] = useState('');

  useEffect(() => {
    setProfileLink(me.user.profile_link ?? '');
  }, [me.user.profile_link]);

  const genderLabel = GENDER_OPTIONS.find((g) => g.value === me.user.gender)?.label ?? 'Не вказано';

  const handleSave = async () => {
    setProfileError('');
    if (age !== '') {
      const parsed = Number(age);
      if (!Number.isFinite(parsed) || parsed < 12 || parsed > 99) {
        setProfileError('Користуватися MOKI дозволено з 12 років (вкажіть вік від 12 до 99).');
        return;
      }
    }
    setSaving(true);
    try {
      await onUpdateProfile({
        display_name: displayName,
        username,
        age: age ? Number(age) : null,
        gender,
        show_nsfw: age && Number(age) < 16 ? false : showNsfw,
        bio,
        ...(me.user.is_verified ? { profile_link: profileLink } : {}),
        birthday: bdayMonth && bdayDay ? `${bdayMonth}-${bdayDay}` : '',
        country,
        city,
        timezone,
        experience,
        tags,
      });
      setEditing(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Не вдалося зберегти профіль');
    } finally {
      setSaving(false);
    }
  };

  const activeSkin = getActiveProfileSkin(me.user.display_badges, me.user.astroart_tier ?? 0, me.user.active_skin);
  const [virusIntroAnim, setVirusIntroAnim] = useState(false);

  useEffect(() => {
    if (activeSkin?.badgeId !== 'virus') return;
    try {
      if (localStorage.getItem('moki_virus_intro_pending') === '1') {
        localStorage.removeItem('moki_virus_intro_pending');
        setVirusIntroAnim(true);
        const t = window.setTimeout(() => setVirusIntroAnim(false), 1800);
        return () => window.clearTimeout(t);
      }
    } catch {
      // Ignore
    }
  }, [activeSkin?.badgeId]);

  return (
    <div className="flex flex-col h-full bg-[#FBF7F2] relative">
      {/* Header */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setShowRules(true);
              api.trackEvent('read_rules').catch(() => {});
            }}
            className="w-9 h-9 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
            title="Правила спільноти"
          >
            <BookOpen className="w-4 h-4" />
          </button>
          <button
            onClick={onOpenSettings}
            className="w-9 h-9 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
            title="Налаштування"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
        <h1 className="text-lg font-extrabold text-[#2B243A] text-center flex-1 truncate">Мій профіль</h1>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onOpenFeedback}
            className="w-9 h-9 rounded-full bg-[#FF4F79]/15 text-[#FF4F79] flex items-center justify-center cursor-pointer"
            title="Зворотній зв'язок"
          >
            <MessageSquarePlus className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowAchieves(true)}
            className="w-9 h-9 rounded-full bg-[#F3B76B]/20 text-[#D9822B] flex items-center justify-center cursor-pointer"
            title="Ачівки"
          >
            <Trophy className="w-4 h-4" />
          </button>
          {me.user.is_admin && (
            <button
              onClick={onOpenAdmin}
              className="w-9 h-9 rounded-full bg-[#2B243A] text-[#F3B76B] flex items-center justify-center cursor-pointer shadow-sm"
              title="Адмін-панель"
            >
              <Shield className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {/* User Cover Banner */}
        <div
          onClick={onOpenSettings}
          title="Змінити шапку в налаштуваннях"
          className="relative h-28 mt-1 cursor-pointer group"
        >
                <div
                  className={`relative w-full h-full rounded-2xl overflow-hidden bg-[#2B243A] shadow-xs border border-[#EAE1D7] ${
                    activeSkin?.coverClassName ?? ''
                  }`}
                >
                  <img
                    src={me.user.cover_url || '/uploads/covers/cover_3.png'}
                    alt="Обкладинка профілю"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition duration-300"
                    loading="lazy" decoding="async"
                  />
                  <div className="absolute inset-0 rounded-2xl bg-gradient-to-t from-[#2B243A]/45 via-transparent to-transparent pointer-events-none" />
                </div>
                {activeSkin?.coverLeft && activeSkin?.coverRight && (
                  <>
                    <img
                      src={activeSkin.coverLeft}
                      alt=""
                      aria-hidden="true"
                      loading="eager"
                      decoding="sync"
                      className={`pointer-events-none select-none absolute ${activeSkin.myCoverLeftClass ?? '-left-[16px] -top-[9px] h-[136px] w-[136px]'} max-w-none object-contain z-[5] ${
                        virusIntroAnim ? 'virus-slime-rise' : ''
                      }`}
                      style={{
                        filter: activeSkin.shadow,
                        animationDelay: virusIntroAnim ? '180ms' : undefined,
                      }}
                    />
                    <img
                      src={activeSkin.coverRight}
                      alt=""
                      aria-hidden="true"
                      loading="eager"
                      decoding="sync"
                      className={`pointer-events-none select-none absolute ${activeSkin.myCoverRightClass ?? '-right-[17px] -top-[9px] h-[136px] w-[136px]'} max-w-none object-contain z-[5] ${
                        virusIntroAnim ? 'virus-slime-rise' : ''
                      }`}
                      style={{
                        filter: activeSkin.shadow,
                        animationDelay: virusIntroAnim ? '320ms' : undefined,
                      }}
                    />
                  </>
                )}
              </div>

              {/* User Summary */}
              <div className="flex items-start gap-3.5 -mt-8 relative z-10">
                <div className="flex flex-col items-center shrink-0">
                  <div className="relative w-20 h-20">
                    {activeSkin?.avatarFrame && activeSkin.avatarLayer === 'under' && (
                      <img
                        src={activeSkin.avatarFrame}
                        alt=""
                        aria-hidden="true"
                        loading="eager"
                        decoding="sync"
                        className={`pointer-events-none select-none absolute -left-[15px] -top-[13px] w-[110px] h-[110px] max-w-none object-contain z-0 ${
                          virusIntroAnim ? 'virus-slime-rise' : ''
                        }`}
                        style={{ filter: activeSkin.shadow }}
                      />
                    )}
                    <img
                      src={me.user.avatar_url || '/artlink_logo.svg'}
                      alt={me.user.display_name}
                      className={`relative z-10 w-20 h-20 rounded-full object-cover shadow-md bg-[#2B243A] ${
                        activeSkin?.avatarFrame ? 'border-2 border-[#2B243A]/35' : 'border-4 border-[#FBF7F2]'
                      }`}
                    />
                    {activeSkin?.avatarFrame && activeSkin.avatarLayer === 'over' && (
                      <img
                        src={activeSkin.avatarFrame}
                        alt=""
                        aria-hidden="true"
                        loading="eager"
                        decoding="sync"
                        className={`pointer-events-none select-none absolute -left-[15px] -top-[13px] w-[110px] h-[110px] max-w-none object-contain z-20 ${
                          virusIntroAnim ? 'virus-slime-rise' : ''
                        }`}
                        style={{ filter: activeSkin.shadow }}
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMiniArtotron(true)}
                    className="mt-3 w-20 py-1.5 px-1 rounded-2xl bg-[#EDE6F7] hover:bg-[#E1D5F4] border border-[#EAE1D7] text-[#5B4196] flex flex-col items-center justify-center gap-0.5 transition active:scale-95 cursor-pointer shadow-xs"
                    title="Запустити Міні-Артотрон"
                  >
                    <Dices className="w-4 h-4" />
                    <span className="text-[9px] font-extrabold leading-tight text-center">
                      Міні<br />Артотрон
                    </span>
                  </button>
                </div>
                <div className="flex-1 min-w-0 pt-9">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold text-[#2B243A] truncate">
                {me.user.display_name}
                {me.user.is_birthday_today && <span className="ml-1" title="Сьогодні день народження!">🎂</span>}
              </h2>
              <button
                onClick={() => setEditing(true)}
                className="p-1.5 rounded-lg text-[#6C53A8] hover:bg-[#EDE6F7] cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {me.user.username && <p className="text-xs font-bold text-[#8C829E]">@{me.user.username}</p>}
              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-rose-500/12 text-[#E45D78] text-[10px] font-extrabold">
                ❤️ {me.user.likes_received ?? 0}
              </span>
              {me.user.is_verified && (
                <span
                  title="Перевірений профіль"
                  className="inline-flex items-center justify-center text-[#38BDF8]"
                >
                  <BadgeCheck className="w-4.5 h-4.5" />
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
            </div>
            {me.user.display_badges && me.user.display_badges.length > 0 && (
              <div className="relative mt-1.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {me.user.display_badges.slice(0, 5).map((b) => {
                    const isActive = activeBadgeId === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setActiveBadgeId(isActive ? null : b.id)}
                        title={b.title}
                        className={`w-7 h-7 rounded-full bg-transparent flex items-center justify-center transition cursor-pointer ${
                          isActive ? 'scale-115 drop-shadow-md' : 'hover:scale-110'
                        }`}
                      >
                        <img
                          src={b.badge_icon}
                          alt={b.title}
                          className="w-6.5 h-6.5 object-contain drop-shadow-[0_1px_2px_rgba(43,36,58,0.22)]"
                          loading="lazy" decoding="async"
                        />
                      </button>
                    );
                  })}
                </div>
                {activeBadgeId && (() => {
                  const activeBadge = me.user.display_badges?.find((b) => b.id === activeBadgeId);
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
            <div className="flex flex-wrap gap-1 mt-1.5">
              {me.user.tags.slice(0, 3).map((tag) => (
                <span key={tag} className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-bold">
                  {tag}
                </span>
              ))}
            </div>
            {me.user.is_verified && me.user.profile_link && (
              <button
                type="button"
                onClick={() => {
                  const url = me.user.profile_link!;
                  const tgMatch = url.match(/^https?:\/\/t\.me\/([a-zA-Z0-9_]+)/i);
                  if (tgMatch) openTelegramChat(tgMatch[1]);
                  else openExternalLink(url);
                }}
                className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#38BDF8]/12 border border-[#38BDF8]/30 text-[#38BDF8] text-[11px] font-extrabold hover:brightness-110 transition cursor-pointer max-w-full"
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{me.user.profile_link.replace(/^https?:\/\//i, '')}</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
              </button>
            )}
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-3 gap-2 mt-4 bg-white rounded-2xl p-3 border border-[#EAE1D7] text-center">
          <div>
            <div className="text-lg font-extrabold text-[#2B243A]">{me.stats.responses}</div>
            <div className="text-[11px] font-semibold text-[#6F6680]">Відгуки</div>
          </div>
          <button
            type="button"
            onClick={() => {
              setSubTab('contacts');
              setContactFilter('favorites');
            }}
            className="border-x border-[#F0E7DC] cursor-pointer hover:opacity-80 transition"
          >
            <div className="text-lg font-extrabold text-[#2B243A]">{me.stats.favorites}</div>
            <div className="text-[11px] font-semibold text-[#6C53A8]">В обраному ›</div>
          </button>
          <div>
            <div className="text-lg font-extrabold text-[#2B243A]">{me.stats.collaborations}</div>
            <div className="text-[11px] font-semibold text-[#6F6680]">Колаборації</div>
          </div>
        </div>

        {/* Edit Profile Button */}
        <button
          onClick={() => setEditing(true)}
          className="w-full mt-3 py-2.5 rounded-2xl bg-[#D7BFE8] hover:bg-[#CBB0E0] text-[#2B243A] font-extrabold text-sm transition cursor-pointer"
        >
          Редагувати профіль
        </button>

        {/* Sub-tabs */}
        <div className="grid grid-cols-3 gap-1.5 mt-4 p-1 rounded-2xl bg-[#EFE8F6]">
          {[
            { id: 'apps', label: 'Мої заявки' },
            { id: 'contacts', label: `Контакти (${contacts.length})` },
            { id: 'stats', label: 'Про себе' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as 'apps' | 'contacts' | 'stats')}
              className={`py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                subTab === t.id ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Sub-tab content */}
        <div className="mt-3 space-y-2.5">
          {subTab === 'apps' &&
            (myApps.length === 0 ? (
              <div className="text-center py-8 text-sm text-[#6F6680]">
                У вас ще немає заявок. Натисніть "+" внизу, щоб створити першу!
              </div>
            ) : (
              myApps.map((app) => (
                <div
                  key={app.id}
                  onClick={() => onOpenMyApp(app)}
                  className="bg-white rounded-2xl p-3 border border-[#EAE1D7] hover:border-[#6C53A8]/50 flex gap-3 items-center cursor-pointer transition"
                >
                  <img
                    src={app.artworks[0] || '/uploads/covers/cover_3.png'}
                    alt={app.title}
                    className="w-16 h-16 rounded-xl object-cover shrink-0"
                    loading="lazy" decoding="async"
                  />
                  <div className="flex-1 min-w-0">
                    <h3 className="font-extrabold text-sm text-[#2B243A] truncate">{app.title}</h3>
                    <p className="text-[11px] text-[#6F6680] line-clamp-1 mt-0.5"><BionicText text={app.description} /></p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      <span className="px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[10px] font-bold">
                        {CATEGORY_META[app.category]?.short}
                      </span>
                      {app.is_ai && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          🤖 ШІ
                        </span>
                      )}
                      {app.age_rating !== 'all' && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                          {app.age_rating}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between mt-1.5">
                      <span
                        className={`text-[11px] font-bold flex items-center gap-1 ${
                          app.status === 'revision'
                            ? 'text-amber-600'
                            : app.status === 'pending'
                            ? 'text-amber-600'
                            : 'text-emerald-600'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            app.status === 'active'
                              ? 'bg-emerald-500'
                              : app.status === 'pending' || app.status === 'revision'
                              ? 'bg-amber-500'
                              : 'bg-stone-400'
                          }`}
                        />
                        {app.status === 'active'
                          ? 'Активна'
                          : app.status === 'pending'
                          ? 'На модерації'
                          : app.status === 'revision'
                          ? 'Потребує змін'
                          : app.status}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditApp(app);
                          }}
                          className="text-[#6C53A8] hover:bg-[#EDE6F7] p-1 rounded-lg cursor-pointer"
                          title="Редагувати заявку"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteApp(app.id);
                          }}
                          className="text-[#E47982] hover:bg-red-50 p-1 rounded-lg cursor-pointer"
                          title="Видалити заявку"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    {app.status === 'revision' && app.moderation_note && (
                      <div className="mt-2 p-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800 leading-snug">
                        ⚠️ Модератор: {app.moderation_note}
                      </div>
                    )}
                  </div>
                </div>
              ))
            ))}

          {subTab === 'contacts' && (
            <div className="space-y-3">
              {/* Contact sub-filters */}
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {[
                  { id: 'all', label: 'Усі' },
                  { id: 'favorites', label: '🔖 Обране' },
                  { id: 'friends', label: '⭐ Друзі' },
                  { id: 'liked', label: '💜 Лайки' },
                  { id: 'skipped', label: '⏭️ Відсіяні' },
                  { id: 'blocked', label: '🚫 Блок' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setContactFilter(f.id as typeof contactFilter)}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition ${
                      contactFilter === f.id
                        ? 'bg-[#2B243A] text-white'
                        : 'bg-white border border-[#E4DAD0] text-[#4A415D]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {(() => {
                const filtered = contacts.filter((c) => {
                  if (contactFilter === 'favorites') return Boolean(c.is_favorited) && !c.is_blocked;
                  if (contactFilter === 'friends') return c.is_friend && !c.is_blocked;
                  if (contactFilter === 'liked') return (c.is_liked || c.is_matched) && !c.is_blocked;
                  if (contactFilter === 'skipped') return c.is_skipped && !c.is_blocked;
                  if (contactFilter === 'blocked') return c.is_blocked;
                  return !c.is_blocked;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="text-center py-8 text-xs text-[#6F6680]">
                      У цій вкладці контактів поки немає.
                    </div>
                  );
                }

                return filtered.map((c) => (
                  <div
                    key={c.user.id}
                    className={`bg-white rounded-2xl p-3 border flex items-center gap-3 ${
                      c.is_friend ? 'border-[#F3B76B]' : 'border-[#EAE1D7]'
                    }`}
                  >
                    <button
                      onClick={() => onOpenUserProfile(c.user.id)}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <img
                        src={c.user.avatar_url || '/artlink_logo.svg'}
                        alt={c.user.display_name}
                        className="w-12 h-12 rounded-full object-cover shrink-0 border border-[#E6DDD2]"
                        loading="lazy" decoding="async"
                      />
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-[#2B243A] truncate">
                          {c.user.display_name}
                          {c.user.age ? `, ${c.user.age}` : ''}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-0.5">
                          {c.is_friend && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[9px] font-extrabold">
                              ⭐ Друг
                            </span>
                          )}
                          {c.is_matched && (
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-700 text-[9px] font-extrabold">
                              Метч
                            </span>
                          )}
                          {!c.is_matched && c.is_liked && (
                            <span className="px-1.5 py-0.5 rounded-md bg-[#EDE6F7] text-[#5B4196] text-[9px] font-extrabold">
                              Лайк / Обране
                            </span>
                          )}
                          {c.is_skipped && !c.is_liked && !c.is_matched && (
                            <span className="px-1.5 py-0.5 rounded-md bg-stone-100 text-stone-600 text-[9px] font-extrabold">
                              Відсіяно
                            </span>
                          )}
                          {c.is_blocked && (
                            <span className="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[9px] font-extrabold">
                              Заблоковано
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {/* Friend Star & Personal Block buttons */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!c.is_blocked && (
                        <button
                          onClick={() => onToggleFriend(c.user.id)}
                          className={`w-8 h-8 rounded-xl flex items-center justify-center transition cursor-pointer ${
                            c.is_friend
                              ? 'bg-[#F3B76B] text-white'
                              : 'bg-[#F3ECE3] text-[#8C829E] hover:text-[#D28A2E]'
                          }`}
                          title={c.is_friend ? 'Прибрати з друзів' : 'Позначити як друга (закріпити зверху)'}
                        >
                          <Star className={`w-4 h-4 ${c.is_friend ? 'fill-current' : ''}`} />
                        </button>
                      )}
                      <button
                        onClick={() => onToggleBlock(c.user.id)}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center transition cursor-pointer ${
                          c.is_blocked
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#F3ECE3] text-[#8C829E] hover:text-[#E47982]'
                        }`}
                        title={c.is_blocked ? 'Розблокувати' : 'Заблокувати (прибрати зі стрічки назавжди)'}
                      >
                        <Ban className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ));
              })()}
            </div>
          )}

          {subTab === 'stats' && (
            <div className="bg-white rounded-2xl p-4 border border-[#EAE1D7] space-y-2.5 text-sm">
              <div>
                <span className="text-xs font-extrabold text-[#8C829E] uppercase">Біо</span>
                <p className="text-[#3B3250] mt-0.5">
                  {me.user.bio ? <BionicText text={me.user.bio} /> : 'Поки що не заповнено'}
                </p>
              </div>
              {me.user.is_verified && me.user.profile_link && (
                <div className="pt-1 border-t border-[#F3ECE3]">
                  <span className="text-xs font-extrabold text-[#8C829E] uppercase block mb-1">Посилання</span>
                  <button
                    type="button"
                    onClick={() => {
                      const url = me.user.profile_link!;
                      const tgMatch = url.match(/^https?:\/\/t\.me\/([a-zA-Z0-9_]+)/i);
                      if (tgMatch) openTelegramChat(tgMatch[1]);
                      else openExternalLink(url);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#38BDF8]/12 border border-[#38BDF8]/30 text-[#0284C7] dark:text-[#7DD3FC] text-xs font-extrabold hover:brightness-95 transition cursor-pointer max-w-full"
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{me.user.profile_link.replace(/^https?:\/\//i, '')}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
                  </button>
                </div>
              )}
              <div className="flex justify-between pt-1 border-t border-[#F3ECE3]">
                <span className="text-[#6F6680] font-semibold">Стать / займенники</span>
                <span className="font-extrabold text-[#2B243A]">{genderLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6F6680] font-semibold">Рівень досвіду</span>
                <span className="font-extrabold text-[#2B243A]">{me.user.experience}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6F6680] font-semibold">Часовий пояс</span>
                <span className="font-extrabold text-[#2B243A]">{me.user.timezone}</span>
              </div>
              {(me.user.country || me.user.city) && (
                <div className="flex justify-between">
                  <span className="text-[#6F6680] font-semibold">Локація</span>
                  <span className="font-extrabold text-[#2B243A]">
                    {[me.user.city, me.user.country].filter(Boolean).join(', ')}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Edit Profile Modal */}
      {editing && (
        <div className="absolute inset-0 z-50 bg-[#FBF7F2] flex flex-col">
          <div className="px-4 py-3.5 border-b border-[#EAE1D7] flex items-center justify-between">
            <h2 className="text-base font-extrabold text-[#2B243A]">Редагувати профіль</h2>
            <button onClick={() => setEditing(false)} className="p-1.5 rounded-full hover:bg-[#EDE6F7] cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
            {profileError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-600 text-xs font-bold">
                {profileError}
              </div>
            )}
            <div>
              <label className="text-xs font-extrabold text-[#6F6680]">Ім'я / псевдонім</label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-sm font-semibold"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-extrabold text-[#6F6680]">Telegram @username</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="username"
                  className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="text-xs font-extrabold text-[#6F6680]">Вік (12+)</label>
                <input
                  type="number"
                  min={13}
                  max={70}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="18"
                  className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-sm font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-extrabold text-[#6F6680]">Стать / займенники</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as GenderOption)}
                  className="w-full mt-1 px-3 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold"
                >
                  {GENDER_OPTIONS.map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-extrabold text-[#6F6680]">Рівень досвіду</label>
                <select
                  value={experience}
                  onChange={(e) => setExperience(e.target.value)}
                  className="w-full mt-1 px-3 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold"
                >
                  {EXPERIENCE_LEVELS.filter((l) => l !== 'Будь-який').map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-extrabold text-[#6F6680]">День народження (необов'язково, лише день і місяць)</label>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <select
                  value={bdayDay}
                  onChange={(e) => setBdayDay(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold"
                >
                  <option value="">День</option>
                  {Array.from({ length: 31 }, (_, i) => {
                    const val = String(i + 1).padStart(2, '0');
                    return (
                      <option key={val} value={val}>
                        {i + 1}
                      </option>
                    );
                  })}
                </select>
                <select
                  value={bdayMonth}
                  onChange={(e) => setBdayMonth(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold"
                >
                  <option value="">Місяць</option>
                  {[
                    'Січень',
                    'Лютий',
                    'Березень',
                    'Квітень',
                    'Травень',
                    'Червень',
                    'Липень',
                    'Серпень',
                    'Вересень',
                    'Жовтень',
                    'Листопад',
                    'Грудень',
                  ].map((label, idx) => (
                    <option key={label} value={String(idx + 1).padStart(2, '0')}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-extrabold text-[#6F6680]">Країна та місто (необов'язково)</label>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <input
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="Країна"
                  maxLength={60}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold"
                />
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Місто"
                  maxLength={60}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-extrabold text-[#6F6680]">Часовий пояс</label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full mt-1 px-3 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold"
              >
                <option value="Europe/Kyiv">Europe/Kyiv (UTC+2/+3)</option>
                <option value="Europe/Warsaw">Europe/Warsaw (UTC+1/+2)</option>
                <option value="Europe/Berlin">Europe/Berlin (UTC+1/+2)</option>
                <option value="Europe/London">Europe/London (UTC+0/+1)</option>
                <option value="America/New_York">America/New_York (UTC-5/-4)</option>
                <option value="America/Los_Angeles">America/Los_Angeles (UTC-8/-7)</option>
                <option value="Asia/Tokyo">Asia/Tokyo (UTC+9)</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-extrabold text-[#6F6680]">Про себе</label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={3}
                className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#E4DAD0] text-sm"
              />
            </div>

            {me.user.is_verified ? (
              <div>
                <label className="text-xs font-extrabold text-[#0284C7] dark:text-[#38BDF8] flex items-center gap-1">
                  <BadgeCheck className="w-3.5 h-3.5" />
                  Посилання в профілі (видно у всіх ваших анкетах)
                </label>
                <input
                  value={profileLink}
                  onChange={(e) => setProfileLink(e.target.value)}
                  placeholder="https://instagram.com/... або @channel"
                  className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#38BDF8]/50 text-sm font-semibold"
                />
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-[#F3ECE3]/70 border border-[#E4DAD0] flex items-start gap-2 text-xs text-[#6F6680]">
                <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#8C829E]" />
                <div>
                  <div className="font-extrabold text-[#3B3250]">Посилання в профілі</div>
                  <div className="text-[11px] leading-snug mt-0.5">
                    Слот для власного посилання у профілі та анкетах відкривається для перевірених акаунтів.
                  </div>
                </div>
              </div>
            )}

            {(!age || Number(age) >= 16) && (
              <label className="flex items-center justify-between p-3 rounded-xl bg-white border border-[#E4DAD0] cursor-pointer">
                <span className="text-xs font-extrabold text-[#2B243A]">Показувати 18+ NSFW анкети (мені є 18)</span>
                <input
                  type="checkbox"
                  checked={showNsfw}
                  onChange={(e) => setShowNsfw(e.target.checked)}
                  className="w-4 h-4 accent-[#6C53A8]"
                />
              </label>
            )}

            <div>
              <label className="text-xs font-extrabold text-[#6F6680] block mb-1.5">Ваші напрямки та теги</label>
              <TagSelector selected={tags} onChange={setTags} allowCustom maxTags={15} maxPerGroup={5} />
            </div>
          </div>
          <div className="p-4 border-t border-[#EAE1D7] space-y-2">
            {profileError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-500 text-xs font-bold">
                {profileError}
              </div>
            )}
            <button
              onClick={handleSave}
              disabled={saving}
              className="w-full py-3 rounded-2xl bg-[#6C53A8] text-white font-extrabold text-sm cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Збереження...' : 'Зберегти зміни'}
            </button>
          </div>
        </div>
      )}

      {/* Rules & FAQ Modal */}
      {showRules && (
        <div
          onClick={() => setShowRules(false)}
          className="absolute inset-0 z-50 bg-[#1B1626]/90 flex flex-col items-center justify-center p-4 gap-3"
        >
          <div className="flex flex-col items-center gap-1 shrink-0 pointer-events-none">
            <img src="/moki_logo_big.svg" alt="MOKI" className="h-11 object-contain drop-shadow" loading="lazy" decoding="async" />
            <span className="text-xs font-extrabold text-[#D7BFE8] tracking-wide">Твоя творча спільнота</span>
          </div>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm h-[72%] max-h-[76%] bg-[#FBF7F2] rounded-3xl p-5 shadow-xl flex flex-col gap-3"
          >
            <div className="flex items-center justify-between shrink-0">
              <h3 className="text-base font-extrabold text-[#2B243A]">Правила та ЧаПи MOKI</h3>
              <button onClick={() => setShowRules(false)} className="p-1 rounded-full hover:bg-[#EDE6F7] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#EFE8F6] shrink-0">
              <button
                type="button"
                onClick={() => setRulesTab('rules')}
                className={`py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                  rulesTab === 'rules' ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
                }`}
              >
                📜 Правила
              </button>
              <button
                type="button"
                onClick={() => setRulesTab('faq')}
                className={`py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                  rulesTab === 'faq' ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
                }`}
              >
                ❓ ЧаПи
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
              <p className="text-xs text-[#4A415D] whitespace-pre-line leading-relaxed">
                {rulesTab === 'rules'
                  ? me.rules
                  : me.faq?.trim() || 'Поки що ЧаПи не заповнені.'}
              </p>
            </div>
            <button
              onClick={() => setShowRules(false)}
              className="w-full py-2.5 rounded-xl bg-[#6C53A8] text-white font-bold text-sm cursor-pointer shrink-0"
            >
              Зрозуміло
            </button>
          </div>
        </div>
      )}
      {/* Achievements Modal (Artotron-style) */}
      {showAchieves && (
        <AchievementsModal
          activeSkin={me.user.active_skin}
          onSkinUpdated={(skinId) => {
            onUpdateProfile({ active_skin: skinId }).catch(() => {});
          }}
          onClose={() => setShowAchieves(false)}
        />
      )}
      {showMiniArtotron && (
        <MiniArtotronModal onClose={() => setShowMiniArtotron(false)} />
      )}
      {showFollowsModal && (
        <FollowsModal
          followers={followsData.followers}
          following={followsData.following}
          onOpenUserProfile={onOpenUserProfile}
          onClose={() => setShowFollowsModal(false)}
        />
      )}
    </div>
  );
}
