import type { Difficulty, Item, ItemStatus, Platform } from '../api/types';

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { basic: 'Easy', core: 'Medium', pro: 'Hard' };

export const DIFFICULTY_CLASS: Record<Difficulty, string> = {
  basic: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300',
  core: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300',
  pro: 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300',
};

/** Readable status colors tuned for warm light theme + dark fallback. */
export const STATUS_META: Record<ItemStatus, { label: string; text: string; bg: string; dot: string }> = {
  unsolved: {
    label: 'Unsolved',
    text: 'text-stone-600 dark:text-stone-400',
    bg: 'bg-stone-100 border-stone-200 dark:bg-stone-500/10 dark:border-stone-500/30',
    dot: 'bg-stone-400',
  },
  'in-progress': {
    label: 'In progress',
    text: 'text-sky-700 dark:text-sky-300',
    bg: 'bg-sky-50 border-sky-200 dark:bg-sky-500/10 dark:border-sky-500/30',
    dot: 'bg-sky-500',
  },
  solved: {
    label: 'In revision',
    text: 'text-emerald-700 dark:text-emerald-300',
    bg: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/30',
    dot: 'bg-emerald-500',
  },
  mastered: {
    label: 'Mastered',
    text: 'text-violet-700 dark:text-violet-300',
    bg: 'bg-violet-50 border-violet-200 dark:bg-violet-500/10 dark:border-violet-500/30',
    dot: 'bg-violet-500',
  },
};

export const PLATFORM_LABEL: Record<Platform, string> = {
  leetcode: 'LeetCode',
  gfg: 'GeeksforGeeks',
  tuf: 'takeUforward',
  naukri: 'Code360',
  hackerrank: 'HackerRank',
  custom: 'Link',
};

export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export type DueKind = 'today' | 'overdue' | 'future';

export function dueInfo(
  nextReviewAt: string | null,
  today: string,
): { kind: DueKind; label: string; className: string } | null {
  if (!nextReviewAt) return null;
  const gap = diffDays(today, nextReviewAt);
  if (gap === 0)
    return {
      kind: 'today',
      label: 'Due today',
      className:
        'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300',
    };
  if (gap < 0)
    return {
      kind: 'overdue',
      label: `Overdue ${-gap}d`,
      className:
        'border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300',
    };
  return { kind: 'future', label: `in ${gap}d`, className: 'border-line bg-card2 text-muted' };
}

export function isDue(item: Pick<Item, 'revisionStage' | 'nextReviewAt'>, today: string): boolean {
  return item.revisionStage >= 1 && item.revisionStage <= 3 && !!item.nextReviewAt && item.nextReviewAt <= today;
}

export function stageLabel(stage: number): string | null {
  if (stage >= 1 && stage <= 3) return `R${stage}`;
  if (stage === 4) return '✓';
  return null;
}

export function nextIntervalLabel(stage: number): string {
  if (stage === 1) return '+7d';
  if (stage === 2) return '+30d';
  return 'Mastered';
}

export function formatDate(
  iso: string | null | undefined,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' },
): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' });
}

export function timeAgo(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const s = Math.max(0, (Date.now() - new Date(dateStr).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  const d = Math.floor(s / 86400);
  if (d < 30) return `${d}d ago`;
  return `${Math.floor(d / 30)}mo ago`;
}

export function pct(n: number, d: number): number {
  return d > 0 ? Math.round((n / d) * 1000) / 10 : 0;
}
