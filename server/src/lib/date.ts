/**
 * IST-safe, date-only helpers. All scheduling in PrepDeck uses 'YYYY-MM-DD' strings
 * computed in the user's configured timezone. Never use toISOString().slice(0,10)
 * for "today" — that is UTC and flips a day early/late for IST.
 */
import { formatInTimeZone } from 'date-fns-tz';

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isISODate(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** 'YYYY-MM-DD' for the given instant (default now) in the given IANA timezone. */
export function todayISO(timezone: string, now: Date = new Date()): string {
  return formatInTimeZone(now, timezone, 'yyyy-MM-dd');
}

function toUTCDate(iso: string): Date {
  if (!isISODate(iso)) throw new Error(`Invalid ISO date: ${iso}`);
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUTCDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Add n calendar days to an ISO date. Pure calendar arithmetic, no hours. */
export function addDaysISO(iso: string, n: number): string {
  const dt = toUTCDate(iso);
  dt.setUTCDate(dt.getUTCDate() + n);
  return fromUTCDate(dt);
}

/** Whole calendar days from a to b (b - a). */
export function diffDaysISO(a: string, b: string): number {
  return Math.round((toUTCDate(b).getTime() - toUTCDate(a).getTime()) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday for an ISO date. */
export function weekdayISO(iso: string): number {
  return toUTCDate(iso).getUTCDay();
}

export function isWeekendISO(iso: string): boolean {
  const d = weekdayISO(iso);
  return d === 0 || d === 6;
}

/** Inclusive range of ISO dates. */
export function rangeISO(from: string, to: string): string[] {
  const out: string[] = [];
  const n = diffDaysISO(from, to);
  for (let i = 0; i <= n; i++) out.push(addDaysISO(from, i));
  return out;
}
