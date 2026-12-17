import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Filter, Search, X } from 'lucide-react';
import type { ItemsQuery, Topic, TrackKind } from '../api/types';

export function FilterBar({
  query,
  onChange,
  topics,
  trackKind,
}: {
  query: ItemsQuery;
  onChange: (next: Partial<ItemsQuery>) => void;
  topics: Topic[];
  trackKind: TrackKind;
}) {
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (dropRef.current && !dropRef.current.contains(e.target as Node)) setTopicsOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const selectedTopics = query.topicIds ?? [];
  const toggleTopic = (id: string) => {
    const next = selectedTopics.includes(id)
      ? selectedTopics.filter((x) => x !== id)
      : [...selectedTopics, id];
    onChange({ topicIds: next, page: 1 });
  };

  const activeFilterCount =
    (query.status && query.status !== 'all' ? 1 : 0) +
    (query.difficulty && query.difficulty !== 'all' ? 1 : 0) +
    (selectedTopics.length > 0 ? 1 : 0) +
    (query.hideSolved ? 1 : 0) +
    (query.sort && query.sort !== 'default' ? 1 : 0);

  const resetAll = () =>
    onChange({
      q: '',
      status: 'all',
      difficulty: 'all',
      topicIds: [],
      sort: 'default',
      hideSolved: false,
      page: 1,
    });

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Filter by status"
        value={query.status ?? 'all'}
        onChange={(e) => onChange({ status: e.target.value as ItemsQuery['status'], page: 1 })}
        className="input w-auto py-1.5 text-xs"
      >
        <option value="all">All statuses</option>
        <option value="unsolved">Unsolved</option>
        {trackKind === 'aptitude' && <option value="in-progress">In progress</option>}
        <option value="solved">In revision</option>
        <option value="mastered">Mastered</option>
        <option value="due">Due now</option>
      </select>

      {trackKind !== 'aptitude' && (
        <select
          aria-label="Filter by difficulty"
          value={query.difficulty ?? 'all'}
          onChange={(e) => onChange({ difficulty: e.target.value as ItemsQuery['difficulty'], page: 1 })}
          className="input w-auto py-1.5 text-xs"
        >
          <option value="all">Any difficulty</option>
          <option value="basic">Easy</option>
          <option value="core">Medium</option>
          <option value="pro">Hard</option>
        </select>
      )}

      {topics.length > 1 && (
        <div className="relative" ref={dropRef}>
          <button
            type="button"
            onClick={() => setTopicsOpen((o) => !o)}
            className="btn-outline py-1.5 text-xs"
          >
            Topics {selectedTopics.length > 0 ? `(${selectedTopics.length})` : ''}
            <ChevronDown className="h-3.5 w-3.5 text-muted" />
          </button>
          {topicsOpen && (
            <div className="absolute left-0 z-30 mt-1.5 max-h-72 w-64 overflow-y-auto rounded-lg border border-line bg-card/90 p-2 shadow-xl backdrop-blur-xl">
              <div className="mb-1 flex items-center justify-between px-2 py-1 text-xs text-muted">
                <span>Filter topics</span>
                {selectedTopics.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChange({ topicIds: [], page: 1 })}
                    className="text-primary hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
              {topics.map((t) => (
                <label
                  key={t._id}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-card2"
                >
                  <input
                    type="checkbox"
                    checked={selectedTopics.includes(t._id)}
                    onChange={() => toggleTopic(t._id)}
                    className="accent-[#C96442]"
                  />
                  <span className="flex-1 truncate">{t.name}</span>
                  <span className="text-[11px] text-muted">
                    {t.done}/{t.counts.total}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      <select
        aria-label="Sort items"
        value={query.sort ?? 'default'}
        onChange={(e) => onChange({ sort: e.target.value as ItemsQuery['sort'], page: 1 })}
        className="input w-auto py-1.5 text-xs"
      >
        <option value="default">Sheet order</option>
        {trackKind !== 'aptitude' && <option value="difficulty">Difficulty</option>}
        <option value="due">Due soonest</option>
      </select>

      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-1.5 text-xs text-muted transition hover:bg-card2 hover:text-fg">
        <input
          type="checkbox"
          checked={Boolean(query.hideSolved)}
          onChange={(e) => onChange({ hideSolved: e.target.checked, page: 1 })}
          className="accent-[#C96442]"
        />
        <span>Hide solved</span>
      </label>

      {(activeFilterCount > 0 || query.q) && (
        <button type="button" onClick={resetAll} className="btn-ghost py-1.5 text-xs">
          <X className="h-3.5 w-3.5" /> Reset
        </button>
      )}
    </div>
  );

  return (
    <div className="sticky top-12 z-20 rounded-lg border border-line bg-app/80 p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] backdrop-blur-xl">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            ref={searchRef}
            type="search"
            value={query.q ?? ''}
            onChange={(e) => onChange({ q: e.target.value, page: 1 })}
            placeholder="Search problems or questions… (/)"
            className="input py-1.5 pl-9 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((o) => !o)}
          className="btn-outline relative py-1.5 text-xs md:hidden"
        >
          <Filter className="h-3.5 w-3.5" />
          Filters
          {activeFilterCount > 0 && (
            <span className="ml-1 rounded-full bg-primary px-1.5 text-[10px] text-white">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>
      <div className="mt-2.5 hidden md:block">{controls}</div>
      {mobileOpen && <div className="mt-2.5 md:hidden">{controls}</div>}
    </div>
  );
}
