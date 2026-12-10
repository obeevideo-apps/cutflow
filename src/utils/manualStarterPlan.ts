import {
  DEFAULT_CAPTION_FONT_SCALE,
  STYLE_PRESETS,
  type BRollMotionGraphic,
  type CameraMotionType,
  type EditingPlan,
  type EditSegment,
  type SfxType,
} from '../types/editor';

const TRENDING_STARTER_GRAPHICS: BRollMotionGraphic[] = [
  {
    template: 'headline_highlight',
    kicker: 'FAKTA UTAMA',
    title: 'Kenapa Banyak Orang Gagal Melihat Peluang Ini',
    highlight_text: 'Strategi Berbasis Data',
    metric_value: '',
    metric_label: '',
    chart_direction: 'up',
    compare_left: '',
    compare_right: '',
  },
  {
    template: 'social_proof_card',
    kicker: '@creator.insider · Viral Thread',
    title: 'Kreator yang pakai B-Roll dinamis tiap 3 detik naik retensinya hingga 2x lipat.',
    highlight_text: 'naik retensinya hingga 2x lipat',
    metric_value: '24.8K',
    metric_label: 'Disimpan · Terbukti',
    chart_direction: 'up',
    compare_left: '',
    compare_right: '',
  },
  {
    template: 'dashboard_mockup',
    kicker: 'analytics.cutflow.studio',
    title: 'Performa Retensi Penonton',
    highlight_text: '',
    metric_value: '+185%',
    metric_label: 'Rata-rata tonton penuh',
    chart_direction: 'up',
    compare_left: '',
    compare_right: '',
  },
  {
    template: 'checklist_steps',
    kicker: '3 ATURAN REELS VIRAL',
    title: 'Formula Editing Saat Ini',
    highlight_text: 'Ganti B-Roll tiap 3 detik',
    metric_value: '',
    metric_label: '',
    chart_direction: 'up',
    compare_left: 'Hook visual di 2 detik awal',
    compare_right: 'SFX whoosh di tiap transisi',
  },
  {
    template: 'kinetic_quote',
    kicker: 'PRINSIP KONTEN',
    title: 'Perhatian penonton adalah mata uang paling mahal hari ini.',
    highlight_text: 'mata uang paling mahal',
    metric_value: '',
    metric_label: '',
    chart_direction: 'up',
    compare_left: '',
    compare_right: '',
  },
  {
    template: 'roadmap_timeline',
    kicker: 'ALUR EKSEKUSI',
    title: 'Dari Video Mentah ke Viral',
    highlight_text: 'Tambah B-Roll Trend',
    metric_value: '',
    metric_label: '',
    chart_direction: 'up',
    compare_left: 'Potong Jeda Hening',
    compare_right: 'Render & Publikasi',
  },
  {
    template: 'big_stat',
    kicker: 'DATA STATISTIK',
    title: 'Angka Dampak Utama',
    highlight_text: '',
    metric_value: '80%',
    metric_label: 'Ubah angka & keterangan di Inspektor Segmen',
    chart_direction: 'up',
    compare_left: '',
    compare_right: '',
  },
  {
    template: 'trend_chart',
    kicker: 'TREN PERTUMBUHAN',
    title: 'Pergerakan Grafik Pasar',
    highlight_text: '',
    metric_value: '+145%',
    metric_label: 'Pertumbuhan dalam 12 bulan terakhir',
    chart_direction: 'up',
    compare_left: '',
    compare_right: '',
  },
  {
    template: 'comparison_card',
    kicker: 'PERBANDINGAN',
    title: 'Cara Lama vs Cara Baru',
    highlight_text: '',
    metric_value: '',
    metric_label: '',
    chart_direction: 'volatile',
    compare_left: 'Cara Lama: Talking Head Statis',
    compare_right: 'Cara Baru: Visual Dinamis & B-Roll',
  },
  {
    template: 'chat_popup',
    kicker: 'Klien Bisnis',
    title: 'Percakapan DM',
    highlight_text: 'Sisipkan B-Roll dinamis tiap 3 detik!',
    metric_value: '',
    metric_label: '',
    chart_direction: 'up',
    compare_left: 'Kenapa video saya sering di-skip di awal?',
    compare_right: 'Mantap, langsung dicoba!',
  },
  {
    template: 'search_bar',
    kicker: 'google.com/search',
    title: 'cara menaikkan retensi video shorts',
    highlight_text: 'Hook visual + motion graphic tiap 3 detik',
    metric_value: '2.1M hasil',
    metric_label: 'Variasi B-Roll menjaga fokus penonton hingga akhir durasi.',
    chart_direction: 'up',
    compare_left: '',
    compare_right: '',
  },
  {
    template: 'photo_collage',
    kicker: 'ARSIP DOKUMENTER',
    title: 'Bukti Perubahan Visual',
    highlight_text: 'Retensi Naik 2x',
    metric_value: 'TERBUKTI',
    metric_label: '',
    chart_direction: 'up',
    compare_left: 'Visual Polos',
    compare_right: 'B-Roll Dinamis',
  },
];

const EMPTY_MG: BRollMotionGraphic = {
  template: 'none',
  kicker: '',
  title: '',
  highlight_text: '',
  metric_value: '',
  metric_label: '',
  chart_direction: 'up',
  compare_left: '',
  compare_right: '',
};

/**
 * Creates a clean, manual starter timeline matching the uploaded video duration
 * so users can still edit captions, trending B-Roll motion graphics, and render
 * even when external AI API quotas are temporarily exhausted.
 */
export function createManualEditingPlan(
  durationSec: number,
  selectedStyle: string
): EditingPlan {
  const safeDuration = Math.max(6, Math.min(180, Number.isFinite(durationSec) ? durationSec : 18));
  const preset = STYLE_PRESETS.find((p) => p.id === selectedStyle);
  const isRaymond = selectedStyle === 'raymond_explainer';
  const segLen = isRaymond ? 3.2 : 3.0;
  const count = Math.max(2, Math.round(safeDuration / segLen));
  const actualStep = safeDuration / count;

  const motions: CameraMotionType[] = ['zoom_in', 'static', 'zoom_out', 'zoom_in', 'shake'];
  const sfxList: SfxType[] = ['whoosh', 'pop', 'none', 'riser', 'bass_drop'];

  const segments: EditSegment[] = [];
  let mgCursor = 0;

  for (let i = 0; i < count; i++) {
    const start = Number((i * actualStep).toFixed(2));
    const end = Number((i === count - 1 ? safeDuration : (i + 1) * actualStep).toFixed(2));
    const duration = Number(Math.max(1.5, end - start).toFixed(2));

    // Activate trending B-Roll motion graphics on alternating segments (and more densely for explainer/viral styles)
    const useMg = isRaymond ? i % 2 === 1 || i === 0 : i % 2 === 1;
    const mg: BRollMotionGraphic = useMg
      ? { ...TRENDING_STARTER_GRAPHICS[mgCursor++ % TRENDING_STARTER_GRAPHICS.length] }
      : { ...EMPTY_MG };

    segments.push({
      segment_id: i + 1,
      start_time: start,
      end_time: end,
      duration,
      transcript_excerpt: `Segmen manual #${i + 1} — sunting teks caption & motion graphic di Inspektor Segmen.`,
      intonation_mood: i === 0 ? 'hook pembuka' : useMg ? 'penjelasan data' : 'penekanan utama',
      caption: {
        text: i === 0 ? 'POIN PENTING INI' : `SEGMEN EDITING #${i + 1}`,
        highlight_word: i === 0 ? 'PENTING' : `#${i + 1}`,
        animation: i === 0 ? 'punch_impact' : 'pop_scale',
        position: useMg ? 'lower_third' : 'center',
        font_scale: DEFAULT_CAPTION_FONT_SCALE,
      },
      camera_motion: {
        type: motions[i % motions.length],
        intensity: 0.6,
        trigger_reason: 'Preset template manual (dapat disesuaikan di Inspektor).',
      },
      b_roll: {
        needed: useMg,
        stock_search_query_en: useMg ? 'business finance chart dark screen' : '',
        visual_note: useMg
          ? `Motion Graphic B-Roll (${mg.template}) siap diedit di Inspektor.`
          : 'Kamera pembicara utama.',
        motion_graphic: mg,
      },
      sfx: {
        type: sfxList[i % sfxList.length],
        sync_point: 'start',
        volume_db: -8,
      },
    });
  }

  return {
    selected_style: selectedStyle,
    video_summary: `Timeline starter manual (${count} segmen, gaya ${selectedStyle}). Edit teks, angka grafik, dan template B-Roll di Inspektor Segmen lalu klik Render Video.`,
    total_duration_sec: Number(safeDuration.toFixed(2)),
    style_profile: {
      font_style: isRaymond ? 'Editorial Bold Sans' : 'Bold Dynamic Sans',
      primary_color: '#FFFFFF',
      highlight_color: preset?.accentHex || '#FACC15',
      pacing_rhythm: preset?.pacing || '2.5–3.5s cuts',
    },
    segments,
  };
}
