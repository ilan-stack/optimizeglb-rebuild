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
  },
};

export const PRESET_ORDER = ['web', 'mobileAr', 'aggressive', 'lossless'] as const;
