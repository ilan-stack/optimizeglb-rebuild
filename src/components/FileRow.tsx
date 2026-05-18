import { useState } from 'react';
import { EditorPanel } from './EditorPanel';

export interface FileJob {
  id: string;
  name: string;
  originalUrl: string;
  originalSize: number;
  compressedUrl?: string;
  compressedSize?: number;
  status: 'ready' | 'processing' | 'done' | 'error';
  progress?: string;
  error?: string;
  stats?: Record<string, number>;
  presetName?: string;
}

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function FileRow({
  job,
  presetLabel,
  onDownload,
  onDownloadOriginal,
  onRemove,
  onCompress,
}: {
  job: FileJob;
  presetLabel: string;
  onDownload: (job: FileJob) => void;
  onDownloadOriginal: (job: FileJob) => void;
  onRemove: (id: string) => void;
  onCompress: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const savings =
    job.compressedSize != null
      ? 1 - job.compressedSize / job.originalSize
      : 0;

  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex flex-wrap items-center gap-4 p-4">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-[var(--color-fg)]">
            {job.name}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--color-muted)]">
            <span>{fmtBytes(job.originalSize)}</span>
            {job.compressedSize != null && (
              <>
                <span>→</span>
                <span className="font-medium text-[var(--color-fg)]">
                  {fmtBytes(job.compressedSize)}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 ${
                    savings > 0
                      ? 'bg-[var(--color-success)]/15 text-[var(--color-success)]'
                      : 'bg-[var(--color-warning)]/15 text-[var(--color-warning)]'
                  }`}
                >
                  {savings > 0 ? '−' : '+'}
                  {Math.abs(savings * 100).toFixed(1)}%
                </span>
                {job.presetName && (
                  <span className="text-[var(--color-muted)]">
                    · {job.presetName}
                  </span>
                )}
              </>
            )}
            {job.status === 'processing' && (
              <span className="text-[var(--color-accent-strong)]">
                {job.progress ?? 'Processing...'}
              </span>
            )}
            {job.status === 'error' && (
              <span className="text-red-400">{job.error}</span>
            )}
          </div>

          {job.compressedSize != null && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-[var(--color-surface-2)]">
              <div
                className="h-full rounded bg-gradient-to-r from-[var(--color-accent)] to-[var(--color-accent-strong)] transition-all"
                style={{
                  width: `${Math.max(2, (job.compressedSize / job.originalSize) * 100)}%`,
                }}
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {job.status !== 'processing' && (
            <button
              onClick={() => onDownloadOriginal(job)}
              title="Download the source GLB (uncompressed)"
              className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
            >
              Original
            </button>
          )}
          {job.status === 'ready' && (
            <button
              onClick={() => onCompress(job.id)}
              className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--color-accent-strong)]"
            >
              Compress · {presetLabel}
            </button>
          )}
          {job.status === 'done' && (
            <>
              <button
                onClick={() => onCompress(job.id)}
                title={`Re-run with ${presetLabel}`}
                className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
              >
                Re-run
              </button>
              <button
                onClick={() => setExpanded((v) => !v)}
                className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
              >
                {expanded ? 'Hide preview' : 'Preview'}
              </button>
              <button
                onClick={() => setEditing((v) => !v)}
                className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
              >
                {editing ? 'Close editor' : 'Edit'}
              </button>
              <button
                onClick={() => onDownload(job)}
                className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--color-accent-strong)]"
              >
                Download
              </button>
            </>
          )}
          {job.status === 'error' && (
            <button
              onClick={() => onCompress(job.id)}
              className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
            >
              Retry
            </button>
          )}
          {job.status === 'processing' && (
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--color-accent)] border-t-transparent" />
          )}
          <button
            onClick={() => onRemove(job.id)}
            className="rounded-md px-2 py-1.5 text-xs text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]"
          >
            ✕
          </button>
        </div>
      </div>

      {expanded && job.compressedUrl && (
        <div className="border-t border-[var(--color-border)] p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <ViewerCard label="Before" size={job.originalSize} src={job.originalUrl} />
            <ViewerCard
              label="After"
              size={job.compressedSize!}
              src={job.compressedUrl}
            />
          </div>
          {job.stats && (
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-[var(--color-muted)]">
              {Object.entries(job.stats).map(([k, v]) => (
                <span key={k}>
                  {k}: <span className="text-[var(--color-fg)]">{v}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {editing && job.compressedUrl && (
        <div className="border-t border-[var(--color-border)] p-4">
          <EditorPanel src={job.compressedUrl} fileName={job.name} />
        </div>
      )}
    </div>
  );
}

function ViewerCard({
  label,
  size,
  src,
}: {
  label: string;
  size: number;
  src: string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)]">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-3 py-2 text-xs">
        <span className="font-medium text-[var(--color-fg)]">{label}</span>
        <span className="text-[var(--color-muted)]">{fmtBytes(size)}</span>
      </div>
      <div className="h-64 bg-[#0f1117]">
        <model-viewer
          src={src}
          camera-controls
          camera-orbit="45deg 70deg auto"
          shadow-intensity="1"
          exposure="1"
          interaction-prompt="none"
          style={{ width: '100%', height: '100%', background: '#0f1117' }}
        />
      </div>
    </div>
  );
}
