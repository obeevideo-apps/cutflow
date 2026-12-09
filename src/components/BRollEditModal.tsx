import React, { useEffect, useRef } from 'react';
import { Film, Layers, Maximize2, PictureInPicture2, RotateCcw, Upload, X } from 'lucide-react';
import type {
  BRollMotionGraphic,
  BRollOverlayConfig,
  BRollOverlayPosition,
  ChartDirection,
  EditSegment,
  MotionGraphicTemplate,
} from '../types/editor';
import { clampTrackTiming, formatTimecode } from '../utils/formatters';
import type { BRollAsset } from '../utils/videoRenderer';

export const MOTION_GRAPHIC_OPTIONS: Array<{ value: MotionGraphicTemplate; label: string }> = [
  { value: 'none', label: 'Tidak ada (Kamera / Stok)' },
  { value: 'headline_highlight', label: 'Sorotan Berita (Stabilo)' },
  { value: 'social_proof_card', label: 'Kartu Viral / Notifikasi Sosial (Trending)' },
  { value: 'checklist_steps', label: 'Checklist 3 Poin Progresif (Trending)' },
  { value: 'kinetic_quote', label: 'Tipografi Kinetik / Kutipan (Trending)' },
  { value: 'roadmap_timeline', label: 'Timeline Alur 3 Tahap (Trending)' },
  { value: 'dashboard_mockup', label: 'Mockup Dashboard Analitik UI (Trending)' },
  { value: 'trend_chart', label: 'Grafik Tren Data' },
  { value: 'big_stat', label: 'Statistik Angka Besar' },
  { value: 'comparison_card', label: 'Kartu Perbandingan A vs B' },
];

export const CHART_DIRECTIONS: Array<{ value: ChartDirection; label: string }> = [
  { value: 'up', label: 'Naik (Hijau)' },
  { value: 'down', label: 'Turun (Merah)' },
  { value: 'volatile', label: 'Fluktuatif (Kuning)' },
];

export const OVERLAY_POSITIONS: Array<{ value: BRollOverlayPosition; label: string }> = [
  { value: 'top_left', label: 'Kiri Atas' },
  { value: 'top_center', label: 'Tengah Atas' },
  { value: 'top_right', label: 'Kanan Atas' },
  { value: 'center', label: 'Tengah' },
  { value: 'bottom_left', label: 'Kiri Bawah' },
  { value: 'bottom_right', label: 'Kanan Bawah' },
];

export function ensureMotionGraphic(seg: EditSegment): BRollMotionGraphic {
  return (
    seg.b_roll.motion_graphic || {
      template: 'none',
      kicker: 'ANALISIS DATA',
      title: seg.caption.text || 'Fakta Penting Pasar',
      highlight_text: seg.caption.highlight_word || seg.caption.text || 'Poin Utama',
      metric_value: '80%',
      metric_label: 'Pertumbuhan dalam 12 bulan',
      chart_direction: 'up',
      compare_left: 'Tahap / Poin Pertama',
      compare_right: 'Tahap / Poin Ketiga',
    }
  );
}

export function ensureOverlayConfig(seg: EditSegment): BRollOverlayConfig {
  return (
    seg.b_roll.overlay || {
      mode: 'fullscreen',
      position: 'top_center',
      scale: 0.56,
      opacity: 0.96,
    }
  );
}

interface BRollEditModalProps {
  segment: EditSegment | null;
  attachedAsset?: BRollAsset;
  onClose: () => void;
  onUpdateSegment: (segmentId: number, updater: (seg: EditSegment) => EditSegment) => void;
  onAttachBroll: (segmentId: number, file: File | null) => void;
}

export function BRollEditModal({
  segment,
  attachedAsset,
  onClose,
  onUpdateSegment,
  onAttachBroll,
}: BRollEditModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!segment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [segment, onClose]);

  if (!segment) return null;

  const overlay = ensureOverlayConfig(segment);
  const mg = ensureMotionGraphic(segment);
  const tpl = mg.template;
  const brollWin = clampTrackTiming(segment.b_roll.timing, segment.duration);

  const isThreeStep = tpl === 'checklist_steps' || tpl === 'roadmap_timeline';
  const hasHighlightInput =
    tpl === 'headline_highlight' || tpl === 'social_proof_card' || tpl === 'kinetic_quote';
  const hasMetricInput =
    tpl === 'trend_chart' ||
    tpl === 'big_stat' ||
    tpl === 'social_proof_card' ||
    tpl === 'dashboard_mockup';
  const hasChartDirInput = tpl === 'trend_chart' || tpl === 'dashboard_mockup';

  const kickerLabel =
    tpl === 'social_proof_card'
      ? 'Handle / Akun'
      : tpl === 'dashboard_mockup'
      ? 'Domain / Modul'
      : 'Kicker / Label Atas';
  const titleLabel =
    tpl === 'social_proof_card'
      ? 'Isi Postingan'
      : tpl === 'kinetic_quote'
      ? 'Kalimat Kutipan'
      : 'Judul / Teks Utama Kartu';

  const updateBroll = (patch: Partial<EditSegment['b_roll']>) => {
    onUpdateSegment(segment.segment_id, (seg) => ({
      ...seg,
      b_roll: {
        ...seg.b_roll,
        ...patch,
      },
    }));
  };

  const updateMg = (patch: Partial<BRollMotionGraphic>) => {
    onUpdateSegment(segment.segment_id, (seg) => ({
      ...seg,
      b_roll: {
        ...seg.b_roll,
        needed: true,
        motion_graphic: {
          ...ensureMotionGraphic(seg),
          ...patch,
        },
      },
    }));
  };

  const updateOverlay = (patch: Partial<BRollOverlayConfig>) => {
    onUpdateSegment(segment.segment_id, (seg) => ({
      ...seg,
      b_roll: {
        ...seg.b_roll,
        needed: true,
        overlay: {
          ...ensureOverlayConfig(seg),
          ...patch,
        },
      },
    }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="broll-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-xl border border-[#242E3F] bg-[#11161F] shadow-2xl overflow-hidden my-auto"
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#1F2735] bg-[#0E131B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EA580C]/15 border border-[#EA580C]/40 flex items-center justify-center shrink-0">
              <Film className="w-4 h-4 text-[#EA580C]" />
            </div>
            <div className="min-w-0">
              <h2 id="broll-modal-title" className="text-sm font-semibold text-white truncate">
                Edit Teks &amp; Overlay B-Roll · Segmen #{segment.segment_id}
              </h2>
              <p className="text-[11px] font-mono tabular-nums text-[#94A3B8] mt-0.5">
                {formatTimecode(segment.start_time)} – {formatTimecode(segment.end_time)} · Tampil{' '}
                {brollWin.offset.toFixed(1)}s–{brollWin.end.toFixed(1)}s ({brollWin.duration.toFixed(1)}s)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#E2E8F0] cursor-pointer">
              <input
                type="checkbox"
                checked={segment.b_roll.needed}
                onChange={(e) => updateBroll({ needed: e.target.checked })}
                className="accent-[#EA580C] cursor-pointer"
              />
              Aktif
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup popup B-Roll"
              className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1D2534] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          {/* 1. Overlay Mode & Framing Controls */}
          <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Layers className="w-3.5 h-3.5 text-[#38BDF8]" />
                Mode Tampilan B-Roll (Agar Video Utama Tetap Terlihat)
              </div>
              <div className="flex items-center p-0.5 rounded-md bg-[#11161F] border border-[#242E3F]">
                <button
                  type="button"
                  onClick={() => updateOverlay({ mode: 'fullscreen' })}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                    overlay.mode === 'fullscreen'
                      ? 'bg-[#1D2534] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Maximize2 className="w-3 h-3" />
                  Layar Penuh
                </button>
                <button
                  type="button"
                  onClick={() => updateOverlay({ mode: 'overlay' })}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                    overlay.mode === 'overlay'
                      ? 'bg-[#EA580C] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <PictureInPicture2 className="w-3 h-3" />
                  Overlay Mengambang
                </button>
              </div>
            </div>

            {overlay.mode === 'overlay' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#1F2735]">
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Posisi Overlay</label>
                  <select
                    value={overlay.position}
                    onChange={(e) =>
                      updateOverlay({ position: e.target.value as BRollOverlayPosition })
                    }
                    className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                  >
                    {OVERLAY_POSITIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Ukuran Kartu / PIP</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round(overlay.scale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={0.88}
                    step={0.02}
                    value={overlay.scale}
                    onChange={(e) => updateOverlay({ scale: Number(e.target.value) })}
                    className="w-full accent-[#EA580C] cursor-pointer mt-1.5"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Opasitas</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round(overlay.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={1}
                    step={0.05}
                    value={overlay.opacity}
                    onChange={(e) => updateOverlay({ opacity: Number(e.target.value) })}
                    className="w-full accent-[#38BDF8] cursor-pointer mt-1.5"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 2. Motion Graphic Template & Text Fields */}
          <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
            <div>
              <label className="block text-[11px] text-[#94A3B8] mb-1">
                Template Teks / Motion Graphic B-Roll
              </label>
              <select
                value={tpl}
                onChange={(e) => updateMg({ template: e.target.value as MotionGraphicTemplate })}
                className="w-full rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#EA580C]"
              >
                {MOTION_GRAPHIC_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {tpl !== 'none' && (
              <div className="space-y-3 pt-2 border-t border-[#1F2735]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">{kickerLabel}</label>
                    <input
                      type="text"
                      value={mg.kicker}
                      onChange={(e) => updateMg({ kicker: e.target.value })}
                      placeholder={
                        tpl === 'social_proof_card'
                          ? '@creator.id'
                          : tpl === 'dashboard_mockup'
                          ? 'analytics.app'
                          : 'DATA PASAR'
                      }
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">{titleLabel}</label>
                    <input
                      type="text"
                      value={mg.title}
                      onChange={(e) => updateMg({ title: e.target.value })}
                      placeholder="Tulis judul B-Roll..."
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>

                {hasHighlightInput && (
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      {tpl === 'kinetic_quote'
                        ? 'Frasa Blok Highlight'
                        : 'Teks Sorotan / Stabilo Kuning'}
                    </label>
                    <input
                      type="text"
                      value={mg.highlight_text}
                      onChange={(e) => updateMg({ highlight_text: e.target.value })}
                      placeholder="Frasa yang disorot..."
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-[#FDE047] focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                )}

                {hasMetricInput && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        {tpl === 'social_proof_card' ? 'Angka Viral' : 'Angka / Metrik'}
                      </label>
                      <input
                        type="text"
                        value={mg.metric_value}
                        onChange={(e) => updateMg({ metric_value: e.target.value })}
                        placeholder="+240% / 24.8K"
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        Keterangan Metrik
                      </label>
                      <input
                        type="text"
                        value={mg.metric_label}
                        onChange={(e) => updateMg({ metric_label: e.target.value })}
                        placeholder="Dalam 6 bulan"
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </div>
                )}

                {hasChartDirInput && (
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Arah Grafik</label>
                    <select
                      value={mg.chart_direction}
                      onChange={(e) =>
                        updateMg({ chart_direction: e.target.value as ChartDirection })
                      }
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    >
                      {CHART_DIRECTIONS.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {tpl === 'comparison_card' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Sisi Kiri</label>
                      <input
                        type="text"
                        value={mg.compare_left}
                        onChange={(e) => updateMg({ compare_left: e.target.value })}
                        placeholder="Umum / Lama"
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Sisi Kanan</label>
                      <input
                        type="text"
                        value={mg.compare_right}
                        onChange={(e) => updateMg({ compare_right: e.target.value })}
                        placeholder="Strategi / Baru"
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </div>
                )}

                {isThreeStep && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        {tpl === 'roadmap_timeline' ? 'Tahap 01' : 'Poin 1'}
                      </label>
                      <input
                        type="text"
                        value={mg.compare_left}
                        onChange={(e) => updateMg({ compare_left: e.target.value })}
                        placeholder="Langkah pertama..."
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        {tpl === 'roadmap_timeline' ? 'Tahap 02 (Sorotan)' : 'Poin 2 (Sorotan)'}
                      </label>
                      <input
                        type="text"
                        value={mg.highlight_text}
                        onChange={(e) => updateMg({ highlight_text: e.target.value })}
                        placeholder="Langkah kedua..."
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-[#FDE047] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        {tpl === 'roadmap_timeline' ? 'Tahap 03' : 'Poin 3'}
                      </label>
                      <input
                        type="text"
                        value={mg.compare_right}
                        onChange={(e) => updateMg({ compare_right: e.target.value })}
                        placeholder="Langkah ketiga..."
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Stock Query, Custom Media & Timing Reset */}
          <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Kata Kunci Video Stok (Inggris)
                </label>
                <input
                  type="text"
                  value={segment.b_roll.stock_search_query_en}
                  onChange={(e) => updateBroll({ stock_search_query_en: e.target.value })}
                  placeholder="close up smartphone screen night"
                  className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Media B-Roll Kustom (Foto / Video)
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*,image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    if (file) {
                      onAttachBroll(segment.segment_id, file);
                      if (!segment.b_roll.needed) {
                        updateBroll({ needed: true });
                      }
                    }
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                {attachedAsset ? (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[#166534] bg-[#0B2416] text-xs text-[#86EFAC]">
                    <span className="truncate font-mono text-[11px]">
                      {attachedAsset.file.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAttachBroll(segment.segment_id, null)}
                      className="text-[#86EFAC] hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-dashed border-[#2A3548] hover:border-[#475569] bg-[#11161F] text-xs text-[#CBD5E1] transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Unggah Foto / Video B-Roll
                  </button>
                )}
              </div>
            </div>

            {brollWin.isTrimmed && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1F2735] text-[11px] text-[#94A3B8]">
                <span>
                  Durasi B-Roll dipangkas: {brollWin.offset.toFixed(2)}s – {brollWin.end.toFixed(2)}s
                  (dari {segment.duration.toFixed(2)}s)
                </span>
                <button
                  type="button"
                  onClick={() => updateBroll({ timing: undefined })}
                  className="inline-flex items-center gap-1 text-[#FDBA74] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Kembalikan Penuh
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#1F2735] bg-[#0E131B] flex items-center justify-between gap-3">
          <span className="text-[11px] text-[#64748B]">
            Perubahan langsung tampil di Monitor Pratinjau &amp; hasil Render Video.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
