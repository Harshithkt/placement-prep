import { Router } from 'express';
import { z } from 'zod';
import { DayLog, Item, MISTAKE_TYPES, ReviewLog, Topic, Track } from '../models/index.js';
import { serializeItem } from '../lib/serialize.js';
import { dueQueue, reviewItem, snoozeItem } from '../services/revision.js';
import { getToday } from '../services/settings.js';
import { asyncRoute } from './tracks.js';

export const revisionsRouter = Router();

async function enrichItems(rawItems: any[]) {
  if (rawItems.length === 0) return [];
  const trackKeys = [...new Set(rawItems.map((i) => i.trackKey))];
  const topicIds = [...new Set(rawItems.map((i) => i.topicId).filter(Boolean))];
  const [tracks, topics] = await Promise.all([
    Track.find({ key: { $in: trackKeys } }).select('key name').lean(),
    topicIds.length ? Topic.find({ _id: { $in: topicIds } }).select('_id name').lean() : [],
  ]);
  const trackMap = new Map(tracks.map((t) => [t.key, t.name]));
  const topicMap = new Map(topics.map((t) => [String(t._id), t.name]));
  return rawItems.map((it) => ({
    ...serializeItem(it),
    trackName: trackMap.get(it.trackKey) ?? it.trackKey,
    topicName: it.topicId ? (topicMap.get(String(it.topicId)) ?? null) : null,
  }));
}

revisionsRouter.get(
  '/due',
  asyncRoute(async (_req, res) => {
    const today = await getToday();
    const [dueRaw, dayLog, todayLogs] = await Promise.all([
      dueQueue(today),
      DayLog.findOne({ date: today }).lean(),
      ReviewLog.find({
        date: today,
        action: { $in: ['SOLVE', 'REVIEW_REMEMBERED', 'REVIEW_FAST', 'REVIEW_FORGOT', 'MASTERED'] },
      })
        .sort({ at: -1 })
        .limit(20)
        .lean(),
    ]);

    const seenIds = new Set<string>();
    const recentItemIds: any[] = [];
    for (const l of todayLogs) {
      const sid = String(l.itemId);
      if (!seenIds.has(sid)) {
        seenIds.add(sid);
        recentItemIds.push(l.itemId);
      }
    }
    const recentDocs = recentItemIds.length ? await Item.find({ _id: { $in: recentItemIds } }).lean() : [];
    const recentById = new Map(recentDocs.map((d) => [String(d._id), d]));
    const orderedRecent = recentItemIds.map((id) => recentById.get(String(id))).filter(Boolean);

    const [items, reviewedToday] = await Promise.all([enrichItems(dueRaw), enrichItems(orderedRecent)]);

    const overdue = items.filter((i) => i.nextReviewAt && i.nextReviewAt < today).length;
    const dueToday = items.filter((i) => i.nextReviewAt === today).length;

    res.json({
      today,
      items,
      counts: {
        dueToday,
        overdue,
        doneToday: dayLog?.reviewed ?? 0,
        total: items.length,
      },
      reviewedToday,
    });
  }),
);

revisionsRouter.post(
  '/:itemId/review',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        result: z.enum(['remembered', 'fast', 'forgot']),
        mistakeType: z.enum(MISTAKE_TYPES).nullable().optional(),
        durationSec: z.number().min(0).max(14400).nullable().optional(),
        note: z.string().max(500).optional(),
      })
      .parse(req.body);
    const updated = await reviewItem(String(req.params.itemId), body.result, undefined, {
      mistakeType: body.mistakeType ?? null,
      durationSec: body.durationSec ?? null,
      note: body.note,
    });
    res.json(serializeItem(updated));
  }),
);

revisionsRouter.post(
  '/:itemId/snooze',
  asyncRoute(async (req, res) => {
    const updated = await snoozeItem(String(req.params.itemId));
    res.json(serializeItem(updated));
  }),
);
