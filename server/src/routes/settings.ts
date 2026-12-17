import { Router } from 'express';
import { z } from 'zod';
import { isValidTimezone } from '../lib/date.js';
import { badRequest } from '../lib/errors.js';
import { getSettings } from '../services/settings.js';
import { asyncRoute } from './tracks.js';

export const settingsRouter = Router();

const patchSchema = z.object({
  timezone: z.string().trim().min(1).max(64).optional(),
  dailySolveGoal: z.number().int().min(1).max(100).optional(),
  dailyReviewGoal: z.number().int().min(1).max(200).optional(),
  theme: z.enum(['dark', 'light']).optional(),
  defaultCodeLanguage: z.enum(['C++', 'Java', 'Python', 'JavaScript']).optional(),
  nebiusModel: z.string().trim().max(120).optional(),
  emailDigestEnabled: z.boolean().optional(),
  emailRecipient: z.string().trim().max(160).optional(),
  emailDigestTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'emailDigestTime must be HH:MM (24h)')
    .optional(),
});

function pickSettings(s: any) {
  return {
    timezone: s.timezone,
    dailySolveGoal: s.dailySolveGoal,
    dailyReviewGoal: s.dailyReviewGoal,
    theme: s.theme,
    defaultCodeLanguage: s.defaultCodeLanguage,
    nebiusModel: s.nebiusModel,
    bestStreak: s.bestStreak,
    emailDigestEnabled: Boolean(s.emailDigestEnabled),
    emailRecipient: s.emailRecipient ?? '',
    emailDigestTime: s.emailDigestTime || '08:00',
    lastDigestSentDate: s.lastDigestSentDate ?? null,
  };
}

settingsRouter.get(
  '/',
  asyncRoute(async (_req, res) => {
    const s = await getSettings();
    res.json(pickSettings(s));
  }),
);

settingsRouter.patch(
  '/',
  asyncRoute(async (req, res) => {
    const data = patchSchema.parse(req.body);
    if (data.timezone && !isValidTimezone(data.timezone)) {
      throw badRequest(`Invalid timezone '${data.timezone}'`);
    }
    const s = await getSettings();
    Object.assign(s, data);
    await s.save();
    res.json(pickSettings(s));
  }),
);
