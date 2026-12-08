import React, { useMemo, useState } from 'react';
import { Copy, Check, Download, CheckCircle2, AlertTriangle, Subtitles } from 'lucide-react';
import type { EditingPlan } from '../types/editor';
import { serializePureJson, validateEditingPlan } from '../utils/formatters';

interface JsonOutputPanelProps {
  plan: EditingPlan;
  onDownloadJson: () => void;
  onDownloadSrt: () => void;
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

export function JsonOutputPanel({ plan, onDownloadJson, onDownloadSrt }: JsonOutputPanelProps) {
  const [minified, setMinified] = useState(false);
  const [copied, setCopied] = useState(false);

  const jsonString = useMemo(() => serializePureJson(plan, minified), [plan, minified]);
  const lines = useMemo(() => jsonString.split('\n'), [jsonString]);
  const validation = useMemo(() => validateEditingPlan(plan), [plan]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(jsonString).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section className="flex flex-col flex-1 min-h-0 min-w-0 bg-[#0B0E14]">
      {/* Toolbar & Clean Unboxed Compliance Metadata */}
      <div className="px-3.5 sm:px-5 py-3.5 border-b border-[#1F2735] bg-[#11161F] flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
          <span className="font-semibold text-white">Output JSON Murni</span>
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
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          <button
            type="button"
            onClick={onDownloadJson}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh .json
          </button>
        </div>
      </div>

      {/* Pure JSON Code Canvas */}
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
    </section>
  );
}
