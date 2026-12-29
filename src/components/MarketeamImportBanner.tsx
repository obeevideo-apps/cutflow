import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Sparkles,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type { MarketeamQueueItem } from '../lib/marketeamBridge';
import {
  getVoicesForProvider,
  NARRATOR_PROVIDERS,
  type NarratorProviderId,
  type NarratorProviderStatusMap,
  type NarratorVoiceId,
} from '../utils/narratorAudio';

interface MarketeamImportBannerProps {
  items: MarketeamQueueItem[];
  activeIndex: number;
  hasActivePlan: boolean;
  onSelectIndex: (index: number) => void;
  onFillStudioForm: (item: MarketeamQueueItem) => void;
  onCreateInstantDraft: (item: MarketeamQueueItem) => void;
  onDismiss: () => void;
  autoVoEnabled?: boolean;
  onAutoVoEnabledChange?: (enabled: boolean) => void;
  narratorProvider?: NarratorProviderId;
  onNarratorProviderChange?: (provider: NarratorProviderId) => void;
  narratorVoiceId?: NarratorVoiceId;
  onNarratorVoiceChange?: (voiceId: NarratorVoiceId) => void;
  narratorProviderStatus?: NarratorProviderStatusMap | null;
}

export function MarketeamImportBanner({
  items,
  activeIndex,
  hasActivePlan,
  onSelectIndex,
  onFillStudioForm,
  onCreateInstantDraft,
  onDismiss,
  autoVoEnabled = true,
  onAutoVoEnabledChange,
  narratorProvider = 'gemini',
  onNarratorProviderChange,
  narratorVoiceId,
  onNarratorVoiceChange,
  narratorProviderStatus,
}: MarketeamImportBannerProps) {
  const voiceOptions = getVoicesForProvider(narratorProvider);
  const [minimized, setMinimized] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  const safeIndex = Math.max(0, Math.min(items.length - 1, activeIndex));
  const activeItem = items[safeIndex];

  useEffect(() => {
    setConfirmOverwrite(false);
    setCopied(false);
  }, [safeIndex, items.length]);

  if (!activeItem) return null;

  const metaParts = [activeItem.channel, activeItem.contentType].filter(Boolean);
  const scriptExcerpt = activeItem.script
    ? activeItem.script.length > 260
      ? `${activeItem.script.slice(0, 260)}...`
      : activeItem.script
    : activeItem.tagline || 'Tidak ada isi naskah terlampir.';

  const handleCopyScript = () => {
    const content = [
      activeItem.script,
      activeItem.cta && !activeItem.script.toLowerCase().includes(activeItem.cta.toLowerCase())
        ? activeItem.cta
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    if (!content) return;
    navigator.clipboard?.writeText(content).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDraftClick = () => {
    if (hasActivePlan && !confirmOverwrite) {
      setConfirmOverwrite(true);
      return;
    }
    setConfirmOverwrite(false);
    onCreateInstantDraft(activeItem);
  };

  return (
    <section
      aria-label="Paket Naskah MARKETEAM Dimuat"
      className="mx-3 sm:mx-4 mt-2.5 rounded-lg border border-[#EA580C]/45 bg-[#11161F] shadow-lg overflow-hidden shrink-0"
    >
      {/* Top Bar */}
      <div className="px-3 sm:px-4 py-2 bg-[#0E131B] border-b border-[#1F2735] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
            <Sparkles className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
            Paket Naskah MARKETEAM Dimuat
          </span>

          {activeItem.brand && (
            <span className="px-1.5 py-0.5 rounded bg-[#1D2534] border border-[#2A3548] text-[10px] font-semibold text-[#F8FAFC]">
              {activeItem.brand}
            </span>
          )}

          {metaParts.length > 0 && (
            <span className="text-[11px] text-[#94A3B8] truncate">
              {metaParts.join(' · ')}
            </span>
          )}

          {activeItem.brandColor && (
            <span
              title={`Warna aksen brand: ${activeItem.brandColor}`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#242E3F] bg-[#0B0E14] text-[10px] font-mono text-[#CBD5E1]"
            >
              <span
                className="w-2.5 h-2.5 rounded-sm border border-white/25 shrink-0"
                style={{ backgroundColor: activeItem.brandColor }}
              />
              {activeItem.brandColor}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMinimized((prev) => !prev)}
            title={minimized ? 'Tampilkan detail paket MARKETEAM' : 'Perkecil banner'}
            aria-label={minimized ? 'Tampilkan banner' : 'Perkecil banner'}
            className="p-1 rounded text-[#94A3B8] hover:text-white hover:bg-[#1D2534] transition-colors cursor-pointer"
          >
            {minimized ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            title="Tutup banner MARKETEAM"
            aria-label="Tutup banner MARKETEAM"
            className="p-1 rounded text-[#94A3B8] hover:text-white hover:bg-[#1D2534] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!minimized && (
        <div className="p-3 sm:px-4 sm:py-3 space-y-2.5">
          {/* Multi-item queue selector */}
          {items.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <span className="text-[10px] font-medium text-[#64748B] shrink-0 mr-0.5">
                Antrean ({items.length}):
              </span>
              {items.map((entry, idx) => {
                const isSelected = idx === safeIndex;
                return (
                  <button
                    key={`${entry.id}-${idx}`}
                    type="button"
                    onClick={() => onSelectIndex(idx)}
                    title={entry.title || `Item #${idx + 1}`}
                    className={`px-2 py-0.5 rounded border text-[11px] font-mono tabular-nums transition-colors cursor-pointer shrink-0 ${
                      isSelected
                        ? 'border-[#EA580C] bg-[#EA580C]/20 text-white font-semibold'
                        : 'border-[#242E3F] bg-[#0B0E14] text-[#94A3B8] hover:text-white hover:border-[#475569]'
                    }`}
                  >
                    #{idx + 1}
                  </button>
                );
              })}
            </div>
          )}

          {/* Title & Script Excerpt */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-3 items-start">
            <div className="min-w-0 space-y-1.5">
              <p className="text-xs sm:text-sm font-semibold text-white truncate" title={activeItem.title}>
                {activeItem.title}
              </p>
              <div className="rounded-md border border-[#1F2735] bg-[#0B0E14] px-2.5 py-2 flex items-start justify-between gap-2">
                <p className="text-[11px] leading-relaxed text-[#CBD5E1] whitespace-pre-line line-clamp-3 min-w-0">
                  {scriptExcerpt}
                </p>
                {activeItem.script && (
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-[10px] font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3 text-[#4ADE80]" />
                        <span>Disalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Salin Naskah</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              {activeItem.cta && (
                <p className="text-[10px] text-[#94A3B8] truncate">
                  <span className="font-semibold text-[#FDBA74]">CTA:</span> {activeItem.cta}
                </p>
              )}
            </div>

            {/* 1-Click Action Buttons */}
            <div className="flex flex-col sm:flex-row lg:flex-col gap-2 w-full lg:w-auto min-w-0">
              <button
                type="button"
                onClick={() => onFillStudioForm(activeItem)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#38BDF8] hover:text-white text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer text-center leading-snug"
              >
                <FileText className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                <span>Isi Form Analisis di Tab Studio</span>
              </button>

              {confirmOverwrite ? (
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDraftClick}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer text-center leading-snug"
                  >
                    <span>Ya, Buat Draft (Undo tersedia)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmOverwrite(false)}
                    className="px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#0B0E14] text-xs text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleDraftClick}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer text-center leading-snug"
                >
                  <Wand2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Buat Draft Rencana Editing ke Timeline</span>
                </button>
              )}
            </div>
          </div>

          {/* Compact Auto-VO Bar */}
          {onAutoVoEnabledChange && (
            <div className="pt-2 border-t border-[#1F2735] flex flex-wrap items-center gap-x-3 gap-y-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#E2E8F0] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoVoEnabled}
                  onChange={(e) => onAutoVoEnabledChange(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-[#EA580C] cursor-pointer"
                />
                <Volume2 className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                <span className="font-medium">Buat suara VO otomatis</span>
              </label>

              {autoVoEnabled && onNarratorProviderChange && onNarratorVoiceChange && (
                <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[11px] text-[#94A3B8] w-12 sm:w-auto shrink-0">Provider</span>
                    <select
                      aria-label="Pilih provider suara VO otomatis"
                      value={narratorProvider}
                      onChange={(e) => onNarratorProviderChange(e.target.value as NarratorProviderId)}
                      className="h-7 px-2 rounded border border-[#242E3F] bg-[#0B0E14] text-[11px] text-white focus:outline-none focus:border-[#EA580C] cursor-pointer flex-1 sm:flex-none min-w-0"
                    >
                      {NARRATOR_PROVIDERS.map((p) => {
                        const isReady =
                          p.id === 'edge'
                            ? narratorProviderStatus?.edge !== false
                            : Boolean(narratorProviderStatus?.[p.id]);
                        const statusNote =
                          narratorProviderStatus && !isReady ? ' (belum aktif)' : '';
                        const displayLabel =
                          p.id === 'edge' ? 'Edge Neural ID' : p.id === 'elevenlabs' ? 'ElevenLabs' : 'Gemini';
                        return (
                          <option key={p.id} value={p.id}>
                            {displayLabel}{statusNote}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[11px] text-[#94A3B8] w-12 sm:w-auto shrink-0">Suara</span>
                    <select
                      aria-label="Pilih karakter suara VO otomatis"
                      value={narratorVoiceId || voiceOptions[0]?.id || ''}
                      onChange={(e) => onNarratorVoiceChange(e.target.value as NarratorVoiceId)}
                      className="h-7 px-2 rounded border border-[#242E3F] bg-[#0B0E14] text-[11px] text-white focus:outline-none focus:border-[#EA580C] cursor-pointer flex-1 sm:flex-none sm:max-w-[200px] min-w-0"
                    >
                      {voiceOptions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
