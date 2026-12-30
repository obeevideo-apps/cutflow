const DB_NAME = 'cutflow_media_db_v1';
const DB_VERSION = 2;
const STORE_NAME = 'media';
const NARRATOR_STORE_NAME = 'narrator_clips';

export interface StoredNarratorClipRecord {
  key: string;
  projectId: string;
  segmentId: number;
  blob: Blob;
  provider: 'gemini' | 'edge' | 'elevenlabs';
  voiceId: string;
  durationSec: number;
  text: string;
  textHash: string;
  wordTimings?: Array<{ word: string; startSec: number; endSec: number }>;
  timingSource?: string;
  updatedAt: number;
}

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
        if (!db.objectStoreNames.contains(NARRATOR_STORE_NAME)) {
          const narratorStore = db.createObjectStore(NARRATOR_STORE_NAME, { keyPath: 'key' });
          narratorStore.createIndex('by_project', 'projectId', { unique: false });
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

// ============================================================
// Project-Scoped Media Storage (Multi-Project Library Support)
// ============================================================

const PROJECT_KEY_PREFIX = 'proj:';

export function projectKeyPrefix(projectId: string): string {
  return `${PROJECT_KEY_PREFIX}${projectId}:`;
}

export function projectMainVideoKey(projectId: string): string {
  return `${PROJECT_KEY_PREFIX}${projectId}:main_video`;
}

export function projectBgmKey(projectId: string): string {
  return `${PROJECT_KEY_PREFIX}${projectId}:bgm_audio`;
}

export function projectBrollKey(projectId: string, segmentId: number): string {
  return `${PROJECT_KEY_PREFIX}${projectId}:broll:${segmentId}`;
}

export async function loadProjectBrollFiles(projectId: string): Promise<Record<number, File>> {
  const db = await openMediaDb();
  if (!db) return {};
  const brollPrefix = `${PROJECT_KEY_PREFIX}${projectId}:broll:`;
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
        if (key.startsWith(brollPrefix)) {
          const segId = Number(key.slice(brollPrefix.length));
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

export async function replaceProjectBrollFiles(
  projectId: string,
  filesBySegmentId: Record<number, File>
): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  const brollPrefix = `${PROJECT_KEY_PREFIX}${projectId}:broll:`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        const keys = (keysReq.result || []) as IDBValidKey[];
        for (const k of keys) {
          if (typeof k === 'string' && k.startsWith(brollPrefix)) {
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
          store.put(record, projectBrollKey(projectId, Number(segIdStr)));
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

export async function copyProjectMediaFiles(
  sourceProjectId: string,
  targetProjectId: string
): Promise<number> {
  const db = await openMediaDb();
  if (!db) return 0;
  const srcPrefix = projectKeyPrefix(sourceProjectId);
  const dstPrefix = projectKeyPrefix(targetProjectId);
  return new Promise((resolve) => {
    let totalBytes = 0;
    try {
      const hasNarratorStore = db.objectStoreNames.contains(NARRATOR_STORE_NAME);
      const tx = db.transaction(
        hasNarratorStore ? [STORE_NAME, NARRATOR_STORE_NAME] : [STORE_NAME],
        'readwrite'
      );
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const key = String(cursor.key);
        if (key.startsWith(srcPrefix)) {
          const val = cursor.value as StoredMediaRecord | undefined;
          if (val && val.blob instanceof Blob) {
            const suffix = key.slice(srcPrefix.length);
            store.put(val, `${dstPrefix}${suffix}`);
            totalBytes += val.blob.size || 0;
          }
        }
        cursor.continue();
      };
      if (hasNarratorStore) {
        const nStore = tx.objectStore(NARRATOR_STORE_NAME);
        const idx = nStore.index('by_project');
        const nReq = idx.openCursor(IDBKeyRange.only(sourceProjectId));
        nReq.onsuccess = () => {
          const cursor = nReq.result;
          if (!cursor) return;
          const rec = cursor.value as StoredNarratorClipRecord | undefined;
          if (rec && rec.blob instanceof Blob) {
            nStore.put({
              ...rec,
              key: narratorClipKey(targetProjectId, rec.segmentId),
              projectId: targetProjectId,
            });
            totalBytes += rec.blob.size || 0;
          }
          cursor.continue();
        };
      }
      tx.oncomplete = () => {
        db.close();
        resolve(totalBytes);
      };
      tx.onerror = () => {
        db.close();
        resolve(0);
      };
    } catch {
      db.close();
      resolve(0);
    }
  });
}

export async function deleteProjectMediaFiles(projectId: string): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  const prefix = projectKeyPrefix(projectId);
  return new Promise((resolve) => {
    try {
      const hasNarratorStore = db.objectStoreNames.contains(NARRATOR_STORE_NAME);
      const tx = db.transaction(
        hasNarratorStore ? [STORE_NAME, NARRATOR_STORE_NAME] : [STORE_NAME],
        'readwrite'
      );
      const store = tx.objectStore(STORE_NAME);
      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        const keys = (keysReq.result || []) as IDBValidKey[];
        for (const k of keys) {
          if (typeof k === 'string' && k.startsWith(prefix)) {
            store.delete(k);
          }
        }
      };
      if (hasNarratorStore) {
        const nStore = tx.objectStore(NARRATOR_STORE_NAME);
        const idx = nStore.index('by_project');
        const nReq = idx.openCursor(IDBKeyRange.only(projectId));
        nReq.onsuccess = () => {
          const cursor = nReq.result;
          if (!cursor) return;
          cursor.delete();
          cursor.continue();
        };
      }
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

export async function getProjectMediaSizeBytes(projectId: string): Promise<number> {
  const db = await openMediaDb();
  if (!db) return 0;
  const prefix = projectKeyPrefix(projectId);
  return new Promise((resolve) => {
    let total = 0;
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          db.close();
          resolve(total);
          return;
        }
        const key = String(cursor.key);
        if (key.startsWith(prefix)) {
          const val = cursor.value as StoredMediaRecord | undefined;
          if (val && val.blob instanceof Blob) {
            total += val.blob.size || 0;
          }
        }
        cursor.continue();
      };
      req.onerror = () => {
        db.close();
        resolve(0);
      };
    } catch {
      db.close();
      resolve(0);
    }
  });
}

export async function getAllProjectMediaSizes(): Promise<Record<string, number>> {
  const db = await openMediaDb();
  if (!db) return {};
  return new Promise((resolve) => {
    const sizes: Record<string, number> = {};
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          db.close();
          resolve(sizes);
          return;
        }
        const key = String(cursor.key);
        if (key.startsWith(PROJECT_KEY_PREFIX)) {
          const rest = key.slice(PROJECT_KEY_PREFIX.length);
          const colonIdx = rest.indexOf(':');
          if (colonIdx > 0) {
            const projId = rest.slice(0, colonIdx);
            const val = cursor.value as StoredMediaRecord | undefined;
            if (val && val.blob instanceof Blob) {
              sizes[projId] = (sizes[projId] || 0) + (val.blob.size || 0);
            }
          }
        }
        cursor.continue();
      };
      req.onerror = () => {
        db.close();
        resolve(sizes);
      };
    } catch {
      db.close();
      resolve(sizes);
    }
  });
}

/**
 * One-time safe migration from legacy single-draft keys (main_video, bgm_audio, broll:*)
 * into project-scoped keys for the initial migrated project.
 */
export async function migrateLegacyMediaToProject(projectId: string): Promise<number> {
  const db = await openMediaDb();
  if (!db) return 0;
  return new Promise((resolve) => {
    let migratedBytes = 0;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const key = String(cursor.key);
        const val = cursor.value as StoredMediaRecord | undefined;
        if (val && val.blob instanceof Blob) {
          if (key === MAIN_VIDEO_KEY) {
            store.put(val, projectMainVideoKey(projectId));
            store.delete(key);
            migratedBytes += val.blob.size || 0;
          } else if (key === BGM_AUDIO_KEY) {
            store.put(val, projectBgmKey(projectId));
            store.delete(key);
            migratedBytes += val.blob.size || 0;
          } else if (key.startsWith(BROLL_KEY_PREFIX)) {
            const segIdStr = key.slice(BROLL_KEY_PREFIX.length);
            const segId = Number(segIdStr);
            if (Number.isFinite(segId)) {
              store.put(val, projectBrollKey(projectId, segId));
              store.delete(key);
              migratedBytes += val.blob.size || 0;
            }
          }
        }
        cursor.continue();
      };
      tx.oncomplete = () => {
        db.close();
        resolve(migratedBytes);
      };
      tx.onerror = () => {
        db.close();
        resolve(0);
      };
    } catch {
      db.close();
      resolve(0);
    }
  });
}

// ============================================================
// Local-Only Persistent Narrator VO Clips (Never Synced to Cloud)
// ============================================================

export function narratorClipKey(projectId: string, segmentId: number): string {
  return `${projectId}::${segmentId}`;
}

export async function saveNarratorClipToDb(
  projectId: string,
  clip: Omit<StoredNarratorClipRecord, 'key' | 'projectId' | 'updatedAt'>
): Promise<boolean> {
  if (!projectId) return false;
  const db = await openMediaDb();
  if (!db) return false;
  if (!db.objectStoreNames.contains(NARRATOR_STORE_NAME)) {
    db.close();
    return false;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(NARRATOR_STORE_NAME, 'readwrite');
      const store = tx.objectStore(NARRATOR_STORE_NAME);
      const record: StoredNarratorClipRecord = {
        key: narratorClipKey(projectId, clip.segmentId),
        projectId,
        segmentId: clip.segmentId,
        blob: clip.blob,
        provider: clip.provider,
        voiceId: clip.voiceId,
        durationSec: clip.durationSec,
        text: clip.text,
        textHash: clip.textHash,
        wordTimings: clip.wordTimings,
        timingSource: clip.timingSource,
        updatedAt: Date.now(),
      };
      store.put(record);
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

export async function loadProjectNarratorClipsFromDb(
  projectId: string
): Promise<StoredNarratorClipRecord[]> {
  if (!projectId) return [];
  const db = await openMediaDb();
  if (!db) return [];
  if (!db.objectStoreNames.contains(NARRATOR_STORE_NAME)) {
    db.close();
    return [];
  }
  return new Promise((resolve) => {
    const out: StoredNarratorClipRecord[] = [];
    try {
      const tx = db.transaction(NARRATOR_STORE_NAME, 'readonly');
      const store = tx.objectStore(NARRATOR_STORE_NAME);
      const idx = store.index('by_project');
      const req = idx.openCursor(IDBKeyRange.only(projectId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          db.close();
          resolve(out);
          return;
        }
        const rec = cursor.value as StoredNarratorClipRecord | undefined;
        if (rec && rec.blob instanceof Blob && Number.isFinite(rec.segmentId)) {
          out.push(rec);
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

export async function deleteNarratorClipFromDb(
  projectId: string,
  segmentId: number
): Promise<void> {
  if (!projectId) return;
  const db = await openMediaDb();
  if (!db) return;
  if (!db.objectStoreNames.contains(NARRATOR_STORE_NAME)) {
    db.close();
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(NARRATOR_STORE_NAME, 'readwrite');
      tx.objectStore(NARRATOR_STORE_NAME).delete(narratorClipKey(projectId, segmentId));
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

export async function deleteProjectNarratorClipsFromDb(projectId: string): Promise<void> {
  if (!projectId) return;
  const db = await openMediaDb();
  if (!db) return;
  if (!db.objectStoreNames.contains(NARRATOR_STORE_NAME)) {
    db.close();
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(NARRATOR_STORE_NAME, 'readwrite');
      const store = tx.objectStore(NARRATOR_STORE_NAME);
      const idx = store.index('by_project');
      const req = idx.openCursor(IDBKeyRange.only(projectId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        cursor.delete();
        cursor.continue();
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

export async function pruneOrphanNarratorClipsFromDb(
  projectId: string,
  validSegmentIds: number[]
): Promise<void> {
  if (!projectId) return;
  const db = await openMediaDb();
  if (!db) return;
  if (!db.objectStoreNames.contains(NARRATOR_STORE_NAME)) {
    db.close();
    return;
  }
  const validSet = new Set(validSegmentIds);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(NARRATOR_STORE_NAME, 'readwrite');
      const store = tx.objectStore(NARRATOR_STORE_NAME);
      const idx = store.index('by_project');
      const req = idx.openCursor(IDBKeyRange.only(projectId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const rec = cursor.value as StoredNarratorClipRecord | undefined;
        if (rec && !validSet.has(rec.segmentId)) {
          cursor.delete();
        }
        cursor.continue();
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

export type CharacterRefAngle = 'front' | 'left' | 'right';

export const CHARACTER_REF_PREFIX = 'character:';

export function characterRefPhotoKey(characterId: string, angle: CharacterRefAngle): string {
  return `${CHARACTER_REF_PREFIX}${characterId}:${angle}`;
}

export async function saveCharacterRefPhoto(
  characterId: string,
  angle: CharacterRefAngle,
  file: File
): Promise<boolean> {
  if (!characterId) return false;
  return saveMediaFile(characterRefPhotoKey(characterId, angle), file);
}

export async function loadCharacterRefPhotos(
  characterId: string
): Promise<Partial<Record<CharacterRefAngle, File>>> {
  if (!characterId) return {};
  const angles: CharacterRefAngle[] = ['front', 'left', 'right'];
  const entries = await Promise.all(
    angles.map(async (angle) => [angle, await loadMediaFile(characterRefPhotoKey(characterId, angle))] as const)
  );
  const out: Partial<Record<CharacterRefAngle, File>> = {};
  for (const [angle, file] of entries) {
    if (file) out[angle] = file;
  }
  return out;
}

export async function deleteCharacterRefPhoto(
  characterId: string,
  angle: CharacterRefAngle
): Promise<void> {
  if (!characterId) return;
  await deleteMediaFile(characterRefPhotoKey(characterId, angle));
}

export async function deleteAllCharacterRefPhotos(characterId: string): Promise<void> {
  if (!characterId) return;
  await Promise.all([
    deleteMediaFile(characterRefPhotoKey(characterId, 'front')),
    deleteMediaFile(characterRefPhotoKey(characterId, 'left')),
    deleteMediaFile(characterRefPhotoKey(characterId, 'right')),
  ]);
}

export const CLIPPER_SOURCE_PREFIX = 'clipper_source:';

export function clipperSourceKey(sourceId: string): string {
  return `${CLIPPER_SOURCE_PREFIX}${sourceId}`;
}

export async function saveClipperSourceVideo(sourceId: string, file: File): Promise<boolean> {
  if (!sourceId) return false;
  return saveMediaFile(clipperSourceKey(sourceId), file);
}

