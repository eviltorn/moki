import { useEffect, useState } from 'react';
import { Briefcase, Clock, Laptop, Plus, Search } from 'lucide-react';
import { api } from '../api';
import { AVAILABILITY_META, SOFTWARE_TAGS } from '../constants';
import type { Application } from '../types';

interface Props {
  currentUserId: number;
  onOpenResume: (app: Application) => void;
  onRespond: (app: Application) => void;
  onCreateResume: () => void;
}

export function ResumePanel({ currentUserId, onOpenResume, onRespond, onCreateResume }: Props) {
  const [resumes, setResumes] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [software, setSoftware] = useState('');
  const [openOnly, setOpenOnly] = useState(false);

  const load = async (query = q, sw = software, onlyOpen = openOnly) => {
    setLoading(true);
    try {
      const data = await api.getResumes(query, sw, onlyOpen);
      setResumes(data.resumes);
    } catch {
      // Ignore transient error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      load(q, software, openOnly);
    }, 220);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, software, openOnly]);

  return (
    <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-3">
      {/* Header actions: Search + Create Resume */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8C829E] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Пошук виконавців, софту, стилю..."
            className="w-full pl-9 pr-3 py-2 rounded-2xl bg-white border border-[#E4DAD0] text-xs font-semibold text-[#2B243A] focus:outline-none focus:border-[#6C53A8]"
          />
        </div>
        <button
          type="button"
          onClick={onCreateResume}
          className="px-3 py-2 rounded-2xl bg-[#1D7A4F] hover:bg-[#176340] text-white text-xs font-extrabold flex items-center gap-1 shrink-0 shadow-xs cursor-pointer transition active:scale-95"
        >
          <Plus className="w-3.5 h-3.5" />
          Резюме
        </button>
      </div>

      {/* Filters: Open only + Software horizontal pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        <button
          type="button"
          onClick={() => setOpenOnly((v) => !v)}
          className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0 border transition cursor-pointer ${
            openOnly
              ? 'bg-emerald-600 text-white border-emerald-600'
              : 'bg-white text-[#4A415D] border-[#E4DAD0]'
          }`}
        >
          🟢 Відкриті
        </button>
        <button
          type="button"
          onClick={() => setSoftware('')}
          className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0 border transition cursor-pointer ${
            !software
              ? 'bg-[#6C53A8] text-white border-[#6C53A8]'
              : 'bg-white text-[#4A415D] border-[#E4DAD0]'
          }`}
        >
          Усі програми
        </button>
        {SOFTWARE_TAGS.map((sw) => (
          <button
            key={sw}
            type="button"
            onClick={() => setSoftware(software === sw ? '' : sw)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition cursor-pointer ${
              software === sw
                ? 'bg-[#1D7A4F] text-white border-[#1D7A4F]'
                : 'bg-white text-[#4A415D] border-[#E4DAD0]'
            }`}
          >
            {sw}
          </button>
        ))}
      </div>

      {/* List */}
      {loading ? (
        <div className="py-12 text-center text-xs font-bold text-[#8C829E]">Завантаження каталогу резюме...</div>
      ) : resumes.length === 0 ? (
        <div className="bg-white rounded-3xl p-6 border border-[#EAE1D7] text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#E2F5EB] text-[#1D7A4F] flex items-center justify-center mx-auto">
            <Briefcase className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-extrabold text-[#2B243A]">Поки що немає карток резюме</h3>
          <p className="text-xs text-[#6F6680] leading-relaxed">
            Створіть свою першу картку послуг із прайс-грейдами, термінами виконання та софтом - і замовники зможуть знайти вас прямо тут!
          </p>
          <button
            type="button"
            onClick={onCreateResume}
            className="mt-1 px-4 py-2 rounded-2xl bg-[#1D7A4F] text-white text-xs font-extrabold cursor-pointer"
          >
            + Створити резюме
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {resumes.map((app) => {
            const avail = AVAILABILITY_META[app.availability ?? 'open'];
            const grades = app.grades ?? [];
            const swList = app.software ?? [];
            const isOwn = app.user_id === currentUserId;
            const currency = app.rate_currency || 'UAH';

            return (
              <div
                key={app.id}
                onClick={() => onOpenResume(app)}
                className="bg-white rounded-3xl border border-[#EAE1D7] overflow-hidden shadow-[0_4px_14px_rgba(43,36,58,0.05)] hover:border-[#1D7A4F]/60 transition cursor-pointer"
              >
                {/* Artwork strip (up to 3 thumbnails) */}
                {app.artworks.length > 0 && (
                  <div
                    className={`grid gap-0.5 h-32 bg-[#2B243A] ${
                      app.artworks.length === 1
                        ? 'grid-cols-1'
                        : app.artworks.length === 2
                        ? 'grid-cols-2'
                        : 'grid-cols-3'
                    }`}
                  >
                    {app.artworks.slice(0, 3).map((src, i) => (
                      <img key={i} src={src} alt="" className="w-full h-full object-cover" />
                    ))}
                  </div>
                )}

                <div className="p-3.5 space-y-2.5">
                  {/* Author + Availability */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={app.author?.avatar_url || '/artlink_logo.svg'}
                        alt={app.author?.display_name}
                        className="w-8 h-8 rounded-full object-cover border border-[#E4DAD0] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-extrabold text-[#2B243A] truncate">
                            {app.author?.display_name ?? 'Митець'}
                          </span>
                          {app.author?.display_badges?.slice(0, 3).map((b) => (
                            <img key={b.id} src={b.badge_icon} alt={b.title} className="w-4 h-4 object-contain shrink-0" />
                          ))}
                        </div>
                        <div className="text-[10px] font-bold text-[#8C829E]">
                          {app.author?.experience || 'Митець'}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${avail.badge}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${avail.dot}`} />
                      {avail.label}
                    </span>
                  </div>

                  {/* Title & Short Description */}
                  <div>
                    <h3 className="text-sm font-extrabold text-[#2B243A] leading-snug">{app.title}</h3>
                    <p className="text-xs text-[#6F6680] line-clamp-2 mt-0.5">{app.description}</p>
                  </div>

                  {/* Grades preview */}
                  {grades.length > 0 && (
                    <div className="rounded-2xl bg-[#FBF7F2] border border-[#EAE1D7] p-2.5 space-y-1.5">
                      {grades.map((g, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#2B243A] truncate">{g.name || 'Послуга'}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            {g.duration && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#8C829E]">
                                <Clock className="w-3 h-3" />
                                {g.duration}
                              </span>
                            )}
                            {g.price && (
                              <span className="font-extrabold text-[#1D7A4F]">
                                {g.is_addon ? '+ ' : ''}
                                {g.price} {currency}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Software chips */}
                  {swList.length > 0 && (
                    <div className="flex items-center flex-wrap gap-1">
                      <Laptop className="w-3 h-3 text-[#8C829E] shrink-0" />
                      {swList.slice(0, 5).map((sw) => (
                        <span
                          key={sw}
                          className="px-2 py-0.5 rounded-full bg-[#E2F5EB] text-[#1D7A4F] text-[10px] font-bold"
                        >
                          {sw}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Action button */}
                  {!isOwn && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRespond(app);
                      }}
                      className="w-full py-2 rounded-2xl bg-[#6C53A8] hover:bg-[#5D4696] text-white text-xs font-extrabold shadow-xs active:scale-[0.98] transition cursor-pointer"
                    >
                      {app.has_chat ? '💬 Написати виконавцю' : 'Відгукнутися / Замовити'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
