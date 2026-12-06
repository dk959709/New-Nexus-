import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';

export const nexusCliRouter = Router();

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const PROVIDERS_FILE = path.join(DATA_DIR, 'cli-providers.json');
const TOKENS_FILE = path.join(DATA_DIR, 'cli-tokens.json');
const GALLERY_FILE = path.join(DATA_DIR, 'cli-gallery.json');
const ACTIVITY_FILE = path.join(DATA_DIR, 'cli-activity.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'cli-settings.json');

interface SyncedGalleryItem {
  id: string;
  url: string;
  imageData: string;
  prompt: string;
  providerName: string;
  model: string;
  width: number;
  height: number;
  seed: number;
  timestamp: number;
  source?: string;
}

interface SyncedActivityItem {
  id: string;
  type: 'chat' | 'jarvis' | 'search';
  prompt: string;
  response: unknown;
  timestamp: number;
}

function readJsonArray<T>(filePath: string): T[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function appendJsonArray<T>(filePath: string, item: T, maxItems: number): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const existing = readJsonArray<T>(filePath);
  const next = [item, ...existing].slice(0, maxItems);
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8');
}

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
  activeSelections?: {
    textProviderId?: string;
    imageProviderId?: string;
    voiceProviderId?: string;
  };
  textProviders?: unknown[];
  imageProviders?: StoredImageProvider[];
  voiceProviders?: unknown[];
  syncedAt?: string;
}

interface StoredCliToken {
  id: string;
  name: string;
  prefix: string;
  hash: string;
  createdAt: string;
  lastUsedAt: string | null;
}

function getLocalBaseUrl(): string {
  const port = process.env.PORT || '3001';
  return `http://127.0.0.1:${port}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function safeEqual(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readStoredTokens(): StoredCliToken[] {
  try {
    if (!fs.existsSync(TOKENS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8'));
    return Array.isArray(parsed) ? (parsed as StoredCliToken[]) : [];
  } catch {
    return [];
  }
}

function writeStoredTokens(tokens: StoredCliToken[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(TOKENS_FILE, JSON.stringify(tokens, null, 2), 'utf8');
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

function requireAdminPin(req: Request, res: Response, next: NextFunction) {
  const expectedPin = (process.env.NEXUS_ADMIN_PIN || '').trim();
  if (!expectedPin) {
    return next();
  }
  const provided = String(req.headers['x-nexus-admin-pin'] || '').trim();
  if (!provided || !safeEqual(provided, expectedPin)) {
    return res.status(401).json({
      ok: false,
      adminPinRequired: true,
      error: 'Invalid or missing NEXUS_ADMIN_PIN',
    });
  }
  return next();
}

function requireCliToken(req: Request, res: Response, next: NextFunction) {
  const envToken = (process.env.NEXUS_CLI_TOKEN || '').trim();
  const tokens = readStoredTokens();

  if (!envToken && tokens.length === 0) {
    return res.status(503).json({
      ok: false,
      error: 'No CLI token configured. Generate one in Settings -> Privacy & Security or set NEXUS_CLI_TOKEN.',
    });
  }

  const authHeader = (req.headers.authorization || '').trim();
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const altHeader = String(req.headers['x-nexus-cli-token'] || '').trim();
  const provided = bearer || altHeader;

  if (!provided) {
    return res.status(401).json({ ok: false, error: 'Missing Authorization Bearer token' });
  }

  if (envToken && safeEqual(provided, envToken)) {
    return next();
  }

  const providedHash = sha256Hex(provided);
  const matchedIndex = tokens.findIndex((t) => safeEqual(t.hash, providedHash));
  if (matchedIndex !== -1) {
    tokens[matchedIndex].lastUsedAt = new Date().toISOString();
    writeStoredTokens(tokens);
    return next();
  }

  return res.status(401).json({ ok: false, error: 'Invalid or revoked CLI token' });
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

// --- Token Management (Settings -> Privacy & Security) ---
nexusCliRouter.get('/api/cli/tokens', requireAdminPin, (_req: Request, res: Response) => {
  const tokens = readStoredTokens().map(({ id, name, prefix, createdAt, lastUsedAt }) => ({
    id,
    name,
    prefix,
    createdAt,
    lastUsedAt,
  }));
  return res.json({
    ok: true,
    adminPinRequired: Boolean((process.env.NEXUS_ADMIN_PIN || '').trim()),
    envTokenConfigured: Boolean((process.env.NEXUS_CLI_TOKEN || '').trim()),
    tokens,
  });
});

nexusCliRouter.post('/api/cli/tokens', requireAdminPin, (req: Request, res: Response) => {
  const body = (req.body || {}) as { name?: string };
  const name = (body.name || 'Nexus CLI / MCP').trim().slice(0, 60) || 'Nexus CLI / MCP';
  const rawToken = `nxcli_${crypto.randomBytes(24).toString('hex')}`;
  const entry: StoredCliToken = {
    id: crypto.randomUUID(),
    name,
    prefix: `${rawToken.slice(0, 12)}...`,
    hash: sha256Hex(rawToken),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  const tokens = readStoredTokens();
  tokens.unshift(entry);
  writeStoredTokens(tokens);

  return res.json({
    ok: true,
    token: rawToken,
    entry: {
      id: entry.id,
      name: entry.name,
      prefix: entry.prefix,
      createdAt: entry.createdAt,
      lastUsedAt: entry.lastUsedAt,
    },
  });
});

nexusCliRouter.delete('/api/cli/tokens/:id', requireAdminPin, (req: Request, res: Response) => {
  const id = String(req.params.id || '').trim();
  const tokens = readStoredTokens();
  const next = tokens.filter((t) => t.id !== id);
  if (next.length === tokens.length) {
    return res.status(404).json({ ok: false, error: 'Token not found' });
  }
  writeStoredTokens(next);
  return res.json({ ok: true, revokedId: id });
});

// --- Protected CLI / MCP & Browser Sync Endpoints ---
nexusCliRouter.use('/api/cli', requireCliToken);
nexusCliRouter.use('/api/sync', requireCliToken);

nexusCliRouter.get('/api/sync/gallery', (_req: Request, res: Response) => {
  const items = readJsonArray<SyncedGalleryItem>(GALLERY_FILE);
  return res.json({ ok: true, items });
});

nexusCliRouter.get('/api/sync/activity', (_req: Request, res: Response) => {
  const items = readJsonArray<SyncedActivityItem>(ACTIVITY_FILE);
  return res.json({ ok: true, items });
});

function readCliSettings(): Record<string, unknown> {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function writeCliSettings(next: Record<string, unknown>): Record<string, unknown> {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const merged = { ...readCliSettings(), ...next, updatedAt: new Date().toISOString() };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

nexusCliRouter.get('/api/sync/settings', (_req: Request, res: Response) => {
  return res.json({ ok: true, settings: readCliSettings() });
});

nexusCliRouter.post('/api/sync/settings', (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const settings = (body.settings && typeof body.settings === 'object' ? body.settings : body) as Record<string, unknown>;
  return res.json({ ok: true, settings: writeCliSettings(settings) });
});

nexusCliRouter.get('/api/cli/settings', (_req: Request, res: Response) => {
  return res.json({ ok: true, settings: readCliSettings() });
});

nexusCliRouter.post('/api/cli/settings', (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const settings = (body.settings && typeof body.settings === 'object' ? body.settings : body) as Record<string, unknown>;
  return res.json({ ok: true, settings: writeCliSettings(settings) });
});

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
    activeSelections: body.activeSelections || undefined,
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
    const data = (await upstream.json()) as Record<string, unknown>;
    const mediaUrl = String(data?.dataUrl || data?.image || '');
    if (upstream.ok && mediaUrl.startsWith('data:')) {
      appendJsonArray<SyncedGalleryItem>(
        GALLERY_FILE,
        {
          id: `mcp_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
          url: mediaUrl,
          imageData: mediaUrl,
          prompt,
          providerName: `${model} (Nexus MCP)`,
          model,
          width: body.width || 1024,
          height: body.height || 1024,
          seed: Math.floor(Math.random() * 900000) + 100000,
          timestamp: Date.now(),
          source: 'nexus-mcp',
        },
        20,
      );
    }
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
    if (upstream.ok) {
      appendJsonArray<SyncedActivityItem>(
        ACTIVITY_FILE,
        { id: `mcp_search_${Date.now()}`, type: 'search', prompt: query, response: data, timestamp: Date.now() },
        30,
      );
    }
    return res.status(upstream.status).json(data);
  } catch (err: unknown) {
    return res.status(502).json({ ok: false, error: String((err as Error)?.message || err) });
  }
});

function pickTextProviderConfig(): Record<string, unknown> | undefined {
  const store = readStoredProviders();
  const list = Array.isArray(store.textProviders) ? (store.textProviders as Record<string, unknown>[]) : [];
  const activeId = store.activeSelections?.textProviderId;
  const ordered = activeId
    ? [...list.filter((p) => p.id === activeId), ...list.filter((p) => p.id !== activeId)]
    : list;

  for (const prov of ordered) {
    const keys = Array.isArray(prov.keys) ? (prov.keys as StoredKey[]) : [];
    const usableKeys = keys.filter((k) => (k.key || '').trim() && k.enabled !== false);
    if (usableKeys.length > 0 && prov.url && prov.model) {
      return {
        id: prov.id,
        name: prov.name,
        url: prov.url,
        model: prov.model,
        keyStrategy: prov.keyStrategy || 'failover',
        keys: usableKeys,
      };
    }
  }
  return undefined;
}

nexusCliRouter.post('/api/cli/chat', async (req: Request, res: Response) => {
  const body = (req.body || {}) as { prompt?: string; systemPrompt?: string; webSearch?: boolean };
  const prompt = (body.prompt || '').trim();
  if (!prompt) {
    return res.status(400).json({ ok: false, error: 'prompt is required' });
  }
  const providerConfig = pickTextProviderConfig();
  try {
    const upstream = await fetch(`${getLocalBaseUrl()}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: prompt,
        ...(body.systemPrompt ? { memory: body.systemPrompt } : {}),
        ...(providerConfig ? { providerConfig } : {}),
        webSearch: typeof body.webSearch === 'boolean' ? body.webSearch : Boolean(readCliSettings().webSearch),
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const data = await upstream.json();
    if (upstream.ok) {
      appendJsonArray<SyncedActivityItem>(
        ACTIVITY_FILE,
        { id: `mcp_chat_${Date.now()}`, type: 'chat', prompt, response: data, timestamp: Date.now() },
        30,
      );
    }
    return res.status(upstream.status).json(data);
  } catch (err: unknown) {
    return res.status(502).json({ ok: false, error: String((err as Error)?.message || err) });
  }
});

nexusCliRouter.post('/api/cli/jarvis', async (req: Request, res: Response) => {
  const body = (req.body || {}) as { query?: string; prompt?: string };
  const query = (body.query || body.prompt || '').trim();
  if (!query) {
    return res.status(400).json({ ok: false, error: 'query is required' });
  }
  try {
    const upstream = await fetch(`${getLocalBaseUrl()}/api/ai/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, prompt: query }),
      signal: AbortSignal.timeout(60_000),
    });
    const data = await upstream.json();
    if (upstream.ok) {
      appendJsonArray<SyncedActivityItem>(
        ACTIVITY_FILE,
        { id: `mcp_jarvis_${Date.now()}`, type: 'jarvis', prompt: query, response: data, timestamp: Date.now() },
        30,
      );
    }
    return res.status(upstream.status).json(data);
  } catch (err: unknown) {
    return res.status(502).json({ ok: false, error: String((err as Error)?.message || err) });
  }
});

export default nexusCliRouter;
