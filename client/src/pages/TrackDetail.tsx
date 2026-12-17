import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Plus,
  Upload,
} from 'lucide-react';
import { api } from '../api';
import type { Item, ItemsQuery } from '../api/types';
import { errMsg, useAsync, useDebounced } from '../hooks/useAsync';
import { AddItemModal } from '../components/AddItemModal';
import { FilterBar } from '../components/FilterBar';
import { ImportModal } from '../components/ImportModal';
import { ItemDrawer } from '../components/ItemDrawer';
import { ItemRow } from '../components/ItemRow';
import { useAppChrome } from '../components/Layout';
import { PracticeModal } from '../components/PracticeModal';
import { useToast } from '../components/Toast';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  ProgressBar,
  Skeleton,
  TrackIcon,
  trackTone,
} from '../components/ui';

function readQuery(sp: URLSearchParams): ItemsQuery {
  const topicIdsRaw = sp.get('topicIds') ?? '';
  return {
    q: sp.get('q') ?? '',
    status: (sp.get('status') as ItemsQuery['status']) || 'all',
    difficulty: (sp.get('difficulty') as ItemsQuery['difficulty']) || 'all',
    topicIds: topicIdsRaw ? topicIdsRaw.split(',').filter(Boolean) : [],
    sort: (sp.get('sort') as ItemsQuery['sort']) || 'default',
    hideSolved: sp.get('hideSolved') === 'true',
    page: Number(sp.get('page') ?? 1) || 1,
  };
}

export function TrackDetail() {
  const { key = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { refreshDue } = useAppChrome();

  const query = useMemo(() => readQuery(searchParams), [searchParams]);
  const debouncedQ = useDebounced(query.q ?? '', 250);
  const drawerItemId = searchParams.get('item');

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsedSubs, setCollapsedSubs] = useState<Set<string>>(new Set());
  const [didInitExpand, setDidInitExpand] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editItem, setEditItem] = useState<Item | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [practiceTarget, setPracticeTarget] = useState<Item | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);

  const meta = useAsync((sig) => api.track(key, sig), [key]);
  const itemsRes = useAsync(
    (sig) => api.trackItems(key, { ...query, q: debouncedQ }, sig),
    [
      key,
      debouncedQ,
      query.status,
      query.difficulty,
      (query.topicIds ?? []).join(','),
      query.sort,
      query.hideSolved,
      query.page,
    ],
  );

  useEffect(() => {
    setDidInitExpand(false);
    setExpanded(new Set());
    setCollapsedSubs(new Set());
  }, [key]);

  useEffect(() => {
    if (!didInitExpand && meta.data?.topics.length) {
      setExpanded(new Set([meta.data.topics[0]._id]));
      setDidInitExpand(true);
    }
  }, [didInitExpand, meta.data]);

  const updateQuery = useCallback(
    (patch: Partial<ItemsQuery>) => {
      const merged: ItemsQuery = { ...query, ...patch };
      const next = new URLSearchParams();
      if (merged.q) next.set('q', merged.q);
      if (merged.status && merged.status !== 'all') next.set('status', merged.status);
      if (merged.difficulty && merged.difficulty !== 'all') next.set('difficulty', merged.difficulty);
      if (merged.topicIds?.length) next.set('topicIds', merged.topicIds.join(','));
      if (merged.sort && merged.sort !== 'default') next.set('sort', merged.sort);
      if (merged.hideSolved) next.set('hideSolved', 'true');
      if (merged.page && merged.page > 1) next.set('page', String(merged.page));
      if (drawerItemId) next.set('item', drawerItemId);
      setSearchParams(next, { replace: true });
    },
    [query, drawerItemId, setSearchParams],
  );

  const setDrawerItem = (id: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set('item', id);
    else next.delete('item');
    setSearchParams(next, { replace: true });
  };

  const refreshAll = useCallback(async () => {
    await Promise.all([meta.reload(true), itemsRes.reload(true), refreshDue()]);
  }, [meta, itemsRes, refreshDue]);

  const handleToggleSolve = async (item: Item) => {
    try {
      if (item.revisionStage === 0) {
        await api.solve(item._id);
        toast.success(`Solved "${item.title}" — R1 scheduled in 3 days`);
      } else {
        await api.unsolve(item._id);
        toast.info(`Marked "${item.title}" unsolved`);
      }
      await refreshAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleNeedRevision = async (item: Item) => {
    try {
      await api.needRevision(item._id);
      toast.success(`Scheduled "${item.title}" for revision (+3d)`);
      await refreshAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleUnsolve = async (item: Item) => {
    try {
      await api.unsolve(item._id);
      toast.info(`Reset "${item.title}" to unsolved`);
      await refreshAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteItem(deleteTarget._id);
      toast.success(`Deleted "${deleteTarget.title}"`);
      setDeleteTarget(null);
      await refreshAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleLogPractice = async (count: number) => {
    if (!practiceTarget) return;
    try {
      const updated = await api.practice(practiceTarget._id, count);
      const target = updated.targetCount ?? 20;
      if (updated.practicedCount >= target && updated.revisionStage === 0) {
        toast.success(`Target reached (${updated.practicedCount}/${target})! Check it off to enter 3/7/30 revision.`);
      } else {
        toast.success(`Logged +${count} on ${updated.title}`);
      }
      await refreshAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const hasActiveFilter = Boolean(
    debouncedQ ||
      (query.status && query.status !== 'all') ||
      (query.difficulty && query.difficulty !== 'all') ||
      (query.topicIds && query.topicIds.length > 0) ||
      query.hideSolved,
  );

  const itemsByTopic = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const it of itemsRes.data?.items ?? []) {
      const tid = it.topicId ?? 'uncategorized';
      const arr = map.get(tid) ?? [];
      arr.push(it);
      map.set(tid, arr);
    }
    return map;
  }, [itemsRes.data]);

  const allTopics = meta.data?.topics ?? [];

  const visibleTopics = useMemo(
    () =>
      allTopics.filter((t) => {
        if (query.topicIds?.length && !query.topicIds.includes(t._id)) return false;
        if (hasActiveFilter) return (itemsByTopic.get(t._id)?.length ?? 0) > 0;
        return true;
      }),
    [allTopics, query.topicIds, hasActiveFilter, itemsByTopic],
  );

  // Flat list of currently expanded visible items for J/K/S/Enter keyboard triage (#8)
  const flatVisibleItems = useMemo(() => {
    const out: Item[] = [];
    for (const topic of visibleTopics) {
      const isOpen = hasActiveFilter || allTopics.length === 1 || expanded.has(topic._id);
      if (!isOpen) continue;
      for (const it of itemsByTopic.get(topic._id) ?? []) out.push(it);
    }
    return out;
  }, [visibleTopics, hasActiveFilter, allTopics.length, expanded, itemsByTopic]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (drawerItemId || addOpen || importOpen || practiceTarget || deleteTarget) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!flatVisibleItems.length) return;

      const k = e.key.toLowerCase();
      const curIdx = focusedItemId ? flatVisibleItems.findIndex((i) => i._id === focusedItemId) : -1;

      if (k === 'j' || k === 'n') {
        e.preventDefault();
        const nextIdx = curIdx < flatVisibleItems.length - 1 ? curIdx + 1 : 0;
        setFocusedItemId(flatVisibleItems[nextIdx]._id);
      } else if (k === 'k') {
        e.preventDefault();
        const prevIdx = curIdx > 0 ? curIdx - 1 : flatVisibleItems.length - 1;
        setFocusedItemId(flatVisibleItems[prevIdx]._id);
      } else if (k === 's' && curIdx >= 0) {
        e.preventDefault();
        handleToggleSolve(flatVisibleItems[curIdx]);
      } else if (e.key === 'Enter' && curIdx >= 0) {
        e.preventDefault();
        setDrawerItem(flatVisibleItems[curIdx]._id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flatVisibleItems, focusedItemId, drawerItemId, addOpen, importOpen, practiceTarget, deleteTarget]);

  if (meta.loading && !meta.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28" />
        <Skeleton className="h-14" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (meta.error || !meta.data) {
    return <ErrorBanner message={meta.error ?? 'Track not found'} onRetry={() => meta.reload(false)} />;
  }

  const { track, topics, today } = meta.data;
  const done = track.counts.solved + track.counts.mastered;

  const expandAll = () => setExpanded(new Set(topics.map((t) => t._id)));
  const collapseAll = () => setExpanded(new Set());
  const toggleTopic = (id: string) =>
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const toggleSubtopic = (subKey: string) =>
    setCollapsedSubs((prev) => {
      const n = new Set(prev);
      if (n.has(subKey)) n.delete(subKey);
      else n.add(subKey);
      return n;
    });

  const groupByApproach = (items: Item[]): Array<{ name: string; items: Item[] }> | null => {
    if (!items.some((i) => Boolean(i.subtopic))) return null;
    const groups: Array<{ name: string; items: Item[] }> = [];
    const byName = new Map<string, { name: string; items: Item[] }>();
    for (const it of items) {
      const name = it.subtopic?.trim() || 'Other';
      let g = byName.get(name);
      if (!g) {
        g = { name, items: [] };
        byName.set(name, g);
        groups.push(g);
      }
      g.items.push(it);
    }
    return groups;
  };

  return (
    <div className="space-y-5">
      {/* Breadcrumb + header */}
      <div className="space-y-4">
        <nav className="flex items-center gap-1.5 text-xs text-muted">
          <Link to="/tracks" className="hover:text-fg">
            Tracks
          </Link>
          <span>/</span>
          <span className="text-fg">{track.name}</span>
        </nav>

        <div className="card p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${trackTone(track.kind)}`}>
                <TrackIcon name={track.icon} className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-2xl font-medium tracking-tight">{track.name}</h1>
                  {track.sourceUrl && (
                    <a
                      href={track.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2 py-0.5 text-xs text-muted hover:text-primary"
                    >
                      Official sheet <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted">{track.description || track.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button onClick={() => setImportOpen(true)} className="btn-outline text-xs">
                <Upload className="h-3.5 w-3.5" /> Import
              </button>
              <button
                onClick={() => {
                  setEditItem(null);
                  setAddOpen(true);
                }}
                className="btn-primary text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Add item
              </button>
            </div>
          </div>

          <div className="mt-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  <strong className="font-medium text-fg">{done}</strong> of {track.counts.total} done ({track.progress}%)
                </span>
                <span>·</span>
                <span>{track.counts.mastered} mastered</span>
                {track.counts.due > 0 && (
                  <>
                    <span>·</span>
                    <Link to="/revision" className="font-medium text-primary hover:underline">
                      {track.counts.due} due for revision →
                    </Link>
                  </>
                )}
              </div>
              {topics.length > 1 && (
                <div className="flex items-center gap-2">
                  <button type="button" onClick={expandAll} className="hover:text-fg">
                    Expand all
                  </button>
                  <span>·</span>
                  <button type="button" onClick={collapseAll} className="hover:text-fg">
                    Collapse all
                  </button>
                </div>
              )}
            </div>
            <ProgressBar value={track.progress} masteredPct={track.masteredPct} height="h-2" />
          </div>
        </div>
      </div>

      {/* FilterBar */}
      <FilterBar query={query} onChange={updateQuery} topics={topics} trackKind={track.kind} />

      {/* Topics accordion */}
      {itemsRes.loading && !itemsRes.data ? (
        <div className="space-y-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : visibleTopics.length === 0 ? (
        <EmptyState
          title="No matching items"
          description="Try clearing your search or status filter."
          action={
            <button
              onClick={() =>
                updateQuery({
                  q: '',
                  status: 'all',
                  difficulty: 'all',
                  topicIds: [],
                  hideSolved: false,
                })
              }
              className="btn-outline text-xs"
            >
              Reset filters
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {visibleTopics.map((topic) => {
            const topicItems = itemsByTopic.get(topic._id) ?? [];
            const isOpen = hasActiveFilter || topics.length === 1 || expanded.has(topic._id);
            return (
              <section key={topic._id} className="card overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleTopic(topic._id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-card2/50"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-muted" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
                    )}
                    <h2 className="truncate text-sm font-medium">{topic.name}</h2>
                    {topic.counts.due > 0 && (
                      <span className="chip border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                        {topic.counts.due} due
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-xs text-muted">
                      {topic.done} / {topic.counts.total}
                    </span>
                    <div className="hidden w-24 sm:block">
                      <ProgressBar value={topic.progress} height="h-1.5" />
                    </div>
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-line/70">
                    {topicItems.length === 0 ? (
                      <div className="px-4 py-4 text-xs text-muted">No items in this topic.</div>
                    ) : (() => {
                      const subGroups = groupByApproach(topicItems);
                      if (!subGroups) {
                        return topicItems.map((item) => (
                          <ItemRow
                            key={item._id}
                            item={item}
                            today={today}
                            focused={focusedItemId === item._id}
                            onSelect={(it) => {
                              setFocusedItemId(it._id);
                              setDrawerItem(it._id);
                            }}
                            onToggleSolve={handleToggleSolve}
                            onNeedRevision={handleNeedRevision}
                            onUnsolve={handleUnsolve}
                            onEdit={(it) => {
                              setEditItem(it);
                              setAddOpen(true);
                            }}
                            onDelete={(it) => setDeleteTarget(it)}
                            onLogPractice={(it) => setPracticeTarget(it)}
                          />
                        ));
                      }

                      return (
                        <div className="space-y-2.5 bg-sidebar/80 p-3">
                          {subGroups.map((sg, sgIdx) => {
                            const subKey = `${topic._id}::${sg.name}`;
                            const subOpen = hasActiveFilter || !collapsedSubs.has(subKey);
                            const subDone = sg.items.filter((i) => i.revisionStage >= 1).length;
                            const subPct = sg.items.length ? Math.round((subDone / sg.items.length) * 100) : 0;
                            return (
                              <div
                                key={subKey}
                                className="overflow-hidden rounded-md border border-line bg-card shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleSubtopic(subKey)}
                                  className="flex w-full items-center justify-between gap-3 bg-sidebar px-3.5 py-2.5 text-left transition hover:bg-card2"
                                >
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    {subOpen ? (
                                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg" />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted" />
                                    )}
                                    <span className="rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                                      {String(sgIdx + 1).padStart(2, '0')}
                                    </span>
                                    <span className="truncate text-[13px] font-semibold text-fg">
                                      {sg.name}
                                    </span>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-2.5">
                                    <span className="font-mono text-[11px] font-medium text-muted tabular">
                                      {subDone}/{sg.items.length}
                                    </span>
                                    <div className="hidden w-20 sm:block">
                                      <ProgressBar value={subPct} height="h-1.5" />
                                    </div>
                                  </div>
                                </button>
                                {subOpen && (
                                  <div className="border-t border-line">
                                    {sg.items.map((item) => (
                                      <ItemRow
                                        key={item._id}
                                        item={item}
                                        today={today}
                                        focused={focusedItemId === item._id}
                                        onSelect={(it) => {
                                          setFocusedItemId(it._id);
                                          setDrawerItem(it._id);
                                        }}
                                        onToggleSolve={handleToggleSolve}
                                        onNeedRevision={handleNeedRevision}
                                        onUnsolve={handleUnsolve}
                                        onEdit={(it) => {
                                          setEditItem(it);
                                          setAddOpen(true);
                                        }}
                                        onDelete={(it) => setDeleteTarget(it)}
                                        onLogPractice={(it) => setPracticeTarget(it)}
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <ItemDrawer
        itemId={drawerItemId}
        onClose={() => setDrawerItem(null)}
        onMutated={refreshAll}
      />

      <AddItemModal
        open={addOpen}
        trackKey={track.key}
        trackKind={track.kind}
        topics={topics}
        editItem={editItem}
        onClose={() => {
          setAddOpen(false);
          setEditItem(null);
        }}
        onSaved={refreshAll}
      />

      <ImportModal
        open={importOpen}
        trackKey={track.key}
        trackName={track.name}
        onClose={() => setImportOpen(false)}
        onImported={refreshAll}
      />

      <PracticeModal
        item={practiceTarget}
        onLog={handleLogPractice}
        onClose={() => setPracticeTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete custom item?"
        message={`Delete "${deleteTarget?.title}" and its revision history permanently?`}
        confirmLabel="Delete"
        danger
        onConfirm={handleDeleteConfirm}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
