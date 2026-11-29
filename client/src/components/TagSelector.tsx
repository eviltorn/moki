import { useState } from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import { ALL_TAGS, hasProfanity, TAG_GROUPS } from '../constants';

interface Props {
  selected: string[];
  onChange: (next: string[]) => void;
  allowCustom?: boolean;
  maxTags?: number;
  maxPerGroup?: number;
}

export function TagSelector({
  selected,
  onChange,
  allowCustom = false,
  maxTags = 9,
  maxPerGroup,
}: Props) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(TAG_GROUPS.map((g) => [g.id, Boolean(g.defaultOpen)]))
  );
  const [customInput, setCustomInput] = useState('');
  const [limitNotice, setLimitNotice] = useState('');

  const customTags = selected.filter((t) => !ALL_TAGS.includes(t));

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleTag = (tag: string, groupTags?: string[]) => {
    setLimitNotice('');
    if (selected.includes(tag)) {
      onChange(selected.filter((t) => t !== tag));
      return;
    }
    if (selected.length >= maxTags) {
      setLimitNotice(`Максимум ${maxTags} тегів загалом`);
      return;
    }
    if (maxPerGroup && groupTags) {
      const countInGroup = groupTags.filter((t) => selected.includes(t)).length;
      if (countInGroup >= maxPerGroup) {
        setLimitNotice(`Максимум ${maxPerGroup} теги з однієї категорії`);
        return;
      }
    }
    onChange([...selected, tag]);
  };

  const addCustomTag = () => {
    const clean = customInput.trim().replace(/^#/, '').slice(0, 28);
    if (!clean) return;
    if (clean.length < 2) {
      setLimitNotice('Мінімум 2 символи');
      return;
    }
    if (hasProfanity(clean)) {
      setLimitNotice('Тег містить нецензурну лексику');
      return;
    }
    if (selected.includes(clean)) {
      setCustomInput('');
      setLimitNotice('');
      return;
    }
    if (selected.length >= maxTags) {
      setLimitNotice(`Максимум ${maxTags} тегів загалом`);
      return;
    }
    onChange([...selected, clean]);
    setCustomInput('');
    setLimitNotice('');
  };

  return (
    <div className="space-y-2">
      {/* Counter */}
      <div className="flex items-center justify-between text-[11px] font-bold text-[#6F6680] px-0.5">
        <span>
          Обрано: <span className="text-[#6C53A8]">{selected.length}</span> / {maxTags}
        </span>
        {maxPerGroup && <span>до {maxPerGroup} з категорії</span>}
      </div>

      {limitNotice && (
        <div className="text-[11px] font-bold text-[#D64B5A] bg-rose-50 border border-rose-200 rounded-xl px-3 py-1.5">
          {limitNotice}
        </div>
      )}

      {/* Grouped collapsible spoilers */}
      {TAG_GROUPS.map((group) => {
        const isOpen = openGroups[group.id];
        const countInGroup = group.tags.filter((t) => selected.includes(t)).length;

        return (
          <div
            key={group.id}
            className={`rounded-2xl border overflow-hidden ${
              group.isAdult ? 'border-[#E47982]/40 bg-[#FFF7F8]' : 'border-[#E6DDD2] bg-white'
            }`}
          >
            <button
              type="button"
              onClick={() => toggleGroup(group.id)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-left cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold text-[#2B243A]">{group.title}</span>
                {countInGroup > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#6C53A8] text-white text-[10px] font-extrabold">
                    {countInGroup}
                    {maxPerGroup ? `/${maxPerGroup}` : ''}
                  </span>
                )}
              </div>
              <ChevronDown
                className={`w-4 h-4 text-[#6F6680] transition-transform ${isOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {isOpen && (
              <div className="px-3 pb-3 pt-0.5 flex flex-wrap gap-1.5">
                {group.tags.map((tag) => {
                  const active = selected.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag, group.tags)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                        active
                          ? group.isAdult
                            ? 'bg-[#D64B5A] border-[#D64B5A] text-white'
                            : 'bg-[#6C53A8] border-[#6C53A8] text-white'
                          : 'bg-[#FBF7F2] border-[#E4DAD0] text-[#3B3250] hover:border-[#6C53A8]/60'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {/* Custom tag creator with profanity check */}
      {allowCustom && (
        <div className="pt-1 space-y-2">
          <div className="flex gap-2">
            <input
              value={customInput}
              onChange={(e) => {
                setCustomInput(e.target.value);
                if (limitNotice) setLimitNotice('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomTag();
                }
              }}
              placeholder="Додати свій тег (напр.: Live2D, VTuber)..."
              maxLength={28}
              className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E4DAD0] text-xs font-semibold focus:outline-none focus:border-[#6C53A8]"
            />
            <button
              type="button"
              onClick={addCustomTag}
              className="px-3 py-2 rounded-xl bg-[#EDE6F7] hover:bg-[#DFD2F2] text-[#5B4196] font-extrabold text-xs flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Додати
            </button>
          </div>

          {customTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {customTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2B243A] text-white text-[11px] font-bold"
                >
                  #{tag}
                  <button
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className="hover:text-[#E47982] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
