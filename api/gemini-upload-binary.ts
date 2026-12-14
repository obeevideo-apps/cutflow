import { forwardGeminiResumableBuffer, mapAnalysisError } from '../lib/geminiStudio.js';
import {
  sendJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../lib/vercelHttp.js';

function getHeader(req: ServerlessRequest, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] || '');
  return String(val || '');
}

async function readRawBuffer(req: ServerlessRequest): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body instanceof Uint8Array) return Buffer.from(req.body);
  if (typeof req.body === 'string') return Buffer.from(req.body, 'binary');

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  try {
    const uploadToken = getHeader(req, 'x-upload-token');
    const offset = Number(getHeader(req, 'x-upload-offset') || 0);
    const isFinal = getHeader(req, 'x-upload-final') === 'true';
    const chunkBuffer = await readRawBuffer(req);

    const result = await forwardGeminiResumableBuffer({
      uploadToken,
      offset,
      isFinal,
      chunkBuffer,
    });
    sendJson(res, 200, result);
  } catch (err: unknown) {
    const mapped = mapAnalysisError(err);
    console.error('Error in /api/gemini-upload-binary:', err);
    sendJson(res, mapped.status, { error: mapped.error });
  }
}
