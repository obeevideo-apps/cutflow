import React, { useEffect, useRef, useState } from 'react';
import { Upload, FileVideo, X, Sparkles, FileText, Loader2, ChevronDown, ChevronUp, Lock, Wand2, Captions, Copy, Check } from 'lucide-react';
import {
  PROMPT_DIRECTOR_CHIPS,
  STYLE_PRESETS,
  STYLE_THEME_PACKS,
  SAMPLE_BRIEFS,
  type StyleThemePackId,
} from '../types/editor';
import { formatFileSize, formatTimecode } from '../utils/formatters';

export type InputMode = 'video' | 'transcript';

interface StudioSidebarProps {
  inputMode: InputMode;
  onInputModeChange: (mode: InputMode) => void;
  videoFile: File | null;
  videoDuration: number | null;
  onSelectVideo: (file: File | null) => void;
  transcript: string;
  onTranscriptChange: (val: string) => void;
  visualContext: string;
  onVisualContextChange: (val: string) => void;
  targetDuration: number;
  onTargetDurationChange: (val: number) => void;
  selectedStyle: string;
  onSelectedStyleChange: (val: string) => void;
  directorNotes: string;
  onDirectorNotesChange: (val: string) => void;
  isAnalyzing: boolean;
  analysisStatus?: string;
  onAnalyze: () => void;
  onLoadSampleBrief: (briefId: string) => void;
  hasPlan?: boolean;
  audioLock?: boolean;
  onAudioLockChange?: (locked: boolean) => void;
  onApplyStyleInstant?: () => void;
  activeThemePack?: StyleThemePackId;
  onApplyThemePack?: (packId: StyleThemePackId) => void;
  isExtractingCaptions?: boolean;
  extractCaptionStatus?: string;
  onExtractCaptions?: () => void;
  hasExtractedFromFootage?: boolean;
  onApplyExtractedToTimeline?: () => void;
  hiddenInWorkspace?: boolean;
  embeddedInSplit?: boolean;
}

export function StudioSidebar({
  inputMode,
  onInputModeChange,
  videoFile,
  videoDuration,
  onSelectVideo,
  transcript,
  onTranscriptChange,
  visualContext,
  onVisualContextChange,
  targetDuration,
  onTargetDurationChange,
  selectedStyle,
  onSelectedStyleChange,
  directorNotes,
  onDirectorNotesChange,
  isAnalyzing,
  analysisStatus,
  onAnalyze,
  onLoadSampleBrief,
  hasPlan = false,
  audioLock = true,
  onAudioLockChange,
  onApplyStyleInstant,
  activeThemePack,
  onApplyThemePack,
  isExtractingCaptions = false,
  extractCaptionStatus = '',
  onExtractCaptions,
  hasExtractedFromFootage = false,
  onApplyExtractedToTimeline,
  hiddenInWorkspace = false,
  embeddedInSplit = false,
}: StudioSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [useCustomStyle, setUseCustomStyle] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState<boolean>(!hasPlan);
  const [sidebarTab, setSidebarTab] = useState<'source' | 'style'>('source');
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  useEffect(() => {
    setMobileExpanded(!hasPlan);
  }, [hasPlan]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped && (dropped.type.startsWith('video/') || dropped.type.startsWith('audio/'))) {
      onSelectVideo(dropped);
    }
  };

  const canAnalyze =
    !isAnalyzing &&
    ((inputMode === 'video' && Boolean(videoFile)) ||
      (inputMode === 'transcript' && transcript.trim().length > 10));

  const showMobileContent = !hasPlan || mobileExpanded;

  return (
    <aside
      className={
        hiddenInWorkspace
          ? 'hidden'
          : embeddedInSplit
          ? 'w-full h-full min-w-0 min-h-0 bg-[#11161F] flex flex-col overflow-hidden'
          : 'w-full lg:w-[320px] xl:w-[344px] min-w-0 shrink-0 border-b lg:border-b-0 lg:border-r border-[#1F2735] bg-[#11161F] flex flex-col'
      }
    >
      {hasPlan && (
        <button
          type="button"
          onClick={() => setMobileExpanded((prev) => !prev)}
          className="lg:hidden w-full px-3.5 py-2.5 border-b border-[#1F2735] bg-[#0E131B] flex items-center justify-between gap-2 text-xs text-[#CBD5E1] cursor-pointer"
        >
          <span className="truncate">
            <span className="font-semibold text-white">Sumber &amp; Gaya AI</span>
            <span className="text-[#64748B]"> · </span>
            <span className="font-mono text-[#EA580C]">{selectedStyle}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#94A3B8] shrink-0">
            {mobileExpanded ? 'Lipat' : 'Ubah Input'}
            {mobileExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </button>
      )}

      {/* Compact 2-Tab Header inside Sidebar (Media/Brief vs Gaya & Arahan AI) */}
      <div
        className={`${
          showMobileContent ? 'grid' : 'hidden lg:grid'
        } grid-cols-2 border-b border-[#1F2735] bg-[#0E131B] shrink-0`}
      >
        <button
          type="button"
          onClick={() => setSidebarTab('source')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            sidebarTab === 'source'
              ? 'border-[#EA580C] text-white bg-[#11161F]'
              : 'border-transparent text-[#94A3B8] hover:text-white'
          }`}
        >
          <FileVideo className="w-3.5 h-3.5 shrink-0" />
          <span>Media &amp; Brief</span>
        </button>
        <button
          type="button"
          onClick={() => setSidebarTab('style')}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            sidebarTab === 'style'
              ? 'border-[#EA580C] text-white bg-[#11161F]'
              : 'border-transparent text-[#94A3B8] hover:text-white'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>Gaya &amp; Arahan</span>
        </button>
      </div>

      <div
        className={`${
          showMobileContent ? 'block' : 'hidden lg:block'
        } p-3 sm:p-3.5 flex-1 overflow-y-auto space-y-4`}
      >
        {sidebarTab === 'source' && (
          <>
        {/* Source Mode Switcher */}
        <div>
          <label className="block text-xs font-medium text-[#94A3B8] mb-2">
            Sumber Video Mentah
          </label>
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0E14] rounded-lg border border-[#1F2735]">
            <button
              type="button"
              onClick={() => onInputModeChange('video')}
              className={`flex items-center justify-center gap-1.5 px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                inputMode === 'video'
                  ? 'bg-[#1D2534] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <FileVideo className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Unggah Video</span>
            </button>
            <button
              type="button"
              onClick={() => onInputModeChange('transcript')}
              className={`flex items-center justify-center gap-1.5 px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                inputMode === 'transcript'
                  ? 'bg-[#1D2534] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Transkrip &amp; Brief</span>
            </button>
          </div>
        </div>

        {/* Source Input Area */}
        {inputMode === 'video' ? (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*,audio/*"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                onSelectVideo(f);
              }}
              className="hidden"
            />
            {!videoFile ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`rounded-lg border border-dashed p-5 text-center transition-colors cursor-pointer ${
                  isDragging
                    ? 'border-[#EA580C] bg-[#EA580C]/10'
                    : 'border-[#2A3548] bg-[#0B0E14] hover:border-[#475569]'
                }`}
              >
                <Upload className="w-5 h-5 text-[#94A3B8] mx-auto mb-2.5" />
                <p className="text-sm font-medium text-[#F1F5F9]">
                  Tarik video mentah ke sini
                </p>
                <p className="text-xs text-[#64748B] mt-1">
                  MP4, MOV, WebM · Maks. 150 MB
                </p>
                <span className="inline-block mt-3 text-xs font-medium text-[#EA580C]">
                  Pilih file dari perangkat
                </span>
              </div>
            ) : (
              <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">
                      {videoFile.name}
                    </p>
                    <p className="text-xs text-[#94A3B8] font-mono tabular-nums mt-1">
                      {formatFileSize(videoFile.size)}
                      {videoDuration ? ` · ${formatTimecode(videoDuration)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectVideo(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    aria-label="Hapus video"
                    className="p-1.5 text-[#94A3B8] hover:text-white rounded-md hover:bg-[#1D2534] transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#1F2735]">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs font-medium text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
                  >
                    Ganti file video
                  </button>
                  {onExtractCaptions && (
                    <button
                      type="button"
                      onClick={onExtractCaptions}
                      disabled={isAnalyzing || isExtractingCaptions}
                      title="Ekstrak ucapan & caption langsung dari audio/video footage"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#38BDF8]/45 bg-[#38BDF8]/10 hover:bg-[#0284C7] disabled:opacity-50 text-[11px] font-semibold text-[#7DD3FC] hover:text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isExtractingCaptions ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Captions className="w-3.5 h-3.5" />
                      )}
                      {isExtractingCaptions
                        ? extractCaptionStatus || 'Mengekstrak...'
                        : 'Extract Caption'}
                    </button>
                  )}
                </div>

                {hasExtractedFromFootage && (
                  <div className="mt-3 pt-2.5 border-t border-[#1F2735] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#7DD3FC]">
                        Naskah Hasil Ekstrak Footage
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!transcript.trim()) return;
                          try {
                            await navigator.clipboard.writeText(transcript);
                            setCopiedTranscript(true);
                            window.setTimeout(() => setCopiedTranscript(false), 1600);
                          } catch {
                            // ignore
                          }
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#CBD5E1] hover:text-white cursor-pointer"
                      >
                        {copiedTranscript ? (
                          <Check className="w-3 h-3 text-[#4ADE80]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedTranscript ? 'Tersalin' : 'Salin'}
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={transcript}
                      onChange={(e) => onTranscriptChange(e.target.value)}
                      className="w-full rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-[11px] leading-relaxed text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
                    />
                    {onApplyExtractedToTimeline && (
                      <button
                        type="button"
                        onClick={onApplyExtractedToTimeline}
                        className="w-full px-2.5 py-1.5 rounded-md border border-[#EA580C]/60 bg-[#EA580C]/15 hover:bg-[#EA580C] text-[11px] font-semibold text-[#FDBA74] hover:text-white transition-colors cursor-pointer"
                      >
                        {hasPlan
                          ? 'Terapkan Caption ke Segmen Timeline'
                          : 'Buat Timeline dari Caption Ini'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Sample Brief Quick Select */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-[#94A3B8]">
                  Contoh Materi Cepat
                </label>
              </div>
              <div className="flex flex-col gap-1.5">
                {SAMPLE_BRIEFS.map((brief) => (
                  <button
                    key={brief.id}
                    type="button"
                    onClick={() => onLoadSampleBrief(brief.id)}
                    className="text-left px-3 py-2 rounded-md border border-[#1F2735] bg-[#0B0E14] hover:border-[#364359] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#E2E8F0] truncate">
                        {brief.title}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#64748B] shrink-0">
                        {brief.durationSec}s
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Raw Transcript */}
            <div>
              <label
                htmlFor="cf-transcript"
                className="block text-xs font-medium text-[#94A3B8] mb-1.5"
              >
                Transkrip Ucapan Mentah
              </label>
              <textarea
                id="cf-transcript"
                rows={4}
                value={transcript}
                onChange={(e) => onTranscriptChange(e.target.value)}
                placeholder="Tempel ucapan atau naskah video mentah untuk dianalisis intonasi dan jedanya..."
                className="w-full rounded-lg border border-[#1F2735] bg-[#0B0E14] px-3 py-2.5 text-xs leading-relaxed text-[#F1F5F9] placeholder-[#475569] focus:outline-none focus:border-[#EA580C] transition-colors resize-none"
              />
            </div>

            {/* Visual & Intonation Context */}
            <div>
              <label
                htmlFor="cf-visual-context"
                className="block text-xs font-medium text-[#94A3B8] mb-1.5"
              >
                Konteks Visual & Intonasi
              </label>
              <textarea
                id="cf-visual-context"
                rows={3}
                value={visualContext}
                onChange={(e) => onVisualContextChange(e.target.value)}
                placeholder="Jelaskan posisi kamera, ekspresi, jeda bicara, atau area visual yang datar..."
                className="w-full rounded-lg border border-[#1F2735] bg-[#0B0E14] px-3 py-2.5 text-xs leading-relaxed text-[#F1F5F9] placeholder-[#475569] focus:outline-none focus:border-[#EA580C] transition-colors resize-none"
              />
            </div>

            {/* Target Duration */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="cf-duration"
                  className="text-xs font-medium text-[#94A3B8]"
                >
                  Target Durasi Video
                </label>
                <span className="text-xs font-mono tabular-nums text-[#F1F5F9]">
                  {targetDuration} detik
                </span>
              </div>
              <input
                id="cf-duration"
                type="range"
                min={8}
                max={45}
                step={1}
                value={targetDuration}
                onChange={(e) => onTargetDurationChange(Number(e.target.value))}
                className="w-full accent-[#EA580C] cursor-pointer"
              />
            </div>
          </div>
        )}
          </>
        )}

        {sidebarTab === 'style' && (
          <>
        {/* 1-Click Style Profile Theme Packs */}
        <div className="space-y-2 pb-3 border-b border-[#1F2735]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              1-Click Style Preset (Theme Pack)
            </span>
            <span className="text-[10px] font-mono text-[#38BDF8]">
              Global
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {STYLE_THEME_PACKS.map((pack) => {
              const isPackActive =
                activeThemePack === pack.id || selectedStyle === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => {
                    onSelectedStyleChange(pack.id);
                    onApplyThemePack?.(pack.id);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                    isPackActive
                      ? 'border-[#38BDF8] bg-[#38BDF8]/10'
                      : 'border-[#1F2735] bg-[#0B0E14] hover:border-[#334155]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                        style={{ backgroundColor: pack.style_profile.highlight_color }}
                      />
                      <span className="text-xs font-semibold text-white truncate">
                        {pack.label}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-[#94A3B8] shrink-0">
                      {pack.captionDefaults.animation}
                    </span>
                  </div>
                  <p className="text-[10px] text-[#94A3B8] leading-snug mt-1">
                    {pack.tagline}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Parameter selected_style */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-[#94A3B8]">
              Parameter <span className="font-mono text-[#E2E8F0]">selected_style</span>
            </label>
            <button
              type="button"
              onClick={() => setUseCustomStyle((prev) => !prev)}
              className="text-[11px] font-medium text-[#EA580C] hover:text-[#F97316] transition-colors cursor-pointer whitespace-nowrap"
            >
              {useCustomStyle ? 'Pilih Preset' : 'Kustom'}
            </button>
          </div>

          {useCustomStyle ? (
            <input
              type="text"
              value={selectedStyle}
              onChange={(e) => onSelectedStyleChange(e.target.value)}
              placeholder="Contoh: luxury_editorial_dark"
              className="w-full rounded-lg border border-[#1F2735] bg-[#0B0E14] px-3 py-2 text-xs font-mono text-[#F1F5F9] placeholder-[#475569] focus:outline-none focus:border-[#EA580C]"
            />
          ) : (
            <div className="space-y-1.5">
              {STYLE_PRESETS.map((preset) => {
                const active = selectedStyle === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectedStyleChange(preset.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#EA580C] bg-[#EA580C]/10'
                        : 'border-[#1F2735] bg-[#0B0E14] hover:border-[#334155]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-white">
                        {preset.label}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#94A3B8] shrink-0">
                        {preset.pacing}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#94A3B8] leading-snug mt-1">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Optional Director Notes & Quick Prompt-Director Chips */}
        <div>
          <label
            htmlFor="cf-notes"
            className="block text-xs font-medium text-[#94A3B8] mb-1.5"
          >
            Catatan Arahan Sutradara (Opsional)
          </label>
          <input
            id="cf-notes"
            type="text"
            value={directorNotes}
            onChange={(e) => onDirectorNotesChange(e.target.value)}
            placeholder="Misal: tonjolkan angka, lebih banyak B-Roll produk"
            className="w-full rounded-lg border border-[#1F2735] bg-[#0B0E14] px-3 py-2 text-xs text-[#F1F5F9] placeholder-[#475569] focus:outline-none focus:border-[#EA580C]"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PROMPT_DIRECTOR_CHIPS.map((chip) => {
              const isAdded = directorNotes.includes(chip.directive);
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    if (isAdded) {
                      const next = directorNotes
                        .replace(chip.directive, '')
                        .replace(/\s{2,}/g, ' ')
                        .trim();
                      onDirectorNotesChange(next);
                    } else {
                      const next = directorNotes.trim()
                        ? `${directorNotes.trim()} ${chip.directive}`
                        : chip.directive;
                      onDirectorNotesChange(next);
                    }
                  }}
                  className={`px-2 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isAdded
                      ? 'border-[#EA580C] bg-[#EA580C]/15 text-[#FDBA74]'
                      : 'border-[#1F2735] bg-[#0B0E14] text-[#94A3B8] hover:border-[#334155] hover:text-white'
                  }`}
                >
                  {isAdded ? `✓ ${chip.label}` : `+ ${chip.label}`}
                </button>
              );
            })}
          </div>
        </div>
          </>
        )}
      </div>

      {/* Pinned Primary Analyze & Audio-Locked Re-Style Actions */}
      <div
        className={`${
          showMobileContent ? 'block' : 'hidden lg:block'
        } px-3 py-2.5 border-t border-[#1F2735] bg-[#11161F] space-y-2 shrink-0`}
      >
        {hasPlan && (
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={audioLock}
                onChange={(e) => onAudioLockChange?.(e.target.checked)}
                className="accent-[#EA580C] cursor-pointer"
              />
              <Lock className="w-3 h-3 text-[#EA580C]" />
              <span>Kunci Audio</span>
            </label>
            {onApplyStyleInstant && (
              <button
                type="button"
                onClick={onApplyStyleInstant}
                disabled={isAnalyzing}
                title="Terapkan preset gaya ke timeline yang ada secara instan tanpa memanggil AI"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38BDF8] hover:text-[#7DD3FC] disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <Wand2 className="w-3 h-3" />
                Terapkan Instan
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={onAnalyze}
          disabled={!canAnalyze}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 disabled:hover:bg-[#EA580C] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {analysisStatus || 'Menganalisis Video...'}
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              {hasPlan && audioLock ? 'Re-Direct AI (Audio Lock)' : 'Analisis & Buat JSON'}
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
