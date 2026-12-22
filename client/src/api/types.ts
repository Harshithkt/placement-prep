/* Shared API types — mirror of server responses. Keep in sync with server/src. */

export type ItemKind = 'problem' | 'theory-question' | 'aptitude-topic';
export type Difficulty = 'basic' | 'core' | 'pro';
export type Platform = 'leetcode' | 'gfg' | 'tuf' | 'naukri' | 'hackerrank' | 'custom';
export type ItemStatus = 'unsolved' | 'in-progress' | 'solved' | 'mastered';
export type TrackKind = 'dsa' | 'sql' | 'theory' | 'aptitude';
export type TrackGroup = 'Core Sheets' | 'CS Fundamentals' | 'Aptitude';

export interface Item {
  _id: string;
  id: string;
  trackKey: string;
  topicId: string | null;
  subtopic?: string | null;
  kind: ItemKind;
  title: string;
  url: string | null;
  platform: Platform | null;
  difficulty: Difficulty | null;
  revisionStage: 0 | 1 | 2 | 3 | 4;
  nextReviewAt: string | null; // YYYY-MM-DD
  lastActionAt: string | null;
  solveCount: number;
  practicedCount: number;
  targetCount: number | null;
  notes: string;
  keyInsight: string;
  totalTimeSec: number;
  isCustom: boolean;
  order: number;
  status: ItemStatus;
  createdAt: string;
  updatedAt: string;
}

/** Due-queue / detail items are enriched with names. */
export interface ItemWithContext extends Item {
  trackName: string;
  topicName: string | null;
}

export interface Counts {
  total: number;
  unsolved: number;
  inProgress: number;
  solved: number; // stages 1–3 (in revision)
  mastered: number;
  due: number; // due today + overdue
  overdue: number;
}

export interface Track {
  _id: string;
  key: string;
  name: string;
  subtitle: string;
  kind: TrackKind;
  group: TrackGroup;
  icon: string; // lucide icon name
  accent: string; // tailwind text-* class
  order: number;
  sourceUrl: string | null;
  description: string;
  counts: Counts;
  progress: number; // % (solved+mastered)/total
  masteredPct: number;
  resume: { topicName: string | null; title: string } | null;
}

export interface Topic {
  _id: string;
  trackKey: string;
  name: string;
  order: number;
  officialCount: number;
  counts: Counts;
  done: number;
  progress: number;
}

export interface TrackDetailResponse {
  track: Track;
  topics: Topic[];
  today: string;
}

export interface ItemsQuery {
  q?: string;
  status?: 'all' | 'unsolved' | 'solved' | 'mastered' | 'due' | 'in-progress';
  difficulty?: Difficulty | 'all';
  topicIds?: string[]; // sent comma-separated
  sort?: 'default' | 'difficulty' | 'due';
  hideSolved?: boolean;
  page?: number;
}

export interface ItemsResponse {
  items: Item[];
  total: number;
  page: number;
  pageSize: number;
  today: string;
}

export type ReviewAction =
  | 'SOLVE'
  | 'REVIEW_REMEMBERED'
  | 'REVIEW_FAST'
  | 'REVIEW_FORGOT'
  | 'SNOOZE'
  | 'RESET'
  | 'NEED_REVISION'
  | 'PRACTICE'
  | 'FOCUS'
  | 'MASTERED';

export type MistakeType = 'edge_case' | 'concept_gap' | 'silly_error' | 'needed_hint' | 'timeout';

export interface ReviewLogEntry {
  _id: string;
  itemId: string;
  action: ReviewAction;
  stageFrom: number;
  stageTo: number;
  at: string;
  date: string | null;
  mistakeType?: MistakeType | null;
  durationSec?: number | null;
  note?: string;
}

export interface ItemDetailResponse {
  item: ItemWithContext;
  logs: ReviewLogEntry[];
  today: string;
}

export interface DueResponse {
  today: string;
  items: ItemWithContext[];
  counts: { dueToday: number; overdue: number; doneToday: number; total: number };
  reviewedToday: ItemWithContext[]; // items reviewed or solved today (recent first)
}

export interface DaySeriesPoint {
  date: string;
  solved: number;
  reviewed: number;
  practiced: number;
  aiAsks: number;
  focusMinutes?: number;
  total: number;
}

export type TaskType = 'solve' | 'revise' | 'theory' | 'aptitude' | 'mock';
export type TaskStatus = 'todo' | 'done' | 'skipped' | 'rolled';
export type EnergySlot = 'peak' | 'standard' | 'light';
export type PeakEnergy = 'morning' | 'afternoon' | 'evening';

export interface PlanTask {
  _id: string;
  date: string;
  type: TaskType;
  title?: string;
  trackKey?: string | null;
  topicName?: string | null;
  description: string;
  tip?: string;
  whyToday?: string;
  energySlot?: EnergySlot;
  missedCount?: number;
  priorityBoost?: number;
  isMinimumViable?: boolean;
  isLiveSynced?: boolean;
  liveDueItemIds?: string[];
  itemIds: string[];
  minutes: number;
  status: TaskStatus;
}

export interface DashboardResponse {
  today: string;
  timezone: string;
  currentStreak: number;
  bestStreak: number;
  todayActive: boolean;
  goals: {
    solveGoal: number;
    reviewGoal: number;
    solvedToday: number;
    reviewedToday: number;
    practicedToday: number;
    focusMinutesToday: number;
    goalMet: boolean;
  };
  dueCount: number;
  overdueCount: number;
  dueItems: ItemWithContext[];
  hasActivePlan: boolean;
  todayPlan: { planId: string; tasks: PlanTask[] } | null;
  nextPlanTasks: PlanTask[];
  tracks: Track[];
  heatmap: DaySeriesPoint[]; // starts on a Sunday, ends today (~12 weeks)
  last7: DaySeriesPoint[];
}

export interface StatsResponse {
  today: string;
  days: number;
  tracks: { key: string; name: string; accent: string; counts: Counts; progress: number }[];
  overall: { total: number; unsolved: number; inProgress: number; solved: number; mastered: number; completion: number };
  series: DaySeriesPoint[];
  difficultySplit: {
    trackKey: string;
    name: string;
    basic: number;
    core: number;
    pro: number;
    basicDone: number;
    coreDone: number;
    proDone: number;
  }[];
  masteredOverTime: { date: string; mastered: number }[];
  topicTable: {
    topicId: string;
    topic: string;
    trackKey: string;
    trackName: string;
    total: number;
    done: number;
    mastered: number;
    completion: number;
  }[];
  weakestTopics: StatsResponse['topicTable'];
  retention: {
    days: number;
    passed: number;
    fast: number;
    forgot: number;
    retentionPct: number | null;
    totalFocusMinutes: number;
    topicRetention: {
      topicId: string;
      topic: string;
      trackKey: string;
      trackName: string;
      passed: number;
      fast: number;
      forgot: number;
      total: number;
      retentionPct: number;
    }[];
    weakest3: {
      topicId: string;
      topic: string;
      trackKey: string;
      trackName: string;
      passed: number;
      fast: number;
      forgot: number;
      total: number;
      retentionPct: number;
    }[];
    mistakeBreakdown: { type: MistakeType; count: number; pct: number }[];
    topMistakePattern: { count: number; topic: string; mistake: MistakeType } | null;
    timeByTopic: {
      topicId: string;
      topic: string;
      trackKey: string;
      trackName: string;
      totalMinutes: number;
      itemCount: number;
      avgMinutes: number;
    }[];
  };
  heatmap: DaySeriesPoint[];
}

export interface Settings {
  timezone: string;
  dailySolveGoal: number;
  dailyReviewGoal: number;
  theme: 'dark' | 'light';
  defaultCodeLanguage: 'C++' | 'Java' | 'Python' | 'JavaScript';
  nebiusModel: string;
  bestStreak: number;
  emailDigestEnabled?: boolean;
  emailRecipient?: string;
  emailDigestTime?: string;
  lastDigestSentDate?: string | null;
}

export interface EmailNotificationStatus {
  smtpConfigured: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpUserMasked: string;
  emailDigestEnabled: boolean;
  emailRecipient: string;
  emailDigestTime: string;
  lastDigestSentDate: string | null;
}

export interface EmailDigestPreview {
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

export interface ImportPreviewRow {
  line: number;
  title: string;
  url: string | null;
  difficulty: Difficulty | null;
  topicName: string | null;
  duplicate: boolean;
  newTopic: boolean;
}

export interface ImportPreviewResponse {
  rows: ImportPreviewRow[];
  errors: { line: number; message: string }[];
  skipped: number;
}

/* ---------------- AI ---------------- */

export type ChatMode = 'explain' | 'hints' | 'debug' | 'interview';

export interface ChatMessage {
  _id: string;
  role: 'user' | 'assistant';
  content: string;
  at: string;
  feedback: 'up' | 'down' | null;
}

export interface ConversationSummary {
  _id: string;
  title: string;
  mode: ChatMode;
  itemId: string | null;
  preview: string;
  updatedAt: string;
}

export interface Conversation {
  _id: string;
  title: string;
  mode: ChatMode;
  itemId: string | null;
  item: { _id: string; title: string; trackKey: string } | null;
  messages: ChatMessage[];
  updatedAt: string;
}

export interface AiStatus {
  enabled: boolean;
  model: string;
  baseUrlHost: string;
}

export interface AiTestResult {
  ok: boolean;
  model: string;
  latencyMs?: number;
  reply?: string;
  message?: string;
}

/* ---------------- Planner ---------------- */

export type Level = 'beginner' | 'intermediate' | 'advanced';
export type PlanStrategy = 'balanced' | 'dsa-heavy' | 'interview-crunch' | 'cs-aptitude';
export type CoverageMode = 'full-extend' | 'full-deadline' | 'partial';

export interface CatalogTrack extends Track {
  topics: Topic[];
}

export interface BacklogEntry {
  _id: string;
  itemId: string;
  title: string;
  trackKey: string;
  topicName: string | null;
  missedDays: number;
  addedAt: string;
}

export interface PlannerOverrides {
  peakEnergy: PeakEnergy;
  crunchMode: boolean;
  interviewDate: string | null;
  fillFactor: number;
  unlockedTopics: string[];
  backlogItems: BacklogEntry[];
}

export interface PlannerCatalogResponse {
  today: string;
  overrides?: PlannerOverrides;
  tracks: CatalogTrack[];
}

export interface PlanWizard {
  targetRole: string;
  targetDate: string;
  hoursWeekday: number;
  hoursWeekend: number;
  restDay: number | null; // 0=Sun..6=Sat
  strategy: PlanStrategy;
  includedTracks: string[];
  excludedTopicIds: string[];
  priorityTopicIds: string[];
  levels: Record<string, Level>;
  weakTopics: string[];
  priorities: string[];
  customNote: string;
  revisionFirst: boolean;
  peakEnergy?: PeakEnergy;
  crunchMode?: boolean;
  interviewDate?: string | null;
  fillFactor?: number;
  revisionSharePct?: number;
  coverageMode?: CoverageMode;
  parallelDsaFromTrees?: boolean;
}

export interface PlanWeek {
  _id: string;
  n: number;
  focus: string;
  milestone?: string;
  coachNote?: string;
  tasks: PlanTask[];
}

export interface CritiqueChecks {
  passed: boolean;
  retries: number;
  clamped: boolean;
  violations: string[];
}

export interface TrackCoverage {
  trackKey: string;
  trackName: string;
  scheduledCount: number;
  unsolvedCount: number;
  totalItems: number;
  coveragePct: number;
}

export interface PlanTimeSplit {
  revisionMinutes: number;
  newStudyMinutes: number;
  revisionPct: number;
  newStudyPct: number;
  targetRevisionPct: number;
}

export interface StudyPlan {
  _id: string;
  version?: number;
  status: 'active' | 'archived';
  generatedAt: string;
  lastReplannedAt?: string | null;
  model: string;
  source: 'ai' | 'deterministic';
  summary?: string;
  strategyRationale?: string;
  weightOverrides?: Record<string, number>;
  critiqueChecks?: CritiqueChecks;
  coverage?: TrackCoverage[];
  timeSplit?: PlanTimeSplit;
  note: string;
  wizard: PlanWizard;
  weeks: PlanWeek[];
  /** id → minimal item info for every itemId referenced in tasks */
  items: Record<
    string,
    {
      _id: string;
      title: string;
      trackKey: string;
      url?: string | null;
      status: ItemStatus;
      difficulty?: Difficulty | null;
      revisionStage?: number;
      nextReviewAt?: string | null;
    }
  >;
}

export interface ReviewForecastDay {
  date: string;
  count: number;
  reviewMinutes: number;
  effectiveCapacityMinutes: number;
  newLearningMinutes: number;
  sharePct: number;
  pressure: 'low' | 'moderate' | 'heavy';
  overdueIncluded: number;
  sampleTitles: string[];
}

export interface ReviewForecastResponse {
  today: string;
  days: number;
  totalDue: number;
  totalMinutes: number;
  peakDay: { date: string; count: number; minutes: number } | null;
  heavyDaysCount: number;
  warning: string | null;
  forecast: ReviewForecastDay[];
}

export interface TrackProjection {
  trackKey: string;
  trackName: string;
  included: boolean;
  solvedItems: number;
  totalItems: number;
  remainingItems: number;
  avgMinutesPerItem: number;
  remainingMinutes: number;
  remainingHours: number;
  soloDaysNeeded: number;
  soloFinishDate: string;
  parallelDaysNeeded: number;
  parallelFinishDate: string;
}

export interface FinishProjectionResponse {
  today: string;
  hoursPerDay: number;
  fillFactor: number;
  effectiveDailyMinutes: number;
  netNewLearningMinutesPerDay: number;
  totalRemainingHours: number;
  overallDaysNeeded: number;
  overallFinishDate: string;
  targetDate: string | null;
  daysToTarget: number | null;
  onTrack: boolean | null;
  requiredHoursPerDay: number | null;
  tracks: TrackProjection[];
}

export interface VelocityRow {
  trackKey: string;
  trackName: string;
  difficulty: 'basic' | 'core' | 'pro' | 'default';
  defaultMinutes: number;
  emaMinutes: number;
  sampleCount: number;
  lastActual: number | null;
  isPersonalized: boolean;
}

export interface AdherenceResponse {
  today: string;
  days: number;
  trackedDays: number;
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  overallAdherencePct: number | null;
  daily: { date: string; plannedMinutes: number; actualMinutes: number; adherencePct: number | null }[];
}

export interface DependencyNode {
  topicId: string;
  trackKey: string;
  name: string;
  order: number;
  done: number;
  total: number;
  pct: number;
  prereqs: { name: string; pct: number; met: boolean }[];
  unlocked: boolean;
  manuallyUnlocked: boolean;
}

export interface SundayReviewResponse {
  today: string;
  weekWindow: { from: string; to: string };
  adherencePct: number | null;
  plannedMinutes7d: number;
  actualMinutes7d: number;
  retentionPct: number | null;
  reviewsPassed7d: number;
  reviewsForgot7d: number;
  next7dDueReviews: number;
  next7dReviewMinutes: number;
  weakestTopics: {
    topicId: string;
    topicName: string;
    trackKey: string;
    forgot: number;
    passed: number;
    totalReviews: number;
    forgotRate: number;
    weightMultiplier: number;
  }[];
  backlogCount: number;
  personalizedVelocityCount: number;
  velocityHighlights: VelocityRow[];
  recommendation: string;
}

export interface MvdResponse {
  today: string;
  totalMinutes: number;
  dueCount: number;
  items: {
    _id: string;
    title: string;
    trackKey: string;
    revisionStage: number;
    keyInsight: string;
    estMinutes: number;
  }[];
  summary: string;
}

export interface ReplanResponse {
  plan: StudyPlan;
  replanMeta: {
    horizon: { from: string; to: string };
    frozenPastTasks: number;
    boostedItems: number;
    movedToBacklog: number;
    critiqueChecks: CritiqueChecks;
  };
}

export interface AuthUser {
  _id: string;
  name: string;
  email: string;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  hasUsers: boolean;
  user: AuthUser | null;
}

export interface ApiErrorBody {
  message: string;
  code: string;
}

/* ---------------- Code & SQL Workbench ---------------- */

export type CodeLang = 'cpp' | 'python' | 'javascript' | 'java';

export interface FunctionSpec {
  methodName: string;
  params: { name: string; type: string }[];
  returnType: string;
  inPlace?: boolean;
  unordered?: boolean;
}

export interface DsaTestCase {
  name: string;
  input: string;
  expectedOutput: string;
}

export interface WorkbenchData {
  statement: string;
  functionSpec?: FunctionSpec | null;
  codeByLang: Record<string, string>;
  dsaTests: DsaTestCase[];
  sqlSchema: string;
  sqlExpected: { columns: string[]; rows: unknown[][] } | null;
}

export interface WorkbenchResponse {
  item: ItemWithContext & { trackKind: TrackKind };
  today: string;
  isSql: boolean;
  needsGenerate?: boolean;
  workbench: WorkbenchData;
}

export interface DsaCaseResult {
  name: string;
  input: string;
  expectedOutput: string;
  actualOutput: string;
  stdout?: string;
  stderr: string;
  passed: boolean;
  timedOut: boolean;
  runtimeMs: number;
}

export interface DsaRunResult {
  compiled: boolean;
  compileError: string;
  passedCount: number;
  totalCount: number;
  results: DsaCaseResult[];
}

export interface SqlRunResult {
  ok: boolean;
  error: string;
  columns: string[];
  rows: unknown[][];
  rowCount: number;
  runtimeMs: number;
  passed: boolean | null;
  expectedColumns?: string[];
  expectedRows?: unknown[][];
}
