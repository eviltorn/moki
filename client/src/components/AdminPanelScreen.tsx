import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ExternalLink,
  Eye,
  FileText,
  GripVertical,
  HardDrive,
  Image as ImageIcon,
  Link2,
  MessageCircle,
  MessageSquareHeart,
  Search,
  Settings,
  Shield,
  Smile,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import { CATEGORY_META, PATCH_NOTES } from '../constants';
import { OnboardingScreen } from './OnboardingScreen';
import { openTelegramChat } from '../telegram';
import type { AdminOverview, Application, GroupChat, User } from '../types';
import { ProfileDetailModal } from './ProfileDetailModal';

interface Props {
  currentUser: User;
  onRespondApp: (app: Application) => void;
  onAdminDirectChat: (userId: number) => void;
  onToggleFavorite: (app: Application) => void;
  onClose: () => void;
}

const OWNER_AWARDS: {
  key: 'patron' | 'bug_hunter' | 'idea_maker' | 'verified';
  field: 'is_patron' | 'is_bug_hunter' | 'is_idea_maker' | 'is_verified';
  label: string;
  desc: string;
  icon: string;
}[] = [
  { key: 'verified', field: 'is_verified', label: 'Перевірений профіль', desc: 'Галочка + слот посилання в профілі', icon: '' },
  { key: 'patron', field: 'is_patron', label: 'Меценат', desc: 'Підтримка MOKI', icon: '/badges/badge_mecenat.svg' },
  { key: 'bug_hunter', field: 'is_bug_hunter', label: 'Багхантер', desc: 'За знайдені баги', icon: '/badges/badge_bug.svg' },
  { key: 'idea_maker', field: 'is_idea_maker', label: 'Ідейник', desc: 'За гарні ідеї', icon: '/badges/badge_bot.svg' },
];

type Section = 'menu' | 'stats' | 'storage' | 'patch_notes' | 'stickers' | 'onboarding_art' | 'polls' | 'chat_audit' | 'premod' | 'group_requests' | 'reports' | 'feedback' | 'users' | 'logs' | 'rules';

export function AdminPanelScreen({ currentUser, onRespondApp, onAdminDirectChat, onToggleFavorite, onClose }: Props) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [section, setSection] = useState<Section>('menu');
  const [rulesDraft, setRulesDraft] = useState('');
  const [faqDraft, setFaqDraft] = useState('');
  const [premodEnabled, setPremodEnabled] = useState(false);
  const [previewApp, setPreviewApp] = useState<Application | null>(null);
  const [newPollQuestion, setNewPollQuestion] = useState('');
  const [newPollOptions, setNewPollOptions] = useState<string[]>(['', '']);
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [openAwardsUserId, setOpenAwardsUserId] = useState<number | null>(null);
  const [groupRequests, setGroupRequests] = useState<GroupChat[]>([]);
  const [reqNsfwOverrides, setReqNsfwOverrides] = useState<Record<number, boolean>>({});
  const [decidingGroupId, setDecidingGroupId] = useState<number | null>(null);

  // Owner-only chat audit state
  const [auditChats, setAuditChats] = useState<
    {
      id: number;
      from_user_id: number;
      to_user_id: number;
      from_name: string;
      to_name: string;
      msg_count: number;
      senders_count: number;
      avg_len: number;
      tg_shared: boolean;
      is_suspicious: boolean;
      last_msg_at: string;
    }[]
  >([]);
  const [expandedChatId, setExpandedChatId] = useState<number | null>(null);
  const [expandedMessages, setExpandedMessages] = useState<
    { id: number; sender_id: number; sender_name: string; text: string; image_urls?: string[]; created_at: string }[]
  >([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Storage diagnostics & optimization state
  const [storageStats, setStorageStats] = useState<{
    db_bytes: number;
    wal_bytes: number;
    images_bytes: number;
    images_count: number;
    voices_bytes: number;
    voices_count: number;
    orphan_bytes: number;
    orphan_count: number;
    heavy_images_bytes: number;
    heavy_images_count: number;
    total_bytes: number;
  } | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [optimizingStorage, setOptimizingStorage] = useState(false);
  const [optimizeResult, setOptimizeResult] = useState<string>('');

  // Menu reorder state (persisted in localStorage)
  const DEFAULT_MENU_ORDER = [
    'stats',
    'polls',
    'chat_audit',
    'premod',
    'group_requests',
    'reports',
    'feedback',
    'users',
    'logs',
    'rules',
    'patch_notes',
    'stickers',
    'onboarding_art',
    'storage',
  ];
  const [reorderMode, setReorderMode] = useState(false);
  const [dragMenuId, setDragMenuId] = useState<string | null>(null);
  const [menuOrder, setMenuOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('moki_admin_menu_order');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const merged = parsed.filter((id) => DEFAULT_MENU_ORDER.includes(id));
          for (const id of DEFAULT_MENU_ORDER) {
            if (!merged.includes(id)) merged.push(id);
          }
          return merged;
        }
      }
    } catch {
      // Ignore
    }
    return DEFAULT_MENU_ORDER;
  });

  const saveMenuOrder = (next: string[]) => {
    setMenuOrder(next);
    try {
      localStorage.setItem('moki_admin_menu_order', JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const moveMenuItem = (id: string, dir: -1 | 1) => {
    const idx = menuOrder.indexOf(id);
    if (idx < 0) return;
    const target = idx + dir;
    if (target < 0 || target >= menuOrder.length) return;
    const next = [...menuOrder];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    saveMenuOrder(next);
  };

  // Patch notes editor state
  const [patchNotesDraft, setPatchNotesDraft] = useState<
    { version: string; date: string; title?: string; items: string[] }[]
  >([]);
  const [savingPatchNotes, setSavingPatchNotes] = useState(false);
  const [patchNotesSavedMsg, setPatchNotesSavedMsg] = useState('');

  // Onboarding start screen arts state
  const [onboardingArts, setOnboardingArts] = useState<{ id: string; url: string; author: string }[]>([]);
  const [onboardingAuthor, setOnboardingAuthor] = useState('EvilTorn');
  const [uploadingOnboardingArt, setUploadingOnboardingArt] = useState(false);
  const [onboardingArtError, setOnboardingArtError] = useState('');
  const [previewOnboarding, setPreviewOnboarding] = useState(false);

  // Monobank fund progress state
  const [fundCurrent, setFundCurrent] = useState<number>(1500);
  const [fundGoal, setFundGoal] = useState<number>(7000);
  const [fundGoalText, setFundGoalText] = useState<string>('реклама та сервер Мокі');
  const [fundTiers, setFundTiers] = useState<{ amount: number; desc: string }[]>([
    { amount: 50, desc: 'бейджик "Меценат" + унікальний скін профілю (назавжди)' },
    { amount: 150, desc: 'всі попередні нагороди + Преміум-статус на 1 місяць (блог, посилання, челенджі)' },
    { amount: 500, desc: 'всі попередні нагороди + ротація твого арту на головній сторінці Мокі з підписом автора (посиланням на профіль/ТГК автора)' },
  ]);
  const [showFundDetails, setShowFundDetails] = useState(false);
  const [savingFund, setSavingFund] = useState(false);
  const [fundSavedMsg, setFundSavedMsg] = useState('');

  // Bot news broadcast state (owner-only)
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastBtnText, setBroadcastBtnText] = useState('');
  const [broadcastPreview, setBroadcastPreview] = useState<{
    recipients_count: number;
    blocked_count: number;
    bot_running: boolean;
  } | null>(null);
  const [broadcastConfirmOpen, setBroadcastConfirmOpen] = useState(false);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<{
    total: number;
    sent: number;
    blocked: number;
    failed: number;
    skipped: number;
    bot_running: boolean;
  } | null>(null);
  const [broadcastError, setBroadcastError] = useState('');

  const handleOpenBroadcastConfirm = async () => {
    if (!broadcastText.trim()) return;
    setBroadcastError('');
    setBroadcastResult(null);
    try {
      const prev = await api.getAdminBroadcastPreview();
      setBroadcastPreview(prev);
      setBroadcastConfirmOpen(true);
    } catch (e) {
      setBroadcastError(e instanceof Error ? e.message : 'Не вдалося перевірити отримувачів');
    }
  };

  const handleConfirmBroadcast = async () => {
    if (!broadcastText.trim() || sendingBroadcast) return;
    setSendingBroadcast(true);
    setBroadcastError('');
    try {
      const res = await api.sendAdminBroadcast(broadcastText.trim(), broadcastBtnText.trim() || undefined);
      setBroadcastResult(res);
      setBroadcastConfirmOpen(false);
      setBroadcastText('');
      setBroadcastBtnText('');
    } catch (e) {
      setBroadcastError(e instanceof Error ? e.message : 'Помилка розсилки');
    } finally {
      setSendingBroadcast(false);
    }
  };

  useEffect(() => {
    api
      .getFundProgress()
      .then((res) => {
        setFundCurrent(res.fund_current);
        setFundGoal(res.fund_goal);
        if (res.fund_goal_text) setFundGoalText(res.fund_goal_text);
        if (res.fund_tiers && res.fund_tiers.length > 0) setFundTiers(res.fund_tiers);
      })
      .catch(() => {});
  }, []);

  const handleSaveFund = async (nextCurrent = fundCurrent, nextGoal = fundGoal) => {
    setSavingFund(true);
    setFundSavedMsg('');
    try {
      const res = await api.updateAdminFundProgress({
        fund_current: nextCurrent,
        fund_goal: nextGoal,
        fund_goal_text: fundGoalText,
        fund_tiers: fundTiers,
      });
      setFundCurrent(res.fund_current);
      setFundGoal(res.fund_goal);
      if (res.fund_goal_text) setFundGoalText(res.fund_goal_text);
      if (res.fund_tiers && res.fund_tiers.length > 0) setFundTiers(res.fund_tiers);
      setFundSavedMsg('Збережено!');
      window.setTimeout(() => setFundSavedMsg(''), 2000);
    } catch {
      setFundSavedMsg('Помилка збереження');
    } finally {
      setSavingFund(false);
    }
  };

  const loadOnboardingArts = async () => {
    try {
      const res = await api.getOnboardingArts();
      setOnboardingArts(res.items || []);
    } catch {
      // Ignore
    }
  };

  const loadPatchNotes = async () => {
    setPatchNotesSavedMsg('');
    try {
      const res = await api.getPatchNotes();
      setPatchNotesDraft(res.notes && res.notes.length > 0 ? res.notes : PATCH_NOTES.map((p) => ({ ...p, items: [...p.items] })));
    } catch {
      setPatchNotesDraft(PATCH_NOTES.map((p) => ({ ...p, items: [...p.items] })));
    }
  };

  // Custom stickers & packs state
  const [stickerPacks, setStickerPacks] = useState<{ id: string; name: string }[]>([]);
  const [newPackName, setNewPackName] = useState('');
  const [selectedPackId, setSelectedPackId] = useState('moki_classic');
  const [customStickers, setCustomStickers] = useState<{ id: string; url: string; label: string; pack_id?: string }[]>([]);
  const [stickerLabel, setStickerLabel] = useState('');
  const [uploadingSticker, setUploadingSticker] = useState(false);

  const loadStickers = async () => {
    try {
      const res = await api.getCustomStickers();
      setStickerPacks(res.packs ?? []);
      setCustomStickers(res.stickers ?? []);
    } catch {
      // Ignore
    }
  };

  const handleToggleLinksBan = async (userId: number) => {
    try {
      const res = await api.toggleAdminLinksBan(userId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) => (u.id === userId ? { ...u, links_blocked: res.links_blocked } : u)),
            }
          : prev
      );
    } catch {
      // Ignore
    }
  };

  const handleSetUserPremium = async (userId: number, mode: '+7' | '+30' | 'forever' | 'revoke') => {
    try {
      const res = await api.setAdminUserPremium(userId, mode);
      setData((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) =>
                u.id === userId
                  ? {
                      ...u,
                      premium_until: res.premium_until,
                      is_verified: res.is_verified,
                      is_premium_active: res.is_premium_active,
                    }
                  : u
              ),
            }
          : prev
      );
    } catch {
      // Ignore
    }
  };

  const getPremiumBadge = (u: User): { label: string; cls: string } | null => {
    if (u.role === 'owner') return null;
    if (u.premium_until) {
      if (u.premium_until >= '2099-12-31') {
        return { label: '⭐ Преміум: Назавжди', cls: 'bg-sky-400/20 text-sky-300' };
      }
      const ts = Date.parse(u.premium_until.length === 10 ? `${u.premium_until}T23:59:59Z` : u.premium_until);
      const msLeft = Number.isFinite(ts) ? ts - Date.now() : -1;
      if (msLeft > 0) {
        const days = Math.max(1, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
        return { label: `⭐ Преміум: ${days} дн.`, cls: 'bg-emerald-400/20 text-emerald-300' };
      }
      return { label: 'Преміум: Закінчився', cls: 'bg-rose-400/20 text-rose-300' };
    }
    if (u.is_verified) {
      return { label: '⭐ Преміум: Назавжди', cls: 'bg-sky-400/20 text-sky-300' };
    }
    return null;
  };

  const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;

  const loadStorage = async () => {
    setLoadingStorage(true);
    try {
      const res = await api.getAdminStorage();
      setStorageStats(res.stats);
    } catch {
      // Ignore
    } finally {
      setLoadingStorage(false);
    }
  };

  const handleOptimizeStorage = async () => {
    if (optimizingStorage) return;
    setOptimizingStorage(true);
    setOptimizeResult('');
    try {
      const res = await api.optimizeAdminStorage();
      setStorageStats(res.stats);
      setOptimizeResult(
        `Готово! Звільнено ${formatMb(res.total_freed_bytes)} (видалено невикористаних: ${res.deleted_orphans}, стиснуто фото: ${res.compressed_images}).`
      );
    } catch (err) {
      setOptimizeResult(err instanceof Error ? err.message : 'Помилка оптимізації');
    } finally {
      setOptimizingStorage(false);
    }
  };

  // Users search & filters
  const [userSearch, setUserSearch] = useState('');
  const [userAppFilter, setUserAppFilter] = useState<'all' | 'with' | 'without' | 'banned'>('all');
  const [userAgeFilter, setUserAgeFilter] = useState<'all' | '18+' | 'under18' | 'none'>('all');
  const [userGenderFilter, setUserGenderFilter] = useState<'all' | 'female' | 'male' | 'nonbinary'>('all');

  const load = async () => {
    const [res, grRes] = await Promise.all([
      api.getAdminOverview(),
      api.adminGetGroupRequests().catch(() => ({ requests: [] as GroupChat[] })),
    ]);
    setData(res);
    setGroupRequests(grRes.requests);
    setRulesDraft(res.rules);
    setFaqDraft(res.faq ?? '');
    setPremodEnabled(res.premoderation);
  };

  const handleDecideGroupRequest = async (req: GroupChat, action: 'approve' | 'reject') => {
    if (decidingGroupId !== null) return;
    setDecidingGroupId(req.id);
    try {
      const nsfwVal = reqNsfwOverrides[req.id] ?? Boolean(req.is_nsfw);
      await api.adminDecideGroupRequest(req.id, action, nsfwVal);
      setGroupRequests((prev) => prev.filter((r) => r.id !== req.id));
    } finally {
      setDecidingGroupId(null);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleModerate = async (id: number, decision: 'approve' | 'reject') => {
    await api.moderateApp(id, decision);
    setPreviewApp(null);
    load();
  };

  const handleResolveReport = async (id: number, action: 'remove_app' | 'dismiss') => {
    await api.resolveReport(id, action);
    load();
  };

  const handleReportModStatus = async (id: number, status: 'new' | 'reviewed' | 'resolved') => {
    const res = await api.updateReportStatus(id, status);
    setData((prev) =>
      prev
        ? {
            ...prev,
            reports: prev.reports.map((r) =>
              r.id === id
                ? {
                    ...r,
                    status: status === 'resolved' ? 'resolved' : 'open',
                    mod_status: res.mod_status,
                    handled_by: res.handled_by,
                  }
                : r
            ),
          }
        : prev
    );
  };

  const handleFeedbackModStatus = async (id: number, status: 'new' | 'reviewed' | 'resolved') => {
    const res = await api.updateFeedbackStatus(id, status);
    setData((prev) =>
      prev
        ? {
            ...prev,
            feedback: (prev.feedback ?? []).map((f) =>
              f.id === id ? { ...f, is_read: true, mod_status: res.mod_status, handled_by: res.handled_by } : f
            ),
          }
        : prev
    );
  };

  const handleToggleBan = async (id: number) => {
    await api.toggleBanUser(id);
    load();
  };

  const handleToggleModerator = async (u: User) => {
    const nextRole = u.role === 'moderator' ? 'user' : 'moderator';
    await api.setUserRole(u.id, nextRole);
    load();
  };

  const handleOpenFeedbackSection = async () => {
    setSection('feedback');
    if (data?.feedback?.some((f) => !f.is_read)) {
      await api.markFeedbackRead();
      setData((prev) =>
        prev ? { ...prev, feedback: prev.feedback.map((f) => ({ ...f, is_read: true })) } : prev
      );
    }
  };

  const handleOpenUserProfile = async (userId: number) => {
    const res = await api.getUserProfile(userId);
    setPreviewApp(res.application);
  };

  const handleSaveSettings = async () => {
    await api.updateAdminSettings({ rules: rulesDraft, faq: faqDraft, premoderation: premodEnabled });
    setSection('menu');
    load();
  };

  return (
    <div className="absolute inset-0 z-50 bg-[#262034] text-[#FBF7F2] flex flex-col">
      {/* Dark Plum Admin Header */}
      <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between">
        <button
          onClick={() => (section === 'menu' ? onClose() : setSection('menu'))}
          className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2 font-extrabold text-base">
          <Shield className="w-5 h-5 text-[#D7BFE8]" />
          <span>Адмін-панель</span>
        </div>
        <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
          <Bell className="w-4 h-4 text-[#F3B76B]" />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {!data ? (
          <div className="text-center py-12 text-sm text-white/60">Завантаження...</div>
        ) : section === 'menu' ? (
          <>
            {/* User & Community Analytics Summary */}
            {data.analytics && (
              <div className="space-y-2 pb-1">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-2xl bg-[#342C47] p-3 border border-white/10">
                    <div className="text-xl font-extrabold text-[#FBF7F2]">{data.analytics.total_users}</div>
                    <div className="text-[11px] text-white/65">Усього користувачів</div>
                    <div className="text-[10px] text-[#D7BFE8] mt-1">
                      З анкетами: {data.analytics.users_with_apps} · Без: {data.analytics.users_without_apps}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#342C47] p-3 border border-white/10">
                    <div className="text-xl font-extrabold text-[#F3B76B]">{data.analytics.active_apps}</div>
                    <div className="text-[11px] text-white/65">Активних заявок</div>
                    <div className="text-[10px] text-emerald-300 mt-1">
                      Метчів: {data.analytics.total_matches} · Повідомлень: {data.analytics.total_messages}
                    </div>
                  </div>
                </div>
                <div className="rounded-2xl bg-[#342C47] px-3 py-2.5 border border-white/10 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-white/75">
                      💬 Живі діалоги (6+ пов.):{' '}
                      <strong className="text-emerald-300">{data.analytics.two_way_chats ?? 0}</strong>
                    </span>
                    <span className="text-[#F3B76B] font-bold">
                      🔥 15+ пов.: {data.analytics.long_chats ?? 0}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-white/60">
                    <span>Чатів із повідомленнями: {data.analytics.active_chats ?? 0}</span>
                    <span className="text-[#D7BFE8] font-bold">
                      ✈️ Дали TG: {data.analytics.tg_shared_chats ?? 0}
                    </span>
                  </div>
                </div>

                {/* Live Community Poll Summary (shown on menu ONLY when there is an active poll) */}
                {(() => {
                  const activePoll = data.polls?.find((p) => p.is_active);
                  if (!activePoll) return null;
                  return (
                    <div className="rounded-2xl bg-[#342C47] p-3 border border-white/10 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-[#D7BFE8]">📊 Активне опитування</span>
                        <button
                          onClick={async () => {
                            await api.toggleAdminPoll(activePoll.id);
                            load();
                          }}
                          className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 cursor-pointer"
                        >
                          Активне (закрити)
                        </button>
                      </div>
                      <div className="text-xs font-bold text-white/90 leading-snug">{activePoll.question}</div>
                      <div className="space-y-1.5">
                        {activePoll.options.map((opt, idx) => {
                          const cnt = activePoll.counts[idx] ?? 0;
                          const total = activePoll.total_votes;
                          const pct = total > 0 ? Math.round((cnt / total) * 100) : 0;
                          return (
                            <div key={idx} className="space-y-0.5">
                              <div className="flex justify-between text-[10px] text-white/80">
                                <span>{opt}</span>
                                <span className="font-extrabold">
                                  {cnt} ({pct}%)
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                                <div className="h-full bg-[#8B6FC9] rounded-full" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="text-[10px] text-white/50">Усього голосів: {activePoll.total_votes}</div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Monobank Fund Progress Control */}
            <div className="rounded-2xl bg-[#342C47] border border-white/10 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-extrabold text-sm text-[#FBF7F2]">Збір Monobank</div>
                <div className="text-[11px] font-extrabold text-[#F3B76B]">
                  {fundCurrent.toLocaleString('uk-UA')} / {fundGoal.toLocaleString('uk-UA')} грн
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] font-bold text-white/60">Зібрано (грн)</span>
                  <input
                    type="number"
                    min={0}
                    value={fundCurrent}
                    onChange={(e) => setFundCurrent(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#262034] border border-white/15 text-xs font-bold text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] font-bold text-white/60">Ціль (грн)</span>
                  <input
                    type="number"
                    min={1}
                    value={fundGoal}
                    onChange={(e) => setFundGoal(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#262034] border border-white/15 text-xs font-bold text-white"
                  />
                </label>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {fundTiers.map((tier, idx) => (
                  <button
                    key={`${tier.amount}-${idx}`}
                    type="button"
                    disabled={savingFund}
                    onClick={() => {
                      const next = fundCurrent + tier.amount;
                      setFundCurrent(next);
                      handleSaveFund(next, fundGoal);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#6C53A8]/35 hover:bg-[#6C53A8]/55 border border-[#D7BFE8]/25 text-[#FBF7F2] font-extrabold text-[11px] cursor-pointer disabled:opacity-50"
                  >
                    +{tier.amount}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowFundDetails((v) => !v)}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white/80 font-bold text-[11px] cursor-pointer"
                >
                  {showFundDetails ? 'Сховати опис' : 'Ціль і позиції'}
                </button>
                <button
                  type="button"
                  disabled={savingFund}
                  onClick={() => handleSaveFund()}
                  className="ml-auto px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-[11px] cursor-pointer disabled:opacity-50"
                >
                  {savingFund ? '...' : 'Зберегти'}
                </button>
              </div>
              {showFundDetails && (
                <div className="pt-2 border-t border-white/10 space-y-2.5">
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold text-white/60">Текст цілі збору</span>
                    <input
                      type="text"
                      value={fundGoalText}
                      onChange={(e) => setFundGoalText(e.target.value)}
                      placeholder="реклама та сервер Мокі"
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[#262034] border border-white/15 text-xs text-white"
                    />
                  </label>
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold text-white/60">Позиції підтримки (ціна та опис)</div>
                    {fundTiers.map((tier, idx) => (
                      <div key={idx} className="flex gap-1.5 items-start">
                        <input
                          type="number"
                          min={1}
                          value={tier.amount}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setFundTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, amount: val } : t)));
                          }}
                          className="w-18 shrink-0 px-2 py-1.5 rounded-xl bg-[#262034] border border-white/15 text-xs font-bold text-[#F3B76B]"
                        />
                        <textarea
                          rows={2}
                          value={tier.desc}
                          onChange={(e) => {
                            const val = e.target.value;
                            setFundTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, desc: val } : t)));
                          }}
                          className="flex-1 px-2.5 py-1.5 rounded-xl bg-[#262034] border border-white/15 text-[11px] text-white resize-none"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {fundSavedMsg && (
                <div className="text-[11px] font-bold text-emerald-300">{fundSavedMsg}</div>
              )}
            </div>

            {/* Bot Broadcast Form (Owner only) */}
            {currentUser.role === 'owner' && (
              <div className="rounded-2xl bg-[#342C47] border border-white/10 p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-extrabold text-sm text-[#FBF7F2]">📢 Розсилка в бот</div>
                  <span className="text-[10px] font-bold text-white/55">notify_news = 1</span>
                </div>
                <textarea
                  rows={3}
                  value={broadcastText}
                  onChange={(e) => {
                    setBroadcastText(e.target.value);
                    setBroadcastConfirmOpen(false);
                  }}
                  placeholder="Текст новини або оновлення (підтримує <b>жирний</b>, <i>курсив</i>)..."
                  className="w-full px-3 py-2 rounded-xl bg-[#262034] border border-white/15 text-xs text-white placeholder:text-white/40 resize-none"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={broadcastBtnText}
                    onChange={(e) => setBroadcastBtnText(e.target.value)}
                    placeholder="Текст кнопки (за замовч. ✨ Відкрити MOKI)"
                    className="flex-1 px-3 py-2 rounded-xl bg-[#262034] border border-white/15 text-[11px] text-white placeholder:text-white/40"
                  />
                  <button
                    type="button"
                    disabled={!broadcastText.trim() || sendingBroadcast}
                    onClick={handleOpenBroadcastConfirm}
                    className="px-3.5 py-2 rounded-xl bg-[#6C53A8] hover:bg-[#7A5EB8] text-white font-extrabold text-[11px] cursor-pointer disabled:opacity-45 shrink-0"
                  >
                    Надіслати
                  </button>
                </div>

                {broadcastConfirmOpen && broadcastPreview && (
                  <div className="rounded-xl bg-[#262034] border border-amber-400/35 p-2.5 space-y-2">
                    <div className="text-[11px] font-bold text-[#FBF7F2]">
                      Надіслати повідомлення <span className="text-[#F3B76B]">{broadcastPreview.recipients_count}</span> користувачам?
                      {broadcastPreview.blocked_count > 0 && (
                        <span className="text-white/55"> (заблокували бота: {broadcastPreview.blocked_count})</span>
                      )}
                    </div>
                    {!broadcastPreview.bot_running && (
                      <div className="text-[10px] font-bold text-amber-300">
                        Увага: локально бот вимкнений (BOT_TOKEN порожній), повідомлення будуть пропущені.
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={sendingBroadcast}
                        onClick={() => setBroadcastConfirmOpen(false)}
                        className="flex-1 py-1.5 rounded-lg bg-white/10 text-white/80 font-bold text-[11px] cursor-pointer"
                      >
                        Скасувати
                      </button>
                      <button
                        type="button"
                        disabled={sendingBroadcast}
                        onClick={handleConfirmBroadcast}
                        className="flex-1 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        {sendingBroadcast ? 'Надсилання...' : 'Підтвердити'}
                      </button>
                    </div>
                  </div>
                )}

                {broadcastError && (
                  <div className="text-[11px] font-bold text-rose-300">{broadcastError}</div>
                )}

                {broadcastResult && (
                  <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-3 py-2 text-[11px] font-bold text-emerald-200">
                    Підсумок: надіслано {broadcastResult.sent} / {broadcastResult.total} · помилок: {broadcastResult.failed} · заблоковано: {broadcastResult.blocked}
                    {broadcastResult.skipped > 0 ? ` · пропущено (бот офлайн): ${broadcastResult.skipped}` : ''}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between px-1 pt-1">
              <span className="text-[11px] font-bold text-white/55">Розділи адмінки</span>
              <button
                type="button"
                onClick={() => setReorderMode((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
                  reorderMode ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/10 text-white/75 hover:bg-white/15'
                }`}
              >
                {reorderMode ? '✓ Готово' : '↕️ Порядок плашок'}
              </button>
            </div>

            {(() => {
              const menuDefs: Record<
                string,
                { icon: React.ReactNode; label: string; badge?: number; hidden?: boolean; onClick: () => void }
              > = {
                stats: {
                  icon: <BarChart3 className="w-5 h-5 text-emerald-300" />,
                  label: 'Повна статистика',
                  onClick: () => setSection('stats'),
                },
                polls: {
                  icon: <BarChart3 className="w-5 h-5 text-[#D7BFE8]" />,
                  label: `Опитування спільноти (${data.polls?.length ?? 0})`,
                  badge: data.polls?.filter((p) => p.is_active).length ?? 0,
                  onClick: () => setSection('polls'),
                },
                chat_audit: {
                  icon: <MessageCircle className="w-5 h-5 text-[#F3B76B]" />,
                  label: 'Аудит чатів (тільки Власник)',
                  hidden: currentUser.role !== 'owner',
                  onClick: async () => {
                    setSection('chat_audit');
                    setLoadingAudit(true);
                    try {
                      const res = await api.getAdminChatAudit();
                      setAuditChats(res.chats);
                    } catch {
                      // Ignore
                    } finally {
                      setLoadingAudit(false);
                    }
                  },
                },
                premod: {
                  icon: <ClipboardCheck className="w-5 h-5 text-[#D7BFE8]" />,
                  label: 'Премодерація анкет',
                  badge: data.pending_applications.length,
                  onClick: () => setSection('premod'),
                },
                group_requests: {
                  icon: <Users className="w-5 h-5 text-[#9EE7B8]" />,
                  label: 'Запити на групові чати',
                  badge: groupRequests.length,
                  onClick: () => setSection('group_requests'),
                },
                reports: {
                  icon: <AlertTriangle className="w-5 h-5 text-[#E47982]" />,
                  label: 'Скарги',
                  badge: data.reports.filter((r) => r.status === 'open').length,
                  onClick: () => setSection('reports'),
                },
                feedback: {
                  icon: <MessageSquareHeart className="w-5 h-5 text-[#FF859D]" />,
                  label: "Зворотній зв'язок",
                  badge: data.feedback?.filter((f) => !f.is_read).length ?? 0,
                  onClick: handleOpenFeedbackSection,
                },
                users: {
                  icon: <Users className="w-5 h-5 text-[#D7BFE8]" />,
                  label: `Користувачі (${data.users.length})`,
                  onClick: () => setSection('users'),
                },
                logs: {
                  icon: <FileText className="w-5 h-5 text-[#D7BFE8]" />,
                  label: 'Логи модерації',
                  onClick: () => setSection('logs'),
                },
                rules: {
                  icon: <Settings className="w-5 h-5 text-[#D7BFE8]" />,
                  label: 'Налаштування правил',
                  onClick: () => setSection('rules'),
                },
                patch_notes: {
                  icon: <Sparkles className="w-5 h-5 text-[#D7BFE8]" />,
                  label: 'Патчноути (опис версій)',
                  onClick: () => {
                    setSection('patch_notes');
                    loadPatchNotes();
                  },
                },
                stickers: {
                  icon: <Smile className="w-5 h-5 text-[#F3B76B]" />,
                  label: 'Пул стікерів MOKI',
                  onClick: () => {
                    setSection('stickers');
                    loadStickers();
                  },
                },
                onboarding_art: {
                  icon: <ImageIcon className="w-5 h-5 text-[#E47982]" />,
                  label: 'Арт стартового екрана',
                  onClick: () => {
                    setSection('onboarding_art');
                    loadOnboardingArts();
                  },
                },
                storage: {
                  icon: <HardDrive className="w-5 h-5 text-[#F3B76B]" />,
                  label: 'Сховище та оптимізація',
                  onClick: () => {
                    setSection('storage');
                    setOptimizeResult('');
                    loadStorage();
                  },
                },
              };

              return menuOrder.map((id) => {
                const item = menuDefs[id];
                if (!item || item.hidden) return null;
                if (!reorderMode) {
                  return (
                    <AdminMenuButton
                      key={id}
                      icon={item.icon}
                      label={item.label}
                      badge={item.badge}
                      onClick={item.onClick}
                    />
                  );
                }
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={() => setDragMenuId(id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (!dragMenuId || dragMenuId === id) return;
                      const from = menuOrder.indexOf(dragMenuId);
                      const to = menuOrder.indexOf(id);
                      if (from < 0 || to < 0) return;
                      const next = [...menuOrder];
                      const [moved] = next.splice(from, 1);
                      next.splice(to, 0, moved);
                      saveMenuOrder(next);
                      setDragMenuId(null);
                    }}
                    className="w-full px-3 py-3 rounded-2xl bg-[#342C47] border border-dashed border-white/25 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <GripVertical className="w-4 h-4 text-white/45 shrink-0 cursor-grab" />
                      {item.icon}
                      <span className="font-bold text-sm truncate">{item.label}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveMenuItem(id, -1)}
                        className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveMenuItem(id, 1)}
                        className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              });
            })()}
          </>
        ) : section === 'patch_notes' ? (
          <div className="space-y-3">
            <div className="sticky top-0 z-20 bg-[#262034] py-2 -mx-1 px-1 border-b border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-sm font-extrabold">✨ Редактор патчноутів</div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPatchNotesDraft(PATCH_NOTES.map((p) => ({ ...p, items: [...p.items] })));
                      setPatchNotesSavedMsg('Підтягнуто актуальні версії з релізу. Натисни "Зберегти".');
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white/85 text-[11px] font-bold cursor-pointer"
                  >
                    ↻ З релізу
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPatchNotesDraft((prev) => [
                        { version: 'v0.7.1', date: 'Сьогодні', title: 'Нове оновлення', items: [''] },
                        ...prev,
                      ])
                    }
                    className="px-2.5 py-1.5 rounded-xl bg-[#6C53A8] text-white text-[11px] font-extrabold cursor-pointer"
                  >
                    + Версія
                  </button>
                </div>
              </div>
              <button
                type="button"
                disabled={savingPatchNotes}
                onClick={async () => {
                  setSavingPatchNotes(true);
                  setPatchNotesSavedMsg('');
                  try {
                    const res = await api.saveAdminPatchNotes(patchNotesDraft);
                    setPatchNotesDraft(res.notes);
                    setPatchNotesSavedMsg('Збережено! Користувачі вже бачать оновлений патчноут.');
                  } catch (err) {
                    setPatchNotesSavedMsg(err instanceof Error ? err.message : 'Помилка збереження');
                  } finally {
                    setSavingPatchNotes(false);
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-extrabold text-xs cursor-pointer"
              >
                {savingPatchNotes ? 'Збереження...' : '💾 Зберегти патчноути'}
              </button>
              {patchNotesSavedMsg && (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 p-2 text-[11px] font-bold text-emerald-200">
                  {patchNotesSavedMsg}
                </div>
              )}
            </div>
            {patchNotesDraft.map((patch, idx) => (
              <div key={idx} className="rounded-2xl bg-[#342C47] p-3.5 border border-white/10 space-y-2 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={patch.version}
                    onChange={(e) =>
                      setPatchNotesDraft((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, version: e.target.value } : p))
                      )
                    }
                    placeholder="Версія (напр. v0.6.1)"
                    className="px-2.5 py-1.5 rounded-xl bg-[#262034] border border-white/15 font-bold"
                  />
                  <input
                    value={patch.date}
                    onChange={(e) =>
                      setPatchNotesDraft((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, date: e.target.value } : p))
                      )
                    }
                    placeholder="Дата"
                    className="px-2.5 py-1.5 rounded-xl bg-[#262034] border border-white/15"
                  />
                </div>
                <input
                  value={patch.title ?? ''}
                  onChange={(e) =>
                    setPatchNotesDraft((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, title: e.target.value } : p))
                    )
                  }
                  placeholder="Заголовок версії"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-[#262034] border border-white/15 font-extrabold"
                />
                <textarea
                  rows={4}
                  value={patch.items.join('\n')}
                  onChange={(e) =>
                    setPatchNotesDraft((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, items: e.target.value.split('\n') } : p))
                    )
                  }
                  placeholder="Кожен пункт з нового рядка"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-[#262034] border border-white/15 leading-relaxed"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setPatchNotesDraft((prev) => prev.filter((_, i) => i !== idx))}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 text-[11px] font-bold cursor-pointer"
                  >
                    Видалити версію
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              disabled={savingPatchNotes}
              onClick={async () => {
                setSavingPatchNotes(true);
                setPatchNotesSavedMsg('');
                try {
                  const res = await api.saveAdminPatchNotes(patchNotesDraft);
                  setPatchNotesDraft(res.notes);
                  setPatchNotesSavedMsg('Збережено! Користувачі вже бачать оновлений патчноут.');
                } catch (err) {
                  setPatchNotesSavedMsg(err instanceof Error ? err.message : 'Помилка збереження');
                } finally {
                  setSavingPatchNotes(false);
                }
              }}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-extrabold text-xs cursor-pointer"
            >
              {savingPatchNotes ? 'Збереження...' : '💾 Зберегти патчноути'}
            </button>
            {patchNotesSavedMsg && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 p-2.5 text-xs font-bold text-emerald-200">
                {patchNotesSavedMsg}
              </div>
            )}
          </div>
        ) : section === 'onboarding_art' ? (
          <div className="space-y-3">
            {/* Live current welcome screen preview */}
            <div className="rounded-2xl bg-[#221B31] p-4 border border-white/15 space-y-2.5 text-center">
              <div className="flex items-center justify-between text-xs">
                <span className="font-extrabold text-white/80">Зараз на вітальному екрані</span>
                <button
                  type="button"
                  onClick={() => setPreviewOnboarding(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Повний екран
                </button>
              </div>
              {onboardingArts.length > 0 ? (
                <div className="py-2 flex flex-col items-center">
                  <img
                    src={onboardingArts[0].url}
                    alt={onboardingArts[0].author}
                    className="max-h-36 w-auto object-contain drop-shadow-[0_10px_22px_rgba(0,0,0,0.45)]"
                    loading="lazy" decoding="async"
                  />
                  <span className="mt-1 text-[11px] font-semibold text-white/55">
                    автор арту {onboardingArts[0].author}
                  </span>
                  {onboardingArts.length > 1 && (
                    <span className="mt-1 text-[10px] text-[#F3B76B] font-bold">
                      У пулі {onboardingArts.length} робіт (при вході показується випадкова)
                    </span>
                  )}
                </div>
              ) : (
                <div className="py-4 text-xs text-white/55">
                  Зараз арт не встановлено (показується лише логотип і текст).
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-3 text-xs">
              <div className="text-sm font-extrabold">🖼️ Арт на стартовому екрані</div>
              <p className="text-white/70">
                Додай прозорий PNG/WebP або інше зображення для стартового екрана. Якщо робіт декілька, при відкритті показується випадкова.
              </p>
              <div>
                <label className="text-[11px] font-bold text-white/70 block mb-1">Автор арту</label>
                <input
                  value={onboardingAuthor}
                  onChange={(e) => setOnboardingAuthor(e.target.value)}
                  placeholder="EvilTorn"
                  maxLength={60}
                  className="w-full px-3 py-2 rounded-xl bg-[#262034] border border-white/15 text-xs"
                />
              </div>
              <label className="block w-full py-2.5 px-3 rounded-xl bg-[#6C53A8] hover:bg-[#5B4196] text-white font-extrabold text-center cursor-pointer">
                {uploadingOnboardingArt ? 'Завантаження...' : '+ Завантажити арт'}
                <input
                  type="file"
                  accept="image/png,image/webp,image/jpeg,image/gif,image/svg+xml"
                  className="hidden"
                  disabled={uploadingOnboardingArt}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setOnboardingArtError('');
                    setUploadingOnboardingArt(true);
                    try {
                      const res = await api.uploadAdminOnboardingArt(file, onboardingAuthor.trim() || 'EvilTorn');
                      setOnboardingArts(res.items);
                    } catch (err) {
                      setOnboardingArtError(err instanceof Error ? err.message : 'Помилка завантаження');
                    } finally {
                      setUploadingOnboardingArt(false);
                    }
                  }}
                />
              </label>
              {onboardingArtError && (
                <div className="text-rose-300 font-bold">{onboardingArtError}</div>
              )}
            </div>

            {onboardingArts.length === 0 ? (
              <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 text-xs text-white/60 text-center">
                Ще немає завантажених артів для стартового екрана.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {onboardingArts.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-[#342C47] p-2.5 border border-white/10 flex flex-col items-center gap-2"
                  >
                    <img
                      src={item.url}
                      alt={item.author}
                      className="h-28 w-full object-contain rounded-xl bg-[#221B31] p-1"
                      loading="lazy" decoding="async"
                    />
                    <div className="w-full flex items-center justify-between gap-1 text-[11px]">
                      <span className="truncate font-bold text-white/80">{item.author}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.deleteAdminOnboardingArt(item.id);
                          setOnboardingArts(res.items);
                        }}
                        className="p-1 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-500/35 cursor-pointer shrink-0"
                        title="Видалити"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : section === 'stickers' ? (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-2.5 text-xs">
              <div className="text-sm font-extrabold">📦 Колекції стікерпаків</div>
              <div className="flex gap-2">
                <input
                  value={newPackName}
                  onChange={(e) => setNewPackName(e.target.value)}
                  placeholder="Назва нового паку (напр. Котики)"
                  className="flex-1 px-3 py-2 rounded-xl bg-[#262034] border border-white/15"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const clean = newPackName.trim();
                    if (!clean) return;
                    const res = await api.createAdminStickerPack(clean);
                    setStickerPacks(res.packs);
                    setSelectedPackId(res.pack.id);
                    setNewPackName('');
                  }}
                  className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold cursor-pointer shrink-0"
                >
                  + Пак
                </button>
              </div>
              {stickerPacks.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {stickerPacks.map((p) => (
                    <span
                      key={p.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#262034] border border-white/10 text-[11px] font-bold"
                    >
                      <span>{p.name}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.deleteAdminStickerPack(p.id);
                          setStickerPacks(res.packs);
                          if (selectedPackId === p.id) setSelectedPackId('moki_classic');
                        }}
                        className="text-rose-300 hover:text-rose-200 cursor-pointer"
                        title="Видалити пак"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-2.5 text-xs">
              <div className="text-sm font-extrabold">🎨 Завантажити новий стікер</div>
              <select
                value={selectedPackId}
                onChange={(e) => setSelectedPackId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#262034] border border-white/15 font-bold"
              >
                <option value="moki_classic">Пак: MOKI Класика</option>
                {stickerPacks.map((p) => (
                  <option key={p.id} value={p.id}>
                    Пак: {p.name}
                  </option>
                ))}
              </select>
              <input
                value={stickerLabel}
                onChange={(e) => setStickerLabel(e.target.value)}
                placeholder="Назва стікера (напр. Лапка MOKI)"
                className="w-full px-3 py-2 rounded-xl bg-[#262034] border border-white/15"
              />
              <label className="relative overflow-hidden w-full py-2.5 rounded-xl bg-[#6C53A8] hover:bg-[#5D4696] text-white font-extrabold text-xs flex items-center justify-center cursor-pointer">
                <span>{uploadingSticker ? 'Завантаження...' : 'Обрати файл (SVG, PNG, WebP, GIF)'}</span>
                <input
                  type="file"
                  accept="image/*,.svg"
                  disabled={uploadingSticker}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setUploadingSticker(true);
                    try {
                      const res = await api.uploadAdminSticker(
                        file,
                        stickerLabel.trim() || file.name.replace(/\.[^.]+$/, ''),
                        selectedPackId
                      );
                      setCustomStickers(res.stickers);
                      setStickerLabel('');
                    } finally {
                      setUploadingSticker(false);
                      e.target.value = '';
                    }
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </label>
            </div>

            <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-2 text-xs">
              <div className="text-sm font-extrabold">Додані стікери ({customStickers.length})</div>
              {customStickers.length === 0 ? (
                <div className="text-white/55">Поки що кастомних стікерів немає (працюють стандартні 4).</div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {customStickers.map((st) => (
                    <div key={st.id} className="rounded-xl bg-[#262034] p-2 flex flex-col items-center gap-1.5 border border-white/10">
                      <img src={st.url} alt={st.label} className="w-14 h-14 object-contain" loading="lazy" decoding="async" />
                      <div className="text-[10px] font-bold truncate w-full text-center">{st.label}</div>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.deleteAdminSticker(st.id);
                          setCustomStickers(res.stickers);
                        }}
                        className="w-full py-1 rounded-lg bg-rose-500/20 text-rose-300 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Видалити
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : section === 'storage' ? (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <div className="text-sm font-extrabold text-[#FBF7F2]">💾 Сховище сервера (/data)</div>
                <button
                  type="button"
                  onClick={loadStorage}
                  disabled={loadingStorage}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  {loadingStorage ? '...' : 'Оновити'}
                </button>
              </div>
              {loadingStorage && !storageStats ? (
                <div className="py-6 text-center text-white/60">Сканування сховища...</div>
              ) : storageStats ? (
                <div className="space-y-2">
                  <div className="text-lg font-extrabold text-[#F3B76B]">
                    Усього зайнято: {formatMb(storageStats.total_bytes)}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-white/5 p-2.5">
                      <div className="text-white/60 text-[10px]">Картинки ({storageStats.images_count})</div>
                      <div className="font-extrabold text-sm">{formatMb(storageStats.images_bytes)}</div>
                    </div>
                    <div className="rounded-xl bg-white/5 p-2.5">
                      <div className="text-white/60 text-[10px]">База + WAL</div>
                      <div className="font-extrabold text-sm">
                        {formatMb(storageStats.db_bytes + storageStats.wal_bytes)}
                      </div>
                      <div className="text-[10px] text-white/50">WAL: {formatMb(storageStats.wal_bytes)}</div>
                    </div>
                    <div className="rounded-xl bg-white/5 p-2.5">
                      <div className="text-white/60 text-[10px]">Голосові ({storageStats.voices_count})</div>
                      <div className="font-extrabold text-sm">{formatMb(storageStats.voices_bytes)}</div>
                    </div>
                    <div className="rounded-xl bg-white/5 p-2.5">
                      <div className="text-white/60 text-[10px]">Невикористані ({storageStats.orphan_count})</div>
                      <div className="font-extrabold text-sm text-rose-300">{formatMb(storageStats.orphan_bytes)}</div>
                    </div>
                  </div>
                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-2.5 text-[11px] text-amber-200">
                    Важких фото (&gt;350 КБ): <strong>{storageStats.heavy_images_count}</strong> ({formatMb(storageStats.heavy_images_bytes)})
                  </div>
                  <button
                    type="button"
                    onClick={handleOptimizeStorage}
                    disabled={optimizingStorage}
                    className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-extrabold text-xs cursor-pointer transition"
                  >
                    {optimizingStorage ? 'Оптимізація... (може тривати 10-30 сек)' : '⚡ Оптимізувати сховище зараз'}
                  </button>
                  <div className="text-[10px] text-white/55 leading-relaxed">
                    Видалить невикористані файли, стисне важкі старі зображення у WebP (усі старі посилання збережуться) та очистить WAL бази. Усі нові фото вже стискаються автоматично.
                  </div>
                  {optimizeResult && (
                    <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 p-2.5 text-[11px] font-bold text-emerald-200">
                      {optimizeResult}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-white/60">Не вдалося отримати статистику</div>
              )}
            </div>
          </div>
        ) : section === 'stats' && data.analytics ? (
          (() => {
            const a = data.analytics;
            const pct = (val: number, total: number) => (total > 0 ? Math.round((val / total) * 100) : 0);
            const ageTotal = (a.age_under_18 ?? 0) + (a.age_18_plus ?? 0);
            return (
              <div className="space-y-3">
                <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-2 text-xs leading-relaxed">
                  <div className="text-sm font-extrabold text-[#FBF7F2] mb-1">👥 Люди та активність</div>
                  <div>
                    Запустили бот: <strong>{a.total_users}</strong> · за добу{' '}
                    <span className="text-emerald-300 font-bold">+{a.new_24h ?? 0}</span> · за тиждень{' '}
                    <span className="text-emerald-300 font-bold">+{a.new_7d ?? 0}</span>
                  </div>
                  <div>
                    Заповнили профіль: <strong>{a.filled_profiles ?? 0}</strong> -{' '}
                    <span className="text-[#D7BFE8] font-bold">{pct(a.filled_profiles ?? 0, a.total_users)}%</span>
                  </div>
                  <div>
                    Створили заявку: <strong>{a.users_with_apps}</strong> ({pct(a.users_with_apps, a.total_users)}%) ·
                    Відгукнулися: <strong>{a.users_who_responded ?? 0}</strong>
                  </div>
                  <div>
                    Заходили за добу (DAU): <strong className="text-[#F3B76B]">{a.active_24h ?? 0}</strong> · за тиждень
                    (WAU): <strong className="text-[#F3B76B]">{a.active_7d ?? 0}</strong>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-2 text-xs leading-relaxed">
                  <div className="text-sm font-extrabold text-[#FBF7F2] mb-1">🎂 Вік та стать</div>
                  <div>
                    Вік 12-17:{' '}
                    <strong className="text-[#FF859D]">
                      {a.age_under_18 ?? 0} ({pct(a.age_under_18 ?? 0, ageTotal)}%)
                    </strong>{' '}
                    · 18+:{' '}
                    <strong className="text-emerald-300">
                      {a.age_18_plus ?? 0} ({pct(a.age_18_plus ?? 0, ageTotal)}%)
                    </strong>
                  </div>
                  <div className="text-white/60">Не вказали вік: {a.age_unknown ?? 0}</div>
                  <div>
                    Жінки: <strong>{a.gender_female ?? 0}</strong> · Чоловіки: <strong>{a.gender_male ?? 0}</strong> ·
                    Інше/не вказано:{' '}
                    <strong>{Math.max(0, a.total_users - (a.gender_female ?? 0) - (a.gender_male ?? 0))}</strong>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-2 text-xs leading-relaxed">
                  <div className="text-sm font-extrabold text-[#FBF7F2] mb-1">💬 Взаємодії та чати</div>
                  <div>
                    Активних анкет: <strong>{a.active_apps}</strong> · Усього відгуків/лайків:{' '}
                    <strong>{a.total_responses}</strong> (з них тихих лайків: {a.total_likes})
                  </div>
                  <div>
                    Взаємних метчів: <strong className="text-emerald-300">{a.total_matches}</strong> · Усього
                    повідомлень: <strong>{a.total_messages}</strong>
                  </div>
                  <div>
                    Чатів з 1+ пов.: <strong>{a.active_chats ?? 0}</strong> · Живі діалоги (6+):{' '}
                    <strong className="text-emerald-300">{a.two_way_chats ?? 0}</strong> · Довгі (15+):{' '}
                    <strong className="text-[#F3B76B]">{a.long_chats ?? 0}</strong>
                  </div>
                  <div>
                    Поділилися Telegram: <strong className="text-[#D7BFE8]">{a.tg_shared_chats ?? 0}</strong>
                  </div>
                </div>
              </div>
            );
          })()
        ) : section === 'polls' ? (
          <div className="space-y-3">
            {/* Create new poll form */}
            <div className="rounded-2xl bg-[#342C47] p-3.5 border border-white/10 space-y-2.5">
              <div className="text-xs font-extrabold text-[#D7BFE8]">➕ Створити нове опитування</div>
              <input
                value={newPollQuestion}
                onChange={(e) => setNewPollQuestion(e.target.value)}
                placeholder="Питання для спільноти..."
                maxLength={200}
                className="w-full px-3 py-2 rounded-xl bg-[#2B243A] border border-white/15 text-xs text-white placeholder-white/40 focus:outline-none focus:border-[#8B6FC9]"
              />
              <div className="space-y-1.5">
                {newPollOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      value={opt}
                      onChange={(e) =>
                        setNewPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                      }
                      placeholder={`Варіант ${idx + 1}`}
                      maxLength={80}
                      className="flex-1 px-3 py-1.5 rounded-xl bg-[#2B243A] border border-white/15 text-xs text-white placeholder-white/40 focus:outline-none focus:border-[#8B6FC9]"
                    />
                    {newPollOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setNewPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg bg-white/10 text-rose-300 cursor-pointer"
                        title="Прибрати варіант"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                {newPollOptions.length < 5 ? (
                  <button
                    type="button"
                    onClick={() => setNewPollOptions((prev) => [...prev, ''])}
                    className="text-[11px] font-extrabold text-[#D7BFE8] hover:underline cursor-pointer"
                  >
                    + Додати варіант ({newPollOptions.length}/5)
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  disabled={
                    creatingPoll ||
                    newPollQuestion.trim().length < 3 ||
                    newPollOptions.filter((o) => o.trim()).length < 2
                  }
                  onClick={async () => {
                    setCreatingPoll(true);
                    try {
                      await api.createAdminPoll(
                        newPollQuestion.trim(),
                        newPollOptions.map((o) => o.trim()).filter(Boolean)
                      );
                      setNewPollQuestion('');
                      setNewPollOptions(['', '']);
                      load();
                    } finally {
                      setCreatingPoll(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#8B6FC9] hover:bg-[#7A5EB8] disabled:opacity-45 text-white text-xs font-extrabold cursor-pointer"
                >
                  {creatingPoll ? 'Публікуємо...' : 'Опублікувати'}
                </button>
              </div>
            </div>

            {/* Existing polls list */}
            {!data.polls || data.polls.length === 0 ? (
              <div className="text-center py-8 text-xs text-white/60">Опитувань поки немає</div>
            ) : (
              data.polls.map((poll) => (
                <div key={poll.id} className="rounded-2xl bg-[#342C47] p-3.5 border border-white/10 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-extrabold text-white leading-snug">{poll.question}</div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold shrink-0 ${
                        poll.is_active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white/55'
                      }`}
                    >
                      {poll.is_active ? 'Активне' : 'Закрите'}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {poll.options.map((opt, idx) => {
                      const cnt = poll.counts[idx] ?? 0;
                      const pct = poll.total_votes > 0 ? Math.round((cnt / poll.total_votes) * 100) : 0;
                      return (
                        <div key={idx} className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-white/80">
                            <span>{opt}</span>
                            <span className="font-extrabold">
                              {cnt} ({pct}%)
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div className="h-full bg-[#8B6FC9] rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[10px] text-white/50">Голосів: {poll.total_votes}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.toggleAdminPoll(poll.id);
                          load();
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer ${
                          poll.is_active
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {poll.is_active ? 'Закрити' : 'Активувати'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm('Видалити це опитування назавжди?')) return;
                          await api.deleteAdminPoll(poll.id);
                          load();
                        }}
                        className="px-2.5 py-1 rounded-lg text-[10px] font-extrabold bg-rose-500/20 text-rose-300 hover:bg-rose-500/35 cursor-pointer"
                      >
                        Видалити
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : section === 'chat_audit' && currentUser.role === 'owner' ? (
          loadingAudit ? (
            <div className="text-center py-10 text-xs text-white/60">Завантаження чатів...</div>
          ) : auditChats.length === 0 ? (
            <div className="text-center py-10 text-xs text-white/60">Чатів із повідомленнями поки немає</div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-[11px] text-white/60 px-1">
                Натисни на чат, щоб перевірити органічність діалогу (видно лише власнику).
              </div>
              {auditChats.map((ch) => {
                const isOpen = expandedChatId === ch.id;
                return (
                  <div key={ch.id} className="rounded-2xl bg-[#342C47] border border-white/10 overflow-hidden">
                    <button
                      type="button"
                      onClick={async () => {
                        if (isOpen) {
                          setExpandedChatId(null);
                          return;
                        }
                        setExpandedChatId(ch.id);
                        setExpandedMessages([]);
                        try {
                          const res = await api.getAdminChatMessages(ch.id);
                          setExpandedMessages(res.messages);
                        } catch {
                          // Ignore
                        }
                      }}
                      className="w-full p-3 text-left flex items-center justify-between gap-2 cursor-pointer hover:bg-white/5"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#FBF7F2] flex items-center gap-1 flex-wrap">
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              setUserSearch(ch.from_name);
                              setSection('users');
                            }}
                            className="underline decoration-dotted hover:text-[#D7BFE8] cursor-pointer"
                            title="Перейти до профілю"
                          >
                            {ch.from_name}
                          </span>
                          <span className="text-white/50">↔</span>
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              setUserSearch(ch.to_name);
                              setSection('users');
                            }}
                            className="underline decoration-dotted hover:text-[#D7BFE8] cursor-pointer"
                            title="Перейти до профілю"
                          >
                            {ch.to_name}
                          </span>
                        </div>
                        <div className="text-[10px] text-white/65 flex flex-wrap gap-2 mt-0.5">
                          <span>Пов.: {ch.msg_count}</span>
                          <span>· Сер. довжина: {ch.avg_len} симв.</span>
                          <span>· Учасників писали: {ch.senders_count}/2</span>
                          {ch.last_msg_at && (
                            <span className="text-[#D7BFE8]">
                              · 🕒 {ch.last_msg_at.slice(0, 16).replace('T', ' ')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {ch.is_suspicious && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/25 text-amber-300 text-[10px] font-extrabold">
                            ⚠️ Короткі
                          </span>
                        )}
                        {ch.tg_shared && (
                          <span className="px-2 py-0.5 rounded-md bg-[#8B6FC9]/35 text-[#D7BFE8] text-[10px] font-extrabold">
                            ✈️ TG
                          </span>
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="px-3 pb-3 pt-1 border-t border-white/10 space-y-1.5 max-h-64 overflow-y-auto bg-[#262034]">
                        {expandedMessages.length === 0 ? (
                          <div className="text-[11px] text-white/50 py-2">Завантаження...</div>
                        ) : (
                          expandedMessages.map((m) => (
                            <div key={m.id} className="text-[11px] leading-snug space-y-1">
                              <div>
                                <span className="font-extrabold text-[#D7BFE8]">{m.sender_name}: </span>
                                <span className="text-white/85">{m.text}</span>
                                <span className="text-[9px] text-white/40 ml-1.5">{m.created_at.slice(11, 16)}</span>
                              </div>
                              {m.image_urls && m.image_urls.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-0.5">
                                  {m.image_urls.map((url, idx) => (
                                    <a
                                      key={idx}
                                      href={url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block rounded-lg overflow-hidden border border-white/15 bg-black/20"
                                    >
                                      <img
                                        src={url}
                                        alt="Вкладення"
                                        className="max-h-28 max-w-[160px] object-contain"
                                        loading="lazy" decoding="async"
                                      />
                                    </a>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : section === 'premod' ? (
          data.pending_applications.length === 0 ? (
            <p className="text-center py-10 text-sm text-white/60">Черга премодерації порожня ✅</p>
          ) : (
            data.pending_applications.map((app) => (
              <div key={app.id} className="rounded-2xl bg-[#342C47] p-4 border border-white/10 space-y-3">
                {/* Author + category + markers */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-[#D7BFE8] font-bold">
                      {app.author?.display_name} {app.author?.username ? `(@${app.author.username})` : ''}
                    </div>
                    <h3 className="font-extrabold text-sm mt-0.5">{app.title}</h3>
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-white/10 text-[10px] font-bold text-[#F7E3D4] shrink-0">
                    {CATEGORY_META[app.category]?.short}
                  </span>
                </div>

                {/* Markers */}
                {(app.is_ai || app.age_rating !== 'all') && (
                  <div className="flex flex-wrap gap-1.5">
                    {app.is_ai && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-400/20 text-amber-300 text-[10px] font-extrabold">
                        <Bot className="w-3 h-3" /> ШІ-арт {app.ai_detected_reason ? `(${app.ai_detected_reason})` : ''}
                      </span>
                    )}
                    {app.age_rating !== 'all' && (
                      <span className="px-2 py-0.5 rounded-lg bg-rose-500/25 text-rose-300 text-[10px] font-extrabold">
                        🔞 {app.age_rating}
                      </span>
                    )}
                  </div>
                )}

                {/* Full description (not truncated!) */}
                <p className="text-xs text-white/85 whitespace-pre-line leading-relaxed">{app.description}</p>

                {/* Tags */}
                {app.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {app.tags.map((t) => (
                      <span key={t} className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-[#EDE6F7]">
                        {t}
                      </span>
                    ))}
                  </div>
                )}

                {/* All artworks thumbnails */}
                {app.artworks.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {app.artworks.map((img, idx) => (
                      <button
                        key={idx}
                        onClick={() => setPreviewApp(app)}
                        className="w-16 h-16 rounded-xl overflow-hidden border border-white/15 shrink-0 cursor-pointer"
                      >
                        <img src={img} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Preview full application button */}
                <button
                  onClick={() => setPreviewApp(app)}
                  className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 text-[#EDE6F7] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Відкрити анкету повністю
                </button>

                {/* Approve / Reject */}
                <div className="flex gap-2">
                  <button
                    onClick={() => handleModerate(app.id, 'approve')}
                    className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Check className="w-4 h-4" /> Схвалити
                  </button>
                  <button
                    onClick={() => handleModerate(app.id, 'reject')}
                    className="flex-1 py-2 rounded-xl bg-[#E47982] hover:brightness-110 text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" /> Відхилити
                  </button>
                </div>
              </div>
            ))
          )
        ) : section === 'group_requests' ? (
          <div className="space-y-3">
            <h2 className="text-sm font-extrabold text-[#D7BFE8] uppercase tracking-wider">
              Запити на групові чати ({groupRequests.length})
            </h2>
            {groupRequests.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white/5 border border-white/10 text-center text-xs text-white/60">
                Нових запитів на створення групових чатів немає
              </div>
            ) : (
              groupRequests.map((req) => {
                const isNsfw = reqNsfwOverrides[req.id] ?? Boolean(req.is_nsfw);
                const busy = decidingGroupId === req.id;
                return (
                  <div key={req.id} className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={req.avatar_url || req.creator_avatar || '/artlink_logo.svg'}
                        alt=""
                        className="w-10 h-10 rounded-full object-cover border border-white/15 shrink-0"
                        loading="lazy" decoding="async"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-extrabold text-white truncate">{req.title}</span>
                          {isNsfw && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-extrabold">
                              18+
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-white/60">
                          Запит від: {req.creator_name || `ID #${req.creator_id}`}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-white/85 leading-relaxed bg-black/20 rounded-xl p-2.5">
                      {req.description}
                    </p>

                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
                      <span className="text-xs font-bold text-white/85">
                        🔞 Позначити чат як 18+ (приховати від &lt;18)
                      </span>
                      <input
                        type="checkbox"
                        checked={isNsfw}
                        onChange={(e) =>
                          setReqNsfwOverrides((prev) => ({ ...prev, [req.id]: e.target.checked }))
                        }
                        className="w-4 h-4 accent-rose-500"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecideGroupRequest(req, 'approve')}
                        className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Схвалити
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecideGroupRequest(req, 'reject')}
                        className="py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-extrabold flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Відхилити
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : section === 'reports' ? (
          data.reports.length === 0 ? (
            <p className="text-center py-10 text-sm text-white/60">Активних скарг немає ✅</p>
          ) : (
            data.reports.map((r) => {
              const isClosed = r.status !== 'open' || r.mod_status === 'resolved';
              const rStatus = isClosed ? 'resolved' : r.mod_status ?? 'new';
              return (
              <div
                key={r.id}
                className={`rounded-2xl bg-[#342C47] p-3.5 border space-y-2 transition ${
                  isClosed ? 'border-emerald-500/25 opacity-75' : 'border-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs text-[#F3B76B] font-bold">
                    Скарга від {r.reporter_name} на {r.application_author || 'користувача'}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                      rStatus === 'reviewed'
                        ? 'bg-sky-500/20 text-sky-300'
                        : rStatus === 'resolved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {rStatus === 'reviewed'
                      ? `👀 Переглянуто${r.handled_by ? ` · ${r.handled_by}` : ''}`
                      : rStatus === 'resolved'
                      ? `✅ Вирішено${r.handled_by ? ` · ${r.handled_by}` : ''}`
                      : '🟡 Нова'}
                  </span>
                </div>
                <div className="text-sm font-extrabold">{r.application_title || 'Анкета видалена'}</div>
                <p className="text-xs text-white/80">{r.reason}</p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleReportModStatus(r.id, rStatus === 'reviewed' ? 'new' : 'reviewed')}
                    className={`py-1.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer transition ${
                      rStatus === 'reviewed'
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                        : 'bg-white/8 hover:bg-white/15 text-white/80'
                    }`}
                  >
                    👀 {rStatus === 'reviewed' ? 'Переглянуто' : 'Переглянуто'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReportModStatus(r.id, isClosed ? 'new' : 'resolved')}
                    className={`py-1.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer transition ${
                      isClosed
                        ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                        : 'bg-emerald-600/80 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    ✅ {isClosed ? 'Вирішено (відкрити)' : 'Вирішено'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {r.application_author_id ? (
                    <button
                      type="button"
                      onClick={() => handleOpenUserProfile(r.application_author_id!)}
                      className="py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Профіль порушника
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onAdminDirectChat(r.reporter_id)}
                    className="py-2 rounded-xl bg-[#6C53A8] hover:bg-[#5B4394] text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Відповісти скаржнику
                  </button>
                </div>
                {!isClosed && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleResolveReport(r.id, 'remove_app')}
                      className="flex-1 py-2 rounded-xl bg-[#E47982] text-xs font-extrabold cursor-pointer"
                    >
                      Видалити анкету
                    </button>
                    <button
                      onClick={() => handleResolveReport(r.id, 'dismiss')}
                      className="flex-1 py-2 rounded-xl bg-white/10 text-xs font-extrabold cursor-pointer"
                    >
                      Відхилити скаргу
                    </button>
                  </div>
                )}
              </div>
              );
            })
          )
        ) : section === 'feedback' ? (
          !data.feedback || data.feedback.length === 0 ? (
            <p className="text-center py-10 text-sm text-white/60">Відгуків про застосунок поки немає</p>
          ) : (
            data.feedback.map((f) => (
              <div key={f.id} className="rounded-2xl bg-[#342C47] p-3.5 border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => f.user_id && handleOpenUserProfile(f.user_id)}
                      className="text-xs font-extrabold text-[#FF859D] hover:underline truncate cursor-pointer text-left"
                      title="Відкрити профіль користувача"
                    >
                      {f.user_name} {f.user_username ? `(@${f.user_username})` : ''}
                    </button>
                    <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-[10px] font-bold text-white/70 shrink-0">
                      Анкет: {f.apps_count ?? 0}
                    </span>
                    {currentUser.role === 'owner' && f.user_username && (
                      <button
                        type="button"
                        onClick={() => openTelegramChat(f.user_username)}
                        className="p-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 cursor-pointer shrink-0"
                        title={`Відкрити @${f.user_username} у Telegram`}
                      >
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <span className="text-[10px] text-white/50 shrink-0">{f.created_at}</span>
                </div>
                <div className="grid grid-cols-2 gap-1 text-[11px] text-white/85">
                  <div>Функціонал: {f.functionality}/5 ★</div>
                  <div>Зручність: {f.usability}/5 ★</div>
                  <div>Корисність: {f.usefulness}/5 ★</div>
                  <div>Дієздатність: {f.performance}/5 ★</div>
                  <div>Настрій: {f.mood}/5 ★</div>
                </div>
                {f.reasons.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {f.reasons.map((r) => (
                      <span key={r} className="px-2 py-0.5 rounded-full bg-[#FF4F79]/25 text-[#FF9CB2] text-[10px] font-bold">
                        {r}
                      </span>
                    ))}
                  </div>
                )}
                {f.comment && <p className="text-xs text-white/90 whitespace-pre-line">{f.comment}</p>}
                {f.screenshots.length > 0 && (
                  <div className="flex gap-2 pt-1">
                    {f.screenshots.map((url, idx) => (
                      <a key={idx} href={url} target="_blank" rel="noreferrer" className="w-14 h-14 rounded-xl overflow-hidden border border-white/20">
                        <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                      </a>
                    ))}
                  </div>
                )}
                {f.user_id ? (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          f.mod_status === 'resolved'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : f.mod_status === 'reviewed'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {f.mod_status === 'resolved'
                          ? `✅ Вирішено${f.handled_by ? ` · ${f.handled_by}` : ''}`
                          : f.mod_status === 'reviewed'
                          ? `👀 Переглянуто${f.handled_by ? ` · ${f.handled_by}` : ''}`
                          : '🟡 Новий'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleFeedbackModStatus(f.id, f.mod_status === 'reviewed' ? 'new' : 'reviewed')
                          }
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer transition ${
                            f.mod_status === 'reviewed'
                              ? 'bg-sky-500/30 text-sky-200 border border-sky-400/40'
                              : 'bg-white/10 hover:bg-white/15 text-white/80'
                          }`}
                        >
                          👀 Переглянуто
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleFeedbackModStatus(f.id, f.mod_status === 'resolved' ? 'new' : 'resolved')
                          }
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer transition ${
                            f.mod_status === 'resolved'
                              ? 'bg-emerald-500/30 text-emerald-200 border border-emerald-400/40'
                              : 'bg-white/10 hover:bg-white/15 text-white/80'
                          }`}
                        >
                          ✅ Вирішено
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onAdminDirectChat(f.user_id!)}
                      className="w-full py-2 rounded-xl bg-[#6C53A8] hover:bg-[#5B4394] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Відповісти автору (технічний чат)
                    </button>
                  </div>
                ) : null}
              </div>
            ))
          )
        ) : section === 'users' ? (
          <div className="space-y-3">
            {/* Search & Filters bar for 70+ users */}
            <div className="space-y-2 rounded-2xl bg-[#342C47] p-3 border border-white/10">
              <div className="relative">
                <Search className="w-4 h-4 text-white/45 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Пошук за ніком або іменем..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#262034] border border-white/10 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[#D7BFE8]"
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <select
                  value={userAppFilter}
                  onChange={(e) => setUserAppFilter(e.target.value as typeof userAppFilter)}
                  className="rounded-xl bg-[#262034] border border-white/10 px-2 py-1.5 text-[11px] font-bold text-white"
                >
                  <option value="all">Анкети: усі</option>
                  <option value="with">Є анкета</option>
                  <option value="without">Без анкети</option>
                  <option value="banned">🚫 Заблоковані</option>
                </select>

                <select
                  value={userAgeFilter}
                  onChange={(e) => setUserAgeFilter(e.target.value as typeof userAgeFilter)}
                  className="rounded-xl bg-[#262034] border border-white/10 px-2 py-1.5 text-[11px] font-bold text-white"
                >
                  <option value="all">Вік: усі</option>
                  <option value="18+">18+</option>
                  <option value="under18">До 18</option>
                  <option value="none">Без віку</option>
                </select>

                <select
                  value={userGenderFilter}
                  onChange={(e) => setUserGenderFilter(e.target.value as typeof userGenderFilter)}
                  className="rounded-xl bg-[#262034] border border-white/10 px-2 py-1.5 text-[11px] font-bold text-white"
                >
                  <option value="all">Стать: усі</option>
                  <option value="female">Жіноча</option>
                  <option value="male">Чоловіча</option>
                  <option value="nonbinary">Небінарна</option>
                </select>
              </div>
            </div>

            {(() => {
              const q = userSearch.trim().toLowerCase();
              const filteredUsers = data.users.filter((u) => {
                if (q) {
                  const hay = `${u.display_name} ${u.username}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                const appsCount = u.apps_count ?? 0;
                if (userAppFilter === 'with' && appsCount === 0) return false;
                if (userAppFilter === 'without' && appsCount > 0) return false;
                if (userAppFilter === 'banned' && !u.is_banned) return false;
                if (userAgeFilter === '18+' && (u.age === null || u.age < 18)) return false;
                if (userAgeFilter === 'under18' && (u.age === null || u.age >= 18)) return false;
                if (userAgeFilter === 'none' && u.age !== null) return false;
                if (userGenderFilter !== 'all' && u.gender !== userGenderFilter) return false;
                return true;
              });

              return (
                <>
                  <div className="text-[11px] font-bold text-white/55 px-1">
                    Знайдено: {filteredUsers.length} з {data.users.length}
                  </div>
                  {filteredUsers.map((u) => (
                    <div
                      key={u.id}
                      className="rounded-2xl bg-[#342C47] p-3 border border-white/10 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          onClick={() => handleOpenUserProfile(u.id)}
                          className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                        >
                          <img
                            src={u.avatar_url || '/artlink_logo.svg'}
                            alt=""
                            className="w-10 h-10 rounded-full object-cover shrink-0"
                            loading="lazy" decoding="async"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-extrabold truncate max-w-full">
                                {u.display_name}
                                {u.age ? `, ${u.age}` : ''}
                              </span>
                              {u.role === 'owner' && (
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-400/20 text-amber-300 text-[10px] font-extrabold shrink-0">
                                  👑 Власник
                                </span>
                              )}
                              {u.role === 'moderator' && (
                                <span className="px-1.5 py-0.5 rounded-md bg-[#8B6FC9]/30 text-[#D7BFE8] text-[10px] font-extrabold shrink-0">
                                  🛡️ Модер
                                </span>
                              )}
                              {(() => {
                                const pb = getPremiumBadge(u);
                                return pb ? (
                                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${pb.cls}`}>
                                    {pb.label}
                                  </span>
                                ) : null;
                              })()}
                            </div>
                            <div className="text-xs text-white/60 truncate">
                              {currentUser.role === 'owner' ? `@${u.username || 'немає'}` : `ID ${u.id}`}
                            </div>
                            <div className="text-[10px] text-white/50 flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                              <span>Анкет: {u.apps_count ?? 0}</span>
                              {u.created_at && <span>· Доєднався: {u.created_at.slice(0, 10)}</span>}
                              {u.last_active_at && (
                                <span>· Активність: {u.last_active_at.slice(0, 16).replace('T', ' ')}</span>
                              )}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {/* Telegram link ONLY for owner */}
                          {currentUser.role === 'owner' && u.username && (
                            <button
                              onClick={() => openTelegramChat(u.username)}
                              className="p-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 cursor-pointer"
                              title={`Відкрити @${u.username} у Telegram`}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => handleOpenUserProfile(u.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-[#EDE6F7] flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Профіль
                          </button>
                        </div>
                      </div>

                      {u.role !== 'owner' && (
                        <div className="space-y-1.5">
                          <div className="flex gap-1.5">
                            {currentUser.role === 'owner' && (
                              <button
                                onClick={() => handleToggleModerator(u)}
                                className={`flex-1 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer ${
                                  u.role === 'moderator'
                                    ? 'bg-white/10 text-white/80 hover:bg-white/15'
                                    : 'bg-[#8B6FC9]/35 text-[#EDE6F7] hover:bg-[#8B6FC9]/50'
                                }`}
                              >
                                {u.role === 'moderator' ? 'Зняти модера' : '+ Модер'}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={async () => {
                                await api.setAdminUserBirthday(u.id, 'today');
                                load();
                              }}
                              title="Позначити або зняти ДН сьогодні"
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer ${
                                u.is_birthday_today
                                  ? 'bg-amber-400/25 border border-amber-300/50 text-amber-200'
                                  : 'bg-white/10 text-white/75 hover:bg-white/15'
                              }`}
                            >
                              🎂 {u.is_birthday_today ? 'ДН ✓' : 'ДН'}
                            </button>

                            {(currentUser.role === 'owner' || u.role === 'user') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleLinksBan(u.id)}
                                  title="Заборонити/дозволити надсилання посилань у чатах"
                                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer flex items-center gap-1 ${
                                    u.links_blocked
                                      ? 'bg-amber-500/30 border border-amber-400/50 text-amber-200'
                                      : 'bg-white/10 text-white/75 hover:bg-white/15'
                                  }`}
                                >
                                  <Link2 className="w-3 h-3" />
                                  {u.links_blocked ? 'Без лінків' : 'Лінки ОК'}
                                </button>
                                <button
                                  onClick={() => handleToggleBan(u.id)}
                                  className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer ${
                                    u.is_banned ? 'bg-emerald-600 text-white' : 'bg-[#E47982]/25 text-[#F6A5AC]'
                                  }`}
                                >
                                  {u.is_banned ? 'Розбан' : 'Бан'}
                                </button>
                              </>
                            )}
                          </div>

                          {currentUser.role === 'owner' && (
                            <div className="flex items-center gap-1 flex-wrap rounded-xl bg-[#2B243A] border border-white/10 p-1.5">
                              <span className="text-[10px] font-extrabold text-white/60 px-1">⭐ Преміум:</span>
                              <button
                                type="button"
                                onClick={() => handleSetUserPremium(u.id, '+7')}
                                className="px-2 py-1 rounded-lg bg-[#6C53A8]/40 hover:bg-[#6C53A8]/60 text-[10px] font-extrabold text-white cursor-pointer"
                              >
                                +7 дн.
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetUserPremium(u.id, '+30')}
                                className="px-2 py-1 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/40 text-[10px] font-extrabold text-emerald-200 cursor-pointer"
                              >
                                +30 дн.
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetUserPremium(u.id, 'forever')}
                                className="px-2 py-1 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 text-[10px] font-extrabold text-sky-200 cursor-pointer"
                              >
                                Назавжди
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetUserPremium(u.id, 'revoke')}
                                className="ml-auto px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-[10px] font-extrabold text-rose-300 cursor-pointer"
                              >
                                Зняти
                              </button>
                            </div>
                          )}

                          {currentUser.role === 'owner' && (() => {
                            const activeAwards = OWNER_AWARDS.filter((a) => Boolean(u[a.field]));
                            const isOpen = openAwardsUserId === u.id;
                            return (
                              <div className="space-y-1.5">
                                <button
                                  type="button"
                                  onClick={() => setOpenAwardsUserId(isOpen ? null : u.id)}
                                  className="w-full px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-extrabold text-white/90 flex items-center justify-between gap-2 cursor-pointer transition"
                                >
                                  <span className="flex items-center gap-1.5 min-w-0">
                                    <span>🏅 Видати баджі ({activeAwards.length}/{OWNER_AWARDS.length})</span>
                                    {activeAwards.length > 0 && (
                                      <span className="inline-flex items-center gap-1">
                                        {activeAwards.map((a) =>
                                          a.icon ? (
                                            <img key={a.key} src={a.icon} alt={a.label} className="w-4 h-4 object-contain" loading="lazy" decoding="async" />
                                          ) : (
                                            <span key={a.key} title={a.label} className="text-sky-400 text-xs font-black leading-none">
                                              ✓
                                            </span>
                                          )
                                        )}
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-[10px] text-white/60 shrink-0">{isOpen ? '▲' : '▼'}</span>
                                </button>

                                {isOpen && (
                                  <div className="rounded-xl bg-[#2B243A] border border-white/10 p-1.5 space-y-1">
                                    {OWNER_AWARDS.map((a) => {
                                      const hasAward = Boolean(u[a.field]);
                                      return (
                                        <button
                                          key={a.key}
                                          type="button"
                                          onClick={async () => {
                                            await api.toggleUserAward(u.id, a.key);
                                            load();
                                          }}
                                          className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                                            hasAward
                                              ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                                              : 'bg-white/5 hover:bg-white/10 text-white/80'
                                          }`}
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            {a.icon ? (
                                              <img src={a.icon} alt="" className="w-5 h-5 object-contain shrink-0" loading="lazy" decoding="async" />
                                            ) : (
                                              <span className="w-5 h-5 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center text-xs font-black shrink-0">
                                                ✓
                                              </span>
                                            )}
                                            <div className="min-w-0">
                                              <div className="text-[11px] font-extrabold truncate">{a.label}</div>
                                              <div className="text-[9px] text-white/55 truncate">{a.desc}</div>
                                            </div>
                                          </div>
                                          <span
                                            className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${
                                              hasAward ? 'bg-emerald-500/30 text-emerald-100' : 'bg-white/10 text-white/70'
                                            }`}
                                          >
                                            {hasAward ? 'Видано ✓' : 'Видати'}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  ))}
                </>
              );
            })()}
          </div>
        ) : section === 'logs' ? (
          data.logs.map((log) => (
            <div key={log.id} className="rounded-2xl bg-[#342C47] p-3 border border-white/10 text-xs space-y-1">
              <div className="font-extrabold text-[#D7BFE8]">{log.action}</div>
              <div className="text-white/85">{log.target_info}</div>
              <div className="text-[10px] text-white/50">
                {log.admin_name} · {log.created_at}
              </div>
            </div>
          ))
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#342C47] p-3.5 border border-white/10 flex items-center justify-between">
              <div>
                <div className="text-sm font-extrabold">Премодерація нових анкет</div>
                <div className="text-xs text-white/60">Нові заявки потребуватимуть схвалення адміна</div>
              </div>
              <button
                onClick={() => setPremodEnabled((v) => !v)}
                className={`w-12 h-7 rounded-full p-1 transition cursor-pointer ${
                  premodEnabled ? 'bg-[#8B6FC9]' : 'bg-white/20'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    premodEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div>
              <label className="text-xs font-extrabold text-white/70">Текст правил спільноти</label>
              <textarea
                value={rulesDraft}
                onChange={(e) => setRulesDraft(e.target.value)}
                rows={6}
                className="w-full mt-1.5 rounded-2xl bg-[#342C47] border border-white/15 p-3 text-xs text-white leading-relaxed focus:outline-none focus:border-[#D7BFE8]"
              />
            </div>

            <div>
              <label className="text-xs font-extrabold text-white/70">ЧаПи (Питання - Відповідь)</label>
              <textarea
                value={faqDraft}
                onChange={(e) => setFaqDraft(e.target.value)}
                rows={7}
                placeholder="Напр.:&#10;П: Як отримати бейдж?&#10;В: Відкривайте ачівки та закріплюйте їх у профілі."
                className="w-full mt-1.5 rounded-2xl bg-[#342C47] border border-white/15 p-3 text-xs text-white leading-relaxed focus:outline-none focus:border-[#D7BFE8]"
              />
            </div>

            <button
              onClick={handleSaveSettings}
              className="w-full py-3 rounded-2xl bg-[#8B6FC9] hover:bg-[#7A5EB8] text-white font-extrabold text-sm cursor-pointer"
            >
              Зберегти налаштування
            </button>
          </div>
        )}
      </div>

      {/* Full Application Preview Modal inside Admin Panel */}
      {previewApp && (
        <div className="absolute inset-0 z-50">
          <ProfileDetailModal
            application={previewApp}
            canModerate
            onAdminUpdated={() => load()}
            onAdminDirectChat={(uid) => {
              setPreviewApp(null);
              onAdminDirectChat(uid);
            }}
            onClose={() => setPreviewApp(null)}
            onRespond={(app) => {
              if (app.status === 'pending') {
                handleModerate(app.id, 'approve');
              } else {
                onRespondApp(app);
              }
            }}
            onToggleFavorite={onToggleFavorite}
            onReport={() => {}}
          />
        </div>
      )}

      {previewOnboarding && (
        <div className="absolute inset-0 z-50">
          <OnboardingScreen onStart={() => setPreviewOnboarding(false)} />
        </div>
      )}
    </div>
  );
}

function AdminMenuButton({
  icon,
  label,
  badge,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full px-4 py-4 rounded-2xl bg-[#342C47] hover:bg-[#3E3554] border border-white/10 flex items-center justify-between transition cursor-pointer"
    >
      <div className="flex items-center gap-3">
        {icon}
        <span className="font-bold text-sm">{label}</span>
      </div>
      {badge !== undefined && badge > 0 && (
        <span className="px-2.5 py-0.5 rounded-full bg-[#E47982] text-white text-xs font-extrabold">{badge}</span>
      )}
    </button>
  );
}
