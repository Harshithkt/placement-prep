import { Types } from 'mongoose';
import { z } from 'zod';
import { aiEnabled } from '../config.js';
import { Item, PlanOverride, StudyPlan, Topic, Track } from '../models/index.js';
import { addDaysISO, diffDaysISO, isISODate, isWeekendISO, rangeISO, weekdayISO } from '../lib/date.js';
import { badRequest, notFound } from '../lib/errors.js';
import { getAiClient } from './ai.js';
import { getModel, getToday } from './settings.js';
import {
  dayInc,
  practiceItem,
  reviewItem,
  solveItem,
  syncActivePlanForItems,
  unsolveItem,
} from './revision.js';
import { computeStreaks, topicsWithCounts, tracksWithCounts } from './stats.js';
import {
  estimateReviewMinutes,
  estimateSolveMinutes,
  getAdherenceReport,
  getDependencyGraph,
  getPlanOverrides,
  getTopicWeaknessMap,
  getVelocityMap,
  recordTimeLog,
  TOPIC_PREREQS,
  UNLOCK_THRESHOLD,
  type TopicDependencyNode,
  type TopicWeakness,
  type VelocityMap,
} from './plannerEngine.js';

export const STRATEGIES = ['balanced', 'dsa-heavy', 'interview-crunch', 'cs-aptitude'] as const;
export const PEAK_WINDOWS = ['morning', 'afternoon', 'evening'] as const;
export const COVERAGE_MODES = ['full-extend', 'full-deadline', 'partial'] as const;

export const wizardSchema = z.object({
  targetRole: z.string().trim().min(1).max(80).default('SDE'),
  targetDate: z.string().refine(isISODate, 'targetDate must be YYYY-MM-DD'),
  hoursWeekday: z.number().min(1).max(12),
  hoursWeekend: z.number().min(1).max(12),
  restDay: z.number().int().min(0).max(6).nullable().default(null),
  strategy: z.enum(STRATEGIES).default('balanced'),
  includedTracks: z.array(z.string().trim().min(1)).optional(),
  excludedTopicIds: z.array(z.string().trim().min(1)).default([]),
  priorityTopicIds: z.array(z.string().trim().min(1)).default([]),
  levels: z.record(z.enum(['beginner', 'intermediate', 'advanced'])).default({}),
  weakTopics: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  priorities: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  customNote: z.string().trim().max(500).default(''),
  revisionFirst: z.boolean().default(true),
  peakEnergy: z.enum(PEAK_WINDOWS).default('morning'),
  crunchMode: z.boolean().default(false),
  interviewDate: z
    .string()
    .refine(isISODate, 'interviewDate must be YYYY-MM-DD')
    .nullable()
    .optional()
    .default(null),
  fillFactor: z.number().min(0.5).max(1).default(0.75),
  revisionSharePct: z.number().min(0).max(60).default(30),
  coverageMode: z.enum(COVERAGE_MODES).default('full-extend'),
  parallelDsaFromTrees: z.boolean().default(false),
});

export type WizardInput = z.infer<typeof wizardSchema>;

export interface CandidateTask {
  date: string;
  type: 'solve' | 'revise' | 'theory' | 'aptitude' | 'mock';
  title: string;
  trackKey: string | null;
  topicName: string | null;
  description: string;
  tip: string;
  whyToday: string;
  energySlot: 'peak' | 'standard' | 'light';
  missedCount: number;
  priorityBoost: number;
  isMinimumViable: boolean;
  itemIds: string[];
  minutes: number;
  status: 'todo' | 'done' | 'skipped' | 'rolled';
}

export interface CandidateWeek {
  n: number;
  focus: string;
  milestone: string;
  coachNote: string;
  tasks: CandidateTask[];
}

/* ---------------- L4 Stage 1 (Strategy) & Stage 2 (Tactical) schemas ---------------- */

const stage1StrategySchema = z.object({
  rationale: z.string().min(5).max(600),
  trackWeightOverrides: z.record(z.number().min(0.3).max(2.5)).optional().default({}),
  focusTopics: z.array(z.string().max(80)).max(8).optional().default([]),
});

const stage2TacticalSchema = z.object({
  summary: z.string().min(5).max(600),
  weeks: z
    .array(
      z.object({
        n: z.number().int().min(1),
        focus: z.string().min(1).max(180),
        milestone: z.string().min(1).max(240),
        coachNote: z.string().max(260).optional().default(''),
      }),
    )
    .optional()
    .default([]),
  taskNotes: z
    .array(
      z.object({
        key: z.string(),
        orderHint: z.number().int().min(0).max(20).optional(),
        whyToday: z.string().max(200).optional(),
        tip: z.string().max(220).optional(),
      }),
    )
    .optional()
    .default([]),
});

/** Return all tracks with their nested topics and counts for the Planner subject/topic picker. */
export async function getPlannerCatalog() {
  const today = await getToday();
  const [tracks, deps, overrides] = await Promise.all([
    tracksWithCounts(today),
    getDependencyGraph(),
    getPlanOverrides(),
  ]);
  const depByTopicId = new Map(deps.map((d) => [d.topicId, d]));
  const topicsByTrack = await Promise.all(
    tracks.map(async (t) => ({
      trackKey: t.key,
      topics: (await topicsWithCounts(t.key, today)).map((tp) => {
        const dep = depByTopicId.get(tp._id);
        return {
          ...tp,
          unlocked: dep ? dep.unlocked : true,
          manuallyUnlocked: dep ? dep.manuallyUnlocked : false,
          prereqs: dep ? dep.prereqs : [],
        };
      }),
    })),
  );
  const map = new Map(topicsByTrack.map((x) => [x.trackKey, x.topics]));
  return {
    today,
    overrides: {
      peakEnergy: overrides.peakEnergy ?? 'morning',
      crunchMode: overrides.crunchMode ?? false,
      interviewDate: overrides.interviewDate ?? null,
      fillFactor: overrides.fillFactor ?? 0.75,
      unlockedTopics: overrides.unlockedTopics ?? [],
      backlogItems: (overrides.backlogItems ?? []).map((b: any) => ({
        _id: String(b._id ?? b.itemId),
        itemId: String(b.itemId),
        title: b.title,
        trackKey: b.trackKey,
        topicName: b.topicName ?? null,
        missedDays: b.missedDays ?? 3,
        addedAt: b.addedAt,
      })),
    },
    tracks: tracks.map((t) => ({
      ...t,
      topics: map.get(t.key) ?? [],
    })),
  };
}

function difficultyRank(level: string | undefined, crunchActive: boolean): Record<string, number> {
  if (crunchActive) return { core: 1, basic: 2, pro: 3 };
  if (level === 'advanced') return { pro: 1, core: 2, basic: 3 };
  if (level === 'intermediate') return { core: 1, basic: 2, pro: 3 };
  return { basic: 1, core: 2, pro: 3 };
}

function strategyWeights(
  strategy: WizardInput['strategy'],
  crunchActive: boolean,
): Record<'coding' | 'theory' | 'aptitude', number> {
  if (crunchActive || strategy === 'interview-crunch') {
    return { coding: 0.44, theory: 0.38, aptitude: 0.18 };
  }
  switch (strategy) {
    case 'dsa-heavy':
      return { coding: 0.72, theory: 0.18, aptitude: 0.1 };
    case 'cs-aptitude':
      return { coding: 0.25, theory: 0.45, aptitude: 0.3 };
    default:
      return { coding: 0.55, theory: 0.25, aptitude: 0.2 };
  }
}

/** Cleanly parse JSON even if a model emits <think> blocks or ```json fences. */
function extractJsonObject(raw: string): unknown {
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) cleaned = fence[1].trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned);
}

/** Hydrate a StudyPlan document with minimal item info + live-synced real D+3/D+7/D+30 revisions. */
export async function hydratePlan(plan: any) {
  if (!plan) return null;
  const plain = typeof plan.toObject === 'function' ? plan.toObject() : plan;
  const today = await getToday();
  const includedKeys: string[] = plain.wizard?.includedTracks ?? [];

  const idSet = new Set<string>();
  for (const w of plain.weeks ?? []) {
    for (const t of w.tasks ?? []) {
      for (const id of t.itemIds ?? []) idSet.add(String(id));
    }
  }

  // Live-sync: fetch real items currently in the revision cycle (R1-R3) so as the user solves
  // questions anywhere in the app, their real D+3 / D+7 / D+30 revision questions show up in Plan mode!
  const liveRevQuery: Record<string, unknown> = {
    revisionStage: { $in: [1, 2, 3] },
    nextReviewAt: { $ne: null },
  };
  if (includedKeys.length > 0) liveRevQuery.trackKey = { $in: includedKeys };

  const [itemsArr, liveRevItems] = await Promise.all([
    idSet.size
      ? Item.find({ _id: { $in: [...idSet] } })
          .select('title trackKey url revisionStage nextReviewAt kind practicedCount targetCount difficulty')
          .lean()
      : Promise.resolve([] as any[]),
    plain.status === 'active'
      ? Item.find(liveRevQuery)
          .select('title trackKey url revisionStage nextReviewAt kind practicedCount targetCount difficulty')
          .sort({ nextReviewAt: 1, revisionStage: 1 })
          .lean()
      : Promise.resolve([] as any[]),
  ]);

  const items: Record<
    string,
    {
      _id: string;
      title: string;
      trackKey: string;
      url?: string | null;
      status: string;
      difficulty?: string | null;
      revisionStage?: number;
      nextReviewAt?: string | null;
    }
  > = {};

  const putItem = (it: any) => {
    const status =
      it.revisionStage === 4
        ? 'mastered'
        : it.revisionStage >= 1
          ? 'solved'
          : it.kind === 'aptitude-topic' && (it.practicedCount ?? 0) > 0 && (it.practicedCount ?? 0) < (it.targetCount ?? 20)
            ? 'in-progress'
            : 'unsolved';
    items[String(it._id)] = {
      _id: String(it._id),
      title: it.title,
      trackKey: it.trackKey,
      url: it.url ?? null,
      status,
      difficulty: it.difficulty ?? null,
      revisionStage: it.revisionStage ?? 0,
      nextReviewAt: it.nextReviewAt ?? null,
    };
  };
  for (const it of itemsArr) putItem(it);
  for (const it of liveRevItems) putItem(it);

  // Group real live revision items by due date (overdue items land on `today`)
  const liveByDate = new Map<string, any[]>();
  for (const it of liveRevItems) {
    if (!it.nextReviewAt) continue;
    const targetDay = it.nextReviewAt <= today ? today : it.nextReviewAt;
    const arr = liveByDate.get(targetDay) ?? [];
    arr.push(it);
    liveByDate.set(targetDay, arr);
  }

  // Compute per-track scheduled coverage so user can verify 100% of DSA A2Z & SQL 50 are planned
  const excludedTopicIds = new Set<string>((plain.wizard?.excludedTopicIds ?? []).map(String));
  const scheduledByTrack = new Map<string, Set<string>>();
  for (const w of plain.weeks ?? []) {
    for (const t of w.tasks ?? []) {
      if (t.status === 'rolled' || t.type === 'revise') continue;
      for (const id of t.itemIds ?? []) {
        const info = items[String(id)];
        if (!info) continue;
        const set = scheduledByTrack.get(info.trackKey) ?? new Set<string>();
        set.add(String(id));
        scheduledByTrack.set(info.trackKey, set);
      }
    }
  }
  const [trackDocs, poolAgg] = includedKeys.length
    ? await Promise.all([
        Track.find({ key: { $in: includedKeys } }).sort({ order: 1 }).lean(),
        Item.find({ trackKey: { $in: includedKeys } }).select('trackKey topicId revisionStage').lean(),
      ])
    : [[], []];
  const trackTotals = new Map<string, { total: number; unsolved: number }>();
  for (const it of poolAgg) {
    if (it.topicId && excludedTopicIds.has(String(it.topicId))) continue;
    const cur = trackTotals.get(it.trackKey) ?? { total: 0, unsolved: 0 };
    cur.total++;
    if (it.revisionStage === 0) cur.unsolved++;
    trackTotals.set(it.trackKey, cur);
  }
  const coverage = trackDocs.map((tr) => {
    const counts = trackTotals.get(tr.key) ?? { total: 0, unsolved: 0 };
    const scheduled = scheduledByTrack.get(tr.key)?.size ?? 0;
    const alreadyDone = counts.total - counts.unsolved;
    const coveredTotal = Math.min(counts.total, alreadyDone + scheduled);
    return {
      trackKey: tr.key,
      trackName: tr.name,
      scheduledCount: scheduled,
      unsolvedCount: counts.unsolved,
      totalItems: counts.total,
      coveragePct: counts.total > 0 ? Math.round((coveredTotal / counts.total) * 100) : 100,
    };
  });

  // Merge live due revisions cleanly into matching days of the active plan
  const injectedLiveDates = new Set<string>();
  const weeks = (plain.weeks ?? []).map((w: any) => {
    const rawTasks = (w.tasks ?? []).map((t: any) => ({
      ...t,
      _id: String(t._id),
      title: t.title ?? '',
      trackKey: t.trackKey ?? null,
      topicName: t.topicName ?? null,
      tip: t.tip ?? '',
      whyToday: t.whyToday ?? '',
      energySlot: t.energySlot ?? 'standard',
      missedCount: t.missedCount ?? 0,
      priorityBoost: t.priorityBoost ?? 1,
      isMinimumViable: Boolean(t.isMinimumViable),
      isLiveSynced: false,
      liveDueItemIds: [] as string[],
      itemIds: (t.itemIds ?? []).map(String),
    }));

    if (plain.status === 'active' && liveByDate.size > 0) {
      const datesInWeek: string[] = [...new Set<string>(rawTasks.map((t: any) => String(t.date)))];
      for (const d of datesInWeek) {
        const liveDue = liveByDate.get(d);
        if (!liveDue || liveDue.length === 0) continue;
        injectedLiveDates.add(d);
        const liveIds = liveDue.map((x) => String(x._id));
        const liveSet = new Set(liveIds);
        const stages = [...new Set(liveDue.map((x) => `R${x.revisionStage}`))].sort().join('/');

        const existingRev = rawTasks.find((t: any) => t.date === d && t.type === 'revise' && t.status !== 'rolled');
        if (existingRev) {
          // Pin real live-due items to the front & remove items already mastered or rescheduled later
          const keptPlanned = existingRev.itemIds.filter((id: string) => {
            if (liveSet.has(id)) return false;
            const info = items[id];
            if (!info) return true;
            if (info.status === 'mastered') return false;
            if (info.nextReviewAt && info.nextReviewAt > d) return false;
            return true;
          });
          existingRev.itemIds = [...liveIds, ...keptPlanned];
          existingRev.liveDueItemIds = liveIds;
          existingRev.isLiveSynced = true;
          existingRev.title = `Spaced Revision · ${existingRev.itemIds.length} due (${stages} live)`;
          existingRev.description = `Live due from your solved items (${liveIds.length}): ${liveDue
            .slice(0, 3)
            .map((x) => x.title)
            .join(', ')}${liveDue.length > 3 ? ` +${liveDue.length - 3} more` : ''}${
            keptPlanned.length > 0 ? ` · +${keptPlanned.length} planned` : ''
          }.`;
        } else {
          // Inject a live revision block at the top of day `d`
          const estMin = Math.min(45, Math.max(10, liveIds.length * 8));
          rawTasks.unshift({
            _id: `live-rev-${d}`,
            date: d,
            type: 'revise',
            title: `Spaced Revision · ${liveIds.length} due (${stages} live)`,
            trackKey: liveDue[0].trackKey,
            topicName: null,
            description: `Due from questions you solved: ${liveDue
              .slice(0, 4)
              .map((x) => x.title)
              .join(', ')}${liveDue.length > 4 ? ` +${liveDue.length - 4} more` : ''}.`,
            tip: 'Recall the key gotcha before peeking; mark Fast (<2m) if effortless.',
            whyToday: `Auto-synced from your solved questions hitting ${stages} on ${d}.`,
            energySlot: 'light',
            missedCount: 0,
            priorityBoost: 1,
            isMinimumViable: true,
            isLiveSynced: true,
            liveDueItemIds: liveIds,
            itemIds: liveIds,
            minutes: estMin,
            status: 'todo',
          });
        }
      }
    }

    return {
      ...w,
      _id: String(w._id),
      milestone: w.milestone ?? '',
      coachNote: w.coachNote ?? '',
      tasks: rawTasks,
    };
  });

  // If user has live items due TODAY (or in next 7d) on a date not yet in Week 1 (e.g. plan starts tomorrow),
  // surface them cleanly inside Week 1 so they are never hidden!
  if (plain.status === 'active' && weeks.length > 0) {
    const week1Dates = new Set<string>(weeks[0].tasks.map((t: any) => String(t.date)));
    const maxWeek1Date = [...week1Dates].sort().pop() ?? addDaysISO(today, 6);
    for (const [d, liveDue] of liveByDate.entries()) {
      if (injectedLiveDates.has(d) || d > maxWeek1Date) continue;
      const liveIds = liveDue.map((x) => String(x._id));
      const stages = [...new Set(liveDue.map((x) => `R${x.revisionStage}`))].sort().join('/');
      weeks[0].tasks.unshift({
        _id: `live-rev-${d}`,
        date: d,
        type: 'revise',
        title: `Spaced Revision · ${liveIds.length} due (${stages} live)`,
        trackKey: liveDue[0].trackKey,
        topicName: null,
        description: `Due from questions you solved: ${liveDue
          .slice(0, 4)
          .map((x) => x.title)
          .join(', ')}${liveDue.length > 4 ? ` +${liveDue.length - 4} more` : ''}.`,
        tip: 'Recall the key gotcha before peeking; mark Fast (<2m) if effortless.',
        whyToday: `Auto-synced from your solved questions hitting ${stages} on ${d}.`,
        energySlot: 'light',
        missedCount: 0,
        priorityBoost: 1,
        isMinimumViable: true,
        isLiveSynced: true,
        liveDueItemIds: liveIds,
        itemIds: liveIds,
        minutes: Math.min(45, Math.max(10, liveIds.length * 8)),
        status: 'todo',
      });
    }
  }

  // Compute overall Revision vs New Study time split across the plan
  let revisionMinutes = 0;
  let newStudyMinutes = 0;
  for (const w of weeks) {
    for (const t of w.tasks) {
      if (t.status === 'rolled') continue;
      if (t.type === 'revise') revisionMinutes += t.minutes ?? 0;
      else newStudyMinutes += t.minutes ?? 0;
    }
  }
  const totalPlanMin = revisionMinutes + newStudyMinutes;
  const timeSplit = {
    revisionMinutes,
    newStudyMinutes,
    revisionPct: totalPlanMin > 0 ? Math.round((revisionMinutes / totalPlanMin) * 100) : 0,
    newStudyPct: totalPlanMin > 0 ? Math.round((newStudyMinutes / totalPlanMin) * 100) : 100,
    targetRevisionPct: plain.wizard?.revisionSharePct ?? 30,
  };

  return {
    ...plain,
    _id: String(plain._id),
    version: plain.version ?? 1,
    summary: plain.summary ?? '',
    strategyRationale: plain.strategyRationale ?? '',
    weightOverrides: plain.weightOverrides ?? {},
    critiqueChecks: plain.critiqueChecks ?? { passed: true, retries: 0, clamped: false, violations: [] },
    coverage,
    timeSplit,
    weeks,
    items,
  };
}

/* ============================================================================
 * L4.9 — CONTEXT ENGINEERING: COMPRESSED ~40-TOKEN TRACK STAT BLOCKS
 * Never sends raw problem lists to the LLM.
 * ============================================================================ */

async function buildCompressedTrackStats(
  includedKeys: string[],
  today: string,
  vel: VelocityMap,
  weaknessMap: Map<string, TopicWeakness>,
  deps: TopicDependencyNode[],
) {
  const next7 = addDaysISO(today, 6);
  const [tracks, dueNext7] = await Promise.all([
    tracksWithCounts(today),
    Item.aggregate([
      {
        $match: {
          trackKey: { $in: includedKeys },
          revisionStage: { $in: [1, 2, 3] },
          nextReviewAt: { $ne: null, $lte: next7 },
        },
      },
      { $group: { _id: '$trackKey', count: { $sum: 1 } } },
    ]),
  ]);
  const dueMap = new Map(dueNext7.map((d) => [String(d._id), d.count as number]));

  return tracks
    .filter((t) => includedKeys.includes(t.key))
    .map((t) => {
      const trackWeak = [...weaknessMap.values()].filter((w) => w.trackKey === t.key && w.totalReviews > 0);
      const totalRev = trackWeak.reduce((s, w) => s + w.totalReviews, 0);
      const totalForgot = trackWeak.reduce((s, w) => s + w.forgot, 0);
      const forgotPct = totalRev > 0 ? Math.round((totalForgot / totalRev) * 100) : 0;
      const trackDeps = deps.filter((d) => d.trackKey === t.key);
      const lockedCount = trackDeps.filter((d) => !d.unlocked).length;
      const weakNames = trackWeak
        .filter((w) => w.forgotRate >= 0.25)
        .sort((a, b) => b.forgotRate - a.forgotRate)
        .slice(0, 2)
        .map((w) => w.topicName);

      return {
        key: t.key,
        done: t.counts.solved + t.counts.mastered,
        total: t.counts.total,
        due7d: dueMap.get(t.key) ?? 0,
        avgMin: estimateSolveMinutes(vel, t.key, 'core'),
        forgotPct,
        lockedTopics: lockedCount,
        weak: weakNames,
      };
    });
}

/* ============================================================================
 * L4.8 STAGE 1 — STRATEGY LLM (temp 0.3)
 * Input: Compressed per-track stat blocks + days-to-target + streak + adherence
 * Output: Rationale + weight overrides + focus topics
 * ============================================================================ */

async function runStage1StrategyLlm(params: {
  wizard: WizardInput;
  today: string;
  crunchActive: boolean;
  trackStats: Awaited<ReturnType<typeof buildCompressedTrackStats>>;
  streak: number;
  adherencePct: number | null;
}) {
  if (!aiEnabled()) {
    return {
      rationale: '',
      trackWeightOverrides: {} as Record<string, number>,
      focusTopics: [] as string[],
      usedAi: false,
      model: 'deterministic',
    };
  }
  try {
    const model = await getModel();
    const client = getAiClient();
    const daysToTarget = Math.max(1, diffDaysISO(params.today, params.wizard.targetDate));
    const sys = `You are PrepPilot Strategy Coach. Analyze compressed track stats and output ONLY valid JSON:
{
  "rationale": "2-sentence strategic rationale grounded in forgotPct, avgMin, due7d, and daysLeft.",
  "trackWeightOverrides": { "<trackKey>": 1.2 },
  "focusTopics": ["Topic1", "Topic2"]
}
Rules:
- trackWeightOverrides values must be between 0.6 and 1.6 (1.0 = default). Boost tracks with high forgotPct or big remaining share.
- Never invent track keys outside the input list.`;

    const res = await client.chat.completions.create({
      model,
      temperature: 0.3,
      max_tokens: 700,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: sys },
        {
          role: 'user',
          content: JSON.stringify({
            role: params.wizard.targetRole,
            daysLeft: daysToTarget,
            strategy: params.wizard.strategy,
            crunchMode: params.crunchActive,
            streak: params.streak,
            adherencePct: params.adherencePct,
            tracks: params.trackStats,
            note: params.wizard.customNote,
          }),
        },
      ],
    });

    const parsed = stage1StrategySchema.safeParse(extractJsonObject(res.choices[0]?.message?.content ?? ''));
    if (parsed.success) {
      const clamped: Record<string, number> = {};
      const validKeys = new Set(params.trackStats.map((t) => t.key));
      for (const [k, v] of Object.entries(parsed.data.trackWeightOverrides)) {
        if (validKeys.has(k)) clamped[k] = Math.max(0.6, Math.min(1.6, Math.round(v * 100) / 100));
      }
      return {
        rationale: parsed.data.rationale,
        trackWeightOverrides: clamped,
        focusTopics: parsed.data.focusTopics,
        usedAi: true,
        model,
      };
    }
  } catch (err) {
    console.error('[PrepDeck Stage 1 Strategy LLM failed]', (err as Error)?.message ?? err);
  }
  return {
    rationale: '',
    trackWeightOverrides: {} as Record<string, number>,
    focusTopics: [] as string[],
    usedAi: false,
    model: 'deterministic',
  };
}

/* ============================================================================
 * L2 + L3 DETERMINISTIC SCHEDULER CORE
 * Velocity EMA + 14d Review-First + Dependency Graph + Weakness Weights
 * + Cognitive Load (75% fill, max 1 hard/day, interleave, energy slots) + Crunch Mode
 * ============================================================================ */

interface DeterministicBuildOpts {
  wizard: WizardInput;
  today: string;
  startDate: string;
  endDate: string;
  fixedWindow?: boolean; // true for 7-day rolling replan so it never auto-extends past 7d
  vel: VelocityMap;
  deps: TopicDependencyNode[];
  weaknessMap: Map<string, TopicWeakness>;
  weightOverrides: Record<string, number>;
  boostedItemIds?: Map<string, { missedCount: number; boost: number }>;
  excludeItemIds?: Set<string>;
}

async function buildDeterministicSchedule(opts: DeterministicBuildOpts) {
  const { wizard, today, startDate, endDate, vel, deps, weaknessMap, weightOverrides } = opts;
  const baseDates = rangeISO(startDate, endDate);
  if (baseDates.length === 0) throw badRequest('Schedule date window is empty.');

  const allTracks = await Track.find().sort({ order: 1 }).lean();
  const allTrackKeys = allTracks.map((t) => t.key);
  const includedSet = new Set(
    wizard.includedTracks && wizard.includedTracks.length > 0
      ? wizard.includedTracks.filter((k) => allTrackKeys.includes(k))
      : allTrackKeys,
  );
  if (includedSet.size === 0) {
    throw badRequest('Select at least one track to generate a study plan.');
  }

  const daysToInterview =
    wizard.interviewDate ? diffDaysISO(today, wizard.interviewDate) : null;
  const crunchActive = Boolean(
    wizard.crunchMode ||
      wizard.strategy === 'interview-crunch' ||
      (daysToInterview !== null && daysToInterview >= 0 && daysToInterview <= 14),
  );
  const fillFactor = Math.max(0.5, Math.min(1, wizard.fillFactor ?? 0.75));
  const coverageMode = opts.fixedWindow ? 'partial' : (wizard.coverageMode ?? 'full-extend');

  const excludedTopicSet = new Set(wizard.excludedTopicIds);
  const priorityTopicSet = new Set(wizard.priorityTopicIds);
  const weakSet = new Set(wizard.weakTopics.map((s) => s.toLowerCase()));

  const [topics, allItems] = await Promise.all([
    Topic.find({ trackKey: { $in: [...includedSet] } })
      .sort({ trackKey: 1, order: 1 })
      .lean(),
    Item.find({ trackKey: { $in: [...includedSet] }, revisionStage: { $lt: 4 } }).lean(),
  ]);

  const trackByKey = new Map(allTracks.map((t) => [t.key, t]));
  const topicById = new Map(topics.map((t) => [String(t._id), t]));

  // Dynamic prerequisite simulation: starts from actual DB progress and unlocks downstream topics
  // automatically as prerequisite topics hit >=60% scheduled in the forward plan!
  const simProgress = new Map<string, { done: number; total: number; manuallyUnlocked: boolean }>();
  for (const d of deps) {
    simProgress.set(`${d.trackKey}::${d.name}`, {
      done: d.done,
      total: Math.max(1, d.total),
      manuallyUnlocked: d.manuallyUnlocked,
    });
  }
  const isTopicUnlockedNow = (trackKey: string, topicName: string | null): boolean => {
    if (!topicName) return true;
    const reqs = TOPIC_PREREQS[trackKey]?.[topicName];
    if (!reqs || reqs.length === 0) return true;
    const self = simProgress.get(`${trackKey}::${topicName}`);
    if (self?.manuallyUnlocked) return true;
    return reqs.every((rn) => {
      const p = simProgress.get(`${trackKey}::${rn}`);
      if (!p) return true;
      return p.manuallyUnlocked || p.done / p.total >= UNLOCK_THRESHOLD;
    });
  };
  const markSimulatedScheduled = (it: any) => {
    const tName = topicById.get(String(it.topicId))?.name;
    if (!tName) return;
    const entry = simProgress.get(`${it.trackKey}::${tName}`);
    if (entry) entry.done += 1;
  };

  // Eligible items (honor excludedTopicIds & optional excludeItemIds)
  // Note: in full-sheet coverage modes, keep ALL difficulties unless crunchMode is explicitly toggled
  const eligibleItems = allItems.filter((it) => {
    if (it.topicId && excludedTopicSet.has(String(it.topicId))) return false;
    if (opts.excludeItemIds?.has(String(it._id))) return false;
    if (crunchActive && coverageMode === 'partial' && it.revisionStage === 0 && it.difficulty === 'pro') return false;
    return true;
  });

  // L2.2 Review-Load Forecasting: map due reviews onto their exact nextReviewAt date (overdue -> startDate)
  const dueByDate = new Map<string, any[]>();
  for (const it of eligibleItems) {
    if (it.revisionStage >= 1 && it.revisionStage <= 3 && it.nextReviewAt) {
      const targetDay = it.nextReviewAt <= startDate ? startDate : it.nextReviewAt;
      const arr = dueByDate.get(targetDay) ?? [];
      arr.push(it);
      dueByDate.set(targetDay, arr);
    }
  }

  // L3.5 Weakness-weighted + priority + missed-boost scoring per item
  const itemScore = (it: any): number => {
    const tid = it.topicId ? String(it.topicId) : null;
    const wObj = tid ? weaknessMap.get(tid) : undefined;
    const weakMult = wObj ? wObj.weightMultiplier : 1.0;
    const prioMult =
      (tid && priorityTopicSet.has(tid)) ||
      (tid && weakSet.has((topicById.get(tid)?.name ?? '').toLowerCase()))
        ? 1.45
        : 1.0;
    const trackMult = weightOverrides[it.trackKey] ?? 1.0;
    const missInfo = opts.boostedItemIds?.get(String(it._id));
    const missMult = missInfo ? missInfo.boost : 1.0;
    return weakMult * prioMult * trackMult * missMult;
  };

  // Order coding items cleanly. For DSA A2Z, ALWAYS preserve exact official TUF sheet order
  // (topic.order then item.order) without reshuffling by difficulty!
  const sortWithinTrack = (list: any[], strictSheetOrder = false) =>
    list.sort((a, b) => {
      const aT = topicById.get(String(a.topicId));
      const bT = topicById.get(String(b.topicId));
      if ((aT?.order ?? 999) !== (bT?.order ?? 999)) return (aT?.order ?? 999) - (bT?.order ?? 999);
      if (!strictSheetOrder) {
        const rank = difficultyRank(wizard.levels[a.trackKey], crunchActive);
        const ra = rank[a.difficulty ?? 'core'] ?? 2;
        const rb = rank[b.difficulty ?? 'core'] ?? 2;
        if (ra !== rb) return ra - rb;
      }
      return (a.order ?? 0) - (b.order ?? 0);
    });

  // Maintain remaining queues; DSA strictly preserves TUF sheet order!
  // Optional parallel mode splits DSA into two concurrent streams:
  //   Stream 1: Sorting/Arrays → Stack/Queues (linear & core patterns)
  //   Stream 2: Binary Trees → BST → Heaps → Graphs → DP → Tries → Strings Adv → Maths
  const dsaAllSorted = sortWithinTrack(eligibleItems.filter((i) => i.trackKey === 'dsa-a2z' && i.revisionStage === 0), true);
  const treesTopic = topics.find((t) => t.trackKey === 'dsa-a2z' && t.name === 'Binary Trees');
  const treesSplitOrder = treesTopic?.order ?? 12;
  const useParallelDsa = Boolean(wizard.parallelDsaFromTrees);
  const dsaFrontPool = useParallelDsa
    ? dsaAllSorted.filter((i) => (topicById.get(String(i.topicId))?.order ?? 999) < treesSplitOrder)
    : dsaAllSorted;
  const dsaTreePool = useParallelDsa
    ? dsaAllSorted.filter((i) => (topicById.get(String(i.topicId))?.order ?? 999) >= treesSplitOrder)
    : [];
  const sqlPool = sortWithinTrack(eligibleItems.filter((i) => i.trackKey === 'sql-50' && i.revisionStage === 0), false);

  // Keep per-track ordered theory queues (CN, DBMS, OS, OOPS) so Gate Smashers lectures always progress
  // cleanly in Lec-1 -> Lec-2 -> Lec-3 curriculum order while interleaving subjects day-by-day!
  const theoryTracksOrder = allTracks.filter((t) => t.kind === 'theory' && includedSet.has(t.key)).map((t) => t.key);
  const theoryQueues = new Map<string, any[]>();
  for (const tk of theoryTracksOrder) {
    const q = eligibleItems
      .filter((i) => i.kind === 'theory-question' && i.trackKey === tk && i.revisionStage === 0)
      .sort((a, b) => {
        const aT = topicById.get(String(a.topicId));
        const bT = topicById.get(String(b.topicId));
        if ((aT?.order ?? 999) !== (bT?.order ?? 999)) return (aT?.order ?? 999) - (bT?.order ?? 999);
        return (a.order ?? 0) - (b.order ?? 0);
      });
    if (q.length > 0) theoryQueues.set(tk, q);
  }
  const activeTheoryKeys = () => theoryTracksOrder.filter((tk) => (theoryQueues.get(tk)?.length ?? 0) > 0);
  const remainingTheoryCount = () =>
    [...theoryQueues.values()].reduce((sum, q) => sum + q.length, 0);
  let theoryRR = 0;

  const aptPool = eligibleItems
    .filter((i) => i.kind === 'aptitude-topic' && i.revisionStage === 0)
    .sort((a, b) => {
      const sDiff = itemScore(b) - itemScore(a);
      if (Math.abs(sDiff) > 0.25) return sDiff;
      return (
        (a.practicedCount ?? 0) / (a.targetCount ?? 20) - (b.practicedCount ?? 0) / (b.targetCount ?? 20) ||
        (a.order ?? 0) - (b.order ?? 0)
      );
    });

  const baseW = strategyWeights(wizard.strategy, crunchActive);
  const codingOverride =
    ((weightOverrides['dsa-a2z'] ?? 1) + (weightOverrides['sql-50'] ?? 1)) / 2;
  const theoryOverride =
    ['os', 'dbms', 'cn', 'oops'].reduce((s, k) => s + (weightOverrides[k] ?? 1), 0) / 4;
  const aptOverride =
    ['apt-quant', 'apt-logical', 'apt-verbal'].reduce((s, k) => s + (weightOverrides[k] ?? 1), 0) / 3;

  let aptIdx = 0;
  let aptCoveredCount = 0;

  const weeksMap = new Map<number, CandidateWeek>();
  const weekTopics = new Map<number, Set<string>>();
  const scheduledDates: string[] = [];

  const recordTopic = (weekNum: number, label: string | null) => {
    if (!label) return;
    const set = weekTopics.get(weekNum) ?? new Set<string>();
    set.add(label);
    weekTopics.set(weekNum, set);
  };

  // Pick a coherent batch from a mutable coding pool (dsaPool or sqlPool).
  // For DSA A2Z, strictly consume from the front in exact TUF sheet order (never skip or reorder problems).
  const pickCodingBatch = (
    pool: any[],
    trackKey: 'dsa-a2z' | 'sql-50',
    budgetMin: number,
    maxHardLeft: { n: number },
    minItemsTarget: number,
    maxItemsCap: number,
  ) => {
    if (pool.length === 0) return { picked: [] as any[], usedMin: 0 };

    if (trackKey === 'dsa-a2z') {
      const picked: any[] = [];
      let usedMin = 0;
      const firstTopicId = String(pool[0].topicId);
      while (pool.length > 0 && picked.length < maxItemsCap) {
        const cand = pool[0];
        const mustTakeMore = picked.length < minItemsTarget;
        // Keep a single daily block within the same topic unless full-deadline needs more items
        if (picked.length > 0 && String(cand.topicId) !== firstTopicId && !mustTakeMore) break;
        const est = estimateSolveMinutes(vel, trackKey, cand.difficulty);
        if (!mustTakeMore && picked.length > 0 && usedMin + est > budgetMin) break;
        pool.shift();
        picked.push(cand);
        markSimulatedScheduled(cand);
        usedMin += est;
      }
      const mins =
        minItemsTarget > 0 && coverageMode === 'full-deadline'
          ? Math.max(10, usedMin)
          : Math.min(budgetMin, Math.max(10, usedMin));
      return { picked, usedMin: mins };
    }

    // Choose best currently unlocked topic (highest weakness/priority score, then earliest curriculum order)
    let chosenIdx = -1;
    let bestScore = -1;
    for (let idx = 0; idx < pool.length; idx++) {
      const cand = pool[idx];
      const tName = topicById.get(String(cand.topicId))?.name ?? null;
      if (!isTopicUnlockedNow(trackKey, tName)) continue;
      if (cand.difficulty === 'pro' && maxHardLeft.n <= 0 && minItemsTarget <= 1) continue;
      const sc = itemScore(cand);
      if (chosenIdx === -1 || sc > bestScore + 0.25) {
        chosenIdx = idx;
        bestScore = sc;
        if (sc <= 1.05) break; // already in earliest curriculum order
      }
    }
    // Fallback if all remaining items happen to be in locked topics (e.g. user excluded prereq topic)
    if (chosenIdx === -1) chosenIdx = 0;

    const firstTopicId = String(pool[chosenIdx].topicId);
    const picked: any[] = [];
    const pickedIndices = new Set<number>();
    let usedMin = 0;

    // First pull from the same topic for clean focus, then allow next unlocked topic if minItemsTarget needs more
    for (let pass = 0; pass < 2; pass++) {
      for (let idx = chosenIdx; idx < pool.length && picked.length < maxItemsCap; idx++) {
        if (pickedIndices.has(idx)) continue;
        const cand = pool[idx];
        const tName = topicById.get(String(cand.topicId))?.name ?? null;
        if (pass === 0 && String(cand.topicId) !== firstTopicId) continue;
        if (pass === 1 && !isTopicUnlockedNow(trackKey, tName)) continue;

        const est = estimateSolveMinutes(vel, trackKey, cand.difficulty);
        const mustTakeMore = picked.length < minItemsTarget;
        if (!mustTakeMore && picked.length > 0 && usedMin + est > budgetMin) break;
        if (!mustTakeMore && cand.difficulty === 'pro' && maxHardLeft.n <= 0) continue;

        if (cand.difficulty === 'pro' && maxHardLeft.n > 0) maxHardLeft.n--;
        picked.push(cand);
        pickedIndices.add(idx);
        markSimulatedScheduled(cand);
        usedMin += est;
      }
      if (picked.length >= Math.max(1, minItemsTarget) && (pass === 0 || usedMin >= budgetMin * 0.75)) break;
    }

    // Remove picked indices from pool in reverse order
    const sortedIdx = [...pickedIndices].sort((a, b) => b - a);
    for (const idx of sortedIdx) pool.splice(idx, 1);

    const mins =
      minItemsTarget > 0 && coverageMode === 'full-deadline'
        ? Math.max(10, usedMin)
        : Math.min(budgetMin, Math.max(10, usedMin));
    return { picked, usedMin: mins };
  };

  // Precompute study days remaining inside baseDates (for 'full-deadline' pacing)
  const studyDaysInBase = baseDates.filter(
    (d) => wizard.restDay === null || weekdayISO(d) !== wizard.restDay,
  ).length;
  let studyDaysPassed = 0;

  // Forward-simulated spaced revision queue: whenever new DSA/SQL/Theory items are scheduled on day `d`,
  // automatically queue their D+3 (R1), D+10 (R2), and D+40 (R3) revisions so the plan shows exact
  // revision questions as you progress through the sheet!
  const revSharePct = Math.max(0, Math.min(60, wizard.revisionSharePct ?? 30));
  const plannedRevByDate = new Map<string, Array<{ item: any; stage: 1 | 2 | 3 }>>();
  const snapStudyDay = (iso: string): string => {
    let cur = iso;
    for (let k = 0; k < 7; k++) {
      if (wizard.restDay === null || weekdayISO(cur) !== wizard.restDay) return cur;
      cur = addDaysISO(cur, 1);
    }
    return cur;
  };
  const enqueueForwardRevisions = (solveDate: string, items: any[]) => {
    if (revSharePct <= 0 || !wizard.revisionFirst) return;
    const offsets: Array<{ days: number; stage: 1 | 2 | 3 }> = [
      { days: 3, stage: 1 },
      { days: 10, stage: 2 },
      { days: 40, stage: 3 },
    ];
    for (const off of offsets) {
      const targetDay = snapStudyDay(addDaysISO(solveDate, off.days));
      const arr = plannedRevByDate.get(targetDay) ?? [];
      for (const it of items) arr.push({ item: it, stage: off.stage });
      plannedRevByDate.set(targetDay, arr);
    }
  };

  const hasRemainingWork = () =>
    dsaFrontPool.length > 0 ||
    dsaTreePool.length > 0 ||
    sqlPool.length > 0 ||
    remainingTheoryCount() > 0 ||
    (aptPool.length > 0 && aptCoveredCount < aptPool.length);

  // Max horizon: up to 650 days in full-extend mode (accommodates 30% revision split + 100% of all 939 items)
  const maxDays = coverageMode === 'full-extend' ? 650 : baseDates.length;

  for (let i = 0; i < maxDays; i++) {
    // In full-extend mode, stop once we've passed the user's targetDate AND scheduled 100% of selected items!
    if (coverageMode === 'full-extend' && i >= baseDates.length && !hasRemainingWork()) break;

    const d = i < baseDates.length ? baseDates[i] : addDaysISO(startDate, i);
    scheduledDates.push(d);
    const weekNum = Math.floor(i / 7) + 1;
    if (!weeksMap.has(weekNum)) {
      weeksMap.set(weekNum, { n: weekNum, focus: '', milestone: '', coachNote: '', tasks: [] });
    }
    const week = weeksMap.get(weekNum)!;

    if (wizard.restDay !== null && weekdayISO(d) === wizard.restDay) continue;
    studyDaysPassed++;
    const studyDaysLeft = Math.max(1, studyDaysInBase - studyDaysPassed + 1);

    // L3.6 Fill Factor 75%: effectiveCap = rawCap * fillFactor
    const rawCap = Math.round((isWeekendISO(d) ? wizard.hoursWeekend : wizard.hoursWeekday) * 60);
    const effectiveCap = Math.max(30, Math.round(rawCap * fillFactor));
    let remaining = effectiveCap;
    const maxHardLeft = { n: 1 };
    const dayTasks: CandidateTask[] = [];

    // 1. L2.2 REVISION SLOT — honors user's Revision vs New Study time split (`revisionSharePct`)
    // Real DB-due items come first; forward-simulated D+3/D+7/D+30 revisions from earlier solved days fill up to `revCap`.
    const realDue = dueByDate.get(d) ?? [];
    const simDue = plannedRevByDate.get(d) ?? [];
    const revCap =
      revSharePct > 0
        ? Math.max(15, Math.round(effectiveCap * (revSharePct / 100)))
        : 0;

    if (wizard.revisionFirst && revCap > 0 && (realDue.length > 0 || simDue.length > 0) && remaining >= 10) {
      const seenRev = new Set<string>();
      const orderedCandidates: Array<{ item: any; stage: number; isReal: boolean }> = [];
      for (const it of realDue) {
        const id = String(it._id);
        if (seenRev.has(id)) continue;
        seenRev.add(id);
        orderedCandidates.push({ item: it, stage: it.revisionStage || 1, isReal: true });
      }
      // Prioritize R1 (D+3) -> R2 (D+7) -> R3 (D+30) among forward-planned items
      const sortedSim = [...simDue].sort((a, b) => a.stage - b.stage);
      for (const s of sortedSim) {
        const id = String(s.item._id);
        if (seenRev.has(id)) continue;
        seenRev.add(id);
        orderedCandidates.push({ item: s.item, stage: s.stage, isReal: false });
      }

      const picked: Array<{ item: any; stage: number; isReal: boolean }> = [];
      const overflowSim: Array<{ item: any; stage: 1 | 2 | 3 }> = [];
      const overflowReal: any[] = [];
      let revMin = 0;
      const maxRevBudget = Math.min(remaining, revCap);

      for (const cand of orderedCandidates) {
        const est = Math.min(12, Math.max(5, Math.round(estimateReviewMinutes(vel, cand.item.trackKey, cand.item.difficulty) * 0.75)));
        if (picked.length > 0 && revMin + est > maxRevBudget) {
          if (cand.isReal) overflowReal.push(cand.item);
          else if (overflowSim.length < 10) overflowSim.push({ item: cand.item, stage: cand.stage as 1 | 2 | 3 });
          continue;
        }
        picked.push(cand);
        revMin += est;
      }

      const nextDay = snapStudyDay(addDaysISO(d, 1));
      if (overflowReal.length > 0) {
        dueByDate.set(nextDay, [...(dueByDate.get(nextDay) ?? []), ...overflowReal]);
      }
      if (overflowSim.length > 0) {
        plannedRevByDate.set(nextDay, [...(plannedRevByDate.get(nextDay) ?? []), ...overflowSim]);
      }

      if (picked.length > 0) {
        revMin = Math.min(remaining, Math.max(10, revMin));
        const stageLabels = [...new Set(picked.map((p) => `R${p.stage}`))].sort().join('/');
        dayTasks.push({
          date: d,
          type: 'revise',
          title: `Spaced Revision · ${picked.length} due (${stageLabels})`,
          trackKey: picked[0].item.trackKey,
          topicName: topicById.get(String(picked[0].item.topicId))?.name ?? null,
          description: `Revise ${picked
            .slice(0, 4)
            .map((p) => p.item.title)
            .join(', ')}${picked.length > 4 ? ` +${picked.length - 4} more` : ''}.`,
          tip: 'Dry-run the key gotcha aloud for 2 min before peeking; mark Fast (<2m) to skip ahead.',
          whyToday: `Revision split (${revSharePct}% rev / ${100 - revSharePct}% new): ${stageLabels} recall from your solved progression.`,
          energySlot: 'light',
          missedCount: 0,
          priorityBoost: 1,
          isMinimumViable: true,
          itemIds: picked.map((x) => String(x.item._id)),
          minutes: revMin,
          status: 'todo',
        });
        remaining = Math.max(0, remaining - revMin);
      }
    }

    // Dynamically re-normalize weights TODAY across ONLY pools that still have remaining items!
    const totalDsaRem = dsaFrontPool.length + dsaTreePool.length;
    const hasCodingNow = totalDsaRem > 0 || sqlPool.length > 0;
    const hasTheoryNow = remainingTheoryCount() > 0;
    const hasAptNow = aptPool.length > 0 && (coverageMode === 'partial' || aptCoveredCount < aptPool.length * 2);

    const rCod = hasCodingNow ? baseW.coding * codingOverride : 0;
    const rThe = hasTheoryNow ? baseW.theory * theoryOverride : 0;
    const rApt = hasAptNow ? baseW.aptitude * aptOverride : 0;
    const sumToday = rCod + rThe + rApt || 1;
    const wCodToday = rCod / sumToday;
    const wTheToday = rThe / sumToday;
    const wAptToday = rApt / sumToday;

    const budgetBase = remaining;

    // 2. CODING BLOCK(S) — BOTH DSA A2Z (single or parallel Arrays + Trees streams) & SQL 50 progress steadily until 100% covered!
    const codingBudget = Math.floor(budgetBase * wCodToday);
    const needFrontMin = coverageMode === 'full-deadline' && dsaFrontPool.length > 0 ? Math.ceil(dsaFrontPool.length / studyDaysLeft) : 0;
    const needTreeMin = coverageMode === 'full-deadline' && dsaTreePool.length > 0 ? Math.ceil(dsaTreePool.length / studyDaysLeft) : 0;
    const needDsaMin = needFrontMin + needTreeMin;
    const needSqlMin = coverageMode === 'full-deadline' && sqlPool.length > 0 ? Math.ceil(sqlPool.length / studyDaysLeft) : 0;

    if (hasCodingNow && (codingBudget >= 15 || needDsaMin > 0 || needSqlMin > 0)) {
      const hasFront = dsaFrontPool.length > 0;
      const hasTree = dsaTreePool.length > 0;
      const hasDsa = hasFront || hasTree;
      const hasSql = sqlPool.length > 0;

      // Split coding budget proportionally to remaining DSA vs SQL work so BOTH finish together
      let sqlBudget = 0;
      let dsaBudget = 0;
      if (hasDsa && hasSql) {
        const sqlRatio = Math.max(0.18, Math.min(0.4, (sqlPool.length / (totalDsaRem + sqlPool.length)) * 1.2));
        sqlBudget = Math.max(15, Math.floor(codingBudget * sqlRatio));
        dsaBudget = Math.max(15, codingBudget - sqlBudget);
      } else if (hasDsa) {
        dsaBudget = codingBudget;
      } else if (hasSql) {
        sqlBudget = codingBudget;
      }

      // Helper to schedule one DSA stream (either single-stream, Stream 1 Arrays/Linear, or Stream 2 Trees+)
      const scheduleDsaStream = (
        pool: any[],
        budget: number,
        needMin: number,
        streamTag: string | null,
        slot: 'peak' | 'standard',
      ) => {
        if (pool.length === 0 || (budget < 15 && needMin <= 0)) return;
        const maxCap = coverageMode === 'full-deadline' ? Math.max(4, needMin) : useParallelDsa ? 4 : 6;
        const { picked, usedMin } = pickCodingBatch(
          pool,
          'dsa-a2z',
          Math.max(15, Math.min(remaining || budget, budget)),
          maxHardLeft,
          needMin,
          maxCap,
        );
        if (picked.length === 0) return;
        const firstTopicId = String(picked[0].topicId);
        const topicName = topicById.get(firstTopicId)?.name ?? 'DSA';
        const subs = [...new Set(picked.map((p) => p.subtopic).filter(Boolean))] as string[];
        const subLabel = subs.length === 1 ? ` · ${subs[0]}` : '';
        const weak = weaknessMap.get(firstTopicId);
        const boosted = picked.find((p) => opts.boostedItemIds?.has(String(p._id)));
        const missInfo = boosted ? opts.boostedItemIds?.get(String(boosted._id)) : undefined;
        recordTopic(weekNum, topicName);

        const prefix = streamTag ? `DSA (${streamTag})` : 'DSA';
        dayTasks.push({
          date: d,
          type: 'solve',
          title: `${prefix} · ${topicName}${subLabel} (${picked.length})`,
          trackKey: 'dsa-a2z',
          topicName,
          description: `Solve ${picked.map((p) => p.title).join(', ')} in the Solve Workbench (~${Math.round(usedMin / picked.length)}m/prob).`,
          tip: `Capture a 1-line gotcha for each problem so R1/R2 review takes under 2 minutes.`,
          whyToday: missInfo
            ? `Priority boosted ×${missInfo.boost} after being missed yesterday — finish today to avoid backlog.`
            : weak && weak.forgotRate >= 0.25
              ? `${topicName} has a ${Math.round(weak.forgotRate * 100)}% forgot rate — prioritized in your peak energy slot.`
              : streamTag
                ? `Parallel ${streamTag} stream in exact Striver A2Z sheet order (~${Math.round(usedMin / picked.length)}m avg).`
                : `Peak-focus DSA block in exact Striver A2Z sheet order (~${Math.round(usedMin / picked.length)}m avg).`,
          energySlot: slot,
          missedCount: missInfo?.missedCount ?? 0,
          priorityBoost: missInfo?.boost ?? 1,
          isMinimumViable: false,
          itemIds: picked.map((x) => String(x._id)),
          minutes: usedMin,
          status: 'todo',
        });
        enqueueForwardRevisions(d, picked);
        remaining = Math.max(0, remaining - usedMin);
      };

      if (hasFront && hasTree) {
        const frontRatio = Math.max(0.35, Math.min(0.65, dsaFrontPool.length / totalDsaRem));
        const frontBudget = Math.max(15, Math.floor(dsaBudget * frontRatio));
        const treeBudget = Math.max(15, dsaBudget - frontBudget);
        scheduleDsaStream(dsaFrontPool, frontBudget, needFrontMin, 'Stream 1 · Core', 'peak');
        scheduleDsaStream(dsaTreePool, treeBudget, needTreeMin, 'Stream 2 · Trees+', 'peak');
      } else if (hasFront) {
        scheduleDsaStream(dsaFrontPool, dsaBudget, needFrontMin, useParallelDsa ? 'Stream 1 · Core' : null, 'peak');
      } else if (hasTree) {
        scheduleDsaStream(dsaTreePool, dsaBudget, needTreeMin, 'Stream 2 · Trees+', 'peak');
      }

      if (hasSql && (sqlBudget >= 12 || needSqlMin > 0) && (remaining >= 12 || needSqlMin > 0)) {
        const maxSqlCap = coverageMode === 'full-deadline' ? Math.max(5, needSqlMin) : 5;
        const { picked, usedMin } = pickCodingBatch(
          sqlPool,
          'sql-50',
          Math.max(12, Math.min(remaining || sqlBudget, sqlBudget)),
          maxHardLeft,
          needSqlMin,
          maxSqlCap,
        );
        if (picked.length > 0) {
          const topicName = topicById.get(String(picked[0].topicId))?.name ?? 'SQL';
          recordTopic(weekNum, `SQL: ${topicName}`);
          dayTasks.push({
            date: d,
            type: 'solve',
            title: `SQL · ${topicName} (${picked.length})`,
            trackKey: 'sql-50',
            topicName,
            description: `Run & verify in SQLite workbench: ${picked.map((p) => p.title).join(', ')}.`,
            tip: 'Check NULL handling, duplicate rows, and window frame bounds.',
            whyToday: `Interleaved SQL block alongside DSA to finish the full SQL sheet steadily.`,
            energySlot: 'standard',
            missedCount: 0,
            priorityBoost: 1,
            isMinimumViable: false,
            itemIds: picked.map((x) => String(x._id)),
            minutes: usedMin,
            status: 'todo',
          });
          enqueueForwardRevisions(d, picked);
          remaining = Math.max(0, remaining - usedMin);
        }
      }
    }

    // 3. CS FUNDAMENTALS / THEORY BLOCK (Sequential Gate Smashers lectures / OOPS Qs per subject, round-robin)
    const theoryBudget = Math.min(remaining, Math.floor(budgetBase * wTheToday));
    const remTheoryTotal = remainingTheoryCount();
    const needTheoryMin =
      coverageMode === 'full-deadline' && remTheoryTotal > 0
        ? Math.ceil(remTheoryTotal / studyDaysLeft)
        : 0;
    const availTheoryTracks = activeTheoryKeys();
    if ((theoryBudget >= 12 || needTheoryMin > 0) && availTheoryTracks.length > 0) {
      const chosenTrack = availTheoryTracks[theoryRR % availTheoryTracks.length];
      theoryRR += 1;
      const queue = theoryQueues.get(chosenTrack)!;
      const firstTopicId = String(queue[0].topicId);
      const picked: any[] = [];
      let usedMin = 0;
      const capN = Math.max(4, needTheoryMin);
      while (queue.length > 0 && picked.length < capN) {
        const cand = queue[0];
        // Prefer keeping a daily block inside one topic unless full-deadline requires spilling into next topic
        if (picked.length > 0 && String(cand.topicId) !== firstTopicId && picked.length >= Math.max(1, needTheoryMin)) break;
        const est = estimateSolveMinutes(vel, cand.trackKey, cand.difficulty);
        if (picked.length >= Math.max(1, needTheoryMin) && usedMin + est > theoryBudget) break;
        picked.push(queue.shift()!);
        usedMin += est;
      }
      if (picked.length > 0) {
        const trackLabel =
          trackByKey.get(chosenTrack)?.name.replace(/ Interview Prep| \(Gate Smashers\)/g, '') ?? chosenTrack.toUpperCase();
        const topicName = topicById.get(firstTopicId)?.name ?? trackLabel;
        const hasVideo = picked.some((p) => typeof p.url === 'string' && p.url.includes('youtube.com'));
        recordTopic(weekNum, `${trackLabel}: ${topicName}`);
        const mins = coverageMode === 'full-deadline' ? Math.max(10, usedMin) : Math.min(remaining, Math.max(10, usedMin));
        dayTasks.push({
          date: d,
          type: 'theory',
          title: `${trackLabel} · ${topicName} (${picked.length} ${hasVideo ? (picked.length === 1 ? 'lec' : 'lecs') : 'Qs'})`,
          trackKey: chosenTrack,
          topicName,
          description: hasVideo
            ? `Watch & take notes: ${picked.slice(0, 2).map((p) => p.title).join('; ')}${picked.length > 2 ? ` (+${picked.length - 2})` : ''}.`
            : `Prepare crisp 2-min answers: ${picked.slice(0, 2).map((p) => p.title).join('; ')}${picked.length > 2 ? ` (+${picked.length - 2})` : ''}.`,
          tip: hasVideo
            ? 'Watch at 1.25×–1.5×, pause to jot a 1-line gotcha, and tick Done to enter the 3/7/30 revision cycle.'
            : 'Explain out loud with one real system example and note key tradeoffs.',
          whyToday: `Sequential ${trackLabel} lectures keep core CS fundamentals interview-ready.`,
          energySlot: 'standard',
          missedCount: 0,
          priorityBoost: 1,
          isMinimumViable: false,
          itemIds: picked.map((x) => String(x._id)),
          minutes: mins,
          status: 'todo',
        });
        enqueueForwardRevisions(d, picked);
        remaining = Math.max(0, remaining - mins);
      }
    }

    // 4. APTITUDE BLOCK (Light energy slot)
    const aptBudget = Math.min(remaining, Math.floor(budgetBase * wAptToday));
    if (aptBudget >= 10 && hasAptNow) {
      const picked = aptPool[aptIdx % aptPool.length];
      aptIdx += 1;
      aptCoveredCount += 1;
      const trackLabel = trackByKey.get(picked.trackKey)?.name.replace('Aptitude — ', '') ?? 'Aptitude';
      recordTopic(weekNum, `${trackLabel}: ${picked.title}`);
      const estUnit = Math.max(5, Math.round(estimateSolveMinutes(vel, picked.trackKey, 'default') * 0.7));
      const count = Math.min(10, Math.max(3, Math.floor(aptBudget / estUnit)));
      const mins = Math.min(remaining, Math.max(10, Math.min(aptBudget, count * estUnit)));
      dayTasks.push({
        date: d,
        type: 'aptitude',
        title: `Aptitude · ${picked.title}`,
        trackKey: picked.trackKey,
        topicName: picked.title,
        description: `Timed drill: ${count} ${picked.title} questions in ${mins} min.`,
        tip: 'Note shortcut formulas for any question taking over 90s.',
        whyToday: `Light-energy timed aptitude drill to build OA speed without draining coding focus.`,
        energySlot: 'light',
        missedCount: 0,
        priorityBoost: 1,
        isMinimumViable: false,
        itemIds: [String(picked._id)],
        minutes: mins,
        status: 'todo',
      });
      remaining = Math.max(0, remaining - mins);
    }

    // 5. CRUNCH MOCK / WEEKEND ACTIVE RECALL (only if spare room within 75% fill factor!)
    if (remaining >= 20 && (crunchActive || isWeekendISO(d))) {
      const mins = Math.min(remaining, crunchActive ? 35 : 30);
      dayTasks.push({
        date: d,
        type: 'mock',
        title: crunchActive ? 'PrepPilot Timed Mock Interview' : 'Weekend Timed Mini-Mock',
        trackKey: null,
        topicName: null,
        description: crunchActive
          ? `Run a ${mins}m timed mock in Ask AI (Interview mode) on your weakest topic from this week.`
          : `Re-solve 2 problems from this week from scratch without hints in ${mins}m.`,
        tip: 'Verbalize brute force → bottleneck → optimal complexity before coding.',
        whyToday: crunchActive
          ? 'Interview Crunch Mode active — simulating real interview pressure.'
          : 'Weekly timed recall converts familiarity into interview speed.',
        energySlot: 'light',
        missedCount: 0,
        priorityBoost: 1,
        isMinimumViable: false,
        itemIds: [],
        minutes: mins,
        status: 'todo',
      });
      remaining = Math.max(0, remaining - mins);
    }

    if (dayTasks.length === 0) {
      dayTasks.push({
        date: d,
        type: 'revise',
        title: 'Consolidation & Spaced Review',
        trackKey: null,
        topicName: null,
        description: 'Clear your revision queue, review gotcha cards, and tidy weak-topic notes.',
        tip: 'Skim 10 saved one-line gotchas in 5 minutes.',
        whyToday: 'Buffer day to consolidate retention without burnout.',
        energySlot: 'light',
        missedCount: 0,
        priorityBoost: 1,
        isMinimumViable: true,
        itemIds: [],
        minutes: Math.min(effectiveCap, 25),
        status: 'todo',
      });
    }

    // Sort day tasks by energy slot relative to user's peakEnergy preference
    const slotRank: Record<'peak' | 'standard' | 'light', number> =
      wizard.peakEnergy === 'evening'
        ? { light: 0, standard: 1, peak: 2 }
        : wizard.peakEnergy === 'afternoon'
          ? { standard: 0, peak: 1, light: 2 }
          : { peak: 0, standard: 1, light: 2 };
    dayTasks.sort((a, b) => {
      if (wizard.revisionFirst && a.type === 'revise' && b.type !== 'revise') return -1;
      if (wizard.revisionFirst && b.type === 'revise' && a.type !== 'revise') return 1;
      return slotRank[a.energySlot] - slotRank[b.energySlot];
    });

    week.tasks.push(...dayTasks);
  }

  // Remove trailing empty weeks (e.g. rest-day-only tail)
  for (const [wn, wk] of [...weeksMap.entries()]) {
    if (wk.tasks.length === 0) weeksMap.delete(wn);
  }

  const finalEndDate = scheduledDates[scheduledDates.length - 1] ?? endDate;
  const extendedBeyondTarget = finalEndDate > endDate;

  const weeks = [...weeksMap.values()].map((w) => {
    const tops = [...(weekTopics.get(w.n) ?? new Set())];
    const solveN = w.tasks.filter((t) => t.type === 'solve').reduce((s, t) => s + t.itemIds.length, 0);
    const theoryN = w.tasks.filter((t) => t.type === 'theory').reduce((s, t) => s + t.itemIds.length, 0);
    w.focus = tops.length ? tops.slice(0, 4).join(' · ') : `Week ${w.n} — Consolidation & Recall`;
    const parts: string[] = [];
    if (solveN > 0) parts.push(`solve ${solveN} coding/SQL items`);
    if (theoryN > 0) parts.push(`cover ${theoryN} CS theory Qs`);
    if (w.tasks.some((t) => t.type === 'aptitude')) parts.push('stay sharp on aptitude');
    w.milestone = parts.length
      ? `Target: ${parts.join(', ')} at ${Math.round(fillFactor * 100)}% sustainable capacity while keeping revisions at zero.`
      : 'Clear pending revisions and polish key gotchas.';
    w.coachNote = crunchActive
      ? 'Crunch Mode: prioritize high-frequency Core patterns, revision backlog, and timed mocks.'
      : `Full-curriculum plan at ${Math.round(fillFactor * 100)}% capacity using your velocity EMA (prerequisites unlock dynamically).`;
    return w;
  });

  const includedNames = [...includedSet].map((k) => trackByKey.get(k)?.name ?? k);
  const totalTasks = weeks.reduce((s, w) => s + w.tasks.length, 0);
  const defaultSummary = `${weeks.length}-week ${crunchActive ? 'interview crunch' : wizard.strategy.replace('-', ' ')} roadmap for ${wizard.targetRole} covering 100% of selected items across ${includedNames.length} track(s) (${totalTasks} blocks) through ${finalEndDate}${extendedBeyondTarget ? ' (auto-extended from target date to fit full sheet)' : ''}.`;

  return {
    weeks,
    dates: scheduledDates,
    finalEndDate,
    extendedBeyondTarget,
    crunchActive,
    fillFactor,
    includedTrackKeys: [...includedSet],
    includedNames,
    defaultSummary,
    dueByDate,
    deps,
    remainingTrackKeys: new Set<string>(
      [...includedSet].filter((k) => eligibleItems.some((i) => i.trackKey === k && i.revisionStage === 0)),
    ),
  };
}

/* ============================================================================
 * L4.10 — SELF-CRITIQUE DETERMINISTIC CHECKLIST & REPAIR CLAMPER
 * Checklist:
 *  1. total minutes <= capacity * fillFactor (+5m grace) [unless full-deadline forced overflow]
 *  2. all due reviews scheduled (when revisionFirst)
 *  3. prerequisite order respected dynamically across scheduled days
 *  4. min 10 min per active track in Week 1 (where track has remaining items & spare room)
 * ============================================================================ */

function validateScheduleInvariants(
  weeks: CandidateWeek[],
  wizard: WizardInput,
  dueByDate: Map<string, any[]>,
  deps: TopicDependencyNode[],
): string[] {
  const violations: string[] = [];
  const fill = Math.max(0.5, Math.min(1, wizard.fillFactor ?? 0.75));
  const checkCap = (wizard.coverageMode ?? 'full-extend') !== 'full-deadline';

  // Dynamic prerequisite simulation across scheduled weeks
  const sim = new Map<string, { done: number; total: number; manuallyUnlocked: boolean }>();
  for (const d of deps) {
    sim.set(`${d.trackKey}::${d.name}`, {
      done: d.done,
      total: Math.max(1, d.total),
      manuallyUnlocked: d.manuallyUnlocked,
    });
  }

  for (const w of weeks) {
    const byDate = new Map<string, CandidateTask[]>();

    for (const t of w.tasks) {
      const arr = byDate.get(t.date) ?? [];
      arr.push(t);
      byDate.set(t.date, arr);

      if (t.type === 'solve' && t.trackKey && t.topicName) {
        const key = `${t.trackKey}::${t.topicName}`;
        const cur = sim.get(key);
        if (cur) cur.done += t.itemIds.length;
      }
    }

    for (const [d, tasks] of byDate.entries()) {
      if (checkCap) {
        const rawCap = Math.round((isWeekendISO(d) ? wizard.hoursWeekend : wizard.hoursWeekday) * 60);
        const maxAllowed = Math.max(30, Math.round(rawCap * fill)) + 5;
        const total = tasks.reduce((s, t) => s + t.minutes, 0);
        if (total > maxAllowed) {
          violations.push(`${d}: ${total}m exceeds ${Math.round(fill * 100)}% capacity (${maxAllowed - 5}m)`);
        }
      }
      const due = dueByDate.get(d) ?? [];
      if (wizard.revisionFirst && due.length > 0 && !tasks.some((t) => t.type === 'revise')) {
        violations.push(`${d}: ${due.length} due review(s) not scheduled`);
      }
    }
  }
  return violations.slice(0, 8);
}

function clampScheduleDeterministically(weeks: CandidateWeek[], wizard: WizardInput): CandidateWeek[] {
  const fill = Math.max(0.5, Math.min(1, wizard.fillFactor ?? 0.75));
  return weeks.map((w) => {
    const byDate = new Map<string, CandidateTask[]>();
    for (const t of w.tasks) {
      const arr = byDate.get(t.date) ?? [];
      arr.push({ ...t });
      byDate.set(t.date, arr);
    }
    const clampedTasks: CandidateTask[] = [];
    for (const [d, tasks] of byDate.entries()) {
      const rawCap = Math.round((isWeekendISO(d) ? wizard.hoursWeekend : wizard.hoursWeekday) * 60);
      const cap = Math.max(30, Math.round(rawCap * fill));
      let running = 0;
      for (const t of tasks) {
        if (running >= cap) break;
        const allowed = Math.min(t.minutes, cap - running);
        if (allowed >= 10) {
          clampedTasks.push({ ...t, minutes: allowed });
          running += allowed;
        }
      }
    }
    return { ...w, tasks: clampedTasks };
  });
}

/* ============================================================================
 * L4.8 STAGE 2 — TACTICAL LLM (temp 0.2) + SELF-CRITIQUE REPAIR LOOP
 * ============================================================================ */

async function runStage2TacticalLlm(params: {
  weeks: CandidateWeek[];
  wizard: WizardInput;
  strategyRationale: string;
  focusTopics: string[];
  dueByDate: Map<string, any[]>;
  deps: TopicDependencyNode[];
  defaultSummary: string;
}) {
  let finalWeeks = params.weeks;
  let summary = params.defaultSummary;
  let usedAi = false;
  let usedModel = 'deterministic';
  let retries = 0;
  let clamped = false;

  if (aiEnabled()) {
    try {
      const model = await getModel();
      const client = getAiClient();

      // Send ONLY compact skeleton (first 12 weeks + Week 1 tasks; zero raw problem lists!)
      const weekOutlines = params.weeks.slice(0, 12).map((w) => ({
        n: w.n,
        topics: [...new Set(w.tasks.map((t) => t.topicName).filter(Boolean))].slice(0, 5),
        totalMin: w.tasks.reduce((s, t) => s + t.minutes, 0),
        revisions: w.tasks.filter((t) => t.type === 'revise').length,
      }));
      const tacticalTasks = (params.weeks[0]?.tasks ?? []).slice(0, 18).map((t, idx) => ({
        key: `w1_${idx}`,
        date: t.date,
        type: t.type,
        track: t.trackKey,
        topic: t.topicName,
        slot: t.energySlot,
        min: t.minutes,
        boost: t.priorityBoost > 1 ? t.priorityBoost : undefined,
      }));

      const sys = `You are PrepPilot Tactical Coach. Given a deterministic 7-day study skeleton and weekly strategy, return ONLY valid JSON:
{
  "summary": "2-sentence crisp plan summary",
  "weeks": [{ "n": 1, "focus": "Short weekly theme", "milestone": "Concrete measurable milestone", "coachNote": "1 concise tactical note" }],
  "taskNotes": [{ "key": "w1_0", "orderHint": 0, "whyToday": "Short 1-line reason why this session is scheduled today (<=140 chars)", "tip": "1 crisp tactical tip (<=150 chars)" }]
}
Do NOT change minutes or add/drop tasks. Keep tone practical and direct — no hype.`;

      const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
        { role: 'system', content: sys },
        {
          role: 'user',
          content: JSON.stringify({
            role: params.wizard.targetRole,
            peakEnergy: params.wizard.peakEnergy,
            strategyRationale: params.strategyRationale,
            focusTopics: params.focusTopics,
            weeks: weekOutlines,
            next7Days: tacticalTasks,
          }),
        },
      ];

      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await client.chat.completions.create({
          model,
          temperature: 0.2,
          max_tokens: 2000,
          response_format: { type: 'json_object' },
          messages,
        });
        const raw = res.choices[0]?.message?.content ?? '';
        let parsedJson: unknown;
        try {
          parsedJson = extractJsonObject(raw);
        } catch {
          if (attempt === 0) {
            retries++;
            messages.push({ role: 'assistant', content: raw });
            messages.push({ role: 'user', content: 'Return ONLY valid JSON.' });
            continue;
          }
          break;
        }
        const validated = stage2TacticalSchema.safeParse(parsedJson);
        if (!validated.success) {
          if (attempt === 0) {
            retries++;
            messages.push({ role: 'assistant', content: raw });
            messages.push({ role: 'user', content: 'Fix JSON schema errors and return ONLY JSON.' });
            continue;
          }
          break;
        }

        const weekMap = new Map(validated.data.weeks.map((w) => [w.n, w]));
        const noteMap = new Map(validated.data.taskNotes.map((t) => [t.key, t]));
        const candidateWeeks = params.weeks.map((w) => {
          const aiW = weekMap.get(w.n);
          const mergedTasks = w.tasks.map((t, idx) => {
            const aiT = w.n === 1 ? noteMap.get(`w1_${idx}`) : undefined;
            return {
              ...t,
              whyToday: aiT?.whyToday?.trim() || t.whyToday,
              tip: aiT?.tip?.trim() || t.tip,
              _ord: aiT?.orderHint ?? idx,
            };
          });
          // Preserve date grouping; within each date optionally apply LLM's orderHint while keeping revisions first
          const byDate = new Map<string, typeof mergedTasks>();
          for (const t of mergedTasks) {
            const arr = byDate.get(t.date) ?? [];
            arr.push(t);
            byDate.set(t.date, arr);
          }
          const ordered: CandidateTask[] = [];
          for (const arr of byDate.values()) {
            arr.sort((a, b) => {
              if (params.wizard.revisionFirst && a.type === 'revise' && b.type !== 'revise') return -1;
              if (params.wizard.revisionFirst && b.type === 'revise' && a.type !== 'revise') return 1;
              return a._ord - b._ord;
            });
            for (const { _ord: _drop, ...clean } of arr) ordered.push(clean);
          }

          return {
            ...w,
            focus: aiW?.focus || w.focus,
            milestone: aiW?.milestone || w.milestone,
            coachNote: aiW?.coachNote || w.coachNote,
            tasks: ordered,
          };
        });

        // L4.10 Self-Critique Checklist verification
        const violations = validateScheduleInvariants(
          candidateWeeks,
          params.wizard,
          params.dueByDate,
          params.deps,
        );
        if (violations.length > 0 && attempt === 0) {
          retries++;
          messages.push({ role: 'assistant', content: raw });
          messages.push({
            role: 'user',
            content: `Self-critique found invariant issues: ${violations.join('; ')}. Adjust ordering/notes and return ONLY valid JSON.`,
          });
          continue;
        }

        summary = validated.data.summary;
        finalWeeks = candidateWeeks;
        usedAi = true;
        usedModel = model;
        break;
      }
    } catch (err) {
      console.error('[PrepDeck Stage 2 Tactical LLM failed]', (err as Error)?.message ?? err);
    }
  }

  // Final deterministic invariant check + clamp guarantee
  let finalViolations = validateScheduleInvariants(
    finalWeeks,
    params.wizard,
    params.dueByDate,
    params.deps,
  );
  if (finalViolations.some((v) => v.includes('exceeds'))) {
    finalWeeks = clampScheduleDeterministically(finalWeeks, params.wizard);
    clamped = true;
    finalViolations = validateScheduleInvariants(
      finalWeeks,
      params.wizard,
      params.dueByDate,
      params.deps,
    );
  }

  return {
    weeks: finalWeeks,
    summary,
    usedAi,
    usedModel,
    critiqueChecks: {
      passed: finalViolations.length === 0,
      retries,
      clamped,
      violations: finalViolations,
    },
  };
}

/* ============================================================================
 * PUBLIC: GENERATE STUDY PLAN (Full L2 + L3 + L4 pipeline)
 * ============================================================================ */

export async function generateStudyPlan(rawWizard: unknown) {
  const wizard = wizardSchema.parse(rawWizard);
  const today = await getToday();
  if (diffDaysISO(today, wizard.targetDate) <= 0) {
    throw badRequest('Target date must be after today.');
  }

  // Persist user's energy/crunch/fill preferences in PlanOverride
  await PlanOverride.updateOne(
    { singleton: 'overrides' },
    {
      $set: {
        peakEnergy: wizard.peakEnergy,
        crunchMode: wizard.crunchMode,
        interviewDate: wizard.interviewDate ?? null,
        fillFactor: wizard.fillFactor,
      },
    },
    { upsert: true },
  );

  const start = addDaysISO(today, 1);
  const maxEnd = addDaysISO(today, 365);
  const end = diffDaysISO(wizard.targetDate, maxEnd) < 0 ? maxEnd : wizard.targetDate;
  const daysToTarget = Math.max(1, diffDaysISO(today, wizard.targetDate));

  const allTracks = await Track.find().sort({ order: 1 }).lean();
  const includedKeys =
    wizard.includedTracks && wizard.includedTracks.length > 0
      ? wizard.includedTracks.filter((k) => allTracks.some((t) => t.key === k))
      : allTracks.map((t) => t.key);

  const [vel, deps, weaknessMap, streaks, adherence] = await Promise.all([
    getVelocityMap(),
    getDependencyGraph(),
    getTopicWeaknessMap(daysToTarget),
    computeStreaks(today),
    getAdherenceReport(14),
  ]);

  const compressedStats = await buildCompressedTrackStats(includedKeys, today, vel, weaknessMap, deps);
  const daysToInterview = wizard.interviewDate ? diffDaysISO(today, wizard.interviewDate) : null;
  const crunchActive = Boolean(
    wizard.crunchMode ||
      wizard.strategy === 'interview-crunch' ||
      (daysToInterview !== null && daysToInterview >= 0 && daysToInterview <= 14),
  );

  // L4 Stage 1 — Strategy LLM (temp 0.3, compressed ~40-token track blocks)
  const stage1 = await runStage1StrategyLlm({
    wizard,
    today,
    crunchActive,
    trackStats: compressedStats,
    streak: streaks.currentStreak,
    adherencePct: adherence.overallAdherencePct,
  });

  // L2 + L3 Deterministic Core
  const det = await buildDeterministicSchedule({
    wizard,
    today,
    startDate: start,
    endDate: end,
    vel,
    deps,
    weaknessMap,
    weightOverrides: stage1.trackWeightOverrides,
  });

  // L4 Stage 2 — Tactical LLM (temp 0.2) + Self-Critique Repair Loop
  const stage2 = await runStage2TacticalLlm({
    weeks: det.weeks,
    wizard,
    strategyRationale: stage1.rationale,
    focusTopics: stage1.focusTopics,
    dueByDate: det.dueByDate,
    deps: det.deps,
    defaultSummary: det.defaultSummary,
  });

  const latestPrev = await StudyPlan.findOne().sort({ version: -1 }).select('version').lean();
  const nextVersion = (latestPrev?.version ?? 0) + 1;
  await StudyPlan.updateMany({ status: 'active' }, { $set: { status: 'archived' } });

  const usedAi = stage1.usedAi || stage2.usedAi;
  const plan = await StudyPlan.create({
    version: nextVersion,
    status: 'active',
    generatedAt: new Date(),
    model: stage2.usedAi ? stage2.usedModel : stage1.usedAi ? stage1.model : 'deterministic',
    source: usedAi ? 'ai' : 'deterministic',
    summary: stage2.summary,
    strategyRationale: stage1.rationale,
    weightOverrides: stage1.trackWeightOverrides,
    critiqueChecks: stage2.critiqueChecks,
    note: aiEnabled()
      ? ''
      : 'Generated with deterministic L2/L3 engine (add NEBIUS_API_KEY in server/.env for Two-Stage AI coaching).',
    wizard: {
      ...wizard,
      includedTracks: det.includedTrackKeys,
    },
    weeks: stage2.weeks.map((w) => ({
      n: w.n,
      focus: w.focus,
      milestone: w.milestone,
      coachNote: w.coachNote,
      tasks: w.tasks.map((t) => ({
        ...t,
        itemIds: t.itemIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)),
      })),
    })),
  });

  return hydratePlan(plan);
}

/* ============================================================================
 * L2.3 — ROLLING-HORIZON REPLAN (Freezes past history, boosts missed x1.5,
 * moves >=3-day misses to explicit Backlog Triage, regenerates next 7 days!)
 * POST /api/plan/replan
 * ============================================================================ */

export async function replanRollingHorizon(opts: { crunchMode?: boolean; interviewDate?: string | null } = {}) {
  const plan = await StudyPlan.findOne({ status: 'active' }).sort({ generatedAt: -1 });
  if (!plan) throw notFound('No active study plan to replan. Create one first.');

  const today = await getToday();
  const horizonEnd = addDaysISO(today, 6); // 7-day rolling horizon: today .. today+6

  const overrides = await getPlanOverrides();
  const existingBacklogIds = new Set((overrides.backlogItems ?? []).map((b: any) => String(b.itemId)));

  // 1. Freeze past days (< today), detect missed tasks from past days
  const frozenPastTasks: CandidateTask[] = [];
  const futureBeyondHorizonTasks: CandidateTask[] = [];
  const boostedItemIds = new Map<string, { missedCount: number; boost: number }>();
  const newBacklogEntries: any[] = [];
  const doneItemIds = new Set<string>();
  let boostedCount = 0;

  for (const w of plan.weeks) {
    for (const t of w.tasks) {
      const obj = t.toObject() as any;
      const cleanTask: CandidateTask = {
        date: obj.date,
        type: obj.type,
        title: obj.title ?? '',
        trackKey: obj.trackKey ?? null,
        topicName: obj.topicName ?? null,
        description: obj.description,
        tip: obj.tip ?? '',
        whyToday: obj.whyToday ?? '',
        energySlot: obj.energySlot ?? 'standard',
        missedCount: obj.missedCount ?? 0,
        priorityBoost: obj.priorityBoost ?? 1,
        isMinimumViable: Boolean(obj.isMinimumViable),
        itemIds: (obj.itemIds ?? []).map(String),
        minutes: obj.minutes ?? 0,
        status: obj.status,
      };

      if (cleanTask.status === 'done') {
        for (const id of cleanTask.itemIds) doneItemIds.add(id);
      }

      if (cleanTask.date < today) {
        // Past history stays frozen!
        if (cleanTask.status === 'todo') {
          const nextMissed = cleanTask.missedCount + 1;
          cleanTask.missedCount = nextMissed;
          cleanTask.status = 'rolled';
          if (nextMissed >= 3) {
            // Move into explicit Backlog Triage (prevents infinite guilt pile!)
            for (const iid of cleanTask.itemIds) {
              if (!existingBacklogIds.has(iid) && Types.ObjectId.isValid(iid)) {
                existingBacklogIds.add(iid);
                newBacklogEntries.push({
                  itemId: new Types.ObjectId(iid),
                  title: cleanTask.title || cleanTask.topicName || 'Missed item',
                  trackKey: cleanTask.trackKey ?? 'dsa-a2z',
                  topicName: cleanTask.topicName ?? null,
                  missedDays: nextMissed,
                  addedAt: today,
                });
              }
            }
          } else {
            // Priority boost x1.5 for missed items (< 3 days)
            for (const iid of cleanTask.itemIds) {
              boostedItemIds.set(iid, { missedCount: nextMissed, boost: 1.5 });
              boostedCount++;
            }
          }
        }
        frozenPastTasks.push(cleanTask);
      } else if (cleanTask.date > horizonEnd) {
        futureBeyondHorizonTasks.push(cleanTask);
      }
      // Tasks in [today .. horizonEnd] that are already 'done' are preserved too!
      else if (cleanTask.status === 'done') {
        frozenPastTasks.push(cleanTask);
      }
    }
  }

  if (newBacklogEntries.length > 0) {
    // Hydrate real titles for backlog items
    const ids = newBacklogEntries.map((b) => b.itemId);
    const docs = await Item.find({ _id: { $in: ids } }).select('title trackKey').lean();
    const titleMap = new Map(docs.map((d) => [String(d._id), d.title]));
    for (const b of newBacklogEntries) {
      b.title = titleMap.get(String(b.itemId)) ?? b.title;
    }
    await PlanOverride.updateOne(
      { singleton: 'overrides' },
      { $push: { backlogItems: { $each: newBacklogEntries } } },
      { upsert: true },
    );
  }

  // Merge wizard with latest overrides (e.g. crunch mode toggle)
  const wizObj = (plan.wizard as any)?.toObject ? (plan.wizard as any).toObject() : plan.wizard;
  const wizard = wizardSchema.parse({
    ...wizObj,
    targetDate:
      wizObj?.targetDate && diffDaysISO(today, wizObj.targetDate) > 0
        ? wizObj.targetDate
        : addDaysISO(today, 30),
    crunchMode: opts.crunchMode !== undefined ? opts.crunchMode : (overrides.crunchMode ?? wizObj?.crunchMode ?? false),
    interviewDate:
      opts.interviewDate !== undefined
        ? opts.interviewDate
        : (overrides.interviewDate ?? wizObj?.interviewDate ?? null),
    peakEnergy: overrides.peakEnergy ?? wizObj?.peakEnergy ?? 'morning',
    fillFactor: overrides.fillFactor ?? wizObj?.fillFactor ?? 0.75,
  });

  const daysToTarget = Math.max(1, diffDaysISO(today, wizard.targetDate));
  const [vel, deps, weaknessMap] = await Promise.all([
    getVelocityMap(),
    getDependencyGraph(),
    getTopicWeaknessMap(daysToTarget),
  ]);

  // Regenerate ONLY the next 7 days (rolling horizon)
  const det = await buildDeterministicSchedule({
    wizard,
    today,
    startDate: today,
    endDate: horizonEnd,
    fixedWindow: true,
    vel,
    deps,
    weaknessMap,
    weightOverrides: (plan.weightOverrides as Record<string, number>) ?? {},
    boostedItemIds,
    excludeItemIds: doneItemIds,
  });

  // Stage 2 Tactical LLM on the refreshed 7-day rolling skeleton
  const stage2 = await runStage2TacticalLlm({
    weeks: det.weeks,
    wizard,
    strategyRationale: plan.strategyRationale ?? '',
    focusTopics: [],
    dueByDate: det.dueByDate,
    deps: det.deps,
    defaultSummary: plan.summary || det.defaultSummary,
  });

  // Recombine: frozen past + refreshed 7-day horizon + untouched beyond-horizon tasks, grouped cleanly into 7-day weeks
  const allTasks: CandidateTask[] = [
    ...frozenPastTasks,
    ...stage2.weeks.flatMap((w) => w.tasks),
    ...futureBeyondHorizonTasks,
  ].sort((a, b) => a.date.localeCompare(b.date));

  const firstDate = allTasks[0]?.date ?? today;
  const weekBuckets = new Map<number, CandidateTask[]>();
  for (const t of allTasks) {
    const wn = Math.max(1, Math.floor(diffDaysISO(firstDate, t.date) / 7) + 1);
    const arr = weekBuckets.get(wn) ?? [];
    arr.push(t);
    weekBuckets.set(wn, arr);
  }

  const oldWeekMeta = new Map((plan.weeks ?? []).map((w: any) => [w.n as number, w]));
  const rebuiltWeeks = [...weekBuckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([n, tasks]) => {
      const prev = oldWeekMeta.get(n);
      const isRefreshedWeek = tasks.some((t) => t.date >= today && t.date <= horizonEnd);
      const freshMeta = stage2.weeks[0];
      return {
        n,
        focus: isRefreshedWeek && freshMeta?.focus ? freshMeta.focus : (prev?.focus ?? `Week ${n}`),
        milestone: isRefreshedWeek && freshMeta?.milestone ? freshMeta.milestone : (prev?.milestone ?? ''),
        coachNote: isRefreshedWeek && freshMeta?.coachNote ? freshMeta.coachNote : (prev?.coachNote ?? ''),
        tasks: tasks.map((t) => ({
          ...t,
          itemIds: t.itemIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)),
        })),
      };
    });

  plan.version = (plan.version ?? 1) + 1;
  plan.lastReplannedAt = new Date();
  plan.summary = stage2.summary || plan.summary;
  plan.critiqueChecks = stage2.critiqueChecks as any;
  plan.wizard = { ...(plan.wizard as any), ...wizard };
  plan.weeks = rebuiltWeeks as any;
  await plan.save();

  await PlanOverride.updateOne(
    { singleton: 'overrides' },
    { $set: { lastAutoReplanDate: today } },
    { upsert: true },
  );

  return {
    plan: await hydratePlan(plan),
    replanMeta: {
      horizon: { from: today, to: horizonEnd },
      frozenPastTasks: frozenPastTasks.length,
      boostedItems: boostedCount,
      movedToBacklog: newBacklogEntries.length,
      critiqueChecks: stage2.critiqueChecks,
    },
  };
}

/** Explicit user triage for an item that rolled into Backlog (>=3 missed days). */
export async function triageBacklogItem(itemId: string, action: 'reschedule' | 'drop') {
  if (!Types.ObjectId.isValid(itemId)) throw badRequest('Invalid item id');
  const overrides = await getPlanOverrides();
  const entry = (overrides.backlogItems ?? []).find((b: any) => String(b.itemId) === itemId);

  await PlanOverride.updateOne(
    { singleton: 'overrides' },
    { $pull: { backlogItems: { itemId: new Types.ObjectId(itemId) } } },
  );

  if (action === 'reschedule' && entry) {
    const plan = await StudyPlan.findOne({ status: 'active' }).sort({ generatedAt: -1 });
    if (plan && plan.weeks.length > 0) {
      const today = await getToday();
      const targetWeek =
        plan.weeks.find((w) => w.tasks.some((t) => t.date >= today)) ?? plan.weeks[plan.weeks.length - 1];
      targetWeek.tasks.push({
        date: today,
        type: 'solve',
        title: `Backlog · ${entry.title}`,
        trackKey: entry.trackKey,
        topicName: entry.topicName ?? null,
        description: `Explicitly rescued from backlog: ${entry.title}.`,
        tip: 'Keep a 25m cap — if stuck after 15m, check the pattern and log a gotcha.',
        whyToday: 'Rescheduled by you from the backlog triage list.',
        energySlot: 'peak',
        missedCount: 0,
        priorityBoost: 1.5,
        isMinimumViable: false,
        itemIds: [new Types.ObjectId(itemId)],
        minutes: 25,
        status: 'todo',
      } as any);
      await plan.save();
    }
  }

  return getPlanOverrides();
}

/* ============================================================================
 * EXISTING TASK MUTATIONS (preserved + wired to TimeLog adherence)
 * ============================================================================ */

export async function updatePlanTaskStatus(taskId: string, status: 'todo' | 'done' | 'skipped' | 'rolled') {
  if (!Types.ObjectId.isValid(taskId)) throw badRequest('Invalid task id');
  const plan = await StudyPlan.findOne({ status: 'active', 'weeks.tasks._id': taskId });
  if (!plan) throw notFound('Task not found in active plan');

  let updatedTask: any = null;
  let prevStatus = '';
  for (const w of plan.weeks) {
    const t = w.tasks.id(taskId);
    if (t) {
      prevStatus = t.status;
      t.status = status;
      updatedTask = t;
      break;
    }
  }
  if (!updatedTask) throw notFound('Task not found');
  await plan.save();

  const itemIds: string[] = (updatedTask.itemIds ?? []).map(String).filter((id: string) => Types.ObjectId.isValid(id));
  const today = await getToday();

  // Direction 1: Ticking a plan task as DONE automatically ticks/solves/reviews its items across Sheets,
  // Revision Queue, Dashboard, Stats, and any other plan task referencing the same items!
  if (prevStatus !== 'done' && status === 'done') {
    let syncedItems = 0;

    if (itemIds.length > 0) {
      const docs = await Item.find({ _id: { $in: itemIds } }).lean();
      const docById = new Map(docs.map((d) => [String(d._id), d]));

      for (const id of itemIds) {
        const it = docById.get(id);
        if (!it) continue;

        if (updatedTask.type === 'solve' || updatedTask.type === 'theory') {
          if (it.revisionStage === 0) {
            await solveItem(id, today, { skipPlanSync: true }).catch(() => {});
            syncedItems++;
          }
        } else if (updatedTask.type === 'revise') {
          if (it.revisionStage >= 1 && it.revisionStage <= 3) {
            await reviewItem(id, 'remembered', today, { skipPlanSync: true }).catch(() => {});
            syncedItems++;
          } else if (it.revisionStage === 0) {
            await solveItem(id, today, { skipPlanSync: true }).catch(() => {});
            syncedItems++;
          }
        } else if (updatedTask.type === 'aptitude') {
          if (it.kind === 'aptitude-topic') {
            const m = String(updatedTask.description ?? '').match(/\b(\d+)\b/);
            const cnt = m ? Math.max(1, Math.min(50, Number(m[1]))) : 10;
            const practiced = await practiceItem(id, cnt, today, { skipPlanSync: true }).catch(() => null);
            if (
              practiced &&
              practiced.revisionStage === 0 &&
              (practiced.practicedCount ?? 0) >= (practiced.targetCount ?? 20)
            ) {
              await solveItem(id, today, { skipPlanSync: true }).catch(() => {});
            }
            syncedItems++;
          } else if (it.revisionStage === 0) {
            await solveItem(id, today, { skipPlanSync: true }).catch(() => {});
            syncedItems++;
          }
        }
      }

      // Sync any other plan tasks referencing these same items
      await syncActivePlanForItems(itemIds, today).catch(() => {});
    } else {
      // Tasks without linked items (e.g. mock / general recall) still count toward today's activity
      if (updatedTask.type === 'solve' || updatedTask.type === 'theory') await dayInc(today, 'solved', 1);
      else if (updatedTask.type === 'revise') await dayInc(today, 'reviewed', 1);
      else if (updatedTask.type === 'aptitude') await dayInc(today, 'practiced', 1);
    }

    // Log planned duration into TimeLog for adherence & velocity EMA tracking
    if (updatedTask.minutes > 0) {
      await recordTimeLog({
        date: today,
        itemId: itemIds[0] ?? null,
        trackKey: updatedTask.trackKey ?? 'dsa-a2z',
        kind: updatedTask.type === 'mock' ? 'focus' : updatedTask.type,
        minutes: updatedTask.minutes,
        note: `Completed plan task (${syncedItems} synced): ${updatedTask.title || updatedTask.description.slice(0, 40)}`,
      }).catch(() => {});
    }
  } else if (prevStatus === 'done' && status === 'todo' && itemIds.length > 0) {
    // Unticking a solve/theory task back to todo cleanly unticks freshly solved R1 items in Sheets too
    if (updatedTask.type === 'solve' || updatedTask.type === 'theory') {
      const docs = await Item.find({ _id: { $in: itemIds } }).lean();
      for (const it of docs) {
        if (it.revisionStage === 1 && (it.solveCount ?? 0) <= 1) {
          await unsolveItem(String(it._id), today, { skipPlanSync: true }).catch(() => {});
        }
      }
      await syncActivePlanForItems(itemIds, today).catch(() => {});
    }
  }

  return {
    ...updatedTask.toObject(),
    _id: String(updatedTask._id),
    itemIds,
  };
}

export async function deletePlanTask(taskId: string) {
  if (!Types.ObjectId.isValid(taskId)) throw badRequest('Invalid task id');
  const plan = await StudyPlan.findOne({ status: 'active', 'weeks.tasks._id': taskId });
  if (!plan) throw notFound('Task not found in active plan');

  let removed = false;
  for (const w of plan.weeks) {
    const t = w.tasks.id(taskId);
    if (t) {
      t.deleteOne();
      removed = true;
      break;
    }
  }
  if (!removed) throw notFound('Task not found');
  await plan.save();
  return hydratePlan(plan);
}

function nextNonRestDay(fromDate: string, restDay: number | null): string {
  let d = addDaysISO(fromDate, 1);
  for (let i = 0; i < 7; i++) {
    if (restDay === null || weekdayISO(d) !== restDay) return d;
    d = addDaysISO(d, 1);
  }
  return d;
}

export async function rollSingleTask(taskId: string) {
  if (!Types.ObjectId.isValid(taskId)) throw badRequest('Invalid task id');
  const plan = await StudyPlan.findOne({ status: 'active', 'weeks.tasks._id': taskId });
  if (!plan) throw notFound('Task not found in active plan');

  const restDay = plan.wizard?.restDay ?? null;
  let targetTask: any = null;
  let sourceWeek: any = null;
  for (const w of plan.weeks) {
    const t = w.tasks.id(taskId);
    if (t) {
      targetTask = t;
      sourceWeek = w;
      break;
    }
  }
  if (!targetTask || !sourceWeek) throw notFound('Task not found');

  const toDate = nextNonRestDay(targetTask.date, restDay);
  const nextMissed = (targetTask.missedCount ?? 0) + 1;
  targetTask.status = 'rolled';

  // If rolled 3+ times, move to backlog instead of infinite rolling!
  if (nextMissed >= 3 && (targetTask.itemIds ?? []).length > 0) {
    const today = await getToday();
    const firstId = targetTask.itemIds[0];
    await PlanOverride.updateOne(
      { singleton: 'overrides' },
      {
        $push: {
          backlogItems: {
            itemId: firstId,
            title: targetTask.title || targetTask.description.slice(0, 60),
            trackKey: targetTask.trackKey ?? 'dsa-a2z',
            topicName: targetTask.topicName ?? null,
            missedDays: nextMissed,
            addedAt: today,
          },
        },
      },
      { upsert: true },
    );
    await plan.save();
    return hydratePlan(plan);
  }

  let destWeek = plan.weeks.find((w) => w.tasks.some((t) => t.date === toDate));
  if (!destWeek) destWeek = sourceWeek;
  destWeek!.tasks.push({
    date: toDate,
    type: targetTask.type,
    title: targetTask.title,
    trackKey: targetTask.trackKey,
    topicName: targetTask.topicName,
    description: targetTask.description,
    tip: targetTask.tip,
    whyToday: `Priority boosted ×1.5 after being rolled over (${nextMissed}/3 before backlog).`,
    energySlot: targetTask.energySlot ?? 'standard',
    missedCount: nextMissed,
    priorityBoost: 1.5,
    isMinimumViable: false,
    itemIds: targetTask.itemIds,
    minutes: targetTask.minutes,
    status: 'todo',
  } as any);

  await plan.save();
  return hydratePlan(plan);
}

export async function rollTodayTasks() {
  const today = await getToday();
  const plan = await StudyPlan.findOne({ status: 'active' }).sort({ generatedAt: -1 });
  if (!plan) return { rolled: 0, to: null };

  const restDay = plan.wizard?.restDay ?? null;
  const to = nextNonRestDay(today, restDay);
  let rolled = 0;

  let destWeek = plan.weeks.find((w) => w.tasks.some((t) => t.date === to));
  if (!destWeek) destWeek = plan.weeks[plan.weeks.length - 1];

  for (const w of plan.weeks) {
    for (const t of w.tasks) {
      if (t.date <= today && t.status === 'todo') {
        t.status = 'rolled';
        const nextMissed = (t.missedCount ?? 0) + 1;
        destWeek?.tasks.push({
          date: to,
          type: t.type,
          title: t.title,
          trackKey: t.trackKey,
          topicName: t.topicName,
          description: t.description,
          tip: t.tip,
          whyToday: `Priority boosted ×1.5 after rollover (${nextMissed}/3 before backlog).`,
          energySlot: t.energySlot ?? 'standard',
          missedCount: nextMissed,
          priorityBoost: 1.5,
          isMinimumViable: false,
          itemIds: t.itemIds,
          minutes: t.minutes,
          status: 'todo',
        } as any);
        rolled++;
      }
    }
  }
  if (rolled > 0) await plan.save();
  return { rolled, to };
}
