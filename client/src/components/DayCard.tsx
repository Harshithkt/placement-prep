import { Link } from 'react-router-dom';
import {
  BookOpen,
  Brain,
  Check,
  Code2,
  ExternalLink,
  FastForward,
  Lightbulb,
  RotateCw,
  SkipForward,
  Timer,
  Trash2,
} from 'lucide-react';
import type { PlanTask, StudyPlan, TaskType } from '../api/types';
import { formatDate } from '../lib/format';

const TYPE_META: Record<TaskType, { icon: typeof Code2; color: string; pill: string; label: string }> = {
  solve: {
    icon: Code2,
    color: 'text-primary',
    pill: 'bg-primary-soft text-primary border-primary/20',
    label: 'Coding',
  },
  revise: {
    icon: RotateCw,
    color: 'text-amber-700 dark:text-amber-300',
    pill: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
    label: 'Revision',
  },
  theory: {
    icon: BookOpen,
    color: 'text-emerald-700 dark:text-emerald-300',
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
    label: 'CS Theory',
  },
  aptitude: {
    icon: Brain,
    color: 'text-sky-700 dark:text-sky-300',
    pill: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/30',
    label: 'Aptitude',
  },
  mock: {
    icon: Timer,
    color: 'text-muted',
    pill: 'bg-card2 text-muted border-line',
    label: 'Recall',
  },
};

export function DayCard({
  date,
  tasks,
  itemsMap,
  today,
  readOnly = false,
  onToggleDone,
  onSkip,
  onRoll,
  onRemove,
}: {
  date: string;
  tasks: PlanTask[];
  itemsMap: StudyPlan['items'];
  today: string;
  readOnly?: boolean;
  onToggleDone?: (task: PlanTask) => void;
  onSkip?: (task: PlanTask) => void;
  onRoll?: (task: PlanTask) => void;
  onRemove?: (task: PlanTask) => void;
}) {
  const isToday = date === today;
  const isPast = date < today;
  const activeTasks = tasks.filter((t) => t.status !== 'rolled');
  const totalMin = activeTasks.reduce((s, t) => s + t.minutes, 0);
  const revMin = activeTasks.filter((t) => t.type === 'revise').reduce((s, t) => s + t.minutes, 0);
  const newMin = Math.max(0, totalMin - revMin);
  const revPct = totalMin > 0 ? Math.round((revMin / totalMin) * 100) : 0;
  const doneCount = activeTasks.filter((t) => t.status === 'done').length;

  return (
    <div className={`card p-5 ${isToday ? 'border-primary/50 ring-1 ring-primary/20' : ''}`}>
      <div className="border-b border-line pb-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-display text-base font-medium">
              {formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' })}
            </span>
            {isToday && <span className="chip border-primary/30 bg-primary-soft text-primary">Today</span>}
          </div>
          <div className="font-mono text-xs text-muted">
            {doneCount}/{activeTasks.length} done · {Math.floor(totalMin / 60) > 0 ? `${Math.floor(totalMin / 60)}h ` : ''}
            {totalMin % 60}m
          </div>
        </div>
        {totalMin > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between font-mono text-[10px] text-muted">
              <span className="text-amber-700 dark:text-amber-300">
                Revision: {revMin}m ({revPct}%)
              </span>
              <span>
                New study: {newMin}m ({100 - revPct}%)
              </span>
            </div>
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-card2">
              {revMin > 0 && <div className="bg-amber-500" style={{ width: `${revPct}%` }} />}
              {newMin > 0 && <div className="bg-primary/80" style={{ width: `${100 - revPct}%` }} />}
            </div>
          </div>
        )}
      </div>

      <div className="mt-3.5 space-y-3">
        {tasks.map((t) => {
          const meta = TYPE_META[t.type] ?? TYPE_META.solve;
          const Icon = meta.icon;
          const isDone = t.status === 'done';
          const isMuted = t.status === 'skipped' || t.status === 'rolled';
          const isSyntheticLive = t._id.startsWith('live-rev-');
          const liveSet = new Set(t.liveDueItemIds ?? []);
          return (
            <div
              key={t._id}
              className={`rounded-xl border border-line/80 bg-app/75 p-3.5 transition ${
                isMuted ? 'opacity-55' : ''
              }`}
            >
              <div className="flex items-start gap-2.5">
                {!readOnly && !isSyntheticLive ? (
                  <button
                    type="button"
                    onClick={() => onToggleDone?.(t)}
                    aria-label={isDone ? 'Mark todo' : 'Mark done'}
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                      isDone
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-line bg-card hover:border-primary/60'
                    }`}
                  >
                    {isDone && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                  </button>
                ) : (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-muted" />
                )}

                <div className="min-w-0 flex-1">
                  {/* Header row */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`chip border px-2 py-0 text-[10px] ${meta.pill}`}>
                        <Icon className="h-3 w-3" /> {meta.label}
                      </span>
                      {t.isLiveSynced && (
                        <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0 font-mono text-[10px] font-semibold text-amber-800">
                          Live due
                        </span>
                      )}
                      {t.energySlot && (
                        <span className="rounded border border-line bg-card px-1.5 py-0 font-mono text-[10px] text-muted">
                          {t.energySlot === 'peak' ? 'Peak' : t.energySlot === 'light' ? 'Light' : 'Std'}
                        </span>
                      )}
                      {(t.priorityBoost ?? 1) > 1 && (
                        <span className="rounded border border-primary/30 bg-primary-soft px-1.5 py-0 font-mono text-[10px] font-medium text-primary">
                          ×{t.priorityBoost} priority
                        </span>
                      )}
                      {t.title && (
                        <span className={`text-sm font-medium ${isDone ? 'line-through text-muted' : 'text-fg'}`}>
                          {t.title}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] font-medium text-muted">{t.minutes} min</span>
                  </div>

                  {/* Why today (L4 Stage 2 Tactical rationale) */}
                  {t.whyToday && !isDone && (
                    <p className="mt-1 text-[11px] font-medium text-fg/75">{t.whyToday}</p>
                  )}

                  {/* Description */}
                  <p className={`mt-1.5 text-xs leading-relaxed ${isDone ? 'line-through text-muted' : 'text-fg/85'}`}>
                    {t.description}
                  </p>

                  {/* Clickable linked items */}
                  {t.itemIds.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {t.itemIds.map((id) => {
                        const it = itemsMap[id];
                        if (!it) return null;
                        const itemDone = it.status === 'solved' || it.status === 'mastered';
                        const isLiveDueItem = t.type === 'revise' && liveSet.has(id);
                        const isYoutube = Boolean(it.url && it.url.includes('youtube.com'));
                        return (
                          <span key={id} className="inline-flex items-center gap-0.5">
                            <Link
                              to={
                                isLiveDueItem
                                  ? `/revision`
                                  : it.trackKey === 'dsa-a2z' || it.trackKey === 'sql-50'
                                    ? `/solve/${id}`
                                    : `/tracks/${it.trackKey}?item=${id}`
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] transition ${
                                isLiveDueItem
                                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-500'
                                  : itemDone
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                                    : 'border-line bg-card text-fg/85 hover:border-primary/50 hover:text-primary'
                              }`}
                            >
                              {isLiveDueItem ? (
                                <span className="font-mono text-[9px] font-bold">R{it.revisionStage ?? 1}</span>
                              ) : (
                                itemDone && <Check className="h-2.5 w-2.5" />
                              )}
                              {it.title}
                            </Link>
                            {isYoutube && it.url && (
                              <a
                                href={it.url}
                                target="_blank"
                                rel="noreferrer"
                                title="Watch on YouTube"
                                className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-line bg-card text-muted hover:border-primary/50 hover:text-primary"
                              >
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Coach tip */}
                  {t.tip && !isDone && (
                    <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-card px-2.5 py-1.5 text-[11px] text-muted">
                      <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-primary" />
                      <span>{t.tip}</span>
                    </div>
                  )}

                  {/* Action footer */}
                  {!readOnly && (
                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span className="capitalize">
                        {isSyntheticLive ? (
                          <Link to="/revision" className="font-medium text-amber-700 hover:underline">
                            Open Revision Queue →
                          </Link>
                        ) : t.status !== 'todo' ? (
                          t.status
                        ) : (
                          ''
                        )}
                      </span>
                      {!isSyntheticLive && (
                        <div className="flex items-center gap-2.5">
                          {t.type === 'revise' && (
                            <Link to="/revision" className="font-medium text-amber-700 hover:underline">
                              Review queue
                            </Link>
                          )}
                          {t.status === 'todo' && onSkip && (
                            <button
                              type="button"
                              onClick={() => onSkip(t)}
                              className="inline-flex items-center gap-0.5 hover:text-fg"
                            >
                              <SkipForward className="h-3 w-3" /> Skip
                            </button>
                          )}
                          {t.status === 'todo' && onRoll && (isPast || isToday) && (
                            <button
                              type="button"
                              onClick={() => onRoll(t)}
                              className="inline-flex items-center gap-0.5 text-primary hover:underline"
                            >
                              <FastForward className="h-3 w-3" /> Roll
                            </button>
                          )}
                          {onRemove && (
                            <button
                              type="button"
                              onClick={() => onRemove(t)}
                              title="Remove this task from plan"
                              className="inline-flex items-center gap-0.5 hover:text-red-600 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" /> Remove
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
