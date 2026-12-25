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
  last_ip?: string;
  active_skin?: string;
  profile_link?: string;
  birthday?: string;
  country?: string;
  city?: string;
  is_birthday_today?: boolean;
  group_muted_until?: string;
  was_reincarnated?: boolean;
  read_news?: boolean;
  read_rules?: boolean;
  visited_new_year?: boolean;
  ponies_caught?: number;
  last_pony_caught_at?: string;
  pinned_badges?: string[];
  likes_received?: number;
  display_badges?: BadgePreview[];
  max_resume_slots?: number;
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

export interface Application {
  id: number;
  user_id: number;
  category: AppCategory;
  title: string;
  description: string;
  tags: string[];
  details: string[];
  artworks: string[];
  artwork_marks?: Record<string, ('ai' | 'reart' | 'study')[]>;
  is_ai: boolean;
  ai_detected_reason: string;
  age_rating: AgeRating;
  rate_amount: string;
  rate_currency: 'UAH' | 'USD' | 'EUR';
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
  reactions: Record<string, string>;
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

export interface GroupChatMessage {
  id: number;
  group_id: number;
  sender_id: number;
  sender_name: string;
  sender_avatar: string;
  sender_is_admin: boolean;
  sender_active_skin?: string;
  text: string;
  image_url: string;
  voice_url?: string;
  voice_duration?: number;
  edited_at: string;
  reactions: Record<string, string>;
  reply_to_id?: number | null;
  reply_to?: {
    id: number;
    sender_name: string;
    sender_avatar: string;
    text: string;
  } | null;
  created_at: string;
}

export interface Report {
  id: number;
  reporter_id: number;
  application_id: number;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
  reporter_name?: string;
  application_title?: string;
  application_author?: string;
  application_author_id?: number;
  mod_status?: 'new' | 'reviewed' | 'resolved';
  handled_by?: string;
}

export interface ModerationLog {
  id: number;
  admin_id: number;
  admin_name: string;
  action: string;
  target_info: string;
  created_at: string;
}
