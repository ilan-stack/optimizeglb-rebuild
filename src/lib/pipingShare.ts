// Desktop side of the model-viewer-style mobile share flow.
// Pushes the GLB + editor state JSON to ppng.io under a random id; the
// viewer page (view.html on the same origin) fetches them with the same id.
//
// ppng.io is a piping relay — each PUT completes only once a matching GET
// arrives. After that, the channel is freed. To allow the phone to refresh
// or re-scan, we re-PUT in a loop until the session is aborted.
import type { EditorState } from './editorState';

const PIPING_BASE = 'https://ppng.io';

export interface MobileShareSession {
  id: string;
  viewerUrl: string;
  abort: () => void;
  onConsumed?: () => void;
}

function randomId(): string {
  if (crypto?.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

export function startMobileShare(
  glbBuffer: ArrayBuffer,
  state: EditorState,
  fileName: string,
  onConsumed?: () => void,
): MobileShareSession {
  const id = randomId();
  const viewerUrl = `${window.location.origin}/view.html?id=${id}`;
  const controller = new AbortController();
  const payload = JSON.stringify({ state, fileName });

  // One push round = a PUT on each of the two paths. Both resolve when the
  // viewer page issues its two GETs. Loop indefinitely so refreshing the
  // mobile view works.
  (async () => {
    let consumed = false;
    while (!controller.signal.aborted) {
      try {
        const modelPromise = fetch(`${PIPING_BASE}/optimizeglb-${id}-model`, {
          method: 'PUT',
          body: glbBuffer,
          signal: controller.signal,
          headers: { 'Content-Type': 'model/gltf-binary' },
        });
        const configPromise = fetch(`${PIPING_BASE}/optimizeglb-${id}-config`, {
          method: 'PUT',
          body: payload,
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
        });
        await Promise.all([modelPromise, configPromise]);
        if (!consumed) {
          consumed = true;
          onConsumed?.();
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        // Transient relay error — back off briefly then retry.
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  })();

  return {
    id,
    viewerUrl,
    abort: () => controller.abort(),
    onConsumed,
  };
}
