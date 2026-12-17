import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  Code2,
  Database,
  Flame,
  Home,
  LogOut,
  MessageSquare,
  Moon,
  Pause,
  Play,
  RotateCw,
  Search,
  Settings as SettingsIcon,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth } from './AuthContext';
import { CommandPalette } from './CommandPalette';
import { FocusProvider, formatClock, useFocusTimer } from './FocusContext';

interface SidebarMeta {
  dueCount: number;
  overdueCount: number;
  streak: number;
  totalDone: number;
  totalItems: number;
  trackProgress: Record<string, { done: number; total: number }>;
}

interface AppChromeCtx {
  dueCount: number;
  theme: 'dark' | 'light';
  refreshDue: () => Promise<void>;
  toggleTheme: () => Promise<void>;
  setThemeLocal: (t: 'dark' | 'light') => void;
}

const ChromeCtx = createContext<AppChromeCtx>({
  dueCount: 0,
  theme: 'light',
  refreshDue: async () => {},
  toggleTheme: async () => {},
  setThemeLocal: () => {},
});

export const useAppChrome = () => useContext(ChromeCtx);

interface NavItem {
  to: string;
  label: string;
  icon: typeof Home;
  end?: boolean;
  badge?: boolean;
  trackKey?: string;
}

const NAV_GROUPS: { heading: string; items: NavItem[] }[] = [
  {
    heading: 'Workspace',
    items: [
      { to: '/', label: 'Today', icon: Home, end: true },
      { to: '/revision', label: 'Revision queue', icon: RotateCw, badge: true },
      { to: '/planner', label: 'Study plan', icon: Calendar },
    ],
  },
  {
    heading: 'Syllabus',
    items: [
      { to: '/tracks', label: 'All tracks', icon: BookOpen, end: true },
      { to: '/tracks/dsa-a2z', label: 'DSA sheet', icon: Code2, trackKey: 'dsa-a2z' },
      { to: '/tracks/sql-50', label: 'SQL sheet', icon: Database, trackKey: 'sql-50' },
    ],
  },
  {
    heading: 'Tools',
    items: [
      { to: '/ask', label: 'Ask AI', icon: MessageSquare },
      { to: '/stats', label: 'Analytics', icon: BarChart3 },
      { to: '/settings', label: 'Settings', icon: SettingsIcon },
    ],
  },
];

const MOBILE_NAV: NavItem[] = [
  { to: '/', label: 'Today', icon: Home, end: true },
  { to: '/tracks', label: 'Tracks', icon: BookOpen },
  { to: '/revision', label: 'Revision', icon: RotateCw, badge: true },
  { to: '/planner', label: 'Plan', icon: Calendar },
  { to: '/ask', label: 'Ask AI', icon: MessageSquare },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

function pageTitleFromPath(pathname: string): string {
  if (pathname === '/') return 'Today';
  if (pathname === '/tracks') return 'Tracks';
  if (pathname === '/tracks/dsa-a2z') return 'DSA Sheet (A2Z)';
  if (pathname === '/tracks/sql-50') return 'SQL Sheet';
  if (pathname.startsWith('/tracks/')) return 'Track';
  if (pathname.startsWith('/solve/')) return 'Solve Workbench';
  if (pathname === '/revision') return 'Revision queue';
  if (pathname === '/planner') return 'Study plan';
  if (pathname === '/ask') return 'Ask AI';
  if (pathname === '/stats') return 'Analytics';
  if (pathname === '/settings') return 'Settings';
  return 'PrepDeck';
}

function ActiveFocusPill() {
  const { session, togglePause, finishAndLog, discard } = useFocusTimer();
  if (!session) return null;

  const displaySec =
    session.mode === 'countdown'
      ? Math.max(0, session.targetSec - session.elapsedSec)
      : session.elapsedSec;

  return (
    <div className="flex items-center gap-1.5 rounded-md border border-primary/35 bg-primary-soft/90 px-2 py-1 text-xs backdrop-blur-md">
      <Timer className={`h-3.5 w-3.5 text-primary ${session.running ? 'animate-pulse' : ''}`} />
      <Link
        to={`/tracks/${session.trackKey}?item=${session.itemId}`}
        className="max-w-28 truncate font-medium text-fg hover:text-primary"
        title={session.itemTitle}
      >
        {session.itemTitle}
      </Link>
      <span className="font-mono font-semibold text-primary tabular">{formatClock(displaySec)}</span>
      <button
        type="button"
        onClick={togglePause}
        className="rounded p-0.5 text-fg hover:bg-card"
        title={session.running ? 'Pause' : 'Resume'}
      >
        {session.running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
      </button>
      <button
        type="button"
        onClick={finishAndLog}
        className="rounded p-0.5 text-emerald-700 hover:bg-card dark:text-emerald-300"
        title="Stop & log focus time"
      >
        <Check className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={discard}
        className="rounded p-0.5 text-muted hover:bg-card hover:text-fg"
        title="Discard timer"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

export function Layout({ children }: { children?: ReactNode }) {
  const location = useLocation();
  const { user, logout } = useAuth();
  const [meta, setMeta] = useState<SidebarMeta>({
    dueCount: 0,
    overdueCount: 0,
    streak: 0,
    totalDone: 0,
    totalItems: 0,
    trackProgress: {},
  });
  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [paletteOpen, setPaletteOpen] = useState(false);

  const applyTheme = useCallback((t: 'dark' | 'light') => {
    setTheme(t);
    const root = document.documentElement;
    root.classList.toggle('light', t === 'light');
    root.classList.toggle('dark', t === 'dark');
  }, []);

  const refreshDue = useCallback(async () => {
    try {
      const dash = await api.dashboard();
      const trackProgress: Record<string, { done: number; total: number }> = {};
      let totalDone = 0;
      let totalItems = 0;
      for (const tr of dash.tracks) {
        const done = tr.counts.solved + tr.counts.mastered;
        trackProgress[tr.key] = { done, total: tr.counts.total };
        totalDone += done;
        totalItems += tr.counts.total;
      }
      setMeta({
        dueCount: dash.dueCount,
        overdueCount: dash.overdueCount,
        streak: dash.currentStreak,
        totalDone,
        totalItems,
        trackProgress,
      });
    } catch {
      /* non-fatal */
    }
  }, []);

  useEffect(() => {
    refreshDue();
    api
      .settings()
      .then((s) => applyTheme(s.theme ?? 'light'))
      .catch(() => applyTheme('light'));
  }, [refreshDue, applyTheme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleTheme = useCallback(async () => {
    const next = theme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    try {
      await api.updateSettings({ theme: next });
    } catch {
      /* ignore */
    }
  }, [theme, applyTheme]);

  const currentTitle = pageTitleFromPath(location.pathname);
  const overallPct = meta.totalItems > 0 ? Math.round((meta.totalDone / meta.totalItems) * 100) : 0;

  return (
    <ChromeCtx.Provider
      value={{ dueCount: meta.dueCount, theme, refreshDue, toggleTheme, setThemeLocal: applyTheme }}
    >
      <FocusProvider onLogged={refreshDue}>
        <div className="flex min-h-screen bg-transparent text-fg">
          {/* Frosted, structured left sidebar with live counters & crisp active indicator */}
          <aside className="sticky top-0 hidden h-screen w-14 shrink-0 flex-col border-r border-line bg-sidebar/80 backdrop-blur-xl sm:flex lg:w-[244px]">
            {/* Brand + live streak pill */}
            <div className="flex h-12 items-center justify-between gap-2 border-b border-line/70 px-3 lg:px-3.5">
              <Link to="/" className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-white shadow-[0_1px_4px_rgba(232,90,42,0.35)]">
                  P
                </div>
                <span className="hidden truncate text-[13.5px] font-semibold tracking-tight text-fg lg:inline">
                  PrepDeck
                </span>
              </Link>
              <div
                title={`${meta.streak} day streak`}
                className="hidden items-center gap-1 rounded-full border border-line bg-card/80 px-2 py-0.5 font-mono text-[10px] font-medium text-fg backdrop-blur lg:inline-flex"
              >
                <Flame className={`h-3 w-3 ${meta.streak > 0 ? 'text-primary' : 'text-muted'}`} />
                {meta.streak}d
              </div>
            </div>

            {/* Sidebar quick search trigger (⌘K) */}
            <div className="hidden px-3 pt-3 pb-1 lg:block">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="flex w-full items-center justify-between rounded-md border border-line bg-card/85 px-2.5 py-1.5 text-xs text-muted shadow-[0_1px_2px_rgba(0,0,0,0.02)] backdrop-blur transition hover:border-fg/25 hover:text-fg"
              >
                <span className="flex items-center gap-2">
                  <Search className="h-3.5 w-3.5" />
                  Quick jump…
                </span>
                <kbd className="rounded bg-card2 px-1.5 py-0.2 font-mono text-[10px] text-muted">⌘K</kbd>
              </button>
            </div>

            {/* Grouped nav with active left accent bar & live counts */}
            <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3 lg:px-3" aria-label="Main navigation">
              {NAV_GROUPS.map((group) => (
                <div key={group.heading}>
                  <div className="mb-1 hidden px-2 text-[10px] font-semibold uppercase tracking-wider text-muted/75 lg:block">
                    {group.heading}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const tp = item.trackKey ? meta.trackProgress[item.trackKey] : null;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          title={item.label}
                          className={({ isActive }) =>
                            `group relative flex items-center justify-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-all lg:justify-start ${
                              isActive
                                ? 'bg-card font-medium text-fg shadow-[0_1px_3px_rgba(0,0,0,0.06)] ring-1 ring-line'
                                : 'text-muted hover:bg-card/70 hover:text-fg'
                            }`
                          }
                        >
                          {({ isActive }) => (
                            <>
                              {isActive && (
                                <span className="absolute top-1.5 bottom-1.5 left-0 hidden w-[3px] rounded-r-full bg-primary lg:block" />
                              )}
                              <Icon
                                className={`h-4 w-4 shrink-0 stroke-[1.8] transition ${
                                  isActive ? 'text-primary' : 'text-muted group-hover:text-fg'
                                }`}
                              />
                              <span className="hidden flex-1 truncate lg:inline">{item.label}</span>
                              {item.badge && meta.dueCount > 0 && (
                                <span className="absolute top-0.5 right-0.5 flex items-center gap-1 rounded-full bg-primary-soft px-1.5 py-0.2 font-mono text-[10px] font-semibold text-primary lg:static">
                                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                                  {meta.dueCount}
                                </span>
                              )}
                              {tp && (
                                <span className="hidden font-mono text-[10px] text-muted tabular lg:inline">
                                  {tp.done}/{tp.total}
                                </span>
                              )}
                            </>
                          )}
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>

            {/* Bottom progress + spaced review widget */}
            <div className="hidden space-y-2.5 border-t border-line/70 p-3 lg:block">
              {/* Compact overall progress strip */}
              <div className="rounded-md border border-line/80 bg-card/75 px-3 py-2 backdrop-blur">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-fg">Syllabus</span>
                  <span className="font-mono text-[11px] text-muted tabular">
                    {meta.totalDone}/{meta.totalItems} ({overallPct}%)
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-card2">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-300"
                    style={{ width: `${overallPct}%` }}
                  />
                </div>
              </div>

              {/* Spaced review action card */}
              <div className="card p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-fg">Spaced review</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                      meta.dueCount > 0
                        ? 'bg-primary-soft text-primary'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    }`}
                  >
                    {meta.dueCount > 0 ? `${meta.dueCount} due` : 'Clear'}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-muted">
                  {meta.dueCount > 0
                    ? `${meta.overdueCount > 0 ? `${meta.overdueCount} overdue · ` : ''}Review now to lock in patterns.`
                    : 'All caught up on 3 · 7 · 30 reviews.'}
                </p>
                <Link
                  to="/revision"
                  className={`mt-2.5 w-full justify-center text-xs ${
                    meta.dueCount > 0 ? 'btn-primary' : 'btn-outline'
                  }`}
                >
                  {meta.dueCount > 0 ? 'Start revision' : 'Gotcha sheet'}
                </Link>
              </div>
              {user && (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-line bg-card/75 px-2.5 py-2 backdrop-blur">
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-card2 font-mono text-[10px] font-semibold uppercase text-fg">
                      {user.name.slice(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-fg">{user.name}</div>
                      <div className="truncate text-[10px] text-muted">{user.email}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => logout()}
                    title="Sign out"
                    aria-label="Sign out"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted transition hover:bg-card2 hover:text-fg"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </aside>

          {/* Right pane */}
          <div className="flex min-w-0 flex-1 flex-col pb-16 sm:pb-0">
            <header className="sticky top-0 z-30 flex h-12 items-center justify-between gap-2 border-b border-line bg-app/75 px-4 backdrop-blur-xl sm:px-7">
              <div className="flex items-center gap-3">
                <div className="flex h-6 w-6 items-center justify-center rounded-md bg-primary text-xs font-bold text-white sm:hidden">
                  P
                </div>
                <span className="text-[13px] font-medium text-fg">{currentTitle}</span>
                <ActiveFocusPill />
              </div>

              <div className="flex items-center gap-2.5 text-[13px]">
                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card/80 px-2.5 py-1 text-xs text-muted backdrop-blur transition hover:bg-card hover:text-fg lg:hidden"
                >
                  <Search className="h-3.5 w-3.5" />
                  <kbd className="font-mono text-[10px]">⌘K</kbd>
                </button>
                <Link
                  to="/planner"
                  className="hidden rounded-md border border-line bg-card/80 px-2.5 py-1 text-xs font-medium text-fg backdrop-blur transition hover:bg-card2 sm:inline-flex"
                >
                  Study plan
                </Link>
                <Link to="/ask" className="hidden text-xs font-medium text-muted transition hover:text-fg sm:inline">
                  Ask AI
                </Link>
                <button
                  onClick={toggleTheme}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-card/80 text-muted backdrop-blur transition hover:bg-card2 hover:text-fg"
                  aria-label="Toggle theme"
                  title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
                >
                  {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                </button>
                {user && (
                  <button
                    type="button"
                    onClick={() => logout()}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-card/80 text-muted backdrop-blur transition hover:bg-card2 hover:text-fg lg:hidden"
                    aria-label="Sign out"
                    title={`Sign out (${user.email})`}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </header>

            <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-6 sm:px-7">
              {children ?? <Outlet />}
            </main>
          </div>

          <nav
            className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-line bg-app/80 backdrop-blur-xl sm:hidden"
            aria-label="Mobile navigation"
          >
            {MOBILE_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium ${
                      isActive ? 'text-primary' : 'text-muted'
                    }`
                  }
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                  {item.badge && meta.dueCount > 0 && (
                    <span className="absolute top-1 right-2 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-white">
                      {meta.dueCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          onToggleTheme={toggleTheme}
        />
      </FocusProvider>
    </ChromeCtx.Provider>
  );
}
