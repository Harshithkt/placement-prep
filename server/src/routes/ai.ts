import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { aiEnabled } from '../config.js';
import { Conversation, Item, Topic, Track } from '../models/index.js';
import { badRequest, notFound } from '../lib/errors.js';
import {
  getBaseUrlHost,
  mapAiError,
  streamAiChat,
  testAiConnection,
  type ChatMode,
  type ItemContext,
} from '../services/ai.js';
import { dayInc } from '../services/revision.js';
import { getModel, getToday } from '../services/settings.js';
import { asyncRoute } from './tracks.js';

export const aiRouter = Router();

aiRouter.get(
  '/models',
  asyncRoute(async (_req, res) => {
    res.json({
      enabled: aiEnabled(),
      model: await getModel(),
      baseUrlHost: getBaseUrlHost(),
    });
  }),
);

aiRouter.post(
  '/test',
  asyncRoute(async (_req, res) => {
    res.json(await testAiConnection());
  }),
);

aiRouter.get(
  '/conversations',
  asyncRoute(async (_req, res) => {
    const convs = await Conversation.find().sort({ updatedAt: -1 }).limit(50).lean();
    res.json(
      convs.map((c) => {
        const last = c.messages[c.messages.length - 1];
        return {
          _id: String(c._id),
          title: c.title,
          mode: c.mode,
          itemId: c.itemId ? String(c.itemId) : null,
          preview: (last?.content ?? '').replace(/\s+/g, ' ').slice(0, 80),
          updatedAt: c.updatedAt,
        };
      }),
    );
  }),
);

aiRouter.get(
  '/conversations/:id',
  asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid conversation id');
    const c = await Conversation.findById(id).lean();
    if (!c) throw notFound('Conversation not found');
    let item = null;
    if (c.itemId) {
      const it = await Item.findById(c.itemId).select('title trackKey').lean();
      if (it) item = { _id: String(it._id), title: it.title, trackKey: it.trackKey };
    }
    res.json({
      _id: String(c._id),
      title: c.title,
      mode: c.mode,
      itemId: c.itemId ? String(c.itemId) : null,
      item,
      messages: c.messages.map((m) => ({
        _id: String(m._id),
        role: m.role,
        content: m.content,
        at: m.at,
        feedback: m.feedback ?? null,
      })),
      updatedAt: c.updatedAt,
    });
  }),
);

aiRouter.patch(
  '/conversations/:id',
  asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid conversation id');
    const { title } = z.object({ title: z.string().trim().min(1).max(80) }).parse(req.body);
    const c = await Conversation.findByIdAndUpdate(id, { $set: { title } }, { new: true }).lean();
    if (!c) throw notFound('Conversation not found');
    res.json({ _id: String(c._id), title: c.title });
  }),
);

aiRouter.delete(
  '/conversations/:id',
  asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid conversation id');
    const c = await Conversation.findByIdAndDelete(id);
    if (!c) throw notFound('Conversation not found');
    res.status(204).end();
  }),
);

aiRouter.post(
  '/conversations/:id/messages/:msgId/feedback',
  asyncRoute(async (req, res) => {
    const id = String(req.params.id);
    const msgId = String(req.params.msgId);
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(msgId)) throw badRequest('Invalid id');
    const { feedback } = z.object({ feedback: z.enum(['up', 'down']).nullable() }).parse(req.body);
    const conv = await Conversation.findById(id);
    if (!conv) throw notFound('Conversation not found');
    const msg = conv.messages.id(msgId);
    if (!msg) throw notFound('Message not found');
    msg.feedback = feedback;
    await conv.save();
    res.json({ ok: true });
  }),
);

aiRouter.get(
  '/feedback-stats',
  asyncRoute(async (_req, res) => {
    const rows = await Conversation.aggregate([
      { $unwind: '$messages' },
      { $match: { 'messages.feedback': { $in: ['up', 'down'] } } },
      { $group: { _id: '$messages.feedback', count: { $sum: 1 } } },
    ]);
    const stats = { up: 0, down: 0 };
    for (const r of rows) {
      if (r._id === 'up') stats.up = r.count;
      if (r._id === 'down') stats.down = r.count;
    }
    res.json(stats);
  }),
);

const chatSchema = z.object({
  conversationId: z.string().nullable().optional(),
  itemId: z.string().nullable().optional(),
  mode: z.enum(['explain', 'hints', 'debug', 'interview']).default('explain'),
  message: z.string().trim().min(1, 'Message cannot be empty').max(4000, 'Message must be 4000 characters or fewer'),
});

aiRouter.post(
  '/chat',
  asyncRoute(async (req, res) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid chat payload');
    }
    const { conversationId, itemId, mode, message } = parsed.data;

    if (!aiEnabled()) {
      res.status(503).json({
        message: 'PrepPilot is off — add NEBIUS_API_KEY to server/.env and restart. Everything else works.',
        code: 'AI_DISABLED',
      });
      return;
    }

    let conv = conversationId && Types.ObjectId.isValid(conversationId)
      ? await Conversation.findById(conversationId)
      : null;

    if (!conv) {
      const validItemId = itemId && Types.ObjectId.isValid(itemId) ? new Types.ObjectId(itemId) : null;
      conv = await Conversation.create({
        title: message.slice(0, 40),
        mode,
        itemId: validItemId,
        messages: [],
      });
    } else {
      conv.mode = mode;
      if (itemId && Types.ObjectId.isValid(itemId) && !conv.itemId) {
        conv.itemId = new Types.ObjectId(itemId);
      }
    }

    const priorHistory = conv.messages.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    conv.messages.push({ role: 'user', content: message, at: new Date(), feedback: null });
    await conv.save();
    const userMsg = conv.messages[conv.messages.length - 1];

    // Load linked item context if present
    let itemContext: ItemContext | null = null;
    const effectiveItemId = conv.itemId ? String(conv.itemId) : itemId;
    if (effectiveItemId && Types.ObjectId.isValid(effectiveItemId)) {
      const it = await Item.findById(effectiveItemId).lean();
      if (it) {
        const [track, topic] = await Promise.all([
          Track.findOne({ key: it.trackKey }).select('name').lean(),
          it.topicId ? Topic.findById(it.topicId).select('name').lean() : null,
        ]);
        itemContext = {
          title: it.title,
          trackName: track?.name ?? it.trackKey,
          topicName: topic?.name ?? null,
          difficulty: it.difficulty ?? null,
          url: it.url ?? null,
          notes: it.notes ?? '',
        };
      }
    }

    // Begin SSE response
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (obj: unknown) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`);
    };

    send({ meta: { conversationId: String(conv._id), userMessageId: String(userMsg._id) } });

    const abortCtrl = new AbortController();
    req.on('close', () => abortCtrl.abort());

    let assistantContent = '';
    try {
      const { stream } = await streamAiChat({
        mode: mode as ChatMode,
        history: priorHistory,
        userMessage: message,
        itemContext,
        signal: abortCtrl.signal,
      });

      for await (const chunk of stream) {
        if (abortCtrl.signal.aborted) break;
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          assistantContent += delta;
          send({ delta });
        }
      }

      let assistantMessageId: string | null = null;
      if (assistantContent.trim()) {
        conv.messages.push({ role: 'assistant', content: assistantContent, at: new Date(), feedback: null });
        await conv.save();
        assistantMessageId = String(conv.messages[conv.messages.length - 1]._id);
        await dayInc(await getToday(), 'aiAsks', 1);
      }

      send({ done: { conversationId: String(conv._id), assistantMessageId } });
    } catch (err) {
      if (!abortCtrl.signal.aborted) {
        const mapped = mapAiError(err);
        send({ error: mapped.message });
      }
    } finally {
      if (!res.writableEnded) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    }
  }),
);
