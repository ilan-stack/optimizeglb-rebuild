import { PRESETS, PRESET_ORDER, type PresetConfig } from '../lib/presets';

export function PresetPicker({
  value,
  onChange,
  customActive,
  onPickCustom,
}: {
  value: string;
  onChange: (preset: PresetConfig) => void;
  customActive: boolean;
  onPickCustom: () => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {PRESET_ORDER.map((id) => {
        const p = PRESETS[id];
        const active = !customActive && value === id;
        return (
          <button
            key={id}
            onClick={() => onChange(p)}
            className={`relative rounded-xl border p-4 text-left transition ${
              active
                ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/10 ring-1 ring-[var(--color-accent)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)]'
            }`}
          >
            <div className="text-xs uppercase tracking-wide text-[var(--color-muted)]">
              {p.tagline}
            </div>
            <div className="mt-1 text-base font-semibold text-[var(--color-fg)]">
              {p.name}
            </div>
            <div className="mt-2 text-xs leading-relaxed text-[var(--color-muted)]">
              {p.description}
            </div>
          </button>
        );
      })}
      <button
        onClick={onPickCustom}
        className={`relative rounded-xl border p-4 text-left transition ${
          customActive
            ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/10 ring-1 ring-[var(--color-accent)]'
            : 'border-dashed border-[var(--color-border-strong)] bg-transparent hover:border-[var(--color-fg)]'
        }`}
      >
        <div className="text-xs uppercase tracking-wide text-[var(--color-muted)]">
          Power user
        </div>
        <div className="mt-1 text-base font-semibold text-[var(--color-fg)]">
          Custom
        </div>
        <div className="mt-2 text-xs leading-relaxed text-[var(--color-muted)]">
          Tweak every setting yourself.
        </div>
      </button>
    </div>
  );
}
