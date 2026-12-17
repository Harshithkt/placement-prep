import { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  RefreshCw,
  Sliders,
  Unlock,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import type {
  AdherenceResponse,
  DependencyNode,
  FinishProjectionResponse,
  ReviewForecastResponse,
  SundayReviewResponse,
  VelocityRow,
} from '../api/types';
import { errMsg, useAsync } from '../hooks/useAsync';
import { formatDate } from '../lib/format';
import { useToast } from './Toast';
import { ErrorBanner, ProgressBar, Skeleton } from './ui';

/* ============================================================================
 * TAB 1: FORECAST, WHAT-IF SIMULATOR, VELOCITY EMA & ADHERENCE
 * ============================================================================ */

export function ForecastSimulatorTab() {
  const toast = useToast();
  const [simHours, setSimHours] = useState(2.5);
  const [logTrack, setLogTrack] = useState('dsa-a2z');
  const [logDiff, setLogDiff] = useState<'basic' | 'core' | 'pro' | 'default'>('core');
  const [logMin, setLogMin] = useState(30);
  const [logging, setLogging] = useState(false);

  const forecastQ = useAsync<ReviewForecastResponse>((sig) => api.planForecast(14, sig), []);
  const projQ = useAsync<FinishProjectionResponse>(
    (sig) => api.planProjection(simHours, undefined, sig),
    [simHours],
  );
  const velQ = useAsync<{ velocity: VelocityRow[] }>((sig) => api.planVelocity(sig), []);
  const adhQ = useAsync<AdherenceResponse>((sig) => api.planAdherence(14, sig), []);

  const handleLogTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (logging || logMin < 1) return;
    setLogging(true);
    try {
      const res = await api.logTime({
        trackKey: logTrack,
        difficulty: logDiff,
        kind: 'solve',
        minutes: logMin,
      });
      toast.success(
        res.emaMinutes !== null
          ? `Logged ${logMin}m — updated EMA to ${res.emaMinutes}m`
          : `Logged ${logMin}m`,
      );
      await Promise.all([velQ.reload(true), projQ.reload(true), adhQ.reload(true)]);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setLogging(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. 14-Day Review-Load Pressure Forecast */}
      <section className="card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">14-day revision pressure forecast</h2>
            <p className="text-xs text-muted">
              Reviews are scheduled first from your D+3 / D+7 / D+30 queue; new learning fills remaining 75% capacity.
            </p>
          </div>
          {forecastQ.data && (
            <div className="flex items-center gap-3 font-mono text-xs text-muted">
              <span>
                <strong className="text-fg">{forecastQ.data.totalDue}</strong> due
              </span>
              <span>·</span>
              <span>
                <strong className="text-fg">{forecastQ.data.totalMinutes}m</strong> total
              </span>
            </div>
          )}
        </div>

        {forecastQ.data?.warning && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{forecastQ.data.warning}</span>
          </div>
        )}

        {forecastQ.loading && !forecastQ.data ? (
          <Skeleton className="h-52" />
        ) : forecastQ.error ? (
          <ErrorBanner message={forecastQ.error} onRetry={() => forecastQ.reload(false)} />
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={(forecastQ.data?.forecast ?? []).map((d) => ({
                  ...d,
                  label: formatDate(d.date, { weekday: 'short', day: 'numeric' }),
                }))}
                margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E4E0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#78756E' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#78756E' }} axisLine={false} tickLine={false} unit="m" />
                <Tooltip
                  contentStyle={{
                    fontSize: 11,
                    borderRadius: 8,
                    borderColor: '#E5E4E0',
                    backgroundColor: 'rgba(255,255,255,0.95)',
                  }}
                  formatter={(value: unknown, name: string) => [
                    `${value} min`,
                    name === 'reviewMinutes' ? 'Due reviews' : 'New learning room',
                  ]}
                />
                <Bar dataKey="reviewMinutes" stackId="a" fill="#E85A2A" radius={[0, 0, 3, 3]} />
                <Bar dataKey="newLearningMinutes" stackId="a" fill="#E7E5E0" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 2. Pure-Math What-If Simulator & Finish-Date Projection */}
      <section className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <Sliders className="h-3.5 w-3.5 text-primary" /> What-if finish-date simulator
            </h2>
            <p className="text-xs text-muted">
              Instant math from your personal velocity EMA (zero AI calls). Drag to see finish dates move.
            </p>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-line bg-sidebar/80 px-3 py-1.5">
            <span className="text-xs text-muted">Daily hours:</span>
            <input
              type="range"
              min={1}
              max={6}
              step={0.5}
              value={simHours}
              onChange={(e) => setSimHours(Number(e.target.value))}
              className="w-28 accent-[#E85A2A]"
            />
            <span className="w-14 text-right font-mono text-xs font-semibold text-primary">
              {simHours.toFixed(1)}h/d
            </span>
          </div>
        </div>

        {projQ.data && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-line bg-sidebar/60 p-3">
                <div className="text-[11px] text-muted">Projected completion</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-fg">
                  {formatDate(projQ.data.overallFinishDate, { day: 'numeric', month: 'short', year: 'numeric' })}
                </div>
                <div className="font-mono text-[10px] text-muted">{projQ.data.overallDaysNeeded} days</div>
              </div>
              <div className="rounded-lg border border-line bg-sidebar/60 p-3">
                <div className="text-[11px] text-muted">Effective pace ({Math.round(projQ.data.fillFactor * 100)}%)</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-fg">
                  {projQ.data.effectiveDailyMinutes}m/d
                </div>
                <div className="font-mono text-[10px] text-muted">
                  ~{projQ.data.netNewLearningMinutesPerDay}m new · {projQ.data.effectiveDailyMinutes - projQ.data.netNewLearningMinutesPerDay}m rev
                </div>
              </div>
              <div className="rounded-lg border border-line bg-sidebar/60 p-3">
                <div className="text-[11px] text-muted">Remaining work</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-fg">
                  {projQ.data.totalRemainingHours}h
                </div>
                <div className="font-mono text-[10px] text-muted">across included tracks</div>
              </div>
              <div className="rounded-lg border border-line bg-sidebar/60 p-3">
                <div className="text-[11px] text-muted">Target readiness</div>
                <div
                  className={`mt-0.5 font-mono text-base font-semibold ${
                    projQ.data.onTrack === true
                      ? 'text-emerald-700'
                      : projQ.data.onTrack === false
                        ? 'text-primary'
                        : 'text-fg'
                  }`}
                >
                  {projQ.data.onTrack === true
                    ? 'On track'
                    : projQ.data.onTrack === false
                      ? `Need ${projQ.data.requiredHoursPerDay}h/d`
                      : 'No deadline'}
                </div>
                <div className="font-mono text-[10px] text-muted">
                  {projQ.data.targetDate ? `Target: ${formatDate(projQ.data.targetDate)}` : 'Set in plan'}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-sidebar text-[11px] text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Track</th>
                    <th className="px-3 py-2 font-medium text-right">Remaining</th>
                    <th className="px-3 py-2 font-medium text-right">Avg min</th>
                    <th className="px-3 py-2 font-medium text-right">Est. hours</th>
                    <th className="px-3 py-2 font-medium text-right">Solo finish</th>
                    <th className="px-3 py-2 font-medium text-right">Parallel finish</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {projQ.data.tracks.map((t) => (
                    <tr key={t.trackKey} className={t.included ? '' : 'opacity-45'}>
                      <td className="px-3 py-2 font-medium">
                        {t.trackName}
                        {!t.included && <span className="ml-1.5 text-[10px] text-muted">(excluded)</span>}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {t.remainingItems}/{t.totalItems}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-muted">{t.avgMinutesPerItem}m</td>
                      <td className="px-3 py-2 text-right font-mono">{t.remainingHours}h</td>
                      <td className="px-3 py-2 text-right font-mono text-muted">
                        {t.remainingItems === 0 ? 'Done' : formatDate(t.soloFinishDate)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-medium">
                        {t.remainingItems === 0 ? 'Done' : formatDate(t.parallelFinishDate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* 3. Personal Velocity EMA + Adherence side-by-side */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="card p-5 space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <Clock className="h-3.5 w-3.5 text-primary" /> Personal velocity model (EMA)
              </h2>
              <p className="text-xs text-muted">
                Updated via 0.7 × old + 0.3 × actual from Focus sessions, timed reviews, or manual logs.
              </p>
            </div>
          </div>

          <form onSubmit={handleLogTime} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-sidebar/60 p-2.5">
            <select
              value={logTrack}
              onChange={(e) => setLogTrack(e.target.value)}
              className="input w-auto py-1 text-xs"
            >
              <option value="dsa-a2z">DSA A2Z</option>
              <option value="sql-50">SQL 50</option>
              <option value="cs-os">OS</option>
              <option value="cs-dbms">DBMS</option>
              <option value="cs-cn">CN</option>
              <option value="cs-oops">OOPS</option>
              <option value="apt-quant">Aptitude Quant</option>
            </select>
            <select
              value={logDiff}
              onChange={(e) => setLogDiff(e.target.value as typeof logDiff)}
              className="input w-auto py-1 text-xs"
            >
              <option value="basic">Basic / Easy</option>
              <option value="core">Core / Medium</option>
              <option value="pro">Pro / Hard</option>
              <option value="default">Default</option>
            </select>
            <input
              type="number"
              min={1}
              max={180}
              value={logMin}
              onChange={(e) => setLogMin(Number(e.target.value))}
              className="input w-20 py-1 font-mono text-xs"
            />
            <span className="text-xs text-muted">min</span>
            <button type="submit" disabled={logging} className="btn-outline py-1 text-xs">
              <Plus className="h-3 w-3" /> Log sample
            </button>
          </form>

          <div className="max-h-64 overflow-y-auto rounded-lg border border-line">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-line bg-sidebar text-[11px] text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Track</th>
                  <th className="px-3 py-2 font-medium">Tier</th>
                  <th className="px-3 py-2 font-medium text-right">Default</th>
                  <th className="px-3 py-2 font-medium text-right">Your EMA</th>
                  <th className="px-3 py-2 font-medium text-right">Samples</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(velQ.data?.velocity ?? []).map((r) => (
                  <tr key={`${r.trackKey}-${r.difficulty}`}>
                    <td className="px-3 py-1.5 font-medium">{r.trackName}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px] capitalize text-muted">{r.difficulty}</td>
                    <td className="px-3 py-1.5 text-right font-mono text-muted">{r.defaultMinutes}m</td>
                    <td className="px-3 py-1.5 text-right font-mono font-semibold">
                      <span className={r.isPersonalized ? 'text-primary' : 'text-fg'}>{r.emaMinutes}m</span>
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-muted">{r.sampleCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card p-5 space-y-4 lg:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">14-day adherence</h2>
              <p className="text-xs text-muted">Planned minutes vs actual logged focus/completion.</p>
            </div>
            {adhQ.data && (
              <span className="font-mono text-sm font-semibold text-fg">
                {adhQ.data.overallAdherencePct !== null ? `${adhQ.data.overallAdherencePct}%` : '—'}
              </span>
            )}
          </div>

          {adhQ.data && (
            <>
              <div className="flex items-center justify-between font-mono text-[11px] text-muted">
                <span>Planned: {adhQ.data.totalPlannedMinutes}m</span>
                <span>Actual: {adhQ.data.totalActualMinutes}m</span>
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={adhQ.data.daily.map((d) => ({
                      ...d,
                      label: formatDate(d.date, { day: 'numeric', month: 'short' }),
                    }))}
                    margin={{ top: 6, right: 6, left: -20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E4E0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#78756E' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#78756E' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#E5E4E0' }}
                      formatter={(v: unknown, n: string) => [`${v} min`, n === 'plannedMinutes' ? 'Planned' : 'Actual']}
                    />
                    <Bar dataKey="plannedMinutes" fill="#E7E5E0" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="actualMinutes" fill="#E85A2A" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/* ============================================================================
 * TAB 2: TOPIC DEPENDENCY GRAPH + MANUAL SKIP/UNLOCK OVERRIDES (L3.4)
 * ============================================================================ */

export function PrerequisitesTab() {
  const toast = useToast();
  const depQ = useAsync<{ nodes: DependencyNode[] }>((sig) => api.planDependencies(sig), []);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleToggle = async (node: DependencyNode) => {
    setBusyId(node.topicId);
    try {
      const nextUnlock = !node.manuallyUnlocked;
      const res = await api.toggleTopicUnlock(node.topicId, nextUnlock);
      depQ.setData(res);
      toast.success(
        nextUnlock
          ? `Unlocked "${node.name}" — planner can now schedule it`
          : `Restored prerequisite gate for "${node.name}"`,
      );
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyId(null);
    }
  };

  if (depQ.loading && !depQ.data) return <Skeleton className="h-80" />;
  if (depQ.error) return <ErrorBanner message={depQ.error} onRetry={() => depQ.reload(false)} />;

  const nodes = depQ.data?.nodes ?? [];
  const dsaNodes = nodes.filter((n) => n.trackKey === 'dsa-a2z');
  const sqlNodes = nodes.filter((n) => n.trackKey === 'sql-50');

  const renderGroup = (title: string, list: DependencyNode[]) => (
    <section className="card p-5 space-y-3">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs text-muted">
          Topics unlock automatically once every prerequisite reaches 60% completion — or click Unlock to skip ahead.
        </p>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((n) => (
          <div
            key={n.topicId}
            className={`rounded-lg border p-3 transition ${
              n.unlocked
                ? 'border-line bg-card'
                : 'border-dashed border-line bg-sidebar/70 opacity-85'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {n.unlocked ? (
                    <Unlock className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-muted" />
                  )}
                  <span className="truncate text-xs font-semibold text-fg">{n.name}</span>
                </div>
                <div className="mt-1 font-mono text-[10px] text-muted">
                  {n.done}/{n.total} solved ({n.pct}%)
                </div>
              </div>
              {n.prereqs.length > 0 && (!n.unlocked || n.manuallyUnlocked) && (
                <button
                  type="button"
                  disabled={busyId === n.topicId}
                  onClick={() => handleToggle(n)}
                  className="btn-outline shrink-0 px-2 py-0.5 text-[10px]"
                >
                  {n.manuallyUnlocked ? 'Reset lock' : 'Skip ahead'}
                </button>
              )}
            </div>

            <div className="mt-2">
              <ProgressBar value={n.pct} height="h-1.5" />
            </div>

            {n.prereqs.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {n.prereqs.map((p) => (
                  <span
                    key={p.name}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                      p.met
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-line bg-card2 text-muted'
                    }`}
                  >
                    {p.name} {p.pct}%
                  </span>
                ))}
              </div>
            ) : (
              <div className="mt-2 font-mono text-[10px] text-emerald-700">Foundational (always unlocked)</div>
            )}
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <div className="space-y-5">
      {renderGroup('DSA A2Z Prerequisite Chain', dsaNodes)}
      {renderGroup('SQL 50 Prerequisite Chain', sqlNodes)}
    </div>
  );
}

/* ============================================================================
 * TAB 3: SUNDAY REVIEW RITUAL (Weekly Digest + 1-Tap Approve & Replan)
 * ============================================================================ */

export function SundayReviewTab({
  onApproveReplan,
  replanning,
}: {
  onApproveReplan: () => Promise<void>;
  replanning: boolean;
}) {
  const srQ = useAsync<SundayReviewResponse>((sig) => api.sundayReview(sig), []);

  if (srQ.loading && !srQ.data) return <Skeleton className="h-72" />;
  if (srQ.error || !srQ.data) {
    return <ErrorBanner message={srQ.error ?? 'Failed to load Sunday review'} onRetry={() => srQ.reload(false)} />;
  }

  const d = srQ.data;

  return (
    <div className="space-y-5">
      <section className="card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Weekly Review Ritual · {formatDate(d.weekWindow.from)} – {formatDate(d.weekWindow.to)}
            </div>
            <h2 className="mt-1 text-base font-semibold">Sunday Review & Next-Week Approval</h2>
            <p className="mt-1 text-xs text-muted">{d.recommendation}</p>
          </div>
          <button
            type="button"
            disabled={replanning}
            onClick={onApproveReplan}
            className="btn-primary text-xs"
          >
            {replanning ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {replanning ? 'Replanning next 7d…' : 'Approve & Replan Next 7 Days'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-line bg-sidebar/60 p-3.5">
            <div className="text-[11px] text-muted">7-day adherence</div>
            <div className="mt-1 font-mono text-xl font-semibold">
              {d.adherencePct !== null ? `${d.adherencePct}%` : '—'}
            </div>
            <div className="font-mono text-[10px] text-muted">
              {d.actualMinutes7d}m / {d.plannedMinutes7d}m
            </div>
          </div>
          <div className="rounded-lg border border-line bg-sidebar/60 p-3.5">
            <div className="text-[11px] text-muted">Revision retention</div>
            <div className="mt-1 font-mono text-xl font-semibold">
              {d.retentionPct !== null ? `${d.retentionPct}%` : '—'}
            </div>
            <div className="font-mono text-[10px] text-muted">
              {d.reviewsPassed7d} passed · {d.reviewsForgot7d} forgot
            </div>
          </div>
          <div className="rounded-lg border border-line bg-sidebar/60 p-3.5">
            <div className="text-[11px] text-muted">Next 7d review load</div>
            <div className="mt-1 font-mono text-xl font-semibold">{d.next7dDueReviews}</div>
            <div className="font-mono text-[10px] text-muted">~{d.next7dReviewMinutes}m forecasted</div>
          </div>
          <div className="rounded-lg border border-line bg-sidebar/60 p-3.5">
            <div className="text-[11px] text-muted">Backlog to triage</div>
            <div className="mt-1 font-mono text-xl font-semibold">{d.backlogCount}</div>
            <div className="font-mono text-[10px] text-muted">
              {d.personalizedVelocityCount} EMA buckets learned
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-line bg-sidebar/40 p-4 space-y-2.5">
            <div className="text-xs font-semibold">Weakest topics (auto-weighted next week)</div>
            {d.weakestTopics.length === 0 ? (
              <p className="text-xs text-muted">
                No forgot-rate spikes logged yet. Complete reviews in the Revision Queue to feed weakness weighting.
              </p>
            ) : (
              <div className="space-y-2">
                {d.weakestTopics.map((w) => (
                  <div
                    key={w.topicId}
                    className="flex items-center justify-between rounded-md border border-line bg-card px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-medium">{w.topicName}</div>
                      <div className="font-mono text-[10px] text-muted">
                        {w.forgot} forgot / {w.totalReviews} reviews
                      </div>
                    </div>
                    <span className="rounded border border-primary/30 bg-primary-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                      ×{w.weightMultiplier} weight
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-line bg-sidebar/40 p-4 space-y-2.5">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5 text-muted" /> Learned velocity highlights
            </div>
            {d.velocityHighlights.length === 0 ? (
              <p className="text-xs text-muted">
                Start a Focus 25m timer or log study time in Forecast &amp; Simulator so the planner learns your real pace.
              </p>
            ) : (
              <div className="space-y-2">
                {d.velocityHighlights.map((v) => (
                  <div
                    key={`${v.trackKey}-${v.difficulty}`}
                    className="flex items-center justify-between rounded-md border border-line bg-card px-3 py-2 text-xs"
                  >
                    <span>
                      {v.trackName} <span className="font-mono text-[10px] text-muted">({v.difficulty})</span>
                    </span>
                    <span className="font-mono font-semibold text-primary">
                      {v.emaMinutes}m <span className="text-[10px] font-normal text-muted">(def {v.defaultMinutes}m)</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
