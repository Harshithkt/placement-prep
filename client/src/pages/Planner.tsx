import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive,
  CheckCircle2,
  Download,
  FastForward,
  Flag,
  Flame,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '../api';
import type { MvdResponse, PlanTask, PlanWizard as WizardType, StudyPlan, TaskType } from '../api/types';
import { errMsg, useAsync } from '../hooks/useAsync';
import { formatDate } from '../lib/format';
import { DayCard } from '../components/DayCard';
import { useAppChrome } from '../components/Layout';
import { ForecastSimulatorTab, PrerequisitesTab, SundayReviewTab } from '../components/PlannerInsights';
import { PlanWizard } from '../components/PlanWizard';
import { useToast } from '../components/Toast';
import { ErrorBanner, ProgressBar, Skeleton } from '../components/ui';

type PlannerTab = 'schedule' | 'forecast' | 'dependencies' | 'sunday';

export function Planner() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { refreshDue } = useAppChrome();

  const weakTopicIdsParam = searchParams.get('weakTopicIds') ?? '';
  const initialPriorityTopicIds = useMemo(
    () => weakTopicIdsParam.split(',').map((s) => s.trim()).filter(Boolean),
    [weakTopicIdsParam],
  );

  const planQ = useAsync((sig) => api.activePlan(sig), []);
  const catalogQ = useAsync((sig) => api.planCatalog(sig), []);
  const archivedQ = useAsync((sig) => api.archivedPlans(sig), []);
  const mvdQ = useAsync<MvdResponse>((sig) => api.mvd(sig), []);

  const [tab, setTab] = useState<PlannerTab>('schedule');
  const [showWizard, setShowWizard] = useState(initialPriorityTopicIds.length > 0);
  const [generating, setGenerating] = useState(false);
  const [replanning, setReplanning] = useState(false);
  const [mvdBusy, setMvdBusy] = useState(false);
  const [showMvd, setShowMvd] = useState(false);

  useEffect(() => {
    if (initialPriorityTopicIds.length > 0) {
      setTab('schedule');
      setShowWizard(true);
    }
  }, [initialPriorityTopicIds]);

  const [selectedWeek, setSelectedWeek] = useState(1);
  const [typeFilter, setTypeFilter] = useState<'all' | TaskType>('all');
  const [viewingArchive, setViewingArchive] = useState<StudyPlan | null>(null);

  const today = catalogQ.data?.today ?? new Date().toISOString().slice(0, 10);
  const activePlan = viewingArchive ?? planQ.data;
  const backlogItems = catalogQ.data?.overrides?.backlogItems ?? [];

  const handleGenerate = async (wizard: WizardType) => {
    setGenerating(true);
    try {
      const created = await api.generatePlan(wizard);
      planQ.setData(created);
      setViewingArchive(null);
      setShowWizard(false);
      setSelectedWeek(1);
      setTypeFilter('all');
      if (weakTopicIdsParam) setSearchParams({}, { replace: true });
      toast.success(
        created.source === 'ai'
          ? `Plan v${created.version ?? 1} ready (Two-Stage AI + self-critique verified)`
          : `Plan v${created.version ?? 1} generated (L2/L3 engine)`,
      );
      await Promise.all([archivedQ.reload(true), catalogQ.reload(true)]);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setGenerating(false);
    }
  };

  const handleReplan7d = async (extra?: { crunchMode?: boolean }) => {
    if (replanning) return;
    setReplanning(true);
    try {
      const res = await api.replan(extra);
      planQ.setData(res.plan);
      setViewingArchive(null);
      setTab('schedule');
      const meta = res.replanMeta;
      const parts = [`Refreshed next 7 days (${meta.horizon.from} → ${meta.horizon.to})`];
      if (meta.boostedItems > 0) parts.push(`${meta.boostedItems} missed boosted ×1.5`);
      if (meta.movedToBacklog > 0) parts.push(`${meta.movedToBacklog} moved to backlog`);
      toast.success(parts.join(' · '));
      await catalogQ.reload(true);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setReplanning(false);
    }
  };

  const handleToggleCrunch = async () => {
    if (!activePlan || viewingArchive) return;
    const next = !activePlan.wizard.crunchMode;
    try {
      await api.updatePlanOverrides({ crunchMode: next });
      await handleReplan7d({ crunchMode: next });
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleTriageBacklog = async (itemId: string, action: 'reschedule' | 'drop') => {
    try {
      await api.triageBacklog(itemId, action);
      toast.success(action === 'reschedule' ? 'Rescheduled item into today' : 'Dropped item from backlog');
      await Promise.all([catalogQ.reload(true), planQ.reload(true)]);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleCompleteMvd = async () => {
    setMvdBusy(true);
    try {
      await api.completeMvd();
      toast.success('Minimum Viable Day logged (+15m) — streak protected!');
      await Promise.all([refreshDue(), mvdQ.reload(true)]);
      setShowMvd(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setMvdBusy(false);
    }
  };

  const handleToggleDone = async (task: PlanTask) => {
    const next = task.status === 'done' ? 'todo' : 'done';
    try {
      await api.updateTask(task._id, next);
      await Promise.all([planQ.reload(true), catalogQ.reload(true), mvdQ.reload(true), refreshDue()]);
      toast.success(
        next === 'done'
          ? task.itemIds.length > 0
            ? `Completed & synced ${task.itemIds.length} item(s) across sheets`
            : 'Task completed'
          : 'Marked todo & synced sheets',
      );
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleSkip = async (task: PlanTask) => {
    try {
      await api.updateTask(task._id, 'skipped');
      await planQ.reload(true);
      toast.info('Task skipped');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleRollSingle = async (task: PlanTask) => {
    try {
      const updated = await api.rollTask(task._id);
      planQ.setData(updated);
      await catalogQ.reload(true);
      toast.success('Rolled task (priority ×1.5)');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleRemoveTask = async (task: PlanTask) => {
    try {
      const updated = await api.deleteTask(task._id);
      planQ.setData(updated);
      toast.info('Removed task from plan');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleRollToday = async () => {
    try {
      const res = await api.rollToday();
      if (res.rolled === 0) toast.info('No incomplete tasks to roll over');
      else {
        toast.success(`Rolled ${res.rolled} task(s) to ${formatDate(res.to)}`);
        await planQ.reload(true);
      }
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const currentWeek = useMemo(() => {
    if (!activePlan) return null;
    return activePlan.weeks.find((w) => w.n === selectedWeek) ?? activePlan.weeks[0] ?? null;
  }, [activePlan, selectedWeek]);

  const planTotals = useMemo(() => {
    if (!activePlan) return { total: 0, done: 0, pct: 0 };
    const all = activePlan.weeks.flatMap((w) => w.tasks).filter((t) => t.status !== 'rolled');
    const done = all.filter((t) => t.status === 'done').length;
    return { total: all.length, done, pct: all.length ? Math.round((done / all.length) * 100) : 0 };
  }, [activePlan]);

  const days = useMemo(() => {
    if (!currentWeek) return [];
    const map = new Map<string, PlanTask[]>();
    for (const t of currentWeek.tasks) {
      if (typeFilter !== 'all' && t.type !== typeFilter) continue;
      const arr = map.get(t.date) ?? [];
      arr.push(t);
      map.set(t.date, arr);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [currentWeek, typeFilter]);

  if (planQ.loading || (!catalogQ.data && catalogQ.loading)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (planQ.error || catalogQ.error) {
    return (
      <ErrorBanner
        message={planQ.error ?? catalogQ.error ?? 'Failed to load planner'}
        onRetry={() => {
          planQ.reload(false);
          catalogQ.reload(false);
        }}
      />
    );
  }

  if (generating) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-14 text-center">
        <div className="inline-flex items-center gap-2 rounded-md border border-line bg-card px-4 py-2 text-xs font-medium text-fg">
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-primary" />
          Running Two-Stage AI Coach + Self-Critique checks…
        </div>
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  }

  const tabs: { id: PlannerTab; label: string }[] = [
    { id: 'schedule', label: 'Schedule' },
    { id: 'forecast', label: 'Forecast & Simulator' },
    { id: 'dependencies', label: 'Prerequisites' },
    { id: 'sunday', label: 'Sunday Review' },
  ];

  return (
    <div className="space-y-5">
      {/* Top header + segmented tab bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">Adaptive Study Planner</h1>
            {activePlan && (
              <span className="chip border-line bg-card2 font-mono text-fg">
                v{activePlan.version ?? 1} · {activePlan.wizard.targetRole}
              </span>
            )}
            {activePlan?.wizard.crunchMode && (
              <span className="chip border-primary/30 bg-primary-soft text-primary">
                <Flame className="h-3 w-3" /> Crunch Mode
              </span>
            )}
            {viewingArchive && (
              <span className="chip border-amber-200 bg-amber-50 text-amber-800">Archived</span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Velocity EMA · 14d review forecasting · prerequisite gating · Two-Stage AI + self-critique
          </p>
        </div>

        <div className="inline-flex overflow-hidden rounded-lg border border-line bg-card p-0.5 text-xs">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id !== 'schedule') setShowWizard(false);
              }}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                tab === t.id ? 'bg-card2 text-fg shadow-xs' : 'text-muted hover:text-fg'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Non-schedule tabs */}
      {tab === 'forecast' && <ForecastSimulatorTab />}
      {tab === 'dependencies' && <PrerequisitesTab />}
      {tab === 'sunday' && (
        <SundayReviewTab onApproveReplan={() => handleReplan7d()} replanning={replanning} />
      )}

      {/* SCHEDULE TAB */}
      {tab === 'schedule' && (showWizard || !activePlan) && (
        <PlanWizard
          tracks={catalogQ.data?.tracks ?? []}
          today={today}
          busy={generating}
          initialPriorityTopicIds={initialPriorityTopicIds}
          onGenerate={handleGenerate}
          onCancel={planQ.data ? () => setShowWizard(false) : undefined}
        />
      )}

      {tab === 'schedule' && !showWizard && activePlan && (
        <div className="space-y-4">
          {/* Action bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              {activePlan.critiqueChecks && (
                <span
                  className={`chip ${
                    activePlan.critiqueChecks.passed
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                  title={
                    activePlan.critiqueChecks.violations.length
                      ? activePlan.critiqueChecks.violations.join('\n')
                      : 'All deterministic invariants verified'
                  }
                >
                  <ShieldCheck className="h-3 w-3" />
                  {activePlan.critiqueChecks.passed
                    ? `Checks passed (${Math.round((activePlan.wizard.fillFactor ?? 0.75) * 100)}% fill)`
                    : `${activePlan.critiqueChecks.violations.length} check note(s)`}
                </span>
              )}
              <span className="font-mono text-[11px]">
                Peak: {activePlan.wizard.peakEnergy ?? 'morning'} · Model: {activePlan.model}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {viewingArchive ? (
                <button onClick={() => setViewingArchive(null)} className="btn-primary text-xs">
                  Back to active plan
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setShowMvd((s) => !s)}
                    className="btn-outline text-xs"
                    title="15-minute fallback plan to protect your streak on tough days"
                  >
                    <Zap className="h-3.5 w-3.5 text-primary" /> 15m MVD
                  </button>
                  <button
                    type="button"
                    disabled={replanning}
                    onClick={handleToggleCrunch}
                    className={`btn-outline text-xs ${
                      activePlan.wizard.crunchMode ? 'border-primary/40 bg-primary-soft text-primary' : ''
                    }`}
                  >
                    <Flame className="h-3.5 w-3.5" />
                    {activePlan.wizard.crunchMode ? 'Crunch: ON' : 'Crunch Mode'}
                  </button>
                  <button
                    type="button"
                    disabled={replanning}
                    onClick={() => handleReplan7d()}
                    className="btn-outline text-xs"
                    title="Freeze past history, boost missed tasks ×1.5, and refresh the next 7 days"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${replanning ? 'animate-spin text-primary' : ''}`} />
                    Replan 7d
                  </button>
                  <button onClick={handleRollToday} className="btn-outline text-xs">
                    <FastForward className="h-3.5 w-3.5" /> Roll missed
                  </button>
                  <a
                    href={api.exportIcsUrl}
                    download="prepdeck-study-plan.ics"
                    className="btn-outline text-xs"
                    title="Download .ics calendar for Google Calendar / Apple Calendar"
                  >
                    <Download className="h-3.5 w-3.5" /> .ics
                  </a>
                  <button onClick={() => setShowWizard(true)} className="btn-primary text-xs">
                    Customize
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Minimum Viable Day (15m streak protector) drawer */}
          {showMvd && mvdQ.data && (
            <div className="card border-primary/35 bg-primary-soft/25 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                    <Zap className="h-3.5 w-3.5" /> Minimum Viable Day ({mvdQ.data.totalMinutes} min)
                  </div>
                  <p className="mt-0.5 text-xs text-fg/85">{mvdQ.data.summary}</p>
                </div>
                <button
                  type="button"
                  disabled={mvdBusy}
                  onClick={handleCompleteMvd}
                  className="btn-primary text-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {mvdBusy ? 'Logging…' : 'Complete 15m MVD'}
                </button>
              </div>
              {mvdQ.data.items.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {mvdQ.data.items.map((it) => (
                    <Link
                      key={it._id}
                      to={`/tracks/${it.trackKey}?item=${it._id}`}
                      className="rounded-md border border-line bg-card px-2.5 py-1 text-xs hover:border-primary/50"
                    >
                      {it.title} <span className="font-mono text-[10px] text-muted">~{it.estMinutes}m</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Backlog Triage strip (items missed >= 3 days) */}
          {backlogItems.length > 0 && !viewingArchive && (
            <div className="card border-amber-200 bg-amber-50/60 p-4 space-y-2.5 dark:border-amber-500/30 dark:bg-amber-500/10">
              <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Backlog triage ({backlogItems.length} item{backlogItems.length > 1 ? 's' : ''} missed 3+ days)
              </div>
              <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                Moved out of the daily queue to prevent an infinite guilt pile — explicitly rescue or drop each item:
              </p>
              <div className="space-y-1.5">
                {backlogItems.map((b) => (
                  <div
                    key={b.itemId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200/80 bg-card px-3 py-1.5 text-xs"
                  >
                    <span className="font-medium">
                      {b.title}{' '}
                      <span className="font-mono text-[10px] text-muted">
                        ({b.trackKey} · missed {b.missedDays}d)
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleTriageBacklog(b.itemId, 'reschedule')}
                        className="btn-outline py-0.5 text-[11px]"
                      >
                        Reschedule today
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTriageBacklog(b.itemId, 'drop')}
                        className="btn-ghost py-0.5 text-[11px] text-red-600"
                      >
                        <Trash2 className="h-3 w-3" /> Drop
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activePlan.note && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
              {activePlan.note}
            </div>
          )}

          {/* Executive plan summary + Stage 1 Strategy Rationale */}
          <div className="card space-y-3 p-5">
            {activePlan.summary && <p className="text-sm leading-relaxed text-fg">{activePlan.summary}</p>}
            {activePlan.strategyRationale && (
              <div className="rounded-lg border border-line bg-sidebar/70 px-3 py-2 text-xs text-muted">
                <span className="font-semibold text-fg">Strategy rationale: </span>
                {activePlan.strategyRationale}
              </div>
            )}
            {activePlan.coverage && activePlan.coverage.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-muted">
                  Sheet coverage:
                </span>
                {activePlan.coverage.map((c) => (
                  <span
                    key={c.trackKey}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                      c.coveragePct >= 100
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-line bg-sidebar text-fg'
                    }`}
                  >
                    {c.trackName.replace(' Interview Prep', '').replace('Aptitude — ', '')}:{' '}
                    <strong>
                      {c.scheduledCount}/{c.unsolvedCount}
                    </strong>{' '}
                    ({c.coveragePct}%)
                  </span>
                ))}
              </div>
            )}
            {activePlan.timeSplit && (
              <div className="rounded-lg border border-line bg-sidebar/60 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-fg">
                    Study time split (target {activePlan.timeSplit.targetRevisionPct}% rev /{' '}
                    {100 - activePlan.timeSplit.targetRevisionPct}% new)
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    <strong className="text-amber-700">
                      Revision {Math.round(activePlan.timeSplit.revisionMinutes / 60)}h ({activePlan.timeSplit.revisionPct}%)
                    </strong>{' '}
                    ·{' '}
                    <strong className="text-primary">
                      New study {Math.round(activePlan.timeSplit.newStudyMinutes / 60)}h ({activePlan.timeSplit.newStudyPct}%)
                    </strong>
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-card2">
                  <div className="bg-amber-500" style={{ width: `${activePlan.timeSplit.revisionPct}%` }} />
                  <div className="bg-primary" style={{ width: `${activePlan.timeSplit.newStudyPct}%` }} />
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>
                Overall progress: <strong className="text-fg">{planTotals.done}</strong> / {planTotals.total} tasks ({planTotals.pct}%)
              </span>
              <span className="font-mono">
                {activePlan.wizard.hoursWeekday}h wkday · {activePlan.wizard.hoursWeekend}h wkend · target{' '}
                {formatDate(activePlan.wizard.targetDate)}
              </span>
            </div>
            <ProgressBar value={planTotals.pct} height="h-2" />
          </div>

          {/* Week selector + task type filter */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {activePlan.weeks.map((w) => {
                const wActive = w.tasks.filter((t) => t.status !== 'rolled');
                const wDone = wActive.filter((t) => t.status === 'done').length;
                return (
                  <button
                    key={w.n}
                    type="button"
                    onClick={() => setSelectedWeek(w.n)}
                    className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition ${
                      currentWeek?.n === w.n
                        ? 'border-primary/40 bg-primary-soft text-primary'
                        : 'border-line bg-card text-muted hover:text-fg'
                    }`}
                  >
                    Week {w.n}
                    <span className="ml-1.5 font-mono text-[10px] opacity-75">
                      {wDone}/{wActive.length}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-1">
              {(['all', 'solve', 'revise', 'theory', 'aptitude', 'mock'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTypeFilter(tf)}
                  className={`rounded-lg px-2.5 py-1 text-xs capitalize transition ${
                    typeFilter === tf ? 'bg-card2 font-medium text-fg' : 'text-muted hover:text-fg'
                  }`}
                >
                  {tf === 'solve' ? 'Coding' : tf}
                </button>
              ))}
            </div>
          </div>

          {/* Week focus + milestone */}
          {currentWeek && (
            <div className="card space-y-1.5 p-4">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                Week {currentWeek.n}
              </div>
              <h2 className="text-sm font-semibold">{currentWeek.focus}</h2>
              {currentWeek.milestone && (
                <div className="flex items-start gap-1.5 text-xs text-fg/85">
                  <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>{currentWeek.milestone}</span>
                </div>
              )}
              {currentWeek.coachNote && <p className="text-xs text-muted">{currentWeek.coachNote}</p>}
            </div>
          )}

          {/* Day cards */}
          {days.length === 0 ? (
            <div className="card p-8 text-center text-sm text-muted">
              No tasks match this filter in Week {currentWeek?.n}.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {days.map(([date, tasks]) => (
                <DayCard
                  key={date}
                  date={date}
                  tasks={tasks}
                  itemsMap={activePlan.items}
                  today={today}
                  readOnly={Boolean(viewingArchive)}
                  onToggleDone={handleToggleDone}
                  onSkip={handleSkip}
                  onRoll={handleRollSingle}
                  onRemove={handleRemoveTask}
                />
              ))}
            </div>
          )}

          {/* Archived plans */}
          {archivedQ.data && archivedQ.data.length > 0 && !viewingArchive && (
            <section className="card p-4">
              <h2 className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted">
                <Archive className="h-3.5 w-3.5" /> Archived plans ({archivedQ.data.length})
              </h2>
              <div className="flex flex-wrap gap-2">
                {archivedQ.data.map((ap) => (
                  <button
                    key={ap._id}
                    onClick={() => {
                      setViewingArchive(ap);
                      setSelectedWeek(1);
                    }}
                    className="btn-outline py-1.5 text-xs"
                  >
                    v{ap.version ?? 1} · {ap.wizard.targetRole} ({formatDate(ap.generatedAt)})
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
