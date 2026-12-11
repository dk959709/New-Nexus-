import type {
  SearchResult,
  MediaItem,
  WeatherData,
  GeocodeResult,
  ConfigStatus,
  WallpaperPhoto,
  TelegramAutomations,
  TelegramBotCommand,
  TelegramActivityItem,
  AISource,
  AnswerEngineResult,
  WikipediaSearchResult,
  WikipediaArticle,
  AIProviderConfig,
  NexusDevice,
  DevicePermissions,
  DeviceStatus,
  AndroidDeviceInfo,
  SmartTVInfo,
  TVControlAction,
  DiscoveredNetworkDevice,
  NetworkInfo,
  NetworkScanResult,
  ApiCatalogItem,
  CustomApiCallResult,
  ScholarPaper,
  PublicAutomationSchedule,
  CreateAutomationScheduleInput,
  IntegrationStatus,
  EmailConfig,
  EmailSendResult,
  DocumentExtractionResult,
} from '@/types';
export type { ScholarPaper } from '@/types';
import { storage, getAssistantThinkingEffort } from '@/lib/storage';
import { applyReasoningConfig } from '@/lib/reasoningConfig';
import { searchWikipedia, getWikipediaSummary, wikipediaToSearchResult, formatWikipediaForReport } from './wikipedia';

function getBaseUrl(): string {
  const envUrl = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) || (typeof process !== 'undefined' && process.env?.VITE_API_URL) || '';
  if (!envUrl) {
    if (typeof window === 'undefined') {
      return 'http://localhost:3000';
    }
    return '';
  }

  // If envUrl points to legacy localhost/port 8787 or standard dev ports, always use relative path in browser
  if (
    envUrl.includes('localhost') ||
    envUrl.includes('127.0.0.1') ||
    envUrl.includes('0.0.0.0') ||
    envUrl.includes(':8787') ||
    envUrl.includes(':3000') ||
    envUrl.includes(':5173')
  ) {
    if (typeof window === 'undefined') {
      return 'http://localhost:3000';
    }
    return '';
  }

  // Remove trailing slashes
  return envUrl.replace(/\/+$/, '');
}

export const BASE = getBaseUrl();

export interface WebFetchResult {
  url: string;
  finalUrl: string;
  title: string;
  description: string;
  headings: string[];
  links?: Array<{ text: string; url: string }>;
  textContent: string;
  length: number;
  rawTotalLength?: number;
  isTruncated?: boolean;
  renderedVia?: 'static' | 'headless-browser' | 'render-proxy' | 'jina-reader' | 'wikipedia-api';
  status: number;
}

export interface WebFetchResponse {
  ok: boolean;
  data?: WebFetchResult;
  error?: string;
  statusCode?: number;
}

export const AUTOMATION_ADMIN_TOKEN_KEY = 'nexus_automation_admin_token';

function automationAdminHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (typeof window === 'undefined') return headers;
  try {
    const token = window.localStorage.getItem(AUTOMATION_ADMIN_TOKEN_KEY) || '';
    if (token) headers['x-automation-token'] = token;
  } catch {
    // Ignore storage access errors.
  }
  return headers;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const url = BASE + path;
  console.log(`[API] Fetching ${init?.method ?? 'GET'} ${url}`, init?.body ? JSON.parse(init.body as string) : '');
  try {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...init,
    });
    console.log(`[API] Response status: ${res.status} for ${url}`);
    const raw = await res.text();
    let body: Record<string, unknown> = {};
    let isValidJson = false;
    try {
      const parsed = JSON.parse(raw);
      isValidJson = true;
      body = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
    } catch {
      body = {};
    }
    if (!res.ok) {
      console.warn(`[API] Error response (HTTP ${res.status}):`, body);
      let errorMsg = '';
      if (typeof body.error === 'string') {
        errorMsg = body.error;
      } else if (typeof body.error === 'object' && body.error !== null) {
        const nestedErr = body.error as { message?: string };
        errorMsg = nestedErr.message || JSON.stringify(body.error);
      } else if (typeof body.message === 'string') {
        errorMsg = body.message;
      }
      if (!errorMsg) {
        const preview = raw.slice(0, 100).replace(/\s+/g, ' ').replace(/[<>]/g, '').trim();
        let titleSuffix = '';
        if (!isValidJson) {
          const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          if (titleMatch && titleMatch[1]) {
            const titleText = titleMatch[1]
              .replace(/\s+/g, ' ')
              .replace(/[<>]/g, '')
              .trim()
              .slice(0, 80);
            if (titleText) {
              titleSuffix = ' title: ' + titleText;
            }
          }
        }
        errorMsg =
          'Request failed. Please try again. (HTTP ' +
          res.status +
          ')' +
          (!isValidJson ? ' [' + preview + ']' + titleSuffix : '');
      }
      throw new Error(errorMsg);
    }
    console.log(`[API] Success response for ${url}:`, body);
    return ((body as { data?: T }).data ?? (body as unknown as T)) as T;
  } catch (err) {
    console.error(`[API] Request failed for ${url}:`, err);
    throw err;
  }
}

function encodeJsonBodyB64(payload: unknown): string {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < jsonBytes.length; i += chunkSize) {
    const chunk = jsonBytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  const encodedData = btoa(binary);
  return JSON.stringify({ encoded: 'b64', data: encodedData });
}

export const api = {
  async search(
    query: string,
    category?: string,
    page?: number,
    maxResults?: number,
    options?: { newsCategory?: string; newsMode?: 'headlines' | 'topic'; customSearchApiKey?: string; customSearchApiUrl?: string },
  ): Promise<SearchResult[] & { searchSource?: string; fallbackOccurred?: boolean; fallbackReason?: string }> {
    const url = BASE + '/api/search';
    const activeSearch = storage.getActiveWebSearchConfig();
    const customSearchApiKey = options?.customSearchApiKey || activeSearch?.customKey;
    const customSearchApiUrl = options?.customSearchApiUrl || activeSearch?.customUrl;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        category,
        page,
        max_results: maxResults,
        newsCategory: options?.newsCategory,
        newsMode: options?.newsMode,
        customSearchApiKey,
        customSearchApiUrl,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      data?: SearchResult[];
      searchSource?: string;
      fallbackOccurred?: boolean;
      fallbackReason?: string;
      error?: string;
    };
    if (!res.ok) {
      let errorMsg = 'Search failed.';
      if (typeof body.error === 'string') errorMsg = body.error;
      throw new Error(errorMsg);
    }
    const results = (body.data ?? (Array.isArray(body) ? body : [])) as SearchResult[] & {
      searchSource?: string;
      fallbackOccurred?: boolean;
      fallbackReason?: string;
    };
    if (body.searchSource) {
      results.searchSource = body.searchSource;
    }
    if (body.fallbackOccurred !== undefined) {
      results.fallbackOccurred = body.fallbackOccurred;
      results.fallbackReason = body.fallbackReason;
    }
    return results;
  },

  searchVideos(query: string, page = 1): Promise<MediaItem[]> {
    return call<MediaItem[]>(`/api/videos/search?query=${encodeURIComponent(query)}&page=${page}`);
  },

  async webFetch(url: string): Promise<WebFetchResponse> {
    try {
      const endpoint = BASE + '/api/web/fetch';
      console.log(`[API webFetch] Starting request to ${endpoint} with target URL: "${url}"`);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: WebFetchResult;
        error?: string;
      };
      console.log(`[API webFetch] Received response status ${res.status}:`, body);
      if (res.ok && body.ok && body.data) {
        return {
          ok: true,
          data: body.data,
          statusCode: res.status,
        };
      }
      return {
        ok: false,
        error: body.error || `HTTP ${res.status} error while fetching ${url}`,
        statusCode: res.status,
      };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error(`[API webFetch] Catch block network error for "${url}":`, errMsg);
      return {
        ok: false,
        error: `Network connection error: ${errMsg}`,
      };
    }
  },

  weather(queryString: string): Promise<WeatherData> {
    return call<WeatherData>('/api/weather?' + queryString);
  },

  geocode(city: string): Promise<GeocodeResult[]> {
    return call<GeocodeResult[]>(
      '/api/weather/geocode?city=' + encodeURIComponent(city),
    );
  },

  async news(params?: { category?: string; query?: string; country?: string; lang?: string }): Promise<{
    data: SearchResult[];
    source: string;
    provider?: string;
    category?: string;
    total?: number;
    isFallback?: boolean;
    error?: string;
    hasGNewsKey?: boolean;
    hasNewsDataKey?: boolean;
  }> {
    const searchParams = new URLSearchParams();
    if (params?.category) searchParams.set('category', params.category);
    if (params?.query) searchParams.set('q', params.query);
    if (params?.country) searchParams.set('country', params.country);
    if (params?.lang) searchParams.set('lang', params.lang);

    const qs = searchParams.toString();
    const raw = await call<unknown>(`/api/news${qs ? `?${qs}` : ''}`);
    if (Array.isArray(raw)) {
      return { data: raw as SearchResult[], source: 'GNews', isFallback: false };
    }
    if (raw && typeof raw === 'object' && 'data' in raw && Array.isArray((raw as { data: unknown }).data)) {
      const obj = raw as {
        data: SearchResult[];
        source?: string;
        provider?: string;
        category?: string;
        total?: number;
        isFallback?: boolean;
        error?: string;
        hasGNewsKey?: boolean;
        hasNewsDataKey?: boolean;
      };
      return {
        data: obj.data,
        source: obj.source || 'GNews',
        provider: obj.provider,
        category: obj.category,
        total: obj.total ?? obj.data.length,
        isFallback: obj.isFallback,
        error: obj.error,
        hasGNewsKey: obj.hasGNewsKey,
        hasNewsDataKey: obj.hasNewsDataKey,
      };
    }
    if (raw && typeof raw === 'object' && 'results' in raw && Array.isArray((raw as { results: unknown }).results)) {
      return { data: (raw as { results: SearchResult[] }).results, source: 'GNews' };
    }
    return { data: [], source: 'GNews' };
  },

  async newsNewsData(params?: { query?: string; category?: string; lang?: string; country?: string }): Promise<SearchResult[]> {
    const searchParams = new URLSearchParams();
    if (params?.query) searchParams.set('q', params.query);
    if (params?.category) searchParams.set('category', params.category);
    if (params?.lang) searchParams.set('lang', params.lang);
    if (params?.country) searchParams.set('country', params.country);
    const qs = searchParams.toString();
    const raw = await call<unknown>(`/api/news/newsdata${qs ? `?${qs}` : ''}`);
    if (Array.isArray(raw)) return raw as SearchResult[];
    if (raw && typeof raw === 'object' && 'data' in raw && Array.isArray((raw as { data: unknown }).data)) {
      return (raw as { data: SearchResult[] }).data;
    }
    return [];
  },

  async newsRss(query?: string): Promise<SearchResult[]> {
    const raw = await call<unknown>(`/api/news/rss${query ? `?q=${encodeURIComponent(query)}` : ''}`);
    if (Array.isArray(raw)) return raw as SearchResult[];
    if (raw && typeof raw === 'object' && 'data' in raw && Array.isArray((raw as { data: unknown }).data)) {
      return (raw as { data: SearchResult[] }).data;
    }
    return [];
  },

  configStatus(): Promise<ConfigStatus> {
    return call<ConfigStatus>('/api/config/status');
  },

  health(): Promise<{ status: string }> {
    return call<{ status: string }>('/api/health');
  },

  smartAnswer(
    query: string,
    customSources?: Array<{ title: string; url: string; description: string; domain?: string }>,
    customProvider?: AIProviderConfig | null,
  ): Promise<AnswerEngineResult> {
    const provider = customProvider !== undefined ? customProvider : storage.getActiveAIProvider();
    return call<AnswerEngineResult>('/api/ai/answer', {
      method: 'POST',
      body: JSON.stringify({
        query,
        customSources,
        providerConfig: provider || undefined,
      }),
    });
  },

  aiChat(
    message: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }> = [],
    memory = '',
    customProvider?: AIProviderConfig | null,
    webSearch?: boolean,
    options?: {
      language?: string;
      permanentMemories?: string[];
      customSearchApiKey?: string;
      customSearchApiUrl?: string;
      searchMaxResults?: number;
      extendedSearch?: boolean;
      image?: string;
      scholarMode?: boolean;
      maxTokens?: number;
      skillsText?: string;
      timeoutMs?: number;
      disableReasoning?: boolean;
      signal?: AbortSignal;
    },
  ): Promise<{
    answer: string;
    reasoning?: string;
    model: string;
    tool?: 'none' | 'search' | 'weather';
    sources?: AISource[];
    weather?: unknown;
    searchSource?: string;
    searchNotice?: string;
    fallbackReason?: string;
  }> {
    const rawProvider = customProvider !== undefined ? customProvider : storage.getActiveAIProvider();
    let providerToSend = rawProvider;

    if (rawProvider) {
      const thinkingEffort = options?.disableReasoning ? 'default' : getAssistantThinkingEffort();
      const baseProviderForReasoning = options?.disableReasoning
        ? { ...rawProvider, reasoningOverride: 'force_off' as const }
        : rawProvider;
      const { config: reasoningEnhancedConfig, spec: reasoningSpec, params: reasoningParams, desiredLevel } =
        applyReasoningConfig(baseProviderForReasoning, 'low', undefined, !options?.disableReasoning, thinkingEffort);
      providerToSend = reasoningEnhancedConfig;

      if (reasoningSpec && reasoningParams) {
        console.log(
          `[AI Assistant Reasoning Control] Provider: "${reasoningEnhancedConfig.name}" (${reasoningEnhancedConfig.id}) | Model: "${reasoningEnhancedConfig.model || ''}" | Level: "${desiredLevel}" | Thinking Effort: "${thinkingEffort}" | Reasoning Params:`,
          reasoningParams,
        );
      } else {
        console.log(
          `[AI Assistant Reasoning Control] Provider: "${reasoningEnhancedConfig.name}" (${reasoningEnhancedConfig.id}) | Model: "${reasoningEnhancedConfig.model || ''}" | Thinking Effort: "${thinkingEffort}" | No reasoning config applied (unsupported or not in config map)`,
        );
      }
    }

    const activeSearch = storage.getActiveWebSearchConfig();
    const customSearchApiKey = options?.customSearchApiKey || activeSearch?.customKey;
    const customSearchApiUrl = options?.customSearchApiUrl || activeSearch?.customUrl;

    return call<{
      answer: string;
      reasoning?: string;
      model: string;
      tool?: 'none' | 'search' | 'weather';
      sources?: AISource[];
      weather?: unknown;
      searchSource?: string;
      searchNotice?: string;
      fallbackReason?: string;
    }>('/api/ai/chat', {
      method: 'POST',
      signal: options?.signal,
      body: encodeJsonBodyB64({
        message,
        history: history.slice(-4),
        memory: memory.slice(-300),
        providerConfig: providerToSend || undefined,
        webSearch: Boolean(webSearch),
        language: options?.language,
        permanentMemories: options?.permanentMemories,
        customSearchApiKey,
        customSearchApiUrl,
        searchMaxResults: options?.searchMaxResults,
        extendedSearch: options?.extendedSearch,
        image: options?.image,
        scholarMode: options?.scholarMode,
        maxTokens: options?.maxTokens,
        skillsText: options?.skillsText,
        timeoutMs: options?.timeoutMs,
        timezone: (() => {
          try {
            return Intl.DateTimeFormat().resolvedOptions().timeZone;
          } catch {
            return undefined;
          }
        })(),
      }),
    });
  },

  testCustomSearch(payload: {
    url: string;
    key: string;
  }): Promise<{ ok: boolean; count?: number; timeMs?: number; error?: string }> {
    return call<{ ok: boolean; count?: number; timeMs?: number; error?: string }>(
      '/api/assistant/test-search',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  testAIProviderConnection(payload: {
    url: string;
    model: string;
    key: string;
  }): Promise<{ ok: boolean; model?: string; status?: number; error?: string; note?: string }> {
    return call<{ ok: boolean; model?: string; status?: number; error?: string; note?: string }>(
      '/api/ai/provider/test',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  async jarvisAgentCall(payload: {
    agentId: string;
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    providerConfig?: AIProviderConfig | null;
    fallbackConfig?: AIProviderConfig | null;
    enableFailover?: boolean;
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<{
    ok: boolean;
    text?: string;
    content?: string;
    reasoning?: string;
    model: string;
    providerName: string;
    usedFallback?: boolean;
    error?: string;
  }> {
    const { signal, ...bodyPayload } = payload;
    const res = await call<{
      ok: boolean;
      text?: string;
      content?: string;
      reasoning?: string;
      model: string;
      providerName: string;
      usedFallback?: boolean;
      error?: string;
    }>('/api/jarvis/agent-call', {
      method: 'POST',
      body: encodeJsonBodyB64(bodyPayload),
      signal,
    });

    const rawAnswer = res.text ?? res.content;
    if (rawAnswer && typeof rawAnswer === 'string' && rawAnswer.includes('<think>')) {
      let cleaned = rawAnswer;
      const extractedReasonings: string[] = [];

      // 1. Remove closed <think>...</think> blocks and capture their content
      cleaned = cleaned.replace(/<think>([\s\S]*?)<\/think>/gi, (_, thinkContent) => {
        if (thinkContent && thinkContent.trim()) {
          extractedReasonings.push(thinkContent.trim());
        }
        return '';
      });

      // 2. Remove unclosed <think> at the start or within response
      if (cleaned.includes('<think>')) {
        const thinkIndex = cleaned.indexOf('<think>');
        const unclosedContent = cleaned.slice(thinkIndex + 7).trim();
        if (unclosedContent) {
          extractedReasonings.push(unclosedContent);
        }
        cleaned = cleaned.slice(0, thinkIndex);
      }

      cleaned = cleaned.trim();
      const combinedReasoning = extractedReasonings.join('\n\n').trim();
      const updatedReasoning = res.reasoning
        ? (combinedReasoning ? `${res.reasoning}\n\n${combinedReasoning}` : res.reasoning)
        : (combinedReasoning || undefined);

      return {
        ...res,
        text: res.text !== undefined ? cleaned : undefined,
        content: res.content !== undefined ? cleaned : (res.text !== undefined ? cleaned : undefined),
        reasoning: updatedReasoning,
      };
    }

    return res;
  },

  searchWikipedia(query: string, limit = 10): Promise<WikipediaSearchResult[]> {
    return searchWikipedia(query, limit);
  },

  getWikipediaSummary(titleOrQuery: string): Promise<WikipediaArticle | null> {
    return getWikipediaSummary(titleOrQuery);
  },

  wikipediaToSearchResult(item: WikipediaSearchResult | WikipediaArticle): SearchResult {
    return wikipediaToSearchResult(item);
  },

  formatWikipediaForReport(article: WikipediaArticle | null): string {
    return formatWikipediaForReport(article);
  },

  wallpapers(query: string, page?: number): Promise<WallpaperPhoto[]> {
    const qs = `query=${encodeURIComponent(query)}${page ? `&page=${page}` : ''}`;

    return call<WallpaperPhoto[]>(`/api/wallpapers?${qs}`).then((photos) =>
      photos.map((photo) => ({
        ...photo,
        landscape: new URL(photo.landscape, BASE || window.location.origin).toString(),
        large2x: new URL(photo.large2x, BASE || window.location.origin).toString(),
        original: new URL(photo.original, BASE || window.location.origin).toString(),
      })),
    );
  },

  telegramConnect(
    token: string,
    chatId?: string,
    allowedUsers?: string[],
    automations?: Partial<TelegramAutomations>,
  ): Promise<{
    botInfo: { id: number; username: string; first_name: string };
    allowedUsers: string[];
    automations?: TelegramAutomations;
  }> {
    return call<{
      botInfo: { id: number; username: string; first_name: string };
      allowedUsers: string[];
      automations?: TelegramAutomations;
    }>('/api/telegram/connect', {
      method: 'POST',
      body: JSON.stringify({ token, chatId, allowedUsers, automations }),
    });
  },

  telegramStatus(): Promise<{
    connected: boolean;
    botInfo?: { id: number; username: string; first_name: string };
    chatId?: string;
    allowedUsers?: string[];
    automations?: TelegramAutomations;
  }> {
    return call<{
      connected: boolean;
      botInfo?: { id: number; username: string; first_name: string };
      chatId?: string;
      allowedUsers?: string[];
      automations?: TelegramAutomations;
    }>('/api/telegram/status');
  },

  telegramUpdateAllowedUsers(allowedUsers: string[]): Promise<{ success: boolean; allowedUsers: string[] }> {
    return call<{ success: boolean; allowedUsers: string[] }>('/api/telegram/allowed-users', {
      method: 'POST',
      body: JSON.stringify({ allowedUsers }),
    });
  },

  telegramGetAutomations(): Promise<{ automations: TelegramAutomations; connected: boolean }> {
    return call<{ automations: TelegramAutomations; connected: boolean }>('/api/telegram/automations');
  },

  telegramUpdateAutomations(automations: Partial<TelegramAutomations>): Promise<{
    success: boolean;
    automations: TelegramAutomations;
  }> {
    return call<{ success: boolean; automations: TelegramAutomations }>('/api/telegram/automations', {
      method: 'POST',
      body: JSON.stringify({ automations }),
    });
  },

  telegramTestAlert(type: 'weather' | 'rain' | 'iss' | 'quick_replies', city?: string): Promise<{
    success: boolean;
    message: string;
  }> {
    return call<{ success: boolean; message: string }>('/api/telegram/test-alert', {
      method: 'POST',
      body: JSON.stringify({ type, city }),
    });
  },

  telegramDisconnect(): Promise<{ success: boolean }> {
    return call<{ success: boolean }>('/api/telegram/disconnect', {
      method: 'POST',
    });
  },

  telegramGetActivity(): Promise<{ activities: TelegramActivityItem[] }> {
    return call<{ activities: TelegramActivityItem[] }>('/api/telegram/activity');
  },

  telegramClearActivity(): Promise<{ success: boolean }> {
    return call<{ success: boolean }>('/api/telegram/activity/clear', {
      method: 'POST',
    });
  },

  telegramGetCommands(): Promise<{ commands: TelegramBotCommand[]; registered: boolean }> {
    return call<{ commands: TelegramBotCommand[]; registered: boolean }>('/api/telegram/commands');
  },

  telegramSyncCommands(): Promise<{ success: boolean; commands: TelegramBotCommand[] }> {
    return call<{ success: boolean; commands: TelegramBotCommand[] }>('/api/telegram/commands/sync', {
      method: 'POST',
    });
  },

  telegramMessage(
    message: string,
    senderId?: string,
    senderUsername?: string,
  ): Promise<{ answer: string; tool?: string; sources?: unknown; weather?: unknown }> {
    return call<{ answer: string; tool?: string; sources?: unknown; weather?: unknown }>(
      '/api/telegram/message',
      {
        method: 'POST',
        body: JSON.stringify({ message, senderId, senderUsername }),
      },
    );
  },

  // NEXUS Devices API
  getDevices(): Promise<{
    devices: NexusDevice[];
    overview: { online: number; warning: number; offline: number; total: number };
  }> {
    return call<{
      devices: NexusDevice[];
      overview: { online: number; warning: number; offline: number; total: number };
    }>('/api/devices');
  },

  getDevice(id: string): Promise<NexusDevice> {
    return call<NexusDevice>(`/api/devices/${id}`);
  },

  pairDevice(
    pairingCode: string,
    name?: string,
    sampleData?: Partial<AndroidDeviceInfo>,
  ): Promise<{ success: boolean; device: NexusDevice }> {
    return call<{ success: boolean; device: NexusDevice }>('/api/devices/pair', {
      method: 'POST',
      body: JSON.stringify({ pairingCode, name, sampleData }),
    });
  },

  disconnectDevice(id: string): Promise<{ success: boolean }> {
    return call<{ success: boolean }>(`/api/devices/${id}/disconnect`, {
      method: 'POST',
    });
  },

  getDeviceStatus(id: string): Promise<{
    status: DeviceStatus;
    lastSeen: string;
    device: NexusDevice;
  }> {
    return call<{
      status: DeviceStatus;
      lastSeen: string;
      device: NexusDevice;
    }>(`/api/devices/${id}/status`);
  },

  updateDevicePermissions(
    id: string,
    permissions: DevicePermissions,
  ): Promise<{ success: boolean; permissions: DevicePermissions }> {
    return call<{ success: boolean; permissions: DevicePermissions }>(
      `/api/devices/${id}/permissions`,
      {
        method: 'PUT',
        body: JSON.stringify({ permissions }),
      },
    );
  },

  generatePairingCode(): Promise<{ pairingCode: string; expiresInSeconds: number }> {
    return call<{ pairingCode: string; expiresInSeconds: number }>(
      '/api/devices/pair-code/generate',
      {
        method: 'POST',
      },
    );
  },

  reportAgentTelemetry(payload: Record<string, unknown>): Promise<{ success: boolean }> {
    return call<{ success: boolean }>('/api/devices/agent/report', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Smart TV Integration API
  testTVConnection(
    ipAddress: string,
    port: number,
    method: string,
  ): Promise<{ success: boolean; reachable: boolean; error?: string; latencyMs?: number; model?: string }> {
    return call<{ success: boolean; reachable: boolean; error?: string; latencyMs?: number; model?: string }>(
      '/api/devices/tv/test',
      {
        method: 'POST',
        body: JSON.stringify({ ipAddress, port, method }),
      },
    );
  },

  connectTV(data: {
    name?: string;
    ipAddress: string;
    port: number;
    method: string;
    model?: string;
  }): Promise<{ success: boolean; device: NexusDevice }> {
    return call<{ success: boolean; device: NexusDevice }>('/api/devices/tv/connect', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  controlTV(
    action: TVControlAction,
    deviceId?: string,
    value?: unknown,
  ): Promise<{ success: boolean; action: TVControlAction; tvState: SmartTVInfo; message?: string }> {
    return call<{ success: boolean; action: TVControlAction; tvState: SmartTVInfo; message?: string }>(
      '/api/devices/tv/control',
      {
        method: 'POST',
        body: JSON.stringify({ action, deviceId, value }),
      },
    );
  },

  refreshTV(deviceId?: string): Promise<{ success: boolean; reachable: boolean; device: NexusDevice; message?: string }> {
    return call<{ success: boolean; reachable: boolean; device: NexusDevice; message?: string }>(
      '/api/devices/tv/refresh',
      {
        method: 'POST',
        body: JSON.stringify({ deviceId }),
      },
    );
  },

  getTVStatus(
    deviceId?: string,
  ): Promise<{ connected: boolean; device?: NexusDevice; tv?: SmartTVInfo; message?: string }> {
    const query = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
    return call<{ connected: boolean; device?: NexusDevice; tv?: SmartTVInfo; message?: string }>(
      `/api/devices/tv/status${query}`,
    );
  },

  // Real Network Scanner API
  getNetworkInfo(): Promise<NetworkInfo> {
    return call<NetworkInfo>('/api/devices/network/info');
  },

  getDiscoveredDevices(): Promise<{ devices: DiscoveredNetworkDevice[]; count: number }> {
    return call<{ devices: DiscoveredNetworkDevice[]; count: number }>('/api/devices/network/discovered');
  },

  scanNetwork(params?: { subnet?: string; localIp?: string }): Promise<NetworkScanResult> {
    return call<NetworkScanResult>('/api/devices/network/scan', {
      method: 'POST',
      body: JSON.stringify(params || {}),
    });
  },

  reportScanResults(data: {
    devices: DiscoveredNetworkDevice[];
    scannedSubnet?: string;
  }): Promise<{ success: boolean; count: number; devices: DiscoveredNetworkDevice[] }> {
    return call<{ success: boolean; count: number; devices: DiscoveredNetworkDevice[] }>(
      '/api/devices/network/report-scan',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
  },

  pingNetworkDevice(
    ip: string,
    port?: number,
  ): Promise<{ ip: string; port: number; reachable: boolean; latencyMs: number; error?: string }> {
    return call<{ ip: string; port: number; reachable: boolean; latencyMs: number; error?: string }>(
      '/api/devices/network/ping',
      {
        method: 'POST',
        body: JSON.stringify({ ip, port }),
      },
    );
  },

  getMediaStatus(): Promise<{ available: boolean; version?: string; message?: string }> {
    return call<{ available: boolean; version?: string; message?: string }>('/api/media/status');
  },

  extractMedia(url: string): Promise<{
    success: boolean;
    title?: string;
    thumbnail?: string;
    duration?: number;
    source?: string;
    originalUrl?: string;
    formats?: Array<{
      formatId: string;
      ext: string;
      height?: number;
      width?: number;
      fps?: number;
      hasVideo: boolean;
      hasAudio: boolean;
      playableUrl: string;
    }>;
    error?: string;
  }> {
    return call('/api/media/extract', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  testMediaBackend(url: string): Promise<{
    available: boolean;
    version?: string;
    success: boolean;
    title?: string;
    thumbnail?: string;
    duration?: number;
    source?: string;
    originalUrl?: string;
    formats?: Array<{
      formatId: string;
      ext: string;
      height?: number;
      width?: number;
      fps?: number;
      hasVideo: boolean;
      hasAudio: boolean;
      playableUrl: string;
    }>;
    error?: string;
  }> {
    return call('/api/media/test', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  generateEdgeTts(params: {
    text: string;
    voice?: string;
    rate?: string;
    pitch?: string;
    timeoutMs?: number;
  }): Promise<{
    ok: boolean;
    audioUrl: string;
    mimeType?: string;
    model?: string;
  }> {
    return call('/api/tts/edge', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  generateTts(params: {
    text: string;
    model?: string;
    apiKey?: string;
    voice?: string;
    timeoutMs?: number;
  }): Promise<{
    ok: boolean;
    audioUrl: string;
    mimeType?: string;
    model?: string;
  }> {
    return call('/api/tts/generate', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  testTts(params?: {
    apiKey?: string;
    model?: string;
    voice?: string;
  }): Promise<{
    ok: boolean;
    status?: number;
    model?: string;
    error?: string;
    audioUrl?: string;
  }> {
    return call('/api/tts/test', {
      method: 'POST',
      body: JSON.stringify(params || {}),
    });
  },

  async getCatalog(): Promise<{ ok: boolean; data: ApiCatalogItem[]; apis: ApiCatalogItem[] }> {
    const res = await fetch(`${BASE}/api/catalog`);
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const list = (Array.isArray(body)
      ? body
      : Array.isArray(body.data)
      ? body.data
      : Array.isArray(body.apis)
      ? body.apis
      : []) as ApiCatalogItem[];
    return {
      ok: body.ok === true || res.ok,
      data: list,
      apis: list,
    };
  },

  async saveCatalogKey(params: {
    id: string;
    key?: string;
    name?: string;
    envVar?: string;
    description?: string;
    docsUrl?: string;
    baseUrl?: string;
    queryParamName?: string;
    provider?: string;
    isCustom?: boolean;
    noAuth?: boolean;
  }): Promise<{ ok: boolean; message: string; item: ApiCatalogItem; data: ApiCatalogItem }> {
    const res = await fetch(`${BASE}/api/catalog/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errMsg =
        (typeof body.error === 'string' && body.error) ||
        (typeof body.message === 'string' && body.message) ||
        `Failed to save API key (HTTP ${res.status})`;
      throw new Error(errMsg);
    }
    const item = (body.item || body.data || body) as ApiCatalogItem;
    return {
      ok: body.ok === true || res.ok,
      message: (typeof body.message === 'string' ? body.message : 'API key securely saved to catalog.'),
      item,
      data: item,
    };
  },

  deleteCatalogKey(id: string): Promise<{ ok: boolean; message: string }> {
    return call(`/api/catalog/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  testCatalogKey(id: string): Promise<{ ok: boolean; message: string }> {
    return call(`/api/catalog/test/${encodeURIComponent(id)}`, {
      method: 'POST',
    });
  },

  revealCatalogKey(id: string): Promise<{ ok: boolean; key: string }> {
    return call(`/api/catalog/keys/${encodeURIComponent(id)}/reveal`);
  },

  async callCustomApi(apiName: string, query: string): Promise<CustomApiCallResult> {
    const url = BASE + '/api/catalog/custom-call';
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api: apiName, query }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        return {
          ok: false,
          apiName,
          envVar: '',
          urlCalled: '',
          error: (typeof body.error === 'string' && body.error) || (typeof body.message === 'string' && body.message) || `HTTP error ${res.status}`,
        };
      }
      return {
        ok: body.ok === true,
        apiName: (typeof body.apiName === 'string' && body.apiName) || apiName,
        envVar: (typeof body.envVar === 'string' && body.envVar) || '',
        urlCalled: (typeof body.urlCalled === 'string' && body.urlCalled) || '',
        statusCode: typeof body.statusCode === 'number' ? body.statusCode : res.status,
        data: body.data,
        error: typeof body.error === 'string' ? body.error : undefined,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        apiName,
        envVar: '',
        urlCalled: '',
        error: `Failed to invoke custom API: ${msg}`,
      };
    }
  },

  getGlobalSearchConfig(): Promise<{
    ok: boolean;
    mode: 'default' | 'custom';
    customUrl: string;
    hasKey: boolean;
    maskedKey: string;
  }> {
    return call('/api/catalog/search-config');
  },

  saveGlobalSearchConfig(params: {
    mode?: 'default' | 'custom';
    customUrl?: string;
    customKey?: string;
  }): Promise<{
    ok: boolean;
    mode: 'default' | 'custom';
    customUrl: string;
    hasKey: boolean;
    maskedKey: string;
  }> {
    return call('/api/catalog/search-config', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  resetGlobalSearchConfig(): Promise<{
    ok: boolean;
    mode: 'default';
    customUrl: string;
    hasKey: boolean;
    maskedKey: string;
  }> {
    return call('/api/catalog/search-config/reset', {
      method: 'POST',
    });
  },

  testGlobalSearchConfig(params: {
    url?: string;
    key?: string;
  }): Promise<{
    ok: boolean;
    count?: number;
    timeMs?: number;
    error?: string;
  }> {
    return call('/api/catalog/search-config/test', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  getScholarSearchConfig(): Promise<{
    ok: boolean;
    mode: 'default' | 'custom';
    customUrl: string;
    hasKey: boolean;
    maskedKey: string;
    provider: string;
  }> {
    return call('/api/catalog/scholar-config');
  },

  saveScholarSearchConfig(params: {
    mode?: 'default' | 'custom';
    customUrl?: string;
    customKey?: string;
    provider?: string;
  }): Promise<{
    ok: boolean;
    mode: 'default' | 'custom';
    customUrl: string;
    hasKey: boolean;
    maskedKey: string;
    provider: string;
  }> {
    return call('/api/catalog/scholar-config', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  resetScholarSearchConfig(): Promise<{
    ok: boolean;
    mode: 'default';
    customUrl: string;
    hasKey: boolean;
    maskedKey: string;
    provider: string;
  }> {
    return call('/api/catalog/scholar-config/reset', {
      method: 'POST',
    });
  },

  testScholarSearchConfig(params: {
    url?: string;
    key?: string;
    provider?: string;
  }): Promise<{
    ok: boolean;
    message?: string;
    error?: string;
  }> {
    return call('/api/catalog/scholar-config/test', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async searchScholar(
    query: string,
    provider?: string,
    scholarConfigs?: Array<{
      provider: 'openalex' | 'semanticscholar' | 'nasaads' | 'arxiv';
      apiKey: string;
      baseUrl: string;
    }>,
  ): Promise<{
    ok: boolean;
    papers: ScholarPaper[];
    error?: string;
    warnings?: string[];
  }> {
    try {
      const configsToSend =
        scholarConfigs ??
        (typeof window !== 'undefined' ? storage.getScholarApiConfigs() : undefined);
      const res = await fetch(`${BASE}/api/scholar/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: query,
          query,
          provider,
          scholarConfigs: configsToSend && configsToSend.length > 0 ? configsToSend : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok && !data.error) {
        return {
          ok: false,
          papers: [],
          error: typeof data.message === 'string' ? data.message : `Scholar API search failed (HTTP ${res.status})`,
        };
      }
      return {
        ok: data.ok === true,
        papers: Array.isArray(data.papers) ? (data.papers as ScholarPaper[]) : [],
        error: typeof data.error === 'string' ? data.error : undefined,
        warnings: Array.isArray(data.warnings) ? (data.warnings as string[]) : undefined,
      };
    } catch (err: unknown) {
      return {
        ok: false,
        papers: [],
        error: err instanceof Error ? err.message : 'Scholar search request failed',
      };
    }
  },

  listAutomationSchedules(): Promise<PublicAutomationSchedule[]> {
    return call<PublicAutomationSchedule[]>('/api/automation/schedules', {
      headers: automationAdminHeaders(),
    });
  },

  createAutomationSchedule(input: CreateAutomationScheduleInput): Promise<PublicAutomationSchedule> {
    return call<PublicAutomationSchedule>('/api/automation/schedules', {
      method: 'POST',
      headers: automationAdminHeaders(),
      body: JSON.stringify(input),
    });
  },

  updateAutomationSchedule(
    id: string,
    input: Partial<CreateAutomationScheduleInput>,
  ): Promise<PublicAutomationSchedule> {
    return call<PublicAutomationSchedule>(`/api/automation/schedules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: automationAdminHeaders(),
      body: JSON.stringify(input),
    });
  },

  deleteAutomationSchedule(id: string): Promise<{ deleted: boolean }> {
    return call<{ deleted: boolean }>(`/api/automation/schedules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: automationAdminHeaders(),
    });
  },

  runAutomationSchedule(
    id: string,
    variables?: Record<string, string>,
  ): Promise<{ accepted: boolean; message: string }> {
    return call<{ accepted: boolean; message: string }>(
      `/api/automation/schedules/${encodeURIComponent(id)}/run`,
      {
        method: 'POST',
        headers: automationAdminHeaders(),
        body: JSON.stringify(variables ? { variables } : {}),
      },
    );
  },

  getIntegrationStatus(): Promise<IntegrationStatus> {
    return call<IntegrationStatus>('/api/integrations/status');
  },

  getEmailConfig(): Promise<EmailConfig> {
    return call<EmailConfig>('/api/integrations/email-config');
  },

  saveEmailConfig(from: string): Promise<EmailConfig> {
    return call<EmailConfig>('/api/integrations/email-config', {
      method: 'POST',
      body: JSON.stringify({ from }),
    });
  },

  sendEmail(to: string, subject: string, body: string): Promise<EmailSendResult> {
    return call<EmailSendResult>('/api/integrations/email', {
      method: 'POST',
      body: JSON.stringify({ to, subject, body }),
    });
  },

  extractDocumentUrl(url: string): Promise<DocumentExtractionResult> {
    return call<DocumentExtractionResult>('/api/documents/extract-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },
};

