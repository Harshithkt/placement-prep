import { useState } from 'react';
import { X } from 'lucide-react';
import type { Item } from '../api/types';

export function PracticeModal({
  item,
  onLog,
  onClose,
}: {
  item: Item | null;
  onLog: (count: number) => Promise<void>;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState('5');
  const [busy, setBusy] = useState(false);

  if (!item) return null;
  const target = item.targetCount ?? 20;

  const submit = async (n: number) => {
    if (n < 1) return;
    setBusy(true);
    try {
      await onLog(n);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm rounded-lg border border-line bg-card/90 p-5 shadow-xl backdrop-blur-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Log Practice</h3>
            <p className="mt-0.5 text-xs text-muted">{item.title}</p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-fg" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-lg bg-card2 p-3 text-center">
          <div className="text-2xl font-bold text-sky-400">
            {item.practicedCount} / {target}
          </div>
          <div className="text-xs text-muted">problems practiced so far</div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          {[1, 5, 10].map((n) => (
            <button
              key={n}
              disabled={busy}
              onClick={() => submit(n)}
              className="btn-primary py-2.5 text-base font-semibold"
            >
              +{n}
            </button>
          ))}
        </div>

        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = parseInt(custom, 10);
            if (!Number.isNaN(v) && v > 0) submit(v);
          }}
        >
          <input
            type="number"
            min={1}
            max={500}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            className="input"
            aria-label="Custom practice count"
          />
          <button type="submit" disabled={busy} className="btn-outline shrink-0">
            Add custom
          </button>
        </form>
      </div>
    </div>
  );
}
