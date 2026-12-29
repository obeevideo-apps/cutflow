import React, { useEffect, useState } from 'react';
import { FileText, Mic, Save, X } from 'lucide-react';

interface UnifiedScriptModalProps {
  open: boolean;
  onClose: () => void;
  initialScript: string;
  hasMasterVo: boolean;
  masterVoDurationSec?: number;
  timingSource?: string;
  isGenerating: boolean;
  onSave: (fullScript: string, regenerateMasterVo: boolean) => void;
}

function getTimingBadge(source?: string): string | null {
  if (!source) return null;
  if (source === 'edge-word-boundary') return 'Timestamp kata asli (Edge Neural)';
  if (source === 'elevenlabs-alignment') return 'Timestamp kata asli (ElevenLabs)';
  if (source === 'acoustic-pause-align') return 'Auto-sync jeda suara lokal';
  return 'Tersinkron ke Master VO';
}

export const UnifiedScriptModal: React.FC<UnifiedScriptModalProps> = ({
  open,
  onClose,
  initialScript,
  hasMasterVo,
  masterVoDurationSec,
  timingSource,
  isGenerating,
  onSave,
}) => {
  const [draft, setDraft] = useState(initialScript);

  useEffect(() => {
    if (open) {
      setDraft(initialScript);
    }
  }, [open, initialScript]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const wordsCount = draft.trim() ? draft.trim().split(/\s+/).filter(Boolean).length : 0;
  const estSec = Math.max(0, Math.round(wordsCount / 2.4));
  const timingLabel = getTimingBadge(timingSource);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Editor Naskah Utuh"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#242E3F] bg-[#11161F] shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[#1F2735] bg-[#0E131B]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <FileText className="w-4 h-4 text-[#EA580C] shrink-0" />
              <span>Naskah Utuh &amp; Master VO</span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#94A3B8] leading-snug">
              Edit seluruh naskah dalam satu tempat tanpa terpotong kotak segmen. Struktur integrasi MARKETEAM &amp; QC tetap utuh di belakang layar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup editor naskah"
            className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1D2534] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2 py-0.5 rounded border border-[#242E3F] bg-[#0B0E14] text-[#CBD5E1] font-mono tabular-nums">
              {wordsCount} kata · ~{estSec}s
            </span>
            {hasMasterVo && typeof masterVoDurationSec === 'number' && (
              <span className="px-2 py-0.5 rounded border border-[#166534] bg-[#0B2416] text-[#86EFAC] font-mono tabular-nums">
                Master VO: {masterVoDurationSec.toFixed(1)}s
              </span>
            )}
            {timingLabel && (
              <span className="px-2 py-0.5 rounded border border-[#1E3A5F] bg-[#0F2038] text-[#7DD3FC]">
                {timingLabel}
              </span>
            )}
          </div>

          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Tulis seluruh naskah narasi di sini dalam kalimat yang mengalir..."
            rows={12}
            className="w-full flex-1 min-h-[220px] rounded-lg border border-[#242E3F] bg-[#0B0E14] px-3.5 py-3 text-sm leading-relaxed text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#EA580C] resize-y"
          />

          <p className="text-[11px] text-[#94A3B8] leading-relaxed">
            Saat Anda klik <strong className="text-[#E2E8F0]">Simpan &amp; Buat Ulang Master VO</strong>, CutFlow membuat satu suara narator utuh tanpa potongan lalu menyelaraskan caption otomatis ke waktu ucap asli.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-[#1F2735] bg-[#0E131B]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-xs font-medium text-[#CBD5E1] cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!draft.trim() || isGenerating}
            onClick={() => {
              onSave(draft.trim(), false);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#334155] bg-[#161C27] hover:border-[#38BDF8] hover:text-white disabled:opacity-45 text-xs font-medium text-[#E2E8F0] cursor-pointer"
          >
            <Save className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Simpan Teks Saja</span>
          </button>
          <button
            type="button"
            disabled={!draft.trim() || isGenerating}
            onClick={() => {
              onSave(draft.trim(), true);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 text-xs font-semibold text-white cursor-pointer"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Simpan &amp; Buat Ulang Master VO</span>
          </button>
        </div>
      </div>
    </div>
  );
};
