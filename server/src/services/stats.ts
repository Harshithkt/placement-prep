import { DayLog, Item, ReviewLog, Settings, StudyPlan, Topic, Track } from '../models/index.js';
import { addDaysISO, diffDaysISO, rangeISO, weekdayISO } from '../lib/date.js';
import { serializeItem } from '../lib/serialize.js';
import { dueQueue } from './revision.js';
import { getSettings, getToday } from './settings.js';

export interface TrackCounts {
  total: number;
  unsolved: number;
  inProgress: number;
  solved: number;
  mastered: number;
  due: number;
  overdue: number;
}

const emptyCounts = (): TrackCounts => ({
  total: 0,
  unsolved: 0,
  inProgress: 0,
  solved: 0,
  mastered: 0,
  due: 0,
  overdue: 0,
});

/** Per-group counts (by trackKey or topicId) computed in one aggregation. */
async function countsBy(groupField: '$trackKey' | '$topicId', today: string, match: Record<string, unknown> = {}) {
  const rows = await Item.aggregate([
    { $match: match },
    {
      $group: {
        _id: groupField,
        total: { $sum: 1 },
        solved: { $sum: { $cond: [{ $in: ['$revisionStage', [1, 2, 3]] }, 1, 0] } },
        mastered: { $sum: { $cond: [{ $eq: ['$revisionStage', 4] }, 1, 0] } },
        inProgress: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$revisionStage', 0] },
                  { $eq: ['$kind', 'aptitude-topic'] },
                  { $gt: ['$practicedCount', 0] },
                  { $lt: ['$practicedCount', { $ifNull: ['$targetCount', 20] }] },
                ],
              },
              1,
              0,
            ],
          },
        },
        due: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ['$revisionStage', [1, 2, 3]] },
                  { $ne: ['$nextReviewAt', null] },
                  { $lte: ['$nextReviewAt', today] },
                ],
              },
              1,
              0,
            ],
          },
        },
        overdue: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ['$revisionStage', [1, 2, 3]] },
                  { $ne: ['$nextReviewAt', null] },
                  { $lt: ['$nextReviewAt', today] },
                ],
              },
              1,
              0,
            ],
          },
        },
        unsolvedRaw: { $sum: { $cond: [{ $eq: ['$revisionStage', 0] }, 1, 0] } },
      },
    },
  ]);
  const map = new Map<string, TrackCounts>();
  for (const r of rows) {
    map.set(String(r._id), {
      total: r.total,
      solved: r.solved,
      mastered: r.mastered,
      inProgress: r.inProgress,
      unsolved: r.unsolvedRaw - r.inProgress,
      due: r.due,
      overdue: r.overdue,
    });
  }
  return map;
}

export async function tracksWithCounts(today?: string) {
  const day = today ?? (await getToday());
  const [tracks, counts] = await Promise.all([
    Track.find().sort({ order: 1 }).lean(),
    countsBy('$trackKey', day),
  ]);
  // "resume" hint: topic of first unsolved item per track (by topic order then item order)
  const topics = await Topic.find().sort({ trackKey: 1, order: 1 }).lean();
  const topicById = new Map(topics.map((t) => [String(t._id), t]));
  const firstUnsolved = await Item.aggregate([
    { $match: { revisionStage: 0 } },
    { $lookup: { from: 'topics', localField: 'topicId', foreignField: '_id', as: 't' } },
    { $addFields: { tOrder: { $ifNull: [{ $first: '$t.order' }, 9999] } } },
    { $sort: { tOrder: 1, order: 1, _id: 1 } },
    { $group: { _id: '$trackKey', topicId: { $first: '$topicId' }, title: { $first: '$title' } } },
  ]);
  const resume = new Map(
    firstUnsolved.map((r) => [
      r._id as string,
      { topicName: r.topicId ? topicById.get(String(r.topicId))?.name ?? null : null, title: r.title as string },
    ]),
  );

  return tracks.map((t) => {
    const c = counts.get(t.key) ?? emptyCounts();
    const done = c.solved + c.mastered;
    return {
      ...t,
      _id: String(t._id),
      counts: c,
      progress: c.total ? Math.round((done / c.total) * 1000) / 10 : 0,
      masteredPct: c.total ? Math.round((c.mastered / c.total) * 1000) / 10 : 0,
      resume: resume.get(t.key) ?? null,
    };
  });
}

export async function topicsWithCounts(trackKey: string, today?: string) {
  const day = today ?? (await getToday());
  const [topics, counts] = await Promise.all([
    Topic.find({ trackKey }).sort({ order: 1 }).lean(),
    countsBy('$topicId', day, { trackKey }),
  ]);
  return topics.map((t) => {
    const c = counts.get(String(t._id)) ?? emptyCounts();
    return {
      ...t,
      _id: String(t._id),
      counts: c,
      done: c.solved + c.mastered,
      progress: c.total ? Math.round(((c.solved + c.mastered) / c.total) * 1000) / 10 : 0,
    };
  });
}

/* ---------------- Streaks (§5.4) ---------------- */

export async function computeStreaks(today?: string) {
  const day = today ?? (await getToday());
  const logs = await DayLog.find({}).sort({ date: 1 }).lean();
  const active = new Set(
    logs.filter((l) => (l.solved ?? 0) + (l.reviewed ?? 0) + (l.practiced ?? 0) > 0).map((l) => l.date),
  );

  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of [...active].sort()) {
    run = prev && diffDaysISO(prev, d) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }

  let current = 0;
  let cursor = active.has(day) ? day : addDaysISO(day, -1);
  while (active.has(cursor)) {
    current++;
    cursor = addDaysISO(cursor, -1);
  }

  const settings = await getSettings();
  const storedBest = settings.bestStreak ?? 0;
  if (best > storedBest) {
    await Settings.updateOne({ _id: settings._id }, { $set: { bestStreak: best } });
  }
  return { currentStreak: current, bestStreak: Math.max(best, current) , todayActive: active.has(day) };
}

/* ---------------- Activity series / heatmap ---------------- */

export async function dailySeries(from: string, to: string) {
  const logs = await DayLog.find({ date: { $gte: from, $lte: to } }).lean();
  const byDate = new Map(logs.map((l) => [l.date, l]));
  return rangeISO(from, to).map((date) => {
    const l = byDate.get(date);
    const solved = l?.solved ?? 0;
    const reviewed = l?.reviewed ?? 0;
    const practiced = l?.practiced ?? 0;
    const focusMinutes = (l as any)?.focusMinutes ?? 0;
    return { date, solved, reviewed, practiced, aiAsks: l?.aiAsks ?? 0, focusMinutes, total: solved + reviewed + practiced };
  });
}

/** Last 12 weeks, starting on a Sunday, ending today. */
export async function heatmap(today: string) {
  let start = addDaysISO(today, -83);
  start = addDaysISO(start, -weekdayISO(start));
  return dailySeries(start, today);
}

/* ---------------- Dashboard ("Today" landing) ---------------- */

export async function dashboard() {
  const settings = await getSettings();
  const today = await getToday();
  const [streaks, tracks, todayLog, heat, plan, dueRaw] = await Promise.all([
    computeStreaks(today),
    tracksWithCounts(today),
    DayLog.findOne({ date: today }).lean(),
    heatmap(today),
    StudyPlan.findOne({ status: 'active' }).lean(),
    dueQueue(today),
  ]);

  const due = tracks.reduce((s, t) => s + t.counts.due, 0);
  const overdue = tracks.reduce((s, t) => s + t.counts.overdue, 0);
  const solvedToday = todayLog?.solved ?? 0;
  const reviewedToday = todayLog?.reviewed ?? 0;

  // Enrich top 5 due items for instant action on landing page
  const topDue = dueRaw.slice(0, 5);
  const topicIds = [...new Set(topDue.map((i) => i.topicId).filter(Boolean))];
  const topicDocs = topicIds.length ? await Topic.find({ _id: { $in: topicIds } }).select('_id name').lean() : [];
  const trackNameMap = new Map(tracks.map((t) => [t.key, t.name]));
  const topicNameMap = new Map(topicDocs.map((t) => [String(t._id), t.name]));
  const dueItems = topDue.map((it) => ({
    ...serializeItem(it),
    trackName: trackNameMap.get(it.trackKey) ?? it.trackKey,
    topicName: it.topicId ? (topicNameMap.get(String(it.topicId)) ?? null) : null,
  }));

  let todayPlan: null | { planId: string; tasks: any[] } = null;
  let nextPlanTasks: any[] = [];
  if (plan) {
    const allPlanTasks = plan.weeks.flatMap((w) => w.tasks);
    const tasks = allPlanTasks.filter((t) => t.date === today);
    todayPlan = {
      planId: String(plan._id),
      tasks: tasks.map((t) => ({ ...t, _id: String(t._id), itemIds: (t.itemIds ?? []).map(String) })),
    };
    // Next 3 actionable tasks: today's incomplete first, then upcoming
    const upcoming = allPlanTasks
      .filter((t) => t.status === 'todo' && t.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 3);
    const overdueTasks = allPlanTasks
      .filter((t) => t.status === 'todo' && t.date < today)
      .sort((a, b) => a.date.localeCompare(b.date));
    const chosen = [...tasks.filter((t) => t.status !== 'rolled'), ...upcoming.filter((u) => u.date > today), ...overdueTasks]
      .filter((v, idx, arr) => arr.findIndex((x) => String(x._id) === String(v._id)) === idx)
      .slice(0, 3);
    nextPlanTasks = chosen.map((t) => ({ ...t, _id: String(t._id), itemIds: (t.itemIds ?? []).map(String) }));
  }

  return {
    today,
    timezone: settings.timezone,
    ...streaks,
    goals: {
      solveGoal: settings.dailySolveGoal,
      reviewGoal: settings.dailyReviewGoal,
      solvedToday,
      reviewedToday,
      practicedToday: todayLog?.practiced ?? 0,
      focusMinutesToday: todayLog?.focusMinutes ?? 0,
      goalMet: solvedToday >= settings.dailySolveGoal && reviewedToday >= settings.dailyReviewGoal,
    },
    dueCount: due,
    overdueCount: overdue,
    dueItems,
    hasActivePlan: !!plan,
    todayPlan,
    nextPlanTasks,
    tracks,
    heatmap: heat,
    last7: heat.slice(-7),
  };
}

/* ---------------- Stats (§6.7) ---------------- */

export async function stats(days = 30) {
  const today = await getToday();
  const from = addDaysISO(today, -(Math.max(1, Math.min(days, 365)) - 1));
  const [tracks, series, heat] = await Promise.all([tracksWithCounts(today), dailySeries(from, today), heatmap(today)]);

  const overall = tracks.reduce(
    (acc, t) => {
      acc.total += t.counts.total;
      acc.unsolved += t.counts.unsolved;
      acc.inProgress += t.counts.inProgress;
      acc.solved += t.counts.solved;
      acc.mastered += t.counts.mastered;
      return acc;
    },
    { total: 0, unsolved: 0, inProgress: 0, solved: 0, mastered: 0 },
  );

  const diffRows = await Item.aggregate([
    { $group: { _id: { track: '$trackKey', d: '$difficulty' }, n: { $sum: 1 }, done: { $sum: { $cond: [{ $gte: ['$revisionStage', 1] }, 1, 0] } } } },
  ]);
  const difficultySplit = tracks
    .filter((t) => t.kind !== 'aptitude')
    .map((t) => {
      const row = { trackKey: t.key, name: t.name, basic: 0, core: 0, pro: 0, basicDone: 0, coreDone: 0, proDone: 0 };
      for (const r of diffRows) {
        if (r._id.track !== t.key || !r._id.d) continue;
        (row as any)[r._id.d] = r.n;
        (row as any)[`${r._id.d}Done`] = r.done;
      }
      return row;
    });

  // Mastered over time: cumulative count of MASTERED events up to each day in range
  const masteredBefore = await ReviewLog.countDocuments({ action: 'MASTERED', date: { $lt: from } });
  const masteredLogs = await ReviewLog.aggregate([
    { $match: { action: 'MASTERED', date: { $gte: from, $lte: today } } },
    { $group: { _id: '$date', n: { $sum: 1 } } },
  ]);
  const mByDate = new Map(masteredLogs.map((m) => [m._id as string, m.n as number]));
  let cum = masteredBefore;
  const masteredOverTime = rangeISO(from, today).map((date) => {
    cum += mByDate.get(date) ?? 0;
    return { date, mastered: cum };
  });

  // Topic table
  const topicCounts = await countsBy('$topicId', today);
  const topics = await Topic.find().lean();
  const trackName = new Map(tracks.map((t) => [t.key, t.name]));
  const topicTable = topics
    .map((t) => {
      const c = topicCounts.get(String(t._id)) ?? emptyCounts();
      const done = c.solved + c.mastered;
      return {
        topicId: String(t._id),
        topic: t.name,
        trackKey: t.trackKey,
        trackName: trackName.get(t.trackKey) ?? t.trackKey,
        total: c.total,
        done,
        mastered: c.mastered,
        completion: c.total ? Math.round((done / c.total) * 1000) / 10 : 0,
      };
    })
    .filter((r) => r.total > 0);
  const weakestTopics = topicTable
    .filter((r) => r.total >= 5)
    .sort((a, b) => a.completion - b.completion || b.total - a.total)
    .slice(0, 8);

  // Weekly Retention, Mistake Journal & Time-per-Topic Report (#5, #6, #7)
  const retFrom = addDaysISO(today, -(Math.max(7, Math.min(days, 90)) - 1));
  const reviewLogs = await ReviewLog.find({
    date: { $gte: retFrom, $lte: today },
    action: { $in: ['REVIEW_REMEMBERED', 'REVIEW_FAST', 'REVIEW_FORGOT'] },
  }).lean();

  const reviewedItemIds = [...new Set(reviewLogs.map((l) => l.itemId))];
  const reviewedItems = reviewedItemIds.length
    ? await Item.find({ _id: { $in: reviewedItemIds } }).select('_id topicId trackKey').lean()
    : [];
  const itemMeta = new Map(reviewedItems.map((i) => [String(i._id), i]));
  const topicById = new Map(topics.map((t) => [String(t._id), t]));

  let passedTotal = 0;
  let fastTotal = 0;
  let forgotTotal = 0;
  const retByTopic = new Map<string, { passed: number; fast: number; forgot: number }>();
  const mistakeCounts = new Map<string, number>();
  const mistakeByTopic = new Map<string, { count: number; topic: string; mistake: string; totalInTopic: number }>();

  for (const l of reviewLogs) {
    const it = itemMeta.get(String(l.itemId));
    const tid = it?.topicId ? String(it.topicId) : null;
    const isForgot = l.action === 'REVIEW_FORGOT';
    const isFast = l.action === 'REVIEW_FAST';
    if (isForgot) forgotTotal++;
    else {
      passedTotal++;
      if (isFast) fastTotal++;
    }
    if (tid) {
      const b = retByTopic.get(tid) ?? { passed: 0, fast: 0, forgot: 0 };
      if (isForgot) b.forgot++;
      else {
        b.passed++;
        if (isFast) b.fast++;
      }
      retByTopic.set(tid, b);
    }
    if (isForgot && l.mistakeType) {
      mistakeCounts.set(l.mistakeType, (mistakeCounts.get(l.mistakeType) ?? 0) + 1);
      if (tid) {
        const tName = topicById.get(tid)?.name ?? 'General';
        const key = `${tid}::${l.mistakeType}`;
        const cur = mistakeByTopic.get(key) ?? { count: 0, topic: tName, mistake: l.mistakeType, totalInTopic: 0 };
        cur.count++;
        mistakeByTopic.set(key, cur);
      }
    }
  }

  const topicRetention = [...retByTopic.entries()]
    .map(([tid, b]) => {
      const t = topicById.get(tid);
      const total = b.passed + b.forgot;
      return {
        topicId: tid,
        topic: t?.name ?? 'Unknown',
        trackKey: t?.trackKey ?? '',
        trackName: trackName.get(t?.trackKey ?? '') ?? '',
        passed: b.passed,
        fast: b.fast,
        forgot: b.forgot,
        total,
        retentionPct: total ? Math.round((b.passed / total) * 100) : 0,
      };
    })
    .sort((a, b) => a.retentionPct - b.retentionPct || b.forgot - a.forgot);

  const weakest3 =
    topicRetention.length > 0
      ? topicRetention.slice(0, 3)
      : weakestTopics.slice(0, 3).map((w) => ({
          topicId: w.topicId,
          topic: w.topic,
          trackKey: w.trackKey,
          trackName: w.trackName,
          passed: 0,
          fast: 0,
          forgot: 0,
          total: 0,
          retentionPct: Math.round(w.completion),
        }));

  const totalTaggedMistakes = [...mistakeCounts.values()].reduce((s, n) => s + n, 0);
  const mistakeBreakdown = [...mistakeCounts.entries()]
    .map(([type, count]) => ({
      type,
      count,
      pct: totalTaggedMistakes ? Math.round((count / totalTaggedMistakes) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const topMistakePattern = [...mistakeByTopic.values()].sort((a, b) => b.count - a.count)[0] ?? null;

  // Focus time per topic (#6)
  const timeAgg = await Item.aggregate([
    { $match: { totalTimeSec: { $gt: 0 }, topicId: { $ne: null } } },
    {
      $group: {
        _id: '$topicId',
        totalSec: { $sum: '$totalTimeSec' },
        itemCount: { $sum: 1 },
      },
    },
    { $sort: { totalSec: -1 } },
    { $limit: 10 },
  ]);
  const timeByTopic = timeAgg.map((r) => {
    const t = topicById.get(String(r._id));
    const totalMin = Math.max(1, Math.round(r.totalSec / 60));
    return {
      topicId: String(r._id),
      topic: t?.name ?? 'Unknown',
      trackKey: t?.trackKey ?? '',
      trackName: trackName.get(t?.trackKey ?? '') ?? '',
      totalMinutes: totalMin,
      itemCount: r.itemCount,
      avgMinutes: Math.max(1, Math.round(totalMin / r.itemCount)),
    };
  });

  const totalFocusMinutes = series.reduce((s, d) => s + ((d as any).focusMinutes ?? 0), 0);
  const reviewTotal = passedTotal + forgotTotal;

  return {
    today,
    days,
    tracks: tracks.map((t) => ({ key: t.key, name: t.name, accent: t.accent, counts: t.counts, progress: t.progress })),
    overall: { ...overall, completion: overall.total ? Math.round(((overall.solved + overall.mastered) / overall.total) * 1000) / 10 : 0 },
    series,
    difficultySplit,
    masteredOverTime,
    topicTable,
    weakestTopics,
    retention: {
      days: Math.max(7, Math.min(days, 90)),
      passed: passedTotal,
      fast: fastTotal,
      forgot: forgotTotal,
      retentionPct: reviewTotal ? Math.round((passedTotal / reviewTotal) * 100) : null,
      totalFocusMinutes,
      topicRetention,
      weakest3,
      mistakeBreakdown,
      topMistakePattern,
      timeByTopic,
    },
    heatmap: heat,
  };
}
