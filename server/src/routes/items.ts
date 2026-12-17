import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { DIFFICULTIES, Item, PLATFORMS, ReviewLog, Topic, Track } from '../models/index.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { serializeItem } from '../lib/serialize.js';
import {
  logFocusTime,
  needRevision,
  practiceItem,
  solveItem,
  unsolveItem,
} from '../services/revision.js';
import { getToday } from '../services/settings.js';
import { asyncRoute } from './tracks.js';

export const itemsRouter = Router();

export function detectPlatform(url: string | null | undefined): (typeof PLATFORMS)[number] | null {
  if (!url) return null;
  const u = url.toLowerCase();
  if (u.includes('leetcode.com')) return 'leetcode';
  if (u.includes('geeksforgeeks.org')) return 'gfg';
  if (u.includes('takeuforward.org')) return 'tuf';
  if (u.includes('naukri.com') || u.includes('codingninjas.com')) return 'naukri';
  if (u.includes('hackerrank.com')) return 'hackerrank';
  return 'custom';
}

const createItemSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  trackKey: z.string().trim().min(1),
  url: z.string().trim().url('URL must be valid').nullable().optional().or(z.literal('')),
  difficulty: z.enum(DIFFICULTIES).nullable().optional(),
  topicName: z.string().trim().max(120).nullable().optional(),
  topicId: z.string().nullable().optional(),
  targetCount: z.number().int().min(1).max(500).nullable().optional(),
  keyInsight: z.string().trim().max(280).optional(),
});

const patchItemSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  url: z.string().trim().url('URL must be valid').nullable().optional().or(z.literal('')),
  platform: z.enum(PLATFORMS).nullable().optional(),
  difficulty: z.enum(DIFFICULTIES).nullable().optional(),
  topicId: z.string().nullable().optional(),
  targetCount: z.number().int().min(1).max(500).nullable().optional(),
  notes: z.string().max(5000).optional(),
  keyInsight: z.string().max(280).optional(),
});

/** Global search across all tracks for Cmd+K command palette. */
itemsRouter.get(
  '/search',
  asyncRoute(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const limit = Math.min(25, Math.max(1, Number(req.query.limit ?? 12) || 12));
    const filter: Record<string, unknown> = {};
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { title: { $regex: escaped, $options: 'i' } },
        { keyInsight: { $regex: escaped, $options: 'i' } },
      ];
    }
    const rows = await Item.find(filter)
      .sort(q ? { revisionStage: -1, order: 1 } : { lastActionAt: -1, order: 1 })
      .limit(limit)
      .lean();
    const trackKeys = [...new Set(rows.map((r) => r.trackKey))];
    const topicIds = [...new Set(rows.map((r) => r.topicId).filter(Boolean))];
    const [tracks, topics] = await Promise.all([
      Track.find({ key: { $in: trackKeys } }).select('key name').lean(),
      topicIds.length ? Topic.find({ _id: { $in: topicIds } }).select('_id name').lean() : [],
    ]);
    const trackMap = new Map(tracks.map((t) => [t.key, t.name]));
    const topicMap = new Map(topics.map((t) => [String(t._id), t.name]));
    res.json(
      rows.map((r) => ({
        ...serializeItem(r),
        trackName: trackMap.get(r.trackKey) ?? r.trackKey,
        topicName: r.topicId ? (topicMap.get(String(r.topicId)) ?? null) : null,
      })),
    );
  }),
);

/** Pre-interview Gotcha skim sheet: all items that have a saved one-line keyInsight. */
itemsRouter.get(
  '/insights',
  asyncRoute(async (req, res) => {
    const trackKey = typeof req.query.trackKey === 'string' && req.query.trackKey !== 'all' ? req.query.trackKey : null;
    const filter: Record<string, unknown> = { keyInsight: { $nin: ['', null] } };
    if (trackKey) filter.trackKey = trackKey;
    const rows = await Item.find(filter).sort({ updatedAt: -1 }).limit(300).lean();
    const trackKeys = [...new Set(rows.map((r) => r.trackKey))];
    const topicIds = [...new Set(rows.map((r) => r.topicId).filter(Boolean))];
    const [tracks, topics] = await Promise.all([
      Track.find({ key: { $in: trackKeys } }).select('key name').lean(),
      topicIds.length ? Topic.find({ _id: { $in: topicIds } }).select('_id name').lean() : [],
    ]);
    const trackMap = new Map(tracks.map((t) => [t.key, t.name]));
    const topicMap = new Map(topics.map((t) => [String(t._id), t.name]));
    res.json(
      rows.map((r) => ({
        ...serializeItem(r),
        trackName: trackMap.get(r.trackKey) ?? r.trackKey,
        topicName: r.topicId ? (topicMap.get(String(r.topicId)) ?? null) : null,
      })),
    );
  }),
);

itemsRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid item id', 'INVALID_ID');
    const [item, logs, today] = await Promise.all([
      Item.findById(id).lean(),
      ReviewLog.find({ itemId: id }).sort({ at: -1 }).limit(100).lean(),
      getToday(),
    ]);
    if (!item) throw notFound('Item not found');
    const [track, topic] = await Promise.all([
      Track.findOne({ key: item.trackKey }).select('name').lean(),
      item.topicId ? Topic.findById(item.topicId).select('name').lean() : null,
    ]);
    res.json({
      item: {
        ...serializeItem(item),
        trackName: track?.name ?? item.trackKey,
        topicName: topic?.name ?? null,
      },
      logs: logs.map((l) => ({ ...l, _id: String(l._id), itemId: String(l.itemId) })),
      today,
    });
  }),
);

itemsRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const data = createItemSchema.parse(req.body);
    const track = await Track.findOne({ key: data.trackKey }).lean();
    if (!track) throw notFound(`Track '${data.trackKey}' not found`);

    const itemKind =
      track.kind === 'theory'
        ? 'theory-question'
        : track.kind === 'aptitude'
          ? 'aptitude-topic'
          : 'problem';

    let topicId: Types.ObjectId | null = null;
    if (data.topicId && Types.ObjectId.isValid(data.topicId)) {
      const existingTopic = await Topic.findOne({ _id: data.topicId, trackKey: track.key });
      if (!existingTopic) throw badRequest('Topic does not belong to this track');
      topicId = existingTopic._id;
    } else if (data.topicName && data.topicName.trim()) {
      const name = data.topicName.trim();
      const maxOrder = await Topic.countDocuments({ trackKey: track.key });
      const topicDoc = await Topic.findOneAndUpdate(
        { trackKey: track.key, name },
        { $setOnInsert: { trackKey: track.key, name, order: maxOrder + 1, officialCount: 1 } },
        { upsert: true, new: true },
      );
      topicId = topicDoc._id;
    } else {
      const firstTopic = await Topic.findOne({ trackKey: track.key }).sort({ order: 1 }).lean();
      topicId = firstTopic?._id ?? null;
    }

    const dup = await Item.findOne({
      trackKey: track.key,
      title: { $regex: `^${data.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
    }).lean();
    if (dup) throw conflict('An item with this title already exists in this track', 'DUPLICATE');

    const cleanUrl = data.url ? data.url : null;
    const count = await Item.countDocuments({ trackKey: track.key });
    const created = await Item.create({
      trackKey: track.key,
      topicId,
      kind: itemKind,
      title: data.title,
      url: cleanUrl,
      platform: detectPlatform(cleanUrl),
      difficulty: itemKind === 'aptitude-topic' ? null : (data.difficulty ?? 'core'),
      targetCount: itemKind === 'aptitude-topic' ? (data.targetCount ?? 20) : null,
      keyInsight: data.keyInsight ?? '',
      isCustom: true,
      order: count + 1,
    });

    res.status(201).json(serializeItem(created));
  }),
);

itemsRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid item id', 'INVALID_ID');
    const data = patchItemSchema.parse(req.body);
    const item = await Item.findById(id);
    if (!item) throw notFound('Item not found');

    if (data.title !== undefined) item.title = data.title;
    if (data.notes !== undefined) item.notes = data.notes;
    if (data.keyInsight !== undefined) item.keyInsight = data.keyInsight.trim();
    if (data.difficulty !== undefined) item.difficulty = data.difficulty;
    if (data.targetCount !== undefined) item.targetCount = data.targetCount;
    if (data.url !== undefined) {
      const cleanUrl = data.url ? data.url : null;
      item.url = cleanUrl;
      if (data.platform === undefined) {
        item.platform = detectPlatform(cleanUrl);
      }
    }
    if (data.platform !== undefined) item.platform = data.platform;
    if (data.topicId !== undefined) {
      if (data.topicId === null) {
        item.topicId = null;
      } else {
        if (!Types.ObjectId.isValid(data.topicId)) throw badRequest('Invalid topicId');
        const t = await Topic.findOne({ _id: data.topicId, trackKey: item.trackKey });
        if (!t) throw badRequest('Topic not found in this track');
        item.topicId = t._id;
      }
    }
    await item.save();
    res.json(serializeItem(item));
  }),
);

itemsRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid item id', 'INVALID_ID');
    const item = await Item.findById(id);
    if (!item) throw notFound('Item not found');
    if (!item.isCustom) {
      throw badRequest('Seeded items cannot be deleted; only custom items are deletable.', 'SEEDED_ITEM');
    }
    await ReviewLog.deleteMany({ itemId: item._id });
    await item.deleteOne();
    res.status(204).end();
  }),
);

itemsRouter.post(
  '/:id/solve',
  asyncRoute(async (req, res) => {
    const updated = await solveItem(String(req.params.id));
    res.json(serializeItem(updated));
  }),
);

itemsRouter.post(
  '/:id/unsolve',
  asyncRoute(async (req, res) => {
    const updated = await unsolveItem(String(req.params.id));
    res.json(serializeItem(updated));
  }),
);

itemsRouter.post(
  '/:id/need-revision',
  asyncRoute(async (req, res) => {
    const updated = await needRevision(String(req.params.id));
    res.json(serializeItem(updated));
  }),
);

itemsRouter.post(
  '/:id/practice',
  asyncRoute(async (req, res) => {
    const { count } = z.object({ count: z.number().int().min(1).max(500) }).parse(req.body);
    const updated = await practiceItem(String(req.params.id), count);
    res.json(serializeItem(updated));
  }),
);

itemsRouter.post(
  '/:id/focus',
  asyncRoute(async (req, res) => {
    const { durationSec, note } = z
      .object({
        durationSec: z.number().min(10).max(14400),
        note: z.string().max(200).optional(),
      })
      .parse(req.body);
    const updated = await logFocusTime(String(req.params.id), durationSec, note);
    res.json(serializeItem(updated));
  }),
);
