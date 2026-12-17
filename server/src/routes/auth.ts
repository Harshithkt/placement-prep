import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/index.js';
import {
  changePassword,
  clearSessionCookie,
  extractToken,
  getSessionUser,
  loginUser,
  registerUser,
  requireAuth,
  revokeSession,
  setSessionCookie,
} from '../services/auth.js';
import { asyncRoute } from './tracks.js';

export const authRouter = Router();

/** Public status check: is a user signed in, and does any account exist yet? */
authRouter.get(
  '/status',
  asyncRoute(async (req, res) => {
    const token = extractToken(req);
    const [user, count] = await Promise.all([getSessionUser(token), User.estimatedDocumentCount()]);
    res.json({
      authenticated: Boolean(user),
      hasUsers: count > 0,
      user,
    });
  }),
);

authRouter.post(
  '/register',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        name: z.string().trim().min(1, 'Name is required').max(80),
        email: z.string().trim().email('Enter a valid email').max(160),
        password: z.string().min(6, 'Password must be at least 6 characters').max(128),
      })
      .parse(req.body);
    const { user, token } = await registerUser(body);
    setSessionCookie(res, token);
    res.status(201).json({ user });
  }),
);

authRouter.post(
  '/login',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        email: z.string().trim().email('Enter a valid email').max(160),
        password: z.string().min(1, 'Password is required').max(128),
      })
      .parse(req.body);
    const { user, token } = await loginUser(body);
    setSessionCookie(res, token);
    res.json({ user });
  }),
);

authRouter.post(
  '/logout',
  asyncRoute(async (req, res) => {
    const token = extractToken(req);
    await revokeSession(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    res.json({ user: req.user });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        currentPassword: z.string().min(1).max(128),
        newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128),
      })
      .parse(req.body);
    res.json(await changePassword(req.user!._id, body.currentPassword, body.newPassword));
  }),
);
