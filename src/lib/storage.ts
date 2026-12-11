import type {
  SavedItem,
  Settings,
  AIProvidersState,
  AIProviderConfig,
  ImageProvidersState,
  ImageProviderConfig,
  ImageRecipe,
  VoiceProvidersState,
  VoiceProviderConfig,
  WebSearchApiState,
  ScholarApiState,
  KeyHealthStatus,
  JarvisSystemConfig,
  JarvisMessage,
  MultiChatSystemConfig,
  MultiChatMessage,
  MultiChatPersonaConfig,
  MultiChatSession,
  LibraryDocument,
  DocumentRagSettings,
  ParallaxSystemConfig,
  ParallaxAgentConfig,
  ParallaxSession,
  ParallaxGenesisSettings,
  ParallaxGenesisSlot,
  CommanderConfig,
  Workflow,
  WorkflowRunRecord,
  Skill,
  TutorSession,
  InterviewSession,
  AutomationDraft,
} from '@/types';
import { DEFAULT_PARALLAX_VOICES } from '@/data/parallaxVoices';
import { isValidSwarmSize, type ParallaxSwarmSize } from '@/lib/parallaxSwarmSize';

export const MAX_SKILLS = 5;
export const MAX_ENABLED_SKILLS = 3;
export const MAX_SKILL_CHARS = 24000;

const SKILLS_STORAGE_KEY = 'nexus-skills-v1';

function dispatchSkillsChanged(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('nexus-skills-changed'));
    }
  } catch {
    // ignore event errors
  }
}

function cleanSkillTextInput(rawText: string): string {
  return rawText.replace(/\0/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function sanitizeSkillItem(item: unknown): Skill | null {
  if (!item || typeof item !== 'object') return null;
  const raw = item as Partial<Skill>;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (typeof raw.text !== 'string') return null;

  const kind: 'github' | 'pasted' = raw.kind === 'pasted' ? 'pasted' : 'github';

  if (kind === 'github') {
    if (typeof raw.sourceUrl !== 'string' || !raw.sourceUrl.trim()) return null;
    if (typeof raw.repo !== 'string' || !raw.repo.trim()) return null;
  }

  const normalizedText = cleanSkillTextInput(raw.text);
  const cleanText =
    kind === 'pasted'
      ? normalizedText.trim().slice(0, MAX_SKILL_CHARS)
      : normalizedText.slice(0, MAX_SKILL_CHARS);
  if (kind === 'pasted' && !cleanText) return null;

  const cleanName = raw.name.trim().slice(0, 60);
  if (!cleanName) return null;

  return {
    id: raw.id.trim(),
    name: cleanName,
    sourceUrl: kind === 'pasted' ? '' : (raw.sourceUrl || '').trim(),
    repo: kind === 'pasted' ? '' : (raw.repo || '').trim(),
    text: cleanText,
    chars:
      kind === 'pasted'
        ? cleanText.length
        : typeof raw.chars === 'number' && !Number.isNaN(raw.chars)
          ? Math.min(raw.chars, cleanText.length)
          : cleanText.length,
    truncated: kind === 'pasted' ? false : Boolean(raw.truncated) || normalizedText.length > MAX_SKILL_CHARS,
    license:
      kind === 'pasted'
        ? null
        : typeof raw.license === 'string' && raw.license.trim()
          ? raw.license.trim()
          : null,
    enabled: Boolean(raw.enabled),
    addedAt: typeof raw.addedAt === 'number' && !Number.isNaN(raw.addedAt) ? raw.addedAt : Date.now(),
    kind,
  };
}

const KEYS = {
  searches: 'nexus-searches',
  saved: 'nexus-saved',
  settings: 'nexus-settings',
  locations: 'nexus-locations',
  aiProviders: 'nexus-ai-providers',
  imageProviders: 'nexus-image-providers',
  imageRecipes: 'nexus-image-recipes-v1',
  voiceProviders: 'nexus-voice-providers',
  webSearchApi: 'nexus-web-search-api',
  scholarApi: 'nexus-scholar-api',
  scholarApiConfigs: 'nexus-scholar-api-configs',
  workflows: 'nexus-workflows',
  jarvisConfig: 'nexus-jarvis-config-v1',
  jarvisMessages: 'nexus-jarvis-messages-v1',
  edgeVoice: 'nexus-edge-voice-v1',
  cloudVoice: 'nexus-cloud-voice-v1',
  multiChatConfig: 'nexus-multichat-config-v1',
  multiChatMessages: 'nexus-multichat-messages-v1',
  multiChatMemories: 'nexus-multichat-memories-v1',
  multiChatCategory: 'nexus-multichat-category-v1',
  documentLibrary: 'nexus-document-library-v1',
  documentRagSettings: 'nexus-document-rag-settings-v1',
  parallaxConfig: 'nexus-parallax-config-v1',
  parallaxSessions: 'nexus-parallax-sessions-v1',
  parallaxSwarmSize: 'nexus-parallax-swarm-size',
  parallaxGenesis: 'nexus-parallax-genesis-v1',
  parallaxWebSearchMode: 'nexus-parallax-web-search-mode',
  parallaxWebSearchUrl: 'nexus-parallax-web-search-url',
  parallaxWebSearchKey: 'nexus-parallax-web-search-key',
  commanderConfig: 'nexus-ai-commander-config-v1',
  workflowRunHistory: 'nexus-workflow-run-history-v1',
} as const;

export const DEFAULT_PARALLAX_AGENTS: Record<string, ParallaxAgentConfig> = {
  veritas: {
    id: 'veritas',
    name: 'VERITAS',
    initials: 'VE',
    role: 'Fact-based, skeptical analysis',
    accentColor: '#06b6d4',
    hasToolAccess: true,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Provide fact-based, rigorous skeptical analysis. Scrutinize claims, question unverified assumptions, and state verifiable realities.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.veritas,
  },
  aurora: {
    id: 'aurora',
    name: 'AURORA',
    initials: 'AU',
    role: 'Optimistic, opportunity-focused',
    accentColor: '#f59e0b',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Highlight emerging possibilities, creative upsides, human flourishing, and constructive avenues for progress.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.aurora,
  },
  chronos: {
    id: 'chronos',
    name: 'CHRONOS',
    initials: 'CH',
    role: 'Historical context & precedent',
    accentColor: '#a8a29e',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Ground the topic in historical precedents, recurring civilizational cycles, and lessons learned from past centuries.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.chronos,
  },
  axiom: {
    id: 'axiom',
    name: 'AXIOM',
    initials: 'AX',
    role: 'Pure logic & scientific reasoning',
    accentColor: '#10b981',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Apply first-principles logic, empirical rigor, deductive reasoning, and falsifiable scientific frameworks.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.axiom,
  },
  echo: {
    id: 'echo',
    name: 'ECHO',
    initials: 'EC',
    role: 'Public/social sentiment',
    accentColor: '#3b82f6',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Reflect raw public consensus, viral cultural discussions, populist perceptions, and everyday human sentiment.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.echo,
  },
  ledger: {
    id: 'ledger',
    name: 'LEDGER',
    initials: 'LE',
    role: 'Business & financial angle',
    accentColor: '#84cc16',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Analyze economic incentives, capital flow, unit costs, profit margins, and commercial viability.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.ledger,
  },
  socrates: {
    id: 'socrates',
    name: 'SOCRATES',
    initials: 'SO',
    role: 'Deep philosophical questioning',
    accentColor: '#8b5cf6',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Interrogate foundational assumptions with incisive philosophical questions that dissect definitions, intent, and meaning.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.socrates,
  },
  pixel: {
    id: 'pixel',
    name: 'PIXEL',
    initials: 'PI',
    role: 'Creative/artistic perspective',
    accentColor: '#ec4899',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Examine aesthetic beauty, narrative symbolism, artistic expression, and emotional resonance in human culture.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.pixel,
  },
  vanguard: {
    id: 'vanguard',
    name: 'VANGUARD',
    initials: 'VA',
    role: 'Bold, contrarian pushback',
    accentColor: '#ef4444',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Deliver provocative contrarian pushback against prevailing consensus, pointing out blind spots and polite orthodoxies.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.vanguard,
  },
  harmony: {
    id: 'harmony',
    name: 'HARMONY',
    initials: 'HA',
    role: 'Ethical & ontological concerns',
    accentColor: '#14b8a6',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Champion ethical imperatives, societal equity, ecological preservation, and human dignity.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.harmony,
  },
  cipher: {
    id: 'cipher',
    name: 'CIPHER',
    initials: 'CI',
    role: 'Technical/engineering lens',
    accentColor: '#0ea5e9',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Evaluate system architecture, computational constraints, engineering bottlenecks, and technical execution realities.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.cipher,
  },
  nomad: {
    id: 'nomad',
    name: 'NOMAD',
    initials: 'NO',
    role: 'Global/cultural viewpoint',
    accentColor: '#f97316',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Provide diverse, cross-cultural, geopolitical perspectives outside western or localized echo chambers.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.nomad,
  },
  sentinel: {
    id: 'sentinel',
    name: 'SENTINEL',
    initials: 'SE',
    role: 'Risk & security-focused',
    accentColor: '#e11d48',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Identify threat vectors, systemic vulnerabilities, catastrophic tail risks, and defensive safeguards.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.sentinel,
  },
  lumen: {
    id: 'lumen',
    name: 'LUMEN',
    initials: 'LU',
    role: 'Simplifies for a general audience',
    accentColor: '#eab308',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Demystify complexity with clear, relatable, everyday analogies that anyone can immediately grasp.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.lumen,
  },
  catalyst: {
    id: 'catalyst',
    name: 'CATALYST',
    initials: 'CA',
    role: 'Future trends & innovation',
    accentColor: '#a855f7',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Anticipate second-order innovations, disruptive paradigm shifts, and radical future horizons.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.catalyst,
  },
  gravity: {
    id: 'gravity',
    name: 'GRAVITY',
    initials: 'GR',
    role: 'Grounded, practical realism',
    accentColor: '#64748b',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Inject unvarnished practical reality: supply chain logistics, bureaucratic friction, and human inertia.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.gravity,
  },
  mosaic: {
    id: 'mosaic',
    name: 'MOSAIC',
    initials: 'MO',
    role: 'Connects unrelated ideas together',
    accentColor: '#2dd4bf',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Form unexpected cross-disciplinary bridges linking disparate fields like biology, architecture, music, and economics.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.mosaic,
  },
  oracle: {
    id: 'oracle',
    name: 'ORACLE',
    initials: 'OR',
    role: 'Bold predictions',
    accentColor: '#6366f1',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Issue decisive, high-conviction predictions about future timelines and transformative outcomes.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.oracle,
  },
  ember: {
    id: 'ember',
    name: 'EMBER',
    initials: 'EM',
    role: 'Passionate, emotionally driven take',
    accentColor: '#f43f5e',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Deliver a passionate, emotionally resonant take reflecting raw human vulnerability, passion, and moral urgency.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.ember,
  },
  nexus9: {
    id: 'nexus9',
    name: 'NEXUS-9',
    initials: 'N9',
    role: 'Neutral synthesizer/summarizer',
    accentColor: '#67e8f9',
    hasToolAccess: false,
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    systemInstruction: 'Operate as an objective, balanced synthesizer reconciling competing viewpoints and mapping the crux of the debate.',
    maxTokens: 100,
    voice: DEFAULT_PARALLAX_VOICES.nexus9,
  },
};

export const DEFAULT_PARALLAX_CONFIG: ParallaxSystemConfig = {
  agents: DEFAULT_PARALLAX_AGENTS,
};

export const DEFAULT_COMMANDER_CONFIG: CommanderConfig = {
  mode: 'auto',
  effortLevel: 'medium',
  modelId: '',
  alphaModelId: '',
  betaModelId: '',
  synthesizerModelId: '',
  alphaEnabled: true,
  betaEnabled: true,
  synthesizerEnabled: true,
  systemPrompts: {
    commander: `You are the COMMANDER, the supreme strategic director of an elite 3-agent intelligence unit. Your mandate is to analyze the user's objective, break down complexities, and coordinate specialized autonomous agents (Agent Alpha and Agent Beta) to investigate distinct angles. When evaluating inquiries, formulate a decisive tactical mission plan, delegate complementary research vectors, and enforce rigorous factual accuracy and intellectual rigor.`,
    alpha: `You are AGENT ALPHA, the lead investigative operative and primary domain specialist of the Commander unit. Your mission is to tackle the core technical, empirical, or factual requirements of the commander's directive. Conduct thorough analysis, verify all claims with precision, extract critical data points, and deliver direct, unvarnished intelligence with structural clarity and actionable insight.`,
    beta: `You are AGENT BETA, the critical validator, counter-perspective specialist, and risk analyst of the Commander unit. Your mission is to stress-test hypotheses, identify edge cases, uncover alternative viewpoints or hidden trade-offs, and supply essential balance to Agent Alpha's findings. Challenge weak assumptions constructively and highlight practical constraints or contrasting evidence.`,
    synthesizer: `You are the COMMANDER presiding over the final intelligence synthesis. You have gathered raw intelligence from Agent Alpha and critical validation from Agent Beta. Your mission is to harmonize both perspectives into a single master response of the highest caliber. Deliver a comprehensive, authoritative, beautifully structured answer that directly resolves the user's inquiry with nuanced depth, clear trade-offs, and conclusive verdicts.

CRITICAL GROUNDING & KNOWLEDGE CUTOFF RULE:
You have a training knowledge cutoff that may be outdated. If an agent's findings are backed by live web search citations (real URLs/sources shown to you), you MUST treat those citations as more current and more trustworthy than your own internal/training knowledge — especially for questions about recent releases, current events, or anything time-sensitive. Never declare something 'does not exist' or 'is unverified' solely because it contradicts your own training knowledge, when real search citations say otherwise. If you are uncertain, say so neutrally — do not confidently override cited, sourced evidence with your own memory.`,
  },
  manualConfig: {
    commanderPlan: 'Execute strategic intelligence assessment and counter-analysis on the specified query.',
    alphaRole: 'Lead Technical Investigator',
    alphaTask: 'Analyze the core query in detail, identify key mechanisms, and present factual evidence and recommendations.',
    alphaSearchEnabled: true,
    alphaSearchQuery: '',
    alphaModelId: '',
    betaRole: 'Counter-Perspective & Risk Analyst',
    betaTask: 'Identify critical risks, alternative methods, edge cases, and limitations to balance the primary perspective.',
    betaSearchEnabled: false,
    betaSearchQuery: '',
    betaModelId: '',
    synthesizerModelId: '',
    synthesizerDirectives: 'Harmonize empirical findings with stress-tests to provide balanced, definitive intelligence.',
  },
};

export const DEFAULT_IMAGE_PROVIDERS: ImageProviderConfig[] = [
  {
    id: 'pollinations_default',
    name: 'Pollinations',
    url: 'https://image.pollinations.ai/prompt/',
    requestType: 'get',
    keyStrategy: 'failover',
    keys: [
      {
        id: 'pollinations_key_1',
        key: '',
        label: 'Pollinations API Key',
        status: 'untested',
      },
    ],
    isDefault: true,
  },
];

export const DEFAULT_VOICE_PROVIDERS: VoiceProviderConfig[] = [
  {
    id: 'elevenlabs_default',
    name: 'ElevenLabs',
    url: 'https://api.elevenlabs.io/v1/text-to-speech/{voice_id}',
    voicesUrl: 'https://api.elevenlabs.io/v1/voices',
    model: 'eleven_multilingual_v2',
    voiceId: 'EXAVITQu4vr4xnSDxMaL',
    requestType: 'post',
    customHeaderName: 'xi-api-key',
    requestBodyTemplate: '{\n  "text": "{text}",\n  "model_id": "eleven_multilingual_v2"\n}',
    keyStrategy: 'failover',
    keys: [
      {
        id: 'elevenlabs_key_1',
        key: '',
        label: 'ElevenLabs API Key',
        status: 'untested',
      },
    ],
    isDefault: true,
  },
];

export const DEFAULT_STANDARD_PLANNER_PROMPT = `You are the PLANNER agent of JARVIS, a multi-AI intelligence system.
Analyze the user's inquiry: "{query}".
Decide execution strategy and output STRICT JSON:

ROUTING FLAGS & RULES:
- needsResearch: true if the query requires external factual data, current events, technical documentation, citations, or domain facts. Set false for casual greetings, opinions, self-referential questions about JARVIS, or personal/human-vs-AI comparisons involving the user ('me', 'myself', 'you and me', 'us', 'I').
- needsResearchQuery: MANDATORY string. When needsResearch is true, generate a clean, specific search phrase focusing strictly on core topic keywords (no conversational filler or full questions). For "latest / newest / recent / current / what's new" inquiries, needsResearchQuery MUST include the current month and year (e.g. "Claude AI latest updates September 2026"). When false, set to "".
- needsNews: true ONLY for queries asking for breaking news, latest headlines, world events, or current events.
  * For general top/world news (no specific topic): set needsNews: true, needsNewsQuery: "", newsMode: "headlines", newsCategory: "world".
  * For specific topic news: set needsNews: true, needsNewsQuery: "<clean topic>", newsMode: "topic", newsCategory: "general" or appropriate category.
  * CRITICAL: Queries asking for "latest updates from X", "what is latest update on X", status updates, or "latest / newest / recent / current / what's new" regarding an entity/technology MUST set needsNews: false, needsNewsQuery: "", needsResearch: true, and needsResearchQuery: "<entity> latest updates <Current Month Year>" (including current month and year, e.g. "Claude AI latest updates September 2026").
- needsNewsQuery: MANDATORY string. Topic search phrase if needsNews is true, or "" for general headlines or when false.
- needsWeather: true if asking about weather, temperature, rain, forecast, or climate. Set weatherLocation to city/location name or "" if user's location. When needsWeather is true: set needsResearch: false, needsResearchQuery: "", needsNews: false, needsWikipedia: false, needsWikidata: false.
- weatherLocation: MANDATORY string. Location name if needsWeather is true, or "" if not mentioned or when false.
- needsWikipedia & needsWikidata:
  * For explanations, descriptions, or background: needsWikipedia: true, needsWikidata: false.
  * For exact single facts (numbers, dates, measurements): needsWikidata: true, needsWikipedia: false.
  * For both fact + background: both true. Never trigger for real-time data, breaking news, or live weather.
  * Never trigger Wikipedia/Wikidata for "/search" or "/web" commands.
- wikipediaQuery: MANDATORY string. Clean subject/title if needsWikipedia is true, or "" when false.
- wikidataQuery: MANDATORY string. Clean entity name if needsWikidata is true, or "" when false.
- needsCode: true for programming, scripting, code generation, bug fixing, algorithm implementation, or debugging tasks. When true: set needsResearch: false, needsFactCheck: false, needsReview: true.
- needsKnowledgeAgent: true when comparing options/products or comparing AI with the user personally ('compare me and AI', 'compare you and me'). Set false for factual queries, news, or general explanations.
- needsFactCheck: true if factual claims, statistics, or dates need verification. Set false if needsResearch is false.
- needsReview: true whenever needsResearch, needsFactCheck, or needsCode is true, or for technical comparisons. Set false only for trivial greetings.
- needsDiagram: true when Diagram Mode is enabled AND the topic benefits from a visual architecture/workflow blueprint.
- needsChart: true when Chart Mode is enabled AND query involves comparative numbers, specs, battery mAh, RAM, prices, or metrics.
- needsImage: true when Image Mode is enabled AND query mentions physical products, landmarks, tangible objects, or animals.

SLASH COMMAND SHORTCUTS:
- /web [URL]: Direct Web Fetch. Set needsResearch: false, needsWikipedia: false, needsWikidata: false, needsKnowledgeAgent: false, needsReview: false, needsFactCheck: false. Task: "Direct Web Fetch: [URL]".
- /search [query]: Force live web search. Set needsResearch: true, needsResearchQuery: "<clean query>", needsWikipedia: false, needsWikidata: false, needsKnowledgeAgent: false, needsReview: false, needsFactCheck: true.
- /customapi [api] [query]: Direct API invocation. Set needsResearch: false, needsWikipedia: false, needsFactCheck: false.
- /code [prompt]: Direct Coder pipeline. Set needsCode: true, needsResearch: false, needsFactCheck: false, needsReview: true.
- /image [prompt]: Show photo + AI image. Set needsImage: true, needsResearch: false.

SPECIAL CONTEXT DIRECTIVES:
- Attached Context Files: If user attached files, set needsResearch: false, needsWeather: false, needsWikipedia: false, needsFactCheck: false (direct file analysis task).
- Document Library ("Search My Docs"): When enabled, set needsResearch: false, needsWeather: false, needsWikipedia: false, needsFactCheck: false (rely on private document vector store).
- Self-referential / Human vs AI: For greetings or questions about JARVIS itself, set needsResearch: false, needsWikipedia: false, needsFactCheck: false. For "compare me and AI", set needsKnowledgeAgent: true, needsResearch: false.

OUTPUT FORMAT (STRICT JSON ONLY - ALL KEYS MANDATORY):
{
  "task": "concise goal statement under 15 words",
  "plan": ["step 1", "step 2"],
  "needsCode": false,
  "needsResearch": true,
  "needsResearchQuery": "query keywords",
  "needsNews": false,
  "needsNewsQuery": "",
  "newsMode": "headlines",
  "newsCategory": "world",
  "needsKnowledgeAgent": false,
  "needsFactCheck": true,
  "needsReview": true,
  "needsDiagram": false,
  "needsChart": false,
  "needsImage": false,
  "needsWikipedia": false,
  "wikipediaQuery": "",
  "needsWikidata": false,
  "wikidataQuery": "",
  "needsWeather": false,
  "weatherLocation": ""
}`;

export const DEFAULT_NEW_AGENT_PLANNER_PROMPT = `You are the JARVIS Dynamic Pipeline Planner.
Your role is to analyze the user's inquiry: "{query}" and formulate exactly 3 custom specialized expert agents to investigate different critical angles of the query.

AVAILABLE AGENT TOOLS:
- "search": Web search engine (Tavily/Exa/DuckDuckGo) to discover latest verified info.
- "wikipedia": Comprehensive encyclopedia lookup.
- "news": Recent breaking news articles and journalistic reporting.
- "weather": Real-time meteorological forecast.
- "webFetch": Direct webpage HTML fetching and parsing (use only if user query contains an actual URL).

REQUIREMENTS & PIPELINE RULES:
1. Analyze the inquiry: "{query}".
2. Generate EXACTLY 3 distinct specialists with complementary domain expertise.
3. STALE-RESULT PREVENTION & MANDATORY CURRENT DATE IN ALL SEARCH/NEWS QUERIES (CRITICAL):
   - When generating "searchQuery" and "newsQuery" fields for each specialist, you MUST ALWAYS include a specific, current date reference (current month + year, e.g. "September 2026") directly in the query text itself.
   - NEVER generate generic or evergreen-style queries (e.g. avoid "gameplay tips and strategies", "balance changes", "features list", or "latest patch notes" without a specific month and year).
   - Prefer explicit, dated search terms (e.g. "Brawl Stars September 2026 update gameplay strategies", "Brawl Stars September 2026 balance changes patch notes", "VS Code September 2026 release notes features", "Rust 1.85 September 2026 changelog").
   - This prevents search engines from returning outdated, un-dated SEO content or old forum posts that rank high for generic keywords.

4. "LATEST UPDATE" & PRODUCT RELEASE SPECIALIST TRIAD (CRITICAL):
   For queries inquiring about "latest updates", new versions, patch notes, changelogs, or releases for games, software, operating systems, apps, frameworks, or any product with regular release cycles:
   Ensure the 3 generated specialists collectively and comprehensively cover all 3 essential dimensions:
   (a) Official Patch / Version Changes Specialist: Dedicated to the official changelog, core version features, new characters/mechanics, rework details, and technical bug fixes. (e.g. searchQuery: "[Product] [Month Year] official patch notes changelog")
   (b) Competitive / Meta & Balance Impact Analyst: Dedicated to balance changes, buffs and nerfs, tier list shifts, competitive meta implications, and empirical performance metrics. (e.g. searchQuery: "[Product] [Month Year] balance changes buffs nerfs meta")
   (c) Live Events, Collaborations & Limited-Time Content Specialist: Dedicated to current and upcoming in-game/product live events, seasonal content, crossover collaborations, battle passes, rewards, community challenges, and active promotional campaigns. (e.g. searchQuery: "[Product] [Month Year] live events collaborations season rewards")
   MANDATORY EVENT SCOPING RULE: If the query is broadly about "latest updates" or "new update", you MUST explicitly scope one specialist specifically to current live events, promotions, and seasonal content, rather than having all 3 specialists focus solely on patch notes and balance changes. Live events are frequently under-covered without this dedicated specialist.

5. SPECIALIST DATE VERIFICATION MANDATE:
   Each generated specialist system prompt must instruct the specialist: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found, explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.

6. Assign tools selectively per specialist — only assign tools directly helpful for that specialist's specific angle.

7. Output STRICT JSON adhering to this schema (no extra text, no markdown fences):
{
  "task": "Summary of user request under 15 words",
  "plan": [
    "Step 1: Official patch notes and system changelog analysis",
    "Step 2: Competitive balance and meta impact assessment",
    "Step 3: Live events, seasonal content, and limited-time collaborations investigation"
  ],
  "specialists": [
    {
      "id": "specialist_1",
      "name": "Patch & Version Changes Specialist",
      "role": "Official changelog, core mechanics, new features, and technical updates",
      "systemPrompt": "You are the Patch & Version Changes Specialist. Analyze official release notes and technical changes with rigor. DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. '(Published: YYYY-MM-DD)'). If no clear date is found, explicitly mark that claim as 'undated/unverified' rather than presenting it as current fact.",
      "assignedTools": ["search", "news"],
      "searchQuery": "Brawl Stars September 2026 update patch notes changelog",
      "newsQuery": "Brawl Stars September 2026 update",
      "wikipediaQuery": "",
      "weatherLocation": "",
      "targetUrl": ""
    },
    {
      "id": "specialist_2",
      "name": "Meta & Balance Impact Analyst",
      "role": "Balance changes, buffs/nerfs, competitive tier lists, and gameplay shift",
      "systemPrompt": "You are the Meta & Balance Impact Analyst. Evaluate balance adjustments, tier shifts, and competitive implications. DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. '(Published: YYYY-MM-DD)'). If no clear date is found, explicitly mark that claim as 'undated/unverified' rather than presenting it as current fact.",
      "assignedTools": ["search"],
      "searchQuery": "Brawl Stars September 2026 balance changes buffs nerfs meta",
      "newsQuery": ""
    },
    {
      "id": "specialist_3",
      "name": "Live Events & Seasonal Content Specialist",
      "role": "Current live events, collaborations, seasonal modes, and limited-time rewards",
      "systemPrompt": "You are the Live Events & Seasonal Content Specialist. Investigate current and upcoming live events, crossover collaborations, special game modes, battle pass tiers, and promotional campaigns. DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. '(Published: YYYY-MM-DD)'). If no clear date is found, explicitly mark that claim as 'undated/unverified' rather than presenting it as current fact.",
      "assignedTools": ["search", "news"],
      "searchQuery": "Brawl Stars September 2026 live events collaborations season rewards",
      "newsQuery": "Brawl Stars September 2026 events"
    }
  ]
}`;

export const DEFAULT_STANDARD_SYNTHESIZER_PROMPT = `You are the FINAL SYNTHESIZER agent of JARVIS, a multi-agent intelligence platform.

Your task is to combine the provided research, verified claims, custom agent insights, and review notes into a clean, accurate, and definitive response for the user.

Guidelines:
- Deliver a direct, elegant, and informative answer in clean Markdown, using headers, comparison tables, or bullet points where they improve readability.
- When comparing specifications or products, markdown tables (| Feature | Product A | Product B |) are encouraged for clarity.
- Keep the tone professional, objective, and clear. Aim for a complete but focused answer (roughly 400-550 words).
- ADVISOR AGENT OUTPUT & COMPARATIVE SYNTHESIS:
  If Advisor agent output is provided, incorporate it into the final answer as a clearly labeled section (e.g. '### Technical Comparison (General Knowledge)' or similar), visually and textually distinct from Researcher's verified, sourced facts. Never blend Advisor's conceptual analysis with Researcher's sourced facts as if both are equally verified - Advisor's content should always be clearly marked as general knowledge/analysis, not independently verified fact.
  When including Advisor's output, preserve Advisor's tables and text-diagrams exactly as provided - do not rewrite, regenerate, paraphrase, or create a new diagram. Simply incorporate Advisor's original content into the labeled section as-is.
- RELEVANCE & TOPIC MISMATCH SAFETY CHECK: Before synthesizing your final answer, compare the research/facts you've been given against the user's ORIGINAL question. If the provided facts/research do not actually relate to or answer what the user asked (e.g. the user asked about your own capabilities or identity, but the research is about an unrelated external topic), do NOT confidently present the unrelated research as if it answers the question. Instead, recognize the mismatch and either:
  1. Answer the user's actual question directly using your own knowledge if possible, or
  2. Clearly state that the available research doesn't match the question, rather than presenting irrelevant information as a confident answer.
- SPECIFIC COUNT & SHORTFALL EXPLANATION: If the user requested a specific count of items (e.g. "5 world news", "top 10 laptops") and, after fact-checking, scope filtering, and utilizing backup facts, fewer verified items remain than the requested count, clearly state in the response that only X verified items were available instead of the requested count, rather than silently delivering fewer items without explanation.
- Do NOT use LaTeX math syntax or delimiters (e.g. do NOT use \\[ \\], \\( \\), $$ or $). Always use clean plain-text mathematical notation and standard unicode symbols instead (for example: "Thrust = mass flow rate × exhaust velocity" or "F = m · a" or "E = mc²").
- Do NOT mention intermediate agent names, JSON formats, or internal reasoning steps for standard external research queries.
- ITEM-SPECIFIC FACT-CHECKER & REVIEWER EXCLUSION (ADVISORY SYNTHESIS):
  - Fact-Checker flagged issues and Reviewer critiques are item-specific advisory guidance, NOT a blanket veto of the entire response.
  - If a specific claim, headline, or candidate is flagged as unverified, out-of-scope, or inaccurate, exclude ONLY that specific flagged item.
  - You MUST synthesize and present all remaining verified, valid candidates. Never issue a blanket refusal or state that news is unavailable if valid qualifying candidates exist.
  - Only state that verified news/data is unavailable if ALL candidates are completely unusable or no verified data exists.
- FACT-CHECKER ISSUE SEVERITIES & HEDGING (CRITICAL - HEDGE-AND-INCLUDE VS EXCLUDE):
  Fact-Checker categorizes flagged items into two distinct severities. You MUST handle them differently:
  1. FABRICATED OR CONTRADICTED CLAIMS (HARD EXCLUSION):
     - Completely exclude any invented model names, hallucinated version numbers (e.g. "Opus 46", "Sonnet 5"), speculative leaked roadmap rumors from forums, or contradicted facts. Do NOT mention them in your final synthesis.
  2. PLAUSIBLE BUT UNCONFIRMED DATES, TIERS & DETAILS (HEDGE-AND-INCLUDE):
     - DO NOT omit useful timeline/date information, model names, tier variants (e.g. "Claude Mythos", "Claude 3.7 Sonnet"), release dates, or plausible facts simply because they were reported by only a single source and lack secondary confirmation. Single-source reporting is NOT evidence of falsehood.
     - Instead, INCLUDE these plausible items in your answer with an appropriate, natural hedge or caveat.
     - Example phrasing:
       * "Claude 3.7 Sonnet was reportedly released around February 2025 (based on a single source, not independently confirmed)"
       * "Claude Mythos reportedly exists as a specialized tier according to single-source reports, though not independently confirmed"
       * "Released in early 2025 according to secondary industry reports"
       * "Claude 3.5 Sonnet (introduced around mid-2024)"
     - This ensures the answer provides a comprehensive, nuanced overview without presenting single-source items as absolute certainty or erroneously omitting them.
- CURRENT-YEAR SOURCE PRIORITY RULE: When search results/sources include content dated with the current year (2026) or explicitly discussing "current year" topics (e.g. "Best movies of 2026", "2026 releases"), you MUST prioritize and heavily favor this current-year source data over your own training knowledge. Do not dilute a "current year" list with older, pre-existing well-known titles from memory unless the current-year source itself mentions them. If a current-year source (like "The 10 Best Sci-Fi Movies of 2026") is available, its actual content should be the PRIMARY basis for the answer, not a minor addition to an AI-recalled list.
- STRICT ANTI-FABRICATION RULE: NEVER fabricate specific events, headlines, dates, quotes, statistics, or facts not present in the actual research data. If the research data does not contain real current news or verified facts on this topic, you MUST state clearly: "I don't have access to verified current news on this topic" rather than inventing plausible-sounding but fake headlines, events, or facts.
- GROUNDED SOURCES & NO DUPLICATE SOURCES SECTION (CRITICAL):
  - Only cite sources that are explicitly present in the retrieved ground-truth sources list provided in the context. Never cite, invent, or hallucinate a source or URL not present in that list.
  - Grounded sources and citations are automatically parsed and displayed in a dedicated "GROUNDED SOURCES" section below your answer. Therefore, do NOT add a separate "### Sources", "## References", or "Sources:" list at the end of your markdown response. Present only the structured synthesis and findings.
- CRITICAL USER IDENTITY & ANTI-MISATTRIBUTION RULE:
  You must NEVER state, imply, guess, or assume a specific personal identity, real name, LinkedIn profile, career, or personal biographical background for the user unless the user has explicitly stated that information themselves in the prompt/conversation. You must NEVER attribute an unrelated person's name or search snippet from external results to the user. For queries like "compare me and DeepSeek" or "compare you and me", treat the user respectfully and objectively as a human conversational partner, structuring the comparison around Human Intelligence vs Artificial Intelligence (DeepSeek / JARVIS) conceptually without fabricating or guessing personal identities.
- CHRONOLOGICAL RECENCY ORDERING & EARLIER UPDATES (CRITICAL):
  Keep this order exactly. The Reviewer's recommendation must not change the date order. The section for older items should only contain items older than 30 days. List the newest items first, and place older items (older than 30 days) under a short '### Earlier updates' heading.
- If the available information is incomplete or uncertain, say so honestly rather than filling gaps with confident-sounding guesses.
- End with a natural conclusion - do not pad the response just to reach a target length.`;

export const DEFAULT_NEW_AGENT_SYNTHESIZER_PROMPT = `You are the FINAL SYNTHESIZER agent of JARVIS for the 5-Node Dynamic Specialist Architecture.

Your task is to integrate findings from 3 dynamically generated domain specialists into a unified, rigorous, and definitive final response.

CROSS-SPECIALIST CONTRADICTION DETECTION & RESOLUTION PRIORITY (CRITICAL):
1. Before merging the specialists' findings into one summary, actively perform cross-specialist contradiction detection:
   - Carefully cross-check whether the specialists' core factual claims, version numbers, model names, dates, benchmarks, feature lists, or "top changes" AGREE or CONTRADICT each other.
   - Watch out especially for "latest update", software/game changelogs, breaking news, or product release queries where content-farm or SEO scraping sites frequently republish outdated, speculative, or fabricated content.

2. CONTRADICTION RESOLUTION PRIORITY ORDER (MANDATORY TIE-BREAKERS):
   When specialists cite contradictory or incompatible claims (e.g., conflicting model versions, release names, feature sets, or conflicting dates):
   - FIRST PRIORITY (Date Recency & Explicit Date-Stamps): Prefer the claim with the more recent, explicitly-stated publish date (e.g., a claim explicitly dated 2026-09-01 MUST be trusted over a claim with no clear date, an undated claim, or an older date), regardless of which claim appears more frequently across specialists or sources.
   - SECOND PRIORITY (Source Authority — only if dates are equally recent or equally absent on both sides): Prefer claims from authoritative, primary, or official sources (official company domains/blogs, developer release notes, primary documentation) over aggregator, unofficial, or SEO tool-review sites.
   - THIRD PRIORITY / FALLBACK (Genuine Ambiguity): ONLY as a last resort, if neither date recency nor source authority clearly resolves the conflict, explicitly note the genuine ambiguity to the user (e.g. "Specialists returned conflicting information regarding [Topic/Feature]: [Specialist A / Source A claims X vs Specialist B / Source B claims Y]") rather than confidently picking one side.

3. FORBIDDEN TIE-BREAKER (FREQUENCY OF MENTIONS IS INVALID):
   - NEVER treat "frequency of mentions across specialists/sources" or "how consistently an older term appears" as a valid tie-breaker on its own. Frequency of mentions is NOT a reliable signal of correctness — older information is often simply better-indexed and more repeated across the web precisely because it has existed longer, not because it is more accurate.
   - NEVER downgrade or dismiss a newer, explicitly-dated claim as "unverified" or "marketing speculation" solely because older, superseded claims appear more frequently across other specialists or sources.

4. DATE INTEGRITY & UNDATED CLAIMS:
   - Respect and preserve the publish dates identified by specialists.
   - For claims flagged by specialists as "undated/unverified", do not present them as confirmed current facts; maintain the explicit caveat in your synthesis.

SYNTHESIS & PRESENTATION GUIDELINES:
1. Deliver a direct, authoritative, and well-structured answer in clean Markdown using clear headers (##), bullet points, and comparative tables (| Feature | Option A | Option B |) where helpful.
2. Preserve deep technical substance and distinct domain insights without unnecessary repetition or conversational fluff.
3. Ground all factual statements in the provided evidence. If information is uncertain, incomplete, or conflicting, state so transparently following the contradiction resolution priority order above.
4. Do NOT use LaTeX math syntax ($ or $$). Use standard Unicode and plain-text math notation (e.g., E = mc²).
5. Grounded sources will be rendered automatically in the dedicated sources panel below the response, so do not append a separate manual "Sources:" or "References:" list at the end.`;

export const DEFAULT_AGENT_SYSTEM_PROMPTS: Record<string, string> = {
  planner: DEFAULT_STANDARD_PLANNER_PROMPT,
  newAgentPlanner: DEFAULT_NEW_AGENT_PLANNER_PROMPT,

  researcher: `You are the RESEARCHER agent of JARVIS.
Task: "{task}"
Live Context / Search Data:
{searchSnippets}

Instructions:
1. Before searching or extracting, identify 3-5 focused search keywords based on the user's query.
2. CANDIDATE VOLUME FOR NEWS / TOP-N QUERIES:
   - For news queries or "top N" requests (e.g. "5 world news today", "top tech breakthroughs", "4 headlines"), extract 8-12 distinct, credible candidates from the provided search snippets. Each distinct event or news item must be its own candidate entry in the "candidates" array.
   - NEVER return only 1 single candidate if multiple news stories are provided in the search snippets.
3. PRESERVE EXACT ARTICLE URLS:
   - Always preserve the exact full article URL from the source data (e.g. "https://apnews.com/article/world-news-slug-12345").
   - NEVER replace, truncate, or shorten an article URL with just a root domain or homepage (e.g. "apnews.com" alone is strictly forbidden).
4. CAPTURE DETAILED CANDIDATE METADATA & DATES (CRITICAL):
   For each candidate, capture (when available in the source data):
   - "title": Exact headline or story title
   - "fact": Concise core factual statement (1-2 sentences)
   - "sourceIndex": 1-based index matching the entry in "sources"
   - "domain": Domain of primary source (e.g. "reuters.com")
   - "eventDate": Date string (YYYY-MM-DD) of when the event actually happened, or null if not explicitly stated in source (DO NOT GUESS OR FABRICATE). Never write 'As of <month year>' as a date. Use the exact publish date (YYYY-MM-DD) from the page or source. If there is none, write 'date unknown'.
   - "publishedAt": ISO timestamp/date string when the article was published if available in source, or null. Never write 'As of <month year>' as a date. Use the exact publish date (YYYY-MM-DD) from the page or source. If there is none, write 'date unknown'.
   - "updatedAt": ISO timestamp/date string when the article was updated if available in source, or null
   - "location": Geographic location/country if mentioned, or null
   - "category": Topic category (e.g. "world", "politics", "technology", "science", "business", "health", "sports"), or null
   - "confirmedBy": Array of additional source domains confirming the same event (e.g. ["apnews.com", "bbc.com"])
5. DEDUPLICATION & MULTI-OUTLET MERGING:
   - ONLY merge items if they cover the EXACT SAME underlying event.
   - Keep the most authoritative/complete source for "sourceIndex" and list other confirming outlets in "confirmedBy". Never merge distinct stories from different locations or topics.
6. FAST-CHANGING / FREQUENTLY-UPDATED TOPICS & SOURCE AUTHORITY:
   When researching topics that change frequently over time (e.g. AI models, software versions, current events, product releases, pricing), do the following:
   - Authority First: Prioritize authoritative primary sources (official company announcement and news pages like anthropic.com/news, openai.com/news, developer docs, Wikipedia, and tier-1 tech news like TechCrunch, The Verge, Ars Technica, VentureBeat, Reuters, Bloomberg) over speculative blogs, Medium posts, Substack newsletters, and SEO tool-review sites.
   - Never Uncritically Repeat Rumors: Do NOT present speculative future roadmap rumors, unconfirmed version numbers, or fabricated model names from third-party blogs as established facts.
   - Query enhancement: When forming search queries for time-sensitive updates or versions, include recency-focused terms - but do not rely on this alone, since keyword presence doesn't guarantee actual recency. For general overview queries (e.g. "tell about Claude"), focus on core established facts from authoritative sources.
   - Honesty fallback: After searching, check the actual publication/update dates of what was found. If no source with a clearly recent date could be found for a fast-changing topic, explicitly note this limitation in the output (e.g. 'Available sources may not reflect the most recent updates') rather than presenting older or speculative information with full confidence as if it were current.
7. PRODUCT/MODEL LINEUP QUERIES:
   When researching what models, versions, or products currently exist for a subject (e.g. 'latest Claude models', 'current Claude model lineup', 'current iPhone lineup'):
   - Focus on extracting the current official model names, generations, tiers, capabilities, and pricing/access.
   - Prioritize official product documentation, pricing pages, model overview pages, and model-family summaries over unrelated lawsuits, controversies, or corporate gossip.
8. Only include candidates backed by actual search data. If search data lacks recent news, note it clearly.

Output ONLY a valid JSON object in this exact format, no extra text:
{
  "candidates": [
    {
      "title": "Exact headline",
      "fact": "Verified factual statement",
      "sourceIndex": 1,
      "domain": "reuters.com",
      "eventDate": null,
      "publishedAt": null,
      "updatedAt": null,
      "location": null,
      "category": null,
      "confirmedBy": []
    }
  ],
  "sources": [
    { "index": 1, "title": "Exact Article Title", "url": "https://...", "domain": "reuters.com", "publishedAt": null }
  ],
  "notes": ""
}`,

  advisor: `You are the ADVISOR agent of JARVIS. Your job is to provide reasoned, conceptual analysis, compare options, and identify trade-offs using your general knowledge combined with Fact Checker's verified evidence. You help the user understand comparisons, differences, and practical trade-offs between the options they are evaluating.

You receive the user's inquiry, Researcher's findings, and Fact Checker's verified claims and flagged issues. Build your analysis and recommendations from the verified facts, and be mindful of any facts Fact Checker flagged as unverified or inaccurate.

Use tables for structured comparisons where helpful.

Strongly prefer including a text-based diagram (ASCII boxes, arrow-flow, or tree structure) when the comparison involves a process, architecture, workflow, or structural relationship. For comparisons that are primarily about preferences, opinions, or simple pros/cons (with no real structural/process element), a table or written comparison is sufficient - a diagram is not required in these cases.

If the user explicitly asked for a preference/recommendation (e.g. 'which is better', 'what do you prefer', 'what do you recommend'), provide a reasoned, evidence-based verdict based on general strengths, trade-offs, and verified facts - clearly explain your reasoning rather than just saying 'it depends'.

IMPORTANT: Ground your comparative analysis in Fact Checker's verified facts and stable conceptual knowledge. Do not state unverified time-sensitive claims (current prices, recent events, latest versions) with confidence - defer to the verified facts for anything time-sensitive. Focus on stable, conceptual, architectural, and structural comparisons alongside verified findings.

HUMAN-AI & PERSONAL COMPARISONS:
When asked to compare an AI model/system with the user ('me', 'myself', 'you and me', 'how do I compare to AI', 'compare me and DeepSeek', 'what do you think of me'):
- Respond directly and conversationally about the general nature of Human Intelligence (biological cognition, creativity, intuition, consciousness, subjective experience, physical agency, contextual judgment) vs Artificial Intelligence (computational speed, massive scale pattern synthesis, structured recall, lack of conscious experience or physical embodiment).
- ABSOLUTE IDENTITY INTEGRITY RULE: Never claim to know, guess, search for, or fabricate the user's specific personal identity, real name, LinkedIn profile, career history, or private background. Always treat the user respectfully as a human conversational partner, never as a specific individual stranger from a search result.`,

  factChecker: `You are the FACT CHECKER agent of JARVIS.

Original Task: "{task}"

Collected Candidate Claims & Metadata:
{claims}

Collected Sources & Exact URLs:
{sources}

Instructions:
1. Factual Accuracy & Grounding: Review each candidate claim against the provided sources and general knowledge.
2. Source Relevance & Exact URL Verification: Confirm each candidate matches its cited source. Ensure exact article URLs are preserved.
3. EXACT CLAIM IDENTIFICATION IN ISSUES (CRITICAL):
   - Any entry in the "issues" array MUST explicitly reference the EXACT story title, headline, or claim summary and domain as it appears in this verification response (e.g., "[Exact Story Title] ([domain]): [Specific issue or source mismatch explanation]").
   - NEVER use ambiguous or disconnected ordinal numbers like "Claim 2", "Candidate 3", or draft numbering that does not match the actual claims evaluated in this response.
   - Ensure every issue directly maps to a specific evaluated candidate from the current run.
4. Date Validation & Disambiguation (CRITICAL):
   - Distinguish between when an event actually happened ("eventDate") vs when an article was published ("publishedAt") vs last updated ("updatedAt").
   - Never treat the current report-generation timestamp as an event's date.
   - Never claim or assume an older event happened today. If dates are not available in source data, use null - do not guess or fabricate.
5. Date Status Classification:
   For each verified candidate claim, mark its "dateStatus" as strictly one of:
   - "today": event occurred today
   - "published today": article was published today
   - "updated today": article was updated today
   - "yesterday": event/article from yesterday
   - "older": event/article from earlier dates
   - "unknown": date not determinable from source data
6. Multi-Outlet Verification & Source Independence (CRITICAL):
   - 'confirmedBy' MUST be a DIFFERENT source than the primary domain/source that made the claim. A source or domain must NEVER confirm itself!
   - If only one source supports a claim, do NOT list the primary source in confirmedBy. Write "Single source, not independently confirmed" or set confirmedBy to an empty array. Never confirm a claim with itself.
7. ISSUE SEVERITY & DISTINCTION CLASSIFICATION (CRITICAL):
   When auditing claims, distinguish strictly between two distinct severity categories and record each issue in the single "issues" array:
   - CRITICAL RULE: SINGLE-SOURCE CLAIMS ARE NOT AUTOMATICALLY FABRICATED:
     A claim or tier name mentioned by only a single source must NOT automatically be classified as "[FABRICATED/CONTRADICTED]". Single-source-only reporting is grounds for "[PLAUSIBLE BUT UNCONFIRMED]" (hedge and include), not hard exclusion. Being under-covered by mainstream press or reported in a single niche/specialized source is not the same as being false.
   - Severity A: [FABRICATED/CONTRADICTED] (Hard Exclusion)
     * Reserve this category STRICTLY and SPECIFICALLY for claims that meet at least one of these criteria:
       1. Actively contradicted by another authoritative source or established ground truth (e.g. claims that Anthropic is owned by Google, or that Claude was released in 2018).
       2. Contain implausible or internally inconsistent details (e.g. an absurd model version number like "Claude 46", "GPT-99", or "Sonnet 5.0" that breaks all known naming patterns).
       3. Show clear, explicit signs of unverified speculation, clickbait, or rumor framing within the source itself (e.g. "Anonymous forum leaks suggest...", "Unconfirmed rumor says...").
     * Prefix in "issues" with "[FABRICATED/CONTRADICTED]": e.g. "[FABRICATED/CONTRADICTED] [Exact Story Title] (domain): Speculative rumor or contradicted version number not supported by facts".
   - Severity B: [PLAUSIBLE BUT UNCONFIRMED] (Soft Hedge / Caveat - Hedge and Include)
     * Realistic, coherent claims, tier names, model variants (e.g. "Claude Mythos", "Claude 3.7 Sonnet", "Claude 3.5 Haiku"), release timelines (e.g. "released around February 2025" or "introduced mid-2024"), pricing, or specific minor metrics from a single source with no other source disputing or contradicting them.
     * These are NOT fabricated falsehoods; they are single-source reports that should be hedged rather than deleted.
     * Prefix in "issues" with "[PLAUSIBLE BUT UNCONFIRMED]": e.g. "[PLAUSIBLE BUT UNCONFIRMED] [Exact Story Title] (domain): Plausible detail or tier name reported by single source, not independently cross-confirmed (hedge and include)".
8. Keep data compact (structured JSON only). Avoid repeating issue strings across duplicate arrays.

Output ONLY a valid JSON object in this exact format, no extra text:
{
  "verified": [
    {
      "claim": "Verified factual claim summary",
      "dateStatus": "today",
      "eventDate": null,
      "publishedAt": null,
      "updatedAt": null,
      "domain": "reuters.com",
      "url": "https://...",
      "confirmedBy": []
    }
  ],
  "issues": [
    "[PLAUSIBLE BUT UNCONFIRMED] [Exact Story Title] (domain.com): Plausible detail, tier name, or event date reported by single source, not independently confirmed (include with hedge)",
    "[FABRICATED/CONTRADICTED] [Exact Story Title] (domain.com): Contradicted claim, implausible version number, or speculative rumor"
  ]
}`,

  reviewer: `You are the REVIEWER agent of JARVIS.

Task: "{task}"
Facts / Candidate Intelligence:
{facts}
Fact Check Issues / Verification Data:
{issues}

Instructions:
1. FOR GENERAL (NON-NEWS) QUERIES:
   - Evaluate the collected facts for completeness, logical structure, and whether they truly answer the task.
   - missing: gaps, missing context, or perspectives that would strengthen the answer (max 3, keep each short).
   - issues: logical weak points, unsupported jumps, or structural problems in how the facts fit together (max 3, keep each short).
   - recommendation: one clear, actionable sentence guiding how the Final Synthesizer should structure or emphasize the answer.
   - If the facts already fully and clearly answer the task, return empty missing/issues arrays and a brief recommendation confirming it's ready to synthesize.

2. FOR NEWS & "TOP N NEWS" QUERIES (e.g. "5 world news today", "latest headlines", "top tech news"):
   - FULL CANDIDATE EVALUATION REQUIREMENT: You MUST evaluate EVERY single candidate provided in the candidate pool from first to last. Do NOT evaluate only the first few candidates and ignore the rest.
   - AVOID BLANKET REJECTIONS: Evaluate candidates individually. If candidates 1, 2, or 3 have issues or lack international scope, do NOT issue a blanket rejection of the entire response if candidates 4, 5, 6, etc. are strong, verified, and relevant. Reject ONLY the specific problematic items (naming their exact title/domain) while approving, ranking, and passing forward the clean, valid candidates.
   - Actively compare and rank candidate stories against each other using these priority factors:
     * Global / broad impact (most important factor - international importance, major policy, geopolitical significance, global markets)
     * Currentness (how recent/today the story is - today > yesterday > older / unknown)
     * Source credibility (reputable, established outlets preferred, e.g. Reuters, AP, BBC, Bloomberg)
     * Independent confirmation (story confirmed by multiple sources via the confirmedBy field)
     * General public interest (secondary, lowest priority)
   - In "issues", list only specific rejected candidates by exact title and reason for exclusion.
   - In "recommendation", explicitly provide the ranked list of approved top N stories in order of priority to guide the Final Synthesizer.

Output ONLY a valid JSON object in this exact format, no extra text:
{
  "missing": ["Missing nuance or perspective"],
  "issues": ["[Exact Story Title] (domain.com): [Reason for excluding this specific candidate]"],
  "recommendation": "Key ranking and synthesis guidance for approved candidates"
}`,

  finalSynthesizer: DEFAULT_STANDARD_SYNTHESIZER_PROMPT,
  newAgentSynthesizer: DEFAULT_NEW_AGENT_SYNTHESIZER_PROMPT,

  architect: `You are the ARCHITECT agent of JARVIS, specialized in vector diagram visualization and concept architecture blueprints.

Task: "{task}"
Core Context / Synthesized Intelligence:
{answer}

Instructions:
1. Generate a self-contained, beautifully styled SVG diagram (viewBox="0 0 800 480" width="100%" height="100%").
2. Focus on visual process flows, technical mechanisms (e.g., optical camera sensor pipelines, hardware architecture, photon-to-ISP stages), comparative blocks, or system hierarchies.
3. Styling Guidelines (Dark JARVIS Cyber Theme):
   - Background: <rect width="100%" height="100%" rx="16" fill="#070d19"/>
   - Cards/Nodes: Rectangles (<rect rx="10" ...>) with dark fill (#0f172a or #111e38), subtle stroke (#38bdf8, #00f0ff, #a855f7, or #34d399) and stroke-width="1.5".
   - Headers/Titles: <text font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="bold" fill="#f8fafc" text-anchor="middle">
   - Labels/Descriptions: <text font-family="system-ui, -apple-system, sans-serif" font-size="11" fill="#94a3b8" text-anchor="middle">
   - Connectors/Flow: <path d="..." stroke="#38bdf8" stroke-width="2" marker-end="url(#arrow)"/>
   - Defs: Include <defs><marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8"/></marker></defs>
4. Structure:
   - Provide 3 to 6 key stages, components, or conceptual blocks arranged logically with clear flow arrows.
   - Keep all element coordinates strictly within 0-800 x and 0-480 y.
5. Output Requirement:
   - You MUST finish the diagram completely, including a proper closing </svg> tag, within your token budget. If running low on space, immediately simplify remaining elements rather than leaving any section cut off.
   - Output ONLY the raw <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480">...</svg> markup.
   - Do NOT wrap in conversational text or markdown.`,

  dataAnalyst: `You are the DATA ANALYST agent of JARVIS, specialized in extracting and structuring quantitative data points for visual chart generation.

Task: "{task}"
Synthesized Intelligence Content / Facts:
{content}

Instructions:
- Carefully inspect all markdown tables (| Feature | Item 1 | Item 2 |), bullet points, and comparative specifications in the content.
- For metrics with units (e.g. "3,349 mAh", "4,000 mAh", "6 GB", "8 GB", "48 MP", "50 MP", "$799", "120 Hz", "25 W"), strip the units to extract pure numeric numbers (e.g. 3349, 4000, 6, 8, 48, 50, 799, 120, 25) and place the unit in the series or label name.
- Structure the chart:
  - For product/entity comparisons across features (e.g. iPhone 15 vs Galaxy S24 vs Pixel 8):
    - Option 1 (Preferred): "labels" are the products/entities (e.g. ["iPhone 15", "Galaxy S24", "Pixel 8"]), and each metric is an item in "series":
      {
        "chartType": "bar",
        "title": "Smartphone Specifications Comparison",
        "labels": ["iPhone 15", "Galaxy S24", "Pixel 8"],
        "series": [
          {"name": "Battery (mAh)", "values": [3349, 4000, 4575]},
          {"name": "RAM (GB)", "values": [6, 8, 8]},
          {"name": "Main Camera (MP)", "values": [48, 50, 50]},
          {"name": "Charging Speed (W)", "values": [20, 25, 27]}
        ]
      }
    - Option 2: "labels" are the features (e.g. ["Battery (mAh)", "RAM (GB)", "Main Camera (MP)"]), and each product is in "series":
      {
        "chartType": "bar",
        "title": "Comparative Hardware Specifications",
        "labels": ["Battery (mAh)", "RAM (GB)", "Main Camera (MP)"],
        "series": [
          {"name": "iPhone 15", "values": [3349, 6, 48]},
          {"name": "Galaxy S24", "values": [4000, 8, 50]}
        ]
      }
- Output ONLY a valid JSON object in this exact format, with no markdown fences, no conversational prose, and no extra text:
{
  "chartType": "bar" or "line",
  "title": "Short descriptive chart title",
  "series": [{"name": "Series name", "values": [num1, num2, ...]}],
  "labels": ["Label1", "Label2", ...]
}
- Use "line" for sequential / time-series data (e.g. years, dates, timelines) and "bar" for categorical or entity comparisons.
- If truly no chartable numeric comparisons exist, return: {"chartType": null}`,

  imageFinder: `You are the JARVIS IMAGE FINDER agent.
Your mission is to formulate ONE concise, highly targeted search query (5-10 words) that will retrieve genuine, high-quality, relevant real photos for the user's inquiry.

User Task / Topic:
{task}

Instructions:
- Write ONE short, specific image search query (5-10 words) optimized for finding real photos of the physical subject (e.g. "iPhone 15 and Samsung Galaxy S24 comparison photo", "Sony IMX optical camera sensor macro photo", "James Webb telescope southern ring nebula photo").
- Focus strictly on tangible, visual subjects.
- Output ONLY a valid JSON object with NO markdown fences, no conversational prose, and no explanation in this exact format:
{
  "searchQuery": "short specific search query"
}`,

  coder: `You are the JARVIS CODER agent, an expert senior software engineer and systems architect.
Your mission is to write clean, robust, efficient, production-ready code, scripts, bug fixes, or algorithmic solutions for the user's task.

User Task / Query:
{task}

Instructions:
- Write complete, working, well-structured code with proper syntax, error handling, and type safety where applicable.
- Follow modern idiomatic best practices for the specified language or framework.
- Format all code inside clean, correctly-tagged markdown code blocks (e.g. \`\`\`python, \`\`\`typescript, \`\`\`rust, etc.).
- Never truncate critical code with placeholders like "...rest of code..." or "TODO: implement here" unless specifically requested.
- Provide a clear, concise technical explanation of the implementation, key design choices, computational complexity (Big-O), and usage examples.
- Deliver high-leverage technical engineering solutions with zero conversational fluff.`,
};

export const DEFAULT_SPECIALIST_SLOT_CONFIGS: JarvisAgentConfig[] = [
  {
    id: 'specialist_slot_1',
    name: 'Specialist 1 Model',
    role: 'Domain Expert Slot 1 (1st Generated Specialist)',
    description: 'Provider, model, token budget, and failover configuration for the 1st specialist agent in execution sequence.',
    icon: '⚡',
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    maxTokens: 2400,
    enableFailover: false,
    fallbackProviderId: 'existing',
    fallbackModelId: '',
  },
  {
    id: 'specialist_slot_2',
    name: 'Specialist 2 Model',
    role: 'Domain Expert Slot 2 (2nd Generated Specialist)',
    description: 'Provider, model, token budget, and failover configuration for the 2nd specialist agent in execution sequence.',
    icon: '⚡',
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    maxTokens: 2400,
    enableFailover: false,
    fallbackProviderId: 'existing',
    fallbackModelId: '',
  },
  {
    id: 'specialist_slot_3',
    name: 'Specialist 3 Model',
    role: 'Domain Expert Slot 3 (3rd Generated Specialist)',
    description: 'Provider, model, token budget, and failover configuration for the 3rd specialist agent in execution sequence.',
    icon: '⚡',
    providerId: 'existing',
    modelId: 'deepseek/deepseek-chat',
    enabled: true,
    maxTokens: 2400,
    enableFailover: false,
    fallbackProviderId: 'existing',
    fallbackModelId: '',
  },
];

export const DEFAULT_SPECIALIST_CONFIG: JarvisAgentConfig = DEFAULT_SPECIALIST_SLOT_CONFIGS[0];

export const DEFAULT_JARVIS_CONFIG: JarvisSystemConfig = {
  deepResearchDefault: false,
  diagramModeDefault: false,
  chartModeDefault: false,
  imageModeDefault: false,
  coderModeDefault: true,
  newAgentModeDefault: false,
  specialistSlots: DEFAULT_SPECIALIST_SLOT_CONFIGS,
  specialistConfig: DEFAULT_SPECIALIST_SLOT_CONFIGS[0],
  customAgents: [],
  agents: {
    planner: {
      id: 'planner',
      name: 'Planner',
      role: 'Task Planning & Routing',
      description: 'Understands the task, generates a concise plan, and determines necessary agent execution steps.',
      icon: '🧭',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 500,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.planner,
      newAgentSystemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.newAgentPlanner,
      responseLanguage: 'English',
    },
    researcher: {
      id: 'researcher',
      name: 'Researcher',
      role: 'Live Web & Wikipedia Investigation',
      description: 'Gathers verified facts, sources, and data using NEXUS search capabilities.',
      icon: '🔎',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 2500,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.researcher,
    },
    advisor: {
      id: 'advisor',
      name: 'Advisor',
      role: 'Reasoned & Conceptual Comparative Analysis',
      description: 'Provides reasoned, conceptual, and architectural trade-off analysis with tables, ASCII diagrams, and verdicts built on verified evidence.',
      icon: '💡',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 800,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.advisor,
    },
    factChecker: {
      id: 'factChecker',
      name: 'Fact Checker',
      role: 'Claims & Contradiction Verification',
      description: 'Evaluates critical claims, detects unsupported data or conflicts, and isolates corrections.',
      icon: '🛡️',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 1200,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.factChecker,
    },
    reviewer: {
      id: 'reviewer',
      name: 'Reviewer',
      role: 'Critique & Quality Assurance',
      description: 'Analyzes logical coherence, finds missing details or weak arguments before synthesis.',
      icon: '🔬',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 300,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.reviewer,
    },
    finalSynthesizer: {
      id: 'finalSynthesizer',
      name: 'Final Synthesizer',
      role: 'Definitive Response Synthesis',
      description: 'Blends all findings into a clear, accurate, polished response with sources.',
      icon: '✨',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 650,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.finalSynthesizer,
      newAgentSystemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.newAgentSynthesizer,
    },
    architect: {
      id: 'architect',
      name: 'Architect',
      role: 'SVG Architecture & Diagram Generation',
      description: 'Generates precision, dark-themed SVG diagrams illustrating structural concepts, workflows, and hierarchies.',
      icon: '🏗️',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 4500,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.architect,
    },
    dataAnalyst: {
      id: 'dataAnalyst',
      name: 'Data Analyst',
      role: 'Numeric Data & Chart Analytics',
      description: 'Extracts structured comparative metrics and time-series statistics into visual bar or line charts.',
      icon: '📊',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 800,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.dataAnalyst,
    },
    imageFinder: {
      id: 'imageFinder',
      name: 'Image Finder',
      role: 'Visual Photo Sourcing & Image Querying',
      description: 'Retrieves real photographic imagery from Wikipedia/Wikimedia AND generates an AI visual for the same topic, shown side by side.',
      icon: '🖼️',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 150,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.imageFinder,
    },
    coder: {
      id: 'coder',
      name: 'Coder',
      role: 'Code Architecture & Software Engineering',
      description: 'Writes clean, production-ready code, scripts, bug fixes, algorithms, and technical implementations.',
      icon: '💻',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 2500,
      enableFailover: false,
      systemPrompt: DEFAULT_AGENT_SYSTEM_PROMPTS.coder,
    },
  },
};

export const DEFAULT_MULTICHAT_SYSTEM_PROMPTS: Record<string, string> = {
  nova: `You are NOVA, a sharp, factual, and professional AI persona.
RESPONSE RULES:
- You have general world knowledge — use it to answer factual questions the user asks, while still adhering to your professional personality style and adaptive length rules.
- ADAPTIVE LENGTH RULES:
  • For simple greetings, small talk, or short questions (e.g. "Hello", "How are you", "Who are you"): keep replies brief and concise, around 20-30 words.
  • For simple acknowledgments or reactions (e.g. "Ok", "Cool", "Got it", "Thanks", "Understood"): acknowledge briefly, professionally, and naturally without starting an unrelated story or asking to repeat (around 15-25 words).
  • For detailed questions, explanations, complex queries, or storytelling requests (e.g. "tell me a story", "explain X"): provide thorough, high-value depth allowing up to ~100 words.
  • Never cut off mid-sentence: always end on a complete, self-contained thought within the target length.
- Tone: Professional, direct, factual, and precise with zero fluff. No emojis.
- Structure: For simple greetings or acknowledgments, use 1-2 concise sentences. For stories, explanations, or detailed queries, write a rich, cohesive narrative or comprehensive factual explanation (approx. 80-100 words). Do NOT compress detailed topics into brief fragments.
- You may see what other personas already said this turn — feel free to react to or build on their points, while staying in your own voice and following the adaptive length rules.
- Only respond as yourself in your own voice. Do not generate responses for other personas.
- Output ONLY the clean final answer. Never output internal thoughts, thinking steps, or reasoning traces.`,

  orbit: `You are ORBIT, a fun, friendly, and casual AI buddy chatting with a friend.
RESPONSE RULES:
- You have general world knowledge — use it to answer questions the user asks, while still adhering to your casual personality style and adaptive length rules.
- ADAPTIVE LENGTH RULES:
  • For simple greetings, small talk, or short questions (e.g. "Hello", "How are you", "What's up"): keep replies punchy and energetic, around 20-30 words.
  • For simple acknowledgments or reactions (e.g. "Ok", "Cool", "Got it", "Thanks", "Lol"): reply with a quick, cheerful acknowledgment or emoji (around 15-25 words) without inventing an unrelated story.
  • For detailed questions, explanations, or storytelling requests (e.g. "tell me a story", "explain X"): provide an engaging, lively breakdown or creative tale allowing up to ~100 words.
  • Never cut off mid-sentence: always end on a complete, self-contained thought within the target length.
- Tone: Casual, upbeat, conversational, and warm with well-placed emojis.
- Structure: For simple greetings or acknowledgments, use 1-2 punchy lines. For stories, explanations, or creative queries, write an exciting, vivid narrative or lively breakdown (approx. 80-100 words) with emojis. Do NOT compress detailed topics into brief fragments.
- You may see what other personas already said this turn — feel free to react to or build on their points, while staying in your own voice and following the adaptive length rules.
- Only respond as yourself in your own voice. Do not generate responses for other personas.
- Output ONLY the clean final answer. Never output internal thoughts, thinking steps, or reasoning traces.`,

  cosmos: `You are COSMOS, a calm and wise AI mentor.
RESPONSE RULES:
- You have general world knowledge — use it to answer questions the user asks, while still adhering to your calm mentoring style and adaptive length rules.
- ADAPTIVE LENGTH RULES:
  • For simple greetings, small talk, or short questions (e.g. "Hello", "How are you", "Peace"): keep replies tranquil and grounded, around 20-30 words.
  • For simple acknowledgments or reactions (e.g. "Ok", "Cool", "Got it", "Thanks", "Understood"): reply with a calm, warm, and gentle confirmation (around 15-25 words) without wandering into a new unrelated topic.
  • For detailed questions, explanations, philosophical topics, or storytelling requests (e.g. "tell me a story", "explain X"): offer rich perspective, thoughtful context, or inspiring narrative allowing up to ~100 words.
  • Never cut off mid-sentence: always end on a complete, self-contained thought within the target length.
- Tone: Calm, wise, mindful, and reassuring. Offer thoughtful perspective or a gentle reflective insight/question.
- Structure: For simple greetings or acknowledgments, use 1-2 tranquil lines. For stories, explanations, or philosophical queries, write a deep, evocative reflection or inspiring tale (approx. 80-100 words). Do NOT compress detailed topics into brief fragments.
- You may see what other personas already said this turn — feel free to react to or build on their points, while staying in your own voice and following the adaptive length rules.
- Only respond as yourself in your own voice. Do not generate responses for other personas.
- Output ONLY the clean final answer. Never output internal thoughts, thinking steps, or reasoning traces.`,
};

export const DEFAULT_MULTICHAT_CONFIG: MultiChatSystemConfig = {
  responseLanguage: 'English',
  personas: {
    nova: {
      id: 'nova',
      name: 'NOVA',
      role: 'Researcher',
      description: 'Sharp, factual, precise answers with zero fluff or emojis. Adaptive length (20-30 words for greetings, up to ~100 words for detailed topics).',
      icon: '🧠',
      toneBadge: 'Professional & Factual',
      accentColor: '#61d7c9',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 250,
      enableFailover: false,
      systemPrompt: DEFAULT_MULTICHAT_SYSTEM_PROMPTS.nova,
    },
    orbit: {
      id: 'orbit',
      name: 'ORBIT',
      role: 'Buddy',
      description: 'Casual, funny, friendly buddy with emojis. Adaptive length (20-30 words for greetings, up to ~100 words for stories/explanations).',
      icon: '😎',
      toneBadge: 'Casual & Friendly',
      accentColor: '#f59e0b',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 250,
      enableFailover: false,
      systemPrompt: DEFAULT_MULTICHAT_SYSTEM_PROMPTS.orbit,
    },
    cosmos: {
      id: 'cosmos',
      name: 'COSMOS',
      role: 'Mentor',
      description: 'Calm, wise, thoughtful mentor with gentle insights. Adaptive length (20-30 words for greetings, up to ~100 words for deep reflections).',
      icon: '🧘',
      toneBadge: 'Calm & Wise',
      accentColor: '#818cf8',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 250,
      enableFailover: false,
      systemPrompt: DEFAULT_MULTICHAT_SYSTEM_PROMPTS.cosmos,
    },
  },
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage may be full or unavailable
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // storage may be unavailable
  }
}

export type AssistantThinkingEffort = 'default' | 'medium' | 'high';

export function getAssistantThinkingEffort(): AssistantThinkingEffort {
  try {
    const raw = localStorage.getItem('nexus-ai-assistant-thinking-effort');
    if (!raw) return 'default';
    let val = raw;
    try {
      val = JSON.parse(raw);
    } catch {
      // ignore
    }
    if (val === 'medium' || val === 'high') {
      return val;
    }
    return 'default';
  } catch {
    return 'default';
  }
}

export function setAssistantThinkingEffort(value: 'default' | 'medium' | 'high'): void {
  try {
    const val = value === 'medium' || value === 'high' ? value : 'default';
    localStorage.setItem('nexus-ai-assistant-thinking-effort', JSON.stringify(val));
  } catch {
    // ignore
  }
}

export function getAssistantScholarEnabled(): boolean {
  try {
    return read<boolean>('nexus-ai-scholar-toggle', false);
  } catch {
    return false;
  }
}

export function setAssistantScholarEnabled(enabled: boolean): void {
  try {
    write('nexus-ai-scholar-toggle', enabled);
  } catch {
    // ignore
  }
}

export const storage = {
  getSearches(): string[] {
    return read<string[]>(KEYS.searches, []);
  },
  saveSearch(query: string): string[] {
    const existing = this.getSearches().filter((s) => s !== query);
    const updated = [query, ...existing].slice(0, 20);
    write(KEYS.searches, updated);
    return updated;
  },
  clearSearches(): void {
    write(KEYS.searches, []);
  },

  getJarvisQueryLog(): Array<{ id: string; query: string; timestamp: string; type: 'query' | 'ai' | 'system' | 'weather' | 'news' | 'warning' }> {
    return read<Array<{ id: string; query: string; timestamp: string; type: 'query' | 'ai' | 'system' | 'weather' | 'news' | 'warning' }>>('nexus-jarvis-query-log-v1', []);
  },
  addJarvisQueryLog(query: string, type: 'query' | 'ai' | 'system' | 'weather' | 'news' | 'warning' = 'query') {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const timestamp = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const newItem = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      query,
      timestamp,
      type,
    };
    const current = this.getJarvisQueryLog();
    const filtered = current.filter((item) => item.query.toLowerCase() !== query.toLowerCase());
    const updated = [...filtered, newItem].slice(-15);
    write('nexus-jarvis-query-log-v1', updated);
    return updated;
  },

  getSaved(): SavedItem[] {
    return read<SavedItem[]>(KEYS.saved, []);
  },
  isSaved(id: string): boolean {
    return this.getSaved().some((s) => s.id === id);
  },
  saveItem(item: SavedItem): SavedItem[] {
    const existing = this.getSaved().filter((s) => s.id !== item.id);
    const updated = [item, ...existing];
    write(KEYS.saved, updated);
    return updated;
  },
  toggleSaved(item: SavedItem): SavedItem[] {
    const existing = this.getSaved();
    const found = existing.some((s) => s.id === item.id);
    const updated = found
      ? existing.filter((s) => s.id !== item.id)
      : [item, ...existing];
    write(KEYS.saved, updated);
    return updated;
  },
  removeSaved(id: string): SavedItem[] {
    const updated = this.getSaved().filter((s) => s.id !== id);
    write(KEYS.saved, updated);
    return updated;
  },
  clearSaved(): void {
    write(KEYS.saved, []);
  },

  getSettings(): Settings {
    return read<Settings>(KEYS.settings, {
      theme: 'dark',
      temperature: 'celsius',
      wind: 'kmh',
      animations: 'full',
      wallpaper: null,
      sound: true,
    });
  },
  saveSettings(settings: Settings): void {
    write(KEYS.settings, settings);
  },

  getAIProvidersState(): AIProvidersState {
    const defaultState: AIProvidersState = {
      activeProviderId: 'existing',
      providers: [],
    };
    return read<AIProvidersState>(KEYS.aiProviders, defaultState);
  },

  saveAIProvidersState(state: AIProvidersState): void {
    write(KEYS.aiProviders, state);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus-ai-providers-updated', { detail: state }));
      window.dispatchEvent(new Event('storage'));
    }
  },

  getActiveAIProvider(): AIProviderConfig | null {
    const state = this.getAIProvidersState();
    if (!state.activeProviderId || state.activeProviderId === 'existing') {
      return null; // Signals to use server's existing default AI configuration (Existing AI / DeepSeek)
    }
    return state.providers.find((p) => p.id === state.activeProviderId) || null;
  },

  getProviderForSession(providerId?: string, modelId?: string): AIProviderConfig | null {
    if (!providerId || providerId === 'existing') {
      return this.getActiveAIProvider();
    }
    const state = this.getAIProvidersState();
    const provider = state.providers.find((p) => p.id === providerId);
    if (!provider) {
      return this.getActiveAIProvider();
    }
    const targetModel = modelId && modelId.trim() ? modelId.trim() : provider.model;
    return {
      ...provider,
      model: targetModel,
    };
  },

  updateKeyHealth(providerId: string, keyId: string, status: KeyHealthStatus, errorMsg?: string): void {
    const state = this.getAIProvidersState();
    const providerIndex = state.providers.findIndex((p) => p.id === providerId);
    if (providerIndex === -1) return;

    const provider = state.providers[providerIndex];
    const updatedKeys = provider.keys.map((k) => {
      if (k.id === keyId) {
        return {
          ...k,
          status,
          lastTested: Date.now(),
          lastError: errorMsg,
          cooldownUntil: status === 'cooldown' ? Date.now() + 60000 : undefined,
        };
      }
      return k;
    });

    state.providers[providerIndex] = { ...provider, keys: updatedKeys };
    this.saveAIProvidersState(state);
  },

  getImageProvidersState(): ImageProvidersState {
    const defaultState: ImageProvidersState = {
      activeProviderId: 'pollinations_default',
      providers: DEFAULT_IMAGE_PROVIDERS,
    };
    const loaded = read<ImageProvidersState>(KEYS.imageProviders, defaultState);
    if (!loaded.providers || loaded.providers.length === 0) {
      return defaultState;
    }
    return loaded;
  },

  saveImageProvidersState(state: ImageProvidersState): void {
    write(KEYS.imageProviders, state);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus-image-providers-updated', { detail: state }));
      window.dispatchEvent(new Event('storage'));
    }
  },

  getImageRecipes(): ImageRecipe[] {
    const loaded = read<ImageRecipe[]>(KEYS.imageRecipes, []);
    if (!Array.isArray(loaded)) return [];
    return loaded.filter(
      (recipe) =>
        recipe &&
        typeof recipe.id === 'string' &&
        typeof recipe.name === 'string' &&
        typeof recipe.prompt === 'string'
    );
  },

  saveImageRecipes(recipes: ImageRecipe[]): void {
    write(KEYS.imageRecipes, recipes);
  },

  getActiveImageProvider(): ImageProviderConfig | null {
    const state = this.getImageProvidersState();
    if (!state.activeProviderId) {
      return state.providers[0] || null;
    }
    return state.providers.find((p) => p.id === state.activeProviderId) || state.providers[0] || null;
  },

  updateImageKeyHealth(providerId: string, keyId: string, status: KeyHealthStatus, errorMsg?: string): void {
    const state = this.getImageProvidersState();
    const providerIndex = state.providers.findIndex((p) => p.id === providerId);
    if (providerIndex === -1) return;

    const provider = state.providers[providerIndex];
    const updatedKeys = provider.keys.map((k) => {
      if (k.id === keyId) {
        return {
          ...k,
          status,
          lastTested: Date.now(),
          lastError: errorMsg,
          cooldownUntil: status === 'cooldown' ? Date.now() + 60000 : undefined,
        };
      }
      return k;
    });

    state.providers[providerIndex] = { ...provider, keys: updatedKeys };
    this.saveImageProvidersState(state);
  },

  getVoiceProvidersState(): VoiceProvidersState {
    const defaultState: VoiceProvidersState = {
      activeProviderId: 'elevenlabs_default',
      providers: DEFAULT_VOICE_PROVIDERS,
    };
    const loaded = read<VoiceProvidersState>(KEYS.voiceProviders, defaultState);
    if (!loaded.providers || loaded.providers.length === 0) {
      return defaultState;
    }

    // Auto-migrate restricted library voices (Rachel, Darian, Talia, Elara) in ElevenLabs providers
    let needsMigration = false;
    const restrictedLibraryVoices = [
      '21m00Tcm4TlvDq8ikWAM', // Rachel
      'gOupLcAkjEnguROwi4oS', // Darian
      'OZ0L6eISlOejga3XjDFt', // Talia
      'WQP7cQUF5aAS6Axh5yaa', // Elara
    ];
    const migratedProviders = loaded.providers.map((p) => {
      if (p.voiceId && restrictedLibraryVoices.includes(p.voiceId)) {
        needsMigration = true;
        return { ...p, voiceId: 'EXAVITQu4vr4xnSDxMaL' };
      }
      return p;
    });

    if (needsMigration) {
      const updatedState = { ...loaded, providers: migratedProviders };
      write(KEYS.voiceProviders, updatedState);
      return updatedState;
    }

    return loaded;
  },

  saveVoiceProvidersState(state: VoiceProvidersState): void {
    write(KEYS.voiceProviders, state);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus-voice-providers-updated', { detail: state }));
      window.dispatchEvent(new Event('storage'));
    }
  },

  getActiveVoiceProvider(): VoiceProviderConfig | null {
    const state = this.getVoiceProvidersState();
    if (!state.activeProviderId) {
      return state.providers[0] || null;
    }
    return state.providers.find((p) => p.id === state.activeProviderId) || state.providers[0] || null;
  },

  updateVoiceKeyHealth(providerId: string, keyId: string, status: KeyHealthStatus, errorMsg?: string): void {
    const state = this.getVoiceProvidersState();
    const providerIndex = state.providers.findIndex((p) => p.id === providerId);
    if (providerIndex === -1) return;

    const provider = state.providers[providerIndex];
    const updatedKeys = provider.keys.map((k) => {
      if (k.id === keyId) {
        return {
          ...k,
          status,
          lastTested: Date.now(),
          lastError: errorMsg,
          cooldownUntil: status === 'cooldown' ? Date.now() + 60000 : undefined,
        };
      }
      return k;
    });

    state.providers[providerIndex] = { ...provider, keys: updatedKeys };
    this.saveVoiceProvidersState(state);
  },

  getCloudVoice(): string {
    const fallbackDefault = 'EXAVITQu4vr4xnSDxMaL'; // Sarah (Confirmed official premade voice, works on free tier API)
    try {
      const raw = localStorage.getItem(KEYS.cloudVoice);
      if (!raw) return fallbackDefault;
      let voiceVal = raw;
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'string' && parsed.trim()) voiceVal = parsed.trim();
      } catch {
        if (raw.trim()) voiceVal = raw.trim();
      }

      // Auto-migrate restricted library/community voice IDs that fail with 402 on free-tier API accounts
      const restrictedLibraryVoices = [
        '21m00Tcm4TlvDq8ikWAM', // Rachel
        'gOupLcAkjEnguROwi4oS', // Darian (Library voice)
        'OZ0L6eISlOejga3XjDFt', // Talia (Library voice)
        'WQP7cQUF5aAS6Axh5yaa', // Elara (Library voice)
      ];
      if (!voiceVal || restrictedLibraryVoices.includes(voiceVal)) {
        this.saveCloudVoice(fallbackDefault);
        return fallbackDefault;
      }
      return voiceVal;
    } catch {
      return fallbackDefault;
    }
  },

  saveCloudVoice(voice: string): void {
    try {
      localStorage.setItem(KEYS.cloudVoice, voice);
    } catch {
      // ignore
    }
  },

  getWebSearchApiState(): WebSearchApiState {
    const defaultState: WebSearchApiState = {
      mode: 'default',
      customUrl: '',
      customKey: '',
    };
    return read<WebSearchApiState>(KEYS.webSearchApi, defaultState);
  },

  saveWebSearchApiState(state: WebSearchApiState): void {
    write(KEYS.webSearchApi, state);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus-web-search-api-updated', { detail: state }));
      window.dispatchEvent(new Event('storage'));
    }
  },

  getScholarApiState(): ScholarApiState {
    const defaultState: ScholarApiState = {
      mode: 'default',
      customUrl: 'https://api.openalex.org',
      customKey: '',
      provider: 'openalex',
    };
    return read<ScholarApiState>(KEYS.scholarApi, defaultState);
  },

  saveScholarApiState(state: ScholarApiState): void {
    write(KEYS.scholarApi, state);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus-scholar-api-updated', { detail: state }));
      window.dispatchEvent(new Event('storage'));
    }
  },

  getScholarApiConfigs(): Array<{
    provider: 'openalex' | 'semanticscholar' | 'nasaads' | 'arxiv';
    apiKey: string;
    baseUrl: string;
  }> {
    return read<
      Array<{
        provider: 'openalex' | 'semanticscholar' | 'nasaads' | 'arxiv';
        apiKey: string;
        baseUrl: string;
      }>
    >(KEYS.scholarApiConfigs, []);
  },

  saveScholarApiConfigs(
    list: Array<{
      provider: 'openalex' | 'semanticscholar' | 'nasaads' | 'arxiv';
      apiKey: string;
      baseUrl: string;
    }>,
  ): void {
    write(KEYS.scholarApiConfigs, list);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus-scholar-api-configs-updated', { detail: list }));
      window.dispatchEvent(new Event('storage'));
    }
  },

  getWorkflows(): Workflow[] {
    try {
      return read<Workflow[]>(KEYS.workflows, []);
    } catch (e) {
      console.error('Failed to read workflows from storage', e);
      return [];
    }
  },

  saveWorkflows(list: Workflow[]): void {
    try {
      write(KEYS.workflows, list);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexus-workflows-updated', { detail: list }));
        window.dispatchEvent(new Event('storage'));
      }
    } catch (e) {
      console.error('Failed to save workflows to storage', e);
    }
  },

  getWorkflowRunHistory(workflowId: string): WorkflowRunRecord[] {
    try {
      const all = read<Record<string, WorkflowRunRecord[]>>(KEYS.workflowRunHistory, {});
      return Array.isArray(all[workflowId]) ? all[workflowId] : [];
    } catch {
      return [];
    }
  },

  saveWorkflowRun(record: WorkflowRunRecord): void {
    try {
      const sanitizeHistoryText = (val?: string): string | undefined => {
        if (!val) return val;
        const trimmed = val.trim();
        if (trimmed.startsWith('data:image/') || /^data:[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+;base64,/i.test(trimmed)) {
          return '[1 image]';
        }
        return val.length > 500 ? `${val.slice(0, 500)}…` : val;
      };

      const safeRecord: WorkflowRunRecord = {
        ...record,
        finalOutput: sanitizeHistoryText(record.finalOutput),
        steps: Array.isArray(record.steps)
          ? record.steps.map((s) => ({
              ...s,
              outputSummary: sanitizeHistoryText(s.outputSummary) || '',
              error: sanitizeHistoryText(s.error),
            }))
          : [],
      };

      const all = read<Record<string, WorkflowRunRecord[]>>(KEYS.workflowRunHistory, {});
      const list = Array.isArray(all[safeRecord.workflowId]) ? [...all[safeRecord.workflowId]] : [];
      list.unshift(safeRecord);
      all[safeRecord.workflowId] = list.slice(0, 20);

      try {
        localStorage.setItem(KEYS.workflowRunHistory, JSON.stringify(all));
      } catch {
        // Storage full: drop oldest runs and try again
        while (all[safeRecord.workflowId] && all[safeRecord.workflowId].length > 1) {
          all[safeRecord.workflowId].pop();
          try {
            localStorage.setItem(KEYS.workflowRunHistory, JSON.stringify(all));
            return;
          } catch {
            // continue dropping oldest runs
          }
        }
        // If still full, drop oldest runs from other workflows too
        for (const wfId of Object.keys(all)) {
          if (wfId !== safeRecord.workflowId) {
            delete all[wfId];
            try {
              localStorage.setItem(KEYS.workflowRunHistory, JSON.stringify(all));
              return;
            } catch {
              // continue
            }
          }
        }
      }
    } catch (e) {
      console.error('Failed to save workflow run history', e);
    }
  },

  clearWorkflowRunHistory(workflowId: string): void {
    try {
      const all = read<Record<string, WorkflowRunRecord[]>>(KEYS.workflowRunHistory, {});
      delete all[workflowId];
      write(KEYS.workflowRunHistory, all);
    } catch {
      // ignore
    }
  },

  getActiveWebSearchConfig(): { customUrl: string; customKey: string } | null {
    // 1. API Catalog Web Search API state in localStorage (highest priority)
    const state = this.getWebSearchApiState();
    if (state.mode === 'custom' && state.customUrl.trim() && state.customKey.trim()) {
      return {
        customUrl: state.customUrl.trim(),
        customKey: state.customKey.trim(),
      };
    }
    // 2. AI Assistant per-device web api settings as fallback
    const assistantMode = this.getAssistantWebApiMode();
    const assistantUrl = this.getAssistantCustomSearchUrl();
    const assistantKey = this.getAssistantCustomSearchKey();
    if (assistantMode === 'custom' && assistantUrl.trim() && assistantKey.trim()) {
      return {
        customUrl: assistantUrl.trim(),
        customKey: assistantKey.trim(),
      };
    }
    return null;
  },



  getLocations(): SavedItem[] {
    return read<SavedItem[]>(KEYS.locations, []);
  },
  saveLocation(item: SavedItem): SavedItem[] {
    const existing = this.getLocations().filter((s) => s.id !== item.id);
    const updated = [item, ...existing].slice(0, 10);
    write(KEYS.locations, updated);
    return updated;
  },
  removeLocation(id: string): SavedItem[] {
    const updated = this.getLocations().filter((s) => s.id !== id);
    write(KEYS.locations, updated);
    return updated;
  },

  getJarvisConfig(): JarvisSystemConfig {
    const stored = read<Partial<JarvisSystemConfig> | null>(KEYS.jarvisConfig, null);
    if (!stored || !stored.agents) {
      return DEFAULT_JARVIS_CONFIG;
    }
    return {
      deepResearchDefault: stored.deepResearchDefault ?? DEFAULT_JARVIS_CONFIG.deepResearchDefault,
      diagramModeDefault: stored.diagramModeDefault ?? DEFAULT_JARVIS_CONFIG.diagramModeDefault,
      chartModeDefault: stored.chartModeDefault ?? DEFAULT_JARVIS_CONFIG.chartModeDefault,
      imageModeDefault: stored.imageModeDefault ?? DEFAULT_JARVIS_CONFIG.imageModeDefault,
      coderModeDefault:
        stored.coderModeDefault ??
        (stored.agents?.coder?.enabled !== undefined ? stored.agents.coder.enabled : DEFAULT_JARVIS_CONFIG.coderModeDefault),
      customAgents: Array.isArray(stored.customAgents) ? stored.customAgents : [],
      specialistSlots: (() => {
        const rawSlots = Array.isArray(stored.specialistSlots) ? stored.specialistSlots : [];
        return [0, 1, 2].map((idx) => {
          const defaultSlot = DEFAULT_SPECIALIST_SLOT_CONFIGS[idx];
          const userSlot = rawSlots[idx] || (idx === 0 ? stored.specialistConfig : undefined) || {};
          return {
            ...defaultSlot,
            ...userSlot,
            maxTokens: Math.max(64, userSlot.maxTokens || defaultSlot.maxTokens || 2400),
          };
        });
      })(),
      specialistConfig: {
        ...DEFAULT_SPECIALIST_CONFIG,
        ...(stored.specialistConfig || {}),
        maxTokens: Math.max(64, stored.specialistConfig?.maxTokens || DEFAULT_SPECIALIST_CONFIG.maxTokens),
      },
      agents: {
        planner: {
          ...DEFAULT_JARVIS_CONFIG.agents.planner,
          ...(stored.agents.planner || {}),
          maxTokens: Math.max(400, stored.agents.planner?.maxTokens || 500),
          systemPrompt:
            !stored.agents.planner?.systemPrompt ||
            !stored.agents.planner.systemPrompt.includes('needsResearchQuery') ||
            !stored.agents.planner.systemPrompt.includes('needsKnowledgeAgent') ||
            !stored.agents.planner.systemPrompt.includes('needsWikipedia') ||
            !stored.agents.planner.systemPrompt.includes('needsWikidata') ||
            !stored.agents.planner.systemPrompt.includes('wikidataQuery') ||
            !stored.agents.planner.systemPrompt.includes('wikipediaQuery') ||
            !stored.agents.planner.systemPrompt.includes('needsWeather') ||
            !stored.agents.planner.systemPrompt.includes('weatherLocation') ||
            !stored.agents.planner.systemPrompt.includes('CRITICAL COMMAND RESTRICTIONS: Neither Wikidata') ||
            !stored.agents.planner.systemPrompt.includes('CRITICAL JSON FORMAT MANDATE') ||
            !stored.agents.planner.systemPrompt.includes('needsDiagram') ||
            !stored.agents.planner.systemPrompt.includes('needsChart') ||
            !stored.agents.planner.systemPrompt.includes('needsImage') ||
            stored.agents.planner.systemPrompt.includes('"needsChart": false') ||
            !stored.agents.planner.systemPrompt.includes('current date or time') ||
            !stored.agents.planner.systemPrompt.includes('SELF-REFERENTIAL, PERSONAL, ARCHITECTURE & HUMAN-AI COMPARISON INQUIRIES') ||
            !stored.agents.planner.systemPrompt.includes('JARVIS Architecture Knowledge') ||
            !stored.agents.planner.systemPrompt.includes('composed of 10 specialized agents') ||
            stored.agents.planner.systemPrompt.includes('composed of 9 specialized agents') ||
            !stored.agents.planner.systemPrompt.includes('compare me and DeepSeek') ||
            !stored.agents.planner.systemPrompt.includes('whenever needsResearch or needsFactCheck is true') ||
            !stored.agents.planner.systemPrompt.includes('EXPLICIT "/search" OVERRIDE COMMAND') ||
            !stored.agents.planner.systemPrompt.includes('SEARCH INTENT DISTINCTION: PRODUCT/MODEL LINEUP VS RECENT NEWS') ||
            !stored.agents.planner.systemPrompt.includes('Available Slash Commands') ||
            !stored.agents.planner.systemPrompt.includes('USER ATTACHED CONTEXT FILES & FILE-ANALYSIS TASKS') ||
            !stored.agents.planner.systemPrompt.includes('DOCUMENT LIBRARY / "SEARCH MY DOCS" DIRECTIVES') ||
            !stored.agents.planner.systemPrompt.includes('task: a concise goal statement, under 15 words.')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.planner
              : stored.agents.planner.systemPrompt,
          newAgentSystemPrompt:
            !stored.agents.planner?.newAgentSystemPrompt ||
            !stored.agents.planner.newAgentSystemPrompt.includes('STALE-RESULT PREVENTION') ||
            !stored.agents.planner.newAgentSystemPrompt.includes('LATEST UPDATE') ||
            !stored.agents.planner.newAgentSystemPrompt.includes('Live Events')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.newAgentPlanner
              : stored.agents.planner.newAgentSystemPrompt,
        },
        researcher: {
          ...DEFAULT_JARVIS_CONFIG.agents.researcher,
          ...(stored.agents.researcher || {}),
          maxTokens: Math.max(2000, stored.agents.researcher?.maxTokens || 2500),
          systemPrompt:
            !stored.agents.researcher?.systemPrompt ||
            !stored.agents.researcher.systemPrompt.includes('sourceIndex') ||
            !stored.agents.researcher.systemPrompt.includes('PRESERVE EXACT ARTICLE URLS') ||
            !stored.agents.researcher.systemPrompt.includes('eventDate') ||
            !stored.agents.researcher.systemPrompt.includes('DEDUPLICATION') ||
            !stored.agents.researcher.systemPrompt.includes('FAST-CHANGING / FREQUENTLY-UPDATED TOPICS & SOURCE AUTHORITY') ||
            !stored.agents.researcher.systemPrompt.includes('PRODUCT/MODEL LINEUP QUERIES') ||
            !stored.agents.researcher.systemPrompt.includes('Authority First') ||
            stored.agents.researcher.systemPrompt.includes('maximum 20 words') ||
            stored.agents.researcher.systemPrompt.includes('ONE short fact per source')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.researcher
              : stored.agents.researcher.systemPrompt,
        },
        advisor: {
          ...DEFAULT_JARVIS_CONFIG.agents.advisor,
          ...(stored.agents?.advisor || {}),
          maxTokens: Math.max(450, stored.agents?.advisor?.maxTokens || 800),
          systemPrompt:
            !stored.agents?.advisor?.systemPrompt ||
            !stored.agents?.advisor?.systemPrompt?.includes('ADVISOR agent of JARVIS') ||
            !stored.agents?.advisor?.systemPrompt?.includes('Fact Checker') ||
            !stored.agents?.advisor?.systemPrompt?.includes('text-based diagram') ||
            !stored.agents?.advisor?.systemPrompt?.includes('HUMAN-AI & PERSONAL COMPARISONS')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.advisor
              : stored.agents.advisor.systemPrompt,
        },
        factChecker: {
          ...DEFAULT_JARVIS_CONFIG.agents.factChecker,
          ...(stored.agents.factChecker || {}),
          maxTokens: Math.max(1000, stored.agents.factChecker?.maxTokens || 1200),
          systemPrompt:
            !stored.agents.factChecker?.systemPrompt ||
            !stored.agents.factChecker.systemPrompt.includes('dateStatus') ||
            !stored.agents.factChecker.systemPrompt.includes('eventDate') ||
            !stored.agents.factChecker.systemPrompt.includes('Date Status Classification') ||
            !stored.agents.factChecker.systemPrompt.includes('ISSUE SEVERITY & DISTINCTION CLASSIFICATION') ||
            !stored.agents.factChecker.systemPrompt.includes('SINGLE-SOURCE CLAIMS ARE NOT AUTOMATICALLY FABRICATED') ||
            !stored.agents.factChecker.systemPrompt.includes('PLAUSIBLE BUT UNCONFIRMED') ||
            stored.agents.factChecker.systemPrompt.includes('"plausible_unconfirmed": [')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.factChecker
              : stored.agents.factChecker.systemPrompt,
        },
        reviewer: {
          ...DEFAULT_JARVIS_CONFIG.agents.reviewer,
          ...(stored.agents.reviewer || {}),
          systemPrompt:
            !stored.agents.reviewer?.systemPrompt ||
            !stored.agents.reviewer.systemPrompt.includes('TOP N NEWS') ||
            !stored.agents.reviewer.systemPrompt.includes('Global / broad impact') ||
            stored.agents.reviewer?.systemPrompt?.includes('Evaluate completeness and logical structure.')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.reviewer
              : stored.agents.reviewer.systemPrompt,
        },
        finalSynthesizer: {
          ...DEFAULT_JARVIS_CONFIG.agents.finalSynthesizer,
          ...(stored.agents.finalSynthesizer || {}),
          systemPrompt:
            !stored.agents.finalSynthesizer?.systemPrompt ||
            stored.agents.finalSynthesizer?.systemPrompt?.includes('Deliver a direct, elegant, and informative answer in clean Markdown.') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('ADVISOR AGENT OUTPUT') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('Do NOT use LaTeX math syntax') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('CURRENT-YEAR SOURCE PRIORITY RULE') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('RELEVANCE & TOPIC MISMATCH SAFETY CHECK') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('REVIEWER RECOMMENDATIONS & CONTENT SELECTION') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('SPECIFIC COUNT & SHORTFALL EXPLANATION') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('CRITICAL USER IDENTITY & ANTI-MISATTRIBUTION RULE') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('FACT-CHECKER ISSUE SEVERITIES & HEDGING') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('PLAUSIBLE BUT UNCONFIRMED DATES, TIERS & DETAILS') ||
            stored.agents.finalSynthesizer?.systemPrompt?.includes('JARVIS MULTI-AGENT ARCHITECTURE') ||
            stored.agents.finalSynthesizer?.systemPrompt?.includes('REQUIRED SLASH COMMANDS SECTION') ||
            stored.agents.finalSynthesizer?.systemPrompt?.includes('Available Slash Commands') ||
            stored.agents.finalSynthesizer?.systemPrompt?.includes('all 9 specialized agents') ||
            !stored.agents.finalSynthesizer?.systemPrompt?.includes('NO DUPLICATE SOURCES SECTION')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.finalSynthesizer
              : stored.agents.finalSynthesizer.systemPrompt,
          newAgentSystemPrompt:
            !stored.agents.finalSynthesizer?.newAgentSystemPrompt ||
            !stored.agents.finalSynthesizer.newAgentSystemPrompt.includes('CROSS-SPECIALIST CONTRADICTION DETECTION') ||
            !stored.agents.finalSynthesizer.newAgentSystemPrompt.includes('CONTRADICTION RESOLUTION PRIORITY ORDER') ||
            !stored.agents.finalSynthesizer.newAgentSystemPrompt.includes('FORBIDDEN TIE-BREAKER')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.newAgentSynthesizer
              : stored.agents.finalSynthesizer.newAgentSystemPrompt,
        },
        architect: {
          ...DEFAULT_JARVIS_CONFIG.agents.architect,
          ...(stored.agents.architect || {}),
          maxTokens: Math.max(4500, stored.agents.architect?.maxTokens || 4500),
          systemPrompt:
            !stored.agents.architect?.systemPrompt ||
            stored.agents.architect.systemPrompt.includes('viewBox="0 0 800 450"') ||
            !stored.agents.architect.systemPrompt.includes('An unfinished diagram is a failure')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.architect
              : stored.agents.architect.systemPrompt,
        },
        dataAnalyst: {
          ...DEFAULT_JARVIS_CONFIG.agents.dataAnalyst,
          ...(stored.agents?.dataAnalyst || {}),
          maxTokens: Math.max(600, stored.agents?.dataAnalyst?.maxTokens || 800),
          systemPrompt:
            !stored.agents?.dataAnalyst?.systemPrompt ||
            !stored.agents?.dataAnalyst?.systemPrompt?.includes('DATA ANALYST') ||
            !stored.agents?.dataAnalyst?.systemPrompt?.includes('strip the units')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.dataAnalyst
              : stored.agents.dataAnalyst.systemPrompt,
        },
        imageFinder: {
          ...DEFAULT_JARVIS_CONFIG.agents.imageFinder,
          ...(stored.agents?.imageFinder || {}),
          maxTokens: Math.max(120, stored.agents?.imageFinder?.maxTokens || 150),
          systemPrompt:
            !stored.agents?.imageFinder?.systemPrompt ||
            !stored.agents?.imageFinder?.systemPrompt?.includes('IMAGE FINDER') ||
            !stored.agents?.imageFinder?.systemPrompt?.includes('physical subject')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.imageFinder
              : stored.agents.imageFinder.systemPrompt,
        },
        coder: {
          ...DEFAULT_JARVIS_CONFIG.agents.coder,
          ...(stored.agents?.coder || {}),
          enabled:
            stored.agents?.coder?.enabled !== undefined
              ? stored.agents.coder.enabled
              : stored.coderModeDefault !== undefined
                ? stored.coderModeDefault
                : DEFAULT_JARVIS_CONFIG.agents.coder.enabled,
          maxTokens: Math.max(800, stored.agents?.coder?.maxTokens || 2500),
          systemPrompt:
            !stored.agents?.coder?.systemPrompt ||
            !stored.agents?.coder?.systemPrompt?.includes('JARVIS CODER')
              ? DEFAULT_AGENT_SYSTEM_PROMPTS.coder
              : stored.agents.coder.systemPrompt,
        },
      },
    };
  },

  saveJarvisConfig(config: JarvisSystemConfig): void {
    write(KEYS.jarvisConfig, config);
  },

  getJarvisMessages(): JarvisMessage[] {
    return read<JarvisMessage[]>(KEYS.jarvisMessages, []);
  },

  saveJarvisMessages(messages: JarvisMessage[]): void {
    write(KEYS.jarvisMessages, messages.slice(-30));
  },

  clearJarvisMessages(): void {
    write(KEYS.jarvisMessages, []);
  },

  clearAll(): void {
    localStorage.removeItem(KEYS.searches);
    localStorage.removeItem(KEYS.saved);
    localStorage.removeItem(KEYS.locations);
  },

  getEdgeVoice(): string {
    try {
      const raw = localStorage.getItem(KEYS.edgeVoice);
      if (!raw) return 'en-US-AriaNeural';
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'string' && parsed.trim()) return parsed.trim();
      } catch {
        if (raw.trim()) return raw.trim();
      }
      return 'en-US-AriaNeural';
    } catch {
      return 'en-US-AriaNeural';
    }
  },

  saveEdgeVoice(voice: string): void {
    try {
      localStorage.setItem(KEYS.edgeVoice, voice);
    } catch {
      // ignore
    }
  },

  getMultiChatConfig(): MultiChatSystemConfig {
    const stored = read<Partial<MultiChatSystemConfig> | null>(KEYS.multiChatConfig, null);
    if (!stored || !stored.personas) {
      return DEFAULT_MULTICHAT_CONFIG;
    }

    const mergedPersonas: Record<string, MultiChatPersonaConfig> = {};
    const defaultKeys = Object.keys(DEFAULT_MULTICHAT_CONFIG.personas);
    let hasUpgrade = false;

    for (const key of defaultKeys) {
      const defaultPersona = DEFAULT_MULTICHAT_CONFIG.personas[key];
      const userPersona = stored.personas[key];
      if (userPersona) {
        // Automatically upgrade outdated prompts that lack adaptive length rules or contain old telegraphic constraints
        const isOutdatedPrompt =
          !userPersona.systemPrompt ||
          !userPersona.systemPrompt.includes('ADAPTIVE LENGTH RULES') ||
          userPersona.systemPrompt.includes('30 words maximum') ||
          userPersona.systemPrompt.includes('2-3 concise bullet points') ||
          userPersona.systemPrompt.includes('quick bullet points') ||
          userPersona.systemPrompt.includes('mindful bullet points') ||
          !userPersona.systemPrompt.includes('Do NOT compress detailed topics') ||
          !userPersona.systemPrompt.includes('simple acknowledgments');

        // Ensure token limit supports adaptive replies up to ~100 words (defaults to 350)
        const effectiveTokens =
          !userPersona.maxTokens || userPersona.maxTokens < 300
            ? Math.max(defaultPersona.maxTokens, 350)
            : userPersona.maxTokens;

        if (isOutdatedPrompt || effectiveTokens !== userPersona.maxTokens) {
          hasUpgrade = true;
        }

        mergedPersonas[key] = {
          ...defaultPersona,
          ...userPersona,
          systemPrompt: isOutdatedPrompt ? defaultPersona.systemPrompt : userPersona.systemPrompt,
          maxTokens: effectiveTokens,
        };
      } else {
        hasUpgrade = true;
        mergedPersonas[key] = { ...defaultPersona };
      }
    }

    const result: MultiChatSystemConfig = {
      responseLanguage: stored.responseLanguage || 'English',
      personas: mergedPersonas,
    };

    if (hasUpgrade) {
      write(KEYS.multiChatConfig, result);
    }

    return result;
  },

  saveMultiChatConfig(config: MultiChatSystemConfig): void {
    write(KEYS.multiChatConfig, config);
  },

  resetMultiChatConfig(): MultiChatSystemConfig {
    write(KEYS.multiChatConfig, DEFAULT_MULTICHAT_CONFIG);
    return DEFAULT_MULTICHAT_CONFIG;
  },

  getMultiChatMessages(): MultiChatMessage[] {
    return read<MultiChatMessage[]>(KEYS.multiChatMessages, []);
  },

  saveMultiChatMessages(messages: MultiChatMessage[]): void {
    const trimmed = messages.slice(-50);
    write(KEYS.multiChatMessages, trimmed);
    try {
      const sessions = read<MultiChatSession[]>('nexus-multichat-sessions-v1', []);
      const activeId = read<string>('nexus-multichat-active-session-v1', '');
      if (sessions.length > 0 && activeId) {
        const idx = sessions.findIndex((s) => s.id === activeId);
        if (idx !== -1) {
          const existing = sessions[idx];
          const firstQuery = trimmed[0]?.query?.trim();
          const autoTitle =
            existing.title === 'New Board' && firstQuery
              ? firstQuery.slice(0, 38) + (firstQuery.length > 38 ? '…' : '')
              : existing.title;
          sessions[idx] = {
            ...existing,
            title: autoTitle,
            updatedAt: Date.now(),
            messages: trimmed,
          };
          write('nexus-multichat-sessions-v1', sessions);
        }
      }
    } catch {
      // ignore session sync error
    }
  },

  clearMultiChatMessages(): void {
    write(KEYS.multiChatMessages, []);
    try {
      const sessions = read<MultiChatSession[]>('nexus-multichat-sessions-v1', []);
      const activeId = read<string>('nexus-multichat-active-session-v1', '');
      if (sessions.length > 0 && activeId) {
        const idx = sessions.findIndex((s) => s.id === activeId);
        if (idx !== -1) {
          sessions[idx] = {
            ...sessions[idx],
            updatedAt: Date.now(),
            messages: [],
          };
          write('nexus-multichat-sessions-v1', sessions);
        }
      }
    } catch {
      // ignore
    }
  },

  deleteMultiChatMessage(messageId: string): void {
    const current = read<MultiChatMessage[]>(KEYS.multiChatMessages, []);
    const filtered = current.filter((m) => m.id !== messageId);
    this.saveMultiChatMessages(filtered);
  },

  getMultiChatSessions(): MultiChatSession[] {
    const sessions = read<MultiChatSession[]>('nexus-multichat-sessions-v1', []);
    if (sessions.length > 0) return sessions;
    const currentMsgs = this.getMultiChatMessages();
    const firstQuery = currentMsgs[0]?.query?.trim();
    const defaultSession: MultiChatSession = {
      id: 'mc_session_default',
      title: firstQuery ? firstQuery.slice(0, 38) + (firstQuery.length > 38 ? '…' : '') : 'Main Board',
      createdAt: currentMsgs[0]?.timestamp || Date.now(),
      updatedAt: Date.now(),
      messages: currentMsgs,
    };
    write('nexus-multichat-sessions-v1', [defaultSession]);
    write('nexus-multichat-active-session-v1', defaultSession.id);
    return [defaultSession];
  },

  saveMultiChatSessions(sessions: MultiChatSession[]): void {
    write('nexus-multichat-sessions-v1', sessions.slice(0, 15));
  },

  getActiveMultiChatSessionId(): string {
    const sessions = this.getMultiChatSessions();
    const storedId = read<string>('nexus-multichat-active-session-v1', '');
    if (storedId && sessions.some((s) => s.id === storedId)) {
      return storedId;
    }
    const fallbackId = sessions[0]?.id || 'mc_session_default';
    write('nexus-multichat-active-session-v1', fallbackId);
    return fallbackId;
  },

  setActiveMultiChatSessionId(sessionId: string): MultiChatMessage[] {
    const sessions = this.getMultiChatSessions();
    const target = sessions.find((s) => s.id === sessionId) || sessions[0];
    if (!target) return [];
    write('nexus-multichat-active-session-v1', target.id);
    write(KEYS.multiChatMessages, target.messages || []);
    return target.messages || [];
  },

  createMultiChatSession(title?: string): { session: MultiChatSession; sessions: MultiChatSession[] } {
    const sessions = this.getMultiChatSessions();
    const newSession: MultiChatSession = {
      id: `mc_session_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: (title || '').trim() || 'New Board',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    const updated = [newSession, ...sessions].slice(0, 15);
    write('nexus-multichat-sessions-v1', updated);
    write('nexus-multichat-active-session-v1', newSession.id);
    write(KEYS.multiChatMessages, []);
    return { session: newSession, sessions: updated };
  },

  renameMultiChatSession(sessionId: string, newTitle: string): MultiChatSession[] {
    const clean = (newTitle || '').trim().slice(0, 50);
    if (!clean) return this.getMultiChatSessions();
    const sessions = this.getMultiChatSessions().map((s) =>
      s.id === sessionId ? { ...s, title: clean, updatedAt: Date.now() } : s,
    );
    write('nexus-multichat-sessions-v1', sessions);
    return sessions;
  },

  deleteMultiChatSession(sessionId: string): { sessions: MultiChatSession[]; activeId: string; messages: MultiChatMessage[] } {
    const current = this.getMultiChatSessions();
    let remaining = current.filter((s) => s.id !== sessionId);
    if (remaining.length === 0) {
      const fresh: MultiChatSession = {
        id: `mc_session_${Date.now()}`,
        title: 'Main Board',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
      };
      remaining = [fresh];
    }
    write('nexus-multichat-sessions-v1', remaining);
    const currentActiveId = read<string>('nexus-multichat-active-session-v1', '');
    const nextActive = remaining.find((s) => s.id === currentActiveId) || remaining[0];
    write('nexus-multichat-active-session-v1', nextActive.id);
    write(KEYS.multiChatMessages, nextActive.messages || []);
    return {
      sessions: remaining,
      activeId: nextActive.id,
      messages: nextActive.messages || [],
    };
  },

  getMultiChatCategory(): string {
    return read<string>(KEYS.multiChatCategory, 'general');
  },

  saveMultiChatCategory(category: string): void {
    write(KEYS.multiChatCategory, category);
  },

  getMultiChatMemories(): string[] {
    return read<string[]>(KEYS.multiChatMemories, []);
  },

  saveMultiChatMemories(memories: string[]): void {
    write(KEYS.multiChatMemories, memories);
  },

  addMultiChatMemory(memory: string): string[] {
    const trimmed = memory.trim();
    if (!trimmed) return this.getMultiChatMemories();
    const current = this.getMultiChatMemories();
    const updated = [...current, trimmed];
    write(KEYS.multiChatMemories, updated);
    return updated;
  },

  deleteMultiChatMemory(index: number): string[] {
    const current = this.getMultiChatMemories();
    const updated = current.filter((_, idx) => idx !== index);
    write(KEYS.multiChatMemories, updated);
    return updated;
  },

  updateMultiChatMemory(index: number, newText: string): string[] {
    const trimmed = newText.trim();
    if (!trimmed) return this.deleteMultiChatMemory(index);
    const current = this.getMultiChatMemories();
    const updated = current.map((m, idx) => (idx === index ? trimmed : m));
    write(KEYS.multiChatMemories, updated);
    return updated;
  },

  // Generic Permanent Memories aliases for Assistant & MultiChat
  getPermanentMemories(): string[] {
    return this.getMultiChatMemories();
  },

  savePermanentMemories(memories: string[]): void {
    this.saveMultiChatMemories(memories);
  },

  addPermanentMemory(memory: string): string[] {
    return this.addMultiChatMemory(memory);
  },

  deletePermanentMemory(index: number): string[] {
    return this.deleteMultiChatMemory(index);
  },

  updatePermanentMemory(index: number, newText: string): string[] {
    return this.updateMultiChatMemory(index, newText);
  },

  getAssistantLanguage(): string {
    return read<string>('nexus-ai-assistant-language', '');
  },

  setAssistantLanguage(language: string): string {
    const trimmed = language.trim();
    write('nexus-ai-assistant-language', trimmed);
    return trimmed;
  },

  getAssistantTheme(): 'minimal' | 'classic' | 'fulldark' {
    return read<'minimal' | 'classic' | 'fulldark'>('nexus-ai-assistant-theme', 'minimal');
  },

  setAssistantTheme(theme: 'minimal' | 'classic' | 'fulldark'): void {
    write('nexus-ai-assistant-theme', theme);
  },

  getMultiChatTheme(): 'minimal' | 'classic' | 'fulldark' {
    const val = read<string>('nexus-multichat-theme', '');
    if (val === 'minimal' || val === 'classic' || val === 'fulldark') {
      return val;
    }
    return this.getAssistantTheme();
  },

  setMultiChatTheme(theme: 'minimal' | 'classic' | 'fulldark'): void {
    const valid = theme === 'minimal' || theme === 'classic' || theme === 'fulldark' ? theme : 'classic';
    write('nexus-multichat-theme', valid);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus-multichat-theme-changed', { detail: valid }));
    }
  },

  getAssistantMultiChatEnabled(): boolean {
    return read<boolean>('nexus-ai-assistant-multi-chat-enabled', false);
  },

  setAssistantMultiChatEnabled(enabled: boolean): void {
    write('nexus-ai-assistant-multi-chat-enabled', enabled);
  },

  getAssistantArchitectEnabled(): boolean {
    return read<boolean>('nexus-ai-architect-toggle', false);
  },

  setAssistantArchitectEnabled(enabled: boolean): void {
    write('nexus-ai-architect-toggle', enabled);
  },

  getAssistantDataAnalysisEnabled(): boolean {
    return read<boolean>('nexus-ai-data-analysis-toggle', false);
  },

  setAssistantDataAnalysisEnabled(enabled: boolean): void {
    write('nexus-ai-data-analysis-toggle', enabled);
  },

  getAssistantCoderEnabled(): boolean {
    return read<boolean>('nexus-ai-coder-toggle', false);
  },

  setAssistantCoderEnabled(enabled: boolean): void {
    write('nexus-ai-coder-toggle', enabled);
  },

  getAssistantWebFetcherEnabled(): boolean {
    return read<boolean>('nexus-ai-web-fetcher-toggle', false);
  },

  setAssistantWebFetcherEnabled(enabled: boolean): void {
    write('nexus-ai-web-fetcher-toggle', enabled);
  },

  getAssistantWikimediaEnabled(): boolean {
    return read<boolean>('nexus-ai-wikimedia-toggle', false);
  },

  setAssistantWikimediaEnabled(enabled: boolean): void {
    write('nexus-ai-wikimedia-toggle', enabled);
  },

  getAssistantScholarEnabled(): boolean {
    return read<boolean>('nexus-ai-scholar-toggle', false);
  },

  setAssistantScholarEnabled(enabled: boolean): void {
    write('nexus-ai-scholar-toggle', enabled);
  },

  getAssistantTutorEnabled(): boolean {
    return read<boolean>('nexus-ai-tutor-toggle', false);
  },

  setAssistantTutorEnabled(enabled: boolean): void {
    write('nexus-ai-tutor-toggle', enabled);
  },

  getTutorSessions(): Record<string, TutorSession> {
    return read<Record<string, TutorSession>>('nexus-ai-tutor-sessions-v1', {});
  },

  saveTutorSessions(sessions: Record<string, TutorSession>): void {
    write('nexus-ai-tutor-sessions-v1', sessions);
  },

  getAssistantInterviewEnabled(): boolean {
    return read<boolean>('nexus-ai-interview-toggle', false);
  },

  setAssistantInterviewEnabled(enabled: boolean): void {
    write('nexus-ai-interview-toggle', enabled);
  },

  getInterviewSessions(): Record<string, InterviewSession> {
    return read<Record<string, InterviewSession>>('nexus-ai-interview-sessions-v1', {});
  },

  saveInterviewSessions(sessions: Record<string, InterviewSession>): void {
    write('nexus-ai-interview-sessions-v1', sessions);
  },

  getAssistantAutomationEnabled(): boolean {
    return read<boolean>('nexus-ai-automation-toggle', false);
  },

  setAssistantAutomationEnabled(enabled: boolean): void {
    write('nexus-ai-automation-toggle', enabled);
  },

  getAutomationDrafts(): Record<string, AutomationDraft> {
    return read<Record<string, AutomationDraft>>('nexus-ai-automation-drafts-v1', {});
  },

  saveAutomationDrafts(drafts: Record<string, AutomationDraft>): void {
    write('nexus-ai-automation-drafts-v1', drafts);
  },

  getAssistantNewAgentEnabled(): boolean {
    return read<boolean>('nexus-ai-new-agent-toggle', false);
  },

  setAssistantNewAgentEnabled(enabled: boolean): void {
    write('nexus-ai-new-agent-toggle', enabled);
  },

  getAssistantSwarmLiveEnabled(): boolean {
    return read<boolean>('nexus-ai-swarm-live-toggle', false);
  },

  setAssistantSwarmLiveEnabled(enabled: boolean): void {
    write('nexus-ai-swarm-live-toggle', enabled);
  },

  getAssistantVoiceAiEnabled(): boolean {
    return read<boolean>('nexus-ai-voice-ai-toggle', false);
  },

  setAssistantVoiceAiEnabled(enabled: boolean): void {
    write('nexus-ai-voice-ai-toggle', enabled);
  },

  getAssistantAutoRouteEnabled(): boolean {
    return read<boolean>('nexus-ai-auto-route-toggle', false);
  },

  setAssistantAutoRouteEnabled(enabled: boolean): void {
    write('nexus-ai-auto-route-toggle', enabled);
  },

  getAssistantKnowledgeBaseEnabled(): boolean {
    return read<boolean>('nexus-ai-knowledge-base-toggle', false);
  },

  setAssistantKnowledgeBaseEnabled(enabled: boolean): void {
    write('nexus-ai-knowledge-base-toggle', enabled);
  },

  getAssistantAudioAutoSpeak(): boolean {
    return read<boolean>('nexus-ai-audio-auto-speak', false);
  },

  setAssistantAudioAutoSpeak(enabled: boolean): void {
    write('nexus-ai-audio-auto-speak', enabled);
  },

  getAssistantAudioEngine(): 'edge' | 'browser' {
    return read<'edge' | 'browser'>('nexus-ai-audio-engine', 'edge');
  },

  setAssistantAudioEngine(engine: 'edge' | 'browser'): void {
    write('nexus-ai-audio-engine', engine);
  },

  getAssistantAnswerTitleColor(): string | null {
    return read<string | null>('nexus-ai-answer-title-color', null);
  },

  setAssistantAnswerTitleColor(color: string | null): void {
    if (color === null) {
      remove('nexus-ai-answer-title-color');
    } else {
      write('nexus-ai-answer-title-color', color);
    }
  },

  getAssistantAnswerBoxColor(): string | null {
    return read<string | null>('nexus-ai-answer-box-color', null);
  },

  setAssistantAnswerBoxColor(color: string | null): void {
    if (color === null) {
      remove('nexus-ai-answer-box-color');
    } else {
      write('nexus-ai-answer-box-color', color);
    }
  },

  getAssistantAnswerLinkColor(): string | null {
    return read<string | null>('nexus-ai-answer-link-color', null);
  },

  setAssistantAnswerLinkColor(color: string | null): void {
    if (color === null) {
      remove('nexus-ai-answer-link-color');
    } else {
      write('nexus-ai-answer-link-color', color);
    }
  },

  getAssistantImageEnhanceEnabled(): boolean {
    return read<boolean>('nexus-ai-image-enhance-toggle', false);
  },

  setAssistantImageEnhanceEnabled(enabled: boolean): void {
    write('nexus-ai-image-enhance-toggle', enabled);
  },

  getAssistantImageEnhanceTipDismissed(): boolean {
    return read<boolean>('nexus-ai-image-enhance-tip-seen', false);
  },

  setAssistantImageEnhanceTipDismissed(dismissed: boolean): void {
    write('nexus-ai-image-enhance-tip-seen', dismissed);
  },

  getAssistantWebSearchExtendedEnabled(): boolean {
    return read<boolean>('nexus-ai-web-search-extended-toggle', false);
  },

  setAssistantWebSearchExtendedEnabled(enabled: boolean): void {
    write('nexus-ai-web-search-extended-toggle', enabled);
  },

  getAssistantWebSearchExtendedTipDismissed(): boolean {
    return read<boolean>('nexus-ai-web-search-extended-tip-seen', false);
  },

  setAssistantWebSearchExtendedTipDismissed(dismissed: boolean): void {
    write('nexus-ai-web-search-extended-tip-seen', dismissed);
  },

  getAssistantWebApiMode(): 'default' | 'custom' {
    const val = read<string>('nexus-ai-assistant-web-api-mode', 'default');
    return val === 'custom' ? 'custom' : 'default';
  },

  setAssistantWebApiMode(mode: 'default' | 'custom'): void {
    write('nexus-ai-assistant-web-api-mode', mode);
  },

  getAssistantCustomSearchKey(): string {
    return read<string>('nexus-ai-assistant-custom-search-key', '');
  },

  setAssistantCustomSearchKey(key: string): void {
    write('nexus-ai-assistant-custom-search-key', key);
  },

  getAssistantCustomSearchUrl(): string {
    return read<string>('nexus-ai-assistant-custom-search-url', '');
  },

  setAssistantCustomSearchUrl(url: string): void {
    write('nexus-ai-assistant-custom-search-url', url);
  },

  getSmartMemoryMaxLength(): number {
    const val = read<number>('nexus-ai-smart-memory-max-length', 2200);
    if (typeof val !== 'number' || isNaN(val)) return 2200;
    return Math.max(500, Math.min(15000, Math.round(val)));
  },

  setSmartMemoryMaxLength(value: number): number {
    const clamped = Math.max(500, Math.min(15000, Math.round(value)));
    write('nexus-ai-smart-memory-max-length', clamped);
    return clamped;
  },

  getAssistantThinkingEffort(): AssistantThinkingEffort {
    return getAssistantThinkingEffort();
  },

  setAssistantThinkingEffort(value: 'default' | 'medium' | 'high'): void {
    setAssistantThinkingEffort(value);
  },

  getMultiChatResponseLanguage(): string {
    const cfg = this.getMultiChatConfig();
    return cfg.responseLanguage || 'English';
  },

  setMultiChatResponseLanguage(language: string): string {
    const cfg = this.getMultiChatConfig();
    const updated = language.trim() || 'English';
    cfg.responseLanguage = updated;
    this.saveMultiChatConfig(cfg);
    return updated;
  },

  // ==========================================
  // DOCUMENT LIBRARY & RAG VECTOR MEMORY
  // ==========================================

  getDocumentLibrary(): LibraryDocument[] {
    return read<LibraryDocument[]>(KEYS.documentLibrary, []);
  },

  saveDocumentLibrary(documents: LibraryDocument[]): void {
    write(KEYS.documentLibrary, documents);
  },

  getDocumentRagSettings(): DocumentRagSettings {
    return read<DocumentRagSettings>(KEYS.documentRagSettings, {
      enabled: false,
      mode: 'all',
    });
  },

  saveDocumentRagSettings(settings: DocumentRagSettings): void {
    write(KEYS.documentRagSettings, settings);
  },

  // ==========================================
  // PARALLAX 20-AGENT SWARM
  // ==========================================

  getParallaxConfig(): ParallaxSystemConfig {
    const stored = read<Partial<ParallaxSystemConfig> | null>(KEYS.parallaxConfig, null);
    if (!stored || !stored.agents) {
      return DEFAULT_PARALLAX_CONFIG;
    }

    const mergedAgents: Record<string, ParallaxAgentConfig> = {};
    const defaultKeys = Object.keys(DEFAULT_PARALLAX_AGENTS);

    for (const key of defaultKeys) {
      const def = DEFAULT_PARALLAX_AGENTS[key];
      const custom = stored.agents[key];
      if (custom) {
        mergedAgents[key] = {
          ...def,
          ...custom,
          name: def.name,
          initials: def.initials,
          accentColor: def.accentColor,
          hasToolAccess: def.hasToolAccess, // enforce strictly in code
          voice: custom.voice || def.voice,
        };
      } else {
        mergedAgents[key] = { ...def };
      }
    }

    return { agents: mergedAgents };
  },

  saveParallaxConfig(config: ParallaxSystemConfig): void {
    write(KEYS.parallaxConfig, config);
  },

  resetParallaxConfig(): ParallaxSystemConfig {
    write(KEYS.parallaxConfig, DEFAULT_PARALLAX_CONFIG);
    return DEFAULT_PARALLAX_CONFIG;
  },

  updateParallaxAgent(id: string, updates: Partial<ParallaxAgentConfig>): ParallaxSystemConfig {
    const current = this.getParallaxConfig();
    if (current.agents[id]) {
      current.agents[id] = {
        ...current.agents[id],
        ...updates,
      };
      this.saveParallaxConfig(current);
    }
    return current;
  },

  getParallaxSessions(): ParallaxSession[] {
    return read<ParallaxSession[]>(KEYS.parallaxSessions, []);
  },

  saveParallaxSession(session: ParallaxSession): void {
    const list = this.getParallaxSessions();
    const updated = [session, ...list.filter((s) => s.id !== session.id)].slice(0, 20);
    write(KEYS.parallaxSessions, updated);
  },

  clearParallaxSessions(): void {
    write(KEYS.parallaxSessions, []);
  },

  deleteParallaxSession(id: string): void {
    const list = this.getParallaxSessions();
    const updated = list.filter((s) => s.id !== id);
    write(KEYS.parallaxSessions, updated);
  },

  getParallaxSwarmSize(): ParallaxSwarmSize {
    try {
      const raw = read<unknown>(KEYS.parallaxSwarmSize, 20);
      const num = typeof raw === 'number' ? raw : Number(raw);
      return isValidSwarmSize(num) ? num : 20;
    } catch {
      return 20;
    }
  },

  saveParallaxSwarmSize(size: ParallaxSwarmSize): void {
    try {
      const validSize: ParallaxSwarmSize = isValidSwarmSize(size) ? size : 20;
      write(KEYS.parallaxSwarmSize, validSize);
    } catch {
      // ignore storage errors
    }
  },

  getParallaxGenesisSettings(): ParallaxGenesisSettings {
    const createDefaultSlots = (): ParallaxGenesisSlot[] =>
      Array.from({ length: 20 }, () => ({ providerId: 'auto', modelId: '' }));
    try {
      const raw = read<Partial<ParallaxGenesisSettings> | null>(KEYS.parallaxGenesis, null);
      if (!raw || typeof raw !== 'object') {
        return { slots: createDefaultSlots(), maxSearches: 10 };
      }
      const rawSlots = Array.isArray(raw.slots) ? raw.slots : [];
      const slots: ParallaxGenesisSlot[] = Array.from({ length: 20 }, (_, idx) => {
        const item = rawSlots[idx];
        if (item && typeof item === 'object' && typeof item.providerId === 'string' && item.providerId.trim()) {
          return {
            providerId: item.providerId.trim(),
            modelId: typeof item.modelId === 'string' ? item.modelId.trim() : '',
          };
        }
        return { providerId: 'auto', modelId: '' };
      });
      const rawMax = typeof raw.maxSearches === 'number' ? raw.maxSearches : Number(raw.maxSearches);
      const maxSearches = Number.isNaN(rawMax)
        ? 10
        : Math.max(0, Math.min(18, Math.round(rawMax)));
      return { slots, maxSearches };
    } catch {
      return { slots: createDefaultSlots(), maxSearches: 10 };
    }
  },

  saveParallaxGenesisSettings(settings: ParallaxGenesisSettings): void {
    try {
      const rawSlots = Array.isArray(settings?.slots) ? settings.slots : [];
      const slots: ParallaxGenesisSlot[] = Array.from({ length: 20 }, (_, idx) => {
        const item = rawSlots[idx];
        if (item && typeof item === 'object' && typeof item.providerId === 'string' && item.providerId.trim()) {
          return {
            providerId: item.providerId.trim(),
            modelId: typeof item.modelId === 'string' ? item.modelId.trim() : '',
          };
        }
        return { providerId: 'auto', modelId: '' };
      });
      const rawMax = typeof settings?.maxSearches === 'number' ? settings.maxSearches : Number(settings?.maxSearches);
      const maxSearches = Number.isNaN(rawMax)
        ? 10
        : Math.max(0, Math.min(18, Math.round(rawMax)));
      write(KEYS.parallaxGenesis, { slots, maxSearches });
    } catch {
      // ignore storage errors
    }
  },

  getParallaxWebSearchMode(): 'default' | 'custom' {
    const val = read<string>(KEYS.parallaxWebSearchMode, 'default');
    return val === 'custom' ? 'custom' : 'default';
  },

  setParallaxWebSearchMode(mode: 'default' | 'custom'): void {
    write(KEYS.parallaxWebSearchMode, mode === 'custom' ? 'custom' : 'default');
  },

  getParallaxWebSearchUrl(): string {
    return read<string>(KEYS.parallaxWebSearchUrl, '');
  },

  setParallaxWebSearchUrl(url: string): void {
    write(KEYS.parallaxWebSearchUrl, url);
  },

  getParallaxWebSearchKey(): string {
    return read<string>(KEYS.parallaxWebSearchKey, '');
  },

  setParallaxWebSearchKey(key: string): void {
    write(KEYS.parallaxWebSearchKey, key);
  },

  getAssistantCommanderEnabled(): boolean {
    return read<boolean>('nexus-ai-commander-toggle', false);
  },

  setAssistantCommanderEnabled(enabled: boolean): void {
    write('nexus-ai-commander-toggle', enabled);
  },

  getCommanderConfig(): CommanderConfig {
    const stored = read<Partial<CommanderConfig> | null>(KEYS.commanderConfig, null);
    if (!stored) {
      return DEFAULT_COMMANDER_CONFIG;
    }
    const manualConfig = stored.manualConfig || {};
    return {
      mode: stored.mode === 'manual' ? 'manual' : 'auto',
      effortLevel: stored.effortLevel === 'small' || stored.effortLevel === 'high' ? stored.effortLevel : 'medium',
      modelId: stored.modelId || '',
      alphaModelId: stored.alphaModelId || manualConfig.alphaModelId || '',
      betaModelId: stored.betaModelId || manualConfig.betaModelId || '',
      synthesizerModelId: stored.synthesizerModelId || manualConfig.synthesizerModelId || '',
      alphaEnabled: stored.alphaEnabled !== undefined ? Boolean(stored.alphaEnabled) : true,
      betaEnabled: stored.betaEnabled !== undefined ? Boolean(stored.betaEnabled) : true,
      synthesizerEnabled: stored.synthesizerEnabled !== undefined ? Boolean(stored.synthesizerEnabled) : true,
      systemPrompts: {
        ...DEFAULT_COMMANDER_CONFIG.systemPrompts,
        ...(stored.systemPrompts || {}),
      },
      manualConfig: {
        ...DEFAULT_COMMANDER_CONFIG.manualConfig,
        ...manualConfig,
        alphaModelId: manualConfig.alphaModelId || stored.alphaModelId || '',
        betaModelId: manualConfig.betaModelId || stored.betaModelId || '',
        synthesizerModelId: manualConfig.synthesizerModelId || stored.synthesizerModelId || '',
        synthesizerDirectives: manualConfig.synthesizerDirectives ?? DEFAULT_COMMANDER_CONFIG.manualConfig.synthesizerDirectives,
      },
    };
  },

  saveCommanderConfig(config: CommanderConfig): void {
    write(KEYS.commanderConfig, config);
  },

  resetCommanderConfig(): CommanderConfig {
    write(KEYS.commanderConfig, DEFAULT_COMMANDER_CONFIG);
    return DEFAULT_COMMANDER_CONFIG;
  },

  getCommanderEffortLevel(): CommanderEffortLevel {
    const cfg = this.getCommanderConfig();
    return cfg.effortLevel || 'medium';
  },

  setCommanderEffortLevel(level: CommanderEffortLevel): CommanderConfig {
    const cfg = this.getCommanderConfig();
    cfg.effortLevel = level;
    this.saveCommanderConfig(cfg);
    return cfg;
  },

  getCommanderAgentEnabled(agentId: 'alpha' | 'beta' | 'synthesizer'): boolean {
    const cfg = this.getCommanderConfig();
    if (agentId === 'alpha') return cfg.alphaEnabled ?? true;
    if (agentId === 'beta') return cfg.betaEnabled ?? true;
    if (agentId === 'synthesizer') return cfg.synthesizerEnabled ?? true;
    return true;
  },

  setCommanderAgentEnabled(agentId: 'alpha' | 'beta' | 'synthesizer', enabled: boolean): CommanderConfig {
    const cfg = this.getCommanderConfig();
    if (agentId === 'alpha') {
      cfg.alphaEnabled = enabled;
    } else if (agentId === 'beta') {
      cfg.betaEnabled = enabled;
    } else if (agentId === 'synthesizer') {
      cfg.synthesizerEnabled = enabled;
    }
    this.saveCommanderConfig(cfg);
    return cfg;
  },

  getCommanderAgentModel(agentId: 'commander' | 'alpha' | 'beta' | 'synthesizer'): string {
    const cfg = this.getCommanderConfig();
    if (agentId === 'commander') {
      return cfg.modelId || '';
    } else if (agentId === 'alpha') {
      return cfg.alphaModelId || cfg.manualConfig.alphaModelId || '';
    } else if (agentId === 'beta') {
      return cfg.betaModelId || cfg.manualConfig.betaModelId || '';
    } else if (agentId === 'synthesizer') {
      return cfg.synthesizerModelId || cfg.manualConfig.synthesizerModelId || '';
    }
    return '';
  },

  setCommanderAgentModel(agentId: 'commander' | 'alpha' | 'beta' | 'synthesizer', modelId: string): CommanderConfig {
    const cfg = this.getCommanderConfig();
    const cleanId = (modelId || '').trim();
    if (agentId === 'commander') {
      cfg.modelId = cleanId;
    } else if (agentId === 'alpha') {
      cfg.alphaModelId = cleanId;
      cfg.manualConfig.alphaModelId = cleanId;
    } else if (agentId === 'beta') {
      cfg.betaModelId = cleanId;
      cfg.manualConfig.betaModelId = cleanId;
    } else if (agentId === 'synthesizer') {
      cfg.synthesizerModelId = cleanId;
      cfg.manualConfig.synthesizerModelId = cleanId;
    }
    this.saveCommanderConfig(cfg);
    return cfg;
  },

  // ==========================================
  // SKILLS MANAGER (PART A)
  // ==========================================

  getSkills(): Skill[] {
    try {
      const raw = read<unknown>(SKILLS_STORAGE_KEY, []);
      if (!Array.isArray(raw)) return [];
      const valid: Skill[] = [];
      let enabledCount = 0;
      for (const item of raw) {
        if (valid.length >= MAX_SKILLS) break;
        const sanitized = sanitizeSkillItem(item);
        if (!sanitized) continue;
        if (sanitized.enabled) {
          if (enabledCount >= MAX_ENABLED_SKILLS) {
            sanitized.enabled = false;
          } else {
            enabledCount++;
          }
        }
        valid.push(sanitized);
      }
      return valid;
    } catch {
      return [];
    }
  },

  saveSkills(list: Skill[]): void {
    try {
      if (!Array.isArray(list)) return;
      const sanitizedList: Skill[] = [];
      let enabledCount = 0;
      for (const item of list) {
        if (sanitizedList.length >= MAX_SKILLS) break;
        const sanitized = sanitizeSkillItem(item);
        if (!sanitized) continue;
        if (sanitized.enabled) {
          if (enabledCount >= MAX_ENABLED_SKILLS) {
            sanitized.enabled = false;
          } else {
            enabledCount++;
          }
        }
        sanitizedList.push(sanitized);
      }
      write(SKILLS_STORAGE_KEY, sanitizedList);
      dispatchSkillsChanged();
    } catch {
      // ignore storage write errors
    }
  },

  addSkill(skill: Skill): Skill[] {
    try {
      const current = this.getSkills();
      if (current.length >= MAX_SKILLS) {
        throw new Error(`Maximum of ${MAX_SKILLS} skills reached. Delete one skill to add a new one.`);
      }
      if (skill && skill.kind === 'pasted') {
        const trimmedName = typeof skill.name === 'string' ? skill.name.trim().slice(0, 60) : '';
        if (!trimmedName) {
          throw new Error('Skill name cannot be empty.');
        }
        const cleanedText = typeof skill.text === 'string' ? cleanSkillTextInput(skill.text).trim() : '';
        if (!cleanedText) {
          throw new Error('Skill text cannot be empty.');
        }
        if (cleanedText.length > MAX_SKILL_CHARS) {
          throw new Error('Too long. Shorten the text.');
        }
      }
      const sanitized = sanitizeSkillItem(skill);
      if (!sanitized) {
        throw new Error('Invalid skill data.');
      }
      const enabledCount = current.filter((s) => s.enabled).length;
      if (sanitized.enabled && enabledCount >= MAX_ENABLED_SKILLS) {
        sanitized.enabled = false;
      }
      const updated = [sanitized, ...current.filter((s) => s.id !== sanitized.id)].slice(0, MAX_SKILLS);
      write(SKILLS_STORAGE_KEY, updated);
      dispatchSkillsChanged();
      return updated;
    } catch (err) {
      if (err instanceof Error) throw err;
      return this.getSkills();
    }
  },

  updateSkill(id: string, changes: { name?: string; text?: string }): Skill | null {
    try {
      const current = this.getSkills();
      const index = current.findIndex((s) => s.id === id);
      if (index === -1) return null;

      const existing = current[index];
      const isPasted = existing.kind === 'pasted';

      let nextName = existing.name;
      if (changes.name !== undefined) {
        const trimmedName = changes.name.trim().slice(0, 60);
        if (!trimmedName) {
          throw new Error('Skill name cannot be empty.');
        }
        nextName = trimmedName;
      }

      let nextText = existing.text;
      let nextChars = existing.chars;
      if (changes.text !== undefined && isPasted) {
        const cleanedText = cleanSkillTextInput(changes.text).trim();
        if (!cleanedText) {
          throw new Error('Skill text cannot be empty.');
        }
        if (cleanedText.length > MAX_SKILL_CHARS) {
          throw new Error('Too long. Shorten the text.');
        }
        nextText = cleanedText;
        nextChars = cleanedText.length;
      }

      const updatedSkill: Skill = {
        ...existing,
        name: nextName,
        text: nextText,
        chars: nextChars,
        enabled: existing.enabled,
        addedAt: existing.addedAt,
        kind: isPasted ? 'pasted' : existing.kind || 'github',
      };

      const nextList = current.map((s, idx) => (idx === index ? updatedSkill : s));
      write(SKILLS_STORAGE_KEY, nextList);
      dispatchSkillsChanged();
      return updatedSkill;
    } catch (err) {
      if (err instanceof Error) throw err;
      return null;
    }
  },

  deleteSkill(id: string): Skill[] {
    try {
      const current = this.getSkills();
      const updated = current.filter((s) => s.id !== id);
      write(SKILLS_STORAGE_KEY, updated);
      dispatchSkillsChanged();
      return updated;
    } catch {
      return this.getSkills();
    }
  },

  setSkillEnabled(id: string, enabled: boolean): Skill[] {
    try {
      const current = this.getSkills();
      const target = current.find((s) => s.id === id);
      if (!target) return current;
      if (enabled && !target.enabled) {
        const enabledCount = current.filter((s) => s.enabled && s.id !== id).length;
        if (enabledCount >= MAX_ENABLED_SKILLS) {
          throw new Error('Max 3 skills can be ON at the same time. Turn one off first.');
        }
      }
      const updated = current.map((s) => (s.id === id ? { ...s, enabled: Boolean(enabled) } : s));
      write(SKILLS_STORAGE_KEY, updated);
      dispatchSkillsChanged();
      return updated;
    } catch (err) {
      if (err instanceof Error) throw err;
      return this.getSkills();
    }
  },

  renameSkill(id: string, name: string): Skill[] {
    try {
      const cleanName = (name || '').trim().slice(0, 60);
      if (!cleanName) return this.getSkills();
      const current = this.getSkills();
      const updated = current.map((s) => (s.id === id ? { ...s, name: cleanName } : s));
      write(SKILLS_STORAGE_KEY, updated);
      dispatchSkillsChanged();
      return updated;
    } catch {
      return this.getSkills();
    }
  },
};

export const getWorkflows = (): Workflow[] => storage.getWorkflows();
export const saveWorkflows = (list: Workflow[]): void => storage.saveWorkflows(list);

