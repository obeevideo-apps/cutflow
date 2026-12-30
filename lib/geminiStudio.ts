import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';

export const MAX_VIDEO_BYTES = 150 * 1024 * 1024; // 150 MB via 2 MB stateless resumable chunks
const GEMINI_UPLOAD_ORIGIN = 'https://generativelanguage.googleapis.com';
const FILE_NAME_RE = /^files\/[a-z0-9-]+$/i;

const dailyQuotaExhaustedUntil = new Map<string, number>();

export function getGeminiApiKey(): string {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY belum tersedia di environment server. Pastikan GEMINI_API_KEY sudah diisi di Vercel Environment Variables (atau Settings > Secrets).'
    );
  }
  return apiKey;
}

export function getGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: getGeminiApiKey(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getSigningSecret(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`cutflow-resumable-v1:${getGeminiApiKey()}`)
    .digest();
}

export function signUploadUrl(uploadUrl: string): string {
  const payload = Buffer.from(uploadUrl, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyUploadToken(token: string): string {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Token unggahan tidak valid.');
  }
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Tanda tangan token unggahan tidak valid.');
  }

  const decodedUrl = Buffer.from(payload, 'base64url').toString('utf8');
  let parsed: URL;
  try {
    parsed = new URL(decodedUrl);
  } catch {
    throw new Error('URL sesi unggahan tidak valid.');
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'generativelanguage.googleapis.com' ||
    !parsed.pathname.startsWith('/upload/v1beta/files')
  ) {
    throw new Error('Tujuan unggahan tidak diizinkan.');
  }
  return parsed.toString();
}

export function assertValidGeminiFileName(fileName: string): string {
  const clean = String(fileName || '').trim();
  if (!FILE_NAME_RE.test(clean)) {
    throw new Error('Identifier file Gemini tidak valid.');
  }
  return clean;
}

export function assertValidGeminiFileUri(fileUri: string): string {
  const clean = String(fileUri || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error('URI file Gemini tidak valid.');
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'generativelanguage.googleapis.com' ||
    !parsed.pathname.startsWith('/v1beta/files/')
  ) {
    throw new Error('URI file Gemini tidak diizinkan.');
  }
  return parsed.toString();
}

export const SYSTEM_INSTRUCTION = `Kamu adalah AI Video Editor & Motion Director otomatis. Tugasmu adalah menganalisis video mentah (ucapan, intonasi, jeda, dan konteks visual) lalu menghasilkan rencana editing dinamis dalam format JSON murni tanpa teks pengantar atau penutup.

Aturan Analisis WAJIB:
1. Segmentasi Waktu: Pecah seluruh durasi video secara berurutan dan tanpa celah menjadi segmen pendek berdurasi 2.0 hingga 4.0 detik agar retensi penonton tetap tinggi. Pastikan start_time segmen pertama adalah 0.0, dan start_time segmen berikutnya sama dengan end_time segmen sebelumnya.
2. Efek Teks (Captions): Ekstrak kata kunci penting atau kalimat singkat dengan MAKSIMAL 4 KATA per layar (strict <= 4 kata) untuk dijadikan teks dinamis pada field caption.text. Tentukan 1 kata paling berdampak sebagai highlight_word yang ada di dalam caption.text.
3. Motion Camera: Tambahkan variasi gerakan kamera yang tepat — HANYA gunakan salah satu dari: "zoom_in", "zoom_out", "shake", "glitch", atau "static" — pada titik penekanan emosi, punchline, atau pergantian kalimat. Hindari mengulang gerakan yang sama terlalu sering secara monoton.
4. B-Roll Otomatis & Motion Graphic Explainer: Jika pembicara menjelaskan konsep, angka, tren, berita, opini viral, langkah/daftar, perbandingan, kutipan kunci, atau aksi tertentu yang visualnya datar/talking-head, set b_roll.needed = true dan berikan kata kunci pencarian video stok dalam BAHASA INGGRIS yang spesifik di stock_search_query_en. Selain itu, isi objek b_roll.motion_graphic:
   - Gunakan variasi template motion graphic yang sedang tren dan paling relevan dengan konteks segmen (WAJIB bervariasi untuk "raymond_explainer", "viral_retention", "hormozi_kinetic", "clean_minimal", dan "podcast_clip"):
     * "headline_highlight" (kolase potongan artikel/headline dengan efek stabilo kuning — isi kicker, title, highlight_text)
     * "trend_chart" (grafik garis tren animasi — isi kicker, metric_value misal "+25%"/"-40%", metric_label, chart_direction: "up"|"down"|"volatile")
     * "big_stat" (angka dampak besar — isi kicker, metric_value misal "80%"/"Rp 1,5 M", metric_label)
     * "comparison_card" (kartu perbandingan A vs B — isi title, compare_left, compare_right)
     * "social_proof_card" (kartu post/notifikasi viral bergaya X/Threads — isi kicker sebagai handle misal "@bisnis.id", title sebagai isi post, highlight_text, metric_value misal "24.8K", metric_label)
     * "checklist_steps" (daftar 3 poin/langkah animasi centang — isi kicker, title, compare_left sebagai poin 1, highlight_text sebagai poin 2, compare_right sebagai poin 3)
     * "kinetic_quote" (poster kutipan tipografi kinetik kontras tinggi — isi kicker, title sebagai kalimat kutipan, highlight_text sebagai frasa blok warna)
     * "roadmap_timeline" (alur progres 3 tahap 01-02-03 — isi kicker, title, compare_left sebagai tahap 1, highlight_text sebagai tahap 2, compare_right sebagai tahap 3)
     * "dashboard_mockup" (jendela UI analitik SaaS/bar chart modern — isi kicker sebagai domain/modul, title, metric_value, metric_label, chart_direction)
     * "chat_popup" (balon chat WA/DM pop-up untuk dialog/testimoni/storytelling — isi kicker sebagai nama kontak, compare_left sebagai pesan masuk, highlight_text sebagai balasan utama, compare_right sebagai balasan penutup opsional)
     * "search_bar" (animasi mengetik pertanyaan di kotak search bar + kartu hasil teratas — isi kicker sebagai domain misal "google.com/search", title sebagai kata kunci pencarian, highlight_text sebagai jawaban sorotan, metric_value misal "1.4M hasil", metric_label sebagai ringkasan)
     * "photo_collage" (kolase 3 polaroid dokumenter + selotip + stempel — isi kicker label arsip, title judul kolase, compare_left label foto 1, highlight_text label foto utama, compare_right label foto 3, metric_value kata stempel misal "TERBUKTI")
   - Jika segmen mempertahankan visual pembicara (b_roll.needed = false) atau hanya cocok video stok murni, set motion_graphic.template = "none".
5. Sound Effect (SFX): Tambahkan penanda efek suara — HANYA gunakan salah satu dari: "whoosh", "pop", "bass_drop", "riser", atau "none" — yang sinkron dengan kemunculan teks atau transisi motion.
6. Gaya Visual (selected_style): Sesuaikan seluruh pilihan gaya visual, ritme pacing, warna highlight, gaya font, intensitas motion, dan kepadatan SFX dengan parameter selected_style yang diberikan pengguna:
   - "raymond_explainer": editorial bisnis gelap, sorotan kuning (#FACC15), padukan B-Roll motion graphic variatif >= 50% segmen.
   - "tutorial_step": edukasi/how-to dengan checklist_steps & roadmap_timeline agar langkah jelas.
   - "news_breaking": sorotan berita cepat dengan headline_highlight, search_bar & variasi glitch/zoom.
   - "finance_boardroom": ekonomi/data pro dengan dashboard_mockup, trend_chart, dan big_stat.
   - "storytelling_warm": naratif hangat dengan kinetic_quote, photo_collage, chat_popup, transisi crossfade halus, dan posisi caption lower_third.
7. Audio Lock (Jika Diberikan Daftar Segmen Terkunci): Jika pengguna menyertakan daftar segmen terkunci (segment_id, start_time, end_time, duration, transcript_excerpt), PERTAHANKAN jumlah segmen, start_time, end_time, duration, dan transcript_excerpt persis sama, dan hanya arahkan ulang caption, camera_motion, b_roll, sfx, serta transition.

Output HARUS berupa JSON murni yang valid sesuai skema tanpa markdown fence atau komentar tambahan.`;

export const EDITING_PLAN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    selected_style: {
      type: Type.STRING,
      description: 'Parameter selected_style yang digunakan dalam rencana editing ini.',
    },
    video_summary: {
      type: Type.STRING,
      description:
        'Ringkasan singkat dalam Bahasa Indonesia mengenai ucapan, intonasi, jeda, dan konteks visual video.',
    },
    total_duration_sec: {
      type: Type.NUMBER,
      description: 'Total durasi video dalam detik.',
    },
    style_profile: {
      type: Type.OBJECT,
      properties: {
        font_style: { type: Type.STRING, description: 'Karakter tipografi yang sesuai selected_style.' },
        primary_color: { type: Type.STRING, description: 'Kode warna hex utama teks caption.' },
        highlight_color: { type: Type.STRING, description: 'Kode warna hex kata kunci sorotan.' },
        pacing_rhythm: { type: Type.STRING, description: 'Deskripsi ritme potong sesuai selected_style.' },
      },
      required: ['font_style', 'primary_color', 'highlight_color', 'pacing_rhythm'],
    },
    segments: {
      type: Type.ARRAY,
      description: 'Daftar segmen berurutan berdurasi 2–4 detik.',
      items: {
        type: Type.OBJECT,
        properties: {
          segment_id: { type: Type.INTEGER },
          start_time: { type: Type.NUMBER, description: 'Waktu mulai segmen dalam detik (misal 0.0).' },
          end_time: {
            type: Type.NUMBER,
            description: 'Waktu selesai segmen dalam detik (start_time + 2.0..4.0).',
          },
          duration: { type: Type.NUMBER, description: 'Durasi segmen dalam detik (antara 2.0 hingga 4.0).' },
          transcript_excerpt: {
            type: Type.STRING,
            description: 'Cuplikan ucapan atau konteks audio pada segmen ini.',
          },
          intonation_mood: {
            type: Type.STRING,
            description: 'Analisis singkat intonasi/emosi atau jeda pada segmen ini.',
          },
          caption: {
            type: Type.OBJECT,
            properties: {
              text: { type: Type.STRING, description: 'Teks caption dinamis MAKSIMAL 4 KATA per layar.' },
              highlight_word: { type: Type.STRING, description: 'Satu kata paling penting dari caption.text.' },
              animation: {
                type: Type.STRING,
                enum: ['pop_scale', 'slide_up', 'glitch_reveal', 'fade_clean', 'punch_impact'],
              },
              position: {
                type: Type.STRING,
                enum: ['center', 'lower_third', 'upper_center'],
              },
            },
            required: ['text', 'highlight_word', 'animation', 'position'],
          },
          camera_motion: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                enum: ['zoom_in', 'zoom_out', 'shake', 'glitch', 'static'],
              },
              intensity: { type: Type.NUMBER, description: 'Skala intensitas 0.1 hingga 1.0.' },
              trigger_reason: {
                type: Type.STRING,
                description: 'Alasan motion dipilih berdasarkan emosi/jeda.',
              },
            },
            required: ['type', 'intensity', 'trigger_reason'],
          },
          b_roll: {
            type: Type.OBJECT,
            properties: {
              needed: { type: Type.BOOLEAN },
              stock_search_query_en: {
                type: Type.STRING,
                description:
                  'Kata kunci pencarian video stok spesifik dalam bahasa Inggris jika needed=true, atau string kosong jika false.',
              },
              visual_note: {
                type: Type.STRING,
                description: 'Catatan arahan visual untuk B-Roll atau framing kamera.',
              },
              motion_graphic: {
                type: Type.OBJECT,
                description: 'Template B-Roll motion graphic otomatis bergaya viral/explainer modern.',
                properties: {
                  template: {
                    type: Type.STRING,
                    enum: [
                      'none',
                      'headline_highlight',
                      'trend_chart',
                      'big_stat',
                      'comparison_card',
                      'social_proof_card',
                      'checklist_steps',
                      'kinetic_quote',
                      'roadmap_timeline',
                      'dashboard_mockup',
                      'chat_popup',
                      'search_bar',
                      'photo_collage',
                      'news_article_clip',
                      'chat_bubble_exchange',
                      'notification_pop',
                      'browser_frame_scroll',
                      'donut_progress_metric',
                      'split_pros_cons',
                      'definition_card',
                      'step_progress_bar',
                    ],
                  },
                  kicker: {
                    type: Type.STRING,
                    description: 'Label singkat di atas kartu, handle sosial (@akun), atau URL bar.',
                  },
                  title: { type: Type.STRING, description: 'Judul singkat, isi post sosial, atau kalimat kutipan.' },
                  highlight_text: {
                    type: Type.STRING,
                    description: 'Frasa kunci stabilo/kutipan, atau poin/tahap ke-2 untuk checklist_steps/roadmap_timeline.',
                  },
                  metric_value: {
                    type: Type.STRING,
                    description: 'Angka utama untuk big_stat, trend_chart, dashboard_mockup, atau social_proof_card.',
                  },
                  metric_label: { type: Type.STRING, description: 'Keterangan singkat angka, grafik, atau metrik sosial.' },
                  chart_direction: {
                    type: Type.STRING,
                    enum: ['up', 'down', 'volatile'],
                  },
                  compare_left: {
                    type: Type.STRING,
                    description: 'Poin kiri (comparison_card), atau poin/tahap 1 (checklist_steps/roadmap_timeline).',
                  },
                  compare_right: {
                    type: Type.STRING,
                    description: 'Poin kanan (comparison_card), atau poin/tahap 3 (checklist_steps/roadmap_timeline).',
                  },
                },
                required: [
                  'template',
                  'kicker',
                  'title',
                  'highlight_text',
                  'metric_value',
                  'metric_label',
                  'chart_direction',
                  'compare_left',
                  'compare_right',
                ],
              },
            },
            required: ['needed', 'stock_search_query_en', 'visual_note', 'motion_graphic'],
          },
          sfx: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                enum: ['whoosh', 'pop', 'bass_drop', 'riser', 'none'],
              },
              sync_point: {
                type: Type.STRING,
                enum: ['start', 'caption_in', 'peak', 'transition'],
              },
              volume_db: {
                type: Type.NUMBER,
                description: 'Level volume SFX dalam dB (misal -6 hingga -14).',
              },
            },
            required: ['type', 'sync_point', 'volume_db'],
          },
          transition: {
            type: Type.STRING,
            enum: [
              'none',
              'fade_flash',
              'whip_pan_left',
              'zoom_blur',
              'slide_up',
              'glitch_cut',
              'crossfade',
              'whip_slide',
              'flash_white',
            ],
            description: 'Efek transisi masuk segmen ala CapCut (gunakan variasi atau "none").',
          },
        },
        required: [
          'segment_id',
          'start_time',
          'end_time',
          'duration',
          'transcript_excerpt',
          'intonation_mood',
          'caption',
          'camera_motion',
          'b_roll',
          'sfx',
        ],
      },
    },
  },
  required: ['selected_style', 'video_summary', 'total_duration_sec', 'style_profile', 'segments'],
};

export interface LockedSegmentInput {
  segment_id: number;
  start_time: number;
  end_time: number;
  duration: number;
  transcript_excerpt: string;
}

export function sanitizeEditingPlan(
  raw: Record<string, unknown>,
  selectedStyle: string,
  options?: { lockedSegments?: LockedSegmentInput[]; preferOverlay?: boolean }
) {
  const segmentsInput = Array.isArray(raw.segments) ? raw.segments : [];
  const lockedSegments = options?.lockedSegments;
  const preferOverlay = Boolean(options?.preferOverlay || selectedStyle === 'tutorial_step');
  const validMotions = new Set(['zoom_in', 'zoom_out', 'shake', 'glitch', 'static']);
  const validSfx = new Set(['whoosh', 'pop', 'bass_drop', 'riser', 'none']);
  const validTransitions = new Set([
    'none',
    'fade_flash',
    'whip_pan_left',
    'zoom_blur',
    'slide_up',
    'glitch_cut',
    'crossfade',
    'whip_slide',
    'flash_white',
  ]);
  const validMgTemplates = new Set([
    'none',
    'headline_highlight',
    'trend_chart',
    'big_stat',
    'comparison_card',
    'social_proof_card',
    'checklist_steps',
    'kinetic_quote',
    'roadmap_timeline',
    'dashboard_mockup',
    'chat_popup',
    'search_bar',
    'photo_collage',
    'news_article_clip',
    'chat_bubble_exchange',
    'notification_pop',
    'browser_frame_scroll',
    'donut_progress_metric',
    'split_pros_cons',
    'definition_card',
    'step_progress_bar',
  ]);
  const validChartDirs = new Set(['up', 'down', 'volatile']);

  const sourceList =
    lockedSegments && lockedSegments.length > 0
      ? lockedSegments.map((locked, idx) => {
          const aiSeg =
            (segmentsInput[idx] as Record<string, unknown> | undefined) ||
            (segmentsInput[segmentsInput.length - 1] as Record<string, unknown> | undefined) ||
            {};
          return { aiSeg, locked };
        })
      : segmentsInput.map((aiSeg) => ({
          aiSeg: (aiSeg && typeof aiSeg === 'object' ? aiSeg : {}) as Record<string, unknown>,
          locked: undefined as LockedSegmentInput | undefined,
        }));

  const normalizedSegments = sourceList.map(({ aiSeg: seg, locked }, idx: number) => {
    const startTime = locked
      ? Number(Number(locked.start_time).toFixed(2))
      : Number(Number(seg.start_time ?? idx * 3).toFixed(2));
    const endTime = locked
      ? Number(Number(locked.end_time).toFixed(2))
      : Number(Math.max(startTime + 0.5, Number(seg.end_time ?? startTime + 3)).toFixed(2));
    const duration = locked
      ? Number(Math.max(0.5, Number(locked.duration || endTime - startTime)).toFixed(2))
      : Number((endTime - startTime).toFixed(2));

    const cap = (seg.caption && typeof seg.caption === 'object' ? seg.caption : {}) as Record<
      string,
      unknown
    >;
    const rawCaptionText = String(cap.text ?? '').trim();
    const words = rawCaptionText.split(/\s+/).filter(Boolean).slice(0, 4);
    const captionText = words.join(' ') || 'FOKUS SEKARANG';

    const cam = (seg.camera_motion && typeof seg.camera_motion === 'object'
      ? seg.camera_motion
      : {}) as Record<string, unknown>;
    const camType = validMotions.has(String(cam.type)) ? String(cam.type) : 'static';

    const broll = (seg.b_roll && typeof seg.b_roll === 'object' ? seg.b_roll : {}) as Record<
      string,
      unknown
    >;
    const brollNeeded = Boolean(broll.needed);
    const mgRaw = (broll.motion_graphic && typeof broll.motion_graphic === 'object'
      ? broll.motion_graphic
      : {}) as Record<string, unknown>;
    const mgTemplate =
      brollNeeded && validMgTemplates.has(String(mgRaw.template))
        ? String(mgRaw.template)
        : 'none';

    const sfxObj = (seg.sfx && typeof seg.sfx === 'object' ? seg.sfx : {}) as Record<string, unknown>;
    const sfxType = validSfx.has(String(sfxObj.type)) ? String(sfxObj.type) : 'none';

    return {
      segment_id: idx + 1,
      start_time: startTime,
      end_time: endTime,
      duration,
      transcript_excerpt: locked
        ? String(locked.transcript_excerpt || seg.transcript_excerpt || '')
        : String(seg.transcript_excerpt ?? ''),
      intonation_mood: String(seg.intonation_mood ?? 'netral'),
      caption: {
        text: captionText,
        highlight_word: String(cap.highlight_word ?? words[0] ?? ''),
        animation: String(cap.animation ?? 'pop_scale'),
        position: String(cap.position ?? 'center'),
        font_scale: typeof cap.font_scale === 'number' ? cap.font_scale : 0.65,
      },
      camera_motion: {
        type: camType,
        intensity: Math.min(1, Math.max(0.1, Number(cam.intensity ?? 0.6))),
        trigger_reason: String(cam.trigger_reason ?? 'Penekanan ritme visual'),
      },
      b_roll: {
        needed: brollNeeded,
        stock_search_query_en: brollNeeded ? String(broll.stock_search_query_en ?? '') : '',
        visual_note: String(broll.visual_note ?? ''),
        ...(brollNeeded && preferOverlay
          ? {
              overlay: {
                mode: 'overlay' as const,
                position: 'top_center' as const,
                scale: 0.56,
                opacity: 1,
              },
            }
          : {}),
        motion_graphic: {
          template: mgTemplate,
          kicker: String(mgRaw.kicker ?? ''),
          title: String(mgRaw.title ?? ''),
          highlight_text: String(mgRaw.highlight_text ?? ''),
          metric_value: String(mgRaw.metric_value ?? ''),
          metric_label: String(mgRaw.metric_label ?? ''),
          chart_direction: validChartDirs.has(String(mgRaw.chart_direction))
            ? String(mgRaw.chart_direction)
            : 'up',
          compare_left: String(mgRaw.compare_left ?? ''),
          compare_right: String(mgRaw.compare_right ?? ''),
        },
      },
      sfx: {
        type: sfxType,
        sync_point: String(sfxObj.sync_point ?? 'start'),
        volume_db: Number(sfxObj.volume_db ?? -8),
      },
      transition: validTransitions.has(String(seg.transition)) ? String(seg.transition) : 'none',
      playback_rate: 1,
    };
  });

  const lastEnd =
    normalizedSegments.length > 0
      ? normalizedSegments[normalizedSegments.length - 1].end_time
      : Number(raw.total_duration_sec ?? 0);

  return {
    selected_style: String(raw.selected_style || selectedStyle),
    video_summary: String(raw.video_summary || ''),
    total_duration_sec:
      lockedSegments && lockedSegments.length > 0
        ? lastEnd
        : Number(Number(raw.total_duration_sec || lastEnd).toFixed(2)),
    style_profile: raw.style_profile || {
      font_style: 'Bold Modern Sans',
      primary_color: '#FFFFFF',
      highlight_color: '#FACC15',
      pacing_rhythm: '2–4s dynamic cuts',
    },
    segments: normalizedSegments,
  };
}

export function extractReadableError(err: unknown): {
  status: number;
  message: string;
  isTransient: boolean;
  isDailyQuotaExhausted: boolean;
} {
  const errObj = err as { status?: number; code?: number; message?: string };
  let status =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.code === 'number'
      ? errObj.code
      : 500;
  let message = String(errObj?.message || 'Terjadi kesalahan saat menganalisis video.');

  if (message.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(message) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error) {
        if (typeof parsed.error.code === 'number') status = parsed.error.code;
        if (parsed.error.message) message = parsed.error.message;
      }
    } catch {
      // Keep original message
    }
  }

  const lower = message.toLowerCase();
  const isDailyQuotaExhausted =
    (status === 429 || lower.includes('resource_exhausted')) &&
    (lower.includes('per day') || lower.includes('perday') || lower.includes('free_tier_requests'));

  const isTransient =
    !isDailyQuotaExhausted &&
    (status === 503 ||
      status === 429 ||
      status === 500 ||
      status === 502 ||
      status === 504 ||
      lower.includes('unavailable') ||
      lower.includes('high demand') ||
      lower.includes('overloaded') ||
      lower.includes('temporarily'));

  return {
    status: status >= 400 && status < 600 ? status : 500,
    message,
    isTransient,
    isDailyQuotaExhausted,
  };
}

export function mapAnalysisError(err: unknown): { status: number; error: string } {
  const { status, message, isDailyQuotaExhausted } = extractReadableError(err);
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || status === 403) {
    return {
      status: 403,
      error:
        'Akses Gemini API ditolak atau API key tidak valid. Periksa GEMINI_API_KEY di Environment Variables Vercel / Settings > Secrets.',
    };
  }
  if (isDailyQuotaExhausted) {
    return {
      status: 429,
      error:
        'Kuota harian gratis Gemini API (20 permintaan/hari) sudah habis. Gunakan API key berbayar di Environment Variables, tunggu reset harian, atau klik "Susun Timeline Manual" di bawah untuk langsung mengedit B-Roll Raymond Chin.',
    };
  }
  if (message.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return {
      status: 429,
      error:
        'Batas kecepatan permintaan Gemini API sedang penuh (429). Tunggu 30–60 detik lalu coba lagi, atau klik "Susun Timeline Manual".',
    };
  }
  if (
    status === 503 ||
    message.toLowerCase().includes('high demand') ||
    message.toLowerCase().includes('unavailable')
  ) {
    return {
      status: 503,
      error:
        'Server model Gemini sedang mengalami lonjakan trafik sementara (503). Tunggu beberapa detik lalu klik Analisis lagi, atau pakai "Susun Timeline Manual".',
    };
  }
  return { status, error: message };
}

export function normalizeMediaMimeType(rawMime: string): string {
  const base = String(rawMime || '').split(';')[0].trim().toLowerCase();
  if (base.startsWith('video/') || base.startsWith('audio/')) {
    return base;
  }
  return 'video/mp4';
}

export async function startGeminiResumableUpload(params: {
  fileName: string;
  mimeType: string;
  totalSize: number;
}): Promise<{ uploadToken: string; uploadUrl: string; chunkGranularity: number }> {
  const rawMime = String(params.mimeType || 'video/mp4').trim().toLowerCase();
  const baseMime = rawMime.split(';')[0].trim();
  const fileName = String(params.fileName || 'video.mp4').slice(0, 120);
  const totalSize = Number(params.totalSize || 0);

  if (!baseMime.startsWith('video/') && !baseMime.startsWith('audio/')) {
    const err = new Error('Format file tidak didukung. Unggah file video (.mp4, .mov, .webm) atau audio.');
    (err as unknown as { status: number }).status = 400;
    throw err;
  }
  const mimeType = baseMime;
  if (!Number.isFinite(totalSize) || totalSize <= 0) {
    const err = new Error('Ukuran file video tidak valid.');
    (err as unknown as { status: number }).status = 400;
    throw err;
  }
  if (totalSize > MAX_VIDEO_BYTES) {
    const err = new Error('Ukuran video melebihi batas maksimum 150 MB. Kompres ke 360p/540p terlebih dahulu.');
    (err as unknown as { status: number }).status = 413;
    throw err;
  }

  const apiKey = getGeminiApiKey();
  const res = await fetch(`${GEMINI_UPLOAD_ORIGIN}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'User-Agent': 'aistudio-build',
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(totalSize),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: fileName } }),
  });

  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(errText || `Gagal memulai sesi unggahan Gemini (${res.status}).`);
    (err as unknown as { status: number }).status = res.status;
    throw err;
  }

  const uploadUrl = res.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('Server Gemini tidak mengembalikan URL sesi unggahan.');
  }

  const rawGranularity = Number(res.headers.get('x-goog-upload-chunk-granularity') || 0);
  const EIGHT_MIB = 8 * 1024 * 1024;
  const chunkGranularity =
    Number.isFinite(rawGranularity) && rawGranularity >= 256 * 1024
      ? rawGranularity
      : EIGHT_MIB;

  return {
    uploadToken: signUploadUrl(uploadUrl),
    uploadUrl,
    chunkGranularity,
  };
}

export async function forwardGeminiResumableBuffer(params: {
  uploadToken: string;
  offset: number;
  isFinal: boolean;
  resolveOnly?: boolean;
  chunkBuffer?: Buffer;
}): Promise<{
  ok: true;
  uploadStatus: string;
  fileName?: string;
  fileUri?: string;
  mimeType?: string;
  state?: string;
}> {
  const uploadUrl = verifyUploadToken(params.uploadToken);
  const offset = Number(params.offset);
  if (!Number.isFinite(offset) || offset < 0) {
    const err = new Error('Offset potongan unggahan tidak valid.');
    (err as unknown as { status: number }).status = 400;
    throw err;
  }

  if (params.resolveOnly) {
    const finalizeRes = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        'User-Agent': 'aistudio-build',
        'Content-Length': '0',
        'X-Goog-Upload-Offset': String(offset),
        'X-Goog-Upload-Command': 'finalize',
      },
    });

    if (!finalizeRes.ok) {
      const errText = await finalizeRes.text();
      const err = new Error(
        errText || `Gagal menyelesaikan sesi unggahan di Gemini (${finalizeRes.status}).`
      );
      (err as unknown as { status: number }).status = finalizeRes.status;
      throw err;
    }

    const uploadStatus = finalizeRes.headers.get('x-goog-upload-status') || 'final';
    const data = (await finalizeRes.json()) as {
      file?: { name?: string; uri?: string; mimeType?: string; state?: string };
    };
    const file = data?.file;
    if (!file?.name || !file?.uri) {
      throw new Error('Server Gemini tidak mengembalikan referensi file setelah finalisasi.');
    }

    return {
      ok: true,
      uploadStatus,
      fileName: file.name,
      fileUri: file.uri,
      mimeType: normalizeMediaMimeType(file.mimeType || 'video/mp4'),
      state: file.state || 'PROCESSING',
    };
  }

  const chunk = params.chunkBuffer;
  if (!chunk || chunk.length === 0) {
    const err = new Error('Data potongan unggahan kosong.');
    (err as unknown as { status: number }).status = 400;
    throw err;
  }

  const command = params.isFinal ? 'upload, finalize' : 'upload';
  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'User-Agent': 'aistudio-build',
      'Content-Length': String(chunk.length),
      'X-Goog-Upload-Offset': String(offset),
      'X-Goog-Upload-Command': command,
    },
    body: new Uint8Array(chunk),
  });

  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(errText || `Gagal mengunggah potongan ke Gemini (${res.status}).`);
    (err as unknown as { status: number }).status = res.status;
    throw err;
  }

  const uploadStatus = res.headers.get('x-goog-upload-status') || (params.isFinal ? 'final' : 'active');
  if (params.isFinal) {
    const data = (await res.json()) as {
      file?: { name?: string; uri?: string; mimeType?: string; state?: string };
    };
    const file = data?.file;
    if (!file?.name || !file?.uri) {
      throw new Error('Server Gemini tidak mengembalikan referensi file setelah unggahan selesai.');
    }
    return {
      ok: true,
      uploadStatus,
      fileName: file.name,
      fileUri: file.uri,
      mimeType: normalizeMediaMimeType(file.mimeType || 'video/mp4'),
      state: file.state || 'PROCESSING',
    };
  }

  return { ok: true, uploadStatus };
}

export async function forwardGeminiResumableChunk(params: {
  uploadToken: string;
  offset: number;
  isFinal: boolean;
  resolveOnly?: boolean;
  chunkBase64?: string;
}) {
  const chunkBuffer = params.resolveOnly
    ? undefined
    : Buffer.from(String(params.chunkBase64 || ''), 'base64');
  return forwardGeminiResumableBuffer({
    uploadToken: params.uploadToken,
    offset: params.offset,
    isFinal: params.isFinal,
    resolveOnly: params.resolveOnly,
    chunkBuffer,
  });
}

export async function getGeminiFileStatus(fileNameInput: string): Promise<{
  name: string;
  uri: string;
  mimeType: string;
  state: string;
}> {
  const fileName = assertValidGeminiFileName(fileNameInput);
  const ai = getGeminiClient();
  const info = await ai.files.get({ name: fileName });
  return {
    name: info.name || fileName,
    uri: info.uri || '',
    mimeType: info.mimeType || 'video/mp4',
    state: String(info.state || 'PROCESSING'),
  };
}

async function generatePlanWithRetry(
  ai: GoogleGenAI,
  parts: Array<Record<string, unknown>>
) {
  const now = Date.now();
  const candidates: Array<{ model: string; maxTries: number }> = [
    { model: 'gemini-4-hydrogen', maxTries: 2 },
    { model: 'gemini-3.1-flash-lite', maxTries: 2 },
  ];

  let lastError: unknown;
  let hadDailyQuotaError = false;

  for (const { model, maxTries } of candidates) {
    const blockedUntil = dailyQuotaExhaustedUntil.get(model) || 0;
    if (blockedUntil > now) {
      hadDailyQuotaError = true;
      continue;
    }

    for (let attempt = 0; attempt < maxTries; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
      }
      try {
        return await ai.models.generateContent({
          model,
          contents: { parts },
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: EDITING_PLAN_SCHEMA,
          },
        });
      } catch (err) {
        lastError = err;
        const info = extractReadableError(err);
        console.warn(
          `[analyze-video] ${model} try ${attempt + 1}/${maxTries} failed (${info.status}): ${info.message}`
        );

        if (info.isDailyQuotaExhausted) {
          dailyQuotaExhaustedUntil.set(model, Date.now() + 10 * 60 * 1000);
          hadDailyQuotaError = true;
          break;
        }
        if (!info.isTransient) {
          throw err;
        }
      }
    }
  }

  if (lastError) {
    throw lastError;
  }
  if (hadDailyQuotaError) {
    const err = new Error('Generate content requests per day limit exceeded on Free Tier.');
    (err as unknown as { status: number }).status = 429;
    throw err;
  }
  throw new Error('Gagal menghubungi layanan Gemini API.');
}

export async function runStatelessAnalysis(body: Record<string, unknown>): Promise<{
  plan: ReturnType<typeof sanitizeEditingPlan>;
  rawJson: string;
}> {
  const ai = getGeminiClient();
  const selectedStyle = String(body.selected_style || 'viral_retention').trim();
  const directorNotes = String(body.director_notes || '').trim();
  const durationHint = body.duration_sec ? Number(body.duration_sec) : undefined;
  const fileUriInput = String(body.file_uri || '').trim();
  const fileNameInput = String(body.file_name || '').trim();
  const mimeTypeInput = String(body.mime_type || 'video/mp4').trim();

  const audioLock = Boolean(body.audio_lock);
  const rawLockedSegments = Array.isArray(body.locked_segments) ? body.locked_segments : [];
  const lockedSegments: LockedSegmentInput[] | undefined =
    audioLock && rawLockedSegments.length > 0
      ? rawLockedSegments.slice(0, 60).map((s: unknown, idx: number) => {
          const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
          const start = Number(obj.start_time ?? idx * 3);
          const end = Number(obj.end_time ?? start + 3);
          return {
            segment_id: idx + 1,
            start_time: Number.isFinite(start) ? start : idx * 3,
            end_time: Number.isFinite(end) ? end : start + 3,
            duration: Math.max(0.5, Number(obj.duration ?? end - start)),
            transcript_excerpt: String(obj.transcript_excerpt ?? '').slice(0, 300),
          };
        })
      : undefined;
  const preferOverlay = /overlay\s*pip|picture.in.picture/i.test(directorNotes);

  const lockedPromptBlock = lockedSegments
    ? `\nAUDIO LOCK AKTIF — PERTAHANKAN TEPAT ${lockedSegments.length} SEGMEN INI TANPA MENGUBAH WAKTU ATAU UCAPANNYA:\n${JSON.stringify(
        lockedSegments
      )}`
    : '';

  const parts: Array<Record<string, unknown>> = [];
  let cleanupFileName: string | null = null;

  try {
    if (fileUriInput) {
      const safeUri = assertValidGeminiFileUri(fileUriInput);
      if (fileNameInput) {
        cleanupFileName = assertValidGeminiFileName(fileNameInput);
      }

      parts.push({
        fileData: {
          fileUri: safeUri,
          mimeType: normalizeMediaMimeType(mimeTypeInput),
        },
      });

      const promptLines = [
        'Analisis video mentah terlampir secara menyeluruh (ucapan, intonasi, jeda, ekspresi, dan konteks visual).',
        `selected_style: "${selectedStyle}"`,
      ];
      if (durationHint && Number.isFinite(durationHint) && durationHint > 0) {
        promptLines.push(
          `Durasi akurat video terdeteksi: ${durationHint.toFixed(1)} detik. Pastikan total segmen mencakup dari 0.0 hingga sekitar ${durationHint.toFixed(1)} detik dengan durasi tiap segmen 2–4 detik.`
        );
      }
      if (directorNotes) {
        promptLines.push(`Catatan tambahan sutradara: ${directorNotes}`);
      }
      if (lockedPromptBlock) {
        promptLines.push(lockedPromptBlock);
      }
      promptLines.push(
        'Hasilkan rencana editing dinamis dalam format JSON murni sesuai skema tanpa teks pengantar atau penutup.'
      );
      parts.push({ text: promptLines.join('\n') });
    } else {
      const transcript = String(body.transcript || '').trim();
      const visualContext = String(body.visual_context || '').trim();
      if (!transcript && !lockedSegments) {
        const err = new Error(
          'Unggah file video mentah atau masukkan transkrip/skenario video terlebih dahulu.'
        );
        (err as unknown as { status: number }).status = 400;
        throw err;
      }

      const estimatedDuration =
        durationHint && Number.isFinite(durationHint) && durationHint >= 4
          ? durationHint
          : lockedSegments
          ? lockedSegments[lockedSegments.length - 1].end_time
          : Math.max(8, Math.min(60, Math.round(transcript.split(/\s+/).length * 0.42)));

      const promptText = [
        'Analisis materi video mentah berikut (ucapan, intonasi, jeda, dan konteks visual) dan susun rencana editing dinamis otomatis.',
        `selected_style: "${selectedStyle}"`,
        `Target total durasi video: ${estimatedDuration} detik (pecah menjadi segmen-segmen 2.0–4.0 detik secara berurutan dari 0.0 sampai ${estimatedDuration}.0 detik).`,
        transcript ? `Transkrip ucapan mentah:\n"""${transcript}"""` : '',
        visualContext
          ? `Konteks visual & intonasi:\n"""${visualContext}"""`
          : 'Konteks visual: Talking-head satu kamera dengan latar statis.',
        directorNotes ? `Catatan tambahan sutradara: ${directorNotes}` : '',
        lockedPromptBlock,
        'Pastikan setiap caption.text MAKSIMAL 4 KATA dan seluruh pilihan visual, motion, B-Roll bahasa Inggris, serta SFX sinkron dengan selected_style.',
      ]
        .filter(Boolean)
        .join('\n\n');

      parts.push({ text: promptText });
    }

    const response = await generatePlanWithRetry(ai, parts);
    const responseText = (response.text ?? '').trim();
    if (!responseText) {
      throw new Error('Model tidak mengembalikan output JSON. Silakan coba kembali.');
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(responseText) as Record<string, unknown>;
    } catch {
      const stripped = responseText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();
      parsed = JSON.parse(stripped) as Record<string, unknown>;
    }

    const plan = sanitizeEditingPlan(parsed, selectedStyle, {
      lockedSegments,
      preferOverlay,
    });
    return {
      plan,
      rawJson: JSON.stringify(plan, null, 2),
    };
  } finally {
    if (cleanupFileName) {
      ai.files.delete({ name: cleanupFileName }).catch(() => {
        // Best-effort cleanup of temporary Gemini File API asset
      });
    }
  }
}

const BROLL_PROMPT_PACK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    flow_veo_prompt: {
      type: Type.STRING,
      description:
        'Prompt sinematik Bahasa Inggris siap tempel ke Google Flow / Veo untuk video B-Roll sesuai durasi, rasio aspek, dan gerakan kamera.',
    },
    gemini_image_prompt: {
      type: Type.STRING,
      description:
        'Prompt Bahasa Inggris detail untuk menghasilkan gambar/ilustrasi editorial di Gemini agar serasi dengan gaya video.',
    },
    stock_keywords_en: {
      type: Type.STRING,
      description: '4 sampai 6 kata kunci singkat Bahasa Inggris untuk mencari klip stok.',
    },
    visual_direction_id: {
      type: Type.STRING,
      description: 'Arahan singkat Bahasa Indonesia (1 kalimat) cara memadukan B-Roll ini dengan talking-head.',
    },
  },
  required: ['flow_veo_prompt', 'gemini_image_prompt', 'stock_keywords_en', 'visual_direction_id'],
};

export async function generateBRollPromptPack(body: Record<string, unknown>): Promise<{
  flow_veo_prompt: string;
  gemini_image_prompt: string;
  stock_keywords_en: string;
  visual_direction_id: string;
}> {
  const ai = getGeminiClient();
  const transcriptExcerpt = String(body.transcript_excerpt || '').trim();
  const captionText = String(body.caption_text || '').trim();
  const visualNote = String(body.visual_note || '').trim();
  const stockQuery = String(body.stock_search_query_en || '').trim();
  const aspectMode = body.aspect_mode === '16:9' ? '16:9' : '9:16';
  const durationSec = Math.max(1.5, Math.min(10, Number(body.duration_sec || 3)));
  const cameraMotion = String(body.camera_motion || 'zoom_in').trim();
  const mood = String(body.mood || 'cinematic_dark').trim();
  const selectedStyle = String(body.selected_style || 'raymond_explainer').trim();
  const customIdea = String(body.custom_idea || '').trim();
  const intonationMood = String(body.intonation_mood || '').trim();
  const scenePreset = String(body.scene_preset || '').trim();
  const outfitOverride = String(body.outfit_override || '').trim();

  const rawChar = body.character_anchor && typeof body.character_anchor === 'object'
    ? (body.character_anchor as Record<string, unknown>)
    : null;
  const charName = rawChar ? String(rawChar.name || '').trim().slice(0, 80) : '';
  const charAnchorEn = rawChar ? String(rawChar.prompt_anchor_en || '').trim().slice(0, 700) : '';
  const charOutfitEn = outfitOverride || (rawChar ? String(rawChar.outfit_en || '').trim().slice(0, 240) : '');

  const rawFix = body.fix_request && typeof body.fix_request === 'object'
    ? (body.fix_request as Record<string, unknown>)
    : null;
  const fixIssue = rawFix ? String(rawFix.issue || '').trim().slice(0, 300) : '';
  const fixNote = rawFix ? String(rawFix.note || '').trim().slice(0, 300) : '';
  const prevFlowPrompt = rawFix ? String(rawFix.previous_flow_prompt || '').trim().slice(0, 1400) : '';
  const prevGeminiPrompt = rawFix ? String(rawFix.previous_gemini_prompt || '').trim().slice(0, 1400) : '';
  const isFixMode = Boolean(fixIssue || fixNote);

  if (!transcriptExcerpt && !captionText && !visualNote && !stockQuery && !customIdea && !charAnchorEn && !isFixMode) {
    const err = new Error('Isi keterangan segmen atau ide visual terlebih dahulu untuk meracik prompt.');
    (err as unknown as { status: number }).status = 400;
    throw err;
  }

  const prompt = [
    isFixMode
      ? 'REVISI prompt video Google Flow (Veo) dan gambar Gemini berikut agar memperbaiki masalah hasil render eksternal yang disebutkan kreator, sambil tetap mempertahankan konsistensi karakter dan konteks segmen.'
      : 'Buatkan paket prompt visual AI yang sangat spesifik, konkret, dan langsung siap tempel (copy-paste ready) untuk Google Flow (Veo) dan Gemini.',
    `Konteks segmen video:`,
    `- Ucapan / Transkrip: "${transcriptExcerpt || '-'}"`,
    `- Teks Caption: "${captionText || '-'}"`,
    intonationMood ? `- Intonasi / Mood Ekspresi Segmen: "${intonationMood}"` : '',
    `- Catatan Visual / Kata Kunci Awal: "${visualNote || stockQuery || '-'}"`,
    scenePreset ? `- Preset Adegan / Pose: "${scenePreset}"` : '',
    customIdea ? `- Arahan Tambahan Kreator: "${customIdea}"` : '',
    charAnchorEn
      ? `- KTP VISUAL KARAKTER WAJIB KONSISTEN (${charName || 'Host'}): "${charAnchorEn}"${charOutfitEn ? ` | Outfit adegan: "${charOutfitEn}"` : ''}`
      : '',
    `- Gaya Editing Proyek: ${selectedStyle}`,
    `- Mood Sinematografi Diminta: ${mood === 'handheld_ugc' ? 'handheld_ugc (authentic natural smartphone camera realism, candid unpolished lighting, NOT glossy CGI)' : mood}`,
    `- Gerakan Kamera Segmen: ${cameraMotion}`,
    `- Rasio Layar: ${aspectMode} (${aspectMode === '9:16' ? 'vertical Reels/TikTok framing' : '16:9 widescreen framing'})`,
    `- Durasi Klip: ${durationSec.toFixed(1)} detik`,
    isFixMode
      ? [
          '',
          'Detail Perbaikan (Fix Request):',
          prevFlowPrompt ? `- Prompt Flow sebelumnya: "${prevFlowPrompt}"` : '',
          prevGeminiPrompt ? `- Prompt Gemini sebelumnya: "${prevGeminiPrompt}"` : '',
          fixIssue ? `- Masalah yang harus diperbaiki: ${fixIssue}` : '',
          fixNote ? `- Catatan tambahan perbaikan dari kreator: ${fixNote}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '',
    '',
    'Aturan Prompt:',
    charAnchorEn
      ? '1. WAJIB menyisipkan ciri fisik, rambut, dan identitas karakter dari KTP Visual secara konsisten di awal flow_veo_prompt dan gemini_image_prompt (jangan mengubah usia/wajah/etnis). Tambahkan arahan ekspresi wajah & gestur yang sesuai ucapan/intonasi segmen.'
      : '',
    '2. flow_veo_prompt (Bahasa Inggris, 50–95 kata): Deskripsikan aksi visual/ekspresi yang relevan dengan topik segmen, pencahayaan, lensa, gerakan kamera yang mulus, rasio aspek, dan tambahkan instruksi "no text, no letters, no watermarks" agar aman ditumpuk caption.',
    '3. gemini_image_prompt (Bahasa Inggris, 40–75 kata): Deskripsikan foto natural/editorial beresolusi tinggi dengan komposisi ruang bersih untuk overlay, tanpa teks di dalam gambar.',
    '4. stock_keywords_en (4–6 kata Bahasa Inggris saja).',
    '5. visual_direction_id (1 kalimat padat Bahasa Indonesia tentang cara penempatan overlay/cut terbaik atau ringkasan perbaikan jika mode revisi).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'Kamu adalah AI Cinematographer & Prompt Engineer untuk kreator video explainer. Kembalikan hanya JSON valid sesuai skema.',
      responseMimeType: 'application/json',
      responseSchema: BROLL_PROMPT_PACK_SCHEMA,
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Model tidak mengembalikan hasil prompt B-Roll.');
  }

  const parsed = JSON.parse(
    text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
  ) as Record<string, unknown>;

  return {
    flow_veo_prompt: String(parsed.flow_veo_prompt || '').trim(),
    gemini_image_prompt: String(parsed.gemini_image_prompt || '').trim(),
    stock_keywords_en: String(parsed.stock_keywords_en || '').trim(),
    visual_direction_id: String(parsed.visual_direction_id || '').trim(),
  };
}

const EXTRACT_CAPTIONS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    full_transcript: {
      type: Type.STRING,
      description:
        'Transkrip lengkap ucapan dalam video/audio dari awal hingga akhir dengan tanda baca rapi.',
    },
    detected_language: {
      type: Type.STRING,
      description: 'Kode bahasa utama ucapan (misal: id, en).',
    },
    segments: {
      type: Type.ARRAY,
      description: 'Daftar caption per segmen waktu sesuai ucapan di audio/video.',
      items: {
        type: Type.OBJECT,
        properties: {
          segment_id: { type: Type.INTEGER, description: 'Nomor urut segmen.' },
          start_time: { type: Type.NUMBER, description: 'Waktu mulai segmen (detik).' },
          end_time: { type: Type.NUMBER, description: 'Waktu selesai segmen (detik).' },
          transcript_excerpt: {
            type: Type.STRING,
            description: 'Cuplikan ucapan yang terdengar pada rentang waktu segmen ini.',
          },
          caption_text: {
            type: Type.STRING,
            description: 'Teks caption layar yang kuat MAKSIMAL 4 KATA.',
          },
          highlight_word: {
            type: Type.STRING,
            description: 'Satu kata paling penting di dalam caption_text.',
          },
        },
        required: [
          'segment_id',
          'start_time',
          'end_time',
          'transcript_excerpt',
          'caption_text',
          'highlight_word',
        ],
      },
    },
  },
  required: ['full_transcript', 'detected_language', 'segments'],
};

export interface ExtractedCaptionSegment {
  segment_id: number;
  start_time: number;
  end_time: number;
  transcript_excerpt: string;
  caption_text: string;
  highlight_word: string;
}

export async function extractCaptionsFromMedia(body: Record<string, unknown>): Promise<{
  full_transcript: string;
  detected_language: string;
  segments: ExtractedCaptionSegment[];
}> {
  const ai = getGeminiClient();
  const fileUriInput = String(body.file_uri || '').trim();
  const fileNameInput = String(body.file_name || '').trim();
  const audioBase64Input = String(body.audio_base64 || '').trim();
  const mimeTypeInput = String(body.mime_type || (audioBase64Input ? 'audio/wav' : 'video/mp4')).trim();
  const durationHint = body.duration_sec ? Number(body.duration_sec) : undefined;
  const rawExisting = Array.isArray(body.existing_segments) ? body.existing_segments : [];

  if (!audioBase64Input && !fileUriInput) {
    const err = new Error('File video atau audio belum diunggah untuk ekstraksi caption.');
    (err as unknown as { status: number }).status = 400;
    throw err;
  }

  if (audioBase64Input.length > 4_800_000) {
    const err = new Error('Ukuran audio terlalu besar untuk pengiriman langsung.');
    (err as unknown as { status: number }).status = 413;
    throw err;
  }

  const safeUri = fileUriInput ? assertValidGeminiFileUri(fileUriInput) : '';
  const cleanupFileName = fileNameInput ? assertValidGeminiFileName(fileNameInput) : null;

  const existingSegments = rawExisting.slice(0, 80).map((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const start = Number(obj.start_time ?? idx * 3);
    const end = Number(obj.end_time ?? start + 3);
    return {
      segment_id: Number(obj.segment_id ?? idx + 1),
      start_time: Number.isFinite(start) ? start : idx * 3,
      end_time: Number.isFinite(end) ? end : start + 3,
    };
  });

  const promptParts = [
    'Dengarkan audio dan ucapan di dalam video/audio terlampir secara akurat dari awal sampai akhir.',
    'Tugasmu KHUSUS mengekstrak transkrip ucapan (speech-to-text) dan menyusun caption pendek maksimal 4 kata per segmen.',
    durationHint && Number.isFinite(durationHint) && durationHint > 0
      ? `Durasi media: ${durationHint.toFixed(1)} detik.`
      : '',
    existingSegments.length > 0
      ? `PERTAHANKAN TEPAT ${existingSegments.length} SEGMEN BERIKUT ini. Untuk setiap segmen, dengarkan ucapan yang terjadi pada rentang start_time sampai end_time tersebut lalu isi transcript_excerpt, caption_text (MAKSIMAL 4 KATA), dan highlight_word:\n${JSON.stringify(
          existingSegments
        )}`
      : 'Pecah ucapan menjadi segmen-segmen rapi berdurasi sekitar 2.0–4.0 detik secara berurutan dari awal hingga akhir media.',
    'Jika pada suatu segmen hening atau tidak ada ucapan, isi transcript_excerpt dengan string kosong "" dan caption_text dengan string kosong "".',
    'Kembalikan hanya JSON valid sesuai skema.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const mediaPart: Record<string, unknown> = audioBase64Input
    ? {
        inlineData: {
          data: audioBase64Input,
          mimeType: normalizeMediaMimeType(mimeTypeInput),
        },
      }
    : {
        fileData: {
          fileUri: safeUri,
          mimeType: normalizeMediaMimeType(mimeTypeInput),
        },
      };

  const parts: Array<Record<string, unknown>> = [
    mediaPart,
    { text: promptParts },
  ];

  try {
    const now = Date.now();
    const candidates: Array<{ model: string; maxTries: number }> = [
      { model: 'gemini-4-hydrogen', maxTries: 2 },
      { model: 'gemini-3.1-flash-lite', maxTries: 2 },
    ];

    let responseText = '';
    let lastError: unknown;

    for (const { model, maxTries } of candidates) {
      const blockedUntil = dailyQuotaExhaustedUntil.get(model) || 0;
      if (blockedUntil > now) continue;

      for (let attempt = 0; attempt < maxTries; attempt++) {
        if (attempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
        }
        try {
          const response = await ai.models.generateContent({
            model,
            contents: { parts },
            config: {
              systemInstruction:
                'Kamu adalah mesin transkripsi video dan penyusun caption pendek untuk konten kreator Indonesia & Inggris. Kembalikan hanya JSON valid tanpa markdown.',
              responseMimeType: 'application/json',
              responseSchema: EXTRACT_CAPTIONS_SCHEMA,
            },
          });
          responseText = (response.text ?? '').trim();
          if (responseText) break;
        } catch (err) {
          lastError = err;
          const info = extractReadableError(err);
          console.warn(
            `[extract-captions] ${model} try ${attempt + 1}/${maxTries} failed (${info.status}): ${info.message}`
          );
          if (info.isDailyQuotaExhausted) {
            dailyQuotaExhaustedUntil.set(model, Date.now() + 10 * 60 * 1000);
            break;
          }
          if (!info.isTransient) {
            throw err;
          }
        }
      }
      if (responseText) break;
    }

    if (!responseText) {
      if (lastError) throw lastError;
      throw new Error('Model tidak mengembalikan hasil ekstraksi caption.');
    }

    const parsed = JSON.parse(
      responseText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/, '')
        .trim()
    ) as Record<string, unknown>;

    const rawSegments = Array.isArray(parsed.segments) ? parsed.segments : [];
    const normalizeCaptionWords = (text: string): string => {
      const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
      return words.slice(0, 4).join(' ');
    };
    const pickHighlight = (captionText: string, rawHighlight: string): string => {
      const cleanHighlight = rawHighlight.trim();
      if (cleanHighlight) return cleanHighlight;
      const words = captionText.split(' ').filter(Boolean);
      return words[words.length - 1] || '';
    };

    const sanitizedSegments: ExtractedCaptionSegment[] =
      existingSegments.length > 0
        ? existingSegments.map((target, idx) => {
            const matched =
              (rawSegments.find((r) => {
                const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
                return Number(o.segment_id) === target.segment_id;
              }) as Record<string, unknown> | undefined) ||
              (rawSegments[idx] as Record<string, unknown> | undefined) ||
              {};
            const excerpt = String(matched.transcript_excerpt || '').trim();
            const cap = normalizeCaptionWords(String(matched.caption_text || excerpt || ''));
            return {
              segment_id: target.segment_id,
              start_time: target.start_time,
              end_time: target.end_time,
              transcript_excerpt: excerpt,
              caption_text: cap,
              highlight_word: pickHighlight(cap, String(matched.highlight_word || '')),
            };
          })
        : rawSegments.map((item, idx) => {
            const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
            const start = Number(obj.start_time ?? idx * 3);
            const end = Number(obj.end_time ?? start + 3);
            const excerpt = String(obj.transcript_excerpt || '').trim();
            const cap = normalizeCaptionWords(String(obj.caption_text || excerpt || ''));
            return {
              segment_id: idx + 1,
              start_time: Number.isFinite(start) ? Number(start.toFixed(2)) : idx * 3,
              end_time: Number.isFinite(end) ? Number(Math.max(start + 0.5, end).toFixed(2)) : start + 3,
              transcript_excerpt: excerpt,
              caption_text: cap,
              highlight_word: pickHighlight(cap, String(obj.highlight_word || '')),
            };
          });

    const fullTranscript =
      String(parsed.full_transcript || '').trim() ||
      sanitizedSegments
        .map((s) => s.transcript_excerpt)
        .filter(Boolean)
        .join(' ')
        .trim();

    return {
      full_transcript: fullTranscript,
      detected_language: String(parsed.detected_language || 'id').trim() || 'id',
      segments: sanitizedSegments,
    };
  } finally {
    if (cleanupFileName) {
      ai.files.delete({ name: cleanupFileName }).catch(() => {
        // Best-effort cleanup of temporary Gemini File API asset
      });
    }
  }
}

const CHARACTER_DNA_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    appearance_en: {
      type: Type.STRING,
      description:
        'Consistent permanent physical traits in English across all angles: estimated age range, ethnicity, face shape, jawline, nose bridge, eyes, brows, skin tone, facial hair, glasses if always worn, build.',
    },
    hair_en: {
      type: Type.STRING,
      description:
        'Hairstyle, length, texture, parting, hairline, and color in English.',
    },
    default_outfit_en: {
      type: Type.STRING,
      description:
        'Most consistent visible clothing style/outfit in English (e.g. plain charcoal crew neck t-shirt).',
    },
    visual_tone_en: {
      type: Type.STRING,
      description:
        'Natural camera & lighting vibe matching the reference photos in English (e.g. natural daylight, candid smartphone realism).',
    },
    prompt_anchor_en: {
      type: Type.STRING,
      description:
        'One crisp, copy-paste-ready English identity anchor sentence (30-55 words) locking the exact person consistently across shots for Google Flow (Veo) and Gemini.',
    },
    notes_id: {
      type: Type.STRING,
      description:
        '1-2 kalimat singkat Bahasa Indonesia merangkum ciri pembeda utama atau saran sudut foto tambahan.',
    },
  },
  required: [
    'appearance_en',
    'hair_en',
    'default_outfit_en',
    'visual_tone_en',
    'prompt_anchor_en',
    'notes_id',
  ],
};

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function analyzeCharacterDnaFromPhotos(body: Record<string, unknown>): Promise<{
  appearance_en: string;
  hair_en: string;
  default_outfit_en: string;
  visual_tone_en: string;
  prompt_anchor_en: string;
  notes_id: string;
}> {
  const ai = getGeminiClient();
  const characterName = String(body.name || '').trim().slice(0, 80);
  const rawPhotos = Array.isArray(body.photos) ? body.photos : [];

  const validParts: Array<Record<string, unknown>> = [];
  const anglesSeen: string[] = [];

  for (const item of rawPhotos.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const angle = String(obj.angle || 'front').toLowerCase();
    const angleLabel =
      angle === 'left' ? 'LEFT PROFILE VIEW' : angle === 'right' ? 'RIGHT PROFILE VIEW' : 'FRONT VIEW';
    const rawMime = String(obj.mimeType || 'image/jpeg').trim().toLowerCase();
    const mimeType = ALLOWED_IMAGE_MIME.has(rawMime) ? rawMime : 'image/jpeg';
    const dataBase64 = String(obj.dataBase64 || '')
      .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
      .trim();
    if (!dataBase64 || dataBase64.length > 4_000_000) continue;

    anglesSeen.push(angleLabel);
    validParts.push({ text: `Reference photo (${angleLabel}):` });
    validParts.push({
      inlineData: {
        data: dataBase64,
        mimeType,
      },
    });
  }

  if (validParts.length === 0) {
    const err = new Error('Unggah minimal 1 foto karakter (depan, kiri, atau kanan) yang valid.');
    (err as unknown as { status: number }).status = 400;
    throw err;
  }

  const promptText = [
    `Analyze the provided multi-angle reference photo(s) (${anglesSeen.join(', ')}) of the same person${characterName ? ` named "${characterName}"` : ''}.`,
    'Extract a precise, objective, reusable visual identity ("Character DNA") specifically engineered for consistent AI image/video generation in Google Flow (Veo) and Gemini.',
    'Rules:',
    '1. Focus ONLY on permanent, consistent facial/body traits visible across the provided angles (age range, ethnicity, face shape, jawline, nose bridge, brow shape, eye shape, skin tone, facial hair, hairline, hairstyle, glasses if present).',
    '2. Ignore temporary background clutter or random objects.',
    '3. Keep appearance_en, hair_en, default_outfit_en, visual_tone_en, and prompt_anchor_en strictly in clear natural English.',
    '4. Never invent dramatic celebrity comparisons; describe real physical features neutrally and accurately.',
    '5. Provide notes_id as 1 short helpful Indonesian sentence summarizing key locking traits or whether adding a side profile photo would help.',
  ].join('\n');

  validParts.push({ text: promptText });

  const now = Date.now();
  const candidates: Array<{ model: string; maxTries: number }> = [
    { model: 'gemini-4-hydrogen', maxTries: 2 },
    { model: 'gemini-3.1-flash-lite', maxTries: 2 },
  ];

  let responseText = '';
  let lastError: unknown;

  for (const { model, maxTries } of candidates) {
    const blockedUntil = dailyQuotaExhaustedUntil.get(model) || 0;
    if (blockedUntil > now) continue;

    for (let attempt = 0; attempt < maxTries; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
      }
      try {
        const response = await ai.models.generateContent({
          model,
          contents: { parts: validParts },
          config: {
            systemInstruction:
              'You are a senior film casting director and AI character consistency prompt engineer. Return ONLY valid JSON matching the requested schema.',
            responseMimeType: 'application/json',
            responseSchema: CHARACTER_DNA_SCHEMA,
          },
        });
        responseText = (response.text ?? '').trim();
        if (responseText) break;
      } catch (err) {
        lastError = err;
        const info = extractReadableError(err);
        console.warn(
          `[analyze-character-dna] ${model} try ${attempt + 1}/${maxTries} failed (${info.status}): ${info.message}`
        );
        if (info.isDailyQuotaExhausted) {
          dailyQuotaExhaustedUntil.set(model, Date.now() + 60 * 60 * 1000);
          break;
        }
        if (info.status !== 429 && info.status < 500) break;
      }
    }
    if (responseText) break;
  }

  if (!responseText) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Gagal menganalisis DNA karakter dari foto.');
  }

  const parsed = JSON.parse(
    responseText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
  ) as Record<string, unknown>;

  return {
    appearance_en: String(parsed.appearance_en || '').trim(),
    hair_en: String(parsed.hair_en || '').trim(),
    default_outfit_en: String(parsed.default_outfit_en || '').trim(),
    visual_tone_en: String(parsed.visual_tone_en || '').trim(),
    prompt_anchor_en: String(parsed.prompt_anchor_en || '').trim(),
    notes_id: String(parsed.notes_id || '').trim(),
  };
}

const VIRAL_CLIPS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    clips: {
      type: Type.ARRAY,
      description: 'Daftar kandidat klip pendek vertikal terbaik dari transkrip ber-timestamp.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Judul singkat yang memancing rasa ingin tahu (4–8 kata Bahasa Indonesia).',
          },
          hook_text: {
            type: Type.STRING,
            description: 'Kalimat pembuka paling kuat dari awal klip tersebut.',
          },
          start_sec: {
            type: Type.NUMBER,
            description: 'Timestamp mulai klip (detik), tepat di awal kalimat utuh.',
          },
          end_sec: {
            type: Type.NUMBER,
            description: 'Timestamp selesai klip (detik), tepat di akhir kalimat utuh.',
          },
          viral_score: {
            type: Type.NUMBER,
            description: 'Skor potensi viral 0 sampai 100 berdasarkan kekuatan hook, emosi, keutuhan cerita, dan nilai insight.',
          },
          reason_id: {
            type: Type.STRING,
            description: 'Alasan singkat Bahasa Indonesia (1 kalimat) mengapa potongan ini berpotensi tinggi.',
          },
          suggested_style: {
            type: Type.STRING,
            description:
              'Pilih salah satu ID gaya CutFlow: podcast_clip, viral_retention, hormozi_kinetic, raymond_explainer, storytelling_warm, clean_minimal.',
          },
          excerpt_summary: {
            type: Type.STRING,
            description: 'Ringkasan isi klip dalam 1–2 kalimat Bahasa Indonesia.',
          },
        },
        required: [
          'title',
          'hook_text',
          'start_sec',
          'end_sec',
          'viral_score',
          'reason_id',
          'suggested_style',
          'excerpt_summary',
        ],
      },
    },
  },
  required: ['clips'],
};

const ALLOWED_CLIPPER_STYLES = new Set([
  'podcast_clip',
  'viral_retention',
  'hormozi_kinetic',
  'raymond_explainer',
  'storytelling_warm',
  'clean_minimal',
]);

export interface DetectedViralClip {
  id: string;
  title: string;
  hook_text: string;
  start_sec: number;
  end_sec: number;
  viral_score: number;
  reason_id: string;
  suggested_style: string;
  excerpt_summary: string;
}

export async function detectViralClipsFromTranscript(
  body: Record<string, unknown>
): Promise<{ clips: DetectedViralClip[] }> {
  const cuesText = String(body.cues_text || '').trim();
  if (!cuesText || cuesText.length < 15) {
    const err = new Error('Transkrip ber-timestamp masih kosong atau terlalu pendek untuk dianalisis.');
    (err as unknown as { status: number }).status = 400;
    throw err;
  }

  const ai = getGeminiClient();
  const targetCount = Math.min(10, Math.max(3, Math.round(Number(body.target_count || 5))));
  const minSec = Math.min(60, Math.max(15, Math.round(Number(body.min_sec || 30))));
  const maxSec = Math.min(90, Math.max(minSec + 10, Math.round(Number(body.max_sec || 60))));
  const totalDurationSec = Number(body.total_duration_sec || 0);
  const nicheHint = String(body.niche_hint || '').trim().slice(0, 140);

  // Cap overly huge podcasts at ~120k chars to stay safe on token limits
  const safeTranscript = cuesText.slice(0, 120_000);

  const prompt = [
    `Analisis transkrip ber-timestamp berikut dan temukan hingga ${targetCount} momen klip pendek vertikal (Reels/TikTok/Shorts) TERBAIK.`,
    `Target durasi tiap klip: ${minSec}–${maxSec} detik (kecuali total durasi video lebih pendek, sesuaikan dengan bijak).`,
    totalDurationSec > 0 ? `Total durasi video sumber: ${totalDurationSec.toFixed(1)} detik.` : '',
    nicheHint ? `Fokus niche / audiens: ${nicheHint}` : '',
    '',
    'ATURAN KETAT:',
    '1. Gunakan angka timestamp detik persis sesuai teks transkrip (misal dari "(12.5s–16.0s)").',
    '2. WAJIB mulai dan selesai pada batas kalimat UTUH — jangan pernah memotong di tengah kalimat atau kata sambung.',
    '3. Prioritaskan momen yang punya: Hook kuat 3 detik pertama, insight/angka konkret, emosi/kontroversi ringan, dan penutup yang memuaskan.',
    '4. Usahakan kandidat klip tidak saling tumpang tindih terlalu jauh.',
    '5. Beri viral_score jujur (0–100) dan urutkan dari skor tertinggi ke terendah.',
    '6. Semua teks title, reason_id, dan excerpt_summary ditulis dalam Bahasa Indonesia yang natural dan tajam.',
    '',
    'TRANSKRIP BER-TIMESTAMP:',
    safeTranscript,
  ]
    .filter(Boolean)
    .join('\n');

  const now = Date.now();
  const candidates: Array<{ model: string; maxTries: number }> = [
    { model: 'gemini-4-hydrogen', maxTries: 2 },
    { model: 'gemini-3.1-flash-lite', maxTries: 2 },
  ];

  let responseText = '';
  let lastError: unknown;

  for (const { model, maxTries } of candidates) {
    const blockedUntil = dailyQuotaExhaustedUntil.get(model) || 0;
    if (blockedUntil > now) continue;

    for (let attempt = 0; attempt < maxTries; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
      }
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              'Kamu adalah Senior Short-Form Producer & Viral Moment Strategist (setara OpusClip/Vizard). Kembalikan hanya JSON valid sesuai skema tanpa markdown.',
            responseMimeType: 'application/json',
            responseSchema: VIRAL_CLIPS_SCHEMA,
          },
        });
        responseText = (response.text ?? '').trim();
        if (responseText) break;
      } catch (err) {
        lastError = err;
        const info = extractReadableError(err);
        console.warn(
          `[detect-viral-clips] ${model} try ${attempt + 1}/${maxTries} failed (${info.status}): ${info.message}`
        );
        if (info.isDailyQuotaExhausted) {
          dailyQuotaExhaustedUntil.set(model, Date.now() + 10 * 60 * 1000);
          break;
        }
        if (info.status !== 429 && info.status < 500) break;
      }
    }
    if (responseText) break;
  }

  if (!responseText) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Gagal mendeteksi momen viral dari transkrip.');
  }

  const parsed = JSON.parse(
    responseText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
  ) as Record<string, unknown>;

  const rawClips = Array.isArray(parsed.clips) ? parsed.clips : [];
  const clips: DetectedViralClip[] = rawClips
    .slice(0, 10)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawStart = Number(obj.start_sec ?? 0);
      const safeStart = Number.isFinite(rawStart) ? Math.max(0, rawStart) : 0;
      const rawEnd = Number(obj.end_sec ?? safeStart + minSec);
      let safeEnd = Number.isFinite(rawEnd) ? Math.max(safeStart + 5, rawEnd) : safeStart + minSec;
      if (totalDurationSec > 0) {
        safeEnd = Math.min(totalDurationSec, safeEnd);
      }
      const rawScore = Number(obj.viral_score ?? 70);
      const safeScore = Number.isFinite(rawScore) ? Math.min(100, Math.max(0, Math.round(rawScore))) : 70;
      const rawStyle = String(obj.suggested_style || 'podcast_clip').trim();
      const suggestedStyle = ALLOWED_CLIPPER_STYLES.has(rawStyle) ? rawStyle : 'podcast_clip';

      return {
        id: `clip_${Date.now().toString(36)}_${idx + 1}`,
        title: String(obj.title || `Klip Viral #${idx + 1}`).trim().slice(0, 80),
        hook_text: String(obj.hook_text || '').trim().slice(0, 220),
        start_sec: Number(safeStart.toFixed(2)),
        end_sec: Number(safeEnd.toFixed(2)),
        viral_score: safeScore,
        reason_id: String(obj.reason_id || '').trim().slice(0, 240),
        suggested_style: suggestedStyle,
        excerpt_summary: String(obj.excerpt_summary || '').trim().slice(0, 320),
      };
    })
    .filter((c) => c.end_sec > c.start_sec + 3);

  clips.sort((a, b) => b.viral_score - a.viral_score);
  return { clips };
}

