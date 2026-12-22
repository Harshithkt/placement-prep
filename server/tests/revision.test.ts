import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { DayLog, Item, ReviewLog, Session, Settings, StudyPlan, Topic, Track, User } from '../src/models/index.js';
import {
  dueQueue,
  needRevision,
  practiceItem,
  reviewItem,
  snoozeItem,
  solveItem,
  unsolveItem,
} from '../src/services/revision.js';
import { computeStreaks } from '../src/services/stats.js';
import { runSeed } from '../src/seeds/index.js';
import { createApp } from '../src/index.js';

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
}, 60_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    Track.deleteMany({}),
    Topic.deleteMany({}),
    Item.deleteMany({}),
    ReviewLog.deleteMany({}),
    DayLog.deleteMany({}),
    StudyPlan.deleteMany({}),
    Settings.deleteMany({}),
    User.deleteMany({}),
    Session.deleteMany({}),
  ]);
  await Settings.create({ singleton: 'settings', timezone: 'Asia/Kolkata' });
});

describe('3/7/30 Spaced Revision Engine (§5)', () => {
  async function makeProblem(title = 'Two Sum') {
    await Track.create({
      key: 'dsa-a2z',
      name: 'DSA',
      kind: 'dsa',
      group: 'Core Sheets',
      order: 1,
    });
    const topic = await Topic.create({ trackKey: 'dsa-a2z', name: 'Arrays', order: 1, officialCount: 1 });
    return Item.create({
      trackKey: 'dsa-a2z',
      topicId: topic._id,
      kind: 'problem',
      title,
      difficulty: 'basic',
    });
  }

  it('follows 0 -> 1 (+3) -> 2 (+7) -> 3 (+30) -> 4 (mastered, null) across year-end', async () => {
    const item = await makeProblem('Merge Sort');
    const id = String(item._id);

    // Solve on Dec 29 -> D+3 = Jan 1
    const s1 = await solveItem(id, '2026-12-29');
    expect(s1.revisionStage).toBe(1);
    expect(s1.nextReviewAt).toBe('2027-01-01');
    expect(s1.solveCount).toBe(1);

    // Solving again while in revision throws 409
    await expect(solveItem(id, '2026-12-29')).rejects.toMatchObject({ status: 409 });

    // Not due on Dec 31; due on Jan 1
    expect((await dueQueue('2026-12-31')).length).toBe(0);
    expect((await dueQueue('2027-01-01')).length).toBe(1);

    // Review 1 late (Jan 3, 2d overdue) -> reschedules FROM TODAY (Jan 3 + 7 = Jan 10)
    const r1 = await reviewItem(id, 'remembered', '2027-01-03');
    expect(r1.revisionStage).toBe(2);
    expect(r1.nextReviewAt).toBe('2027-01-10');

    // Review 2 on Jan 10 -> Jan 10 + 30 = Feb 9
    const r2 = await reviewItem(id, 'remembered', '2027-01-10');
    expect(r2.revisionStage).toBe(3);
    expect(r2.nextReviewAt).toBe('2027-02-09');

    // Review 3 on Feb 9 -> stage 4 mastered, null nextReviewAt
    const r3 = await reviewItem(id, 'remembered', '2027-02-09');
    expect(r3.revisionStage).toBe(4);
    expect(r3.nextReviewAt).toBeNull();
    expect((await dueQueue('2027-12-31')).length).toBe(0);

    // Re-solving mastered keeps stage 4, increments solveCount
    const reSolved = await solveItem(id, '2027-03-01');
    expect(reSolved.revisionStage).toBe(4);
    expect(reSolved.nextReviewAt).toBeNull();
    expect(reSolved.solveCount).toBe(2);

    // Audit trail + DayLog counts
    const logs = await ReviewLog.find({ itemId: item._id }).sort({ at: 1 });
    expect(logs.map((l) => l.action)).toEqual([
      'SOLVE',
      'REVIEW_REMEMBERED',
      'REVIEW_REMEMBERED',
      'REVIEW_REMEMBERED',
      'MASTERED',
      'SOLVE',
    ]);
    const dec29 = await DayLog.findOne({ date: '2026-12-29' });
    expect(dec29?.solved).toBe(1);
    const jan03 = await DayLog.findOne({ date: '2027-01-03' });
    expect(jan03?.reviewed).toBe(1);
  });

  it('restarts at stage 1 (+3d) on forgot, snoozes +1d without incrementing reviewed, and supports manual reset/need-revision', async () => {
    const item = await makeProblem('LRU Cache');
    const id = String(item._id);

    await solveItem(id, '2026-05-01'); // -> 2026-05-04
    await reviewItem(id, 'remembered', '2026-05-04'); // stage 2 -> 2026-05-11

    // Snooze on May 11 -> May 12, stage stays 2, DayLog.reviewed NOT incremented
    const sn = await snoozeItem(id, '2026-05-11');
    expect(sn.revisionStage).toBe(2);
    expect(sn.nextReviewAt).toBe('2026-05-12');
    expect((await DayLog.findOne({ date: '2026-05-11' }))?.reviewed ?? 0).toBe(0);

    // Forgot on May 12 -> back to stage 1, May 15
    const fg = await reviewItem(id, 'forgot', '2026-05-12');
    expect(fg.revisionStage).toBe(1);
    expect(fg.nextReviewAt).toBe('2026-05-15');
    expect((await DayLog.findOne({ date: '2026-05-12' }))?.reviewed).toBe(1);

    // Reset to unsolved
    const un = await unsolveItem(id, '2026-05-13');
    expect(un.revisionStage).toBe(0);
    expect(un.nextReviewAt).toBeNull();

    // Need revision from unsolved -> stage 1, +3d
    const nr = await needRevision(id, '2026-05-13');
    expect(nr.revisionStage).toBe(1);
    expect(nr.nextReviewAt).toBe('2026-05-16');
  });

  it('tracks streaks accurately including mid-session grace for today (§5.4)', async () => {
    await DayLog.insertMany([
      { date: '2026-06-01', solved: 1 },
      { date: '2026-06-02', reviewed: 2 },
      { date: '2026-06-03', practiced: 5 },
      { date: '2026-06-05', solved: 1 },
      { date: '2026-06-06', reviewed: 1 },
    ]);
    // On June 7 (no activity yet today): streak counts up to yesterday (June 5, 6 = 2), best = 3
    const s1 = await computeStreaks('2026-06-07');
    expect(s1.currentStreak).toBe(2);
    expect(s1.bestStreak).toBe(3);

    // Add activity on June 7 -> streak becomes 3
    await DayLog.create({ date: '2026-06-07', solved: 1 });
    const s2 = await computeStreaks('2026-06-07');
    expect(s2.currentStreak).toBe(3);
    expect(s2.bestStreak).toBe(3);
  });

  it('logs aptitude practice and updates practicedCount + DayLog', async () => {
    await Track.create({
      key: 'apt-quant',
      name: 'Aptitude — Quantitative',
      kind: 'aptitude',
      group: 'Aptitude',
      order: 7,
    });
    const item = await Item.create({
      trackKey: 'apt-quant',
      kind: 'aptitude-topic',
      title: 'Percentage',
      targetCount: 20,
      practicedCount: 0,
    });
    const p1 = await practiceItem(String(item._id), 10, '2026-06-10');
    expect(p1.practicedCount).toBe(10);
    expect((await DayLog.findOne({ date: '2026-06-10' }))?.practiced).toBe(10);
  });

  it('supports adaptive fast skip (<2m), mistake journal tagging, gotcha insights, and focus time', async () => {
    const item = await makeProblem('Sliding Window Maximum');
    const id = String(item._id);

    // Solve -> stage 1 (+3d), then fast (<2m) skips R2 straight to stage 3 (+30d)
    await solveItem(id, '2026-07-01');
    const fast1 = await reviewItem(id, 'fast', '2026-07-04', { durationSec: 90 });
    expect(fast1.revisionStage).toBe(3);
    expect(fast1.nextReviewAt).toBe('2026-08-03');
    expect(fast1.totalTimeSec).toBe(90);

    // Forgot with mistakeType logs mistake journal & restarts at stage 1 (+3d)
    const fg = await reviewItem(id, 'forgot', '2026-08-03', { mistakeType: 'edge_case', durationSec: 600 });
    expect(fg.revisionStage).toBe(1);
    expect(fg.nextReviewAt).toBe('2026-08-06');
    expect(fg.totalTimeSec).toBe(690);

    const agent = request.agent(app);
    await agent
      .post('/api/auth/register')
      .send({ name: 'Test User', email: 'test@prepdeck.local', password: 'secret123' })
      .expect(201);

    // Save Gotcha keyInsight & log focus session via API
    await agent.patch(`/api/items/${id}`).send({ keyInsight: 'Use monotonic decreasing deque of indices' }).expect(200);
    await agent.post(`/api/items/${id}/focus`).send({ durationSec: 1500 }).expect(200);

    const insightsRes = await agent.get('/api/items/insights').expect(200);
    expect(insightsRes.body.length).toBe(1);
    expect(insightsRes.body[0].keyInsight).toContain('monotonic');

    const searchRes = await agent.get('/api/items/search?q=monotonic').expect(200);
    expect(searchRes.body.length).toBe(1);
  });
});

describe('Basic Auth (register, login, session cookie, logout, change-password)', () => {
  it('blocks unauthenticated API access and enforces register/login/logout/password lifecycle', async () => {
    await request(app).get('/api/tracks').expect(401);
    const st0 = await request(app).get('/api/auth/status').expect(200);
    expect(st0.body).toMatchObject({ authenticated: false, hasUsers: false, user: null });

    const agent = request.agent(app);
    const reg = await agent
      .post('/api/auth/register')
      .send({ name: 'Harshith', email: 'harshith@prepdeck.local', password: 'password123' })
      .expect(201);
    expect(reg.body.user.email).toBe('harshith@prepdeck.local');

    // Duplicate email rejected with 409
    await request(app)
      .post('/api/auth/register')
      .send({ name: 'Other', email: 'harshith@prepdeck.local', password: 'password123' })
      .expect(409);

    // Authenticated requests succeed
    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.user.name).toBe('Harshith');
    await agent.get('/api/tracks').expect(200);

    // Change password
    await agent
      .post('/api/auth/change-password')
      .send({ currentPassword: 'password123', newPassword: 'newpassword456' })
      .expect(200);

    // Logout revokes session
    await agent.post('/api/auth/logout').expect(200);
    await agent.get('/api/tracks').expect(401);

    // Old password fails, new password succeeds
    await agent
      .post('/api/auth/login')
      .send({ email: 'harshith@prepdeck.local', password: 'password123' })
      .expect(401);
    await agent
      .post('/api/auth/login')
      .send({ email: 'harshith@prepdeck.local', password: 'newpassword456' })
      .expect(200);
    await agent.get('/api/tracks').expect(200);
  });
});

describe('API integration: seeds, import, planner fallback, backup/restore', () => {
  it('seeds all 9 tracks idempotently and supports bulk import + planner + backup/restore', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/register')
      .send({ name: 'Tester', email: 'tester@prepdeck.local', password: 'password123' })
      .expect(201);

    const first = await runSeed(true);
    expect(first.tracks.length).toBe(9);
    expect(first.totalItems).toBe(939);
    expect(first.totalInserted).toBe(939);

    const second = await runSeed(true);
    expect(second.totalInserted).toBe(0);

    // GET /api/tracks
    const tracksRes = await agent.get('/api/tracks').expect(200);
    expect(tracksRes.body.length).toBe(9);

    // Bulk import preview + commit
    const bulkText = `Title | URL | Difficulty | Topic\nCustom Problem A | https://leetcode.com/problems/two-sum | Easy | Arrays\nMerge Sorting | | Medium | Sorting\n`;
    const prev = await agent.post('/api/import/preview').send({ trackKey: 'dsa-a2z', text: bulkText }).expect(200);
    expect(prev.body.rows.length).toBe(2);
    expect(prev.body.rows[1].duplicate).toBe(true);

    const imp = await agent.post('/api/import').send({ trackKey: 'dsa-a2z', text: bulkText }).expect(200);
    expect(imp.body).toEqual({ imported: 1, skipped: 1 });

    // Generate deterministic study plan (no API key required)
    const future = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const planRes = await agent
      .post('/api/plan/generate')
      .send({
        targetRole: 'SDE',
        targetDate: future,
        hoursWeekday: 2,
        hoursWeekend: 4,
        restDay: 0,
        levels: { 'dsa-a2z': 'beginner' },
        weakTopics: ['Dynamic Programming'],
        priorities: ['Placement season soon'],
        revisionFirst: true,
      })
      .expect(201);
    expect(planRes.body.source).toBe('deterministic');
    expect(planRes.body.weeks.length).toBeGreaterThanOrEqual(2);
    const firstTask = planRes.body.weeks[0].tasks.find((t: any) => t.type === 'solve' && t.itemIds.length > 0);
    expect(firstTask).toBeTruthy();

    // Direction 1: Mark plan task DONE -> all linked items become solved (R1, +3d) in Sheets!
    await agent.patch(`/api/plan/tasks/${firstTask._id}`).send({ status: 'done' }).expect(200);
    const afterDoneItems = await Item.find({ _id: { $in: firstTask.itemIds } }).lean();
    expect(afterDoneItems.every((it) => it.revisionStage === 1 && Boolean(it.nextReviewAt))).toBe(true);

    // Unticking plan task back to TODO -> cleanly unticks those freshly solved items in Sheets!
    await agent.patch(`/api/plan/tasks/${firstTask._id}`).send({ status: 'todo' }).expect(200);
    const afterUndoItems = await Item.find({ _id: { $in: firstTask.itemIds } }).lean();
    expect(afterUndoItems.every((it) => it.revisionStage === 0 && it.nextReviewAt === null)).toBe(true);

    // Direction 2: Solving all items directly in Sheets -> automatically ticks the plan task DONE!
    for (const iid of firstTask.itemIds) {
      await agent.post(`/api/items/${iid}/solve`).expect(200);
    }
    const syncedPlan = await agent.get('/api/plan/active').expect(200);
    const syncedTask = syncedPlan.body.weeks.flatMap((w: any) => w.tasks).find((t: any) => t._id === firstTask._id);
    expect(syncedTask.status).toBe('done');

    // Unsolving one item in Sheets -> reverts the plan task back to TODO!
    await agent.post(`/api/items/${firstTask.itemIds[0]}/unsolve`).expect(200);
    const revertedPlan = await agent.get('/api/plan/active').expect(200);
    const revertedTask = revertedPlan.body.weeks.flatMap((w: any) => w.tasks).find((t: any) => t._id === firstTask._id);
    expect(revertedTask.status).toBe('todo');

    // Daily email digest status + HTML/text preview
    const mailSt = await agent.get('/api/notifications/status').expect(200);
    expect(typeof mailSt.body.smtpConfigured).toBe('boolean');
    const mailPrev = await agent.get('/api/notifications/preview').expect(200);
    expect(mailPrev.body.subject).toContain('PrepDeck');
    expect(mailPrev.body.html).toContain('What to focus on today');
    expect(mailPrev.body.summary.plannedTaskCount).toBeGreaterThan(0);

    // Backup -> wipe -> restore round-trip
    const backup = await agent.get('/api/backup').expect(200);
    expect(backup.body.data.items.length).toBe(940);

    await Item.deleteMany({});
    expect(await Item.countDocuments()).toBe(0);

    await agent.post('/api/restore').send(backup.body).expect(200);
    expect(await Item.countDocuments()).toBe(940);
  }, 30_000);
});
