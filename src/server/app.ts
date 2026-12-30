import express, { type Express } from 'express';
import {
  analyzeCharacterDnaFromPhotos,
  detectViralClipsFromTranscript,
  extractCaptionsFromMedia,
  forwardGeminiResumableBuffer,
  forwardGeminiResumableChunk,
  generateBRollPromptPack,
  getGeminiFileStatus,
  mapAnalysisError,
  runStatelessAnalysis,
  startGeminiResumableUpload,
} from '../../lib/geminiStudio.js';
import {
  fetchAllowedStockMedia,
  mapStockBrollError,
  searchStockBroll,
} from '../../lib/stockBroll.js';
import {
  generateNarratorTts,
  getNarratorProviderStatus,
  mapNarratorTtsError,
} from '../../lib/narratorTts.js';
import {
  forwardMarketeamQc,
  mapMarketeamQcError,
} from '../../lib/marketeamQc.js';
import {
  fetchRemoteDirectVideo,
  fetchYoutubeSubtitles,
  mapClipperUrlError,
} from '../../lib/clipperUrl.js';

function readHeaderValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return String(value[0] || '');
  return String(value || '');
}

/**
 * Shared Express application mounting all CutFlow Studio backend API routes.
 * Used identically by both the local/full-stack server (`server.ts`) and the
 * single Vercel Hobby-plan Serverless Function entry point (`api/index.ts`).
 */
export function createApiApp(runtimeLabel: 'express-dev' | 'vercel-serverless' = 'express-dev'): Express {
  const app = express();

  // Raw binary upload MUST be mounted before express.json()
  app.post(
    '/api/gemini-upload-binary',
    express.raw({ type: ['application/octet-stream', 'video/*', 'audio/*'], limit: '12mb' }),
    async (req, res) => {
      try {
        const uploadToken = readHeaderValue(req.headers['x-upload-token']);
        const offset = Number(readHeaderValue(req.headers['x-upload-offset']) || 0);
        const isFinal = readHeaderValue(req.headers['x-upload-final']) === 'true';
        const chunkBuffer = Buffer.isBuffer(req.body)
          ? req.body
          : req.body instanceof Uint8Array
          ? Buffer.from(req.body)
          : undefined;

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
    res.json({ ok: true, runtime: runtimeLabel });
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

  app.post('/api/analyze-character-dna', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await analyzeCharacterDnaFromPhotos(body);
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapAnalysisError(err);
      console.error('Error in /api/analyze-character-dna:', err);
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

  app.post('/api/detect-viral-clips', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await detectViralClipsFromTranscript(body);
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapAnalysisError(err);
      console.error('Error in /api/detect-viral-clips:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/clipper/youtube-transcript', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await fetchYoutubeSubtitles(
        String(body.url || ''),
        String(body.preferred_lang || 'auto')
      );
      res.json(result);
    } catch (err: unknown) {
      const mapped = mapClipperUrlError(err);
      console.error('Error in /api/clipper/youtube-transcript:', err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/clipper/fetch-video-url', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const media = await fetchRemoteDirectVideo(String(body.url || ''));
      res.setHeader('Content-Type', media.contentType);
      res.setHeader('Content-Length', String(media.buffer.byteLength));
      res.setHeader('Content-Disposition', `attachment; filename="${media.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(media.buffer);
    } catch (err: unknown) {
      const mapped = mapClipperUrlError(err);
      console.error('Error in /api/clipper/fetch-video-url:', err);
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

  // Block unmatched /api/* routes from falling through to SPA HTML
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

  return app;
}
