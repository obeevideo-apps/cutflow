export interface MarketeamQcProxyResult {
  status: number;
  data: unknown;
}

class MarketeamQcError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_ITEMS = 20;
const MAX_FIELD_LEN = 2000;
const MAX_BODY_LEN = 12000;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !lower ||
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  if (/^(fc|fd|fe80)/i.test(lower)) return true;
  return false;
}

function validateSupervisorBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new MarketeamQcError(
      503,
      'MARKETEAM_SUPERVISOR_URL tidak valid. Pastikan format URL lengkap seperti https://marketeam.domainanda.com'
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new MarketeamQcError(
      503,
      'MARKETEAM_SUPERVISOR_URL harus menggunakan protokol https:// atau http://'
    );
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new MarketeamQcError(
      503,
      'MARKETEAM_SUPERVISOR_URL tidak boleh mengarah ke alamat lokal/privat.'
    );
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function safeStr(raw: unknown, maxLen = MAX_FIELD_LEN): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function sanitizeQcBody(rawBody: Record<string, unknown>): Record<string, unknown> {
  const mode = rawBody.mode === 'rules-only' ? 'rules-only' : 'full';
  const brandName = safeStr(rawBody.brandName, 120) || 'Kaidah Kerja';
  const rawPayload =
    rawBody.payload && typeof rawBody.payload === 'object' && !Array.isArray(rawBody.payload)
      ? (rawBody.payload as Record<string, unknown>)
      : {};

  const rawItems = Array.isArray(rawPayload.items) ? rawPayload.items.slice(0, MAX_ITEMS) : [];
  const items = rawItems
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry, idx) => ({
      title: safeStr(entry.title, 180) || `Segmen #${idx + 1}`,
      headline: safeStr(entry.headline, 400),
      hook: safeStr(entry.hook, 240),
      body: safeStr(entry.body, MAX_FIELD_LEN),
    }));

  return {
    sourceApp: 'cutflow',
    outputType: 'video-script',
    brandName,
    mode,
    language: 'id',
    payload: {
      title: safeStr(rawPayload.title, 240) || 'Proyek CutFlow Studio',
      format: safeStr(rawPayload.format, 120) || 'Vertical Video Timeline (CutFlow Studio)',
      hook: safeStr(rawPayload.hook, MAX_FIELD_LEN),
      body: safeStr(rawPayload.body, MAX_BODY_LEN),
      cta: safeStr(rawPayload.cta, MAX_FIELD_LEN),
      items,
    },
  };
}

export async function forwardMarketeamQc(
  rawBody: Record<string, unknown>
): Promise<MarketeamQcProxyResult> {
  const rawUrl = (process.env.MARKETEAM_SUPERVISOR_URL || '').trim();
  const secret = (process.env.SUPERVISOR_API_SECRET || '').trim();

  if (!rawUrl || !secret) {
    throw new MarketeamQcError(
      503,
      'Integrasi MARKETEAM Supervisor QC belum dikonfigurasi. Tambahkan MARKETEAM_SUPERVISOR_URL dan SUPERVISOR_API_SECRET di Environment Variables server/Vercel terlebih dahulu.'
    );
  }

  const baseUrl = validateSupervisorBaseUrl(rawUrl);
  const targetUrl = `${baseUrl}/api/supervisor/qc`;
  const requestPayload = sanitizeQcBody(rawBody);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const upstream = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify(requestPayload),
      signal: controller.signal,
    });

    const text = await upstream.text().catch(() => '');
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = {
          ok: false,
          error: `Respon dari server MARKETEAM bukan JSON valid (HTTP ${upstream.status}).`,
        };
      }
    } else {
      parsed = {
        ok: upstream.ok,
        error: upstream.ok ? undefined : `Server MARKETEAM mengembalikan status HTTP ${upstream.status}.`,
      };
    }

    return {
      status: upstream.status,
      data: parsed,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new MarketeamQcError(
        504,
        'Permintaan ke MARKETEAM Supervisor QC melebihi batas waktu (30 detik). Coba mode Cek Cepat atau ulangi beberapa saat lagi.'
      );
    }
    throw new MarketeamQcError(
      502,
      `Gagal terhubung ke server MARKETEAM Supervisor QC. Pastikan URL aktif dan dapat diakses.`
    );
  } finally {
    clearTimeout(timeout);
  }
}

export function mapMarketeamQcError(err: unknown): { status: number; error: string } {
  if (err instanceof MarketeamQcError) {
    return { status: err.status, error: err.message };
  }
  return {
    status: 500,
    error: err instanceof Error ? err.message : 'Terjadi kesalahan saat menjalankan QC MARKETEAM.',
  };
}
