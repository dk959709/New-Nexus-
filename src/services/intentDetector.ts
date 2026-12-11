/**
 * NEXUS Query Intent Detection
 * 
 * Performs deterministic, lightweight classification of user queries using
 * local application code without calling OpenRouter or DeepSeek.
 */

export interface QueryIntent {
  query: string;
  videoIntent: boolean;
  imageIntent: boolean;
  knowledgeIntent: boolean;
  webIntent: boolean;
  isVideo?: boolean;
  isImage?: boolean;
  isKnowledge?: boolean;
  primaryCategory: 'video' | 'image' | 'knowledge' | 'web';
  cleanTopic: string;
}

const VIDEO_REGEX = /\b(video|videos|watch|clip|clips|footage|trailer|gameplay|stream|movie|animation|short|shorts|play|yt|youtube)\b/i;
const IMAGE_REGEX = /\b(image|images|photo|photos|picture|pictures|pic|pics|wallpaper|wallpapers|art|illustration|diagram|gallery|render|visual|photo gallery|portrait)\b/i;
const KNOWLEDGE_REGEX = /\b(who is|who was|what is|what was|what are|define|definition|explain|how does|why is|why do|history of|biography|concept|theory|einstein|albert einstein|newton|quantum|dna|evolution|physics|chemistry|wikipedia|wiki|black hole|nasa|space|mars|universe|galaxy)\b/i;
const NEWS_REGEX = /\b(news|latest|today|breaking|recent|headlines|update|updates)\b/i;

export function detectQueryIntent(query: string): QueryIntent {
  const trimmed = query.trim();
  const q = trimmed.toLowerCase();

  const hasVideo = VIDEO_REGEX.test(q);
  const hasImage = IMAGE_REGEX.test(q);
  const hasKnowledge = KNOWLEDGE_REGEX.test(q);
  const hasNews = NEWS_REGEX.test(q);

  let primaryCategory: 'video' | 'image' | 'knowledge' | 'web' = 'web';
  if (hasVideo) {
    primaryCategory = 'video';
  } else if (hasImage) {
    primaryCategory = 'image';
  } else if (hasKnowledge) {
    primaryCategory = 'knowledge';
  } else if (hasNews) {
    primaryCategory = 'web';
  }

  // Clean stripped topic for media searches
  let cleanTopic = trimmed
    .replace(new RegExp(VIDEO_REGEX.source, 'gi'), '')
    .replace(new RegExp(IMAGE_REGEX.source, 'gi'), '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanTopic) {
    cleanTopic = trimmed;
  }

  return {
    query: trimmed,
    videoIntent: hasVideo,
    imageIntent: hasImage,
    knowledgeIntent: hasKnowledge,
    webIntent: true,
    isVideo: hasVideo,
    isImage: hasImage,
    isKnowledge: hasKnowledge,
    primaryCategory,
    cleanTopic,
  };
}

export type AutoRouteTarget =
  | 'image'
  | 'scholar'
  | 'coder'
  | 'architect'
  | 'dataAnalyst'
  | 'webfetcher'
  | 'search'
  | 'general';

export interface AutoRouteDecision {
  target: AutoRouteTarget;
  label: string;
  reason: string;
}

const DIRECT_URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/i;
const IMAGE_GEN_ACTION_REGEX = /\b(generate|create|draw|paint|render|sketch|design|make|illustrate|visualize)\s+(?:me\s+)?(?:a|an|some|the)?\s*(?:[\w-]+\s+){0,4}?(image|photo|photograph|picture|wallpaper|illustration|logo|poster|portrait|artwork|icon|banner|concept art|3d render)\b/i;
const SCHOLAR_REGEX = /\b(research paper|research papers|academic paper|academic papers|papers? on|papers? about|literature review|peer[- ]reviewed|arxiv|pubmed|semantic scholar|doi\b|citations? for|meta[- ]analysis|systematic review|journal article|scholarly)\b/i;
const ARCHITECT_REGEX = /\b(architecture diagram|system design diagram|system architecture|flowchart|sequence diagram|entity relationship|erd\b|svg diagram|block diagram|microservices architecture|network topology|blueprint diagram)\b/i;
const DATA_ANALYST_REGEX = /\b(bar chart|line chart|pie chart|scatter plot|plot a|chart of|graph of|visualize (?:the )?data|compare (?:the )?(?:stats|metrics|numbers|benchmarks)|data analysis|dataset|csv analysis|breakdown chart|trend chart|quarterly revenue)\b/i;
const CODER_REGEX = /(```[\s\S]*```|\b(write|build|create|implement|code|develop|refactor|debug|fix|optimize|convert|scaffold)\s+(?:me\s+)?(?:a|an|the|this)?\s*(?:[\w-]+\s+){0,3}?(code|script|function|component|app|web app|website|landing page|dashboard|game|calculator|api|endpoint|regex|sql query|hook|class|algorithm|typescript|javascript|python|react|html|css|bash|dockerfile)\b|\b(typeerror|referenceerror|syntaxerror|stack trace|npm run|compile error|unit test|jest|vitest|tailwind css|sql query)\b)/i;
const REALTIME_SEARCH_REGEX = /\b(latest|today|yesterday|tonight|right now|current|currently|breaking|news|headlines|2025|2026|2027|price of|stock price|weather in|score of|who won|release date|announced|trending|live update|exchange rate|compare latest)\b/i;

const UP_TO_DATE_CODING_DOCS_REGEX = new RegExp(
  [
    '\\b(?:latest|newest|up[\\s-]?to[\\s-]?date|current|recent|new)\\s+(?:version|release|docs?|documentation|api|apis|sdk|library|libraries|framework|package|packages|syntax|features?|changes?|breaking\\s+changes?|migration)\\b',
    '\\b(?:official\\s+docs?|documentation\\s+for|api\\s+reference|changelog|release\\s+notes|migration\\s+guide|check\\s+(?:the\\s+)?docs|search\\s+(?:the\\s+)?docs|look\\s+up\\s+(?:the\\s+)?docs)\\b',
    '\\b(?:next\\.?js\\s*(?:15|16)|react\\s*(?:19|20)|tailwind\\s*v?4|svelte\\s*5|vue\\s*4|angular\\s*(?:19|20)|typescript\\s*(?:5\\.[6-9]|6)|node\\.?js\\s*(?:22|23|24)|python\\s*3\\.1[3-9]|gemini\\s*[234]|openai\\s+responses\\s+api)\\b',
    '(?=.*\\b(?:2025|2026|2027)\\b)(?=.*\\b(?:docs?|documentation|api|sdk|library|libraries|framework|release|version|package|npm|pip|cargo|syntax|migration)\\b)',
  ].join('|'),
  'i',
);

/**
 * Returns true only when a coding prompt explicitly asks for up-to-date documentation,
 * recent library/framework versions, release notes, or current API references.
 */
export function needsUpToDateCodingDocs(prompt: string): boolean {
  if (!prompt || typeof prompt !== 'string') return false;
  return UP_TO_DATE_CODING_DOCS_REGEX.test(prompt.trim());
}

/**
 * Deterministic Smart Auto-Router built on detectQueryIntent.
 * Classifies an Assistant prompt and picks the best specialist pipeline.
 */
export function classifyAssistantAutoRoute(prompt: string): AutoRouteDecision {
  const trimmed = prompt.trim();
  const baseIntent = detectQueryIntent(trimmed);

  // 1. Explicit image creation prompt
  if (IMAGE_GEN_ACTION_REGEX.test(trimmed)) {
    return {
      target: 'image',
      label: 'Image Gen',
      reason: 'Detected image creation request',
    };
  }

  // 2. Academic / research paper lookup
  if (SCHOLAR_REGEX.test(trimmed)) {
    return {
      target: 'scholar',
      label: 'Scholar',
      reason: 'Detected academic research & paper query',
    };
  }

  // 3. Direct URL analysis (unless primarily asking to code)
  if (DIRECT_URL_REGEX.test(trimmed) && !CODER_REGEX.test(trimmed)) {
    return {
      target: 'webfetcher',
      label: 'Web Fetcher',
      reason: 'Detected direct webpage URL to inspect',
    };
  }

  // 4. Architecture / SVG diagram request
  if (ARCHITECT_REGEX.test(trimmed)) {
    return {
      target: 'architect',
      label: 'Architect',
      reason: 'Detected system architecture or diagram request',
    };
  }

  // 5. Data analysis & chart visualization request
  if (DATA_ANALYST_REGEX.test(trimmed)) {
    return {
      target: 'dataAnalyst',
      label: 'Data Analysis',
      reason: 'Detected metrics or chart visualization request',
    };
  }

  // 6. Coding / interactive app / debugging request
  if (CODER_REGEX.test(trimmed)) {
    return {
      target: 'coder',
      label: 'Coder + Canvas',
      reason: 'Detected software engineering or interactive build task',
    };
  }

  // 7. Real-time web search or live factual lookup
  if (
    REALTIME_SEARCH_REGEX.test(trimmed) ||
    (baseIntent.primaryCategory === 'web' && /\b(who is|what is the latest|where to|best \w+ in|review of|vs\.?\s+\w+\s+202\d)\b/i.test(trimmed))
  ) {
    return {
      target: 'search',
      label: 'Web Search',
      reason: 'Detected live web or current-event lookup',
    };
  }

  // 8. Fallback: General Assistant reasoning
  return {
    target: 'general',
    label: 'General',
    reason: 'Best suited for direct reasoning and conversation',
  };
}

