import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Plus,
  Search,
  LayoutGrid,
  List,
  Trash2,
  Cloud,
  Copy,
  Pencil,
  MoreHorizontal,
  RotateCcw,
  Film,
  RefreshCw,
  FolderOpen,
  ArrowLeft,
  Check,
  X,
  Loader2,
  HardDrive,
  UserRound,
  Scissors,
} from 'lucide-react';
import {
  formatProjectDuration,
  formatProjectSize,
  formatRelativeTimeId,
  type LocalProjectMeta,
} from '../utils/projectLibrary';
import type { CloudProjectMeta } from '../services/cloudWorkspaceService';

export interface CloudGalleryItem extends CloudProjectMeta {
  teamName?: string;
}

interface ProjectsGalleryProps {
  localProjects: LocalProjectMeta[];
  activeProjectId: string;
  cloudUser: User | null;
  cloudProjects: CloudGalleryItem[];
  cloudLoading: boolean;
  cloudError: string | null;
  onRefreshCloud: () => void;
  onOpenCloudModal: () => void;
  onCreateNewProject: () => void;
  onOpenLocalProject: (projectId: string) => void;
  onDuplicateLocalProject: (projectId: string) => void;
  onRenameLocalProject: (projectId: string, nextTitle: string) => void;
  onMoveToTrash: (projectId: string) => void;
  onRestoreFromTrash: (projectId: string) => void;
  onPermanentDelete: (projectId: string) => void;
  onEmptyTrash: () => void;
  onOpenCloudProject: (item: CloudGalleryItem) => void;
  onDuplicateCloudToLocal?: (item: CloudGalleryItem) => void;
  onOpenCharacters?: () => void;
  onOpenAiClipper?: () => void;
  characterCount?: number;
  busyProjectId?: string | null;
}

type GalleryFilter = 'all' | 'local' | 'cloud';
type ViewMode = 'grid' | 'list';

function cloudKey(scope: string, projectId: string, teamId?: string): string {
  return `${scope}:${teamId || ''}:${projectId}`;
}

export function ProjectsGallery({
  localProjects,
  activeProjectId,
  cloudUser,
  cloudProjects,
  cloudLoading,
  cloudError,
  onRefreshCloud,
  onOpenCloudModal,
  onCreateNewProject,
  onOpenLocalProject,
  onDuplicateLocalProject,
  onRenameLocalProject,
  onMoveToTrash,
  onRestoreFromTrash,
  onPermanentDelete,
  onEmptyTrash,
  onOpenCloudProject,
  onOpenCharacters,
  onOpenAiClipper,
  characterCount = 0,
  busyProjectId,
}: ProjectsGalleryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [showTrash, setShowTrash] = useState(false);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);

  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (renamingId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingId]);

  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = () => setOpenMenuId(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [openMenuId]);

  const activeLocal = useMemo(
    () =>
      localProjects
        .filter((p) => !p.trashedAt)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [localProjects]
  );

  const trashedLocal = useMemo(
    () =>
      localProjects
        .filter((p) => Boolean(p.trashedAt))
        .sort(
          (a, b) =>
            new Date(b.trashedAt || b.updatedAt).getTime() -
            new Date(a.trashedAt || a.updatedAt).getTime()
        ),
    [localProjects]
  );

  const linkedCloudKeys = useMemo(() => {
    const set = new Set<string>();
    for (const p of localProjects) {
      if (p.cloudRef && !p.trashedAt) {
        set.add(cloudKey(p.cloudRef.scope, p.cloudRef.projectId, p.cloudRef.teamId));
      }
    }
    return set;
  }, [localProjects]);

  // Show cloud items that are NOT already represented by an active local project (in "all"),
  // or show ALL cloud items inside the dedicated "cloud" filter tab.
  const remoteCloudItems = useMemo(() => {
    const sorted = [...cloudProjects].sort(
      (a, b) => (b.updatedAt?.getTime() || 0) - (a.updatedAt?.getTime() || 0)
    );
    if (filter === 'cloud') return sorted;
    return sorted.filter(
      (item) => !linkedCloudKeys.has(cloudKey(item.scope, item.projectId, item.teamId))
    );
  }, [cloudProjects, filter, linkedCloudKeys]);

  const q = searchQuery.trim().toLowerCase();

  const filteredLocal = useMemo(() => {
    const source = showTrash ? trashedLocal : activeLocal;
    if (!q) return source;
    return source.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.sourceVideoName.toLowerCase().includes(q) ||
        p.selectedStyle.toLowerCase().includes(q)
    );
  }, [showTrash, trashedLocal, activeLocal, q]);

  const filteredCloud = useMemo(() => {
    if (showTrash || filter === 'local') return [];
    if (!q) return remoteCloudItems;
    return remoteCloudItems.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.sourceVideoName.toLowerCase().includes(q) ||
        (c.teamName || '').toLowerCase().includes(q)
    );
  }, [showTrash, filter, remoteCloudItems, q]);

  const visibleLocal = filter === 'cloud' && !showTrash ? [] : filteredLocal;

  const totalLocalMediaBytes = useMemo(
    () => localProjects.reduce((sum, p) => sum + (p.mediaSizeBytes || 0), 0),
    [localProjects]
  );

  const startRename = (proj: LocalProjectMeta) => {
    setOpenMenuId(null);
    setRenamingId(proj.id);
    setRenameDraft(proj.title);
  };

  const commitRename = () => {
    if (!renamingId) return;
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenameLocalProject(renamingId, trimmed);
    }
    setRenamingId(null);
  };

  const totalVisibleCount = visibleLocal.length + filteredCloud.length;

  return (
    <div className="flex-1 w-full min-h-0 overflow-y-auto bg-[#0B0E14]">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Top Toolbar */}
        <div className="flex flex-col gap-4 pb-5 border-b border-[#1F2735]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {showTrash && (
                <button
                  type="button"
                  onClick={() => {
                    setShowTrash(false);
                    setConfirmDeleteId(null);
                    setConfirmEmptyTrash(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#1F2735] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali
                </button>
              )}
              <div className="min-w-0">
                <h1 className="text-xl font-bold tracking-tight text-white">
                  {showTrash ? 'Trash' : 'Projects'}
                </h1>
                <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">
                  {showTrash ? (
                    <>
                      <span>{trashedLocal.length} proyek di tempat sampah</span>
                    </>
                  ) : (
                    <>
                      <span>{activeLocal.length} lokal</span>
                      <span aria-hidden="true"> · </span>
                      <span>{cloudUser ? `${cloudProjects.length} cloud` : 'Cloud belum masuk'}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatProjectSize(totalLocalMediaBytes)} media di perangkat</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!showTrash ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowTrash(true);
                      setOpenMenuId(null);
                      setConfirmDeleteId(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1F2735] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer whitespace-nowrap tabular-nums"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#94A3B8]" />
                    <span>Trash</span>
                    {trashedLocal.length > 0 && (
                      <span className="text-[#F87171] font-semibold">({trashedLocal.length})</span>
                    )}
                  </button>

                  {onOpenCharacters && (
                    <button
                      type="button"
                      onClick={onOpenCharacters}
                      title="Kelola KTP Visual Karakter untuk konsistensi prompt Flow & Gemini"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1F2735] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer whitespace-nowrap tabular-nums"
                    >
                      <UserRound className="w-3.5 h-3.5 text-[#94A3B8]" />
                      <span>Karakter</span>
                      {characterCount > 0 && (
                        <span className="text-[#F97316] font-semibold">({characterCount})</span>
                      )}
                    </button>
                  )}

                  {onOpenAiClipper && (
                    <button
                      type="button"
                      onClick={onOpenAiClipper}
                      title="Potong video panjang 16:9 menjadi draf klip vertikal 9:16 otomatis"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#EA580C]/40 bg-[#EA580C]/10 hover:bg-[#EA580C]/20 hover:border-[#F97316]/60 text-xs font-medium text-[#FDBA74] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Scissors className="w-3.5 h-3.5 text-[#F97316]" />
                      <span>AI Clipper</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onOpenCloudModal}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1F2735] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Cloud className="w-3.5 h-3.5 text-[#94A3B8]" />
                    <span>{cloudUser ? 'Ruang Cloud' : 'Masuk Cloud'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onCreateNewProject}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Proyek Baru
                  </button>
                </>
              ) : (
                trashedLocal.length > 0 &&
                (confirmEmptyTrash ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#FCA5A5]">Hapus semua permanen?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmEmptyTrash(false);
                        onEmptyTrash();
                      }}
                      className="px-3 py-1.5 rounded-md bg-[#DC2626] hover:bg-[#EF4444] text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                    >
                      Ya, Kosongkan
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmEmptyTrash(false)}
                      className="px-2.5 py-1.5 rounded-md border border-[#334155] text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmEmptyTrash(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#7F1D1D] bg-[#2A0E0E]/60 hover:bg-[#450A0A] text-xs font-medium text-[#FCA5A5] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Kosongkan Trash
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Filter + Search + View Switch */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {!showTrash ? (
              <div
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#11161F] border border-[#1F2735]"
                role="tablist"
                aria-label="Filter sumber proyek"
              >
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'local', label: 'Lokal' },
                    { id: 'cloud', label: 'Cloud' },
                  ] as const
                ).map((item) => {
                  const active = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFilter(item.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#1D2534] text-white'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#94A3B8]">
                Proyek di Trash tidak dihapus otomatis. Pulihkan kapan saja atau hapus permanen untuk mengosongkan ruang browser.
              </p>
            )}

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari judul atau nama video..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#1F2735] bg-[#11161F] focus:border-[#EA580C] focus:outline-none text-xs text-white placeholder-[#64748B]"
                />
              </div>

              {!showTrash && cloudUser && (
                <button
                  type="button"
                  onClick={onRefreshCloud}
                  disabled={cloudLoading}
                  title="Muat ulang daftar proyek Cloud"
                  className="p-2 rounded-lg border border-[#1F2735] bg-[#11161F] hover:border-[#475569] text-[#94A3B8] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${cloudLoading ? 'animate-spin' : ''}`} />
                </button>
              )}

              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#11161F] border border-[#1F2735]">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  title="Tampilan Grid"
                  aria-label="Tampilan Grid"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-[#1D2534] text-white'
                      : 'text-[#64748B] hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  title="Tampilan Daftar"
                  aria-label="Tampilan Daftar"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-[#1D2534] text-white'
                      : 'text-[#64748B] hover:text-white'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Cloud error notice */}
        {!showTrash && cloudError && filter !== 'local' && (
          <div className="mt-4 px-3.5 py-2.5 rounded-lg border border-[#7F1D1D] bg-[#2A0E0E]/60 text-xs text-[#FCA5A5] flex items-center justify-between gap-3">
            <span>Gagal memuat daftar proyek Cloud: {cloudError}</span>
            <button
              type="button"
              onClick={onRefreshCloud}
              className="text-white underline hover:no-underline cursor-pointer shrink-0"
            >
              Coba lagi
            </button>
          </div>
        )}

        {/* Cloud login hint when user selects Cloud tab while signed out */}
        {!showTrash && filter === 'cloud' && !cloudUser && (
          <div className="mt-8 rounded-xl border border-[#1F2735] bg-[#11161F] p-8 text-center max-w-lg mx-auto">
            <Cloud className="w-7 h-7 text-[#EA580C] mx-auto mb-3" />
            <h2 className="text-base font-semibold text-white">
              Hubungkan Akun Cloud
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1.5 leading-relaxed">
              Masuk dengan Google untuk melihat proyek yang disimpan dari perangkat lain maupun ruang kerja tim Anda.
            </p>
            <button
              type="button"
              onClick={onOpenCloudModal}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              Masuk Cloud &amp; Tim
            </button>
          </div>
        )}

        {/* Empty States */}
        {!(filter === 'cloud' && !cloudUser && !showTrash) && totalVisibleCount === 0 && !cloudLoading && (
          <div className="mt-10 rounded-xl border border-[#1F2735] bg-[#11161F] p-10 text-center max-w-md mx-auto">
            {showTrash ? (
              <>
                <Trash2 className="w-7 h-7 text-[#475569] mx-auto mb-3" />
                <h2 className="text-sm font-semibold text-white">Trash Kosong</h2>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Proyek yang Anda pindahkan ke Trash akan muncul di sini dan bisa dipulihkan kembali.
                </p>
              </>
            ) : q ? (
              <>
                <Search className="w-7 h-7 text-[#475569] mx-auto mb-3" />
                <h2 className="text-sm font-semibold text-white">Tidak Ada Hasil</h2>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Tidak ditemukan proyek dengan kata kunci &ldquo;{searchQuery}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-4 px-3.5 py-1.5 rounded-md border border-[#334155] text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
                >
                  Hapus Pencarian
                </button>
              </>
            ) : (
              <>
                <FolderOpen className="w-7 h-7 text-[#475569] mx-auto mb-3" />
                <h2 className="text-sm font-semibold text-white">Belum Ada Proyek</h2>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Buat proyek pertama Anda untuk mulai menyusun timeline tanpa menimpa draf lain.
                </p>
                <button
                  type="button"
                  onClick={onCreateNewProject}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Proyek Baru
                </button>
              </>
            )}
          </div>
        )}

        {/* Loading skeleton when fetching cloud on Cloud tab */}
        {!showTrash && filter === 'cloud' && cloudUser && cloudLoading && filteredCloud.length === 0 && (
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="aspect-[4/3] rounded-lg bg-[#161C27] animate-pulse" />
                <div className="h-3.5 w-3/4 rounded bg-[#161C27] animate-pulse" />
                <div className="h-3 w-1/2 rounded bg-[#161C27] animate-pulse" />
              </div>
            ))}
          </div>
        )}

        {/* GRID VIEW */}
        {viewMode === 'grid' && totalVisibleCount > 0 && (
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-4 gap-y-6">
            {/* Local project cards */}
            {visibleLocal.map((proj) => {
              const isActive = !showTrash && proj.id === activeProjectId;
              const isMenuOpen = openMenuId === proj.id;
              const isRenaming = renamingId === proj.id;
              const isConfirmingDel = confirmDeleteId === proj.id;
              const isBusy = busyProjectId === proj.id;

              return (
                <article key={proj.id} className="group flex flex-col min-w-0">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!showTrash && !isRenaming) onOpenLocalProject(proj.id);
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !showTrash && !isRenaming) {
                        e.preventDefault();
                        onOpenLocalProject(proj.id);
                      }
                    }}
                    className={`relative aspect-square rounded-lg overflow-hidden border transition-colors ${
                      showTrash ? 'cursor-default opacity-80' : 'cursor-pointer'
                    } ${
                      isActive
                        ? 'border-[#EA580C]'
                        : 'border-[#1F2735] group-hover:border-[#475569]'
                    } bg-[#11161F]`}
                  >
                    {proj.thumbnailDataUrl ? (
                      <img
                        src={proj.thumbnailDataUrl}
                        alt={proj.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#161E2C] to-[#0D1118] text-[#475569] px-3 text-center">
                        <Film className="w-7 h-7 mb-1.5 text-[#334155]" />
                        <span className="text-[11px] font-medium text-[#64748B] truncate max-w-full">
                          {proj.sourceVideoName || proj.aspectMode}
                        </span>
                      </div>
                    )}

                    {/* Scrim + action trigger */}
                    {isBusy && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                        <Loader2 className="w-5 h-5 text-white animate-spin" />
                      </div>
                    )}

                    {!showTrash && (
                      <button
                        type="button"
                        aria-label={`Menu proyek ${proj.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId((prev) => (prev === proj.id ? null : proj.id));
                        }}
                        className="absolute top-2 right-2 p-1.5 rounded-md bg-black/70 hover:bg-black/90 text-white opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                      >
                        <MoreHorizontal className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Context menu */}
                    {isMenuOpen && !showTrash && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-9 right-2 z-20 w-44 rounded-lg border border-[#242E3F] bg-[#11161F] shadow-2xl py-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onOpenLocalProject(proj.id);
                          }}
                          className="w-full px-3 py-2 text-left flex items-center gap-2 text-[#E2E8F0] hover:bg-[#1D2534] cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#94A3B8]" />
                          Buka Proyek
                        </button>
                        <button
                          type="button"
                          onClick={() => startRename(proj)}
                          className="w-full px-3 py-2 text-left flex items-center gap-2 text-[#E2E8F0] hover:bg-[#1D2534] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 text-[#94A3B8]" />
                          Ubah Nama
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onDuplicateLocalProject(proj.id);
                          }}
                          className="w-full px-3 py-2 text-left flex items-center gap-2 text-[#E2E8F0] hover:bg-[#1D2534] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5 text-[#94A3B8]" />
                          Duplikat
                        </button>
                        <div className="my-1 border-t border-[#1F2735]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onMoveToTrash(proj.id);
                          }}
                          className="w-full px-3 py-2 text-left flex items-center gap-2 text-[#FCA5A5] hover:bg-[#2A0E0E] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Pindahkan ke Trash
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Card Info (zero-pill clean typography) */}
                  <div className="mt-2 min-w-0">
                    {isRenaming ? (
                      <div className="flex items-center gap-1">
                        <input
                          ref={renameInputRef}
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          onBlur={commitRename}
                          className="flex-1 min-w-0 px-2 py-0.5 rounded border border-[#EA580C] bg-[#11161F] text-xs text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={commitRename}
                          className="p-1 text-[#4ADE80] cursor-pointer"
                          aria-label="Simpan nama"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setRenamingId(null)}
                          className="p-1 text-[#94A3B8] cursor-pointer"
                          aria-label="Batal ubah nama"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!showTrash) onOpenLocalProject(proj.id);
                        }}
                        onDoubleClick={() => {
                          if (!showTrash) startRename(proj);
                        }}
                        title={`${proj.title} (Klik ganda untuk ubah nama)`}
                        className="block w-full text-left text-[13px] font-medium text-[#F1F5F9] group-hover:text-white truncate cursor-pointer"
                      >
                        {proj.title}
                      </button>
                    )}

                    <p className="mt-0.5 text-[11px] text-[#94A3B8] tabular-nums truncate">
                      <span>{formatProjectSize(proj.mediaSizeBytes)}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatProjectDuration(proj.durationSec)}</span>
                      {isActive && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[#FB923C]">Aktif</span>
                        </>
                      )}
                      {!isActive && proj.cloudRef && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[#93C5FD]">Cloud</span>
                        </>
                      )}
                    </p>

                    {showTrash && (
                      <div className="mt-2 flex items-center gap-1.5">
                        {isConfirmingDel ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onPermanentDelete(proj.id);
                              }}
                              className="flex-1 px-2 py-1 rounded bg-[#DC2626] hover:bg-[#EF4444] text-[11px] font-semibold text-white cursor-pointer"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded border border-[#334155] text-[11px] text-[#CBD5E1] cursor-pointer"
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onRestoreFromTrash(proj.id)}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-[11px] font-medium text-[#E2E8F0] cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Pulihkan
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(proj.id)}
                              aria-label={`Hapus permanen ${proj.title}`}
                              className="p-1.5 rounded border border-[#7F1D1D]/70 bg-[#2A0E0E]/50 hover:bg-[#450A0A] text-[#FCA5A5] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}

            {/* Cloud-only project cards */}
            {filteredCloud.map((item) => {
              const key = cloudKey(item.scope, item.projectId, item.teamId);
              const isBusy = busyProjectId === key;
              return (
                <article key={key} className="group flex flex-col min-w-0">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenCloudProject(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenCloudProject(item);
                      }
                    }}
                    className="relative aspect-square rounded-lg overflow-hidden border border-[#1F2735] group-hover:border-[#60A5FA]/70 bg-gradient-to-br from-[#131C2B] to-[#0D131D] flex flex-col items-center justify-center px-3 text-center transition-colors cursor-pointer"
                  >
                    <Cloud className="w-7 h-7 text-[#60A5FA]/80 mb-1.5" />
                    <span className="text-[11px] font-medium text-[#CBD5E1] truncate max-w-full">
                      {item.sourceVideoName || item.aspectMode}
                    </span>
                    <span className="mt-1 text-[10px] text-[#64748B]">
                      {item.scope === 'team' ? item.teamName || 'Ruang Tim' : 'Cloud Pribadi'}
                    </span>

                    {isBusy && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                        <Loader2 className="w-5 h-5 text-white animate-spin" />
                      </div>
                    )}
                  </div>

                  <div className="mt-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenCloudProject(item)}
                      className="block w-full text-left text-[13px] font-medium text-[#F1F5F9] group-hover:text-white truncate cursor-pointer"
                    >
                      {item.title}
                    </button>
                    <p className="mt-0.5 text-[11px] text-[#94A3B8] tabular-nums truncate">
                      <span className="text-[#93C5FD]">Cloud v{item.version}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatProjectDuration(item.totalDurationSec)}</span>
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* LIST VIEW */}
        {viewMode === 'list' && totalVisibleCount > 0 && (
          <div className="mt-6 rounded-xl border border-[#1F2735] bg-[#11161F] overflow-hidden divide-y divide-[#1F2735]">
            <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_100px_90px_100px_140px] gap-3 px-4 py-2.5 text-[11px] font-medium text-[#64748B] bg-[#0F141E]">
              <span>Proyek</span>
              <span>Sumber</span>
              <span>Durasi</span>
              <span>Media Lokal</span>
              <span className="text-right">Aksi</span>
            </div>

            {visibleLocal.map((proj) => {
              const isActive = !showTrash && proj.id === activeProjectId;
              const isRenaming = renamingId === proj.id;
              const isConfirmingDel = confirmDeleteId === proj.id;

              return (
                <div
                  key={proj.id}
                  className={`grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_100px_90px_100px_140px] items-center gap-3 px-4 py-2.5 hover:bg-[#161D29] transition-colors ${
                    isActive ? 'bg-[#171923]' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (!showTrash) onOpenLocalProject(proj.id);
                      }}
                      className="w-12 h-9 rounded overflow-hidden border border-[#1F2735] bg-[#0B0E14] shrink-0 flex items-center justify-center cursor-pointer"
                    >
                      {proj.thumbnailDataUrl ? (
                        <img
                          src={proj.thumbnailDataUrl}
                          alt={proj.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-4 h-4 text-[#475569]" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <input
                          ref={renameInputRef}
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          onBlur={commitRename}
                          className="w-full px-2 py-0.5 rounded border border-[#EA580C] bg-[#0B0E14] text-xs text-white focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (!showTrash) onOpenLocalProject(proj.id);
                          }}
                          className="block w-full text-left text-xs font-medium text-white truncate cursor-pointer"
                        >
                          {proj.title}
                        </button>
                      )}
                      <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                        {formatRelativeTimeId(proj.updatedAt)}
                        {isActive && <span className="text-[#FB923C]"> · Aktif</span>}
                      </p>
                    </div>
                  </div>

                  <div className="text-xs text-[#94A3B8] flex items-center gap-1.5">
                    {proj.cloudRef ? (
                      <>
                        <Cloud className="w-3.5 h-3.5 text-[#93C5FD]" />
                        <span>Cloud</span>
                      </>
                    ) : (
                      <>
                        <HardDrive className="w-3.5 h-3.5 text-[#64748B]" />
                        <span>Lokal</span>
                      </>
                    )}
                  </div>

                  <div className="text-xs text-[#CBD5E1] tabular-nums">
                    {formatProjectDuration(proj.durationSec)}
                  </div>

                  <div className="text-xs text-[#94A3B8] tabular-nums">
                    {formatProjectSize(proj.mediaSizeBytes)}
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    {!showTrash ? (
                      <>
                        <button
                          type="button"
                          onClick={() => startRename(proj)}
                          title="Ubah Nama"
                          aria-label={`Ubah nama ${proj.title}`}
                          className="p-1.5 rounded hover:bg-[#242E3F] text-[#94A3B8] hover:text-white cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateLocalProject(proj.id)}
                          title="Duplikat"
                          aria-label={`Duplikat ${proj.title}`}
                          className="p-1.5 rounded hover:bg-[#242E3F] text-[#94A3B8] hover:text-white cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveToTrash(proj.id)}
                          title="Pindahkan ke Trash"
                          aria-label={`Pindahkan ${proj.title} ke Trash`}
                          className="p-1.5 rounded hover:bg-[#2A0E0E] text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : isConfirmingDel ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onPermanentDelete(proj.id);
                          }}
                          className="px-2 py-1 rounded bg-[#DC2626] text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded border border-[#334155] text-[11px] text-[#CBD5E1] cursor-pointer"
                        >
                          Batal
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onRestoreFromTrash(proj.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#242E3F] hover:border-[#475569] text-[11px] text-[#E2E8F0] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Pulihkan
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(proj.id)}
                          aria-label={`Hapus permanen ${proj.title}`}
                          className="p-1.5 rounded hover:bg-[#450A0A] text-[#FCA5A5] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredCloud.map((item) => {
              const key = cloudKey(item.scope, item.projectId, item.teamId);
              return (
                <div
                  key={key}
                  className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_100px_90px_100px_140px] items-center gap-3 px-4 py-2.5 hover:bg-[#161D29] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-9 rounded border border-[#1F2735] bg-[#131C2B] shrink-0 flex items-center justify-center">
                      <Cloud className="w-4 h-4 text-[#60A5FA]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenCloudProject(item)}
                        className="block w-full text-left text-xs font-medium text-white truncate cursor-pointer"
                      >
                        {item.title}
                      </button>
                      <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                        {item.scope === 'team' ? item.teamName || 'Ruang Tim' : 'Pribadi'} · v{item.version}
                      </p>
                    </div>
                  </div>
                  <div className="text-xs text-[#93C5FD]">Cloud</div>
                  <div className="text-xs text-[#CBD5E1] tabular-nums">
                    {formatProjectDuration(item.totalDurationSec)}
                  </div>
                  <div className="text-xs text-[#64748B]">—</div>
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => onOpenCloudProject(item)}
                      className="px-2.5 py-1 rounded border border-[#242E3F] hover:border-[#60A5FA] text-[11px] text-[#E2E8F0] cursor-pointer"
                    >
                      Buka
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
