import { Router, type Request, type Response } from 'express';

export const aiHordeRouter = Router();

const AI_HORDE_BASE = 'https://aihorde.net/api/v2';
const ANON_KEY = '0000000000';
const POLL_INTERVAL_MS = 2500;
const MAX_WAIT_MS = 120000;

interface AiHordeRequestBody {
  prompt?: string;
  inputs?: string;
  width?: number | string;
  height?: number | string;
  steps?: number | string;
  model?: string;
  models?: string[];
  apiKey?: string;
  apiToken?: string;
  key?: string;
}

function clampMultipleOf64(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.max(64, Math.min(1024, Math.round(parsed / 64) * 64));
}

function resolveApiKey(req: Request, body: AiHordeRequestBody): string {
  const fromBody = [body.apiKey, body.apiToken, body.key]
    .find((v) => typeof v === 'string' && v.trim().length > 0);
  if (fromBody) return fromBody.trim();

  const headerKey = req.headers['apikey'];
  if (typeof headerKey === 'string' && headerKey.trim().length > 0) {
    return headerKey.trim();
  }

  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.trim().length > 0) {
    return auth.replace(/^Bearer\s+/i, '').trim() || ANON_KEY;
  }

  return ANON_KEY;
}

export async function handleAiHordeGeneration(req: Request, res: Response) {
  try {
    const body = (req.body || {}) as AiHordeRequestBody;
    const prompt = (body.prompt || body.inputs || '').trim();

    if (!prompt) {
      return res.status(400).json({
        ok: false,
        error: 'Prompt is required',
        message: 'Prompt is required',
      });
    }

    const apiKey = resolveApiKey(req, body);
    const isAnon = apiKey === ANON_KEY;
    let width = clampMultipleOf64(body.width, 512);
    let height = clampMultipleOf64(body.height, 512);
    if (isAnon && Math.max(width, height) > 512) {
      const scale = 512 / Math.max(width, height);
      width = clampMultipleOf64(width * scale, 512);
      height = clampMultipleOf64(height * scale, 512);
    }
    const rawSteps = Number(body.steps);
    const steps = Number.isFinite(rawSteps) && rawSteps > 0
      ? Math.min(isAnon ? 20 : 50, Math.max(1, Math.round(rawSteps)))
      : 20;

    const models = Array.isArray(body.models) && body.models.length > 0
      ? body.models
      : [body.model?.trim() || 'Deliberate'];

    const submitResp = await fetch(`${AI_HORDE_BASE}/generate/async`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
        'Client-Agent': 'Nexus-AI:1.0:github.com',
      },
      body: JSON.stringify({
        prompt,
        params: {
          width,
          height,
          steps,
          n: 1,
        },
        models,
      }),
    });

    const submitData = (await submitResp.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
    };

    if (!submitResp.ok || !submitData.id) {
      const msg = submitData.message || `AI Horde submit failed (HTTP ${submitResp.status})`;
      const status = submitResp.status === 429 ? 429 : submitResp.status === 401 ? 401 : 502;
      return res.status(status).json({ ok: false, error: msg, message: msg });
    }

    const jobId = submitData.id;
    const deadline = Date.now() + MAX_WAIT_MS;

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));

      const checkResp = await fetch(`${AI_HORDE_BASE}/generate/check/${jobId}`, {
        headers: { 'Client-Agent': 'Nexus-AI:1.0:github.com' },
      });
      if (!checkResp.ok) continue;

      const checkData = (await checkResp.json().catch(() => ({}))) as {
        done?: boolean;
        faulted?: boolean;
        is_possible?: boolean;
      };

      if (checkData.faulted) {
        return res.status(502).json({
          ok: false,
          error: 'AI Horde job faulted',
          message: 'AI Horde job faulted',
        });
      }
      if (checkData.is_possible === false) {
        return res.status(503).json({
          ok: false,
          error: 'No AI Horde worker currently available for this model/params',
          message: 'No AI Horde worker currently available for this model/params',
        });
      }
      if (checkData.done) break;
    }

    const statusResp = await fetch(`${AI_HORDE_BASE}/generate/status/${jobId}`, {
      headers: { 'Client-Agent': 'Nexus-AI:1.0:github.com' },
    });
    const statusData = (await statusResp.json().catch(() => ({}))) as {
      done?: boolean;
      generations?: Array<{ img?: string }>;
    };

    const img = statusData.generations?.[0]?.img;
    if (!statusData.done || !img) {
      return res.status(504).json({
        ok: false,
        error: 'AI Horde generation timed out',
        message: 'AI Horde generation timed out',
      });
    }

    let base64 = img;
    let mime = 'image/webp';

    if (/^https?:\/\//i.test(img)) {
      const imgResp = await fetch(img);
      if (!imgResp.ok) {
        return res.status(502).json({
          ok: false,
          error: `Failed to download AI Horde image (HTTP ${imgResp.status})`,
          message: `Failed to download AI Horde image (HTTP ${imgResp.status})`,
        });
      }
      mime = imgResp.headers.get('content-type')?.split(';')[0] || 'image/webp';
      const arr = await imgResp.arrayBuffer();
      base64 = Buffer.from(arr).toString('base64');
    }

    const dataUrl = `data:${mime};base64,${base64}`;
    return res.json({
      ok: true,
      success: true,
      image: dataUrl,
      dataUrl,
      output: dataUrl,
      result: { image: base64 },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[AI Horde] Error during generation:', msg);
    return res.status(502).json({ ok: false, error: msg, message: msg });
  }
}

aiHordeRouter.post('/api/image/aihorde', handleAiHordeGeneration);
aiHordeRouter.post('/api/aihorde', handleAiHordeGeneration);

export default aiHordeRouter;
