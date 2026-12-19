import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type {
  AudioMixConfig,
  EditingPlan,
  TrackVisibilityMap,
  VideoRotation,
} from '../types/editor';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

export type ProjectScope = 'personal' | 'team';

export interface CloudMembership {
  teamId: string;
  teamName: string;
  role: 'owner' | 'editor';
  joinedAt: Date | null;
}

export interface CloudTeam {
  teamId: string;
  name: string;
  ownerId: string;
  joinCode: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface CloudTeamMember {
  uid: string;
  displayName: string;
  role: 'owner' | 'editor';
  joinedAt: Date | null;
}

export interface CloudProjectMeta {
  projectId: string;
  scope: ProjectScope;
  teamId?: string;
  title: string;
  ownerId: string;
  ownerName: string;
  aspectMode: '16:9' | '9:16';
  videoRotation: VideoRotation;
  selectedStyle: string;
  segmentCount: number;
  totalDurationSec: number;
  sourceVideoName: string;
  bgmName: string;
  version: number;
  lastEditedByUid: string;
  lastEditedByName: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface CloudProjectSnapshot {
  plan: EditingPlan | null;
  aspectMode: '16:9' | '9:16';
  videoRotation: VideoRotation;
  selectedStyle: string;
  transcript: string;
  visualContext: string;
  directorNotes: string;
  targetDuration: number;
  audioMix: AudioMixConfig;
  trackVisibility: TrackVisibilityMap;
  sourceVideoName: string;
  bgmName: string;
}

export interface CloudProjectLoaded {
  meta: CloudProjectMeta;
  snapshot: CloudProjectSnapshot;
}

export interface ActiveCloudRef {
  scope: ProjectScope;
  projectId: string;
  teamId?: string;
  title: string;
  version: number;
  teamName?: string;
}

export class CloudVersionConflictError extends Error {
  readonly serverVersion: number;
  readonly editedBy: string;

  constructor(serverVersion: number, editedBy: string) {
    super(
      `Proyek ini baru saja diperbarui oleh ${editedBy} (versi ${serverVersion}). Muat ulang versi terbaru agar perubahan tidak saling menimpa.`
    );
    this.name = 'CloudVersionConflictError';
    this.serverVersion = serverVersion;
    this.editedBy = editedBy;
  }
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;

function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function generateJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  for (let i = 0; i < 6; i++) {
    part += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `CF-${part}`;
}

function clampStr(value: string | null | undefined, maxLen: number, fallback = ''): string {
  const trimmed = (value ?? '').trim();
  const resolved = trimmed.length > 0 ? trimmed : fallback;
  return resolved.slice(0, maxLen);
}

function getSafeDisplayName(user: User): string {
  const raw = user.displayName || user.email?.split('@')[0] || 'Kreator CutFlow';
  return clampStr(raw, 80, 'Kreator CutFlow');
}

function toDate(val: unknown): Date | null {
  if (val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate();
  }
  return null;
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    });
    return out as T;
  }
  return value;
}

function computeTotalDurationSec(plan: EditingPlan | null): number {
  if (!plan || !Array.isArray(plan.segments) || plan.segments.length === 0) return 0;
  let maxEnd = 0;
  for (const s of plan.segments) {
    if (Number.isFinite(s.end_time) && s.end_time > maxEnd) maxEnd = s.end_time;
  }
  return Math.max(0, Math.min(36000, Number(maxEnd.toFixed(2))));
}

function normalizeRotation(rot: number): VideoRotation {
  if (rot === 90 || rot === 180 || rot === 270) return rot;
  return 0;
}

function metaCollectionPath(userId: string, scope: ProjectScope, teamId?: string): string {
  if (scope === 'team') {
    if (!teamId || !VALID_ID_RE.test(teamId)) throw new Error('ID ruang tim tidak valid.');
    return `teams/${teamId}/projects`;
  }
  return `users/${userId}/projects`;
}

function parseProjectMeta(
  id: string,
  data: Record<string, unknown>,
  scope: ProjectScope,
  teamId?: string
): CloudProjectMeta {
  return {
    projectId: id,
    scope,
    teamId,
    title: String(data.title || 'Proyek Tanpa Judul'),
    ownerId: String(data.ownerId || ''),
    ownerName: String(data.ownerName || 'Anggota'),
    aspectMode: data.aspectMode === '9:16' ? '9:16' : '16:9',
    videoRotation: normalizeRotation(Number(data.videoRotation)),
    selectedStyle: String(data.selectedStyle || 'viral_retention'),
    segmentCount: Number.isFinite(Number(data.segmentCount)) ? Number(data.segmentCount) : 0,
    totalDurationSec: Number.isFinite(Number(data.totalDurationSec))
      ? Number(data.totalDurationSec)
      : 0,
    sourceVideoName: String(data.sourceVideoName || ''),
    bgmName: String(data.bgmName || ''),
    version: Number.isFinite(Number(data.version)) ? Number(data.version) : 1,
    lastEditedByUid: String(data.lastEditedByUid || ''),
    lastEditedByName: String(data.lastEditedByName || 'Anggota'),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function buildMetaWriteFields(
  user: User,
  title: string,
  snapshot: CloudProjectSnapshot,
  version: number,
  ownerId: string,
  ownerName: string,
  isCreate: boolean
) {
  const safeTitle = clampStr(title, 120, 'Proyek CutFlow');
  const displayName = getSafeDisplayName(user);
  const segCount = snapshot.plan?.segments?.length ?? 0;
  return {
    title: safeTitle,
    ownerId,
    ownerName: clampStr(ownerName, 80, displayName),
    aspectMode: snapshot.aspectMode === '9:16' ? '9:16' : '16:9',
    videoRotation: normalizeRotation(snapshot.videoRotation),
    selectedStyle: clampStr(snapshot.selectedStyle, 60, 'viral_retention'),
    segmentCount: Math.max(0, Math.min(500, Math.floor(segCount))),
    totalDurationSec: computeTotalDurationSec(snapshot.plan),
    sourceVideoName: clampStr(snapshot.sourceVideoName, 200, ''),
    bgmName: clampStr(snapshot.bgmName, 200, ''),
    version,
    lastEditedByUid: user.uid,
    lastEditedByName: displayName,
    ...(isCreate ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  };
}

function buildStateWriteFields(
  user: User,
  projectId: string,
  snapshot: CloudProjectSnapshot,
  version: number
) {
  const cleanPlan = snapshot.plan ? stripUndefined(snapshot.plan) : null;
  const cleanAudioMix = stripUndefined({
    voiceVolume: Number.isFinite(snapshot.audioMix.voiceVolume) ? snapshot.audioMix.voiceVolume : 1,
    bgmVolume: Number.isFinite(snapshot.audioMix.bgmVolume) ? snapshot.audioMix.bgmVolume : 0.28,
    sfxVolume: Number.isFinite(snapshot.audioMix.sfxVolume) ? snapshot.audioMix.sfxVolume : 0.85,
    autoDucking: Boolean(snapshot.audioMix.autoDucking),
    bgmName: snapshot.audioMix.bgmName ?? null,
    bgmTiming: snapshot.audioMix.bgmTiming ?? null,
  });
  const cleanVis = stripUndefined({
    footage: Boolean(snapshot.trackVisibility.footage),
    caption: Boolean(snapshot.trackVisibility.caption),
    motion: Boolean(snapshot.trackVisibility.motion),
    broll: Boolean(snapshot.trackVisibility.broll),
    sfx: Boolean(snapshot.trackVisibility.sfx),
    bgm: Boolean(snapshot.trackVisibility.bgm),
  });
  const clampedTarget = Math.max(5, Math.min(3600, Math.round(snapshot.targetDuration || 45)));

  const statePayload = {
    projectId,
    plan: cleanPlan,
    transcript: (snapshot.transcript || '').slice(0, 120000),
    visualContext: (snapshot.visualContext || '').slice(0, 12000),
    directorNotes: (snapshot.directorNotes || '').slice(0, 12000),
    targetDuration: clampedTarget,
    audioMix: cleanAudioMix,
    trackVisibility: cleanVis,
    version,
    updatedByUid: user.uid,
    updatedAt: serverTimestamp(),
  };

  // Sanity guard against Firestore's 1 MiB document size cap
  const approxBytes = new Blob([
    JSON.stringify({ ...statePayload, updatedAt: 0 }),
  ]).size;
  if (approxBytes > 900_000) {
    throw new Error(
      'Ukuran data timeline terlalu besar untuk satu dokumen cloud (>900 KB). Ringkas transkrip atau hapus segmen yang tidak perlu.'
    );
  }

  return statePayload;
}

export async function ensureUserProfile(user: User): Promise<void> {
  if (!user.email) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const existing = await getDoc(ref);
    const displayName = getSafeDisplayName(user);
    const email = clampStr(user.email, 160);
    const photoUrl = clampStr(user.photoURL, 500);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        ...(photoUrl ? { photoUrl } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        ...(photoUrl ? { photoUrl } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserMemberships(userId: string): Promise<CloudMembership[]> {
  const path = `users/${userId}/memberships`;
  try {
    const q = query(collection(db, path), orderBy('joinedAt', 'desc'), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        teamId: String(data.teamId || d.id),
        teamName: String(data.teamName || 'Ruang Tim'),
        role: data.role === 'owner' ? 'owner' : 'editor',
        joinedAt: toDate(data.joinedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function removeStaleMembership(userId: string, teamId: string): Promise<void> {
  const path = `users/${userId}/memberships/${teamId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createTeamWorkspace(user: User, teamName: string): Promise<CloudTeam> {
  const cleanName = clampStr(teamName, 80);
  if (!cleanName) throw new Error('Nama ruang tim wajib diisi.');

  const teamId = makeSafeId('team');
  const joinCode = generateJoinCode();
  const displayName = getSafeDisplayName(user);
  const batch = writeBatch(db);

  batch.set(doc(db, 'teams', teamId), {
    name: cleanName,
    ownerId: user.uid,
    joinCode,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, `teams/${teamId}/members`, user.uid), {
    uid: user.uid,
    displayName,
    role: 'owner',
    joinedAt: serverTimestamp(),
  });
  batch.set(doc(db, `users/${user.uid}/memberships`, teamId), {
    teamId,
    teamName: cleanName,
    role: 'owner',
    joinedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'teamCodes', joinCode), {
    teamId,
    teamName: cleanName,
    ownerId: user.uid,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      teamId,
      name: cleanName,
      ownerId: user.uid,
      joinCode,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `teams/${teamId}`);
  }
}

export async function joinTeamByCode(user: User, rawCode: string): Promise<CloudMembership> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (code.length < 6 || code.length > 20) {
    throw new Error('Format kode gabung tidak valid (contoh: CF-AB12CD).');
  }

  let teamId = '';
  let teamName = '';
  try {
    const codeSnap = await getDoc(doc(db, 'teamCodes', code));
    if (!codeSnap.exists()) {
      throw new Error(`Kode gabung "${code}" tidak ditemukan.`);
    }
    const data = codeSnap.data();
    teamId = String(data.teamId || '');
    teamName = String(data.teamName || 'Ruang Tim');
  } catch (error) {
    if (error instanceof Error && error.message.includes('tidak ditemukan')) throw error;
    handleFirestoreError(error, OperationType.GET, `teamCodes/${code}`);
  }

  if (!teamId || !VALID_ID_RE.test(teamId)) {
    throw new Error('Data ruang tim tidak valid.');
  }

  // Already a member? Return cleanly without overwriting role
  try {
    const existingMember = await getDoc(doc(db, `teams/${teamId}/members`, user.uid));
    if (existingMember.exists()) {
      const mData = existingMember.data();
      return {
        teamId,
        teamName,
        role: mData.role === 'owner' ? 'owner' : 'editor',
        joinedAt: toDate(mData.joinedAt),
      };
    }
  } catch {
    // Expected permission denied for non-members; proceed to join batch
  }

  const displayName = getSafeDisplayName(user);
  const batch = writeBatch(db);
  batch.set(doc(db, `teams/${teamId}/members`, user.uid), {
    uid: user.uid,
    displayName,
    role: 'editor',
    joinCodeUsed: code,
    joinedAt: serverTimestamp(),
  });
  batch.set(doc(db, `users/${user.uid}/memberships`, teamId), {
    teamId,
    teamName: clampStr(teamName, 80, 'Ruang Tim'),
    role: 'editor',
    joinedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      teamId,
      teamName,
      role: 'editor',
      joinedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `teams/${teamId}/members/${user.uid}`);
  }
}

export async function getTeamDetails(teamId: string): Promise<CloudTeam | null> {
  const path = `teams/${teamId}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      teamId: snap.id,
      name: String(data.name || 'Ruang Tim'),
      ownerId: String(data.ownerId || ''),
      joinCode: String(data.joinCode || ''),
      createdAt: toDate(data.createdAt),
      updatedAt: toDate(data.updatedAt),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listTeamMembers(teamId: string): Promise<CloudTeamMember[]> {
  const path = `teams/${teamId}/members`;
  try {
    const q = query(collection(db, path), orderBy('joinedAt', 'asc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        displayName: String(data.displayName || 'Anggota'),
        role: data.role === 'owner' ? 'owner' : 'editor',
        joinedAt: toDate(data.joinedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function rotateTeamJoinCode(
  user: User,
  team: CloudTeam
): Promise<string> {
  const newCode = generateJoinCode();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'teamCodes', team.joinCode));
  batch.set(doc(db, 'teamCodes', newCode), {
    teamId: team.teamId,
    teamName: clampStr(team.name, 80, 'Ruang Tim'),
    ownerId: user.uid,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'teams', team.teamId), {
    joinCode: newCode,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    return newCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `teams/${team.teamId}`);
  }
}

export async function removeTeamMember(teamId: string, memberUid: string): Promise<void> {
  const path = `teams/${teamId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function leaveTeamWorkspace(userId: string, teamId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, `teams/${teamId}/members`, userId));
  batch.delete(doc(db, `users/${userId}/memberships`, teamId));
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `teams/${teamId}/members/${userId}`);
  }
}

export async function listProjects(
  userId: string,
  scope: ProjectScope,
  teamId?: string
): Promise<CloudProjectMeta[]> {
  const colPath = metaCollectionPath(userId, scope, teamId);
  try {
    const q = query(collection(db, colPath), orderBy('updatedAt', 'desc'), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      parseProjectMeta(d.id, d.data() as Record<string, unknown>, scope, teamId)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function createCloudProject(
  user: User,
  scope: ProjectScope,
  title: string,
  snapshot: CloudProjectSnapshot,
  teamId?: string
): Promise<CloudProjectMeta> {
  const colPath = metaCollectionPath(user.uid, scope, teamId);
  const projectId = makeSafeId('proj');
  const displayName = getSafeDisplayName(user);
  const metaRef = doc(db, colPath, projectId);
  const stateRef = doc(db, `${colPath}/${projectId}/data`, 'state');

  const metaPayload = buildMetaWriteFields(user, title, snapshot, 1, user.uid, displayName, true);
  const statePayload = buildStateWriteFields(user, projectId, snapshot, 1);

  const batch = writeBatch(db);
  batch.set(metaRef, metaPayload);
  batch.set(stateRef, statePayload);

  try {
    await batch.commit();
    return {
      projectId,
      scope,
      teamId,
      title: metaPayload.title,
      ownerId: user.uid,
      ownerName: metaPayload.ownerName,
      aspectMode: metaPayload.aspectMode === '9:16' ? '9:16' : '16:9',
      videoRotation: metaPayload.videoRotation,
      selectedStyle: metaPayload.selectedStyle,
      segmentCount: metaPayload.segmentCount,
      totalDurationSec: metaPayload.totalDurationSec,
      sourceVideoName: metaPayload.sourceVideoName,
      bgmName: metaPayload.bgmName,
      version: 1,
      lastEditedByUid: user.uid,
      lastEditedByName: displayName,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${colPath}/${projectId}`);
  }
}

export async function saveCloudProjectUpdate(
  user: User,
  ref: ActiveCloudRef,
  snapshot: CloudProjectSnapshot,
  options?: { forceReloadTitle?: string }
): Promise<CloudProjectMeta> {
  const colPath = metaCollectionPath(user.uid, ref.scope, ref.teamId);
  const metaRef = doc(db, colPath, ref.projectId);
  const stateRef = doc(db, `${colPath}/${ref.projectId}/data`, 'state');

  let existingMeta: Record<string, unknown>;
  try {
    const snap = await getDoc(metaRef);
    if (!snap.exists()) {
      throw new Error('Proyek ini sudah dihapus dari cloud.');
    }
    existingMeta = snap.data() as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Error && error.message.includes('sudah dihapus')) throw error;
    handleFirestoreError(error, OperationType.GET, `${colPath}/${ref.projectId}`);
  }

  const serverVersion = Number(existingMeta.version || 1);
  if (serverVersion !== ref.version) {
    throw new CloudVersionConflictError(
      serverVersion,
      String(existingMeta.lastEditedByName || 'anggota tim lain')
    );
  }

  const nextVersion = serverVersion + 1;
  const ownerId = String(existingMeta.ownerId || user.uid);
  const ownerName = String(existingMeta.ownerName || getSafeDisplayName(user));
  const title = options?.forceReloadTitle || ref.title || String(existingMeta.title || 'Proyek CutFlow');

  const metaUpdate = buildMetaWriteFields(
    user,
    title,
    snapshot,
    nextVersion,
    ownerId,
    ownerName,
    false
  );
  const stateUpdate = buildStateWriteFields(user, ref.projectId, snapshot, nextVersion);

  const batch = writeBatch(db);
  batch.update(metaRef, {
    title: metaUpdate.title,
    aspectMode: metaUpdate.aspectMode,
    videoRotation: metaUpdate.videoRotation,
    selectedStyle: metaUpdate.selectedStyle,
    segmentCount: metaUpdate.segmentCount,
    totalDurationSec: metaUpdate.totalDurationSec,
    sourceVideoName: metaUpdate.sourceVideoName,
    bgmName: metaUpdate.bgmName,
    version: nextVersion,
    lastEditedByUid: metaUpdate.lastEditedByUid,
    lastEditedByName: metaUpdate.lastEditedByName,
    updatedAt: serverTimestamp(),
  });
  batch.update(stateRef, {
    plan: stateUpdate.plan,
    transcript: stateUpdate.transcript,
    visualContext: stateUpdate.visualContext,
    directorNotes: stateUpdate.directorNotes,
    targetDuration: stateUpdate.targetDuration,
    audioMix: stateUpdate.audioMix,
    trackVisibility: stateUpdate.trackVisibility,
    version: nextVersion,
    updatedByUid: stateUpdate.updatedByUid,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      projectId: ref.projectId,
      scope: ref.scope,
      teamId: ref.teamId,
      title: metaUpdate.title,
      ownerId,
      ownerName,
      aspectMode: metaUpdate.aspectMode === '9:16' ? '9:16' : '16:9',
      videoRotation: metaUpdate.videoRotation,
      selectedStyle: metaUpdate.selectedStyle,
      segmentCount: metaUpdate.segmentCount,
      totalDurationSec: metaUpdate.totalDurationSec,
      sourceVideoName: metaUpdate.sourceVideoName,
      bgmName: metaUpdate.bgmName,
      version: nextVersion,
      lastEditedByUid: user.uid,
      lastEditedByName: getSafeDisplayName(user),
      createdAt: toDate(existingMeta.createdAt),
      updatedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${colPath}/${ref.projectId}`);
  }
}

export async function loadCloudProject(
  userId: string,
  scope: ProjectScope,
  projectId: string,
  teamId?: string
): Promise<CloudProjectLoaded> {
  const colPath = metaCollectionPath(userId, scope, teamId);
  const metaRef = doc(db, colPath, projectId);
  const stateRef = doc(db, `${colPath}/${projectId}/data`, 'state');

  try {
    const [metaSnap, stateSnap] = await Promise.all([getDoc(metaRef), getDoc(stateRef)]);
    if (!metaSnap.exists() || !stateSnap.exists()) {
      throw new Error('Data proyek tidak ditemukan di cloud.');
    }
    const meta = parseProjectMeta(
      metaSnap.id,
      metaSnap.data() as Record<string, unknown>,
      scope,
      teamId
    );
    const sData = stateSnap.data() as Record<string, unknown>;
    const rawPlan = sData.plan && typeof sData.plan === 'object' ? (sData.plan as EditingPlan) : null;
    const rawAudio = (sData.audioMix || {}) as Partial<AudioMixConfig>;
    const rawVis = (sData.trackVisibility || {}) as Partial<TrackVisibilityMap>;

    return {
      meta,
      snapshot: {
        plan: rawPlan,
        aspectMode: meta.aspectMode,
        videoRotation: meta.videoRotation,
        selectedStyle: meta.selectedStyle,
        transcript: String(sData.transcript || ''),
        visualContext: String(sData.visualContext || ''),
        directorNotes: String(sData.directorNotes || ''),
        targetDuration: Number.isFinite(Number(sData.targetDuration))
          ? Number(sData.targetDuration)
          : 45,
        audioMix: {
          voiceVolume: Number.isFinite(Number(rawAudio.voiceVolume)) ? Number(rawAudio.voiceVolume) : 1,
          bgmVolume: Number.isFinite(Number(rawAudio.bgmVolume)) ? Number(rawAudio.bgmVolume) : 0.28,
          sfxVolume: Number.isFinite(Number(rawAudio.sfxVolume)) ? Number(rawAudio.sfxVolume) : 0.85,
          autoDucking: rawAudio.autoDucking !== false,
          bgmName: rawAudio.bgmName ?? undefined,
          bgmTiming: rawAudio.bgmTiming ?? undefined,
        },
        trackVisibility: {
          footage: rawVis.footage !== false,
          caption: rawVis.caption !== false,
          motion: rawVis.motion !== false,
          broll: rawVis.broll !== false,
          sfx: rawVis.sfx !== false,
          bgm: rawVis.bgm !== false,
        },
        sourceVideoName: meta.sourceVideoName,
        bgmName: meta.bgmName,
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('tidak ditemukan')) throw error;
    handleFirestoreError(error, OperationType.GET, `${colPath}/${projectId}`);
  }
}

export async function deleteCloudProject(
  userId: string,
  scope: ProjectScope,
  projectId: string,
  teamId?: string
): Promise<void> {
  const colPath = metaCollectionPath(userId, scope, teamId);
  const batch = writeBatch(db);
  batch.delete(doc(db, `${colPath}/${projectId}/data`, 'state'));
  batch.delete(doc(db, colPath, projectId));
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${colPath}/${projectId}`);
  }
}
