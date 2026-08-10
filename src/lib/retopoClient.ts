// Quad-retopology via the studio remesh service (native AutoRemesher behind
// Tailscale Funnel). Geometry only: materials, UVs and animations are not
// carried over — the point is clean low-poly topology from dense scans /
// AI-generated meshes.

const REMESH_ENDPOINT = 'https://ilans.tail83e37f.ts.net/remesh';

export interface RetopoResult {
  buffer: ArrayBuffer;
  /** Structure-view GLB: surface + true quad edges (no triangulation diagonals). */
  wireBuffer: ArrayBuffer;
  quads: number;
  nonQuads: number;
  vertices: number;
  serverSeconds: number;
  inputTriangles: number;
}

type WorkerMsg =
  | { id: string; type: 'obj'; obj: string; triangles: number; vertices: number; scale: number }
  | { id: string; type: 'glb'; buffer: ArrayBuffer; wireBuffer: ArrayBuffer }
  | { id: string; type: 'wire'; buffer: ArrayBuffer }
  | { id: string; type: 'error'; message: string };

function runWorkerOp<T extends WorkerMsg['type']>(
  msg: Record<string, unknown>,
  want: T,
  transfer: Transferable[] = [],
): Promise<Extract<WorkerMsg, { type: T }>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./compressor.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (e: MessageEvent<WorkerMsg>) => {
      if (e.data.id !== msg.id) return;
      if (e.data.type === 'error') {
        worker.terminate();
        reject(new Error(e.data.message));
      } else if (e.data.type === want) {
        worker.terminate();
        resolve(e.data as Extract<WorkerMsg, { type: T }>);
      }
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error((event as ErrorEvent).message || 'worker error'));
    };
    worker.postMessage(msg, transfer);
  });
}

async function gzipText(text: string): Promise<ArrayBuffer | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(stream).arrayBuffer();
}

/** Triangle-edge structure view for any GLB (used by the eye toggle). */
export async function wireframeForGlb(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const copy = buffer.slice(0);
  const res = await runWorkerOp({ op: 'wireframe', id: 'wire', buffer: copy }, 'wire', [copy]);
  return res.buffer;
}

export async function checkRetopoHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${REMESH_ENDPOINT}/health`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return false;
    const json = (await res.json()) as { ok?: boolean };
    return !!json.ok;
  } catch {
    return false;
  }
}

export async function retopoGlb(
  buffer: ArrayBuffer,
  targetQuads: number,
  onStatus?: (s: string) => void,
): Promise<RetopoResult> {
  onStatus?.('Extracting geometry...');
  const copy = buffer.slice(0);
  const objRes = await runWorkerOp({ op: 'glbToObj', id: 'toObj', buffer: copy }, 'obj', [copy]);

  onStatus?.(`Remeshing ${Math.round(objRes.triangles / 1000)}k tris on the studio server...`);
  // gzip the OBJ (~4x smaller) — the funnel uplink is the slow hop. Signaled
  // via ?gz=1 instead of Content-Encoding: text/plain stays CORS-safelisted
  // (no preflight) and proxies don't mangle the body.
  const gz = await gzipText(objRes.obj);
  const resp = await fetch(
    `${REMESH_ENDPOINT}?targetQuads=${targetQuads}${gz ? '&gz=1' : ''}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: gz ?? objRes.obj,
    },
  );
  if (!resp.ok) {
    let message = `Remesh service error (${resp.status})`;
    try {
      const json = (await resp.json()) as { error?: string };
      if (json.error) message = json.error;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(message);
  }
  const remeshedObj = await resp.text();
  const quads = Number(resp.headers.get('X-Quads') ?? 0);
  const nonQuads = Number(resp.headers.get('X-Non-Quads') ?? 0);
  const vertices = Number(resp.headers.get('X-Vertices') ?? 0);
  const serverSeconds = Number(resp.headers.get('X-Seconds') ?? 0);

  onStatus?.('Rebuilding GLB...');
  const glbRes = await runWorkerOp(
    { op: 'objToGlb', id: 'toGlb', obj: remeshedObj, scale: objRes.scale },
    'glb',
  );

  return {
    buffer: glbRes.buffer,
    wireBuffer: glbRes.wireBuffer,
    quads,
    nonQuads,
    vertices,
    serverSeconds,
    inputTriangles: objRes.triangles,
  };
}
