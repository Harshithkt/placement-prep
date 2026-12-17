import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Timer,
  Trash2,
  Wand2,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import type {
  CodeLang,
  DsaRunResult,
  DsaTestCase,
  FunctionSpec,
  SqlRunResult,
  WorkbenchResponse,
} from '../api/types';
import { errMsg, useAsync } from '../hooks/useAsync';
import { useFocusTimer } from '../components/FocusContext';
import { useAppChrome } from '../components/Layout';
import { useToast } from '../components/Toast';
import { DifficultyPill, ErrorBanner, Skeleton, StageChip } from '../components/ui';

const LANG_OPTIONS: { id: CodeLang; label: string }[] = [
  { id: 'cpp', label: 'C++ 17' },
  { id: 'python', label: 'Python 3' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'java', label: 'Java' },
];

export function SolveWorkbench() {
  const { itemId = '' } = useParams();
  const toast = useToast();
  const { refreshDue } = useAppChrome();
  const focus = useFocusTimer();

  const wbQ = useAsync<WorkbenchResponse>((sig) => api.workbench(itemId, sig), [itemId]);

  const [leftTab, setLeftTab] = useState<'problem' | 'notes'>('problem');
  const [lang, setLang] = useState<CodeLang>('cpp');
  const [codeByLang, setCodeByLang] = useState<Record<string, string>>({});
  const [statement, setStatement] = useState('');
  const [functionSpec, setFunctionSpec] = useState<FunctionSpec | null>(null);
  const [dsaTests, setDsaTests] = useState<DsaTestCase[]>([]);
  const [sqlSchema, setSqlSchema] = useState('');
  const [sqlExpected, setSqlExpected] = useState<{ columns: string[]; rows: unknown[][] } | null>(null);

  const [keyInsight, setKeyInsight] = useState('');
  const [notes, setNotes] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const [running, setRunning] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [dsaResult, setDsaResult] = useState<DsaRunResult | null>(null);
  const [activeCaseIdx, setActiveCaseIdx] = useState(0);
  const [sqlResult, setSqlResult] = useState<SqlRunResult | null>(null);

  const hydratedRef = useRef<string | null>(null);
  const autoGenRef = useRef<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Hydrate once per itemId
  useEffect(() => {
    if (!wbQ.data || hydratedRef.current === wbQ.data.item._id) return;
    hydratedRef.current = wbQ.data.item._id;
    setCodeByLang(wbQ.data.workbench.codeByLang ?? {});
    setStatement(wbQ.data.workbench.statement ?? '');
    setFunctionSpec(wbQ.data.workbench.functionSpec ?? null);
    setDsaTests(wbQ.data.workbench.dsaTests ?? []);
    setSqlSchema(wbQ.data.workbench.sqlSchema ?? '');
    setSqlExpected(wbQ.data.workbench.sqlExpected ?? null);
    setKeyInsight(wbQ.data.item.keyInsight ?? '');
    setNotes(wbQ.data.item.notes ?? '');
    setDsaResult(null);
    setSqlResult(null);
    // Load user's preferred code language for DSA
    if (!wbQ.data.isSql) {
      api
        .settings()
        .then((s) => {
          const map: Record<string, CodeLang> = {
            'C++': 'cpp',
            Python: 'python',
            JavaScript: 'javascript',
            Java: 'java',
          };
          if (map[s.defaultCodeLanguage]) setLang(map[s.defaultCodeLanguage]);
        })
        .catch(() => {});
    }
    // Auto-prepare LeetCode signature + test cases on first open for DSA problems
    if (wbQ.data.needsGenerate && autoGenRef.current !== wbQ.data.item._id) {
      autoGenRef.current = wbQ.data.item._id;
      setGenerating(true);
      api
        .generateWorkbench(wbQ.data.item._id)
        .then(({ workbench }) => {
          setStatement(workbench.statement ?? '');
          if (workbench.functionSpec) setFunctionSpec(workbench.functionSpec);
          if (workbench.codeByLang) setCodeByLang(workbench.codeByLang);
          if (workbench.dsaTests?.length) setDsaTests(workbench.dsaTests);
        })
        .catch(() => {
          // Offline / AI unavailable — fallback starter is already loaded
        })
        .finally(() => setGenerating(false));
    }
  }, [wbQ.data]);

  useEffect(() => {
    hydratedRef.current = null;
  }, [itemId]);

  useEffect(
    () => () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    },
    [],
  );

  const scheduleSaveWorkbench = useCallback(
    (patch: Parameters<typeof api.saveWorkbench>[1]) => {
      if (!itemId) return;
      setSaveState('saving');
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(async () => {
        try {
          await api.saveWorkbench(itemId, patch);
          setSaveState('saved');
        } catch {
          setSaveState('idle');
        }
      }, 700);
    },
    [itemId],
  );

  const isSql = wbQ.data?.isSql ?? false;
  const activeKey = isSql ? 'sql' : lang;
  const currentCode = codeByLang[activeKey] ?? '';

  const updateCode = (val: string) => {
    const next = { ...codeByLang, [activeKey]: val };
    setCodeByLang(next);
    scheduleSaveWorkbench({ codeByLang: { [activeKey]: val } });
  };

  const handleRun = useCallback(async () => {
    if (running || !wbQ.data) return;
    setRunning(true);
    try {
      if (wbQ.data.isSql) {
        const res = await api.runSql({
          schemaSql: sqlSchema,
          query: codeByLang.sql ?? '',
          expected: sqlExpected,
        });
        setSqlResult(res);
      } else {
        const res = await api.runDsa({
          language: lang,
          code: codeByLang[lang] ?? '',
          tests: dsaTests,
          functionSpec,
        });
        setDsaResult(res);
        setActiveCaseIdx(0);
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRunning(false);
    }
  }, [running, wbQ.data, sqlSchema, codeByLang, sqlExpected, lang, dsaTests, functionSpec, toast]);

  // Cmd/Ctrl + Enter runs code from anywhere in the workbench
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRun();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleRun]);

  const handleGenerate = async () => {
    if (!itemId || generating) return;
    setGenerating(true);
    try {
      const { workbench } = await api.generateWorkbench(itemId);
      setStatement(workbench.statement ?? '');
      if (workbench.functionSpec !== undefined) setFunctionSpec(workbench.functionSpec ?? null);
      if (workbench.codeByLang) setCodeByLang(workbench.codeByLang);
      if (workbench.dsaTests?.length) setDsaTests(workbench.dsaTests);
      if (workbench.sqlSchema) setSqlSchema(workbench.sqlSchema);
      if (workbench.sqlExpected) setSqlExpected(workbench.sqlExpected);
      setDsaResult(null);
      setSqlResult(null);
      toast.success('Generated LeetCode signature & sample test cases');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setGenerating(false);
    }
  };

  const handleMarkSolved = async () => {
    if (!wbQ.data) return;
    try {
      await api.solve(wbQ.data.item._id);
      toast.success('Marked solved — R1 revision scheduled in 3 days');
      await Promise.all([wbQ.reload(true), refreshDue()]);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleSaveNotes = async (nextInsight: string, nextNotes: string) => {
    if (!itemId) return;
    setSaveState('saving');
    try {
      await api.updateItem(itemId, { keyInsight: nextInsight, notes: nextNotes });
      setSaveState('saved');
    } catch (e) {
      setSaveState('idle');
      toast.error(errMsg(e));
    }
  };

  const updateTest = (idx: number, patch: Partial<DsaTestCase>) => {
    const next = dsaTests.map((t, i) => (i === idx ? { ...t, ...patch } : t));
    setDsaTests(next);
    scheduleSaveWorkbench({ dsaTests: next });
  };

  const addTest = () => {
    const defaultInput = functionSpec?.params?.length
      ? functionSpec.params.map((p) => `${p.name} = ${p.type.includes('[]') || p.type === 'ListNode' || p.type === 'TreeNode' ? '[]' : p.type === 'string' ? '""' : p.type === 'bool' ? 'false' : '0'}`).join('\n')
      : '';
    const next = [...dsaTests, { name: `Case ${dsaTests.length + 1}`, input: defaultInput, expectedOutput: '' }];
    setDsaTests(next);
    scheduleSaveWorkbench({ dsaTests: next });
  };

  const removeTest = (idx: number) => {
    const next = dsaTests.filter((_, i) => i !== idx);
    setDsaTests(next);
    scheduleSaveWorkbench({ dsaTests: next });
  };

  if (wbQ.loading && !wbQ.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12" />
        <div className="grid gap-4 lg:grid-cols-12">
          <Skeleton className="h-[540px] lg:col-span-5" />
          <Skeleton className="h-[540px] lg:col-span-7" />
        </div>
      </div>
    );
  }

  if (wbQ.error || !wbQ.data) {
    return <ErrorBanner message={wbQ.error ?? 'Could not open workbench'} onRetry={() => wbQ.reload(false)} />;
  }

  const { item } = wbQ.data;
  const allPassed = isSql
    ? sqlResult?.ok && sqlResult.passed === true
    : Boolean(dsaResult?.compiled && dsaResult.totalCount > 0 && dsaResult.passedCount === dsaResult.totalCount);

  return (
    <div className="space-y-4">
      {/* Top workbench bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <nav className="flex items-center gap-1 text-xs text-muted">
            <Link to={`/tracks/${item.trackKey}`} className="hover:text-fg">
              {item.trackName}
            </Link>
            {item.topicName && (
              <>
                <ChevronRight className="h-3 w-3" />
                <span>{item.topicName}</span>
              </>
            )}
            {item.subtopic && (
              <>
                <ChevronRight className="h-3 w-3" />
                <span className="truncate">{item.subtopic}</span>
              </>
            )}
          </nav>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">{item.title}</h1>
            <DifficultyPill difficulty={item.difficulty} />
            <StageChip stage={item.revisionStage} nextReviewAt={item.nextReviewAt} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {focus.session?.itemId !== item._id && (
            <button
              type="button"
              onClick={() => focus.start(item, 25)}
              className="btn-outline text-xs"
              title="Start 25-minute Pomodoro timer for this problem"
            >
              <Timer className="h-3.5 w-3.5 text-muted" /> Focus 25m
            </button>
          )}
          <Link to={`/ask?itemId=${item._id}`} className="btn-outline text-xs">
            <MessageSquare className="h-3.5 w-3.5 text-muted" /> Ask AI
          </Link>
          {item.revisionStage === 0 ? (
            <button
              type="button"
              onClick={handleMarkSolved}
              className={
                allPassed
                  ? 'btn bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'btn-primary'
              }
            >
              <Check className="h-3.5 w-3.5" />
              Mark solved (+3d)
            </button>
          ) : (
            <span className="chip border-emerald-200 bg-emerald-50 py-1 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {item.revisionStage === 4 ? 'Mastered' : `In revision (R${item.revisionStage})`}
            </span>
          )}
        </div>
      </div>

      {/* Main split workbench */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* LEFT: Problem, Schema/Test Cases, Notes */}
        <div className="card flex flex-col overflow-hidden lg:col-span-5">
          <div className="flex items-center justify-between border-b border-line bg-sidebar px-3.5 py-2">
            <div className="inline-flex overflow-hidden rounded-md border border-line bg-card text-xs">
              <button
                type="button"
                onClick={() => setLeftTab('problem')}
                className={`px-2.5 py-1 font-medium transition ${
                  leftTab === 'problem' ? 'bg-card2 text-fg' : 'text-muted hover:text-fg'
                }`}
              >
                {isSql ? 'Problem & Schema' : 'Problem & Tests'}
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('notes')}
                className={`border-l border-line px-2.5 py-1 font-medium transition ${
                  leftTab === 'notes' ? 'bg-card2 text-fg' : 'text-muted hover:text-fg'
                }`}
              >
                Gotcha & Notes
              </button>
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={handleGenerate}
              title="Generate problem statement + runnable sample tests via Nebius AI"
              className="btn-outline px-2.5 py-1 text-xs"
            >
              {generating ? (
                <RefreshCw className="h-3 w-3 animate-spin text-primary" />
              ) : (
                <Wand2 className="h-3 w-3 text-primary" />
              )}
              {generating ? 'Generating…' : statement ? 'Regenerate tests' : 'Generate problem & tests'}
            </button>
          </div>

          <div className="max-h-[680px] flex-1 space-y-4 overflow-y-auto p-4">
            {leftTab === 'problem' ? (
              <>
                {/* Problem statement */}
                <div>
                  <label className="label" htmlFor="wb-stmt">
                    {isSql ? 'Problem statement' : 'Problem description'}
                  </label>
                  <textarea
                    id="wb-stmt"
                    rows={statement ? 6 : 3}
                    value={statement}
                    onChange={(e) => {
                      setStatement(e.target.value);
                      scheduleSaveWorkbench({ statement: e.target.value });
                    }}
                    placeholder={
                      isSql
                        ? 'Click "Generate problem & tests" to auto-fill the SQLite schema, sample rows, and expected output — or paste your own below.'
                        : generating
                          ? 'Preparing LeetCode-style problem statement, Solution signature, and test cases…'
                          : 'Click "Generate problem & tests" to auto-fill the problem statement, Solution function signature, and JSON test cases.'
                    }
                    className="input resize-y text-xs leading-relaxed"
                  />
                </div>

                {!isSql && functionSpec && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-sidebar/80 px-3 py-2">
                    <div className="min-w-0 font-mono text-[11px] text-fg">
                      <span className="text-muted">Solution::</span>
                      <span className="font-semibold text-primary">{functionSpec.methodName}</span>
                      <span className="text-muted">
                        ({functionSpec.params.map((p) => `${p.name}: ${p.type}`).join(', ')}) →{' '}
                      </span>
                      <span>{functionSpec.returnType}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {functionSpec.inPlace && (
                        <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted border border-line">
                          in-place
                        </span>
                      )}
                      {functionSpec.unordered && (
                        <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted border border-line">
                          any order
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {isSql ? (
                  <>
                    {/* SQLite Schema editor */}
                    <div>
                      <label className="label" htmlFor="wb-schema">
                        SQLite schema &amp; seed data (runs in memory before your query)
                      </label>
                      <textarea
                        id="wb-schema"
                        rows={11}
                        value={sqlSchema}
                        onChange={(e) => {
                          setSqlSchema(e.target.value);
                          scheduleSaveWorkbench({ sqlSchema: e.target.value });
                        }}
                        spellCheck={false}
                        className="input resize-y font-mono text-[11.5px] leading-relaxed"
                      />
                    </div>

                    {sqlExpected && sqlExpected.rows?.length > 0 && (
                      <div>
                        <div className="label">Expected output ({sqlExpected.rows.length} rows)</div>
                        <div className="overflow-x-auto rounded-md border border-line">
                          <table className="w-full text-left font-mono text-[11px]">
                            <thead className="border-b border-line bg-sidebar text-muted">
                              <tr>
                                {sqlExpected.columns.map((c, i) => (
                                  <th key={i} className="px-2.5 py-1.5 font-medium">
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {sqlExpected.rows.map((row, ri) => (
                                <tr key={ri}>
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="px-2.5 py-1.5">
                                      {cell === null ? <span className="text-muted">NULL</span> : String(cell)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  /* DSA Test Cases editor */
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="label mb-0">Test cases ({dsaTests.length})</span>
                      <button type="button" onClick={addTest} className="btn-outline px-2 py-0.5 text-xs">
                        <Plus className="h-3 w-3" /> Add case
                      </button>
                    </div>

                    {dsaTests.map((tc, idx) => (
                      <div key={idx} className="rounded-md border border-line bg-sidebar/60 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <input
                            value={tc.name}
                            onChange={(e) => updateTest(idx, { name: e.target.value })}
                            className="bg-transparent text-xs font-semibold text-fg focus:outline-none"
                          />
                          {dsaTests.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeTest(idx)}
                              aria-label="Remove test case"
                              className="text-muted hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div>
                            <div className="mb-1 font-mono text-[10px] text-muted">arguments</div>
                            <textarea
                              rows={3}
                              value={tc.input}
                              onChange={(e) => updateTest(idx, { input: e.target.value })}
                              spellCheck={false}
                              placeholder="nums = [2, 7, 11, 15]"
                              className="input resize-y font-mono text-[11px]"
                            />
                          </div>
                          <div>
                            <div className="mb-1 font-mono text-[10px] text-muted">expected return</div>
                            <textarea
                              rows={3}
                              value={tc.expectedOutput}
                              onChange={(e) => updateTest(idx, { expectedOutput: e.target.value })}
                              spellCheck={false}
                              placeholder="[0, 1]"
                              className="input resize-y font-mono text-[11px]"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              /* Gotcha & Notes tab */
              <div className="space-y-4">
                <div className="rounded-md border border-primary/30 bg-primary-soft/40 p-3">
                  <label className="mb-1 block text-[11px] font-semibold text-primary" htmlFor="wb-gotcha">
                    One-line gotcha
                  </label>
                  <input
                    id="wb-gotcha"
                    maxLength={280}
                    value={keyInsight}
                    onChange={(e) => setKeyInsight(e.target.value)}
                    onBlur={() => handleSaveNotes(keyInsight, notes)}
                    placeholder="Key invariant or pitfall to remember in 1 line…"
                    className="input bg-card text-xs"
                  />
                </div>
                <div>
                  <label className="label" htmlFor="wb-notes">
                    Notes &amp; complexity
                  </label>
                  <textarea
                    id="wb-notes"
                    rows={12}
                    maxLength={5000}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    onBlur={() => handleSaveNotes(keyInsight, notes)}
                    placeholder="Approach, edge cases, time/space complexity…"
                    className="input resize-y text-xs leading-relaxed"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleSaveNotes(keyInsight, notes)}
                  className="btn-outline text-xs"
                >
                  Save notes
                </button>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Code Editor + Output / Results */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          {/* Code Editor */}
          <div className="card flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sidebar px-3.5 py-2">
              <div className="flex items-center gap-2">
                {isSql ? (
                  <span className="rounded border border-line bg-card px-2 py-0.5 font-mono text-xs font-medium">
                    SQLite 3.50
                  </span>
                ) : (
                  <div className="inline-flex overflow-hidden rounded-md border border-line bg-card text-xs">
                    {LANG_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setLang(opt.id);
                          setDsaResult(null);
                        }}
                        className={`px-2.5 py-1 font-medium transition ${
                          lang === opt.id
                            ? 'border border-primary bg-primary-soft/50 text-fg'
                            : 'text-muted hover:bg-card2 hover:text-fg'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
                <span className="font-mono text-[10px] text-muted">
                  {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : ''}
                </span>
              </div>

              <button
                type="button"
                disabled={running}
                onClick={handleRun}
                className="btn-primary px-3 py-1 text-xs"
              >
                {running ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {running ? 'Running…' : isSql ? 'Run query (⌘↵)' : 'Run tests (⌘↵)'}
              </button>
            </div>

            <textarea
              value={currentCode}
              onChange={(e) => updateCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const start = el.selectionStart;
                  const end = el.selectionEnd;
                  const next = currentCode.slice(0, start) + '  ' + currentCode.slice(end);
                  updateCode(next);
                  requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = start + 2;
                  });
                }
              }}
              spellCheck={false}
              rows={17}
              placeholder={isSql ? 'SELECT ...' : '// Write your solution here…'}
              className="w-full resize-y bg-[#181817] p-4 font-mono text-[12.5px] leading-relaxed text-stone-100 focus:outline-none"
            />
          </div>

          {/* Results Panel */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line bg-sidebar px-4 py-2">
              <span className="text-xs font-semibold text-fg">Test output</span>
              {!isSql && dsaResult && dsaResult.compiled && (
                <span
                  className={`font-mono text-xs font-semibold ${
                    dsaResult.passedCount === dsaResult.totalCount
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {dsaResult.passedCount} / {dsaResult.totalCount} passed
                </span>
              )}
              {isSql && sqlResult && (
                <span
                  className={`font-mono text-xs font-medium ${
                    !sqlResult.ok || sqlResult.passed === false
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {!sqlResult.ok
                    ? 'Error'
                    : sqlResult.passed === true
                      ? `Passed · ${sqlResult.rowCount} rows · ${sqlResult.runtimeMs}ms`
                      : sqlResult.passed === false
                        ? `Output mismatch · ${sqlResult.rowCount} rows · ${sqlResult.runtimeMs}ms`
                        : `${sqlResult.rowCount} rows · ${sqlResult.runtimeMs}ms`}
                </span>
              )}
            </div>

            <div className="p-4">
              {!isSql ? (
                !dsaResult ? (
                  <p className="text-xs text-muted">
                    Press <kbd className="rounded border border-line bg-card2 px-1 font-mono text-[10px]">⌘↵</kbd> or
                    click <strong>Run tests</strong> to compile and test your code locally.
                  </p>
                ) : !dsaResult.compiled ? (
                  <div className="rounded-md border border-red-200 bg-red-50 p-3 dark:border-red-500/40 dark:bg-red-500/10">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
                      <AlertCircle className="h-3.5 w-3.5" /> Compilation Error
                    </div>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-[11px] text-red-700 dark:text-red-300">
                      {dsaResult.compileError}
                    </pre>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {dsaResult.results.map((r, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setActiveCaseIdx(i)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                            activeCaseIdx === i ? 'border-primary bg-primary-soft/50 text-fg' : 'border-line bg-card text-muted'
                          }`}
                        >
                          {r.passed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-red-600" />
                          )}
                          {r.name}
                          <span className="font-mono text-[10px] opacity-75">{r.runtimeMs}ms</span>
                        </button>
                      ))}
                    </div>

                    {dsaResult.results[activeCaseIdx] && (() => {
                      const cur = dsaResult.results[activeCaseIdx];
                      return (
                        <div className="space-y-2.5 text-xs">
                          {cur.stderr && (
                            <div className="rounded-md border border-red-200 bg-red-50 p-2.5 font-mono text-[11px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                              {cur.stderr}
                            </div>
                          )}
                          {cur.stdout && (
                            <div>
                              <div className="mb-1 font-mono text-[10px] text-muted">Stdout (debug prints)</div>
                              <pre className="max-h-28 overflow-auto rounded-md border border-line bg-sidebar p-2 font-mono text-[11px] text-fg">
                                {cur.stdout}
                              </pre>
                            </div>
                          )}
                          <div className="grid gap-2.5 sm:grid-cols-3">
                            <div>
                              <div className="mb-1 font-mono text-[10px] text-muted">Input</div>
                              <pre className="max-h-36 overflow-auto rounded-md border border-line bg-sidebar p-2 font-mono text-[11px]">
                                {cur.input || '(empty)'}
                              </pre>
                            </div>
                            <div>
                              <div className="mb-1 font-mono text-[10px] text-muted">Output</div>
                              <pre
                                className={`max-h-36 overflow-auto rounded-md border p-2 font-mono text-[11px] ${
                                  cur.passed
                                    ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                                    : 'border-red-200 bg-red-50/60 dark:border-red-500/30 dark:bg-red-500/10'
                                }`}
                              >
                                {cur.actualOutput || '(empty)'}
                              </pre>
                            </div>
                            <div>
                              <div className="mb-1 font-mono text-[10px] text-muted">Expected</div>
                              <pre className="max-h-36 overflow-auto rounded-md border border-line bg-sidebar p-2 font-mono text-[11px]">
                                {cur.expectedOutput || '(none set)'}
                              </pre>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )
              ) : !sqlResult ? (
                <p className="text-xs text-muted">
                  Press <kbd className="rounded border border-line bg-card2 px-1 font-mono text-[10px]">⌘↵</kbd> or
                  click <strong>Run query</strong> to execute against the in-memory SQLite database.
                </p>
              ) : !sqlResult.ok ? (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 font-mono text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
                  {sqlResult.error}
                </div>
              ) : (
                <div className="space-y-2">
                  {sqlResult.columns.length === 0 ? (
                    <p className="text-xs text-muted">Query executed successfully (0 columns returned).</p>
                  ) : (
                    <div className="max-h-64 overflow-auto rounded-md border border-line">
                      <table className="w-full text-left font-mono text-xs">
                        <thead className="sticky top-0 border-b border-line bg-sidebar text-muted">
                          <tr>
                            {sqlResult.columns.map((c, i) => (
                              <th key={i} className="px-3 py-2 font-medium">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {sqlResult.rows.map((row, ri) => (
                            <tr key={ri} className="hover:bg-card2/50">
                              {row.map((cell, ci) => (
                                <td key={ci} className="px-3 py-1.5">
                                  {cell === null ? <span className="text-muted">NULL</span> : String(cell)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
