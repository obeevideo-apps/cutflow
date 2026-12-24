import { forwardMarketeamQc, mapMarketeamQcError } from '../lib/marketeamQc.js';
import {
  readJsonBody,
  sendJson,
  type ServerlessRequest,
  type ServerlessResponse,
} from '../lib/vercelHttp.js';

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const result = await forwardMarketeamQc(body);
    sendJson(res, result.status, result.data);
  } catch (err: unknown) {
    const mapped = mapMarketeamQcError(err);
    console.error('Error in /api/marketeam-qc:', err);
    sendJson(res, mapped.status, { ok: false, error: mapped.error });
  }
}
