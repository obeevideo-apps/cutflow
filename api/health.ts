import { sendJson, type ServerlessRequest, type ServerlessResponse } from '../lib/vercelHttp';

export default function handler(_req: ServerlessRequest, res: ServerlessResponse) {
  sendJson(res, 200, { ok: true, runtime: 'vercel-serverless' });
}
