export type AppCategory = 'art_friend' | 'collab' | 'team' | 'join_project' | 'showcase' | 'resume';
export type ResumeAvailability = 'open' | 'queue' | 'closed';

export interface ResumeGrade {
  name: string;
  duration: string;
  price: string;
  is_addon?: boolean;
}
export type AppStatus = 'pending' | 'active' | 'rejected' | 'archived' | 'revision';
export type ResponseStatus = 'pending' | 'accepted' | 'rejected';
export type GenderOption = 'unspecified' | 'female' | 'male' | 'nonbinary' | 'other';
export type AgeRating = 'all' | '16+' | '18+';
export type UserRole = 'user' | 'moderator' | 'owner';

export interface BadgePreview {
  id: string;
  title: string;
  badge_icon: string;
}

export interface User {
  id: number;
  telegram_id: string;
  username: string;
  display_name: string;
  age: number | null;
  initial_age?: number | null;
  gender: GenderOption;
  show_nsfw: boolean;
  notifications_enabled: boolean;
  group_notifications_enabled?: boolean;
  notify_news?: boolean;
  bot_blocked?: boolean;
  bio: string;
  avatar_url: string;
  cover_url: string;
  tags: string[];
  experience: string;
  timezone: string;
  portfolio_url: string;
  is_online: boolean;
  role: UserRole;
  is_admin: boolean;
  is_banned: boolean;
  apps_count?: number;
  visit_streak?: number;
  max_streak?: number;
  is_patron?: boolean;
  is_bug_hunter?: boolean;
  is_idea_maker?: boolean;
  is_verified?: boolean;
  premium_until?: string | null;
  is_premium_active?: boolean;
  links_blocked?: boolean;
  last_active_at?: string;
  active_skin?: string;
  profile_link?: string;
  birthday?: string;
  country?: string;
  city?: string;
  is_birthday_today?: boolean;
  visited_new_year?: boolean;
  ponies_caught?: number;
  last_pony_caught_at?: string;
  pinned_badges?: string[];
  likes_received?: number;
  display_badges?: BadgePreview[];
  ach_gray_cardinal?: boolean;
  ach_indecisive?: boolean;
  ach_witching_hour?: boolean;
  ach_disco?: boolean;
  ach_matrix?: boolean;
  matrix_glitches?: number;
  ach_virus?: boolean;
  ach_super_match?: boolean;
  ach_astroart?: boolean;
  astroart_tier?: number;
  badge_changes_count?: number;
  created_at: string;
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  category: 'start' | 'social' | 'challenges' | 'streak' | 'special';
  icon: string;
  badge_icon: string;
  current: number;
  target: number;
  unlocked: boolean;
  pinned: boolean;
  pinnable?: boolean;
  secret?: boolean;
}

export interface ContactItem {
  user: User;
  application: Application | null;
  is_friend: boolean;
  is_blocked: boolean;
  is_matched: boolean;
  is_favorited?: boolean;
  is_liked: boolean;
  is_skipped: boolean;
}

export interface Application {
  id: number;
  user_id: number;
  category: AppCategory;
  title: string;
  description: string;
  tags: string[];
  details?: string[];
  artworks: string[];
  artwork_marks?: Record<string, ('ai' | 'reart' | 'study')[]>;
  is_ai: boolean;
  ai_detected_reason: string;
  age_rating: AgeRating;
  rate_amount?: string;
  rate_currency?: 'UAH' | 'USD' | 'EUR';
  software?: string[];
  grades?: ResumeGrade[];
  availability?: ResumeAvailability;
  promoted_until?: string;
  status: AppStatus;
  moderation_note?: string;
  created_at: string;
  author?: User;
  is_favorited?: boolean;
  has_chat?: boolean;
  is_friend?: boolean;
}

export interface AppResponse {
  id: number;
  application_id: number;
  from_user_id: number;
  to_user_id: number;
  kind: 'like' | 'response';
  message: string;
  status: ResponseStatus;
  from_shared_tg: boolean;
  to_shared_tg: boolean;
  unread_count?: number;
  last_message?: string;
  last_message_at?: string;
  is_pinned?: boolean;
  is_tech?: boolean;
  is_work?: boolean;
  created_at: string;
  from_user?: User;
  to_user?: User;
  application?: Application;
}

export interface ChatMessage {
  id: number;
  response_id: number;
  sender_id: number;
  text: string;
  image_url?: string;
  image_urls?: string[];
  voice_url?: string;
  voice_duration?: number;
  edited_at?: string;
  reactions?: Record<string, string>;
  reply_to_id?: number | null;
  reply_to?: {
    id: number;
    sender_id: number;
    sender_name: string;
    text: string;
    image_url?: string;
  } | null;
  created_at: string;
}

export interface GroupChat {
  id: number;
  title: string;
  description: string;
  challenge_id: number | null;
  creator_id: number;
  creator_name?: string;
  creator_avatar?: string;
  is_closed: boolean;
  is_nsfw?: boolean;
  is_admin_only?: boolean;
  is_news?: boolean;
  pinned_msg_id?: number | null;
  avatar_url?: string;
  status?: 'pending' | 'active' | 'rejected';
  member_count: number;
  message_count?: number;
  is_member: boolean;
  is_muted?: boolean;
  is_pinned?: boolean;
  is_favorite?: boolean;
  unread_count: number;
  last_message: string;
  last_message_at: string;
  created_at: string;
}

export interface GroupChatMember {
  id: number;
  display_name: string;
  avatar_url: string;
  is_online: boolean;
  is_typing?: boolean;
  is_admin: boolean;
  is_verified?: boolean;
  active_skin?: string;
}

export interface GroupChatMessage {
  id: number;
  group_id: number;
  sender_id: number;
  sender_name: string;
  sender_avatar: string;
  sender_is_admin: boolean;
  sender_verified?: boolean;
  sender_active_skin?: string;
  text: string;
  image_url?: string;
  image_urls?: string[];
  voice_url?: string;
  voice_duration?: number;
  edited_at?: string;
  reactions?: Record<string, string>;
  reply_to_id?: number | null;
  reply_to?: {
    id: number;
    sender_name: string;
    sender_avatar: string;
    text: string;
  } | null;
  created_at: string;
}

export interface MePayload {
  user: User;
  stats: {
    incoming_pending: number;
    unread_messages?: number;
    responses: number;
    favorites: number;
    collaborations: number;
  };
  rules: string;
  faq?: string;
}

export interface FilterState {
  categories: AppCategory[];
  tags: string[];
  experience: string;
  timezone: string;
  gender: 'all' | GenderOption;
  ageRange: 'all' | '13-17' | '18+' | '21+';
  activeOnly: boolean;
  hideAi: boolean;
  showNsfw: boolean;
}

export interface AdminOverview {
  pending_applications: Application[];
  reports: {
    id: number;
    reporter_id: number;
    application_id: number;
    reason: string;
    status: string;
    created_at: string;
    reporter_name: string;
    application_title: string;
    application_author: string;
    application_author_id?: number;
    mod_status?: 'new' | 'reviewed' | 'resolved';
    handled_by?: string;
  }[];
  users: User[];
  logs: {
    id: number;
    admin_id: number;
    admin_name: string;
    action: string;
    target_info: string;
    created_at: string;
  }[];
  feedback: {
    id: number;
    user_id?: number;
    user_name: string;
    user_username: string;
    apps_count?: number;
    functionality: number;
    usability: number;
    usefulness: number;
    performance: number;
    mood: number;
    reasons: string[];
    comment: string;
    screenshots: string[];
    is_read: boolean;
    mod_status?: 'new' | 'reviewed' | 'resolved';
    handled_by?: string;
    created_at: string;
  }[];
  polls?: {
    id: number;
    question: string;
    options: string[];
    counts: number[];
    total_votes: number;
    is_active: boolean;
    created_at: string;
  }[];
  analytics: {
    total_users: number;
    users_with_apps: number;
    users_without_apps: number;
    active_apps: number;
    total_responses: number;
    total_likes: number;
    total_matches: number;
    total_messages: number;
    active_chats?: number;
    two_way_chats?: number;
    long_chats?: number;
    tg_shared_chats?: number;
    new_24h?: number;
    new_7d?: number;
    active_24h?: number;
    active_7d?: number;
    filled_profiles?: number;
    users_who_responded?: number;
    age_under_18?: number;
    age_18_plus?: number;
    age_unknown?: number;
    gender_female?: number;
    gender_male?: number;
  };
  rules: string;
  faq?: string;
  premoderation: boolean;
}

export interface ArtChallenge {
  id: number;
  creator_id: number;
  creator_name: string;
  creator_avatar?: string;
  creator_skin?: string;
  creator_verified?: boolean;
  title: string;
  description: string;
  theme_tag: string;
  cover_url: string;
  cover_meta?: string;
  reference_urls?: string[];
  ends_at: string;
  type?: 'contest' | 'daily';
  is_blind?: boolean;
  is_revealed?: boolean;
  is_deadline_passed?: boolean;
  status: 'active' | 'finished';
  phase?: 'submissions' | 'voting' | 'finished';
  hidden_entries_count?: number;
  total_entries_count?: number;
  entries_count: number;
  votes_count: number;
  my_entry_id: number | null;
  created_at: string;
}

export interface ChallengePrompt {
  id: number;
  challenge_id: number;
  prompt_number: number;
  title: string;
  description: string;
  reference_urls: string[];
  is_active: boolean;
  created_at: string;
}

export interface ChallengeEntry {
  id: number;
  challenge_id: number;
  user_id: number;
  prompt_id?: number | null;
  prompt_number?: number | null;
  image_url: string;
  caption: string;
  votes_count: number;
  is_voted: boolean;
  created_at: string;
  author?: User;
}

export interface BirthdayPerson {
  id: number;
  display_name: string;
  avatar_url: string;
  wishes_count: number;
  wished_by_me: boolean;
}

export interface CommunityPoll {
  id: number;
  question: string;
  options: string[];
  counts: number[];
  total_votes: number;
  my_vote: number | null;
}

export interface BlogPost {
  id: number;
  author_id: number;
  author_name: string;
  author_username: string;
  author_avatar: string;
  author_verified: boolean;
  author_skin: string;
  title: string;
  content: string;
  tag: string;
  image_url: string;
  images: string[];
  created_at: string;
  updated_at: string;
  comments_count: number;
  views_count?: number;
  is_following_author: boolean;
  reactions: { emoji: string; count: number; reacted: boolean }[];
}

export interface BlogComment {
  id: number;
  post_id: number;
  user_id: number;
  reply_to_id?: number | null;
  user_name: string;
  user_avatar: string;
  user_verified: boolean;
  text: string;
  created_at: string;
  reactions?: { emoji: string; count: number; reacted: boolean }[];
}

export interface FollowUser {
  id: number;
  display_name: string;
  username: string;
  avatar_url: string;
  is_verified: boolean;
}
