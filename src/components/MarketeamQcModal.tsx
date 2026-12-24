import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import type { EditingPlan } from '../types/editor';

export interface MarketeamQcModalProps {
  open: boolean;
  onClose: () => void;
  plan: EditingPlan;
  projectTitle: string;
  initialBrandName?: string;
  onApplyRevision: (
    beforeSnippet: string,
    afterSnippet: string,
    fieldHint?: string
  ) => { applied: boolean; message: string };
}

type QcMode = 'full' | 'rules-only';
type QcVerdict = 'LOLOS' | 'PERLU_REVISI' | 'DITOLAK';

interface QcBrandChecked {
  brandName?: string;
  source?: string;
}

interface QcFinding {
  severity?: string;
  source?: string;
  category?: string;
  issue?: string;
  suggestion?: string;
  location?: string;
}

interface QcRewriteSuggestion {
  field?: string;
  beforeSnippet?: string;
  afterSnippet?: string;
  reason?: string;
}

interface QcScores {
  layer1Rules?: number;
  brandAlignment?: number;
  audienceRelevance?: number;
  toneAndGuardrails?: number;
  offerAndConversionClarity?: number;
  readinessToPublish?: number;
}

interface QcData {
  verdict: QcVerdict;
  overallScore?: number;
  readyForMarketeamQueue?: boolean;
  modeUsed?: string;
  modelUsed?: string;
  brandChecked?: QcBrandChecked;
  scores?: QcScores;
  executiveSummary?: string;
  strengths: string[];
  findings: QcFinding[];
  rewrittenSuggestions: QcRewriteSuggestion[];
}

const BRAND_PRESETS = ['Kaidah Kerja', 'GARVINOES', 'Bukti Indonesia', 'MARKETEAM'] as const;
const MAX_QC_SEGMENTS = 20;

const SCORE_DIMENSION_LABELS: Array<{ key: keyof QcScores; label: string }> = [
  { key: 'layer1Rules', label: 'Aturan Dasar' },
  { key: 'brandAlignment', label: 'Selaras Brand' },
  { key: 'audienceRelevance', label: 'Relevansi Audiens' },
  { key: 'toneAndGuardrails', label: 'Tone & Guardrails' },
  { key: 'offerAndConversionClarity', label: 'Hook & Retensi' },
  { key: 'readinessToPublish', label: 'Siap Render & Tayang' },
];

function asText(val: unknown): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return '';
}

function asScore(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.min(100, Math.round(val)));
  }
  return undefined;
}

function normalizeVerdict(raw: unknown): QcVerdict | null {
  const v = asText(raw).trim().toUpperCase();
  if (v === 'LOLOS' || v === 'PERLU_REVISI' || v === 'DITOLAK') {
    return v;
  }
  return null;
}

function parseQcResponse(rawJson: unknown): QcData | null {
  if (!rawJson || typeof rawJson !== 'object') return null;
  const root = rawJson as Record<string, unknown>;
  const candidate =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root;

  const verdict = normalizeVerdict(candidate.verdict);
  if (!verdict) return null;

  const rawBrand =
    candidate.brandChecked && typeof candidate.brandChecked === 'object'
      ? (candidate.brandChecked as Record<string, unknown>)
      : null;

  const rawScores =
    candidate.scores && typeof candidate.scores === 'object'
      ? (candidate.scores as Record<string, unknown>)
      : null;

  const strengths = Array.isArray(candidate.strengths)
    ? candidate.strengths.map((s) => asText(s)).filter(Boolean)
    : [];

  const findings: QcFinding[] = Array.isArray(candidate.findings)
    ? candidate.findings
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
        .map((f) => ({
          severity: asText(f.severity) || 'medium',
          source: asText(f.source),
          category: asText(f.category),
          issue: asText(f.issue),
          suggestion: asText(f.suggestion),
          location: asText(f.location),
        }))
    : [];

  const rewrittenSuggestions: QcRewriteSuggestion[] = Array.isArray(candidate.rewrittenSuggestions)
    ? candidate.rewrittenSuggestions
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({
          field: asText(r.field),
          beforeSnippet: asText(r.beforeSnippet),
          afterSnippet: asText(r.afterSnippet),
          reason: asText(r.reason),
        }))
    : [];

  return {
    verdict,
    overallScore: asScore(candidate.overallScore),
    readyForMarketeamQueue:
      typeof candidate.readyForMarketeamQueue === 'boolean'
        ? candidate.readyForMarketeamQueue
        : undefined,
    modeUsed: asText(candidate.modeUsed) || undefined,
    modelUsed: asText(candidate.modelUsed) || undefined,
    brandChecked: rawBrand
      ? {
          brandName: asText(rawBrand.brandName) || undefined,
          source: asText(rawBrand.source) || undefined,
        }
      : undefined,
    scores: rawScores
      ? {
          layer1Rules: asScore(rawScores.layer1Rules),
          brandAlignment: asScore(rawScores.brandAlignment),
          audienceRelevance: asScore(rawScores.audienceRelevance),
          toneAndGuardrails: asScore(rawScores.toneAndGuardrails),
          offerAndConversionClarity: asScore(rawScores.offerAndConversionClarity),
          readinessToPublish: asScore(rawScores.readinessToPublish),
        }
      : undefined,
    executiveSummary: asText(candidate.executiveSummary) || undefined,
    strengths,
    findings,
    rewrittenSuggestions,
  };
}

function getVerdictStyle(verdict: QcVerdict): {
  label: string;
  badgeClass: string;
  borderClass: string;
  icon: React.ReactNode;
} {
  if (verdict === 'LOLOS') {
    return {
      label: 'LOLOS QC',
      badgeClass: 'bg-[#052E16] border-[#166534] text-[#86EFAC]',
      borderClass: 'border-[#166534]/80',
      icon: <CheckCircle2 className="w-4 h-4 text-[#4ADE80]" />,
    };
  }
  if (verdict === 'DITOLAK') {
    return {
      label: 'DITOLAK',
      badgeClass: 'bg-[#450A0A] border-[#991B1B] text-[#FCA5A5]',
      borderClass: 'border-[#991B1B]/80',
      icon: <XCircle className="w-4 h-4 text-[#F87171]" />,
    };
  }
  return {
    label: 'PERLU REVISI',
    badgeClass: 'bg-[#451A03] border-[#92400E] text-[#FCD34D]',
    borderClass: 'border-[#92400E]/80',
    icon: <AlertTriangle className="w-4 h-4 text-[#FBBF24]" />,
  };
}

function getSeverityBadge(severity?: string): { label: string; className: string } {
  const s = (severity || '').toLowerCase();
  if (s === 'critical' || s === 'blocker' || s === 'error') {
    return { label: 'Kritis', className: 'bg-[#450A0A] border-[#991B1B] text-[#FCA5A5]' };
  }
  if (s === 'high' || s === 'major') {
    return { label: 'Tinggi', className: 'bg-[#431407] border-[#9A3412] text-[#FDBA74]' };
  }
  if (s === 'low' || s === 'minor' || s === 'info') {
    return { label: 'Ringan', className: 'bg-[#0F172A] border-[#334155] text-[#CBD5E1]' };
  }
  return { label: 'Sedang', className: 'bg-[#451A03] border-[#92400E] text-[#FCD34D]' };
}

function getScoreBarColor(score: number): string {
  if (score >= 80) return 'bg-[#22C55E]';
  if (score >= 60) return 'bg-[#F59E0B]';
  return 'bg-[#EF4444]';
}

export function MarketeamQcModal({
  open,
  onClose,
  plan,
  projectTitle,
  initialBrandName,
  onApplyRevision,
}: MarketeamQcModalProps) {
  const [selectedBrand, setSelectedBrand] = useState<string>('Kaidah Kerja');
  const [customBrand, setCustomBrand] = useState<string>('');
  const [mode, setMode] = useState<QcMode>('full');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [qcResult, setQcResult] = useState<QcData | null>(null);
  const [qcError, setQcError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [applyFeedback, setApplyFeedback] = useState<Record<number, { ok: boolean; text: string }>>({});

  useEffect(() => {
    if (!open || !initialBrandName) return;
    const match = BRAND_PRESETS.find(
      (b) => b.toLowerCase() === initialBrandName.trim().toLowerCase()
    );
    if (match) {
      setSelectedBrand(match);
    } else if (initialBrandName.trim()) {
      setSelectedBrand('Custom');
      setCustomBrand(initialBrandName.trim());
    }
  }, [open, initialBrandName]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const activeSegments = Array.isArray(plan?.segments) ? plan.segments.slice(0, MAX_QC_SEGMENTS) : [];
  const resolvedBrandName =
    selectedBrand === 'Custom'
      ? customBrand.trim() || 'Custom Brand'
      : selectedBrand;

  const handleRunQc = async () => {
    if (activeSegments.length === 0) {
      setQcError('Belum ada segmen aktif di Timeline untuk diaudit.');
      return;
    }

    setIsLoading(true);
    setQcError(null);
    setApplyFeedback({});

    try {
      const firstSeg = activeSegments[0];
      const lastSeg = activeSegments[activeSegments.length - 1];
      const allSpeech = activeSegments
        .map((s) => (s.transcript_excerpt || s.caption?.text || '').trim())
        .filter(Boolean)
        .join('\n');

      const requestBody = {
        sourceApp: 'cutflow',
        outputType: 'video-script',
        brandName: resolvedBrandName,
        mode,
        language: 'id',
        payload: {
          title: projectTitle.trim() || 'Proyek CutFlow Studio',
          format: 'Vertical Video Timeline (CutFlow Studio)',
          hook: (firstSeg?.transcript_excerpt || firstSeg?.caption?.text || '').trim(),
          body: allSpeech,
          cta: (lastSeg?.transcript_excerpt || lastSeg?.caption?.text || '').trim(),
          items: activeSegments.map((seg, idx) => ({
            title: `Segmen #${seg.segment_id ?? idx + 1} (${Number(seg.duration || 0).toFixed(1)}s)`,
            headline: (seg.caption?.text || '').trim(),
            hook: (seg.caption?.highlight_word || '').trim(),
            body: (seg.transcript_excerpt || seg.caption?.text || '').trim(),
          })),
        },
      };

      const res = await fetch('/api/marketeam-qc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const rawText = await res.text();
      let parsedJson: unknown = null;
      try {
        parsedJson = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsedJson = null;
      }

      if (!res.ok) {
        const errMsg =
          parsedJson && typeof parsedJson === 'object'
            ? asText((parsedJson as Record<string, unknown>).error) ||
              asText((parsedJson as Record<string, unknown>).message)
            : '';
        setQcError(
          errMsg || `Server QC MARKETEAM mengembalikan status HTTP ${res.status}.`
        );
        return;
      }

      const normalized = parseQcResponse(parsedJson);
      if (!normalized) {
        const fallbackErr =
          parsedJson && typeof parsedJson === 'object'
            ? asText((parsedJson as Record<string, unknown>).error)
            : '';
        setQcError(
          fallbackErr ||
            'Format hasil QC dari MARKETEAM tidak memuat field verdict yang valid.'
        );
        return;
      }

      setQcResult(normalized);
    } catch (err) {
      setQcError(
        err instanceof Error
          ? err.message
          : 'Gagal menghubungi endpoint /api/marketeam-qc.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopySuggestion = (idx: number, text?: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedIdx(idx);
    window.setTimeout(() => {
      setCopiedIdx((prev) => (prev === idx ? null : prev));
    }, 1800);
  };

  const handleApplyClick = (idx: number, item: QcRewriteSuggestion) => {
    try {
      const before = item.beforeSnippet || '';
      const after = item.afterSnippet || '';
      if (!before.trim() || !after.trim()) {
        setApplyFeedback((prev) => ({
          ...prev,
          [idx]: { ok: false, text: 'Potongan sebelum/sesudah belum lengkap.' },
        }));
        return;
      }
      const outcome = onApplyRevision(before, after, item.field);
      setApplyFeedback((prev) => ({
        ...prev,
        [idx]: { ok: outcome.applied, text: outcome.message },
      }));
    } catch (err) {
      setApplyFeedback((prev) => ({
        ...prev,
        [idx]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Gagal menerapkan revisi.',
        },
      }));
    }
  };

  const verdictStyle = qcResult ? getVerdictStyle(qcResult.verdict) : null;
  const brandCheckedName = qcResult?.brandChecked?.brandName || resolvedBrandName;
  const brandCheckedSource = qcResult?.brandChecked?.source || '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/70 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="MARKETEAM Supervisor QC"
    >
      <div
        className="w-full max-w-2xl h-full bg-[#0B0E14] border-l border-[#1F2735] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#1F2735] bg-[#11161F] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EA580C]/15 border border-[#EA580C]/40 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-[#FB923C]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                MARKETEAM Supervisor QC
              </h2>
              <p className="text-[11px] text-[#94A3B8] truncate">
                Audit {activeSegments.length} segmen aktif (maks. {MAX_QC_SEGMENTS}) sebelum render/ekspor
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel QC MARKETEAM"
            className="p-1.5 rounded-md border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-[#94A3B8] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#1F2735] bg-[#0E131B] space-y-2.5 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-end">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-medium text-[#94A3B8] mb-1">
                  Brand Aktif
                </label>
                <select
                  aria-label="Pilih brand untuk audit QC"
                  value={selectedBrand}
                  disabled={isLoading}
                  onChange={(e) => setSelectedBrand(e.target.value)}
                  className="w-full rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                >
                  {BRAND_PRESETS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="Custom">Custom...</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-medium text-[#94A3B8] mb-1">
                  Mode Pemeriksaan
                </label>
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md border border-[#242E3F] bg-[#11161F]">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => setMode('rules-only')}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'rules-only'
                        ? 'bg-[#1D2534] text-white border border-[#38BDF8]/50'
                        : 'text-[#94A3B8] hover:text-white border border-transparent'
                    }`}
                  >
                    Cek Cepat
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => setMode('full')}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'full'
                        ? 'bg-[#1D2534] text-white border border-[#EA580C]/60'
                        : 'text-[#94A3B8] hover:text-white border border-transparent'
                    }`}
                  >
                    Audit Penuh
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={isLoading || activeSegments.length === 0}
              onClick={handleRunQc}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap disabled:cursor-not-allowed h-[32px]"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Mengaudit...
                </>
              ) : qcResult ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  Audit Ulang
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Jalankan QC
                </>
              )}
            </button>
          </div>

          {selectedBrand === 'Custom' && (
            <div>
              <input
                type="text"
                value={customBrand}
                disabled={isLoading}
                onChange={(e) => setCustomBrand(e.target.value)}
                placeholder="Masukkan nama brand custom..."
                className="w-full rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white placeholder-[#475569] focus:outline-none focus:border-[#EA580C]"
              />
            </div>
          )}
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {qcError && (
            <div className="rounded-lg border border-[#7F1D1D] bg-[#450A0A]/45 p-3.5 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#FCA5A5] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold text-[#FECACA]">
                  Audit QC belum dapat diselesaikan
                </p>
                <p className="text-[11px] text-[#FCA5A5]/90 leading-relaxed break-words">
                  {qcError}
                </p>
              </div>
            </div>
          )}

          {!qcResult && !qcError && !isLoading && (
            <div className="rounded-lg border border-[#1F2735] bg-[#11161F]/60 p-5 text-center space-y-2.5">
              <ShieldCheck className="w-7 h-7 text-[#64748B] mx-auto" />
              <p className="text-xs font-semibold text-white">
                Siap Mengaudit Timeline Sebelum Export
              </p>
              <p className="text-[11px] text-[#94A3B8] max-w-md mx-auto leading-relaxed">
                CutFlow akan mengirim rangkaian ucapan, teks layar (caption), dan kata sorotan dari{' '}
                <span className="text-white font-medium">{activeSegments.length} segmen</span> ke
                MARKETEAM Supervisor QC untuk memeriksa keselarasan brand, hook, retensi, dan kesiapan tayang.
              </p>
            </div>
          )}

          {isLoading && (
            <div className="rounded-lg border border-[#1F2735] bg-[#11161F]/60 p-6 flex flex-col items-center justify-center gap-2.5 text-center">
              <Loader2 className="w-6 h-6 text-[#EA580C] animate-spin" />
              <p className="text-xs font-medium text-white">
                Sedang diaudit oleh MARKETEAM Supervisor QC ({mode === 'rules-only' ? 'Cek Cepat' : 'Audit Penuh'})...
              </p>
              <p className="text-[11px] text-[#64748B]">
                Brand: {resolvedBrandName} · {activeSegments.length} segmen
              </p>
            </div>
          )}

          {qcResult && verdictStyle && !isLoading && (
            <>
              {/* Verdict Summary Card */}
              <div
                className={`rounded-lg border ${verdictStyle.borderClass} bg-[#11161F] p-4 space-y-3`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold ${verdictStyle.badgeClass}`}
                      >
                        {verdictStyle.icon}
                        {verdictStyle.label}
                      </span>
                      {typeof qcResult.readyForMarketeamQueue === 'boolean' && (
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                            qcResult.readyForMarketeamQueue
                              ? 'border-[#166534] bg-[#052E16] text-[#86EFAC]'
                              : 'border-[#334155] bg-[#0B0E14] text-[#94A3B8]'
                          }`}
                        >
                          {qcResult.readyForMarketeamQueue
                            ? 'Siap Antrean MARKETEAM'
                            : 'Perbaiki Dulu Sebelum Masuk Antrean'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#94A3B8]">
                      <span>
                        Brand:{' '}
                        <strong className="text-white font-semibold">{brandCheckedName}</strong>
                        {brandCheckedSource ? ` (${brandCheckedSource})` : ''}
                      </span>
                      {qcResult.modeUsed && (
                        <span className="font-mono text-[10px] text-[#64748B]">
                          mode: {qcResult.modeUsed}
                        </span>
                      )}
                      {qcResult.modelUsed && (
                        <span className="font-mono text-[10px] text-[#64748B]">
                          {qcResult.modelUsed}
                        </span>
                      )}
                    </div>
                  </div>

                  {typeof qcResult.overallScore === 'number' && (
                    <div className="text-right shrink-0">
                      <div className="text-2xl font-bold font-mono tabular-nums text-white leading-none">
                        {qcResult.overallScore}
                      </div>
                      <div className="text-[10px] text-[#64748B] mt-0.5">Skor Total / 100</div>
                    </div>
                  )}
                </div>

                {qcResult.executiveSummary && (
                  <p className="text-xs text-[#E2E8F0] leading-relaxed border-t border-[#1F2735] pt-2.5">
                    {qcResult.executiveSummary}
                  </p>
                )}
              </div>

              {/* Dimension Scores */}
              {qcResult.scores && (
                <div className="rounded-lg border border-[#1F2735] bg-[#11161F] p-3.5 space-y-2.5">
                  <h3 className="text-xs font-semibold text-white">Skor Dimensi Kualitas</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SCORE_DIMENSION_LABELS.map(({ key, label }) => {
                      const val = qcResult.scores?.[key];
                      if (typeof val !== 'number') return null;
                      return (
                        <div
                          key={key}
                          className="rounded-md border border-[#1F2735] bg-[#0B0E14] px-3 py-2 space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[#CBD5E1] font-medium">{label}</span>
                            <span className="font-mono font-semibold text-white tabular-nums">
                              {val}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#1F2735] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${getScoreBarColor(val)}`}
                              style={{ width: `${val}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Strengths */}
              {Array.isArray(qcResult.strengths) && qcResult.strengths.length > 0 && (
                <div className="rounded-lg border border-[#1F2735] bg-[#11161F] p-3.5 space-y-2">
                  <h3 className="text-xs font-semibold text-[#86EFAC] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Kekuatan Naskah &amp; Caption
                  </h3>
                  <ul className="space-y-1.5">
                    {qcResult.strengths.map((item, idx) => (
                      <li
                        key={idx}
                        className="text-[11px] text-[#E2E8F0] flex items-start gap-2 leading-relaxed"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] mt-1.5 shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Findings */}
              {Array.isArray(qcResult.findings) && qcResult.findings.length > 0 && (
                <div className="rounded-lg border border-[#1F2735] bg-[#11161F] p-3.5 space-y-2.5">
                  <h3 className="text-xs font-semibold text-white">
                    Temuan Audit ({qcResult.findings.length})
                  </h3>
                  <div className="space-y-2">
                    {qcResult.findings.map((finding, idx) => {
                      const sev = getSeverityBadge(finding.severity);
                      return (
                        <div
                          key={idx}
                          className="rounded-md border border-[#1F2735] bg-[#0B0E14] p-3 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${sev.className}`}
                            >
                              {sev.label}
                            </span>
                            {finding.category && (
                              <span className="text-[10px] font-medium text-[#CBD5E1] px-1.5 py-0.5 rounded bg-[#161C27] border border-[#242E3F]">
                                {finding.category}
                              </span>
                            )}
                            {finding.location && (
                              <span className="text-[10px] font-mono text-[#38BDF8]">
                                {finding.location}
                              </span>
                            )}
                            {finding.source && (
                              <span className="text-[10px] text-[#64748B] ml-auto">
                                {finding.source}
                              </span>
                            )}
                          </div>
                          {finding.issue && (
                            <p className="text-[11px] text-[#F1F5F9] leading-relaxed">
                              {finding.issue}
                            </p>
                          )}
                          {finding.suggestion && (
                            <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                              <span className="text-[#FB923C] font-medium">Saran:</span>{' '}
                              {finding.suggestion}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Rewritten Suggestions */}
              {Array.isArray(qcResult.rewrittenSuggestions) &&
                qcResult.rewrittenSuggestions.length > 0 && (
                  <div className="rounded-lg border border-[#1F2735] bg-[#11161F] p-3.5 space-y-2.5">
                    <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                      Saran Revisi Siap Terapkan ({qcResult.rewrittenSuggestions.length})
                    </h3>
                    <div className="space-y-2.5">
                      {qcResult.rewrittenSuggestions.map((sug, idx) => {
                        const feedback = applyFeedback[idx];
                        return (
                          <div
                            key={idx}
                            className="rounded-md border border-[#1F2735] bg-[#0B0E14] p-3 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10px] font-mono uppercase tracking-wide text-[#38BDF8]">
                                {sug.field || 'Teks Segmen'}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={!sug.afterSnippet}
                                  onClick={() => handleCopySuggestion(idx, sug.afterSnippet)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#475569] disabled:opacity-45 text-[10px] font-medium text-[#CBD5E1] cursor-pointer"
                                >
                                  {copiedIdx === idx ? (
                                    <>
                                      <Check className="w-3 h-3 text-[#4ADE80]" />
                                      Disalin
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      Salin Revisi
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={!sug.beforeSnippet || !sug.afterSnippet}
                                  onClick={() => handleApplyClick(idx, sug)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#EA580C]/60 bg-[#EA580C]/15 hover:bg-[#EA580C] disabled:opacity-45 text-[10px] font-semibold text-[#FDBA74] hover:text-white transition-colors cursor-pointer"
                                >
                                  <Wand2 className="w-3 h-3" />
                                  Terapkan ke Segmen
                                </button>
                              </div>
                            </div>

                            {sug.beforeSnippet && (
                              <div className="rounded bg-[#450A0A]/30 border border-[#7F1D1D]/50 px-2.5 py-1.5 text-[11px] text-[#FCA5A5] line-through">
                                {sug.beforeSnippet}
                              </div>
                            )}
                            {sug.afterSnippet && (
                              <div className="rounded bg-[#052E16]/35 border border-[#166534]/60 px-2.5 py-1.5 text-[11px] text-[#86EFAC]">
                                {sug.afterSnippet}
                              </div>
                            )}
                            {sug.reason && (
                              <p className="text-[10px] text-[#94A3B8] leading-relaxed">
                                {sug.reason}
                              </p>
                            )}
                            {feedback && (
                              <p
                                className={`text-[10px] font-medium ${
                                  feedback.ok ? 'text-[#86EFAC]' : 'text-[#FCD34D]'
                                }`}
                              >
                                {feedback.text}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
