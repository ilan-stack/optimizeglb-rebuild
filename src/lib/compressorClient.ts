import type { PresetConfig } from './presets';

export interface CompressResult {
  buffer: ArrayBuffer;
  originalSize: number;
  compressedSize: number;
  stats: Record<string, number>;
}

export function compressGlb(
  id: string,
  buffer: ArrayBuffer,
  preset: PresetConfig,
  onProgress?: (step: string) => void,
): Promise<CompressResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('./compressor.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onmessage = (e: MessageEvent) => {
      const msg = e.data;
      if (msg.id !== id) return;
      if (msg.type === 'progress') {
        onProgress?.(msg.step);
      } else if (msg.type === 'done') {
        worker.terminate();
        resolve({
          buffer: msg.buffer,
          originalSize: msg.originalSize,
          compressedSize: msg.compressedSize,
          stats: msg.stats,
        });
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.message));
      }
    };
    worker.onerror = (event) => {
      worker.terminate();
      const e = event as ErrorEvent;
      const msg = e.message || `${e.filename ?? ''}:${e.lineno ?? '?'} worker error`;
      console.error('[worker error]', msg, e);
      reject(new Error(msg));
    };
    worker.onmessageerror = (e) => {
      console.error('[worker messageerror]', e);
      worker.terminate();
      reject(new Error('Worker messageerror'));
    };
    // Send a fresh copy so the caller can keep the original around for preview.
    const copy = buffer.slice(0);
    worker.postMessage({ id, buffer: copy, preset }, [copy]);
  });
}
