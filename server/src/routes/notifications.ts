import { Router } from 'express';
import { z } from 'zod';
import {
  buildDailyDigest,
  getEmailNotificationStatus,
  sendDailyDigestEmail,
} from '../services/emailDigest.js';
import { getSettings } from '../services/settings.js';
import { asyncRoute } from './tracks.js';

export const notificationsRouter = Router();

notificationsRouter.get(
  '/status',
  asyncRoute(async (_req, res) => {
    const s = await getSettings();
    res.json(getEmailNotificationStatus(s));
  }),
);

notificationsRouter.get(
  '/preview',
  asyncRoute(async (_req, res) => {
    res.json(await buildDailyDigest());
  }),
);

notificationsRouter.post(
  '/send-now',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        to: z.string().trim().email('Enter a valid email address').optional(),
      })
      .optional()
      .parse(req.body);
    const result = await sendDailyDigestEmail(body?.to);
    res.json(result);
  }),
);
