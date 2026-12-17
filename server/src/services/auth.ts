import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { Session, User } from '../models/index.js';
import { badRequest, conflict, HttpError } from '../lib/errors.js';

export const SESSION_COOKIE = 'prepdeck_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface AuthUser {
  _id: string;
  name: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionToken?: string;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function extractToken(req: Request): string | null {
  const fromCookie = parseCookie(req.headers.cookie, SESSION_COOKIE);
  if (fromCookie) return fromCookie;
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim() || null;
  return null;
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`,
  );
}

export function clearSessionCookie(res: Response): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`,
  );
}

export async function createSession(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  await Session.create({
    tokenHash: hashToken(rawToken),
    userId,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  return rawToken;
}

export async function getSessionUser(rawToken: string | null): Promise<AuthUser | null> {
  if (!rawToken) return null;
  const sess = await Session.findOne({
    tokenHash: hashToken(rawToken),
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!sess) return null;
  const u = await User.findById(sess.userId).select('name email').lean();
  if (!u) return null;
  return { _id: String(u._id), name: u.name, email: u.email };
}

export async function revokeSession(rawToken: string | null): Promise<void> {
  if (!rawToken) return;
  await Session.deleteOne({ tokenHash: hashToken(rawToken) });
}

export async function registerUser(params: { name: string; email: string; password: string }) {
  const email = params.email.trim().toLowerCase();
  const name = params.name.trim();
  if (!name) throw badRequest('Name is required');
  if (!email.includes('@')) throw badRequest('Valid email is required');
  if (params.password.length < 6) throw badRequest('Password must be at least 6 characters');

  const existing = await User.findOne({ email }).lean();
  if (existing) throw conflict('An account with this email already exists', 'EMAIL_TAKEN');

  const user = await User.create({
    name,
    email,
    passwordHash: hashPassword(params.password),
  });
  const token = await createSession(String(user._id));
  return {
    user: { _id: String(user._id), name: user.name, email: user.email } as AuthUser,
    token,
  };
}

export async function loginUser(params: { email: string; password: string }) {
  const email = params.email.trim().toLowerCase();
  const user = await User.findOne({ email });
  if (!user || !verifyPassword(params.password, user.passwordHash)) {
    throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }
  const token = await createSession(String(user._id));
  return {
    user: { _id: String(user._id), name: user.name, email: user.email } as AuthUser,
    token,
  };
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  if (newPassword.length < 6) throw badRequest('New password must be at least 6 characters');
  const user = await User.findById(userId);
  if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
    throw new HttpError(401, 'Current password is incorrect', 'INVALID_CREDENTIALS');
  }
  user.passwordHash = hashPassword(newPassword);
  await user.save();
  return { ok: true };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractToken(req);
    const user = await getSessionUser(token);
    if (!user) {
      next(new HttpError(401, 'Authentication required', 'UNAUTHORIZED'));
      return;
    }
    req.user = user;
    req.sessionToken = token ?? undefined;
    next();
  } catch (err) {
    next(err);
  }
}
