import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { aiEnabled, config } from './config.js';
import { HttpError } from './lib/errors.js';
import { Track } from './models/index.js';
import { runSeed } from './seeds/index.js';
import { getSettings } from './services/settings.js';
import { tracksRouter } from './routes/tracks.js';
import { itemsRouter } from './routes/items.js';
import { revisionsRouter } from './routes/revisions.js';
import { dashboardRouter } from './routes/dashboard.js';
import { settingsRouter } from './routes/settings.js';
import { importRouter } from './routes/import.js';
import { backupRouter } from './routes/backup.js';
import { aiRouter } from './routes/ai.js';
import { authRouter } from './routes/auth.js';
import { planRouter, timelogRouter } from './routes/plan.js';
import { codeRouter } from './routes/code.js';
import { notificationsRouter } from './routes/notifications.js';
import { requireAuth } from './services/auth.js';
import { startEmailDigestScheduler } from './services/emailDigest.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: process.env.NODE_ENV === 'production' ? true : config.clientUrl,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'PrepDeck', aiEnabled: aiEnabled() });
  });

  // Public auth endpoints
  app.use('/api/auth', authRouter);

  // Protect all app data endpoints behind basic session authentication
  app.use('/api', requireAuth);

  app.use('/api/tracks', tracksRouter);
  app.use('/api/items', itemsRouter);
  app.use('/api/revisions', revisionsRouter);
  app.use('/api', dashboardRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/import', importRouter);
  app.use('/api', backupRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/plan', planRouter);
  app.use('/api/timelog', timelogRouter);
  app.use('/api/code', codeRouter);
  app.use('/api/notifications', notificationsRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'API endpoint not found', code: 'NOT_FOUND' });
  });

  // In production (e.g. Modal / Docker), serve the built React SPA from client/dist
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(path.join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Central error handler — never leak stack traces
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      res.status(400).json({
        message: first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Validation error',
        code: 'VALIDATION',
      });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ message: err.message, code: err.code });
      return;
    }
    if ((err as any)?.name === 'CastError') {
      res.status(400).json({ message: 'Invalid identifier', code: 'INVALID_ID' });
      return;
    }
    console.error('[PrepDeck error]', (err as Error)?.message ?? err);
    res.status(500).json({ message: 'Internal server error', code: 'INTERNAL' });
  });

  return app;
}

const isMain = process.argv[1]?.endsWith('src/index.ts') || process.argv[1]?.endsWith('dist/index.js');
if (isMain) {
  (async () => {
    try {
      await mongoose.connect(config.mongoUri);
      await getSettings();
      startEmailDigestScheduler();
      if (!aiEnabled()) {
        console.warn(
          '[PrepDeck] NEBIUS_API_KEY is not set in server/.env — PrepPilot AI chat is disabled and Planner will use the deterministic scheduler. Everything else works normally.',
        );
      }
      const app = createApp();
      app.listen(config.port, '0.0.0.0', () => {
        console.log(`[PrepDeck] API server listening on http://0.0.0.0:${config.port}`);
        // Auto-seed in background if any tracks are missing (never blocks startup timeout!)
        Track.estimatedDocumentCount()
          .then(async (count) => {
            if (count < 9) {
              console.log(`[PrepDeck] Found ${count}/9 tracks — running idempotent seed in background…`);
              const seeded = await runSeed(true);
              console.log(`[PrepDeck] Seed complete: ${seeded.tracks.length} tracks / ${seeded.totalItems} items.`);
            }
          })
          .catch((err) => console.error('[PrepDeck background seed error]', err));
      });
    } catch (err) {
      console.error('[PrepDeck] Failed to start server:', err);
      process.exit(1);
    }
  })();
}
