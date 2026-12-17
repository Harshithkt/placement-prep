import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  ExternalLink,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Zap,
} from 'lucide-react';
import type { ItemWithContext, MistakeType } from '../api/types';
import { nextIntervalLabel, timeAgo } from '../lib/format';
import { formatClock } from './FocusContext';
import { DifficultyPill, DueChip, StageChip } from './ui';

const MISTAKE_OPTIONS: { id: MistakeType; label: string }[] = [
  { id: 'edge_case', label: 'Edge case' },
  { id: 'concept_gap', label: 'Concept gap' },
  { id: 'silly_error', label: 'Silly error' },
  { id: 'needed_hint', label: 'Needed hint' },
];

function defaultTimedLimitSec(item: ItemWithContext): number {
  if (item.kind === 'theory-question') return 5 * 60;
  if (item.difficulty === 'basic') return 15 * 60;
  if (item.difficulty === 'pro') return 35 * 60;
  return 25 * 60;
}

export function ReviewCard({
  item,
  today,
  busy,
  onRemembered,
  onFast,
  onForgot,
  onSnooze,
}: {
  item: ItemWithContext;
  today: string;
  busy: boolean;
  onRemembered: (durationSec?: number) => void;
  onFast: (durationSec?: number) => void;
  onForgot: (mistakeType?: MistakeType | null, durationSec?: number) => void;
  onSnooze: () => void;
}) {
  const [showNotes, setShowNotes] = useState(false);
  const [pickingMistake, setPickingMistake] = useState(false);

  // #3 Timed re-solve mode for Stage 2+ reviews
  const isTimedStage = item.revisionStage >= 2;
  const limitSec = defaultTimedLimitSec(item);
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    setShowNotes(false);
    setPickingMistake(false);
    setTimerRunning(false);
    setElapsedSec(0);
    setTimedOut(false);
  }, [item._id]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (next >= limitSec) {
          setTimerRunning(false);
          setTimedOut(true);
          setPickingMistake(true);
          return limitSec;
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, limitSec]);

  // #8 Shortcuts: Enter / S = Remembered, G = Fast (<2m skip stage), F = Forgot, N = Next/Snooze
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (pickingMistake) {
        if (e.key === 'Escape') setPickingMistake(false);
        return;
      }
      const k = e.key.toLowerCase();
      if (e.key === 'Enter' || k === 's') {
        e.preventDefault();
        if (!timedOut) onRemembered(elapsedSec || undefined);
      } else if (k === 'g') {
        e.preventDefault();
        if (!timedOut) onFast(elapsedSec || undefined);
      } else if (k === 'f') {
        e.preventDefault();
        setPickingMistake(true);
      } else if (k === 'n') {
        e.preventDefault();
        onSnooze();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, pickingMistake, timedOut, elapsedSec, onRemembered, onFast, onSnooze]);

  const nextLabel = nextIntervalLabel(item.revisionStage);
  const fastLabel = item.revisionStage === 1 ? 'Skip → R3 (+30d)' : 'Skip → Mastered';
  const remainingSec = Math.max(0, limitSec - elapsedSec);

  return (
    <div className="card mx-auto max-w-2xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="chip border-line bg-card2 text-muted">
            {item.trackName}
            {item.topicName ? ` · ${item.topicName}` : ''}
          </span>
          <DifficultyPill difficulty={item.difficulty} />
        </div>
        <div className="flex items-center gap-1.5">
          <StageChip stage={item.revisionStage} nextReviewAt={item.nextReviewAt} />
          <DueChip stage={item.revisionStage} nextReviewAt={item.nextReviewAt} today={today} />
        </div>
      </div>

      {/* #3 Timed re-solve bar for Stage 2+ */}
      {isTimedStage && (
        <div
          className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
            timedOut
              ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300'
              : 'border-line bg-card2/70 text-fg'
          }`}
        >
          <div className="flex items-center gap-2">
            {timedOut ? (
              <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
            ) : (
              <Timer className={`h-3.5 w-3.5 ${timerRunning ? 'text-primary animate-pulse' : 'text-muted'}`} />
            )}
            <span className="font-medium">
              {timedOut
                ? 'Timer expired — counts as Forgot'
                : `Stage ${item.revisionStage} timed re-solve (${Math.round(limitSec / 60)}m limit)`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold tabular">{formatClock(remainingSec)}</span>
            {!timedOut && (
              <>
                <button
                  type="button"
                  onClick={() => setTimerRunning((r) => !r)}
                  className="btn-outline px-2 py-0.5 text-xs"
                >
                  {timerRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {timerRunning ? 'Pause' : elapsedSec > 0 ? 'Resume' : 'Start'}
                </button>
                {elapsedSec > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setElapsedSec(0);
                    }}
                    className="btn-ghost px-1.5 py-0.5 text-xs"
                  >
                    Reset
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="mt-5">
        <div className="font-mono text-[11px] font-medium text-primary">
          {item.revisionStage === 3 ? 'Final review → Mastered' : `R${item.revisionStage} → R${item.revisionStage + 1} (${nextLabel})`}
        </div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">{item.title}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted">
          <span>Last activity {timeAgo(item.lastActionAt)}</span>
          {item.url && (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-fg hover:text-primary"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open link
            </a>
          )}
          {item.kind === 'problem' && (
            <Link to={`/solve/${item._id}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              <Code2 className="h-3.5 w-3.5" /> Open editor
            </Link>
          )}
          <Link to={`/ask?itemId=${item._id}`} className="inline-flex items-center gap-1 text-fg hover:text-primary">
            <MessageSquare className="h-3.5 w-3.5" /> Ask AI
          </Link>
        </div>
      </div>

      {/* #1 Gotcha + Notes reveal box */}
      <div className="mt-5 rounded-md border border-line bg-card2/60 p-3.5">
        <button
          type="button"
          onClick={() => setShowNotes((s) => !s)}
          className="flex w-full items-center justify-between text-left text-xs font-medium text-fg"
        >
          <span>{showNotes ? 'Hide gotcha & notes' : 'Reveal gotcha & notes (recall first)'}</span>
          {showNotes ? <ChevronUp className="h-4 w-4 text-muted" /> : <ChevronDown className="h-4 w-4 text-muted" />}
        </button>
        {showNotes && (
          <div className="mt-2.5 space-y-2.5 border-t border-line pt-2.5 text-xs">
            {item.keyInsight?.trim() && (
              <div className="rounded border border-primary/30 bg-primary-soft/50 px-2.5 py-2 text-fg">
                <span className="font-semibold text-primary">Gotcha: </span>
                {item.keyInsight}
              </div>
            )}
            <div className="whitespace-pre-wrap leading-relaxed text-fg">
              {item.notes?.trim() ? item.notes : <span className="text-muted">No detailed notes saved.</span>}
            </div>
          </div>
        )}
      </div>

      {/* #5 Mistake Journal tagger when Forgot or Timed Out */}
      {pickingMistake ? (
        <div className="mt-5 rounded-md border border-red-200 bg-red-50/70 p-3.5 dark:border-red-500/30 dark:bg-red-500/10">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-red-700 dark:text-red-300">
              {timedOut ? 'Timed out — log why you got stuck (restarts D+3)' : 'Why did you miss it? (restarts D+3)'}
            </span>
            {!timedOut && (
              <button
                type="button"
                onClick={() => setPickingMistake(false)}
                className="text-xs text-muted hover:text-fg"
              >
                Cancel
              </button>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {timedOut && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onForgot('timeout', elapsedSec || undefined)}
                className="btn-danger px-2.5 py-1 text-xs"
              >
                Log as Timed out
              </button>
            )}
            {MISTAKE_OPTIONS.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={busy}
                onClick={() => onForgot(m.id, elapsedSec || undefined)}
                className="btn-outline border-red-200 bg-card px-2.5 py-1 text-xs text-fg hover:border-red-400"
              >
                {m.label}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => onForgot(null, elapsedSec || undefined)}
              className="btn-ghost px-2.5 py-1 text-xs"
            >
              Skip tag
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={busy || timedOut}
            onClick={() => onRemembered(elapsedSec || undefined)}
            className="btn-primary flex-1 py-2"
          >
            <Check className="h-4 w-4" />
            Remembered ({nextLabel})
          </button>

          {/* #2 Adaptive fast skip */}
          <button
            type="button"
            disabled={busy || timedOut}
            onClick={() => onFast(elapsedSec || undefined)}
            title="Got it cleanly in under 2 minutes — skip ahead a stage"
            className="btn-outline border-emerald-200 py-2 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
          >
            <Zap className="h-3.5 w-3.5" />
            &lt;2m ({fastLabel})
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => setPickingMistake(true)}
            className="btn-outline border-red-200 py-2 text-red-700 hover:bg-red-50 dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/10"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Forgot
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onSnooze}
            title="Snooze to tomorrow without counting as a review"
            className="btn-outline py-2 text-muted hover:text-fg"
          >
            <Clock className="h-3.5 w-3.5" />
            Next
          </button>
        </div>
      )}

      <div className="mt-3 text-center font-mono text-[10px] text-muted">
        S / Enter: Remembered · G: Fast &lt;2m · F: Forgot · N: Snooze +1d
      </div>
    </div>
  );
}
