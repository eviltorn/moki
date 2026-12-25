import { getTelegramInitData } from './telegram';
import { prepareImageForUpload } from './imageCompress';
import type {
  AdminOverview,
  Application,
  AppResponse,
  ChatMessage,
  ContactItem,
  FilterState,
  GroupChat,
  GroupChatMember,
  GroupChatMessage,
  MePayload,
  User,
} from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'x-telegram-init-data': getTelegramInitData(),
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (!(init?.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`/api${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Помилка запиту (${res.status})`);
  }
  return data as T;
}

export const api = {
  getMe: () => request<MePayload>('/me'),
  updateMe: (payload: Partial<User>) =>
    request<{ user: User }>('/me', { method: 'PUT', body: JSON.stringify(payload) }),
  catchPony: () =>
    request<{
      ok: boolean;
      cooldown?: boolean;
      caught: number;
      target: number;
      unlocked: boolean;
      already_complete?: boolean;
      last_pony_caught_at: string;
    }>('/me/catch-pony', { method: 'POST' }),

  getFeed: (filters: FilterState) => {
    const params = new URLSearchParams();
    if (filters.categories.length) params.set('categories', filters.categories.join(','));
    if (filters.tags.length) params.set('tags', filters.tags.join(','));
    if (filters.experience && filters.experience !== 'Будь-який') params.set('experience', filters.experience);
    if (filters.timezone && filters.timezone !== 'Будь-який') params.set('timezone', filters.timezone);
    if (filters.gender && filters.gender !== 'all') params.set('gender', filters.gender);
    if (filters.activeOnly) params.set('active_only', 'true');
    if (filters.hideAi) params.set('hide_ai', 'true');
    if (filters.showNsfw) params.set('show_nsfw', 'true');
    if (filters.ageRange === '13-17') {
      params.set('age_min', '13');
      params.set('age_max', '17');
    } else if (filters.ageRange === '18+') {
      params.set('age_min', '18');
    } else if (filters.ageRange === '21+') {
      params.set('age_min', '21');
    }
    const qs = params.toString();
    return request<{ applications: Application[] }>(`/feed${qs ? `?${qs}` : ''}`);
  },
  resetSkips: () => request<{ ok: boolean }>('/feed/reset-skips', { method: 'POST' }),
  skipApp: (id: number) => request<{ ok: boolean }>(`/applications/${id}/skip`, { method: 'POST' }),
  unskipApp: (id: number) => request<{ ok: boolean }>(`/applications/${id}/skip`, { method: 'DELETE' }),

  searchApps: (q: string, category: string, tags: string[], offset = 0, limit = 30) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (category && category !== 'all') params.set('category', category);
    if (tags.length > 0) params.set('tags', tags.slice(0, 5).join(','));
    if (offset > 0) params.set('offset', String(offset));
    params.set('limit', String(limit));
    return request<{ applications: Application[]; total: number; has_more: boolean }>(`/search?${params.toString()}`);
  },

  getResumes: (q = '', software = '', openOnly = false) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (software) params.set('software', software);
    if (openOnly) params.set('open_only', 'true');
    const qs = params.toString();
    return request<{ resumes: Application[] }>(`/resumes${qs ? `?${qs}` : ''}`);
  },

  getMyApps: () => request<{ applications: Application[] }>('/applications/mine'),
  createApp: (payload: {
    category: string;
    title: string;
    description: string;
    tags: string[];
    details?: string[];
    artworks: string[];
    artwork_marks?: Record<string, ('ai' | 'reart' | 'study')[]>;
    is_ai?: boolean;
    ai_detected_reason?: string;
    age_rating?: 'all' | '16+' | '18+';
    rate_amount?: string;
    rate_currency?: 'UAH' | 'USD' | 'EUR';
    software?: string[];
    grades?: { name: string; duration: string; price: string; is_addon?: boolean }[];
    availability?: 'open' | 'queue' | 'closed';
  }) =>
    request<{ application: Application; sent_to_moderation?: boolean }>('/applications', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateApp: (
    id: number,
    payload: {
      title: string;
      description: string;
      tags: string[];
      details?: string[];
      artworks: string[];
      artwork_marks?: Record<string, ('ai' | 'reart' | 'study')[]>;
      is_ai?: boolean;
      rate_amount?: string;
      rate_currency?: 'UAH' | 'USD' | 'EUR';
      software?: string[];
      grades?: { name: string; duration: string; price: string; is_addon?: boolean }[];
      availability?: 'open' | 'queue' | 'closed';
    }
  ) =>
    request<{ application: Application }>(`/applications/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteApp: (id: number) => request<{ ok: boolean }>(`/applications/${id}`, { method: 'DELETE' }),

  getFavorites: () => request<{ applications: Application[] }>('/favorites'),
  toggleFavorite: (appId: number, targetUserId?: number) =>
    request<{ is_favorited: boolean }>(`/favorites/${appId}/toggle`, {
      method: 'POST',
      body: JSON.stringify(targetUserId ? { target_user_id: targetUserId } : {}),
    }),

  getResponses: () => request<{ incoming: AppResponse[]; outgoing: AppResponse[] }>('/responses'),
  sendResponse: (application_id: number, message: string, kind: 'like' | 'response' = 'response') =>
    request<{ response: AppResponse; already_matched?: boolean; super_match?: boolean }>('/responses', {
      method: 'POST',
      body: JSON.stringify({ application_id, message, kind }),
    }),
  updateResponse: (id: number, status: 'accepted' | 'rejected') =>
    request<{ response: AppResponse }>(`/responses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  withdrawResponse: (id: number) =>
    request<{ ok: boolean }>(`/responses/${id}`, {
      method: 'DELETE',
    }),

  // Minor In-App Chat
  getChatMessages: (responseId: number) =>
    request<{
      response: AppResponse;
      messages: ChatMessage[];
      peer_typing?: boolean;
      peer_last_read_msg_id?: number;
      pinned_msg_id?: number | null;
      pinned_msg_ids?: number[];
    }>(`/chats/${responseId}/messages`),
  pinChatMessage: (responseId: number, msg_id: number | null) =>
    request<{ pinned_msg_id: number | null; pinned_msg_ids: number[] }>(`/chats/${responseId}/pin`, {
      method: 'POST',
      body: JSON.stringify({ msg_id }),
    }),
  sendChatTyping: (responseId: number) =>
    request<{ ok: boolean }>(`/chats/${responseId}/typing`, { method: 'POST' }),
  sendChatMessage: (responseId: number, text: string, image_urls?: string | string[], reply_to_id?: number) =>
    request<{ message: ChatMessage }>(`/chats/${responseId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        text,
        image_url: typeof image_urls === 'string' ? image_urls : undefined,
        image_urls: Array.isArray(image_urls) ? image_urls : undefined,
        reply_to_id,
      }),
    }),
  editChatMessage: (responseId: number, msgId: number, text: string) =>
    request<{ message: ChatMessage }>(`/chats/${responseId}/messages/${msgId}`, {
      method: 'PATCH',
      body: JSON.stringify({ text }),
    }),
  shareTelegramInChat: (responseId: number) =>
    request<{ response: AppResponse }>(`/chats/${responseId}/share-telegram`, { method: 'POST' }),
  togglePinChat: (peerUserId: number) =>
    request<{ is_pinned: boolean }>(`/chats/${peerUserId}/pin-chat`, { method: 'POST' }),
  adminOpenDirectChat: (userId: number) =>
    request<{ response: AppResponse }>(`/admin/direct-chat/${userId}`, { method: 'POST' }),
  adminDeleteTechChat: (responseId: number) =>
    request<{ ok: boolean }>(`/admin/tech-chat/${responseId}`, { method: 'DELETE' }),
  openWorkChat: (resumeAppId: number) =>
    request<{ response: AppResponse }>(`/resumes/${resumeAppId}/work-chat`, { method: 'POST' }),

  // Group Chats
  getGroups: () => request<{ groups: GroupChat[] }>('/groups'),
  adminCreateGroup: (
    title: string,
    description: string,
    is_nsfw = false,
    avatar_url = '',
    is_admin_only = false,
    challenge_id?: number | null,
    is_news = false
  ) =>
    request<{ id: number }>('/admin/groups', {
      method: 'POST',
      body: JSON.stringify({ title, description, is_nsfw, avatar_url, is_admin_only, challenge_id: challenge_id ?? null, is_news }),
    }),
  requestGroup: (title: string, description: string, is_nsfw = false, avatar_url = '') =>
    request<{ id: number; status: string }>('/groups/request', {
      method: 'POST',
      body: JSON.stringify({ title, description, is_nsfw, avatar_url }),
    }),
  adminGetGroupRequests: () => request<{ requests: GroupChat[] }>('/admin/group-requests'),
  adminDecideGroupRequest: (id: number, action: 'approve' | 'reject', is_nsfw?: boolean) =>
    request<{ ok: boolean; status: string }>(`/admin/group-requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action, is_nsfw }),
    }),
  adminCloseGroup: (groupId: number) =>
    request<{ ok: boolean }>(`/admin/groups/${groupId}`, { method: 'DELETE' }),
  joinGroup: (groupId: number) =>
    request<{ ok: boolean }>(`/groups/${groupId}/join`, { method: 'POST' }),
  leaveGroup: (groupId: number) =>
    request<{ ok: boolean }>(`/groups/${groupId}/leave`, { method: 'POST' }),
  toggleGroupMute: (groupId: number) =>
    request<{ is_muted: boolean }>(`/groups/${groupId}/mute`, { method: 'POST' }),
  togglePinGroup: (groupId: number) =>
    request<{ is_pinned: boolean }>(`/groups/${groupId}/pin`, { method: 'POST' }),
  toggleFavoriteGroup: (groupId: number) =>
    request<{ is_favorite: boolean }>(`/groups/${groupId}/favorite`, { method: 'POST' }),
  getGroupMessages: (groupId: number) =>
    request<{
      group: {
        id: number;
        title: string;
        description: string;
        is_news?: boolean;
        pinned_msg_id?: number | null;
        pinned_msg_ids?: number[];
        member_count: number;
        message_count?: number;
      };
      members: GroupChatMember[];
      typing_users?: { id: number; name: string }[];
      max_other_read_msg_id?: number;
      messages: GroupChatMessage[];
    }>(`/groups/${groupId}/messages`),
  pinGroupMessage: (groupId: number, msg_id: number | null) =>
    request<{ pinned_msg_id: number | null; pinned_msg_ids: number[] }>(`/groups/${groupId}/pin-message`, {
      method: 'POST',
      body: JSON.stringify({ msg_id }),
    }),
  setMySkin: (skin_id: string) =>
    request<{ active_skin: string }>('/me/skin', {
      method: 'POST',
      body: JSON.stringify({ skin_id }),
    }),
  sendGroupTyping: (groupId: number) =>
    request<{ ok: boolean }>(`/groups/${groupId}/typing`, { method: 'POST' }),
  sendGroupMessage: (
    groupId: number,
    text: string,
    image_urls?: string | string[],
    reply_to_id?: number | null,
    voice?: { url: string; duration: number }
  ) =>
    request<{ message: GroupChatMessage }>(`/groups/${groupId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        text,
        image_url: typeof image_urls === 'string' ? image_urls : undefined,
        image_urls: Array.isArray(image_urls) ? image_urls : undefined,
        reply_to_id: reply_to_id ?? null,
        voice_url: voice?.url,
        voice_duration: voice?.duration,
      }),
    }),
  editGroupMessage: (groupId: number, msgId: number, text: string) =>
    request<{ message: GroupChatMessage }>(`/groups/${groupId}/messages/${msgId}`, {
      method: 'PATCH',
      body: JSON.stringify({ text }),
    }),
  deleteGroupMessage: (groupId: number, msgId: number) =>
    request<{ ok: boolean }>(`/groups/${groupId}/messages/${msgId}`, { method: 'DELETE' }),
  reactToGroupMessage: (groupId: number, msgId: number, emoji: string) =>
    request<{ reactions: Record<string, string> }>(`/groups/${groupId}/messages/${msgId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),
  reactToChatMessage: (responseId: number, msgId: number, emoji: string) =>
    request<{ reactions: Record<string, string> }>(`/chats/${responseId}/messages/${msgId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),

  reportApp: (application_id: number, reason: string) =>
    request<{ ok: boolean }>('/reports', {
      method: 'POST',
      body: JSON.stringify({ application_id, reason }),
    }),

  sendFeedback: (payload: {
    functionality: number;
    usability: number;
    usefulness: number;
    performance: number;
    mood: number;
    reasons: string[];
    comment: string;
    screenshots: string[];
  }) =>
    request<{ ok: boolean }>('/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getUserProfile: (id: number) =>
    request<{ user: User; application: Application; applications?: Application[] }>(`/users/${id}/profile`),

  getContacts: () => request<{ contacts: ContactItem[] }>('/contacts'),
  toggleFriend: (targetId: number) =>
    request<{ is_friend: boolean }>(`/contacts/${targetId}/toggle-friend`, { method: 'POST' }),
  toggleBlock: (targetId: number) =>
    request<{ is_blocked: boolean }>(`/contacts/${targetId}/toggle-block`, { method: 'POST' }),

  uploadImage: async (file: File, allowVideo = false): Promise<{ url: string; is_ai_suspected: boolean; ai_reason: string }> => {
    const readyFile = await prepareImageForUpload(file);
    const fd = new FormData();
    fd.append('file', readyFile);
    return request<{ url: string; is_ai_suspected: boolean; ai_reason: string }>(allowVideo ? '/upload?video=1' : '/upload', {
      method: 'POST',
      body: fd,
    });
  },
  uploadVoice: async (blob: Blob, filename = 'voice.webm'): Promise<{ url: string }> => {
    const fd = new FormData();
    fd.append('file', new File([blob], filename, { type: blob.type || 'audio/webm' }));
    return request<{ url: string }>('/upload-voice', {
      method: 'POST',
      body: fd,
    });
  },

  // Admin
  getAdminOverview: () => request<AdminOverview>('/admin/overview'),
  moderateApp: (id: number, decision: 'approve' | 'reject') =>
    request<{ ok: boolean }>(`/admin/applications/${id}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
  updateAppFlags: (
    id: number,
    flags: {
      is_ai?: boolean;
      age_rating?: 'all' | '16+' | '18+';
      remove_artwork_index?: number;
      delete_app?: boolean;
      revision_note?: string;
    }
  ) =>
    request<{ ok: boolean; deleted?: boolean; sent_to_revision?: boolean }>(`/admin/applications/${id}/flags`, {
      method: 'POST',
      body: JSON.stringify(flags),
    }),
  resolveReport: (id: number, action: 'remove_app' | 'dismiss') =>
    request<{ ok: boolean }>(`/admin/reports/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  updateReportStatus: (id: number, status: 'new' | 'reviewed' | 'resolved') =>
    request<{ ok: boolean; mod_status: 'new' | 'reviewed' | 'resolved'; handled_by: string }>(
      `/admin/reports/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    ),
  updateFeedbackStatus: (id: number, status: 'new' | 'reviewed' | 'resolved') =>
    request<{ ok: boolean; mod_status: 'new' | 'reviewed' | 'resolved'; handled_by: string }>(
      `/admin/feedback/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    ),
  toggleBanUser: (id: number) =>
    request<{ is_banned: boolean }>(`/admin/users/${id}/toggle-ban`, { method: 'POST' }),
  setUserRole: (id: number, role: 'moderator' | 'user') =>
    request<{ role: 'moderator' | 'user' }>(`/admin/users/${id}/role`, {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
  updateAdminSettings: (payload: { rules?: string; faq?: string; premoderation?: boolean }) =>
    request<{ ok: boolean }>('/admin/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  markFeedbackRead: () => request<{ ok: boolean }>('/admin/feedback/mark-read', { method: 'POST' }),

  // Art Challenges
  getChallenges: () => request<{ challenges: import('./types').ArtChallenge[] }>('/challenges'),
  createChallenge: (data: {
    type?: 'contest' | 'daily';
    is_blind?: boolean;
    title: string;
    description: string;
    theme_tag?: string;
    cover_url?: string;
    cover_meta?: string;
    reference_url?: string;
    ends_at?: string;
  }) => request<{ id: number }>('/challenges', { method: 'POST', body: JSON.stringify(data) }),
  updateChallenge: (
    id: number,
    data: {
      is_blind?: boolean;
      title: string;
      description: string;
      theme_tag?: string;
      cover_url?: string;
      cover_meta?: string;
      reference_url?: string;
      ends_at?: string;
    }
  ) => request<{ ok: boolean }>(`/challenges/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  createChallengePrompt: (
    challengeId: number,
    data: { title?: string; description?: string; reference_urls?: string[] }
  ) =>
    request<{ id: number; prompt_number: number }>(`/challenges/${challengeId}/prompts`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  setChallengePhase: (id: number, phase: 'submissions' | 'voting' | 'finished') =>
    request<{ ok: boolean; phase: string; status: string }>(`/challenges/${id}/phase`, {
      method: 'POST',
      body: JSON.stringify({ phase }),
    }),
  updateChallengeStatus: (id: number, status: 'active' | 'finished' | 'deleted') =>
    request<{ ok: boolean }>(`/challenges/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  getChallengeDetail: (id: number) =>
    request<{
      challenge: import('./types').ArtChallenge;
      entries: import('./types').ChallengeEntry[];
      prompts: import('./types').ChallengePrompt[];
    }>(`/challenges/${id}`),
  submitChallengeEntry: (challengeId: number, image_url: string, caption: string, prompt_id?: number | null) =>
    request<{ id: number; updated?: boolean }>(`/challenges/${challengeId}/entries`, {
      method: 'POST',
      body: JSON.stringify({ image_url, caption, prompt_id: prompt_id ?? null }),
    }),
  deleteChallengeEntry: (challengeId: number, entryId: number) =>
    request<{ ok: boolean }>(`/challenges/${challengeId}/entries/${entryId}`, { method: 'DELETE' }),
  toggleChallengeVote: (entryId: number) =>
    request<{ is_voted: boolean; votes_count: number }>(`/challenges/entries/${entryId}/vote`, {
      method: 'POST',
    }),

  // Achievements & Badges
  getAchievements: () =>
    request<{
      achievements: import('./types').AchievementItem[];
      visit_streak: number;
      max_streak: number;
      unlocked_count: number;
      total_count: number;
    }>('/achievements'),
  getUserAchievements: (userId: number) =>
    request<{
      unlocked: import('./types').AchievementItem[];
      pinned: import('./types').AchievementItem[];
      intentionally_empty?: boolean;
    }>(`/users/${userId}/achievements`),
  updatePinnedBadges: (badges: string[]) =>
    request<{
      pinned_badges: string[];
      badge_changes_count?: number;
      rainbow_unlocked?: boolean;
      gray_cardinal_unlocked?: boolean;
    }>('/me/pinned-badges', {
      method: 'PUT',
      body: JSON.stringify({ badges }),
    }),
  triggerAchievement: (id: 'indecisive' | 'witching_hour' | 'disco' | 'matrix') =>
    request<{
      ok: boolean;
      newly_unlocked: boolean;
      title: string;
      progress?: number;
      target?: number;
      alchemist_unlocked?: boolean;
    }>('/achievements/trigger', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  infectVirus: (sourceUserId: number) =>
    request<{
      ok: boolean;
      infected: boolean;
      already_had?: boolean;
      title?: string;
    }>('/achievements/infect-virus', {
      method: 'POST',
      body: JSON.stringify({ source_user_id: sourceUserId }),
    }),
  trackEvent: (event: 'read_news' | 'read_rules') =>
    request<{ ok: boolean }>('/me/track-event', {
      method: 'POST',
      body: JSON.stringify({ event }),
    }),
  togglePatronUser: (id: number) =>
    request<{ is_patron: boolean }>(`/admin/users/${id}/toggle-patron`, { method: 'POST' }),
  toggleUserAward: (id: number, award: 'patron' | 'bug_hunter' | 'idea_maker' | 'verified') =>
    request<{ awarded: boolean }>(`/admin/users/${id}/toggle-award`, {
      method: 'POST',
      body: JSON.stringify({ award }),
    }),
  setAdminUserPremium: (id: number, mode: '+7' | '+30' | 'forever' | 'revoke') =>
    request<{ premium_until: string | null; is_verified: boolean; is_premium_active: boolean }>(
      `/admin/users/${id}/premium`,
      {
        method: 'POST',
        body: JSON.stringify({ mode }),
      }
    ),

  // Community Polls
  getAstroartLeaderboard: () =>
    request<{
      leaders: { rank: number; user_id: number; display_name: string; score: number }[];
      me: { rank: number | null; display_name: string; score: number; achievement_unlocked: boolean; reward_tier: number };
    }>('/astroart/leaderboard'),
  submitAstroartScore: (score: number, duration_sec: number, claimed_tier = 0) =>
    request<{
      best_score: number;
      is_new_record: boolean;
      reward_tier: number;
      newly_unlocked_tier: number;
      achievement_unlocked: boolean;
      achievement_unlocked_now: boolean;
      leaders: { rank: number; user_id: number; display_name: string; score: number }[];
      me: { rank: number | null; display_name: string; score: number; achievement_unlocked: boolean; reward_tier: number };
    }>('/astroart/score', {
      method: 'POST',
      body: JSON.stringify({ score, duration_sec, claimed_tier }),
    }),
  getBirthdaysToday: () =>
    request<{ birthdays: import('./types').BirthdayPerson[]; today: string }>('/birthdays/today'),
  wishBirthday: (userId: number) =>
    request<{ wished: boolean; wishes_count: number }>(`/birthdays/${userId}/wish`, { method: 'POST' }),
  setAdminUserBirthday: (id: number, birthday: string) =>
    request<{ birthday: string; is_birthday_today: boolean }>(`/admin/users/${id}/birthday`, {
      method: 'POST',
      body: JSON.stringify({ birthday }),
    }),
  getActivePoll: () => request<{ poll: import('./types').CommunityPoll | null }>('/polls/active'),
  votePoll: (id: number, option_index: number) =>
    request<{ poll: import('./types').CommunityPoll }>(`/polls/${id}/vote`, {
      method: 'POST',
      body: JSON.stringify({ option_index }),
    }),
  createAdminPoll: (question: string, options: string[]) =>
    request<{ id: number }>('/admin/polls', {
      method: 'POST',
      body: JSON.stringify({ question, options }),
    }),
  toggleAdminPoll: (id: number) =>
    request<{ is_active: boolean }>(`/admin/polls/${id}/toggle`, { method: 'POST' }),
  deleteAdminPoll: (id: number) =>
    request<{ ok: boolean }>(`/admin/polls/${id}`, { method: 'DELETE' }),
  getAdminChatAudit: () =>
    request<{
      chats: {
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
      }[];
    }>('/admin/chat-audit'),
  getAdminChatMessages: (responseId: number) =>
    request<{
      messages: { id: number; sender_id: number; sender_name: string; text: string; image_urls?: string[]; created_at: string }[];
    }>(`/admin/chat-audit/${responseId}`),
  getAdminStorage: () =>
    request<{
      stats: {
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
      };
    }>('/admin/storage'),
  optimizeAdminStorage: () =>
    request<{
      deleted_orphans: number;
      freed_orphan_bytes: number;
      compressed_images: number;
      freed_compress_bytes: number;
      total_freed_bytes: number;
      stats: {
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
      };
    }>('/admin/storage/optimize', { method: 'POST' }),
  toggleAdminLinksBan: (userId: number) =>
    request<{ links_blocked: boolean }>(`/admin/users/${userId}/toggle-links-ban`, { method: 'POST' }),
  getPatchNotes: () =>
    request<{
      notes: { version: string; date: string; title: string; items: string[] }[] | null;
    }>('/patch-notes'),
  saveAdminPatchNotes: (notes: { version: string; date: string; title?: string; items: string[] }[]) =>
    request<{
      notes: { version: string; date: string; title: string; items: string[] }[];
    }>('/admin/patch-notes', { method: 'PUT', body: JSON.stringify({ notes }) }),
  getCustomStickers: () =>
    request<{
      packs: { id: string; name: string }[];
      stickers: { id: string; url: string; label: string; pack_id?: string }[];
    }>('/stickers'),
  createAdminStickerPack: (name: string) =>
    request<{ pack: { id: string; name: string }; packs: { id: string; name: string }[] }>('/admin/sticker-packs', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteAdminStickerPack: (id: string) =>
    request<{ packs: { id: string; name: string }[] }>(`/admin/sticker-packs/${id}`, {
      method: 'DELETE',
    }),
  uploadAdminSticker: async (file: File, label: string, packId = 'moki_classic') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('label', label);
    fd.append('pack_id', packId);
    return request<{
      sticker: { id: string; url: string; label: string; pack_id?: string };
      stickers: { id: string; url: string; label: string; pack_id?: string }[];
    }>('/admin/stickers', { method: 'POST', body: fd });
  },
  deleteAdminSticker: (id: string) =>
    request<{ stickers: { id: string; url: string; label: string }[] }>(`/admin/stickers/${id}`, {
      method: 'DELETE',
    }),
  getOnboardingArts: () =>
    request<{ items: { id: string; url: string; author: string }[] }>('/onboarding-art'),
  uploadAdminOnboardingArt: (file: File, author: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('author', author);
    return request<{
      item: { id: string; url: string; author: string };
      items: { id: string; url: string; author: string }[];
    }>('/admin/onboarding-art', { method: 'POST', body: fd });
  },
  deleteAdminOnboardingArt: (id: string) =>
    request<{ items: { id: string; url: string; author: string }[] }>(`/admin/onboarding-art/${id}`, {
      method: 'DELETE',
    }),
  getFundProgress: () =>
    request<{
      fund_current: number;
      fund_goal: number;
      fund_goal_text?: string;
      fund_tiers?: { amount: number; desc: string }[];
    }>('/fund-progress'),
  updateAdminFundProgress: (payload: {
    fund_current: number;
    fund_goal: number;
    fund_goal_text?: string;
    fund_tiers?: { amount: number; desc: string }[];
  }) =>
    request<{
      fund_current: number;
      fund_goal: number;
      fund_goal_text?: string;
      fund_tiers?: { amount: number; desc: string }[];
    }>('/admin/fund-progress', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAdminBroadcastPreview: () =>
    request<{ recipients_count: number; blocked_count: number; bot_running: boolean }>('/admin/broadcast/preview'),
  sendAdminBroadcast: (text: string, button_text?: string) =>
    request<{
      total: number;
      sent: number;
      blocked: number;
      failed: number;
      skipped: number;
      bot_running: boolean;
    }>('/admin/broadcast', {
      method: 'POST',
      body: JSON.stringify({ text, button_text }),
    }),
  getBlogs: (params?: { filter?: 'all' | 'following' | 'mine'; tag?: string; author_id?: number; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.filter) qs.set('filter', params.filter);
    if (params?.tag) qs.set('tag', params.tag);
    if (params?.author_id) qs.set('author_id', String(params.author_id));
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ posts: import('./types').BlogPost[] }>(`/blogs${suffix}`);
  },
  getBlogPost: (id: number) =>
    request<{
      post: import('./types').BlogPost;
      comments: import('./types').BlogComment[];
      more_from_author: import('./types').BlogPost[];
      author_stats: { posts: number; reactions: number; comments: number; followers: number };
    }>(`/blogs/${id}`),
  createBlogPost: (data: { title: string; content: string; tag: string; images?: File[] }) => {
    if (data.images && data.images.length > 0) {
      const fd = new FormData();
      fd.append('title', data.title);
      fd.append('content', data.content);
      fd.append('tag', data.tag);
      for (const f of data.images.slice(0, 4)) {
        fd.append('images', f);
      }
      return request<{ post: import('./types').BlogPost }>('/blogs', { method: 'POST', body: fd });
    }
    return request<{ post: import('./types').BlogPost }>('/blogs', {
      method: 'POST',
      body: JSON.stringify({ title: data.title, content: data.content, tag: data.tag }),
    });
  },
  updateBlogPost: (
    id: number,
    data: { title: string; content: string; tag: string; existing_images?: string[]; new_images?: File[] }
  ) => {
    if (data.existing_images !== undefined || (data.new_images && data.new_images.length > 0)) {
      const fd = new FormData();
      fd.append('title', data.title);
      fd.append('content', data.content);
      fd.append('tag', data.tag);
      fd.append('existing_images', JSON.stringify(data.existing_images ?? []));
      for (const f of (data.new_images ?? []).slice(0, 4)) {
        fd.append('images', f);
      }
      return request<{ post: import('./types').BlogPost }>(`/blogs/${id}`, { method: 'PUT', body: fd });
    }
    return request<{ post: import('./types').BlogPost }>(`/blogs/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ title: data.title, content: data.content, tag: data.tag }),
    });
  },
  deleteBlogPost: (id: number) =>
    request<{ ok: boolean }>(`/blogs/${id}`, { method: 'DELETE' }),
  reactBlogPost: (id: number, emoji: string) =>
    request<{ reactions: { emoji: string; count: number; reacted: boolean }[] }>(`/blogs/${id}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),
  commentBlogPost: (id: number, text: string, replyToId?: number | null) =>
    request<{ comment: import('./types').BlogComment }>(`/blogs/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text, reply_to_id: replyToId ?? null }),
    }),
  reactBlogComment: (postId: number, commentId: number, emoji: string) =>
    request<{ reactions: { emoji: string; count: number; reacted: boolean }[] }>(
      `/blogs/${postId}/comments/${commentId}/react`,
      {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      }
    ),
  deleteBlogComment: (postId: number, commentId: number) =>
    request<{ ok: boolean }>(`/blogs/${postId}/comments/${commentId}`, { method: 'DELETE' }),
  toggleFollowUser: (userId: number) =>
    request<{ following: boolean; followers_count: number }>(`/users/${userId}/follow`, {
      method: 'POST',
    }),
  getUserFollows: (userId: number) =>
    request<{
      followers: import('./types').FollowUser[];
      following: import('./types').FollowUser[];
      followers_count: number;
      following_count: number;
      is_following: boolean;
    }>(`/users/${userId}/follows`),
};
