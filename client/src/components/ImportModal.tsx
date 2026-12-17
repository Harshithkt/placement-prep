import { useState } from 'react';
import { AlertCircle, CheckCircle2, Upload, X } from 'lucide-react';
import { api } from '../api';
import type { ImportPreviewResponse } from '../api/types';
import { errMsg } from '../hooks/useAsync';
import { DIFFICULTY_LABEL } from '../lib/format';
import { useToast } from './Toast';

const SAMPLE = `Title | URL | Difficulty | Topic
Two Sum (Custom) | https://leetcode.com/problems/two-sum | Easy | Arrays
Subarray Sum Equals K (Custom) | | Medium | Arrays`;

export function ImportModal({
  open,
  trackKey,
  trackName,
  onClose,
  onImported,
}: {
  open: boolean;
  trackKey: string;
  trackName: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const runPreview = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      setPreview(await api.importPreview(trackKey, text));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const res = await api.import(trackKey, text);
      toast.success(`${res.imported} imported, ${res.skipped} skipped`);
      setText('');
      setPreview(null);
      onImported();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const readyCount = preview ? preview.rows.filter((r) => !r.duplicate).length : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-line bg-card/90 p-5 shadow-xl backdrop-blur-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Bulk import into {trackName}</h3>
            <p className="mt-0.5 text-xs text-muted">
              Paste one item per line: <code className="text-fg">Title | URL | Easy|Medium|Hard | Topic name</code>
            </p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-fg" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
          <textarea
            rows={7}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPreview(null);
            }}
            placeholder={SAMPLE}
            className="input font-mono text-xs"
          />

          {preview && (
            <div className="space-y-2 rounded-lg border border-line bg-card2/50 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-medium">
                <span className="text-emerald-400">{readyCount} ready to import</span>
                <span className="text-muted">{preview.skipped} skipped (duplicates/errors)</span>
              </div>

              {preview.errors.length > 0 && (
                <div className="space-y-1 rounded-md border border-red-500/30 bg-red-500/10 p-2 text-red-300">
                  {preview.errors.map((err, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Line {err.line}: {err.message}
                    </div>
                  ))}
                </div>
              )}

              {preview.rows.length > 0 && (
                <div className="max-h-48 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-muted">
                      <tr className="border-b border-line">
                        <th className="py-1 pr-2">Title</th>
                        <th className="py-1 pr-2">Difficulty</th>
                        <th className="py-1 pr-2">Topic</th>
                        <th className="py-1">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((r) => (
                        <tr key={r.line} className="border-b border-line/40">
                          <td className="py-1 pr-2 font-medium">{r.title}</td>
                          <td className="py-1 pr-2 text-muted">
                            {r.difficulty ? DIFFICULTY_LABEL[r.difficulty] : '—'}
                          </td>
                          <td className="py-1 pr-2 text-muted">
                            {r.topicName ?? 'Default'}
                            {r.newTopic && <span className="ml-1 text-indigo-400">(new)</span>}
                          </td>
                          <td className="py-1">
                            {r.duplicate ? (
                              <span className="text-amber-400">Duplicate (skip)</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" /> Add
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={onClose} className="btn-outline">
            Cancel
          </button>
          <button type="button" disabled={busy || !text.trim()} onClick={runPreview} className="btn-outline">
            Preview
          </button>
          <button
            type="button"
            disabled={busy || !text.trim() || (preview !== null && readyCount === 0)}
            onClick={runImport}
            className="btn-primary"
          >
            <Upload className="h-4 w-4" />
            {busy ? 'Importing…' : preview ? `Import ${readyCount}` : 'Import'}
          </button>
        </div>
      </div>
    </div>
  );
}
