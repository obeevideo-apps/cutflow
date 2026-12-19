const DB_NAME = 'cutflow_media_db_v1';
const DB_VERSION = 1;
const STORE_NAME = 'media';

interface StoredMediaRecord {
  blob: Blob;
  name: string;
  type: string;
  lastModified: number;
}

export const MAIN_VIDEO_KEY = 'main_video';
export const BGM_AUDIO_KEY = 'bgm_audio';
export const BROLL_KEY_PREFIX = 'broll:';

export function brollMediaKey(segmentId: number): string {
  return `${BROLL_KEY_PREFIX}${segmentId}`;
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openMediaDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function recordToFile(record: StoredMediaRecord | undefined | null): File | null {
  if (!record || !(record.blob instanceof Blob)) return null;
  try {
    return new File([record.blob], record.name || 'media', {
      type: record.type || record.blob.type || 'application/octet-stream',
      lastModified: record.lastModified || Date.now(),
    });
  } catch {
    return null;
  }
}

export async function saveMediaFile(key: string, file: File): Promise<boolean> {
  const db = await openMediaDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: StoredMediaRecord = {
        blob: file,
        name: file.name,
        type: file.type,
        lastModified: file.lastModified,
      };
      store.put(record, key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadMediaFile(key: string): Promise<File | null> {
  const db = await openMediaDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const file = recordToFile(req.result as StoredMediaRecord | undefined);
        db.close();
        resolve(file);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteMediaFile(key: string): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadAllBrollFiles(): Promise<Record<number, File>> {
  const db = await openMediaDb();
  if (!db) return {};
  return new Promise((resolve) => {
    const out: Record<number, File> = {};
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          db.close();
          resolve(out);
          return;
        }
        const key = String(cursor.key);
        if (key.startsWith(BROLL_KEY_PREFIX)) {
          const segId = Number(key.slice(BROLL_KEY_PREFIX.length));
          const file = recordToFile(cursor.value as StoredMediaRecord | undefined);
          if (Number.isFinite(segId) && file) {
            out[segId] = file;
          }
        }
        cursor.continue();
      };
      req.onerror = () => {
        db.close();
        resolve(out);
      };
    } catch {
      db.close();
      resolve(out);
    }
  });
}

export async function replaceAllBrollFiles(filesBySegmentId: Record<number, File>): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        const keys = (keysReq.result || []) as IDBValidKey[];
        for (const k of keys) {
          if (typeof k === 'string' && k.startsWith(BROLL_KEY_PREFIX)) {
            store.delete(k);
          }
        }
        Object.entries(filesBySegmentId).forEach(([segIdStr, file]) => {
          const record: StoredMediaRecord = {
            blob: file,
            name: file.name,
            type: file.type,
            lastModified: file.lastModified,
          };
          store.put(record, brollMediaKey(Number(segIdStr)));
        });
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearAllMediaFiles(): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
