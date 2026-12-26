import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, AtSign, BadgeCheck, Bell, BellOff, Check, CheckCheck, ImagePlus, LogOut, Mic, Pencil, Pin, Reply, Send, Shield, Smile, Trash2, User as UserIcon, Users, X } from 'lucide-react';
import { api } from '../api';
import { haptic } from '../telegram';
import type { GroupChat, GroupChatMember, GroupChatMessage } from '../types';
import { PROFILE_SKINS } from '../utils/profileSkins';
import { BionicText } from './BionicText';
import { VoiceBubble } from './VoiceBubble';
import { ZoomableLightbox } from './ZoomableLightbox';

const REACTION_EMOJIS = ['❤️', '👍', '🔥', '😂', '😢', '🥰', '🌗', '✨'];

function formatGroupMsgTime(raw?: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
}
const MOKI_STICKERS = [
  { id: 'hi', label: 'Привіт', url: '/stickers/hi.svg' },
  { id: 'happy', label: 'Радість', url: '/stickers/happy.svg' },
  { id: 'love', label: 'Любов', url: '/stickers/love.svg' },
  { id: 'like', label: 'Клас', url: '/stickers/like.svg' },
  { id: 'shy', label: 'Сором\'язливий', url: '/stickers/shy.svg' },
  { id: 'angry', label: 'Злюка', url: '/stickers/angry.svg' },
  { id: 'cry', label: 'Сумно', url: '/stickers/cry.svg' },
  { id: 'scary', label: 'Шок', url: '/stickers/scary.svg' },
];

interface Props {
  group: GroupChat;
  currentUserId: number;
  isAdmin: boolean;
  onClose: () => void;
  onOpenUserProfile: (userId: number) => void;
  onLeftOrClosed: () => void;
}

export function GroupChatModal({
  group: initialGroup,
  currentUserId,
  isAdmin,
  onClose,
  onOpenUserProfile,
  onLeftOrClosed,
}: Props) {
  const [groupTitle, setGroupTitle] = useState(initialGroup.title);
  const [groupDesc, setGroupDesc] = useState(initialGroup.description);
  const [isNews, setIsNews] = useState(Boolean(initialGroup.is_news));
  const [pinnedMsgIds, setPinnedMsgIds] = useState<number[]>(
    initialGroup.pinned_msg_id ? [initialGroup.pinned_msg_id] : []
  );
  const [activePinIdx, setActivePinIdx] = useState(0);
  const [isMuted, setIsMuted] = useState(Boolean(initialGroup.is_muted));
  const [muting, setMuting] = useState(false);
  const [memberCount, setMemberCount] = useState(initialGroup.member_count);
  const [messageCount, setMessageCount] = useState(initialGroup.message_count ?? 0);
  const [members, setMembers] = useState<GroupChatMember[]>([]);
  const [typingUsers, setTypingUsers] = useState<{ id: number; name: string }[]>([]);
  const [maxOtherReadMsgId, setMaxOtherReadMsgId] = useState(0);
  const [messages, setMessages] = useState<GroupChatMessage[]>(() => {
    try {
      const raw = sessionStorage.getItem(`moki_group_msgs_${initialGroup.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore
    }
    return [];
  });
  const [loadingMessages, setLoadingMessages] = useState(() => {
    try {
      return !sessionStorage.getItem(`moki_group_msgs_${initialGroup.id}`);
    } catch {
      return true;
    }
  });
  const [visibleCount, setVisibleCount] = useState(40);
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
  const [editingMsg, setEditingMsg] = useState<GroupChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<GroupChatMessage | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<number | null>(null);
  const [selectedMember, setSelectedMember] = useState<GroupChatMember | null>(null);
  const [confirmAction, setConfirmAction] = useState<'leave' | 'close' | null>(null);
  const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const recordCancelledRef = useRef(false);
  const canRecordVoice = isAdmin && Boolean(initialGroup.is_admin_only);
  const [error, setError] = useState('');
  const [activeActionMsgId, setActiveActionMsgId] = useState<number | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<number | null>(null);
  const [showPinnedList, setShowPinnedList] = useState(false);
  const [keyboardPad, setKeyboardPad] = useState(0);

  const modalRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sendingRef = useRef(false);
  const lastMsgIdRef = useRef(0);
  const lastTypingPingRef = useRef(0);
  const [newBelowCount, setNewBelowCount] = useState(0);
  const [iAmTyping, setIAmTyping] = useState(false);
  const myTypingTimerRef = useRef<number | null>(null);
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
      setActiveActionMsgId(msgId);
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

  const lastReadKey = `moki_last_read_group_${initialGroup.id}`;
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
      const hasUnread = savedRead > 0 && messages.some((m) => m.id > savedRead && m.sender_id !== currentUserId);
      if (!hasUnread) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
      initialScrolledRef.current = true;
    }
  }, [messages.length, currentUserId]);

  const scrollToBottom = (smooth = false) => {
    setNewBelowCount(0);
    setShowScrollDown(false);
    if (lastMsgIdRef.current > 0) saveLastRead(lastMsgIdRef.current);
    if (!smooth && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
      return;
    }
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' }), 40);
  };

  const loadMessages = async (initial = false) => {
    try {
      const wasNearBottom = isNearBottom();
      const data = await api.getGroupMessages(initialGroup.id);
      setLoadingMessages(false);
      try {
        sessionStorage.setItem(`moki_group_msgs_${initialGroup.id}`, JSON.stringify(data.messages.slice(-40)));
      } catch {
        // Ignore quota errors
      }
      setGroupTitle(data.group.title);
      setGroupDesc(data.group.description);
      setIsNews(Boolean(data.group.is_news));
      const nextPins = Array.isArray(data.group.pinned_msg_ids)
        ? data.group.pinned_msg_ids
        : data.group.pinned_msg_id
        ? [data.group.pinned_msg_id]
        : [];
      setPinnedMsgIds(nextPins);
      setMemberCount(data.group.member_count);
      if (typeof data.group.message_count === 'number') {
        setMessageCount(data.group.message_count);
      }
      setMembers(data.members ?? []);
      setTypingUsers(data.typing_users ?? []);
      if (typeof data.max_other_read_msg_id === 'number') {
        setMaxOtherReadMsgId(data.max_other_read_msg_id);
      }
      setMessages(data.messages);

      const nextLastId = data.messages.length > 0 ? data.messages[data.messages.length - 1].id : 0;
      const prevLastId = lastMsgIdRef.current;
      if (initial) {
        lastMsgIdRef.current = nextLastId;
        const savedRead = initialLastReadIdRef.current;
        const firstUnreadIdx =
          savedRead > 0 ? data.messages.findIndex((m) => m.id > savedRead && m.sender_id !== currentUserId) : -1;
        if (firstUnreadIdx !== -1) {
          const firstUnread = data.messages[firstUnreadIdx];
          const neededVisible = data.messages.length - firstUnreadIdx + 6;
          if (neededVisible > visibleCount) {
            setVisibleCount(neededVisible);
          }
          setUnreadDividerMsgId(firstUnread.id);
          const unreadCnt = data.messages.filter((m) => m.id > savedRead && m.sender_id !== currentUserId).length;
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
    } catch (err) {
      if (initial) {
        setError(err instanceof Error ? err.message : 'Не вдалося завантажити груповий чат');
      }
    }
  };

  useEffect(() => {
    loadMessages(true);
    const timer = setInterval(() => loadMessages(false), 2200);
    return () => {
      clearInterval(timer);
      if (myTypingTimerRef.current !== null) window.clearTimeout(myTypingTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGroup.id]);

  // Android virtual keyboard lift (disabled on iOS because Telegram iOS WebView already resizes viewport cleanly)
  useEffect(() => {
    const isIos = /iPad|iPhone|iPod/i.test(navigator.userAgent);
    if (isIos) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const updatePad = () => {
      const modalRect = modalRef.current?.getBoundingClientRect();
      const visibleBottom = vv.height + vv.offsetTop;
      const overlap = modalRect
        ? Math.max(0, Math.round(modalRect.bottom - visibleBottom))
        : Math.max(0, Math.round(window.innerHeight - visibleBottom));
      setKeyboardPad(overlap > 40 ? overlap : 0);
    };
    vv.addEventListener('resize', updatePad);
    vv.addEventListener('scroll', updatePad);
    updatePad();
    return () => {
      vv.removeEventListener('resize', updatePad);
      vv.removeEventListener('scroll', updatePad);
    };
  }, []);

  // Auto-grow textarea height (up to 4 lines, including edit mode)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (!text) {
      el.style.height = '40px';
    } else {
      el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
    }
  }, [text, editingMsg]);

  const jumpToMessage = (msgId: number) => {
    const targetEl = document.getElementById(`group-msg-${msgId}`);
    if (!targetEl) return;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === msgId ? null : cur));
    }, 3000);
  };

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
    sendingRef.current = true;
    setSending(true);
    setShowStickers(false);
    setError('');
    const replyId = replyTo?.id ?? null;
    try {
      const res = await api.sendGroupMessage(initialGroup.id, '', stickerUrl, replyId);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setReplyTo(null);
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
        const res = await api.editGroupMessage(initialGroup.id, editingMsg.id, clean);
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
    const replySnapshot = replyTo;
    sendingRef.current = true;
    setSending(true);
    setText('');
    setAttachedImages([]);
    setReplyTo(null);
    setIAmTyping(false);
    setError('');
    try {
      const res = await api.sendGroupMessage(
        initialGroup.id,
        clean,
        imgsToSend.length > 0 ? imgsToSend : undefined,
        replySnapshot?.id ?? null
      );
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      haptic('light');
      scrollToBottom(true);
    } catch (err) {
      setText(clean);
      setAttachedImages(imgsToSend);
      setReplyTo(replySnapshot);
      setError(err instanceof Error ? err.message : 'Не вдалося надіслати');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleReact = async (msgId: number, emoji: string) => {
    setActiveActionMsgId(null);
    haptic('light');
    try {
      const res = await api.reactToGroupMessage(initialGroup.id, msgId, emoji);
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m)));
    } catch {
      // Ignore
    }
  };

  const handleDeleteMsg = async (msgId: number) => {
    setActiveActionMsgId(null);
    try {
      await api.deleteGroupMessage(initialGroup.id, msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
    } catch {
      // Ignore
    }
  };

  const handleBubbleClick = (msgId: number) => {
    clearLongPress();
    if (didLongPress.current) {
      didLongPress.current = false;
      return;
    }
    const now = Date.now();
    if (lastTapRef.current.msgId === msgId && now - lastTapRef.current.time < 280) {
      lastTapRef.current = { msgId: 0, time: 0 };
      setActiveActionMsgId(null);
      handleReact(msgId, '❤️');
    } else {
      lastTapRef.current = { msgId, time: now };
    }
  };

  const handleLeave = () => {
    setConfirmAction('leave');
  };

  const handleCloseGroup = () => {
    setConfirmAction('close');
  };

  const stopVoiceTimer = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };

  const startVoiceRecording = async () => {
    if (!canRecordVoice || recording || uploadingVoice) return;
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
      const mr = new MediaRecorder(stream, preferredMime ? { mimeType: preferredMime } : undefined);
      mediaRecorderRef.current = mr;
      recordChunksRef.current = [];
      recordCancelledRef.current = false;
      recordStartMsRef.current = Date.now();
      setRecordSeconds(0);
      setRecording(true);
      haptic('medium');

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      mr.onstop = async () => {
        stopVoiceTimer();
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        if (recordCancelledRef.current) return;
        const durSec = Math.max(1, Math.round((Date.now() - recordStartMsRef.current) / 1000));
        const mime = mr.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(recordChunksRef.current, { type: mime });
        if (blob.size < 400) return;
        setUploadingVoice(true);
        try {
          const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
          const up = await api.uploadVoice(blob, `voice.${ext}`);
          const res = await api.sendGroupMessage(initialGroup.id, '', undefined, replyTo?.id ?? null, {
            url: up.url,
            duration: durSec,
          });
          setReplyTo(null);
          setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
          setMessageCount((c) => c + 1);
          haptic('light');
          setTimeout(() => scrollToBottom(true), 40);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Не вдалося надіслати голосове');
        } finally {
          setUploadingVoice(false);
        }
      };

      mr.start(200);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
        setRecordSeconds(elapsed);
        if (elapsed >= 120) {
          mr.stop();
        }
      }, 250);
    } catch {
      setError('Немає доступу до мікрофона. Дозвольте мікрофон у налаштуваннях Telegram.');
    }
  };

  const finishVoiceRecording = (cancel: boolean) => {
    recordCancelledRef.current = cancel;
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      mr.stop();
    } else {
      stopVoiceTimer();
      setRecording(false);
    }
  };

  const renderMessageWithMentions = (rawText: string, isMine: boolean) => {
    if (!rawText.includes('@') || members.length === 0) {
      return <BionicText text={rawText} />;
    }
    const sortedMembers = [...members]
      .filter((mem) => mem.display_name.trim().length > 0)
      .sort((a, b) => b.display_name.length - a.display_name.length);
    if (sortedMembers.length === 0) {
      return <BionicText text={rawText} />;
    }
    const escapedNames = sortedMembers.map((mem) =>
      mem.display_name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    );
    const mentionRe = new RegExp(`(@(?:${escapedNames.join('|')}))(?=$|\\s|[.,!?:;)])`, 'gi');
    const parts = rawText.split(mentionRe);
    if (parts.length === 1) {
      return <BionicText text={rawText} />;
    }
    return parts.map((part, idx) => {
      if (!part) return null;
      if (part.startsWith('@')) {
        const cleanName = part.slice(1).toLowerCase();
        const found = sortedMembers.find((mem) => mem.display_name.trim().toLowerCase() === cleanName);
        if (found) {
          return (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                haptic('light');
                setActiveActionMsgId(null);
                setSelectedMember(found);
              }}
              className={`inline-flex items-center px-1.5 py-0.2 mx-0.5 rounded-md font-extrabold align-baseline cursor-pointer transition active:scale-95 ${
                isMine
                  ? 'bg-white/22 hover:bg-white/32 text-white'
                  : 'bg-[#EDE6F7] hover:bg-[#DFD2F2] text-[#5B4196]'
              }`}
            >
              {part}
            </button>
          );
        }
      }
      return <BionicText key={idx} text={part} />;
    });
  };

  const executeConfirmAction = async () => {
    const act = confirmAction;
    setConfirmAction(null);
    if (act === 'leave') {
      await api.leaveGroup(initialGroup.id).catch(() => {});
      onLeftOrClosed();
    } else if (act === 'close') {
      await api.adminCloseGroup(initialGroup.id).catch(() => {});
      onLeftOrClosed();
    }
  };

  return (
    <motion.div
      ref={modalRef}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      style={keyboardPad > 0 ? { paddingBottom: keyboardPad } : undefined}
      className="absolute inset-0 z-50 bg-[#FBF7F2] flex flex-col will-change-transform"
    >
      {/* Header */}
      <div className="px-4 py-3 bg-white border-b border-[#EAE1D7] flex items-center gap-2.5 shrink-0">
        <button
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-[#EFE8F6] text-[#5B4196] flex items-center justify-center cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="w-10 h-10 rounded-full bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center shrink-0 overflow-hidden">
          {initialGroup.avatar_url ? (
            <img src={initialGroup.avatar_url} alt={groupTitle} className="w-full h-full object-cover" loading="lazy" decoding="async" />
          ) : (
            <Users className="w-5 h-5" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="text-sm font-extrabold text-[#2B243A] truncate">{groupTitle}</div>
          <div className="text-[10px] font-bold text-[#6F6680] truncate">
            Груповий чат · {memberCount} учасн. · {messageCount} пов.
          </div>
        </div>

        <button
          type="button"
          disabled={muting}
          onClick={async () => {
            if (muting) return;
            setMuting(true);
            haptic('light');
            try {
              const res = await api.toggleGroupMute(initialGroup.id);
              setIsMuted(res.is_muted);
            } catch {
              // Ignore
            } finally {
              setMuting(false);
            }
          }}
          title={isMuted ? 'Увімкнути сповіщення цієї групи' : 'Вимкнути сповіщення цієї групи'}
          className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0 transition ${
            isMuted
              ? 'bg-[#EFE8F6] text-[#8C829E]'
              : 'bg-[#EDE6F7] text-[#5B4196]'
          }`}
        >
          {isMuted ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
        </button>
        <button
          onClick={handleLeave}
          title="Вийти з групи"
          className="w-8 h-8 rounded-full bg-[#EFE8F6] text-[#6F6680] hover:text-rose-500 flex items-center justify-center cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
        {isAdmin && (
          <button
            onClick={handleCloseGroup}
            title="Закрити групу (адмін)"
            className="w-8 h-8 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Active Participants Bubble Strip (Zoom-style, fixed min-height to prevent layout jump on load) */}
      {(members.length > 0 || memberCount > 0) && (
        <div className="relative z-10 bg-white border-b border-[#EAE1D7] shrink-0 min-h-[76px]">
          <div className="px-3 pt-4 pb-2 flex items-center gap-2.5 overflow-x-auto no-scrollbar">
            {members.length === 0
              ? Array.from({ length: 5 }).map((_, idx) => (
                  <div key={idx} className="flex flex-col items-center gap-1 shrink-0 w-12">
                    <div className="w-10 h-10 rounded-full bg-[#EDE6F7] animate-pulse" />
                    <div className="w-8 h-2 rounded bg-[#EDE6F7] animate-pulse" />
                  </div>
                ))
              : members.map((mem) => {
              const isTypingNow = Boolean(mem.is_typing) || (mem.id === currentUserId && iAmTyping);
              const isSelected = selectedMember?.id === mem.id;
              return (
                <button
                  key={mem.id}
                  type="button"
                  onClick={() => {
                    haptic('light');
                    setSelectedMember(isSelected ? null : mem);
                  }}
                  className="flex flex-col items-center gap-0.5 shrink-0 w-12 cursor-pointer group"
                  title={`${mem.display_name}${isTypingNow ? ' (друкує...)' : mem.is_online ? ' (Онлайн)' : ''}`}
                >
                  <motion.div
                    animate={isTypingNow ? { y: [0, -5, 0] } : { y: 0 }}
                    transition={
                      isTypingNow
                        ? { duration: 1.05, repeat: Infinity, ease: 'easeInOut' }
                        : { duration: 0.2 }
                    }
                    className="relative"
                  >
                    {isTypingNow && (
                      <span className="absolute -top-3 left-1/2 -translate-x-1/2 z-10 px-1.5 py-0.5 rounded-full bg-[#6C53A8] text-white flex items-center gap-0.5 shadow-md">
                        <span className="w-1 h-1 rounded-full bg-white animate-bounce [animation-delay:0ms]" />
                        <span className="w-1 h-1 rounded-full bg-white animate-bounce [animation-delay:150ms]" />
                        <span className="w-1 h-1 rounded-full bg-white animate-bounce [animation-delay:300ms]" />
                      </span>
                    )}
                    {mem.active_skin && PROFILE_SKINS[mem.active_skin]?.avatarFrame && (
                      <img
                        src={PROFILE_SKINS[mem.active_skin].avatarFrame}
                        alt=""
                        aria-hidden="true"
                        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-[49%] -translate-y-[46%] w-[54px] h-[54px] max-w-none object-contain z-0"
                        loading="lazy" decoding="async"
                      />
                    )}
                    <img
                      src={mem.avatar_url || '/artlink_logo.svg'}
                      alt={mem.display_name}
                      className={`relative z-10 w-9 h-9 rounded-full object-cover border-2 transition group-hover:scale-105 ${
                        isSelected
                          ? 'border-[#6C53A8] ring-2 ring-[#6C53A8]/50 scale-105'
                          : isTypingNow
                          ? 'border-[#8B6FC9] ring-2 ring-[#8B6FC9]/40'
                          : mem.is_online
                          ? 'border-emerald-500'
                          : 'border-[#E6DDD2] opacity-80'
                      }`}
                      loading="lazy" decoding="async"
                    />
                    {mem.is_verified && (
                      <span
                        title="Преміум / Перевірений профіль"
                        className="pointer-events-none absolute -top-0.5 -right-0.5 z-20 w-3 h-3 rounded-full bg-sky-400 border-2 border-white shadow-[0_0_6px_rgba(56,189,248,0.85)]"
                      />
                    )}
                    {mem.is_online && !isTypingNow && (
                      <span className="absolute bottom-0 right-0 z-20 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
                    )}
                  </motion.div>
                  <span
                    className={`relative z-20 text-[9px] font-bold truncate max-w-full text-center leading-tight ${
                      mem.active_skin && PROFILE_SKINS[mem.active_skin]?.avatarFrame
                        ? 'px-1 py-0.2 rounded bg-[#2B243A] text-white shadow-xs'
                        : 'w-full text-[#4A415D]'
                    }`}
                  >
                    {mem.display_name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Member Action Popover: Mention or Open Profile */}
          {selectedMember && (
            <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-2 border-t border-[#EAE1D7]/70 bg-[#FBF7F2]">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={selectedMember.avatar_url || '/artlink_logo.svg'}
                  alt=""
                  className="w-6 h-6 rounded-full object-cover shrink-0 border border-[#E4DAD0]"
                  loading="lazy" decoding="async"
                />
                <span className="text-xs font-extrabold text-[#2B243A] truncate">{selectedMember.display_name}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const mention = `${selectedMember.display_name}, `;
                    setText((prev) => (prev.trim() ? `${prev.trimEnd()} ${mention}` : mention));
                    setSelectedMember(null);
                    setTimeout(() => textareaRef.current?.focus(), 40);
                  }}
                  className="px-2.5 py-1 rounded-xl bg-[#6C53A8] hover:bg-[#5D4696] text-white text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition active:scale-95"
                >
                  <AtSign className="w-3 h-3" />
                  Згадати
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const uid = selectedMember.id;
                    setSelectedMember(null);
                    onOpenUserProfile(uid);
                  }}
                  className="px-2.5 py-1 rounded-xl bg-[#EDE6F7] hover:brightness-95 text-[#4E3B7D] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition active:scale-95"
                >
                  <UserIcon className="w-3 h-3" />
                  Профіль
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMember(null)}
                  className="p-1 text-[#8C829E] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pinned Messages Bar (replaces info banner when messages are pinned) */}
      {(() => {
        const pinnedMsgs = pinnedMsgIds
          .map((pid) => messages.find((m) => m.id === pid))
          .filter((m): m is GroupChatMessage => Boolean(m));
        if (pinnedMsgs.length === 0) {
          return (
            <div className="px-3.5 py-1.5 bg-[#EFE8F6] text-[10px] font-bold text-[#5B4196] text-center shrink-0">
              {groupDesc ? `${groupDesc} · ` : ''}Затисни повідомлення, щоб відповісти або поставити реакцію
            </div>
          );
        }
        const safeIdx = activePinIdx % pinnedMsgs.length;
        const currentPinned = pinnedMsgs[safeIdx];
        const visibleDots = pinnedMsgs.slice(-5);
        return (
          <div className="relative bg-[#EFE8F6] border-b border-[#E4DAD0] shrink-0">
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
                {/* Vertical dots indicator on the left */}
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
                  <div className="text-[10px] font-extrabold text-[#5B4196] leading-tight truncate">
                    Закріплено{pinnedMsgs.length > 1 ? ` ${safeIdx + 1}/${pinnedMsgs.length}` : ''} · {currentPinned.sender_name}
                  </div>
                  <div className="text-[11px] font-semibold text-[#3B3250] truncate">
                    {currentPinned.text || (currentPinned.voice_url ? '🎤 Голосове' : '🖼️ Медіа')}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-1 shrink-0">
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
                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition ${
                    showPinnedList ? 'bg-[#6C53A8] text-white' : 'bg-[#6C53A8]/15 text-[#6C53A8] hover:bg-[#6C53A8]/25'
                  }`}
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
              </div>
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
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-extrabold text-[#5B4196] truncate">{pm.sender_name}</div>
                        <div className="text-[11px] text-[#3B3250] truncate">
                          {pm.text || (pm.voice_url ? '🎤 Голосове' : '🖼️ Медіа')}
                        </div>
                      </div>
                    </button>
                    {(isAdmin || initialGroup.creator_id === currentUserId) && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.pinGroupMessage(initialGroup.id, pm.id);
                          setPinnedMsgIds(res.pinned_msg_ids ?? []);
                          if ((res.pinned_msg_ids ?? []).length <= 1) setShowPinnedList(false);
                        }}
                        title="Відкріпити"
                        className="p-1 text-[#6F6680] hover:text-rose-500 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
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
        onScroll={(e) => {
          const nearBottom = isNearBottom();
          setShowScrollDown(!nearBottom);
          if (nearBottom) {
            if (newBelowCount > 0) setNewBelowCount(0);
            if (lastMsgIdRef.current > 0) saveLastRead(lastMsgIdRef.current);
          }
          const el = e.currentTarget;
          if (el.scrollTop < 100 && messages.length > visibleCount) {
            const prevHeight = el.scrollHeight;
            setVisibleCount((c) => Math.min(messages.length, c + 40));
            requestAnimationFrame(() => {
              if (listRef.current) {
                listRef.current.scrollTop += listRef.current.scrollHeight - prevHeight;
              }
            });
          }
        }}
        onClick={() => {
          setActiveActionMsgId(null);
          setSelectedMember(null);
        }}
        className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 relative"
      >
        {messages.length === 0 && (
          <div className="text-center text-xs text-[#8C829E] py-8">
            {loadingMessages ? 'Завантаження повідомлень...' : 'Поки що повідомлень немає. Почніть спілкування першими!'}
          </div>
        )}

        {messages.length > visibleCount && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={() => {
                const el = listRef.current;
                const prevHeight = el?.scrollHeight ?? 0;
                setVisibleCount((c) => Math.min(messages.length, c + 40));
                requestAnimationFrame(() => {
                  if (listRef.current) {
                    listRef.current.scrollTop += listRef.current.scrollHeight - prevHeight;
                  }
                });
              }}
              className="px-3 py-1 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[11px] font-extrabold cursor-pointer hover:brightness-95"
            >
              Показати старіші ({messages.length - visibleCount})
            </button>
          </div>
        )}

        {(messages.length > visibleCount ? messages.slice(-visibleCount) : messages).map((m, msgIdx) => {
          const isMe = m.sender_id === currentUserId;
          const imgs = m.image_urls && m.image_urls.length > 0 ? m.image_urls : m.image_url ? [m.image_url] : [];
          const isStickerUrl = (u?: string) => Boolean(u && (u.startsWith('/stickers/') || u.startsWith('/uploads/stickers/')));
          const isSticker = imgs.length === 1 && isStickerUrl(imgs[0]) && !m.text && !m.reply_to;
          const isHighlighted = highlightedMsgId === m.id;
          const reactions = m.reactions ?? {};
          const groupedReactions = Object.values(reactions).reduce<Record<string, number>>((acc, em) => {
            acc[em] = (acc[em] ?? 0) + 1;
            return acc;
          }, {});
          const myReaction = reactions[String(currentUserId)];

          return (
            <div
              key={m.id}
              id={`group-msg-${m.id}`}
              className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} rounded-2xl transition-all duration-300 ${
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
              {!isMe && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (m.sender_id > 0) onOpenUserProfile(m.sender_id);
                  }}
                  className={`flex items-center gap-1.5 mb-0.5 pl-1 ${
                    m.sender_id > 0 ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
                  }`}
                >
                  <div className="relative w-5 h-5 shrink-0">
                    {m.sender_active_skin && PROFILE_SKINS[m.sender_active_skin]?.avatarFrame && (
                      <img
                        src={PROFILE_SKINS[m.sender_active_skin].avatarFrame}
                        alt=""
                        aria-hidden="true"
                        className="pointer-events-none absolute -left-[4px] -top-[4px] w-[28px] h-[28px] max-w-none object-contain z-0"
                        loading="lazy" decoding="async"
                      />
                    )}
                    <img
                      src={m.sender_avatar || '/artlink_logo.svg'}
                      alt={m.sender_name}
                      className="relative z-10 w-5 h-5 rounded-full object-cover border border-[#E6DDD2]"
                      loading="lazy" decoding="async"
                    />
                  </div>
                  <span className="text-[11px] font-extrabold text-[#5B4196]">{m.sender_name}</span>
                  {m.sender_verified && (
                    <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  )}
                  {m.sender_id === 0 ? (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-[#6C53A8]/15 text-[#6C53A8] text-[9px] font-extrabold">
                      🤖 Бот
                    </span>
                  ) : m.sender_is_admin ? (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-rose-500/15 text-rose-500 text-[9px] font-extrabold">
                      <Shield className="w-2.5 h-2.5" />
                      Модер
                    </span>
                  ) : null}
                </button>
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
                  onClick={(e) => {
                    e.stopPropagation();
                    handleBubbleClick(m.id);
                  }}
                  onPointerDown={(e) => handleMsgPointerDown(m.id, e)}
                  onPointerMove={handleMsgPointerMove}
                  onPointerUp={clearLongPress}
                  onPointerCancel={clearLongPress}
                  onPointerLeave={clearLongPress}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    clearLongPress();
                    menuAnchorRef.current = { x: e.clientX, y: e.clientY };
                    menuOpenedAtRef.current = Date.now();
                    haptic('medium');
                    setActiveActionMsgId(m.id);
                  }}
                  className={
                    isSticker
                      ? 'cursor-pointer select-none'
                      : `px-3.5 py-2 rounded-2xl text-sm leading-snug whitespace-pre-wrap break-words cursor-pointer select-none ${
                          isMe
                            ? 'bg-[#6C53A8] text-white rounded-br-sm'
                            : 'bg-white border border-[#EAE1D7] text-[#2B243A] rounded-bl-sm'
                        }`
                  }
                >
                  {m.reply_to && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        jumpToMessage(m.reply_to!.id);
                      }}
                      className={`w-full text-left mb-1.5 px-2.5 py-1.5 rounded-xl border-l-3 text-[11px] leading-tight cursor-pointer transition ${
                        isMe
                          ? 'bg-white/15 border-white/70 text-white/95 hover:bg-white/20'
                          : 'bg-[#F3ECFC] border-[#6C53A8] text-[#4A415D] hover:brightness-95'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-extrabold mb-0.5">
                        <img
                          src={m.reply_to.sender_avatar || '/artlink_logo.svg'}
                          alt=""
                          className="w-4 h-4 rounded-full object-cover shrink-0"
                          loading="lazy" decoding="async"
                        />
                        <span className="truncate">Відповідь для {m.reply_to.sender_name}</span>
                      </div>
                      <div className="truncate opacity-80">{m.reply_to.text}</div>
                    </button>
                  )}
                  {imgs.length === 1 &&
                    (isStickerUrl(imgs[0]) ? (
                      <img
                        src={imgs[0]}
                        alt="Стікер"
                        className="w-28 h-28 object-contain"
                        style={{ filter: 'drop-shadow(0 4px 8px rgba(43, 36, 58, 0.28))' }}
                        loading="lazy" decoding="async"
                      />
                    ) : imgs[0].toLowerCase().endsWith('.webm') ? (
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
                        className="max-w-[220px] max-h-[240px] rounded-xl object-cover mb-1.5 bg-black/20 cursor-zoom-in"
                      />
                    ) : (
                      <img
                        src={imgs[0]}
                        alt="Вкладення"
                        onClick={(e) => {
                          e.stopPropagation();
                          setLightboxState({ images: imgs, index: 0 });
                        }}
                        className="max-w-[220px] max-h-[240px] rounded-xl object-cover mb-1.5 cursor-zoom-in"
                        loading="lazy" decoding="async"
                      />
                    ))}
                  {imgs.length > 1 && (
                    <div className="grid grid-cols-2 gap-1 mb-1.5 max-w-[230px]">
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
                            className="w-full aspect-square rounded-lg object-cover bg-black/20 cursor-zoom-in"
                          />
                        ) : (
                          <img
                            key={`${url}-${idx}`}
                            src={url}
                            alt={`Вкладення ${idx + 1}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightboxState({ images: imgs, index: idx });
                            }}
                            className="w-full aspect-square rounded-lg object-cover cursor-zoom-in"
                            loading="lazy" decoding="async"
                          />
                        )
                      )}
                    </div>
                  )}
                  {m.voice_url && (
                    <VoiceBubble url={m.voice_url} duration={m.voice_duration} isMe={isMe} />
                  )}
                  {m.text && m.text.startsWith('🎉 ПРИВІТАННЯ|') ? (
                    (() => {
                      const [, targetName, fromName, customWish] = m.text.split('|');
                      return (
                        <div className="rounded-xl bg-gradient-to-br from-[#5B3E9E] via-[#7A4DB8] to-[#D94F84] text-white p-3 space-y-1.5 shadow-sm -mx-1 -my-0.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#F3B76B] uppercase tracking-wider">
                            <span>🎂</span>
                            <span>Святкове привітання</span>
                          </div>
                          <div className="text-sm font-black leading-snug">
                            Вітаємо, {targetName || 'митця'}! 🎉
                          </div>
                          {customWish ? (
                            <p className="text-xs text-white/90 leading-relaxed">
                              <BionicText text={customWish} />
                            </p>
                          ) : (
                            <p className="text-xs text-white/85 leading-relaxed">
                              Бажаємо натхнення, крутих артів, тепла та яскравих емоцій!
                            </p>
                          )}
                          <div className="text-[10px] font-bold text-white/75 pt-0.5">
                            Від {fromName || 'спільноти MOKI'} ✨
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    m.text && <span>{renderMessageWithMentions(m.text, isMe)}</span>
                  )}
                  {isSticker ? (
                    <div className="flex justify-end mt-0.5">
                      <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#2B243A]/65 text-white/90 text-[9px] font-bold">
                        <span>{formatGroupMsgTime(m.created_at)}</span>
                        {isMe &&
                          (m.id <= maxOtherReadMsgId ? (
                            <CheckCheck className="w-3 h-3 text-[#7FFFD4]" />
                          ) : (
                            <Check className="w-3 h-3 text-white/75" />
                          ))}
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`flex items-center justify-end gap-1 text-[9px] mt-0.5 leading-none ${
                        isMe ? 'text-white/70' : 'text-[#8C829E]'
                      }`}
                    >
                      {m.edited_at && <span>(ред.)</span>}
                      <span>{formatGroupMsgTime(m.created_at)}</span>
                      {isMe &&
                        (m.id <= maxOtherReadMsgId ? (
                          <CheckCheck className="w-3 h-3 text-[#7FFFD4]" />
                        ) : (
                          <Check className="w-3 h-3 opacity-75" />
                        ))}
                    </div>
                  )}
                </div>

                {Object.keys(groupedReactions).length > 0 && (
                  <div className={`flex flex-wrap gap-1 mt-0.5 ${isMe ? 'justify-end' : 'justify-start'}`}>
                    {Object.entries(groupedReactions).map(([em, cnt]) => (
                      <button
                        key={em}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleReact(m.id, em);
                        }}
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-bold border shadow-xs cursor-pointer ${
                          myReaction === em
                            ? 'bg-[#EDE6F7] border-[#6C53A8] text-[#5B4196]'
                            : 'bg-white border-[#EAE1D7] text-[#2B243A]'
                        }`}
                      >
                        <span>{em}</span>
                        {cnt > 1 && <span>{cnt}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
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

      {typingUsers.length > 0 && (
        <div className="px-4 py-1 text-[11px] font-bold text-[#6C53A8] flex items-center gap-1.5 shrink-0">
          <span className="inline-flex gap-0.5">
            <span className="w-1 h-1 rounded-full bg-[#6C53A8] animate-bounce [animation-delay:0ms]" />
            <span className="w-1 h-1 rounded-full bg-[#6C53A8] animate-bounce [animation-delay:150ms]" />
            <span className="w-1 h-1 rounded-full bg-[#6C53A8] animate-bounce [animation-delay:300ms]" />
          </span>
          <span className="truncate">
            {typingUsers.length === 1
              ? `${typingUsers[0].name} друкує...`
              : `${typingUsers
                  .slice(0, 2)
                  .map((t) => t.name)
                  .join(', ')}${typingUsers.length > 2 ? ` та ще ${typingUsers.length - 2}` : ''} друкують...`}
          </span>
        </div>
      )}

      {error && (
        <div className="mx-4 mb-2 px-3 py-2 rounded-xl bg-rose-500/15 text-rose-500 text-xs font-bold text-center shrink-0">
          {error}
        </div>
      )}

      {/* Sticker Picker (Catalog of Packs -> Stickers inside Pack) */}
      {showStickers && (() => {
        const allPacks = [{ id: 'moki_classic', name: 'MOKI Класика' }, ...stickerPacks];
        const activePack = allPacks.find((p) => p.id === activeStickerPackId) ?? null;
        const packStickers = activePack
          ? stickers.filter((s) => (s.pack_id || 'moki_classic') === activePack.id)
          : [];

        return (
          <div className="px-3 py-2.5 bg-white border-t border-[#EAE1D7] shrink-0 max-h-60 overflow-y-auto">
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
                      className="relative aspect-square rounded-2xl bg-[#FBF7F2] border border-[#EAE1D7] hover:border-[#6C53A8] p-2 flex flex-col items-center justify-center active:scale-95 transition cursor-pointer"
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
                    onClick={() => handleSendSticker(st.url)}
                    className="p-1.5 rounded-xl hover:bg-[#EFE8F6] flex flex-col items-center gap-0.5 cursor-pointer transition active:scale-95"
                  >
                    <img
                      src={st.url}
                      alt={st.label}
                      className="w-14 h-14 object-contain"
                      style={{ filter: 'drop-shadow(0 3px 6px rgba(43, 36, 58, 0.25))' }}
                      loading="lazy" decoding="async"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Reply banner */}
      {replyTo && !editingMsg && (
        <div className="px-4 py-1.5 bg-[#EDE6F7] text-[#5B4196] text-xs font-bold flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Reply className="w-3.5 h-3.5 shrink-0" />
            <img
              src={replyTo.sender_avatar || '/artlink_logo.svg'}
              alt=""
              className="w-5 h-5 rounded-full object-cover shrink-0"
              loading="lazy" decoding="async"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold truncate">Відповідь для {replyTo.sender_name}</div>
              <div className="text-[10px] opacity-75 truncate">
                {replyTo.text || (replyTo.image_url?.startsWith('/stickers/') || replyTo.image_url?.startsWith('/uploads/stickers/') ? '✨ Стікер' : '🖼️ Зображення')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            className="p-1 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Editing banner */}
      {editingMsg && (
        <div className="px-4 py-1.5 bg-[#EDE6F7] text-[#5B4196] text-xs font-bold flex items-center justify-between shrink-0">
          <span>Редагування повідомлення</span>
          <button
            type="button"
            onClick={() => {
              setEditingMsg(null);
              setText('');
            }}
            className="p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Attached images preview */}
      {attachedImages.length > 0 && (
        <div className="px-4 py-2 bg-white border-t border-[#EAE1D7] flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          {attachedImages.map((url, idx) => (
            <div key={`${url}-${idx}`} className="relative w-12 h-12 rounded-xl overflow-hidden border border-[#E4DAD0] shrink-0">
              {url.toLowerCase().endsWith('.webm') ? (
                <video src={url} autoPlay loop muted playsInline className="w-full h-full object-cover" />
              ) : (
                <img src={url} alt="Прев'ю" className="w-full h-full object-cover" loading="lazy" decoding="async" />
              )}
              <button
                type="button"
                onClick={() => setAttachedImages((prev) => prev.filter((_, i) => i !== idx))}
                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
          <span className="text-[11px] font-bold text-[#6F6680] shrink-0">{attachedImages.length}/4 фото</span>
        </div>
      )}

      {/* Telegram-style @mention autocomplete popup (moderators & admins on top) */}
      {(() => {
        const mentionMatch = text.match(/(?:^|\s)@([^\s]*)$/);
        if (!mentionMatch || members.length === 0) return null;
        const q = mentionMatch[1].toLowerCase();
        const candidates = members
          .filter((m) => m.id !== currentUserId && (!q || m.display_name.toLowerCase().includes(q)))
          .sort((a, b) => {
            if (Boolean(a.is_admin) !== Boolean(b.is_admin)) return a.is_admin ? -1 : 1;
            if (Boolean(a.is_online) !== Boolean(b.is_online)) return a.is_online ? -1 : 1;
            return a.display_name.localeCompare(b.display_name, 'uk');
          })
          .slice(0, 12);
        if (candidates.length === 0) return null;
        return (
          <div className="mx-3 mb-1 rounded-2xl bg-white border border-[#E4DAD0] shadow-xl max-h-48 overflow-y-auto shrink-0 divide-y divide-[#F3ECE3]">
            {candidates.map((mem) => (
              <button
                key={mem.id}
                type="button"
                onClick={() => {
                  haptic('light');
                  const replaced = text.replace(/(^|\s)@([^\s]*)$/, `$1@${mem.display_name} `);
                  setText(replaced);
                  setTimeout(() => textareaRef.current?.focus(), 20);
                }}
                className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-[#EDE6F7]/70 text-left cursor-pointer transition"
              >
                <div className="relative shrink-0">
                  <img
                    src={mem.avatar_url || '/artlink_logo.svg'}
                    alt={mem.display_name}
                    className="w-7 h-7 rounded-full object-cover border border-[#E6DDD2]"
                    loading="lazy" decoding="async"
                  />
                  {mem.is_online && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
                  )}
                </div>
                <span className="text-xs font-extrabold text-[#2B243A] truncate flex-1">
                  {mem.display_name}
                </span>
                {mem.is_admin && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-500 text-[9px] font-extrabold shrink-0">
                    <Shield className="w-2.5 h-2.5" />
                    Модер
                  </span>
                )}
              </button>
            ))}
          </div>
        );
      })()}

      {/* Input Bar (or News Channel notice for non-admins) */}
      {isNews && !isAdmin ? (
        <div className="px-4 py-3 bg-white border-t border-[#EAE1D7] text-center text-xs font-bold text-[#6F6680] shrink-0">
          📢 Новинний канал · публікувати можуть лише адміни
        </div>
      ) : recording ? (
        <div className="p-3 bg-white border-t border-[#EAE1D7] flex items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => finishVoiceRecording(true)}
            title="Скасувати запис"
            className="w-10 h-10 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <div className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-2xl bg-rose-500/10 border border-rose-500/25">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
            <span className="text-xs font-extrabold text-rose-500">
              Запис {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')} / 2:00
            </span>
          </div>
          <button
            type="button"
            onClick={() => finishVoiceRecording(false)}
            title="Надіслати голосове"
            className="w-10 h-10 rounded-full bg-[#6C53A8] hover:bg-[#5D4696] text-white flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      ) : (
      <form onSubmit={handleSend} className="p-3 bg-white border-t border-[#EAE1D7] flex items-end gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setShowStickers((v) => !v)}
          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition ${
            showStickers ? 'bg-[#6C53A8] text-white' : 'bg-[#EFE8F6] text-[#5B4196]'
          }`}
          title="Стікери"
        >
          <Smile className="w-5 h-5" />
        </button>

        {!editingMsg && (
          <div
            className={`relative overflow-hidden w-10 h-10 rounded-full bg-[#EFE8F6] text-[#5B4196] flex items-center justify-center shrink-0 cursor-pointer ${
              uploadingImg || attachedImages.length >= 4 ? 'opacity-50 pointer-events-none' : ''
            }`}
            title="Прикріпити зображення (до 4 фото)"
          >
            <ImagePlus className="w-5 h-5 pointer-events-none" />
            <input
              type="file"
              accept="image/*,video/webm,.webm"
              multiple
              disabled={uploadingImg || attachedImages.length >= 4}
              onChange={handleUploadImage}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-[0px]"
              aria-label="Прикріпити зображення (до 4 фото)"
            />
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(e) => {
            const val = e.target.value;
            setText(val);
            if (val.trim()) {
              setIAmTyping(true);
              if (myTypingTimerRef.current !== null) window.clearTimeout(myTypingTimerRef.current);
              myTypingTimerRef.current = window.setTimeout(() => setIAmTyping(false), 3500);
              if (Date.now() - lastTypingPingRef.current > 2200) {
                lastTypingPingRef.current = Date.now();
                api.sendGroupTyping(initialGroup.id).catch(() => {});
              }
            } else {
              setIAmTyping(false);
            }
          }}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={uploadingImg ? 'Завантаження фото...' : 'Написати в групу...'}
          className="flex-1 min-h-[40px] max-h-[104px] px-3.5 py-2 rounded-2xl bg-[#FBF7F2] border border-[#E4DAD0] text-sm text-[#2B243A] placeholder-[#9B91AD] resize-none focus:outline-none focus:border-[#6C53A8] leading-snug"
        />

        {canRecordVoice && !editingMsg && !text.trim() && attachedImages.length === 0 ? (
          <button
            type="button"
            disabled={uploadingVoice}
            onClick={startVoiceRecording}
            title="Записати голосове повідомлення (адмін-чат)"
            className="w-10 h-10 rounded-full bg-[#6C53A8] hover:bg-[#5D4696] disabled:opacity-45 text-white flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95"
          >
            <Mic className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={sending || uploadingImg || (!text.trim() && attachedImages.length === 0)}
            className="w-10 h-10 rounded-full bg-[#6C53A8] hover:bg-[#5D4696] disabled:opacity-45 text-white flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </form>
      )}

      {confirmAction && (
        <div
          onClick={() => setConfirmAction(null)}
          className="absolute inset-0 z-50 bg-[#1B1626]/88 flex items-center justify-center p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl bg-[#FBF7F2] border border-[#EAE1D7] p-5 shadow-2xl space-y-3 text-center"
          >
            <div className="text-base font-extrabold text-[#2B243A]">
              {confirmAction === 'leave' ? 'Вийти з групового чату?' : 'Закрити груповий чат?'}
            </div>
            <p className="text-xs text-[#6F6680] leading-relaxed">
              {confirmAction === 'leave'
                ? 'Ви більше не отримуватимете сповіщень з цієї групи. За потреби зможете повернутися пізніше.'
                : 'Чат буде закрито для всіх учасників.'}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="py-2.5 rounded-xl border border-[#E4DAD0] text-xs font-extrabold text-[#6F6680] cursor-pointer"
              >
                Скасувати
              </button>
              <button
                type="button"
                onClick={executeConfirmAction}
                className="py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-extrabold cursor-pointer"
              >
                {confirmAction === 'leave' ? 'Вийти' : 'Закрити'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteMsgId !== null && (
        <div
          onClick={() => setConfirmDeleteMsgId(null)}
          className="absolute inset-0 z-50 bg-[#1B1626]/88 flex items-center justify-center p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl bg-[#FBF7F2] border border-[#EAE1D7] p-5 shadow-2xl space-y-3 text-center"
          >
            <div className="text-base font-extrabold text-[#2B243A]">Видалити повідомлення?</div>
            <p className="text-xs text-[#6F6680] leading-relaxed">
              Повідомлення буде видалено з групового чату без можливості відновлення.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteMsgId(null)}
                className="py-2.5 rounded-xl border border-[#E4DAD0] text-xs font-extrabold text-[#6F6680] cursor-pointer"
              >
                Скасувати
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = confirmDeleteMsgId;
                  setConfirmDeleteMsgId(null);
                  handleDeleteMsg(id);
                }}
                className="py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-extrabold cursor-pointer"
              >
                Видалити
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxState && (
        <ZoomableLightbox
          artworks={lightboxState.images}
          initialIndex={lightboxState.index}
          onClose={() => setLightboxState(null)}
        />
      )}

      {/* Telegram-style Reaction & Action Menu Overlay */}
      {activeActionMsgId !== null && (() => {
        const activeMsg = messages.find((msg) => msg.id === activeActionMsgId);
        if (!activeMsg) return null;
        const activeIsMe = activeMsg.sender_id === currentUserId;
        const activeMyReaction = (activeMsg.reactions ?? {})[String(currentUserId)];
        const canPin = isAdmin || initialGroup.creator_id === currentUserId;
        const canDelete = activeIsMe || isAdmin;
        const actionCount =
          1 +
          (activeMsg.text ? 1 : 0) +
          (activeIsMe && activeMsg.text ? 1 : 0) +
          (canPin ? 1 : 0) +
          (canDelete ? 1 : 0);
        return (
          <div
            onClick={() => {
              if (isMenuGhostClick()) return;
              setActiveActionMsgId(null);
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
                {REACTION_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => handleReact(activeMsg.id, em)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-lg hover:scale-125 active:scale-95 transition cursor-pointer ${
                      activeMyReaction === em ? 'bg-white/20' : ''
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <div className="rounded-2xl bg-[#2B243A] border border-white/15 shadow-2xl overflow-hidden divide-y divide-white/10 text-xs font-bold text-[#FBF7F2]">
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(activeMsg);
                    setEditingMsg(null);
                    setActiveActionMsgId(null);
                    setTimeout(() => textareaRef.current?.focus(), 40);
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
                      setActiveActionMsgId(null);
                    }}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/10 text-left cursor-pointer"
                  >
                    <span>📋</span>
                    <span>Копіювати текст</span>
                  </button>
                )}
                {activeIsMe && activeMsg.text && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMsg(activeMsg);
                      setReplyTo(null);
                      setText(activeMsg.text);
                      setActiveActionMsgId(null);
                      setTimeout(() => textareaRef.current?.focus(), 40);
                    }}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/10 text-left cursor-pointer"
                  >
                    <Pencil className="w-4 h-4 text-[#D7BFE8]" />
                    <span>Редагувати</span>
                  </button>
                )}
                {(isAdmin || initialGroup.creator_id === currentUserId) && (
                  <button
                    type="button"
                    onClick={async () => {
                      setActiveActionMsgId(null);
                      const res = await api.pinGroupMessage(initialGroup.id, activeMsg.id);
                      const nextIds = res.pinned_msg_ids ?? (res.pinned_msg_id ? [res.pinned_msg_id] : []);
                      setPinnedMsgIds(nextIds);
                      setActivePinIdx(Math.max(0, nextIds.length - 1));
                    }}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/10 text-left cursor-pointer"
                  >
                    <Pin className="w-4 h-4 text-[#F3B76B]" />
                    <span>{pinnedMsgIds.includes(activeMsg.id) ? 'Відкріпити' : 'Закріпити'}</span>
                  </button>
                )}
                {(activeIsMe || isAdmin) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveActionMsgId(null);
                      setConfirmDeleteMsgId(activeMsg.id);
                    }}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-rose-500/20 text-rose-300 text-left cursor-pointer border-t-2 border-white/15"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Видалити</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </motion.div>
  );
}
