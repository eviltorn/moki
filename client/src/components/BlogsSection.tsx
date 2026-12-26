import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  Eye,
  ImagePlus,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Send,
  SmilePlus,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { BlogComment, BlogPost, User } from '../types';
import { getActiveProfileSkin } from '../utils/profileSkins';
import { ZoomableLightbox } from './ZoomableLightbox';
import { RichText, RichTextToolbar } from './RichText';

interface Props {
  currentUser: User;
  onOpenUserProfile: (userId: number) => void;
}

const BLOG_TAGS = ['Усі', 'Поради', 'Уроки', 'Процес', 'Новини'];
const POST_TAGS = ['Поради', 'Уроки', 'Процес', 'Новини'];
const REACTION_EMOJIS = ['❤️', '🔥', '👏', '🎨', '😮', '😢', '🥰', '🌗'];
const COMMENT_EMOJIS = ['❤️', '🔥', '👏'];

function AuthorAvatar({
  avatar,
  name,
  skinId,
  sizeClass = 'w-8 h-8',
}: {
  avatar: string;
  name: string;
  skinId?: string;
  sizeClass?: string;
}) {
  const skin = getActiveProfileSkin(undefined, 0, skinId);
  return (
    <div className={`relative ${sizeClass} shrink-0`}>
      {skin?.avatarFrame && skin.avatarLayer === 'under' && (
        <img
          src={skin.avatarFrame}
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute -inset-[18%] w-[136%] h-[136%] max-w-none object-contain z-0"
          style={{ filter: skin.shadow }}
          loading="lazy" decoding="async"
        />
      )}
      <img
        src={avatar || '/artlink_logo.svg'}
        alt={name}
        className={`relative z-10 ${sizeClass} rounded-full object-cover border border-[#EAE1D7]`}
        loading="lazy" decoding="async"
      />
      {skin?.avatarFrame && skin.avatarLayer === 'over' && (
        <img
          src={skin.avatarFrame}
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute -inset-[18%] w-[136%] h-[136%] max-w-none object-contain z-20"
          style={{ filter: skin.shadow }}
          loading="lazy" decoding="async"
        />
      )}
    </div>
  );
}

export function BlogsSection({ currentUser, onOpenUserProfile }: Props) {
  const canPublish = Boolean(currentUser.is_verified || currentUser.role === 'owner');
  const [filter, setFilter] = useState<'all' | 'following' | 'mine'>('all');
  const [tag, setTag] = useState('Усі');
  const [search, setSearch] = useState('');
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);

  // Full post modal
  const [activePost, setActivePost] = useState<BlogPost | null>(null);
  const [comments, setComments] = useState<BlogComment[]>([]);
  const [moreFromAuthor, setMoreFromAuthor] = useState<BlogPost[]>([]);
  const [authorStats, setAuthorStats] = useState<{
    posts: number;
    reactions: number;
    comments: number;
    followers: number;
  } | null>(null);
  const [replyingTo, setReplyingTo] = useState<{ id: number; user_name: string } | null>(null);
  const [showMoreFromAuthor, setShowMoreFromAuthor] = useState(false);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number } | null>(null);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  // Create / Edit modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<BlogPost | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [draftTag, setDraftTag] = useState('Поради');
  const [existingImages, setExistingImages] = useState<string[]>([]);
  const [draftImages, setDraftImages] = useState<File[]>([]);
  const [savingPost, setSavingPost] = useState(false);
  const [postError, setPostError] = useState('');

  const loadPosts = async () => {
    setLoading(true);
    try {
      const res = await api.getBlogs({
        filter,
        tag: tag === 'Усі' ? undefined : tag,
        q: search.trim() || undefined,
      });
      setPosts(res.posts);
    } catch {
      // Ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPosts();
  }, [filter, tag]);

  const openPostDetail = async (postId: number) => {
    try {
      const res = await api.getBlogPost(postId);
      setActivePost(res.post);
      setPosts((prev) =>
        prev.map((p) => (p.id === res.post.id ? { ...p, views_count: res.post.views_count } : p))
      );
      setComments(res.comments);
      setMoreFromAuthor(res.more_from_author);
      setAuthorStats(res.author_stats);
      setReplyingTo(null);
      setShowMoreFromAuthor(false);
      setShowReactionPicker(false);
    } catch {
      // Ignore
    }
  };

  const openCreate = () => {
    setEditingPost(null);
    setDraftTitle('');
    setDraftContent('');
    setDraftTag('Поради');
    setExistingImages([]);
    setDraftImages([]);
    setPostError('');
    setComposerOpen(true);
  };

  const openEdit = (post: BlogPost) => {
    setEditingPost(post);
    setDraftTitle(post.title);
    setDraftContent(post.content);
    setDraftTag(post.tag || 'Новини');
    setExistingImages(post.images?.length ? post.images : post.image_url ? [post.image_url] : []);
    setDraftImages([]);
    setPostError('');
    setComposerOpen(true);
  };

  const handleSavePost = async () => {
    if (!draftContent.trim()) {
      setPostError('Напишіть текст поста');
      return;
    }
    setSavingPost(true);
    setPostError('');
    try {
      if (editingPost) {
        const res = await api.updateBlogPost(editingPost.id, {
          title: draftTitle.trim(),
          content: draftContent.trim(),
          tag: draftTag,
          existing_images: existingImages,
          new_images: draftImages,
        });
        setPosts((prev) => prev.map((p) => (p.id === res.post.id ? res.post : p)));
        if (activePost?.id === res.post.id) setActivePost(res.post);
      } else {
        const res = await api.createBlogPost({
          title: draftTitle.trim(),
          content: draftContent.trim(),
          tag: draftTag,
          images: draftImages,
        });
        setPosts((prev) => [res.post, ...prev]);
      }
      setComposerOpen(false);
    } catch (err) {
      setPostError(err instanceof Error ? err.message : 'Не вдалося зберегти пост');
    } finally {
      setSavingPost(false);
    }
  };

  const handleDeletePost = async (postId: number) => {
    try {
      await api.deleteBlogPost(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      if (activePost?.id === postId) setActivePost(null);
    } catch {
      // Ignore
    }
  };

  const handleReact = async (postId: number, emoji: string) => {
    try {
      const res = await api.reactBlogPost(postId, emoji);
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, reactions: res.reactions } : p)));
      if (activePost?.id === postId) {
        setActivePost((prev) => (prev ? { ...prev, reactions: res.reactions } : prev));
      }
    } catch {
      // Ignore
    }
  };

  const handleCommentReact = async (postId: number, commentId: number, emoji: string) => {
    try {
      const res = await api.reactBlogComment(postId, commentId, emoji);
      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? { ...c, reactions: res.reactions } : c))
      );
    } catch {
      // Ignore
    }
  };

  const handleToggleFollow = async (authorId: number) => {
    try {
      const res = await api.toggleFollowUser(authorId);
      setPosts((prev) =>
        prev.map((p) => (p.author_id === authorId ? { ...p, is_following_author: res.following } : p))
      );
      if (activePost?.author_id === authorId) {
        setActivePost((prev) => (prev ? { ...prev, is_following_author: res.following } : prev));
      }
    } catch {
      // Ignore
    }
  };

  const handleSendComment = async () => {
    if (!activePost || !commentText.trim() || sendingComment) return;
    setSendingComment(true);
    try {
      const res = await api.commentBlogPost(activePost.id, commentText.trim(), replyingTo?.id ?? null);
      setComments((prev) => [...prev, res.comment]);
      setCommentText('');
      setReplyingTo(null);
      setPosts((prev) =>
        prev.map((p) => (p.id === activePost.id ? { ...p, comments_count: p.comments_count + 1 } : p))
      );
      setActivePost((prev) => (prev ? { ...prev, comments_count: prev.comments_count + 1 } : prev));
    } catch {
      // Ignore
    } finally {
      setSendingComment(false);
    }
  };

  const totalDraftImages = existingImages.length + draftImages.length;

  return (
    <div className="space-y-3">
      {/* Top controls: Filter + Create */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-[#EFE8F6] p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
              filter === 'all' ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
            }`}
          >
            Усі
          </button>
          <button
            type="button"
            onClick={() => setFilter('following')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
              filter === 'following' ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
            }`}
          >
            Підписки
          </button>
          {canPublish && (
            <button
              type="button"
              onClick={() => setFilter('mine')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
                filter === 'mine' ? 'bg-[#6C53A8] text-white' : 'text-[#5B4196]'
              }`}
            >
              Мої
            </button>
          )}
        </div>

        {canPublish && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#6C53A8] hover:bg-[#5B4196] text-white text-[11px] font-extrabold shadow-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Пост
          </button>
        )}
      </div>

      {/* Search + Tags */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-[#8C829E] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && loadPosts()}
          placeholder="Пошук у блогах..."
          className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white border border-[#EAE1D7] text-xs"
        />
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-0.5">
        {BLOG_TAGS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTag(t)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 cursor-pointer transition ${
              tag === t
                ? 'bg-[#6C53A8] text-white'
                : 'bg-white border border-[#EAE1D7] text-[#6F6680]'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Posts Feed */}
      {loading ? (
        <div className="py-10 text-center text-xs text-[#8C829E]">Завантаження блогів...</div>
      ) : posts.length === 0 ? (
        <div className="rounded-3xl bg-white border border-[#EAE1D7] p-6 text-center space-y-1.5">
          <div className="text-sm font-extrabold text-[#2B243A]">Поки що тут порожньо</div>
          <p className="text-xs text-[#6F6680]">
            {filter === 'following'
              ? 'Підпишись на авторів, щоб бачити їхні пости тут.'
              : canPublish
              ? 'Натисни «+ Пост», щоб поділитися порадою, уроком чи новиною!'
              : 'Скоро тут з’являться дописи перевірених митців.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {posts.map((post) => {
            const isOwn = post.author_id === currentUser.id;
            const canEdit = isOwn || currentUser.role === 'owner';
            const postImages = post.images?.length ? post.images : post.image_url ? [post.image_url] : [];
            return (
              <div
                key={post.id}
                onClick={() => openPostDetail(post.id)}
                className="rounded-2xl bg-white border border-[#EAE1D7] p-3.5 space-y-2 cursor-pointer hover:border-[#6C53A8]/40 transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenUserProfile(post.author_id);
                    }}
                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                  >
                    <AuthorAvatar
                      avatar={post.author_avatar}
                      name={post.author_name}
                      skinId={post.author_skin}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-extrabold text-[#2B243A] truncate">
                          {post.author_name}
                        </span>
                        {post.author_verified && (
                          <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                        )}
                      </div>
                      <div className="text-[10px] text-[#8C829E]">
                        {new Date(post.created_at + 'Z').toLocaleDateString('uk-UA', {
                          day: 'numeric',
                          month: 'short',
                        })}
                        {' · '}
                        <span className="text-[#6C53A8] font-bold">{post.tag}</span>
                      </div>
                    </div>
                  </button>

                  {!isOwn ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFollow(post.author_id);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold cursor-pointer shrink-0 transition ${
                        post.is_following_author
                          ? 'bg-[#EDE6F7] text-[#5B4196]'
                          : 'bg-[#6C53A8] text-white'
                      }`}
                    >
                      {post.is_following_author ? (
                        <>
                          <UserCheck className="w-3 h-3" />
                          Підписані
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3 h-3" />
                          Підписатися
                        </>
                      )}
                    </button>
                  ) : (
                    canEdit && (
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => openEdit(post)}
                          className="p-1.5 rounded-lg bg-[#EDE6F7] text-[#5B4196] cursor-pointer"
                          title="Редагувати"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePost(post.id)}
                          className="p-1.5 rounded-lg bg-rose-500/15 text-rose-500 cursor-pointer"
                          title="Видалити"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )
                  )}
                </div>

                {/* Compact content + right-side thumbnail */}
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0 space-y-1">
                    {post.title && (
                      <div className="text-sm font-extrabold text-[#2B243A] leading-snug line-clamp-2">
                        {post.title}
                      </div>
                    )}
                    <p className="text-xs text-[#4A415D] line-clamp-3 whitespace-pre-line leading-relaxed">
                      <RichText text={post.content} plainPreview />
                    </p>
                  </div>
                  {postImages.length > 0 && (
                    <div className="relative w-18 h-18 rounded-xl overflow-hidden border border-[#EAE1D7] shrink-0">
                      <img src={postImages[0]} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                      {postImages.length > 1 && (
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[9px] font-extrabold">
                          +{postImages.length - 1}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-0.5 text-[11px] text-[#6F6680]">
                  <div className="flex items-center gap-1 flex-wrap" onClick={(e) => e.stopPropagation()}>
                    {post.reactions.map((r) => (
                      <button
                        key={r.emoji}
                        type="button"
                        onClick={() => handleReact(post.id, r.emoji)}
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-bold cursor-pointer ${
                          r.reacted
                            ? 'bg-[#6C53A8]/15 border-[#6C53A8] text-[#5B4196]'
                            : 'bg-[#F3ECE3] border-[#EAE1D7] text-[#6F6680]'
                        }`}
                      >
                        {r.emoji} {r.count}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex items-center gap-3 font-bold shrink-0">
                    <span className="inline-flex items-center gap-1" title="Перегляди">
                      <Eye className="w-3.5 h-3.5" />
                      {post.views_count ?? 0}
                    </span>
                    <span className="inline-flex items-center gap-1" title="Коментарі">
                      <MessageCircle className="w-3.5 h-3.5" />
                      {post.comments_count}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Post Modal (mobile-sized, stays open when visiting profile) */}
      {activePost && (
        <div
          className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-3"
          onClick={() => setActivePost(null)}
        >
          <div
            className="w-full max-w-[360px] max-h-[82vh] rounded-3xl bg-[#FBF7F2] border border-[#EAE1D7] shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-[#EAE1D7] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenUserProfile(activePost.author_id)}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
              >
                <AuthorAvatar
                  avatar={activePost.author_avatar}
                  name={activePost.author_name}
                  skinId={activePost.author_skin}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-xs font-extrabold text-[#2B243A] truncate">
                      {activePost.author_name}
                    </span>
                    {activePost.author_verified && (
                      <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                    )}
                  </div>
                  <div className="text-[10px] text-[#8C829E]">{activePost.tag}</div>
                </div>
              </button>

              <div className="flex items-center gap-1.5">
                {activePost.author_id !== currentUser.id && (
                  <button
                    type="button"
                    onClick={() => handleToggleFollow(activePost.author_id)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold cursor-pointer ${
                      activePost.is_following_author
                        ? 'bg-[#EDE6F7] text-[#5B4196]'
                        : 'bg-[#6C53A8] text-white'
                    }`}
                  >
                    {activePost.is_following_author ? 'Підписані' : 'Підписатися'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActivePost(null)}
                  className="w-7 h-7 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {(activePost.title || activePost.author_id === currentUser.id || currentUser.is_admin) && (
                <div className="flex items-start justify-between gap-2">
                  {activePost.title ? (
                    <h2 className="text-base font-extrabold text-[#2B243A] flex-1 min-w-0">{activePost.title}</h2>
                  ) : (
                    <div className="flex-1" />
                  )}
                  {(activePost.author_id === currentUser.id || currentUser.is_admin) && (
                    <button
                      type="button"
                      onClick={() => openEdit(activePost)}
                      title="Редагувати пост"
                      className="w-7 h-7 rounded-xl bg-[#EDE6F7] text-[#5B4196] hover:bg-[#E1D5F4] flex items-center justify-center cursor-pointer shrink-0 transition"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
              <p className="text-xs text-[#3B3250] whitespace-pre-line leading-relaxed">
                <RichText text={activePost.content} />
              </p>
              {(() => {
                const imgs = activePost.images?.length
                  ? activePost.images
                  : activePost.image_url
                  ? [activePost.image_url]
                  : [];
                if (imgs.length === 0) return null;
                return (
                  <div className={`grid gap-1.5 ${imgs.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {imgs.map((url, idx) => (
                      <img
                        key={idx}
                        src={url}
                        alt=""
                        onClick={() => setLightboxState({ images: imgs, index: idx })}
                        className={`w-full rounded-2xl border border-[#EAE1D7] bg-black/10 cursor-zoom-in ${
                          imgs.length === 1 ? 'max-h-[380px] object-contain' : 'h-36 object-cover'
                        }`}
                        loading="lazy" decoding="async"
                      />
                    ))}
                  </div>
                );
              })()}

              {/* Post Reactions (popup picker + active counts) */}
              <div className="relative flex flex-wrap items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowReactionPicker((v) => !v)}
                  className="w-7 h-7 rounded-full bg-white border border-[#EAE1D7] text-[#6F6680] hover:text-[#6C53A8] flex items-center justify-center cursor-pointer transition"
                  title="Додати реакцію"
                >
                  <SmilePlus className="w-4 h-4" />
                </button>
                {activePost.reactions
                  .filter((r) => r.count > 0)
                  .map((r) => (
                    <button
                      key={r.emoji}
                      type="button"
                      onClick={() => handleReact(activePost.id, r.emoji)}
                      className={`px-2.5 py-1 rounded-full border text-xs font-bold cursor-pointer transition ${
                        r.reacted
                          ? 'bg-[#6C53A8]/15 border-[#6C53A8] text-[#5B4196]'
                          : 'bg-white border-[#EAE1D7] text-[#6F6680]'
                      }`}
                    >
                      {r.emoji} {r.count}
                    </button>
                  ))}

                {showReactionPicker && (
                  <div className="absolute bottom-full left-0 mb-1.5 z-20 flex items-center gap-1 px-2 py-1.5 rounded-2xl bg-[#2B243A] border border-white/15 shadow-xl">
                    {REACTION_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          handleReact(activePost.id, emoji);
                          setShowReactionPicker(false);
                        }}
                        className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center text-base cursor-pointer transition"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Comments */}
              <div className="pt-2 border-t border-[#EAE1D7] space-y-2">
                <div className="text-xs font-extrabold text-[#2B243A]">
                  Коментарі ({comments.length})
                </div>
                {comments.length === 0 ? (
                  <p className="text-[11px] text-[#8C829E]">Поки немає коментарів. Будь першим!</p>
                ) : (
                  <div className="space-y-2">
                    {(() => {
                      const renderBranch = (parentId: number | null, depth: number): React.ReactNode => {
                        const items = comments.filter((c) => (c.reply_to_id ?? null) === parentId);
                        if (items.length === 0) return null;
                        return items.map((item) => {
                          const childNodes = renderBranch(item.id, depth + 1);
                          return (
                            <div key={item.id} className="space-y-1.5">
                              <div className="rounded-xl bg-white border border-[#EAE1D7] p-2.5 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => onOpenUserProfile(item.user_id)}
                                    className="font-extrabold text-[#2B243A] hover:text-[#6C53A8] flex items-center gap-1 cursor-pointer text-left"
                                  >
                                    {item.user_name}
                                    {item.user_verified && <BadgeCheck className="w-3 h-3 text-[#38BDF8]" />}
                                  </button>
                                  {(item.user_id === currentUser.id || currentUser.is_admin) && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await api.deleteBlogComment(activePost.id, item.id);
                                        setComments((prev) =>
                                          prev.filter((x) => x.id !== item.id && x.reply_to_id !== item.id)
                                        );
                                      }}
                                      className="text-rose-400 hover:text-rose-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                                <p className="text-[#4A415D]">{item.text}</p>
                                <div className="flex items-center gap-1 pt-0.5">
                                  {COMMENT_EMOJIS.map((em) => {
                                    const found = item.reactions?.find((r) => r.emoji === em);
                                    return (
                                      <button
                                        key={em}
                                        type="button"
                                        onClick={() => handleCommentReact(activePost.id, item.id, em)}
                                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                                          found?.reacted
                                            ? 'bg-[#6C53A8]/15 border-[#6C53A8] text-[#5B4196]'
                                            : 'bg-[#F3ECE3] border-[#EAE1D7] text-[#6F6680]'
                                        }`}
                                      >
                                        {em} {found?.count ? found.count : ''}
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    onClick={() => setReplyingTo({ id: item.id, user_name: item.user_name })}
                                    className="ml-1 p-1 rounded-full text-[#6F6680] hover:text-[#6C53A8] hover:bg-[#EDE6F7] cursor-pointer transition"
                                    title="Відповісти"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              {childNodes && (
                                <div
                                  className={`${
                                    depth < 3 ? 'ml-4 pl-2.5 border-l-2 border-[#6C53A8]/35' : ''
                                  } space-y-1.5`}
                                >
                                  {childNodes}
                                </div>
                              )}
                            </div>
                          );
                        });
                      };
                      return renderBranch(null, 0);
                    })()}
                  </div>
                )}
              </div>

              {/* Author Achievements + More from author (collapsible spoiler) */}
              <div className="pt-2 border-t border-[#EAE1D7] space-y-2">
                <button
                  type="button"
                  onClick={() => setShowMoreFromAuthor((v) => !v)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-2xl bg-white border border-[#EAE1D7] text-xs font-extrabold text-[#2B243A] cursor-pointer hover:border-[#6C53A8]/40 transition"
                >
                  <span className="flex items-center gap-1.5">
                    <Pencil className="w-3.5 h-3.5 text-[#6C53A8]" />
                    <span>Ще від автора</span>
                  </span>
                  {showMoreFromAuthor ? (
                    <ChevronUp className="w-4 h-4 text-[#6F6680]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#6F6680]" />
                  )}
                </button>

                {showMoreFromAuthor && (
                  <div className="space-y-2.5">

                {authorStats && (
                  <div className="rounded-2xl bg-white border border-[#EAE1D7] p-3 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile(activePost.author_id)}
                      className="flex items-center gap-2.5 text-left cursor-pointer w-full"
                    >
                      <AuthorAvatar
                        avatar={activePost.author_avatar}
                        name={activePost.author_name}
                        skinId={activePost.author_skin}
                        sizeClass="w-10 h-10"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-extrabold text-[#2B243A] truncate">
                            {activePost.author_name}
                          </span>
                          {activePost.author_verified && (
                            <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                          )}
                        </div>
                        {activePost.author_username && (
                          <div className="text-[10px] text-[#8C829E]">@{activePost.author_username}</div>
                        )}
                      </div>
                    </button>

                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      <div className="rounded-xl bg-[#F3ECE3] py-1.5 px-1">
                        <div className="text-xs font-extrabold text-[#2B243A]">{authorStats.posts}</div>
                        <div className="text-[9px] font-bold text-[#8C829E] uppercase">Дописи</div>
                      </div>
                      <div className="rounded-xl bg-[#F3ECE3] py-1.5 px-1">
                        <div className="text-xs font-extrabold text-[#2B243A]">{authorStats.reactions}</div>
                        <div className="text-[9px] font-bold text-[#8C829E] uppercase">Реакції</div>
                      </div>
                      <div className="rounded-xl bg-[#F3ECE3] py-1.5 px-1">
                        <div className="text-xs font-extrabold text-[#2B243A]">{authorStats.comments}</div>
                        <div className="text-[9px] font-bold text-[#8C829E] uppercase">Комент.</div>
                      </div>
                      <div className="rounded-xl bg-[#F3ECE3] py-1.5 px-1">
                        <div className="text-xs font-extrabold text-[#2B243A]">{authorStats.followers}</div>
                        <div className="text-[9px] font-bold text-[#8C829E] uppercase">Підписн.</div>
                      </div>
                    </div>
                  </div>
                )}

                {moreFromAuthor.length > 0 && (
                  <div className="space-y-1.5">
                    {moreFromAuthor.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => openPostDetail(m.id)}
                        className="w-full text-left rounded-xl bg-white border border-[#EAE1D7] px-3 py-2 hover:border-[#6C53A8]/40 cursor-pointer space-y-1"
                      >
                        <div className="text-xs font-bold text-[#2B243A] line-clamp-2">
                          {m.title || m.content}
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-[#8C829E]">
                          <span>{m.tag}</span>
                          <span>
                            ❤️ {m.reactions.reduce((s, r) => s + r.count, 0)} · 💬 {m.comments_count}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                  </div>
                )}
              </div>
            </div>

            {/* Comment input */}
            <div className="p-3 border-t border-[#EAE1D7] bg-white space-y-1.5 shrink-0">
              {replyingTo && (
                <div className="flex items-center justify-between text-[10px] font-bold text-[#6C53A8] bg-[#EDE6F7] px-2.5 py-1 rounded-lg">
                  <span>Відповідь для {replyingTo.user_name}</span>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="cursor-pointer hover:text-[#2B243A]"
                  >
                    ×
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendComment()}
                  maxLength={500}
                  placeholder={replyingTo ? `Відповідь для ${replyingTo.user_name}...` : 'Написати коментар...'}
                  className="flex-1 px-3 py-2 rounded-xl bg-[#F3ECE3] border border-[#EAE1D7] text-xs"
                />
                <button
                  type="button"
                  disabled={sendingComment || !commentText.trim()}
                  onClick={handleSendComment}
                  className="px-3 py-2 rounded-xl bg-[#6C53A8] text-white disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Post Modal */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setComposerOpen(false)}
        >
          <div
            className="w-full max-w-[360px] rounded-3xl bg-[#FBF7F2] border border-[#EAE1D7] shadow-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#2B243A]">
                {editingPost ? 'Редагувати пост' : 'Новий пост у блог'}
              </span>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="w-7 h-7 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1.5 flex-wrap">
              {POST_TAGS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDraftTag(t)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                    draftTag === t
                      ? 'bg-[#6C53A8] text-white'
                      : 'bg-white border border-[#EAE1D7] text-[#6F6680]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <input
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="Заголовок (необов'язково)"
              maxLength={120}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#EAE1D7] text-xs font-bold"
            />
            <RichTextToolbar
              textareaRef={contentTextareaRef}
              value={draftContent}
              onChange={setDraftContent}
              maxLength={4000}
            />
            <textarea
              ref={contentTextareaRef}
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
              placeholder="Поділися порадою, туторіалом або новиною..."
              rows={4}
              maxLength={4000}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#EAE1D7] text-xs"
            />

            {/* Images (up to 4) */}
            <div className="space-y-2">
              {totalDraftImages > 0 && (
                <div className="grid grid-cols-4 gap-1.5">
                  {existingImages.map((url, idx) => (
                    <div key={`ex-${idx}`} className="relative h-14 rounded-xl overflow-hidden border border-[#EAE1D7]">
                      <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                      <button
                        type="button"
                        onClick={() => setExistingImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center text-[10px] cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {draftImages.map((file, idx) => (
                    <div key={`new-${idx}`} className="relative h-14 rounded-xl overflow-hidden border border-[#EAE1D7]">
                      <img src={URL.createObjectURL(file)} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                      <button
                        type="button"
                        onClick={() => setDraftImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center text-[10px] cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {totalDraftImages < 4 && (
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EDE6F7] text-[#5B4196] text-xs font-bold cursor-pointer">
                  <ImagePlus className="w-4 h-4" />
                  Додати фото ({totalDraftImages}/4)
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      e.target.value = '';
                      if (files.length === 0) return;
                      const slotsLeft = 4 - totalDraftImages;
                      setDraftImages((prev) => [...prev, ...files.slice(0, slotsLeft)]);
                    }}
                  />
                </label>
              )}
            </div>

            {postError && <div className="text-xs font-bold text-rose-500">{postError}</div>}

            <button
              type="button"
              disabled={savingPost}
              onClick={handleSavePost}
              className="w-full py-2.5 rounded-xl bg-[#6C53A8] hover:bg-[#5B4196] text-white font-extrabold text-xs cursor-pointer disabled:opacity-60"
            >
              {savingPost ? 'Збереження...' : editingPost ? 'Зберегти зміни' : 'Опублікувати'}
            </button>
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
    </div>
  );
}
