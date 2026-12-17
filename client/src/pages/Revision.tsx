import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import type { MistakeType } from '../api/types';
import { errMsg, useAsync } from '../hooks/useAsync';
import { formatDate } from '../lib/format';
import { useAppChrome } from '../components/Layout';
import { ReviewCard } from '../components/ReviewCard';
import { useToast } from '../components/Toast';
import { DifficultyPill, EmptyState, ErrorBanner, Skeleton, StageChip } from '../components/ui';

export function Revision() {
  const toast = useToast();
  const { refreshDue } = useAppChrome();
  const [tab, setTab] = useState<'queue' | 'gotchas'>('queue');
  const [gotchaFilter, setGotchaFilter] = useState('all');

  const { data, error, loading, reload } = useAsync((sig) => api.due(sig), []);
  const insightsQ = useAsync(
    (sig) => (tab === 'gotchas' ? api.insights(gotchaFilter, sig) : Promise.resolve([])),
    [tab, gotchaFilter],
  );
  const [busy, setBusy] = useState(false);

  const current = data?.items[0] ?? null;

  const act = useCallback(
    async (fn: () => Promise<unknown>, okMsg: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await fn();
        toast.success(okMsg);
        await Promise.all([reload(true), refreshDue()]);
      } catch (e) {
        toast.error(errMsg(e));
      } finally {
        setBusy(false);
      }
    },
    [busy, reload, refreshDue, toast],
  );

  const handleRemembered = useCallback(
    (durationSec?: number) => {
      if (!current) return;
      const msg =
        current.revisionStage === 3
          ? `Mastered "${current.title}"`
          : current.revisionStage === 2
            ? 'Promoted to R3 (+30d)'
            : 'Promoted to R2 (+7d)';
      act(() => api.review(current._id, 'remembered', { durationSec }), msg);
    },
    [current, act],
  );

  const handleFast = useCallback(
    (durationSec?: number) => {
      if (!current) return;
      const msg =
        current.revisionStage === 1
          ? `Fast recall — skipped R2 → R3 (+30d)`
          : `Fast recall — graduated to Mastered`;
      act(() => api.review(current._id, 'fast', { durationSec }), msg);
    },
    [current, act],
  );

  const handleForgot = useCallback(
    (mistakeType?: MistakeType | null, durationSec?: number) => {
      if (!current) return;
      act(
        () => api.review(current._id, 'forgot', { mistakeType, durationSec }),
        `Restarted "${current.title}" at R1 (+3d)`,
      );
    },
    [current, act],
  );

  const handleSnooze = useCallback(() => {
    if (!current) return;
    act(() => api.snooze(current._id), `Snoozed "${current.title}" to tomorrow`);
  }, [current, act]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
        <Skeleton className="mx-auto h-72 max-w-2xl" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorBanner message={error ?? 'Failed to load revision queue'} onRetry={() => reload(false)} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Revision queue</h1>
          <p className="text-xs text-muted">
            Adaptive 3 · 7 · 30 spaced repetition with timed stage-2+ re-solve and Gotcha skim sheet.
          </p>
        </div>

        <div className="inline-flex overflow-hidden rounded-md border border-line bg-card text-xs">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`px-3 py-1 font-medium transition ${
              tab === 'queue'
                ? 'border border-primary bg-primary-soft/50 text-fg'
                : 'text-muted hover:bg-card2 hover:text-fg'
            }`}
          >
            Queue ({data.counts.total})
          </button>
          <button
            type="button"
            onClick={() => setTab('gotchas')}
            className={`px-3 py-1 font-medium transition ${
              tab === 'gotchas'
                ? 'border border-primary bg-primary-soft/50 text-fg'
                : 'text-muted hover:bg-card2 hover:text-fg'
            }`}
          >
            Gotcha skim sheet
          </button>
        </div>
      </div>

      {tab === 'queue' ? (
        <>
          <div className="card grid grid-cols-3 divide-x divide-line">
            <div className="p-4">
              <div className="text-[11px] text-muted">Due today</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular">{data.counts.dueToday}</div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-muted">Overdue</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular text-red-600 dark:text-red-400">
                {data.counts.overdue}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-muted">Completed today</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular text-emerald-700 dark:text-emerald-400">
                {data.counts.doneToday}
              </div>
            </div>
          </div>

          {current ? (
            <div className="space-y-2.5">
              <div className="text-center font-mono text-[11px] text-muted">
                {data.items.length} remaining
              </div>
              <ReviewCard
                item={current}
                today={data.today}
                busy={busy}
                onRemembered={handleRemembered}
                onFast={handleFast}
                onForgot={handleForgot}
                onSnooze={handleSnooze}
              />
            </div>
          ) : (
            <EmptyState
              icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              title="Queue clear"
              description={
                data.counts.doneToday > 0
                  ? `${data.counts.doneToday} review(s) completed today.`
                  : 'Solve problems from any track to schedule them for +3, +7, and +30 day revisions.'
              }
              action={
                <Link to="/tracks" className="btn-outline text-xs">
                  Open tracks
                </Link>
              }
            />
          )}

          {data.reviewedToday.length > 0 && (
            <section className="card mx-auto max-w-2xl overflow-hidden">
              <div className="border-b border-line px-4 py-2.5 text-xs font-medium text-muted">
                Activity today ({data.reviewedToday.length})
              </div>
              <div className="divide-y divide-line">
                {data.reviewedToday.map((it) => (
                  <div key={it._id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                    <div className="min-w-0">
                      <Link
                        to={`/tracks/${it.trackKey}?item=${it._id}`}
                        className="truncate font-medium hover:text-primary"
                      >
                        {it.title}
                      </Link>
                      <span className="ml-2 text-muted">{it.trackName}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StageChip stage={it.revisionStage} nextReviewAt={it.nextReviewAt} />
                      {it.nextReviewAt && (
                        <span className="font-mono text-[11px] text-muted">{formatDate(it.nextReviewAt)}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      ) : (
        /* #1 Pre-interview Gotcha Skim Sheet */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">
              Skim your one-line gotchas before an interview instead of re-reading full notes.
            </p>
            <select
              aria-label="Filter gotchas by track"
              value={gotchaFilter}
              onChange={(e) => setGotchaFilter(e.target.value)}
              className="input w-auto py-1 text-xs"
            >
              <option value="all">All tracks</option>
              <option value="dsa-a2z">DSA</option>
              <option value="sql-50">SQL</option>
              <option value="dbms">DBMS</option>
              <option value="oops">OOPS</option>
              <option value="os">OS</option>
              <option value="cn">CN</option>
            </select>
          </div>

          {insightsQ.loading ? (
            <Skeleton className="h-44" />
          ) : (insightsQ.data?.length ?? 0) === 0 ? (
            <EmptyState
              title="No one-line gotchas saved yet"
              description="Open any problem drawer and add a one-line gotcha — it will appear here for fast pre-interview skimming."
              action={
                <Link to="/tracks/dsa-a2z" className="btn-outline text-xs">
                  Open DSA sheet
                </Link>
              }
            />
          ) : (
            <div className="card divide-y divide-line overflow-hidden">
              {insightsQ.data!.map((it) => (
                <div key={it._id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/tracks/${it.trackKey}?item=${it._id}`}
                        className="text-[13px] font-semibold text-fg hover:text-primary"
                      >
                        {it.title}
                      </Link>
                      <span className="text-[11px] text-muted">
                        {it.trackName}
                        {it.topicName ? ` · ${it.topicName}` : ''}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-fg/90">{it.keyInsight}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <DifficultyPill difficulty={it.difficulty} />
                    <StageChip stage={it.revisionStage} nextReviewAt={it.nextReviewAt} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
