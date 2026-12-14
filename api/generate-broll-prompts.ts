import { generateBRollPromptPack, mapAnalysisError } from '../lib/geminiStudio.js';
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
    const result = await generateBRollPromptPack(body);
    sendJson(res, 200, result);
  } catch (err: unknown) {
    const mapped = mapAnalysisError(err);
    console.error('Error in /api/generate-broll-prompts:', err);
    sendJson(res, mapped.status, { error: mapped.error });
  }
}
