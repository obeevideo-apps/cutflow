import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  Plus,
  Search,
} from 'lucide-react';

export type StockProvider = 'pexels' | 'pixabay' | 'unsplash';
export type StockProviderFilter = 'all' | StockProvider;
export type StockMediaType = 'video' | 'photo';
export type StockOrientation = 'all' | 'portrait' | 'landscape' | 'square';

interface StockBRollItem {
  id: string;
  provider: StockProvider;
  mediaType: StockMediaType;
  title: string;
  author: string;
  authorUrl: string;
  sourceUrl: string;
  thumbnailUrl: string;
  previewVideoUrl?: string;
  downloadUrl: string;
  width: number;
  height: number;
  durationSec?: number;
  fileExt: string;
  mimeType: string;
}

interface StockProviderStatus {
  pexels: boolean;
  pixabay: boolean;
  unsplash: boolean;
}

interface StockSearchResponse {
  items: StockBRollItem[];
  page: number;
  perPage: number;
  hasMore: boolean;
  configuredProviders: StockProviderStatus;
  activeProviders: StockProvider[];
  warnings: string[];
  query: string;
  mediaType: StockMediaType;
  orientation: StockOrientation;
  error?: string;
}

interface StockBRollSearchPanelProps {
  initialQuery: string;
  defaultAspectMode: '16:9' | '9:16';
  onAttachBrollFile: (file: File, usedQuery: string) => void;
  onQueryChange?: (nextQuery: string) => void;
}

const PROVIDER_LABELS: Record<StockProvider, string> = {
  pexels: 'Pexels',
  pixabay: 'Pixabay',
  unsplash: 'Unsplash',
};

const PROVIDER_BADGE_CLASSES: Record<StockProvider, string> = {
  pexels: 'border-[#14B8A6]/50 bg-[#0D9488]/20 text-[#5EEAD4]',
  pixabay: 'border-[#22C55E]/50 bg-[#16A34A]/20 text-[#86EFAC]',
  unsplash: 'border-[#CBD5E1]/40 bg-white/10 text-[#E2E8F0]',
};

function sanitizeFileSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'broll'
  );
}

function formatDurationBadge(seconds?: number): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function buildManualSearchUrl(
  provider: StockProvider,
  mediaType: StockMediaType,
  rawQuery: string
): string {
  const q = rawQuery.trim() || 'cinematic dark background';
  const encoded = encodeURIComponent(q);
  if (provider === 'pexels') {
    return mediaType === 'video'
      ? `https://www.pexels.com/search/videos/${encoded}/`
      : `https://www.pexels.com/search/${encoded}/`;
  }
  if (provider === 'pixabay') {
    return mediaType === 'video'
      ? `https://pixabay.com/videos/search/${encoded}/`
      : `https://pixabay.com/images/search/${encoded}/`;
  }
  return `https://unsplash.com/s/photos/${encoded}`;
}

function StockResultCard({
  item,
  busyAction,
  attachedSuccess,
  onAttach,
  onDownload,
}: {
  item: StockBRollItem;
  busyAction: 'attach' | 'download' | null;
  attachedSuccess: boolean;
  onAttach: (item: StockBRollItem) => void;
  onDownload: (item: StockBRollItem) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const durationLabel = formatDurationBadge(item.durationSec);
  const resolutionLabel =
    item.width > 0 && item.height > 0 ? `${item.width}×${item.height}` : null;
  const isBusy = busyAction !== null;

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="group rounded-lg border border-[#1F2735] bg-[#11161F] hover:border-[#334155] overflow-hidden flex flex-col transition-colors"
    >
      <div className="relative aspect-video bg-[#06080C] overflow-hidden">
        {hovered && item.mediaType === 'video' && item.previewVideoUrl ? (
          <video
            src={item.previewVideoUrl}
            poster={item.thumbnailUrl}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            className="w-full h-full object-cover"
          />
        ) : (
          <img
            src={item.thumbnailUrl}
            alt={item.title}
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        )}

        <div className="absolute top-1.5 left-1.5 flex items-center gap-1">
          <span
            className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold uppercase tracking-wide backdrop-blur-xs ${
              PROVIDER_BADGE_CLASSES[item.provider]
            }`}
          >
            {PROVIDER_LABELS[item.provider]}
          </span>
        </div>

        <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1">
          {durationLabel && (
            <span className="px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono tabular-nums text-white">
              {durationLabel}
            </span>
          )}
          {resolutionLabel && (
            <span className="px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-mono tabular-nums text-[#CBD5E1]">
              {resolutionLabel}
            </span>
          )}
        </div>
      </div>

      <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#E2E8F0] truncate" title={item.title}>
            {item.title}
          </p>
          <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-[#64748B]">
            <span className="truncate">Oleh {item.author}</span>
            {item.sourceUrl && (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Buka halaman sumber"
                className="shrink-0 inline-flex items-center gap-0.5 text-[#94A3B8] hover:text-white transition-colors"
              >
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onAttach(item)}
            className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
              attachedSuccess
                ? 'bg-[#166534] text-[#DCFCE7]'
                : 'bg-[#EA580C] hover:bg-[#F97316] text-white'
            }`}
          >
            {busyAction === 'attach' ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Memasang...</span>
              </>
            ) : attachedSuccess ? (
              <>
                <Check className="w-3 h-3" />
                <span>Terpasang</span>
              </>
            ) : (
              <>
                <Plus className="w-3 h-3" />
                <span>Pasang B-Roll</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onDownload(item)}
            title="Unduh ke perangkat"
            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-[11px] text-[#CBD5E1] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
          >
            {busyAction === 'download' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Download className="w-3 h-3" />
            )}
            <span className="hidden sm:inline">Unduh</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function StockBRollSearchPanel({
  initialQuery,
  defaultAspectMode,
  onAttachBrollFile,
  onQueryChange,
}: StockBRollSearchPanelProps) {
  const defaultOrientation: StockOrientation =
    defaultAspectMode === '9:16' ? 'portrait' : 'landscape';

  const [query, setQuery] = useState(initialQuery);
  const [providerFilter, setProviderFilter] = useState<StockProviderFilter>('all');
  const [mediaType, setMediaType] = useState<StockMediaType>('video');
  const [orientation, setOrientation] = useState<StockOrientation>(defaultOrientation);

  const [items, setItems] = useState<StockBRollItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [configured, setConfigured] = useState<StockProviderStatus | null>(null);
  const [actionState, setActionState] = useState<{
    id: string;
    type: 'attach' | 'download';
  } | null>(null);
  const [attachedId, setAttachedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const initialQueryRef = useRef(initialQuery);

  useEffect(() => {
    setOrientation(defaultAspectMode === '9:16' ? 'portrait' : 'landscape');
  }, [defaultAspectMode]);

  useEffect(() => {
    if (initialQuery && initialQuery !== initialQueryRef.current) {
      initialQueryRef.current = initialQuery;
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  const anyProviderConfigured = useMemo(() => {
    if (!configured) return null;
    return configured.pexels || configured.pixabay || configured.unsplash;
  }, [configured]);

  const missingProviderKeys = useMemo(() => {
    if (!configured) return [];
    const list: string[] = [];
    if (!configured.pexels) list.push('PEXELS_API_KEY');
    if (!configured.pixabay) list.push('PIXABAY_API_KEY');
    if (!configured.unsplash) list.push('UNSPLASH_ACCESS_KEY');
    return list;
  }, [configured]);

  const executeSearch = useCallback(
    async (opts: {
      searchQuery: string;
      nextPage: number;
      append: boolean;
      targetProvider: StockProviderFilter;
      targetMediaType: StockMediaType;
      targetOrientation: StockOrientation;
    }) => {
      const cleaned = opts.searchQuery.trim();
      const seq = ++requestSeqRef.current;

      if (opts.append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
        setWarnings([]);
        setFeedback(null);
      }

      try {
        const res = await fetch('/api/stock-broll-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: cleaned,
            provider: opts.targetProvider,
            mediaType: opts.targetMediaType,
            orientation: opts.targetOrientation,
            page: opts.nextPage,
            perPage: 12,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as Partial<StockSearchResponse>;
        if (seq !== requestSeqRef.current) return;

        if (!res.ok) {
          throw new Error(data.error || 'Gagal mencari media stok.');
        }

        if (data.configuredProviders) {
          setConfigured(data.configuredProviders);
        }
        setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
        const nextItems = Array.isArray(data.items) ? data.items : [];
        setItems((prev) => (opts.append ? [...prev, ...nextItems] : nextItems));
        setPage(Number(data.page || opts.nextPage));
        setHasMore(Boolean(data.hasMore));
        setHasSearched(true);
      } catch (err: unknown) {
        if (seq !== requestSeqRef.current) return;
        setError(
          err instanceof Error ? err.message : 'Terjadi kendala saat mencari stok B-Roll.'
        );
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  // Auto-load provider status and run initial search once when panel opens
  useEffect(() => {
    void executeSearch({
      searchQuery: query,
      nextPage: 1,
      append: false,
      targetProvider: providerFilter,
      targetMediaType: mediaType,
      targetOrientation: orientation,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = query.trim();
    if (cleaned) {
      onQueryChange?.(cleaned);
    }
    void executeSearch({
      searchQuery: cleaned,
      nextPage: 1,
      append: false,
      targetProvider: providerFilter,
      targetMediaType: mediaType,
      targetOrientation: orientation,
    });
  };

  const handleFilterChange = (next: {
    provider?: StockProviderFilter;
    mediaType?: StockMediaType;
    orientation?: StockOrientation;
  }) => {
    const nextProvider = next.provider ?? providerFilter;
    const nextMediaType = next.mediaType ?? mediaType;
    const nextOrientation = next.orientation ?? orientation;
    setProviderFilter(nextProvider);
    setMediaType(nextMediaType);
    setOrientation(nextOrientation);

    void executeSearch({
      searchQuery: query,
      nextPage: 1,
      append: false,
      targetProvider: nextProvider,
      targetMediaType: nextMediaType,
      targetOrientation: nextOrientation,
    });
  };

  const fetchMediaBlob = async (
    item: StockBRollItem
  ): Promise<{ blob: Blob; fileName: string; mimeType: string }> => {
    const fileBase = `${item.provider}-${sanitizeFileSlug(item.title || query)}`;
    const fileName = `${fileBase}.${item.fileExt || (item.mediaType === 'video' ? 'mp4' : 'jpg')}`;

    const res = await fetch('/api/stock-broll-download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: item.downloadUrl,
        mediaType: item.mediaType,
        fileName,
      }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'Gagal mengunduh media dari penyedia stok.');
    }

    const blob = await res.blob();
    const mimeType = res.headers.get('content-type') || blob.type || item.mimeType;
    return { blob, fileName, mimeType };
  };

  const handleAttach = async (item: StockBRollItem) => {
    setError(null);
    setFeedback(null);
    setActionState({ id: item.id, type: 'attach' });
    try {
      const { blob, fileName, mimeType } = await fetchMediaBlob(item);
      const file = new File([blob], fileName, { type: mimeType });
      onAttachBrollFile(file, query.trim() || item.title);
      setAttachedId(item.id);
      setFeedback(`"${fileName}" dipasang sebagai B-Roll segmen ini.`);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Gagal memasang media stok sebagai B-Roll.'
      );
    } finally {
      setActionState(null);
    }
  };

  const handleDownload = async (item: StockBRollItem) => {
    setError(null);
    setFeedback(null);
    setActionState({ id: item.id, type: 'download' });
    try {
      const { blob, fileName } = await fetchMediaBlob(item);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      setFeedback(`Berhasil mengunduh "${fileName}".`);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Gagal mengunduh media stok ke perangkat.'
      );
    } finally {
      setActionState(null);
    }
  };

  const activeQueryForLinks = query.trim() || initialQuery.trim() || 'cinematic dark studio';

  return (
    <div className="space-y-3">
      {/* Search Bar & Filters */}
      <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
        <form onSubmit={handleSubmitSearch} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Contoh: modern office working night, stock chart..."
              className="w-full rounded-md border border-[#242E3F] bg-[#11161F] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-60 text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            Cari
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          {/* Media Type */}
          <div className="flex items-center p-0.5 rounded-md bg-[#11161F] border border-[#242E3F]">
            <button
              type="button"
              onClick={() => handleFilterChange({ mediaType: 'video' })}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                mediaType === 'video' ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Film className="w-3 h-3" />
              Video
            </button>
            <button
              type="button"
              onClick={() => handleFilterChange({ mediaType: 'photo' })}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                mediaType === 'photo' ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <ImageIcon className="w-3 h-3" />
              Foto
            </button>
          </div>

          {/* Orientation */}
          <select
            aria-label="Filter orientasi media stok"
            value={orientation}
            onChange={(e) =>
              handleFilterChange({ orientation: e.target.value as StockOrientation })
            }
            className="rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-1 text-[11px] text-[#E2E8F0] focus:outline-none focus:border-[#EA580C] cursor-pointer"
          >
            <option value={defaultOrientation}>
              Sesuai Proyek ({defaultAspectMode === '9:16' ? 'Vertikal' : 'Horizontal'})
            </option>
            {defaultOrientation !== 'portrait' && <option value="portrait">Vertikal (9:16)</option>}
            {defaultOrientation !== 'landscape' && (
              <option value="landscape">Horizontal (16:9)</option>
            )}
            <option value="square">Kotak (1:1)</option>
            <option value="all">Semua Orientasi</option>
          </select>

          {/* Provider */}
          <div className="flex flex-wrap items-center gap-1 ml-auto">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'pexels', label: 'Pexels' },
                { id: 'pixabay', label: 'Pixabay' },
                { id: 'unsplash', label: 'Unsplash' },
              ] as Array<{ id: StockProviderFilter; label: string }>
            ).map((opt) => {
              const isConfigured =
                opt.id === 'all' ? true : configured ? configured[opt.id] : true;
              const isActive = providerFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleFilterChange({ provider: opt.id })}
                  title={
                    !isConfigured
                      ? `${opt.label} belum diaktifkan di konfigurasi server`
                      : `Filter ${opt.label}`
                  }
                  className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[#EA580C] bg-[#EA580C]/15 text-white'
                      : isConfigured
                      ? 'border-[#242E3F] bg-[#11161F] text-[#94A3B8] hover:text-white'
                      : 'border-[#1F2735] bg-[#0E131B] text-[#475569] hover:text-[#94A3B8]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Provider Configuration Notice */}
      {anyProviderConfigured === false && (
        <div className="rounded-lg border border-[#78350F]/70 bg-[#1C1308] p-3.5 space-y-2.5 text-xs">
          <div className="flex items-start gap-2 text-[#FCD34D]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">
                Pencarian stok dalam aplikasi belum aktif di server.
              </p>
              <p className="text-[11px] text-[#FDE68A]/85 leading-relaxed">
                Tambahkan minimal satu kunci API berikut pada environment server (bukan di browser):{' '}
                <span className="font-mono text-white">PEXELS_API_KEY</span>,{' '}
                <span className="font-mono text-white">PIXABAY_API_KEY</span>, atau{' '}
                <span className="font-mono text-white">UNSPLASH_ACCESS_KEY</span> (khusus foto),
                lalu muat ulang server.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#78350F]/40">
            <span className="text-[11px] text-[#94A3B8] mr-1">Cari manual sementara:</span>
            <a
              href={buildManualSearchUrl('pexels', mediaType, activeQueryForLinks)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#14B8A6]/45 bg-[#14B8A6]/10 hover:bg-[#0D9488] text-[10px] font-medium text-[#5EEAD4] hover:text-white transition-colors"
            >
              Pexels <ExternalLink className="w-2.5 h-2.5" />
            </a>
            <a
              href={buildManualSearchUrl('pixabay', mediaType, activeQueryForLinks)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#22C55E]/45 bg-[#22C55E]/10 hover:bg-[#16A34A] text-[10px] font-medium text-[#86EFAC] hover:text-white transition-colors"
            >
              Pixabay <ExternalLink className="w-2.5 h-2.5" />
            </a>
            <a
              href={buildManualSearchUrl('unsplash', 'photo', activeQueryForLinks)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#475569]/60 bg-[#1E293B]/60 hover:bg-[#334155] text-[10px] font-medium text-[#E2E8F0] transition-colors"
            >
              Unsplash <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </div>
      )}

      {/* Subtle hint for partially configured providers */}
      {anyProviderConfigured === true && missingProviderKeys.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-md border border-[#1F2735] bg-[#0B0E14] text-[10px] text-[#64748B]">
          <span>
            Penyedia aktif:{' '}
            <span className="text-[#CBD5E1]">
              {(['pexels', 'pixabay', 'unsplash'] as StockProvider[])
                .filter((p) => configured?.[p])
                .map((p) => PROVIDER_LABELS[p])
                .join(', ')}
            </span>
          </span>
          <span>
            Opsional belum disetel:{' '}
            <span className="font-mono text-[#94A3B8]">{missingProviderKeys.join(', ')}</span>
          </span>
        </div>
      )}

      {/* Warnings & Errors */}
      {warnings.map((w, idx) => (
        <div
          key={`${w}-${idx}`}
          className="rounded-md border border-[#78350F]/60 bg-[#1C1308]/80 px-3 py-2 text-[11px] text-[#FDE68A] flex items-center gap-2"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#FBBF24]" />
          <span>{w}</span>
        </div>
      ))}

      {error && (
        <div className="rounded-md border border-[#7F1D1D] bg-[#2B0F12] px-3 py-2 text-[11px] text-[#FCA5A5] flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#F87171]" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="rounded-md border border-[#166534] bg-[#0B2416] px-3 py-2 text-[11px] text-[#86EFAC] flex items-center gap-2">
          <Check className="w-3.5 h-3.5 shrink-0 text-[#4ADE80]" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Results Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-[#1F2735] bg-[#0B0E14] overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-[#161C27]" />
              <div className="p-2.5 space-y-2">
                <div className="h-3 rounded bg-[#1F2735] w-3/4" />
                <div className="h-6 rounded bg-[#161C27]" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length > 0 ? (
        <div className="space-y-2.5">
          {!query.trim() && (
            <div className="text-[11px] text-[#94A3B8] px-0.5">
              Menampilkan {mediaType === 'video' ? 'video' : 'foto'} populer saat ini (tanpa kata kunci).
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {items.map((item) => (
              <StockResultCard
                key={item.id}
                item={item}
                busyAction={actionState?.id === item.id ? actionState.type : null}
                attachedSuccess={attachedId === item.id}
                onAttach={handleAttach}
                onDownload={handleDownload}
              />
            ))}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() =>
                  void executeSearch({
                    searchQuery: query,
                    nextPage: page + 1,
                    append: true,
                    targetProvider: providerFilter,
                    targetMediaType: mediaType,
                    targetOrientation: orientation,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Memuat...
                  </>
                ) : (
                  'Muat Lebih Banyak'
                )}
              </button>
            </div>
          )}
        </div>
      ) : anyProviderConfigured === true && hasSearched ? (
        <div className="rounded-lg border border-dashed border-[#242E3F] bg-[#0B0E14] p-6 text-center space-y-2">
          <p className="text-xs font-medium text-[#CBD5E1]">
            {query.trim()
              ? `Tidak ada hasil untuk "${query.trim()}"`
              : 'Belum ada konten populer untuk filter ini'}
          </p>
          <p className="text-[11px] text-[#64748B]">
            {query.trim()
              ? 'Coba kata kunci Inggris yang lebih umum atau ubah filter orientasi ke Semua Orientasi.'
              : 'Coba ubah filter orientasi ke Semua Orientasi atau ketik kata kunci bahasa Inggris.'}
          </p>
        </div>
      ) : anyProviderConfigured === true ? (
        <div className="rounded-lg border border-dashed border-[#242E3F] bg-[#0B0E14] p-6 text-center">
          <p className="text-xs text-[#94A3B8]">
            Ketik kata kunci bahasa Inggris di atas lalu tekan Enter untuk mencari stok B-Roll.
          </p>
        </div>
      ) : null}
    </div>
  );
}
