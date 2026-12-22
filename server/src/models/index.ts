import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';

/* ---------------- Track ---------------- */
const trackSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    subtitle: { type: String, default: '' },
    kind: { type: String, enum: ['dsa', 'sql', 'theory', 'aptitude'], required: true },
    group: { type: String, enum: ['Core Sheets', 'CS Fundamentals', 'Aptitude'], required: true },
    icon: { type: String, default: 'BookOpen' },
    accent: { type: String, default: 'text-indigo-400' },
    order: { type: Number, default: 0 },
    sourceUrl: { type: String, default: null },
    description: { type: String, default: '' },
  },
  { timestamps: true },
);
export type TrackT = InferSchemaType<typeof trackSchema>;
export const Track = mongoose.model('Track', trackSchema);

/* ---------------- Topic ---------------- */
const topicSchema = new Schema(
  {
    trackKey: { type: String, required: true, index: true },
    name: { type: String, required: true },
    order: { type: Number, default: 0 },
    officialCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
topicSchema.index({ trackKey: 1, name: 1 }, { unique: true });
export type TopicT = InferSchemaType<typeof topicSchema>;
export const Topic = mongoose.model('Topic', topicSchema);

/* ---------------- Item ---------------- */
export const ITEM_KINDS = ['problem', 'theory-question', 'aptitude-topic'] as const;
export const PLATFORMS = ['leetcode', 'gfg', 'tuf', 'naukri', 'hackerrank', 'custom'] as const;
export const DIFFICULTIES = ['basic', 'core', 'pro'] as const;
export type ItemStatus = 'unsolved' | 'in-progress' | 'solved' | 'mastered';

const itemSchema = new Schema(
  {
    trackKey: { type: String, required: true },
    topicId: { type: Schema.Types.ObjectId, ref: 'Topic', default: null },
    subtopic: { type: String, default: null },
    kind: { type: String, enum: ITEM_KINDS, required: true },
    title: { type: String, required: true, trim: true },
    url: { type: String, default: null },
    platform: { type: String, enum: [...PLATFORMS, null], default: null },
    difficulty: { type: String, enum: [...DIFFICULTIES, null], default: null },
    revisionStage: { type: Number, enum: [0, 1, 2, 3, 4], default: 0 },
    nextReviewAt: { type: String, default: null }, // 'YYYY-MM-DD' only
    lastActionAt: { type: Date, default: null },
    solveCount: { type: Number, default: 0 },
    practicedCount: { type: Number, default: 0 },
    targetCount: { type: Number, default: null },
    notes: { type: String, default: '', maxlength: 5000 },
    keyInsight: { type: String, default: '', maxlength: 280 },
    totalTimeSec: { type: Number, default: 0 },
    workbench: {
      statement: { type: String, default: '' },
      functionSpec: { type: Schema.Types.Mixed, default: null },
      codeByLang: { type: Schema.Types.Mixed, default: {} },
      dsaTests: [
        {
          name: { type: String, default: 'Case' },
          input: { type: String, default: '' },
          expectedOutput: { type: String, default: '' },
        },
      ],
      sqlSchema: { type: String, default: '' },
      sqlExpected: { type: Schema.Types.Mixed, default: null },
    },
    isCustom: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

export function deriveStatus(i: {
  revisionStage: number;
  kind: string;
  practicedCount?: number | null;
  targetCount?: number | null;
}): ItemStatus {
  if (i.revisionStage === 4) return 'mastered';
  if (i.revisionStage >= 1) return 'solved';
  if (
    i.kind === 'aptitude-topic' &&
    (i.practicedCount ?? 0) > 0 &&
    (i.practicedCount ?? 0) < (i.targetCount ?? 20)
  )
    return 'in-progress';
  return 'unsolved';
}

itemSchema.virtual('status').get(function (this: any) {
  return deriveStatus(this);
});

itemSchema.index({ trackKey: 1, topicId: 1 });
itemSchema.index({ nextReviewAt: 1, revisionStage: 1 });
itemSchema.index({ trackKey: 1, revisionStage: 1 });
itemSchema.index({ trackKey: 1, title: 1 });
export type ItemT = InferSchemaType<typeof itemSchema>;
export type ItemDoc = HydratedDocument<ItemT>;
export const Item = mongoose.model('Item', itemSchema);

/* ---------------- ReviewLog ---------------- */
export const REVIEW_ACTIONS = [
  'SOLVE',
  'REVIEW_REMEMBERED',
  'REVIEW_FAST',
  'REVIEW_FORGOT',
  'SNOOZE',
  'RESET',
  'NEED_REVISION',
  'PRACTICE',
  'FOCUS',
  'MASTERED',
] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

export const MISTAKE_TYPES = [
  'edge_case',
  'concept_gap',
  'silly_error',
  'needed_hint',
  'timeout',
] as const;
export type MistakeType = (typeof MISTAKE_TYPES)[number];

const reviewLogSchema = new Schema({
  itemId: { type: Schema.Types.ObjectId, ref: 'Item', required: true },
  action: { type: String, enum: REVIEW_ACTIONS, required: true },
  stageFrom: { type: Number, required: true },
  stageTo: { type: Number, required: true },
  at: { type: Date, default: () => new Date() },
  date: { type: String, default: null }, // local ISO date of the action
  mistakeType: { type: String, enum: [...MISTAKE_TYPES, null], default: null },
  durationSec: { type: Number, default: null },
  note: { type: String },
});
reviewLogSchema.index({ itemId: 1, at: 1 });
reviewLogSchema.index({ date: 1, action: 1 });
export const ReviewLog = mongoose.model('ReviewLog', reviewLogSchema);

/* ---------------- DayLog ---------------- */
const dayLogSchema = new Schema({
  date: { type: String, required: true, unique: true },
  solved: { type: Number, default: 0 },
  reviewed: { type: Number, default: 0 },
  practiced: { type: Number, default: 0 },
  aiAsks: { type: Number, default: 0 },
  focusMinutes: { type: Number, default: 0 },
});
export const DayLog = mongoose.model('DayLog', dayLogSchema);

/* ---------------- StudyPlan (versioned) ---------------- */
export const TASK_TYPES = ['solve', 'revise', 'theory', 'aptitude', 'mock'] as const;
export const TASK_STATUSES = ['todo', 'done', 'skipped', 'rolled'] as const;
export const ENERGY_SLOTS = ['peak', 'standard', 'light'] as const;
export const PEAK_WINDOWS = ['morning', 'afternoon', 'evening'] as const;

const taskSchema = new Schema({
  date: { type: String, required: true },
  type: { type: String, enum: TASK_TYPES, required: true },
  title: { type: String, default: '' },
  trackKey: { type: String, default: null },
  topicName: { type: String, default: null },
  description: { type: String, required: true },
  tip: { type: String, default: '' },
  whyToday: { type: String, default: '' },
  energySlot: { type: String, enum: ENERGY_SLOTS, default: 'standard' },
  missedCount: { type: Number, default: 0 },
  priorityBoost: { type: Number, default: 1 },
  isMinimumViable: { type: Boolean, default: false },
  itemIds: [{ type: Schema.Types.ObjectId, ref: 'Item' }],
  minutes: { type: Number, default: 0 },
  status: { type: String, enum: TASK_STATUSES, default: 'todo' },
});

const studyPlanSchema = new Schema({
  version: { type: Number, default: 1 },
  status: { type: String, enum: ['active', 'archived'], default: 'active', index: true },
  generatedAt: { type: Date, default: () => new Date() },
  lastReplannedAt: { type: Date, default: null },
  model: { type: String, default: 'deterministic' },
  source: { type: String, enum: ['ai', 'deterministic'], default: 'deterministic' },
  summary: { type: String, default: '' },
  strategyRationale: { type: String, default: '' },
  weightOverrides: { type: Schema.Types.Mixed, default: {} },
  critiqueChecks: {
    passed: { type: Boolean, default: true },
    retries: { type: Number, default: 0 },
    clamped: { type: Boolean, default: false },
    violations: { type: [String], default: [] },
  },
  note: { type: String, default: '' },
  wizard: {
    targetRole: String,
    targetDate: String,
    hoursWeekday: Number,
    hoursWeekend: Number,
    restDay: { type: Number, default: null },
    strategy: { type: String, default: 'balanced' },
    includedTracks: [String],
    excludedTopicIds: [String],
    priorityTopicIds: [String],
    levels: { type: Schema.Types.Mixed, default: {} },
    weakTopics: [String],
    priorities: [String],
    customNote: { type: String, default: '' },
    revisionFirst: Boolean,
    peakEnergy: { type: String, enum: PEAK_WINDOWS, default: 'morning' },
    crunchMode: { type: Boolean, default: false },
    interviewDate: { type: String, default: null },
    fillFactor: { type: Number, default: 0.75 },
    revisionSharePct: { type: Number, default: 30 },
    coverageMode: { type: String, enum: ['full-extend', 'full-deadline', 'partial'], default: 'full-extend' },
    parallelDsaFromTrees: { type: Boolean, default: false },
  },
  weeks: [
    {
      n: Number,
      focus: String,
      milestone: { type: String, default: '' },
      coachNote: { type: String, default: '' },
      tasks: [taskSchema],
    },
  ],
});
export const StudyPlan = mongoose.model('StudyPlan', studyPlanSchema);

/* ---------------- TimeLog (L2 adherence + velocity feed) ---------------- */
const timeLogSchema = new Schema({
  date: { type: String, required: true, index: true },
  itemId: { type: Schema.Types.ObjectId, ref: 'Item', default: null },
  trackKey: { type: String, required: true, index: true },
  difficulty: { type: String, enum: ['basic', 'core', 'pro', 'default'], default: 'default' },
  kind: { type: String, enum: ['solve', 'revise', 'theory', 'aptitude', 'focus', 'mvd'], default: 'solve' },
  minutes: { type: Number, required: true, min: 1, max: 600 },
  note: { type: String, default: '' },
  at: { type: Date, default: () => new Date() },
});
timeLogSchema.index({ date: 1, trackKey: 1 });
export const TimeLog = mongoose.model('TimeLog', timeLogSchema);

/* ---------------- VelocityStat (L2 EMA per track + difficulty) ---------------- */
const velocityStatSchema = new Schema({
  trackKey: { type: String, required: true },
  difficulty: { type: String, enum: ['basic', 'core', 'pro', 'default'], required: true },
  emaMinutes: { type: Number, required: true },
  sampleCount: { type: Number, default: 0 },
  lastActual: { type: Number, required: true },
  updatedAt: { type: Date, default: () => new Date() },
});
velocityStatSchema.index({ trackKey: 1, difficulty: 1 }, { unique: true });
export const VelocityStat = mongoose.model('VelocityStat', velocityStatSchema);

/* ---------------- PlanOverride (L3 dependency unlocks, backlog triage, prefs) ---------------- */
const backlogEntrySchema = new Schema({
  itemId: { type: Schema.Types.ObjectId, ref: 'Item', required: true },
  title: { type: String, required: true },
  trackKey: { type: String, required: true },
  topicName: { type: String, default: null },
  missedDays: { type: Number, default: 3 },
  addedAt: { type: String, required: true },
});

const planOverrideSchema = new Schema(
  {
    singleton: { type: String, default: 'overrides', unique: true },
    unlockedTopics: { type: [String], default: [] }, // topic names or IDs manually unlocked
    backlogItems: { type: [backlogEntrySchema], default: [] },
    peakEnergy: { type: String, enum: PEAK_WINDOWS, default: 'morning' },
    crunchMode: { type: Boolean, default: false },
    interviewDate: { type: String, default: null },
    fillFactor: { type: Number, default: 0.75 },
    lastAutoReplanDate: { type: String, default: null },
  },
  { timestamps: true },
);
export const PlanOverride = mongoose.model('PlanOverride', planOverrideSchema);

/* ---------------- Conversation ---------------- */
const messageSchema = new Schema({
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, required: true },
  at: { type: Date, default: () => new Date() },
  feedback: { type: String, enum: ['up', 'down', null], default: null },
});

const conversationSchema = new Schema(
  {
    title: { type: String, default: 'New chat' },
    mode: { type: String, default: 'explain' },
    itemId: { type: Schema.Types.ObjectId, ref: 'Item', default: null },
    messages: [messageSchema],
  },
  { timestamps: true },
);
export const Conversation = mongoose.model('Conversation', conversationSchema);

/* ---------------- Settings (singleton) ---------------- */
const settingsSchema = new Schema(
  {
    singleton: { type: String, default: 'settings', unique: true },
    timezone: { type: String, default: 'Asia/Kolkata' },
    dailySolveGoal: { type: Number, default: 5 },
    dailyReviewGoal: { type: Number, default: 10 },
    theme: { type: String, enum: ['dark', 'light'], default: 'light' },
    defaultCodeLanguage: {
      type: String,
      enum: ['C++', 'Java', 'Python', 'JavaScript'],
      default: 'C++',
    },
    nebiusModel: { type: String, default: '' },
    bestStreak: { type: Number, default: 0 },
    emailDigestEnabled: { type: Boolean, default: false },
    emailRecipient: { type: String, default: '' },
    emailDigestTime: { type: String, default: '08:00' }, // 'HH:MM' local time
    lastDigestSentDate: { type: String, default: null },
  },
  { timestamps: true },
);
export const Settings = mongoose.model('Settings', settingsSchema);

/* ---------------- User & Session (Basic Auth) ---------------- */
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 160 },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true },
);
export const User = mongoose.model('User', userSchema);

const sessionSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  createdAt: { type: Date, default: () => new Date() },
});
export const Session = mongoose.model('Session', sessionSchema);
