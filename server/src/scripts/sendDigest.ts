/**
 * Standalone CLI runner for Modal's scheduled cron job.
 * Checks Settings (timezone, emailDigestEnabled, emailDigestTime, lastDigestSentDate)
 * and sends today's morning briefing once per local day (or immediately with --force).
 */
import mongoose from 'mongoose';
import { formatInTimeZone } from 'date-fns-tz';
import { config, smtpEnabled } from '../config.js';
import { Settings } from '../models/index.js';
import { todayISO } from '../lib/date.js';
import { sendDailyDigestEmail } from '../services/emailDigest.js';
import { getSettings } from '../services/settings.js';

async function main() {
  const force = process.argv.includes('--force');
  if (!smtpEnabled()) {
    console.log('[PrepDeck Cron] SMTP not configured — skipping.');
    return;
  }

  await mongoose.connect(config.mongoUri);
  try {
    const settings = await getSettings();
    const tz = settings.timezone || config.defaultTimezone;
    const now = new Date();
    const localToday = todayISO(tz, now);
    const currentHHMM = formatInTimeZone(now, tz, 'HH:mm');
    const targetHHMM = settings.emailDigestTime || '08:00';

    if (!force) {
      if (!settings.emailDigestEnabled) {
        console.log('[PrepDeck Cron] emailDigestEnabled=false — skipping.');
        return;
      }
      if (settings.lastDigestSentDate === localToday) {
        console.log(`[PrepDeck Cron] Already sent for ${localToday} — skipping.`);
        return;
      }
      if (currentHHMM < targetHHMM) {
        console.log(`[PrepDeck Cron] Local time ${currentHHMM} < target ${targetHHMM} (${tz}) — waiting.`);
        return;
      }
      const claim = await Settings.updateOne(
        { singleton: 'settings', lastDigestSentDate: { $ne: localToday } },
        { $set: { lastDigestSentDate: localToday } },
      );
      if (claim.modifiedCount === 0) {
        console.log(`[PrepDeck Cron] Already claimed for ${localToday} — skipping.`);
        return;
      }
    }

    const res = await sendDailyDigestEmail();
    console.log(`[PrepDeck Cron] Sent daily briefing to ${res.to} (${res.subject})`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('[PrepDeck Cron] Failed:', err?.message ?? err);
  process.exit(1);
});
