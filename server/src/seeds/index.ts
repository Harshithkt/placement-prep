import mongoose from 'mongoose';
import { config } from '../config.js';
import { Item, Settings, Topic, Track } from '../models/index.js';
import { a2z } from './a2z.js';
import { sql } from './sql.js';
import { dbms } from './dbms.js';
import { oops } from './oops.js';
import { os } from './os.js';
import { cn } from './cn.js';
import { aptQuant, aptLogical, aptVerbal } from './aptitude.js';
import type { TrackSeed } from './types.js';

export const ALL_SEEDS: TrackSeed[] = [a2z, sql, dbms, oops, os, cn, aptQuant, aptLogical, aptVerbal];

export interface SeedTrackReport {
  key: string;
  name: string;
  topics: number;
  items: number;
  inserted: number;
}

/**
 * Idempotently seeds all 9 tracks, topics, items, and the Settings singleton.
 * Re-running never duplicates and never overwrites user progress or notes.
 */
export async function runSeed(silent = false): Promise<{ tracks: SeedTrackReport[]; totalItems: number; totalInserted: number }> {
  await Settings.findOneAndUpdate(
    { singleton: 'settings' },
    {
      $setOnInsert: {
        singleton: 'settings',
        timezone: config.defaultTimezone,
        dailySolveGoal: 5,
        dailyReviewGoal: 10,
        theme: 'light',
        defaultCodeLanguage: 'C++',
        nebiusModel: config.nebius.model,
        bestStreak: 0,
      },
    },
    { upsert: true, new: true },
  );

  const reports: SeedTrackReport[] = [];
  let totalItems = 0;
  let totalInserted = 0;

  for (const seed of ALL_SEEDS) {
    const t = seed.track;
    await Track.findOneAndUpdate(
      { key: t.key },
      {
        $set: {
          name: t.name,
          subtitle: t.subtitle,
          kind: t.kind,
          group: t.group,
          icon: t.icon,
          accent: t.accent,
          order: t.order,
          sourceUrl: t.sourceUrl,
          description: t.description,
        },
      },
      { upsert: true, new: true },
    );

    let trackInserted = 0;
    let trackItems = 0;
    let itemOrder = 1;

    for (let ti = 0; ti < seed.topics.length; ti++) {
      const topicSeed = seed.topics[ti];
      const topicDoc = await Topic.findOneAndUpdate(
        { trackKey: t.key, name: topicSeed.name },
        {
          $set: {
            order: ti + 1,
            officialCount: topicSeed.officialCount ?? topicSeed.items.length,
          },
        },
        { upsert: true, new: true },
      );

      for (const itemSeed of topicSeed.items) {
        const res = await Item.updateOne(
          { trackKey: t.key, title: itemSeed.title },
          {
            $set: {
              topicId: topicDoc._id,
              subtopic: itemSeed.subtopic ?? null,
              order: itemOrder,
              url: itemSeed.url ?? null,
              platform: itemSeed.platform ?? null,
              difficulty: itemSeed.difficulty ?? null,
            },
            $setOnInsert: {
              trackKey: t.key,
              kind: seed.itemKind,
              title: itemSeed.title,
              revisionStage: 0,
              nextReviewAt: null,
              lastActionAt: null,
              solveCount: 0,
              practicedCount: 0,
              targetCount: seed.itemKind === 'aptitude-topic' ? (itemSeed.targetCount ?? 20) : null,
              notes: '',
              keyInsight: '',
              totalTimeSec: 0,
              isCustom: false,
            },
          },
          { upsert: true },
        );
        if (res.upsertedCount > 0) trackInserted += 1;
        trackItems += 1;
        itemOrder += 1;
      }
    }

    totalItems += trackItems;
    totalInserted += trackInserted;
    reports.push({
      key: t.key,
      name: t.name,
      topics: seed.topics.length,
      items: trackItems,
      inserted: trackInserted,
    });
  }

  if (!silent) {
    console.log('\nPrepDeck Seed Summary');
    console.log('─'.repeat(72));
    console.log(
      `${'Track Key'.padEnd(14)} ${'Name'.padEnd(32)} ${'Topics'.padStart(6)} ${'Items'.padStart(6)} ${'New'.padStart(6)}`,
    );
    console.log('─'.repeat(72));
    for (const r of reports) {
      console.log(
        `${r.key.padEnd(14)} ${r.name.slice(0, 31).padEnd(32)} ${String(r.topics).padStart(6)} ${String(r.items).padStart(6)} ${String(r.inserted).padStart(6)}`,
      );
    }
    console.log('─'.repeat(72));
    console.log(
      `${'TOTAL'.padEnd(47)} ${String(reports.reduce((s, r) => s + r.topics, 0)).padStart(6)} ${String(totalItems).padStart(6)} ${String(totalInserted).padStart(6)}\n`,
    );
  }

  return { tracks: reports, totalItems, totalInserted };
}

const isMain = process.argv[1]?.endsWith('seeds/index.ts') || process.argv[1]?.endsWith('seeds/index.js');
if (isMain) {
  (async () => {
    try {
      await mongoose.connect(config.mongoUri);
      await runSeed(false);
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('Seed failed:', err);
      process.exit(1);
    }
  })();
}
