import { useEffect, useState } from 'react';
import { ChevronDown, Search, SlidersHorizontal } from 'lucide-react';
import { api } from '../api';
import { ALL_TAGS, CATEGORY_META } from '../constants';
import type { AppCategory, Application } from '../types';

let cachedSearch: { apps: Application[]; total: number } | null = null;

interface Props {
  onSelectApp: (app: Application) => void;
  onOpenFilters: () => void;
}

export function SearchScreen({ onSelectApp, onOpenFilters }: Props) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | AppCategory>('all');
  const [selectedTag, setSelectedTag] = useState('');
  const [tagsOpen, setTagsOpen] = useState(false);
  const [apps, setApps] = useState<Application[]>(() => cachedSearch?.apps ?? []);
  const [total, setTotal] = useState(() => cachedSearch?.total ?? 0);
  const [loading, setLoading] = useState(() => cachedSearch === null);

  useEffect(() => {
    let active = true;
    const isDefault = !query && category === 'all' && !selectedTag;
    const run = async () => {
      if (!isDefault || !cachedSearch) setLoading(true);
      try {
        const res = await api.searchApps(query, category, selectedTag);
        if (active) {
          setApps(res.applications);
          setTotal(res.total);
          if (isDefault) cachedSearch = { apps: res.applications, total: res.total };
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
  }, [query, category, selectedTag]);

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
        <h1 className="text-xl font-extrabold text-[#2B243A]">Пошук</h1>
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
      <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-4">
        {/* Popular Tags under neat spoiler */}
        <div className="rounded-2xl bg-white border border-[#E6DDD2] overflow-hidden">
          <button
            type="button"
            onClick={() => setTagsOpen((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-left cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold text-[#2B243A]">Популярні теги</span>
              {selectedTag && (
                <span className="px-2 py-0.5 rounded-full bg-[#6C53A8] text-white text-[10px] font-bold">
                  {selectedTag}
                </span>
              )}
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[#6F6680] transition-transform ${tagsOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {tagsOpen && (
            <div className="px-3 pb-3 pt-0.5 flex flex-wrap gap-1.5">
              {ALL_TAGS.slice(0, 12).map((tag) => {
                const active = selectedTag === tag;
                return (
                  <button
                    key={tag}
                    onClick={() => setSelectedTag(active ? '' : tag)}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
                      active
                        ? 'bg-[#6C53A8] text-white'
                        : 'bg-[#FBF7F2] border border-[#E6DDD2] text-[#3B3250] hover:border-[#6C53A8]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Grid */}
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-sm font-extrabold text-[#2B243A]">
              Всі анкети <span className="text-[#8C829E] font-bold ml-1">{total}</span>
            </h2>
          </div>

          {loading ? (
            <div className="grid grid-cols-3 gap-2.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="aspect-[3/4] rounded-2xl bg-[#EFE7DC] animate-pulse" />
              ))}
            </div>
          ) : apps.length === 0 ? (
            <div className="text-center py-10 text-sm text-[#6F6680]">
              За цим запитом анкет не знайдено 🎨
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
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
        </div>
      </div>
    </div>
  );
}
