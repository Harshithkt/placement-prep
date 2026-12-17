import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Clock,
  Code2,
  ExternalLink,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Timer,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { ItemDetailResponse } from '../api/types';
import { errMsg, useAsync } from '../hooks/useAsync';
import { PLATFORM_LABEL, formatDate, timeAgo } from '../lib/format';
import { formatClock, useFocusTimer } from './FocusContext';
import { useToast } from './Toast';
import { DifficultyPill, DueChip, Skeleton, StageChip, StatusPill } from './ui';

const ACTION_LABELS: Record<string, string> = {
  SOLVE: 'Marked solved',
  REVIEW_REMEMBERED: 'Reviewed — remembered',
  REVIEW_FAST: 'Reviewed — fast (<2m, skipped stage)',
  REVIEW_FORGOT: 'Reviewed — forgot (restarted R1)',
  SNOOZE: 'Snoozed +1d',
  RESET: 'Reset to unsolved',
  NEED_REVISION: 'Scheduled for revision (+3d)',
  PRACTICE: 'Logged practice',
  FOCUS: 'Focus session',
  MASTERED: 'Mastered',
};

const MISTAKE_LABEL: Record<string, string> = {
  edge_case: 'Edge case',
  concept_gap: 'Concept gap',
  silly_error: 'Silly error',
  needed_hint: 'Needed hint',
  timeout: 'Timed out',
};

export function ItemDrawer({
  itemId,
  onClose,
  onMutated,
}: {
  itemId: string | null;
  onClose: () => void;
  onMutated: () => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const focus = useFocusTimer();

  const { data, loading, reload } = useAsync<ItemDetailResponse | null>(
    (sig) => (itemId ? api.item(itemId, sig) : Promise.resolve(null)),
    [itemId],
  );

  const [keyInsight, setKeyInsight] = useState('');
  const [insightState, setInsightState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [notes, setNotes] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const hydratedIdRef = useRef<string | null>(null);
  const notesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (data?.item && hydratedIdRef.current !== data.item._id) {
      hydratedIdRef.current = data.item._id;
      setKeyInsight(data.item.keyInsight ?? '');
      setNotes(data.item.notes ?? '');
      setInsightState('idle');
      setSaveState('idle');
    }
    if (!itemId) hydratedIdRef.current = null;
  }, [data, itemId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && itemId) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [itemId, onClose]);

  const handleInsightChange = (val: string) => {
    setKeyInsight(val);
    if (!itemId) return;
    setInsightState('saving');
    if (insightTimerRef.current) clearTimeout(insightTimerRef.current);
    insightTimerRef.current = setTimeout(async () => {
      try {
        await api.updateItem(itemId, { keyInsight: val });
        setInsightState('saved');
        onMutated();
      } catch (e) {
        setInsightState('idle');
        toast.error(errMsg(e));
      }
    }, 600);
  };

  const handleNotesChange = (val: string) => {
    setNotes(val);
    if (!itemId) return;
    setSaveState('saving');
    if (notesTimerRef.current) clearTimeout(notesTimerRef.current);
    notesTimerRef.current = setTimeout(async () => {
      try {
        await api.updateItem(itemId, { notes: val });
        setSaveState('saved');
        onMutated();
      } catch (e) {
        setSaveState('idle');
        toast.error(errMsg(e));
      }
    }, 800);
  };

  useEffect(
    () => () => {
      if (notesTimerRef.current) clearTimeout(notesTimerRef.current);
      if (insightTimerRef.current) clearTimeout(insightTimerRef.current);
    },
    [],
  );

  if (!itemId) return null;

  const item = data?.item;
  const logs = data?.logs ?? [];
  const today = data?.today ?? '';

  const isThisFocusing = Boolean(item && focus.session?.itemId === item._id);
  const totalFocusMin = item?.totalTimeSec ? Math.max(1, Math.round(item.totalTimeSec / 60)) : 0;

  const runAction = async (fn: () => Promise<unknown>, okText: string) => {
    try {
      await fn();
      toast.success(okText);
      await reload(true);
      onMutated();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-sm" onClick={onClose}>
      <aside
        onClick={(e) => e.stopPropagation()}
        className="animate-slide-in flex h-full w-full max-w-lg flex-col border-l border-line bg-app/90 shadow-2xl backdrop-blur-xl"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="text-[11px] text-muted">
              {item ? `${item.trackName}${item.topicName ? ` · ${item.topicName}` : ''}` : 'Loading…'}
            </div>
            <h2 className="mt-0.5 text-base font-semibold leading-snug">{item?.title ?? '…'}</h2>
          </div>
          <button onClick={onClose} className="btn-ghost p-1" aria-label="Close drawer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {loading || !item ? (
            <div className="space-y-3">
              <Skeleton className="h-10" />
              <Skeleton className="h-24" />
              <Skeleton className="h-32" />
            </div>
          ) : (
            <>
              {/* Status row */}
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusPill status={item.status} />
                <DifficultyPill difficulty={item.difficulty} />
                <StageChip stage={item.revisionStage} nextReviewAt={item.nextReviewAt} />
                <DueChip stage={item.revisionStage} nextReviewAt={item.nextReviewAt} today={today} />
                {totalFocusMin > 0 && (
                  <span className="chip border-line bg-card2 font-mono text-muted">
                    <Timer className="h-3 w-3" /> {totalFocusMin}m logged
                  </span>
                )}
              </div>

              {/* #1 One-line "Gotcha" (keyInsight) */}
              <div className="rounded-md border border-primary/30 bg-primary-soft/40 p-3">
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="drawer-insight" className="text-[11px] font-semibold text-primary">
                    One-line gotcha (for fast pre-interview skim)
                  </label>
                  <span className="font-mono text-[10px] text-muted">
                    {insightState === 'saving'
                      ? 'Saving…'
                      : insightState === 'saved'
                        ? 'Saved'
                        : `${keyInsight.length}/280`}
                  </span>
                </div>
                <input
                  id="drawer-insight"
                  maxLength={280}
                  value={keyInsight}
                  onChange={(e) => handleInsightChange(e.target.value)}
                  placeholder="e.g. Sort by end time; shrink window while freq[c] > 1"
                  className="input bg-card text-xs"
                />
              </div>

              {/* #6 Pomodoro Focus Timer with Auto Time-Log */}
              <div className="card p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-fg">
                    <Timer className="h-3.5 w-3.5 text-muted" />
                    Focus timer
                    {totalFocusMin > 0 && (
                      <span className="font-mono text-[11px] text-muted">({totalFocusMin}m total)</span>
                    )}
                  </div>

                  {isThisFocusing && focus.session ? (
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-sm font-semibold text-primary tabular">
                        {formatClock(
                          focus.session.mode === 'countdown'
                            ? Math.max(0, focus.session.targetSec - focus.session.elapsedSec)
                            : focus.session.elapsedSec,
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={focus.togglePause}
                        className="btn-outline px-2 py-1 text-xs"
                      >
                        {focus.session.running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await focus.finishAndLog();
                          await reload(true);
                          onMutated();
                        }}
                        className="btn-primary px-2 py-1 text-xs"
                      >
                        <Check className="h-3 w-3" /> Log
                      </button>
                      <button type="button" onClick={focus.discard} className="btn-ghost px-1.5 py-1 text-xs">
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {[15, 25, 45].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => focus.start(item, m)}
                          className="btn-outline px-2 py-1 font-mono text-[11px]"
                        >
                          {m}m
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => focus.start(item, 0)}
                        className="btn-outline px-2 py-1 text-[11px]"
                        title="Count-up stopwatch"
                      >
                        Stopwatch
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Meta grid */}
              <div className="card grid grid-cols-2 gap-3 p-3.5 text-xs">
                <div>
                  <div className="text-[11px] text-muted">Next review</div>
                  <div className="mt-0.5 font-mono font-medium">
                    {item.revisionStage === 4
                      ? 'Mastered'
                      : item.nextReviewAt
                        ? formatDate(item.nextReviewAt)
                        : 'Not scheduled'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-muted">Times solved</div>
                  <div className="mt-0.5 font-mono font-medium">{item.solveCount}</div>
                </div>
                {item.kind === 'aptitude-topic' && (
                  <div className="col-span-2 flex items-center justify-between border-t border-line pt-2.5">
                    <div>
                      <div className="text-[11px] text-muted">Practice count</div>
                      <div className="mt-0.5 font-mono font-medium text-sky-700 dark:text-sky-300">
                        {item.practicedCount} / {item.targetCount ?? 20}
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {[1, 5, 10].map((n) => (
                        <button
                          key={n}
                          onClick={() => runAction(() => api.practice(item._id, n), `Logged +${n}`)}
                          className="btn-outline px-2 py-1 font-mono text-xs"
                        >
                          <Plus className="h-3 w-3" />
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {item.url && (
                  <div className="col-span-2 border-t border-line pt-2.5">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open on {item.platform ? PLATFORM_LABEL[item.platform] : 'external site'}
                    </a>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap gap-2">
                {item.kind === 'problem' && (
                  <button
                    onClick={() => {
                      onClose();
                      navigate(`/solve/${item._id}`);
                    }}
                    className="btn-primary text-xs"
                  >
                    <Code2 className="h-3.5 w-3.5" /> Open editor
                  </button>
                )}
                {item.revisionStage === 0 && (
                  <button
                    onClick={() => runAction(() => api.solve(item._id), 'Solved — R1 scheduled (+3d)')}
                    className={item.kind === 'problem' ? 'btn-outline text-xs' : 'btn-primary text-xs'}
                  >
                    <Check className="h-3.5 w-3.5" /> Mark solved (+3d)
                  </button>
                )}
                <button
                  onClick={() => navigate(`/ask?itemId=${item._id}`)}
                  className="btn-outline text-xs"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-muted" /> Ask AI
                </button>
                <button
                  onClick={() => runAction(() => api.needRevision(item._id), 'Scheduled for revision (+3d)')}
                  className="btn-outline text-xs"
                >
                  <RotateCw className="h-3.5 w-3.5 text-muted" /> Need revision
                </button>
                {item.revisionStage > 0 && (
                  <button
                    onClick={() => runAction(() => api.unsolve(item._id), 'Reset to unsolved')}
                    className="btn-ghost text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Mark unsolved
                  </button>
                )}
              </div>

              {/* Detailed notes */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="drawer-notes" className="label mb-0">
                    Detailed notes & approach
                  </label>
                  <span className="font-mono text-[10px] text-muted">
                    {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : `${notes.length}/5000`}
                  </span>
                </div>
                <textarea
                  id="drawer-notes"
                  rows={6}
                  maxLength={5000}
                  value={notes}
                  onChange={(e) => handleNotesChange(e.target.value)}
                  placeholder="Write intuition, edge cases, complexity, or alternative approaches…"
                  className="input resize-y text-xs leading-relaxed"
                />
              </div>

              {/* Revision & focus timeline */}
              <div>
                <h3 className="label">Activity log</h3>
                {logs.length === 0 ? (
                  <p className="text-xs text-muted">No activity logged yet.</p>
                ) : (
                  <ol className="relative ml-2 space-y-2.5 border-l border-line pl-4">
                    {logs.map((l) => (
                      <li key={l._id} className="relative text-xs">
                        <span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full border border-app bg-muted" />
                        <div className="flex flex-wrap items-center gap-1.5 font-medium">
                          <span>{ACTION_LABELS[l.action] ?? l.action}</span>
                          {l.mistakeType && (
                            <span className="rounded bg-red-50 px-1.5 py-0.2 text-[10px] font-medium text-red-700 dark:bg-red-500/15 dark:text-red-300">
                              {MISTAKE_LABEL[l.mistakeType] ?? l.mistakeType}
                            </span>
                          )}
                          {l.durationSec && l.durationSec >= 10 && (
                            <span className="font-mono text-[10px] text-muted">
                              {formatClock(l.durationSec)}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted">
                          <Clock className="h-3 w-3" />
                          <span>{l.date ? formatDate(l.date) : timeAgo(l.at)}</span>
                          <span>
                            (stage {l.stageFrom} → {l.stageTo})
                          </span>
                          {l.note && <span>· {l.note}</span>}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
