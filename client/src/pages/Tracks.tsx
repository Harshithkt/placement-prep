import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { api } from '../api';
import type { TrackGroup } from '../api/types';
import { useAsync } from '../hooks/useAsync';
import { ErrorBanner, ProgressBar, Skeleton, TrackIcon } from '../components/ui';

const GROUP_ORDER: TrackGroup[] = ['Core Sheets', 'CS Fundamentals', 'Aptitude'];

export function Tracks() {
  const [search, setSearch] = useState('');
  const { data: tracks, error, loading, reload } = useAsync((sig) => api.tracks(sig), []);

  if (loading && !tracks) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !tracks) {
    return <ErrorBanner message={error ?? 'Failed to load tracks'} onRetry={() => reload(false)} />;
  }

  const q = search.trim().toLowerCase();
  const filtered = q
    ? tracks.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.subtitle.toLowerCase().includes(q) ||
          t.group.toLowerCase().includes(q),
      )
    : tracks;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Tracks</h1>
          <p className="text-xs text-muted">9 placement tracks across DSA, SQL, CS fundamentals, and aptitude.</p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter tracks…"
            className="input pl-8"
          />
        </div>
      </div>

      {GROUP_ORDER.map((group) => {
        const list = filtered.filter((t) => t.group === group);
        if (!list.length) return null;
        return (
          <section key={group} className="space-y-2.5">
            <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted">{group}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((t) => {
                const done = t.counts.solved + t.counts.mastered;
                return (
                  <Link
                    key={t.key}
                    to={`/tracks/${t.key}`}
                    className="card group flex flex-col justify-between p-4 transition hover:border-fg/25"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-md border border-line bg-card2 text-muted">
                          <TrackIcon name={t.icon} className="h-4 w-4" />
                        </div>
                        {t.counts.due > 0 && (
                          <span className="rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                            {t.counts.due} due
                          </span>
                        )}
                      </div>
                      <h3 className="mt-3 text-[13.5px] font-semibold group-hover:text-primary">{t.name}</h3>
                      <p className="mt-0.5 text-xs text-muted">{t.subtitle}</p>
                    </div>

                    <div className="mt-4 space-y-2">
                      <div className="flex items-center justify-between font-mono text-[11px] text-muted tabular">
                        <span>
                          <strong className="font-semibold text-fg">{done}</strong> / {t.counts.total}
                        </span>
                        <span>{t.progress}%</span>
                      </div>
                      <ProgressBar value={t.progress} masteredPct={t.masteredPct} height="h-1" />
                      <div className="flex items-center justify-between pt-0.5 text-[11px] text-muted">
                        <span className="truncate">
                          {t.resume ? `Next: ${t.resume.topicName ?? t.resume.title}` : 'All started'}
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted group-hover:text-fg" />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
