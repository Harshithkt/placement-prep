import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpDown } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import type { MistakeType } from '../api/types';
import { useAsync } from '../hooks/useAsync';
import { formatDate } from '../lib/format';
import { ErrorBanner, Skeleton } from '../components/ui';

const MISTAKE_LABELS: Record<MistakeType, string> = {
  edge_case: 'Edge case',
  concept_gap: 'Concept gap',
  silly_error: 'Silly error',
  needed_hint: 'Needed hint',
  timeout: 'Timed out',
};

export function Stats() {
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const [sortCol, setSortCol] = useState<'completion' | 'topic' | 'total'>('completion');
  const [sortAsc, setSortAsc] = useState(true);

  const { data, error, loading, reload } = useAsync((sig) => api.stats(days, sig), [days]);

  const sortedTopics = useMemo(() => {
    if (!data) return [];
    const copy = [...data.topicTable];
    copy.sort((a, b) => {
      const cmp =
        sortCol === 'topic'
          ? a.topic.localeCompare(b.topic)
          : sortCol === 'total'
            ? a.total - b.total
            : a.completion - b.completion;
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [data, sortCol, sortAsc]);

  const toggleSort = (col: typeof sortCol) => {
    if (sortCol === col) setSortAsc((s) => !s);
    else {
      setSortCol(col);
      setSortAsc(col === 'completion');
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14" />
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return <ErrorBanner message={error ?? 'Failed to load analytics'} onRetry={() => reload(false)} />;
  }

  const ret = data.retention;
  const donutData = [
    { name: 'Mastered', value: data.overall.mastered, color: '#10b981' },
    { name: 'In revision', value: data.overall.solved, color: '#E85A2A' },
    { name: 'In progress', value: data.overall.inProgress, color: '#0284c7' },
    { name: 'Unsolved', value: data.overall.unsolved, color: '#EAEAE7' },
  ].filter((d) => d.value > 0);

  const trackBars = data.tracks.map((t) => ({
    name: t.name
      .replace(" — Striver's A2Z Sheet", '')
      .replace(" — Striver's SQL Sheet", '')
      .replace(' Interview Prep', '')
      .replace('Aptitude — ', 'Apt: '),
    Mastered: t.counts.mastered,
    'In revision': t.counts.solved,
    Unsolved: t.counts.unsolved + t.counts.inProgress,
  }));

  const weakIds = new Set(data.weakestTopics.map((w) => w.topicId));

  const feedWeakIntoPlanner = () => {
    const ids = ret.weakest3.map((w) => w.topicId).filter(Boolean);
    navigate(`/planner?weakTopicIds=${encodeURIComponent(ids.join(','))}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Analytics & Weekly Retention</h1>
          <p className="text-xs text-muted">
            {data.overall.solved + data.overall.mastered} of {data.overall.total} completed ({data.overall.completion}%)
          </p>
        </div>
        <div className="inline-flex overflow-hidden rounded-md border border-line bg-card text-xs">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`px-2.5 py-1 font-medium transition ${
                days === d
                  ? 'border border-primary bg-primary-soft/50 text-fg'
                  : 'text-muted hover:bg-card2 hover:text-fg'
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {/* #7 Weekly Retention + #5 Mistake Patterns + #6 Time-by-Topic */}
      <section className="card grid grid-cols-2 divide-y divide-line sm:grid-cols-4 sm:divide-y-0">
        <div className="p-4">
          <div className="text-[11px] text-muted">Retention ({ret.days}d)</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular">
            {ret.retentionPct !== null ? `${ret.retentionPct}%` : '—'}
          </div>
          <div className="text-[11px] text-muted">
            {ret.passed} got it · {ret.forgot} forgot
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-muted">Fast recalls (&lt;2m)</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular">{ret.fast}</div>
          <div className="text-[11px] text-muted">skipped a stage</div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-muted">Focus time ({ret.days}d)</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular">{ret.totalFocusMinutes}m</div>
          <div className="text-[11px] text-muted">from timers &amp; re-solves</div>
        </div>
        <div className="p-4">
          <div className="text-[11px] text-muted">Mistake pattern</div>
          <div className="mt-1 text-xs font-medium text-fg">
            {ret.topMistakePattern
              ? `${MISTAKE_LABELS[ret.topMistakePattern.mistake]} in ${ret.topMistakePattern.topic} (${ret.topMistakePattern.count}×)`
              : 'No failures logged yet'}
          </div>
        </div>
      </section>

      <section className="grid gap-3.5 md:grid-cols-3">
        {/* Weakest 3 topics → Feed into Planner */}
        <div className="card flex flex-col justify-between overflow-hidden">
          <div className="p-4">
            <h2 className="text-[13px] font-semibold">Weakest 3 topics</h2>
            <p className="mt-0.5 text-[11px] text-muted">Lowest retention or completion — feed directly into your next plan.</p>
            <div className="mt-3 space-y-2">
              {ret.weakest3.map((w) => (
                <div key={w.topicId} className="flex items-center justify-between rounded bg-card2/70 px-2.5 py-2 text-xs">
                  <div className="min-w-0">
                    <Link to={`/tracks/${w.trackKey}?topicIds=${w.topicId}`} className="truncate font-medium hover:text-primary">
                      {w.topic}
                    </Link>
                    <div className="text-[10px] text-muted">{w.trackName}</div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold text-primary">
                    {w.total > 0 ? `${w.retentionPct}% ret` : `${w.retentionPct}% done`}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={feedWeakIntoPlanner}
            className="flex items-center justify-center gap-1 border-t border-line py-2.5 text-xs font-medium text-primary transition hover:bg-primary-soft/50"
          >
            Prioritize in Study Plan <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Mistake Journal Breakdown (#5) */}
        <div className="card p-4">
          <h2 className="text-[13px] font-semibold">Mistake journal ({ret.days}d)</h2>
          <p className="mt-0.5 text-[11px] text-muted">Why reviews failed — fix the pattern, not just the problem.</p>
          {ret.mistakeBreakdown.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted">
              Tag reasons when clicking &ldquo;Forgot&rdquo; in Revision Queue to surface patterns here.
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {ret.mistakeBreakdown.map((m) => (
                <div key={m.type} className="relative flex items-center justify-between rounded px-2 py-1.5 text-xs">
                  <span
                    className="pointer-events-none absolute inset-y-0 left-0 rounded bg-[#FDEEE9] dark:bg-[#3A221A]"
                    style={{ width: `${Math.max(10, m.pct)}%` }}
                  />
                  <span className="relative font-medium">{MISTAKE_LABELS[m.type] ?? m.type}</span>
                  <span className="relative font-mono tabular">
                    {m.count} ({m.pct}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Time per Topic (#6) */}
        <div className="card p-4">
          <h2 className="text-[13px] font-semibold">Time-heavy topics</h2>
          <p className="mt-0.5 text-[11px] text-muted">Logged Pomodoro &amp; timed re-solve minutes per topic.</p>
          {ret.timeByTopic.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted">
              Start the focus timer inside any item drawer to track real time per topic.
            </div>
          ) : (
            <div className="mt-3 space-y-1.5">
              {ret.timeByTopic.slice(0, 5).map((t) => (
                <div key={t.topicId} className="flex items-center justify-between rounded bg-card2/60 px-2.5 py-1.5 text-xs">
                  <div className="min-w-0 truncate pr-2">
                    <span className="font-medium">{t.topic}</span>
                    <span className="ml-1.5 text-[10px] text-muted">({t.itemCount} items)</span>
                  </div>
                  <span className="shrink-0 font-mono text-xs tabular">
                    {t.totalMinutes}m <span className="text-[10px] text-muted">· {t.avgMinutes}m/item</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Track completion & donut */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="card p-5 lg:col-span-8">
          <h2 className="mb-3 text-[13px] font-semibold">Completion by track</h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trackBars} layout="vertical" margin={{ left: 10, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis type="number" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis type="category" dataKey="name" width={118} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--line)', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Mastered" stackId="a" fill="#10b981" />
                <Bar dataKey="In revision" stackId="a" fill="#E85A2A" />
                <Bar dataKey="Unsolved" stackId="a" fill="#EAEAE7" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card flex flex-col justify-between p-5 lg:col-span-4">
          <h2 className="text-[13px] font-semibold">Overall split</h2>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={donutData} dataKey="value" nameKey="name" innerRadius={54} outerRadius={80} paddingAngle={2}>
                  {donutData.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--line)', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Solves/reviews & Mastered over time */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="mb-3 text-[13px] font-semibold">Solves &amp; reviews ({days}d)</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.series}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => formatDate(d, { day: 'numeric', month: 'short' })}
                  tick={{ fill: 'var(--muted)', fontSize: 10 }}
                />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <Tooltip
                  labelFormatter={(d) => formatDate(String(d))}
                  contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--line)', borderRadius: 8, fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="solved" name="Solved" fill="#E85A2A" radius={[3, 3, 0, 0]} />
                <Bar dataKey="reviewed" name="Reviewed" fill="#7B72B8" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-[13px] font-semibold">Mastered over time</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.masteredOverTime}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => formatDate(d, { day: 'numeric', month: 'short' })}
                  tick={{ fill: 'var(--muted)', fontSize: 10 }}
                />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <Tooltip
                  labelFormatter={(d) => formatDate(String(d))}
                  contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--line)', borderRadius: 8, fontSize: 12 }}
                />
                <Line type="monotone" dataKey="mastered" name="Cumulative mastered" stroke="#10b981" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Topic completion table */}
      <div className="card overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h2 className="text-[13px] font-semibold">Topic completion</h2>
          <p className="text-[11px] text-muted">
            Highlighted rows mark lowest completion among topics with ≥5 items.
          </p>
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-card text-muted">
              <tr className="border-b border-line">
                <th className="px-4 py-2.5">
                  <button onClick={() => toggleSort('topic')} className="inline-flex items-center gap-1 hover:text-fg">
                    Topic <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5">Track</th>
                <th className="px-4 py-2.5 text-right">
                  <button onClick={() => toggleSort('total')} className="inline-flex items-center gap-1 hover:text-fg">
                    Done / Total <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right">Mastered</th>
                <th className="px-4 py-2.5 text-right">
                  <button onClick={() => toggleSort('completion')} className="inline-flex items-center gap-1 hover:text-fg">
                    Completion <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {sortedTopics.map((row) => {
                const isWeak = weakIds.has(row.topicId);
                return (
                  <tr key={row.topicId} className={isWeak ? 'bg-primary-soft/35' : 'hover:bg-card2/50'}>
                    <td className="px-4 py-2 font-medium">
                      <Link to={`/tracks/${row.trackKey}?topicIds=${row.topicId}`} className="hover:text-primary">
                        {row.topic}
                      </Link>
                      {isWeak && (
                        <span className="ml-2 rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          Weak
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-muted">{row.trackName}</td>
                    <td className="px-4 py-2 text-right font-mono tabular">
                      {row.done}/{row.total}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular text-emerald-700 dark:text-emerald-400">
                      {row.mastered}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-medium tabular">{row.completion}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
