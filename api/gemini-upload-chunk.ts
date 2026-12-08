import { forwardGeminiResumableChunk, mapAnalysisError } from '../lib/geminiStudio.js';
import {
  readJsonBody,
  sendJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../lib/vercelHttp.js';

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const result = await forwardGeminiResumableChunk({
      uploadToken: String(body.upload_token || ''),
      offset: Number(body.offset ?? 0),
      isFinal: Boolean(body.is_final),
      resolveOnly: Boolean(body.resolve_only),
      chunkBase64: String(body.chunk_base64 || ''),
    });
    sendJson(res, 200, result);
  } catch (err: unknown) {
    const mapped = mapAnalysisError(err);
    console.error('Error in /api/gemini-upload-chunk:', err);
    sendJson(res, mapped.status, { error: mapped.error });
  }
}
