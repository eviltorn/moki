import { useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { CATEGORY_META, EXPERIENCE_LEVELS, GENDER_OPTIONS, TIMEZONES } from '../constants';
import type { AppCategory, FilterState, GenderOption } from '../types';
import { TagSelector } from './TagSelector';

interface Props {
  initial: FilterState;
  canShowNsfw?: boolean;
  onClose: () => void;
  onApply: (next: FilterState) => void;
}

export function FiltersModal({ initial, canShowNsfw = true, onClose, onApply }: Props) {
  const [state, setState] = useState<FilterState>(initial);

  const toggleCategory = (cat: AppCategory) => {
    setState((s) => ({
      ...s,
      categories: s.categories.includes(cat) ? s.categories.filter((c) => c !== cat) : [...s.categories, cat],
    }));
  };

  const reset = () => {
    setState({
      categories: [],
      tags: [],
      experience: 'Будь-який',
      timezone: 'Будь-який',
      gender: 'all',
      ageRange: 'all',
      activeOnly: false,
      hideAi: false,
      showNsfw: false,
    });
  };

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      className="absolute inset-0 z-50 bg-[#FBF7F2] flex flex-col"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[#EAE1D7] flex items-center justify-between">
        <button onClick={reset} className="text-xs font-bold text-[#6C53A8] cursor-pointer">
          Скинути
        </button>
        <h2 className="text-lg font-extrabold text-[#2B243A]">Фільтри</h2>
        <button
          onClick={onClose}
          className="w-8 h-8 rounded-full hover:bg-[#EDE6F7] flex items-center justify-center text-[#2B243A] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Categories */}
        <div>
          <h3 className="text-sm font-extrabold text-[#2B243A] mb-2">Категорія заявки</h3>
          <div className="space-y-1.5">
            {(Object.keys(CATEGORY_META) as AppCategory[]).map((cat) => {
              const checked = state.categories.includes(cat);
              return (
                <label
                  key={cat}
                  onClick={() => toggleCategory(cat)}
                  className="flex items-center justify-between py-1.5 cursor-pointer select-none"
                >
                  <span className="text-sm font-semibold text-[#3B3250]">{CATEGORY_META[cat].label}</span>
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center transition ${
                      checked ? 'bg-[#6C53A8] border-[#6C53A8] text-white' : 'bg-white border-[#CFC4B8]'
                    }`}
                  >
                    {checked && <span className="text-xs font-bold">✓</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Grouped Tags under spoilers */}
        <div>
          <h3 className="text-sm font-extrabold text-[#2B243A] mb-2">Напрямки / теги</h3>
          <TagSelector
            selected={state.tags}
            onChange={(tags) => setState((s) => ({ ...s, tags }))}
            maxTags={15}
          />
        </div>

        {/* Extra */}
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold text-[#2B243A]">Додатково</h3>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-[#3B3250]">Вік митця</span>
            <select
              value={state.ageRange}
              onChange={(e) => setState((s) => ({ ...s, ageRange: e.target.value as FilterState['ageRange'] }))}
              className="rounded-xl bg-white border border-[#E4DAD0] px-3 py-1.5 text-sm font-semibold text-[#2B243A] focus:outline-none focus:border-[#6C53A8]"
            >
              <option value="all">Будь-який</option>
              <option value="13-17">13-17 років</option>
              <option value="18+">18+ років</option>
              <option value="21+">21+ років</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-[#3B3250]">Стать / займенники</span>
            <select
              value={state.gender}
              onChange={(e) => setState((s) => ({ ...s, gender: e.target.value as 'all' | GenderOption }))}
              className="rounded-xl bg-white border border-[#E4DAD0] px-3 py-1.5 text-sm font-semibold text-[#2B243A] focus:outline-none focus:border-[#6C53A8]"
            >
              <option value="all">Будь-яка</option>
              {GENDER_OPTIONS.filter((g) => g.value !== 'unspecified').map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-[#3B3250]">Рівень досвіду</span>
            <select
              value={state.experience}
              onChange={(e) => setState((s) => ({ ...s, experience: e.target.value }))}
              className="rounded-xl bg-white border border-[#E4DAD0] px-3 py-1.5 text-sm font-semibold text-[#2B243A] focus:outline-none focus:border-[#6C53A8]"
            >
              {EXPERIENCE_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-[#3B3250]">Часовий пояс</span>
            <select
              value={state.timezone}
              onChange={(e) => setState((s) => ({ ...s, timezone: e.target.value }))}
              className="rounded-xl bg-white border border-[#E4DAD0] px-3 py-1.5 text-sm font-semibold text-[#2B243A] focus:outline-none focus:border-[#6C53A8]"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <ToggleRow
            label="Лише активні (онлайн)"
            checked={state.activeOnly}
            onToggle={() => setState((s) => ({ ...s, activeOnly: !s.activeOnly }))}
          />
          <ToggleRow
            label="Приховати ШІ-арт 🤖"
            checked={state.hideAi}
            onToggle={() => setState((s) => ({ ...s, hideAi: !s.hideAi }))}
          />
          {canShowNsfw && (
            <ToggleRow
              label="Показувати 18+ NSFW (мені є 18)"
              checked={state.showNsfw}
              onToggle={() => setState((s) => ({ ...s, showNsfw: !s.showNsfw }))}
            />
          )}
        </div>
      </div>

      {/* Footer CTA */}
      <div className="p-4 border-t border-[#EAE1D7]">
        <button
          onClick={() => onApply(state)}
          className="w-full py-3.5 rounded-2xl bg-[#6C53A8] hover:bg-[#5B4394] text-white font-extrabold text-base shadow-md active:scale-[0.98] transition cursor-pointer"
        >
          Застосувати
        </button>
      </div>
    </motion.div>
  );
}

function ToggleRow({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <div className="flex items-center justify-between pt-1">
      <span className="text-sm font-semibold text-[#3B3250]">{label}</span>
      <button
        type="button"
        onClick={onToggle}
        className={`w-12 h-7 rounded-full p-1 transition cursor-pointer ${checked ? 'bg-[#6C53A8]' : 'bg-[#D8CFC6]'}`}
      >
        <div
          className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}
