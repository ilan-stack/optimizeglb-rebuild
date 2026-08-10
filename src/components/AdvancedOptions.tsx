import type { PresetConfig, TextureFormat } from '../lib/presets';

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
      <div>
        <div className="text-sm font-medium text-[var(--color-fg)]">
          {label}
        </div>
        {hint && (
          <div className="mt-0.5 text-xs text-[var(--color-muted)]">{hint}</div>
        )}
      </div>
      <span
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition ${
          checked ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-border-strong)]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
            checked ? 'translate-x-4' : 'translate-x-0.5'
          }`}
        />
      </span>
    </label>
  );
}

export function AdvancedOptions({
  config,
  onChange,
}: {
  config: PresetConfig;
  onChange: (next: PresetConfig) => void;
}) {
  const set = <K extends keyof PresetConfig>(k: K, v: PresetConfig[K]) =>
    onChange({ ...config, [k]: v });

  return (
    <div className="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/40 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <div className="mb-1 text-xs font-medium text-[var(--color-muted)]">
            Texture format
          </div>
          <select
            value={config.textureFormat}
            onChange={(e) => set('textureFormat', e.target.value as TextureFormat)}
            className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          >
            <option value="webp">WebP</option>
            <option value="jpeg">JPEG</option>
            <option value="keep">Keep original</option>
          </select>
        </div>
        <div>
          <div className="mb-1 text-xs font-medium text-[var(--color-muted)]">
            Max texture size: {config.textureMaxSize}px
          </div>
          <input
            type="range"
            min={128}
            max={4096}
            step={128}
            value={config.textureMaxSize}
            onChange={(e) => set('textureMaxSize', Number(e.target.value))}
            className="w-full"
          />
        </div>
        <div>
          <div className="mb-1 text-xs font-medium text-[var(--color-muted)]">
            Texture quality: {Math.round(config.textureQuality * 100)}%
          </div>
          <input
            type="range"
            min={0.3}
            max={1}
            step={0.05}
            value={config.textureQuality}
            onChange={(e) => set('textureQuality', Number(e.target.value))}
            className="w-full"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Toggle
          label="Draco compression"
          hint="Smaller geometry. Loader must include DRACOLoader (most engines have it)."
          checked={config.draco}
          onChange={(v) => set('draco', v && !config.meshopt)}
        />
        <Toggle
          label="Meshopt compression"
          hint="Mutually exclusive with Draco. Loader must support EXT_meshopt_compression — most engines don't. The preview will fail to render Meshopt files."
          checked={config.meshopt}
          onChange={(v) => set('meshopt', v && !config.draco)}
        />
        <Toggle
          label="Simplify geometry"
          hint={`Reduce triangle count (ratio ${config.simplifyRatio.toFixed(2)}).`}
          checked={config.simplify}
          onChange={(v) => set('simplify', v)}
        />
        <Toggle
          label="Dedup resources"
          checked={config.dedup}
          onChange={(v) => set('dedup', v)}
        />
        <Toggle
          label="Weld vertices"
          checked={config.weld}
          onChange={(v) => set('weld', v)}
        />
        <Toggle
          label="Prune unused"
          checked={config.prune}
          onChange={(v) => set('prune', v)}
        />
        <Toggle
          label="Mesh instancing"
          checked={config.instance}
          onChange={(v) => set('instance', v)}
        />
        <Toggle
          label="Join meshes"
          hint="Merges compatible meshes. Can break per-mesh transforms."
          checked={config.join}
          onChange={(v) => set('join', v)}
        />
        <Toggle
          label="Flatten node hierarchy"
          checked={config.flatten}
          onChange={(v) => set('flatten', v)}
        />
        <Toggle
          label="Quantize attributes"
          hint="KHR_mesh_quantization: 16/8-bit positions, normals, UVs. Skipped automatically when Draco is on (Draco quantizes internally)."
          checked={config.quantize}
          onChange={(v) => set('quantize', v)}
        />
        <Toggle
          label="Resample animations"
          hint="Drops redundant keyframes without changing playback."
          checked={config.resample}
          onChange={(v) => set('resample', v)}
        />
        <Toggle
          label="Palette materials"
          hint="Merges compatible materials into shared palette textures. Fewer draw calls; can subtly change close-up shading."
          checked={config.palette}
          onChange={(v) => set('palette', v)}
        />
        <Toggle
          label="Protect detail maps"
          hint="Normal / occlusion / metal-rough maps keep ≥90% encode quality and never go through JPEG."
          checked={config.protectDetailMaps}
          onChange={(v) => set('protectDetailMaps', v)}
        />
      </div>

      {config.simplify && (
        <div>
          <div className="mb-1 text-xs font-medium text-[var(--color-muted)]">
            Simplify ratio: {config.simplifyRatio.toFixed(2)} (lower = fewer triangles)
          </div>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={config.simplifyRatio}
            onChange={(e) => set('simplifyRatio', Number(e.target.value))}
            className="w-full"
          />
        </div>
      )}

      <Toggle
        label="TinyPNG cloud pass"
        hint="Sends each texture to api.tinify.com for extra compression. Requires API key in Settings. May 10-20% extra on photographic textures."
        checked={!!config.tinypng}
        onChange={(v) => set('tinypng', v)}
      />
    </div>
  );
}
