import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { aiEnabled } from '../config.js';
import { Item, Topic, Track } from '../models/index.js';
import { getAiClient } from './ai.js';
import { getModel } from './settings.js';
import { badRequest } from '../lib/errors.js';
import {
  buildCppHarness,
  buildJsHarness,
  buildPythonHarness,
  compareLeetOutput,
  defaultFunctionSpec,
  type FunctionSpec,
  generateLeetCodeStarters,
  normalizeLeetType,
  parseLeetInputArgs,
} from './leetcodeDriver.js';

export type { FunctionSpec };
export type CodeLang = 'cpp' | 'python' | 'javascript' | 'java';

export interface DsaTestCase {
  name: string;
  input: string;
  expectedOutput: string;
}

export interface DsaCaseResult {
  name: string;
  input: string;
  expectedOutput: string;
  actualOutput: string;
  stdout: string;
  stderr: string;
  passed: boolean;
  timedOut: boolean;
  runtimeMs: number;
}

export interface DsaRunResult {
  compiled: boolean;
  compileError: string;
  passedCount: number;
  totalCount: number;
  results: DsaCaseResult[];
}

export interface SqlRunResult {
  ok: boolean;
  error: string;
  columns: string[];
  rows: unknown[][];
  rowCount: number;
  runtimeMs: number;
  passed: boolean | null; // null if no expected result configured
  expectedColumns?: string[];
  expectedRows?: unknown[][];
}

const TIMEOUT_MS = 5000;
const MAX_OUTPUT_BYTES = 64 * 1024;

function runProcess(
  cmd: string,
  args: string[],
  opts: { cwd: string; stdin?: string; timeoutMs?: number },
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean; runtimeMs: number }> {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(cmd, args, { cwd: opts.cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let done = false;

    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, runtimeMs: Date.now() - start });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
      finish(null);
    }, opts.timeoutMs ?? TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT_BYTES) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT_BYTES) stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      stderr += err.message;
      finish(1);
    });
    child.on('close', (code) => finish(code));

    if (opts.stdin !== undefined) {
      child.stdin.write(opts.stdin);
    }
    child.stdin.end();
  });
}

function normalizeOut(s: string): string {
  return s
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

const BITS_STDCPP_SHIM = `#pragma once
#include <algorithm>
#include <array>
#include <bitset>
#include <cassert>
#include <cctype>
#include <climits>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <functional>
#include <iomanip>
#include <iostream>
#include <iterator>
#include <limits>
#include <list>
#include <map>
#include <numeric>
#include <queue>
#include <set>
#include <sstream>
#include <stack>
#include <string>
#include <tuple>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>
`;

export async function runDsaCode(params: {
  language: CodeLang;
  code: string;
  tests: DsaTestCase[];
  functionSpec?: FunctionSpec | null;
}): Promise<DsaRunResult> {
  const { language, code, tests, functionSpec } = params;
  if (!code.trim()) throw badRequest('Code cannot be empty');
  const activeTests = tests.length > 0 ? tests : [{ name: 'Sample Run', input: '', expectedOutput: '' }];

  // Use LeetCode Solution-function harness whenever functionSpec is present
  // and user hasn't manually written a full standalone main() program.
  const hasStandaloneMain =
    (language === 'cpp' && /\bint\s+main\s*\(/.test(code)) ||
    (language === 'python' && /if\s+__name__\s*==\s*['"]__main__['"]/.test(code));
  const useLeetMode = Boolean(functionSpec && functionSpec.methodName && !hasStandaloneMain);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prepdeck-dsa-'));
  try {
    let runCmd = '';
    let runArgs: string[] = [];

    if (language === 'cpp') {
      const bitsDir = path.join(dir, 'bits');
      await fs.mkdir(bitsDir, { recursive: true });
      await fs.writeFile(path.join(bitsDir, 'stdc++.h'), BITS_STDCPP_SHIM, 'utf8');

      const src = path.join(dir, 'main.cpp');
      const bin = path.join(dir, 'main');
      const finalSource = useLeetMode && functionSpec ? buildCppHarness(code, functionSpec) : code;
      await fs.writeFile(src, finalSource, 'utf8');
      const comp = await runProcess('g++', ['-std=c++17', '-O2', `-I${dir}`, src, '-o', bin], {
        cwd: dir,
        timeoutMs: 10000,
      });
      if (comp.code !== 0) {
        return {
          compiled: false,
          compileError: comp.stderr || comp.stdout || 'Compilation failed',
          passedCount: 0,
          totalCount: activeTests.length,
          results: [],
        };
      }
      runCmd = bin;
      runArgs = [];
    } else if (language === 'java') {
      const src = path.join(dir, 'Main.java');
      await fs.writeFile(src, code, 'utf8');
      const comp = await runProcess('javac', [src], { cwd: dir, timeoutMs: 10000 });
      if (comp.code !== 0) {
        const rawErr = comp.stderr || comp.stdout || 'Java compilation failed (ensure public class Main)';
        const friendlyErr = rawErr.includes('Unable to locate a Java Runtime')
          ? 'Java JDK is not installed on this Mac (install via `brew install openjdk`), or switch to C++ / Python / JavaScript.'
          : rawErr;
        return {
          compiled: false,
          compileError: friendlyErr,
          passedCount: 0,
          totalCount: activeTests.length,
          results: [],
        };
      }
      runCmd = 'java';
      runArgs = ['-cp', dir, 'Main'];
    } else if (language === 'python') {
      const src = path.join(dir, 'main.py');
      const finalSource = useLeetMode && functionSpec ? buildPythonHarness(code, functionSpec) : code;
      await fs.writeFile(src, finalSource, 'utf8');
      runCmd = 'python3';
      runArgs = [src];
    } else {
      if (useLeetMode && functionSpec) {
        const src = path.join(dir, 'main.cjs');
        await fs.writeFile(src, buildJsHarness(code, functionSpec), 'utf8');
        runCmd = 'node';
        runArgs = [src];
      } else {
        const usesEsm = /^\s*(import|export)\b/m.test(code);
        const src = path.join(dir, usesEsm ? 'main.mjs' : 'main.cjs');
        await fs.writeFile(src, code, 'utf8');
        runCmd = 'node';
        runArgs = [src];
      }
    }

    const results: DsaCaseResult[] = [];
    for (const tc of activeTests) {
      if (useLeetMode && functionSpec) {
        let parsedArgs: unknown[];
        try {
          parsedArgs = parseLeetInputArgs(tc.input, functionSpec);
        } catch (err) {
          results.push({
            name: tc.name || 'Case',
            input: tc.input,
            expectedOutput: tc.expectedOutput,
            actualOutput: '',
            stdout: '',
            stderr: err instanceof Error ? err.message : 'Invalid test input format',
            passed: false,
            timedOut: false,
            runtimeMs: 0,
          });
          continue;
        }
        const inputPath = path.join(dir, '__input.json');
        const resultPath = path.join(dir, '__result.json');
        await fs.writeFile(inputPath, JSON.stringify(parsedArgs), 'utf8');
        await fs.rm(resultPath, { force: true }).catch(() => {});

        const res = await runProcess(runCmd, runArgs, { cwd: dir, timeoutMs: TIMEOUT_MS });
        let resultJson = '';
        let readErr = '';
        if (!res.timedOut && res.code === 0) {
          try {
            resultJson = await fs.readFile(resultPath, 'utf8');
          } catch {
            readErr = 'Function did not produce a return value';
          }
        }
        const cmp =
          !res.timedOut && res.code === 0 && !readErr
            ? compareLeetOutput(resultJson, tc.expectedOutput, Boolean(functionSpec.unordered))
            : { passed: false, formattedActual: '' };
        const stderrText = res.timedOut
          ? `Time Limit Exceeded (${TIMEOUT_MS / 1000}s)`
          : [res.stderr.trim(), readErr].filter(Boolean).join('\n');

        results.push({
          name: tc.name || 'Case',
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          actualOutput: cmp.formattedActual,
          stdout: res.stdout.trimEnd(),
          stderr: stderrText,
          passed: !res.timedOut && res.code === 0 && !readErr && cmp.passed,
          timedOut: res.timedOut,
          runtimeMs: res.runtimeMs,
        });
      } else {
        const res = await runProcess(runCmd, runArgs, { cwd: dir, stdin: tc.input, timeoutMs: TIMEOUT_MS });
        const actual = normalizeOut(res.stdout);
        const expected = normalizeOut(tc.expectedOutput);
        const hasExpected = expected.length > 0;
        const passed = !res.timedOut && res.code === 0 && (!hasExpected || actual === expected);
        results.push({
          name: tc.name || 'Test',
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          actualOutput: res.stdout.trimEnd(),
          stdout: '',
          stderr: res.timedOut ? `Time Limit Exceeded (${TIMEOUT_MS / 1000}s)` : res.stderr.trim(),
          passed,
          timedOut: res.timedOut,
          runtimeMs: res.runtimeMs,
        });
      }
    }

    return {
      compiled: true,
      compileError: '',
      passedCount: results.filter((r) => r.passed).length,
      totalCount: results.length,
      results,
    };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const PY_SQL_RUNNER = `
import json, sqlite3, sys

payload = json.loads(sys.stdin.read())
schema_sql = payload.get("schemaSql", "")
query_sql = payload.get("query", "")

conn = sqlite3.connect(":memory:")
cur = conn.cursor()
try:
    if schema_sql.strip():
        cur.executescript(schema_sql)
    # Support multiple statements in user query, capturing the last SELECT result
    stmts = [s.strip() for s in query_sql.split(";") if s.strip()]
    if not stmts:
        print(json.dumps({"ok": False, "error": "Query is empty"}))
        sys.exit(0)
    cols = []
    rows = []
    for stmt in stmts:
        cur.execute(stmt)
        if cur.description is not None:
            cols = [d[0] for d in cur.description]
            rows = [list(r) for r in cur.fetchmany(200)]
    print(json.dumps({"ok": True, "columns": cols, "rows": rows, "rowCount": len(rows)}))
except Exception as e:
    print(json.dumps({"ok": False, "error": str(e)}))
finally:
    conn.close()
`;

function canonicalRow(row: unknown[]): string {
  return JSON.stringify(
    row.map((v) => {
      if (v === null || v === undefined) return null;
      if (typeof v === 'number') return Math.round(v * 10000) / 10000;
      return String(v).trim();
    }),
  );
}

export async function runSqlQuery(params: {
  schemaSql: string;
  query: string;
  expected?: { columns?: string[]; rows?: unknown[][] } | null;
}): Promise<SqlRunResult> {
  if (!params.query.trim()) throw badRequest('SQL query cannot be empty');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prepdeck-sql-'));
  try {
    const start = Date.now();
    const proc = await runProcess('python3', ['-c', PY_SQL_RUNNER], {
      cwd: dir,
      stdin: JSON.stringify({ schemaSql: params.schemaSql, query: params.query }),
      timeoutMs: 4000,
    });
    const runtimeMs = Date.now() - start;
    if (proc.timedOut) {
      return {
        ok: false,
        error: 'Query timed out (4s limit)',
        columns: [],
        rows: [],
        rowCount: 0,
        runtimeMs,
        passed: false,
      };
    }
    let parsed: any;
    try {
      parsed = JSON.parse(proc.stdout);
    } catch {
      return {
        ok: false,
        error: proc.stderr || 'Failed to execute SQL',
        columns: [],
        rows: [],
        rowCount: 0,
        runtimeMs,
        passed: false,
      };
    }
    if (!parsed.ok) {
      return {
        ok: false,
        error: parsed.error || 'SQL error',
        columns: [],
        rows: [],
        rowCount: 0,
        runtimeMs,
        passed: false,
      };
    }

    const columns: string[] = parsed.columns ?? [];
    const rows: unknown[][] = parsed.rows ?? [];
    let passed: boolean | null = null;
    if (params.expected && Array.isArray(params.expected.rows)) {
      const actualNorm = rows.map(canonicalRow);
      const expectedNorm = params.expected.rows.map(canonicalRow);
      const exactMatch =
        actualNorm.length === expectedNorm.length && actualNorm.every((r, i) => r === expectedNorm[i]);
      // Also accept same multiset if query didn't specify order (unless exact order fails, check sorted)
      const multisetMatch =
        actualNorm.length === expectedNorm.length &&
        [...actualNorm].sort().every((r, i) => r === [...expectedNorm].sort()[i]);
      passed = exactMatch || multisetMatch;
    }

    return {
      ok: true,
      error: '',
      columns,
      rows,
      rowCount: parsed.rowCount ?? rows.length,
      runtimeMs,
      passed,
      expectedColumns: params.expected?.columns,
      expectedRows: params.expected?.rows,
    };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/* ---------------- Starter templates & AI problem/test generator ---------------- */

export function defaultDsaStarters(title: string, spec?: FunctionSpec | null): Record<CodeLang, string> {
  return generateLeetCodeStarters(spec ?? defaultFunctionSpec(title));
}

export { defaultFunctionSpec };

export function defaultSqlSchema(title: string): { schemaSql: string; starterQuery: string } {
  return {
    schemaSql: `-- Sample schema for: ${title}
CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  department TEXT NOT NULL,
  salary INTEGER NOT NULL,
  manager_id INTEGER
);

INSERT INTO employees VALUES
  (1, 'Aarav', 'Engineering', 120000, NULL),
  (2, 'Diya', 'Engineering', 95000, 1),
  (3, 'Rohan', 'Engineering', 130000, 1),
  (4, 'Meera', 'Product', 110000, NULL),
  (5, 'Kabir', 'Product', 85000, 4);`,
    starterQuery: `-- Write your SQLite query for: ${title}\nSELECT * FROM employees;`,
  };
}

const aiDsaStarterSchema = z.object({
  statement: z.string().min(10).max(2500),
  functionSpec: z.object({
    methodName: z.string().min(1).max(60),
    params: z
      .array(
        z.object({
          name: z.string().min(1).max(40),
          type: z.string().min(1).max(40),
        }),
      )
      .max(6),
    returnType: z.string().min(1).max(40),
    inPlace: z.boolean().optional(),
    unordered: z.boolean().optional(),
  }),
  tests: z
    .array(
      z.object({
        name: z.string().max(40),
        args: z.record(z.any()),
        expected: z.any(),
      }),
    )
    .min(2)
    .max(5),
});

const aiSqlStarterSchema = z.object({
  statement: z.string().min(10).max(2000),
  schemaSql: z.string().min(20).max(4000),
  starterQuery: z.string().max(1000),
  expectedColumns: z.array(z.string()),
  expectedRows: z.array(z.array(z.any())),
});

function parseJsonLoose(raw: string): unknown {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a !== -1 && b > a) s = s.slice(a, b + 1);
  return JSON.parse(s);
}

/** Generate crisp problem statement + runnable sample test cases via Nebius AI and persist on the Item. */
export async function generateStarterForItem(itemId: string) {
  const item = await Item.findById(itemId);
  if (!item) throw badRequest('Item not found');
  const [track, topic] = await Promise.all([
    Track.findOne({ key: item.trackKey }).lean(),
    item.topicId ? Topic.findById(item.topicId).lean() : null,
  ]);
  const isSql = track?.kind === 'sql' || item.trackKey === 'sql-50';

  if (!aiEnabled()) {
    throw badRequest('NEBIUS_API_KEY is not configured — edit test cases manually or add your key in server/.env.');
  }

  const client = getAiClient();
  const model = await getModel();

  if (isSql) {
    const res = await client.chat.completions.create({
      model,
      temperature: 0.2,
      max_tokens: 1800,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `You create concise, runnable SQLite 3 practice setups for SQL interview questions.
Return ONLY valid JSON:
{
  "statement": "Clear 2-4 sentence problem description stating exact required output columns & ordering.",
  "schemaSql": "Valid SQLite CREATE TABLE + INSERT INTO statements (4-8 sample rows total, covering edge cases).",
  "starterQuery": "-- Write your SQL query\\nSELECT ...;",
  "expectedColumns": ["col1"],
  "expectedRows": [["val1"]]
}
Double-check that expectedRows is 100% mathematically accurate for your schemaSql!`,
        },
        {
          role: 'user',
          content: `Problem: "${item.title}" (topic: ${topic?.name ?? 'SQL'}, difficulty: ${item.difficulty ?? 'core'}).`,
        },
      ],
    });
    const parsed = aiSqlStarterSchema.parse(parseJsonLoose(res.choices[0]?.message?.content ?? ''));
    const curCode = (item.workbench?.codeByLang as Record<string, string> | undefined) ?? {};
    item.workbench = {
      statement: parsed.statement,
      codeByLang: { ...curCode, sql: curCode.sql || parsed.starterQuery },
      dsaTests: [],
      sqlSchema: parsed.schemaSql,
      sqlExpected: { columns: parsed.expectedColumns, rows: parsed.expectedRows },
    } as any;
    await item.save();
    return item.workbench;
  }

  // DSA problem — LeetCode Solution-function style
  const res = await client.chat.completions.create({
    model,
    temperature: 0.2,
    max_tokens: 2000,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: `You create concise LeetCode-style DSA problem setups (Solution function only — NO stdin/stdout I/O!).
Return ONLY valid JSON:
{
  "statement": "Clear LeetCode-style problem description, constraints, and 1-2 examples showing Input and Output.",
  "functionSpec": {
    "methodName": "camelCaseMethodName",
    "params": [{ "name": "nums", "type": "int[]" }],
    "returnType": "int",
    "inPlace": false,
    "unordered": false
  },
  "tests": [
    { "name": "Case 1", "args": { "nums": [2, 7, 11, 15], "target": 9 }, "expected": [0, 1] },
    { "name": "Case 2", "args": { "nums": [3, 2, 4], "target": 6 }, "expected": [1, 2] },
    { "name": "Edge case", "args": { "nums": [3, 3], "target": 6 }, "expected": [0, 1] }
  ]
}
Allowed types for params and returnType ONLY:
int, long, double, bool, string, char, void (returnType only, when mutating params[0] in-place), int[], long[], double[], bool[], string[], char[], int[][], string[][], char[][], ListNode (represent as JSON array e.g. [1,2,3]), TreeNode (represent as LeetCode level-order array e.g. [1,2,3,null,4]).
Rules:
- Every key in each test's "args" MUST match the param names in functionSpec.params.
- If returnType is "void" (in-place mutation of params[0], e.g. sort/moveZeroes/rotate), set "inPlace": true and set "expected" to the expected final value of params[0].
- Set "unordered": true ONLY when any order of output array is acceptable (e.g. Two Sum indices or subsets).
- Double-check every test's "expected" value so it is 100% mathematically correct!`,
      },
      {
        role: 'user',
        content: `Problem: "${item.title}" (topic: ${topic?.name ?? 'DSA'}, approach: ${item.subtopic ?? 'general'}, difficulty: ${item.difficulty ?? 'core'}).`,
      },
    ],
  });
  const parsed = aiDsaStarterSchema.parse(parseJsonLoose(res.choices[0]?.message?.content ?? ''));
  const cleanMethod = parsed.functionSpec.methodName.replace(/[^a-zA-Z0-9_]/g, '') || 'solve';
  const cleanSpec: FunctionSpec = {
    methodName: /^[a-zA-Z_]/.test(cleanMethod) ? cleanMethod : `solve${cleanMethod}`,
    params: parsed.functionSpec.params.map((p) => {
      const norm = normalizeLeetType(p.type);
      return {
        name: p.name.replace(/[^a-zA-Z0-9_]/g, '') || 'arg',
        type: (norm === 'void' ? 'int[]' : norm) as Exclude<import('./leetcodeDriver.js').LeetType, 'void'>,
      };
    }),
    returnType: normalizeLeetType(parsed.functionSpec.returnType),
    inPlace: normalizeLeetType(parsed.functionSpec.returnType) === 'void',
    unordered: Boolean(parsed.functionSpec.unordered),
  };

  const formattedTests: DsaTestCase[] = parsed.tests.map((t, i) => ({
    name: t.name || `Case ${i + 1}`,
    input: cleanSpec.params
      .map((p) => `${p.name} = ${JSON.stringify(t.args?.[p.name] ?? null)}`)
      .join('\n'),
    expectedOutput: JSON.stringify(t.expected ?? null),
  }));

  const starters = generateLeetCodeStarters(cleanSpec);
  item.workbench = {
    statement: parsed.statement,
    functionSpec: cleanSpec,
    codeByLang: starters,
    dsaTests: formattedTests,
    sqlSchema: '',
    sqlExpected: null,
  } as any;
  item.markModified('workbench');
  await item.save();
  return item.workbench;
}
