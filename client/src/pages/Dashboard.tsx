import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  ChevronRight,
  Grid3X3,
  Info,
  TrendingUp,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import type { PlanTask, Track } from '../api/types';
import { errMsg, useAsync } from '../hooks/useAsync';
import { formatDate } from '../lib/format';
import { Heatmap } from '../components/Heatmap';
import { useAppChrome } from '../components/Layout';
import { useToast } from '../components/Toast';
import { DueChip, ErrorBanner, Skeleton, StageChip } from '../components/ui';

type RangeDays = 7 | 14 | 30;

const BAR_TINTS = [
  'bg-[#FDEEE9] dark:bg-[#3A221A]',
  'bg-[#F2F0FA] dark:bg-[#262338]',
  'bg-[#EEF7F0] dark:bg-[#1E2E22]',
  'bg-[#EEF5FB] dark:bg-[#1D2A36]',
  'bg-[#FAF4EA] dark:bg-[#332A1B]',
];

function BreakdownCard({
  title,
  colLeft,
  colRight,
  tracks,
  footerTo = '/tracks',
}: {
  title: string;
  colLeft: string;
  colRight: string;
  tracks: Track[];
  footerTo?: string;
}) {
  return (
    <div className="card flex flex-col justify-between overflow-hidden">
      <div className="p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-medium text-fg">{title}</h3>
          <span className="font-mono text-[11px] text-muted">{tracks.length}</span>
        </div>

        <div className="mt-3.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-muted">
          <span>{colLeft}</span>
          <span>{colRight}</span>
        </div>

        <div className="mt-2 space-y-1.5">
          {tracks.map((t, idx) => {
            const done = t.counts.solved + t.counts.mastered;
            const widthPct = Math.max(done > 0 ? 8 : 0, Math.min(100, t.progress));
            const shortName = t.name
              .replace(" — Striver's A2Z Sheet", ' (A2Z)')
              .replace(" — Striver's SQL Sheet", ' (Sheet)')
              .replace(' Interview Prep', '')
              .replace('Aptitude — ', '');
            return (
              <Link
                key={t.key}
                to={`/tracks/${t.key}`}
                className="group relative flex items-center justify-between rounded px-2 py-1.5 text-xs transition hover:bg-card2/60"
              >
                <span
                  className={`pointer-events-none absolute inset-y-0 left-0 rounded ${BAR_TINTS[idx % BAR_TINTS.length]}`}
                  style={{ width: `${widthPct}%` }}
                />
                <span className="relative truncate pr-2 font-medium text-fg group-hover:text-primary">
                  {shortName}
                </span>
                <span className="relative shrink-0 font-mono text-[12px] tabular text-fg">
                  {done}/{t.counts.total}
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      <Link
        to={footerTo}
        className="border-t border-line py-2.5 text-center text-xs font-medium text-muted transition hover:bg-card2 hover:text-fg"
      >
        See all
      </Link>
    </div>
  );
}

/** #4 "Today" landing page: zero decisions — due revisions + goal progress + next 3 planned tasks right on open. */
export function Dashboard() {
  const toast = useToast();
  const { refreshDue } = useAppChrome();
  const [range, setRange] = useState<RangeDays>(14);
  const [chartMode, setChartMode] = useState<'line' | 'heatmap'>('line');

  const dashQ = useAsync((sig) => api.dashboard(sig), []);
  const statsQ = useAsync((sig) => api.stats(range, sig), [range]);

  const togglePlanTask = async (task: PlanTask) => {
    const next = task.status === 'done' ? 'todo' : 'done';
    try {
      await api.updateTask(task._id, next);
      toast.success(
        next === 'done'
          ? task.itemIds.length > 0
            ? `Completed & synced ${task.itemIds.length} item(s) across sheets`
            : 'Task completed'
          : 'Marked todo & synced sheets',
      );
      await Promise.all([dashQ.reload(true), statsQ.reload(true), refreshDue()]);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (dashQ.loading && !dashQ.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20" />
        <div className="grid gap-3.5 md:grid-cols-2">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  if (dashQ.error || !dashQ.data) {
    return <ErrorBanner message={dashQ.error ?? 'Could not load Today view'} onRetry={() => dashQ.reload(false)} />;
  }

  const data = dashQ.data;
  const totalItems = data.tracks.reduce((s, t) => s + t.counts.total, 0);
  const totalSolved = data.tracks.reduce((s, t) => s + t.counts.solved, 0);
  const totalMastered = data.tracks.reduce((s, t) => s + t.counts.mastered, 0);
  const totalDone = totalSolved + totalMastered;

  const series = statsQ.data?.series ?? data.last7;
  const rangeTotal = series.reduce((s, d) => s + d.solved + d.reviewed, 0);

  const coreSheets = data.tracks.filter((t) => t.group === 'Core Sheets');
  const csTracks = data.tracks.filter((t) => t.group === 'CS Fundamentals');
  const aptTracks = data.tracks.filter((t) => t.group === 'Aptitude');

  return (
    <div className="space-y-6">
      {/* Top 5-column status strip */}
      <section className="card grid grid-cols-2 divide-y divide-line sm:grid-cols-5 sm:divide-y-0">
        <div className="p-4">
          <div className="text-[11px] text-muted">Today&apos;s goals</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium">
            <span
              className={`h-2 w-2 rounded-full ${
                data.goals.goalMet
                  ? 'bg-emerald-500'
                  : data.todayActive
                    ? 'bg-blue-500'
                    : 'bg-stone-400'
              }`}
            />
            <span className="font-mono text-xs tabular">
              {data.goals.solvedToday}/{data.goals.solveGoal}S · {data.goals.reviewedToday}/{data.goals.reviewGoal}R
            </span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-muted">Due revisions</div>
          <div className="mt-1.5">
            {data.dueCount === 0 ? (
              <span className="inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                Clear
              </span>
            ) : (
              <span className="inline-block rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[11px] font-medium text-primary">
                {data.dueCount} due{data.overdueCount > 0 ? ` (${data.overdueCount} late)` : ''}
              </span>
            )}
          </div>
          <Link to="/revision" className="mt-0.5 inline-flex items-center text-[11px] text-muted hover:text-fg">
            Open queue <ChevronRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-muted">Focus today</div>
          <div className="mt-1.5 font-mono text-[13px] font-semibold tabular">
            {data.goals.focusMinutesToday ?? 0}m
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-muted">Streak</div>
          <div className="mt-1.5 font-mono text-[13px] font-semibold tabular">
            {data.currentStreak}d{' '}
            <span className="font-sans text-[11px] font-normal text-muted">· Best {data.bestStreak}d</span>
          </div>
        </div>

        <div className="col-span-2 p-4 sm:col-span-1">
          <div className="text-[11px] text-muted">Overall</div>
          <div className="mt-1.5 font-mono text-[13px] font-semibold tabular">
            {totalDone} <span className="font-normal text-muted">/ {totalItems}</span>
          </div>
          <Link to="/stats" className="mt-0.5 inline-flex items-center text-[11px] text-muted hover:text-fg">
            Retention report <ChevronRight className="h-3 w-3" />
          </Link>
        </div>
      </section>

      {/* #4 Start Working in 5 Seconds: Due Revisions + Next 3 Planned Tasks */}
      <section className="grid gap-3.5 md:grid-cols-2">
        {/* Left: Due Revisions */}
        <div className="card flex flex-col justify-between overflow-hidden">
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-[13px] font-semibold text-fg">Due revisions</h2>
                {data.dueCount > 0 && (
                  <span className="rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                    {data.dueCount}
                  </span>
                )}
              </div>
              <Link
                to="/revision"
                className={data.dueCount > 0 ? 'btn-primary px-2.5 py-1 text-xs' : 'text-xs text-muted hover:text-fg'}
              >
                {data.dueCount > 0 ? 'Start queue' : 'Gotcha sheet'}
              </Link>
            </div>

            {data.dueItems && data.dueItems.length > 0 ? (
              <div className="mt-3 divide-y divide-line">
                {data.dueItems.map((it) => (
                  <Link
                    key={it._id}
                    to="/revision"
                    className="flex items-center justify-between gap-2 py-2 text-xs transition hover:text-primary"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-fg">{it.title}</div>
                      <div className="truncate text-[11px] text-muted">
                        {it.trackName}
                        {it.topicName ? ` · ${it.topicName}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <StageChip stage={it.revisionStage} nextReviewAt={it.nextReviewAt} />
                      <DueChip stage={it.revisionStage} nextReviewAt={it.nextReviewAt} today={data.today} />
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="py-7 text-center text-xs text-muted">
                No revisions due right now. Solve problems from any track to start a 3 · 7 · 30 cycle.
              </div>
            )}
          </div>
          {data.dueCount > 5 && (
            <Link
              to="/revision"
              className="border-t border-line py-2 text-center text-xs font-medium text-muted hover:bg-card2 hover:text-fg"
            >
              View all {data.dueCount} due items
            </Link>
          )}
        </div>

        {/* Right: Next 3 Planned Tasks */}
        <div className="card flex flex-col justify-between overflow-hidden">
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-semibold text-fg">Next 3 planned tasks</h2>
              <Link to="/planner" className="text-xs font-medium text-muted hover:text-fg">
                {data.hasActivePlan ? 'Full plan' : 'Create plan'}
              </Link>
            </div>

            {data.nextPlanTasks && data.nextPlanTasks.length > 0 ? (
              <div className="mt-3 space-y-2">
                {data.nextPlanTasks.map((t) => {
                  const done = t.status === 'done';
                  return (
                    <div
                      key={t._id}
                      className="flex items-start gap-2.5 rounded-md border border-line bg-card2/50 px-3 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => togglePlanTask(t)}
                        aria-label={done ? 'Mark todo' : 'Mark done'}
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                          done
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-line bg-card hover:border-fg/40'
                        }`}
                      >
                        {done && <Check className="h-3 w-3 stroke-[3]" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className={`font-medium ${done ? 'line-through text-muted' : 'text-fg'}`}>
                          {t.title || t.description}
                        </div>
                        {t.title && (
                          <div className="mt-0.5 line-clamp-1 text-[11px] text-muted">{t.description}</div>
                        )}
                      </div>
                      <div className="shrink-0 text-right font-mono text-[10px] text-muted">
                        <div>{t.minutes}m</div>
                        <div>{t.date === data.today ? 'Today' : formatDate(t.date)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-7 text-center">
                <p className="text-xs text-muted">No active study plan yet.</p>
                <Link to="/planner" className="btn-outline mt-3 text-xs">
                  Build study plan
                </Link>
              </div>
            )}
          </div>
          {data.hasActivePlan && (
            <Link
              to="/planner"
              className="border-t border-line py-2 text-center text-xs font-medium text-muted hover:bg-card2 hover:text-fg"
            >
              Open weekly schedule
            </Link>
          )}
        </div>
      </section>

      {/* Insights Header + Activity Chart */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Activity & tracks</h2>
        <span className="font-mono text-[11px] text-muted">
          {formatDate(data.today, { day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
      </div>

      <section className="card overflow-hidden">
        <div className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-[13px] font-semibold text-fg">Daily activity</h3>
              <p className="mt-0.5 text-xs text-muted">
                Solves and spaced-revision completions over the last {range} days.
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-semibold tabular">{rangeTotal}</span>
                <span className="text-xs text-muted">actions · {totalMastered} mastered</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex overflow-hidden rounded-md border border-line bg-card text-xs">
                {([7, 14, 30] as RangeDays[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setRange(d)}
                    className={`px-2.5 py-1 font-medium transition ${
                      range === d
                        ? 'border border-primary bg-primary-soft/50 text-fg'
                        : 'text-muted hover:bg-card2 hover:text-fg'
                    }`}
                  >
                    {d}d
                  </button>
                ))}
              </div>

              <div className="inline-flex overflow-hidden rounded-md border border-line bg-card">
                <button
                  type="button"
                  onClick={() => setChartMode('line')}
                  title="Line chart"
                  className={`p-1.5 transition ${
                    chartMode === 'line' ? 'bg-card2 text-fg' : 'text-muted hover:text-fg'
                  }`}
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('heatmap')}
                  title="12-week heatmap"
                  className={`border-l border-line p-1.5 transition ${
                    chartMode === 'heatmap' ? 'bg-card2 text-fg' : 'text-muted hover:text-fg'
                  }`}
                >
                  <Grid3X3 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {chartMode === 'line' ? (
            <>
              <div className="mt-3 flex items-center justify-end gap-4 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-[2px] bg-[#E85A2A]" /> Solves
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-[2px] bg-[#7B72B8]" /> Reviews
                </span>
              </div>

              <div className="mt-2 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={series} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d) => formatDate(d, { day: '2-digit', month: 'short' })}
                      tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      labelFormatter={(d) => formatDate(String(d), { weekday: 'short', day: 'numeric', month: 'short' })}
                      contentStyle={{
                        backgroundColor: 'var(--card)',
                        borderColor: 'var(--line)',
                        borderRadius: '8px',
                        fontSize: '12px',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="solved"
                      name="Solves"
                      stroke="#E85A2A"
                      strokeWidth={1.75}
                      dot={false}
                      activeDot={{ r: 4, fill: '#E85A2A' }}
                    />
                    <Line
                      type="monotone"
                      dataKey="reviewed"
                      name="Reviews"
                      stroke="#7B72B8"
                      strokeWidth={1.75}
                      dot={false}
                      activeDot={{ r: 4, fill: '#7B72B8' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          ) : (
            <div className="mt-5">
              <Heatmap data={data.heatmap} />
            </div>
          )}

          <div className="mt-4 flex items-center gap-2 rounded-md border border-line bg-card2/70 px-3 py-2 text-xs text-muted">
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>
              Press <kbd className="rounded border border-line bg-card px-1 font-mono text-[10px]">⌘K</kbd> anytime to
              jump to any problem or action.
            </span>
          </div>
        </div>
      </section>

      {/* Bottom 3 track breakdown cards */}
      <section className="grid gap-3.5 md:grid-cols-3">
        <BreakdownCard title="Core sheets" colLeft="Sheet" colRight="Done" tracks={coreSheets} />
        <BreakdownCard title="CS fundamentals" colLeft="Subject" colRight="Done" tracks={csTracks} />
        <BreakdownCard title="Aptitude" colLeft="Section" colRight="Topics" tracks={aptTracks} />
      </section>
    </div>
  );
}
