/**
 * Adaptive Spaced Revision Engine — 3 / 7 / 30 cycle + Fast Skip + Mistake Journal + Focus Time.
 *
 * revisionStage: 0 unsolved → 1 (D+3) → 2 (D+7) → 3 (D+30) → 4 mastered.
 * - 'remembered': advances 1 stage (1→2 +7d, 2→3 +30d, 3→4 mastered)
 * - 'fast' (<2m): skips ahead a stage (1→3 +30d, 2→4 mastered, 3→4 mastered)
 * - 'forgot':     restarts at stage 1 (+3d), optionally recording mistakeType
 */
import { Types } from 'mongoose';
import { DayLog, Item, ReviewLog, StudyPlan, type MistakeType, type ReviewAction } from '../models/index.js';
import { addDaysISO } from '../lib/date.js';
import { HttpError, badRequest, conflict, notFound } from '../lib/errors.js';
import { getToday } from './settings.js';
import { recordTimeLog } from './plannerEngine.js';

export const INTERVALS = { 1: 3, 2: 7, 3: 30 } as const;

type DayField = 'solved' | 'reviewed' | 'practiced' | 'aiAsks' | 'focusMinutes';

export async function dayInc(date: string, field: DayField, by = 1): Promise<void> {
  if (by === 0) return;
  await DayLog.updateOne({ date }, { $inc: { [field]: by } }, { upsert: true });
}

async function log(
  itemId: Types.ObjectId,
  action: ReviewAction,
  stageFrom: number,
  stageTo: number,
  date: string,
  extra: { note?: string; mistakeType?: MistakeType | null; durationSec?: number | null } = {},
) {
  await ReviewLog.create({
    itemId,
    action,
    stageFrom,
    stageTo,
    date,
    note: extra.note,
    mistakeType: extra.mistakeType ?? null,
    durationSec: extra.durationSec ?? null,
    at: new Date(),
  });
}

function assertId(id: string) {
  if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid item id', 'INVALID_ID');
}

async function loadItem(id: string) {
  assertId(id);
  const item = await Item.findById(id);
  if (!item) throw notFound('Item not found');
  return item;
}

async function transition(
  id: string,
  fromStage: number,
  set: Record<string, unknown>,
  inc: Record<string, number> = {},
) {
  const updated = await Item.findOneAndUpdate(
    { _id: id, revisionStage: fromStage },
    { $set: { ...set, lastActionAt: new Date() }, ...(Object.keys(inc).length ? { $inc: inc } : {}) },
    { new: true },
  );
  if (!updated) throw conflict('Item state changed — refresh and try again', 'STALE_STATE');
  return updated;
}

/**
 * Bidirectional sync: when an item is solved, reviewed, practiced, or unsolved anywhere
 * (Sheets, Solve Workbench, Revision Queue, Today), automatically update matching tasks
 * in the active StudyPlan so Plan & Sheets never drift out of sync.
 */
export async function syncActivePlanForItems(itemIds: string[], today: string): Promise<void> {
  const cleanIds = [...new Set(itemIds.filter((id) => Types.ObjectId.isValid(id)))];
  if (cleanIds.length === 0) return;

  const objIds = cleanIds.map((id) => new Types.ObjectId(id));
  const plan = await StudyPlan.findOne({ status: 'active', 'weeks.tasks.itemIds': { $in: objIds } });
  if (!plan) return;

  const touchedSet = new Set(cleanIds);
  const candidateTasks: any[] = [];
  const allReferencedIds = new Set<string>();

  for (const w of plan.weeks) {
    for (const t of w.tasks) {
      if (t.status === 'rolled' || t.status === 'skipped') continue;
      const tIds = (t.itemIds ?? []).map(String);
      if (tIds.length === 0) continue;
      if (tIds.some((id) => touchedSet.has(id))) {
        candidateTasks.push(t);
        for (const id of tIds) allReferencedIds.add(id);
      }
    }
  }
  if (candidateTasks.length === 0) return;

  const docs = await Item.find({ _id: { $in: [...allReferencedIds] } })
    .select('revisionStage nextReviewAt kind practicedCount targetCount')
    .lean();
  const byId = new Map(docs.map((d) => [String(d._id), d]));

  let changed = false;
  for (const t of candidateTasks) {
    const tIds: string[] = (t.itemIds ?? []).map(String);
    const items = tIds.map((id) => byId.get(id)).filter(Boolean) as typeof docs;
    if (items.length === 0) continue;

    if (t.type === 'solve' || t.type === 'theory') {
      const allSolved = items.every((it) => it.revisionStage >= 1);
      if (allSolved && t.status === 'todo') {
        t.status = 'done';
        changed = true;
      } else if (!allSolved && t.status === 'done') {
        t.status = 'todo';
        changed = true;
      }
    } else if (t.type === 'aptitude') {
      const allDone = items.every(
        (it) =>
          it.revisionStage >= 1 ||
          (it.kind === 'aptitude-topic' && (it.practicedCount ?? 0) >= (it.targetCount ?? 20)),
      );
      if (allDone && t.status === 'todo') {
        t.status = 'done';
        changed = true;
      }
    } else if (t.type === 'revise' && t.date <= today) {
      const allReviewed = items.every(
        (it) => it.revisionStage === 4 || (it.revisionStage >= 1 && Boolean(it.nextReviewAt && it.nextReviewAt > t.date)),
      );
      if (allReviewed && t.status === 'todo') {
        t.status = 'done';
        changed = true;
      }
    }
  }

  if (changed) await plan.save();
}

export async function solveItem(id: string, today?: string, opts: { skipPlanSync?: boolean } = {}) {
  const day = today ?? (await getToday());
  const item = await loadItem(id);
  const from = item.revisionStage;

  if (from >= 1 && from <= 3) {
    throw conflict('Item is already solved and in its revision cycle', 'ALREADY_SOLVED');
  }
  if (from === 4) {
    const updated = await transition(id, 4, {}, { solveCount: 1 });
    await log(updated._id, 'SOLVE', 4, 4, day, { note: 'Re-solved a mastered item' });
    await dayInc(day, 'solved');
    if (!opts.skipPlanSync) await syncActivePlanForItems([id], day).catch(() => {});
    return updated;
  }
  const updated = await transition(
    id,
    0,
    { revisionStage: 1, nextReviewAt: addDaysISO(day, INTERVALS[1]) },
    { solveCount: 1 },
  );
  await log(updated._id, 'SOLVE', 0, 1, day);
  await dayInc(day, 'solved');
  if (!opts.skipPlanSync) await syncActivePlanForItems([id], day).catch(() => {});
  return updated;
}

export async function reviewItem(
  id: string,
  result: 'remembered' | 'fast' | 'forgot',
  today?: string,
  opts: { mistakeType?: MistakeType | null; durationSec?: number | null; note?: string; skipPlanSync?: boolean } = {},
) {
  const day = today ?? (await getToday());
  const item = await loadItem(id);
  const from = item.revisionStage;
  if (from < 1 || from > 3) {
    throw conflict('Only items in the revision cycle (R1–R3) can be reviewed', 'NOT_IN_REVISION');
  }

  let to: number;
  let next: string | null;
  let action: ReviewAction;

  if (result === 'fast') {
    action = 'REVIEW_FAST';
    if (from === 1) {
      to = 3;
      next = addDaysISO(day, INTERVALS[3]);
    } else {
      to = 4;
      next = null;
    }
  } else if (result === 'remembered') {
    action = 'REVIEW_REMEMBERED';
    if (from === 1) {
      to = 2;
      next = addDaysISO(day, INTERVALS[2]);
    } else if (from === 2) {
      to = 3;
      next = addDaysISO(day, INTERVALS[3]);
    } else {
      to = 4;
      next = null;
    }
  } else {
    action = 'REVIEW_FORGOT';
    to = 1;
    next = addDaysISO(day, INTERVALS[1]);
  }

  const dur = opts.durationSec && opts.durationSec > 0 ? Math.min(opts.durationSec, 14400) : null;
  const inc: Record<string, number> = dur ? { totalTimeSec: dur } : {};

  const updated = await transition(id, from, { revisionStage: to, nextReviewAt: next }, inc);
  await log(updated._id, action, from, to, day, {
    mistakeType: result === 'forgot' ? (opts.mistakeType ?? null) : null,
    durationSec: dur,
    note: opts.note,
  });
  if (to === 4) await log(updated._id, 'MASTERED', from, 4, day);
  await dayInc(day, 'reviewed');
  if (dur && dur >= 30) {
    const mins = Math.max(1, Math.round(dur / 60));
    await dayInc(day, 'focusMinutes', mins);
    await recordTimeLog({
      date: day,
      itemId: String(updated._id),
      trackKey: updated.trackKey,
      difficulty: updated.difficulty ?? null,
      kind: 'revise',
      minutes: mins,
      note: `Timed review (${result})`,
    }).catch(() => {});
  }
  if (!opts.skipPlanSync) await syncActivePlanForItems([id], day).catch(() => {});
  return updated;
}

export async function snoozeItem(id: string, today?: string) {
  const day = today ?? (await getToday());
  const item = await loadItem(id);
  const from = item.revisionStage;
  if (from < 1 || from > 3) throw conflict('Only items in the revision cycle can be snoozed', 'NOT_IN_REVISION');
  const updated = await transition(id, from, { nextReviewAt: addDaysISO(day, 1) });
  await log(updated._id, 'SNOOZE', from, from, day);
  return updated;
}

export async function needRevision(id: string, today?: string) {
  const day = today ?? (await getToday());
  const item = await loadItem(id);
  const from = item.revisionStage;
  const updated = await transition(id, from, { revisionStage: 1, nextReviewAt: addDaysISO(day, INTERVALS[1]) });
  await log(updated._id, 'NEED_REVISION', from, 1, day);
  return updated;
}

export async function unsolveItem(id: string, today?: string, opts: { skipPlanSync?: boolean } = {}) {
  const day = today ?? (await getToday());
  const item = await loadItem(id);
  const from = item.revisionStage;
  const updated = await transition(id, from, { revisionStage: 0, nextReviewAt: null });
  await log(updated._id, 'RESET', from, 0, day);
  if (!opts.skipPlanSync) await syncActivePlanForItems([id], day).catch(() => {});
  return updated;
}

export async function practiceItem(id: string, count: number, today?: string, opts: { skipPlanSync?: boolean } = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 500) {
    throw badRequest('count must be an integer between 1 and 500');
  }
  const day = today ?? (await getToday());
  const item = await loadItem(id);
  if (item.kind !== 'aptitude-topic')
    throw new HttpError(400, 'Practice logging is for aptitude topics only', 'NOT_APTITUDE');
  const updated = await Item.findByIdAndUpdate(
    id,
    { $inc: { practicedCount: count }, $set: { lastActionAt: new Date() } },
    { new: true },
  );
  await log(updated!._id, 'PRACTICE', item.revisionStage, item.revisionStage, day, { note: `+${count}` });
  await dayInc(day, 'practiced', count);
  if (!opts.skipPlanSync) await syncActivePlanForItems([id], day).catch(() => {});
  return updated!;
}

/** Log a Pomodoro / focus session against an item. */
export async function logFocusTime(id: string, durationSec: number, note?: string, today?: string) {
  if (!Number.isFinite(durationSec) || durationSec < 10 || durationSec > 14400) {
    throw badRequest('durationSec must be between 10 and 14400 seconds');
  }
  const sec = Math.round(durationSec);
  const day = today ?? (await getToday());
  const item = await loadItem(id);
  const updated = await Item.findByIdAndUpdate(
    id,
    { $inc: { totalTimeSec: sec }, $set: { lastActionAt: new Date() } },
    { new: true },
  );
  await log(updated!._id, 'FOCUS', item.revisionStage, item.revisionStage, day, {
    durationSec: sec,
    note: note || `${Math.max(1, Math.round(sec / 60))}m focus session`,
  });
  const mins = Math.max(1, Math.round(sec / 60));
  await dayInc(day, 'focusMinutes', mins);
  await recordTimeLog({
    date: day,
    itemId: String(updated!._id),
    trackKey: updated!.trackKey,
    difficulty: updated!.difficulty ?? null,
    kind: 'focus',
    minutes: mins,
    note: note || `${mins}m focus session`,
  }).catch(() => {});
  return updated!;
}

export async function dueQueue(today?: string) {
  const day = today ?? (await getToday());
  return Item.find({ revisionStage: { $in: [1, 2, 3] }, nextReviewAt: { $ne: null, $lte: day } })
    .sort({ nextReviewAt: 1, revisionStage: 1, _id: 1 })
    .lean();
}
