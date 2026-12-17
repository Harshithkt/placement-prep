import OpenAI from 'openai';
import { aiEnabled, config } from '../config.js';
import { getModel, getSettings } from './settings.js';
import { HttpError } from '../lib/errors.js';

export type ChatMode = 'explain' | 'hints' | 'debug' | 'interview';

export const MODE_PARAMS: Record<ChatMode, { temperature: number; max_tokens: number; instruction: string }> = {
  explain: {
    temperature: 0.3,
    max_tokens: 2000,
    instruction:
      'Mode: EXPLAIN. Give the full solution: (1) one-sentence core idea, (2) intuition — why this approach, (3) step-by-step approach, (4) short dry run on a tiny example, (5) code, (6) time & space complexity. Keep it tight; no filler.',
  },
  hints: {
    temperature: 0.5,
    max_tokens: 400,
    instruction:
      'Mode: HINTS. You give ONE hint per reply and never the full solution — unless the user has already received 3 hints in this conversation or explicitly says "I give up". Hint 1: name the underlying concept/data structure. Hint 2: the key observation or invariant. Hint 3: pseudocode skeleton without real code. Count the hints you have given and say which number this is ("Hint 2/3").',
  },
  debug: {
    temperature: 0.2,
    max_tokens: 2000,
    instruction:
      'Mode: DEBUG. The student pastes code that fails or is slow. First quote the exact buggy line(s) and say precisely what is wrong. Give the minimal fix. Then explain the underlying misconception in 2-3 sentences. If the code is correct but inefficient, analyze its complexity and show the optimization instead.',
  },
  interview: {
    temperature: 0.6,
    max_tokens: 1200,
    instruction:
      'Mode: INTERVIEWER. Act as a technical interviewer for the topic of the linked problem. Ask ONE question at a time and wait for the answer. Mix theory, approach design and complexity follow-ups. After 3–5 exchanges, stop and give a verdict: what a real interviewer would conclude, strengths, gaps, and a model answer outline.',
  },
};

export interface ItemContext {
  title: string;
  trackName: string;
  topicName: string | null;
  difficulty: string | null;
  url: string | null;
  notes: string;
}

export function buildSystemPrompt(mode: ChatMode, defaultCodeLanguage: string, item?: ItemContext | null): string {
  const preamble = `You are PrepPilot, a placement-prep mentor for an Indian engineering student preparing for campus placements (SDE intern/graduate roles). Be concise, structured and encouraging — never sycophantic. Answer in markdown: short headings, bullets, code in fenced blocks with the language tag. The student's preferred language is ${defaultCodeLanguage} — use it for all code unless they ask otherwise. Never invent library functions, APIs or LeetCode constraints. If asked something unrelated to placement prep, steer back politely.`;

  const parts = [preamble, MODE_PARAMS[mode].instruction];

  if (item) {
    const truncatedNotes = (item.notes || '').slice(0, 1000);
    const diffLabel =
      item.difficulty === 'basic'
        ? 'Easy'
        : item.difficulty === 'core'
          ? 'Medium'
          : item.difficulty === 'pro'
            ? 'Hard'
            : 'Unset';
    parts.push(
      `Context — the student is working on: "${item.title}" (track: ${item.trackName}, topic: ${item.topicName ?? 'General'}, difficulty: ${diffLabel}). Platform link: ${item.url ?? 'none'}. Their current notes: "${truncatedNotes}".`,
    );
  }
  return parts.join('\n\n');
}

/** Lazy client factory so server boots cleanly even when NEBIUS_API_KEY is absent. */
let cachedClient: OpenAI | null = null;

export function getAiClient(): OpenAI {
  if (!aiEnabled()) {
    throw new HttpError(
      503,
      'PrepPilot is off — add NEBIUS_API_KEY to server/.env and restart. Everything else works.',
      'AI_DISABLED',
    );
  }
  if (!cachedClient) {
    cachedClient = new OpenAI({
      apiKey: config.nebius.apiKey,
      baseURL: config.nebius.baseURL,
      timeout: 60_000,
      maxRetries: 1,
    });
  }
  return cachedClient;
}

/** In-memory sliding window rate limit: 20 requests/min (§8.2). */
const recentRequests: number[] = [];
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;

export function checkAiRateLimit(): void {
  const now = Date.now();
  while (recentRequests.length > 0 && now - recentRequests[0] > RATE_LIMIT_WINDOW_MS) {
    recentRequests.shift();
  }
  if (recentRequests.length >= RATE_LIMIT_MAX) {
    throw new HttpError(429, 'Rate limit hit — wait a few seconds.', 'RATE_LIMIT');
  }
  recentRequests.push(now);
}

/** Friendly error mapping (§8.5). Never leaks API keys or raw stacks. */
export function mapAiError(err: unknown): { status: number; message: string; code: string } {
  if (err instanceof HttpError) {
    return { status: err.status, message: err.message, code: err.code };
  }
  const status = (err as any)?.status ?? (err as any)?.response?.status;
  if (status === 401 || status === 403) {
    return {
      status: 502,
      message: 'Your Nebius API key was rejected — check it at studio.nebius.ai.',
      code: 'AI_AUTH',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message: 'Rate limit hit — wait a few seconds.',
      code: 'AI_RATE_LIMIT',
    };
  }
  if (status === 404) {
    return {
      status: 502,
      message:
        'Model or endpoint not found (404) — verify the model ID in Settings (e.g. Qwen/Qwen3-30B-A3B-Instruct-2507).',
      code: 'AI_NOT_FOUND',
    };
  }
  return {
    status: 502,
    message: 'The AI service is unreachable right now. Try again in a moment.',
    code: 'AI_UPSTREAM',
  };
}

export function getBaseUrlHost(): string {
  try {
    return new URL(config.nebius.baseURL).host;
  } catch {
    return config.nebius.baseURL;
  }
}

export async function testAiConnection(): Promise<{
  ok: boolean;
  model: string;
  latencyMs?: number;
  reply?: string;
  message?: string;
}> {
  const model = await getModel();
  if (!aiEnabled()) {
    return {
      ok: false,
      model,
      message: 'PrepPilot is off — add NEBIUS_API_KEY to server/.env and restart. Everything else works.',
    };
  }
  const start = Date.now();
  try {
    const client = getAiClient();
    const completion = await client.chat.completions.create({
      model,
      messages: [{ role: 'user', content: 'Reply with exactly: PrepPilot online' }],
      max_tokens: 20,
      temperature: 0,
    });
    const reply = completion.choices[0]?.message?.content?.trim() ?? '';
    return {
      ok: true,
      model,
      latencyMs: Date.now() - start,
      reply: reply || 'PrepPilot online',
    };
  } catch (err) {
    const mapped = mapAiError(err);
    return { ok: false, model, message: mapped.message };
  }
}

export async function trimHistory(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  maxMessages = 20,
  maxChars = 8000,
): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  const slice = messages.slice(-maxMessages);
  const kept: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let chars = 0;
  for (let i = slice.length - 1; i >= 0; i--) {
    const m = slice[i];
    if (chars + m.content.length > maxChars && kept.length > 0) break;
    kept.unshift({ role: m.role, content: m.content.slice(0, maxChars) });
    chars += m.content.length;
  }
  return kept;
}

export async function streamAiChat(params: {
  mode: ChatMode;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userMessage: string;
  itemContext?: ItemContext | null;
  signal?: AbortSignal;
}) {
  checkAiRateLimit();
  const [settings, model] = await Promise.all([getSettings(), getModel()]);
  const client = getAiClient();
  const systemPrompt = buildSystemPrompt(params.mode, settings.defaultCodeLanguage || 'C++', params.itemContext);
  const trimmed = await trimHistory(params.history);
  const modeCfg = MODE_PARAMS[params.mode];

  const stream = await client.chat.completions.create(
    {
      model,
      stream: true,
      temperature: modeCfg.temperature,
      max_tokens: modeCfg.max_tokens,
      messages: [
        { role: 'system', content: systemPrompt },
        ...trimmed,
        { role: 'user', content: params.userMessage },
      ],
    },
    { signal: params.signal },
  );

  return { stream, model };
}
