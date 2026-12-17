import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Calendar,
  Code2,
  CornerDownLeft,
  Database,
  Home,
  MessageSquare,
  Moon,
  RotateCw,
  Search,
  Settings,
} from 'lucide-react';
import { api } from '../api';
import type { ItemWithContext } from '../api/types';
import { useDebounced } from '../hooks/useAsync';
import { StageChip } from './ui';

interface NavCommand {
  id: string;
  label: string;
  hint: string;
  icon: typeof Home;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onToggleTheme,
}: {
  open: boolean;
  onClose: () => void;
  onToggleTheme: () => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 150);
  const [results, setResults] = useState<ItemWithContext[]>([]);
  const [loading, setLoading] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const navCommands: NavCommand[] = useMemo(
    () => [
      { id: 'nav-today', label: 'Go to Today', hint: 'Overview', icon: Home, run: () => navigate('/') },
      { id: 'nav-rev', label: 'Start Revision Queue', hint: '3·7·30 reviews', icon: RotateCw, run: () => navigate('/revision') },
      { id: 'nav-tracks', label: 'Browse All Tracks', hint: '9 tracks', icon: BookOpen, run: () => navigate('/tracks') },
      { id: 'nav-dsa', label: 'Open DSA Sheet (A2Z)', hint: '412 problems', icon: Code2, run: () => navigate('/tracks/dsa-a2z') },
      { id: 'nav-sql', label: 'Open SQL Sheet', hint: '91 problems', icon: Database, run: () => navigate('/tracks/sql-50') },
      { id: 'nav-plan', label: 'Open Study Plan', hint: 'Planner', icon: Calendar, run: () => navigate('/planner') },
      { id: 'nav-ai', label: 'Ask AI', hint: 'PrepPilot', icon: MessageSquare, run: () => navigate('/ask') },
      { id: 'nav-stats', label: 'Weekly Retention & Analytics', hint: 'Stats', icon: BarChart3, run: () => navigate('/stats') },
      { id: 'nav-set', label: 'Settings', hint: 'Goals, model, backup', icon: Settings, run: () => navigate('/settings') },
      { id: 'act-theme', label: 'Toggle Light / Dark Theme', hint: 'Appearance', icon: Moon, run: onToggleTheme },
    ],
    [navigate, onToggleTheme],
  );

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setLoading(true);
    api
      .searchItems(debounced, 10, ctrl.signal)
      .then((items) => {
        setResults(items);
        setCursor(0);
      })
      .catch(() => {})
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [open, debounced]);

  const filteredNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return navCommands;
    return navCommands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q),
    );
  }, [query, navCommands]);

  const flatEntries = useMemo(() => {
    const list: Array<{ key: string; run: () => void }> = [];
    for (const it of results) {
      list.push({
        key: `item-${it._id}`,
        run: () => navigate(`/tracks/${it.trackKey}?item=${it._id}`),
      });
    }
    for (const c of filteredNav) {
      list.push({ key: c.id, run: c.run });
    }
    return list;
  }, [results, filteredNav, navigate]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCursor((c) => Math.min(flatEntries.length - 1, c + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCursor((c) => Math.max(0, c - 1));
      } else if (e.key === 'Enter' && flatEntries[cursor]) {
        e.preventDefault();
        flatEntries[cursor].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, flatEntries, cursor, onClose]);

  if (!open) return null;

  let idx = 0;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/25 px-4 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-lg border border-line bg-card/90 shadow-2xl backdrop-blur-xl"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 754 problems, gotchas, or jump to a page…"
            className="w-full bg-transparent text-sm text-fg placeholder:text-muted focus:outline-none"
          />
          <kbd className="rounded border border-line bg-card2 px-1.5 py-0.5 font-mono text-[10px] text-muted">
            ESC
          </kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-1.5">
          {results.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted">
                Items {loading ? '· searching…' : ''}
              </div>
              {results.map((it) => {
                const myIdx = idx++;
                const active = myIdx === cursor;
                return (
                  <button
                    key={it._id}
                    type="button"
                    onMouseEnter={() => setCursor(myIdx)}
                    onClick={() => {
                      navigate(`/tracks/${it.trackKey}?item=${it._id}`);
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition ${
                      active ? 'bg-card2 text-fg' : 'text-fg/85 hover:bg-card2/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{it.title}</div>
                      <div className="truncate text-[11px] text-muted">
                        {it.trackName}
                        {it.topicName ? ` · ${it.topicName}` : ''}
                        {it.keyInsight ? ` — "${it.keyInsight}"` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <StageChip stage={it.revisionStage} nextReviewAt={it.nextReviewAt} />
                      {active && <CornerDownLeft className="h-3 w-3 text-muted" />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {filteredNav.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted">
                Commands
              </div>
              {filteredNav.map((c) => {
                const Icon = c.icon;
                const myIdx = idx++;
                const active = myIdx === cursor;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onMouseEnter={() => setCursor(myIdx)}
                    onClick={() => {
                      c.run();
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                      active ? 'bg-card2 text-fg' : 'text-fg/85 hover:bg-card2/60'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5 text-muted" />
                      <span className="font-medium">{c.label}</span>
                    </div>
                    <span className="text-[11px] text-muted">{c.hint}</span>
                  </button>
                );
              })}
            </div>
          )}

          {flatEntries.length === 0 && !loading && (
            <div className="py-8 text-center text-xs text-muted">No matches for &ldquo;{query}&rdquo;.</div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-card2/60 px-3 py-1.5 font-mono text-[10px] text-muted">
          <span>↑↓ Navigate · Enter Open</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
