import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  Copy,
  Check,
  FolderPlus,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Trash2,
  UserMinus,
  Users,
  X,
  ArrowRightLeft,
  Save,
  Loader2,
  Film,
} from 'lucide-react';
import {
  createCloudProject,
  createTeamWorkspace,
  deleteCloudProject,
  getTeamDetails,
  joinTeamByCode,
  leaveTeamWorkspace,
  listProjects,
  listTeamMembers,
  listUserMemberships,
  loadCloudProject,
  removeStaleMembership,
  removeTeamMember,
  rotateTeamJoinCode,
  saveCloudProjectUpdate,
  type ActiveCloudRef,
  type CloudMembership,
  type CloudProjectLoaded,
  type CloudProjectMeta,
  type CloudProjectSnapshot,
  type CloudTeam,
  type CloudTeamMember,
} from '../services/cloudWorkspaceService';

interface CloudWorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  activeCloudRef: ActiveCloudRef | null;
  getCurrentSnapshot: () => CloudProjectSnapshot;
  onProjectLoaded: (loaded: CloudProjectLoaded, teamName?: string) => void;
  onActiveRefChange: (next: ActiveCloudRef | null) => void;
  defaultProjectTitle: string;
}

function formatShortDate(date: Date | null): string {
  if (!date) return 'baru saja';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDur(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0s';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function parseFriendlyError(err: unknown): string {
  if (err instanceof Error) {
    if (err.message.startsWith('{')) {
      try {
        const parsed = JSON.parse(err.message) as { error?: string };
        if (parsed.error?.includes('permission') || parsed.error?.includes('insufficient')) {
          return 'Akses ditolak oleh aturan keamanan cloud. Pastikan akun sudah terverifikasi dan Anda adalah anggota tim yang aktif.';
        }
        if (parsed.error) return parsed.error;
      } catch {
        // Fallback to raw message
      }
    }
    return err.message;
  }
  return 'Terjadi kendala saat menghubungi cloud.';
}

export function CloudWorkspaceModal({
  open,
  onClose,
  user,
  authReady,
  authBusy,
  authError,
  onSignIn,
  onSignOut,
  activeCloudRef,
  getCurrentSnapshot,
  onProjectLoaded,
  onActiveRefChange,
  defaultProjectTitle,
}: CloudWorkspaceModalProps) {
  const [tab, setTab] = useState<'personal' | 'team'>('personal');
  const [personalProjects, setPersonalProjects] = useState<CloudProjectMeta[]>([]);
  const [memberships, setMemberships] = useState<CloudMembership[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [selectedTeam, setSelectedTeam] = useState<CloudTeam | null>(null);
  const [teamMembers, setTeamMembers] = useState<CloudTeamMember[]>([]);
  const [teamProjects, setTeamProjects] = useState<CloudProjectMeta[]>([]);
  const [showMembers, setShowMembers] = useState(false);

  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [teamActionMode, setTeamActionMode] = useState<'none' | 'create' | 'join'>('none');
  const [copiedCode, setCopiedCode] = useState(false);

  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copyToTeamModalProj, setCopyToTeamModalProj] = useState<CloudProjectMeta | null>(null);

  useEffect(() => {
    if (open) {
      setNewProjectTitle((prev) => prev || defaultProjectTitle);
      setNotice(null);
      setConfirmDeleteId(null);
      setCopyToTeamModalProj(null);
    }
  }, [open, defaultProjectTitle]);

  const loadPersonalAndMemberships = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [projs, mems] = await Promise.all([
        listProjects(user.uid, 'personal'),
        listUserMemberships(user.uid),
      ]);
      setPersonalProjects(projs);
      setMemberships(mems);
      setSelectedTeamId((prev) => {
        if (prev && mems.some((m) => m.teamId === prev)) return prev;
        return mems[0]?.teamId ?? '';
      });
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setLoading(false);
    }
  }, [user]);

  const loadActiveTeam = useCallback(
    async (teamId: string) => {
      if (!user || !teamId) {
        setSelectedTeam(null);
        setTeamMembers([]);
        setTeamProjects([]);
        return;
      }
      setLoading(true);
      try {
        const team = await getTeamDetails(teamId);
        if (!team) {
          // Membership was revoked or team deleted: clean up stale local index entry
          await removeStaleMembership(user.uid, teamId).catch(() => {});
          setMemberships((prev) => prev.filter((m) => m.teamId !== teamId));
          setSelectedTeamId('');
          setSelectedTeam(null);
          setTeamMembers([]);
          setTeamProjects([]);
          setNotice({
            tone: 'info',
            text: 'Anda tidak lagi terdaftar di ruang tim tersebut.',
          });
          return;
        }
        const [members, projs] = await Promise.all([
          listTeamMembers(teamId),
          listProjects(user.uid, 'team', teamId),
        ]);
        setSelectedTeam(team);
        setTeamMembers(members);
        setTeamProjects(projs);
      } catch (err) {
        setNotice({ tone: 'error', text: parseFriendlyError(err) });
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (open && user) {
      loadPersonalAndMemberships();
    }
  }, [open, user, loadPersonalAndMemberships]);

  useEffect(() => {
    if (open && user && tab === 'team' && selectedTeamId) {
      loadActiveTeam(selectedTeamId);
    }
  }, [open, user, tab, selectedTeamId, loadActiveTeam]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isTeamOwner = Boolean(user && selectedTeam && selectedTeam.ownerId === user.uid);
  const currentMembership = memberships.find((m) => m.teamId === selectedTeamId);

  const handleSaveNewProject = async (scope: 'personal' | 'team') => {
    if (!user) return;
    if (scope === 'team' && !selectedTeamId) {
      setNotice({ tone: 'error', text: 'Pilih atau buat ruang tim terlebih dahulu.' });
      return;
    }
    const title = (newProjectTitle || defaultProjectTitle || 'Proyek CutFlow').trim();
    setBusyId('save_new');
    setNotice(null);
    try {
      const snapshot = getCurrentSnapshot();
      const created = await createCloudProject(
        user,
        scope,
        title,
        snapshot,
        scope === 'team' ? selectedTeamId : undefined
      );
      onActiveRefChange({
        scope,
        projectId: created.projectId,
        teamId: scope === 'team' ? selectedTeamId : undefined,
        teamName: scope === 'team' ? selectedTeam?.name : undefined,
        title: created.title,
        version: created.version,
      });
      if (scope === 'personal') {
        setPersonalProjects((prev) => [created, ...prev]);
      } else {
        setTeamProjects((prev) => [created, ...prev]);
      }
      setNotice({
        tone: 'success',
        text: `Proyek "${created.title}" berhasil disimpan ke ${
          scope === 'team' ? `tim "${selectedTeam?.name || 'Tim'}"` : 'Cloud Pribadi'
        }.`,
      });
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateActiveProject = async () => {
    if (!user || !activeCloudRef) return;
    setBusyId('save_update');
    setNotice(null);
    try {
      const snapshot = getCurrentSnapshot();
      const updated = await saveCloudProjectUpdate(user, activeCloudRef, snapshot);
      onActiveRefChange({
        ...activeCloudRef,
        title: updated.title,
        version: updated.version,
      });
      if (updated.scope === 'personal') {
        setPersonalProjects((prev) =>
          prev.map((p) => (p.projectId === updated.projectId ? updated : p))
        );
      } else if (updated.teamId === selectedTeamId) {
        setTeamProjects((prev) =>
          prev.map((p) => (p.projectId === updated.projectId ? updated : p))
        );
      }
      setNotice({
        tone: 'success',
        text: `Perubahan disimpan (v${updated.version}).`,
      });
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenProject = async (meta: CloudProjectMeta) => {
    if (!user) return;
    setBusyId(`open_${meta.projectId}`);
    setNotice(null);
    try {
      const loaded = await loadCloudProject(user.uid, meta.scope, meta.projectId, meta.teamId);
      const teamLabel = meta.scope === 'team' ? selectedTeam?.name : undefined;
      onProjectLoaded(loaded, teamLabel);
      onClose();
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProject = async (meta: CloudProjectMeta) => {
    if (!user) return;
    setBusyId(`del_${meta.projectId}`);
    setNotice(null);
    try {
      await deleteCloudProject(user.uid, meta.scope, meta.projectId, meta.teamId);
      if (meta.scope === 'personal') {
        setPersonalProjects((prev) => prev.filter((p) => p.projectId !== meta.projectId));
      } else {
        setTeamProjects((prev) => prev.filter((p) => p.projectId !== meta.projectId));
      }
      if (
        activeCloudRef &&
        activeCloudRef.projectId === meta.projectId &&
        activeCloudRef.scope === meta.scope &&
        activeCloudRef.teamId === meta.teamId
      ) {
        onActiveRefChange(null);
      }
      setConfirmDeleteId(null);
      setNotice({ tone: 'info', text: `Proyek "${meta.title}" dihapus dari cloud.` });
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicateToTeam = async (meta: CloudProjectMeta, targetTeamId: string) => {
    if (!user) return;
    setBusyId(`copy_${meta.projectId}`);
    setNotice(null);
    try {
      const loaded = await loadCloudProject(user.uid, meta.scope, meta.projectId, meta.teamId);
      const targetMembership = memberships.find((m) => m.teamId === targetTeamId);
      await createCloudProject(user, 'team', loaded.meta.title, loaded.snapshot, targetTeamId);
      setCopyToTeamModalProj(null);
      setNotice({
        tone: 'success',
        text: `Proyek "${loaded.meta.title}" disalin ke tim "${targetMembership?.teamName || 'Tim'}".`,
      });
      if (selectedTeamId === targetTeamId) {
        loadActiveTeam(targetTeamId);
      }
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateTeam = async () => {
    if (!user || !newTeamName.trim()) return;
    setBusyId('create_team');
    setNotice(null);
    try {
      const team = await createTeamWorkspace(user, newTeamName.trim());
      const mem: CloudMembership = {
        teamId: team.teamId,
        teamName: team.name,
        role: 'owner',
        joinedAt: new Date(),
      };
      setMemberships((prev) => [mem, ...prev]);
      setSelectedTeamId(team.teamId);
      setSelectedTeam(team);
      setTeamMembers([
        {
          uid: user.uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'Pemilik',
          role: 'owner',
          joinedAt: new Date(),
        },
      ]);
      setTeamProjects([]);
      setNewTeamName('');
      setTeamActionMode('none');
      setNotice({
        tone: 'success',
        text: `Ruang tim "${team.name}" dibuat! Bagikan kode ${team.joinCode} ke tim Anda.`,
      });
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleJoinTeam = async () => {
    if (!user || !joinCodeInput.trim()) return;
    setBusyId('join_team');
    setNotice(null);
    try {
      const mem = await joinTeamByCode(user, joinCodeInput);
      setMemberships((prev) =>
        prev.some((m) => m.teamId === mem.teamId) ? prev : [mem, ...prev]
      );
      setSelectedTeamId(mem.teamId);
      setJoinCodeInput('');
      setTeamActionMode('none');
      setNotice({
        tone: 'success',
        text: `Berhasil bergabung ke ruang tim "${mem.teamName}".`,
      });
      await loadActiveTeam(mem.teamId);
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleRotateCode = async () => {
    if (!user || !selectedTeam) return;
    setBusyId('rotate_code');
    setNotice(null);
    try {
      const nextCode = await rotateTeamJoinCode(user, selectedTeam);
      setSelectedTeam((prev) => (prev ? { ...prev, joinCode: nextCode } : prev));
      setNotice({ tone: 'info', text: `Kode gabung diperbarui menjadi ${nextCode}.` });
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyCode = () => {
    if (!selectedTeam?.joinCode) return;
    navigator.clipboard?.writeText(selectedTeam.joinCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleRemoveMember = async (member: CloudTeamMember) => {
    if (!selectedTeam) return;
    setBusyId(`rm_${member.uid}`);
    try {
      await removeTeamMember(selectedTeam.teamId, member.uid);
      setTeamMembers((prev) => prev.filter((m) => m.uid !== member.uid));
      setNotice({ tone: 'info', text: `${member.displayName} dikeluarkan dari tim.` });
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleLeaveTeam = async () => {
    if (!user || !selectedTeam) return;
    setBusyId('leave_team');
    try {
      await leaveTeamWorkspace(user.uid, selectedTeam.teamId);
      const remaining = memberships.filter((m) => m.teamId !== selectedTeam.teamId);
      setMemberships(remaining);
      setSelectedTeamId(remaining[0]?.teamId ?? '');
      if (activeCloudRef?.teamId === selectedTeam.teamId) {
        onActiveRefChange(null);
      }
      setNotice({ tone: 'info', text: `Anda keluar dari tim "${selectedTeam.name}".` });
    } catch (err) {
      setNotice({ tone: 'error', text: parseFriendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const renderProjectRow = (proj: CloudProjectMeta) => {
    const isActive =
      activeCloudRef?.projectId === proj.projectId &&
      activeCloudRef?.scope === proj.scope &&
      activeCloudRef?.teamId === proj.teamId;
    const canDelete =
      proj.scope === 'personal' ||
      proj.ownerId === user?.uid ||
      isTeamOwner;
    const isConfirming = confirmDeleteId === `${proj.scope}:${proj.projectId}`;

    return (
      <div
        key={`${proj.scope}:${proj.projectId}`}
        className={`rounded-lg border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors ${
          isActive
            ? 'border-[#EA580C]/70 bg-[#EA580C]/10'
            : 'border-[#1F2735] bg-[#0B0E14] hover:border-[#334155]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-white truncate">{proj.title}</span>
            <span className="text-[10px] font-mono text-[#94A3B8] shrink-0">
              v{proj.version}
            </span>
            {isActive && (
              <span className="text-[10px] font-medium text-[#FDBA74] shrink-0">Aktif</span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#64748B]">
            <span>{proj.aspectMode}</span>
            <span>·</span>
            <span>{proj.segmentCount} segmen</span>
            <span>·</span>
            <span>{formatDur(proj.totalDurationSec)}</span>
            <span>·</span>
            <span>
              {proj.scope === 'team' ? `oleh ${proj.lastEditedByName} · ` : ''}
              {formatShortDate(proj.updatedAt)}
            </span>
          </div>
          {proj.sourceVideoName && (
            <div className="mt-1 flex items-center gap-1 text-[10px] text-[#94A3B8] truncate">
              <Film className="w-3 h-3 text-[#64748B] shrink-0" />
              <span className="truncate">Footage: {proj.sourceVideoName}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => handleOpenProject(proj)}
            className="px-2.5 py-1 rounded-md bg-[#1D2534] hover:bg-[#EA580C] text-[11px] font-medium text-white transition-colors cursor-pointer disabled:opacity-45"
          >
            {busyId === `open_${proj.projectId}` ? 'Membuka...' : 'Buka'}
          </button>

          {proj.scope === 'personal' && memberships.length > 0 && (
            <button
              type="button"
              title="Salin proyek ini ke ruang tim"
              disabled={busyId !== null}
              onClick={() => setCopyToTeamModalProj(proj)}
              className="p-1.5 rounded-md border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-[#94A3B8] hover:text-white transition-colors cursor-pointer disabled:opacity-45"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
            </button>
          )}

          {canDelete && (
            isConfirming ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => handleDeleteProject(proj)}
                  className="px-2 py-1 rounded bg-[#DC2626] hover:bg-[#EF4444] text-[10px] font-semibold text-white cursor-pointer"
                >
                  Hapus
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-1.5 py-1 rounded border border-[#334155] text-[10px] text-[#CBD5E1] cursor-pointer"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                title="Hapus proyek dari cloud"
                onClick={() => setConfirmDeleteId(`${proj.scope}:${proj.projectId}`)}
                className="p-1.5 rounded-md border border-[#242E3F] bg-[#11161F] hover:border-[#7F1D1D] text-[#94A3B8] hover:text-[#FCA5A5] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-[#242E3F] bg-[#11161F] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#1F2735] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cloud className="w-4 h-4 text-[#EA580C] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">Cloud &amp; Ruang Tim</h2>
              <p className="text-[11px] text-[#64748B] truncate">
                Simpan proyek lintas perangkat &amp; kolaborasi tanpa saling menimpa
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela cloud"
            className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1D2534] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {!authReady ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#94A3B8]">
              <Loader2 className="w-4 h-4 animate-spin text-[#EA580C]" />
              Memeriksa sesi akun...
            </div>
          ) : !user ? (
            <div className="py-8 max-w-md mx-auto text-center space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-white">
                  Masuk untuk sinkronisasi proyek &amp; berbagi dengan tim
                </h3>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  Setiap akun memiliki ruang proyek pribadi sendiri, dan Anda bisa membuat atau bergabung ke ruang tim lewat kode undangan. Draf lokal di perangkat ini tetap aman sebelum login.
                </p>
              </div>
              {authError && (
                <p className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/20 border border-[#7F1D1D]/50 rounded-lg px-3 py-2">
                  {authError}
                </p>
              )}
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignIn}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                {authBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                Masuk dengan Google
              </button>
            </div>
          ) : (
            <>
              {/* Account strip */}
              <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover shrink-0 border border-[#242E3F]"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-[#1D2534] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                      {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white truncate">
                      {user.displayName || 'Kreator CutFlow'}
                    </div>
                    <div className="text-[10px] text-[#64748B] truncate">{user.email}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      loadPersonalAndMemberships();
                      if (tab === 'team' && selectedTeamId) loadActiveTeam(selectedTeamId);
                    }}
                    title="Segarkan daftar proyek"
                    className="p-1.5 rounded-md border border-[#242E3F] text-[#94A3B8] hover:text-white hover:border-[#475569] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#242E3F] text-[11px] font-medium text-[#CBD5E1] hover:text-white hover:border-[#475569] cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    Keluar
                  </button>
                </div>
              </div>

              {/* Tabs */}
              <div className="flex items-center border-b border-[#1F2735] gap-4 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setTab('personal');
                    setNotice(null);
                  }}
                  className={`pb-2 border-b-2 transition-colors cursor-pointer ${
                    tab === 'personal'
                      ? 'border-[#EA580C] text-white'
                      : 'border-transparent text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Proyek Pribadi ({personalProjects.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('team');
                    setNotice(null);
                  }}
                  className={`inline-flex items-center gap-1.5 pb-2 border-b-2 transition-colors cursor-pointer ${
                    tab === 'team'
                      ? 'border-[#EA580C] text-white'
                      : 'border-transparent text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Ruang Tim ({memberships.length})
                </button>
              </div>

              {notice && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                    notice.tone === 'success'
                      ? 'border-[#166534] bg-[#0B2416] text-[#86EFAC]'
                      : notice.tone === 'error'
                      ? 'border-[#7F1D1D] bg-[#7F1D1D]/20 text-[#FCA5A5]'
                      : 'border-[#334155] bg-[#161C27] text-[#CBD5E1]'
                  }`}
                >
                  <span>{notice.text}</span>
                  <button
                    type="button"
                    onClick={() => setNotice(null)}
                    className="text-current/70 hover:text-current cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Active project update banner */}
              {activeCloudRef && (
                <div className="rounded-lg border border-[#EA580C]/40 bg-[#EA580C]/10 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="text-[#FDBA74] font-medium">Proyek aktif: </span>
                    <span className="text-white font-semibold">{activeCloudRef.title}</span>
                    <span className="text-[#94A3B8] ml-1.5 font-mono text-[10px]">
                      v{activeCloudRef.version} ·{' '}
                      {activeCloudRef.scope === 'team'
                        ? activeCloudRef.teamName || 'Tim'
                        : 'Pribadi'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={handleUpdateActiveProject}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <Save className="w-3 h-3" />
                    {busyId === 'save_update' ? 'Menyimpan...' : 'Simpan Pembaruan'}
                  </button>
                </div>
              )}

              {tab === 'personal' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newProjectTitle}
                      onChange={(e) => setNewProjectTitle(e.target.value)}
                      maxLength={120}
                      placeholder="Judul proyek baru..."
                      className="flex-1 min-w-[180px] rounded-md border border-[#242E3F] bg-[#0B0E14] px-3 py-1.5 text-xs text-white placeholder:text-[#475569] focus:outline-none focus:border-[#EA580C]"
                    />
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => handleSaveNewProject('personal')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1D2534] hover:bg-[#EA580C] disabled:opacity-45 text-xs font-medium text-white transition-colors cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      {busyId === 'save_new' ? 'Menyimpan...' : 'Simpan sebagai Baru'}
                    </button>
                  </div>

                  {personalProjects.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#242E3F] py-8 text-center text-xs text-[#64748B]">
                      Belum ada proyek pribadi di cloud. Klik &ldquo;Simpan sebagai Baru&rdquo; untuk menyinkronkan editan saat ini.
                    </div>
                  ) : (
                    <div className="space-y-2">{personalProjects.map(renderProjectRow)}</div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Team selector & create/join actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    {memberships.length > 0 && (
                      <select
                        value={selectedTeamId}
                        onChange={(e) => setSelectedTeamId(e.target.value)}
                        aria-label="Pilih ruang tim"
                        className="flex-1 min-w-[160px] rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C] cursor-pointer"
                      >
                        {memberships.map((m) => (
                          <option key={m.teamId} value={m.teamId} className="bg-[#11161F]">
                            {m.teamName} ({m.role === 'owner' ? 'Pemilik' : 'Editor'})
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setTeamActionMode((prev) => (prev === 'create' ? 'none' : 'create'))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-xs text-white cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Buat Tim
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTeamActionMode((prev) => (prev === 'join' ? 'none' : 'join'))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-xs text-white cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Gabung Kode
                    </button>
                  </div>

                  {teamActionMode === 'create' && (
                    <div className="rounded-lg border border-[#242E3F] bg-[#0B0E14] p-3 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={newTeamName}
                        onChange={(e) => setNewTeamName(e.target.value)}
                        maxLength={80}
                        placeholder="Nama ruang tim (misal: Tim Konten)"
                        className="flex-1 min-w-[180px] rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white placeholder:text-[#475569] focus:outline-none focus:border-[#EA580C]"
                      />
                      <button
                        type="button"
                        disabled={busyId !== null || !newTeamName.trim()}
                        onClick={handleCreateTeam}
                        className="px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 text-xs font-semibold text-white cursor-pointer"
                      >
                        {busyId === 'create_team' ? 'Membuat...' : 'Buat'}
                      </button>
                    </div>
                  )}

                  {teamActionMode === 'join' && (
                    <div className="rounded-lg border border-[#242E3F] bg-[#0B0E14] p-3 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={joinCodeInput}
                        onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                        maxLength={20}
                        placeholder="Masukkan kode gabung (cth: CF-AB12CD)"
                        className="flex-1 min-w-[180px] rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs font-mono text-white placeholder:text-[#475569] focus:outline-none focus:border-[#EA580C]"
                      />
                      <button
                        type="button"
                        disabled={busyId !== null || joinCodeInput.trim().length < 6}
                        onClick={handleJoinTeam}
                        className="px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 text-xs font-semibold text-white cursor-pointer"
                      >
                        {busyId === 'join_team' ? 'Bergabung...' : 'Gabung'}
                      </button>
                    </div>
                  )}

                  {!selectedTeam ? (
                    <div className="rounded-lg border border-dashed border-[#242E3F] py-8 text-center text-xs text-[#64748B]">
                      Buat ruang tim baru atau gabung dengan kode dari rekan Anda untuk berbagi proyek bersama.
                    </div>
                  ) : (
                    <>
                      {/* Selected team details */}
                      <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-white flex items-center gap-2">
                              {selectedTeam.name}
                              <span className="text-[10px] font-normal text-[#94A3B8]">
                                {currentMembership?.role === 'owner' ? 'Pemilik' : 'Editor'}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8]">
                              <span>Kode gabung:</span>
                              <code className="font-mono text-white bg-[#161C27] border border-[#242E3F] px-1.5 py-0.5 rounded">
                                {selectedTeam.joinCode}
                              </code>
                              <button
                                type="button"
                                onClick={handleCopyCode}
                                className="inline-flex items-center gap-1 text-[#FDBA74] hover:text-white cursor-pointer"
                              >
                                {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                {copiedCode ? 'Disalin' : 'Salin'}
                              </button>
                              {isTeamOwner && (
                                <button
                                  type="button"
                                  disabled={busyId !== null}
                                  onClick={handleRotateCode}
                                  className="text-[#94A3B8] hover:text-white cursor-pointer"
                                >
                                  Ganti kode
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setShowMembers((p) => !p)}
                              className="px-2 py-1 rounded border border-[#242E3F] text-[11px] text-[#CBD5E1] hover:text-white cursor-pointer"
                            >
                              Anggota ({teamMembers.length})
                            </button>
                            {!isTeamOwner && (
                              <button
                                type="button"
                                disabled={busyId !== null}
                                onClick={handleLeaveTeam}
                                className="px-2 py-1 rounded border border-[#7F1D1D]/60 text-[11px] text-[#FCA5A5] hover:bg-[#7F1D1D]/20 cursor-pointer"
                              >
                                Keluar Tim
                              </button>
                            )}
                          </div>
                        </div>

                        {showMembers && (
                          <div className="pt-2 border-t border-[#1F2735] space-y-1.5">
                            {teamMembers.map((m) => (
                              <div
                                key={m.uid}
                                className="flex items-center justify-between text-[11px] text-[#CBD5E1]"
                              >
                                <span>
                                  {m.displayName}{' '}
                                  <span className="text-[#64748B]">
                                    ({m.role === 'owner' ? 'Pemilik' : 'Editor'})
                                  </span>
                                </span>
                                {isTeamOwner && m.role !== 'owner' && (
                                  <button
                                    type="button"
                                    disabled={busyId !== null}
                                    onClick={() => handleRemoveMember(m)}
                                    title={`Keluarkan ${m.displayName}`}
                                    className="inline-flex items-center gap-1 text-[#FCA5A5] hover:text-[#F87171] cursor-pointer"
                                  >
                                    <UserMinus className="w-3 h-3" />
                                    Hapus
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Save current edit into team */}
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={newProjectTitle}
                          onChange={(e) => setNewProjectTitle(e.target.value)}
                          maxLength={120}
                          placeholder="Judul proyek tim..."
                          className="flex-1 min-w-[180px] rounded-md border border-[#242E3F] bg-[#0B0E14] px-3 py-1.5 text-xs text-white placeholder:text-[#475569] focus:outline-none focus:border-[#EA580C]"
                        />
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => handleSaveNewProject('team')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1D2534] hover:bg-[#EA580C] disabled:opacity-45 text-xs font-medium text-white transition-colors cursor-pointer"
                        >
                          <FolderPlus className="w-3.5 h-3.5" />
                          {busyId === 'save_new' ? 'Menyimpan...' : 'Simpan ke Tim'}
                        </button>
                      </div>

                      {teamProjects.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[#242E3F] py-6 text-center text-xs text-[#64748B]">
                          Belum ada proyek bersama di tim ini.
                        </div>
                      ) : (
                        <div className="space-y-2">{teamProjects.map(renderProjectRow)}</div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Duplicate personal project into team inline picker */}
              {copyToTeamModalProj && (
                <div className="rounded-lg border border-[#334155] bg-[#0B0E14] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-white">
                    <span>
                      Salin <strong>{copyToTeamModalProj.title}</strong> ke tim:
                    </span>
                    <button
                      type="button"
                      onClick={() => setCopyToTeamModalProj(null)}
                      className="text-[#64748B] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {memberships.map((m) => (
                      <button
                        key={m.teamId}
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => handleDuplicateToTeam(copyToTeamModalProj, m.teamId)}
                        className="px-2.5 py-1 rounded-md bg-[#1D2534] hover:bg-[#EA580C] text-[11px] font-medium text-white cursor-pointer"
                      >
                        {m.teamName}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer note */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-[#1F2735] bg-[#0E131B] text-[11px] text-[#64748B] shrink-0">
          Data timeline, caption, motion, B-Roll config, dan pengaturan disinkronkan ke cloud. File video mentah besar tetap dihubungkan secara lokal di masing-masing perangkat.
        </div>
      </div>
    </div>
  );
}
