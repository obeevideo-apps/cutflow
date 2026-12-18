import React, { useEffect, useRef, useState } from 'react';
import { Film, GripVertical, Plus } from 'lucide-react';
import type {
  BRollMotionGraphic,
  EditSegment,
  MotionGraphicTemplate,
  StyleProfile,
} from '../types/editor';
import { drawMotionGraphicBRoll } from '../utils/brollMotionGraphics';

export const BROLL_DRAG_MIME = 'application/x-cutflow-broll-preset';

export interface BRollPresetMeta {
  template: MotionGraphicTemplate;
  title: string;
  subtitle: string;
  defaultMg: BRollMotionGraphic;
}

export const BROLL_PRESET_CARDS: BRollPresetMeta[] = [
  {
    template: 'headline_highlight',
    title: 'Kliping Berita',
    subtitle: 'Artikel kertas + sapuan stabilo',
    defaultMg: {
      template: 'headline_highlight',
      kicker: 'FAKTA UTAMA',
      title: 'Strategi Konten Dinamis Naikkan Retensi',
      highlight_text: 'Naikkan Retensi',
      metric_value: '',
      metric_label: '',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'trend_chart',
    title: 'Grafik Tren Bisnis',
    subtitle: 'Kurva garis animasi + tren %',
    defaultMg: {
      template: 'trend_chart',
      kicker: 'TREN PERTUMBUHAN',
      title: 'Pergerakan Grafik Pasar',
      highlight_text: '',
      metric_value: '+145%',
      metric_label: 'Dalam 12 bulan terakhir',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'big_stat',
    title: 'Counter Angka',
    subtitle: 'Angka raksasa + poin kunci',
    defaultMg: {
      template: 'big_stat',
      kicker: 'DATA STATISTIK',
      title: 'Angka Dampak Utama',
      highlight_text: '',
      metric_value: '80%',
      metric_label: 'Penonton bertahan di 3 detik awal',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'comparison_card',
    title: 'Kartu A vs B',
    subtitle: 'Perbandingan 2 sisi kiri vs kanan',
    defaultMg: {
      template: 'comparison_card',
      kicker: 'PERBANDINGAN',
      title: 'Cara Lama vs Strategi Baru',
      highlight_text: '',
      metric_value: '',
      metric_label: '',
      chart_direction: 'volatile',
      compare_left: 'Talking Head Statis',
      compare_right: 'Visual Dinamis & B-Roll',
    },
  },
  {
    template: 'social_proof_card',
    title: 'Kartu Viral Sosmed',
    subtitle: 'Postingan sosial + centang biru',
    defaultMg: {
      template: 'social_proof_card',
      kicker: '@creator.insider',
      title: 'Ganti visual tiap 3 detik bikin retensi naik 2x lipat.',
      highlight_text: 'retensi naik 2x lipat',
      metric_value: '24.8K',
      metric_label: 'Disimpan · Viral',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'checklist_steps',
    title: 'Checklist 3 Poin',
    subtitle: 'Centang progresif tiap langkah',
    defaultMg: {
      template: 'checklist_steps',
      kicker: '3 ATURAN UTAMA',
      title: 'Formula Konten Efektif',
      highlight_text: 'Sisipkan B-Roll tiap 3 detik',
      metric_value: '',
      metric_label: '',
      chart_direction: 'up',
      compare_left: 'Hook tajam di 2 detik awal',
      compare_right: 'Tambahkan SFX transisi pas',
    },
  },
  {
    template: 'kinetic_quote',
    title: 'Kutipan Kinetik',
    subtitle: 'Tipografi besar + blok sorot',
    defaultMg: {
      template: 'kinetic_quote',
      kicker: 'INSIGHT UTAMA',
      title: 'Perhatian penonton adalah aset paling bernilai hari ini.',
      highlight_text: 'aset paling bernilai',
      metric_value: '',
      metric_label: '',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'roadmap_timeline',
    title: 'Timeline 3 Tahap',
    subtitle: 'Alur bertahap 01 → 02 → 03',
    defaultMg: {
      template: 'roadmap_timeline',
      kicker: 'ALUR EKSEKUSI',
      title: 'Dari Mentah ke Siap Tayang',
      highlight_text: 'Pasang B-Roll Dinamis',
      metric_value: '',
      metric_label: '',
      chart_direction: 'up',
      compare_left: 'Potong Jeda Hening',
      compare_right: 'Render & Publikasi',
    },
  },
  {
    template: 'dashboard_mockup',
    title: 'Dashboard Analitik',
    subtitle: 'UI analitik + grafik batang',
    defaultMg: {
      template: 'dashboard_mockup',
      kicker: 'analytics.studio',
      title: 'Performa Retensi Penonton',
      highlight_text: '',
      metric_value: '+185%',
      metric_label: 'Rata-rata tonton penuh',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'chat_popup',
    title: 'Chat Pop-Up',
    subtitle: 'Balon WA/DM + status mengetik',
    defaultMg: {
      template: 'chat_popup',
      kicker: 'Klien Bisnis',
      title: 'Percakapan DM',
      highlight_text: 'Ganti visual tiap 3 detik & tambah B-Roll!',
      metric_value: '',
      metric_label: '',
      chart_direction: 'up',
      compare_left: 'Gimana cara retensi video bisa naik 2x lipat?',
      compare_right: 'Siap, langsung dicoba hari ini!',
    },
  },
  {
    template: 'search_bar',
    title: 'Search Bar Ketik',
    subtitle: 'Animasi ketik + hasil teratas',
    defaultMg: {
      template: 'search_bar',
      kicker: 'google.com/search',
      title: 'kenapa 80% konten sepi penonton?',
      highlight_text: '3 detik pertama terlalu datar & statis',
      metric_value: '1.4M hasil',
      metric_label: 'Penonton butuh variasi visual & motion graphic tiap 2–4 detik.',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'photo_collage',
    title: 'Kolase Dokumenter',
    subtitle: '3 Polaroid + selotip + stempel',
    defaultMg: {
      template: 'photo_collage',
      kicker: 'ARSIP KASUS #04',
      title: 'Kronologi & Bukti Lapangan',
      highlight_text: 'Titik Balik Eksekusi',
      metric_value: 'TERBUKTI',
      metric_label: '',
      chart_direction: 'up',
      compare_left: 'Kondisi Awal',
      compare_right: 'Hasil Akhir',
    },
  },
  {
    template: 'news_article_clip',
    title: 'Kliping Artikel Media',
    subtitle: 'Headline media + stabilo kuning',
    defaultMg: {
      template: 'news_article_clip',
      kicker: 'MEDIA REPORT',
      title: 'Strategi Visual Dinamis Naikkan Retensi 3x',
      highlight_text: 'Naikkan Retensi 3x',
      metric_value: 'EDISI 2026',
      metric_label: 'Riset industri menunjukkan perubahan pola konsumsi video pendek.',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'chat_bubble_exchange',
    title: 'Chat 3 Balon Berurutan',
    subtitle: 'Percakapan WA/iMessage interaktif',
    defaultMg: {
      template: 'chat_bubble_exchange',
      kicker: 'Tim Strategi',
      title: 'Siap, langsung terapkan B-Roll dinamis!',
      highlight_text: 'Ganti visual tiap 3 detik & pakai hook kuat!',
      metric_value: '',
      metric_label: '',
      chart_direction: 'up',
      compare_left: 'Kenapa audiens sering skip di detik awal?',
      compare_right: 'Siap, langsung terapkan B-Roll dinamis!',
    },
  },
  {
    template: 'notification_pop',
    title: 'Notifikasi Pop-Up',
    subtitle: 'Banner atas ala iOS / macOS',
    defaultMg: {
      template: 'notification_pop',
      kicker: 'STRIPE PAYOUT',
      title: 'Penjualan Baru Diterima',
      highlight_text: 'Konversi meningkat tajam setelah optimasi hook.',
      metric_value: '+Rp 14,5 Jt',
      metric_label: 'Order terverifikasi',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'browser_frame_scroll',
    title: 'Browser Frame Scroll',
    subtitle: 'Halaman web minimalis + scroll',
    defaultMg: {
      template: 'browser_frame_scroll',
      kicker: 'https://cutflow.studio/riset',
      title: 'Pola Retensi Video Pendek Modern',
      highlight_text: 'Ringkasan visual membantu penonton memahami pesan 2x lebih cepat.',
      metric_value: 'STUDI KASUS',
      metric_label: 'Struktur halaman yang jelas meningkatkan waktu tonton.',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'donut_progress_metric',
    title: 'Grafik Donat Metrik',
    subtitle: 'Lingkaran persentase + angka',
    defaultMg: {
      template: 'donut_progress_metric',
      kicker: 'METRIK KONVERSI',
      title: 'Penonton Bertahan Penuh',
      highlight_text: 'Naik +32% dari bulan lalu',
      metric_value: '84%',
      metric_label: 'Dibandingkan rata-rata baseline',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'split_pros_cons',
    title: 'Split Pro vs Kontra',
    subtitle: '2 kolom centang vs silang',
    defaultMg: {
      template: 'split_pros_cons',
      kicker: 'MITOS VS FAKTA',
      title: 'Kelebihan vs Kekurangan',
      highlight_text: '',
      metric_value: '',
      metric_label: '',
      chart_direction: 'volatile',
      compare_left: 'Visual datar & lambat | Tanpa transisi',
      compare_right: 'Hook visual cepat | Retensi tinggi',
    },
  },
  {
    template: 'definition_card',
    title: 'Kartu Definisi Kamus',
    subtitle: 'Glosarium kata + cara baca',
    defaultMg: {
      template: 'definition_card',
      kicker: 'GLOSARIUM · NOMINA',
      title: 'Retensi Audiens',
      highlight_text: 'Kemampuan konten mempertahankan perhatian penonton hingga akhir video.',
      metric_value: '/re·ten·si/',
      metric_label: '',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'step_progress_bar',
    title: 'Progress Bar Langkah',
    subtitle: 'Indikator Langkah 2 dari 4',
    defaultMg: {
      template: 'step_progress_bar',
      kicker: 'PROGRES EKSEKUSI',
      title: 'Susun B-Roll & Motion Graphic',
      highlight_text: 'Lanjut ke sinkronisasi transisi & SFX',
      metric_value: '2/4',
      metric_label: '',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
  {
    template: 'none',
    title: 'Klip Stok / Kamera',
    subtitle: 'Video stok kata kunci atau unggahan',
    defaultMg: {
      template: 'none',
      kicker: '',
      title: '',
      highlight_text: '',
      metric_value: '',
      metric_label: '',
      chart_direction: 'up',
      compare_left: '',
      compare_right: '',
    },
  },
];

export function mergePresetWithSegment(seg: EditSegment, preset: BRollPresetMeta): EditSegment {
  const existing = seg.b_roll.motion_graphic;
  const isSameTemplate = existing?.template === preset.template;
  const nextMg: BRollMotionGraphic =
    preset.template === 'none'
      ? {
          ...(existing || preset.defaultMg),
          template: 'none',
        }
      : isSameTemplate && existing
      ? { ...existing, template: preset.template }
      : {
          template: preset.template,
          kicker: existing?.kicker?.trim() ? existing.kicker : preset.defaultMg.kicker,
          title: existing?.title?.trim() ? existing.title : preset.defaultMg.title,
          highlight_text: existing?.highlight_text?.trim()
            ? existing.highlight_text
            : preset.defaultMg.highlight_text,
          metric_value: existing?.metric_value?.trim()
            ? existing.metric_value
            : preset.defaultMg.metric_value,
          metric_label: existing?.metric_label?.trim()
            ? existing.metric_label
            : preset.defaultMg.metric_label,
          chart_direction: existing?.chart_direction || preset.defaultMg.chart_direction,
          compare_left: existing?.compare_left?.trim()
            ? existing.compare_left
            : preset.defaultMg.compare_left,
          compare_right: existing?.compare_right?.trim()
            ? existing.compare_right
            : preset.defaultMg.compare_right,
        };

  return {
    ...seg,
    b_roll: {
      ...seg.b_roll,
      needed: true,
      stock_search_query_en:
        seg.b_roll.stock_search_query_en ||
        (preset.template === 'none' ? 'modern creator studio workspace' : 'business data dark background'),
      motion_graphic: nextMg,
    },
  };
}

interface PresetThumbnailCanvasProps {
  preset: BRollPresetMeta;
  accentColor: string;
  styleProfile?: StyleProfile;
  hovered: boolean;
}

function PresetThumbnailCanvas({
  preset,
  accentColor,
  styleProfile,
  hovered,
}: PresetThumbnailCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || preset.template === 'none') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fakeSeg: EditSegment = {
      segment_id: 1,
      start_time: 0,
      end_time: 3,
      duration: 3,
      transcript_excerpt: '',
      intonation_mood: 'netral',
      caption: {
        text: preset.title,
        highlight_word: '',
        animation: 'pop_scale',
        position: 'lower_third',
      },
      camera_motion: { type: 'static', intensity: 0.5, trigger_reason: '' },
      b_roll: {
        needed: true,
        stock_search_query_en: '',
        visual_note: '',
        motion_graphic: preset.defaultMg,
      },
      sfx: { type: 'none', sync_point: 'start', volume_db: -8 },
    };

    if (!hovered) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawMotionGraphicBRoll(
        ctx,
        fakeSeg,
        1.05,
        canvas.width,
        canvas.height,
        accentColor,
        false,
        styleProfile
      );
      return;
    }

    let rafId = 0;
    const startAt = performance.now();
    const loop = (now: number) => {
      const elapsed = ((now - startAt) / 1000) % 2.2;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawMotionGraphicBRoll(
        ctx,
        fakeSeg,
        elapsed,
        canvas.width,
        canvas.height,
        accentColor,
        false,
        styleProfile
      );
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [preset, accentColor, styleProfile, hovered]);

  if (preset.template === 'none') {
    return (
      <div className="w-full aspect-video rounded bg-gradient-to-br from-[#141C2A] to-[#080B10] border border-[#1F2735] flex flex-col items-center justify-center gap-1 text-[#94A3B8]">
        <Film className="w-4 h-4 text-[#38BDF8]" />
        <span className="text-[10px] font-mono text-[#CBD5E1]">Video / Foto Stok</span>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={240}
      height={135}
      className="w-full aspect-video rounded border border-[#1F2735] bg-[#070A10] block"
    />
  );
}

interface BRollPresetGalleryProps {
  activeTemplate: MotionGraphicTemplate;
  isBrollNeeded: boolean;
  accentColor?: string;
  styleProfile?: StyleProfile;
  onSelectPreset: (preset: BRollPresetMeta) => void;
}

export const BRollPresetGallery = React.memo(function BRollPresetGallery({
  activeTemplate,
  isBrollNeeded,
  accentColor = '#FACC15',
  styleProfile,
  onSelectPreset,
}: BRollPresetGalleryProps) {
  const [hoveredTpl, setHoveredTpl] = useState<MotionGraphicTemplate | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[#CBD5E1]">
          Preset Visual B-Roll (Klik + atau Seret ke Timeline)
        </span>
        <span className="text-[10px] text-[#94A3B8]">
          Drag &amp; drop ke baris B-Roll di bawah
        </span>
      </div>

      <div className="grid grid-cols-2 @md:grid-cols-3 @2xl:grid-cols-5 gap-2">
        {BROLL_PRESET_CARDS.map((preset) => {
          const isActive = isBrollNeeded && activeTemplate === preset.template;
          return (
            <div
              key={preset.template}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(BROLL_DRAG_MIME, JSON.stringify({ template: preset.template }));
                e.dataTransfer.setData('text/plain', preset.template);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onMouseEnter={() => setHoveredTpl(preset.template)}
              onMouseLeave={() => setHoveredTpl((prev) => (prev === preset.template ? null : prev))}
              onClick={() => onSelectPreset(preset)}
              title={`${preset.title} — Klik untuk terapkan ke segmen aktif, atau seret ke blok B-Roll di Timeline`}
              className={`group rounded-lg border p-1.5 transition-all cursor-grab active:cursor-grabbing select-none flex flex-col gap-1.5 ${
                isActive
                  ? 'border-[#EA580C] bg-[#1E140D] ring-1 ring-[#EA580C]/40'
                  : 'border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] hover:bg-[#11161F]'
              }`}
            >
              <div className="relative overflow-hidden rounded">
                <PresetThumbnailCanvas
                  preset={preset}
                  accentColor={accentColor}
                  styleProfile={styleProfile}
                  hovered={hoveredTpl === preset.template}
                />
                <span className="pointer-events-none absolute top-1 left-1 inline-flex items-center px-1 py-0.5 rounded bg-black/65 text-[#94A3B8] opacity-75 group-hover:opacity-100">
                  <GripVertical className="w-2.5 h-2.5" />
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPreset(preset);
                  }}
                  title={`Terapkan ${preset.title} ke segmen ini`}
                  className={`absolute top-1 right-1 w-5 h-5 rounded flex items-center justify-center transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#EA580C] text-white'
                      : 'bg-black/70 text-[#CBD5E1] hover:bg-[#EA580C] hover:text-white border border-white/15'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
              <div className="px-0.5 min-w-0">
                <p
                  className={`text-[11px] font-semibold truncate ${
                    isActive ? 'text-white' : 'text-[#E2E8F0]'
                  }`}
                >
                  {preset.title}
                </p>
                <p className="text-[10px] text-[#94A3B8] truncate leading-tight">
                  {preset.subtitle}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});
