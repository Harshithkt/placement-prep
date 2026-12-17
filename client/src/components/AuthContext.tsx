import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Lock, LogIn, UserPlus } from 'lucide-react';
import { api } from '../api';
import type { AuthUser } from '../api/types';
import { errMsg } from '../hooks/useAsync';

interface AuthCtxValue {
  user: AuthUser | null;
  loading: boolean;
  hasUsers: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthCtx = createContext<AuthCtxValue | null>(null);

export function useAuth(): AuthCtxValue {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hasUsers, setHasUsers] = useState(true);
  const [loading, setLoading] = useState(true);

  const checkStatus = useCallback(async () => {
    try {
      const res = await api.authStatus();
      setUser(res.user);
      setHasUsers(res.hasUsers);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkStatus();
    const onUnauthorized = () => setUser(null);
    window.addEventListener('prepdeck:unauthorized', onUnauthorized);
    return () => window.removeEventListener('prepdeck:unauthorized', onUnauthorized);
  }, [checkStatus]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password });
    setUser(res.user);
    setHasUsers(true);
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const res = await api.register({ name, email, password });
    setUser(res.user);
    setHasUsers(true);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthCtx.Provider value={{ user, loading, hasUsers, login, register, logout }}>
      {children}
    </AuthCtx.Provider>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading, hasUsers, login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Default to Create Account on first run when no user exists yet
  useEffect(() => {
    if (!loading && !hasUsers) setMode('register');
  }, [loading, hasUsers]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-app text-xs text-muted">
        Checking session…
      </div>
    );
  }

  if (user) return <>{children}</>;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'register') {
        await register(name, email, password);
      } else {
        await login(email, password);
      }
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-app px-4 py-12 text-fg">
      <div className="w-full max-w-sm space-y-6">
        {/* Brand */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-base font-bold text-white shadow-[0_4px_14px_rgba(232,90,42,0.35)]">
            P
          </div>
          <h1 className="mt-3 text-lg font-semibold tracking-tight">PrepDeck</h1>
          <p className="mt-1 text-xs text-muted">
            {mode === 'register'
              ? hasUsers
                ? 'Create a new account to access PrepDeck.'
                : 'Create your local account to protect your workspace.'
              : 'Sign in to continue your placement prep.'}
          </p>
        </div>

        {/* Auth Card */}
        <div className="card p-6 space-y-5">
          <div className="grid grid-cols-2 rounded-lg border border-line bg-sidebar p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`rounded-md py-1.5 font-medium transition ${
                mode === 'login' ? 'bg-card text-fg shadow-xs' : 'text-muted hover:text-fg'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`rounded-md py-1.5 font-medium transition ${
                mode === 'register' ? 'bg-card text-fg shadow-xs' : 'text-muted hover:text-fg'
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <div>
                <label className="label" htmlFor="auth-name">
                  Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Harshith"
                  className="input"
                />
              </div>
            )}

            <div>
              <label className="label" htmlFor="auth-email">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input"
              />
            </div>

            <div>
              <label className="label" htmlFor="auth-password">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 6 characters' : '••••••••'}
                className="input"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                {error}
              </div>
            )}

            <button type="submit" disabled={busy} className="btn-primary w-full justify-center py-2 text-xs">
              {mode === 'register' ? (
                <UserPlus className="h-3.5 w-3.5" />
              ) : (
                <LogIn className="h-3.5 w-3.5" />
              )}
              {busy ? 'Please wait…' : mode === 'register' ? 'Create account' : 'Sign in'}
            </button>
          </form>

          <div className="flex items-center justify-center gap-1.5 border-t border-line pt-3 text-[11px] text-muted">
            <Lock className="h-3 w-3" />
            <span>Salted scrypt passwords · HttpOnly session cookie</span>
          </div>
        </div>
      </div>
    </div>
  );
}
