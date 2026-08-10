import { useCallback, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { DropZone, type DroppedFile } from './components/DropZone';
import { PresetPicker } from './components/PresetPicker';
import { AdvancedOptions } from './components/AdvancedOptions';
import { FileRow, type FileJob } from './components/FileRow';
import { SettingsModal } from './components/SettingsModal';
import { HistoryModal } from './components/HistoryModal';
import { GeneratePanel } from './components/GeneratePanel';
import { PRESETS, type PresetConfig } from './lib/presets';
import { compressGlb } from './lib/compressorClient';
import { retopoGlb, wireframeForGlb } from './lib/retopoClient';
import { getToken } from './lib/tokenStore';
import { addHistoryEntry } from './lib/history';

const SAMPLE_URL =
  'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/DamagedHelmet/glTF-Binary/DamagedHelmet.glb';

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

type Tab = 'compress' | 'generate';

export default function App() {
  const [tab, setTab] = useState<Tab>('compress');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [presetId, setPresetId] = useState<string>('web');
  const [customConfig, setCustomConfig] = useState<PresetConfig>(PRESETS.web);
  const [customActive, setCustomActive] = useState(false);
  const [jobs, setJobs] = useState<FileJob[]>([]);

  // Keep original buffers in a ref so Re-run can avoid re-uploading the file.
  const buffersRef = useRef<Record<string, ArrayBuffer>>({});
  const namesRef = useRef<Record<string, string>>({});

  const activeConfig = useMemo(
    () => (customActive ? customConfig : PRESETS[presetId]),
    [customActive, customConfig, presetId],
  );

  const runJob = useCallback(
    async (jobId: string, config: PresetConfig) => {
      const buffer = buffersRef.current[jobId];
      if (!buffer) return;
      const configWithKey: PresetConfig = config.tinypng
        ? { ...config, tinypngKey: getToken('tinypng') }
        : config;

      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? { ...j, status: 'processing', progress: 'Starting...', error: undefined }
            : j,
        ),
      );
      try {
        const result = await compressGlb(jobId, buffer, configWithKey, (step) => {
          setJobs((prev) =>
            prev.map((j) => (j.id === jobId ? { ...j, progress: step } : j)),
          );
        });
        const blob = new Blob([result.buffer], { type: 'model/gltf-binary' });
        const url = URL.createObjectURL(blob);
        setJobs((prev) =>
          prev.map((j) => {
            if (j.id !== jobId) return j;
            if (j.compressedUrl) URL.revokeObjectURL(j.compressedUrl);
            return {
              ...j,
              status: 'done',
              compressedUrl: url,
              compressedSize: result.compressedSize,
              report: result.report,
              presetName: config.name,
            };
          }),
        );
        // Best-effort local history; failures are logged, never surfaced.
        void addHistoryEntry({
          id: `${jobId}-${Date.now()}`,
          name: namesRef.current[jobId] ?? 'model.glb',
          date: Date.now(),
          presetName: config.name,
          originalSize: result.originalSize,
          compressedSize: result.compressedSize,
          report: result.report,
          buffer: result.buffer,
        });
      } catch (err) {
        setJobs((prev) =>
          prev.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  status: 'error',
                  error: err instanceof Error ? err.message : String(err),
                }
              : j,
          ),
        );
      }
    },
    [],
  );

  const queueBuffer = useCallback((name: string, buffer: ArrayBuffer) => {
    const id = uid();
    buffersRef.current[id] = buffer;
    namesRef.current[id] = name;
    const originalUrl = URL.createObjectURL(
      new Blob([buffer], { type: 'model/gltf-binary' }),
    );
    const job: FileJob = {
      id,
      name,
      originalUrl,
      originalSize: buffer.byteLength,
      status: 'ready',
    };
    setJobs((prev) => [...prev, job]);
    return { id, originalUrl };
  }, []);

  // Structure-view (wireframe) GLBs, keyed by the viewer src they belong to.
  const [wires, setWires] = useState<Record<string, string>>({});
  const [wiresBusy, setWiresBusy] = useState<Record<string, boolean>>({});
  const wiresRef = useRef(wires);
  wiresRef.current = wires;

  const handleWireframe = useCallback(async (srcUrl: string) => {
    if (wiresRef.current[srcUrl]) return;
    setWiresBusy((prev) => ({ ...prev, [srcUrl]: true }));
    try {
      const buf = await (await fetch(srcUrl)).arrayBuffer();
      const wireBuf = await wireframeForGlb(buf);
      const wireUrl = URL.createObjectURL(
        new Blob([wireBuf], { type: 'model/gltf-binary' }),
      );
      setWires((prev) => ({ ...prev, [srcUrl]: wireUrl }));
    } catch (err) {
      console.warn('wireframe generation failed', err);
    } finally {
      setWiresBusy((prev) => ({ ...prev, [srcUrl]: false }));
    }
  }, []);

  const addFiles = useCallback(
    async (files: DroppedFile[]) => {
      for (const f of files) {
        const buffer = await f.file.arrayBuffer();
        queueBuffer(f.name, buffer);
      }
    },
    [queueBuffer],
  );

  const handleSample = useCallback(async () => {
    const res = await fetch(SAMPLE_URL);
    const buffer = await res.arrayBuffer();
    queueBuffer('DamagedHelmet-sample.glb', buffer);
  }, [queueBuffer]);

  const handleGenerated = useCallback(
    (name: string, buffer: ArrayBuffer) => {
      queueBuffer(name, buffer);
      setTab('compress');
    },
    [queueBuffer],
  );

  const handleCompress = useCallback(
    (id: string) => {
      runJob(id, activeConfig);
    },
    [runJob, activeConfig],
  );

  const setRetopoState = useCallback(
    (id: string, retopo: FileJob['retopo']) => {
      setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, retopo } : j)));
    },
    [],
  );

  const handleRetopo = useCallback(
    async (
      id: string,
      opts: { targetQuads: number; texture: boolean; textureSize: number; normalMap: boolean },
    ) => {
      const original = buffersRef.current[id];
      if (!original) return;
      setRetopoState(id, { status: 'running', note: 'Starting...' });
      try {
        // Baking needs the textures, so the whole file goes up. Prefer an
        // already-compressed result when there is one: same look, far less upload.
        let source = original;
        if (opts.texture) {
          const job = jobs.find((j) => j.id === id);
          if (job?.compressedUrl) {
            source = await (await fetch(job.compressedUrl)).arrayBuffer();
          }
        }
        const result = await retopoGlb(source, {
          ...opts,
          onStatus: (s) => setRetopoState(id, { status: 'running', note: s }),
        });
        const base = (namesRef.current[id] ?? 'model.glb').replace(/\.(glb|gltf)$/i, '');
        const queued = queueBuffer(`${base}.retopo.glb`, result.buffer);
        if (result.wireBuffer) {
          // Geometry-only path: the wire comes from the true quad rings, so the
          // eye toggle shows quads instead of triangulation diagonals.
          const wireUrl = URL.createObjectURL(
            new Blob([result.wireBuffer], { type: 'model/gltf-binary' }),
          );
          setWires((prev) => ({ ...prev, [queued.originalUrl]: wireUrl }));
        }
        const faces = result.quads + result.nonQuads;
        const size = `${(result.buffer.byteLength / 1024 / 1024).toFixed(2)} MB`;
        setRetopoState(id, {
          status: 'done',
          note: result.textured
            ? `Done: ${faces.toLocaleString()} faces (${result.quads.toLocaleString()} quads) with baked ${opts.normalMap ? 'color + normal map' : 'color'}, ${size} in ${result.serverSeconds.toFixed(1)}s — compressing it now`
            : `Done: ${result.inputTriangles.toLocaleString()} tris → ${faces.toLocaleString()} faces (${result.quads.toLocaleString()} quads) in ${result.serverSeconds.toFixed(1)}s — added to queue`,
        });
        // Baked textures come back as raw PNG, several MB of it. Nobody wants
        // that as the deliverable, so finish the job with the active preset.
        if (result.textured) runJob(queued.id, activeConfig);
      } catch (err) {
        setRetopoState(id, {
          status: 'error',
          note: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [jobs, queueBuffer, setRetopoState, runJob, activeConfig],
  );

  const handleCompressAll = useCallback(() => {
    const ready = jobs.filter((j) => j.status === 'ready' || j.status === 'error');
    for (const j of ready) runJob(j.id, activeConfig);
  }, [jobs, runJob, activeConfig]);

  const handleDownload = useCallback((job: FileJob) => {
    if (!job.compressedUrl) return;
    const a = document.createElement('a');
    a.href = job.compressedUrl;
    a.download = job.name.replace(/\.(glb|gltf)$/i, '.opt.glb');
    a.click();
  }, []);

  const handleDownloadOriginal = useCallback((job: FileJob) => {
    const a = document.createElement('a');
    a.href = job.originalUrl;
    // Normalize so the filename always ends with .glb exactly once.
    const base = job.name.replace(/\.(glb|gltf)\b.*$/i, '');
    a.download = `${base || 'model'}.glb`;
    a.click();
  }, []);

  const handleRemove = useCallback((id: string) => {
    setJobs((prev) => {
      const job = prev.find((j) => j.id === id);
      if (job) {
        URL.revokeObjectURL(job.originalUrl);
        if (job.compressedUrl) URL.revokeObjectURL(job.compressedUrl);
        setWires((w) => {
          const next = { ...w };
          for (const src of [job.originalUrl, job.compressedUrl]) {
            if (src && next[src]) {
              URL.revokeObjectURL(next[src]);
              delete next[src];
            }
          }
          return next;
        });
      }
      delete buffersRef.current[id];
      delete namesRef.current[id];
      return prev.filter((j) => j.id !== id);
    });
  }, []);

  // One ZIP instead of N downloads — browsers throttle/block rapid multi-download.
  const [zipBusy, setZipBusy] = useState(false);
  const handleDownloadAll = useCallback(async () => {
    const done = jobs.filter((j) => j.status === 'done' && j.compressedUrl);
    if (done.length === 0) return;
    if (done.length === 1) {
      handleDownload(done[0]);
      return;
    }
    setZipBusy(true);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const used = new Set<string>();
      for (const j of done) {
        const buf = await (await fetch(j.compressedUrl!)).arrayBuffer();
        let name = j.name.replace(/\.(glb|gltf)$/i, '.opt.glb');
        let i = 2;
        while (used.has(name)) name = name.replace(/\.opt\.glb$/, `-${i++}.opt.glb`);
        used.add(name);
        zip.file(name, buf);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'optimized-models.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } finally {
      setZipBusy(false);
    }
  }, [jobs, handleDownload]);

  const totalSaved = jobs.reduce(
    (acc, j) =>
      j.compressedSize != null
        ? acc + (j.originalSize - j.compressedSize)
        : acc,
    0,
  );

  const presetLabel = activeConfig.name;
  const readyCount = jobs.filter(
    (j) => j.status === 'ready' || j.status === 'error',
  ).length;

  return (
    <div className="min-h-screen bg-[var(--color-bg)] text-[var(--color-fg)]">
      <Header
        onShowHistory={() => setHistoryOpen(true)}
        onShowSettings={() => setSettingsOpen(true)}
      />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <HistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onLoadIntoQueue={(name, buffer) => {
          queueBuffer(name, buffer);
          setTab('compress');
        }}
      />

      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="mb-6">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Compress 3D models without leaving the browser
          </h1>
          <p className="mt-2 text-[var(--color-muted)]">
            Upload, pick a preset, hit Compress. Or generate models from a prompt and
            compress them in the same queue.
          </p>
        </div>

        <div className="mb-5 inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-1">
          <TabButton active={tab === 'compress'} onClick={() => setTab('compress')}>
            Compress
          </TabButton>
          <TabButton active={tab === 'generate'} onClick={() => setTab('generate')}>
            Generate
          </TabButton>
        </div>

        {tab === 'compress' ? (
          <DropZone
            onFiles={addFiles}
            onTrySample={handleSample}
            onOpenGenerate={() => setTab('generate')}
          />
        ) : (
          <GeneratePanel
            onGenerated={handleGenerated}
            onNeedSettings={() => setSettingsOpen(true)}
          />
        )}

        <section className="mt-8">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-muted)]">
              Preset
            </h2>
            <div className="text-xs text-[var(--color-muted)]">
              Applied when you press Compress. Change anytime.
            </div>
          </div>
          <PresetPicker
            value={presetId}
            onChange={(p) => {
              setPresetId(p.id);
              setCustomActive(false);
            }}
            customActive={customActive}
            onPickCustom={() => {
              setCustomActive(true);
              setCustomConfig({ ...PRESETS[presetId], id: 'custom', name: 'Custom' });
            }}
          />
          {customActive && (
            <div className="mt-3">
              <AdvancedOptions config={customConfig} onChange={setCustomConfig} />
            </div>
          )}
        </section>

        {jobs.length > 0 && (
          <section className="mt-10">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                Queue · {jobs.length}
                {totalSaved > 0 && (
                  <span className="ml-3 text-[var(--color-success)]">
                    {(totalSaved / 1024 / 1024).toFixed(2)} MB saved
                  </span>
                )}
              </h2>
              <div className="flex items-center gap-2">
                {readyCount > 0 && (
                  <button
                    onClick={handleCompressAll}
                    className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--color-accent-strong)]"
                  >
                    Compress {readyCount} · {presetLabel}
                  </button>
                )}
                {jobs.some((j) => j.status === 'done') && (
                  <button
                    onClick={handleDownloadAll}
                    disabled={zipBusy}
                    className="rounded-md border border-[var(--color-border-strong)] px-3 py-1.5 text-xs hover:bg-[var(--color-surface-2)] disabled:opacity-50"
                  >
                    {zipBusy ? 'Zipping...' : 'Download all (.zip)'}
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-3">
              {jobs.map((j) => (
                <FileRow
                  key={j.id}
                  job={j}
                  presetLabel={presetLabel}
                  wires={wires}
                  wiresBusy={wiresBusy}
                  onWireframe={handleWireframe}
                  onDownload={handleDownload}
                  onDownloadOriginal={handleDownloadOriginal}
                  onRemove={handleRemove}
                  onCompress={handleCompress}
                  onRetopo={handleRetopo}
                />
              ))}
            </div>
          </section>
        )}

        {jobs.length === 0 && tab === 'compress' && (
          <section className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FeatureCard
              title="Side-by-side preview"
              body="Every result includes a 3D viewer for the original and compressed model. Spot quality regressions before you ship."
            />
            <FeatureCard
              title="Real presets, not toggles"
              body="Web, Mobile AR, Aggressive, and Lossless cover 95% of cases. Drop into Custom if you need fine-grained control."
            />
            <FeatureCard
              title="Stays on your machine"
              body="glTF-Transform + Meshopt + Draco run in a Web Worker. Nothing is uploaded — unless you opt in to TinyPNG or Generate."
            />
          </section>
        )}
      </main>

      <footer className="border-t border-[var(--color-border)] py-6 text-center text-xs text-[var(--color-muted)]">
        Built on{' '}
        <a className="underline" href="https://gltf-transform.dev/" target="_blank" rel="noreferrer">
          glTF-Transform
        </a>{' '}
        · meshoptimizer · Draco · Hunyuan-3D · TinyPNG
      </footer>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
        active
          ? 'bg-[var(--color-accent)] text-white'
          : 'text-[var(--color-muted)] hover:text-[var(--color-fg)]'
      }`}
    >
      {children}
    </button>
  );
}

function FeatureCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
      <div className="text-sm font-semibold text-[var(--color-fg)]">{title}</div>
      <div className="mt-1.5 text-sm leading-relaxed text-[var(--color-muted)]">
        {body}
      </div>
    </div>
  );
}
