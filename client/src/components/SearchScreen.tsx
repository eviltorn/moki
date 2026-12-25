import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import { api } from '../api';
import { CATEGORY_META, TAG_GROUPS } from '../constants';
import type { AppCategory, Application } from '../types';

let cachedSearch: { apps: Application[]; total: number; hasMore: boolean } | null = null;
const PAGE_SIZE = 30;
const MAX_SEARCH_TAGS = 5;

interface Props {
  onSelectApp: (app: Application) => void;
  onOpenFilters: () => void;
  onOpenAstroart: () => void;
}

export function SearchScreen({ onSelectApp, onOpenFilters, onOpenAstroart }: Props) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | AppCategory>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [apps, setApps] = useState<Application[]>(() => cachedSearch?.apps ?? []);
  const [total, setTotal] = useState(() => cachedSearch?.total ?? 0);
  const [hasMore, setHasMore] = useState(() => cachedSearch?.hasMore ?? false);
  const [loading, setLoading] = useState(() => cachedSearch === null);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= MAX_SEARCH_TAGS) return prev;
      return [...prev, tag];
    });
  };

  useEffect(() => {
    let active = true;
    const isDefault = !query && category === 'all' && selectedTags.length === 0;
    const run = async () => {
      if (!isDefault || !cachedSearch) setLoading(true);
      try {
        const res = await api.searchApps(query, category, selectedTags, 0, PAGE_SIZE);
        if (active) {
          setApps(res.applications);
          setTotal(res.total);
          setHasMore(res.has_more);
          if (isDefault) cachedSearch = { apps: res.applications, total: res.total, hasMore: res.has_more };
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    if (isDefault) {
      run();
      return () => {
        active = false;
      };
    }
    const t = setTimeout(run, 180);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [query, category, selectedTags]);

  const loadMore = useCallback(async () => {
    if (!hasMore || loadingMoreRef.current || loading) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await api.searchApps(query, category, selectedTags, apps.length, PAGE_SIZE);
      setApps((prev) => {
        const seen = new Set(prev.map((a) => a.id));
        const next = [...prev, ...res.applications.filter((a) => !seen.has(a.id))];
        if (!query && category === 'all' && selectedTags.length === 0) {
          cachedSearch = { apps: next, total: res.total, hasMore: res.has_more };
        }
        return next;
      });
      setTotal(res.total);
      setHasMore(res.has_more);
    } catch {
      // Ignore transient error
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [apps.length, category, hasMore, loading, query, selectedTags]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (!hasMore || loadingMoreRef.current) return;
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) {
      loadMore();
    }
  };

  const catTabs: { key: 'all' | AppCategory; label: string }[] = [
    { key: 'all', label: 'Усі' },
    { key: 'art_friend', label: 'Арт-друг' },
    { key: 'collab', label: 'Колаборація' },
    { key: 'team', label: 'Команда' },
    { key: 'join_project', label: 'У проєкт' },
    { key: 'showcase', label: 'Портфоліо' },
  ];

  return (
    <div className="flex flex-col h-full bg-[#FBF7F2]">
      {/* Header */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <div className="w-9 h-9 shrink-0" />
        <h1 className="text-xl font-extrabold text-[#2B243A] text-center">Пошук</h1>
        <button
          onClick={onOpenFilters}
          className="w-9 h-9 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
          title="Фільтри стрічки"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      </div>

      {/* Search Input */}
      <div className="px-4 pb-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#8C829E] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Пошук за ніком, тегами, описом..."
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border border-[#E6DDD2] text-sm font-semibold text-[#2B243A] placeholder:text-[#9C92AD] focus:outline-none focus:border-[#6C53A8]"
          />
        </div>

        {/* Category Pills */}
        <div className="flex gap-1.5 overflow-x-auto pt-3 pb-1 no-scrollbar">
          {catTabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setCategory(t.key)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                category === t.key
                  ? 'bg-[#6C53A8] text-white'
                  : 'bg-[#EFE8F6] text-[#4E3B7D] hover:bg-[#E4D9F2]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Content */}
      <div onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 pb-4 space-y-4">
        {/* Multi-tag Filter under neat spoiler (up to 5 tags) */}
        <div className="rounded-2xl bg-white border border-[#E6DDD2] overflow-hidden">
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setTagsOpen((v) => !v)}
              className="flex-1 flex items-center gap-2 text-left cursor-pointer"
            >
              <span className="text-xs font-extrabold text-[#2B243A]">
                Фільтр за тегами
              </span>
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#EDE6F7] text-[#5B4196]">
                {selectedTags.length}/{MAX_SEARCH_TAGS}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#6F6680] ml-auto transition-transform ${tagsOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {selectedTags.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedTags([])}
                className="px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-500 text-[10px] font-extrabold cursor-pointer shrink-0"
              >
                Скинути
              </button>
            )}
          </div>

          {selectedTags.length > 0 && (
            <div className="px-3 pb-2.5 flex flex-wrap gap-1.5">
              {selectedTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#6C53A8] text-white text-[11px] font-bold cursor-pointer"
                >
                  <span>{tag}</span>
                  <X className="w-3 h-3 opacity-80" />
                </button>
              ))}
            </div>
          )}

          {tagsOpen && (
            <div className="px-3 pb-3 pt-1 border-t border-[#F0E7DC] space-y-2.5 max-h-64 overflow-y-auto">
              {TAG_GROUPS.filter((g) => !g.isAdult).map((group) => (
                <div key={group.id}>
                  <div className="text-[10px] font-extrabold text-[#8C829E] uppercase tracking-wider mb-1">
                    {group.title}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.tags.map((tag) => {
                      const active = selectedTags.includes(tag);
                      const disabled = !active && selectedTags.length >= MAX_SEARCH_TAGS;
                      return (
                        <button
                          key={tag}
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleTag(tag)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                            active
                              ? 'bg-[#6C53A8] text-white cursor-pointer'
                              : disabled
                              ? 'bg-[#FBF7F2] border border-[#E6DDD2] text-[#8C829E] opacity-45 cursor-not-allowed'
                              : 'bg-[#FBF7F2] border border-[#E6DDD2] text-[#3B3250] hover:border-[#6C53A8] cursor-pointer'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Grid */}
        {(() => {
          const normQuery = query.trim().toLowerCase();
          const showAstroartSecret = normQuery === 'астроарт' || normQuery === 'astroart';
          const displayTotal = total + (showAstroartSecret ? 1 : 0);
          return (
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-sm font-extrabold text-[#2B243A]">
              Всі анкети <span className="text-[#8C829E] font-bold ml-1">{displayTotal}</span>
            </h2>
          </div>

          {loading ? (
            <div className="grid grid-cols-3 gap-2.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="aspect-[3/4] rounded-2xl bg-[#EFE7DC] animate-pulse" />
              ))}
            </div>
          ) : apps.length === 0 && !showAstroartSecret ? (
            <div className="text-center py-10 text-sm text-[#6F6680]">
              За цим запитом анкет не знайдено 🎨
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              {showAstroartSecret && (
                <button
                  type="button"
                  onClick={onOpenAstroart}
                  className="text-left group cursor-pointer"
                >
                  <div className="relative aspect-square rounded-2xl overflow-hidden bg-gradient-to-br from-[#1F1A2B] via-[#2B2042] to-[#3B1F3A] border-2 border-[#FF4F79]/70 shadow-md flex items-center justify-center p-2.5">
                    <img
                      src="/astroart/astroart_logo.svg"
                      alt="Астроарт"
                      className="w-full h-full object-contain group-hover:scale-110 transition duration-300 drop-shadow-[0_0_10px_rgba(255,79,121,0.5)]"
                      loading="lazy" decoding="async"
                    />
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-[#FF4F79] text-[9px] font-extrabold text-white">
                      🚀 Гра
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1 px-0.5">
                    <span className="text-xs font-extrabold text-[#FF4F79] truncate">Астроарт</span>
                    <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#FF4F79] animate-pulse" />
                  </div>
                </button>
              )}
              {apps.map((app) => (
                <button
                  key={app.id}
                  onClick={() => onSelectApp(app)}
                  className="text-left group cursor-pointer"
                >
                  <div className="relative aspect-square rounded-2xl overflow-hidden bg-[#2B243A] border border-[#E6DDD2] shadow-sm">
                    <img
                      src={app.artworks[0] || app.author?.avatar_url || '/artlink_logo.svg'}
                      alt={app.author?.display_name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    />
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-[#2B243A]/75 text-[9px] font-bold text-[#FBF7F2]">
                      {CATEGORY_META[app.category]?.short}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1 px-0.5">
                    <span className="text-xs font-extrabold text-[#2B243A] truncate">
                      {app.author?.display_name}
                      {app.author?.age ? `, ${app.author.age}` : ''}
                    </span>
                    {app.author?.is_online && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0 bg-emerald-500"
                        title="Онлайн"
                      />
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
          {loadingMore && (
            <div className="py-4 text-center text-xs font-bold text-[#8C829E]">
              Завантаження ще анкет...
            </div>
          )}
        </div>
          );
        })()}
      </div>
    </div>
  );
}
