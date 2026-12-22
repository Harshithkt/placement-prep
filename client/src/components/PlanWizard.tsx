import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Star,
} from 'lucide-react';
import type {
  CatalogTrack,
  CoverageMode,
  Level,
  PeakEnergy,
  PlanStrategy,
  PlanWizard as WizardType,
  TrackGroup,
} from '../api/types';
import { addDays, diffDays } from '../lib/format';
import { TrackIcon, trackTone } from './ui';

const ROLE_PRESETS = ['SDE', 'SDE Intern', 'Backend Engineer', 'Data Analyst'];

const DURATION_PRESETS = [
  { label: '4 weeks', days: 28 },
  { label: '8 weeks', days: 56 },
  { label: '12 weeks', days: 84 },
  { label: '16 weeks', days: 112 },
  { label: '24 weeks', days: 168 },
];

const COVERAGE_OPTIONS: { id: CoverageMode; title: string; desc: string }[] = [
  {
    id: 'full-extend',
    title: 'Full sheet (auto-extend)',
    desc: 'Plans 100% of A2Z + SQL + selected tracks at your daily pace; extends weeks if needed.',
  },
  {
    id: 'full-deadline',
    title: 'Full sheet (fit deadline)',
    desc: 'Fits 100% of all selected DSA & SQL problems strictly before your target date.',
  },
  {
    id: 'partial',
    title: 'Stop at target date',
    desc: 'Schedules only what fits by your target date at your current daily hours.',
  },
];

const STRATEGIES: { id: PlanStrategy; title: string; split: string }[] = [
  { id: 'balanced', title: 'Balanced', split: '55% DSA/SQL · 25% CS · 20% Apt' },
  { id: 'dsa-heavy', title: 'DSA Heavy', split: '72% DSA/SQL · 18% CS · 10% Apt' },
  { id: 'interview-crunch', title: 'Interview Crunch', split: '45% Coding · 40% CS · 15% Apt' },
  { id: 'cs-aptitude', title: 'CS + Aptitude', split: '25% Coding · 45% CS · 30% Apt' },
];

const PRIORITY_OPTIONS = [
  'Placement season soon',
  'Weak in DP',
  'Weak in Graphs',
  'Aptitude cutoffs',
  'SQL rounds',
  'CS Fundamentals interviews',
];

const WEEKDAYS = [
  { val: '', label: 'None (study every day)' },
  { val: '0', label: 'Sunday' },
  { val: '1', label: 'Monday' },
  { val: '2', label: 'Tuesday' },
  { val: '3', label: 'Wednesday' },
  { val: '4', label: 'Thursday' },
  { val: '5', label: 'Friday' },
  { val: '6', label: 'Saturday' },
];

const GROUPS: TrackGroup[] = ['Core Sheets', 'CS Fundamentals', 'Aptitude'];

export function PlanWizard({
  tracks,
  today,
  busy,
  initialPriorityTopicIds = [],
  onGenerate,
  onCancel,
}: {
  tracks: CatalogTrack[];
  today: string;
  busy: boolean;
  initialPriorityTopicIds?: string[];
  onGenerate: (wizard: WizardType) => Promise<void>;
  onCancel?: () => void;
}) {
  const minDate = addDays(today, 1);
  const [step, setStep] = useState(1);

  // Step 1
  const [targetRole, setTargetRole] = useState('SDE');
  const [targetDate, setTargetDate] = useState(addDays(today, 112));
  const [hoursWeekday, setHoursWeekday] = useState(3);
  const [hoursWeekend, setHoursWeekend] = useState(5);
  const [restDay, setRestDay] = useState<string>('0');
  const [strategy, setStrategy] = useState<PlanStrategy>('balanced');
  const [coverageMode, setCoverageMode] = useState<CoverageMode>('full-extend');

  // Step 2 — Subject & Topic selection
  const hydratedTracksRef = useRef(tracks.length > 0);
  const [includedTracks, setIncludedTracks] = useState<Set<string>>(
    () => new Set(tracks.map((t) => t.key)),
  );
  const [excludedTopics, setExcludedTopics] = useState<Set<string>>(() => new Set());
  const [priorityTopics, setPriorityTopics] = useState<Set<string>>(
    () => new Set(initialPriorityTopicIds),
  );
  const [expandedTrack, setExpandedTrack] = useState<string | null>(null);
  const [levels, setLevels] = useState<Record<string, Level>>(() =>
    Object.fromEntries(tracks.map((t) => [t.key, 'beginner' as Level])),
  );

  // Sync defaults once async catalog tracks arrive if wizard mounted before catalog finished
  useEffect(() => {
    if (tracks.length > 0 && !hydratedTracksRef.current) {
      hydratedTracksRef.current = true;
      setIncludedTracks(new Set(tracks.map((t) => t.key)));
      setLevels(Object.fromEntries(tracks.map((t) => [t.key, 'beginner' as Level])));
    }
  }, [tracks]);

  // Step 3
  const [priorities, setPriorities] = useState<string[]>(['Placement season soon']);
  const [customNote, setCustomNote] = useState('');
  const [revisionFirst, setRevisionFirst] = useState(true);
  const [peakEnergy, setPeakEnergy] = useState<PeakEnergy>('morning');
  const [fillFactor, setFillFactor] = useState(0.75);
  const [revisionSharePct, setRevisionSharePct] = useState(30);
  const [crunchMode, setCrunchMode] = useState(false);
  const [interviewDate, setInterviewDate] = useState('');
  const [parallelDsaFromTrees, setParallelDsaFromTrees] = useState(false);

  const toggleTrack = (key: string) => {
    setIncludedTracks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleTopic = (topicId: string) => {
    setExcludedTopics((prev) => {
      const next = new Set(prev);
      if (next.has(topicId)) next.delete(topicId);
      else next.add(topicId);
      return next;
    });
  };

  const togglePriorityTopic = (topicId: string) => {
    setPriorityTopics((prev) => {
      const next = new Set(prev);
      if (next.has(topicId)) next.delete(topicId);
      else next.add(topicId);
      return next;
    });
  };

  const selectAllTopicsForTrack = (track: CatalogTrack, includeAll: boolean) => {
    setExcludedTopics((prev) => {
      const next = new Set(prev);
      for (const tp of track.topics) {
        if (includeAll) next.delete(tp._id);
        else next.add(tp._id);
      }
      return next;
    });
  };

  const togglePriorityChip = (p: string) =>
    setPriorities((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));

  // Live feasibility metrics
  const preview = useMemo(() => {
    const totalDays = Math.max(1, Math.min(365, diffDays(today, targetDate)));
    const restNum = restDay === '' ? null : Number(restDay);
    let studyDays = 0;
    let totalHours = 0;
    for (let i = 1; i <= totalDays; i++) {
      const d = addDays(today, i);
      const [y, m, day] = d.split('-').map(Number);
      const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
      if (restNum !== null && dow === restNum) continue;
      studyDays++;
      totalHours += dow === 0 || dow === 6 ? hoursWeekend : hoursWeekday;
    }

    let selectedUnsolved = 0;
    let selectedTopicsCount = 0;
    for (const tr of tracks) {
      if (!includedTracks.has(tr.key)) continue;
      for (const tp of tr.topics) {
        if (excludedTopics.has(tp._id)) continue;
        selectedTopicsCount++;
        selectedUnsolved += tp.counts.unsolved + tp.counts.inProgress;
      }
    }

    return {
      weeks: Math.ceil(totalDays / 7),
      studyDays,
      totalHours,
      selectedTracksCount: includedTracks.size,
      selectedTopicsCount,
      selectedUnsolved,
    };
  }, [today, targetDate, restDay, hoursWeekday, hoursWeekend, tracks, includedTracks, excludedTopics]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (includedTracks.size === 0) return;
    // Derive weakTopics names from starred priorityTopics for extra AI context
    const starredNames: string[] = [];
    for (const tr of tracks) {
      if (!includedTracks.has(tr.key)) continue;
      for (const tp of tr.topics) {
        if (priorityTopics.has(tp._id) && !excludedTopics.has(tp._id)) {
          starredNames.push(tp.name);
        }
      }
    }

    await onGenerate({
      targetRole: targetRole.trim() || 'SDE',
      targetDate,
      hoursWeekday,
      hoursWeekend,
      restDay: restDay === '' ? null : Number(restDay),
      strategy,
      includedTracks: [...includedTracks],
      excludedTopicIds: [...excludedTopics],
      priorityTopicIds: [...priorityTopics],
      levels,
      weakTopics: starredNames.slice(0, 20),
      priorities,
      customNote: customNote.trim(),
      revisionFirst,
      peakEnergy,
      fillFactor,
      revisionSharePct,
      crunchMode,
      interviewDate: interviewDate || null,
      coverageMode,
      parallelDsaFromTrees,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="card mx-auto max-w-3xl p-6 sm:p-8">
      <div className="flex items-center justify-between border-b border-line pb-3.5">
        <div>
          <h2 className="text-base font-semibold">Configure study plan</h2>
          <p className="text-xs text-muted">
            Step {step} of 3 · Toggle subjects and topics to customize scope
          </p>
        </div>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn-ghost text-xs">
            Cancel
          </button>
        )}
      </div>

      {/* Stepper */}
      <div className="my-5 grid grid-cols-3 gap-2">
        {[
          { n: 1, label: '1. Timeline & Pace' },
          { n: 2, label: `2. Subjects & Topics (${includedTracks.size})` },
          { n: 3, label: '3. Review & Generate' },
        ].map((s) => (
          <button
            type="button"
            key={s.n}
            onClick={() => setStep(s.n)}
            className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
              step === s.n
                ? 'border-primary/40 bg-primary-soft text-primary'
                : 'border-line bg-app text-muted hover:text-fg'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* STEP 1 */}
      {step === 1 && (
        <div className="space-y-5">
          <div>
            <label className="label" htmlFor="wiz-role">
              Target role
            </label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {ROLE_PRESETS.map((r) => (
                <button
                  type="button"
                  key={r}
                  onClick={() => setTargetRole(r)}
                  className={`chip cursor-pointer transition ${
                    targetRole === r
                      ? 'border-primary/40 bg-primary-soft text-primary'
                      : 'border-line bg-app text-muted hover:text-fg'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              id="wiz-role"
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              placeholder="Or type a custom target role…"
              className="input"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="wiz-date">
                Target deadline
              </label>
              <input
                id="wiz-date"
                type="date"
                min={minDate}
                required
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="input"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {DURATION_PRESETS.map((p) => {
                  const d = addDays(today, p.days);
                  return (
                    <button
                      type="button"
                      key={p.label}
                      onClick={() => setTargetDate(d)}
                      className={`rounded-lg border px-2 py-0.5 text-[11px] transition ${
                        targetDate === d
                          ? 'border-primary/40 bg-primary-soft text-primary'
                          : 'border-line bg-app text-muted hover:text-fg'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="label" htmlFor="wiz-rest">
                Weekly rest day
              </label>
              <select
                id="wiz-rest"
                value={restDay}
                onChange={(e) => setRestDay(e.target.value)}
                className="input"
              >
                {WEEKDAYS.map((w) => (
                  <option key={w.val} value={w.val}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="label">Sheet coverage mode</div>
            <div className="grid gap-2 sm:grid-cols-3">
              {COVERAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCoverageMode(opt.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    coverageMode === opt.id
                      ? 'border-primary/50 bg-primary-soft/50'
                      : 'border-line bg-app hover:border-line/80'
                  }`}
                >
                  <div className={`text-xs font-semibold ${coverageMode === opt.id ? 'text-primary' : 'text-fg'}`}>
                    {opt.title}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-muted">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-app p-3.5">
              <div className="flex justify-between text-xs">
                <label className="font-medium text-muted" htmlFor="wiz-wd">
                  Weekday study hours
                </label>
                <span className="font-semibold text-primary">{hoursWeekday}h / day</span>
              </div>
              <input
                id="wiz-wd"
                type="range"
                min={1}
                max={12}
                value={hoursWeekday}
                onChange={(e) => setHoursWeekday(Number(e.target.value))}
                className="mt-2 w-full accent-[#C96442]"
              />
            </div>

            <div className="rounded-xl border border-line bg-app p-3.5">
              <div className="flex justify-between text-xs">
                <label className="font-medium text-muted" htmlFor="wiz-we">
                  Weekend study hours
                </label>
                <span className="font-semibold text-primary">{hoursWeekend}h / day</span>
              </div>
              <input
                id="wiz-we"
                type="range"
                min={1}
                max={12}
                value={hoursWeekend}
                onChange={(e) => setHoursWeekend(Number(e.target.value))}
                className="mt-2 w-full accent-[#C96442]"
              />
            </div>
          </div>

          <div>
            <div className="label">Study balance strategy</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {STRATEGIES.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => setStrategy(s.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    strategy === s.id
                      ? 'border-primary/50 bg-primary-soft/70'
                      : 'border-line bg-app hover:bg-card2'
                  }`}
                >
                  <div className={`text-sm font-medium ${strategy === s.id ? 'text-primary' : 'text-fg'}`}>
                    {s.title}
                  </div>
                  <div className="mt-0.5 text-xs text-muted">{s.split}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STEP 2 — SUBJECTS & TOPICS PICKER */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-app px-3.5 py-2.5 text-xs">
            <span className="text-muted">
              Uncheck subjects or topics you want to <strong className="text-fg">exclude</strong>. Star{' '}
              <Star className="inline h-3 w-3 text-amber-500" /> topics to schedule them first.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIncludedTracks(new Set(tracks.map((t) => t.key)))}
                className="font-medium text-primary hover:underline"
              >
                Select all
              </button>
              <span className="text-muted">·</span>
              <button
                type="button"
                onClick={() => setIncludedTracks(new Set(['dsa-a2z']))}
                className="text-muted hover:text-fg"
              >
                DSA only
              </button>
            </div>
          </div>

          <div className="max-h-[420px] space-y-5 overflow-y-auto pr-1">
            {GROUPS.map((grp) => {
              const list = tracks.filter((t) => t.group === grp);
              if (!list.length) return null;
              return (
                <div key={grp} className="space-y-2">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-muted">{grp}</div>
                  {list.map((tr) => {
                    const included = includedTracks.has(tr.key);
                    const isOpen = expandedTrack === tr.key;
                    const activeTopics = tr.topics.filter((tp) => !excludedTopics.has(tp._id)).length;
                    const curLevel = levels[tr.key] ?? 'beginner';

                    return (
                      <div
                        key={tr.key}
                        className={`rounded-xl border transition ${
                          included ? 'border-line bg-card' : 'border-line/60 bg-app/50 opacity-65'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => toggleTrack(tr.key)}
                              aria-label={`${included ? 'Remove' : 'Include'} ${tr.name}`}
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                                included
                                  ? 'border-primary bg-primary text-white'
                                  : 'border-line bg-card hover:border-primary/60'
                              }`}
                            >
                              {included && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                            </button>

                            <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${trackTone(tr.kind)}`}>
                              <TrackIcon name={tr.icon} className="h-4 w-4" />
                            </div>

                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">{tr.name}</div>
                              <div className="text-[11px] text-muted">
                                {tr.counts.unsolved + tr.counts.inProgress} remaining · {activeTopics}/{tr.topics.length} topics
                              </div>
                            </div>
                          </div>

                          {included && (
                            <div className="flex flex-wrap items-center gap-2">
                              <div className="flex rounded-lg border border-line bg-app p-0.5 text-[11px]">
                                {(['beginner', 'intermediate', 'advanced'] as Level[]).map((lvl) => (
                                  <button
                                    type="button"
                                    key={lvl}
                                    onClick={() => setLevels((prev) => ({ ...prev, [tr.key]: lvl }))}
                                    className={`rounded-md px-2 py-0.5 capitalize transition ${
                                      curLevel === lvl
                                        ? 'bg-primary text-white'
                                        : 'text-muted hover:text-fg'
                                    }`}
                                  >
                                    {lvl.slice(0, 3)}
                                  </button>
                                ))}
                              </div>

                              {tr.topics.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedTrack(isOpen ? null : tr.key)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2.5 py-1 text-xs text-muted hover:text-fg"
                                >
                                  Topics ({activeTopics}/{tr.topics.length})
                                  {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {included && isOpen && tr.topics.length > 1 && (
                          <div className="border-t border-line bg-app/70 px-3.5 py-3">
                            <div className="mb-2 flex items-center justify-between text-[11px] text-muted">
                              <span>Toggle topics to include in this plan</span>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => selectAllTopicsForTrack(tr, true)}
                                  className="font-medium text-primary hover:underline"
                                >
                                  All
                                </button>
                                <span>·</span>
                                <button
                                  type="button"
                                  onClick={() => selectAllTopicsForTrack(tr, false)}
                                  className="hover:text-fg"
                                >
                                  None
                                </button>
                              </div>
                            </div>
                            <div className="grid gap-1.5 sm:grid-cols-2">
                              {tr.topics.map((tp) => {
                                const kept = !excludedTopics.has(tp._id);
                                const starred = priorityTopics.has(tp._id);
                                return (
                                  <div
                                    key={tp._id}
                                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                                      kept ? 'border-line bg-card' : 'border-transparent bg-card2/60 text-muted line-through'
                                    }`}
                                  >
                                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                                      <input
                                        type="checkbox"
                                        checked={kept}
                                        onChange={() => toggleTopic(tp._id)}
                                        className="accent-[#C96442]"
                                      />
                                      <span className="truncate">{tp.name}</span>
                                    </label>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <span className="text-[10px] text-muted">
                                        {tp.counts.unsolved} left
                                      </span>
                                      {kept && (
                                        <button
                                          type="button"
                                          onClick={() => togglePriorityTopic(tp._id)}
                                          title={starred ? 'Remove priority' : 'Schedule this topic earlier'}
                                          className={`rounded p-0.5 transition ${
                                            starred
                                              ? 'text-amber-500'
                                              : 'text-muted/40 hover:text-amber-500'
                                          }`}
                                        >
                                          <Star className={`h-3.5 w-3.5 ${starred ? 'fill-amber-400' : ''}`} />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {includedTracks.size === 0 && (
            <p className="text-xs text-red-600">Select at least one subject to continue.</p>
          )}
        </div>
      )}

      {/* STEP 3 — REVIEW & PREFERENCES */}
      {step === 3 && (
        <div className="space-y-5">
          {/* Feasibility preview */}
          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-line bg-app p-4 sm:grid-cols-4">
            <div>
              <div className="text-[11px] text-muted">Duration</div>
              <div className="font-display text-xl font-medium">
                {preview.weeks} wk{preview.weeks > 1 ? 's' : ''}
              </div>
              <div className="text-[11px] text-muted">{preview.studyDays} study days</div>
            </div>
            <div>
              <div className="text-[11px] text-muted">Total budget</div>
              <div className="font-display text-xl font-medium">{preview.totalHours}h</div>
              <div className="text-[11px] text-muted">
                {hoursWeekday}h / {hoursWeekend}h
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted">Selected scope</div>
              <div className="font-display text-xl font-medium">{preview.selectedTracksCount} tracks</div>
              <div className="text-[11px] text-muted">{preview.selectedTopicsCount} topics active</div>
            </div>
            <div>
              <div className="text-[11px] text-muted">Remaining pool</div>
              <div className="font-display text-xl font-medium">{preview.selectedUnsolved}</div>
              <div className="text-[11px] text-muted">unsolved items</div>
            </div>
          </div>

          <div>
            <div className="label">Focus priorities</div>
            <div className="flex flex-wrap gap-1.5">
              {PRIORITY_OPTIONS.map((p) => {
                const active = priorities.includes(p);
                return (
                  <button
                    type="button"
                    key={p}
                    onClick={() => togglePriorityChip(p)}
                    className={`chip cursor-pointer transition ${
                      active
                        ? 'border-primary/40 bg-primary-soft text-primary'
                        : 'border-line bg-app text-muted hover:text-fg'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="label" htmlFor="wiz-note">
              Custom instructions for PrepPilot AI (optional)
            </label>
            <textarea
              id="wiz-note"
              rows={2}
              maxLength={500}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="e.g. Company OA in 10 days — prioritize Sliding Window, Graphs, and SQL Joins first."
              className="input resize-none"
            />
          </div>

          {/* Cognitive-load & energy rules (L3) */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-app p-3.5">
              <div className="text-xs font-medium text-fg">Peak focus window</div>
              <p className="mt-0.5 text-[11px] text-muted">DSA / DP schedules here; revision & aptitude go in light slots.</p>
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                {(['morning', 'afternoon', 'evening'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setPeakEnergy(w)}
                    className={`rounded-md border px-2 py-1 text-xs capitalize transition ${
                      peakEnergy === w
                        ? 'border-primary bg-primary-soft font-medium text-primary'
                        : 'border-line bg-card text-muted hover:text-fg'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-app p-3.5">
              <div className="flex items-center justify-between text-xs font-medium text-fg">
                <span>Daily fill factor</span>
                <span className="font-mono text-primary">{Math.round(fillFactor * 100)}%</span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted">75% leaves a real-life buffer so you hit 90%+ consistency.</p>
              <input
                type="range"
                min={60}
                max={100}
                step={5}
                value={Math.round(fillFactor * 100)}
                onChange={(e) => setFillFactor(Number(e.target.value) / 100)}
                className="mt-2.5 w-full accent-[#E85A2A]"
              />
            </div>
          </div>

          {/* Revision vs New Study Time Split */}
          <div className="rounded-xl border border-line bg-app p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-fg">Revision vs New Study time split</div>
                <p className="mt-0.5 text-[11px] text-muted">
                  Auto-schedules D+3 / D+7 / D+30 revision questions as you solve problems (weekday ~
                  {Math.round(hoursWeekday * 60 * fillFactor * (revisionSharePct / 100))}m rev /{' '}
                  {Math.round(hoursWeekday * 60 * fillFactor * (1 - revisionSharePct / 100))}m new).
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-fg">
                <span className="text-amber-700">{revisionSharePct}% Rev</span> ·{' '}
                <span className="text-primary">{100 - revisionSharePct}% New</span>
              </span>
            </div>
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-card2">
              <div className="bg-amber-500 transition-all" style={{ width: `${revisionSharePct}%` }} />
              <div className="bg-primary transition-all" style={{ width: `${100 - revisionSharePct}%` }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[20, 30, 40, 50].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setRevisionSharePct(pct)}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                      revisionSharePct === pct
                        ? 'border-primary/50 bg-primary-soft text-primary font-semibold'
                        : 'border-line bg-card text-muted hover:text-fg'
                    }`}
                  >
                    {pct}/{100 - pct}
                  </button>
                ))}
              </div>
              <input
                type="range"
                min={0}
                max={60}
                step={5}
                value={revisionSharePct}
                onChange={(e) => setRevisionSharePct(Number(e.target.value))}
                className="w-36 accent-[#E85A2A]"
              />
            </div>
          </div>

          {includedTracks.has('dsa-a2z') && (
            <div className="rounded-xl border border-line bg-app p-3.5">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={parallelDsaFromTrees}
                  onChange={(e) => setParallelDsaFromTrees(e.target.checked)}
                  className="mt-0.5 accent-[#E85A2A]"
                />
                <div>
                  <div className="text-sm font-medium">Run two parallel DSA streams (Arrays + Binary Trees → DP)</div>
                  <div className="text-xs text-muted">
                    Schedule Stream 1 (Sorting/Arrays → Stack/Queues) and Stream 2 (Binary Trees → BST → Heaps → Graphs → DP) side-by-side in exact TUF order.
                  </div>
                </div>
              </label>
            </div>
          )}

          <div className="rounded-xl border border-line bg-app p-3.5 space-y-2.5">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={crunchMode}
                onChange={(e) => setCrunchMode(e.target.checked)}
                className="mt-0.5 accent-[#E85A2A]"
              />
              <div>
                <div className="text-sm font-medium">Interview crunch mode</div>
                <div className="text-xs text-muted">
                  Skips brand-new Pro topics; prioritizes high-frequency Core problems, revision backlog, and timed mocks.
                </div>
              </div>
            </label>
            {crunchMode && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <label htmlFor="wiz-interview-date" className="text-xs text-muted">
                  Interview date (optional):
                </label>
                <input
                  id="wiz-interview-date"
                  type="date"
                  min={minDate}
                  value={interviewDate}
                  onChange={(e) => setInterviewDate(e.target.value)}
                  className="input w-44 py-1 text-xs"
                />
              </div>
            )}
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-app p-3.5">
            <input
              type="checkbox"
              checked={revisionFirst}
              onChange={(e) => setRevisionFirst(e.target.checked)}
              className="mt-0.5 accent-[#E85A2A]"
            />
            <div>
              <div className="text-sm font-medium">Revision-first scheduling</div>
              <div className="text-xs text-muted">
                Protects daily spaced-revision slots before scheduling new coding/CS/aptitude items.
              </div>
            </div>
          </label>
        </div>
      )}

      {/* Footer nav */}
      <div className="mt-6 flex items-center justify-between border-t border-line pt-4">
        {step > 1 ? (
          <button type="button" onClick={() => setStep(step - 1)} className="btn-outline">
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
        ) : (
          <div />
        )}
        {step < 3 ? (
          <button
            type="button"
            disabled={step === 2 && includedTracks.size === 0}
            onClick={() => setStep(step + 1)}
            className="btn-primary"
          >
            Next <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <button type="submit" disabled={busy || includedTracks.size === 0} className="btn-primary">
            {busy ? 'Generating…' : 'Generate plan'}
          </button>
        )}
      </div>
    </form>
  );
}
