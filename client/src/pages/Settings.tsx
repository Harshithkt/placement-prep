import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Lock,
  LogOut,
  Mail,
  PlugZap,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api';
import type { AiTestResult, EmailDigestPreview, Settings as SettingsType } from '../api/types';
import { errMsg, useAsync } from '../hooks/useAsync';
import { useAuth } from '../components/AuthContext';
import { useAppChrome } from '../components/Layout';
import { useToast } from '../components/Toast';
import { ConfirmDialog, ErrorBanner, Skeleton } from '../components/ui';

const TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
];

export function Settings() {
  const toast = useToast();
  const { user, logout } = useAuth();
  const { setThemeLocal, refreshDue } = useAppChrome();
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const settingsQ = useAsync((sig) => api.settings(sig), []);
  const aiStatusQ = useAsync((sig) => api.aiStatus(sig), []);
  const emailStatusQ = useAsync((sig) => api.emailStatus(sig), []);

  const [form, setForm] = useState<SettingsType | null>(null);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [emailRecipient, setEmailRecipient] = useState('');
  const [emailTime, setEmailTime] = useState('08:00');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailSending, setEmailSending] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [emailPreview, setEmailPreview] = useState<EmailDigestPreview | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AiTestResult | null>(null);

  const [restoreJson, setRestoreJson] = useState<unknown | null>(null);
  const [restoreConfirm, setRestoreConfirm] = useState(false);

  const [keepCustom, setKeepCustom] = useState(true);
  const [resetStep, setResetStep] = useState<0 | 1 | 2>(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (settingsQ.data && !form) {
      setForm(settingsQ.data);
      setEmailEnabled(Boolean(settingsQ.data.emailDigestEnabled));
      setEmailRecipient(settingsQ.data.emailRecipient || user?.email || '');
      setEmailTime(settingsQ.data.emailDigestTime || '08:00');
    }
  }, [settingsQ.data, form, user?.email]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const updated = await api.updateSettings({
        timezone: form.timezone,
        dailySolveGoal: form.dailySolveGoal,
        dailyReviewGoal: form.dailyReviewGoal,
        theme: form.theme,
        defaultCodeLanguage: form.defaultCodeLanguage,
        nebiusModel: form.nebiusModel,
      });
      setForm(updated);
      setThemeLocal(updated.theme);
      toast.success('Settings saved');
      await aiStatusQ.reload(true);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTestAi = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.aiTest();
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, model: form?.nebiusModel ?? '', message: errMsg(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      setRestoreJson(parsed);
      setRestoreConfirm(true);
    } catch {
      toast.error('Invalid JSON file');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleRestoreConfirm = async () => {
    if (!restoreJson) return;
    try {
      const res = await api.restore(restoreJson);
      toast.success(`Restored ${res.counts.items ?? 0} items from backup`);
      setRestoreConfirm(false);
      setRestoreJson(null);
      await Promise.all([settingsQ.reload(true), refreshDue()]);
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const handleResetProgress = async () => {
    try {
      await api.reset(keepCustom);
      toast.success('Progress reset complete');
      setResetStep(0);
      await refreshDue();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  if (settingsQ.loading && !form) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Skeleton className="h-12" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (settingsQ.error || !form) {
    return <ErrorBanner message={settingsQ.error ?? 'Could not load settings'} onRetry={() => settingsQ.reload(false)} />;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
        <p className="text-xs text-muted">Goals, appearance, AI model, and JSON backups.</p>
      </div>

      <form onSubmit={handleSave} className="card space-y-5 p-5">
        <h2 className="text-sm font-semibold">Preferences & AI</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="set-solve">
              Daily solve goal
            </label>
            <input
              id="set-solve"
              type="number"
              min={1}
              max={100}
              value={form.dailySolveGoal}
              onChange={(e) => setForm({ ...form, dailySolveGoal: Number(e.target.value) })}
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="set-rev">
              Daily review goal
            </label>
            <input
              id="set-rev"
              type="number"
              min={1}
              max={200}
              value={form.dailyReviewGoal}
              onChange={(e) => setForm({ ...form, dailyReviewGoal: Number(e.target.value) })}
              className="input"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="set-tz">
              Timezone
            </label>
            <select
              id="set-tz"
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              className="input"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="set-theme">
              Appearance
            </label>
            <select
              id="set-theme"
              value={form.theme}
              onChange={(e) => {
                const t = e.target.value as 'dark' | 'light';
                setForm({ ...form, theme: t });
                setThemeLocal(t);
              }}
              className="input"
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>

          <div>
            <label className="label" htmlFor="set-lang">
              Default code language
            </label>
            <select
              id="set-lang"
              value={form.defaultCodeLanguage}
              onChange={(e) =>
                setForm({ ...form, defaultCodeLanguage: e.target.value as SettingsType['defaultCodeLanguage'] })
              }
              className="input"
            >
              <option value="C++">C++</option>
              <option value="Java">Java</option>
              <option value="Python">Python</option>
              <option value="JavaScript">JavaScript</option>
            </select>
          </div>
        </div>

        <div className="border-t border-line pt-5">
          <label className="label" htmlFor="set-model">
            Nebius AI model (API key stays in server/.env)
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="set-model"
              value={form.nebiusModel}
              onChange={(e) => setForm({ ...form, nebiusModel: e.target.value })}
              placeholder="Qwen/Qwen3-30B-A3B-Instruct-2507"
              className="input flex-1 font-mono text-xs"
            />
            <button type="button" disabled={testing} onClick={handleTestAi} className="btn-outline shrink-0">
              <PlugZap className="h-4 w-4 text-primary" />
              {testing ? 'Testing…' : 'Test connection'}
            </button>
          </div>
          {aiStatusQ.data && (
            <p className="mt-1.5 text-[11px] text-muted">
              Host: <code className="text-fg">{aiStatusQ.data.baseUrlHost}</code> · Key:{' '}
              {aiStatusQ.data.enabled ? (
                <span className="font-medium text-emerald-700 dark:text-emerald-400">configured</span>
              ) : (
                <span className="font-medium text-amber-700 dark:text-amber-400">not set</span>
              )}
            </p>
          )}
          {testResult && (
            <div
              className={`mt-2.5 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300'
                  : 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                {testResult.ok ? (
                  <>
                    Connected to <strong>{testResult.model}</strong> in {testResult.latencyMs}ms — reply:{' '}
                    <code>{testResult.reply}</code>
                  </>
                ) : (
                  testResult.message
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-1">
          <button type="submit" disabled={saving} className="btn-primary">
            <Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </form>

      {/* Daily Morning Email Digest */}
      <div className="card space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-medium flex items-center gap-2">
              <Mail className="h-4 w-4 text-primary" /> Daily briefing email
            </h2>
            <p className="text-xs text-muted">
              Sends all due spaced revisions, today&apos;s study plan blocks, revision/new split, and 15m MVD fallback to your inbox.
            </p>
          </div>
          {emailStatusQ.data && (
            <span
              className={`chip ${
                emailStatusQ.data.smtpConfigured
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {emailStatusQ.data.smtpConfigured
                ? `SMTP ready (${emailStatusQ.data.smtpUserMasked})`
                : 'SMTP not configured'}
            </span>
          )}
        </div>

        {emailStatusQ.data && !emailStatusQ.data.smtpConfigured && (
          <div className="rounded-lg border border-line bg-sidebar/80 p-3 text-xs text-muted space-y-1">
            <div className="font-medium text-fg">
              Quick Gmail setup (add to <code className="font-mono">server/.env</code>):
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-fg/85">{`SMTP_HOST=smtp.gmail.com\nSMTP_PORT=465\nSMTP_USER=your-email@gmail.com\nSMTP_PASS=your-16-char-gmail-app-password`}</pre>
            <div className="text-[11px]">
              Restart the server after saving <code className="font-mono">server/.env</code>. You can still preview today&apos;s email below right now.
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3 items-end">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="set-email-to">
              Send to email
            </label>
            <input
              id="set-email-to"
              type="email"
              value={emailRecipient}
              onChange={(e) => setEmailRecipient(e.target.value)}
              placeholder="you@gmail.com"
              className="input text-xs"
            />
          </div>
          <div>
            <label className="label" htmlFor="set-email-time">
              Daily send time
            </label>
            <input
              id="set-email-time"
              type="time"
              value={emailTime}
              onChange={(e) => setEmailTime(e.target.value)}
              className="input font-mono text-xs"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs">
          <input
            type="checkbox"
            checked={emailEnabled}
            onChange={(e) => setEmailEnabled(e.target.checked)}
            className="accent-[#E85A2A]"
          />
          <span>Automatically email me every morning at {emailTime} ({form?.timezone ?? 'Asia/Kolkata'})</span>
          {emailStatusQ.data?.lastDigestSentDate && (
            <span className="ml-auto font-mono text-[10px] text-muted">
              Last sent: {emailStatusQ.data.lastDigestSentDate}
            </span>
          )}
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={emailSaving}
            onClick={async () => {
              setEmailSaving(true);
              try {
                await api.updateSettings({
                  emailDigestEnabled: emailEnabled,
                  emailRecipient: emailRecipient.trim(),
                  emailDigestTime: emailTime,
                });
                await emailStatusQ.reload(true);
                toast.success('Email schedule saved');
              } catch (err) {
                toast.error(errMsg(err));
              } finally {
                setEmailSaving(false);
              }
            }}
            className="btn-outline text-xs"
          >
            <Save className="h-3.5 w-3.5" /> {emailSaving ? 'Saving…' : 'Save email prefs'}
          </button>

          <button
            type="button"
            disabled={previewLoading}
            onClick={async () => {
              if (emailPreview) {
                setEmailPreview(null);
                return;
              }
              setPreviewLoading(true);
              try {
                setEmailPreview(await api.emailPreview());
              } catch (err) {
                toast.error(errMsg(err));
              } finally {
                setPreviewLoading(false);
              }
            }}
            className="btn-outline text-xs"
          >
            <Eye className="h-3.5 w-3.5" />
            {previewLoading ? 'Loading…' : emailPreview ? 'Hide preview' : "Preview today's email"}
          </button>

          <button
            type="button"
            disabled={emailSending}
            onClick={async () => {
              setEmailSending(true);
              try {
                const res = await api.sendEmailNow(emailRecipient.trim() || undefined);
                await emailStatusQ.reload(true);
                toast.success(`Sent today's briefing to ${res.to}`);
              } catch (err) {
                toast.error(errMsg(err));
              } finally {
                setEmailSending(false);
              }
            }}
            className="btn-primary text-xs"
          >
            <Send className="h-3.5 w-3.5" /> {emailSending ? 'Sending…' : 'Send now'}
          </button>
        </div>

        {emailPreview && (
          <div className="space-y-2 rounded-xl border border-line bg-sidebar/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-fg">Subject: {emailPreview.subject}</span>
              <span className="font-mono text-[10px] text-muted">
                {emailPreview.summary.dueCount} due · {emailPreview.summary.plannedTaskCount} blocks ·{' '}
                {emailPreview.summary.plannedMinutes}m
              </span>
            </div>
            <iframe
              title="Daily briefing email preview"
              sandbox=""
              srcDoc={emailPreview.html}
              className="h-[460px] w-full rounded-lg border border-line bg-white"
            />
          </div>
        )}
      </div>

      <div className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-medium flex items-center gap-2">
              <Lock className="h-4 w-4 text-muted" /> Account &amp; Security
            </h2>
            {user && (
              <p className="text-xs text-muted">
                Signed in as <strong className="text-fg">{user.name}</strong> ({user.email})
              </p>
            )}
          </div>
          <button type="button" onClick={() => logout()} className="btn-outline text-xs">
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPwBusy(true);
            try {
              await api.changePassword({ currentPassword: curPw, newPassword: newPw });
              setCurPw('');
              setNewPw('');
              toast.success('Password updated');
            } catch (err) {
              toast.error(errMsg(err));
            } finally {
              setPwBusy(false);
            }
          }}
          className="grid gap-3 sm:grid-cols-3 items-end"
        >
          <div>
            <label className="label" htmlFor="set-cur-pw">
              Current password
            </label>
            <input
              id="set-cur-pw"
              type="password"
              required
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              className="input text-xs"
            />
          </div>
          <div>
            <label className="label" htmlFor="set-new-pw">
              New password
            </label>
            <input
              id="set-new-pw"
              type="password"
              required
              minLength={6}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="Min 6 chars"
              className="input text-xs"
            />
          </div>
          <button type="submit" disabled={pwBusy} className="btn-outline justify-center text-xs">
            {pwBusy ? 'Updating…' : 'Change password'}
          </button>
        </form>
      </div>

      <div className="card space-y-3 p-6">
        <h2 className="font-display text-lg font-medium">Backup & restore</h2>
        <p className="text-xs text-muted">
          Download a complete JSON snapshot of your progress, schedules, notes, plans, and chats.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href={api.backupUrl} download="prepdeck-backup.json" className="btn-outline text-xs">
            <Download className="h-4 w-4" /> Download backup
          </a>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFilePick}
            className="hidden"
          />
          <button type="button" onClick={() => fileRef.current?.click()} className="btn-outline text-xs">
            <Upload className="h-4 w-4" /> Restore JSON
          </button>
        </div>
      </div>

      <div className="card space-y-3 border-red-200 p-6 dark:border-red-500/30">
        <h2 className="font-display text-lg font-medium text-red-700 dark:text-red-400">Danger zone</h2>
        <p className="text-xs text-muted">
          Reset all progress, streaks, revision logs, and study plans back to zero.
        </p>
        <label className="flex cursor-pointer items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={keepCustom}
            onChange={(e) => setKeepCustom(e.target.checked)}
            className="accent-[#C96442]"
          />
          <span>Keep custom items I added (only reset their progress)</span>
        </label>
        <div>
          <button type="button" onClick={() => setResetStep(1)} className="btn-danger text-xs">
            <Trash2 className="h-4 w-4" /> Reset all progress
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={restoreConfirm}
        title="Restore backup?"
        message="This will replace all current PrepDeck data with the uploaded backup file."
        confirmLabel="Replace & Restore"
        danger
        onConfirm={handleRestoreConfirm}
        onClose={() => {
          setRestoreConfirm(false);
          setRestoreJson(null);
        }}
      />

      <ConfirmDialog
        open={resetStep === 1}
        title="Reset all progress? (Step 1 of 2)"
        message="All solve statuses, 3/7/30 schedules, review logs, day logs, and plans will be wiped."
        confirmLabel="Continue"
        danger
        onConfirm={() => setResetStep(2)}
        onClose={() => setResetStep(0)}
      />

      <ConfirmDialog
        open={resetStep === 2}
        title="Are you absolutely sure? (Step 2 of 2)"
        message={
          keepCustom
            ? 'Your custom items will be kept (reset to unsolved). Everything else resets to zero.'
            : 'All custom items AND all progress will be permanently deleted.'
        }
        confirmLabel="Yes, wipe progress"
        danger
        onConfirm={handleResetProgress}
        onClose={() => setResetStep(0)}
      />
    </div>
  );
}
