import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, BadgeCheck, Check, CheckCheck, ExternalLink, ImagePlus, Lock, Pencil, Pin, Reply, Send, Share2, Smile, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { haptic, hapticSuccess, openTelegramChat } from '../telegram';
import type { AppResponse, ChatMessage, User } from '../types';
import { getActiveProfileSkin } from '../utils/profileSkins';
import { BionicText } from './BionicText';
import { ZoomableLightbox } from './ZoomableLightbox';

interface Props {
  response: AppResponse;
  currentUser: User;
  zClass?: string;
  onClose: () => void;
  onOpenUserProfile: (userId: number) => void;
}

const REACTION_EMOJIS = ['❤️', '👍', '🔥', '😂', '😢', '🥰', '🌗', '✨'];

function formatMsgTime(raw?: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
}

const MOKI_STICKERS = [
  { id: 'hi', url: '/stickers/hi.svg', label: 'Привіт' },
  { id: 'happy', url: '/stickers/happy.svg', label: 'Радість' },
  { id: 'like', url: '/stickers/like.svg', label: 'Лайк' },
  { id: 'love', url: '/stickers/love.svg', label: 'Любов' },
  { id: 'shy', url: '/stickers/shy.svg', label: 'Сором' },
  { id: 'cry', url: '/stickers/cry.svg', label: 'Сум' },
  { id: 'angry', url: '/stickers/angry.svg', label: 'Злість' },
  { id: 'scary', url: '/stickers/scary.svg', label: 'Шок' },
];

export function ChatModal({ response: initialResponse, currentUser, zClass = 'z-50', onClose, onOpenUserProfile }: Props) {
  const [resp, setResp] = useState<AppResponse>(initialResponse);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const raw = sessionStorage.getItem(`moki_dm_msgs_${initialResponse.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore
    }
    return [];
  });
  const [text, setText] = useState('');
  const [attachedImages, setAttachedImages] = useState<string[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [stickerPacks, setStickerPacks] = useState<{ id: string; name: string }[]>([]);
  const [activeStickerPackId, setActiveStickerPackId] = useState<string | null>(null);
  const [stickers, setStickers] = useState<{ id: string; url: string; label: string; pack_id?: string }[]>(MOKI_STICKERS);

  useEffect(() => {
    api
      .getCustomStickers()
      .then((res) => {
        setStickerPacks(res.packs ?? []);
        if (res.stickers && res.stickers.length > 0) {
          setStickers([...MOKI_STICKERS, ...res.stickers]);
        }
      })
      .catch(() => {});
  }, []);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<number | null>(null);
  const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState('');
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<number | null>(null);
  const [keyboardPad, setKeyboardPad] = useState(0);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sendingRef = useRef(false);
  const lastMsgIdRef = useRef(0);
  const lastTypingPingRef = useRef(0);
  const [newBelowCount, setNewBelowCount] = useState(0);
  const [peerTyping, setPeerTyping] = useState(false);
  const [peerLastReadMsgId, setPeerLastReadMsgId] = useState(0);
  const [pinnedMsgIds, setPinnedMsgIds] = useState<number[]>([]);
  const [activePinIdx, setActivePinIdx] = useState(0);
  const [showPinnedList, setShowPinnedList] = useState(false);
  const longPressTimer = useRef<number | null>(null);
  const lastTapRef = useRef<{ msgId: number; time: number }>({ msgId: 0, time: 0 });
  const didLongPress = useRef(false);
  const menuOpenedAtRef = useRef(0);
  const menuAnchorRef = useRef<{ x: number; y: number } | null>(null);

  const isMenuGhostClick = () => Date.now() - menuOpenedAtRef.current < 400;

  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  useEffect(() => {
    const onGlobalEnd = () => clearLongPress();
    window.addEventListener('pointerup', onGlobalEnd);
    window.addEventListener('pointercancel', onGlobalEnd);
    return () => {
      clearLongPress();
      window.removeEventListener('pointerup', onGlobalEnd);
      window.removeEventListener('pointercancel', onGlobalEnd);
    };
  }, []);

  const handleMsgPointerDown = (msgId: number, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    didLongPress.current = false;
    menuAnchorRef.current = { x: e.clientX, y: e.clientY };
    clearLongPress();
    longPressTimer.current = window.setTimeout(() => {
      didLongPress.current = true;
      menuOpenedAtRef.current = Date.now();
      haptic('medium');
      setActiveReactionMsgId(msgId);
    }, 600);
  };

  const handleMsgPointerMove = (e: React.PointerEvent) => {
    if (longPressTimer.current === null || !menuAnchorRef.current) return;
    if (Math.hypot(e.clientX - menuAnchorRef.current.x, e.clientY - menuAnchorRef.current.y) > 8) {
      clearLongPress();
    }
  };

  const getMenuPositionStyle = (actionCount: number): React.CSSProperties => {
    const rect = modalRef.current?.getBoundingClientRect();
    const containerW = rect ? rect.width : window.innerWidth;
    const containerH = rect ? rect.height : window.innerHeight;
    const menuW = Math.min(260, Math.max(200, containerW - 24));
    const estH = 56 + actionCount * 44;
    const sidePad = 12;
    const topPad = 76;
    const bottomPad = 16;
    const anchor = menuAnchorRef.current;
    const relX = anchor ? anchor.x - (rect?.left ?? 0) : containerW / 2;
    const relY = anchor ? anchor.y - (rect?.top ?? 0) : containerH * 0.65;
    const left = Math.max(sidePad, Math.min(relX - menuW / 2, containerW - menuW - sidePad));
    const top = Math.max(topPad, Math.min(relY - estH - 16, containerH - estH - bottomPad));
    return { position: 'absolute', left, top, width: menuW };
  };

  const handleMsgTap = (msgId: number) => {
    clearLongPress();
    if (didLongPress.current) {
      didLongPress.current = false;
      return;
    }
    const now = Date.now();
    if (lastTapRef.current.msgId === msgId && now - lastTapRef.current.time < 300) {
      lastTapRef.current = { msgId: 0, time: 0 };
      handleReact(msgId, '❤️');
    } else {
      lastTapRef.current = { msgId, time: now };
    }
  };

  const isFromMe = resp.from_user_id === currentUser.id;
  const peer = isFromMe ? resp.to_user : resp.from_user;
  const iSharedTg = isFromMe ? resp.from_shared_tg : resp.to_shared_tg;
  const peerSharedTg = isFromMe ? resp.to_shared_tg : resp.from_shared_tg;

  const lastReadKey = `moki_last_read_chat_${resp.id}`;
  const initialLastReadIdRef = useRef<number>(
    (() => {
      try {
        const val = Number(localStorage.getItem(lastReadKey) || 0);
        return Number.isFinite(val) && val > 0 ? val : 0;
      } catch {
        return 0;
      }
    })()
  );
  const savedLastReadRef = useRef<number>(initialLastReadIdRef.current);
  const [unreadDividerMsgId, setUnreadDividerMsgId] = useState<number | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const unreadBannerRef = useRef<HTMLDivElement | null>(null);

  const saveLastRead = (msgId: number) => {
    if (msgId <= 0 || msgId <= savedLastReadRef.current) return;
    savedLastReadRef.current = msgId;
    try {
      localStorage.setItem(lastReadKey, String(msgId));
    } catch {
      // Ignore storage errors
    }
  };

  const isNearBottom = () => {
    const el = listRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  };

  const initialScrolledRef = useRef(false);

  useLayoutEffect(() => {
    if (!initialScrolledRef.current && messages.length > 0 && listRef.current) {
      const savedRead = initialLastReadIdRef.current;
      const hasUnread = savedRead > 0 && messages.some((m) => m.id > savedRead && m.sender_id !== currentUser.id);
      if (!hasUnread) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
      initialScrolledRef.current = true;
    }
  }, [messages.length, currentUser.id]);

  const scrollToBottom = (smooth = true) => {
    setNewBelowCount(0);
    setShowScrollDown(false);
    if (lastMsgIdRef.current > 0) saveLastRead(lastMsgIdRef.current);
    if (!smooth && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
      return;
    }
    setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    }, 60);
  };

  const loadMessages = async (initial = false) => {
    try {
      const wasNearBottom = isNearBottom();
      const data = await api.getChatMessages(resp.id);
      try {
        sessionStorage.setItem(`moki_dm_msgs_${resp.id}`, JSON.stringify(data.messages.slice(-40)));
      } catch {
        // Ignore quota errors
      }
      setResp(data.response);
      setMessages(data.messages);
      setPeerTyping(Boolean(data.peer_typing));
      const nextPins = Array.isArray(data.pinned_msg_ids)
        ? data.pinned_msg_ids
        : data.pinned_msg_id
        ? [data.pinned_msg_id]
        : [];
      setPinnedMsgIds(nextPins);
      if (typeof data.peer_last_read_msg_id === 'number') {
        setPeerLastReadMsgId(data.peer_last_read_msg_id);
      }

      const nextLastId = data.messages.length > 0 ? data.messages[data.messages.length - 1].id : 0;
      const prevLastId = lastMsgIdRef.current;
      if (initial) {
        lastMsgIdRef.current = nextLastId;
        const savedRead = initialLastReadIdRef.current;
        const firstUnread =
          savedRead > 0 ? data.messages.find((m) => m.id > savedRead && m.sender_id !== currentUser.id) : undefined;
        if (firstUnread) {
          setUnreadDividerMsgId(firstUnread.id);
          const unreadCnt = data.messages.filter((m) => m.id > savedRead && m.sender_id !== currentUser.id).length;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (unreadBannerRef.current && listRef.current) {
                listRef.current.scrollTop = Math.max(0, unreadBannerRef.current.offsetTop - 12);
              }
              const near = isNearBottom();
              setShowScrollDown(!near);
              if (near) {
                if (nextLastId > 0) saveLastRead(nextLastId);
              } else if (unreadCnt > 0) {
                setNewBelowCount(unreadCnt);
              }
            });
          });
        } else {
          scrollToBottom(false);
          if (nextLastId > 0) saveLastRead(nextLastId);
        }
      } else if (nextLastId > prevLastId) {
        const addedCount = data.messages.filter((m) => m.id > prevLastId).length;
        lastMsgIdRef.current = nextLastId;
        if (wasNearBottom) {
          scrollToBottom(true);
          saveLastRead(nextLastId);
        } else if (addedCount > 0) {
          setNewBelowCount((c) => c + addedCount);
          setShowScrollDown(true);
        }
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    loadMessages(true);
    const timer = setInterval(() => loadMessages(false), 3500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resp.id]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  }, [text, editingMsg]);

  const jumpToMessage = (msgId: number) => {
    const targetEl = document.getElementById(`dm-msg-${msgId}`);
    if (!targetEl) return;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === msgId ? null : cur));
    }, 3000);
  };

  // Android virtual keyboard lift (disabled on iOS because Telegram iOS WebView already resizes viewport cleanly)
  useEffect(() => {
    const isIos = /iPad|iPhone|iPod/i.test(navigator.userAgent);
    if (isIos) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      const rect = modalRef.current?.getBoundingClientRect();
      const visibleBottom = vv.height + vv.offsetTop;
      const overlap = rect ? Math.max(0, Math.round(rect.bottom - visibleBottom)) : 0;
      setKeyboardPad(overlap);
      if (overlap > 60) {
        scrollToBottom(false);
      }
    };
    vv.addEventListener('resize', onResize);
    vv.addEventListener('scroll', onResize);
    return () => {
      vv.removeEventListener('resize', onResize);
      vv.removeEventListener('scroll', onResize);
    };
  }, []);

  const uploadImageFiles = async (files: File[]) => {
    const remaining = Math.max(0, 4 - attachedImages.length);
    if (remaining === 0) {
      setError('Можна прикріпити максимум 4 зображення за раз');
      return;
    }
    const batch = files.slice(0, remaining);
    setUploadingImg(true);
    setError('');
    try {
      const uploaded: string[] = [];
      for (const file of batch) {
        const res = await api.uploadImage(file, true);
        uploaded.push(res.url);
      }
      setAttachedImages((prev) => [...prev, ...uploaded].slice(0, 4));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося завантажити фото');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    await uploadImageFiles(files);
    e.target.value = '';
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (editingMsg || uploadingImg) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      uploadImageFiles(files);
    }
  };

  const handleSendSticker = async (stickerUrl: string) => {
    if (sendingRef.current || sending) return;
    const replyIdToSend = replyTo?.id;
    sendingRef.current = true;
    setSending(true);
    setShowStickers(false);
    setReplyTo(null);
    setError('');
    try {
      const res = await api.sendChatMessage(resp.id, '', stickerUrl, replyIdToSend);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      haptic('light');
      scrollToBottom(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося надіслати стікер');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (sendingRef.current || sending) return;
    const clean = text.trim();
    if (editingMsg) {
      if (!clean) return;
      sendingRef.current = true;
      setSending(true);
      setError('');
      try {
        const res = await api.editChatMessage(resp.id, editingMsg.id, clean);
        setMessages((prev) => prev.map((m) => (m.id === editingMsg.id ? res.message : m)));
        setEditingMsg(null);
        setText('');
        haptic('light');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не вдалося відредагувати');
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
      return;
    }

    if (!clean && attachedImages.length === 0) return;
    const imgsToSend = attachedImages;
    const replyToSend = replyTo;
    sendingRef.current = true;
    setSending(true);
    setText('');
    setAttachedImages([]);
    setReplyTo(null);
    setError('');
    try {
      const res = await api.sendChatMessage(
        resp.id,
        clean,
        imgsToSend.length > 0 ? imgsToSend : undefined,
        replyToSend?.id
      );
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      haptic('light');
      scrollToBottom(true);
    } catch (err) {
      setText(clean);
      setAttachedImages(imgsToSend);
      setReplyTo(replyToSend);
      setError(err instanceof Error ? err.message : 'Не вдалося надіслати');
    } finally {
      sendingRef.current = false;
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

  const handleReact = async (msgId: number, emoji: string) => {
    haptic('light');
    setActiveReactionMsgId(null);
    try {
      const res = await api.reactToChatMessage(resp.id, msgId, emoji);
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m)));
    } catch {
      // Ignore error
    }
  };

  const handleCloseChat = async () => {
    if (currentUser.is_admin && resp.is_tech && messages.length === 0) {
      await api.adminDeleteTechChat(resp.id).catch(() => {});
    }
    onClose();
  };

  const handleDeleteTechChat = async () => {
    if (!window.confirm('Видалити цей технічний чат?')) return;
    await api.adminDeleteTechChat(resp.id).catch(() => {});
    onClose();
  };

  return (
    <motion.div
      ref={modalRef}
      initial={{ x: '100%' }}
      animate={{ x: 0 }}
      exit={{ x: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      style={{ paddingBottom: keyboardPad > 0 ? `${keyboardPad}px` : undefined }}
      className={`absolute inset-0 ${zClass} bg-[#FBF7F2] flex flex-col`}
    >
      {/* Header */}
      <div
        className={`px-3 py-3 flex items-center justify-between gap-2 shrink-0 text-[#FBF7F2] ${
          resp.is_tech ? 'bg-[#5A1E2B]' : resp.is_work ? 'bg-[#164A35]' : 'bg-[#2B243A]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={handleCloseChat}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => peer && onOpenUserProfile(peer.id)}
            className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
          >
            <div className="relative w-9 h-9 shrink-0">
              {(() => {
                const skin = getActiveProfileSkin(peer?.display_badges, peer?.astroart_tier ?? 0, peer?.active_skin);
                return skin?.avatarFrame ? (
                  <img
                    src={skin.avatarFrame}
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-[49%] -translate-y-[46%] w-[50px] h-[50px] max-w-none object-contain z-0"
                    loading="lazy" decoding="async"
                  />
                ) : null;
              })()}
              <img
                src={peer?.avatar_url || '/artlink_logo.svg'}
                alt=""
                className="relative z-10 w-9 h-9 rounded-full object-cover border border-white/20"
                loading="lazy" decoding="async"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-sm font-extrabold truncate">{peer?.display_name ?? 'Митець'}</span>
                {peer?.is_verified && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
              </div>
              <div className="text-[10px] text-white/75 truncate">
                {peerTyping ? (
                  <span className="text-emerald-300 font-extrabold animate-pulse">друкує...</span>
                ) : resp.is_tech ? (
                  '🛡️ Технічний чат MOKI'
                ) : resp.is_work ? (
                  '💼 Робочий чат MOKI'
                ) : peerSharedTg && peer?.username ? (
                  `@${peer.username}`
                ) : (
                  'Внутрішній чат MOKI'
                )}
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {currentUser.is_admin && (
            <button
              onClick={handleDeleteTechChat}
              title="Видалити чат (адмін)"
              className="w-8 h-8 rounded-xl bg-rose-500/30 hover:bg-rose-500/50 text-rose-100 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          {peerSharedTg && peer?.username ? (
            <button
              onClick={() => openTelegramChat(peer.username)}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              В Telegram
            </button>
          ) : !iSharedTg ? (
            messages.length < 10 ? (
              <button
                onClick={() =>
                  setError(`Поспілкуйтеся трохи! Кнопка "Дати TG" відкриється після 10 повідомлень (зараз ${messages.length}/10).`)
                }
                className="px-2.5 py-1.5 rounded-xl bg-white/10 text-white/65 text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer"
                title="Відкриється після 10 повідомлень у чаті"
              >
                <Lock className="w-3 h-3" />
                TG {messages.length}/10
              </button>
            ) : currentUser.links_blocked ? (
              <span
                title="Обмежено адміністратором"
                className="px-2.5 py-1.5 rounded-xl bg-white/10 text-white/45 text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-not-allowed"
              >
                <Lock className="w-3 h-3" />
                TG обмежено
              </span>
            ) : (
              <button
                onClick={handleShareTelegram}
                disabled={sharing}
                className="px-2.5 py-1.5 rounded-xl bg-[#6C53A8] hover:bg-[#7A5EB8] text-white text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Share2 className="w-3.5 h-3.5" />
                Дати TG
              </button>
            )
          ) : (
            <span className="px-2 py-1 rounded-lg bg-white/10 text-[10px] font-bold text-white/70 shrink-0">
              TG надіслано
            </span>
          )}
        </div>
      </div>

      {/* Info Banner */}
      <div className="px-3 py-1.5 bg-[#EFE8F6] border-b border-[#EAE1D7] text-[10px] font-semibold text-[#514273] text-center shrink-0">
        Дабл-тап - ❤️ · Затисніть повідомлення - усі реакції · "Дати TG" зверху
      </div>

      {/* Pinned Message Banner (vertical dots on left, pin icon on right) */}
      {(() => {
        const pinnedMsgs = pinnedMsgIds
          .map((pid) => messages.find((m) => m.id === pid))
          .filter((m): m is ChatMessage => Boolean(m));
        if (pinnedMsgs.length === 0) return null;
        const safeIdx = activePinIdx % pinnedMsgs.length;
        const currentPinned = pinnedMsgs[safeIdx];
        const visibleDots = pinnedMsgs.slice(-5);
        return (
          <div className="relative bg-[#EDE6F7] border-b border-[#E4DAD0] shrink-0">
            <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  jumpToMessage(currentPinned.id);
                  if (pinnedMsgs.length > 1) {
                    setActivePinIdx((i) => (i + 1) % pinnedMsgs.length);
                  }
                }}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="flex flex-col items-center justify-center gap-0.5 shrink-0 w-2">
                  {visibleDots.map((pm) => (
                    <span
                      key={pm.id}
                      className={`w-1.5 rounded-full transition-all ${
                        pm.id === currentPinned.id ? 'h-2.5 bg-[#6C53A8]' : 'h-1 bg-[#6C53A8]/35'
                      }`}
                    />
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-extrabold text-[#5B4196] leading-tight">
                    Закріплене повідомлення{pinnedMsgs.length > 1 ? ` ${safeIdx + 1}/${pinnedMsgs.length}` : ''}
                  </div>
                  <div className="text-[11px] font-semibold text-[#3B3250] truncate">
                    {currentPinned.text || '🖼️ Медіа'}
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pinnedMsgs.length > 1) {
                    setShowPinnedList((v) => !v);
                  } else {
                    jumpToMessage(currentPinned.id);
                  }
                }}
                title={pinnedMsgs.length > 1 ? 'Список закріплених повідомлень' : 'Перейти до закріпленого'}
                className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition shrink-0 ${
                  showPinnedList ? 'bg-[#6C53A8] text-white' : 'bg-[#6C53A8]/15 text-[#6C53A8] hover:bg-[#6C53A8]/25'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
            </div>
            {showPinnedList && pinnedMsgs.length > 1 && (
              <div className="max-h-44 overflow-y-auto border-t border-[#E4DAD0] divide-y divide-[#E4DAD0]/70 bg-[#F6F1FB]">
                {pinnedMsgs.map((pm, idx) => (
                  <div key={pm.id} className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-[#EDE6F7]">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePinIdx(idx);
                        jumpToMessage(pm.id);
                        setShowPinnedList(false);
                      }}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <Pin className="w-3 h-3 text-[#6C53A8] shrink-0" />
                      <div className="min-w-0 flex-1 text-[11px] text-[#3B3250] truncate">
                        {pm.text || '🖼️ Медіа'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api.pinChatMessage(resp.id, pm.id);
                        setPinnedMsgIds(res.pinned_msg_ids ?? []);
                        if ((res.pinned_msg_ids ?? []).length <= 1) setShowPinnedList(false);
                      }}
                      title="Відкріпити"
                      className="p-1 text-[#6F6680] hover:text-rose-500 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Messages */}
      <div
        ref={listRef}
        onScroll={() => {
          const nearBottom = isNearBottom();
          setShowScrollDown(!nearBottom);
          if (nearBottom) {
            if (newBelowCount > 0) setNewBelowCount(0);
            if (lastMsgIdRef.current > 0) saveLastRead(lastMsgIdRef.current);
          }
        }}
        onClick={() => setActiveReactionMsgId(null)}
        className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 relative"
      >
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
          messages.map((m, msgIdx) => {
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

            const reactionEntries = Object.entries(m.reactions ?? {});
            const groupedReactions: Record<string, { count: number; mine: boolean }> = {};
            for (const [uid, emoji] of reactionEntries) {
              if (!groupedReactions[emoji]) groupedReactions[emoji] = { count: 0, mine: false };
              groupedReactions[emoji].count += 1;
              if (Number(uid) === currentUser.id) groupedReactions[emoji].mine = true;
            }
            const imgs = m.image_urls && m.image_urls.length > 0 ? m.image_urls : m.image_url ? [m.image_url] : [];
            const isStickerUrl = (u?: string) => Boolean(u && (u.startsWith('/stickers/') || u.startsWith('/uploads/stickers/')));
            const isStickerOnly = imgs.length === 1 && isStickerUrl(imgs[0]) && !m.text && !m.reply_to;
            const isHighlighted = highlightedMsgId === m.id;

            return (
              <div
                key={m.id}
                id={`dm-msg-${m.id}`}
                className={`relative flex flex-col ${mine ? 'items-end' : 'items-start'} rounded-2xl transition-all duration-300 ${
                  isHighlighted ? 'ring-2 ring-[#F3B76B] bg-[#F3B76B]/15 p-1 -m-1' : ''
                }`}
              >
                {unreadDividerMsgId === m.id && (
                  <div ref={unreadBannerRef} className="w-full flex items-center gap-2 py-1.5 mb-2">
                    <div className="flex-1 h-px bg-[#6C53A8]/30" />
                    <span className="px-3 py-1 rounded-full bg-[#EDE6F7] border border-[#6C53A8]/25 text-[11px] font-extrabold text-[#5B4196]">
                      Непрочитані повідомлення
                    </span>
                    <div className="flex-1 h-px bg-[#6C53A8]/30" />
                  </div>
                )}
                <div className="relative max-w-[82%]">
                  {pinnedMsgIds.includes(m.id) && (
                    <span
                      title="Закріплене повідомлення"
                      className="pointer-events-none absolute -top-2 -right-2 z-10 w-5 h-5 rounded-full bg-[#F3B76B] text-[#2B243A] shadow flex items-center justify-center border border-white/80"
                    >
                      <Pin className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <div
                    onPointerDown={(e) => handleMsgPointerDown(m.id, e)}
                    onPointerUp={() => handleMsgTap(m.id)}
                    onPointerCancel={clearLongPress}
                    onPointerMove={handleMsgPointerMove}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      clearLongPress();
                      menuAnchorRef.current = { x: e.clientX, y: e.clientY };
                      menuOpenedAtRef.current = Date.now();
                      haptic('medium');
                      setActiveReactionMsgId(m.id);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      clearLongPress();
                    }}
                    className={
                      isStickerOnly
                        ? 'select-none cursor-pointer transition active:scale-95'
                        : `select-none text-left rounded-2xl text-sm leading-snug break-words cursor-pointer transition active:scale-[0.98] overflow-hidden ${
                            imgs.length > 0 ? 'p-1.5' : 'px-3.5 py-2'
                          } ${
                            mine
                              ? 'bg-[#6C53A8] text-white rounded-br-md'
                              : 'bg-white border border-[#E6DDD2] text-[#2B243A] rounded-bl-md'
                          }`
                    }
                  >
                  {isStickerOnly ? (
                    <div className="flex flex-col items-end">
                      <img
                        src={imgs[0]}
                        alt="MOKI Sticker"
                        draggable={false}
                        className="w-28 h-28 object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.22)]"
                        loading="lazy" decoding="async"
                      />
                      <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#2B243A]/65 text-white/90 text-[9px] font-bold mt-0.5">
                        <span>{formatMsgTime(m.created_at)}</span>
                        {mine &&
                          (m.id <= peerLastReadMsgId ? (
                            <CheckCheck className="w-3 h-3 text-[#7FFFD4]" />
                          ) : (
                            <Check className="w-3 h-3 text-white/75" />
                          ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      {m.reply_to && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            jumpToMessage(m.reply_to!.id);
                          }}
                          className={`w-full text-left mb-1.5 px-2 py-1 rounded-xl border-l-2 text-[11px] leading-tight cursor-pointer transition ${
                            mine
                              ? 'bg-black/20 border-white/75 text-white/90 hover:bg-black/25'
                              : 'bg-[#EDE6F7] border-[#6C53A8] text-[#4A415D] hover:brightness-95'
                          }`}
                        >
                          <div className={`font-extrabold truncate ${mine ? 'text-white' : 'text-[#5B4196]'}`}>
                            {m.reply_to.sender_name}
                          </div>
                          <div className="truncate opacity-80">
                            {m.reply_to.text
                              ? m.reply_to.text
                              : isStickerUrl(m.reply_to.image_url)
                              ? '✨ Стікер'
                              : '🖼️ Зображення'}
                          </div>
                        </button>
                      )}
                      {imgs.length === 1 && (
                        imgs[0].toLowerCase().endsWith('.webm') ? (
                          <video
                            src={imgs[0]}
                            autoPlay
                            loop
                            muted
                            playsInline
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightboxState({ images: imgs, index: 0 });
                            }}
                            className="rounded-xl max-h-60 w-full object-cover bg-black/20 cursor-zoom-in"
                          />
                        ) : (
                          <img
                            src={imgs[0]}
                            alt="Chat attachment"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!isStickerUrl(imgs[0])) {
                                setLightboxState({ images: imgs, index: 0 });
                              }
                            }}
                            className={
                              isStickerUrl(imgs[0])
                                ? 'w-24 h-24 object-contain mx-auto my-1'
                                : 'rounded-xl max-h-60 w-full object-cover cursor-zoom-in'
                            }
                            loading="lazy" decoding="async"
                          />
                        )
                      )}
                      {imgs.length > 1 && (
                        <div className="grid grid-cols-2 gap-1">
                          {imgs.map((url, idx) =>
                            url.toLowerCase().endsWith('.webm') ? (
                              <video
                                key={`${url}-${idx}`}
                                src={url}
                                autoPlay
                                loop
                                muted
                                playsInline
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxState({ images: imgs, index: idx });
                                }}
                                className="rounded-lg w-full aspect-square object-cover bg-black/20 cursor-zoom-in"
                              />
                            ) : (
                              <img
                                key={`${url}-${idx}`}
                                src={url}
                                alt={`Attachment ${idx + 1}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxState({ images: imgs, index: idx });
                                }}
                                className="rounded-lg w-full aspect-square object-cover cursor-zoom-in"
                                loading="lazy" decoding="async"
                              />
                            )
                          )}
                        </div>
                      )}
                      {m.text && (
                        <div className={`whitespace-pre-wrap ${imgs.length > 0 ? 'px-2 pt-1.5 pb-0.5' : ''}`}>
                          <BionicText text={m.text} />
                        </div>
                      )}
                      <div
                        className={`flex items-center justify-end gap-1 text-[9px] mt-0.5 leading-none ${
                          mine ? 'text-white/70' : 'text-[#8C829E]'
                        } ${imgs.length > 0 ? 'px-2 pb-0.5' : ''}`}
                      >
                        {m.edited_at && <span>(ред.)</span>}
                        <span>{formatMsgTime(m.created_at)}</span>
                        {mine &&
                          (m.id <= peerLastReadMsgId ? (
                            <CheckCheck className="w-3 h-3 text-[#7FFFD4]" />
                          ) : (
                            <Check className="w-3 h-3 opacity-75" />
                          ))}
                      </div>
                    </>
                  )}
                  </div>
                </div>

                {/* Active Reaction Pills */}
                {Object.keys(groupedReactions).length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {Object.entries(groupedReactions).map(([emoji, info]) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleReact(m.id, emoji);
                        }}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 border cursor-pointer transition ${
                          info.mine
                            ? 'bg-[#6C53A8]/20 border-[#6C53A8] text-[#5B4196]'
                            : 'bg-white border-[#E4DAD0] text-[#4A415D]'
                        }`}
                      >
                        <span>{emoji}</span>
                        {info.count > 1 && <span>{info.count}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {(showScrollDown || newBelowCount > 0) && (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          aria-label="Прокрутити вниз"
          className="relative self-end mr-3.5 -mt-12 mb-2 z-20 w-10 h-10 rounded-full bg-[#6C53A8] hover:bg-[#5B4394] text-white shadow-lg flex items-center justify-center cursor-pointer active:scale-95 transition shrink-0"
        >
          <span className="text-base font-extrabold leading-none">↓</span>
          {newBelowCount > 0 && (
            <span className="absolute -top-1.5 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#FF3D77] text-white text-[10px] font-extrabold flex items-center justify-center shadow">
              {newBelowCount > 99 ? '99+' : newBelowCount}
            </span>
          )}
        </button>
      )}

      {error && (
        <div className="mx-3 mb-2 p-2 rounded-xl bg-rose-500/15 text-rose-600 text-xs font-bold text-center">
          {error}
        </div>
      )}

      {/* Replying banner */}
      {replyTo && !editingMsg && (
        <div className="px-3 py-1.5 bg-[#EDE6F7] border-t border-[#EAE1D7] flex items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Reply className="w-3.5 h-3.5 text-[#5B4196] shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-extrabold text-[#5B4196] truncate">
                Відповідь для {replyTo.sender_id === currentUser.id ? currentUser.display_name : peer?.display_name ?? 'Співрозмовника'}
              </div>
              <div className="text-[11px] text-[#4A415D] truncate">
                {replyTo.text
                  ? replyTo.text
                  : replyTo.image_url?.startsWith('/stickers/') || replyTo.image_url?.startsWith('/uploads/stickers/')
                  ? '✨ Стікер'
                  : '🖼️ Зображення'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            className="p-1 rounded-full hover:bg-white/50 text-[#5B4196] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Editing banner or Attached Image preview */}
      {editingMsg && (
        <div className="px-3 py-1.5 bg-[#EDE6F7] border-t border-[#EAE1D7] flex items-center justify-between gap-2 text-xs shrink-0">
          <span className="font-bold text-[#5B4196] truncate">✏️ Редагування повідомлення</span>
          <button
            type="button"
            onClick={() => {
              setEditingMsg(null);
              setText('');
            }}
            className="p-1 rounded-full hover:bg-white/50 text-[#5B4196] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {attachedImages.length > 0 && !editingMsg && (
        <div className="px-3 py-2 bg-[#FBF7F2] border-t border-[#EAE1D7] flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          {attachedImages.map((url, idx) => (
            <div key={`${url}-${idx}`} className="relative w-14 h-14 rounded-xl overflow-hidden border border-[#E4DAD0] shrink-0">
              {url.toLowerCase().endsWith('.webm') ? (
                <video src={url} autoPlay loop muted playsInline className="w-full h-full object-cover" />
              ) : (
                <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
              )}
              <button
                type="button"
                onClick={() => setAttachedImages((prev) => prev.filter((_, i) => i !== idx))}
                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          <span className="text-[11px] font-bold text-[#6F6680] shrink-0">
            {attachedImages.length}/4 фото
          </span>
        </div>
      )}

      {/* MOKI Sticker Picker Tray (Catalog of Packs -> Stickers inside Pack) */}
      {showStickers && !editingMsg && (() => {
        const allPacks = [{ id: 'moki_classic', name: 'MOKI Класика' }, ...stickerPacks];
        const activePack = allPacks.find((p) => p.id === activeStickerPackId) ?? null;
        const packStickers = activePack
          ? stickers.filter((s) => (s.pack_id || 'moki_classic') === activePack.id)
          : [];

        return (
          <div className="px-3 py-2.5 bg-[#FBF7F2] border-t border-[#EAE1D7] shrink-0 max-h-60 overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              {activePack ? (
                <button
                  type="button"
                  onClick={() => setActiveStickerPackId(null)}
                  className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#5B4196] cursor-pointer"
                >
                  <span>← Всі паки</span>
                  <span className="text-[#8C829E]">· {activePack.name}</span>
                </button>
              ) : (
                <span className="text-[11px] font-extrabold text-[#6F6680]">Стікерпаки MOKI</span>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowStickers(false);
                  setActiveStickerPackId(null);
                }}
                className="p-0.5 rounded-full text-[#8C829E] hover:text-[#2B243A] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {!activePack ? (
              <div className="grid grid-cols-4 gap-2">
                {allPacks.map((pack) => {
                  const items = stickers.filter((s) => (s.pack_id || 'moki_classic') === pack.id);
                  const cover = items[0]?.url || '/stickers/hi.svg';
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => setActiveStickerPackId(pack.id)}
                      title={pack.name}
                      className="relative aspect-square rounded-2xl bg-white border border-[#EAE1D7] hover:border-[#6C53A8] p-2 flex flex-col items-center justify-center active:scale-95 transition cursor-pointer"
                    >
                      <img src={cover} alt={pack.name} className="w-11 h-11 object-contain" loading="lazy" decoding="async" />
                      <span className="absolute bottom-1 right-1.5 text-[10px] font-extrabold text-[#6F6680]">
                        {items.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {packStickers.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    disabled={sending}
                    onClick={() => handleSendSticker(st.url)}
                    className="aspect-square rounded-2xl bg-white border border-[#EAE1D7] hover:border-[#6C53A8] p-2 flex items-center justify-center active:scale-90 transition cursor-pointer disabled:opacity-50"
                    title={st.label}
                  >
                    <img
                      src={st.url}
                      alt={st.label}
                      className="w-full h-full object-contain drop-shadow-[0_3px_5px_rgba(0,0,0,0.2)]"
                      loading="lazy" decoding="async"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Input */}
      <form onSubmit={handleSend} className="p-3 bg-white border-t border-[#EAE1D7] flex gap-1.5 items-center shrink-0">
        {!editingMsg && (
          <>
            <button
              type="button"
              onClick={() => {
                haptic('light');
                setShowStickers((v) => !v);
              }}
              title="Стікери MOKI"
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                showStickers
                  ? 'bg-[#6C53A8] text-white'
                  : 'bg-[#EFE8F6] hover:bg-[#E4D8F4] text-[#5B4196]'
              }`}
            >
              <Smile className="w-5 h-5" />
            </button>
            <div
              title="Надіслати картинку / арт (до 4 фото)"
              className={`relative overflow-hidden w-10 h-10 rounded-2xl bg-[#EFE8F6] hover:bg-[#E4D8F4] text-[#5B4196] flex items-center justify-center shrink-0 cursor-pointer transition ${
                uploadingImg || attachedImages.length >= 4 ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              <ImagePlus className="w-5 h-5 pointer-events-none" />
              <input
                type="file"
                accept="image/*,video/webm,.webm"
                multiple
                disabled={uploadingImg || attachedImages.length >= 4}
                onChange={handleUploadImage}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-[0px]"
                aria-label="Надіслати картинку / арт (до 4 фото)"
              />
            </div>
          </>
        )}
        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onPaste={handlePaste}
          onChange={(e) => {
            const val = e.target.value;
            setText(val);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 96)}px`;
            if (val.trim() && Date.now() - lastTypingPingRef.current > 2500) {
              lastTypingPingRef.current = Date.now();
              api.sendChatTyping(resp.id).catch(() => {});
            }
          }}
          onKeyDown={(e) => {
            // Desktop: Enter sends, Shift+Enter inserts newline; mobile touch keyboards keep Enter as newline
            if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
              e.preventDefault();
              handleSend();
            }
          }}
          onFocus={() => scrollToBottom(true)}
          placeholder={editingMsg ? 'Змінити текст...' : attachedImages.length > 0 ? 'Додати підпис...' : 'Написати повідомлення...'}
          maxLength={600}
          className="flex-1 px-3.5 py-2.5 rounded-2xl bg-[#FBF7F2] border border-[#E4DAD0] text-sm leading-snug resize-none overflow-y-auto max-h-[108px] focus:outline-none focus:border-[#6C53A8]"
        />
        <button
          type="submit"
          disabled={(!text.trim() && attachedImages.length === 0) || sending || uploadingImg}
          className="w-11 h-11 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>

      {lightboxState && (
        <ZoomableLightbox
          artworks={lightboxState.images}
          initialIndex={lightboxState.index}
          onClose={() => setLightboxState(null)}
        />
      )}

      {/* Telegram-style Reaction & Action Menu Overlay */}
      {activeReactionMsgId !== null && (() => {
        const activeMsg = messages.find((msg) => msg.id === activeReactionMsgId);
        if (!activeMsg) return null;
        const activeMine = activeMsg.sender_id === currentUser.id;
        const actionCount = 2 + (activeMsg.text ? 1 : 0) + (activeMine && activeMsg.text ? 1 : 0);
        return (
          <div
            onClick={() => {
              if (isMenuGhostClick()) return;
              setActiveReactionMsgId(null);
            }}
            className="absolute inset-0 z-40 bg-[#1B1626]/75 select-none"
            style={{ WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
          >
            <div
              onClickCapture={(e) => {
                if (isMenuGhostClick()) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
              onClick={(e) => e.stopPropagation()}
              style={getMenuPositionStyle(actionCount)}
              className="space-y-2 animate-menu-pop"
            >
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-full bg-[#2B243A] border border-white/15 shadow-2xl">
                {REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleReact(activeMsg.id, emoji)}
                    className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center text-lg active:scale-125 transition cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <div className="rounded-2xl bg-[#2B243A] border border-white/15 shadow-2xl overflow-hidden divide-y divide-white/10 text-xs font-bold text-[#FBF7F2]">
                <button
                  type="button"
                  onClick={() => {
                    haptic('light');
                    setReplyTo(activeMsg);
                    setEditingMsg(null);
                    setActiveReactionMsgId(null);
                    window.setTimeout(() => textareaRef.current?.focus(), 40);
                  }}
                  className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/10 text-left cursor-pointer"
                >
                  <Reply className="w-4 h-4 text-[#D7BFE8]" />
                  <span>Відповісти</span>
                </button>
                {activeMsg.text && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeMsg.text).catch(() => {});
                      setActiveReactionMsgId(null);
                    }}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/10 text-left cursor-pointer"
                  >
                    <span>📋</span>
                    <span>Копіювати текст</span>
                  </button>
                )}
                {activeMine && activeMsg.text && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMsg(activeMsg);
                      setReplyTo(null);
                      setText(activeMsg.text);
                      setAttachedImages([]);
                      setActiveReactionMsgId(null);
                      window.setTimeout(() => textareaRef.current?.focus(), 40);
                    }}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/10 text-left cursor-pointer"
                  >
                    <Pencil className="w-4 h-4 text-[#D7BFE8]" />
                    <span>Редагувати</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    setActiveReactionMsgId(null);
                    const res = await api.pinChatMessage(resp.id, activeMsg.id);
                    const nextIds = res.pinned_msg_ids ?? (res.pinned_msg_id ? [res.pinned_msg_id] : []);
                    setPinnedMsgIds(nextIds);
                    setActivePinIdx(Math.max(0, nextIds.length - 1));
                  }}
                  className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/10 text-left cursor-pointer"
                >
                  <Pin className="w-4 h-4 text-[#F3B76B]" />
                  <span>{pinnedMsgIds.includes(activeMsg.id) ? 'Відкріпити' : 'Закріпити'}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </motion.div>
  );
}
