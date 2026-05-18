import { useRef, useState } from 'react';
import { generateModel, fetchGlb } from '../lib/replicateClient';
import { getToken } from '../lib/tokenStore';

type PromptStatus =
  | { state: 'pending' }
  | { state: 'running'; step: string }
  | { state: 'done' }
  | { state: 'error'; message: string };

function slugify(s: string, fallback: string) {
  const base = (s || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return (base || fallback) + '.glb';
}

export function GeneratePanel({
  onGenerated,
  onNeedSettings,
}: {
  onGenerated: (name: string, buffer: ArrayBuffer) => void;
  onNeedSettings: () => void;
}) {
  const [promptsText, setPromptsText] = useState('');
  const [imageDataUri, setImageDataUri] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [statuses, setStatuses] = useState<Record<number, PromptStatus>>({});
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const onFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      setImageDataUri(reader.result as string);
      setImageName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const parsePrompts = () =>
    promptsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

  const run = async () => {
    setError(null);
    const token = getToken('replicate');
    if (!token) {
      onNeedSettings();
      return;
    }
    const prompts = parsePrompts();
    const hasImage = !!imageDataUri;
    if (prompts.length === 0 && !hasImage) {
      setError('Provide one or more prompts (one per line) or a reference image.');
      return;
    }

    // If only an image, run a single job with no text prompt.
    const jobs =
      prompts.length > 0
        ? prompts.map((p, i) => ({ index: i, prompt: p }))
        : [{ index: 0, prompt: '' }];

    setStatuses(Object.fromEntries(jobs.map((j) => [j.index, { state: 'pending' }])));
    setRunning(true);

    try {
      for (const job of jobs) {
        setStatuses((s) => ({ ...s, [job.index]: { state: 'running', step: 'Submitting...' } }));
        try {
          const { glbUrl } = await generateModel({
            token,
            prompt: job.prompt || undefined,
            imageDataUri: imageDataUri ?? undefined,
            onStatus: (step) =>
              setStatuses((s) => ({ ...s, [job.index]: { state: 'running', step } })),
          });
          setStatuses((s) => ({
            ...s,
            [job.index]: { state: 'running', step: 'Downloading GLB...' },
          }));
          const buffer = await fetchGlb(glbUrl);
          const name = slugify(job.prompt || imageName || 'generated', `generated-${job.index + 1}`);
          onGenerated(name, buffer);
          setStatuses((s) => ({ ...s, [job.index]: { state: 'done' } }));
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          setStatuses((s) => ({ ...s, [job.index]: { state: 'error', message } }));
        }
      }
    } finally {
      setRunning(false);
    }
  };

  const prompts = parsePrompts();
  const promptCount = prompts.length || (imageDataUri ? 1 : 0);

  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
      <h3 className="text-lg font-semibold">Generate from prompt or image</h3>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        Hunyuan-3D on Replicate. One prompt per line — each becomes its own job and lands in the
        queue pre-compressed with the active preset. ~2-5 min per prompt; runs sequentially.
      </p>

      <label className="mt-5 block">
        <div className="mb-1 flex items-baseline justify-between">
          <div className="text-xs font-medium text-[var(--color-fg)]">
            Prompts <span className="text-[var(--color-muted)]">(one per line)</span>
          </div>
          {promptCount > 0 && (
            <div className="text-xs text-[var(--color-muted)]">
              {promptCount} job{promptCount === 1 ? '' : 's'}
            </div>
          )}
        </div>
        <textarea
          value={promptsText}
          onChange={(e) => setPromptsText(e.target.value)}
          placeholder={'A weathered wooden treasure chest with iron bands\nA small ceramic teapot, traditional Chinese\nA vintage brass telescope on a tripod'}
          rows={5}
          className="w-full resize-none rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 font-mono text-sm leading-relaxed"
        />
      </label>

      <div className="mt-4">
        <div className="mb-1 text-xs font-medium text-[var(--color-fg)]">
          Reference image{' '}
          <span className="text-[var(--color-muted)]">(optional, shared across prompts)</span>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
        />
        <div className="flex items-center gap-3">
          <button
            onClick={() => inputRef.current?.click()}
            className="rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-xs hover:bg-[var(--color-surface-2)]"
          >
            {imageName ? 'Replace image' : 'Choose image'}
          </button>
          {imageDataUri && (
            <div className="flex items-center gap-2">
              <img src={imageDataUri} alt="ref" className="h-12 w-12 rounded-md object-cover" />
              <span className="text-xs text-[var(--color-muted)]">{imageName}</span>
              <button
                onClick={() => {
                  setImageDataUri(null);
                  setImageName(null);
                }}
                className="text-xs text-[var(--color-muted)] hover:text-[var(--color-fg)]"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          onClick={run}
          disabled={running}
          className="rounded-md bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-accent-strong)] disabled:opacity-50"
        >
          {running
            ? `Generating ${Object.values(statuses).filter((s) => s.state === 'done').length}/${
                Object.keys(statuses).length
              }...`
            : promptCount > 1
              ? `Generate ${promptCount} models`
              : 'Generate'}
        </button>
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>

      {Object.keys(statuses).length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {Object.entries(statuses).map(([idx, status]) => {
            const i = Number(idx);
            const label = prompts[i] || (imageDataUri ? `Image: ${imageName}` : `Job ${i + 1}`);
            return (
              <li
                key={i}
                className="flex items-center justify-between gap-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-xs"
              >
                <span className="truncate text-[var(--color-fg)]">{label}</span>
                <span
                  className={
                    status.state === 'done'
                      ? 'text-[var(--color-success)]'
                      : status.state === 'error'
                        ? 'text-red-400'
                        : status.state === 'running'
                          ? 'text-[var(--color-accent-strong)]'
                          : 'text-[var(--color-muted)]'
                  }
                >
                  {status.state === 'pending' && 'queued'}
                  {status.state === 'running' && status.step}
                  {status.state === 'done' && '✓ queued for compression'}
                  {status.state === 'error' && `✕ ${status.message}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
