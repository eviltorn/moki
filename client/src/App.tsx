import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Home, MessageSquareHeart, PlusSquare, Search, User as UserIcon } from 'lucide-react';
import { api } from './api';
import { haptic, hapticSuccess, initTelegramApp, openTelegramChat, shareAppInvite } from './telegram';
import type { AppCategory, Application, AppResponse, BirthdayPerson, CommunityPoll, ContactItem, FilterState, GroupChat, MePayload, User } from './types';
import { OnboardingScreen } from './components/OnboardingScreen';
import { DailySplashOverlay } from './components/DailySplashOverlay';
import { FeedScreen } from './components/FeedScreen';
import { SearchScreen } from './components/SearchScreen';
import { CreateAppScreen } from './components/CreateAppScreen';
import { ResponsesScreen } from './components/ResponsesScreen';
import { MyProfileScreen } from './components/MyProfileScreen';
import { ProfileDetailModal } from './components/ProfileDetailModal';
import { FiltersModal } from './components/FiltersModal';
import { RespondModal } from './components/RespondModal';
const AdminPanelScreen = lazy(() =>
  import('./components/AdminPanelScreen').then((m) => ({ default: m.AdminPanelScreen }))
);
const AstroartModal = lazy(() =>
  import('./components/AstroartModal').then((m) => ({ default: m.AstroartModal }))
);
import { SettingsModal } from './components/SettingsModal';
import { InviteFriendsModal } from './components/InviteFriendsModal';
import { FeedbackModal } from './components/FeedbackModal';
import { ChatModal } from './components/ChatModal';
import { GroupChatModal } from './components/GroupChatModal';
import { QuickAppWizardModal } from './components/QuickAppWizardModal';
import { GhostPonyOverlay } from './components/GhostPonyOverlay';
import { SnowOverlay } from './components/SnowOverlay';
import { SuperMatchOverlay } from './components/SuperMatchOverlay';
import { BirthdayBanner } from './components/BirthdayBanner';
import { BirthdayCelebrationOverlay } from './components/BirthdayCelebrationOverlay';
import { invalidateResumesCache } from './components/ResumePanel';
import { preloadProfileSkins } from './utils/profileSkins';

type Tab = 'feed' | 'search' | 'create' | 'responses' | 'profile';

const DEFAULT_FILTERS: FilterState = {
  categories: [],
  tags: [],
  experience: 'Будь-який',
  timezone: 'Будь-який',
  gender: 'all',
  ageRange: 'all',
  activeOnly: false,
  hideAi: false,
  showNsfw: false,
};

export function App() {
  const [showOnboarding, setShowOnboarding] = useState(() => !localStorage.getItem('artlink_onboarded'));
  const [tab, setTab] = useState<Tab>('feed');

  const [me, setMe] = useState<MePayload | null>(null);
  const [feed, setFeed] = useState<Application[]>([]);
  const [myApps, setMyApps] = useState<Application[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [responses, setResponses] = useState<{ incoming: AppResponse[]; outgoing: AppResponse[] }>({
    incoming: [],
    outgoing: [],
  });
  const [groups, setGroups] = useState<GroupChat[]>([]);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);

  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [editingApp, setEditingApp] = useState<Application | null>(null);
  const [respondTarget, setRespondTarget] = useState<Application | null>(null);
  const [activeChat, setActiveChat] = useState<AppResponse | null>(null);
  const [activeGroup, setActiveGroup] = useState<GroupChat | null>(null);
  const [topModal, setTopModal] = useState<'profile' | 'chat'>('profile');
  const [initialCreateCategory, setInitialCreateCategory] = useState<AppCategory | null>(null);
  const [homeMode, setHomeMode] = useState<'feed' | 'challenges' | 'resumes'>('feed');
  const [showFilters, setShowFilters] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showQuickWizard, setShowQuickWizard] = useState(false);
  const [wizardInitDone, setWizardInitDone] = useState(false);
  const [previewSwipes, setPreviewSwipes] = useState<number>(() =>
    Number(localStorage.getItem('moki_preview_swipes') || '0')
  );
  const [activePoll, setActivePoll] = useState<CommunityPoll | null>(null);
  const [pollDismissed, setPollDismissed] = useState(false);
  const [pollJustVoted, setPollJustVoted] = useState(false);
  const [skippedHistory, setSkippedHistory] = useState<Application[]>([]);
  const [swipeCount, setSwipeCount] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('artlink_theme') === 'dark' ? 'dark' : 'light'
  );
  const [snowEnabled, setSnowEnabled] = useState<boolean>(
    () => localStorage.getItem('moki_snow_enabled') !== '0'
  );
  const [showFirstRules, setShowFirstRules] = useState<boolean>(
    () => localStorage.getItem('moki_rules_accepted_v3') !== '1'
  );
  const [superMatchData, setSuperMatchData] = useState<{
    peer: { display_name: string; avatar_url: string };
    response: AppResponse;
  } | null>(null);
  const [birthdaysToday, setBirthdaysToday] = useState<BirthdayPerson[]>([]);
  const [birthdayTodayIso, setBirthdayTodayIso] = useState('');
  const [birthdayDismissed, setBirthdayDismissed] = useState(false);
  const [showBirthdayOverlay, setShowBirthdayOverlay] = useState(false);
  const [showAstroart, setShowAstroart] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [blockedError, setBlockedError] = useState<string | null>(null);
  const [startupError, setStartupError] = useState('');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  const refreshAll = useCallback(
    async (activeFilters: FilterState = filters) => {
      try {
        const [meData, feedData, myAppsData, contactsData, respData, pollData, groupsData, bdayData] = await Promise.all([
          api.getMe(),
          api.getFeed(activeFilters),
          api.getMyApps(),
          api.getContacts(),
          api.getResponses(),
          api.getActivePoll().catch(() => ({ poll: null })),
          api.getGroups().catch(() => ({ groups: [] })),
          api.getBirthdaysToday().catch(() => ({ birthdays: [], today: '' })),
        ]);
        setBlockedError(null);
        setStartupError('');
        setMe(meData);
        setFeed(feedData.applications);
        setMyApps(myAppsData.applications);
        setContacts(contactsData.contacts);
        setResponses(respData);
        setActivePoll(pollData.poll);
        setGroups(groupsData.groups);
        setBirthdaysToday(bdayData.birthdays);
        if (bdayData.today) {
          setBirthdayTodayIso(bdayData.today);
          setBirthdayDismissed(localStorage.getItem(`moki_bday_dismissed_${bdayData.today}`) === '1');
          if (meData.user.is_birthday_today && localStorage.getItem(`moki_bday_seen_${bdayData.today}`) !== '1') {
            setShowBirthdayOverlay(true);
          }
        }
        if (!wizardInitDone) {
          setWizardInitDone(true);
          if (myAppsData.applications.length === 0 && !meData.user.is_admin) {
            setShowQuickWizard(true);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Помилка підключення до сервера';
        if (msg.includes('заблоковано')) {
          setBlockedError(msg);
        } else {
          setStartupError(msg);
          showToast(msg);
        }
      }
    },
    [filters, showToast]
  );

  useEffect(() => {
    initTelegramApp();
    refreshAll(DEFAULT_FILTERS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lightweight background poll every 25s (only refreshes badges & responses without re-rendering swipe deck)
  const refreshNotifications = useCallback(async () => {
    try {
      const [meData, respData, groupsData] = await Promise.all([
        api.getMe(),
        api.getResponses(),
        api.getGroups().catch(() => ({ groups: [] })),
      ]);
      setMe(meData);
      setResponses(respData);
      setGroups(groupsData.groups);
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshNotifications();
      }
    }, 25_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        refreshNotifications();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refreshNotifications]);

  // Refresh immediately when switching to Responses tab
  useEffect(() => {
    if (tab === 'responses') {
      refreshNotifications();
    }
  }, [tab, refreshNotifications]);

  const activeFiltersCount =
    filters.categories.length +
    filters.tags.length +
    (filters.experience !== 'Будь-який' ? 1 : 0) +
    (filters.timezone !== 'Будь-який' ? 1 : 0) +
    (filters.gender !== 'all' ? 1 : 0) +
    (filters.ageRange !== 'all' ? 1 : 0) +
    (filters.activeOnly ? 1 : 0) +
    (filters.hideAi ? 1 : 0) +
    (filters.showNsfw ? 1 : 0);

  const registerSwipe = () => {
    if (me && !me.user.is_admin && myApps.length === 0) {
      setPreviewSwipes((prev) => {
        const nextPreview = prev + 1;
        localStorage.setItem('moki_preview_swipes', String(nextPreview));
        if (nextPreview >= 5) {
          setShowQuickWizard(true);
        }
        return nextPreview;
      });
    }
    setSwipeCount((prev) => {
      const next = prev + 1;
      if (next === 6 || (next > 6 && (next - 6) % 10 === 0)) {
        setShowInvite(true);
      }
      return next;
    });
  };

  const handleVotePoll = async (optionIndex: number) => {
    if (!activePoll) return;
    try {
      const res = await api.votePoll(activePoll.id, optionIndex);
      setActivePoll(res.poll);
      setPollJustVoted(true);
      hapticSuccess();
    } catch {
      showToast('Не вдалося зберегти голос');
    }
  };

  const handleShareInvite = () => {
    const copied = shareAppInvite();
    if (copied) {
      showToast('🔗 Запрошення скопійовано в буфер обміну!');
    }
  };

  const themeToggleTimesRef = useRef<number[]>([]);
  const cancelStreakRef = useRef<number>(0);
  const witchTriggeredRef = useRef<boolean>(false);
  const fetchingMoreFeedRef = useRef<boolean>(false);
  const feedExhaustedRef = useRef<boolean>(false);

  // Auto-prefetch next batch of swipe cards when <= 5 cards remain (infinite Tinder-like feed)
  useEffect(() => {
    feedExhaustedRef.current = false;
  }, [filters]);

  useEffect(() => {
    if (!me || feed.length === 0 || feed.length > 5) return;
    if (fetchingMoreFeedRef.current || feedExhaustedRef.current) return;
    fetchingMoreFeedRef.current = true;
    api
      .getFeed(filters)
      .then((res) => {
        setFeed((prev) => {
          const seen = new Set(prev.map((a) => a.id));
          const fresh = res.applications.filter((a) => !seen.has(a.id));
          if (fresh.length === 0) {
            feedExhaustedRef.current = true;
            return prev;
          }
          return [...prev, ...fresh];
        });
      })
      .catch(() => {})
      .finally(() => {
        fetchingMoreFeedRef.current = false;
      });
  }, [feed.length, filters, me]);

  const triggerSpecialAchievement = useCallback(
    (id: 'indecisive' | 'witching_hour' | 'disco' | 'matrix', emoji: string) => {
      api
        .triggerAchievement(id)
        .then((res) => {
          if (res.newly_unlocked) {
            hapticSuccess();
            if (res.alchemist_unlocked) {
              showToast(`⚗️ Комбо! Відкрито "${res.title}" та секретну ачівку "Алхімік"!`);
            } else {
              showToast(`${emoji} Відкрито ачівку "${res.title}"!`);
            }
            api.getMe().then((m) => setMe(m)).catch(() => {});
          } else if (id === 'matrix' && typeof res.progress === 'number' && typeof res.target === 'number') {
            haptic('medium');
            showToast(`🟢 Збій матриці виправлено! (${res.progress}/${res.target})`);
            api.getMe().then((m) => setMe(m)).catch(() => {});
          }
        })
        .catch(() => {});
    },
    []
  );

  const recordActionCancel = useCallback(() => {
    if (!me || me.user.ach_indecisive) return;
    cancelStreakRef.current += 1;
    if (cancelStreakRef.current >= 5) {
      cancelStreakRef.current = 0;
      triggerSpecialAchievement('indecisive', '🤔');
    }
  }, [me, triggerSpecialAchievement]);

  const resetActionCancel = useCallback(() => {
    cancelStreakRef.current = 0;
  }, []);

  // Listen to achievement unlock events from child modals (e.g. Virus badge)
  useEffect(() => {
    preloadProfileSkins();
    const onUnlocked = (e: Event) => {
      const detail = (e as CustomEvent<{ text?: string }>).detail;
      if (detail?.text) {
        hapticSuccess();
        showToast(detail.text);
      }
      api.getMe().then((m) => setMe(m)).catch(() => {});
    };
    window.addEventListener('moki:achievement-unlocked', onUnlocked);
    return () => {
      window.removeEventListener('moki:achievement-unlocked', onUnlocked);
    };
  }, []);

  // Witching Hour achievement (03:33 local time)
  useEffect(() => {
    if (!me || me.user.ach_witching_hour) return;
    const check = () => {
      if (witchTriggeredRef.current) return;
      const now = new Date();
      if (now.getHours() === 3 && now.getMinutes() === 33) {
        witchTriggeredRef.current = true;
        triggerSpecialAchievement('witching_hour', '🌙');
      }
    };
    check();
    const timer = window.setInterval(check, 15_000);
    return () => window.clearInterval(timer);
  }, [me, triggerSpecialAchievement]);

  // Matrix Glitch achievement: every few hours a random button glitches for 10 seconds
  useEffect(() => {
    if (!me || (me.user.matrix_glitches ?? 0) >= 9 || showAdmin) return;
    const KEY = 'moki_matrix_next_at';
    const scheduleNext = (minMs: number, maxMs: number) => {
      const nextAt = Date.now() + minMs + Math.floor(Math.random() * (maxMs - minMs));
      try {
        localStorage.setItem(KEY, String(nextAt));
      } catch {
        // Ignore
      }
      return nextAt;
    };

    let nextAt = Number(localStorage.getItem(KEY) || 0);
    if (!Number.isFinite(nextAt) || nextAt <= 0) {
      // First appearance after 2-4 minutes of using the app, then every 2-4 hours
      nextAt = scheduleNext(2 * 60_000, 4 * 60_000);
    }

    let activeEl: HTMLElement | null = null;
    let clearTimer: number | null = null;
    let onGlitchClick: ((ev: Event) => void) | null = null;

    const cleanupGlitch = () => {
      if (clearTimer !== null) {
        window.clearTimeout(clearTimer);
        clearTimer = null;
      }
      if (activeEl) {
        activeEl.classList.remove('matrix-glitch-active');
        if (onGlitchClick) {
          activeEl.removeEventListener('click', onGlitchClick, true);
        }
        activeEl = null;
        onGlitchClick = null;
      }
    };

    const tick = () => {
      if (activeEl) return;
      const stored = Number(localStorage.getItem(KEY) || nextAt);
      if (Date.now() < stored) return;

      const candidates = Array.from(document.querySelectorAll<HTMLElement>('button')).filter((el) => {
        if ((el as HTMLButtonElement).disabled) return false;
        const rect = el.getBoundingClientRect();
        return (
          rect.width >= 24 &&
          rect.height >= 24 &&
          rect.top >= 40 &&
          rect.bottom <= window.innerHeight - 10 &&
          rect.left >= 0 &&
          rect.right <= window.innerWidth
        );
      });

      if (candidates.length === 0) return;
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      activeEl = chosen;
      chosen.classList.add('matrix-glitch-active');

      // Schedule next window (2 to 4 hours) immediately so it won't refire right away
      nextAt = scheduleNext(2 * 3600_000, 4 * 3600_000);

      onGlitchClick = () => {
        cleanupGlitch();
        triggerSpecialAchievement('matrix', '🟢');
      };
      chosen.addEventListener('click', onGlitchClick, true);

      clearTimer = window.setTimeout(() => {
        cleanupGlitch();
      }, 10_000);
    };

    const interval = window.setInterval(tick, 10_000);
    return () => {
      window.clearInterval(interval);
      cleanupGlitch();
    };
  }, [me, showAdmin, triggerSpecialAchievement]);

  const handleChangeTheme = (next: 'light' | 'dark') => {
    if (next !== theme) {
      const now = Date.now();
      const recent = themeToggleTimesRef.current.filter((t) => now - t <= 10_000);
      recent.push(now);
      themeToggleTimesRef.current = recent;
      if (recent.length >= 10 && me && !me.user.ach_disco) {
        themeToggleTimesRef.current = [];
        triggerSpecialAchievement('disco', '🪩');
      }
    }
    setTheme(next);
    localStorage.setItem('artlink_theme', next);
  };

  const handleSkip = (app: Application) => {
    if (me && !me.user.is_admin && myApps.length === 0 && previewSwipes >= 5) {
      setShowQuickWizard(true);
      return;
    }
    setSkippedHistory((prev) => [...prev.slice(-19), app]);
    setFeed((prev) => prev.filter((a) => a.id !== app.id));
    registerSwipe();
    // Fire-and-forget skip so swipe animation stays 60fps with zero re-render jank
    api.skipApp(app.id).catch(() => {});
  };

  const handleUndoSkip = async () => {
    if (skippedHistory.length === 0) return;
    const last = skippedHistory[skippedHistory.length - 1];
    setSkippedHistory((prev) => prev.slice(0, -1));
    setFeed((prev) => [last, ...prev.filter((a) => a.id !== last.id)]);
    haptic('light');
    await api.unskipApp(last.id).catch(() => {});
  };

  const handleToggleFavorite = async (app: Application) => {
    const res = await api.toggleFavorite(app.id, app.user_id);
    setFeed((prev) =>
      prev.map((a) => (a.id === app.id || a.user_id === app.user_id ? { ...a, is_favorited: res.is_favorited } : a))
    );
    if (selectedApp && (selectedApp.id === app.id || selectedApp.user_id === app.user_id)) {
      setSelectedApp({ ...selectedApp, is_favorited: res.is_favorited });
    }
    showToast(res.is_favorited ? '⭐ Додано в обране' : 'Видалено з обраного');
    const [contactsData, meData] = await Promise.all([api.getContacts(), api.getMe()]);
    setContacts(contactsData.contacts);
    setMe(meData);
  };

  const handleOpenUserProfile = async (userId: number) => {
    try {
      const res = await api.getUserProfile(userId);
      setTopModal('profile');
      setSelectedApp(res.application);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не вдалося відкрити профіль');
    }
  };

  const handleOpenChatWithUser = async (userId: number) => {
    const findMatch = (list: { incoming: AppResponse[]; outgoing: AppResponse[] }) =>
      list.incoming.find((r) => r.status === 'accepted' && r.from_user_id === userId) ??
      list.outgoing.find((r) => r.status === 'accepted' && r.to_user_id === userId);

    let match = findMatch(responses);
    if (!match) {
      try {
        const fresh = await api.getResponses();
        setResponses(fresh);
        match = findMatch(fresh);
      } catch {
        // Ignore
      }
    }
    if (match) {
      setTopModal('chat');
      setActiveChat(match);
    } else {
      showToast('Чат із цим користувачем не знайдено');
    }
  };

  const handleToggleFriend = async (userId: number) => {
    const res = await api.toggleFriend(userId);
    haptic('light');
    showToast(res.is_friend ? '⭐ Позначено як друга (закріплено зверху)' : 'Прибрано з друзів');
    const contactsData = await api.getContacts();
    setContacts(contactsData.contacts);
  };

  const handleTogglePinChat = async (peerUserId: number) => {
    haptic('light');
    try {
      const res = await api.togglePinChat(peerUserId);
      setResponses((prev) => ({
        incoming: prev.incoming.map((r) =>
          r.from_user_id === peerUserId ? { ...r, is_pinned: res.is_pinned } : r
        ),
        outgoing: prev.outgoing.map((r) =>
          r.to_user_id === peerUserId ? { ...r, is_pinned: res.is_pinned } : r
        ),
      }));
      showToast(res.is_pinned ? '⭐ Чат закріплено нагорі' : 'Чат відкріплено');
    } catch {
      showToast('Не вдалося оновити чат');
    }
  };

  const handleAdminDirectChat = async (userId: number) => {
    try {
      const res = await api.adminOpenDirectChat(userId);
      setShowAdmin(false);
      setTopModal('chat');
      setActiveChat(res.response);
      api.getResponses().then(setResponses).catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не вдалося відкрити технічний чат');
    }
  };

  const handleOpenWorkChat = async (app: Application) => {
    try {
      const res = await api.openWorkChat(app.id);
      setTopModal('chat');
      setActiveChat(res.response);
      api.getResponses().then(setResponses).catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не вдалося відкрити робочий чат');
    }
  };

  const handleCreateGroup = async (
    title: string,
    description: string,
    isNsfw: boolean,
    avatarUrl: string,
    isAdminOnly = false,
    isNews = false
  ) => {
    try {
      await api.adminCreateGroup(title, description, isNsfw, avatarUrl, isAdminOnly, null, isNews);
      hapticSuccess();
      showToast('👥 Груповий чат створено!');
      const data = await api.getGroups();
      setGroups(data.groups);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не вдалося створити групу');
    }
  };

  const handleRequestGroup = async (title: string, description: string, isNsfw: boolean, avatarUrl: string) => {
    try {
      await api.requestGroup(title, description, isNsfw, avatarUrl);
      hapticSuccess();
      showToast('📩 Запит на груповий чат надіслано модераторам!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не вдалося надіслати запит');
    }
  };

  const handleToggleBlock = async (userId: number) => {
    const res = await api.toggleBlock(userId);
    haptic('medium');
    showToast(res.is_blocked ? '🚫 Заблоковано (більше не з\'явиться у стрічці)' : 'Користувача розблоковано');
    refreshAll();
  };

  const handleSendResponse = async (message: string, kind: 'like' | 'response') => {
    if (!respondTarget) return;
    const targetApp = respondTarget;
    const targetId = targetApp.id;
    try {
      const res = await api.sendResponse(targetId, message, kind);
      hapticSuccess();
      setRespondTarget(null);
      setSelectedApp(null);
      setFeed((prev) => prev.filter((a) => a.id !== targetId));
      registerSwipe();
      if (res.super_match) {
        setSuperMatchData({
          peer: {
            display_name: targetApp.author?.display_name ?? 'Митець',
            avatar_url: targetApp.author?.avatar_url || '/artlink_logo.svg',
          },
          response: res.response,
        });
      } else {
        showToast(kind === 'like' ? '❤️ Лайк надіслано!' : '💜 Відгук надіслано! Повідомимо про метч.');
      }
      refreshNotifications();
      api.getContacts().then((d) => setContacts(d.contacts)).catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Помилка відгуку');
      setRespondTarget(null);
    }
  };

  const handleDecision = async (id: number, status: 'accepted' | 'rejected') => {
    const res = await api.updateResponse(id, status);
    hapticSuccess();
    if (status === 'accepted') {
      showToast('✨ Взаємний метч! Відкриваємо чат');
      setActiveChat(res.response);
    } else {
      showToast('Відгук відхилено');
    }
    refreshNotifications();
  };

  const handleReport = async (app: Application, reason: string) => {
    await api.reportApp(app.id, reason);
    showToast('Скаргу надіслано модераторам');
  };

  const handleApplyFilters = (next: FilterState) => {
    setFilters(next);
    setShowFilters(false);
    refreshAll(next);
  };

  const handleResetSkips = async () => {
    await api.resetSkips();
    refreshAll();
  };

  const handleUpdateProfile = async (data: Partial<User>) => {
    await api.updateMe(data);
    showToast('Профіль оновлено ✨');
    refreshAll();
  };

  const handleDeleteApp = async (id: number) => {
    await api.deleteApp(id);
    showToast('Заявку видалено');
    refreshAll();
  };

  return (
    <div className={`min-h-full w-full bg-[#1F1A2B] flex items-center justify-center sm:p-4 ${theme === 'dark' ? 'theme-dark' : ''}`}>
      {/* Mobile-frame container (full screen on mobile / Telegram Mini App, responsive frame on iPad/desktop) */}
      <div
        className="w-full h-dvh sm:h-[min(820px,100dvh)] sm:max-w-[430px] sm:rounded-[36px] sm:border-[6px] sm:border-[#342C47] sm:shadow-[0_24px_70px_rgba(0,0,0,0.55)] bg-[#FBF7F2] overflow-hidden flex flex-col"
        style={{ paddingBottom: 'var(--app-safe-bottom, 0px)' }}
      >
        {/* Dedicated Telegram Fullscreen Safe Area top bar so UI never overlaps status bar or Close/Menu pills */}
        <div
          className="shrink-0 bg-[#2B243A] w-full"
          style={{ height: 'var(--app-safe-top, 0px)' }}
        />

        <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {blockedError ? (
          <div className="flex-1 flex flex-col items-center justify-center bg-[#2B243A] text-[#FBF7F2] px-6 text-center gap-3">
            <div className="text-4xl">🚫</div>
            <h2 className="text-lg font-extrabold">Доступ обмежено</h2>
            <p className="text-sm text-white/75">{blockedError}</p>
          </div>
        ) : showOnboarding ? (
          <OnboardingScreen
            onStart={() => {
              localStorage.setItem('artlink_onboarded', '1');
              setShowOnboarding(false);
            }}
          />
        ) : !me && startupError ? (
          <div className="flex-1 flex flex-col items-center justify-center bg-[#2B243A] text-[#FBF7F2] px-6 text-center gap-3.5">
            <img src="/stickers/scary.svg" alt="MOKI" className="w-28 h-28 object-contain drop-shadow-[0_10px_25px_rgba(255,61,119,0.25)]" />
            <h2 className="text-base font-extrabold">Упс, щось пішло не так на вході</h2>
            <p className="text-xs text-white/75 leading-relaxed max-w-[290px]">
              {startupError.includes('Telegram')
                ? 'Схоже, застосунок відкрито як звичайне посилання. Запусти MOKI через кнопку в @mokiua_bot, або напиши сюди — ми допоможемо!'
                : 'Це наша технічна помилка, ти нічого не зламав(ла). Можливо, сервер якраз оновлюється або спрацював захист. Напиши сюди — ми миттєво все поправимо!'}
            </p>
            <div className="flex flex-col gap-2 w-full max-w-[230px] pt-1">
              {startupError.includes('Telegram') && (
                <button
                  type="button"
                  onClick={() => openTelegramChat('mokiua_bot')}
                  className="w-full py-2.5 rounded-full bg-[#6C53A8] hover:bg-[#5B4196] text-white font-extrabold text-xs shadow-md cursor-pointer"
                >
                  Відкрити @mokiua_bot
                </button>
              )}
              <button
                type="button"
                onClick={() => openTelegramChat('zloytorn')}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#FF3D77] to-[#FF6B4A] text-white font-extrabold text-xs shadow-md cursor-pointer"
              >
                Написати @zloytorn
              </button>
              <button
                type="button"
                onClick={() => {
                  setStartupError('');
                  refreshAll(filters);
                }}
                className="w-full py-2 rounded-full bg-white/10 hover:bg-white/15 text-white/90 font-bold text-xs cursor-pointer"
              >
                Спробувати ще раз
              </button>
            </div>
          </div>
        ) : !me ? (
          <div className="flex-1 flex flex-col items-center justify-center bg-[#2B243A] text-[#FBF7F2] gap-3">
            <img src="/moki_logo_big.svg" alt="MOKI" className="h-14 object-contain" />
            <div className="text-xs text-white/60">Завантаження спільноти...</div>
          </div>
        ) : (
          <>
            {(tab === 'feed' || tab === 'responses') && !birthdayDismissed && birthdaysToday.length > 0 && (
              <BirthdayBanner
                birthdays={birthdaysToday}
                currentUserId={me.user.id}
                onWish={async (userId) => {
                  const res = await api.wishBirthday(userId);
                  hapticSuccess();
                  setBirthdaysToday((prev) =>
                    prev.map((b) =>
                      b.id === userId ? { ...b, wished_by_me: true, wishes_count: res.wishes_count } : b
                    )
                  );
                  showToast('🎉 Привітання надіслано!');
                }}
                onOpenUserProfile={handleOpenUserProfile}
                onDismiss={() => {
                  setBirthdayDismissed(true);
                  if (birthdayTodayIso) {
                    localStorage.setItem(`moki_bday_dismissed_${birthdayTodayIso}`, '1');
                  }
                }}
              />
            )}

            {/* Active Tab Screen */}
            <div className="flex-1 min-h-0 overflow-hidden">
              {tab === 'feed' && (
                <FeedScreen
                  user={me.user}
                  applications={feed}
                  activeFiltersCount={activeFiltersCount}
                  activePoll={activePoll}
                  showPollCard={Boolean(
                    activePoll &&
                      !pollDismissed &&
                      (pollJustVoted || (activePoll.my_vote === null && (swipeCount >= 2 || feed.length === 0)))
                  )}
                  onVotePoll={handleVotePoll}
                  onDismissPoll={() => {
                    setPollDismissed(true);
                    setPollJustVoted(false);
                  }}
                  onOpenFilters={() => setShowFilters(true)}
                  onOpenProfile={(app) => setSelectedApp(app)}
                  onOpenUserProfile={handleOpenUserProfile}
                  onSkip={handleSkip}
                  canUndo={skippedHistory.length > 0}
                  onUndoSkip={handleUndoSkip}
                  onToggleFavorite={handleToggleFavorite}
                  onOpenWorkChat={handleOpenWorkChat}
                  onRespond={(app) => {
                    if (app.has_chat) {
                      setFeed((prev) => prev.filter((a) => a.id !== app.id));
                      registerSwipe();
                      haptic('light');
                      showToast('❤️ +1 лайк надіслано!');
                      api.sendResponse(app.id, '', 'like').catch(() => {});
                      return;
                    }
                    if (!me.user.is_admin && myApps.length === 0 && previewSwipes >= 5) {
                      setShowQuickWizard(true);
                      return;
                    }
                    setRespondTarget(app);
                  }}
                  onResetSkips={handleResetSkips}
                  onGoMyProfile={() => setTab('profile')}
                  onCreateApp={() => {
                    setInitialCreateCategory(null);
                    setTab('create');
                  }}
                  onCreateResume={() => {
                    setHomeMode('resumes');
                    setInitialCreateCategory('resume');
                    setTab('create');
                  }}
                  homeMode={homeMode}
                  onChangeHomeMode={setHomeMode}
                  onShareInvite={handleShareInvite}
                  onOpenFeedback={() => setShowFeedback(true)}
                />
              )}

              {tab === 'search' && (
                <SearchScreen
                  onSelectApp={(app) => setSelectedApp(app)}
                  onOpenFilters={() => setShowFilters(true)}
                  onOpenAstroart={() => {
                    haptic('medium');
                    setShowAstroart(true);
                  }}
                />
              )}

              {tab === 'create' && (
                <CreateAppScreen
                  key={initialCreateCategory ?? 'default-create'}
                  initialCategory={initialCreateCategory}
                  hasNonShowcaseApp={myApps.some((a) => a.category !== 'showcase' && a.category !== 'resume')}
                  isAdmin={me.user.is_admin}
                  onCancel={() => {
                    recordActionCancel();
                    const wasResume = initialCreateCategory === 'resume';
                    setInitialCreateCategory(null);
                    if (wasResume) setHomeMode('resumes');
                    setTab('feed');
                  }}
                  onCreated={(sentToMod) => {
                    resetActionCancel();
                    const wasResume = initialCreateCategory === 'resume';
                    hapticSuccess();
                    invalidateResumesCache();
                    setInitialCreateCategory(null);
                    showToast(sentToMod ? '⏳ Надіслано на премодерацію' : '🎨 Заявку опубліковано!');
                    if (wasResume) {
                      setHomeMode('resumes');
                      setTab('feed');
                    } else {
                      setTab('profile');
                    }
                    refreshAll();
                  }}
                />
              )}

              {tab === 'responses' && (
                <ResponsesScreen
                  currentUser={me.user}
                  incoming={responses.incoming}
                  outgoing={responses.outgoing}
                  groups={groups}
                  isAdmin={me.user.is_admin}
                  canAccessGroups={
                    me.user.is_admin ||
                    (me.user.age !== null &&
                      me.user.age >= 12 &&
                      me.user.bio.trim().length >= 3 &&
                      myApps.length > 0)
                  }
                  canRequestNsfw={me.user.is_admin || me.user.age === null || me.user.age >= 18}
                  onGoProfile={() => setTab('profile')}
                  onGoCreateApp={() => {
                    setInitialCreateCategory(null);
                    setTab('create');
                  }}
                  onDecision={handleDecision}
                  onWithdraw={async (id) => {
                    try {
                      await api.withdrawResponse(id);
                      setResponses((prev) => ({
                        ...prev,
                        outgoing: prev.outgoing.filter((r) => r.id !== id),
                      }));
                      haptic('light');
                      showToast('Відгук відкликано');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Не вдалося відкликати');
                    }
                  }}
                  onOpenUserProfile={handleOpenUserProfile}
                  onOpenChat={(resp) => {
                    setTopModal('chat');
                    setActiveChat(resp);
                  }}
                  onOpenGroup={(g) => setActiveGroup(g)}
                  onCreateGroup={handleCreateGroup}
                  onRequestGroup={handleRequestGroup}
                  onTogglePinChat={handleTogglePinChat}
                  onTogglePinGroup={async (groupId) => {
                    try {
                      const res = await api.togglePinGroup(groupId);
                      haptic('light');
                      showToast(res.is_pinned ? 'Групу закріплено зверху для всіх 📌' : 'Групу відкріплено');
                      const gRes = await api.getGroups();
                      setGroups(gRes.groups);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Не вдалося змінити закріплення');
                    }
                  }}
                  onToggleFavoriteGroup={async (groupId) => {
                    try {
                      const res = await api.toggleFavoriteGroup(groupId);
                      haptic('light');
                      showToast(res.is_favorite ? 'Групу додано в обрані ⭐' : 'Групу прибрано з обраних');
                      const gRes = await api.getGroups();
                      setGroups(gRes.groups);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Не вдалося оновити обрані');
                    }
                  }}
                />
              )}

              {tab === 'profile' && (
                <MyProfileScreen
                  me={me}
                  myApps={myApps}
                  contacts={contacts}
                  onUpdateProfile={handleUpdateProfile}
                  onEditApp={(app) => setEditingApp(app)}
                  onDeleteApp={handleDeleteApp}
                  onOpenMyApp={(app) => setSelectedApp(app)}
                  onOpenUserProfile={handleOpenUserProfile}
                  onToggleFriend={handleToggleFriend}
                  onToggleBlock={handleToggleBlock}
                  onOpenAdmin={() => setShowAdmin(true)}
                  onOpenSettings={() => setShowSettings(true)}
                  onOpenFeedback={() => setShowFeedback(true)}
                />
              )}
            </div>

            {/* Bottom Navigation Bar matching mockup */}
            <nav className="bg-white border-t border-[#EAE1D7] px-2 py-2 flex items-center justify-around shrink-0">
              <NavButton
                active={tab === 'feed'}
                icon={<Home className="w-5 h-5" />}
                label="Стрічка"
                onClick={() => {
                  haptic('light');
                  setTab('feed');
                }}
              />
              <NavButton
                active={tab === 'search'}
                icon={<Search className="w-5 h-5" />}
                label="Пошук"
                onClick={() => {
                  haptic('light');
                  setTab('search');
                }}
              />
              <NavButton
                active={tab === 'create'}
                icon={<PlusSquare className="w-6 h-6" />}
                label="Створити"
                onClick={() => {
                  haptic('light');
                  setTab('create');
                }}
              />
              <NavButton
                active={tab === 'responses'}
                icon={<MessageSquareHeart className="w-5 h-5" />}
                label="Спілкування"
                badge={(() => {
                  const seen = new Set<number>();
                  let visibleUnread = 0;
                  const allAccepted = [
                    ...responses.incoming.filter((r) => r.status === 'accepted').map((r) => ({ r, peerId: r.from_user_id })),
                    ...responses.outgoing.filter((r) => r.status === 'accepted').map((r) => ({ r, peerId: r.to_user_id })),
                  ].sort((a, b) => a.r.id - b.r.id);
                  for (const { r, peerId } of allAccepted) {
                    if (seen.has(peerId)) continue;
                    seen.add(peerId);
                    visibleUnread += r.unread_count ?? 0;
                  }
                  const pendingIn = responses.incoming.filter((r) => r.status === 'pending').length;
                  const groupUnread = groups.reduce((s, g) => s + (g.is_muted ? 0 : g.unread_count ?? 0), 0);
                  return pendingIn + visibleUnread + groupUnread;
                })()}
                onClick={() => {
                  haptic('light');
                  setTab('responses');
                }}
              />
              <NavButton
                active={tab === 'profile'}
                icon={<UserIcon className="w-5 h-5" />}
                label="Профіль"
                onClick={() => {
                  haptic('light');
                  setTab('profile');
                  api.getContacts().then((d) => setContacts(d.contacts)).catch(() => {});
                }}
              />
            </nav>

            {/* Overlays & Modals */}
            <AnimatePresence>
              {showFilters && (
                <FiltersModal
                  key="filters-modal"
                  initial={filters}
                  canShowNsfw={me.user.age === null || me.user.age >= 16}
                  onClose={() => {
                    recordActionCancel();
                    setShowFilters(false);
                  }}
                  onApply={(f) => {
                    resetActionCancel();
                    handleApplyFilters(f);
                  }}
                />
              )}

              {respondTarget && (
                <RespondModal
                  key="respond-modal"
                  application={respondTarget}
                  hasOwnApp={myApps.length > 0}
                  onClose={() => {
                    recordActionCancel();
                    setRespondTarget(null);
                  }}
                  onSubmit={async (app, msg) => {
                    resetActionCancel();
                    await handleSendResponse(app, msg);
                  }}
                  onGoCreateApp={() => {
                    setRespondTarget(null);
                    setSelectedApp(null);
                    setTab('create');
                  }}
                />
              )}

              {showAdmin && (
                <Suspense
                  key="admin-modal"
                  fallback={
                    <div className="absolute inset-0 z-50 bg-[#2B243A] flex items-center justify-center text-white/75 text-xs font-bold">
                      Завантаження адмін-панелі...
                    </div>
                  }
                >
                  <AdminPanelScreen
                    currentUser={me.user}
                    onRespondApp={(app) => setRespondTarget(app)}
                    onAdminDirectChat={handleAdminDirectChat}
                    onToggleFavorite={handleToggleFavorite}
                    onClose={() => {
                      setShowAdmin(false);
                      refreshAll();
                    }}
                  />
                </Suspense>
              )}

              {showSettings && (
                <SettingsModal
                  key="settings-modal"
                  user={me.user}
                  theme={theme}
                  snowEnabled={snowEnabled}
                  onChangeTheme={handleChangeTheme}
                  onToggleSnow={(next) => {
                    haptic('light');
                    setSnowEnabled(next);
                    localStorage.setItem('moki_snow_enabled', next ? '1' : '0');
                  }}
                  onUpdateUser={async (data) => {
                    resetActionCancel();
                    await handleUpdateProfile(data);
                  }}
                  onShareInvite={handleShareInvite}
                  onOpenFeedback={() => setShowFeedback(true)}
                  onClose={() => {
                    recordActionCancel();
                    setShowSettings(false);
                  }}
                />
              )}

              {showFeedback && (
                <FeedbackModal
                  key="feedback-modal"
                  onClose={() => {
                    recordActionCancel();
                    setShowFeedback(false);
                  }}
                  onSubmitted={() => {
                    resetActionCancel();
                    localStorage.setItem('moki_feedback_sent', '1');
                    setShowFeedback(false);
                    showToast('💖 Дякуємо за відгук!');
                  }}
                />
              )}

              {showInvite && (
                <InviteFriendsModal
                  key="invite-modal"
                  onShare={handleShareInvite}
                  onOpenFeedback={() => setShowFeedback(true)}
                  onClose={() => {
                    recordActionCancel();
                    setShowInvite(false);
                  }}
                />
              )}

              {showQuickWizard && myApps.length === 0 && !me.user.is_admin && (
                <QuickAppWizardModal
                  key="quick-app-wizard"
                  canPreview={previewSwipes < 5}
                  remainingPreview={Math.max(0, 5 - previewSwipes)}
                  onPreview={() => {
                    recordActionCancel();
                    setShowQuickWizard(false);
                  }}
                  onCreated={() => {
                    resetActionCancel();
                    setShowQuickWizard(false);
                    showToast('🎨 Базову анкету створено! Ласкаво просимо в MOKI');
                    refreshAll();
                  }}
                />
              )}

              {editingApp && (
                <div key="edit-app-modal" className="absolute inset-0 z-50 bg-[#FBF7F2]">
                  <CreateAppScreen
                    editingApp={editingApp}
                    onCancel={() => {
                      recordActionCancel();
                      setEditingApp(null);
                    }}
                    onCreated={() => {
                      resetActionCancel();
                      hapticSuccess();
                      invalidateResumesCache();
                      setEditingApp(null);
                      showToast('✨ Заявку оновлено!');
                      refreshAll();
                    }}
                  />
                </div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {activeChat && (
                <ChatModal
                  key={`chat-${activeChat.id}`}
                  response={activeChat}
                  currentUser={me.user}
                  zClass={topModal === 'chat' ? 'z-[60]' : 'z-50'}
                  onClose={() => {
                    setActiveChat(null);
                    if (selectedApp) setTopModal('profile');
                    refreshNotifications();
                  }}
                  onOpenUserProfile={handleOpenUserProfile}
                />
              )}
            </AnimatePresence>

            <AnimatePresence>
              {activeGroup && (
                <GroupChatModal
                  key={`group-${activeGroup.id}`}
                  group={activeGroup}
                  currentUserId={me.user.id}
                  isAdmin={me.user.is_admin}
                  onClose={() => {
                    setActiveGroup(null);
                    refreshNotifications();
                  }}
                  onOpenUserProfile={handleOpenUserProfile}
                  onLeftOrClosed={() => {
                    setActiveGroup(null);
                    refreshAll();
                  }}
                />
              )}
            </AnimatePresence>

            <AnimatePresence>
              {selectedApp && (
                <ProfileDetailModal
                  key={`profile-${selectedApp.id}-${selectedApp.user_id}`}
                  application={selectedApp}
                  isOwn={selectedApp.user_id === me.user.id || (topModal === 'profile' && Boolean(activeChat))}
                  isSelf={selectedApp.user_id === me.user.id}
                  canModerate={me.user.is_admin}
                  zClass={topModal === 'profile' ? 'z-[60]' : 'z-50'}
                  onAdminUpdated={() => refreshAll()}
                  onOpenUserProfile={handleOpenUserProfile}
                  onOpenChat={handleOpenChatWithUser}
                  onOpenWorkChat={handleOpenWorkChat}
                  onAdminDirectChat={handleAdminDirectChat}
                  onClose={() => {
                    setSelectedApp(null);
                    if (activeChat) setTopModal('chat');
                  }}
                  onRespond={(app) => setRespondTarget(app)}
                  onToggleFavorite={handleToggleFavorite}
                  onReport={handleReport}
                />
              )}
            </AnimatePresence>
          </>
        )}

        {/* Super Match celebration overlay */}
        <AnimatePresence>
          {me && superMatchData && (
            <SuperMatchOverlay
              key="super-match-overlay"
              me={me.user}
              peer={superMatchData.peer}
              matchResponse={superMatchData.response}
              onOpenChat={(resp) => {
                setSuperMatchData(null);
                if (resp.id > 0) {
                  setTopModal('chat');
                  setActiveChat(resp);
                }
              }}
              onClose={() => setSuperMatchData(null)}
            />
          )}
        </AnimatePresence>

        {/* Secret Arcade Minigame: Astroart */}
        <AnimatePresence>
          {me && showAstroart && (
            <Suspense
              key="astroart-modal"
              fallback={
                <div className="absolute inset-0 z-[80] bg-[#1F1A2B] flex items-center justify-center text-[#FF5C77] text-xs font-extrabold">
                  Завантаження Астроарт...
                </div>
              }
            >
              <AstroartModal onClose={() => setShowAstroart(false)} />
            </Suspense>
          )}
        </AnimatePresence>

        {/* Birthday celebration overlay (shown once on the user's birthday) */}
        <AnimatePresence>
          {me && showBirthdayOverlay && me.user.is_birthday_today && (
            <BirthdayCelebrationOverlay
              key="birthday-overlay"
              displayName={me.user.display_name}
              avatarUrl={me.user.avatar_url}
              onClose={() => {
                setShowBirthdayOverlay(false);
                if (birthdayTodayIso) {
                  localStorage.setItem(`moki_bday_seen_${birthdayTodayIso}`, '1');
                }
              }}
            />
          )}
        </AnimatePresence>

        {/* First-launch Community Rules Banner */}
        {me && !showOnboarding && showFirstRules && me.rules && (
          <div className="absolute inset-0 z-[80] bg-[#2B243A]/90 flex items-center justify-center p-4">
            <div className="w-full max-w-sm max-h-[82%] bg-[#FBF7F2] rounded-3xl p-5 shadow-2xl border border-[#EAE1D7] flex flex-col gap-3">
              <div className="text-center space-y-1">
                <div className="text-base font-extrabold text-[#2B243A]">📜 Правила спільноти MOKI</div>
                <p className="text-[11px] font-bold text-[#6F6680]">
                  Будь ласка, ознайомся перед початком спілкування
                </p>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto rounded-2xl bg-white border border-[#EAE1D7] p-3.5 text-xs text-[#4A415D] whitespace-pre-line leading-relaxed">
                {me.rules}
              </div>
              <button
                type="button"
                onClick={() => {
                  hapticSuccess();
                  try {
                    localStorage.setItem('moki_rules_accepted_v3', '1');
                  } catch {
                    // Ignore
                  }
                  setShowFirstRules(false);
                }}
                className="w-full py-3 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-sm shadow-sm cursor-pointer active:scale-[0.98] transition"
              >
                Ознайомився(-лась) і приймаю
              </button>
            </div>
          </div>
        )}

        {/* Daily Cover Art Splash for returning users */}
        {me && !showOnboarding && <DailySplashOverlay />}

        {/* Winter Snowfall Overlay */}
        {snowEnabled && <SnowOverlay theme={theme} />}

        {/* Ghost Pony Easter Egg (never appears in Admin Panel) */}
        {me && (
          <GhostPonyOverlay
            poniesCaught={me.user.ponies_caught ?? 0}
            lastPonyCaughtAt={me.user.last_pony_caught_at}
            disabled={showAdmin || showOnboarding}
            onCaught={(caught, lastCaughtAt, unlocked) => {
              hapticSuccess();
              setMe((prev) =>
                prev
                  ? {
                      ...prev,
                      user: {
                        ...prev.user,
                        ponies_caught: caught,
                        last_pony_caught_at: lastCaughtAt,
                      },
                    }
                  : prev
              );
              if (unlocked) {
                refreshAll();
              }
            }}
          />
        )}

        {/* Toast Notification */}
        {toast && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full bg-[#2B243A] text-[#FBF7F2] text-xs font-bold shadow-lg whitespace-nowrap">
            {toast}
          </div>
        )}
        </div>
      </div>
    </div>
  );
}

function NavButton({
  active,
  icon,
  label,
  badge,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`relative flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl transition cursor-pointer ${
        active ? 'text-[#6C53A8]' : 'text-[#9B91AD] hover:text-[#5E5470]'
      }`}
    >
      {icon}
      <span className="text-[10px] font-bold">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="absolute top-0 right-1.5 min-w-4 h-4 px-1 rounded-full bg-[#E47982] text-white text-[9px] font-extrabold flex items-center justify-center">
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  );
}

export default App;
