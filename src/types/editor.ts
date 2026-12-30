export type CameraMotionType = 'zoom_in' | 'zoom_out' | 'shake' | 'glitch' | 'static';

export type SfxType = 'whoosh' | 'pop' | 'bass_drop' | 'riser' | 'none';

export type SfxSyncPoint = 'start' | 'caption_in' | 'peak' | 'transition';

export type CaptionAnimation =
  | 'pop_scale'
  | 'slide_up'
  | 'glitch_reveal'
  | 'fade_clean'
  | 'punch_impact';

export type CaptionPosition = 'center' | 'lower_third' | 'upper_center';

export type CaptionBoxStyle =
  | 'none'
  | 'dark_box'
  | 'accent_box'
  | 'white_box'
  | 'neon_glow'
  | 'highlight_pill'
  | 'outline_thick';

export type TransitionType =
  | 'none'
  | 'fade_flash'
  | 'whip_pan_left'
  | 'zoom_blur'
  | 'slide_up'
  | 'glitch_cut'
  | 'crossfade'
  | 'whip_slide'
  | 'flash_white';

export interface TransitionSfxSuggestion {
  sfxType: SfxType;
  syncPoint: SfxSyncPoint;
  label: string;
}

export const TRANSITION_SFX_SYNC_MAP: Record<TransitionType, TransitionSfxSuggestion> = {
  none: { sfxType: 'none', syncPoint: 'start', label: 'Tanpa SFX otomatis' },
  fade_flash: { sfxType: 'riser', syncPoint: 'transition', label: 'riser · transition' },
  whip_pan_left: { sfxType: 'whoosh', syncPoint: 'transition', label: 'whoosh · transition' },
  zoom_blur: { sfxType: 'bass_drop', syncPoint: 'transition', label: 'bass_drop · transition' },
  slide_up: { sfxType: 'pop', syncPoint: 'start', label: 'pop · start' },
  glitch_cut: { sfxType: 'whoosh', syncPoint: 'transition', label: 'whoosh · transition' },
  crossfade: { sfxType: 'riser', syncPoint: 'transition', label: 'riser · transition' },
  whip_slide: { sfxType: 'whoosh', syncPoint: 'transition', label: 'whoosh · transition' },
  flash_white: { sfxType: 'riser', syncPoint: 'transition', label: 'riser · transition' },
};

export function getAutoSyncSfxForTransition(transition: TransitionType): TransitionSfxSuggestion {
  return TRANSITION_SFX_SYNC_MAP[transition] ?? TRANSITION_SFX_SYNC_MAP.none;
}

export type ColorFilterPreset =
  | 'none'
  | 'cinematic_teal'
  | 'vibrant_reels'
  | 'warm_story'
  | 'bw_doc';

export interface ColorFilterConfig {
  preset: ColorFilterPreset;
  brightness: number; // 70 - 130 (%)
  contrast: number;   // 70 - 140 (%)
  saturate: number;   // 0 - 160 (%)
}

export interface BgmTimingConfig {
  start_sec: number;
  duration_sec: number;
  trim_start_sec?: number;
}

export interface AudioMixConfig {
  voiceVolume: number; // 0 - 1
  bgmVolume: number;   // 0 - 1
  sfxVolume: number;   // 0 - 1
  bgmName?: string;
  bgmTiming?: BgmTimingConfig;
  autoDucking?: boolean;
  narratorVolume?: number; // 0 - 1 (default 1)
  narratorProvider?: 'gemini' | 'edge' | 'elevenlabs';
  narratorVoiceId?: string;
  narratorCustomVoiceId?: string;
  narratorRatePercent?: number; // -40 .. +50 (Edge TTS)
  narratorPitchPercent?: number; // -25 .. +25 (Edge TTS)
  narratorDucking?: boolean; // default true (-10 dB BGM while narrator speaks)
}

export type ToggleableTrackKey = 'footage' | 'caption' | 'motion' | 'broll' | 'sfx' | 'bgm';

export type TrackVisibilityMap = Record<ToggleableTrackKey, boolean>;

export const DEFAULT_TRACK_VISIBILITY: TrackVisibilityMap = {
  footage: true,
  caption: true,
  motion: true,
  broll: true,
  sfx: true,
  bgm: true,
};

export const COLOR_FILTER_PRESETS: Array<{
  id: ColorFilterPreset;
  label: string;
  brightness: number;
  contrast: number;
  saturate: number;
  extraFilter?: string;
}> = [
  { id: 'none', label: 'Asli (Netral)', brightness: 100, contrast: 100, saturate: 100 },
  {
    id: 'cinematic_teal',
    label: 'Cinematic Moody',
    brightness: 98,
    contrast: 114,
    saturate: 108,
    extraFilter: 'hue-rotate(-6deg)',
  },
  { id: 'vibrant_reels', label: 'Vibrant Reels', brightness: 104, contrast: 110, saturate: 130 },
  {
    id: 'warm_story',
    label: 'Warm Sunset',
    brightness: 103,
    contrast: 105,
    saturate: 116,
    extraFilter: 'sepia(14%)',
  },
  {
    id: 'bw_doc',
    label: 'Mono Dokumenter',
    brightness: 100,
    contrast: 122,
    saturate: 0,
    extraFilter: 'grayscale(100%)',
  },
];

export type MotionGraphicTemplate =
  | 'none'
  | 'headline_highlight'
  | 'trend_chart'
  | 'big_stat'
  | 'comparison_card'
  | 'social_proof_card'
  | 'checklist_steps'
  | 'kinetic_quote'
  | 'roadmap_timeline'
  | 'dashboard_mockup'
  | 'chat_popup'
  | 'search_bar'
  | 'photo_collage'
  | 'news_article_clip'
  | 'chat_bubble_exchange'
  | 'notification_pop'
  | 'browser_frame_scroll'
  | 'donut_progress_metric'
  | 'split_pros_cons'
  | 'definition_card'
  | 'step_progress_bar';

export type ChartDirection = 'up' | 'down' | 'volatile';

export interface BRollMotionGraphic {
  template: MotionGraphicTemplate;
  kicker: string;
  title: string;
  highlight_text: string;
  metric_value: string;
  metric_label: string;
  chart_direction: ChartDirection;
  compare_left: string;
  compare_right: string;
}

export interface TrackTimingWindow {
  offset_sec: number;
  duration_sec: number;
  /** Optional absolute start time on the global timeline (0 .. totalDuration) for segment-independent placement */
  timeline_start_sec?: number;
}

export type SpeedCurvePreset =
  | 'normal'
  | 'montage'
  | 'hero'
  | 'bullet'
  | 'jump_cut'
  | 'flash_in'
  | 'flash_out';

export interface FootageTrackMeta {
  layer: number; // 0 = Footage 1 (Bawah/Dasar), 1 = Footage 2 (Atas), dst.
  name?: string;
  visible?: boolean;
  muted?: boolean;
}

export interface FootageMediaAsset {
  id: string;
  file: File;
  url: string;
  name: string;
  duration: number;
}

export interface VideoClip {
  clip_id: number;
  timeline_start: number;
  duration: number;
  source_start: number;
  source_end: number;
  playback_rate?: number;
  speed_curve?: SpeedCurvePreset;
  preserve_pitch?: boolean;
  muted?: boolean;
  label?: string;
  /** Layer tumpukan track footage: 0 = Bawah (dasar), 1+ = Atas (menimpa layer bawah) */
  layer?: number;
  /** ID sumber file video lokal untuk multi-video; undefined = video utama */
  media_id?: string;
  /** Nama file tampilan untuk klip yang memakai video tambahan */
  media_name?: string;
  /** Mode tampilan saat ditumpuk (default fullscreen, atau overlay PIP) */
  overlay?: BRollOverlayConfig;
  /** Posisi crop horizontal 0–100% (0=kiri, 50=tengah, 100=kanan) untuk framing 16:9 → 9:16 */
  crop_x?: number;
}

export type BRollDisplayMode = 'fullscreen' | 'overlay';

export type BRollOverlayPosition =
  | 'top_center'
  | 'top_left'
  | 'top_right'
  | 'center'
  | 'bottom_left'
  | 'bottom_right';

export interface BRollOverlayConfig {
  mode: BRollDisplayMode;
  position: BRollOverlayPosition;
  scale: number;
  opacity: number;
}

export const DEFAULT_CAPTION_FONT_SCALE = 0.65;

export interface CaptionColorPalette {
  id: string;
  label: string;
  textColor: string;
  highlightColor: string;
}

export const CAPTION_COLOR_PALETTES: CaptionColorPalette[] = [
  { id: 'classic_gold', label: 'Putih · Emas', textColor: '#FFFFFF', highlightColor: '#FACC15' },
  { id: 'hormozi_green', label: 'Putih · Hijau', textColor: '#FFFFFF', highlightColor: '#22C55E' },
  { id: 'cutflow_orange', label: 'Putih · Oranye', textColor: '#FFFFFF', highlightColor: '#F97316' },
  { id: 'electric_cyan', label: 'Putih · Cyan', textColor: '#FFFFFF', highlightColor: '#38BDF8' },
  { id: 'viral_rose', label: 'Putih · Pink', textColor: '#FFFFFF', highlightColor: '#FB7185' },
  { id: 'cream_amber', label: 'Krem · Kuning', textColor: '#FEF3C7', highlightColor: '#F59E0B' },
  { id: 'mint_white', label: 'Mint · Putih', textColor: '#6EE7B7', highlightColor: '#FFFFFF' },
  { id: 'slate_gold', label: 'Abu · Emas', textColor: '#E2E8F0', highlightColor: '#FDE047' },
];

export type CaptionTextCase = 'original' | 'uppercase' | 'sentence' | 'capitalize';

export interface CaptionConfig {
  text: string;
  highlight_word: string;
  animation: CaptionAnimation;
  position: CaptionPosition;
  box_style?: CaptionBoxStyle;
  text_case?: CaptionTextCase;
  font_scale?: number;
  text_color?: string;
  highlight_color?: string;
  timing?: TrackTimingWindow;
}

export interface CameraMotionConfig {
  type: CameraMotionType;
  intensity: number;
  trigger_reason: string;
  timing?: TrackTimingWindow;
}

export interface BRollConfig {
  needed: boolean;
  stock_search_query_en: string;
  visual_note: string;
  motion_graphic?: BRollMotionGraphic;
  overlay?: BRollOverlayConfig;
  timing?: TrackTimingWindow;
}

export interface SfxConfig {
  type: SfxType;
  sync_point: SfxSyncPoint;
  volume_db: number;
  timing?: TrackTimingWindow;
}

export interface EditSegment {
  segment_id: number;
  start_time: number;
  end_time: number;
  duration: number;
  transcript_excerpt: string;
  intonation_mood: string;
  caption: CaptionConfig;
  camera_motion: CameraMotionConfig;
  b_roll: BRollConfig;
  sfx: SfxConfig;
  transition?: TransitionType;
  playback_rate?: number;
}

export type StyleThemePackId =
  | 'apple_clean'
  | 'documentary_editorial'
  | 'saas_modern'
  | 'viral_retention';

export type CardVisualTheme =
  | 'glass_clean'
  | 'editorial_paper'
  | 'saas_dashboard'
  | 'bold_kinetic';

export interface StyleProfile {
  font_style: string;
  primary_color: string;
  highlight_color: string;
  pacing_rhythm: string;
  theme_pack?: StyleThemePackId;
  card_style?: CardVisualTheme;
}

export interface StyleThemePack {
  id: StyleThemePackId;
  label: string;
  tagline: string;
  cardVisualStyle: CardVisualTheme;
  style_profile: StyleProfile;
  captionDefaults: {
    animation: CaptionAnimation;
    box_style: CaptionBoxStyle;
    text_color: string;
    highlight_color: string;
    position: CaptionPosition;
  };
}

export const STYLE_THEME_PACKS: StyleThemePack[] = [
  {
    id: 'apple_clean',
    label: 'Apple Clean',
    tagline: 'Sans-serif bersih, kartu glassmorphism halus, animasi fade + slide lembut.',
    cardVisualStyle: 'glass_clean',
    style_profile: {
      font_style: '"Inter", "Plus Jakarta Sans", sans-serif',
      primary_color: '#F8FAFC',
      highlight_color: '#38BDF8',
      pacing_rhythm: '2.5–3.5 detik / potong',
      theme_pack: 'apple_clean',
      card_style: 'glass_clean',
    },
    captionDefaults: {
      animation: 'fade_clean',
      box_style: 'none',
      text_color: '#F8FAFC',
      highlight_color: '#38BDF8',
      position: 'lower_third',
    },
  },
  {
    id: 'documentary_editorial',
    label: 'Documentary Editorial',
    tagline: 'Serif + Bold Sans berwibawa dengan sorotan krem/kuning hangat.',
    cardVisualStyle: 'editorial_paper',
    style_profile: {
      font_style: '"Playfair Display", "Merriweather", serif',
      primary_color: '#FEF3C7',
      highlight_color: '#F59E0B',
      pacing_rhythm: '3–4 detik / potong',
      theme_pack: 'documentary_editorial',
      card_style: 'editorial_paper',
    },
    captionDefaults: {
      animation: 'fade_clean',
      box_style: 'dark_box',
      text_color: '#FEF3C7',
      highlight_color: '#F59E0B',
      position: 'lower_third',
    },
  },
  {
    id: 'saas_modern',
    label: 'SaaS Modern',
    tagline: 'Aksen biru/ungu elektrik, kartu border tipis 1px, animasi spring/pop halus.',
    cardVisualStyle: 'saas_dashboard',
    style_profile: {
      font_style: '"Plus Jakarta Sans", "Inter", sans-serif',
      primary_color: '#FFFFFF',
      highlight_color: '#6366F1',
      pacing_rhythm: '2.5–3.5 detik / potong',
      theme_pack: 'saas_modern',
      card_style: 'saas_dashboard',
    },
    captionDefaults: {
      animation: 'pop_scale',
      box_style: 'dark_box',
      text_color: '#FFFFFF',
      highlight_color: '#38BDF8',
      position: 'lower_third',
    },
  },
  {
    id: 'viral_retention',
    label: 'Viral Retention',
    tagline: 'Editorial Bold Sans, aksen #FACC15, pacing cepat dengan pop_scale kontras tinggi.',
    cardVisualStyle: 'bold_kinetic',
    style_profile: {
      font_style: 'Editorial Bold Sans',
      primary_color: '#FFFFFF',
      highlight_color: '#FACC15',
      pacing_rhythm: '2–3 detik / potong',
      theme_pack: 'viral_retention',
      card_style: 'bold_kinetic',
    },
    captionDefaults: {
      animation: 'pop_scale',
      box_style: 'outline_thick',
      text_color: '#FFFFFF',
      highlight_color: '#FACC15',
      position: 'center',
    },
  },
];

export type VideoRotation = 0 | 90 | 180 | 270;

export interface CharacterAnchorRef {
  id: string;
  name: string;
  brand_tag?: string;
  prompt_anchor_en: string;
  outfit_en?: string;
}

export interface EditingPlan {
  selected_style: string;
  video_summary: string;
  total_duration_sec: number;
  style_profile: StyleProfile;
  segments: EditSegment[];
  video_clips?: VideoClip[];
  footage_layers?: FootageTrackMeta[];
  color_filter?: ColorFilterConfig;
  audio_mix?: AudioMixConfig;
  video_rotation?: VideoRotation;
  aspect_mode?: '16:9' | '9:16';
  character_profile?: CharacterAnchorRef;
}

export interface StylePreset {
  id: string;
  label: string;
  pacing: string;
  description: string;
  accentHex: string;
  captionCase: 'uppercase' | 'title';
  fontWeight: string;
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'raymond_explainer',
    label: 'Raymond Chin Explainer',
    pacing: '2.5–3.5 detik / potong',
    description: 'B-Roll kolase headline ber-stabilo kuning, grafik tren animasi, angka statistik besar, dan kartu perbandingan.',
    accentHex: '#FACC15',
    captionCase: 'uppercase',
    fontWeight: 'font-extrabold',
  },
  {
    id: 'viral_retention',
    label: 'Viral Retention',
    pacing: '2–3 detik / potong',
    description: 'Hook agresif, variasi zoom dan glitch cepat, highlight kontras tinggi untuk Reels dan TikTok.',
    accentHex: '#FACC15',
    captionCase: 'uppercase',
    fontWeight: 'font-extrabold',
  },
  {
    id: 'hormozi_kinetic',
    label: 'Hormozi Kinetic',
    pacing: '2–3 detik / potong',
    description: 'Teks tebal berenergi tinggi, penekanan punchline dengan zoom_in, shake, dan SFX pop rapat.',
    accentHex: '#22C55E',
    captionCase: 'uppercase',
    fontWeight: 'font-extrabold',
  },
  {
    id: 'cinematic_doc',
    label: 'Cinematic Documentary',
    pacing: '3–4 detik / potong',
    description: 'Pacing atmosferik, zoom halus atau static, banyak B-Roll sinematik dengan riser dan bass_drop.',
    accentHex: '#F59E0B',
    captionCase: 'title',
    fontWeight: 'font-semibold',
  },
  {
    id: 'clean_minimal',
    label: 'Clean Minimal Tech',
    pacing: '2.5–4 detik / potong',
    description: 'Tipografi rapi bergaya editorial teknologi, gerak kamera terkendali, transisi whoosh lembut.',
    accentHex: '#38BDF8',
    captionCase: 'title',
    fontWeight: 'font-bold',
  },
  {
    id: 'podcast_clip',
    label: 'Podcast Dynamic Clip',
    pacing: '2.5–3.5 detik / potong',
    description: 'Mengikuti intonasi dan jeda pembicara, zoom_in pada kutipan utama, B-Roll ilustratif selektif.',
    accentHex: '#FB7185',
    captionCase: 'uppercase',
    fontWeight: 'font-bold',
  },
  {
    id: 'tutorial_step',
    label: 'Tutorial & How-To (PIP)',
    pacing: '2.5–3.5 detik / potong',
    description: 'Checklist langkah & timeline tahapan dengan B-Roll Overlay mengambang agar pembicara tetap terlihat.',
    accentHex: '#38BDF8',
    captionCase: 'title',
    fontWeight: 'font-bold',
  },
  {
    id: 'news_breaking',
    label: 'Editorial & Breaking News',
    pacing: '2–3 detik / potong',
    description: 'Sorotan berita cepat, caption kotak aksen tegas, variasi glitch/whip slide, dan SFX whoosh rapat.',
    accentHex: '#EF4444',
    captionCase: 'uppercase',
    fontWeight: 'font-extrabold',
  },
  {
    id: 'finance_boardroom',
    label: 'Ekonomi & Data Pro',
    pacing: '2.5–3.5 detik / potong',
    description: 'Fokus dashboard analitik, grafik tren, angka statistik besar, dan warna korporat berwibawa.',
    accentHex: '#10B981',
    captionCase: 'uppercase',
    fontWeight: 'font-extrabold',
  },
  {
    id: 'storytelling_warm',
    label: 'Storytelling Hangat',
    pacing: '3–4 detik / potong',
    description: 'Tipografi kutipan kinetik, caption lower-third bersih, crossfade halus, dan nuansa emosional.',
    accentHex: '#FB923C',
    captionCase: 'title',
    fontWeight: 'font-semibold',
  },
];

export const PROMPT_DIRECTOR_CHIPS: Array<{ id: string; label: string; directive: string }> = [
  {
    id: 'pip_overlay',
    label: 'B-Roll Overlay PIP',
    directive: 'Gunakan B-Roll mode overlay PIP agar wajah pembicara tetap terlihat.',
  },
  {
    id: 'data_charts',
    label: 'Fokus Angka & Grafik',
    directive: 'Tonjolkan angka statistik dengan big_stat, trend_chart, dan dashboard_mockup.',
  },
  {
    id: 'strong_hook',
    label: 'Hook 3 Detik Kuat',
    directive: 'Buat 2 segmen pembuka sangat cepat dengan zoom_in/shake dan SFX punchy.',
  },
  {
    id: 'contrast_caption',
    label: 'Caption Kontras Tinggi',
    directive: 'Gunakan kata kunci tegas <= 3 kata dengan sorotan kontras tinggi.',
  },
];

export interface SampleBrief {
  id: string;
  title: string;
  durationSec: number;
  recommendedStyle: string;
  transcript: string;
  visualContext: string;
}

export const SAMPLE_BRIEFS: SampleBrief[] = [
  {
    id: 'raymond_business',
    title: 'Analisis Bisnis: Kenapa 80% Startup Gagal?',
    durationSec: 20,
    recommendedStyle: 'raymond_explainer',
    transcript:
      'Tahukah kamu, hampir 80 persen bisnis baru tutup sebelum tahun ketiga? Masalahnya bukan di produk yang jelek, tapi arus kas yang bocor! Lihat bedanya: bisnis amatir fokus bakar uang untuk iklan, sedangkan bisnis tahan banting fokus menjaga margin bersih naik minimal 25 persen setiap kuartal. Kalau cashflow sehat, krisis pun bisa jadi peluang.',
    visualContext:
      'Pembicara menjelaskan analisis bisnis langsung ke kamera bergaya edukasi finansial Raymond Chin. Intonasi tajam saat menyebut 80 persen, jeda singkat sebelum mengungkap penyebab arus kas, lalu membandingkan bisnis amatir vs bisnis tahan banting, serta menyebut kenaikan margin 25 persen.',
  },
  {
    id: 'retention_hook',
    title: 'Rahasia Retensi 3 Detik Pertama',
    durationSec: 18,
    recommendedStyle: 'viral_retention',
    transcript:
      'Kebanyakan kreator kehilangan 70 persen penonton di tiga detik pertama! Kenapa? Karena pembukaannya terlalu lambat dan visualnya datar. Mulai hari ini, ubah ritme potongmu jadi dua sampai empat detik. Tambahkan zoom cepat saat penekanan emosi, sisipkan B-Roll saat menjelaskan konsep, dan kunci perhatian mereka dengan efek suara whoosh yang presisi!',
    visualContext:
      'Pembicara berbicara langsung ke kamera di studio gelap dengan mikrofon boom arm. Intonasi tinggi dan tegas pada kalimat pembuka, jeda 0.5 detik setelah "Kenapa?", lalu tempo meningkat saat menyebut angka dan langkah teknis. Latar belakang statis sehingga butuh B-Roll ketika menjelaskan konsep retensi, timeline editing, dan grafik penonton.',
  },
  {
    id: 'coffee_story',
    title: 'Cerita Bisnis Kedai Kopi Lokal',
    durationSec: 20,
    recommendedStyle: 'cinematic_doc',
    transcript:
      'Dulu kedai kecil ini cuma punya dua meja kayu dan satu mesin espresso bekas. Banyak orang bilang kami bakal tutup dalam tiga bulan. Tapi kami fokus pada satu hal: kualitas biji kopi lokal dari petani Gayo. Perlahan antrean mulai memanjang setiap pagi, sampai akhirnya hari ini kami membuka cabang keempat.',
    visualContext:
      'Pendiri kedai duduk di dekat jendela dengan cahaya sore hangat. Intonasi reflektif dan melambat di awal, lalu menguat penuh kebanggaan saat menyebut petani Gayo dan cabang keempat. Visual berbicara di satu sudut statis sehingga memerlukan B-Roll biji kopi sangrai, mesin espresso, petani kopi, dan antrean pelanggan pagi.',
  },
];
