import nodemailer from 'nodemailer';
import { formatInTimeZone } from 'date-fns-tz';
import { config, smtpEnabled } from '../config.js';
import { Settings, StudyPlan, User } from '../models/index.js';
import { todayISO } from '../lib/date.js';
import { badRequest } from '../lib/errors.js';
import { hydratePlan } from './planner.js';
import { getMinimumViableDay } from './plannerEngine.js';
import { dueQueue } from './revision.js';
import { getSettings } from './settings.js';
import { computeStreaks } from './stats.js';

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface DailyDigestPayload {
  date: string;
  subject: string;
  html: string;
  text: string;
  summary: {
    dueCount: number;
    overdueCount: number;
    plannedTaskCount: number;
    plannedMinutes: number;
    revisionMinutes: number;
    newStudyMinutes: number;
    currentStreak: number;
  };
}

/** Build today's complete HTML + plain-text morning briefing email. */
export async function buildDailyDigest(): Promise<DailyDigestPayload> {
  const settings = await getSettings();
  const tz = settings.timezone || config.defaultTimezone;
  const today = todayISO(tz);
  const appUrl = config.clientUrl.replace(/\/+$/, '');

  const [dueItems, streaks, activePlanDoc, mvd] = await Promise.all([
    dueQueue(today),
    computeStreaks(today),
    StudyPlan.findOne({ status: 'active' }).sort({ generatedAt: -1 }).lean(),
    getMinimumViableDay(),
  ]);

  const hydrated = activePlanDoc ? await hydratePlan(activePlanDoc) : null;
  const allTasks: any[] = hydrated ? hydrated.weeks.flatMap((w: any) => w.tasks ?? []) : [];

  // Prefer tasks dated `today`; if none exist for today (e.g. plan starts tomorrow or rest day),
  // show the next upcoming study day so the briefing is always actionable!
  let planDateLabel = today;
  let todayTasks = allTasks.filter((t) => t.date === today && t.status !== 'rolled' && t.status !== 'skipped');
  let isNextDayPreview = false;
  if (todayTasks.length === 0 && allTasks.length > 0) {
    const nextDate = [...new Set(allTasks.filter((t) => t.date > today && t.status === 'todo').map((t) => t.date))]
      .sort()[0];
    if (nextDate) {
      todayTasks = allTasks.filter((t) => t.date === nextDate && t.status !== 'rolled' && t.status !== 'skipped');
      planDateLabel = nextDate;
      isNextDayPreview = true;
    }
  }

  const overdueCount = dueItems.filter((i) => i.nextReviewAt && i.nextReviewAt < today).length;
  const plannedMinutes = todayTasks.reduce((s, t) => s + (t.minutes ?? 0), 0);
  const revisionMinutes = todayTasks
    .filter((t) => t.type === 'revise')
    .reduce((s, t) => s + (t.minutes ?? 0), 0);
  const newStudyMinutes = Math.max(0, plannedMinutes - revisionMinutes);

  const prettyDate = formatInTimeZone(new Date(), tz, 'EEE, MMM d');
  const subjectParts: string[] = [];
  if (dueItems.length > 0) subjectParts.push(`${dueItems.length} due review${dueItems.length > 1 ? 's' : ''}`);
  if (todayTasks.length > 0) subjectParts.push(`${todayTasks.length} study block${todayTasks.length > 1 ? 's' : ''} (${plannedMinutes}m)`);
  if (subjectParts.length === 0) subjectParts.push('Keep your streak alive');
  const subject = `PrepDeck (${prettyDate}): ${subjectParts.join(' · ')}`;

  const itemsMap = hydrated?.items ?? {};

  // Plain-text version
  const textLines: string[] = [
    `PrepDeck Daily Briefing — ${prettyDate} (${today})`,
    `Streak: ${streaks.currentStreak} day(s) | Daily Goal: ${settings.dailySolveGoal} solves / ${settings.dailyReviewGoal} reviews`,
    `Time split: ${revisionMinutes}m revision · ${newStudyMinutes}m new study`,
    '',
  ];

  if (dueItems.length > 0) {
    textLines.push(`== DUE REVISIONS (${dueItems.length}${overdueCount > 0 ? `, ${overdueCount} overdue` : ''}) ==`);
    for (const it of dueItems.slice(0, 12)) {
      const stage = `R${it.revisionStage}`;
      const gotcha = it.keyInsight ? ` — Gotcha: ${it.keyInsight}` : '';
      textLines.push(`- [${stage}] ${it.title}${gotcha}`);
    }
    if (dueItems.length > 12) textLines.push(`  ... +${dueItems.length - 12} more at ${appUrl}/revision`);
    textLines.push('');
  } else {
    textLines.push('== DUE REVISIONS ==', 'All caught up on D+3 / D+7 / D+30 reviews!', '');
  }

  textLines.push(
    isNextDayPreview
      ? `== UPCOMING STUDY PLAN (${planDateLabel}) ==`
      : `== TODAY'S STUDY PLAN (${today}) ==`,
  );
  if (todayTasks.length === 0) {
    textLines.push(`No active study plan tasks yet. Create one at ${appUrl}/planner`);
  } else {
    for (const t of todayTasks) {
      const slot = t.energySlot ? `[${String(t.energySlot).toUpperCase()}] ` : '';
      textLines.push(`- ${slot}${t.title || t.type} (${t.minutes}m): ${t.description}`);
      if (t.whyToday) textLines.push(`  Why: ${t.whyToday}`);
    }
  }
  textLines.push(
    '',
    `Busy day? 15-min Minimum Viable Day: ${mvd.summary}`,
    `Open PrepDeck: ${appUrl}`,
  );

  // Clean HTML version matching PrepDeck's light Fingerprint/Linear aesthetic
  const dueHtml =
    dueItems.length === 0
      ? `<p style="margin:0;color:#78756E;font-size:13px;">All caught up on D+3 / D+7 / D+30 spaced revisions.</p>`
      : `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
          ${dueItems
            .slice(0, 12)
            .map((it) => {
              const isOver = Boolean(it.nextReviewAt && it.nextReviewAt < today);
              const badgeBg = isOver ? '#FEF2F2' : '#FFF7ED';
              const badgeColor = isOver ? '#B91C1C' : '#C2410C';
              const solveUrl =
                it.trackKey === 'dsa-a2z' || it.trackKey === 'sql-50'
                  ? `${appUrl}/solve/${String(it._id)}`
                  : `${appUrl}/revision`;
              return `<tr>
                <td style="padding:8px 0;border-bottom:1px solid #ECEBE7;">
                  <span style="display:inline-block;padding:2px 6px;border-radius:4px;background:${badgeBg};color:${badgeColor};font-family:ui-monospace,monospace;font-size:11px;font-weight:600;margin-right:6px;">R${it.revisionStage}${isOver ? ' OVERDUE' : ''}</span>
                  <a href="${solveUrl}" style="color:#181817;font-size:13px;font-weight:600;text-decoration:none;">${escHtml(it.title)}</a>
                  ${
                    it.keyInsight
                      ? `<div style="margin-top:3px;color:#78756E;font-size:12px;">Gotcha: ${escHtml(it.keyInsight)}</div>`
                      : ''
                  }
                </td>
              </tr>`;
            })
            .join('')}
        </table>`;

  const tasksHtml =
    todayTasks.length === 0
      ? `<p style="margin:0;color:#78756E;font-size:13px;">No study plan blocks scheduled for today. <a href="${appUrl}/planner" style="color:#E85A2A;font-weight:600;">Open Study Planner</a></p>`
      : todayTasks
          .map((t) => {
            const isRev = t.type === 'revise';
            const pillBg = isRev ? '#FEF3C7' : '#FFF1EB';
            const pillFg = isRev ? '#92400E' : '#C2410C';
            const chips = (t.itemIds ?? [])
              .slice(0, 6)
              .map((id: string) => {
                const info = itemsMap[id];
                if (!info) return '';
                const href =
                  info.trackKey === 'dsa-a2z' || info.trackKey === 'sql-50'
                    ? `${appUrl}/solve/${id}`
                    : `${appUrl}/tracks/${info.trackKey}?item=${id}`;
                return `<a href="${href}" style="display:inline-block;margin:3px 4px 0 0;padding:2px 8px;border:1px solid #E5E4E0;border-radius:6px;background:#FFFFFF;color:#181817;font-size:11px;text-decoration:none;">${escHtml(info.title)}</a>`;
              })
              .filter(Boolean)
              .join('');

            return `<div style="padding:12px 14px;border:1px solid #E5E4E0;border-radius:10px;background:#FBFBFA;margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="display:inline-block;padding:2px 7px;border-radius:4px;background:${pillBg};color:${pillFg};font-size:11px;font-weight:600;text-transform:uppercase;">${escHtml(t.type)}</span>
                <span style="font-family:ui-monospace,monospace;font-size:11px;color:#78756E;margin-left:8px;">${t.minutes} min · ${escHtml(t.energySlot ?? 'standard')}</span>
              </div>
              <div style="margin-top:6px;font-size:14px;font-weight:600;color:#181817;">${escHtml(t.title || t.description)}</div>
              <div style="margin-top:3px;font-size:12px;color:#57534E;line-height:1.45;">${escHtml(t.description)}</div>
              ${t.whyToday ? `<div style="margin-top:5px;font-size:11px;color:#78756E;">Why today: ${escHtml(t.whyToday)}</div>` : ''}
              ${chips ? `<div style="margin-top:6px;">${chips}</div>` : ''}
            </div>`;
          })
          .join('');

  const html = `<!doctype html>
<html>
<body style="margin:0;padding:24px 12px;background:#F5F5F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#181817;">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E4E0;border-radius:12px;overflow:hidden;">
    <div style="padding:18px 24px;border-bottom:1px solid #E5E4E0;background:#FBFBFA;">
      <div style="font-size:11px;font-family:ui-monospace,monospace;color:#78756E;text-transform:uppercase;letter-spacing:0.06em;">PrepDeck Daily Briefing · ${escHtml(prettyDate)}</div>
      <h1 style="margin:6px 0 0;font-size:19px;font-weight:700;color:#181817;">What to focus on today</h1>
    </div>

    <div style="padding:16px 24px;border-bottom:1px solid #ECEBE7;background:#FFFFFF;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr>
          <td style="width:33%;padding-right:8px;">
            <div style="font-size:11px;color:#78756E;">Streak</div>
            <div style="font-family:ui-monospace,monospace;font-size:16px;font-weight:700;color:#181817;">${streaks.currentStreak}d</div>
          </td>
          <td style="width:33%;padding-right:8px;">
            <div style="font-size:11px;color:#78756E;">Due reviews</div>
            <div style="font-family:ui-monospace,monospace;font-size:16px;font-weight:700;color:#E85A2A;">${dueItems.length}</div>
          </td>
          <td style="width:34%;">
            <div style="font-size:11px;color:#78756E;">Study split</div>
            <div style="font-family:ui-monospace,monospace;font-size:13px;font-weight:600;color:#181817;">${revisionMinutes}m rev · ${newStudyMinutes}m new</div>
          </td>
        </tr>
      </table>
    </div>

    <div style="padding:20px 24px;">
      <h2 style="margin:0 0 10px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#78756E;">1. Due Spaced Revisions (${dueItems.length})</h2>
      ${dueHtml}

      <h2 style="margin:22px 0 10px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#78756E;">
        2. ${isNextDayPreview ? `Next Study Day (${escHtml(planDateLabel)})` : `Today's Study Plan (${escHtml(today)})`}
      </h2>
      ${tasksHtml}

      <div style="margin-top:18px;padding:12px 14px;border:1px solid #F5D0C5;border-radius:10px;background:#FFF7F4;">
        <div style="font-size:12px;font-weight:700;color:#C2410C;">Busy day? 15-min Minimum Viable Day</div>
        <div style="margin-top:3px;font-size:12px;color:#57534E;">${escHtml(mvd.summary)}</div>
      </div>

      <div style="margin-top:20px;text-align:center;">
        <a href="${appUrl}" style="display:inline-block;padding:10px 20px;border-radius:8px;background:#E85A2A;color:#FFFFFF;font-size:13px;font-weight:600;text-decoration:none;">Open PrepDeck Today →</a>
      </div>
    </div>
  </div>
</body>
</html>`;

  return {
    date: today,
    subject,
    html,
    text: textLines.join('\n'),
    summary: {
      dueCount: dueItems.length,
      overdueCount,
      plannedTaskCount: todayTasks.length,
      plannedMinutes,
      revisionMinutes,
      newStudyMinutes,
      currentStreak: streaks.currentStreak,
    },
  };
}

function createTransport() {
  return nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass,
    },
  });
}

export async function sendDailyDigestEmail(toOverride?: string) {
  if (!smtpEnabled()) {
    throw badRequest(
      'SMTP is not configured yet. Add SMTP_USER and SMTP_PASS (e.g. a Gmail App Password) in server/.env and restart the server.',
      'SMTP_NOT_CONFIGURED',
    );
  }
  const settings = await getSettings();
  let recipient = (toOverride ?? settings.emailRecipient ?? '').trim();
  if (!recipient) {
    const firstUser = await User.findOne().select('email').lean();
    recipient = firstUser?.email ?? config.smtp.user;
  }
  if (!recipient || !recipient.includes('@')) {
    throw badRequest('Please enter a valid recipient email address in Settings.');
  }

  const digest = await buildDailyDigest();
  const transporter = createTransport();
  const from = config.smtp.from || `PrepDeck <${config.smtp.user}>`;

  const info = await transporter.sendMail({
    from,
    to: recipient,
    subject: digest.subject,
    text: digest.text,
    html: digest.html,
  });

  await Settings.updateOne(
    { singleton: 'settings' },
    { $set: { lastDigestSentDate: digest.date } },
  );

  return {
    ok: true,
    to: recipient,
    subject: digest.subject,
    messageId: info.messageId,
    date: digest.date,
  };
}

export function getEmailNotificationStatus(settings: any) {
  const rawUser = config.smtp.user;
  const masked = rawUser
    ? rawUser.replace(/^(..).*(@.*)$/, '$1***$2')
    : '';
  return {
    smtpConfigured: smtpEnabled(),
    smtpHost: config.smtp.host,
    smtpPort: config.smtp.port,
    smtpUserMasked: masked,
    emailDigestEnabled: Boolean(settings.emailDigestEnabled),
    emailRecipient: settings.emailRecipient ?? '',
    emailDigestTime: settings.emailDigestTime || '08:00',
    lastDigestSentDate: settings.lastDigestSentDate ?? null,
  };
}

let schedulerStarted = false;

/** Lightweight background ticker: sends daily briefing once per local day at `emailDigestTime`. */
export function startEmailDigestScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const tick = async () => {
    try {
      if (!smtpEnabled()) return;
      const settings = await getSettings();
      if (!settings.emailDigestEnabled) return;

      const tz = settings.timezone || config.defaultTimezone;
      const now = new Date();
      const localToday = todayISO(tz, now);
      if (settings.lastDigestSentDate === localToday) return;

      const currentHHMM = formatInTimeZone(now, tz, 'HH:mm');
      const targetHHMM = settings.emailDigestTime || '08:00';
      if (currentHHMM < targetHHMM) return;

      // Atomically claim today's send slot before dispatching
      const claim = await Settings.updateOne(
        { singleton: 'settings', lastDigestSentDate: { $ne: localToday } },
        { $set: { lastDigestSentDate: localToday } },
      );
      if (claim.modifiedCount === 0) return;

      const res = await sendDailyDigestEmail();
      console.log(`[PrepDeck Email Digest] Sent daily briefing to ${res.to} (${res.subject})`);
    } catch (err) {
      console.error('[PrepDeck Email Digest failed]', (err as Error)?.message ?? err);
    }
  };

  const timer = setInterval(tick, 60_000);
  timer.unref();
}
