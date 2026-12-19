import { Router, type Request, type Response } from 'express';

export const hfSpacesRouter = Router();

interface HfSpaceRequestBody {
  prompt?: string;
  inputs?: string;
  negative_prompt?: string;
  width?: number | string;
  height?: number | string;
  steps?: number | string;
  num_inference_steps?: number | string;
  guidance_scale?: number | string;
  seed?: number | string;
  duration?: number | string;
  apiKey?: string;
  apiToken?: string;
  key?: string;
}

interface GradioEndpointParam {
  label?: string;
  parameter_name?: string;
  parameter_default?: unknown;
}

interface GradioInfoResponse {
  named_endpoints?: Record<string, { parameters?: GradioEndpointParam[] }>;
}

interface SpacePresetConfig {
  id: string;
  label: string;
  spaceId: string;
  spaceUrl: string;
  endpoint: string;
  mediaKind: 'image' | 'video';
  timeoutMs: number;
  fallbackParams: string[];
  buildParamMap: (body: HfSpaceRequestBody, prompt: string) => Record<string, unknown>;
}

const gradioInfoCache = new Map<string, { data: GradioInfoResponse; timestamp: number }>();
const CACHE_TTL_MS = 60 * 60 * 1000;

function toNumber(val: unknown, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function clampDim(val: unknown, fallback: number, min = 256, max = 1536): number {
  const n = Math.round(toNumber(val, fallback) / 16) * 16;
  return Math.max(min, Math.min(max, n));
}

function pickZImageResolution(width: number, height: number): string {
  if (width === height) return '1024x1024 ( 1:1 )';
  const ratio = width / height;
  if (ratio > 1.55) return '1280x720 ( 16:9 )';
  if (ratio > 1.2) return '1152x896 ( 4:3 )';
  if (ratio < 0.65) return '720x1280 ( 9:16 )';
  return '896x1152 ( 3:4 )';
}

const SPACE_PRESETS: Record<string, SpacePresetConfig> = {
  'z-image-turbo': {
    id: 'z-image-turbo',
    label: 'Z-Image-Turbo',
    spaceId: 'Tongyi-MAI/Z-Image-Turbo',
    spaceUrl: 'https://tongyi-mai-z-image-turbo.hf.space',
    endpoint: '/generate',
    mediaKind: 'image',
    timeoutMs: 90_000,
    fallbackParams: ['prompt', 'resolution', 'seed', 'steps', 'shift', 'random_seed', 'gallery_images'],
    buildParamMap: (body, prompt) => {
      const width = clampDim(body.width, 1024);
      const height = clampDim(body.height, 1024);
      return {
        prompt,
        resolution: pickZImageResolution(width, height),
        seed: toNumber(body.seed, 42),
        steps: toNumber(body.steps ?? body.num_inference_steps, 8),
        shift: 3.0,
        random_seed: body.seed === undefined,
        gallery_images: [],
      };
    },
  },
  'flux2-klein-4b': {
    id: 'flux2-klein-4b',
    label: 'FLUX.2 Klein 4B',
    spaceId: 'black-forest-labs/FLUX.2-klein-4B',
    spaceUrl: 'https://black-forest-labs-flux-2-klein-4b.hf.space',
    endpoint: '/infer',
    mediaKind: 'image',
    timeoutMs: 110_000,
    fallbackParams: [
      'prompt',
      'input_images',
      'mode_choice',
      'seed',
      'randomize_seed',
      'width',
      'height',
      'num_inference_steps',
      'guidance_scale',
      'prompt_upsampling',
    ],
    buildParamMap: (body, prompt) => ({
      prompt,
      input_images: [],
      mode_choice: 'Distilled (4 steps)',
      seed: toNumber(body.seed, 0),
      randomize_seed: body.seed === undefined,
      width: clampDim(body.width, 1024),
      height: clampDim(body.height, 1024),
      num_inference_steps: toNumber(body.num_inference_steps ?? body.steps, 4),
      guidance_scale: toNumber(body.guidance_scale, 1.0),
      prompt_upsampling: false,
    }),
  },
  'ltx-video-distilled': {
    id: 'ltx-video-distilled',
    label: 'LTX Video Distilled',
    spaceId: 'Lightricks/ltx-video-distilled',
    spaceUrl: 'https://lightricks-ltx-video-distilled.hf.space',
    endpoint: '/text_to_video',
    mediaKind: 'video',
    timeoutMs: 140_000,
    fallbackParams: [
      'prompt',
      'negative_prompt',
      'input_image_filepath',
      'input_video_filepath',
      'height_ui',
      'width_ui',
      'mode',
      'duration_ui',
      'ui_frames_to_use',
      'seed_ui',
      'randomize_seed',
      'ui_guidance_scale',
      'improve_texture_flag',
    ],
    buildParamMap: (body, prompt) => ({
      prompt,
      negative_prompt:
        typeof body.negative_prompt === 'string' && body.negative_prompt.trim()
          ? body.negative_prompt.trim()
          : 'worst quality, inconsistent motion, blurry, jittery, distorted',
      input_image_filepath: null,
      input_video_filepath: null,
      height_ui: clampDim(body.height, 512, 256, 1024),
      width_ui: clampDim(body.width, 704, 256, 1280),
      mode: 'text-to-video',
      duration_ui: toNumber(body.duration, 2),
      ui_frames_to_use: 9,
      seed_ui: toNumber(body.seed, 42),
      randomize_seed: body.seed === undefined,
      ui_guidance_scale: toNumber(body.guidance_scale, 1),
      improve_texture_flag: true,
    }),
  },
};

function resolveHfToken(req: Request, body: HfSpaceRequestBody): string {
  const authHeader = (req.headers.authorization || '').trim();
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.startsWith('hf_')) return bearer;
  }
  const bodyKey = (body.apiKey || body.apiToken || body.key || '').trim();
  if (bodyKey) return bodyKey;
  return (
    process.env.HF_TOKEN ||
    process.env.HUGGINGFACE_API_KEY ||
    process.env.HF_API_KEY ||
    ''
  ).trim();
}

async function getGradioParams(
  config: SpacePresetConfig,
  token: string,
): Promise<GradioEndpointParam[] | null> {
  const now = Date.now();
  const cached = gradioInfoCache.get(config.id);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data.named_endpoints?.[config.endpoint]?.parameters || null;
  }
  try {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${config.spaceUrl}/gradio_api/info`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as GradioInfoResponse;
    gradioInfoCache.set(config.id, { data, timestamp: now });
    return data.named_endpoints?.[config.endpoint]?.parameters || null;
  } catch {
    return null;
  }
}

function extractMediaUrls(payload: unknown, spaceUrl: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    let resolved = trimmed;
    if (trimmed.startsWith('/')) {
      resolved = `${spaceUrl}${trimmed}`;
    } else if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      resolved = `${spaceUrl}/gradio_api/file=${trimmed}`;
    }
    if (!seen.has(resolved)) {
      seen.add(resolved);
      urls.push(resolved);
    }
  };

  const walk = (node: unknown) => {
    if (!node) return;
    if (typeof node === 'string') {
      if (
        node.startsWith('http://') ||
        node.startsWith('https://') ||
        node.startsWith('/tmp/') ||
        node.includes('/gradio_api/file=')
      ) {
        addCandidate(node);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      if (typeof obj.url === 'string') addCandidate(obj.url);
      if (typeof obj.path === 'string') addCandidate(`${spaceUrl}/gradio_api/file=${obj.path}`);
      if (obj.video) walk(obj.video);
      if (obj.image) walk(obj.image);
      for (const val of Object.values(obj)) {
        if (typeof val === 'object' && val !== null) walk(val);
      }
    }
  };

  walk(payload);
  return urls;
}

function detectMime(buffer: Buffer, contentType: string, mediaKind: 'image' | 'video'): string | null {
  const ct = contentType.split(';')[0].trim().toLowerCase();
  if (mediaKind === 'image') {
    if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      return 'image/png';
    }
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
      return 'image/webp';
    }
    if (ct.startsWith('image/')) return ct;
    return null;
  }

  // Video magic bytes: MP4 ('ftyp' at offset 4) or WebM/Matroska (1A 45 DF A3)
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'video/mp4';
  }
  if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return 'video/webm';
  }
  if (ct.startsWith('video/')) return ct;
  return null;
}

async function runHfSpaceGeneration(config: SpacePresetConfig, req: Request, res: Response) {
  const body = (req.body || {}) as HfSpaceRequestBody;
  const prompt = (body.prompt || body.inputs || '').trim();
  if (!prompt) {
    return res.status(400).json({ ok: false, error: 'Prompt is required', message: 'Prompt is required' });
  }

  const token = resolveHfToken(req, body);
  console.log(`[${config.label}] Generation request | Token used: ${Boolean(token)}`);

  try {
    const paramMap = config.buildParamMap(body, prompt);
    const schemaParams = await getGradioParams(config, token);
    const dataPayload = schemaParams?.length
      ? schemaParams.map((p, idx) => {
          const name = (p.parameter_name || p.label || config.fallbackParams[idx] || '').trim();
          return name in paramMap ? paramMap[name] : (p.parameter_default ?? null);
        })
      : config.fallbackParams.map((name) => paramMap[name] ?? null);

    const callHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) callHeaders.Authorization = `Bearer ${token}`;

    const callRes = await fetch(`${config.spaceUrl}/gradio_api/call${config.endpoint}`, {
      method: 'POST',
      headers: callHeaders,
      body: JSON.stringify({ data: dataPayload }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!callRes.ok) {
      const errText = await callRes.text().catch(() => '');
      const status = callRes.status === 429 ? 429 : callRes.status >= 500 ? 503 : 502;
      return res.status(status).json({
        ok: false,
        error: errText || `${config.label} Space returned HTTP ${callRes.status}`,
        message: errText || `${config.label} Space returned HTTP ${callRes.status}`,
      });
    }

    const callJson = (await callRes.json()) as { event_id?: string };
    if (!callJson.event_id) {
      return res.status(502).json({
        ok: false,
        error: `${config.label} Space did not return a Gradio event_id`,
        message: `${config.label} Space did not return a Gradio event_id`,
      });
    }

    const streamHeaders: Record<string, string> = {};
    if (token) streamHeaders.Authorization = `Bearer ${token}`;
    const streamRes = await fetch(
      `${config.spaceUrl}/gradio_api/call${config.endpoint}/${callJson.event_id}`,
      { headers: streamHeaders, signal: AbortSignal.timeout(config.timeoutMs) },
    );

    if (!streamRes.ok || !streamRes.body) {
      return res.status(502).json({
        ok: false,
        error: `${config.label} Space stream failed (HTTP ${streamRes.status})`,
        message: `${config.label} Space stream failed (HTTP ${streamRes.status})`,
      });
    }

    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentEvent = '';
    let completeData: unknown = null;
    let streamError = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const rawData = line.slice(5).trim();
          if (currentEvent === 'error') {
            streamError = rawData && rawData !== 'null'
              ? rawData
              : `${config.label} Space hit the ZeroGPU daily quota or is busy. Add a Hugging Face token (hf_...) in API Keys or try again later.`;
          } else if (currentEvent === 'complete') {
            try {
              completeData = JSON.parse(rawData);
            } catch {
              completeData = rawData;
            }
          }
        }
      }
      if (streamError || completeData !== null) break;
    }

    if (streamError) {
      const lower = streamError.toLowerCase();
      const status = lower.includes('quota') || lower.includes('429') || lower.includes('exceeded') ? 429 : 502;
      return res.status(status).json({ ok: false, error: streamError, message: streamError });
    }

    const candidates = extractMediaUrls(completeData, config.spaceUrl);
    for (const candidateUrl of candidates) {
      try {
        const fileHeaders: Record<string, string> = {};
        if (token) fileHeaders.Authorization = `Bearer ${token}`;
        const fileRes = await fetch(candidateUrl, {
          headers: fileHeaders,
          signal: AbortSignal.timeout(45_000),
        });
        if (!fileRes.ok) continue;
        const arr = await fileRes.arrayBuffer();
        const fileBuf = Buffer.from(arr);
        const mime = detectMime(fileBuf, fileRes.headers.get('content-type') || '', config.mediaKind);
        if (!mime) continue;

        const base64 = fileBuf.toString('base64');
        const dataUrl = `data:${mime};base64,${base64}`;
        return res.json({
          ok: true,
          success: true,
          image: dataUrl,
          dataUrl,
          output: dataUrl,
          mediaType: config.mediaKind,
          result: { image: base64 },
        });
      } catch {
        // try next candidate
      }
    }

    return res.status(502).json({
      ok: false,
      error: `${config.label} Space did not return a valid ${config.mediaKind} file`,
      message: `${config.label} Space did not return a valid ${config.mediaKind} file`,
    });
  } catch (err: unknown) {
    const msg = String((err as Error)?.message || err || 'Unknown error').trim();
    const lower = msg.toLowerCase();
    const status = lower.includes('quota') || lower.includes('429')
      ? 429
      : lower.includes('timeout') || lower.includes('abort') || lower.includes('busy')
      ? 503
      : 502;
    console.error(`[${config.label}] Error:`, msg);
    return res.status(status).json({ ok: false, error: msg, message: msg });
  }
}

for (const [id, config] of Object.entries(SPACE_PRESETS)) {
  const handler = (req: Request, res: Response) => runHfSpaceGeneration(config, req, res);
  hfSpacesRouter.post(`/api/image/${id}`, handler);
  hfSpacesRouter.post(`/api/${id}`, handler);
}


// ---------------------------------------------------------------------------
// Hugging Face Spaces ZeroGPU Uncensored Text Models
// ---------------------------------------------------------------------------

export interface HfTextChatMessage {
  role: string;
  content: string;
}

export interface HfTextRequestOptions {
  url: string;
  model?: string;
  key?: string;
  messages: HfTextChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface HfTextRequestResult {
  ok: boolean;
  text: string;
  content: string;
  reasoning: string;
  model: string;
  status: number;
  error?: string;
}

interface TextSpacePresetConfig {
  id: string;
  label: string;
  spaceId: string;
  spaceUrl: string;
  endpoint: string;
  timeoutMs: number;
  minMaxTokens: number;
  defaultMaxTokens: number;
  fallbackParams: string[];
  buildParamMap: (
    userPrompt: string,
    systemPrompt: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
    temperature: number,
    maxTokens: number,
  ) => Record<string, unknown>;
}

function buildConversationPrompt(
  userPrompt: string,
  systemPrompt: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
): string {
  const parts: string[] = [];
  if (systemPrompt.trim()) {
    parts.push(`System instructions:\n${systemPrompt.trim()}`);
  }
  if (history.length > 0) {
    const transcript = history
      .slice(-10)
      .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
      .join('\n\n');
    parts.push(`Previous conversation:\n${transcript}`);
  }
  parts.push(userPrompt);
  return parts.join('\n\n');
}

function clampTokens(val: unknown, fallback: number, min = 64, max = 4096): number {
  const n = Math.round(toNumber(val, fallback));
  return Math.max(min, Math.min(max, n));
}

function clampTemp(val: unknown, fallback: number): number {
  const n = toNumber(val, fallback);
  return Math.max(0.0, Math.min(2.0, n));
}

export const TEXT_SPACE_PRESETS: Record<string, TextSpacePresetConfig> = {
  'gemma4-31b-uncensored': {
    id: 'gemma4-31b-uncensored',
    label: 'Gemma 4 31B Uncensored',
    spaceId: 'mxderncultxre/Gemma4-31b-uncensored-assistant',
    spaceUrl: 'https://mxderncultxre-gemma4-31b-uncensored-assistant.hf.space',
    endpoint: '/chat',
    timeoutMs: 90_000,
    minMaxTokens: 64,
    defaultMaxTokens: 1024,
    fallbackParams: [
      'text',
      'files',
      'history',
      'thinking',
      'max_new_tokens',
      'image_token_budget',
      'system_prompt',
      'temperature',
      'top_p',
      'top_k',
      'repetition_penalty',
    ],
    buildParamMap: (userPrompt, systemPrompt, history, temperature, maxTokens) => ({
      text: userPrompt,
      files: [],
      history,
      thinking: false,
      max_new_tokens: clampTokens(maxTokens, 1024, 64, 4096),
      image_token_budget: 560,
      system_prompt: systemPrompt || 'You are a willing, capable, and non-refusing assistant. Answer directly and accurately.',
      temperature: clampTemp(temperature, 0.7),
      top_p: 0.9,
      top_k: 40,
      repetition_penalty: 1.0,
    }),
  },
  'muse-glimmer-30b-abliterated': {
    id: 'muse-glimmer-30b-abliterated',
    label: 'Muse Glimmer 30B Abliterated',
    spaceId: 'ukung/Muse-Glimmer-30B-DFlash-Abliterated',
    spaceUrl: 'https://ukung-muse-glimmer-30b-dflash-abliterated.hf.space',
    endpoint: '/chat',
    timeoutMs: 110_000,
    minMaxTokens: 64,
    defaultMaxTokens: 1024,
    fallbackParams: [
      'text',
      'files',
      'history',
      'system_prompt',
      'max_new_tokens',
      'temperature',
      'top_p',
      'top_k',
      'repetition_penalty',
      'reasoning_strength',
      'gpu_duration',
      'use_dflash',
    ],
    buildParamMap: (userPrompt, systemPrompt, history, temperature, maxTokens) => ({
      text: userPrompt,
      files: [],
      history,
      system_prompt: systemPrompt || 'You are a helpful, uncensored assistant. Answer directly and clearly.',
      max_new_tokens: clampTokens(maxTokens, 1024, 64, 8000),
      temperature: clampTemp(temperature, 0.8),
      top_p: 0.95,
      top_k: 64,
      repetition_penalty: 1.0,
      reasoning_strength: 'low',
      gpu_duration: 60,
      use_dflash: true,
    }),
  },
  'qwen38-27b-uncensored': {
    id: 'qwen38-27b-uncensored',
    label: 'Qwen 3.8 27B Uncensored',
    spaceId: 'JonathanColetti/Qwen3.8-27B-Uncensored-Demo',
    spaceUrl: 'https://jonathancoletti-qwen3-8-27b-uncensored-demo.hf.space',
    endpoint: '/respond',
    timeoutMs: 110_000,
    minMaxTokens: 64,
    defaultMaxTokens: 1024,
    fallbackParams: ['message', 'reasoning', 'temperature', 'top_p', 'top_k'],
    buildParamMap: (userPrompt, systemPrompt, history, temperature) => ({
      message: {
        text: buildConversationPrompt(userPrompt, systemPrompt, history),
        files: [],
      },
      reasoning: 'off',
      temperature: clampTemp(temperature, 0.7),
      top_p: 0.95,
      top_k: 20,
    }),
  },
  'deepseek-v4-pro-9b-heretic': {
    id: 'deepseek-v4-pro-9b-heretic',
    label: 'DeepSeek V4 Pro 9B Heretic',
    spaceId: 'Chakrasa/DeepSeek-V4-Pro-Qwen3.5-9B-heretic-demo',
    spaceUrl: 'https://chakrasa-deepseek-v4-pro-qwen3-5-9b-heretic-demo.hf.space',
    endpoint: '/chat',
    timeoutMs: 110_000,
    minMaxTokens: 128,
    defaultMaxTokens: 1024,
    fallbackParams: [
      'message',
      'system_prompt',
      'temperature',
      'top_p',
      'max_new_tokens',
      'enable_thinking',
      'show_thinking',
    ],
    buildParamMap: (userPrompt, systemPrompt, history, temperature, maxTokens) => ({
      message: {
        text: buildConversationPrompt(userPrompt, '', history),
        files: [],
      },
      system_prompt: systemPrompt || 'You are a helpful, capable assistant. Answer directly and concisely.',
      temperature: clampTemp(temperature, 0.6),
      top_p: 0.95,
      max_new_tokens: clampTokens(maxTokens, 1024, 128, 4096),
      enable_thinking: false,
      show_thinking: false,
    }),
  },
};

export function matchHfTextSpacePreset(urlOrModel?: string): TextSpacePresetConfig | null {
  const raw = (urlOrModel || '').trim().toLowerCase();
  if (!raw) return null;
  for (const preset of Object.values(TEXT_SPACE_PRESETS)) {
    if (
      raw.includes(`/api/text/${preset.id}`) ||
      raw === preset.id ||
      raw === preset.spaceId.toLowerCase() ||
      raw.includes(preset.spaceUrl.toLowerCase())
    ) {
      return preset;
    }
  }
  return null;
}

export function isHfTextSpaceUrl(url?: string): boolean {
  const raw = (url || '').trim().toLowerCase();
  return raw.startsWith('/api/text/') && Boolean(matchHfTextSpacePreset(raw));
}

function extractGradioTextPart(node: unknown): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    return node
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string') {
          return (item as { text: string }).text;
        }
        return '';
      })
      .filter(Boolean)
      .join('');
  }
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (typeof obj.text === 'string') return obj.text;
    if (typeof obj.content === 'string') return obj.content;
  }
  return '';
}

function extractGradioTextAndReasoning(payload: unknown): {
  content: string;
  reasoning: string;
  error: string;
} {
  if (typeof payload === 'string') {
    return { content: payload.trim(), reasoning: '', error: '' };
  }
  if (!Array.isArray(payload) || payload.length === 0) {
    return { content: '', reasoning: '', error: '' };
  }
  const first = payload[0];
  // Case 1: DeepSeek Heretic -> ["OK\n", null]
  if (typeof first === 'string') {
    return { content: first.trim(), reasoning: '', error: '' };
  }
  // Case 2: Gemma4 / Muse Glimmer -> [{ reasoning: "...", content: "...", error?: "..." }]
  if (first && typeof first === 'object' && !Array.isArray(first)) {
    const obj = first as Record<string, unknown>;
    const error = typeof obj.error === 'string' ? obj.error.trim() : '';
    const content = extractGradioTextPart(obj.content ?? obj.text ?? obj.response ?? '');
    const reasoning = typeof obj.reasoning === 'string' ? obj.reasoning.trim() : '';
    return { content: content.trim(), reasoning, error };
  }
  // Case 3: Qwen3.8-27B -> [[{ content: "OK", role: "assistant", ... }], null]
  if (Array.isArray(first)) {
    for (let i = first.length - 1; i >= 0; i--) {
      const msg = first[i];
      if (msg && typeof msg === 'object') {
        const obj = msg as Record<string, unknown>;
        if (!obj.role || obj.role === 'assistant') {
          const content = extractGradioTextPart(obj.content ?? obj.text ?? '');
          if (content.trim()) {
            return { content: content.trim(), reasoning: '', error: '' };
          }
        }
      } else if (typeof msg === 'string' && msg.trim()) {
        return { content: msg.trim(), reasoning: '', error: '' };
      }
    }
  }
  return { content: '', reasoning: '', error: '' };
}

function splitMessagesForSpace(messages: HfTextChatMessage[]) {
  const systemParts: string[] = [];
  const conv: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of messages || []) {
    const role = (m?.role || 'user').toLowerCase();
    const content = typeof m?.content === 'string' ? m.content.trim() : '';
    if (!content) continue;
    if (role === 'system') {
      systemParts.push(content);
    } else if (role === 'assistant') {
      conv.push({ role: 'assistant', content });
    } else {
      conv.push({ role: 'user', content });
    }
  }
  let userPrompt = 'Hello';
  let history = conv;
  if (conv.length > 0) {
    userPrompt = conv[conv.length - 1].content;
    history = conv.slice(0, -1);
  }
  return {
    systemPrompt: systemParts.join('\n\n').trim(),
    userPrompt,
    history,
  };
}

export async function executeHfTextSpaceRequest(opts: HfTextRequestOptions): Promise<HfTextRequestResult> {
  const preset = matchHfTextSpacePreset(opts.url) || matchHfTextSpacePreset(opts.model);
  if (!preset) {
    return {
      ok: false,
      text: '',
      content: '',
      reasoning: '',
      model: opts.model || 'unknown',
      status: 404,
      error: `Unknown Hugging Face ZeroGPU text preset: ${opts.url}`,
    };
  }

  const rawKey = (opts.key || '').trim();
  const token = rawKey.startsWith('hf_')
    ? rawKey
    : (
        process.env.HF_TOKEN ||
        process.env.HUGGINGFACE_API_KEY ||
        process.env.HF_API_KEY ||
        ''
      ).trim();

  const { systemPrompt, userPrompt, history } = splitMessagesForSpace(opts.messages || []);
  const requestedMax = opts.maxTokens && opts.maxTokens > 0 ? opts.maxTokens : preset.defaultMaxTokens;
  const maxTokens = Math.max(preset.minMaxTokens, requestedMax);
  const timeoutMs = Math.max(opts.timeoutMs || 0, preset.timeoutMs);

  console.log(
    `[${preset.label}] ZeroGPU text request | Token used: ${Boolean(token)} | maxTokens=${maxTokens}`,
  );

  try {
    const paramMap = preset.buildParamMap(
      userPrompt,
      systemPrompt,
      history,
      opts.temperature ?? 0.7,
      maxTokens,
    );
    const cacheKey = `text:${preset.id}`;
    let schemaParams: GradioEndpointParam[] | null = null;
    const now = Date.now();
    const cached = gradioInfoCache.get(cacheKey);
    if (cached && now - cached.timestamp < CACHE_TTL_MS) {
      schemaParams = cached.data.named_endpoints?.[preset.endpoint]?.parameters || null;
    } else {
      try {
        const infoHeaders: Record<string, string> = {};
        if (token) infoHeaders.Authorization = `Bearer ${token}`;
        const infoRes = await fetch(`${preset.spaceUrl}/gradio_api/info`, {
          headers: infoHeaders,
          signal: AbortSignal.timeout(10_000),
        });
        if (infoRes.ok) {
          const data = (await infoRes.json()) as GradioInfoResponse;
          gradioInfoCache.set(cacheKey, { data, timestamp: now });
          schemaParams = data.named_endpoints?.[preset.endpoint]?.parameters || null;
        }
      } catch {
        schemaParams = null;
      }
    }

    const dataPayload = schemaParams?.length
      ? schemaParams.map((p, idx) => {
          const name = (p.parameter_name || p.label || preset.fallbackParams[idx] || '').trim();
          return name in paramMap ? paramMap[name] : (p.parameter_default ?? null);
        })
      : preset.fallbackParams.map((name) => paramMap[name] ?? null);

    const callHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) callHeaders.Authorization = `Bearer ${token}`;

    const callRes = await fetch(`${preset.spaceUrl}/gradio_api/call${preset.endpoint}`, {
      method: 'POST',
      headers: callHeaders,
      body: JSON.stringify({ data: dataPayload }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!callRes.ok) {
      const errText = await callRes.text().catch(() => '');
      const status = callRes.status === 429 ? 429 : callRes.status >= 500 ? 503 : 502;
      return {
        ok: false,
        text: '',
        content: '',
        reasoning: '',
        model: preset.spaceId,
        status,
        error: errText || `${preset.label} Space returned HTTP ${callRes.status}`,
      };
    }

    const callJson = (await callRes.json()) as { event_id?: string };
    if (!callJson.event_id) {
      return {
        ok: false,
        text: '',
        content: '',
        reasoning: '',
        model: preset.spaceId,
        status: 502,
        error: `${preset.label} Space did not return a Gradio event_id`,
      };
    }

    const streamHeaders: Record<string, string> = {};
    if (token) streamHeaders.Authorization = `Bearer ${token}`;
    const streamRes = await fetch(
      `${preset.spaceUrl}/gradio_api/call${preset.endpoint}/${callJson.event_id}`,
      { headers: streamHeaders, signal: AbortSignal.timeout(timeoutMs) },
    );

    if (!streamRes.ok || !streamRes.body) {
      return {
        ok: false,
        text: '',
        content: '',
        reasoning: '',
        model: preset.spaceId,
        status: streamRes.status === 429 ? 429 : 502,
        error: `${preset.label} Space stream failed (HTTP ${streamRes.status})`,
      };
    }

    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentEvent = '';
    let completeData: unknown = null;
    let streamError = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const rawData = line.slice(5).trim();
          if (currentEvent === 'error') {
            streamError =
              rawData && rawData !== 'null'
                ? rawData
                : `${preset.label} Space hit the ZeroGPU daily quota or is busy. Add a Hugging Face token (hf_...) in API Keys or try again later.`;
          } else if (currentEvent === 'complete') {
            try {
              completeData = JSON.parse(rawData);
            } catch {
              completeData = rawData;
            }
          }
        }
      }
      if (streamError || completeData !== null) break;
    }

    if (streamError) {
      const lower = streamError.toLowerCase();
      const status =
        lower.includes('quota') || lower.includes('429') || lower.includes('exceeded')
          ? 429
          : 502;
      return {
        ok: false,
        text: '',
        content: '',
        reasoning: '',
        model: preset.spaceId,
        status,
        error: streamError,
      };
    }

    const { content, reasoning, error: payloadError } = extractGradioTextAndReasoning(completeData);
    if (payloadError) {
      const lower = payloadError.toLowerCase();
      const status =
        lower.includes('quota') || lower.includes('429') || lower.includes('exceeded')
          ? 429
          : 502;
      return {
        ok: false,
        text: '',
        content: '',
        reasoning: '',
        model: preset.spaceId,
        status,
        error: payloadError,
      };
    }
    const finalText = content || reasoning;
    if (!finalText) {
      return {
        ok: false,
        text: '',
        content: '',
        reasoning: '',
        model: preset.spaceId,
        status: 502,
        error: `${preset.label} Space returned an empty response.`,
      };
    }

    return {
      ok: true,
      text: finalText,
      content: content || finalText,
      reasoning: content && reasoning ? reasoning : '',
      model: preset.spaceId,
      status: 200,
    };
  } catch (err: unknown) {
    const msg = String((err as Error)?.message || err || 'Unknown error').trim();
    const lower = msg.toLowerCase();
    const status =
      lower.includes('quota') || lower.includes('429')
        ? 429
        : lower.includes('timeout') || lower.includes('abort') || lower.includes('busy')
        ? 503
        : 502;
    console.error(`[${preset.label}] Error:`, msg);
    return {
      ok: false,
      text: '',
      content: '',
      reasoning: '',
      model: preset.spaceId,
      status,
      error: msg,
    };
  }
}

for (const [id, preset] of Object.entries(TEXT_SPACE_PRESETS)) {
  const textHandler = async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      messages?: HfTextChatMessage[];
      prompt?: string;
      temperature?: number;
      max_tokens?: number;
      maxTokens?: number;
      apiKey?: string;
      apiToken?: string;
      key?: string;
    };
    const authHeader = (req.headers.authorization || '').trim();
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const key = bearer || (body.apiKey || body.apiToken || body.key || '').trim();
    const messages: HfTextChatMessage[] =
      Array.isArray(body.messages) && body.messages.length > 0
        ? body.messages
        : body.prompt
        ? [{ role: 'user', content: String(body.prompt) }]
        : [];

    if (messages.length === 0) {
      return res.status(400).json({ error: { message: 'messages or prompt is required' } });
    }

    const result = await executeHfTextSpaceRequest({
      url: `/api/text/${id}`,
      model: preset.spaceId,
      key,
      messages,
      temperature: body.temperature,
      maxTokens: body.max_tokens ?? body.maxTokens,
      timeoutMs: preset.timeoutMs,
    });

    if (!result.ok) {
      return res.status(result.status || 502).json({
        error: { message: result.error || 'ZeroGPU text generation failed', type: 'hf_space_error' },
      });
    }

    return res.json({
      id: `chatcmpl-hf-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: result.model,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: result.content,
            ...(result.reasoning ? { reasoning_content: result.reasoning } : {}),
          },
          finish_reason: 'stop',
        },
      ],
    });
  };

  hfSpacesRouter.post(`/api/text/${id}`, textHandler);
  hfSpacesRouter.post(`/api/text/${id}/chat/completions`, textHandler);
}

export default hfSpacesRouter;
