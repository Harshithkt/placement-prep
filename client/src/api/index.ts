/* Typed fetch wrappers for every /api endpoint. */
import type {
  AdherenceResponse,
  AiStatus,
  AiTestResult,
  AuthStatusResponse,
  AuthUser,
  ChatMode,
  CodeLang,
  Conversation,
  ConversationSummary,
  DashboardResponse,
  DependencyNode,
  DsaRunResult,
  DsaTestCase,
  DueResponse,
  EmailDigestPreview,
  EmailNotificationStatus,
  FinishProjectionResponse,
  FunctionSpec,
  ImportPreviewResponse,
  Item,
  ItemDetailResponse,
  ItemWithContext,
  ItemsQuery,
  ItemsResponse,
  MistakeType,
  MvdResponse,
  PlanTask,
  PlanWizard,
  PlannerCatalogResponse,
  PlannerOverrides,
  ReplanResponse,
  ReviewForecastResponse,
  Settings,
  SqlRunResult,
  StatsResponse,
  StudyPlan,
  SundayReviewResponse,
  Track,
  TrackDetailResponse,
  VelocityRow,
  WorkbenchData,
  WorkbenchResponse,
} from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = 'ERROR',
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'Cannot reach the PrepDeck server. Is `npm run dev` running?', 'NETWORK');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new Event('prepdeck:unauthorized'));
    }
    throw new ApiError(res.status, data?.message ?? `Request failed (${res.status})`, data?.code ?? 'ERROR');
  }
  return data as T;
}

const get = <T>(p: string, signal?: AbortSignal) => request<T>('GET', p, undefined, signal);
const post = <T>(p: string, body?: unknown) => request<T>('POST', p, body ?? {});
const patch = <T>(p: string, body: unknown) => request<T>('PATCH', p, body);
const del = <T>(p: string) => request<T>('DELETE', p);

function qs(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    if (Array.isArray(v)) {
      if (v.length) sp.set(k, v.join(','));
    } else sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const api = {
  /* auth */
  authStatus: (signal?: AbortSignal) => get<AuthStatusResponse>('/auth/status', signal),
  register: (body: { name: string; email: string; password: string }) =>
    post<{ user: AuthUser }>('/auth/register', body),
  login: (body: { email: string; password: string }) =>
    post<{ user: AuthUser }>('/auth/login', body),
  logout: () => post<{ ok: boolean }>('/auth/logout'),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    post<{ ok: boolean }>('/auth/change-password', body),

  /* tracks & items */
  tracks: (signal?: AbortSignal) => get<Track[]>('/tracks', signal),
  track: (key: string, signal?: AbortSignal) => get<TrackDetailResponse>(`/tracks/${key}`, signal),
  trackItems: (key: string, q: ItemsQuery, signal?: AbortSignal) =>
    get<ItemsResponse>(`/tracks/${key}/items${qs(q as Record<string, unknown>)}`, signal),
  item: (id: string, signal?: AbortSignal) => get<ItemDetailResponse>(`/items/${id}`, signal),
  searchItems: (q: string, limit = 12, signal?: AbortSignal) =>
    get<ItemWithContext[]>(`/items/search${qs({ q, limit })}`, signal),
  insights: (trackKey = 'all', signal?: AbortSignal) =>
    get<ItemWithContext[]>(`/items/insights${qs({ trackKey })}`, signal),
  createItem: (body: {
    title: string;
    trackKey: string;
    url?: string | null;
    difficulty?: string | null;
    topicName?: string | null;
    targetCount?: number | null;
    keyInsight?: string;
  }) => post<Item>('/items', body),
  updateItem: (
    id: string,
    body: Partial<
      Pick<Item, 'notes' | 'keyInsight' | 'title' | 'url' | 'difficulty' | 'topicId' | 'targetCount' | 'platform'>
    >,
  ) => patch<Item>(`/items/${id}`, body),
  deleteItem: (id: string) => del<void>(`/items/${id}`),
  solve: (id: string) => post<Item>(`/items/${id}/solve`),
  unsolve: (id: string) => post<Item>(`/items/${id}/unsolve`),
  needRevision: (id: string) => post<Item>(`/items/${id}/need-revision`),
  practice: (id: string, count: number) => post<Item>(`/items/${id}/practice`, { count }),
  logFocus: (id: string, durationSec: number, note?: string) =>
    post<Item>(`/items/${id}/focus`, { durationSec, note }),

  /* revisions */
  due: (signal?: AbortSignal) => get<DueResponse>('/revisions/due', signal),
  review: (
    itemId: string,
    result: 'remembered' | 'fast' | 'forgot',
    opts?: { mistakeType?: MistakeType | null; durationSec?: number | null; note?: string },
  ) => post<Item>(`/revisions/${itemId}/review`, { result, ...opts }),
  snooze: (itemId: string) => post<Item>(`/revisions/${itemId}/snooze`),

  /* dashboard & stats */
  dashboard: (signal?: AbortSignal) => get<DashboardResponse>('/dashboard', signal),
  stats: (days = 30, signal?: AbortSignal) => get<StatsResponse>(`/stats?days=${days}`, signal),

  /* settings */
  settings: (signal?: AbortSignal) => get<Settings>('/settings', signal),
  updateSettings: (body: Partial<Settings>) => patch<Settings>('/settings', body),

  /* import (§6.3 bulk) */
  importPreview: (trackKey: string, text: string) =>
    post<ImportPreviewResponse>('/import/preview', { trackKey, text }),
  import: (trackKey: string, text: string) =>
    post<{ imported: number; skipped: number }>('/import', { trackKey, text }),

  /* backup / restore / reset */
  backupUrl: '/api/backup',
  backup: () => get<Record<string, unknown>>('/backup'),
  restore: (dump: unknown) => post<{ ok: boolean; counts: Record<string, number> }>('/restore', dump),
  reset: (keepCustom: boolean) => post<{ ok: boolean }>('/reset', { keepCustom }),

  /* AI */
  aiStatus: (signal?: AbortSignal) => get<AiStatus>('/ai/models', signal),
  aiTest: () => post<AiTestResult>('/ai/test'),
  conversations: (signal?: AbortSignal) => get<ConversationSummary[]>('/ai/conversations', signal),
  conversation: (id: string, signal?: AbortSignal) => get<Conversation>(`/ai/conversations/${id}`, signal),
  renameConversation: (id: string, title: string) => patch<Conversation>(`/ai/conversations/${id}`, { title }),
  deleteConversation: (id: string) => del<void>(`/ai/conversations/${id}`),
  feedback: (conversationId: string, messageId: string, feedback: 'up' | 'down' | null) =>
    post<{ ok: boolean }>(`/ai/conversations/${conversationId}/messages/${messageId}/feedback`, { feedback }),

  /* planner (L1-L4) */
  planCatalog: (signal?: AbortSignal) => get<PlannerCatalogResponse>('/plan/catalog', signal),
  generatePlan: (wizard: PlanWizard) => post<StudyPlan>('/plan/generate', wizard),
  replan: (body?: { crunchMode?: boolean; interviewDate?: string | null }) =>
    post<ReplanResponse>('/plan/replan', body ?? {}),
  planForecast: (days = 14, signal?: AbortSignal) =>
    get<ReviewForecastResponse>(`/plan/forecast?days=${days}`, signal),
  planProjection: (hoursPerDay: number, fillFactor?: number, signal?: AbortSignal) =>
    get<FinishProjectionResponse>(
      `/plan/projection${qs({ hoursPerDay, fillFactor })}`,
      signal,
    ),
  planVelocity: (signal?: AbortSignal) => get<{ velocity: VelocityRow[] }>('/plan/velocity', signal),
  planAdherence: (days = 14, signal?: AbortSignal) =>
    get<AdherenceResponse>(`/plan/adherence?days=${days}`, signal),
  planDependencies: (signal?: AbortSignal) =>
    get<{ nodes: DependencyNode[] }>('/plan/dependencies', signal),
  toggleTopicUnlock: (topic: string, unlock: boolean) =>
    post<{ nodes: DependencyNode[] }>('/plan/overrides/unlock', { topic, unlock }),
  updatePlanOverrides: (body: Partial<Pick<PlannerOverrides, 'peakEnergy' | 'crunchMode' | 'interviewDate' | 'fillFactor'>>) =>
    patch<PlannerOverrides>('/plan/overrides', body),
  triageBacklog: (itemId: string, action: 'reschedule' | 'drop') =>
    post<PlannerOverrides>(`/plan/backlog/${itemId}`, { action }),
  sundayReview: (signal?: AbortSignal) => get<SundayReviewResponse>('/plan/sunday-review', signal),
  mvd: (signal?: AbortSignal) => get<MvdResponse>('/plan/mvd', signal),
  completeMvd: () => post<{ ok: boolean; date: string; minutes: number }>('/plan/mvd/complete'),
  exportIcsUrl: '/api/plan/export.ics',
  logTime: (body: {
    trackKey: string;
    difficulty?: 'basic' | 'core' | 'pro' | 'default';
    kind?: 'solve' | 'revise' | 'theory' | 'aptitude' | 'focus';
    minutes: number;
    note?: string;
  }) => post<{ emaMinutes: number | null; trackKey: string; difficulty: string }>('/timelog', body),
  activePlan: (signal?: AbortSignal) => get<StudyPlan | null>('/plan/active', signal),
  archivedPlans: (signal?: AbortSignal) => get<StudyPlan[]>('/plan/archived', signal),
  updateTask: (taskId: string, status: PlanTask['status']) => patch<PlanTask>(`/plan/tasks/${taskId}`, { status }),
  deleteTask: (taskId: string) => del<StudyPlan>(`/plan/tasks/${taskId}`),
  rollTask: (taskId: string) => post<StudyPlan>(`/plan/tasks/${taskId}/roll`),
  rollToday: () => post<{ rolled: number; to: string | null }>('/plan/roll-today'),

  /* notifications (daily email digest) */
  emailStatus: (signal?: AbortSignal) => get<EmailNotificationStatus>('/notifications/status', signal),
  emailPreview: (signal?: AbortSignal) => get<EmailDigestPreview>('/notifications/preview', signal),
  sendEmailNow: (to?: string) =>
    post<{ ok: boolean; to: string; subject: string; date: string }>('/notifications/send-now', to ? { to } : {}),

  /* code & sql workbench */
  workbench: (itemId: string, signal?: AbortSignal) => get<WorkbenchResponse>(`/code/workbench/${itemId}`, signal),
  saveWorkbench: (itemId: string, body: Partial<WorkbenchData>) => patch<{ ok: boolean }>(`/code/workbench/${itemId}`, body),
  generateWorkbench: (itemId: string) => post<{ workbench: WorkbenchData }>(`/code/workbench/${itemId}/generate`),
  runDsa: (body: { language: CodeLang; code: string; tests: DsaTestCase[]; functionSpec?: FunctionSpec | null }) =>
    post<DsaRunResult>('/code/run-dsa', body),
  runSql: (body: {
    schemaSql: string;
    query: string;
    expected?: { columns?: string[]; rows?: unknown[][] } | null;
  }) => post<SqlRunResult>('/code/run-sql', body),
};

/* ---------------- SSE chat streaming ---------------- */

export interface ChatStreamHandlers {
  onMeta?: (meta: { conversationId: string; userMessageId: string }) => void;
  onDelta: (delta: string) => void;
  onDone?: (final: { conversationId: string; assistantMessageId: string | null }) => void;
  onError?: (message: string) => void;
}

/**
 * POST /api/ai/chat — streams Server-Sent Events:
 *   data: {"meta":{"conversationId","userMessageId"}}
 *   data: {"delta":"..."}           (many)
 *   data: {"error":"friendly message"}  (optional)
 *   data: {"done":{"conversationId","assistantMessageId"}}
 *   data: [DONE]
 * Abort with the provided AbortSignal ("Stop" button).
 */
export async function streamChat(
  body: { conversationId?: string | null; itemId?: string | null; mode: ChatMode; message: string },
  handlers: ChatStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/ai/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
    handlers.onError?.('Cannot reach the PrepDeck server.');
    return;
  }
  if (!res.ok || !res.body) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = data.message ?? msg;
    } catch {
      /* ignore */
    }
    handlers.onError?.(msg);
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const chunk = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 2);
        if (!chunk.startsWith('data:')) continue;
        const payload = chunk.slice(5).trim();
        if (payload === '[DONE]') return;
        try {
          const evt = JSON.parse(payload);
          if (evt.meta) handlers.onMeta?.(evt.meta);
          else if (typeof evt.delta === 'string') handlers.onDelta(evt.delta);
          else if (evt.error) handlers.onError?.(evt.error);
          else if (evt.done) handlers.onDone?.(evt.done);
        } catch {
          /* ignore malformed */
        }
      }
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') handlers.onError?.('Stream interrupted.');
  }
}
