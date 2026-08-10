import { useState } from 'react';
import { EditorPanel } from './EditorPanel';
import { fmtCount, type ModelReport } from '../lib/modelReport';
import { checkRetopoHealth } from '../lib/retopoClient';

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
  report?: { before: ModelReport; after: ModelReport };
  presetName?: string;
  retopo?: { status: 'running' | 'done' | 'error'; note: string };
}

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function FileRow({
  job,
  presetLabel,
  wires,
  wiresBusy,
  onWireframe,
  onDownload,
  onDownloadOriginal,
  onRemove,
  onCompress,
  onRetopo,
}: {
  job: FileJob;
  presetLabel: string;
  wires: Record<string, string>;
  wiresBusy: Record<string, boolean>;
  onWireframe: (srcUrl: string) => void;
  onDownload: (job: FileJob) => void;
  onDownloadOriginal: (job: FileJob) => void;
  onRemove: (id: string) => void;
  onCompress: (id: string) => void;
  onRetopo: (id: string, opts: { targetQuads: number; texture: boolean; textureSize: number; normalMap: boolean }) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [retopoOpen, setRetopoOpen] = useState(false);
  const [targetQuads, setTargetQuads] = useState(5000);
  const [texture, setTexture] = useState(true);
  const [textureSize, setTextureSize] = useState(2048);
  const [normalMap, setNormalMap] = useState(true);
  const [serverUp, setServerUp] = useState<boolean | null>(null);

  const toggleRetopo = () => {
    const next = !retopoOpen;
    setRetopoOpen(next);
    if (next && serverUp === null) {
      void checkRetopoHealth().then(setServerUp);
    }
  };
  const savings =
    job.compressedSize != null
      ? 1 - job.compressedSize / job.originalSize
      : 0;
  const previewSrc = job.compressedUrl ?? job.originalUrl;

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
                {job.report && (
                  <span>
                    {fmtCount(job.report.before.triangles)} →{' '}
                    <span className="text-[var(--color-fg)]">
                      {fmtCount(job.report.after.triangles)}
                    </span>{' '}
                    tris
                  </span>
                )}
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
            <>
              <button
                onClick={toggleRetopo}
                title="Quad retopology on the studio server (geometry only)"
                className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
              >
                Retopo
              </button>
              <button
                onClick={() => setExpanded((v) => !v)}
                className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
              >
                {expanded ? 'Hide preview' : 'Preview'}
              </button>
              <button
                onClick={() => onCompress(job.id)}
                className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--color-accent-strong)]"
              >
                Compress · {presetLabel}
              </button>
            </>
          )}
          {job.status === 'done' && (
            <>
              <button
                onClick={toggleRetopo}
                title="Quad retopology on the studio server (geometry only)"
                className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
              >
                Retopo
              </button>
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

      {retopoOpen && (
        <div className="border-t border-[var(--color-border)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold text-[var(--color-fg)]">Retopo (quads)</span>
            <label className="flex items-center gap-1.5 text-[var(--color-muted)]">
              Target quads
              <input
                type="number"
                min={200}
                max={60000}
                step={500}
                value={targetQuads}
                onChange={(e) => setTargetQuads(Number(e.target.value))}
                className="w-24 rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[var(--color-fg)]">
              <input
                type="checkbox"
                checked={texture}
                onChange={(e) => setTexture(e.target.checked)}
              />
              Bake texture
            </label>
            {texture && (
              <>
                <label className="flex items-center gap-1.5 text-[var(--color-muted)]">
                  Size
                  <select
                    value={textureSize}
                    onChange={(e) => setTextureSize(Number(e.target.value))}
                    className="rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 py-1"
                  >
                    <option value={1024}>1024</option>
                    <option value={2048}>2048</option>
                    <option value={4096}>4096</option>
                  </select>
                </label>
                <label className="flex items-center gap-1.5 text-[var(--color-fg)]">
                  <input
                    type="checkbox"
                    checked={normalMap}
                    onChange={(e) => setNormalMap(e.target.checked)}
                  />
                  Normal map
                </label>
              </>
            )}
            <button
              onClick={() => onRetopo(job.id, { targetQuads, texture, textureSize, normalMap })}
              disabled={job.retopo?.status === 'running' || serverUp === false}
              className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 font-medium text-white hover:bg-[var(--color-accent-strong)] disabled:opacity-50"
            >
              {job.retopo?.status === 'running' ? 'Working...' : 'Run retopo'}
            </button>
            {job.retopo && (
              <span
                className={
                  job.retopo.status === 'error'
                    ? 'text-red-400'
                    : job.retopo.status === 'done'
                      ? 'text-[var(--color-success)]'
                      : 'text-[var(--color-accent-strong)]'
                }
              >
                {job.retopo.note}
              </span>
            )}
            {serverUp === false && (
              <span className="text-[var(--color-warning)]">
                Studio remesh server is offline right now.
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--color-muted)]">
            {texture ? (
              <>
                Quad remesh on the studio server, then a fresh UV atlas with the
                original's appearance baked onto it
                {normalMap ? ' plus a normal map that carries the lost surface detail' : ''}.
                Uploads the whole model, so compress it first to keep the upload
                small. The baked result is compressed automatically with the active
                preset. Animations are not carried over.
              </>
            ) : (
              <>
                Instant Meshes (field-aligned quads) on the studio server. Geometry only —
                materials, UVs and animations are not carried over. The result lands in
                the queue as a new file.
              </>
            )}
          </div>
        </div>
      )}

      {expanded && (
        <div className="border-t border-[var(--color-border)] p-4">
          {job.compressedUrl ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <ViewerCard
                label="Before"
                size={job.originalSize}
                src={job.originalUrl}
                wireSrc={wires[job.originalUrl]}
                wireBusy={!!wiresBusy[job.originalUrl]}
                onRequestWire={() => onWireframe(job.originalUrl)}
              />
              <ViewerCard
                label="After"
                size={job.compressedSize!}
                src={job.compressedUrl}
                wireSrc={wires[job.compressedUrl]}
                wireBusy={!!wiresBusy[job.compressedUrl]}
                onRequestWire={() => onWireframe(job.compressedUrl!)}
              />
            </div>
          ) : (
            <ViewerCard
              label="Source"
              size={job.originalSize}
              src={job.originalUrl}
              wireSrc={wires[job.originalUrl]}
              wireBusy={!!wiresBusy[job.originalUrl]}
              onRequestWire={() => onWireframe(job.originalUrl)}
            />
          )}
          {job.report && <ReportTable report={job.report} />}
        </div>
      )}

      {editing && (
        <div className="border-t border-[var(--color-border)] p-4">
          <EditorPanel src={previewSrc} fileName={job.name} />
        </div>
      )}
    </div>
  );
}

function ReportTable({
  report,
}: {
  report: { before: ModelReport; after: ModelReport };
}) {
  const { before, after } = report;
  const rows: { label: string; b: string; a: string; better?: boolean }[] = [
    {
      label: 'Triangles',
      b: fmtCount(before.triangles),
      a: fmtCount(after.triangles),
      better: after.triangles < before.triangles,
    },
    {
      label: 'Vertices',
      b: fmtCount(before.vertices),
      a: fmtCount(after.vertices),
      better: after.vertices < before.vertices,
    },
    {
      label: 'Texture data',
      b: fmtBytes(before.textureBytes),
      a: fmtBytes(after.textureBytes),
      better: after.textureBytes < before.textureBytes,
    },
    {
      label: 'GPU memory (est.)',
      b: fmtBytes(before.textureGpuBytes),
      a: fmtBytes(after.textureGpuBytes),
      better: after.textureGpuBytes < before.textureGpuBytes,
    },
    {
      label: 'Max texture',
      b: before.maxTextureSize ? `${before.maxTextureSize}px` : '—',
      a: after.maxTextureSize ? `${after.maxTextureSize}px` : '—',
    },
    { label: 'Meshes', b: String(before.meshes), a: String(after.meshes) },
    { label: 'Materials', b: String(before.materials), a: String(after.materials) },
    { label: 'Textures', b: String(before.textures), a: String(after.textures) },
    { label: 'Nodes', b: String(before.nodes), a: String(after.nodes) },
    ...(before.animations || after.animations
      ? [
          {
            label: 'Animations',
            b: String(before.animations),
            a: String(after.animations),
          },
        ]
      : []),
  ];
  return (
    <div className="mt-3">
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-3 lg:grid-cols-5">
        {rows.map((r) => (
          <div
            key={r.label}
            className="flex items-baseline justify-between gap-2 border-b border-[var(--color-border)]/60 py-1"
          >
            <span className="text-[var(--color-muted)]">{r.label}</span>
            <span className="text-right">
              <span className="text-[var(--color-muted)]">{r.b}</span>
              {r.a !== r.b && (
                <>
                  {' → '}
                  <span
                    className={
                      r.better
                        ? 'font-medium text-[var(--color-success)]'
                        : 'font-medium text-[var(--color-fg)]'
                    }
                  >
                    {r.a}
                  </span>
                </>
              )}
            </span>
          </div>
        ))}
      </div>
      {after.extensions.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--color-muted)]">
          <span>Extensions:</span>
          {after.extensions.map((e) => (
            <span
              key={e}
              className="rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono"
            >
              {e}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function ViewerCard({
  label,
  size,
  src,
  wireSrc,
  wireBusy,
  onRequestWire,
}: {
  label: string;
  size: number;
  src: string;
  wireSrc?: string;
  wireBusy?: boolean;
  onRequestWire?: () => void;
}) {
  const [showWire, setShowWire] = useState(false);
  const active = showWire && !!wireSrc;

  const toggleWire = () => {
    const next = !showWire;
    setShowWire(next);
    if (next && !wireSrc) onRequestWire?.();
  };

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)]">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-3 py-2 text-xs">
        <span className="font-medium text-[var(--color-fg)]">
          {label}
          {active && <span className="ml-2 text-[var(--color-accent-strong)]">wireframe</span>}
        </span>
        <span className="flex items-center gap-2">
          <span className="text-[var(--color-muted)]">{fmtBytes(size)}</span>
          {onRequestWire && (
            <button
              onClick={toggleWire}
              title="Show mesh structure (wireframe)"
              className={`rounded p-1 transition ${
                active
                  ? 'bg-[var(--color-accent)]/20 text-[var(--color-accent-strong)]'
                  : 'text-[var(--color-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-fg)]'
              }`}
            >
              {showWire && !wireSrc && wireBusy ? (
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                  <circle cx="12" cy="12" r="3"></circle>
                </svg>
              )}
            </button>
          )}
        </span>
      </div>
      <div className="h-64 bg-[#0f1117]">
        <model-viewer
          key={active ? 'wire' : 'shaded'}
          src={active ? wireSrc : src}
          camera-controls
          camera-orbit="45deg 70deg auto"
          shadow-intensity={active ? '0' : '1'}
          exposure="1"
          interaction-prompt="none"
          style={{ width: '100%', height: '100%', background: '#0f1117' }}
        />
      </div>
    </div>
  );
}
