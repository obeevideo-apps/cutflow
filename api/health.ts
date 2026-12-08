import { sendJson, type ServerlessRequest, type ServerlessResponse } from '../lib/vercelHttp.js';

export default function handler(_req: ServerlessRequest, res: ServerlessResponse) {
  sendJson(res, 200, { ok: true, runtime: 'vercel-serverless' });
}
