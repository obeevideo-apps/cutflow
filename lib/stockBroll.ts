export type StockProvider = 'pexels' | 'pixabay' | 'unsplash';
export type StockProviderFilter = 'all' | StockProvider;
export type StockMediaType = 'video' | 'photo';
export type StockOrientation = 'all' | 'portrait' | 'landscape' | 'square';

export interface StockBRollItem {
  id: string;
  provider: StockProvider;
  mediaType: StockMediaType;
  title: string;
  author: string;
  authorUrl: string;
  sourceUrl: string;
  thumbnailUrl: string;
  previewVideoUrl?: string;
  downloadUrl: string;
  width: number;
  height: number;
  durationSec?: number;
  fileExt: string;
  mimeType: string;
}

export interface StockProviderStatus {
  pexels: boolean;
  pixabay: boolean;
  unsplash: boolean;
}

export interface StockSearchResult {
  items: StockBRollItem[];
  page: number;
  perPage: number;
  hasMore: boolean;
  configuredProviders: StockProviderStatus;
  activeProviders: StockProvider[];
  warnings: string[];
  query: string;
  mediaType: StockMediaType;
  orientation: StockOrientation;
}

export interface StockMediaDownloadResult {
  buffer: Buffer;
  contentType: string;
  fileName: string;
}

class StockBrollError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_QUERY_LEN = 120;
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 35_000;
const MAX_REDIRECT_HOPS = 4;

const ALLOWED_EXACT_HOSTS = new Set([
  'pexels.com',
  'www.pexels.com',
  'images.pexels.com',
  'videos.pexels.com',
  'pixabay.com',
  'www.pixabay.com',
  'cdn.pixabay.com',
  'unsplash.com',
  'www.unsplash.com',
  'images.unsplash.com',
  'plus.unsplash.com',
  'api.unsplash.com',
  'vod-progressive.akamaized.net',
]);

const ALLOWED_HOST_SUFFIXES = [
  '.pexels.com',
  '.pixabay.com',
  '.unsplash.com',
  '.vimeocdn.com',
];

function isIpLiteral(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) return true;
  if (clean.includes(':')) return true;
  return false;
}

export function isAllowedStockMediaUrl(rawUrl: string): URL | null {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return null;
  }
  if (isIpLiteral(host)) return null;

  if (ALLOWED_EXACT_HOSTS.has(host)) return parsed;
  if (ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return parsed;
  return null;
}

function sanitizeSafeExternalUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeQuery(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LEN);
}

function normalizeProviderFilter(raw: unknown): StockProviderFilter {
  if (raw === 'pexels' || raw === 'pixabay' || raw === 'unsplash') return raw;
  return 'all';
}

function normalizeMediaType(raw: unknown): StockMediaType {
  return raw === 'photo' ? 'photo' : 'video';
}

function normalizeOrientation(raw: unknown): StockOrientation {
  if (raw === 'portrait' || raw === 'landscape' || raw === 'square') return raw;
  return 'all';
}

function normalizePositiveInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function cleanFileName(raw: unknown, fallbackExt: string): string {
  const safeExt = fallbackExt.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  const base = typeof raw === 'string' ? raw : 'broll-stock';
  const cleaned = base
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9-_]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${cleaned || 'broll-stock'}.${safeExt}`;
}

export function getConfiguredStockProviders(): StockProviderStatus {
  return {
    pexels: Boolean(process.env.PEXELS_API_KEY?.trim()),
    pixabay: Boolean(process.env.PIXABAY_API_KEY?.trim()),
    unsplash: Boolean(process.env.UNSPLASH_ACCESS_KEY?.trim()),
  };
}

async function fetchJsonWithTimeout(
  url: string,
  headers: Record<string, string> = {}
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new StockBrollError(502, 'Kunci API layanan stok ditolak atau belum valid.');
      }
      if (res.status === 429) {
        throw new StockBrollError(429, 'Batas pencarian layanan stok sedang tercapai. Coba lagi sebentar.');
      }
      throw new StockBrollError(502, `Layanan stok merespons dengan kode ${res.status}.`);
    }
    const data = await res.json();
    if (!data || typeof data !== 'object') return {};
    return data as Record<string, unknown>;
  } catch (err: unknown) {
    if (err instanceof StockBrollError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new StockBrollError(504, 'Waktu tunggu pencarian stok habis. Coba ulangi.');
    }
    throw new StockBrollError(502, 'Gagal terhubung ke layanan stok media.');
  } finally {
    clearTimeout(timer);
  }
}

interface PexelsVideoFile {
  link?: string;
  file_type?: string;
  quality?: string;
  width?: number;
  height?: number;
}

function pickOptimalPexelsVideoFile(files: PexelsVideoFile[]): PexelsVideoFile | null {
  const mp4Files = files.filter(
    (f) =>
      typeof f.link === 'string' &&
      isAllowedStockMediaUrl(f.link) &&
      (f.file_type === 'video/mp4' || f.link.toLowerCase().includes('.mp4'))
  );
  if (!mp4Files.length) return null;

  // Target around 1080p/720p (<= 1920px max dimension) for fast preview & lean storage
  const scored = mp4Files.map((f) => {
    const w = Number(f.width || 0);
    const h = Number(f.height || 0);
    const maxDim = Math.max(w, h);
    let score = 0;
    if (maxDim >= 720 && maxDim <= 1920) {
      score += 100 - Math.abs(maxDim - 1280) / 20;
    } else if (maxDim > 1920) {
      score += 40 - (maxDim - 1920) / 100;
    } else {
      score += maxDim / 20;
    }
    if (f.quality === 'hd') score += 15;
    return { f, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.f || null;
}

function pickPreviewPexelsVideoFile(files: PexelsVideoFile[], fallback: PexelsVideoFile): PexelsVideoFile {
  const mp4Files = files.filter(
    (f) =>
      typeof f.link === 'string' &&
      isAllowedStockMediaUrl(f.link) &&
      (f.file_type === 'video/mp4' || f.link.toLowerCase().includes('.mp4'))
  );
  const sd = mp4Files
    .filter((f) => Math.max(Number(f.width || 0), Number(f.height || 0)) <= 960)
    .sort((a, b) => Math.max(Number(b.width || 0), Number(b.height || 0)) - Math.max(Number(a.width || 0), Number(a.height || 0)));
  return sd[0] || fallback;
}

async function searchPexels(
  query: string,
  mediaType: StockMediaType,
  orientation: StockOrientation,
  page: number,
  perPage: number
): Promise<{ items: StockBRollItem[]; hasMore: boolean }> {
  const apiKey = process.env.PEXELS_API_KEY?.trim();
  if (!apiKey) return { items: [], hasMore: false };

  const isBrowse = !query;
  const params = new URLSearchParams({
    page: String(page),
    per_page: String(perPage),
  });
  if (!isBrowse) {
    params.set('query', query);
    if (orientation !== 'all') {
      params.set('orientation', orientation);
    }
  }

  const endpoint = isBrowse
    ? mediaType === 'video'
      ? `https://api.pexels.com/videos/popular?${params.toString()}`
      : `https://api.pexels.com/v1/curated?${params.toString()}`
    : mediaType === 'video'
    ? `https://api.pexels.com/videos/search?${params.toString()}`
    : `https://api.pexels.com/v1/search?${params.toString()}`;

  const data = await fetchJsonWithTimeout(endpoint, { Authorization: apiKey });
  const totalResults = Number(data.total_results || 0);
  const rawListLen =
    mediaType === 'video'
      ? Array.isArray(data.videos)
        ? data.videos.length
        : 0
      : Array.isArray(data.photos)
      ? data.photos.length
      : 0;
  const hasMore = totalResults > 0 ? page * perPage < totalResults : rawListLen >= perPage;

  if (mediaType === 'video') {
    const videos = Array.isArray(data.videos) ? data.videos : [];
    const items: StockBRollItem[] = [];
    for (const raw of videos) {
      if (!raw || typeof raw !== 'object') continue;
      const v = raw as Record<string, unknown>;
      const files = Array.isArray(v.video_files) ? (v.video_files as PexelsVideoFile[]) : [];
      const best = pickOptimalPexelsVideoFile(files);
      if (!best || !best.link) continue;
      const preview = pickPreviewPexelsVideoFile(files, best);
      const user = v.user && typeof v.user === 'object' ? (v.user as Record<string, unknown>) : {};
      const thumb = sanitizeSafeExternalUrl(v.image);
      const sourceUrl = sanitizeSafeExternalUrl(v.url);
      if (!thumb) continue;

      items.push({
        id: `pexels-v-${String(v.id ?? items.length)}`,
        provider: 'pexels',
        mediaType: 'video',
        title: query || String(v.url || '').split('/').filter(Boolean).pop()?.replace(/-\d+$/, '').replace(/-/g, ' ').slice(0, 80) || 'Pexels Popular Video',
        author: String(user.name || 'Pexels Creator').slice(0, 80),
        authorUrl: sanitizeSafeExternalUrl(user.url),
        sourceUrl,
        thumbnailUrl: thumb,
        previewVideoUrl: preview.link,
        downloadUrl: best.link,
        width: Number(best.width || v.width || 0),
        height: Number(best.height || v.height || 0),
        durationSec: Number(v.duration || 0) || undefined,
        fileExt: 'mp4',
        mimeType: 'video/mp4',
      });
    }
    return { items, hasMore };
  }

  const photos = Array.isArray(data.photos) ? data.photos : [];
  const items: StockBRollItem[] = [];
  for (const raw of photos) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    const src = p.src && typeof p.src === 'object' ? (p.src as Record<string, unknown>) : {};
    const thumb = sanitizeSafeExternalUrl(src.medium || src.large);
    const dlRaw = String(src.large2x || src.large || src.original || '');
    if (!thumb || !isAllowedStockMediaUrl(dlRaw)) continue;
    items.push({
      id: `pexels-p-${String(p.id ?? items.length)}`,
      provider: 'pexels',
      mediaType: 'photo',
      title: String(p.alt || query || 'Pexels Curated Photo').slice(0, 100),
      author: String(p.photographer || 'Pexels Photographer').slice(0, 80),
      authorUrl: sanitizeSafeExternalUrl(p.photographer_url),
      sourceUrl: sanitizeSafeExternalUrl(p.url),
      thumbnailUrl: thumb,
      downloadUrl: dlRaw,
      width: Number(p.width || 0),
      height: Number(p.height || 0),
      fileExt: 'jpg',
      mimeType: 'image/jpeg',
    });
  }
  return { items, hasMore };
}

interface PixabayVideoVariant {
  url?: string;
  width?: number;
  height?: number;
  size?: number;
}

async function searchPixabay(
  query: string,
  mediaType: StockMediaType,
  orientation: StockOrientation,
  page: number,
  perPage: number
): Promise<{ items: StockBRollItem[]; hasMore: boolean }> {
  const apiKey = process.env.PIXABAY_API_KEY?.trim();
  if (!apiKey) return { items: [], hasMore: false };

  // Pixabay requires per_page between 3 and 200.
  // For videos with orientation filtering, fetch a larger batch because Pixabay video API lacks an orientation param.
  const requestPerPage =
    mediaType === 'video' && (orientation === 'portrait' || orientation === 'landscape')
      ? Math.max(30, Math.min(50, perPage * 3))
      : Math.max(3, Math.min(50, perPage));
  const params = new URLSearchParams({
    key: apiKey,
    page: String(page),
    per_page: String(requestPerPage),
    safesearch: 'true',
    order: 'popular',
  });
  if (query) {
    params.set('q', query);
  }

  if (mediaType === 'photo') {
    params.set('image_type', 'photo');
    if (orientation === 'portrait') params.set('orientation', 'vertical');
    else if (orientation === 'landscape') params.set('orientation', 'horizontal');
  }

  const endpoint =
    mediaType === 'video'
      ? `https://pixabay.com/api/videos/?${params.toString()}`
      : `https://pixabay.com/api/?${params.toString()}`;

  const data = await fetchJsonWithTimeout(endpoint);
  const totalHits = Number(data.totalHits || data.total || 0);
  const hasMore = page * requestPerPage < totalHits;
  const hits = Array.isArray(data.hits) ? data.hits : [];

  if (mediaType === 'video') {
    const matchedItems: StockBRollItem[] = [];
    const fallbackItems: StockBRollItem[] = [];
    for (const raw of hits) {
      if (!raw || typeof raw !== 'object') continue;
      const v = raw as Record<string, unknown>;
      const videos = v.videos && typeof v.videos === 'object' ? (v.videos as Record<string, PixabayVideoVariant>) : {};
      const medium = videos.medium;
      const large = videos.large;
      const small = videos.small;
      const chosen =
        (large && large.url && Math.max(Number(large.width || 0), Number(large.height || 0)) <= 1920 ? large : null) ||
        (medium && medium.url ? medium : null) ||
        (small && small.url ? small : null) ||
        (large && large.url ? large : null);
      if (!chosen || !chosen.url || !isAllowedStockMediaUrl(chosen.url)) continue;

      const w = Number(chosen.width || 0);
      const h = Number(chosen.height || 0);
      const matchesOrientation =
        orientation === 'all' ||
        (orientation === 'portrait' && (w === 0 || h === 0 || h >= w)) ||
        (orientation === 'landscape' && (w === 0 || h === 0 || w >= h)) ||
        (orientation === 'square' && (w === 0 || h === 0 || Math.abs(w - h) <= Math.max(w, h) * 0.25));

      const previewUrl =
        small?.url && isAllowedStockMediaUrl(small.url)
          ? small.url
          : medium?.url && isAllowedStockMediaUrl(medium.url)
          ? medium.url
          : chosen.url;
      const thumbRaw =
        medium && (medium as Record<string, unknown>).thumbnail
          ? String((medium as Record<string, unknown>).thumbnail)
          : small && (small as Record<string, unknown>).thumbnail
          ? String((small as Record<string, unknown>).thumbnail)
          : '';
      const thumb = sanitizeSafeExternalUrl(thumbRaw);
      if (!thumb) continue;

      const item: StockBRollItem = {
        id: `pixabay-v-${String(v.id ?? matchedItems.length + fallbackItems.length)}`,
        provider: 'pixabay',
        mediaType: 'video',
        title: String(v.tags || query || 'Pixabay Popular Video').slice(0, 100),
        author: String(v.user || 'Pixabay Creator').slice(0, 80),
        authorUrl: v.user_id
          ? `https://pixabay.com/users/${encodeURIComponent(String(v.user || 'user'))}-${encodeURIComponent(String(v.user_id))}/`
          : 'https://pixabay.com/',
        sourceUrl: sanitizeSafeExternalUrl(v.pageURL),
        thumbnailUrl: thumb,
        previewVideoUrl: previewUrl,
        downloadUrl: chosen.url,
        width: w,
        height: h,
        durationSec: Number(v.duration || 0) || undefined,
        fileExt: 'mp4',
        mimeType: 'video/mp4',
      };
      if (matchesOrientation) {
        matchedItems.push(item);
      } else {
        fallbackItems.push(item);
      }
    }
    const items = (matchedItems.length > 0 ? matchedItems : fallbackItems).slice(0, perPage);
    return { items, hasMore };
  }

  const items: StockBRollItem[] = [];
  for (const raw of hits) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    const thumb = sanitizeSafeExternalUrl(p.webformatURL || p.previewURL);
    const dlRaw = String(p.largeImageURL || p.webformatURL || '');
    if (!thumb || !isAllowedStockMediaUrl(dlRaw)) continue;
    items.push({
      id: `pixabay-p-${String(p.id ?? items.length)}`,
      provider: 'pixabay',
      mediaType: 'photo',
      title: String(p.tags || query || 'Pixabay Popular Photo').slice(0, 100),
      author: String(p.user || 'Pixabay Creator').slice(0, 80),
      authorUrl: p.user_id
        ? `https://pixabay.com/users/${encodeURIComponent(String(p.user || 'user'))}-${encodeURIComponent(String(p.user_id))}/`
        : 'https://pixabay.com/',
      sourceUrl: sanitizeSafeExternalUrl(p.pageURL),
      thumbnailUrl: thumb,
      downloadUrl: dlRaw,
      width: Number(p.imageWidth || p.webformatWidth || 0),
      height: Number(p.imageHeight || p.webformatHeight || 0),
      fileExt: 'jpg',
      mimeType: 'image/jpeg',
    });
  }
  return { items, hasMore };
}

async function searchUnsplash(
  query: string,
  orientation: StockOrientation,
  page: number,
  perPage: number
): Promise<{ items: StockBRollItem[]; hasMore: boolean }> {
  const accessKey = process.env.UNSPLASH_ACCESS_KEY?.trim();
  if (!accessKey) return { items: [], hasMore: false };

  const isBrowse = !query;
  const params = new URLSearchParams({
    page: String(page),
    per_page: String(perPage),
  });
  if (isBrowse) {
    params.set('order_by', 'popular');
  } else {
    params.set('query', query);
    if (orientation === 'portrait' || orientation === 'landscape') {
      params.set('orientation', orientation);
    } else if (orientation === 'square') {
      params.set('orientation', 'squarish');
    }
  }

  const endpoint = isBrowse
    ? `https://api.unsplash.com/photos?${params.toString()}`
    : `https://api.unsplash.com/search/photos?${params.toString()}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let rawData: unknown;
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Client-ID ${accessKey}`,
        'Accept-Version': 'v1',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new StockBrollError(502, 'Kunci API Unsplash ditolak atau belum valid.');
      }
      if (res.status === 429) {
        throw new StockBrollError(429, 'Batas pencarian Unsplash sedang tercapai. Coba lagi sebentar.');
      }
      throw new StockBrollError(502, `Unsplash merespons dengan kode ${res.status}.`);
    }
    rawData = await res.json();
  } catch (err: unknown) {
    if (err instanceof StockBrollError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new StockBrollError(504, 'Waktu tunggu pencarian Unsplash habis. Coba ulangi.');
    }
    throw new StockBrollError(502, 'Gagal terhubung ke layanan Unsplash.');
  } finally {
    clearTimeout(timer);
  }

  const results = Array.isArray(rawData)
    ? rawData
    : rawData && typeof rawData === 'object' && Array.isArray((rawData as Record<string, unknown>).results)
    ? ((rawData as Record<string, unknown>).results as unknown[])
    : [];
  const totalPages =
    rawData && typeof rawData === 'object' && !Array.isArray(rawData)
      ? Number((rawData as Record<string, unknown>).total_pages || 0)
      : 0;
  const hasMore = totalPages > 0 ? page < totalPages : results.length >= perPage;

  const items: StockBRollItem[] = [];
  for (const raw of results) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    const urls = p.urls && typeof p.urls === 'object' ? (p.urls as Record<string, unknown>) : {};
    const links = p.links && typeof p.links === 'object' ? (p.links as Record<string, unknown>) : {};
    const user = p.user && typeof p.user === 'object' ? (p.user as Record<string, unknown>) : {};
    const userLinks =
      user.links && typeof user.links === 'object' ? (user.links as Record<string, unknown>) : {};
    const thumb = sanitizeSafeExternalUrl(urls.small || urls.thumb);
    const dlRaw = String(urls.regular || urls.full || '');
    if (!thumb || !isAllowedStockMediaUrl(dlRaw)) continue;
    items.push({
      id: `unsplash-p-${String(p.id ?? items.length)}`,
      provider: 'unsplash',
      mediaType: 'photo',
      title: String(p.alt_description || p.description || query || 'Unsplash Popular Photo').slice(0, 100),
      author: String(user.name || 'Unsplash Photographer').slice(0, 80),
      authorUrl: sanitizeSafeExternalUrl(userLinks.html),
      sourceUrl: sanitizeSafeExternalUrl(links.html),
      thumbnailUrl: thumb,
      downloadUrl: dlRaw,
      width: Number(p.width || 0),
      height: Number(p.height || 0),
      fileExt: 'jpg',
      mimeType: 'image/jpeg',
    });
  }
  return { items, hasMore };
}

export async function searchStockBroll(body: Record<string, unknown>): Promise<StockSearchResult> {
  const configuredProviders = getConfiguredStockProviders();
  const query = sanitizeQuery(body.query);
  const mediaType = normalizeMediaType(body.mediaType);
  const orientation = normalizeOrientation(body.orientation);
  const providerFilter = normalizeProviderFilter(body.provider);
  const page = normalizePositiveInt(body.page, 1, 1, 20);
  const perPage = normalizePositiveInt(body.perPage, 12, 3, 24);

  const candidateProviders: StockProvider[] =
    providerFilter === 'all'
      ? mediaType === 'video'
        ? ['pexels', 'pixabay']
        : ['pexels', 'pixabay', 'unsplash']
      : [providerFilter];

  const warnings: string[] = [];
  if (providerFilter === 'unsplash' && mediaType === 'video') {
    warnings.push('Unsplash hanya menyediakan foto stok. Pilih tab Foto untuk mencari dari Unsplash.');
  }

  const activeProviders = candidateProviders.filter((p) => {
    if (p === 'unsplash' && mediaType === 'video') return false;
    return configuredProviders[p];
  });

  if (!activeProviders.length) {
    return {
      items: [],
      page,
      perPage,
      hasMore: false,
      configuredProviders,
      activeProviders: [],
      warnings,
      query,
      mediaType,
      orientation,
    };
  }

  const tasks = activeProviders.map(async (provider) => {
    if (provider === 'pexels') {
      return { provider, ...(await searchPexels(query, mediaType, orientation, page, perPage)) };
    }
    if (provider === 'pixabay') {
      return { provider, ...(await searchPixabay(query, mediaType, orientation, page, perPage)) };
    }
    return { provider, ...(await searchUnsplash(query, orientation, page, perPage)) };
  });

  const settled = await Promise.allSettled(tasks);
  const buckets: StockBRollItem[][] = [];
  let hasMore = false;

  for (let i = 0; i < settled.length; i++) {
    const result = settled[i];
    const providerName = activeProviders[i];
    if (result.status === 'fulfilled') {
      buckets.push(result.value.items);
      if (result.value.hasMore) hasMore = true;
    } else {
      const label =
        providerName === 'pexels' ? 'Pexels' : providerName === 'pixabay' ? 'Pixabay' : 'Unsplash';
      const mapped = mapStockBrollError(result.reason);
      warnings.push(`${label}: ${mapped.error}`);
    }
  }

  // Interleave results across providers for balanced variety
  const items: StockBRollItem[] = [];
  const maxLen = buckets.reduce((acc, list) => Math.max(acc, list.length), 0);
  for (let idx = 0; idx < maxLen; idx++) {
    for (const bucket of buckets) {
      if (bucket[idx]) items.push(bucket[idx]);
    }
  }

  return {
    items,
    page,
    perPage,
    hasMore,
    configuredProviders,
    activeProviders,
    warnings,
    query,
    mediaType,
    orientation,
  };
}

function guessExtFromContentType(contentType: string, fallbackType: StockMediaType): string {
  const ct = contentType.toLowerCase();
  if (ct.includes('video/mp4')) return 'mp4';
  if (ct.includes('video/webm')) return 'webm';
  if (ct.includes('video/quicktime')) return 'mov';
  if (ct.includes('image/png')) return 'png';
  if (ct.includes('image/webp')) return 'webp';
  if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return 'jpg';
  return fallbackType === 'video' ? 'mp4' : 'jpg';
}

export async function fetchAllowedStockMedia(body: Record<string, unknown>): Promise<StockMediaDownloadResult> {
  const rawUrl = String(body.url || '');
  const mediaType = normalizeMediaType(body.mediaType);
  const initialParsed = isAllowedStockMediaUrl(rawUrl);
  if (!initialParsed) {
    throw new StockBrollError(400, 'Tautan media tidak berasal dari penyedia stok yang diizinkan.');
  }

  const maxBytes = mediaType === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  let currentUrl = initialParsed.toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

  try {
    let response: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const checked = isAllowedStockMediaUrl(currentUrl);
      if (!checked) {
        throw new StockBrollError(400, 'Pengalihan tautan media mengarah ke sumber yang tidak diizinkan.');
      }

      const res = await fetch(checked.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'CutFlowStudio/1.0',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new StockBrollError(502, 'Tautan unduhan stok mengembalikan pengalihan kosong.');
        }
        const resolved = new URL(location, checked).toString();
        currentUrl = resolved;
        continue;
      }

      response = res;
      break;
    }

    if (!response) {
      throw new StockBrollError(502, 'Terlalu banyak pengalihan saat mengunduh media stok.');
    }

    if (!response.ok) {
      throw new StockBrollError(502, `Gagal mengunduh media stok (kode ${response.status}).`);
    }

    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const expectedPrefix = mediaType === 'video' ? 'video/' : 'image/';
    if (!contentType.startsWith(expectedPrefix) || contentType === 'image/svg+xml') {
      throw new StockBrollError(502, 'Format berkas dari layanan stok bukan foto atau video yang valid.');
    }

    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new StockBrollError(
        413,
        `Ukuran media melebihi batas maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`
      );
    }

    const reader = response.body?.getReader();
    if (!reader) {
      const arrayBuf = await response.arrayBuffer();
      if (arrayBuf.byteLength > maxBytes) {
        throw new StockBrollError(
          413,
          `Ukuran media melebihi batas maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`
        );
      }
      const buffer = Buffer.from(arrayBuf);
      const ext = guessExtFromContentType(contentType, mediaType);
      return {
        buffer,
        contentType,
        fileName: cleanFileName(body.fileName, ext),
      };
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new StockBrollError(
          413,
          `Ukuran media melebihi batas maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`
        );
      }
      chunks.push(value);
    }

    const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const ext = guessExtFromContentType(contentType, mediaType);
    return {
      buffer,
      contentType,
      fileName: cleanFileName(body.fileName, ext),
    };
  } catch (err: unknown) {
    if (err instanceof StockBrollError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new StockBrollError(504, 'Waktu unduh media stok habis. Coba pilih klip lain.');
    }
    throw new StockBrollError(502, 'Gagal mengambil media dari penyedia stok.');
  } finally {
    clearTimeout(timer);
  }
}

export function mapStockBrollError(err: unknown): { status: number; error: string } {
  if (err instanceof StockBrollError) {
    return { status: err.status, error: err.message };
  }
  return {
    status: 500,
    error: 'Terjadi gangguan saat memproses permintaan stok B-Roll.',
  };
}
