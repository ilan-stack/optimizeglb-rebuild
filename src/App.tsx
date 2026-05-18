import { useCallback, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header';
import { DropZone, type DroppedFile } from './components/DropZone';
import { PresetPicker } from './components/PresetPicker';
import { AdvancedOptions } from './components/AdvancedOptions';
import { FileRow, type FileJob } from './components/FileRow';
import { SettingsModal } from './components/SettingsModal';
import { GeneratePanel } from './components/GeneratePanel';
import { PRESETS, type PresetConfig } from './lib/presets';
import { compressGlb } from './lib/compressorClient';
import { getToken } from './lib/tokenStore';

const SAMPLE_URL =
  'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/DamagedHelmet/glTF-Binary/DamagedHelmet.glb';

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

type Tab = 'compress' | 'generate';

export default function App() {
  const [tab, setTab] = useState<Tab>('compress');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presetId, setPresetId] = useState<string>('web');
  const [customConfig, setCustomConfig] = useState<PresetConfig>(PRESETS.web);
  const [customActive, setCustomActive] = useState(false);
  const [jobs, setJobs] = useState<FileJob[]>([]);

  // Keep original buffers in a ref so Re-run can avoid re-uploading the file.
  const buffersRef = useRef<Record<string, ArrayBuffer>>({});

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
              stats: result.stats,
              presetName: config.name,
            };
          }),
        );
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
      }
      delete buffersRef.current[id];
      return prev.filter((j) => j.id !== id);
    });
  }, []);

  const handleDownloadAll = useCallback(() => {
    jobs.filter((j) => j.status === 'done').forEach(handleDownload);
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
        onShowHistory={() => alert('History coming soon')}
        onShowSettings={() => setSettingsOpen(true)}
      />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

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
                    className="rounded-md border border-[var(--color-border-strong)] px-3 py-1.5 text-xs hover:bg-[var(--color-surface-2)]"
                  >
                    Download all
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
                  onDownload={handleDownload}
                  onDownloadOriginal={handleDownloadOriginal}
                  onRemove={handleRemove}
                  onCompress={handleCompress}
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
