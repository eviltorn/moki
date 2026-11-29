import { useState } from 'react';
import { Check, MessageCircle, User as UserIcon, X } from 'lucide-react';
import type { AppResponse } from '../types';

interface Props {
  incoming: AppResponse[];
  outgoing: AppResponse[];
  onDecision: (id: number, status: 'accepted' | 'rejected') => void;
  onOpenUserProfile: (userId: number) => void;
  onOpenChat: (resp: AppResponse) => void;
}

export function ResponsesScreen({ incoming, outgoing, onDecision, onOpenUserProfile, onOpenChat }: Props) {
  const [tab, setTab] = useState<'incoming' | 'outgoing'>('incoming');
  const pendingCount = incoming.filter((r) => r.status === 'pending').length;
  const list = tab === 'incoming' ? incoming : outgoing;

  return (
    <div className="flex flex-col h-full bg-[#FBF7F2]">
      {/* Header */}
      <div className="px-4 pt-4 pb-3">
        <h1 className="text-xl font-extrabold text-[#2B243A] text-center">Мої відгуки</h1>

        {/* Segmented Control */}
        <div className="mt-3 p-1 rounded-2xl bg-[#EFE8F6] grid grid-cols-2 gap-1">
          <button
            onClick={() => setTab('incoming')}
            className={`py-2 rounded-xl text-sm font-extrabold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'incoming' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            <span>Вхідні</span>
            {pendingCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                  tab === 'incoming' ? 'bg-white/25 text-white' : 'bg-[#6C53A8] text-white'
                }`}
              >
                {pendingCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setTab('outgoing')}
            className={`py-2 rounded-xl text-sm font-extrabold transition cursor-pointer ${
              tab === 'outgoing' ? 'bg-[#6C53A8] text-white shadow-sm' : 'text-[#5B4196]'
            }`}
          >
            Вихідні ({outgoing.length})
          </button>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-2.5">
        {list.length === 0 ? (
          <div className="text-center py-12 px-6 text-sm text-[#6F6680]">
            {tab === 'incoming'
              ? 'Поки що немає вхідних відгуків. Створіть яскраву заявку, щоб вас помітили!'
              : 'Ви ще нікому не відгукувалися. Гортайте стрічку та знайомтеся з митцями!'}
          </div>
        ) : (
          list.map((resp) => {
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
                          resp.status === 'accepted'
                            ? 'bg-emerald-100 text-emerald-700'
                            : resp.status === 'rejected'
                            ? 'bg-stone-100 text-stone-500'
                            : 'bg-[#EDE6F7] text-[#5B4196]'
                        }`}
                      >
                        {resp.status === 'accepted'
                          ? '✨ Метч'
                          : resp.status === 'rejected'
                          ? 'Відхилено'
                          : 'Очікує'}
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

                {resp.status === 'accepted' && (
                  <button
                    onClick={() => onOpenChat(resp)}
                    className="w-full py-2.5 rounded-xl bg-[#2B243A] hover:bg-[#3B3250] text-[#FBF7F2] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4 text-[#D7BFE8]" />
                    Відкрити чат у MOKI
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
