import { Router } from 'express';
import { z } from 'zod';
import { StudyPlan } from '../models/index.js';
import { isISODate } from '../lib/date.js';
import {
  deletePlanTask,
  generateStudyPlan,
  getPlannerCatalog,
  hydratePlan,
  replanRollingHorizon,
  rollSingleTask,
  rollTodayTasks,
  triageBacklogItem,
  updatePlanTaskStatus,
} from '../services/planner.js';
import {
  completeMinimumViableDay,
  exportActivePlanIcs,
  getAdherenceReport,
  getDependencyGraph,
  getFinishProjection,
  getMinimumViableDay,
  getReviewForecast,
  getSundayReviewDigest,
  getVelocityReport,
  recordTimeLog,
  toggleTopicUnlock,
  updatePlanOverrides,
} from '../services/plannerEngine.js';
import { asyncRoute } from './tracks.js';

export const planRouter = Router();

planRouter.get(
  '/catalog',
  asyncRoute(async (_req, res) => {
    res.json(await getPlannerCatalog());
  }),
);

planRouter.post(
  '/generate',
  asyncRoute(async (req, res) => {
    const plan = await generateStudyPlan(req.body);
    res.status(201).json(plan);
  }),
);

/** L2.3 Rolling-horizon replan (freezes past history, boosts missed x1.5, moves 3+ misses to backlog, refreshes next 7d). */
planRouter.post(
  '/replan',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        crunchMode: z.boolean().optional(),
        interviewDate: z.string().refine(isISODate).nullable().optional(),
      })
      .optional()
      .parse(req.body);
    res.json(await replanRollingHorizon(body ?? {}));
  }),
);

/** L2.2 14-day review-load pressure forecast. */
planRouter.get(
  '/forecast',
  asyncRoute(async (req, res) => {
    const days = Number(req.query.days ?? 14);
    res.json(await getReviewForecast(Number.isFinite(days) ? days : 14));
  }),
);

/** Pure-math What-if simulator & finish-date projection per track. */
planRouter.get(
  '/projection',
  asyncRoute(async (req, res) => {
    const hoursPerDay = Number(req.query.hoursPerDay ?? 2.5);
    const fill = req.query.fillFactor !== undefined ? Number(req.query.fillFactor) : undefined;
    res.json(await getFinishProjection(hoursPerDay, fill && Number.isFinite(fill) ? fill : undefined));
  }),
);

/** L2.1 Personal Velocity EMA table per (track, difficulty). */
planRouter.get(
  '/velocity',
  asyncRoute(async (_req, res) => {
    res.json({ velocity: await getVelocityReport() });
  }),
);

/** L2.3 Daily adherence report (plannedMinutes vs actualMinutes). */
planRouter.get(
  '/adherence',
  asyncRoute(async (req, res) => {
    const days = Number(req.query.days ?? 14);
    res.json(await getAdherenceReport(Number.isFinite(days) ? days : 14));
  }),
);

/** L3.4 Topic dependency graph with unlock status & manual overrides. */
planRouter.get(
  '/dependencies',
  asyncRoute(async (_req, res) => {
    res.json({ nodes: await getDependencyGraph() });
  }),
);

/** Manual topic unlock/lock override ("I already know trees, skip ahead"). */
planRouter.post(
  '/overrides/unlock',
  asyncRoute(async (req, res) => {
    const { topic, unlock } = z
      .object({
        topic: z.string().min(1).max(100),
        unlock: z.boolean().default(true),
      })
      .parse(req.body);
    res.json({ nodes: await toggleTopicUnlock(topic, unlock) });
  }),
);

/** Update planner overrides (peakEnergy, crunchMode, interviewDate, fillFactor). */
planRouter.patch(
  '/overrides',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        peakEnergy: z.enum(['morning', 'afternoon', 'evening']).optional(),
        crunchMode: z.boolean().optional(),
        interviewDate: z.string().refine(isISODate).nullable().optional(),
        fillFactor: z.number().min(0.5).max(1).optional(),
      })
      .parse(req.body);
    res.json(await updatePlanOverrides(body));
  }),
);

/** Explicit user triage for items missed >=3 days in Backlog. */
planRouter.post(
  '/backlog/:itemId',
  asyncRoute(async (req, res) => {
    const { action } = z.object({ action: z.enum(['reschedule', 'drop']) }).parse(req.body);
    res.json(await triageBacklogItem(String(req.params.itemId), action));
  }),
);

/** Sunday Review Ritual digest (adherence %, weak topics, retention %, velocity highlights). */
planRouter.get(
  '/sunday-review',
  asyncRoute(async (_req, res) => {
    res.json(await getSundayReviewDigest());
  }),
);

/** Minimum Viable Day (15m streak protector). */
planRouter.get(
  '/mvd',
  asyncRoute(async (_req, res) => {
    res.json(await getMinimumViableDay());
  }),
);

planRouter.post(
  '/mvd/complete',
  asyncRoute(async (_req, res) => {
    res.json(await completeMinimumViableDay());
  }),
);

/** ICS calendar export for Google Calendar / Apple Calendar. */
planRouter.get(
  '/export.ics',
  asyncRoute(async (_req, res) => {
    const ics = await exportActivePlanIcs();
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="prepdeck-study-plan.ics"');
    res.send(ics);
  }),
);

planRouter.get(
  '/active',
  asyncRoute(async (_req, res) => {
    const plan = await StudyPlan.findOne({ status: 'active' }).sort({ generatedAt: -1 }).lean();
    res.json(await hydratePlan(plan));
  }),
);

planRouter.get(
  '/archived',
  asyncRoute(async (_req, res) => {
    const plans = await StudyPlan.find({ status: 'archived' }).sort({ generatedAt: -1 }).limit(10).lean();
    const hydrated = await Promise.all(plans.map((p) => hydratePlan(p)));
    res.json(hydrated);
  }),
);

planRouter.patch(
  '/tasks/:taskId',
  asyncRoute(async (req, res) => {
    const { status } = z.object({ status: z.enum(['todo', 'done', 'skipped', 'rolled']) }).parse(req.body);
    res.json(await updatePlanTaskStatus(String(req.params.taskId), status));
  }),
);

planRouter.delete(
  '/tasks/:taskId',
  asyncRoute(async (req, res) => {
    res.json(await deletePlanTask(String(req.params.taskId)));
  }),
);

planRouter.post(
  '/tasks/:taskId/roll',
  asyncRoute(async (req, res) => {
    res.json(await rollSingleTask(String(req.params.taskId)));
  }),
);

planRouter.post(
  '/roll-today',
  asyncRoute(async (_req, res) => {
    res.json(await rollTodayTasks());
  }),
);

/* ---------------- POST /api/timelog ---------------- */
export const timelogRouter = Router();

timelogRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        date: z.string().refine(isISODate).optional(),
        itemId: z.string().nullable().optional(),
        trackKey: z.string().min(1).max(60).optional(),
        difficulty: z.enum(['basic', 'core', 'pro', 'default']).nullable().optional(),
        kind: z.enum(['solve', 'revise', 'theory', 'aptitude', 'focus', 'mvd']).optional(),
        minutes: z.number().min(1).max(300),
        note: z.string().max(300).optional(),
      })
      .parse(req.body);
    res.status(201).json(await recordTimeLog(body));
  }),
);
