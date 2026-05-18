// Replicate client that goes through the local Vite proxy at /api/replicate
// (api.replicate.com does not send CORS headers for browser origins).
// Token still lives in localStorage and is forwarded by the proxy.

const HUNYUAN_MODEL = 'tencent/hunyuan-3d-3.1';
const PROXY_BASE = '/api/replicate';

export interface GenerateOptions {
  token: string;
  prompt?: string;
  imageDataUri?: string;
  faceCount?: number;
  onStatus?: (status: string) => void;
  signal?: AbortSignal;
}

export interface GenerateResult {
  glbUrl: string;
  predictionId: string;
}

interface ReplicatePrediction {
  id: string;
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  output?: unknown;
  error?: string;
}

function extractGlbUrl(output: unknown): string | null {
  if (typeof output === 'string') return output;
  if (Array.isArray(output)) {
    const match = output.find(
      (x): x is string => typeof x === 'string' && x.includes('.glb'),
    );
    return match ?? (typeof output[0] === 'string' ? output[0] : null);
  }
  if (output && typeof output === 'object') {
    const o = output as Record<string, unknown>;
    for (const k of ['mesh', 'glb', 'model']) {
      if (typeof o[k] === 'string') return o[k] as string;
    }
    for (const v of Object.values(o)) {
      if (typeof v === 'string' && v.includes('.glb')) return v;
    }
  }
  return null;
}

export async function generateModel(
  opts: GenerateOptions,
): Promise<GenerateResult> {
  if (!opts.token) throw new Error('Missing Replicate token. Set it in Settings.');
  if (!opts.prompt && !opts.imageDataUri) {
    throw new Error('Provide a prompt or a reference image.');
  }

  opts.onStatus?.('Submitting...');
  const input: Record<string, unknown> = {
    face_count: Math.max(40000, opts.faceCount ?? 40000),
  };
  if (opts.prompt) input.prompt = opts.prompt;
  if (opts.imageDataUri) input.image = opts.imageDataUri;

  const authHeader = { Authorization: `Token ${opts.token}` };

  // Use the model-slug endpoint so we don't need to look up a version hash.
  const createResp = await fetch(
    `${PROXY_BASE}/v1/models/${HUNYUAN_MODEL}/predictions`,
    {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input }),
      signal: opts.signal,
    },
  );

  if (!createResp.ok) {
    const text = await createResp.text();
    throw new Error(`Replicate create failed (${createResp.status}): ${text}`);
  }
  const created = (await createResp.json()) as ReplicatePrediction;
  const predictionId = created.id;

  const start = Date.now();
  const timeoutMs = 10 * 60 * 1000;
  let status = created.status;
  let output = created.output;
  let error = created.error;

  while (true) {
    if (opts.signal?.aborted) throw new Error('Cancelled');
    if (Date.now() - start > timeoutMs) {
      throw new Error('Generation timed out after 10 minutes');
    }

    const elapsedSec = Math.round((Date.now() - start) / 1000);
    opts.onStatus?.(
      `${status} · ${Math.floor(elapsedSec / 60)}m${String(elapsedSec % 60).padStart(2, '0')}s`,
    );

    if (status === 'succeeded') {
      const url = extractGlbUrl(output);
      if (!url) throw new Error('Generation succeeded but no GLB URL in output.');
      return { glbUrl: url, predictionId };
    }
    if (status === 'failed' || status === 'canceled') {
      throw new Error(error ?? `Generation ${status}`);
    }

    await new Promise((r) => setTimeout(r, 5000));
    const getResp = await fetch(`${PROXY_BASE}/v1/predictions/${predictionId}`, {
      headers: authHeader,
      signal: opts.signal,
    });
    if (!getResp.ok) {
      throw new Error(`Replicate poll failed (${getResp.status})`);
    }
    const next = (await getResp.json()) as ReplicatePrediction;
    status = next.status;
    output = next.output;
    error = next.error;
  }
}

export async function fetchGlb(url: string): Promise<ArrayBuffer> {
  // Replicate delivery URLs (replicate.delivery, pbxt.replicate.delivery) DO send
  // permissive CORS for downloads, so this works browser-direct.
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to fetch GLB: ${resp.status}`);
  return await resp.arrayBuffer();
}
