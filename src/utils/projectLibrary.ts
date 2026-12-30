import type {
  AudioMixConfig,
  EditingPlan,
  TrackVisibilityMap,
  VideoRotation,
} from '../types/editor';
import type { ActiveCloudRef } from '../services/cloudWorkspaceService';
import {
  copyProjectMediaFiles,
  deleteProjectMediaFiles,
  migrateLegacyMediaToProject,
} from './mediaStorage';

const LEGACY_DRAFT_STORAGE_KEY = 'cutflow_studio_draft_v1';
const LIBRARY_INDEX_KEY = 'cutflow_projects_index_v1';
const PROJECT_DATA_PREFIX = 'cutflow_project_data_v1:';

export type ProjectDraftTab = 'projects' | 'studio' | 'timeline' | 'json';

export interface StoredProjectSnapshot {
  plan?: EditingPlan | null;
  activeTab?: ProjectDraftTab;
  aspectMode?: '16:9' | '9:16';
  videoRotation?: VideoRotation;
  selectedStyle?: string;
  transcript?: string;
  visualContext?: string;
  targetDuration?: number;
  directorNotes?: string;
  selectedSegmentId?: number | null;
  selectedClipId?: number | null;
  audioMix?: AudioMixConfig;
  trackVisibility?: Partial<TrackVisibilityMap>;
  sourceVideoName?: string;
  sharedVideoKey?: string;
  savedAt?: string;
}

export interface LocalProjectMeta {
  id: string;
  title: string;
  thumbnailDataUrl?: string;
  aspectMode: '16:9' | '9:16';
  durationSec: number;
  segmentCount: number;
  selectedStyle: string;
  sourceVideoName: string;
  bgmName: string;
  hasPlan: boolean;
  mediaSizeBytes: number;
  createdAt: string;
  updatedAt: string;
  trashedAt?: string | null;
  sharedVideoKey?: string;
  cloudRef?: ActiveCloudRef | null;
}

interface LibraryIndexData {
  version: 1;
  activeProjectId: string;
  projects: LocalProjectMeta[];
}

export function generateProjectId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `cf_${Date.now().toString(36)}_${rand}`;
}

function projectDataKey(projectId: string): string {
  return `${PROJECT_DATA_PREFIX}${projectId}`;
}

function readIndex(): LibraryIndexData | null {
  try {
    const raw = window.localStorage.getItem(LIBRARY_INDEX_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LibraryIndexData;
    if (!parsed || !Array.isArray(parsed.projects)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeIndex(data: LibraryIndexData): boolean {
  try {
    window.localStorage.setItem(LIBRARY_INDEX_KEY, JSON.stringify(data));
    return true;
  } catch {
    // If localStorage is near quota, retry without thumbnails on older trashed items
    try {
      const trimmed: LibraryIndexData = {
        ...data,
        projects: data.projects.map((p) =>
          p.trashedAt ? { ...p, thumbnailDataUrl: undefined } : p
        ),
      };
      window.localStorage.setItem(LIBRARY_INDEX_KEY, JSON.stringify(trimmed));
      return true;
    } catch {
      return false;
    }
  }
}

function writeProjectData(projectId: string, snapshot: StoredProjectSnapshot): boolean {
  try {
    window.localStorage.setItem(projectDataKey(projectId), JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

function readProjectData(projectId: string): StoredProjectSnapshot | null {
  try {
    const raw = window.localStorage.getItem(projectDataKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredProjectSnapshot;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function deriveProjectTitle(
  snapshot: StoredProjectSnapshot,
  fallback = 'Proyek Baru'
): string {
  const summary = snapshot.plan?.video_summary?.trim();
  if (summary) return summary.slice(0, 60);
  const srcName = snapshot.sourceVideoName?.trim();
  if (srcName) return srcName.replace(/\.[^/.]+$/, '').slice(0, 60);
  return fallback;
}

function buildMetaFromSnapshot(
  id: string,
  snapshot: StoredProjectSnapshot,
  existing?: Partial<LocalProjectMeta>
): LocalProjectMeta {
  const nowIso = new Date().toISOString();
  const hasPlan = Boolean(snapshot.plan && snapshot.plan.segments?.length >= 0);
  const rawDur =
    snapshot.plan?.total_duration_sec ??
    (typeof snapshot.targetDuration === 'number' ? snapshot.targetDuration : 0);
  const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
  const segmentCount = snapshot.plan?.segments?.length ?? 0;

  return {
    id,
    title: existing?.title || deriveProjectTitle(snapshot, 'Proyek Tanpa Judul'),
    thumbnailDataUrl: existing?.thumbnailDataUrl,
    aspectMode: snapshot.aspectMode ?? snapshot.plan?.aspect_mode ?? existing?.aspectMode ?? '16:9',
    durationSec,
    segmentCount,
    selectedStyle: snapshot.selectedStyle || existing?.selectedStyle || 'viral_retention',
    sourceVideoName:
      snapshot.sourceVideoName !== undefined
        ? snapshot.sourceVideoName
        : existing?.sourceVideoName || '',
    bgmName:
      snapshot.audioMix?.bgmName !== undefined
        ? snapshot.audioMix.bgmName || ''
        : existing?.bgmName || '',
    hasPlan,
    mediaSizeBytes: existing?.mediaSizeBytes ?? 0,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
    trashedAt: existing?.trashedAt ?? null,
    ...(snapshot.sharedVideoKey ?? existing?.sharedVideoKey
      ? { sharedVideoKey: snapshot.sharedVideoKey ?? existing?.sharedVideoKey }
      : {}),
    cloudRef: existing?.cloudRef ?? null,
  };
}

/**
 * Ensures the multi-project library index exists and migrates any legacy single-slot draft
 * (`cutflow_studio_draft_v1`) and its IndexedDB media seamlessly on first boot.
 */
export function ensureLibraryMigrated(): {
  activeProjectId: string;
  projects: LocalProjectMeta[];
  migratedFromLegacy: boolean;
} {
  const existing = readIndex();
  if (existing && existing.projects.length > 0) {
    const activeExists = existing.projects.some(
      (p) => p.id === existing.activeProjectId && !p.trashedAt
    );
    if (!activeExists) {
      const firstActive = existing.projects.find((p) => !p.trashedAt);
      if (firstActive) {
        const next: LibraryIndexData = {
          ...existing,
          activeProjectId: firstActive.id,
        };
        writeIndex(next);
        return {
          activeProjectId: firstActive.id,
          projects: next.projects,
          migratedFromLegacy: false,
        };
      }
      // All projects are in trash; create a fresh active workspace project
      const freshId = generateProjectId();
      const freshMeta = buildMetaFromSnapshot(
        freshId,
        { aspectMode: '16:9', selectedStyle: 'viral_retention' },
        { title: 'Proyek Baru' }
      );
      writeProjectData(freshId, { savedAt: freshMeta.createdAt });
      const next: LibraryIndexData = {
        version: 1,
        activeProjectId: freshId,
        projects: [freshMeta, ...existing.projects],
      };
      writeIndex(next);
      return {
        activeProjectId: freshId,
        projects: next.projects,
        migratedFromLegacy: false,
      };
    }
    return {
      activeProjectId: existing.activeProjectId,
      projects: existing.projects,
      migratedFromLegacy: false,
    };
  }

  // First boot with multi-project library: migrate legacy draft if present
  let legacySnapshot: StoredProjectSnapshot | null = null;
  try {
    const rawLegacy = window.localStorage.getItem(LEGACY_DRAFT_STORAGE_KEY);
    if (rawLegacy) {
      const parsed = JSON.parse(rawLegacy) as StoredProjectSnapshot;
      if (parsed && typeof parsed === 'object') {
        legacySnapshot = parsed;
      }
    }
  } catch {
    legacySnapshot = null;
  }

  const firstId = generateProjectId();
  const baseSnapshot: StoredProjectSnapshot = legacySnapshot ?? {
    aspectMode: '16:9',
    selectedStyle: 'viral_retention',
    savedAt: new Date().toISOString(),
  };

  const title = legacySnapshot
    ? deriveProjectTitle(legacySnapshot, 'Draf Sebelumnya')
    : 'Proyek Pertama';

  const firstMeta = buildMetaFromSnapshot(firstId, baseSnapshot, {
    title,
    createdAt: legacySnapshot?.savedAt || new Date().toISOString(),
  });

  writeProjectData(firstId, baseSnapshot);
  writeIndex({
    version: 1,
    activeProjectId: firstId,
    projects: [firstMeta],
  });

  // Migrate legacy IndexedDB media keys (main_video, bgm_audio, broll:*) in background
  pendingLegacyMigration = migrateLegacyMediaToProject(firstId)
    .then((bytes) => {
      if (bytes > 0) {
        updateProjectMediaSize(firstId, bytes);
      }
    })
    .finally(() => {
      pendingLegacyMigration = null;
    });

  return {
    activeProjectId: firstId,
    projects: [firstMeta],
    migratedFromLegacy: Boolean(legacySnapshot),
  };
}

let pendingLegacyMigration: Promise<void> | null = null;

export async function waitForLegacyMigration(): Promise<void> {
  if (pendingLegacyMigration) {
    await pendingLegacyMigration;
  }
}

export function listLibraryProjects(): LocalProjectMeta[] {
  const idx = readIndex();
  return idx ? idx.projects : [];
}

export function getActiveProjectId(): string | null {
  return readIndex()?.activeProjectId ?? null;
}

export function setActiveProjectId(projectId: string): void {
  const idx = readIndex();
  if (!idx) return;
  writeIndex({ ...idx, activeProjectId: projectId });
}

export function loadProjectSnapshot(projectId: string): StoredProjectSnapshot {
  return readProjectData(projectId) ?? {};
}

export function saveProjectSnapshot(
  projectId: string,
  snapshot: StoredProjectSnapshot,
  metaOverrides?: Partial<Pick<LocalProjectMeta, 'title' | 'cloudRef' | 'sourceVideoName' | 'mediaSizeBytes'>>
): LocalProjectMeta | null {
  const nowIso = new Date().toISOString();
  const prevSnap = !snapshot.sharedVideoKey ? readProjectData(projectId) : null;
  const resolvedSharedVideoKey = snapshot.sharedVideoKey ?? prevSnap?.sharedVideoKey;
  const fullSnapshot: StoredProjectSnapshot = {
    ...snapshot,
    ...(resolvedSharedVideoKey ? { sharedVideoKey: resolvedSharedVideoKey } : {}),
    savedAt: nowIso,
  };
  writeProjectData(projectId, fullSnapshot);

  const idx = readIndex();
  if (!idx) return null;

  const existing = idx.projects.find((p) => p.id === projectId);
  if (!existing) return null;

  // Auto-update default title only if user hasn't explicitly given a custom title
  const isDefaultTitle =
    existing.title === 'Proyek Baru' ||
    existing.title === 'Proyek Pertama' ||
    existing.title === 'Proyek Tanpa Judul';
  const nextTitle =
    metaOverrides?.title ??
    (isDefaultTitle
      ? deriveProjectTitle(fullSnapshot, existing.title)
      : existing.title);

  const updatedMeta = buildMetaFromSnapshot(projectId, fullSnapshot, {
    ...existing,
    ...metaOverrides,
    title: nextTitle,
    sourceVideoName:
      metaOverrides?.sourceVideoName !== undefined
        ? metaOverrides.sourceVideoName
        : fullSnapshot.sourceVideoName ?? existing.sourceVideoName,
    cloudRef:
      metaOverrides?.cloudRef !== undefined ? metaOverrides.cloudRef : existing.cloudRef,
    mediaSizeBytes:
      metaOverrides?.mediaSizeBytes !== undefined
        ? metaOverrides.mediaSizeBytes
        : existing.mediaSizeBytes,
  });

  const nextProjects = idx.projects.map((p) => (p.id === projectId ? updatedMeta : p));
  writeIndex({ ...idx, projects: nextProjects });
  return updatedMeta;
}

export function createLibraryProject(
  title?: string,
  initialSnapshot?: StoredProjectSnapshot,
  cloudRef?: ActiveCloudRef | null
): { meta: LocalProjectMeta; projects: LocalProjectMeta[] } {
  const id = generateProjectId();
  const nowIso = new Date().toISOString();
  const snapshot: StoredProjectSnapshot = {
    aspectMode: initialSnapshot?.aspectMode ?? '16:9',
    videoRotation: initialSnapshot?.videoRotation ?? 0,
    selectedStyle: initialSnapshot?.selectedStyle ?? 'viral_retention',
    transcript: initialSnapshot?.transcript ?? '',
    visualContext: initialSnapshot?.visualContext ?? '',
    directorNotes: initialSnapshot?.directorNotes ?? '',
    targetDuration: initialSnapshot?.targetDuration ?? 45,
    plan: initialSnapshot?.plan ?? null,
    audioMix: initialSnapshot?.audioMix,
    trackVisibility: initialSnapshot?.trackVisibility,
    sourceVideoName: initialSnapshot?.sourceVideoName ?? '',
    ...(initialSnapshot?.sharedVideoKey ? { sharedVideoKey: initialSnapshot.sharedVideoKey } : {}),
    savedAt: nowIso,
  };

  const finalTitle =
    title?.trim() || deriveProjectTitle(snapshot, 'Proyek Baru');

  const meta = buildMetaFromSnapshot(id, snapshot, {
    title: finalTitle,
    createdAt: nowIso,
    cloudRef: cloudRef ?? null,
  });

  writeProjectData(id, snapshot);

  const idx = readIndex();
  const nextProjects = [meta, ...(idx?.projects ?? [])];
  writeIndex({
    version: 1,
    activeProjectId: id,
    projects: nextProjects,
  });

  return { meta, projects: nextProjects };
}

export function renameLibraryProject(
  projectId: string,
  nextTitle: string
): LocalProjectMeta[] {
  const cleaned = nextTitle.trim().slice(0, 80);
  if (!cleaned) return listLibraryProjects();
  const idx = readIndex();
  if (!idx) return [];
  const nextProjects = idx.projects.map((p) =>
    p.id === projectId
      ? {
          ...p,
          title: cleaned,
          cloudRef: p.cloudRef ? { ...p.cloudRef, title: cleaned } : p.cloudRef,
          updatedAt: new Date().toISOString(),
        }
      : p
  );
  writeIndex({ ...idx, projects: nextProjects });
  return nextProjects;
}

export function updateProjectThumbnail(
  projectId: string,
  thumbnailDataUrl: string
): LocalProjectMeta[] {
  const idx = readIndex();
  if (!idx) return [];
  const nextProjects = idx.projects.map((p) =>
    p.id === projectId ? { ...p, thumbnailDataUrl } : p
  );
  writeIndex({ ...idx, projects: nextProjects });
  return nextProjects;
}

export function updateProjectCloudRef(
  projectId: string,
  cloudRef: ActiveCloudRef | null
): LocalProjectMeta[] {
  const idx = readIndex();
  if (!idx) return [];
  const nextProjects = idx.projects.map((p) =>
    p.id === projectId ? { ...p, cloudRef, updatedAt: new Date().toISOString() } : p
  );
  writeIndex({ ...idx, projects: nextProjects });
  return nextProjects;
}

export function updateProjectMediaSize(
  projectId: string,
  mediaSizeBytes: number
): LocalProjectMeta[] {
  const idx = readIndex();
  if (!idx) return [];
  const nextProjects = idx.projects.map((p) =>
    p.id === projectId ? { ...p, mediaSizeBytes } : p
  );
  writeIndex({ ...idx, projects: nextProjects });
  return nextProjects;
}

export function syncAllProjectMediaSizes(
  sizesByProjectId: Record<string, number>
): LocalProjectMeta[] {
  const idx = readIndex();
  if (!idx) return [];
  let changed = false;
  const nextProjects = idx.projects.map((p) => {
    const nextSize = sizesByProjectId[p.id] ?? 0;
    if (p.mediaSizeBytes !== nextSize) {
      changed = true;
      return { ...p, mediaSizeBytes: nextSize };
    }
    return p;
  });
  if (changed) {
    writeIndex({ ...idx, projects: nextProjects });
  }
  return nextProjects;
}

function buildCopyTitle(baseTitle: string, existingTitles: Set<string>): string {
  const stripped = baseTitle.replace(/-copy(\s*\(\d+\))?$/i, '').trim() || 'Proyek';
  const candidate = `${stripped}-copy`;
  if (!existingTitles.has(candidate.toLowerCase())) return candidate;
  for (let i = 2; i < 100; i++) {
    const numbered = `${stripped}-copy (${i})`;
    if (!existingTitles.has(numbered.toLowerCase())) return numbered;
  }
  return `${stripped}-${Date.now().toString(36).slice(-3)}`;
}

/**
 * Duplicates a local project (snapshot + IndexedDB media) with a brand-new ID.
 * Deliberately detaches `cloudRef` so editing the duplicate never overwrites the original cloud doc.
 */
export async function duplicateLibraryProject(
  sourceProjectId: string
): Promise<{ copyMeta: LocalProjectMeta; projects: LocalProjectMeta[] } | null> {
  const idx = readIndex();
  if (!idx) return null;
  const sourceMeta = idx.projects.find((p) => p.id === sourceProjectId);
  if (!sourceMeta) return null;

  const sourceSnapshot = loadProjectSnapshot(sourceProjectId);
  const newId = generateProjectId();
  const nowIso = new Date().toISOString();
  const existingTitles = new Set(idx.projects.map((p) => p.title.toLowerCase()));
  const copyTitle = buildCopyTitle(sourceMeta.title, existingTitles);

  const copiedSnapshot: StoredProjectSnapshot = JSON.parse(
    JSON.stringify({ ...sourceSnapshot, savedAt: nowIso })
  ) as StoredProjectSnapshot;
  writeProjectData(newId, copiedSnapshot);

  const copyMeta: LocalProjectMeta = {
    ...sourceMeta,
    id: newId,
    title: copyTitle,
    createdAt: nowIso,
    updatedAt: nowIso,
    trashedAt: null,
    cloudRef: null, // Never link duplicate to original cloud project
  };

  const nextProjects = [copyMeta, ...idx.projects];
  writeIndex({ ...idx, projects: nextProjects });

  // Copy local media blobs independently in IndexedDB
  const copiedBytes = await copyProjectMediaFiles(sourceProjectId, newId);
  if (copiedBytes !== copyMeta.mediaSizeBytes) {
    const withSize = updateProjectMediaSize(newId, copiedBytes);
    const updated = withSize.find((p) => p.id === newId) ?? copyMeta;
    return { copyMeta: updated, projects: withSize };
  }

  return { copyMeta, projects: nextProjects };
}

export function moveProjectToTrash(projectId: string): LocalProjectMeta[] {
  const idx = readIndex();
  if (!idx) return [];
  const nowIso = new Date().toISOString();
  const nextProjects = idx.projects.map((p) =>
    p.id === projectId ? { ...p, trashedAt: nowIso } : p
  );
  writeIndex({ ...idx, projects: nextProjects });
  return nextProjects;
}

export function restoreProjectFromTrash(projectId: string): LocalProjectMeta[] {
  const idx = readIndex();
  if (!idx) return [];
  const nextProjects = idx.projects.map((p) =>
    p.id === projectId ? { ...p, trashedAt: null, updatedAt: new Date().toISOString() } : p
  );
  writeIndex({ ...idx, projects: nextProjects });
  return nextProjects;
}

export async function permanentlyDeleteProject(projectId: string): Promise<LocalProjectMeta[]> {
  const idx = readIndex();
  if (!idx) return [];
  try {
    window.localStorage.removeItem(projectDataKey(projectId));
  } catch {
    // ignore
  }
  await deleteProjectMediaFiles(projectId);
  const nextProjects = idx.projects.filter((p) => p.id !== projectId);
  const nextActiveId =
    idx.activeProjectId === projectId
      ? nextProjects.find((p) => !p.trashedAt)?.id ?? ''
      : idx.activeProjectId;
  writeIndex({
    version: 1,
    activeProjectId: nextActiveId,
    projects: nextProjects,
  });
  return nextProjects;
}

export async function emptyTrashProjects(): Promise<LocalProjectMeta[]> {
  const idx = readIndex();
  if (!idx) return [];
  const trashed = idx.projects.filter((p) => Boolean(p.trashedAt));
  for (const p of trashed) {
    try {
      window.localStorage.removeItem(projectDataKey(p.id));
    } catch {
      // ignore
    }
    await deleteProjectMediaFiles(p.id);
  }
  const remaining = idx.projects.filter((p) => !p.trashedAt);
  const nextActiveId = remaining.some((p) => p.id === idx.activeProjectId)
    ? idx.activeProjectId
    : remaining[0]?.id ?? '';
  writeIndex({
    version: 1,
    activeProjectId: nextActiveId,
    projects: remaining,
  });
  return remaining;
}

export function formatProjectSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatProjectDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${String(h).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatRelativeTimeId(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'baru saja';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} mnt lalu`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} jam lalu`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} hari lalu`;
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}
