import type { ReactNode } from 'react';
import {
  AlertCircle,
  BookOpen,
  Boxes,
  Braces,
  Brain,
  Calculator,
  Cpu,
  Database,
  Inbox,
  Network,
  Server,
} from 'lucide-react';
import type { Difficulty, ItemStatus } from '../api/types';
import {
  DIFFICULTY_CLASS,
  DIFFICULTY_LABEL,
  STATUS_META,
  dueInfo,
  formatDate,
  stageLabel,
} from '../lib/format';

const ICON_MAP: Record<string, typeof BookOpen> = {
  Braces,
  Database,
  Server,
  Boxes,
  Cpu,
  Network,
  Calculator,
  Brain,
  BookOpen,
};

export function TrackIcon({ name, className = 'h-4 w-4' }: { name: string; className?: string }) {
  const Icon = ICON_MAP[name] ?? BookOpen;
  return <Icon className={className} />;
}

/** Monochrome neutral icon container (no rainbow icon tiles). */
export function trackTone(_kind: string): string {
  return 'bg-card2 text-muted border border-line';
}

export function StatusPill({ status }: { status: ItemStatus }) {
  const m = STATUS_META[status];
  return (
    <span className={`chip ${m.bg} ${m.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {m.label}
    </span>
  );
}

export function DifficultyPill({ difficulty }: { difficulty: Difficulty | null }) {
  if (!difficulty) return null;
  return <span className={`chip ${DIFFICULTY_CLASS[difficulty]}`}>{DIFFICULTY_LABEL[difficulty]}</span>;
}

export function StageChip({
  stage,
  nextReviewAt,
}: {
  stage: number;
  nextReviewAt?: string | null;
}) {
  const label = stageLabel(stage);
  if (!label) return null;
  const isMastered = stage === 4;
  const title = isMastered
    ? 'Mastered (completed 3/7/30 cycle)'
    : nextReviewAt
      ? `Stage ${stage} of 3 — next review ${formatDate(nextReviewAt)}`
      : `Stage ${stage} of 3`;
  return (
    <span
      title={title}
      className={`chip font-mono ${
        isMastered
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
          : 'border-line bg-card2 text-fg'
      }`}
    >
      {label}
    </span>
  );
}

export function DueChip({
  stage,
  nextReviewAt,
  today,
}: {
  stage: number;
  nextReviewAt: string | null;
  today: string;
}) {
  if (stage < 1 || stage > 3 || !nextReviewAt) return null;
  const info = dueInfo(nextReviewAt, today);
  if (!info) return null;
  return (
    <span title={`Due on ${formatDate(nextReviewAt)}`} className={`chip ${info.className}`}>
      {info.label}
    </span>
  );
}

export function ProgressBar({
  value,
  masteredPct,
  height = 'h-1.5',
}: {
  value: number;
  masteredPct?: number;
  height?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const mClamped = Math.max(0, Math.min(clamped, masteredPct ?? 0));
  return (
    <div className={`w-full overflow-hidden rounded-full bg-card2 ${height}`}>
      <div className="relative h-full w-full">
        <div
          className="h-full rounded-full bg-primary transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
        {mClamped > 0 && (
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-emerald-600 transition-all duration-300"
            style={{ width: `${mClamped}%` }}
          />
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-md border border-line bg-card2 text-muted">
        {icon ?? <Inbox className="h-4 w-4" />}
      </div>
      <h3 className="text-sm font-medium text-fg">{title}</h3>
      {description && <p className="mt-1 max-w-md text-xs text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = 'h-20 w-full' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-card2 ${className}`} />;
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button onClick={onRetry} className="btn-outline py-1 text-xs">
          Retry
        </button>
      )}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-lg border border-line bg-card/90 p-5 shadow-xl backdrop-blur-xl">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-muted">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="btn-outline">
            Cancel
          </button>
          <button onClick={onConfirm} className={danger ? 'btn-danger' : 'btn-primary'}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
