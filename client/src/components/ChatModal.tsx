import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ExternalLink, Send, Share2 } from 'lucide-react';
import { api } from '../api';
import { haptic, hapticSuccess, openTelegramChat } from '../telegram';
import type { AppResponse, ChatMessage, User } from '../types';

interface Props {
  response: AppResponse;
  currentUser: User;
  onClose: () => void;
  onOpenUserProfile: (userId: number) => void;
}

export function ChatModal({ response: initialResponse, currentUser, onClose, onOpenUserProfile }: Props) {
  const [resp, setResp] = useState<AppResponse>(initialResponse);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const isFromMe = resp.from_user_id === currentUser.id;
  const peer = isFromMe ? resp.to_user : resp.from_user;
  const iSharedTg = isFromMe ? resp.from_shared_tg : resp.to_shared_tg;
  const peerSharedTg = isFromMe ? resp.to_shared_tg : resp.from_shared_tg;

  const loadMessages = async () => {
    try {
      const data = await api.getChatMessages(resp.id);
      setResp(data.response);
      setMessages(data.messages);
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    loadMessages();
    const timer = setInterval(loadMessages, 3500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resp.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await api.sendChatMessage(resp.id, clean);
      setMessages((prev) => [...prev, res.message]);
      setText('');
      haptic('light');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося надіслати');
    } finally {
      setSending(false);
    }
  };

  const handleShareTelegram = async () => {
    setSharing(true);
    setError('');
    try {
      const res = await api.shareTelegramInChat(resp.id);
      setResp(res.response);
      hapticSuccess();
      await loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося поділитися контактом');
    } finally {
      setSharing(false);
    }
  };

  return (
    <motion.div
      initial={{ x: '100%' }}
      animate={{ x: 0 }}
      exit={{ x: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      className="absolute inset-0 z-50 bg-[#FBF7F2] flex flex-col"
    >
      {/* Header */}
      <div className="bg-[#2B243A] text-[#FBF7F2] px-3 py-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => peer && onOpenUserProfile(peer.id)}
            className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
          >
            <img
              src={peer?.avatar_url || '/artlink_logo.svg'}
              alt=""
              className="w-9 h-9 rounded-full object-cover border border-white/20 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">{peer?.display_name ?? 'Митець'}</div>
              <div className="text-[10px] text-white/65 truncate">
                {peerSharedTg && peer?.username ? `@${peer.username}` : 'Внутрішній чат MOKI'}
              </div>
            </div>
          </button>
        </div>

        {peerSharedTg && peer?.username ? (
          <button
            onClick={() => openTelegramChat(peer.username)}
            className="px-2.5 py-1.5 rounded-xl bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            В Telegram
          </button>
        ) : !iSharedTg ? (
          <button
            onClick={handleShareTelegram}
            disabled={sharing}
            className="px-2.5 py-1.5 rounded-xl bg-[#6C53A8] hover:bg-[#7A5EB8] text-white text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Share2 className="w-3.5 h-3.5" />
            Дати TG
          </button>
        ) : (
          <span className="px-2 py-1 rounded-lg bg-white/10 text-[10px] font-bold text-white/70 shrink-0">
            TG надіслано
          </span>
        )}
      </div>

      {/* Info Banner */}
      <div className="px-3 py-2 bg-[#EFE8F6] border-b border-[#EAE1D7] text-[11px] font-semibold text-[#514273] text-center">
        Поспілкуйтеся тут, а коли довірятимете одне одному - натисніть "Дати TG" зверху.
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2">
        {resp.message && (
          <div className="mx-auto max-w-[90%] rounded-2xl bg-[#EFE8F6] px-3.5 py-2 text-center text-xs text-[#4E3B7D]">
            <span className="font-extrabold">Перший відгук:</span> {resp.message}
          </div>
        )}

        {messages.length === 0 ? (
          <div className="text-center py-10 text-xs text-[#8C829E]">
            Почніть розмову! Напишіть перше повідомлення 👋
          </div>
        ) : (
          messages.map((m) => {
            const mine = m.sender_id === currentUser.id;
            const isSystemShare = m.text.startsWith('🔗 ');
            if (isSystemShare) {
              return (
                <div
                  key={m.id}
                  className="mx-auto max-w-[90%] rounded-2xl bg-emerald-500/15 border border-emerald-500/30 px-3 py-2 text-center text-xs font-bold text-emerald-700"
                >
                  {m.text}
                </div>
              );
            }
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm leading-snug break-words ${
                    mine
                      ? 'bg-[#6C53A8] text-white rounded-br-md'
                      : 'bg-white border border-[#E6DDD2] text-[#2B243A] rounded-bl-md'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mx-3 mb-2 p-2 rounded-xl bg-rose-500/15 text-rose-600 text-xs font-bold text-center">
          {error}
        </div>
      )}

      {/* Input */}
      <form onSubmit={handleSend} className="p-3 bg-white border-t border-[#EAE1D7] flex gap-2 shrink-0">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Написати повідомлення..."
          maxLength={600}
          className="flex-1 px-3.5 py-2.5 rounded-2xl bg-[#FBF7F2] border border-[#E4DAD0] text-sm focus:outline-none focus:border-[#6C53A8]"
        />
        <button
          type="submit"
          disabled={!text.trim() || sending}
          className="w-11 h-11 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </motion.div>
  );
}
