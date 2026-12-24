import http from 'node:http';
import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  extractCaptionsFromMedia,
  forwardGeminiResumableBuffer,
  forwardGeminiResumableChunk,
  generateBRollPromptPack,
  getGeminiFileStatus,
  mapAnalysisError,
  runStatelessAnalysis,
  startGeminiResumableUpload,
} from './lib/geminiStudio.ts';
import {
  fetchAllowedStockMedia,
  mapStockBrollError,
  searchStockBroll,
} from './lib/stockBroll.ts';
import {
  generateNarratorTts,
  getNarratorProviderStatus,
  mapNarratorTtsError,
} from './lib/narratorTts.ts';
import {
  forwardMarketeamQc,
  mapMarketeamQcError,
} from './lib/marketeamQc.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.post(
    '/api/gemini-upload-binary',
    express.raw({ type: ['application/octet-stream', 'video/*', 'audio/*'], limit: '12mb' }),
    async (req, res) => {
      try {
        const uploadToken = String(req.header('x-upload-token') || '');
        const offset = Number(req.header('x-upload-offset') ?? 0);
        const isFinal = String(req.header('x-upload-final') || '') === 'true';
        const chunkBuffer = Buffer.isBuffer(req.body) ? req.body : undefined;
        const result = await forwardGeminiResumableBuffer({
          uploadToken,
          offset,
          isFinal,
          chunkBuffer,
        });
        res.json(result);
      } catch (err: unknown) {
        const mapped = mapAnalysisError(err);
        console.error('Error in /api/gemini-upload-binary:', err);
        res.status(mapped.status).json({ error: mapped.error });
      }
    }
  );

  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, runtime: 'express-dev' });
  });

  app.post('/api/gemini-upload-init', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await startGeminiResumableUpload({
        fileName: String(body.file_name || 'video.mp4'),
        mimeType: String(body.mime_type || 'video/mp4'),
        totalSize: Number(body.total_size || 0),
      });
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapAnalysisError(err);
      console.error('Error in /api/gemini-upload-init:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/gemini-upload-chunk', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await forwardGeminiResumableChunk({
        uploadToken: String(body.upload_token || ''),
        offset: Number(body.offset ?? 0),
        isFinal: Boolean(body.is_final),
        resolveOnly: Boolean(body.resolve_only),
        chunkBase64: String(body.chunk_base64 || ''),
      });
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapAnalysisError(err);
      console.error('Error in /api/gemini-upload-chunk:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/gemini-file-status', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await getGeminiFileStatus(String(body.file_name || ''));
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapAnalysisError(err);
      console.error('Error in /api/gemini-file-status:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/analyze-video', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await runStatelessAnalysis(body);
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapAnalysisError(err);
      console.error('Error in /api/analyze-video:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/generate-broll-prompts', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await generateBRollPromptPack(body);
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapAnalysisError(err);
      console.error('Error in /api/generate-broll-prompts:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/extract-captions', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await extractCaptionsFromMedia(body);
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapAnalysisError(err);
      console.error('Error in /api/extract-captions:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/stock-broll-search', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await searchStockBroll(body);
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapStockBrollError(err);
      console.error('Error in /api/stock-broll-search:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/stock-broll-download', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const media = await fetchAllowedStockMedia(body);
      res.setHeader('Content-Type', media.contentType);
      res.setHeader('Content-Length', String(media.buffer.byteLength));
      res.setHeader('Content-Disposition', `attachment; filename="${media.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.status(200).send(media.buffer);
    } catch (err: unknown) {
      const mapped = mapStockBrollError(err);
      console.error('Error in /api/stock-broll-download:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.get('/api/tts-narrator-status', (_req, res) => {
    res.json(getNarratorProviderStatus());
  });

  app.post('/api/tts-narrator', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await generateNarratorTts(body);
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapNarratorTtsError(err);
      console.error('Error in /api/tts-narrator:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/marketeam-qc', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await forwardMarketeamQc(body);
      res.status(result.status).json(result.data);
    } catch (err: unknown) {
      const mapped = mapMarketeamQcError(err);
      console.error('Error in /api/marketeam-qc:', err);
      res.status(mapped.status).json({ ok: false, error: mapped.error });
    }
  });

  // Block unmatched /api/* routes from falling through to Vite SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Structured JSON error handler for /api/* middleware errors
  app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      console.error('Unhandled /api error:', err);
      res.status(500).json({
        error: err.message || 'Terjadi kesalahan internal pada server API.',
      });
      return;
    }
    next(err);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CutFlow Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CutFlow Studio server:', err);
  process.exit(1);
});
