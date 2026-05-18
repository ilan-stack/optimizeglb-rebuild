import { useCallback, useRef, useState } from 'react';

export interface DroppedFile {
  file: File;
  name: string;
  size: number;
}

export function DropZone({
  onFiles,
  onTrySample,
  onOpenGenerate,
}: {
  onFiles: (files: DroppedFile[]) => void;
  onTrySample: () => void;
  onOpenGenerate: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      const dropped: DroppedFile[] = [];
      for (const f of Array.from(files)) {
        if (!f.name.toLowerCase().endsWith('.glb') && !f.name.toLowerCase().endsWith('.gltf')) continue;
        dropped.push({ file: f, name: f.name, size: f.size });
      }
      if (dropped.length) onFiles(dropped);
    },
    [onFiles],
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`relative rounded-2xl border-2 border-dashed p-10 transition-colors ${
        drag
          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/10'
          : 'border-[var(--color-border-strong)] bg-[var(--color-surface)]'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".glb,.gltf,model/gltf-binary"
        className="hidden"
        onChange={(e) => e.target.files && handleFiles(e.target.files)}
      />
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--color-surface-2)] text-[var(--color-accent)]">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="17 8 12 3 7 8"></polyline>
            <line x1="12" y1="3" x2="12" y2="15"></line>
          </svg>
        </div>
        <div>
          <div className="text-lg font-semibold text-[var(--color-fg)]">
            Drop GLB or GLTF files
          </div>
          <div className="text-sm text-[var(--color-muted)]">
            Or paste a folder. Multiple files supported.
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <button
            onClick={() => inputRef.current?.click()}
            className="rounded-md bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-accent-strong)]"
          >
            Choose files
          </button>
          <button
            onClick={onTrySample}
            className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-4 py-2 text-sm font-medium text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
          >
            Try a sample model
          </button>
          <button
            onClick={onOpenGenerate}
            className="rounded-md border border-[var(--color-border-strong)] bg-transparent px-4 py-2 text-sm font-medium text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]"
          >
            Generate from prompt
          </button>
        </div>
        <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-1 text-xs text-[var(--color-muted)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-success)]"></span>
          100% local — files never leave your device
        </div>
      </div>
    </div>
  );
}
