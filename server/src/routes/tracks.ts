import { Router, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { Item, Topic } from '../models/index.js';
import { notFound } from '../lib/errors.js';
import { serializeItem } from '../lib/serialize.js';
import { getToday } from '../services/settings.js';
import { topicsWithCounts, tracksWithCounts } from '../services/stats.js';

export const asyncRoute =
  (fn: RequestHandler): RequestHandler =>
  (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);

export const tracksRouter = Router();

tracksRouter.get(
  '/',
  asyncRoute(async (_req, res) => {
    res.json(await tracksWithCounts());
  }),
);

tracksRouter.get(
  '/:key',
  asyncRoute(async (req, res) => {
    const key = String(req.params.key);
    const today = await getToday();
    const allTracks = await tracksWithCounts(today);
    const track = allTracks.find((t) => t.key === key);
    if (!track) throw notFound(`Track '${key}' not found`);
    const topics = await topicsWithCounts(key, today);
    res.json({ track, topics, today });
  }),
);

tracksRouter.get(
  '/:key/items',
  asyncRoute(async (req, res) => {
    const key = String(req.params.key);
    const today = await getToday();
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 500) || 500));

    const filter: Record<string, unknown> = { trackKey: key };

    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.title = { $regex: escaped, $options: 'i' };
    }

    const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : '';
    if (difficulty && difficulty !== 'all' && ['basic', 'core', 'pro'].includes(difficulty)) {
      filter.difficulty = difficulty;
    }

    const topicIdsRaw = typeof req.query.topicIds === 'string' ? req.query.topicIds.trim() : '';
    if (topicIdsRaw) {
      const ids = topicIdsRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => Types.ObjectId.isValid(s))
        .map((s) => new Types.ObjectId(s));
      if (ids.length > 0) filter.topicId = { $in: ids };
    }

    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const hideSolved = req.query.hideSolved === 'true' || req.query.hideSolved === '1';

    if (status === 'unsolved') {
      filter.revisionStage = 0;
    } else if (status === 'in-progress') {
      filter.revisionStage = 0;
      filter.kind = 'aptitude-topic';
      filter.practicedCount = { $gt: 0 };
    } else if (status === 'solved') {
      filter.revisionStage = { $in: [1, 2, 3] };
    } else if (status === 'mastered') {
      filter.revisionStage = 4;
    } else if (status === 'due') {
      filter.revisionStage = { $in: [1, 2, 3] };
      filter.nextReviewAt = { $ne: null, $lte: today };
    } else if (hideSolved) {
      filter.revisionStage = 0;
    }

    const sortParam = typeof req.query.sort === 'string' ? req.query.sort : 'default';

    // Load topic ordering for default sort
    const topics = await Topic.find({ trackKey: key }).select('_id order').lean();
    const topicOrder = new Map(topics.map((t) => [String(t._id), t.order ?? 9999]));

    const allMatched = await Item.find(filter).lean();

    const diffWeight: Record<string, number> = { basic: 1, core: 2, pro: 3 };
    allMatched.sort((a, b) => {
      if (sortParam === 'difficulty') {
        const da = diffWeight[a.difficulty ?? ''] ?? 9;
        const db = diffWeight[b.difficulty ?? ''] ?? 9;
        if (da !== db) return da - db;
      } else if (sortParam === 'due') {
        const ra = a.nextReviewAt ?? '9999-99-99';
        const rb = b.nextReviewAt ?? '9999-99-99';
        if (ra !== rb) return ra.localeCompare(rb);
      }
      const ta = topicOrder.get(String(a.topicId)) ?? 9999;
      const tb = topicOrder.get(String(b.topicId)) ?? 9999;
      if (ta !== tb) return ta - tb;
      return (a.order ?? 0) - (b.order ?? 0) || String(a._id).localeCompare(String(b._id));
    });

    const total = allMatched.length;
    const startIdx = (page - 1) * pageSize;
    const paged = allMatched.slice(startIdx, startIdx + pageSize).map(serializeItem);

    res.json({ items: paged, total, page, pageSize, today });
  }),
);
