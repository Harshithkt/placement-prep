import { Router } from 'express';
import { dashboard, stats } from '../services/stats.js';
import { asyncRoute } from './tracks.js';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/dashboard',
  asyncRoute(async (_req, res) => {
    res.json(await dashboard());
  }),
);

dashboardRouter.get(
  '/stats',
  asyncRoute(async (req, res) => {
    const days = Number(req.query.days ?? 30) || 30;
    res.json(await stats(days));
  }),
);
