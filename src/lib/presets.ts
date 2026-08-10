export type TextureFormat = 'webp' | 'jpeg' | 'keep';

export interface PresetConfig {
  id: string;
  name: string;
  tagline: string;
  description: string;
  textureFormat: TextureFormat;
  textureMaxSize: number;
  textureQuality: number;
  draco: boolean;
  meshopt: boolean;
  simplify: boolean;
  simplifyRatio: number;
  dedup: boolean;
  weld: boolean;
  prune: boolean;
  instance: boolean;
  join: boolean;
  flatten: boolean;
  /** Quantize vertex attributes (KHR_mesh_quantization). Skipped when Draco is on — Draco quantizes internally. */
  quantize: boolean;
  /** Losslessly resample + deduplicate animation keyframes. */
  resample: boolean;
  /** Merge compatible materials into palette textures. Can alter close-up looks. */
  palette: boolean;
  /** Keep normal / occlusion / metal-rough maps at high encode quality (they band and shimmer when crushed). */
  protectDetailMaps: boolean;
  tinypng?: boolean;
  tinypngKey?: string;
}

export const PRESETS: Record<string, PresetConfig> = {
  web: {
    id: 'web',
    name: 'Web',
    tagline: 'Best default',
    description: 'Balanced quality and size for browsers. Draco + WebP at 1024px.',
    textureFormat: 'webp',
    textureMaxSize: 1024,
    textureQuality: 0.82,
    draco: true,
    meshopt: false,
    simplify: false,
    simplifyRatio: 0.75,
    dedup: true,
    weld: true,
    prune: true,
    instance: true,
    join: true,
    flatten: true,
    quantize: false,
    resample: true,
    palette: false,
    protectDetailMaps: true,
  },
  meshopt: {
    id: 'meshopt',
    name: 'Meshopt',
    tagline: 'Fast decode',
    description: 'Quantize + Meshopt (EXT_meshopt_compression). Decodes ~10x faster than Draco; ideal for three.js.',
    textureFormat: 'webp',
    textureMaxSize: 1024,
    textureQuality: 0.82,
    draco: false,
    meshopt: true,
    simplify: false,
    simplifyRatio: 0.75,
    dedup: true,
    weld: true,
    prune: true,
    instance: true,
    join: true,
    flatten: true,
    quantize: true,
    resample: true,
    palette: false,
    protectDetailMaps: true,
  },
  mobileAr: {
    id: 'mobileAr',
    name: 'Mobile AR',
    tagline: 'Smallest viable',
    description: 'Tuned for mobile AR / WebXR. Aggressive textures, light geometry simplify.',
    textureFormat: 'webp',
    textureMaxSize: 512,
    textureQuality: 0.75,
    draco: true,
    meshopt: false,
    simplify: true,
    simplifyRatio: 0.6,
    dedup: true,
    weld: true,
    prune: true,
    instance: true,
    join: true,
    flatten: true,
    quantize: false,
    resample: true,
    palette: false,
    protectDetailMaps: true,
  },
  aggressive: {
    id: 'aggressive',
    name: 'Aggressive',
    tagline: 'Smallest file',
    description: 'Maximum compression, expect visible quality loss on detailed models.',
    textureFormat: 'webp',
    textureMaxSize: 512,
    textureQuality: 0.6,
    draco: true,
    meshopt: false,
    simplify: true,
    simplifyRatio: 0.4,
    dedup: true,
    weld: true,
    prune: true,
    instance: true,
    join: true,
    flatten: true,
    quantize: false,
    resample: true,
    palette: true,
    protectDetailMaps: false,
  },
  lossless: {
    id: 'lossless',
    name: 'Lossless',
    tagline: 'No quality loss',
    description: 'Structural cleanup only: dedup, prune, weld, instance. Textures untouched.',
    textureFormat: 'keep',
    textureMaxSize: 4096,
    textureQuality: 1,
    draco: false,
    meshopt: false,
    simplify: false,
    simplifyRatio: 1,
    dedup: true,
    weld: true,
    prune: true,
    instance: true,
    join: false,
    flatten: true,
    quantize: false,
    resample: false,
    palette: false,
    protectDetailMaps: true,
  },
};

export const PRESET_ORDER = ['web', 'meshopt', 'mobileAr', 'aggressive', 'lossless'] as const;
