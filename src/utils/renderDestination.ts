const HANDLES_DB_NAME = 'cutflow_handles_db_v1';
const HANDLES_DB_VERSION = 1;
const HANDLES_STORE_NAME = 'handles';
const RENDER_DIR_KEY = 'render_output_dir';

export type DirectoryPermissionState = 'granted' | 'prompt' | 'denied';

export interface WritableFileStreamLike {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
}

export interface FileHandleLike {
  name: string;
  createWritable: () => Promise<WritableFileStreamLike>;
}

export interface DirectoryHandleLike {
  kind: 'directory';
  name: string;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<DirectoryPermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<DirectoryPermissionState>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FileHandleLike>;
}

interface PickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<DirectoryHandleLike>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileHandleLike>;
}

export type PickDirectoryResult =
  | { status: 'selected'; handle: DirectoryHandleLike; name: string }
  | { status: 'cancelled' }
  | { status: 'unsupported'; message: string }
  | { status: 'blocked'; message: string }
  | { status: 'error'; message: string };

export type SaveToDirectoryResult =
  | { ok: true; filename: string; folderName: string }
  | { ok: false; reason: 'permission_denied' | 'error'; message: string };

export type SaveFilePickerResult =
  | { status: 'saved'; filename: string }
  | { status: 'cancelled' }
  | { status: 'unsupported' | 'blocked' | 'error'; message: string };

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openHandlesDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(HANDLES_DB_NAME, HANDLES_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HANDLES_STORE_NAME)) {
          db.createObjectStore(HANDLES_STORE_NAME);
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

export function supportsDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

export function supportsSaveFilePicker(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as PickerWindow).showSaveFilePicker === 'function';
}

export async function queryDirectoryWritePermission(
  handle: DirectoryHandleLike
): Promise<DirectoryPermissionState> {
  try {
    if (typeof handle.queryPermission === 'function') {
      return await handle.queryPermission({ mode: 'readwrite' });
    }
    return 'granted';
  } catch {
    return 'prompt';
  }
}

export async function requestDirectoryWritePermission(
  handle: DirectoryHandleLike
): Promise<DirectoryPermissionState> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return 'granted';
    }
    if (typeof handle.requestPermission === 'function') {
      return await handle.requestPermission({ mode: 'readwrite' });
    }
    return 'granted';
  } catch {
    return 'denied';
  }
}

export async function saveRenderDirectoryHandle(handle: DirectoryHandleLike): Promise<boolean> {
  const db = await openHandlesDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLES_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLES_STORE_NAME).put(handle, RENDER_DIR_KEY);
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

export async function loadSavedRenderDirectory(): Promise<{
  handle: DirectoryHandleLike;
  name: string;
  permission: DirectoryPermissionState;
} | null> {
  if (!supportsDirectoryPicker()) return null;
  const db = await openHandlesDb();
  if (!db) return null;
  const handle = await new Promise<DirectoryHandleLike | null>((resolve) => {
    try {
      const tx = db.transaction(HANDLES_STORE_NAME, 'readonly');
      const req = tx.objectStore(HANDLES_STORE_NAME).get(RENDER_DIR_KEY);
      req.onsuccess = () => {
        const val = req.result as DirectoryHandleLike | undefined;
        db.close();
        if (val && val.kind === 'directory' && typeof val.getFileHandle === 'function') {
          resolve(val);
        } else {
          resolve(null);
        }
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
  if (!handle) return null;
  const permission = await queryDirectoryWritePermission(handle);
  return { handle, name: handle.name || 'Folder Pilihan', permission };
}

export async function clearSavedRenderDirectory(): Promise<void> {
  const db = await openHandlesDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLES_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLES_STORE_NAME).delete(RENDER_DIR_KEY);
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

export async function pickRenderDirectory(): Promise<PickDirectoryResult> {
  if (!supportsDirectoryPicker()) {
    return {
      status: 'unsupported',
      message:
        'Browser ini belum mendukung pemilihan folder otomatis. Gunakan Chrome/Edge desktop atau aktifkan opsi "Tanya lokasi simpan setiap file" di pengaturan browser.',
    };
  }
  const win = window as PickerWindow;
  try {
    const handle = await win.showDirectoryPicker!({
      id: 'cutflow-render-output',
      mode: 'readwrite',
      startIn: 'videos',
    });
    await saveRenderDirectoryHandle(handle);
    return {
      status: 'selected',
      handle,
      name: handle.name || 'Folder Pilihan',
    };
  } catch (err: unknown) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'AbortError') {
      return { status: 'cancelled' };
    }
    if (name === 'SecurityError' || name === 'NotAllowedError') {
      return {
        status: 'blocked',
        message:
          'Akses pemilihan folder diblokir oleh iframe/pratinjau atau izin browser. Buka CutFlow di tab browser sendiri (Chrome/Edge) untuk memilih folder langsung, atau gunakan unduhan standar.',
      };
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Gagal memilih folder tujuan.',
    };
  }
}

export async function saveBlobToDirectory(
  handle: DirectoryHandleLike,
  filename: string,
  blob: Blob
): Promise<SaveToDirectoryResult> {
  const permission = await requestDirectoryWritePermission(handle);
  if (permission !== 'granted') {
    return {
      ok: false,
      reason: 'permission_denied',
      message: `Izin menulis ke folder "${handle.name}" belum diberikan.`,
    };
  }
  try {
    const fileHandle = await handle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return { ok: true, filename, folderName: handle.name };
  } catch (err: unknown) {
    return {
      ok: false,
      reason: 'error',
      message:
        err instanceof Error
          ? `Gagal menyimpan ke folder "${handle.name}": ${err.message}`
          : `Gagal menyimpan ke folder "${handle.name}".`,
    };
  }
}

export async function saveBlobWithFilePicker(
  suggestedName: string,
  blob: Blob,
  mimeType: string,
  extension: string
): Promise<SaveFilePickerResult> {
  if (!supportsSaveFilePicker()) {
    return {
      status: 'unsupported',
      message: 'Browser ini belum mendukung dialog "Simpan Sebagai".',
    };
  }
  const win = window as PickerWindow;
  const cleanExt = extension.startsWith('.') ? extension : `.${extension}`;
  const cleanMime = (mimeType || 'video/webm').split(';')[0].trim() || 'video/webm';
  try {
    const fileHandle = await win.showSaveFilePicker!({
      suggestedName,
      types: [
        {
          description: `Video (${cleanExt})`,
          accept: {
            [cleanMime]: [cleanExt],
          },
        },
      ],
    });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return { status: 'saved', filename: fileHandle.name || suggestedName };
  } catch (err: unknown) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'AbortError') return { status: 'cancelled' };
    if (name === 'SecurityError' || name === 'NotAllowedError') {
      return {
        status: 'blocked',
        message: 'Dialog Simpan Sebagai diblokir di mode iframe; beralih ke unduhan browser.',
      };
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Gagal menyimpan file.',
    };
  }
}

export function buildRenderFilename(
  style: string | undefined,
  aspectMode: '16:9' | '9:16',
  extension: string,
  includeTimestamp = false
): string {
  const safeStyle = (style || 'edited').replace(/[^a-z0-9_-]/gi, '-');
  const safeAspect = aspectMode.replace(':', 'x');
  const cleanExt = extension.replace(/^\./, '');
  if (!includeTimestamp) {
    return `cutflow-${safeStyle}-${safeAspect}.${cleanExt}`;
  }
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `cutflow-${safeStyle}-${safeAspect}-${stamp}.${cleanExt}`;
}
