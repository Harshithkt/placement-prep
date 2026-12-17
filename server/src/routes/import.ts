import { Router } from 'express';
import { z } from 'zod';
import { Item, Topic, Track } from '../models/index.js';
import { notFound } from '../lib/errors.js';
import { detectPlatform } from './items.js';
import { asyncRoute } from './tracks.js';

export const importRouter = Router();

const bodySchema = z.object({
  trackKey: z.string().trim().min(1),
  text: z.string(),
});

function parseDiff(raw: string | undefined): 'basic' | 'core' | 'pro' | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (s === 'easy' || s === 'basic') return 'basic';
  if (s === 'medium' || s === 'core') return 'core';
  if (s === 'hard' || s === 'pro') return 'pro';
  return null;
}

function isHeaderLine(parts: string[]): boolean {
  const first = parts[0]?.trim().toLowerCase() ?? '';
  const second = parts[1]?.trim().toLowerCase() ?? '';
  return (
    (first === 'title' || first === 'problem' || first === 'name') &&
    (second === 'url' || second === 'link' || second === '' || second === 'difficulty')
  );
}

async function parseBulkLines(trackKey: string, text: string) {
  const track = await Track.findOne({ key: trackKey }).lean();
  if (!track) throw notFound(`Track '${trackKey}' not found`);

  const [existingItems, existingTopics] = await Promise.all([
    Item.find({ trackKey }).select('title').lean(),
    Topic.find({ trackKey }).select('name').lean(),
  ]);
  const existingTitles = new Set(existingItems.map((i) => i.title.trim().toLowerCase()));
  const existingTopicNames = new Set(existingTopics.map((t) => t.name.trim().toLowerCase()));

  const seenInBatch = new Set<string>();
  const rows: Array<{
    line: number;
    title: string;
    url: string | null;
    difficulty: 'basic' | 'core' | 'pro' | null;
    topicName: string | null;
    duplicate: boolean;
    newTopic: boolean;
  }> = [];
  const errors: Array<{ line: number; message: string }> = [];
  let skipped = 0;

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;
    const parts = rawLine.split('|').map((p) => p.trim());
    if (i === 0 && isHeaderLine(parts)) continue;

    const title = parts[0] ?? '';
    if (!title) {
      errors.push({ line: i + 1, message: 'Missing title' });
      skipped++;
      continue;
    }

    const urlRaw = parts[1] ?? '';
    let url: string | null = null;
    if (urlRaw) {
      try {
        const u = new URL(urlRaw);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad proto');
        url = urlRaw;
      } catch {
        errors.push({ line: i + 1, message: `Invalid URL "${urlRaw}"` });
        skipped++;
        continue;
      }
    }

    const diffRaw = parts[2] ?? '';
    const difficulty = diffRaw ? parseDiff(diffRaw) : null;
    if (diffRaw && !difficulty) {
      errors.push({ line: i + 1, message: `Unknown difficulty "${diffRaw}" (use Easy, Medium, or Hard)` });
      skipped++;
      continue;
    }

    const topicName = parts[3] ? parts[3].trim() : null;
    const keyLower = title.toLowerCase();
    const duplicate = existingTitles.has(keyLower) || seenInBatch.has(keyLower);
    seenInBatch.add(keyLower);
    if (duplicate) skipped++;

    rows.push({
      line: i + 1,
      title,
      url,
      difficulty,
      topicName,
      duplicate,
      newTopic: Boolean(topicName && !existingTopicNames.has(topicName.toLowerCase())),
    });
  }

  return { track, rows, errors, skipped };
}

importRouter.get(
  '/preview',
  asyncRoute(async (req, res) => {
    const { trackKey, text } = bodySchema.parse({
      trackKey: req.query.trackKey,
      text: req.query.text ?? '',
    });
    const { rows, errors, skipped } = await parseBulkLines(trackKey, text);
    res.json({ rows, errors, skipped });
  }),
);

importRouter.post(
  '/preview',
  asyncRoute(async (req, res) => {
    const { trackKey, text } = bodySchema.parse(req.body);
    const { rows, errors, skipped } = await parseBulkLines(trackKey, text);
    res.json({ rows, errors, skipped });
  }),
);

importRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const { trackKey, text } = bodySchema.parse(req.body);
    const { track, rows, skipped } = await parseBulkLines(trackKey, text);

    const itemKind =
      track.kind === 'theory'
        ? 'theory-question'
        : track.kind === 'aptitude'
          ? 'aptitude-topic'
          : 'problem';

    const existingTopics = await Topic.find({ trackKey }).sort({ order: 1 }).lean();
    const topicByLower = new Map(existingTopics.map((t) => [t.name.trim().toLowerCase(), t._id]));
    let nextTopicOrder = existingTopics.length + 1;
    const defaultTopicId = existingTopics[0]?._id ?? null;

    let itemOrder = (await Item.countDocuments({ trackKey })) + 1;
    let imported = 0;

    for (const r of rows) {
      if (r.duplicate) continue;
      let topicId = defaultTopicId;
      if (r.topicName) {
        const lower = r.topicName.toLowerCase();
        if (topicByLower.has(lower)) {
          topicId = topicByLower.get(lower)!;
        } else {
          const createdTopic = await Topic.create({
            trackKey,
            name: r.topicName,
            order: nextTopicOrder++,
            officialCount: 1,
          });
          topicByLower.set(lower, createdTopic._id);
          topicId = createdTopic._id;
        }
      }
      await Item.create({
        trackKey,
        topicId,
        kind: itemKind,
        title: r.title,
        url: r.url,
        platform: detectPlatform(r.url),
        difficulty: itemKind === 'aptitude-topic' ? null : (r.difficulty ?? 'core'),
        targetCount: itemKind === 'aptitude-topic' ? 20 : null,
        isCustom: true,
        order: itemOrder++,
      });
      imported++;
    }

    res.json({ imported, skipped });
  }),
);
