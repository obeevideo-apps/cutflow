import { getGeminiFileStatus, mapAnalysisError } from '../lib/geminiStudio';
import {
  readJsonBody,
  sendJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../lib/vercelHttp';

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const result = await getGeminiFileStatus(String(body.file_name || ''));
    sendJson(res, 200, result);
  } catch (err: unknown) {
    const mapped = mapAnalysisError(err);
    console.error('Error in /api/gemini-file-status:', err);
    sendJson(res, mapped.status, { error: mapped.error });
  }
}
