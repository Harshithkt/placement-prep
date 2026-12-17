import { Router } from 'express';
import { z } from 'zod';
import {
  Conversation,
  DayLog,
  Item,
  ReviewLog,
  Settings,
  StudyPlan,
  Topic,
  Track,
} from '../models/index.js';
import { badRequest } from '../lib/errors.js';
import { asyncRoute } from './tracks.js';

export const backupRouter = Router();

backupRouter.get(
  '/backup',
  asyncRoute(async (_req, res) => {
    const [tracks, topics, items, reviewLogs, dayLogs, studyPlans, conversations, settings] =
      await Promise.all([
        Track.find().lean(),
        Topic.find().lean(),
        Item.find().lean(),
        ReviewLog.find().lean(),
        DayLog.find().lean(),
        StudyPlan.find().lean(),
        Conversation.find().lean(),
        Settings.find().lean(),
      ]);

    const payload = {
      app: 'PrepDeck',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: { tracks, topics, items, reviewLogs, dayLogs, studyPlans, conversations, settings },
    };

    res.setHeader('Content-Disposition', 'attachment; filename="prepdeck-backup.json"');
    res.json(payload);
  }),
);

const restoreSchema = z.object({
  app: z.literal('PrepDeck').optional(),
  version: z.number().int().min(1).optional(),
  data: z.object({
    tracks: z.array(z.record(z.any())),
    topics: z.array(z.record(z.any())),
    items: z.array(z.record(z.any())),
    reviewLogs: z.array(z.record(z.any())).default([]),
    dayLogs: z.array(z.record(z.any())).default([]),
    studyPlans: z.array(z.record(z.any())).default([]),
    conversations: z.array(z.record(z.any())).default([]),
    settings: z.array(z.record(z.any())).default([]),
  }),
});

backupRouter.post(
  '/restore',
  asyncRoute(async (req, res) => {
    const parsed = restoreSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(
        `Invalid backup JSON: ${parsed.error.issues[0]?.message ?? 'malformed shape'}`,
        'INVALID_BACKUP',
      );
    }
    const { tracks, topics, items, reviewLogs, dayLogs, studyPlans, conversations, settings } =
      parsed.data.data;

    await Promise.all([
      Track.deleteMany({}),
      Topic.deleteMany({}),
      Item.deleteMany({}),
      ReviewLog.deleteMany({}),
      DayLog.deleteMany({}),
      StudyPlan.deleteMany({}),
      Conversation.deleteMany({}),
      Settings.deleteMany({}),
    ]);

    if (tracks.length) await Track.insertMany(tracks);
    if (topics.length) await Topic.insertMany(topics);
    if (items.length) await Item.insertMany(items);
    if (reviewLogs.length) await ReviewLog.insertMany(reviewLogs);
    if (dayLogs.length) await DayLog.insertMany(dayLogs);
    if (studyPlans.length) await StudyPlan.insertMany(studyPlans);
    if (conversations.length) await Conversation.insertMany(conversations);
    if (settings.length) await Settings.insertMany(settings);

    res.json({
      ok: true,
      counts: {
        tracks: tracks.length,
        topics: topics.length,
        items: items.length,
        reviewLogs: reviewLogs.length,
        dayLogs: dayLogs.length,
        studyPlans: studyPlans.length,
        conversations: conversations.length,
      },
    });
  }),
);

backupRouter.post(
  '/reset',
  asyncRoute(async (req, res) => {
    const { keepCustom } = z.object({ keepCustom: z.boolean().default(true) }).parse(req.body ?? {});

    if (!keepCustom) {
      await Item.deleteMany({ isCustom: true });
    }
    await Item.updateMany(
      {},
      {
        $set: {
          revisionStage: 0,
          nextReviewAt: null,
          lastActionAt: null,
          solveCount: 0,
          practicedCount: 0,
        },
      },
    );
    await Promise.all([
      ReviewLog.deleteMany({}),
      DayLog.deleteMany({}),
      StudyPlan.deleteMany({}),
      Settings.updateOne({ singleton: 'settings' }, { $set: { bestStreak: 0 } }),
    ]);

    res.json({ ok: true });
  }),
);
