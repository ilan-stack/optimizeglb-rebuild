import { useState } from 'react';
import { getToken, setToken } from '../lib/tokenStore';

export function SettingsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  // Tokens only change through this modal, so lazy init stays in sync
  // with localStorage without an effect.
  const [replicate, setReplicate] = useState(() => getToken('replicate'));
  const [tinypng, setTinypng] = useState(() => getToken('tinypng'));

  if (!open) return null;

  const save = () => {
    setToken('replicate', replicate.trim());
    setToken('tinypng', tinypng.trim());
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 text-lg font-semibold">API keys</div>
        <p className="mb-4 text-xs text-[var(--color-muted)]">
          Stored only in your browser's localStorage. Used to call the third-party
          APIs directly — the keys are visible to anyone with devtools access on
          this machine. Skip both if you only want local compression.
        </p>

        <label className="mb-3 block">
          <div className="mb-1 text-xs font-medium text-[var(--color-fg)]">
            Replicate token (for 3D generation)
          </div>
          <input
            type="password"
            value={replicate}
            onChange={(e) => setReplicate(e.target.value)}
            placeholder="r8_..."
            className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 font-mono text-sm"
          />
          <a
            className="mt-1 inline-block text-xs text-[var(--color-accent-strong)] underline"
            href="https://replicate.com/account/api-tokens"
            target="_blank"
            rel="noreferrer"
          >
            Get one →
          </a>
        </label>

        <label className="mb-5 block">
          <div className="mb-1 text-xs font-medium text-[var(--color-fg)]">
            TinyPNG API key (optional cloud texture pass)
          </div>
          <input
            type="password"
            value={tinypng}
            onChange={(e) => setTinypng(e.target.value)}
            placeholder="..."
            className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 font-mono text-sm"
          />
          <a
            className="mt-1 inline-block text-xs text-[var(--color-accent-strong)] underline"
            href="https://tinypng.com/developers"
            target="_blank"
            rel="noreferrer"
          >
            Get one →
          </a>
        </label>

        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-md px-3 py-2 text-sm text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]"
          >
            Cancel
          </button>
          <button
            onClick={save}
            className="rounded-md bg-[var(--color-accent)] px-3 py-2 text-sm font-medium text-white hover:bg-[var(--color-accent-strong)]"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
