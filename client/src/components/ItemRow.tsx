import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Code2,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Timer,
  Trash2,
} from 'lucide-react';
import type { Item } from '../api/types';
import { PLATFORM_LABEL } from '../lib/format';
import { DifficultyPill, DueChip, StageChip } from './ui';

export function ItemRow({
  item,
  today,
  focused = false,
  onSelect,
  onToggleSolve,
  onNeedRevision,
  onUnsolve,
  onEdit,
  onDelete,
  onLogPractice,
}: {
  item: Item;
  today: string;
  focused?: boolean;
  onSelect: (item: Item) => void;
  onToggleSolve: (item: Item) => void;
  onNeedRevision: (item: Item) => void;
  onUnsolve: (item: Item) => void;
  onEdit: (item: Item) => void;
  onDelete: (item: Item) => void;
  onLogPractice?: (item: Item) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);

  const checked = item.revisionStage >= 1;
  const isApt = item.kind === 'aptitude-topic';
  const target = item.targetCount ?? 20;
  const aptReady = isApt && item.practicedCount >= target && item.revisionStage === 0;
  const minsLogged = item.totalTimeSec ? Math.max(1, Math.round(item.totalTimeSec / 60)) : 0;

  return (
    <div
      className={`group flex flex-col gap-1.5 border-b border-line/70 px-4 py-2.5 transition last:border-b-0 sm:flex-row sm:items-center sm:gap-3 ${
        focused ? 'bg-primary-soft/50 ring-1 ring-inset ring-primary/40' : 'hover:bg-card2/60'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
        <label
          className="relative mt-0.5 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center sm:mt-0"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onToggleSolve(item)}
            aria-label={`Mark ${item.title} as ${checked ? 'unsolved' : 'solved'}`}
            className="peer sr-only"
          />
          <span
            className={`flex h-4 w-4 items-center justify-center rounded border transition ${
              item.revisionStage === 4
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : checked
                  ? 'border-primary bg-primary text-white'
                  : 'border-stone-300 bg-card group-hover:border-fg/60 dark:border-stone-600'
            }`}
          >
            {checked && <Check className="h-3 w-3 stroke-[3]" />}
          </span>
        </label>

        <button
          type="button"
          onClick={() => onSelect(item)}
          className="min-w-0 flex-1 text-left"
        >
          <div
            className={`line-clamp-1 text-[13px] transition group-hover:text-primary ${
              item.revisionStage === 4 ? 'text-muted line-through' : 'font-medium text-fg'
            }`}
          >
            {item.title}
          </div>
          {item.keyInsight && (
            <div className="mt-0.5 line-clamp-1 text-[11px] text-muted">
              Gotcha: {item.keyInsight}
            </div>
          )}
        </button>

        {item.url && (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title={item.platform ? `Open on ${PLATFORM_LABEL[item.platform]}` : 'Open external link'}
            className="shrink-0 rounded p-1 text-muted hover:bg-card2 hover:text-primary"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 pl-6 sm:justify-end sm:pl-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {minsLogged > 0 && (
            <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-muted" title="Total logged focus time">
              <Timer className="h-3 w-3" /> {minsLogged}m
            </span>
          )}
          {isApt && (
            <button
              type="button"
              onClick={() => onLogPractice?.(item)}
              className={`chip cursor-pointer font-mono transition ${
                aptReady
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : item.practicedCount > 0
                    ? 'border-sky-200 bg-sky-50 text-sky-700'
                    : 'border-line bg-card text-muted hover:bg-card2 hover:text-fg'
              }`}
              title="Log practiced problems"
            >
              <Plus className="h-3 w-3" />
              {item.practicedCount}/{target}
            </button>
          )}
          <DifficultyPill difficulty={item.difficulty} />
          <StageChip stage={item.revisionStage} nextReviewAt={item.nextReviewAt} />
          <DueChip stage={item.revisionStage} nextReviewAt={item.nextReviewAt} today={today} />
          {item.kind === 'problem' && (
            <Link
              to={`/solve/${item._id}`}
              onClick={(e) => e.stopPropagation()}
              title="Open in-page code & test-case workbench"
              className="inline-flex items-center gap-1 rounded border border-line bg-card px-2 py-0.5 text-[11px] font-medium text-fg transition hover:border-primary/50 hover:bg-primary-soft/50 hover:text-primary"
            >
              <Code2 className="h-3 w-3" /> Solve
            </Link>
          )}
        </div>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((o) => !o);
            }}
            aria-label="Item actions"
            className="rounded p-1 text-muted hover:bg-card2 hover:text-fg"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 z-30 mt-1 w-44 rounded-lg border border-line bg-card/90 py-1 text-xs shadow-xl backdrop-blur-xl">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onSelect(item);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-card2"
              >
                <ExternalLink className="h-3.5 w-3.5 text-muted" /> Open notes & timer
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onNeedRevision(item);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-card2"
              >
                <RotateCw className="h-3.5 w-3.5 text-primary" /> Need revision (+3d)
              </button>
              {item.revisionStage > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onUnsolve(item);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-card2"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-muted" /> Mark unsolved
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEdit(item);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-card2"
              >
                <Pencil className="h-3.5 w-3.5 text-muted" /> Edit
              </button>
              {item.isCustom && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(item);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
