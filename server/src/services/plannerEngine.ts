import { Types } from 'mongoose';
import {
  DayLog,
  Item,
  PlanOverride,
  ReviewLog,
  StudyPlan,
  TimeLog,
  Topic,
  Track,
  VelocityStat,
} from '../models/index.js';
import { addDaysISO, diffDaysISO, isWeekendISO, rangeISO } from '../lib/date.js';
import { badRequest } from '../lib/errors.js';
import { getToday } from './settings.js';
import { dayInc } from './revision.js';

/* ============================================================================
 * L2.1 — PERSONAL VELOCITY MODEL (EMA per track & difficulty)
 * EMA[track][difficulty] = 0.7 * old + 0.3 * lastActual
 * ============================================================================ */

export type VelDifficulty = 'basic' | 'core' | 'pro' | 'default';

export const DEFAULT_MINUTES: Record<string, Record<VelDifficulty, number>> = {
  'dsa-a2z': { basic: 15, core: 25, pro: 42, default: 25 },
  'sql-50': { basic: 10, core: 18, pro: 30, default: 18 },
  os: { basic: 12, core: 15, pro: 20, default: 14 },
  dbms: { basic: 12, core: 15, pro: 20, default: 14 },
  cn: { basic: 12, core: 15, pro: 20, default: 14 },
  oops: { basic: 10, core: 14, pro: 18, default: 13 },
  'cs-os': { basic: 12, core: 15, pro: 20, default: 14 },
  'cs-dbms': { basic: 12, core: 15, pro: 20, default: 14 },
  'cs-cn': { basic: 12, core: 15, pro: 20, default: 14 },
  'cs-oops': { basic: 10, core: 14, pro: 18, default: 13 },
  'apt-quant': { basic: 8, core: 10, pro: 14, default: 10 },
  'apt-logical': { basic: 8, core: 10, pro: 14, default: 10 },
  'apt-verbal': { basic: 7, core: 9, pro: 12, default: 9 },
};

export function defaultMinutesFor(trackKey: string, difficulty?: string | null): number {
  const bucket = DEFAULT_MINUTES[trackKey] ?? { basic: 12, core: 20, pro: 32, default: 18 };
  const diff = (difficulty === 'basic' || difficulty === 'core' || difficulty === 'pro' ? difficulty : 'default') as VelDifficulty;
  return bucket[diff];
}

export type VelocityMap = Map<string, { emaMinutes: number; sampleCount: number; lastActual: number }>;

export function velKey(trackKey: string, difficulty?: string | null): string {
  const d = difficulty === 'basic' || difficulty === 'core' || difficulty === 'pro' ? difficulty : 'default';
  return `${trackKey}::${d}`;
}

export async function getVelocityMap(): Promise<VelocityMap> {
  const rows = await VelocityStat.find().lean();
  const map: VelocityMap = new Map();
  for (const r of rows) {
    map.set(velKey(r.trackKey, r.difficulty), {
      emaMinutes: r.emaMinutes,
      sampleCount: r.sampleCount,
      lastActual: r.lastActual,
    });
  }
  return map;
}

export function estimateSolveMinutes(
  vel: VelocityMap,
  trackKey: string,
  difficulty?: string | null,
): number {
  const exact = vel.get(velKey(trackKey, difficulty));
  if (exact && exact.sampleCount > 0) return Math.round(exact.emaMinutes);
  const fallback = vel.get(velKey(trackKey, 'default'));
  if (fallback && fallback.sampleCount > 0) return Math.round(fallback.emaMinutes);
  return defaultMinutesFor(trackKey, difficulty);
}

/** Review takes ~45% of solve EMA (clamped 6–25 min). */
export function estimateReviewMinutes(
  vel: VelocityMap,
  trackKey: string,
  difficulty?: string | null,
): number {
  const solve = estimateSolveMinutes(vel, trackKey, difficulty);
  return Math.max(6, Math.min(25, Math.round(solve * 0.45)));
}

/** Record an actual study duration and update EMA[track][difficulty] = 0.7 * old + 0.3 * actual. */
export async function recordTimeLog(params: {
  date?: string;
  itemId?: string | null;
  trackKey?: string;
  difficulty?: string | null;
  kind?: 'solve' | 'revise' | 'theory' | 'aptitude' | 'focus' | 'mvd';
  minutes: number;
  note?: string;
}) {
  const minutes = Math.max(1, Math.min(300, Math.round(params.minutes)));
  const date = params.date ?? (await getToday());
  let trackKey = params.trackKey ?? '';
  let diffRaw = params.difficulty ?? null;
  let itemObjId: Types.ObjectId | null = null;

  if (params.itemId && Types.ObjectId.isValid(params.itemId)) {
    const it = await Item.findById(params.itemId).select('trackKey difficulty').lean();
    if (it) {
      itemObjId = new Types.ObjectId(params.itemId);
      if (!trackKey) trackKey = it.trackKey;
      if (!diffRaw) diffRaw = it.difficulty ?? null;
    }
  }
  if (!trackKey) trackKey = 'dsa-a2z';
  const difficulty: VelDifficulty =
    diffRaw === 'basic' || diffRaw === 'core' || diffRaw === 'pro' ? diffRaw : 'default';
  const kind = params.kind ?? 'solve';

  const entry = await TimeLog.create({
    date,
    itemId: itemObjId,
    trackKey,
    difficulty,
    kind,
    minutes,
    note: params.note ?? '',
    at: new Date(),
  });

  // Update DayLog focusMinutes for adherence tracking (only when logged directly via /api/timelog or mvd)
  if (kind === 'solve' || kind === 'theory' || kind === 'aptitude' || kind === 'mvd') {
    await dayInc(date, 'focusMinutes', minutes);
  }

  // Only update solve-velocity EMA for solve/theory/aptitude/focus sessions (revisions are naturally shorter)
  let updatedEma: number | null = null;
  if (kind !== 'revise' && kind !== 'mvd') {
    const clampedActual = Math.max(4, Math.min(120, minutes));
    const existing = await VelocityStat.findOne({ trackKey, difficulty });
    const oldEma = existing ? existing.emaMinutes : defaultMinutesFor(trackKey, difficulty);
    const nextEma = Math.round((0.7 * oldEma + 0.3 * clampedActual) * 10) / 10;
    updatedEma = nextEma;
    await VelocityStat.updateOne(
      { trackKey, difficulty },
      {
        $set: { emaMinutes: nextEma, lastActual: clampedActual, updatedAt: new Date() },
        $inc: { sampleCount: 1 },
      },
      { upsert: true },
    );
  }

  return {
    log: { ...entry.toObject(), _id: String(entry._id), itemId: itemObjId ? String(itemObjId) : null },
    emaMinutes: updatedEma,
    trackKey,
    difficulty,
  };
}

export async function getVelocityReport() {
  const [stats, tracks] = await Promise.all([VelocityStat.find().lean(), Track.find().sort({ order: 1 }).lean()]);
  const nameMap = new Map(tracks.map((t) => [t.key, t.name]));
  const statMap = new Map(stats.map((s) => [velKey(s.trackKey, s.difficulty), s]));

  const rows: Array<{
    trackKey: string;
    trackName: string;
    difficulty: VelDifficulty;
    defaultMinutes: number;
    emaMinutes: number;
    sampleCount: number;
    lastActual: number | null;
    isPersonalized: boolean;
  }> = [];

  for (const t of tracks) {
    const diffs: VelDifficulty[] =
      t.key === 'dsa-a2z' || t.key === 'sql-50' ? ['basic', 'core', 'pro'] : ['default'];
    for (const d of diffs) {
      const s = statMap.get(velKey(t.key, d));
      const def = defaultMinutesFor(t.key, d);
      rows.push({
        trackKey: t.key,
        trackName: nameMap.get(t.key) ?? t.key,
        difficulty: d,
        defaultMinutes: def,
        emaMinutes: s ? Math.round(s.emaMinutes * 10) / 10 : def,
        sampleCount: s?.sampleCount ?? 0,
        lastActual: s?.lastActual ?? null,
        isPersonalized: Boolean(s && s.sampleCount > 0),
      });
    }
  }
  return rows;
}

/* ============================================================================
 * L3.4 — TOPIC DEPENDENCY GRAPH + MANUAL OVERRIDES
 * ============================================================================ */

/** Hard-coded prerequisite map (topic name -> required prerequisite topic names within the same track). */
export const TOPIC_PREREQS: Record<string, Record<string, string[]>> = {
  'dsa-a2z': {
    Arrays: ['Sorting'],
    'Binary Search': ['Arrays'],
    'Sliding Window / 2 Pointer': ['Arrays', 'Binary Search'],
    Recursion: ['Arrays'],
    'Linked-List': ['Recursion'],
    'Stack / Queues': ['Arrays'],
    'Binary Trees': ['Recursion', 'Linked-List'],
    'Binary Search Trees': ['Binary Trees'],
    Heaps: ['Binary Trees'],
    Graphs: ['Binary Trees'],
    'Dynamic Programming': ['Recursion', 'Graphs'],
    Tries: ['Binary Trees'],
    'Strings (Advanced Algo)': ['Strings (Basic and Medium)'],
  },
  'sql-50': {
    'Joins & Relationships': ['Filtering & Sorting'],
    'Aggregation & Grouping': ['Filtering & Sorting'],
    'Group Windows & Subqueries': ['Joins & Relationships', 'Aggregation & Grouping'],
    'Window Functions': ['Joins & Relationships', 'Aggregation & Grouping'],
    'Subqueries & Set Logic': ['Joins & Relationships'],
  },
};

export const UNLOCK_THRESHOLD = 0.6; // ≥ 60% completion unlocks dependent topics

export async function getPlanOverrides() {
  let doc = await PlanOverride.findOne({ singleton: 'overrides' }).lean();
  if (!doc) {
    const created = await PlanOverride.create({ singleton: 'overrides' });
    doc = created.toObject();
  }
  return doc;
}

export async function updatePlanOverrides(patch: {
  peakEnergy?: 'morning' | 'afternoon' | 'evening';
  crunchMode?: boolean;
  interviewDate?: string | null;
  fillFactor?: number;
}) {
  const $set: Record<string, unknown> = {};
  if (patch.peakEnergy !== undefined) $set.peakEnergy = patch.peakEnergy;
  if (patch.crunchMode !== undefined) $set.crunchMode = patch.crunchMode;
  if (patch.interviewDate !== undefined) $set.interviewDate = patch.interviewDate;
  if (patch.fillFactor !== undefined) $set.fillFactor = Math.max(0.5, Math.min(1, patch.fillFactor));
  await PlanOverride.updateOne({ singleton: 'overrides' }, { $set }, { upsert: true });
  return getPlanOverrides();
}

export async function toggleTopicUnlock(topicIdOrName: string, unlock: boolean) {
  if (!topicIdOrName.trim()) throw badRequest('topic is required');
  await getPlanOverrides();
  if (unlock) {
    await PlanOverride.updateOne(
      { singleton: 'overrides' },
      { $addToSet: { unlockedTopics: topicIdOrName.trim() } },
    );
  } else {
    await PlanOverride.updateOne(
      { singleton: 'overrides' },
      { $pull: { unlockedTopics: topicIdOrName.trim() } },
    );
  }
  return getDependencyGraph();
}

export interface TopicDependencyNode {
  topicId: string;
  trackKey: string;
  name: string;
  order: number;
  done: number;
  total: number;
  pct: number;
  prereqs: Array<{ name: string; pct: number; met: boolean }>;
  unlocked: boolean;
  manuallyUnlocked: boolean;
}

export async function getDependencyGraph(): Promise<TopicDependencyNode[]> {
  const [topics, counts, overrides] = await Promise.all([
    Topic.find({ trackKey: { $in: Object.keys(TOPIC_PREREQS) } })
      .sort({ trackKey: 1, order: 1 })
      .lean(),
    Item.aggregate([
      { $match: { trackKey: { $in: Object.keys(TOPIC_PREREQS) } } },
      {
        $group: {
          _id: '$topicId',
          total: { $sum: 1 },
          done: { $sum: { $cond: [{ $gte: ['$revisionStage', 1] }, 1, 0] } },
        },
      },
    ]),
    getPlanOverrides(),
  ]);

  const countMap = new Map<string, { done: number; total: number }>();
  for (const c of counts) countMap.set(String(c._id), { done: c.done, total: c.total });

  const unlockedSet = new Set<string>(overrides.unlockedTopics ?? []);
  const byTrackName = new Map<string, { topicId: string; done: number; total: number; pct: number }>();

  for (const t of topics) {
    const c = countMap.get(String(t._id)) ?? { done: 0, total: 0 };
    const pct = c.total > 0 ? Math.round((c.done / c.total) * 100) : 100;
    byTrackName.set(`${t.trackKey}::${t.name}`, { topicId: String(t._id), done: c.done, total: c.total, pct });
  }

  return topics.map((t) => {
    const tid = String(t._id);
    const stat = byTrackName.get(`${t.trackKey}::${t.name}`) ?? { done: 0, total: 0, pct: 0 };
    const reqNames = TOPIC_PREREQS[t.trackKey]?.[t.name] ?? [];
    const manuallyUnlocked = unlockedSet.has(tid) || unlockedSet.has(t.name);
    const prereqs = reqNames.map((rn) => {
      const pStat = byTrackName.get(`${t.trackKey}::${rn}`);
      const pPct = pStat?.pct ?? 100;
      const pManual = pStat ? unlockedSet.has(pStat.topicId) || unlockedSet.has(rn) : false;
      return {
        name: rn,
        pct: pPct,
        met: pPct >= UNLOCK_THRESHOLD * 100 || pManual,
      };
    });
    const unlocked = manuallyUnlocked || prereqs.every((p) => p.met);
    return {
      topicId: tid,
      trackKey: t.trackKey,
      name: t.name,
      order: t.order,
      done: stat.done,
      total: stat.total,
      pct: stat.pct,
      prereqs,
      unlocked,
      manuallyUnlocked,
    };
  });
}

/* ============================================================================
 * L3.5 — WEAKNESS-WEIGHTED ALLOCATION
 * topicWeight = baseWeight * (1 + forgotRate) * deadlineUrgency
 * ============================================================================ */

export interface TopicWeakness {
  topicId: string;
  topicName: string;
  trackKey: string;
  forgot: number;
  passed: number;
  totalReviews: number;
  forgotRate: number;
  weightMultiplier: number;
}

export async function getTopicWeaknessMap(daysToDeadline = 30): Promise<Map<string, TopicWeakness>> {
  const deadlineUrgency = daysToDeadline <= 14 ? 1.5 : daysToDeadline <= 30 ? 1.2 : 1.0;

  const [logs, topics] = await Promise.all([
    ReviewLog.aggregate([
      { $match: { action: { $in: ['REVIEW_FORGOT', 'REVIEW_REMEMBERED', 'REVIEW_FAST'] } } },
      {
        $lookup: {
          from: 'items',
          localField: 'itemId',
          foreignField: '_id',
          as: 'item',
        },
      },
      { $unwind: '$item' },
      { $match: { 'item.topicId': { $ne: null } } },
      {
        $group: {
          _id: '$item.topicId',
          trackKey: { $first: '$item.trackKey' },
          forgot: { $sum: { $cond: [{ $eq: ['$action', 'REVIEW_FORGOT'] }, 1, 0] } },
          passed: {
            $sum: {
              $cond: [{ $in: ['$action', ['REVIEW_REMEMBERED', 'REVIEW_FAST']] }, 1, 0],
            },
          },
        },
      },
    ]),
    Topic.find().select('name trackKey').lean(),
  ]);

  const topicNameMap = new Map(topics.map((t) => [String(t._id), t.name]));
  const map = new Map<string, TopicWeakness>();

  for (const r of logs) {
    const tid = String(r._id);
    const totalReviews = (r.forgot ?? 0) + (r.passed ?? 0);
    const forgotRate = totalReviews > 0 ? r.forgot / totalReviews : 0;
    const weightMultiplier = Math.round((1 + forgotRate) * deadlineUrgency * 100) / 100;
    map.set(tid, {
      topicId: tid,
      topicName: topicNameMap.get(tid) ?? 'Topic',
      trackKey: r.trackKey,
      forgot: r.forgot ?? 0,
      passed: r.passed ?? 0,
      totalReviews,
      forgotRate: Math.round(forgotRate * 100) / 100,
      weightMultiplier,
    });
  }
  return map;
}

/* ============================================================================
 * L2.2 — 14-DAY REVIEW-LOAD FORECASTER
 * reviewLoad(day) = Σ time_estimate(problem) for problems where nextDue == day
 * ============================================================================ */

export async function getReviewForecast(days = 14) {
  const today = await getToday();
  const clampedDays = Math.max(7, Math.min(30, days));
  const end = addDaysISO(today, clampedDays - 1);
  const dates = rangeISO(today, end);

  const [vel, activePlan, overrides, dueItems] = await Promise.all([
    getVelocityMap(),
    StudyPlan.findOne({ status: 'active' }).sort({ generatedAt: -1 }).lean(),
    getPlanOverrides(),
    Item.find({
      revisionStage: { $in: [1, 2, 3] },
      nextReviewAt: { $ne: null, $lte: end },
    })
      .select('title trackKey difficulty revisionStage nextReviewAt')
      .lean(),
  ]);

  const fillFactor = activePlan?.wizard?.fillFactor ?? overrides.fillFactor ?? 0.75;
  const weekdayCap = Math.round((activePlan?.wizard?.hoursWeekday ?? 3) * 60 * fillFactor);
  const weekendCap = Math.round((activePlan?.wizard?.hoursWeekend ?? 5) * 60 * fillFactor);

  const byDay = new Map<string, typeof dueItems>();
  for (const d of dates) byDay.set(d, []);

  for (const it of dueItems) {
    const key = it.nextReviewAt && it.nextReviewAt < today ? today : (it.nextReviewAt ?? today);
    const arr = byDay.get(key);
    if (arr) arr.push(it);
  }

  let peakDay: { date: string; count: number; minutes: number } | null = null;

  const forecast = dates.map((d) => {
    const items = byDay.get(d) ?? [];
    const reviewMinutes = items.reduce(
      (sum, it) => sum + estimateReviewMinutes(vel, it.trackKey, it.difficulty),
      0,
    );
    const effectiveCap = isWeekendISO(d) ? weekendCap : weekdayCap;
    const sharePct = effectiveCap > 0 ? Math.round((reviewMinutes / effectiveCap) * 100) : 0;
    const pressure: 'low' | 'moderate' | 'heavy' =
      items.length >= 12 || sharePct >= 60 ? 'heavy' : items.length >= 6 || sharePct >= 35 ? 'moderate' : 'low';

    if (!peakDay || reviewMinutes > peakDay.minutes) {
      peakDay = { date: d, count: items.length, minutes: reviewMinutes };
    }

    return {
      date: d,
      count: items.length,
      reviewMinutes,
      effectiveCapacityMinutes: effectiveCap,
      newLearningMinutes: Math.max(0, effectiveCap - reviewMinutes),
      sharePct,
      pressure,
      overdueIncluded: d === today ? items.filter((i) => i.nextReviewAt && i.nextReviewAt < today).length : 0,
      sampleTitles: items.slice(0, 4).map((i) => i.title),
    };
  });

  const totalDue = forecast.reduce((s, f) => s + f.count, 0);
  const totalMinutes = forecast.reduce((s, f) => s + f.reviewMinutes, 0);
  const heavyDays = forecast.filter((f) => f.pressure === 'heavy');

  return {
    today,
    days: clampedDays,
    totalDue,
    totalMinutes,
    peakDay,
    heavyDaysCount: heavyDays.length,
    warning:
      heavyDays.length > 0
        ? `${heavyDays[0].date} has ${heavyDays[0].count} due reviews (~${heavyDays[0].reviewMinutes}m, ${heavyDays[0].sharePct}% of capacity). Revisions will be scheduled first.`
        : null,
    forecast,
  };
}

/* ============================================================================
 * L2.3 — ADHERENCE TRACKING (plannedMinutes vs actualMinutes per day)
 * ============================================================================ */

export async function getAdherenceReport(days = 14) {
  const today = await getToday();
  const start = addDaysISO(today, -(days - 1));
  const dates = rangeISO(start, today);

  const [plans, timeLogs, dayLogs] = await Promise.all([
    StudyPlan.find().sort({ generatedAt: -1 }).limit(4).lean(),
    TimeLog.find({ date: { $gte: start, $lte: today } }).lean(),
    DayLog.find({ date: { $gte: start, $lte: today } }).lean(),
  ]);

  const plannedByDay = new Map<string, number>();
  const completedTaskMinByDay = new Map<string, number>();

  // Latest active/archived tasks per date
  const seenDateTask = new Set<string>();
  for (const plan of plans) {
    for (const w of plan.weeks ?? []) {
      for (const t of w.tasks ?? []) {
        if (t.date < start || t.date > today) continue;
        if (t.status === 'rolled') continue;
        const key = `${t.date}::${String(t._id)}`;
        if (seenDateTask.has(key)) continue;
        seenDateTask.add(key);
        plannedByDay.set(t.date, (plannedByDay.get(t.date) ?? 0) + (t.minutes ?? 0));
        if (t.status === 'done') {
          completedTaskMinByDay.set(t.date, (completedTaskMinByDay.get(t.date) ?? 0) + (t.minutes ?? 0));
        }
      }
    }
  }

  const timeLogByDay = new Map<string, number>();
  for (const tl of timeLogs) {
    timeLogByDay.set(tl.date, (timeLogByDay.get(tl.date) ?? 0) + tl.minutes);
  }
  const dayLogFocus = new Map<string, number>();
  for (const dl of dayLogs) {
    dayLogFocus.set(dl.date, dl.focusMinutes ?? 0);
  }

  let totalPlanned = 0;
  let totalActual = 0;
  let trackedDays = 0;

  const daily = dates.map((d) => {
    const plannedMinutes = plannedByDay.get(d) ?? 0;
    const actualMinutes = Math.max(
      timeLogByDay.get(d) ?? 0,
      dayLogFocus.get(d) ?? 0,
      completedTaskMinByDay.get(d) ?? 0,
    );
    const adherencePct =
      plannedMinutes > 0 ? Math.min(150, Math.round((actualMinutes / plannedMinutes) * 100)) : null;
    if (plannedMinutes > 0) {
      totalPlanned += plannedMinutes;
      totalActual += Math.min(actualMinutes, plannedMinutes * 1.25);
      trackedDays++;
    }
    return { date: d, plannedMinutes, actualMinutes, adherencePct };
  });

  const overallAdherencePct = totalPlanned > 0 ? Math.min(100, Math.round((totalActual / totalPlanned) * 100)) : null;

  return {
    today,
    days,
    trackedDays,
    totalPlannedMinutes: totalPlanned,
    totalActualMinutes: Math.round(totalActual),
    overallAdherencePct,
    daily,
  };
}

/* ============================================================================
 * WHAT-IF SIMULATOR & FINISH-DATE PROJECTION (Pure Math, Instant, Zero LLM)
 * GET /api/plan/projection?hoursPerDay=2.5
 * ============================================================================ */

export async function getFinishProjection(hoursPerDay: number, fillFactorOverride?: number) {
  const clampedHours = Math.max(0.5, Math.min(12, Number.isFinite(hoursPerDay) ? hoursPerDay : 2.5));
  const today = await getToday();

  const [tracks, vel, overrides, activePlan, items] = await Promise.all([
    Track.find().sort({ order: 1 }).lean(),
    getVelocityMap(),
    getPlanOverrides(),
    StudyPlan.findOne({ status: 'active' }).sort({ generatedAt: -1 }).lean(),
    Item.find().select('trackKey difficulty kind revisionStage practicedCount targetCount').lean(),
  ]);

  const fillFactor = fillFactorOverride ?? activePlan?.wizard?.fillFactor ?? overrides.fillFactor ?? 0.75;
  const effectiveDailyMin = Math.max(15, Math.round(clampedHours * 60 * fillFactor));
  // Reserve ~22% of effective daily time for ongoing spaced revisions (D+3 / D+7 / D+30 cycle)
  const netNewLearningMinPerDay = Math.max(12, Math.round(effectiveDailyMin * 0.78));

  const includedKeys = new Set<string>(
    activePlan?.wizard?.includedTracks?.length ? activePlan.wizard.includedTracks : tracks.map((t) => t.key),
  );

  // Aggregate remaining minutes per track using personal EMA velocity
  const trackRemaining = new Map<
    string,
    { remainingItems: number; solvedItems: number; totalItems: number; remainingMinutes: number; avgMinutes: number }
  >();

  for (const t of tracks) {
    trackRemaining.set(t.key, {
      remainingItems: 0,
      solvedItems: 0,
      totalItems: 0,
      remainingMinutes: 0,
      avgMinutes: defaultMinutesFor(t.key, 'default'),
    });
  }

  for (const it of items) {
    const bucket = trackRemaining.get(it.trackKey);
    if (!bucket) continue;
    bucket.totalItems++;
    const isDone =
      it.revisionStage >= 1 ||
      (it.kind === 'aptitude-topic' && (it.practicedCount ?? 0) >= (it.targetCount ?? 20));
    if (isDone) {
      bucket.solvedItems++;
    } else {
      bucket.remainingItems++;
      const est =
        it.kind === 'aptitude-topic'
          ? Math.max(
              15,
              Math.ceil(Math.max(1, (it.targetCount ?? 20) - (it.practicedCount ?? 0)) / 5) *
                estimateSolveMinutes(vel, it.trackKey, 'default'),
            )
          : estimateSolveMinutes(vel, it.trackKey, it.difficulty);
      bucket.remainingMinutes += est;
    }
  }

  // Compute total remaining across included tracks for proportional share
  let totalIncludedRemainingMin = 0;
  for (const [k, b] of trackRemaining.entries()) {
    if (b.remainingItems > 0) b.avgMinutes = Math.round(b.remainingMinutes / b.remainingItems);
    if (includedKeys.has(k)) totalIncludedRemainingMin += b.remainingMinutes;
  }

  const perTrack = tracks.map((t) => {
    const b = trackRemaining.get(t.key)!;
    const included = includedKeys.has(t.key);
    // Proportional daily share when studying all included tracks in parallel (or solo pace)
    const share =
      included && totalIncludedRemainingMin > 0 ? b.remainingMinutes / totalIncludedRemainingMin : 0;
    const parallelDaysNeeded =
      b.remainingMinutes === 0
        ? 0
        : share > 0
          ? Math.ceil(b.remainingMinutes / Math.max(8, netNewLearningMinPerDay * share))
          : Math.ceil(b.remainingMinutes / netNewLearningMinPerDay);
    const soloDaysNeeded =
      b.remainingMinutes === 0 ? 0 : Math.ceil(b.remainingMinutes / netNewLearningMinPerDay);

    return {
      trackKey: t.key,
      trackName: t.name,
      included,
      solvedItems: b.solvedItems,
      totalItems: b.totalItems,
      remainingItems: b.remainingItems,
      avgMinutesPerItem: b.avgMinutes,
      remainingMinutes: b.remainingMinutes,
      remainingHours: Math.round((b.remainingMinutes / 60) * 10) / 10,
      soloDaysNeeded,
      soloFinishDate: addDaysISO(today, soloDaysNeeded),
      parallelDaysNeeded,
      parallelFinishDate: addDaysISO(today, parallelDaysNeeded),
    };
  });

  const overallDaysNeeded =
    totalIncludedRemainingMin === 0 ? 0 : Math.ceil(totalIncludedRemainingMin / netNewLearningMinPerDay);
  const overallFinishDate = addDaysISO(today, overallDaysNeeded);

  const targetDate = activePlan?.wizard?.targetDate ?? null;
  const daysToTarget = targetDate ? diffDaysISO(today, targetDate) : null;
  const onTrack = daysToTarget !== null ? overallDaysNeeded <= daysToTarget : null;
  const requiredHoursPerDay =
    daysToTarget && daysToTarget > 0 && totalIncludedRemainingMin > 0
      ? Math.round((totalIncludedRemainingMin / daysToTarget / (60 * fillFactor * 0.78)) * 10) / 10
      : null;

  return {
    today,
    hoursPerDay: clampedHours,
    fillFactor,
    effectiveDailyMinutes: effectiveDailyMin,
    netNewLearningMinutesPerDay: netNewLearningMinPerDay,
    totalRemainingHours: Math.round((totalIncludedRemainingMin / 60) * 10) / 10,
    overallDaysNeeded,
    overallFinishDate,
    targetDate,
    daysToTarget,
    onTrack,
    requiredHoursPerDay,
    tracks: perTrack,
  };
}

/* ============================================================================
 * SUNDAY REVIEW RITUAL (Weekly Digest + 1-Tap Approve)
 * ============================================================================ */

export async function getSundayReviewDigest() {
  const today = await getToday();
  const [adherence, weaknessMap, forecast, overrides, velocity] = await Promise.all([
    getAdherenceReport(7),
    getTopicWeaknessMap(30),
    getReviewForecast(7),
    getPlanOverrides(),
    getVelocityReport(),
  ]);

  const start7 = addDaysISO(today, -6);
  const revLogs = await ReviewLog.find({
    date: { $gte: start7, $lte: today },
    action: { $in: ['REVIEW_REMEMBERED', 'REVIEW_FAST', 'REVIEW_FORGOT'] },
  }).lean();

  const passed = revLogs.filter((l) => l.action !== 'REVIEW_FORGOT').length;
  const forgot = revLogs.filter((l) => l.action === 'REVIEW_FORGOT').length;
  const retentionPct = passed + forgot > 0 ? Math.round((passed / (passed + forgot)) * 100) : null;

  const weakestTopics = [...weaknessMap.values()]
    .filter((w) => w.totalReviews > 0)
    .sort((a, b) => b.forgotRate - a.forgotRate || b.forgot - a.forgot)
    .slice(0, 3);

  const personalizedVelocity = velocity.filter((v) => v.isPersonalized);

  return {
    today,
    weekWindow: { from: start7, to: today },
    adherencePct: adherence.overallAdherencePct,
    plannedMinutes7d: adherence.totalPlannedMinutes,
    actualMinutes7d: adherence.totalActualMinutes,
    retentionPct,
    reviewsPassed7d: passed,
    reviewsForgot7d: forgot,
    next7dDueReviews: forecast.totalDue,
    next7dReviewMinutes: forecast.totalMinutes,
    weakestTopics,
    backlogCount: (overrides.backlogItems ?? []).length,
    personalizedVelocityCount: personalizedVelocity.length,
    velocityHighlights: personalizedVelocity.slice(0, 4),
    recommendation:
      weakestTopics.length > 0
        ? `Boost ${weakestTopics.map((w) => w.topicName).join(', ')} next week (${weakestTopics[0].forgot}/${weakestTopics[0].totalReviews} forgot rate) and keep revisions cleared before new topics.`
        : adherence.overallAdherencePct !== null && adherence.overallAdherencePct < 70
          ? `Adherence was ${adherence.overallAdherencePct}% this week — rolling replan will keep daily load at 75% capacity so you hit 90%+ consistency.`
          : `Strong consistency! Replan next 7 days to lock in upcoming D+3/D+7 reviews and advance unlocked topics.`,
  };
}

/* ============================================================================
 * L3.6 — MINIMUM VIABLE DAY (15-min Streak Protector)
 * ============================================================================ */

export async function getMinimumViableDay() {
  const today = await getToday();
  const [vel, dueItems] = await Promise.all([
    getVelocityMap(),
    Item.find({ revisionStage: { $in: [1, 2, 3] }, nextReviewAt: { $ne: null, $lte: today } })
      .sort({ nextReviewAt: 1, revisionStage: 1 })
      .limit(5)
      .select('title trackKey difficulty revisionStage nextReviewAt keyInsight')
      .lean(),
  ]);

  let mins = 0;
  const picked: Array<{
    _id: string;
    title: string;
    trackKey: string;
    revisionStage: number;
    keyInsight: string;
    estMinutes: number;
  }> = [];

  for (const it of dueItems) {
    const est = Math.min(8, estimateReviewMinutes(vel, it.trackKey, it.difficulty));
    if (picked.length > 0 && mins + est > 16) break;
    mins += est;
    picked.push({
      _id: String(it._id),
      title: it.title,
      trackKey: it.trackKey,
      revisionStage: it.revisionStage,
      keyInsight: it.keyInsight ?? '',
      estMinutes: est,
    });
  }

  return {
    today,
    totalMinutes: Math.max(15, mins || 15),
    dueCount: dueItems.length,
    items: picked,
    summary:
      picked.length > 0
        ? `15-min Minimum Viable Day: clear ${picked.length} top due review(s) to protect your streak.`
        : `15-min Minimum Viable Day: skim 3 saved gotchas or solve 1 quick warmup to keep your streak alive.`,
  };
}

export async function completeMinimumViableDay() {
  const today = await getToday();
  await dayInc(today, 'reviewed', 1);
  await recordTimeLog({
    date: today,
    trackKey: 'dsa-a2z',
    kind: 'mvd',
    minutes: 15,
    note: 'Minimum Viable Day (15m streak protector)',
  });
  return { ok: true, date: today, minutes: 15 };
}

/* ============================================================================
 * ICS CALENDAR EXPORT (GET /api/plan/export.ics)
 * ============================================================================ */

function icsEscape(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function slotStartHour(
  slot: string | undefined,
  peakEnergy: string | undefined,
  offsetMin: number,
): { hour: number; minute: number } {
  const peak = peakEnergy ?? 'morning';
  let baseHour = 14;
  if (slot === 'peak') {
    baseHour = peak === 'morning' ? 8 : peak === 'afternoon' ? 14 : 19;
  } else if (slot === 'light') {
    baseHour = peak === 'evening' ? 9 : 20;
  } else {
    baseHour = peak === 'afternoon' ? 10 : 15;
  }
  const totalMin = baseHour * 60 + 30 + offsetMin;
  return { hour: Math.min(22, Math.floor(totalMin / 60)), minute: totalMin % 60 };
}

function fmtIcsDateTime(isoDate: string, hour: number, minute: number): string {
  const d = isoDate.replace(/-/g, '');
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `${d}T${hh}${mm}00`;
}

export async function exportActivePlanIcs(): Promise<string> {
  const plan = await StudyPlan.findOne({ status: 'active' }).sort({ generatedAt: -1 }).lean();
  if (!plan) throw badRequest('No active study plan to export');

  const peakEnergy = plan.wizard?.peakEnergy ?? 'morning';
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PrepDeck//Adaptive Study Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:PrepDeck Study Plan (${icsEscape(plan.wizard?.targetRole ?? 'Placement Prep')})`,
  ];

  const offsetByDaySlot = new Map<string, number>();

  for (const w of plan.weeks ?? []) {
    for (const t of w.tasks ?? []) {
      if (t.status === 'skipped' || t.status === 'rolled') continue;
      const slot = (t as any).energySlot ?? 'standard';
      const key = `${t.date}::${slot}`;
      const offset = offsetByDaySlot.get(key) ?? 0;
      const dur = Math.max(15, t.minutes || 30);
      offsetByDaySlot.set(key, offset + dur + 10);

      const start = slotStartHour(slot, peakEnergy, offset);
      const endTotal = start.hour * 60 + start.minute + dur;
      const endH = Math.min(23, Math.floor(endTotal / 60));
      const endM = endTotal % 60;

      const summary = `[PrepDeck] ${t.title || t.description.slice(0, 50)}`;
      const descParts = [t.description];
      if ((t as any).whyToday) descParts.push(`Why today: ${(t as any).whyToday}`);
      if (t.tip) descParts.push(`Coach tip: ${t.tip}`);

      lines.push(
        'BEGIN:VEVENT',
        `UID:prepdeck-${String(t._id)}@prepdeck.local`,
        `DTSTART:${fmtIcsDateTime(t.date, start.hour, start.minute)}`,
        `DTEND:${fmtIcsDateTime(t.date, endH, endM)}`,
        `SUMMARY:${icsEscape(summary)}`,
        `DESCRIPTION:${icsEscape(descParts.join('\n\n'))}`,
        `CATEGORIES:${icsEscape(t.type.toUpperCase())}`,
        'END:VEVENT',
      );
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
