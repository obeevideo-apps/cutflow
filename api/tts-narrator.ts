import { generateNarratorTts, mapNarratorTtsError } from '../lib/narratorTts.js';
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
    const result = await generateNarratorTts(body);
    sendJson(res, 200, result);
  } catch (err: unknown) {
    const mapped = mapNarratorTtsError(err);
    console.error('Error in /api/tts-narrator:', err);
    sendJson(res, mapped.status, { error: mapped.error });
  }
}
