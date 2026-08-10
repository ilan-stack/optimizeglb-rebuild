/// <reference lib="webworker" />
import { WebIO, Document, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import {
  dedup,
  weld,
  prune,
  instance,
  flatten,
  join,
  simplify,
  draco,
  meshopt,
  quantize,
  resample,
  sparse,
  palette,
  inspect,
  listTextureSlots,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import type { PresetConfig } from './presets';
import type { ModelReport } from './modelReport';

type WorkerIn =
  | { op?: 'compress'; id: string; buffer: ArrayBuffer; preset: PresetConfig }
  | { op: 'glbToObj'; id: string; buffer: ArrayBuffer }
  | { op: 'objToGlb'; id: string; obj: string; scale?: number }
  | { op: 'wireframe'; id: string; buffer: ArrayBuffer };

type WorkerOut =
  | { id: string; type: 'progress'; step: string }
  | {
      id: string;
      type: 'done';
      buffer: ArrayBuffer;
      originalSize: number;
      compressedSize: number;
      report: { before: ModelReport; after: ModelReport };
    }
  | { id: string; type: 'obj'; obj: string; triangles: number; vertices: number; scale: number }
  | { id: string; type: 'glb'; buffer: ArrayBuffer; wireBuffer: ArrayBuffer }
  | { id: string; type: 'wire'; buffer: ArrayBuffer }
  | { id: string; type: 'error'; message: string };

const post = (msg: WorkerOut, transfer: Transferable[] = []) => {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);
};

// Catch any synchronous error during script load so the page can show a real message
(self as unknown as DedicatedWorkerGlobalScope).addEventListener('error', (e) => {
  post({ id: 'boot', type: 'error', message: `worker bootstrap: ${e.message}` });
});

// Draco's browser glue scripts. gstatic hosts only the decoder — its
// draco_encoder.js 404s, which silently disabled Draco on every run — so both
// come from the upstream repo, which ships matching browser builds.
const DRACO_BASE = 'https://cdn.jsdelivr.net/gh/google/draco@1.5.7/javascript/';

async function fetchScript(url: string): Promise<string> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`${url} -> HTTP ${resp.status}`);
  const text = await resp.text();
  // A CDN miss usually answers with an HTML error page, which then blows up as
  // "Unexpected token '<'" somewhere far from the cause. Catch it here instead.
  if (/^\s*</.test(text)) throw new Error(`${url} returned a page, not a script`);
  return text;
}

/** Loads the Draco encoder + decoder. Throws with a usable reason on failure. */
async function loadDracoModules(): Promise<{ encoder: unknown; decoder: unknown }> {
  const [encoderJs, decoderJs] = await Promise.all([
    fetchScript(DRACO_BASE + 'draco_encoder.js'),
    fetchScript(DRACO_BASE + 'draco_decoder.js'),
  ]);
  // Each glue script declares its factory with `var`, which stays local inside
  // new Function(), and its UMD tail only exports under CommonJS/AMD. Neither
  // applies in a module worker, so hand it out explicitly.
  const g = self as unknown as {
    DracoEncoderModule?: (cfg?: object) => Promise<unknown>;
    DracoDecoderModule?: (cfg?: object) => Promise<unknown>;
  };
  new Function(`${encoderJs}\nself.DracoEncoderModule = DracoEncoderModule;`).call(self);
  new Function(`${decoderJs}\nself.DracoDecoderModule = DracoDecoderModule;`).call(self);
  if (!g.DracoEncoderModule || !g.DracoDecoderModule) {
    throw new Error('Draco glue loaded but exposed no module factory');
  }
  return {
    encoder: await g.DracoEncoderModule({}),
    decoder: await g.DracoDecoderModule({}),
  };
}

async function recompressTexture(
  data: Uint8Array,
  sourceMime: string,
  maxSize: number,
  quality: number,
  targetMime: 'image/webp' | 'image/jpeg' | 'keep',
): Promise<{ data: Uint8Array; mime: string } | null> {
  try {
    const blob = new Blob([data as BlobPart], { type: sourceMime });
    const bitmap = await createImageBitmap(blob);
    const w = bitmap.width;
    const h = bitmap.height;
    const scale = Math.min(1, maxSize / Math.max(w, h));
    const nw = Math.max(1, Math.round(w * scale));
    const nh = Math.max(1, Math.round(h * scale));
    const outMime =
      targetMime === 'keep'
        ? sourceMime === 'image/png'
          ? 'image/png'
          : 'image/jpeg'
        : targetMime;
    const canvas = new OffscreenCanvas(nw, nh);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0, nw, nh);
    const outBlob = await canvas.convertToBlob({ type: outMime, quality });
    bitmap.close();
    const buf = new Uint8Array(await outBlob.arrayBuffer());
    return { data: buf, mime: outMime };
  } catch (err) {
    console.warn('texture recompress failed', err);
    return null;
  }
}

async function tinypngShrink(
  data: Uint8Array,
  mime: string,
  key: string,
): Promise<{ data: Uint8Array; mime: string } | null> {
  // TinyPNG only handles PNG/JPEG/WebP. If we sent WebP, ask back as WebP.
  if (!/^image\/(png|jpeg|webp)$/.test(mime)) return null;
  try {
    const auth = btoa(`api:${key}`);
    // Through Vite proxy at /api/tinify — tinify.com does not allow browser CORS.
    const post = await fetch('/api/tinify/shrink', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/octet-stream',
      },
      body: data as BodyInit,
    });
    if (!post.ok) {
      console.warn('TinyPNG shrink failed', post.status, await post.text());
      return null;
    }
    const json = (await post.json()) as { output: { url: string } };
    // tinify-served output URLs do allow direct fetch, so this stays browser-direct.
    const dl = await fetch(json.output.url);
    if (!dl.ok) return null;
    const out = new Uint8Array(await dl.arrayBuffer());
    return { data: out, mime };
  } catch (err) {
    console.warn('TinyPNG call threw', err);
    return null;
  }
}

// Normal / occlusion / metal-rough maps encode surface detail, not color.
// Crushing them causes banding and specular shimmer, so when the preset asks
// for protection they get a quality floor and never go through JPEG.
const DETAIL_SLOT = /normal|occlusion|metallicRoughness|clearcoatNormal/i;

function isDetailTexture(tex: Texture): boolean {
  return listTextureSlots(tex).some((slot) => DETAIL_SLOT.test(slot));
}

async function processTextures(doc: Document, preset: PresetConfig) {
  if (preset.textureFormat === 'keep' && preset.textureMaxSize >= 4096 && !preset.tinypng) return;
  const targetMime =
    preset.textureFormat === 'webp'
      ? 'image/webp'
      : preset.textureFormat === 'jpeg'
        ? 'image/jpeg'
        : 'keep';
  const useTinypng = !!(preset.tinypng && preset.tinypngKey);
  for (const tex of doc.getRoot().listTextures()) {
    const image = tex.getImage();
    const mime = tex.getMimeType();
    if (!image) continue;
    const detail = preset.protectDetailMaps && isDetailTexture(tex);
    // Detail maps: quality floor 0.9, and JPEG (chroma subsampling) is
    // replaced by WebP which stays faithful to normals.
    const quality = detail ? Math.max(0.9, preset.textureQuality) : preset.textureQuality;
    const mimeForTex = detail && targetMime === 'image/jpeg' ? 'image/webp' : targetMime;
    const result = await recompressTexture(
      image,
      mime,
      preset.textureMaxSize,
      quality,
      mimeForTex,
    );
    let finalData = result?.data ?? image;
    let finalMime = result?.mime ?? mime;
    // Skip the recompress if it actually grew the texture (small/flat images).
    if (finalData.byteLength >= image.byteLength && finalMime !== mime) {
      finalData = image;
      finalMime = mime;
    }
    if (useTinypng && !detail) {
      const squeezed = await tinypngShrink(finalData, finalMime, preset.tinypngKey!);
      if (squeezed && squeezed.data.byteLength < finalData.byteLength) {
        finalData = squeezed.data;
        finalMime = squeezed.mime;
      }
    }
    if (finalData !== image || finalMime !== mime) {
      tex.setImage(finalData);
      tex.setMimeType(finalMime);
    }
  }
}

/** Summarize a document via gltf-transform's inspector into flat numbers the UI can diff. */
function buildReport(doc: Document): ModelReport {
  const rep = inspect(doc);
  let triangles = 0;
  let vertices = 0;
  for (const m of rep.meshes.properties) {
    triangles += m.glPrimitives ?? 0;
    vertices += m.vertices ?? 0;
  }
  let textureBytes = 0;
  let textureGpuBytes = 0;
  let maxTextureSize = 0;
  for (const t of rep.textures.properties) {
    textureBytes += t.size ?? 0;
    textureGpuBytes += t.gpuSize ?? 0;
    const res = /^(\d+)x(\d+)$/.exec(t.resolution ?? '');
    if (res) maxTextureSize = Math.max(maxTextureSize, Number(res[1]), Number(res[2]));
  }
  return {
    triangles,
    vertices,
    meshes: rep.meshes.properties.length,
    materials: rep.materials.properties.length,
    textures: rep.textures.properties.length,
    textureBytes,
    textureGpuBytes,
    maxTextureSize,
    animations: rep.animations.properties.length,
    nodes: doc.getRoot().listNodes().length,
    extensions: doc.getRoot().listExtensionsUsed().map((e) => e.extensionName),
  };
}

/**
 * IO with decoders registered. Draco is loaded on demand; here it is only
 * needed to *read* Draco-compressed input, so a CDN failure degrades to
 * "cannot open this file" rather than failing the whole retopo path.
 */
async function buildIo(withDraco: boolean) {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  let dracoMods: { encoder: unknown; decoder: unknown } | null = null;
  if (withDraco) {
    try {
      dracoMods = await loadDracoModules();
    } catch (err) {
      console.warn('Draco unavailable for reading', err);
    }
  }
  const io = new WebIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
      ...(dracoMods
        ? {
            'draco3d.decoder': dracoMods.decoder,
            'draco3d.encoder': dracoMods.encoder,
          }
        : {}),
    });
  return { io, dracoMods };
}

function mulMat4Vec3(m: number[], v: [number, number, number]): [number, number, number] {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
  ];
}

/**
 * Prepare a GLB's geometry for a quad remesher and serialize it as OBJ.
 *
 * The conditioning here is what makes retopology work at all. Render meshes
 * split vertices at every UV/normal seam — a measured 14% of them on a typical
 * AI-generated character — and a remesher reads each split as an open boundary,
 * so it shreds the surface along the seams. Merging by position alone (UVs are
 * irrelevant downstream) turns 1,432 apparent islands with 77k open edges back
 * into the single watertight body the model actually is.
 *
 * Then: decimate dense inputs so face size is even, and scale the model to
 * ~200 units, because the remeshers' edge-length heuristics misbehave on the
 * unit-box exports that AI generators produce. `scale` is returned so the
 * result can be scaled back.
 */
async function glbToObj(
  buffer: ArrayBuffer,
): Promise<{ obj: string; triangles: number; vertices: number; scale: number }> {
  const { io } = await buildIo(true);
  const doc = await io.readBinary(new Uint8Array(buffer));

  // 1. Flatten every triangle primitive into one world-space soup.
  const rawPos: number[] = [];
  const rawIdx: number[] = [];
  let vOffset = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = node.getWorldMatrix() as unknown as number[];
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue;
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const pArr = pos.getArray()!;
      const n = pos.getCount();
      for (let i = 0; i < n; i++) {
        const v = mulMat4Vec3(world, [pArr[i * 3], pArr[i * 3 + 1], pArr[i * 3 + 2]]);
        rawPos.push(v[0], v[1], v[2]);
      }
      const idx = prim.getIndices();
      const iArr: ArrayLike<number> = idx
        ? idx.getArray()!
        : Array.from({ length: n }, (_, i) => i);
      for (let i = 0; i + 2 < iArr.length; i += 3) {
        rawIdx.push(iArr[i] + vOffset, iArr[i + 1] + vOffset, iArr[i + 2] + vOffset);
      }
      vOffset += n;
    }
  }
  const inputTriangles = rawIdx.length / 3;
  if (inputTriangles === 0) throw new Error('No triangle geometry found in this GLB.');

  // 2. Merge coincident positions — the step that heals the seams.
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < rawPos.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], rawPos[i + a]);
      hi[a] = Math.max(hi[a], rawPos[i + a]);
    }
  }
  const maxDim = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const grid = 1e6 / maxDim; // ~1e-6 of model size: seams only, never real detail
  const keyToId = new Map<string, number>();
  const remap = new Int32Array(rawPos.length / 3);
  const weldedPos: number[] = [];
  for (let i = 0; i < rawPos.length / 3; i++) {
    const k = `${Math.round(rawPos[i * 3] * grid)},${Math.round(rawPos[i * 3 + 1] * grid)},${Math.round(rawPos[i * 3 + 2] * grid)}`;
    let id = keyToId.get(k);
    if (id === undefined) {
      id = weldedPos.length / 3;
      keyToId.set(k, id);
      weldedPos.push(rawPos[i * 3], rawPos[i * 3 + 1], rawPos[i * 3 + 2]);
    }
    remap[i] = id;
  }
  const positions = new Float32Array(weldedPos);
  let indices: Uint32Array<ArrayBuffer> = new Uint32Array(rawIdx.length);
  let n = 0;
  for (let i = 0; i < rawIdx.length; i += 3) {
    const a = remap[rawIdx[i]];
    const b = remap[rawIdx[i + 1]];
    const c = remap[rawIdx[i + 2]];
    if (a === b || b === c || a === c) continue; // degenerate after welding
    indices[n++] = a;
    indices[n++] = b;
    indices[n++] = c;
  }
  indices = indices.subarray(0, n);

  // 3. Even out face density (and shrink the upload) on heavy inputs.
  const TARGET_TRIS = 45_000;
  if (indices.length / 3 > TARGET_TRIS * 1.5) {
    await MeshoptSimplifier.ready;
    const [simplified] = MeshoptSimplifier.simplify(
      indices,
      positions,
      3,
      TARGET_TRIS * 3,
      0.01,
      ['LockBorder'],
    );
    if (simplified.length >= 3) indices = new Uint32Array(simplified);
  }

  // 4. Scale and serialize.
  const scale = 200 / maxDim;
  const lines: string[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    lines.push(
      `v ${(positions[i] * scale).toFixed(4)} ${(positions[i + 1] * scale).toFixed(4)} ${(positions[i + 2] * scale).toFixed(4)}`,
    );
  }
  for (let i = 0; i < indices.length; i += 3) {
    lines.push(`f ${indices[i] + 1} ${indices[i + 1] + 1} ${indices[i + 2] + 1}`);
  }
  // Report the source triangle count — that's the model the user sees.
  return {
    obj: lines.join('\n') + '\n',
    triangles: inputTriangles,
    vertices: positions.length / 3,
    scale,
  };
}

/**
 * Build a "structure view" GLB: the surface in flat dark gray plus unlit
 * light-blue edge lines (scaled 1.002 from the centroid so they sit above
 * the surface instead of z-fighting with it).
 */
function buildWireGlb(
  verts: Float32Array<ArrayBuffer>,
  tris: Uint32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
  edges: number[],
): Promise<Uint8Array> {
  const doc = new Document();
  const unlitExt = doc.createExtension(KHRMaterialsUnlit);
  const buf = doc.createBuffer();

  const cx = [0, 0, 0];
  const n = verts.length / 3;
  for (let i = 0; i < verts.length; i += 3) {
    cx[0] += verts[i] / n;
    cx[1] += verts[i + 1] / n;
    cx[2] += verts[i + 2] / n;
  }
  const lineVerts = new Float32Array(verts.length);
  for (let i = 0; i < verts.length; i += 3) {
    lineVerts[i] = cx[0] + (verts[i] - cx[0]) * 1.002;
    lineVerts[i + 1] = cx[1] + (verts[i + 1] - cx[1]) * 1.002;
    lineVerts[i + 2] = cx[2] + (verts[i + 2] - cx[2]) * 1.002;
  }

  const pos = doc.createAccessor().setType('VEC3').setArray(verts).setBuffer(buf);
  const idx = doc.createAccessor().setType('SCALAR').setArray(tris).setBuffer(buf);
  const surfMat = doc
    .createMaterial('surface')
    .setBaseColorFactor([0.16, 0.17, 0.21, 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(1)
    .setDoubleSided(true);
  const surfPrim = doc
    .createPrimitive()
    .setMode(4)
    .setAttribute('POSITION', pos)
    .setIndices(idx)
    .setMaterial(surfMat);

  const linePos = doc.createAccessor().setType('VEC3').setArray(lineVerts).setBuffer(buf);
  const lineIdx = doc
    .createAccessor()
    .setType('SCALAR')
    .setArray(n > 65535 ? new Uint32Array(edges) : new Uint16Array(edges))
    .setBuffer(buf);
  const lineMat = doc
    .createMaterial('wire')
    .setBaseColorFactor([0.49, 0.83, 0.99, 1]);
  lineMat.setExtension('KHR_materials_unlit', unlitExt.createUnlit());
  const linePrim = doc
    .createPrimitive()
    .setMode(1) // LINES
    .setAttribute('POSITION', linePos)
    .setIndices(lineIdx)
    .setMaterial(lineMat);

  const mesh = doc.createMesh('structure').addPrimitive(surfPrim).addPrimitive(linePrim);
  doc.createScene().addChild(doc.createNode('structure').setMesh(mesh));
  return new WebIO().registerExtensions(ALL_EXTENSIONS).writeBinary(doc);
}

/**
 * Clean a remesher's raw OBJ soup: weld duplicate vertices, drop degenerate
 * and twin (opposite-winding duplicate) faces, then flood-fill a consistent
 * winding and flip inverted components outward. Field-aligned remeshers
 * (Instant Meshes) emit all of those, and smooth normals computed on the raw
 * soup cancel out into shading garbage.
 */
function cleanRemeshedMesh(
  verts: number[],
  polys: number[][],
): { verts: number[]; polys: number[][] } {
  // 1. Weld by position (relative epsilon).
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], verts[i + a]);
      hi[a] = Math.max(hi[a], verts[i + a]);
    }
  }
  const maxDim = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const grid = 1e6 / maxDim;
  const keyToId = new Map<string, number>();
  const remap = new Int32Array(verts.length / 3);
  const outVerts: number[] = [];
  for (let i = 0; i < verts.length / 3; i++) {
    const k = `${Math.round(verts[i * 3] * grid)},${Math.round(verts[i * 3 + 1] * grid)},${Math.round(verts[i * 3 + 2] * grid)}`;
    let id = keyToId.get(k);
    if (id === undefined) {
      id = outVerts.length / 3;
      keyToId.set(k, id);
      outVerts.push(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]);
    }
    remap[i] = id;
  }

  // 2. Remap faces; drop consecutive repeats, degenerates, and twins.
  const seenFace = new Set<string>();
  const outPolys: number[][] = [];
  for (const ring of polys) {
    const ids: number[] = [];
    for (const raw of ring) {
      const id = remap[raw];
      if (ids[ids.length - 1] !== id) ids.push(id);
    }
    while (ids.length > 1 && ids[0] === ids[ids.length - 1]) ids.pop();
    const unique = [...new Set(ids)];
    if (unique.length < 3 || unique.length !== ids.length) continue;
    const canon = [...unique].sort((a, b) => a - b).join(',');
    if (seenFace.has(canon)) continue; // twin / duplicate face
    seenFace.add(canon);
    outPolys.push(ids);
  }

  // 3. Consistent winding: BFS across shared edges; a neighbor is consistent
  // when the shared edge is traversed in opposite directions.
  const edgeKey = (a: number, b: number) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);
  const edgeFaces = new Map<number, number[]>();
  outPolys.forEach((ring, fi) => {
    for (let i = 0; i < ring.length; i++) {
      const k = edgeKey(ring[i], ring[(i + 1) % ring.length]);
      const list = edgeFaces.get(k);
      if (list) list.push(fi);
      else edgeFaces.set(k, [fi]);
    }
  });
  const hasDirectedEdge = (ring: number[], a: number, b: number) => {
    for (let i = 0; i < ring.length; i++) {
      if (ring[i] === a && ring[(i + 1) % ring.length] === b) return true;
    }
    return false;
  };
  const visited = new Uint8Array(outPolys.length);
  for (let seed = 0; seed < outPolys.length; seed++) {
    if (visited[seed]) continue;
    const component: number[] = [];
    const queue = [seed];
    visited[seed] = 1;
    while (queue.length) {
      const fi = queue.pop()!;
      component.push(fi);
      const ring = outPolys[fi];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        for (const nf of edgeFaces.get(edgeKey(a, b)) ?? []) {
          if (nf === fi || visited[nf]) continue;
          // consistent when the neighbor holds the edge b->a
          if (!hasDirectedEdge(outPolys[nf], b, a)) outPolys[nf].reverse();
          visited[nf] = 1;
          queue.push(nf);
        }
      }
    }
    // 4. Flip whole component outward when its signed volume is negative.
    let vol = 0;
    for (const fi of component) {
      const ring = outPolys[fi];
      for (let i = 1; i + 1 < ring.length; i++) {
        const [a, b, c] = [ring[0] * 3, ring[i] * 3, ring[i + 1] * 3];
        vol +=
          outVerts[a] * (outVerts[b + 1] * outVerts[c + 2] - outVerts[b + 2] * outVerts[c + 1]) -
          outVerts[a + 1] * (outVerts[b] * outVerts[c + 2] - outVerts[b + 2] * outVerts[c]) +
          outVerts[a + 2] * (outVerts[b] * outVerts[c + 1] - outVerts[b + 1] * outVerts[c]);
      }
    }
    if (vol < 0) for (const fi of component) outPolys[fi].reverse();
  }

  return { verts: outVerts, polys: outPolys };
}

/** Dedupe undirected edges from polygon (or triangle) index rings. */
function collectEdges(polys: number[][]): number[] {
  const seen = new Set<number>();
  const edges: number[] = [];
  for (const ring of polys) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (a === b) continue;
      const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(a, b);
    }
  }
  return edges;
}

/**
 * Parse AutoRemesher's OBJ output (quads + tris) into a fresh one-mesh GLB.
 * `scale` is the factor glbToObj applied — coordinates are divided back so
 * the result matches the source model's real size. Also returns a structure
 * GLB built from the ORIGINAL polygon rings, so quads render without the
 * triangulation diagonals.
 */
async function objToGlb(
  objText: string,
  scale = 1,
): Promise<{ model: ArrayBuffer; wire: ArrayBuffer }> {
  const rawVerts: number[] = [];
  const rawPolys: number[][] = [];
  const inv = 1 / (scale || 1);
  for (const rawLine of objText.split('\n')) {
    const line = rawLine.trim();
    if (line.startsWith('v ')) {
      const p = line.slice(2).trim().split(/\s+/).map(Number);
      rawVerts.push(p[0] * inv, p[1] * inv, p[2] * inv);
    } else if (line.startsWith('f ')) {
      // OBJ is 1-based; entries may be v, v/vt, v//vn.
      rawPolys.push(
        line
          .slice(2)
          .trim()
          .split(/\s+/)
          .map((tok) => parseInt(tok.split('/')[0], 10) - 1),
      );
    }
  }
  if (rawVerts.length === 0 || rawPolys.length === 0) {
    throw new Error('Remesh service returned an empty mesh.');
  }

  const { verts, polys } = cleanRemeshedMesh(rawVerts, rawPolys);
  const tris: number[] = [];
  for (const ids of polys) {
    for (let i = 1; i + 1 < ids.length; i++) {
      tris.push(ids[0], ids[i], ids[i + 1]);
    }
  }
  if (tris.length === 0) {
    throw new Error('Remesh result collapsed after cleanup.');
  }

  // Smooth vertex normals: accumulate face normals, then normalize.
  const normals = new Float32Array(verts.length);
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i] * 3, tris[i + 1] * 3, tris[i + 2] * 3];
    const ux = verts[b] - verts[a], uy = verts[b + 1] - verts[a + 1], uz = verts[b + 2] - verts[a + 2];
    const vx = verts[c] - verts[a], vy = verts[c + 1] - verts[a + 1], vz = verts[c + 2] - verts[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const vi of [tris[i], tris[i + 1], tris[i + 2]]) {
      normals[vi * 3] += nx;
      normals[vi * 3 + 1] += ny;
      normals[vi * 3 + 2] += nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= len;
    normals[i + 1] /= len;
    normals[i + 2] /= len;
  }

  const { io } = await buildIo(false);
  const doc = new Document();
  const gltfBuffer = doc.createBuffer();
  const pos = doc
    .createAccessor('POSITION')
    .setType('VEC3')
    .setArray(new Float32Array(verts))
    .setBuffer(gltfBuffer);
  const nrm = doc
    .createAccessor('NORMAL')
    .setType('VEC3')
    .setArray(normals)
    .setBuffer(gltfBuffer);
  const idx = doc
    .createAccessor('indices')
    .setType('SCALAR')
    .setArray(verts.length / 3 > 65535 ? new Uint32Array(tris) : new Uint16Array(tris))
    .setBuffer(gltfBuffer);
  // doubleSided: field-aligned remeshers emit patches with mixed winding;
  // single-sided rendering turns those into black holes.
  const material = doc
    .createMaterial('retopo')
    .setBaseColorFactor([0.78, 0.8, 0.85, 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(0.85)
    .setDoubleSided(true);
  const prim = doc
    .createPrimitive()
    .setMode(4)
    .setAttribute('POSITION', pos)
    .setAttribute('NORMAL', nrm)
    .setIndices(idx)
    .setMaterial(material);
  const mesh = doc.createMesh('retopo').addPrimitive(prim);
  const node = doc.createNode('retopo').setMesh(mesh);
  doc.createScene().addChild(node);

  const out = await io.writeBinary(doc);
  const outBuf = new ArrayBuffer(out.byteLength);
  new Uint8Array(outBuf).set(out);

  const vertsF32 = new Float32Array(verts);
  const trisArr = verts.length / 3 > 65535 ? new Uint32Array(tris) : new Uint16Array(tris);
  const wire = await buildWireGlb(vertsF32, trisArr, collectEdges(polys));
  const wireBuf = new ArrayBuffer(wire.byteLength);
  new Uint8Array(wireBuf).set(wire);

  return { model: outBuf, wire: wireBuf };
}

/** Structure view for an arbitrary GLB: triangle-edge wireframe. */
async function wireframeFromGlb(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const { io } = await buildIo(true);
  const doc = await io.readBinary(new Uint8Array(buffer));
  const verts: number[] = [];
  const tris: number[] = [];
  let vOffset = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = node.getWorldMatrix() as unknown as number[];
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue;
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const pArr = pos.getArray()!;
      const n = pos.getCount();
      for (let i = 0; i < n; i++) {
        const v = mulMat4Vec3(world, [pArr[i * 3], pArr[i * 3 + 1], pArr[i * 3 + 2]]);
        verts.push(v[0], v[1], v[2]);
      }
      const idx = prim.getIndices();
      const iArr: ArrayLike<number> = idx
        ? idx.getArray()!
        : Array.from({ length: n }, (_, i) => i);
      for (let i = 0; i + 2 < iArr.length; i += 3) {
        tris.push(iArr[i] + vOffset, iArr[i + 1] + vOffset, iArr[i + 2] + vOffset);
      }
      vOffset += n;
    }
  }
  if (tris.length === 0) throw new Error('No triangle geometry found in this GLB.');
  const polys: number[][] = [];
  for (let i = 0; i < tris.length; i += 3) polys.push([tris[i], tris[i + 1], tris[i + 2]]);
  const trisArr = vOffset > 65535 ? new Uint32Array(tris) : new Uint16Array(tris);
  const wire = await buildWireGlb(new Float32Array(verts), trisArr, collectEdges(polys));
  const wireBuf = new ArrayBuffer(wire.byteLength);
  new Uint8Array(wireBuf).set(wire);
  return wireBuf;
}

(self as unknown as DedicatedWorkerGlobalScope).onmessage = async (
  e: MessageEvent<WorkerIn>,
) => {
  if (e.data.op === 'glbToObj') {
    const { id, buffer } = e.data;
    try {
      const res = await glbToObj(buffer);
      post({ id, type: 'obj', ...res });
    } catch (err) {
      post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  if (e.data.op === 'objToGlb') {
    const { id, obj, scale } = e.data;
    try {
      const { model, wire } = await objToGlb(obj, scale ?? 1);
      post({ id, type: 'glb', buffer: model, wireBuffer: wire }, [model, wire]);
    } catch (err) {
      post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  if (e.data.op === 'wireframe') {
    const { id, buffer } = e.data;
    try {
      const wireBuf = await wireframeFromGlb(buffer);
      post({ id, type: 'wire', buffer: wireBuf }, [wireBuf]);
    } catch (err) {
      post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  const { id, buffer, preset } = e.data;
  const originalSize = buffer.byteLength;
  try {
    post({ id, type: 'progress', step: 'Initializing encoders...' });
    await MeshoptEncoder.ready;
    await MeshoptDecoder.ready;

    // Always attempt Draco: the decoder is needed to *read* a Draco-compressed
    // input whatever the preset says. Only a preset that asked for Draco output
    // treats a failure as fatal, and it must be fatal rather than a silent
    // downgrade — a "Web" result with no geometry compression is not the file
    // the user asked for.
    let dracoMods: { encoder: unknown; decoder: unknown } | null = null;
    let dracoError: unknown = null;
    post({ id, type: 'progress', step: 'Loading Draco...' });
    try {
      dracoMods = await loadDracoModules();
    } catch (err) {
      dracoError = err;
    }
    if (preset.draco && !dracoMods) {
      const why = dracoError instanceof Error ? dracoError.message : String(dracoError);
      throw new Error(`Draco compression is unavailable: ${why}`);
    }

    const io = new WebIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'meshopt.decoder': MeshoptDecoder,
        'meshopt.encoder': MeshoptEncoder,
        ...(dracoMods
          ? {
              'draco3d.decoder': dracoMods.decoder,
              'draco3d.encoder': dracoMods.encoder,
            }
          : {}),
      });

    post({ id, type: 'progress', step: 'Parsing GLB...' });
    const doc = await io.readBinary(new Uint8Array(buffer));
    const before = buildReport(doc);

    // Order follows the gltf-transform playbook: structural cleanup, then
    // geometry, then animation, then a final prune to catch new orphans.
    const transforms = [];
    if (preset.dedup) transforms.push(dedup());
    if (preset.instance) transforms.push(instance({ min: 2 }));
    if (preset.palette) transforms.push(palette({ min: 2 }));
    if (preset.flatten) transforms.push(flatten());
    if (preset.join) transforms.push(join());
    if (preset.weld) transforms.push(weld());
    if (preset.simplify) {
      transforms.push(
        simplify({
          simplifier: MeshoptSimplifier,
          ratio: preset.simplifyRatio,
          error: 0.001,
        }),
      );
    }
    if (preset.resample) transforms.push(resample());
    if (preset.prune) transforms.push(prune());
    transforms.push(sparse());

    post({ id, type: 'progress', step: 'Running geometry pipeline...' });
    await doc.transform(...transforms);

    post({ id, type: 'progress', step: 'Recompressing textures...' });
    await processTextures(doc, preset);

    // Draco and Meshopt are mutually exclusive on the same primitive. Prefer
    // Draco when both are accidentally set (universal loader support).
    // quantize() is skipped under Draco — Draco quantizes internally and
    // double-quantizing adds artifacts for no size win.
    if (preset.draco && dracoMods) {
      post({ id, type: 'progress', step: 'Applying Draco compression...' });
      await doc.transform(
        draco({ method: 'edgebreaker', encodeSpeed: 5, decodeSpeed: 5 }),
      );
    } else {
      if (preset.quantize) {
        post({ id, type: 'progress', step: 'Quantizing attributes...' });
        await doc.transform(quantize());
      }
      if (preset.meshopt) {
        post({ id, type: 'progress', step: 'Applying Meshopt compression...' });
        await doc.transform(
          meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
        );
      }
    }

    post({ id, type: 'progress', step: 'Writing GLB...' });
    const out = await io.writeBinary(doc);
    const after = buildReport(doc);
    const outBuf = new ArrayBuffer(out.byteLength);
    new Uint8Array(outBuf).set(out);

    post(
      {
        id,
        type: 'done',
        buffer: outBuf,
        originalSize,
        compressedSize: outBuf.byteLength,
        report: { before, after },
      },
      [outBuf],
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? `${err.message}\n${err.stack ?? ''}`
        : String(err);
    console.error('[worker] pipeline error:', message);
    post({ id, type: 'error', message });
  }
};

export {};
