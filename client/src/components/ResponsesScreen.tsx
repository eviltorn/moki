import { useState } from 'react';
import { Check, MessageCircle, Star, User as UserIcon, X } from 'lucide-react';
import type { AppResponse } from '../types';

interface Props {
  incoming: AppResponse[];
  outgoing: AppResponse[];
  onDecision: (id: number, status: 'accepted' | 'rejected') => void;
  onOpenUserProfile: (userId: number) => void;
  onOpenChat: (resp: AppResponse) => void;
  onTogglePinChat: (peerUserId: number) => void;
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
  incoming,
  outgoing,
  onDecision,
  onOpenUserProfile,
  onOpenChat,
  onTogglePinChat,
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
      const unreadDiff = (b.resp.unread_count ?? 0) - (a.resp.unread_count ?? 0);
      if (unreadDiff !== 0) return unreadDiff;
      const timeA = a.resp.last_message_at || a.resp.created_at || '';
      const timeB = b.resp.last_message_at || b.resp.created_at || '';
      if (timeA !== timeB) return timeB.localeCompare(timeA);
      return b.resp.id - a.resp.id;
    });

  const totalUnread = chats.reduce((sum, item) => sum + (item.resp.unread_count ?? 0), 0);
  const pendingIncoming = incoming.filter((r) => r.status !== 'accepted');
  const pendingOutgoing = outgoing.filter((r) => r.status !== 'accepted');
  const pendingCount = incoming.filter((r) => r.status === 'pending').length;

  const [tab, setTab] = useState<'chats' | 'incoming' | 'outgoing'>(() =>
    totalUnread > 0 ? 'chats' : pendingCount > 0 ? 'incoming' : chats.length > 0 ? 'chats' : 'incoming'
  );

  return (
    <div className="flex flex-col h-full bg-[#FBF7F2]">
      {/* Header */}
      <div className="px-4 pt-4 pb-3">
        <h1 className="text-xl font-extrabold text-[#2B243A] text-center">Відгуки та чати</h1>

        {/* 3-Tab Segmented Control: Чати | Вхідні | Вихідні */}
        <div className="mt-3 p-1 rounded-2xl bg-[#EFE8F6] grid grid-cols-3 gap-1">
          <button
            onClick={() => setTab('chats')}
            className={`py-2 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'chats' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            <span>💬 Чати</span>
            {totalUnread > 0 ? (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FF4F79] text-white">
                {totalUnread > 9 ? '9+' : totalUnread}
              </span>
            ) : (
              chats.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                    tab === 'chats' ? 'bg-white/25 text-white' : 'bg-[#6C53A8] text-white'
                  }`}
                >
                  {chats.length}
                </span>
              )
            )}
          </button>

          <button
            onClick={() => setTab('incoming')}
            className={`py-2 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'incoming' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            <span>Вхідні</span>
            {pendingCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                  tab === 'incoming' ? 'bg-white/25 text-white' : 'bg-[#E47982] text-white'
                }`}
              >
                {pendingCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setTab('outgoing')}
            className={`py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
              tab === 'outgoing' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            Вихідні ({pendingOutgoing.length})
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
              return (
                <div
                  key={resp.id}
                  onClick={() => onOpenChat(resp)}
                  className={`rounded-2xl p-3.5 border shadow-[0_2px_10px_rgba(43,36,58,0.04)] flex items-center gap-3 cursor-pointer transition ${
                    unread > 0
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
                      className={`w-12 h-12 rounded-full object-cover border ${
                        unread > 0 ? 'border-[#8B6FC9] border-2' : 'border-[#E6DDD2]'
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
                      <span className="font-extrabold text-[#2B243A] text-sm truncate">
                        {peer?.display_name ?? 'Митець'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {unread > 0 ? (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#FF4F79] text-white">
                            Нові ({unread > 9 ? '9+' : unread})
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-[#8C829E]">
                            {formatChatTime(resp.last_message_at || resp.created_at)}
                          </span>
                        )}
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
                        {resp.last_message}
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
        ) : (tab === 'incoming' ? pendingIncoming : pendingOutgoing).length === 0 ? (
          <div className="text-center py-12 px-6 text-sm text-[#6F6680]">
            {tab === 'incoming'
              ? 'Поки що немає нових вхідних відгуків. Перевір вкладку "💬 Чати", якщо вже є метчі!'
              : 'Поки що немає активних вихідних заявок. Перевір вкладку "💬 Чати"!'}
          </div>
        ) : (
          (tab === 'incoming' ? pendingIncoming : pendingOutgoing).map((resp) => {
            const peer = tab === 'incoming' ? resp.from_user : resp.to_user;
            return (
              <div
                key={resp.id}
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
                    />
                    {resp.status === 'pending' && tab === 'incoming' && (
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
                      <p className="text-xs text-[#4A415D] mt-1 leading-relaxed">{resp.message}</p>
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

                  {tab === 'incoming' && resp.status === 'pending' && (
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
