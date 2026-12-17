import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { Item, Topic, Track } from '../models/index.js';
import { badRequest, notFound } from '../lib/errors.js';
import { serializeItem } from '../lib/serialize.js';
import {
  defaultDsaStarters,
  defaultFunctionSpec,
  defaultSqlSchema,
  generateStarterForItem,
  runDsaCode,
  runSqlQuery,
} from '../services/codeRunner.js';
import { LEET_TYPES } from '../services/leetcodeDriver.js';
import { getToday } from '../services/settings.js';
import { asyncRoute } from './tracks.js';

export const codeRouter = Router();

/** Load item + workbench (with sensible starter defaults if never opened before). */
codeRouter.get(
  '/workbench/:itemId',
  asyncRoute(async (req, res) => {
    const itemId = String(req.params.itemId);
    if (!Types.ObjectId.isValid(itemId)) throw badRequest('Invalid item id');
    const [item, today] = await Promise.all([Item.findById(itemId).lean(), getToday()]);
    if (!item) throw notFound('Item not found');
    const [track, topic] = await Promise.all([
      Track.findOne({ key: item.trackKey }).lean(),
      item.topicId ? Topic.findById(item.topicId).lean() : null,
    ]);
    const isSql = track?.kind === 'sql' || item.trackKey === 'sql-50';
    const wb = (item as any).workbench ?? {};

    const hasSavedSpec = Boolean(!isSql && wb.functionSpec && wb.functionSpec.methodName);
    const activeSpec = isSql ? null : (hasSavedSpec ? wb.functionSpec : defaultFunctionSpec(item.title));
    const dsaDefaults = defaultDsaStarters(item.title, activeSpec);
    const sqlDefaults = defaultSqlSchema(item.title);
    // Only reuse saved DSA code when it matches the LeetCode functionSpec (avoids stale stdin boilerplate)
    const savedMap = (isSql || hasSavedSpec ? (wb.codeByLang ?? {}) : {}) as Record<string, string>;

    res.json({
      item: {
        ...serializeItem(item),
        trackName: track?.name ?? item.trackKey,
        trackKind: track?.kind ?? 'dsa',
        topicName: topic?.name ?? null,
      },
      today,
      isSql,
      needsGenerate: !isSql && !hasSavedSpec,
      workbench: {
        statement: isSql || hasSavedSpec ? (wb.statement ?? '') : '',
        functionSpec: activeSpec,
        codeByLang: isSql
          ? { sql: savedMap.sql ?? sqlDefaults.starterQuery }
          : {
              cpp: savedMap.cpp ?? dsaDefaults.cpp,
              python: savedMap.python ?? dsaDefaults.python,
              javascript: savedMap.javascript ?? dsaDefaults.javascript,
              java: savedMap.java ?? dsaDefaults.java,
            },
        dsaTests:
          hasSavedSpec && Array.isArray(wb.dsaTests) && wb.dsaTests.length > 0
            ? wb.dsaTests.map((t: any) => ({
                name: t.name ?? 'Case',
                input: t.input ?? '',
                expectedOutput: t.expectedOutput ?? '',
              }))
            : [{ name: 'Case 1', input: 'nums = [1, 2, 3, 4, 5]', expectedOutput: '5' }],
        sqlSchema: wb.sqlSchema || (isSql ? sqlDefaults.schemaSql : ''),
        sqlExpected: wb.sqlExpected ?? null,
      },
    });
  }),
);

const functionSpecSchema = z
  .object({
    methodName: z.string().min(1).max(60),
    params: z
      .array(
        z.object({
          name: z.string().min(1).max(40),
          type: z.enum(LEET_TYPES.filter((t) => t !== 'void') as [string, ...string[]]),
        }),
      )
      .max(6),
    returnType: z.enum(LEET_TYPES),
    inPlace: z.boolean().optional(),
    unordered: z.boolean().optional(),
  })
  .nullable()
  .optional();

/** Save code, statement, schema, or test cases onto the item. */
const saveWorkbenchSchema = z.object({
  statement: z.string().max(4000).optional(),
  functionSpec: functionSpecSchema,
  codeByLang: z.record(z.string().max(30000)).optional(),
  dsaTests: z
    .array(
      z.object({
        name: z.string().max(60),
        input: z.string().max(10000),
        expectedOutput: z.string().max(10000),
      }),
    )
    .max(20)
    .optional(),
  sqlSchema: z.string().max(15000).optional(),
  sqlExpected: z
    .object({
      columns: z.array(z.string()),
      rows: z.array(z.array(z.any())),
    })
    .nullable()
    .optional(),
});

codeRouter.patch(
  '/workbench/:itemId',
  asyncRoute(async (req, res) => {
    const itemId = String(req.params.itemId);
    if (!Types.ObjectId.isValid(itemId)) throw badRequest('Invalid item id');
    const data = saveWorkbenchSchema.parse(req.body);
    const item = await Item.findById(itemId);
    if (!item) throw notFound('Item not found');

    const cur = ((item as any).workbench ?? {}) as any;
    const mergedCode = { ...(cur.codeByLang ?? {}), ...(data.codeByLang ?? {}) };
    (item as any).workbench = {
      statement: data.statement !== undefined ? data.statement : (cur.statement ?? ''),
      functionSpec: data.functionSpec !== undefined ? data.functionSpec : (cur.functionSpec ?? null),
      codeByLang: mergedCode,
      dsaTests: data.dsaTests !== undefined ? data.dsaTests : (cur.dsaTests ?? []),
      sqlSchema: data.sqlSchema !== undefined ? data.sqlSchema : (cur.sqlSchema ?? ''),
      sqlExpected: data.sqlExpected !== undefined ? data.sqlExpected : (cur.sqlExpected ?? null),
    };
    item.markModified('workbench');
    await item.save();
    res.json({ ok: true });
  }),
);

/** Generate statement + sample test cases / SQL schema via Nebius AI. */
codeRouter.post(
  '/workbench/:itemId/generate',
  asyncRoute(async (req, res) => {
    const itemId = String(req.params.itemId);
    if (!Types.ObjectId.isValid(itemId)) throw badRequest('Invalid item id');
    const wb = await generateStarterForItem(itemId);
    res.json({ workbench: wb });
  }),
);

/** Run DSA code (C++, Python, JS, Java) against test cases. */
codeRouter.post(
  '/run-dsa',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        language: z.enum(['cpp', 'python', 'javascript', 'java']),
        code: z.string().min(1).max(30000),
        tests: z
          .array(
            z.object({
              name: z.string().max(60),
              input: z.string().max(10000),
              expectedOutput: z.string().max(10000),
            }),
          )
          .max(20)
          .default([]),
        functionSpec: functionSpecSchema,
      })
      .parse(req.body);
    const result = await runDsaCode({
      language: body.language,
      code: body.code,
      tests: body.tests,
      functionSpec: body.functionSpec as any,
    });
    res.json(result);
  }),
);

/** Run SQLite query against in-memory schema & optionally validate expected rows. */
codeRouter.post(
  '/run-sql',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        schemaSql: z.string().max(15000).default(''),
        query: z.string().min(1).max(15000),
        expected: z
          .object({
            columns: z.array(z.string()).optional(),
            rows: z.array(z.array(z.any())).optional(),
          })
          .nullable()
          .optional(),
      })
      .parse(req.body);
    const result = await runSqlQuery(body);
    res.json(result);
  }),
);
