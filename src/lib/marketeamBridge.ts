import type {
  CameraMotionType,
  EditingPlan,
  EditSegment,
  SfxType,
  TransitionType,
} from '../types/editor';
import { DEFAULT_CAPTION_FONT_SCALE } from '../types/editor';

export const MARKETEAM_STORAGE_KEY = 'cutflow_marketeam_bridge_v1';
export const MAX_MARKETEAM_JSON_BYTES = 5 * 1024 * 1024; // 5 MB

export interface MarketeamQueueItem {
  id: string;
  brand: string;
  title: string;
  script: string;
  tagline: string;
  cta: string;
  channel: string;
  contentType: string;
  scheduledFor?: string;
  scheduledTime?: string;
  brandColor: string;
}

export interface MarketeamStudioFields {
  transcript: string;
  visualContext: string;
  directorNotes: string;
  durationSec: number;
}

const CAPTION_SEPARATOR_PATTERN = /^\s*[-–—=]{2,}\s*caption\b/i;

const STANDALONE_HEADER_PATTERN =
  /^\s*(?:\[\s*(?:script\s*:\s*)?(?:hook|body(?:\s*\d+)?|isi(?:\s*\d+)?|cta|call\s+to\s+action|visual(?:\s*\/\s*shot|\s+direction|\s+cue|\s+note)?|arahan\s+visual|b-?roll|hero\s+headline|subheadline|sub\s+headline|headline|opening|closing|outro|intro|narasi|vo|voice\s*over|script|teks\s+layar|caption|scene(?:\s*\d+)?|adegan(?:\s*\d+)?)(?:\s*(?:[-–—:|•·]|[\d:.,]+).*)?\s*\]\s*:?\s*|(?:hook|body(?:\s*\d+)?|isi(?:\s*\d+)?|cta|call\s+to\s+action|visual(?:\s*\/\s*shot|\s+direction|\s+cue|\s+note)?|arahan\s+visual|b-?roll|hero\s+headline|subheadline|sub\s+headline|headline|opening|closing|outro|intro|narasi|vo|voice\s*over|script|teks\s+layar|caption|scene(?:\s*\d+)?|adegan(?:\s*\d+)?)(?:\s*[-–—:]\s*[\d:–—\-\s]+)?\s*[:\-–—]?\s*)$/i;

const INLINE_VISUAL_LINE_PATTERN =
  /^\s*(?:\[\s*)?(?:visual(?:\s*\/\s*shot|\s+direction|\s+cue|\s+note)?|arahan\s+visual|b-?roll|shot(?:\s*list)?)\s*(?:\]\s*)?[:\-–—]\s*(.+)$/i;

const INLINE_SECTION_PREFIX_PATTERN =
  /^\s*(?:(?:\[\s*(?:script\s*:\s*)?[^\]]{1,60}\]\s*[:\-–—]?\s*)+|(?:hook|body(?:\s*\d+)?|isi(?:\s*\d+)?|cta|call\s+to\s+action|hero\s+headline|subheadline|opening|closing|outro|intro|narasi|vo|voice\s*over|teks\s+layar|caption)(?:\s*\([^)]*\))?\s*[:\-–—]\s*)+/i;

const TITLE_INTERNAL_PREFIX_PATTERN = /^\s*#\d+\s*\[[^\]]*\]\s*[·•\-–—:|]?\s*/;

const STOP_WORDS_ID = new Set([
  'yang',
  'dan',
  'di',
  'ke',
  'dari',
  'untuk',
  'dengan',
  'pada',
  'ini',
  'itu',
  'atau',
  'adalah',
  'akan',
  'bisa',
  'juga',
  'agar',
  'supaya',
  'karena',
  'kalau',
  'jika',
  'saat',
  'tidak',
  'bukan',
  'sudah',
  'belum',
  'kita',
  'kami',
  'kamu',
  'anda',
  'mereka',
  'saya',
  'aku',
  'aja',
  'saja',
  'lebih',
  'paling',
  'banget',
  'tapi',
  'namun',
  'jadi',
  'buat',
  'biar',
  'dalam',
  'tanpa',
  'harus',
  'mau',
  'yuk',
]);

function stripControlChars(input: string, preserveNewlines: boolean): string {
  const normalized = input.replace(/\r\n?/g, '\n');
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    const isLineBreak = code === 10 || code === 9;
    if (code < 32 && !(preserveNewlines && isLineBreak)) continue;
    if (code === 127) continue;
    out += normalized[i];
  }
  return out;
}

function sanitizeText(raw: unknown, maxLen: number, preserveNewlines = false): string {
  if (typeof raw !== 'string') return '';
  const cleaned = stripControlChars(raw, preserveNewlines);
  const trimmed = preserveNewlines
    ? cleaned
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/g, ''))
        .join('\n')
        .trim()
    : cleaned.replace(/\s+/g, ' ').trim();
  return trimmed.slice(0, maxLen);
}

/**
 * Strips light inline markdown (**bold**, __bold__, *italic*, _italic_, `code`)
 * so TTS never spells markdown symbols out loud.
 */
export function stripLightMarkdown(input: string): string {
  if (!input) return '';
  return input
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)\*([^*\s][^*]*?)\*(?=$|\s|[.,!?;:)"”])/g, '$1$2')
    .replace(/(^|\s)_([^_\s][^_]*?)_(?=$|\s|[.,!?;:)"”])/g, '$1$2')
    .replace(/\*{2,}|`+/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function cleanMarketeamTitle(rawTitle: string): string {
  if (!rawTitle) return '';
  let cleaned = stripLightMarkdown(rawTitle.replace(/\s+/g, ' ').trim());
  cleaned = cleaned.replace(TITLE_INTERNAL_PREFIX_PATTERN, '').trim();
  // Handle repeated bracket prefixes if any remain, e.g. "[REELS] Judul"
  cleaned = cleaned.replace(/^\[\s*(?:reels|tiktok|shorts|ig|instagram|video|script)[^\]]*\]\s*[·•\-–—:|]?\s*/i, '').trim();
  return cleaned;
}

/**
 * Validates and normalizes hex brand color to uppercase #RRGGBB format.
 * Returns empty string if invalid.
 */
export function normalizeBrandColor(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((ch) => ch + ch)
      .join('')
      .toUpperCase();
    return `#${expanded}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return '';
}

function normalizeQueueItem(raw: unknown, index: number): MarketeamQueueItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const brand = sanitizeText(
    obj.brand ?? obj.brandName ?? obj.brand_name ?? obj.client ?? '',
    100
  );
  const rawTitleText = sanitizeText(
    obj.title ?? obj.headline ?? obj.topic ?? obj.hook ?? '',
    200
  );
  const title = cleanMarketeamTitle(rawTitleText);
  const script = sanitizeText(
    obj.script ?? obj.copy ?? obj.caption ?? obj.narration ?? obj.body ?? '',
    15000,
    true
  );
  const tagline = stripLightMarkdown(
    sanitizeText(obj.tagline ?? obj.subheadline ?? obj.subtitle ?? '', 240)
  );
  const cta = stripLightMarkdown(
    sanitizeText(obj.cta ?? obj.callToAction ?? obj.call_to_action ?? '', 240)
  );
  const channel = sanitizeText(obj.channel ?? obj.platform ?? '', 80);
  const contentType = sanitizeText(
    obj.contentType ?? obj.content_type ?? obj.format ?? obj.type ?? '',
    80
  );
  const scheduledFor = sanitizeText(obj.scheduledFor ?? obj.scheduled_for ?? obj.date ?? '', 40);
  const scheduledTime = sanitizeText(obj.scheduledTime ?? obj.scheduled_time ?? obj.time ?? '', 20);
  const brandColor = normalizeBrandColor(
    obj.brandColor ?? obj.brand_color ?? obj.accentColor ?? obj.accent_color ?? obj.color ?? ''
  );

  if (!brand && !title && !script) return null;

  const rawId = sanitizeText(obj.id ?? obj.itemId ?? obj.item_id ?? '', 80);
  const fallbackTitle = script
    ? cleanMarketeamTitle(
        script
          .split('\n')
          .map((l) => l.trim())
          .find((l) => l && !STANDALONE_HEADER_PATTERN.test(l) && !CAPTION_SEPARATOR_PATTERN.test(l)) ||
          script.split('\n')[0]
      ).slice(0, 72)
    : 'Konten MARKETEAM';

  return {
    id: rawId || `marketeam-${index + 1}`,
    brand,
    title: title || fallbackTitle || 'Konten MARKETEAM',
    script,
    tagline,
    cta,
    channel,
    contentType,
    scheduledFor: scheduledFor || undefined,
    scheduledTime: scheduledTime || undefined,
    brandColor,
  };
}

/**
 * Parses URL query string for MARKETEAM deep-link parameters.
 * Returns null if URL does not carry MARKETEAM data.
 */
export function parseMarketeamDeepLink(search: string): MarketeamQueueItem | null {
  if (!search || search.length < 2) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }

  const source = (params.get('source') || '').trim().toLowerCase();
  const hasScript = Boolean(params.get('script')?.trim());
  const hasTitle = Boolean(params.get('title')?.trim());

  if (source !== 'marketeam' && !hasScript && !hasTitle) {
    return null;
  }

  const item = normalizeQueueItem(
    {
      id: params.get('id') || 'marketeam-deeplink',
      brand: params.get('brand') || '',
      title: params.get('title') || '',
      script: params.get('script') || '',
      tagline: params.get('tagline') || '',
      cta: params.get('cta') || '',
      channel: params.get('channel') || '',
      contentType: params.get('contentType') || params.get('content_type') || '',
      scheduledFor: params.get('scheduledFor') || params.get('scheduled_for') || '',
      scheduledTime: params.get('scheduledTime') || params.get('scheduled_time') || '',
      brandColor: params.get('brandColor') || params.get('brand_color') || '',
    },
    0
  );

  return item;
}

function extractRawQueueList(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const obj = parsed as Record<string, unknown>;

  // Strictly leave CutFlow EditingPlan JSON untouched
  if (Array.isArray(obj.segments)) {
    return null;
  }

  for (const key of ['items', 'queue', 'data']) {
    const candidate = obj[key];
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  if (
    typeof obj.script === 'string' ||
    typeof obj.title === 'string' ||
    typeof obj.brand === 'string'
  ) {
    return [obj];
  }

  return null;
}

/**
 * Parses MARKETEAM exported batch JSON (array, wrapper {items|queue|data}, or single object).
 * Throws a clean Indonesian error if invalid or empty.
 */
export function parseMarketeamQueueJson(rawText: string): MarketeamQueueItem[] {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Isi file JSON MARKETEAM kosong.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('Format JSON tidak valid. Pastikan file berasal dari ekspor MARKETEAM.');
  }

  const rawList = extractRawQueueList(parsed);
  if (!rawList) {
    throw new Error('Struktur JSON bukan antrean konten MARKETEAM yang dikenali.');
  }

  const items = rawList
    .slice(0, 100)
    .map((entry, idx) => normalizeQueueItem(entry, idx))
    .filter((entry): entry is MarketeamQueueItem => entry !== null);

  if (!items.length) {
    throw new Error('Tidak ditemukan item naskah valid di dalam file JSON MARKETEAM.');
  }

  return items;
}

/**
 * Non-destructive detector used inside the existing CutFlow JSON import modal.
 * Returns normalized MARKETEAM items if the JSON is clearly a MARKETEAM queue
 * (no `segments[]`, has `script`/`title`/`brand`), otherwise returns null.
 */
export function detectMarketeamJsonPayload(rawText: string): MarketeamQueueItem[] | null {
  try {
    const parsed = JSON.parse(rawText.trim());
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (Array.isArray((parsed as Record<string, unknown>).segments)) {
        return null;
      }
    }
    const items = parseMarketeamQueueJson(rawText);
    return items.length > 0 ? items : null;
  } catch {
    return null;
  }
}

export function saveMarketeamItemsToSession(items: MarketeamQueueItem[]): void {
  try {
    if (!items.length) {
      window.sessionStorage.removeItem(MARKETEAM_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(MARKETEAM_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadMarketeamItemsFromSession(): MarketeamQueueItem[] {
  try {
    const raw = window.sessionStorage.getItem(MARKETEAM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry, idx) => normalizeQueueItem(entry, idx))
      .filter((entry): entry is MarketeamQueueItem => entry !== null);
  } catch {
    return [];
  }
}

export function clearMarketeamItemsFromSession(): void {
  try {
    window.sessionStorage.removeItem(MARKETEAM_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function isVerticalMarketeamFormat(item: MarketeamQueueItem): boolean {
  const combined = `${item.channel} ${item.contentType}`.toLowerCase();
  return /(reels|reel|tiktok|shorts|short|story|stories|vertical|vertikal|9\s*[:x]\s*16)/.test(
    combined
  );
}

function normalizeForDedupe(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNearDuplicateText(a: string, b: string): boolean {
  const na = normalizeForDedupe(a);
  const nb = normalizeForDedupe(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 16 && longer.startsWith(shorter)) {
    return true;
  }

  const tokensA = new Set(na.split(' ').filter((t) => t.length >= 2));
  const tokensB = new Set(nb.split(' ').filter((t) => t.length >= 2));
  if (tokensA.size >= 4 && tokensB.size >= 4) {
    let intersection = 0;
    tokensA.forEach((t) => {
      if (tokensB.has(t)) intersection += 1;
    });
    const union = tokensA.size + tokensB.size - intersection;
    if (union > 0 && intersection / union >= 0.8) {
      return true;
    }
  }
  return false;
}

function splitIntoSentences(line: string): string[] {
  return line
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const CTA_GENERIC_WORDS = new Set([
  'komen',
  'komentar',
  'comment',
  'tulis',
  'ketik',
  'bawah',
  'dibawah',
  'sekarang',
  'ya',
  'yuk',
  'aja',
  'saja',
  'langsung',
  'aku',
  'kami',
  'kita',
  'kamu',
  'anda',
  'ini',
  'itu',
  'dan',
  'di',
  'ke',
  'yang',
  'untuk',
  'dengan',
  'gratis',
  'tanpa',
  'kartu',
  'kredit',
  'kalau',
  'mau',
  'biar',
  'link',
  'bio',
  'dm',
  'chat',
  'klik',
  'cek',
  'coba',
]);

const CTA_ACTION_PATTERN_GLOBAL =
  /\b(komen|komentar|comment|tulis|ketik|dm|chat|klik|simpan|save|share|bagikan|follow|ikuti|daftar|cek|coba)\b/gi;

function extractCtaActionFamilies(text: string): Set<string> {
  const families = new Set<string>();
  const matches = text.matchAll(CTA_ACTION_PATTERN_GLOBAL);
  for (const m of matches) {
    const w = m[1].toLowerCase();
    if (w === 'komen' || w === 'komentar' || w === 'comment' || w === 'tulis' || w === 'ketik') {
      families.add('comment');
    } else if (w === 'simpan' || w === 'save') {
      families.add('save');
    } else if (w === 'share' || w === 'bagikan') {
      families.add('share');
    } else if (w === 'follow' || w === 'ikuti') {
      families.add('follow');
    } else if (w === 'dm' || w === 'chat') {
      families.add('dm');
    } else {
      families.add(w);
    }
  }
  return families;
}

function isDuplicateCta(existingLines: string[], candidate: string): boolean {
  const candNorm = normalizeForDedupe(candidate);
  const candFamilies = extractCtaActionFamilies(candNorm);
  if (candFamilies.size === 0) return false;
  const candWords = candNorm.split(' ').filter((w) => w.length >= 3);
  const candKeywords = candWords.filter((w) => !CTA_GENERIC_WORDS.has(w));
  if (candKeywords.length === 0) return false;

  // Check only the recent/final sentences so we don't accidentally drop body mentions
  const startIdx = Math.max(0, existingLines.length - 4);
  for (let i = startIdx; i < existingLines.length; i++) {
    const prevNorm = normalizeForDedupe(existingLines[i]);
    const prevFamilies = extractCtaActionFamilies(prevNorm);
    let hasSharedFamily = false;
    candFamilies.forEach((fam) => {
      if (prevFamilies.has(fam)) hasSharedFamily = true;
    });
    if (!hasSharedFamily) continue;
    const prevSet = new Set(prevNorm.split(' ').filter((w) => w.length >= 3));
    if (candKeywords.some((kw) => prevSet.has(kw))) {
      return true;
    }
  }
  return false;
}

/**
 * Strips standalone script section labels (HOOK:, BODY:, CTA:, VISUAL:, etc.),
 * separates visual direction lines, and deduplicates repeated opening/consecutive lines
 * and repeated closing CTAs so spoken transcript & captions stay clean.
 */
export function extractCleanScriptAndVisualNotes(
  rawScript: string,
  cta?: string
): { cleanScript: string; spokenLines: string[]; visualNotes: string[] } {
  const lines = stripControlChars(rawScript || '', true).split('\n');
  const spokenLines: string[] = [];
  const visualNotes: string[] = [];
  let openingSentence = '';

  const pushUniqueSentence = (candidate: string) => {
    const clean = stripLightMarkdown(candidate.replace(/\s+/g, ' ').trim());
    if (!clean) return;
    // Skip hashtag-only lines if any slipped in
    if (/^(?:#\S+\s*)+$/.test(clean)) return;
    // Drop consecutive duplicate or near-duplicate sentences
    const prev = spokenLines[spokenLines.length - 1];
    if (prev && isNearDuplicateText(prev, clean)) return;
    // Prevent opening hook sentence from repeating in the first few spoken entries
    if (openingSentence && spokenLines.length <= 4 && isNearDuplicateText(openingSentence, clean)) {
      return;
    }
    // Prevent redundant short CTA echoes near the end (e.g. "komen MARKETEAM di bawah ya" + "Komentar MARKETEAM")
    if (clean.split(/\s+/).length <= 8 && isDuplicateCta(spokenLines, clean)) {
      return;
    }
    if (!openingSentence) {
      openingSentence = clean;
    }
    spokenLines.push(clean);
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Truncate everything below `--- CAPTION` (including social hashtags & metadata)
    if (CAPTION_SEPARATOR_PATTERN.test(trimmed)) {
      break;
    }

    // Ignore decorative separator lines
    if (/^[-–—=_*•·]{2,}$/.test(trimmed)) continue;

    // Drop markdown heading prefix (#, ##, ###) before matching labels
    const unheaded = trimmed.replace(/^#{1,6}\s+/, '').trim();

    // Capture inline visual direction lines separately instead of putting them in captions/VO
    const visualMatch = unheaded.match(INLINE_VISUAL_LINE_PATTERN);
    if (visualMatch) {
      const note = stripLightMarkdown(visualMatch[1].trim());
      if (note) visualNotes.push(note);
      continue;
    }

    // Drop standalone section headers (including bracketed time tags like [HOOK — 0:00–0:03])
    if (STANDALONE_HEADER_PATTERN.test(unheaded)) {
      continue;
    }

    // Skip bracket-only structural tags such as [ISI 1 - 0:03–0:10] or [OUTRO 00:25]
    if (/^\[\s*[^\]]{1,60}\s*\]\s*:?\s*$/.test(unheaded)) {
      continue;
    }

    // Strip inline prefixes like "[HOOK — 0:00–0:03] ", "Teks Layar: ", "Narasi: ", "VO: ", "CTA: "
    let sentence = unheaded
      .replace(/^[-*•]\s+/, '')
      .replace(INLINE_SECTION_PREFIX_PATTERN, '')
      .trim();

    // Re-check if the remaining line after stripping prefix became a visual note (e.g. "[ISI 1] Visual: ...")
    const nestedVisual = sentence.match(INLINE_VISUAL_LINE_PATTERN);
    if (nestedVisual) {
      const note = stripLightMarkdown(nestedVisual[1].trim());
      if (note) visualNotes.push(note);
      continue;
    }

    // Strip inline parenthetical/bracketed cues containing "visual" or timecodes
    sentence = sentence
      .replace(/\[\s*[^\]]*(?:\d{1,2}:\d{2}|visual|shot|b-?roll|sfx)[^\]]*\]/gi, '')
      .trim();
    // Strip markdown formatting before quotes/splitting
    sentence = stripLightMarkdown(sentence);
    // Strip surrounding quotes if whole line is wrapped in quotes
    if (/^["“].*["”]$/.test(sentence) && sentence.length > 2) {
      sentence = sentence.slice(1, -1).trim();
    }

    if (sentence) {
      // Split inline sentences so repeated opening lines on the same paragraph are also deduped
      const parts = splitIntoSentences(sentence);
      if (parts.length > 1) {
        parts.forEach((p) => pushUniqueSentence(p));
      } else {
        pushUniqueSentence(sentence);
      }
    }
  }

  const cleanCta = stripLightMarkdown((cta || '').replace(INLINE_SECTION_PREFIX_PATTERN, '').trim());
  if (cleanCta) {
    const joinedNorm = normalizeForDedupe(spokenLines.join(' '));
    const ctaNorm = normalizeForDedupe(cleanCta);
    const ctaProbe = ctaNorm.slice(0, Math.min(24, ctaNorm.length));
    const alreadyExists =
      (ctaProbe && joinedNorm.includes(ctaProbe)) ||
      spokenLines.some((l) => isNearDuplicateText(l, cleanCta)) ||
      isDuplicateCta(spokenLines, cleanCta);
    if (!alreadyExists) {
      pushUniqueSentence(cleanCta);
    }
  }

  return {
    cleanScript: spokenLines.join('\n'),
    spokenLines,
    visualNotes,
  };
}

export function estimateScriptDurationSec(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words <= 0) return 30;
  // Natural Bahasa Indonesia talking-head pace ~2.4 words/sec
  const rawSec = Math.round(words / 2.4);
  return Math.max(15, Math.min(60, rawSec));
}

export function buildStudioFormFieldsFromMarketeam(item: MarketeamQueueItem): MarketeamStudioFields {
  const { cleanScript, visualNotes } = extractCleanScriptAndVisualNotes(item.script, item.cta);
  const transcript = cleanScript || item.title || item.tagline || '';

  const contextParts: string[] = [];
  if (item.brand) contextParts.push(`Brand: ${item.brand}`);
  if (item.channel) contextParts.push(`Channel: ${item.channel}`);
  if (item.contentType) contextParts.push(`Content Type: ${item.contentType}`);
  if (item.tagline) contextParts.push(`Tagline: ${item.tagline}`);
  if (visualNotes.length > 0) {
    contextParts.push(`Catatan visual naskah: ${visualNotes.join(' | ')}`);
  }

  const notesParts: string[] = [];
  if (item.title) notesParts.push(`Judul: ${item.title}`);
  if (item.cta) notesParts.push(`CTA: ${item.cta}`);
  if (item.brandColor) notesParts.push(`Warna aksen brand: ${item.brandColor}`);
  if (item.scheduledFor) {
    notesParts.push(
      `Jadwal: ${item.scheduledFor}${item.scheduledTime ? ` ${item.scheduledTime}` : ''}`
    );
  }

  return {
    transcript,
    visualContext: contextParts.join('\n'),
    directorNotes: notesParts.join('\n'),
    durationSec: estimateScriptDurationSec(transcript),
  };
}

const MAX_WORDS_PER_SPOKEN_SEGMENT = 18;
const MIN_WORDS_PER_SPLIT_CLAUSE = 5;

function splitLongSentenceAtNaturalPause(sentence: string): string[] {
  const clean = sentence.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= MAX_WORDS_PER_SPOKEN_SEGMENT) {
    return [clean];
  }

  // Candidate clause separators ordered from strongest to softer natural breath
  const separatorRegex = /([—–;:]|,)\s+/g;
  const midChar = clean.length / 2;
  let bestSplitIdx = -1;
  let bestScore = Infinity;

  let match: RegExpExecArray | null;
  while ((match = separatorRegex.exec(clean)) !== null) {
    const splitPos = match.index + match[1].length;
    const left = clean.slice(0, splitPos).trim();
    const right = clean.slice(splitPos).trim();
    const leftWords = left.split(/\s+/).filter(Boolean).length;
    const rightWords = right.split(/\s+/).filter(Boolean).length;
    if (leftWords < MIN_WORDS_PER_SPLIT_CLAUSE || rightWords < MIN_WORDS_PER_SPLIT_CLAUSE) {
      continue;
    }
    const strengthBonus = match[1] === ',' ? 22 : 0;
    const score = Math.abs(splitPos - midChar) + strengthBonus;
    if (score < bestScore) {
      bestScore = score;
      bestSplitIdx = splitPos;
    }
  }

  if (bestSplitIdx > 0) {
    const left = clean.slice(0, bestSplitIdx).trim();
    const right = clean.slice(bestSplitIdx).trim();
    return [
      ...splitLongSentenceAtNaturalPause(left),
      ...splitLongSentenceAtNaturalPause(right),
    ];
  }

  // Last-resort balanced split near a natural connector word (dan/tapi/karena/yang/lalu/untuk/sehingga)
  const softConnectors = new Set([
    'tapi',
    'tetapi',
    'karena',
    'lalu',
    'kemudian',
    'sehingga',
    'sementara',
    'sekaligus',
    'supaya',
    'agar',
    'kalau',
    'jika',
  ]);
  const midWord = Math.floor(words.length / 2);
  let connectorIdx = -1;
  let bestDist = Infinity;
  for (let i = MIN_WORDS_PER_SPLIT_CLAUSE; i <= words.length - MIN_WORDS_PER_SPLIT_CLAUSE; i++) {
    const w = words[i].toLowerCase().replace(/[^a-z]/g, '');
    if (softConnectors.has(w)) {
      const dist = Math.abs(i - midWord);
      if (dist < bestDist) {
        bestDist = dist;
        connectorIdx = i;
      }
    }
  }

  if (connectorIdx > 0) {
    return [
      ...splitLongSentenceAtNaturalPause(words.slice(0, connectorIdx).join(' ')),
      ...splitLongSentenceAtNaturalPause(words.slice(connectorIdx).join(' ')),
    ];
  }

  // Keep as 1 fluent segment if no safe clause break exists (never chop blindly mid-phrase)
  return [clean];
}

function splitLinesIntoSpokenSegments(lines: string[]): string[] {
  const result: string[] = [];

  for (const rawLine of lines) {
    const clean = rawLine.replace(/\s+/g, ' ').trim();
    if (!clean) continue;

    // Split on clear sentence boundaries while avoiding breaking decimals/URLs/handles
    const sentences = clean
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"“‘@#])/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      const clauses = splitLongSentenceAtNaturalPause(sentence);
      for (const clause of clauses) {
        if (!clause) continue;
        // Merge very short orphan fragments (<= 3 words) into previous segment when safe
        const wordCount = clause.split(/\s+/).filter(Boolean).length;
        const prev = result[result.length - 1];
        if (prev && wordCount <= 3) {
          const prevWords = prev.split(/\s+/).filter(Boolean).length;
          if (prevWords + wordCount <= MAX_WORDS_PER_SPOKEN_SEGMENT) {
            result[result.length - 1] = `${prev} ${clause}`;
            continue;
          }
        }
        result.push(clause);
      }
    }
  }

  return result;
}

function pickHighlightWord(text: string): string {
  const tokens = text
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-zA-Z0-9%]+|[^a-zA-Z0-9%]+$/g, ''))
    .filter(Boolean);
  if (!tokens.length) return '';

  // Prioritize numeric metrics / percentages / money
  const metric = tokens.find((t) => /\d/.test(t));
  if (metric) return metric;

  // Otherwise pick longest non-stopword
  const meaningful = tokens.filter((t) => !STOP_WORDS_ID.has(t.toLowerCase()) && t.length >= 3);
  const pool = meaningful.length > 0 ? meaningful : tokens;
  return pool.reduce((best, curr) => (curr.length > best.length ? curr : best), pool[0]);
}

function buildStockHintFromExcerpt(text: string, brand: string, index: number): string {
  const lower = text.toLowerCase();
  if (/(pulang|macet|kereta|mrt|krl|komuter|jalan|malam|sore|lembur|capek|lelah)/.test(lower)) {
    return 'person commuting sunset city window vertical';
  }
  if (/(deadline|mepet|panik|stres|buruk|salah|gagal|masalah|kelarin|tumpuk)/.test(lower)) {
    return 'busy office desk laptop late evening working';
  }
  if (/(uang|omzet|profit|rp|juta|miliar|harga|diskon|promo|jual|hemat|gaji)/.test(lower)) {
    return 'modern office workspace laptop finance chart';
  }
  if (/(data|riset|grafik|persen|%|angka|statistik|hasil|laporan)/.test(lower)) {
    return 'analytics dashboard screen modern office desk';
  }
  if (/(tim|kerja|kantor|meeting|rapat|bisnis|brand|klien|strategi|atasan|boss)/.test(lower)) {
    return 'modern office meeting room workspace minimal';
  }
  if (/(hp|konten|sosial|reels|tiktok|upload|posting|video|kamera)/.test(lower)) {
    return 'minimalist desk laptop smartphone workspace';
  }
  if (/(chat|dm|komentar|klik|link|daftar|follow|simpan|save|bagikan)/.test(lower)) {
    return 'hands typing laptop desk coffee warm light';
  }
  const facelessFallbacks = [
    'modern office desk laptop morning light vertical',
    'minimalist workspace coffee notebook aesthetic',
    'empty conference room warm sunlight modern',
    'modern office glass hallway commute city',
  ];
  if (index === 0) {
    return facelessFallbacks[0];
  }
  return brand
    ? facelessFallbacks[index % facelessFallbacks.length]
    : facelessFallbacks[(index + 1) % facelessFallbacks.length];
}

const MAJOR_SECTION_SFX_PATTERN =
  /\b(kacamata\s*(?:1|2|3|pertama|kedua|ketiga)|solusi|kesimpulan|intinya|poin\s*(?:1|2|3|pertama|kedua|ketiga)|langkah\s*(?:1|2|3|pertama|kedua|ketiga)|rahasia|faktanya|cara\s+mengatasi|mulai\s+sekarang|simpan\s+video)\b/i;

function computeMajorSfxIndices(segments: string[]): Map<number, SfxType> {
  const map = new Map<number, SfxType>();
  if (segments.length === 0) return map;

  // Always accent opening Hook & closing CTA
  map.set(0, 'bass_drop');
  if (segments.length > 1) {
    map.set(segments.length - 1, 'pop');
  }

  // Only place mid-video whoosh SFX on real section transitions (at least 2 full sentences apart)
  let lastPlaced = 0;
  for (let i = 1; i < segments.length - 1; i++) {
    if (i - lastPlaced < 2) continue;
    if (MAJOR_SECTION_SFX_PATTERN.test(segments[i])) {
      map.set(i, 'whoosh');
      lastPlaced = i;
    }
  }

  // If no explicit section keyword matched, add at most 1–2 subtle section pivots on longer scripts
  const middleCount = map.size - (segments.length > 1 ? 2 : 1);
  if (middleCount === 0 && segments.length >= 5) {
    const mid = Math.floor(segments.length / 2);
    map.set(mid, 'whoosh');
  }

  return map;
}

/**
 * Converts a MARKETEAM queue item directly into a valid CutFlow EditingPlan
 * ready for instant preview & editing in the Timeline tab — with ZERO dummy video URLs
 * and clean caption text (no [Script: HOOK] prefixes or standalone section labels).
 */
export function buildInstantPlanFromMarketeam(item: MarketeamQueueItem): EditingPlan {
  const isVertical = isVerticalMarketeamFormat(item);
  const accentColor = item.brandColor || '#FACC15';
  const { spokenLines, visualNotes } = extractCleanScriptAndVisualNotes(item.script, item.cta);

  const sourceLines =
    spokenLines.length > 0
      ? spokenLines
      : [item.title, item.tagline, item.cta].map((v) => v.trim()).filter(Boolean);

  const spokenSegmentsRaw = splitLinesIntoSpokenSegments(sourceLines);
  const spokenSegments: string[] = [];
  for (const segText of spokenSegmentsRaw) {
    const prev = spokenSegments[spokenSegments.length - 1];
    if (prev && isNearDuplicateText(prev, segText)) continue;
    spokenSegments.push(segText);
  }
  if (!spokenSegments.length) {
    spokenSegments.push('Mulai hook pembuka Anda');
  }

  // Keep segments at natural full-sentence level (typically 6–14 segments, max 24)
  // On-screen 3–4 word viral caption pacing is rendered dynamically by captionChunks.ts!
  const finalBeats = spokenSegments.slice(0, 24);
  const majorSfxMap = computeMajorSfxIndices(finalBeats);

  let cursor = 0;
  const segments: EditSegment[] = finalBeats.map((beatText, idx) => {
    const wordCount = beatText.split(/\s+/).filter(Boolean).length;
    const isOpening = idx === 0;
    const isClosing = idx === finalBeats.length - 1;
    // Realistic natural Indonesian VO pacing (~0.38s/word + 0.35s breath, min 1.4s, max 8.5s)
    const duration = Number(
      Math.max(1.4, Math.min(8.5, 0.35 + wordCount * 0.38)).toFixed(2)
    );
    const startTime = Number(cursor.toFixed(2));
    const endTime = Number((startTime + duration).toFixed(2));
    cursor = endTime;

    const cameraMotion: CameraMotionType = isOpening
      ? 'zoom_in'
      : isClosing
      ? 'zoom_out'
      : idx % 2 === 1
      ? 'static'
      : 'zoom_in';

    // SFX strictly limited to major section transitions (Hook, section pivot, CTA)
    const sfxType: SfxType = majorSfxMap.get(idx) ?? 'none';

    const transition: TransitionType = isOpening
      ? 'none'
      : majorSfxMap.has(idx)
      ? 'whip_pan_left'
      : idx % 2 === 0
      ? 'crossfade'
      : 'none';

    const visualHint =
      visualNotes[idx] ||
      (isOpening
        ? 'Hook pembuka: visual suasana kerja/meja kerja kontras tinggi (mode faceless).'
        : isClosing
        ? 'Penutup & ajakan aksi (CTA) tegas di dalam area aman.'
        : 'Sisipkan footage suasana kerja (meja kerja, laptop, kantor, ruang rapat, atau perjalanan pulang).');

    return {
      segment_id: idx + 1,
      start_time: startTime,
      end_time: endTime,
      duration,
      transcript_excerpt: beatText,
      intonation_mood: isOpening ? 'Hook Tegas' : isClosing ? 'Ajakan Aksi' : 'Informatif',
      caption: {
        text: beatText,
        highlight_word: pickHighlightWord(beatText),
        animation: isOpening ? 'punch_impact' : isClosing ? 'pop_scale' : 'slide_up',
        position: 'lower_third',
        box_style: 'outline_thick',
        font_scale: DEFAULT_CAPTION_FONT_SCALE,
        text_color: '#FFFFFF',
        highlight_color: accentColor,
      },
      camera_motion: {
        type: cameraMotion,
        intensity: isOpening ? 0.85 : 0.6,
        trigger_reason: isOpening
          ? 'Penekanan hook pembuka'
          : isClosing
          ? 'Penekanan kalimat CTA'
          : 'Ritme pergantian segmen',
      },
      b_roll: {
        needed: idx === 1 || idx === Math.floor(finalBeats.length / 2),
        stock_search_query_en: buildStockHintFromExcerpt(beatText, item.brand, idx),
        visual_note: visualHint,
      },
      sfx: {
        type: sfxType,
        sync_point: isOpening ? 'start' : 'caption_in',
        volume_db: -10,
      },
      transition,
    };
  });

  const totalDuration = Number(cursor.toFixed(2));
  const summaryPrefix = item.brand ? `[${item.brand}] ` : '';

  return {
    selected_style: isVertical ? 'viral_retention' : 'raymond_explainer',
    video_summary: `${summaryPrefix}${item.title || 'Draft MARKETEAM'}`.slice(0, 140),
    total_duration_sec: totalDuration,
    aspect_mode: isVertical ? '9:16' : '16:9',
    style_profile: {
      font_style: '"Plus Jakarta Sans", "Inter", sans-serif',
      primary_color: '#FFFFFF',
      highlight_color: accentColor,
      pacing_rhythm: 'Kalimat utuh natural · caption 3–4 kata/beat',
      theme_pack: 'viral_retention',
      card_style: 'bold_kinetic',
    },
    segments,
  };
}
