/** Flat model summary produced by the worker (via gltf-transform inspect). */
export interface ModelReport {
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  textures: number;
  /** Total encoded texture bytes inside the GLB. */
  textureBytes: number;
  /** Estimated GPU memory once textures are decoded and uploaded (RGBA + mips). */
  textureGpuBytes: number;
  maxTextureSize: number;
  animations: number;
  nodes: number;
  extensions: string[];
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function fmtCount(n: number) {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}
