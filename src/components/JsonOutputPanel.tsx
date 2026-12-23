import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Download,
  CheckCircle2,
  AlertTriangle,
  Subtitles,
  Upload,
  X,
  FileCode2,
  Layers,
} from 'lucide-react';
import type { EditingPlan } from '../types/editor';
import {
  parseImportedEditingPlan,
  serializePureJson,
  validateEditingPlan,
} from '../utils/formatters';
import {
  detectMarketeamJsonPayload,
  type MarketeamQueueItem,
} from '../lib/marketeamBridge';

interface JsonOutputPanelProps {
  plan: EditingPlan | null;
  onDownloadJson: () => void;
  onDownloadSrt: () => void;
  onDownloadFcpxml?: () => void;
  onDownloadPremiereXml?: () => void;
  onDownloadSrtMarkerBundle?: () => void;
  onImportPlan?: (plan: EditingPlan) => void;
  onDetectMarketeamItems?: (items: MarketeamQueueItem[]) => void;
}

function highlightJsonLine(line: string): React.ReactNode {
  const keyMatch = line.match(/^(\s*)("[^"]+")(:)(.*)$/);
  if (!keyMatch) {
    return <span className="text-[#CBD5E1]">{line}</span>;
  }
  const [, indent, key, colon, rest] = keyMatch;
  const trimmedRest = rest.trim();

  let valueNode: React.ReactNode = <span className="text-[#CBD5E1]">{rest}</span>;
  if (/^".*"[,]?$/.test(trimmedRest)) {
    valueNode = <span className="text-[#86EFAC]">{rest}</span>;
  } else if (/^(true|false)[,]?$/.test(trimmedRest)) {
    valueNode = <span className="text-[#F59E0B]">{rest}</span>;
  } else if (/^-?\d+(\.\d+)?[,]?$/.test(trimmedRest)) {
    valueNode = <span className="text-[#38BDF8]">{rest}</span>;
  }

  return (
    <>
      <span>{indent}</span>
      <span className="text-[#93C5FD]">{key}</span>
      <span className="text-[#64748B]">{colon}</span>
      {valueNode}
    </>
  );
}

export function JsonOutputPanel({
  plan,
  onDownloadJson,
  onDownloadSrt,
  onDownloadFcpxml,
  onDownloadPremiereXml,
  onDownloadSrtMarkerBundle,
  onImportPlan,
  onDetectMarketeamItems,
}: JsonOutputPanelProps) {
  const [minified, setMinified] = useState(false);
  const [copied, setCopied] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!importOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setImportOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [importOpen]);

  const jsonString = useMemo(() => (plan ? serializePureJson(plan, minified) : ''), [plan, minified]);
  const lines = useMemo(() => (jsonString ? jsonString.split('\n') : []), [jsonString]);
  const validation = useMemo(() => (plan ? validateEditingPlan(plan) : null), [plan]);

  const handleCopy = () => {
    if (!jsonString) return;
    navigator.clipboard?.writeText(jsonString).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleApplyImport = (rawSource?: string) => {
    const targetText = rawSource ?? importText;
    if (onDetectMarketeamItems) {
      const marketeamItems = detectMarketeamJsonPayload(targetText);
      if (marketeamItems) {
        setImportError(null);
        setImportOpen(false);
        setImportText('');
        onDetectMarketeamItems(marketeamItems);
        return;
      }
    }
    try {
      const importedPlan = parseImportedEditingPlan(targetText);
      setImportError(null);
      setImportOpen(false);
      setImportText('');
      onImportPlan?.(importedPlan);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Format JSON tidak valid.';
      setImportError(msg);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      setImportText(content);
      setImportError(null);
    } catch {
      setImportError('Gagal membaca file JSON dari perangkat Anda.');
    }
  };

  return (
    <section className="flex flex-col flex-1 min-h-0 min-w-0 bg-[#0B0E14]">
      {/* Toolbar & Clean Unboxed Compliance Metadata */}
      <div className="px-3.5 sm:px-5 py-3.5 border-b border-[#1F2735] bg-[#11161F] flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
          <span className="font-semibold text-white">Output JSON Murni</span>
          {validation ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#CBD5E1]">
                {validation.totalSegments} segmen (rata-rata {validation.avgDuration}s)
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-[#CBD5E1]">
                {validation.allCaptionsWithinFourWords ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" />
                )}
                Caption &le; 4 kata
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#CBD5E1]">
                {validation.brollCount} B-Roll
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#CBD5E1]">
                {validation.sfxCount} SFX
              </span>
            </>
          ) : (
            <>
              <span aria-hidden="true">·</span>
              <span>Belum ada rencana aktif — impor JSON atau analisis di tab Studio</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onImportPlan && (
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setImportOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#EA580C] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#EA580C]" />
              Impor JSON
            </button>
          )}

          {plan && (
            <>
              <div className="flex items-center p-0.5 rounded-md bg-[#0B0E14] border border-[#1F2735]">
                <button
                  type="button"
                  onClick={() => setMinified(false)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    !minified ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Rapi
                </button>
                <button
                  type="button"
                  onClick={() => setMinified(true)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    minified ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Minified
                </button>
              </div>

              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'JSON Disalin' : 'Salin JSON'}
              </button>

              <button
                type="button"
                onClick={onDownloadSrt}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Subtitles className="w-3.5 h-3.5" />
                Unduh .srt
              </button>

              {onDownloadSrtMarkerBundle && (
                <button
                  type="button"
                  onClick={onDownloadSrtMarkerBundle}
                  title="Unduh file .srt + .markers.json untuk import stabil ke CapCut / Premiere"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#38BDF8] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5 text-[#38BDF8]" />
                  SRT + Marker JSON
                </button>
              )}

              {onDownloadFcpxml && (
                <button
                  type="button"
                  onClick={onDownloadFcpxml}
                  title="Ekspor timeline ke format Final Cut Pro / DaVinci Resolve (.fcpxml)"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#EA580C] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-[#FBBF24]" />
                  .fcpxml
                </button>
              )}

              {onDownloadPremiereXml && (
                <button
                  type="button"
                  onClick={onDownloadPremiereXml}
                  title="Ekspor timeline ke format Adobe Premiere Pro XMEML (.xml)"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#EA580C] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                  .xml (Premiere)
                </button>
              )}

              <button
                type="button"
                onClick={onDownloadJson}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh .json
              </button>
            </>
          )}
        </div>
      </div>

      {/* Pure JSON Code Canvas */}
      {plan ? (
        <div className="flex-1 overflow-auto p-3.5 sm:p-5 bg-[#080B10] min-w-0">
          <pre className="font-mono text-xs leading-6 tabular-nums select-all">
            {minified ? (
              <code className="text-[#CBD5E1] break-all whitespace-pre-wrap">{jsonString}</code>
            ) : (
              <code>
                {lines.map((line, index) => (
                  <div key={index} className="flex hover:bg-[#11161F]/70 rounded-xs">
                    <span className="w-10 shrink-0 pr-3 text-right text-[#475569] select-none">
                      {index + 1}
                    </span>
                    <span className="whitespace-pre">{highlightJsonLine(line)}</span>
                  </div>
                ))}
              </code>
            )}
          </pre>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-[#080B10]">
          <p className="text-sm font-semibold text-white">Belum Ada Rencana Editing</p>
          <p className="text-xs text-[#94A3B8] mt-1.5 max-w-md leading-relaxed">
            Jalankan analisis video/transkrip di tab Studio, atau impor file JSON CutFlow yang sudah Anda simpan untuk langsung menyunting di Timeline.
          </p>
          {onImportPlan && (
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setImportOpen(true);
              }}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Impor JSON Rencana Editing
            </button>
          )}
        </div>
      )}

      {/* JSON Import Modal */}
      {importOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Impor JSON Rencana Editing"
          onClick={(e) => {
            if (e.target === e.currentTarget) setImportOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-xl border border-[#242E3F] bg-[#11161F] shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2735] bg-[#0E131B] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">Impor JSON Rencana Editing</h2>
                <p className="text-[11px] text-[#94A3B8] mt-0.5">
                  Muat file .json atau tempel JSON CutFlow untuk langsung masuk ke Timeline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Tutup"
                className="p-1 rounded text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-xs font-medium text-white cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#EA580C]" />
                  Pilih File .json
                </button>
                <span className="text-[11px] text-[#64748B]">
                  Atau tempel isi JSON di bawah
                </span>
              </div>

              <textarea
                rows={9}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='{ "selected_style": "viral_retention", "segments": [ ... ] }'
                className="w-full rounded-md border border-[#242E3F] bg-[#080B10] p-3 font-mono text-xs text-[#E2E8F0] focus:outline-none focus:border-[#EA580C] resize-y"
              />

              {importError && (
                <p className="text-xs text-[#FCA5A5] bg-[#450A0A]/60 border border-[#7F1D1D] rounded-md px-3 py-2">
                  {importError}
                </p>
              )}
            </div>

            <div className="px-4 py-3 border-t border-[#1F2735] bg-[#0E131B] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-xs font-medium text-[#CBD5E1] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={() => handleApplyImport()}
                className="px-3.5 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 text-xs font-semibold text-white cursor-pointer"
              >
                Terapkan ke Timeline
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
