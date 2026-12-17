import { Settings } from '../models/index.js';
import { config } from '../config.js';
import { todayISO } from '../lib/date.js';

export async function getSettings() {
  const s = await Settings.findOneAndUpdate(
    { singleton: 'settings' },
    {
      $setOnInsert: {
        singleton: 'settings',
        timezone: config.defaultTimezone,
        nebiusModel: config.nebius.model,
      },
    },
    { upsert: true, new: true },
  );
  return s!;
}

export async function getTimezone(): Promise<string> {
  return (await getSettings()).timezone || config.defaultTimezone;
}

export async function getToday(): Promise<string> {
  return todayISO(await getTimezone());
}

export async function getModel(): Promise<string> {
  const s = await getSettings();
  return s.nebiusModel?.trim() || config.nebius.model;
}
