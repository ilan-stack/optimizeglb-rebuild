import type { ModelReport } from './modelReport';

/** A finished compression run, persisted locally in IndexedDB. */
export interface HistoryEntry {
  id: string;
  name: string;
  date: number; // epoch ms
  presetName: string;
  originalSize: number;
  compressedSize: number;
  report?: { before: ModelReport; after: ModelReport };
  /** Compressed GLB. Omitted for very large results (metadata only). */
  blob?: Blob;
}

const DB_NAME = 'optimizeglb';
const STORE = 'history';
const MAX_ENTRIES = 60;
const MAX_TOTAL_BLOB_BYTES = 250 * 1024 * 1024; // evict oldest beyond this
const MAX_ENTRY_BLOB_BYTES = 80 * 1024 * 1024; // bigger results: metadata only

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('date', 'date');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB tx failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB tx aborted'));
  });
}

export async function addHistoryEntry(
  entry: Omit<HistoryEntry, 'blob'> & { buffer?: ArrayBuffer },
): Promise<void> {
  try {
    const db = await openDb();
    const record: HistoryEntry = {
      id: entry.id,
      name: entry.name,
      date: entry.date,
      presetName: entry.presetName,
      originalSize: entry.originalSize,
      compressedSize: entry.compressedSize,
      report: entry.report,
    };
    if (entry.buffer && entry.buffer.byteLength <= MAX_ENTRY_BLOB_BYTES) {
      record.blob = new Blob([entry.buffer], { type: 'model/gltf-binary' });
    }
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    await txDone(tx);
    await evict(db);
    db.close();
  } catch (err) {
    // History is best-effort — never block or fail a compression over it.
    console.warn('history save failed', err);
  }
}

async function evict(db: IDBDatabase): Promise<void> {
  const entries = await listFrom(db);
  // newest first; walk and drop what exceeds the caps
  let totalBlob = 0;
  const doomed: string[] = [];
  entries.forEach((e, i) => {
    totalBlob += e.blob?.size ?? 0;
    if (i >= MAX_ENTRIES || totalBlob > MAX_TOTAL_BLOB_BYTES) doomed.push(e.id);
  });
  if (!doomed.length) return;
  const tx = db.transaction(STORE, 'readwrite');
  for (const id of doomed) tx.objectStore(STORE).delete(id);
  await txDone(tx);
}

function listFrom(db: IDBDatabase): Promise<HistoryEntry[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => {
      const all = (req.result as HistoryEntry[]).sort((a, b) => b.date - a.date);
      resolve(all);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
  });
}

export async function listHistory(): Promise<HistoryEntry[]> {
  try {
    const db = await openDb();
    const entries = await listFrom(db);
    db.close();
    return entries;
  } catch (err) {
    console.warn('history read failed', err);
    return [];
  }
}

export async function deleteHistoryEntry(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(id);
  await txDone(tx);
  db.close();
}

export async function clearHistory(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).clear();
  await txDone(tx);
  db.close();
}
