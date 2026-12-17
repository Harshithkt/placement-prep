import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { errMsg } from '../hooks/useAsync';
import { useToast } from './Toast';

interface FocusSession {
  itemId: string;
  itemTitle: string;
  trackKey: string;
  mode: 'countdown' | 'stopwatch';
  targetSec: number; // for countdown (e.g. 25*60)
  elapsedSec: number;
  running: boolean;
}

interface FocusCtxValue {
  session: FocusSession | null;
  start: (item: { _id: string; title: string; trackKey: string }, minutes?: number) => void;
  togglePause: () => void;
  finishAndLog: () => Promise<void>;
  discard: () => void;
}

const FocusCtx = createContext<FocusCtxValue>({
  session: null,
  start: () => {},
  togglePause: () => {},
  finishAndLog: async () => {},
  discard: () => {},
});

export const useFocusTimer = () => useContext(FocusCtx);

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function FocusProvider({
  children,
  onLogged,
}: {
  children: ReactNode;
  onLogged?: () => void;
}) {
  const toast = useToast();
  const [session, setSession] = useState<FocusSession | null>(null);
  const sessionRef = useRef<FocusSession | null>(null);
  sessionRef.current = session;

  const commitLog = useCallback(
    async (s: FocusSession) => {
      if (s.elapsedSec < 10) {
        toast.info('Session under 10s — discarded');
        setSession(null);
        return;
      }
      try {
        await api.logFocus(s.itemId, s.elapsedSec);
        const mins = Math.max(1, Math.round(s.elapsedSec / 60));
        toast.success(`Logged ${mins}m focus on "${s.itemTitle}"`);
        setSession(null);
        onLogged?.();
      } catch (e) {
        toast.error(errMsg(e));
      }
    },
    [toast, onLogged],
  );

  useEffect(() => {
    if (!session?.running) return;
    const id = setInterval(() => {
      setSession((prev) => {
        if (!prev || !prev.running) return prev;
        const nextElapsed = prev.elapsedSec + 1;
        if (prev.mode === 'countdown' && nextElapsed >= prev.targetSec) {
          // Auto-log when Pomodoro countdown finishes!
          const done = { ...prev, elapsedSec: prev.targetSec, running: false };
          setTimeout(() => commitLog(done), 0);
          return done;
        }
        return { ...prev, elapsedSec: nextElapsed };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [session?.running, commitLog]);

  const start = useCallback(
    (item: { _id: string; title: string; trackKey: string }, minutes = 25) => {
      setSession({
        itemId: item._id,
        itemTitle: item.title,
        trackKey: item.trackKey,
        mode: minutes > 0 ? 'countdown' : 'stopwatch',
        targetSec: minutes * 60,
        elapsedSec: 0,
        running: true,
      });
    },
    [],
  );

  const togglePause = useCallback(() => {
    setSession((prev) => (prev ? { ...prev, running: !prev.running } : null));
  }, []);

  const finishAndLog = useCallback(async () => {
    if (!sessionRef.current) return;
    await commitLog(sessionRef.current);
  }, [commitLog]);

  const discard = useCallback(() => setSession(null), []);

  return (
    <FocusCtx.Provider value={{ session, start, togglePause, finishAndLog, discard }}>
      {children}
    </FocusCtx.Provider>
  );
}
