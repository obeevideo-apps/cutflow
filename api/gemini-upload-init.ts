import { mapAnalysisError, startGeminiResumableUpload } from '../lib/geminiStudio.js';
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
    const result = await startGeminiResumableUpload({
      fileName: String(body.file_name || 'video.mp4'),
      mimeType: String(body.mime_type || 'video/mp4'),
      totalSize: Number(body.total_size || 0),
    });
    sendJson(res, 200, result);
  } catch (err: unknown) {
    const mapped = mapAnalysisError(err);
    console.error('Error in /api/gemini-upload-init:', err);
    sendJson(res, mapped.status, { error: mapped.error });
  }
}
