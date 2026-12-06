import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';

export const nexusCliRouter = Router();

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const PROVIDERS_FILE = path.join(DATA_DIR, 'cli-providers.json');

interface StoredKey {
  key?: string;
  enabled?: boolean;
  health?: string;
}

interface StoredImageProvider {
  id?: string;
  name?: string;
  url?: string;
  model?: string;
  keys?: StoredKey[];
}

interface StoredProvidersBundle {
  textProviders?: unknown[];
  imageProviders?: StoredImageProvider[];
  voiceProviders?: unknown[];
  syncedAt?: string;
}

function getLocalBaseUrl(): string {
  const port = process.env.PORT || '3001';
  return `http://127.0.0.1:${port}`;
}

function readStoredProviders(): StoredProvidersBundle {
  try {
    if (!fs.existsSync(PROVIDERS_FILE)) return {};
    return JSON.parse(fs.readFileSync(PROVIDERS_FILE, 'utf8')) as StoredProvidersBundle;
  } catch {
    return {};
  }
}

function writeStoredProviders(bundle: StoredProvidersBundle): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PROVIDERS_FILE, JSON.stringify(bundle, null, 2), 'utf8');
}

function requireCliToken(req: Request, res: Response, next: NextFunction) {
  const expected = (process.env.NEXUS_CLI_TOKEN || '').trim();
  if (!expected) {
    return res.status(503).json({
      ok: false,
      error: 'NEXUS_CLI_TOKEN is not configured on this server. Set NEXUS_CLI_TOKEN in your Render/server environment variables.',
    });
  }

  const authHeader = (req.headers.authorization || '').trim();
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const altHeader = String(req.headers['x-nexus-cli-token'] || '').trim();
  const provided = bearer || altHeader;

  if (!provided) {
    return res.status(401).json({ ok: false, error: 'Missing Authorization Bearer token' });
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ ok: false, error: 'Invalid NEXUS_CLI_TOKEN' });
  }

  return next();
}

function pickHfTokenFromStore(modelId: string): string {
  const store = readStoredProviders();
  const imageProviders = Array.isArray(store.imageProviders) ? store.imageProviders : [];
  const matching = imageProviders.filter(
    (p) =>
      (p.url || '').toLowerCase().includes(modelId.toLowerCase()) ||
      (p.name || '').toLowerCase().includes('zerogpu') ||
      (p.url || '').toLowerCase().includes('flux-'),
  );

  for (const p of matching) {
    for (const k of p.keys || []) {
      const val = (k.key || '').trim();
      if (val.startsWith('hf_') && k.enabled !== false) {
        return val;
      }
    }
  }
  return (process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY || '').trim();
}

nexusCliRouter.use('/api/cli', requireCliToken);

nexusCliRouter.get('/api/cli/status', (_req: Request, res: Response) => {
  const store = readStoredProviders();
  return res.json({
    ok: true,
    service: 'NEXUS CLI & MCP Bridge',
    uptimeSeconds: Math.floor(process.uptime()),
    providersSynced: Boolean(store.syncedAt),
    syncedAt: store.syncedAt || null,
    counts: {
      textProviders: Array.isArray(store.textProviders) ? store.textProviders.length : 0,
      imageProviders: Array.isArray(store.imageProviders) ? store.imageProviders.length : 0,
      voiceProviders: Array.isArray(store.voiceProviders) ? store.voiceProviders.length : 0,
    },
    imagePresets: [
      'z-image-turbo',
      'flux2-klein-4b',
      'ltx-video-distilled',
      'flux-schnell',
      'flux-dev',
    ],
  });
});

nexusCliRouter.get('/api/cli/providers', (_req: Request, res: Response) => {
  const store = readStoredProviders();
  return res.json({ ok: true, ...store });
});

nexusCliRouter.post('/api/cli/providers', (req: Request, res: Response) => {
  const body = (req.body || {}) as StoredProvidersBundle;
  const bundle: StoredProvidersBundle = {
    textProviders: Array.isArray(body.textProviders) ? body.textProviders : [],
    imageProviders: Array.isArray(body.imageProviders) ? body.imageProviders : [],
    voiceProviders: Array.isArray(body.voiceProviders) ? body.voiceProviders : [],
    syncedAt: new Date().toISOString(),
  };
  writeStoredProviders(bundle);
  return res.json({
    ok: true,
    syncedAt: bundle.syncedAt,
    counts: {
      textProviders: bundle.textProviders?.length || 0,
      imageProviders: bundle.imageProviders?.length || 0,
      voiceProviders: bundle.voiceProviders?.length || 0,
    },
  });
});

nexusCliRouter.post('/api/cli/generate', async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    prompt?: string;
    model?: string;
    width?: number;
    height?: number;
    hf_token?: string;
  };
  const prompt = (body.prompt || '').trim();
  if (!prompt) {
    return res.status(400).json({ ok: false, error: 'prompt is required' });
  }

  const allowedModels = new Set([
    'z-image-turbo',
    'flux2-klein-4b',
    'ltx-video-distilled',
    'flux-schnell',
    'flux-dev',
  ]);
  const model = (body.model || 'z-image-turbo').trim().toLowerCase();
  if (!allowedModels.has(model)) {
    return res.status(400).json({
      ok: false,
      error: `Unsupported model "${model}". Allowed: ${Array.from(allowedModels).join(', ')}`,
    });
  }

  const hfToken = (body.hf_token || '').trim() || pickHfTokenFromStore(model);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (hfToken) {
    headers.Authorization = `Bearer ${hfToken}`;
  }

  try {
    const upstream = await fetch(`${getLocalBaseUrl()}/api/image/${model}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        prompt,
        width: body.width || 1024,
        height: body.height || 1024,
        apiToken: hfToken || undefined,
      }),
      signal: AbortSignal.timeout(150_000),
    });
    const data = await upstream.json();
    return res.status(upstream.status).json(data);
  } catch (err: unknown) {
    return res.status(502).json({
      ok: false,
      error: String((err as Error)?.message || err || 'Generation failed'),
    });
  }
});

nexusCliRouter.post('/api/cli/search', async (req: Request, res: Response) => {
  const body = (req.body || {}) as { query?: string; maxResults?: number };
  const query = (body.query || '').trim();
  if (!query) {
    return res.status(400).json({ ok: false, error: 'query is required' });
  }
  try {
    const upstream = await fetch(`${getLocalBaseUrl()}/api/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, maxResults: body.maxResults || 8 }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await upstream.json();
    return res.status(upstream.status).json(data);
  } catch (err: unknown) {
    return res.status(502).json({ ok: false, error: String((err as Error)?.message || err) });
  }
});

nexusCliRouter.post('/api/cli/chat', async (req: Request, res: Response) => {
  const body = (req.body || {}) as { prompt?: string; systemPrompt?: string };
  const prompt = (body.prompt || '').trim();
  if (!prompt) {
    return res.status(400).json({ ok: false, error: 'prompt is required' });
  }
  try {
    const upstream = await fetch(`${getLocalBaseUrl()}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          ...(body.systemPrompt ? [{ role: 'system', content: body.systemPrompt }] : []),
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const data = await upstream.json();
    return res.status(upstream.status).json(data);
  } catch (err: unknown) {
    return res.status(502).json({ ok: false, error: String((err as Error)?.message || err) });
  }
});

export default nexusCliRouter;
