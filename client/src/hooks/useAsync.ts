import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api';

/** Load data with an AbortSignal; exposes reload + local setData for optimistic updates. */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const ctrlRef = useRef<AbortController | null>(null);

  const load = useCallback(async (silent = false) => {
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await fnRef.current(ctrl.signal);
      if (!ctrl.signal.aborted) setData(res);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      if (!ctrl.signal.aborted) setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return () => ctrlRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  /** reload(true) refetches without showing the loading skeleton. */
  const reload = useCallback((silent = true) => load(silent), [load]);

  return { data, setData, error, loading, reload };
}

/** Debounce a value. */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function errMsg(e: unknown): string {
  return e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong';
}
