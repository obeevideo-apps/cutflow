import { fetchAllowedStockMedia, mapStockBrollError } from '../lib/stockBroll.js';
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
    const media = await fetchAllowedStockMedia(body);
    res.statusCode = 200;
    res.setHeader('Content-Type', media.contentType);
    res.setHeader('Content-Length', String(media.buffer.byteLength));
    res.setHeader('Content-Disposition', `attachment; filename="${media.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.end(media.buffer);
  } catch (err: unknown) {
    const mapped = mapStockBrollError(err);
    console.error('Error in /api/stock-broll-download:', err);
    sendJson(res, mapped.status, { error: mapped.error });
  }
}
