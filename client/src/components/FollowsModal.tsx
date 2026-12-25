import { useState } from 'react';
import { BadgeCheck, X } from 'lucide-react';
import type { FollowUser } from '../types';

interface Props {
  initialTab?: 'followers' | 'following';
  followers: FollowUser[];
  following: FollowUser[];
  onOpenUserProfile: (userId: number) => void;
  onClose: () => void;
}

export function FollowsModal({
  initialTab = 'followers',
  followers,
  following,
  onOpenUserProfile,
  onClose,
}: Props) {
  const [tab, setTab] = useState<'followers' | 'following'>(initialTab);
  const list = tab === 'followers' ? followers : following;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm max-h-[75vh] rounded-3xl bg-[#FBF7F2] border border-[#EAE1D7] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-3.5 border-b border-[#EAE1D7] flex items-center justify-between gap-2">
          <div className="flex-1 p-1 rounded-xl bg-[#EFE8F6] grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setTab('followers')}
              className={`py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition ${
                tab === 'followers' ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
              }`}
            >
              Підписники ({followers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('following')}
              className={`py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition ${
                tab === 'following' ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
              }`}
            >
              Підписки ({following.length})
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {list.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8C829E]">
              {tab === 'followers' ? 'Поки немає підписників.' : 'Поки немає підписок.'}
            </div>
          ) : (
            list.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  onClose();
                  onOpenUserProfile(u.id);
                }}
                className="w-full flex items-center gap-2.5 p-2 rounded-2xl bg-white border border-[#EAE1D7] hover:border-[#6C53A8]/40 text-left cursor-pointer transition"
              >
                <img
                  src={u.avatar_url || '/artlink_logo.svg'}
                  alt={u.display_name}
                  className="w-9 h-9 rounded-full object-cover border border-[#EAE1D7] shrink-0"
                  loading="lazy" decoding="async"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="text-xs font-extrabold text-[#2B243A] truncate">
                      {u.display_name}
                    </span>
                    {u.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />}
                  </div>
                  {u.username && <div className="text-[10px] text-[#8C829E]">@{u.username}</div>}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
