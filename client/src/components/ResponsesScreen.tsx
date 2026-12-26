import { useEffect, useState } from 'react';
import { BadgeCheck, BellOff, Briefcase, Check, ImagePlus, Lock, MessageCircle, Pin, Plus, Shield, Star, User as UserIcon, Users, X } from 'lucide-react';
import { api } from '../api';
import type { AppResponse, GroupChat, User } from '../types';
import { BionicText } from './BionicText';
import { BlogsSection } from './BlogsSection';

interface Props {
  currentUser: User;
  incoming: AppResponse[];
  outgoing: AppResponse[];
  groups: GroupChat[];
  isAdmin: boolean;
  canAccessGroups: boolean;
  canRequestNsfw: boolean;
  onGoProfile: () => void;
  onGoCreateApp: () => void;
  onDecision: (id: number, status: 'accepted' | 'rejected') => void;
  onWithdraw: (id: number) => void;
  onOpenUserProfile: (userId: number) => void;
  onOpenChat: (resp: AppResponse) => void;
  onOpenGroup: (group: GroupChat) => void;
  onCreateGroup: (title: string, description: string, isNsfw: boolean, avatarUrl: string, isAdminOnly?: boolean, isNews?: boolean) => Promise<void>;
  onRequestGroup: (title: string, description: string, isNsfw: boolean, avatarUrl: string) => Promise<void>;
  onTogglePinChat: (peerUserId: number) => void;
  onTogglePinGroup: (groupId: number) => void;
  onToggleFavoriteGroup: (groupId: number) => void;
}

function formatChatTime(raw?: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) {
    return d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' });
}

export function ResponsesScreen({
  currentUser,
  incoming,
  outgoing,
  groups,
  isAdmin,
  canAccessGroups,
  canRequestNsfw,
  onGoProfile,
  onGoCreateApp,
  onDecision,
  onWithdraw,
  onOpenUserProfile,
  onOpenChat,
  onOpenGroup,
  onCreateGroup,
  onRequestGroup,
  onTogglePinChat,
  onTogglePinGroup,
  onToggleFavoriteGroup,
}: Props) {
  // Deduplicate active chats by peer user ID so the same person never appears twice
  const rawChats = [
    ...incoming.filter((r) => r.status === 'accepted').map((r) => ({ resp: r, side: 'incoming' as const })),
    ...outgoing.filter((r) => r.status === 'accepted').map((r) => ({ resp: r, side: 'outgoing' as const })),
  ].sort((a, b) => a.resp.id - b.resp.id);

  const seenPeers = new Set<number>();
  const chats = rawChats
    .filter(({ resp, side }) => {
      const peerId = side === 'incoming' ? resp.from_user_id : resp.to_user_id;
      if (seenPeers.has(peerId)) return false;
      seenPeers.add(peerId);
      return true;
    })
    .sort((a, b) => {
      const pinnedDiff = Number(Boolean(b.resp.is_pinned)) - Number(Boolean(a.resp.is_pinned));
      if (pinnedDiff !== 0) return pinnedDiff;
      const timeA = a.resp.last_message_at || a.resp.created_at || '';
      const timeB = b.resp.last_message_at || b.resp.created_at || '';
      if (timeA !== timeB) return timeB.localeCompare(timeA);
      return b.resp.id - a.resp.id;
    });

  const totalUnread = chats.reduce((sum, item) => sum + (item.resp.unread_count ?? 0), 0);
  const totalGroupUnread = groups.reduce((sum, g) => sum + (g.is_muted ? 0 : g.unread_count ?? 0), 0);
  const pendingIncoming = incoming.filter((r) => r.status !== 'accepted');
  const pendingOutgoing = outgoing.filter((r) => r.status !== 'accepted');
  const pendingCount = incoming.filter((r) => r.status === 'pending').length;

  const [tab, setTab] = useState<'chats' | 'groups' | 'blogs' | 'requests'>(() =>
    totalUnread > 0 ? 'chats' : pendingCount > 0 ? 'requests' : chats.length > 0 ? 'chats' : 'requests'
  );
  const [blogsCount, setBlogsCount] = useState(0);
  const [newBlogsCount, setNewBlogsCount] = useState(0);
  const [latestBlogId, setLatestBlogId] = useState(0);

  useEffect(() => {
    let active = true;
    api
      .getBlogs({ filter: 'all' })
      .then((res) => {
        if (!active) return;
        const list = res.posts ?? [];
        setBlogsCount(list.length);
        const maxId = list.reduce((mx, p) => (p.id > mx ? p.id : mx), 0);
        setLatestBlogId(maxId);
        let lastSeen = 0;
        try {
          lastSeen = Number(localStorage.getItem('moki_blogs_last_seen_id') || 0);
        } catch {
          lastSeen = 0;
        }
        if (tab === 'blogs') {
          if (maxId > 0) {
            try {
              localStorage.setItem('moki_blogs_last_seen_id', String(maxId));
            } catch {
              // Ignore
            }
          }
          setNewBlogsCount(0);
        } else {
          const unseen = list.filter((p) => p.id > lastSeen && p.author_id !== currentUser.id).length;
          setNewBlogsCount(unseen);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser.id, tab]);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupTitle, setNewGroupTitle] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupNsfw, setNewGroupNsfw] = useState(false);
  const [newGroupAdminOnly, setNewGroupAdminOnly] = useState(false);
  const [newGroupIsNews, setNewGroupIsNews] = useState(false);
  const [newGroupAvatar, setNewGroupAvatar] = useState('');
  const [uploadingGroupAvatar, setUploadingGroupAvatar] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const handleUploadGroupAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingGroupAvatar(true);
    try {
      const res = await api.uploadImage(file);
      setNewGroupAvatar(res.url);
    } catch {
      // Ignore upload error
    } finally {
      setUploadingGroupAvatar(false);
      e.target.value = '';
    }
  };

  const handleCreateGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupTitle.trim() || creatingGroup) return;
    if (!isAdmin && newGroupDesc.trim().length < 5) return;
    setCreatingGroup(true);
    try {
      if (isAdmin) {
        await onCreateGroup(newGroupTitle.trim(), newGroupDesc.trim(), newGroupNsfw, newGroupAvatar, newGroupAdminOnly, newGroupIsNews);
      } else {
        await onRequestGroup(newGroupTitle.trim(), newGroupDesc.trim(), canRequestNsfw ? newGroupNsfw : false, newGroupAvatar);
      }
      setNewGroupTitle('');
      setNewGroupDesc('');
      setNewGroupNsfw(false);
      setNewGroupAdminOnly(false);
      setNewGroupIsNews(false);
      setNewGroupAvatar('');
      setShowCreateGroup(false);
    } finally {
      setCreatingGroup(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#FBF7F2]">
      {/* Header */}
      <div className="px-4 pt-4 pb-3">
        <h1 className="text-xl font-extrabold text-[#2B243A] text-center">Спілкування</h1>

        {/* 4-Tab Segmented Control: Чати | Групи | Блоги | Запити */}
        <div className="mt-3 p-1 rounded-2xl bg-[#EFE8F6] grid grid-cols-4 gap-1">
          <button
            onClick={() => setTab('chats')}
            className={`py-2 rounded-xl text-[11px] font-extrabold transition flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'chats' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            <span>Чати</span>
            {totalUnread > 0 ? (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-[#FF4F79] text-white">
                {totalUnread > 9 ? '9+' : totalUnread}
              </span>
            ) : (
              chats.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${
                    tab === 'chats' ? 'bg-white/25 text-white' : 'bg-[#6C53A8] text-white'
                  }`}
                >
                  {chats.length}
                </span>
              )
            )}
          </button>

          <button
            onClick={() => setTab('groups')}
            className={`py-2 rounded-xl text-[11px] font-extrabold transition flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'groups' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            <span>Групи</span>
            {totalGroupUnread > 0 ? (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-[#FF4F79] text-white">
                {totalGroupUnread > 9 ? '9+' : totalGroupUnread}
              </span>
            ) : (
              groups.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${
                    tab === 'groups' ? 'bg-white/25 text-white' : 'bg-[#6C53A8] text-white'
                  }`}
                >
                  {groups.length}
                </span>
              )
            )}
          </button>

          <button
            onClick={() => {
              setTab('blogs');
              setNewBlogsCount(0);
              if (latestBlogId > 0) {
                try {
                  localStorage.setItem('moki_blogs_last_seen_id', String(latestBlogId));
                } catch {
                  // Ignore
                }
              }
            }}
            className={`py-2 rounded-xl text-[11px] font-extrabold transition flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'blogs' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            <span>Блоги</span>
            {newBlogsCount > 0 ? (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-[#FF4F79] text-white">
                {newBlogsCount > 9 ? '9+' : `+${newBlogsCount}`}
              </span>
            ) : (
              blogsCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${
                    tab === 'blogs' ? 'bg-white/25 text-white' : 'bg-[#6C53A8] text-white'
                  }`}
                >
                  {blogsCount}
                </span>
              )
            )}
          </button>

          <button
            onClick={() => setTab('requests')}
            className={`py-2 rounded-xl text-[11px] font-extrabold transition flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'requests' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            <span>Запити</span>
            {(pendingCount > 0 || pendingOutgoing.length > 0) && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${
                  tab === 'requests'
                    ? 'bg-white/25 text-white'
                    : pendingCount > 0
                    ? 'bg-[#E47982] text-white'
                    : 'bg-[#6C53A8]/15 text-[#5B4196]'
                }`}
              >
                {pendingCount > 0 ? pendingCount : pendingOutgoing.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-2.5">
        {tab === 'chats' ? (
          chats.length === 0 ? (
            <div className="text-center py-12 px-6 text-sm text-[#6F6680]">
              Активних чатів поки немає. Коли ви або інший митець приймете відгук - чат з'явиться прямо тут!
            </div>
          ) : (
            chats.map(({ resp, side }) => {
              const peer = side === 'incoming' ? resp.from_user : resp.to_user;
              const peerId = side === 'incoming' ? resp.from_user_id : resp.to_user_id;
              const unread = resp.unread_count ?? 0;
              const isPinned = Boolean(resp.is_pinned);
              const isTech = Boolean(resp.is_tech);
              const isWork = Boolean(resp.is_work);
              return (
                <div
                  key={resp.id}
                  onClick={() => onOpenChat(resp)}
                  className={`rounded-2xl p-3.5 border shadow-[0_2px_10px_rgba(43,36,58,0.04)] flex items-center gap-3 cursor-pointer transition ${
                    isTech
                      ? 'bg-rose-500/10 border-rose-500/75 hover:border-rose-500'
                      : isWork
                      ? 'bg-emerald-500/10 border-emerald-500/70 hover:border-emerald-500'
                      : unread > 0
                      ? 'bg-[#F3ECFC] border-[#8B6FC9] hover:border-[#6C53A8]'
                      : isPinned
                      ? 'bg-white border-[#F3B76B]/85 hover:border-[#E29F4C]'
                      : 'bg-white border-[#EAE1D7] hover:border-[#6C53A8]/50'
                  }`}
                >
                  <div className="relative shrink-0">
                    <img
                      src={peer?.avatar_url || '/artlink_logo.svg'}
                      alt={peer?.display_name}
                      loading="lazy"
                      decoding="async"
                      className={`w-12 h-12 rounded-full object-cover border ${
                        isTech
                          ? 'border-rose-500 border-2'
                          : isWork
                          ? 'border-emerald-500 border-2'
                          : unread > 0
                          ? 'border-[#8B6FC9] border-2'
                          : 'border-[#E6DDD2]'
                      }`}
                    />
                    {unread > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#FF4F79] text-white text-[10px] font-extrabold flex items-center justify-center shadow">
                        {unread > 9 ? '9+' : unread}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-extrabold text-[#2B243A] text-sm truncate">
                          {peer?.display_name ?? 'Митець'}
                        </span>
                        {peer?.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                        {isTech && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-500 text-[9px] font-extrabold shrink-0">
                            <Shield className="w-2.5 h-2.5" />
                            Технічний
                          </span>
                        )}
                        {!isTech && isWork && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 text-[9px] font-extrabold shrink-0">
                            <Briefcase className="w-2.5 h-2.5" />
                            Робочий
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[10px] font-bold ${
                            unread > 0 ? 'text-[#FF4F79] font-extrabold' : 'text-[#8C829E]'
                          }`}
                        >
                          {formatChatTime(resp.last_message_at || resp.created_at)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePinChat(peerId);
                          }}
                          title={isPinned ? 'Прибрати з обраних чатів' : 'Закріпити чат нагорі'}
                          className={`p-1 rounded-lg transition cursor-pointer ${
                            isPinned
                              ? 'text-[#E59E35] hover:bg-[#F8E7CE]'
                              : 'text-[#B5ACBF] hover:text-[#E59E35] hover:bg-[#EFE8F6]'
                          }`}
                        >
                          <Star className={`w-4 h-4 ${isPinned ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>
                    {resp.last_message ? (
                      <p
                        className={`text-xs truncate mt-1 ${
                          unread > 0 ? 'text-[#2B243A] font-extrabold' : 'text-[#5E5470] font-semibold'
                        }`}
                      >
                        <BionicText text={resp.last_message} />
                      </p>
                    ) : (
                      <>
                        {resp.application && (
                          <p className="text-[11px] font-bold text-[#8C829E] truncate mt-0.5">
                            {resp.application.title}
                          </p>
                        )}
                        <p className="text-xs text-[#6C53A8] font-bold mt-1 flex items-center gap-1">
                          <MessageCircle className="w-3.5 h-3.5" />
                          Натисни, щоб відкрити чат
                        </p>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )
        ) : tab === 'groups' ? (
          !canAccessGroups ? (
            <div className="bg-white rounded-3xl p-6 border border-[#EAE1D7] text-center space-y-3 mt-2">
              <div className="w-12 h-12 rounded-2xl bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-extrabold text-[#2B243A]">Групові чати закриті для гостей</h3>
              <p className="text-xs text-[#6F6680] leading-relaxed">
                Щоб читати та спілкуватися в групових чатах MOKI, заповніть профіль (вік та "Про себе") і створіть хоча б одну анкету.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={onGoProfile}
                  className="py-2.5 rounded-2xl bg-[#EDE6F7] text-[#4E3B7D] text-xs font-extrabold cursor-pointer"
                >
                  Мій профіль
                </button>
                <button
                  type="button"
                  onClick={onGoCreateApp}
                  className="py-2.5 rounded-2xl bg-[#6C53A8] text-white text-xs font-extrabold cursor-pointer"
                >
                  + Анкета
                </button>
              </div>
            </div>
          ) : (
          <div className="space-y-2.5">
            <div>
              {!showCreateGroup ? (
                <button
                  type="button"
                  onClick={() => setShowCreateGroup(true)}
                  className="w-full py-2.5 rounded-2xl bg-[#6C53A8] hover:bg-[#5D4696] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
                >
                  <Plus className="w-4 h-4" />
                  {isAdmin ? 'Створити груповий чат' : 'Запропонувати груповий чат'}
                </button>
              ) : (
                <form
                  onSubmit={handleCreateGroupSubmit}
                  className="bg-white rounded-2xl p-3.5 border border-[#EAE1D7] space-y-2"
                >
                  <div className="text-xs font-extrabold text-[#2B243A]">
                    {isAdmin ? 'Новий груповий чат' : 'Запит на створення групового чату'}
                  </div>
                  {!isAdmin && (
                    <p className="text-[11px] text-[#6F6680] leading-snug">
                      Запит потрапить до модераторів. Після схвалення чат з'явиться в цьому списку!
                    </p>
                  )}
                  <div className="flex items-center gap-2.5">
                    <div className="relative w-11 h-11 rounded-full bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center shrink-0 overflow-hidden border border-[#E4DAD0]">
                      {newGroupAvatar ? (
                        <img src={newGroupAvatar} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                      ) : (
                        <Users className="w-5 h-5" />
                      )}
                    </div>
                    <label className="px-3 py-1.5 rounded-xl bg-[#EDE6F7] hover:bg-[#E1D4F4] text-[#4E3B7D] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition">
                      <ImagePlus className="w-3.5 h-3.5" />
                      {uploadingGroupAvatar ? 'Завантаження...' : newGroupAvatar ? 'Змінити аватарку' : 'Аватарка (необов\'язково)'}
                      <input type="file" accept="image/*" onChange={handleUploadGroupAvatar} className="sr-only" />
                    </label>
                    {newGroupAvatar && (
                      <button
                        type="button"
                        onClick={() => setNewGroupAvatar('')}
                        className="p-1.5 rounded-full text-[#8C829E] hover:text-rose-500 cursor-pointer"
                        title="Прибрати аватарку"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <input
                    value={newGroupTitle}
                    onChange={(e) => setNewGroupTitle(e.target.value)}
                    placeholder="Назва (напр. 3D-арт, Анімація, Комікси)"
                    maxLength={80}
                    className="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E4DAD0] text-xs font-semibold text-[#2B243A]"
                  />
                  <textarea
                    value={newGroupDesc}
                    onChange={(e) => setNewGroupDesc(e.target.value)}
                    placeholder={isAdmin ? "Короткий опис (необов'язково)" : 'Про що буде чат і для кого (мін. 5 символів)'}
                    maxLength={240}
                    rows={2}
                    className="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E4DAD0] text-xs text-[#2B243A] resize-none"
                  />
                  {(isAdmin || canRequestNsfw) && (
                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E4DAD0] cursor-pointer">
                      <span className="text-[11px] font-bold text-[#2B243A]">
                        🔞 Чат 18+ (буде прихований для неповнолітніх)
                      </span>
                      <input
                        type="checkbox"
                        checked={newGroupNsfw}
                        onChange={(e) => setNewGroupNsfw(e.target.checked)}
                        className="w-4 h-4 accent-rose-500"
                      />
                    </label>
                  )}
                  {isAdmin && (
                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#EDE6F7]/70 border border-[#6C53A8]/30 cursor-pointer">
                      <span className="text-[11px] font-bold text-[#2B243A]">
                        🛡️ Технічний чат (видимий лише адмінам і модерам)
                      </span>
                      <input
                        type="checkbox"
                        checked={newGroupAdminOnly}
                        onChange={(e) => setNewGroupAdminOnly(e.target.checked)}
                        className="w-4 h-4 accent-[#6C53A8]"
                      />
                    </label>
                  )}
                  {isAdmin && (
                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 cursor-pointer">
                      <span className="text-[11px] font-bold text-[#2B243A]">
                        📢 Новинний канал (коментувати не можна)
                      </span>
                      <input
                        type="checkbox"
                        checked={newGroupIsNews}
                        onChange={(e) => setNewGroupIsNews(e.target.checked)}
                        className="w-4 h-4 accent-[#6C53A8]"
                      />
                    </label>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateGroup(false);
                        setNewGroupNsfw(false);
                        setNewGroupAdminOnly(false);
                        setNewGroupIsNews(false);
                      }}
                      className="py-2 rounded-xl border border-[#E4DAD0] text-xs font-bold text-[#6F6680] cursor-pointer"
                    >
                      Скасувати
                    </button>
                    <button
                      type="submit"
                      disabled={
                        creatingGroup ||
                        newGroupTitle.trim().length < (isAdmin ? 2 : 3) ||
                        (!isAdmin && newGroupDesc.trim().length < 5)
                      }
                      className="py-2 rounded-xl bg-[#6C53A8] text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                    >
                      {creatingGroup ? 'Надсилаємо...' : isAdmin ? 'Створити' : 'Надіслати запит'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {groups.length === 0 ? (
              <div className="text-center py-12 px-6 text-sm text-[#6F6680]">
                Групових чатів поки немає. Коли адміністрація відкриє чат для челенджу чи спільноти - він з'явиться тут!
              </div>
            ) : (
              groups.map((g) => (
                <div
                  key={g.id}
                  onClick={() => onOpenGroup(g)}
                  className={`rounded-2xl p-3.5 border shadow-[0_2px_10px_rgba(43,36,58,0.04)] flex items-center gap-3 cursor-pointer transition ${
                    g.unread_count > 0
                      ? 'bg-[#F3ECFC] border-[#8B6FC9] hover:border-[#6C53A8]'
                      : g.is_pinned
                      ? 'bg-white border-[#8B6FC9]/60 hover:border-[#6C53A8]'
                      : 'bg-white border-[#EAE1D7] hover:border-[#6C53A8]/50'
                  }`}
                >
                  <div className="relative w-12 h-12 rounded-full bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center shrink-0">
                    {g.avatar_url ? (
                      <img
                        src={g.avatar_url}
                        alt={g.title}
                        className="w-12 h-12 rounded-full object-cover border border-[#E6DDD2]"
                        loading="lazy" decoding="async"
                      />
                    ) : (
                      <Users className="w-6 h-6" />
                    )}
                    {g.unread_count > 0 && (
                      <span
                        className={`absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full text-white text-[10px] font-extrabold flex items-center justify-center shadow ${
                          g.is_muted ? 'bg-[#8C829E]' : 'bg-[#FF4F79]'
                        }`}
                      >
                        {g.unread_count > 9 ? '9+' : g.unread_count}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {g.is_pinned && (
                          <Pin className="w-3.5 h-3.5 text-[#6C53A8] fill-[#6C53A8]/30 shrink-0" aria-label="Закріплено" />
                        )}
                        <span className="font-extrabold text-[#2B243A] text-sm truncate">{g.title}</span>
                        {g.is_admin_only && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#6C53A8]/15 text-[#6C53A8] text-[9px] font-extrabold shrink-0">
                            🛡️ Адміни
                          </span>
                        )}
                        {g.is_nsfw && (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-500 text-[9px] font-extrabold shrink-0">
                            18+
                          </span>
                        )}
                        {g.is_muted && (
                          <BellOff className="w-3.5 h-3.5 text-[#8C829E] shrink-0" />
                        )}
                      </div>
                      <span className="text-[10px] font-bold text-[#8C829E] shrink-0">
                        {formatChatTime(g.last_message_at || g.created_at)}
                      </span>
                    </div>
                    {g.last_message ? (
                      <p
                        className={`text-xs truncate mt-0.5 ${
                          g.unread_count > 0 ? 'text-[#2B243A] font-extrabold' : 'text-[#5E5470] font-semibold'
                        }`}
                      >
                        <BionicText text={g.last_message} />
                      </p>
                    ) : (
                      g.description && (
                        <p className="text-xs text-[#6F6680] truncate mt-0.5"><BionicText text={g.description} /></p>
                      )
                    )}
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <div className="text-[10px] font-bold text-[#8C829E] truncate">
                        👥 {g.member_count} учасн. · 💬 {g.message_count ?? 0} пов. {!g.is_member && '· Натисни, щоб приєднатися'}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePinGroup(g.id);
                            }}
                            title={g.is_pinned ? 'Відкріпити групу для всіх' : 'Закріпити групу зверху для всіх'}
                            className={`p-1 rounded-lg transition cursor-pointer ${
                              g.is_pinned
                                ? 'bg-[#6C53A8]/15 text-[#6C53A8]'
                                : 'text-[#8C829E] hover:text-[#6C53A8] hover:bg-[#EDE6F7]'
                            }`}
                          >
                            <Pin className={`w-3.5 h-3.5 ${g.is_pinned ? 'fill-current' : ''}`} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavoriteGroup(g.id);
                          }}
                          title={g.is_favorite ? 'Прибрати з обраних' : 'Закріпити в обраних для себе'}
                          className={`p-1 rounded-lg transition cursor-pointer ${
                            g.is_favorite
                              ? 'text-amber-500'
                              : 'text-[#8C829E] hover:text-amber-500'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${g.is_favorite ? 'fill-amber-400' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          )
        ) : tab === 'blogs' ? (
          <BlogsSection currentUser={currentUser} onOpenUserProfile={onOpenUserProfile} />
        ) : pendingIncoming.length === 0 && pendingOutgoing.length === 0 ? (
          <div className="text-center py-12 px-6 text-sm text-[#6F6680]">
            Поки що немає активних вхідних чи вихідних запитів. Перевір вкладку "💬 Чати", якщо вже є метчі!
          </div>
        ) : (
          [
            ...pendingIncoming.map((resp) => ({ resp, direction: 'incoming' as const })),
            ...pendingOutgoing.map((resp) => ({ resp, direction: 'outgoing' as const })),
          ].map(({ resp, direction }) => {
            const peer = direction === 'incoming' ? resp.from_user : resp.to_user;
            return (
              <div
                key={`${direction}-${resp.id}`}
                className="bg-white rounded-2xl p-3.5 border border-[#EAE1D7] shadow-[0_2px_10px_rgba(43,36,58,0.04)] space-y-2.5"
              >
                <div className="flex items-start gap-3">
                  <button
                    onClick={() => peer && onOpenUserProfile(peer.id)}
                    className="relative shrink-0 cursor-pointer"
                    title="Переглянути профіль"
                  >
                    <img
                      src={peer?.avatar_url || '/artlink_logo.svg'}
                      alt={peer?.display_name}
                      className="w-12 h-12 rounded-full object-cover border border-[#E6DDD2]"
                      loading="lazy" decoding="async"
                    />
                    {resp.status === 'pending' && direction === 'incoming' && (
                      <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#6C53A8] border-2 border-white" />
                    )}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        onClick={() => peer && onOpenUserProfile(peer.id)}
                        className="font-extrabold text-[#2B243A] text-sm truncate hover:underline cursor-pointer"
                      >
                        {peer?.display_name ?? 'Митець'}
                      </button>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                          resp.status === 'rejected'
                            ? 'bg-stone-100 text-stone-500'
                            : 'bg-[#EDE6F7] text-[#5B4196]'
                        }`}
                      >
                        {resp.status === 'rejected' ? 'Відхилено' : 'Очікує'}
                      </span>
                    </div>

                    {resp.application && (
                      <p className="text-[11px] font-bold text-[#8C829E] truncate mt-0.5">
                        Заявка: {resp.application.title}
                      </p>
                    )}

                    {resp.kind === 'like' ? (
                      <p className="text-xs font-bold text-[#E83A65] mt-1">❤️ Вподобав(-ла) вашу анкету</p>
                    ) : (
                      <p className="text-xs text-[#4A415D] mt-1 leading-relaxed"><BionicText text={resp.message} /></p>
                    )}
                  </div>
                </div>

                {/* View Profile + Accept/Reject Actions */}
                <div className="flex gap-2 pt-1">
                  {peer && (
                    <button
                      onClick={() => onOpenUserProfile(peer.id)}
                      className="px-3 py-2 rounded-xl bg-[#EDE6F7] hover:bg-[#DFD2F2] text-[#4E3B7D] font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <UserIcon className="w-3.5 h-3.5" />
                      Профіль
                    </button>
                  )}

                  {direction === 'outgoing' && resp.status !== 'accepted' && (
                    <button
                      type="button"
                      onClick={() => onWithdraw(resp.id)}
                      className="px-3.5 py-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-500 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer transition"
                    >
                      <X className="w-3.5 h-3.5" />
                      Відкликати
                    </button>
                  )}

                  {direction === 'incoming' && resp.status === 'pending' && (
                    <>
                      <button
                        onClick={() => onDecision(resp.id, 'accepted')}
                        className="flex-1 py-2 rounded-xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Прийняти
                      </button>
                      <button
                        onClick={() => onDecision(resp.id, 'rejected')}
                        className="px-3.5 py-2 rounded-xl bg-[#F3ECE3] text-[#6F6680] font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
