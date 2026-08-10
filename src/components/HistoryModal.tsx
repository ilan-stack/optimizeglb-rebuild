import { useEffect, useState } from 'react';
import {
  clearHistory,
  deleteHistoryEntry,
  listHistory,
  type HistoryEntry,
} from '../lib/history';
import { fmtBytes, fmtCount } from '../lib/modelReport';

export function HistoryModal({
  open,
  onClose,
  onLoadIntoQueue,
}: {
  open: boolean;
  onClose: () => void;
  onLoadIntoQueue: (name: string, buffer: ArrayBuffer) => void;
}) {
  // null = not loaded yet; stale list is kept while a reopen refetches.
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    listHistory().then((list) => {
      if (live) setEntries(list);
    });
    return () => {
      live = false;
    };
  }, [open]);

  if (!open) return null;
  const loading = entries === null;

  const download = (e: HistoryEntry) => {
    if (!e.blob) return;
    const url = URL.createObjectURL(e.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = e.name.replace(/\.(glb|gltf)$/i, '.opt.glb');
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const loadIntoQueue = async (e: HistoryEntry) => {
    if (!e.blob) return;
    onLoadIntoQueue(e.name, await e.blob.arrayBuffer());
    onClose();
  };

  const remove = async (id: string) => {
    await deleteHistoryEntry(id);
    setEntries((prev) => (prev ? prev.filter((e) => e.id !== id) : prev));
  };

  const clearAll = async () => {
    await clearHistory();
    setEntries([]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-center justify-between">
          <div className="text-lg font-semibold">History</div>
          {(entries?.length ?? 0) > 0 && (
            <button
              onClick={clearAll}
              className="rounded-md px-2 py-1 text-xs text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]"
            >
              Clear all
            </button>
          )}
        </div>
        <p className="mb-4 text-xs text-[var(--color-muted)]">
          Recent compressions, stored only in this browser (IndexedDB). Results over 80
          MB keep their stats but not the file itself.
        </p>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {loading && (
            <div className="py-8 text-center text-sm text-[var(--color-muted)]">Loading...</div>
          )}
          {!loading && entries!.length === 0 && (
            <div className="py-8 text-center text-sm text-[var(--color-muted)]">
              Nothing here yet — compress a model and it will show up.
            </div>
          )}
          {(entries ?? []).map((e) => {
            const savings = 1 - e.compressedSize / e.originalSize;
            const after = e.report?.after;
            return (
              <div
                key={e.id}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[var(--color-fg)]">
                      {e.name}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--color-muted)]">
                      <span>{new Date(e.date).toLocaleString()}</span>
                      <span>· {e.presetName}</span>
                      <span>
                        · {fmtBytes(e.originalSize)} → {fmtBytes(e.compressedSize)}
                      </span>
                      <span
                        className={
                          savings > 0
                            ? 'text-[var(--color-success)]'
                            : 'text-[var(--color-warning)]'
                        }
                      >
                        {savings > 0 ? '−' : '+'}
                        {Math.abs(savings * 100).toFixed(1)}%
                      </span>
                      {after && <span>· {fmtCount(after.triangles)} tris</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {e.blob && (
                      <>
                        <button
                          onClick={() => loadIntoQueue(e)}
                          title="Add this result to the queue as a new source file"
                          className="rounded-md border border-[var(--color-border-strong)] px-2.5 py-1 text-xs hover:bg-[var(--color-surface)]"
                        >
                          To queue
                        </button>
                        <button
                          onClick={() => download(e)}
                          className="rounded-md bg-[var(--color-accent)] px-2.5 py-1 text-xs font-medium text-white hover:bg-[var(--color-accent-strong)]"
                        >
                          Download
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => remove(e.id)}
                      className="rounded-md px-1.5 py-1 text-xs text-[var(--color-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-fg)]"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            onClick={onClose}
            className="rounded-md px-3 py-2 text-sm text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
