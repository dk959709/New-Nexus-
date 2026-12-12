import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  Send,
  Trash2,
  Plus,
  Brain,
  BookOpen,
  GraduationCap,
  Briefcase,
  Globe,
  Image as ImageIcon,
  Sparkles,
  Download,
  Maximize2,
  ExternalLink,
  Cpu,
  AlertTriangle,
  Check,
  Volume2,
  Radio,
  Loader2,
  Copy,
  Search,
  ChevronDown,
  ChevronUp,
  Settings as SettingsIcon,
  Edit3,
  X,
  Bookmark,
  Languages,
  RotateCcw,
  Palette,
  MessagesSquare,
  Bot,
  FlaskConical,
  Layers,
  BarChart3,
  Code2,
  Sliders,
  Plug,
  Eye,
  EyeOff,
  AlertCircle,
  Key,
  Square,
  Layers3,
  Shield,
  ArrowUp,
  Paperclip,
  FileText,
  History,
  Wand2,
  Database,
} from 'lucide-react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '@/services/api';
import { storage, DEFAULT_COMMANDER_CONFIG, getAssistantThinkingEffort, setAssistantThinkingEffort, MAX_ENABLED_SKILLS } from '@/lib/storage';
import { buildActiveSkillsText, estimateTokens } from '@/lib/skills';
import { copyToClipboard, formatMarkdownToRichHtml } from '@/lib/clipboard';
import { playTapSound } from '@/lib/audio';
import { ErrorMessage } from '@/components';
import { FormattedText } from '@/components/jarvis/FormattedText';
import { stripTierLabels, cleanMarkdownForSpeech } from '@/lib/format';
import { synthesizeCloudVoiceAudio } from '@/lib/voiceProviderUtils';
import { synthesizeEdgeAudio } from '@/lib/edgeTtsUtils';
import { generateStudioImage, enhanceImagePromptWithAI } from '@/services/imageGenerationService';
import { executeMultiChatTurn } from '@/services/multiChatOrchestrator';
import { runJarvisPipeline } from '@/services/jarvisOrchestrator';
import { JarvisSvgDiagram } from '@/components/jarvis/JarvisSvgDiagram';
import { JarvisChartCard } from '@/components/jarvis/JarvisChartCard';
import { searchWikimediaCommons } from '@/services/media';
import { extractPdfText, formatAttachmentSize, formatPromptWithAttachments } from '@/services/jarvisAttachmentService';
import {
  saveImageToDb,
  loadImageFromDb,
  deleteImageFromDb,
  isIndexedDbAvailable,
} from '@/lib/imageDb';
import { SwarmLiveFeed } from '@/components/assistant/SwarmLiveFeed';
import {
  CommanderLiveFeed,
  type CommanderFeedSavedState,
} from '@/components/assistant/CommanderLiveFeed';
import {
  LiveArtifactCanvas,
  extractArtifactsFromMessage,
  type CanvasArtifact,
} from '@/components/assistant/LiveArtifactCanvas';
import { TutorSessionCard } from '@/components/assistant/TutorSessionCard';
import { InterviewSessionCard } from '@/components/assistant/InterviewSessionCard';
import { AutomationStudioCard } from '@/components/assistant/automation/AutomationStudioCard';
import {
  buildTutorDirective,
  buildTutorKickoff,
  buildTutorQuickPrompt,
  capTutorSessions,
  createTutorSession,
  getTutorStageForAction,
  normalizeTutorSessions,
  type TutorQuickAction,
} from '@/lib/tutor';
import {
  advanceInterviewSessionForTurn,
  buildInterviewDirective,
  buildInterviewKickoff,
  buildInterviewQuickPrompt,
  capInterviewSessions,
  createInterviewSession,
  inferInterviewSessionFromMessage,
  normalizeInterviewSessions,
  type InterviewQuickAction,
} from '@/lib/interview';
import {
  capAutomationDrafts,
  createAutomationDraft,
  diffWorkflows,
  normalizeAutomationDrafts,
  updateAutomationDraft,
} from '@/lib/automation';
import { createAutomationPlan, editAutomationPlan } from '@/services/automationPlanner';
import { getTargetProviderConfig } from '@/services/commanderOrchestrator';
import {
  enhanceCommanderPlan,
  enhanceAlphaDirectives,
  enhanceBetaDirectives,
  enhanceSynthesizerDirectives,
  enhanceUniversalCommanderPlan,
  enhanceUniversalAlphaDirectives,
  enhanceUniversalBetaDirectives,
  enhanceUniversalSynthesizerDirectives,
  enhanceCommanderSystemPrompt,
  enhanceAlphaSystemPrompt,
  enhanceBetaSystemPrompt,
  enhanceSynthesizerSystemPrompt,
} from '@/services/commanderEnhanceService';
import {
  classifyAssistantAutoRoute,
  needsUpToDateCodingDocs,
  type AutoRouteDecision,
} from '@/services/intentDetector';
import { getLibraryDocuments } from '@/services/documentLibraryService';
import {
  ComposerCommandPalette,
  detectPaletteTrigger,
  buildPaletteItems,
  parsePromptMentions,
  type ActivePaletteTrigger,
  type PaletteItem,
} from '@/components/assistant/ComposerCommandPalette';
import { DocumentCitationsPanel } from '@/components/assistant/DocumentCitationsPanel';
import {
  InlineUserMessageEditor,
  UserMessageActionsBar,
  AssistantReplyActionsBar,
  type QuickTransformKind,
  type RegenerateOverride,
  type ModelChoiceOption,
} from '@/components/assistant/MessageLifecycleControls';
import {
  retrieveDocumentGrounding,
  saveAssistantReplyToDocumentLibrary,
  sendAssistantMessageToTelegram,
  runSavedWorkflowForChat,
  type DocumentCitation,
} from '@/lib/assistantGrounding';
import type {
  AISource,
  MultiChatPersonaResponse,
  MultiChatMessage,
  JarvisExecutionStep,
  JarvisChartData,
  SavedItem,
  MediaItem,
  ParallaxMessage,
  ParallaxSummary,
  ParallaxEvidenceItem,
  CommanderConfig,
  AIProviderConfig,
  Skill,
  TutorGoal,
  TutorLevel,
  TutorSession,
  InterviewTrack,
  InterviewType,
  InterviewSession,
  AutomationDraft,
  LibraryDocument,
  Workflow,
} from '@/types';

export interface AssistantGeneratedImage {
  url: string;
  imageData?: string;
  imageDataId?: string;
  providerName: string;
  model?: string;
  width: number;
  height: number;
  seed: number;
  prompt: string;
}

export interface ScholarPaperItem {
  title: string;
  authors: string[];
  year?: number;
  journal?: string;
  citationCount: number;
  link: string;
  abstract?: string;
  provider?: string;
}

type Message = {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  tool?: 'none' | 'search' | 'weather' | 'image' | 'multichat' | 'architect' | 'dataAnalyst' | 'agent' | 'coder' | 'wikimedia' | 'scholar' | 'tutor' | 'interview' | 'automation' | 'webfetcher' | 'swarmlive' | 'commander';
  sources?: AISource[];
  scholarPapers?: ScholarPaperItem[];
  weather?: unknown;
  searchedWeb?: boolean;
  searchSource?: string;
  searchNotice?: string;
  image?: AssistantGeneratedImage;
  attachedImage?: {
    dataUrl: string;
    name: string;
    width?: number;
    height?: number;
    resized?: boolean;
  };
  attachedDocument?: {
    name: string;
    size: number;
    extension: string;
  };
  multiChatResponses?: MultiChatPersonaResponse[];
  diagramSvg?: string;
  chartData?: JarvisChartData | null;
  wikimediaItems?: MediaItem[];
  wikimediaTopic?: string;
  swarmLiveTopic?: string;
  swarmLiveMessages?: ParallaxMessage[];
  swarmLiveStatus?: 'running' | 'completed' | 'aborted' | 'error';
  swarmLiveSummary?: ParallaxSummary | null;
  swarmLiveErrorMessage?: string | null;
  swarmLiveEvidenceItems?: ParallaxEvidenceItem[];
  commanderTopic?: string;
  commanderStatus?: 'running' | 'completed' | 'aborted' | 'error';
  commanderSavedState?: CommanderFeedSavedState;
  webFetcherOptions?: string[];
  webFetcherArticleRef?: { url: string; question: string };
  webFetcherDomainSearchRef?: { domain: string; topic: string };
  webFetcherCanBackToList?: boolean;
  autoRouted?: AutoRouteDecision;
  docCitations?: DocumentCitation[];
  injectedMentions?: string[];
  originalContent?: string;
  transformLabel?: string;
};

// Helper: Clean user's message into a concise search topic for Wikimedia Commons
function cleanWikimediaQuery(prompt: string): string {
  let q = prompt.trim();
  // Strip command prefixes
  q = q.replace(/^\/(?:wikimedia|images?|photos?|search|web)\s+/i, '');
  // Strip conversational request phrases (e.g. "show me", "can you show me", "find me", "look up")
  q = q.replace(/\b(?:could\s+you\s+|can\s+you\s+|please\s+)?(?:show\s+me|give\s+me|find\s+me|get\s+me|search\s+for|look\s+up|fetch\s+me|display)\b/gi, '');
  // Strip "images of", "photos of", "pictures of", "pics of"
  q = q.replace(/\b(?:images?|photos?|pictures?|pics?|photographs?)\s+(?:of|about|from|for|showing)\b/gi, '');
  // Strip standalone media words
  q = q.replace(/\b(?:images?|photos?|pictures?|pics?|photographs?)\b/gi, '');
  // Strip leading articles
  q = q.replace(/^(?:the|a|an)\s+/i, '');
  // Strip trailing punctuation
  q = q.replace(/[?!.,;:]+$/, '').trim();
  // Normalize whitespace
  q = q.replace(/\s+/g, ' ').trim();

  // If cleaning leaves an empty string, fallback to original cleaned of punctuation
  if (!q) {
    q = prompt.replace(/[?!.,;:]+$/, '').trim();
  }
  return q;
}

// Helper: Verify an item is a real photo/bitmap image (skipping SVG, PDF, audio, video)
function isRealBitmapImage(item: MediaItem): boolean {
  if (item.type !== 'image') return false;
  const url = (item.mediaUrl || '').toLowerCase();
  const thumb = (item.thumbnailUrl || '').toLowerCase();
  const title = (item.title || '').toLowerCase();

  // Skip SVG vectors, PDFs, TIFFs, audio, and video files
  if (url.endsWith('.svg') || thumb.endsWith('.svg') || title.endsWith('.svg') || url.includes('.svg/')) return false;
  if (url.endsWith('.pdf') || thumb.endsWith('.pdf') || title.endsWith('.pdf')) return false;
  if (url.endsWith('.tif') || url.endsWith('.tiff') || thumb.endsWith('.tif') || thumb.endsWith('.tiff')) return false;
  if (/\.(webm|ogv|mp4|ogg|mp3|wav|flac|mkv|avi|mov)($|\?)/i.test(url)) return false;

  return Boolean(item.thumbnailUrl || item.mediaUrl);
}

const NON_OFFICIAL_DOMAINS = [
  'reddit.com', 'techcrunch.com', 'medium.com', 'wikipedia.org', 'theverge.com',
  'bloomberg.com', 'youtube.com', 'twitter.com', 'x.com', 'facebook.com',
  'linkedin.com', 'github.com', 'quora.com', 'news.ycombinator.com', 'yahoo.com',
  'forbes.com', 'businessinsider.com', 'reuters.com', 'cnn.com', 'nytimes.com',
  'substack.com', 'substacks.com', 'wired.com', 'cnet.com', 'zdnet.com',
  'engadget.com', 'arstechnica.com', 'mashable.com', 'venturebeat.com',
  'slashdot.org', 'dev.to', 'hashnode.com', 'producthunt.com', 'g2.com',
  'trustpilot.com', 'glassdoor.com', 'pypi.org', 'npmjs.com', 'stackoverflow.com',
  'w3schools.com', 'geeksforgeeks.org', 'tutorialspoint.com'
];

function isNonOfficialDomain(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return NON_OFFICIAL_DOMAINS.some((d) => host === d || host.endsWith('.' + d));
  } catch {
    return true;
  }
}

function isValidOfficialHttpsUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      h.startsWith('192.168.') ||
      h.startsWith('10.') ||
      h.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function checkIsOfficialDomain(url: string, query: string): boolean {
  try {
    if (isNonOfficialDomain(url)) return false;
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (
      host === 'anthropic.com' ||
      host.endsWith('.anthropic.com') ||
      host === 'claude.com' ||
      host.endsWith('.claude.com')
    ) {
      return true;
    }
    const cleanHost = host.replace(/\.(com|org|net|io|ai|dev|app|co|uk|in|me|info|de|ca|jp|fr|tech|xyz|site|online)$/i, '');
    const noise = new Set([
      'list', 'liste', 'find', 'get', 'give', 'show', 'search', 'check', 'gather', 'information', 'info',
      'official', 'offical', 'officeal', 'offial', 'offfical', 'oficial', 'ofcial', 'officail',
      'website', 'wesite', 'websit', 'site', 'sites', 'page', 'pages', 'webpage', 'web', 'link', 'links', 'url', 'urls',
      'the', 'an', 'a', 'of', 'for', 'about', 'from', 'in', 'on', 'to', 'me', 'please', 'tell', 'read'
    ]);
    const tokens = query.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t.length > 1 && !noise.has(t));
    if (tokens.length === 0) return false;
    return tokens.some(token => cleanHost.includes(token) || token.includes(cleanHost));
  } catch {
    return false;
  }
}

const NAV_BOILERPLATE_REGEX =
  /(?:skip\s*to\s*(?:main\s*)?content|toggle\s*navigation|main\s*menu|open\s*menu|close\s*menu|contact\s*sales|talk\s*to\s*sales|request\s*a\s*demo|book\s*a\s*demo|schedule\s*a\s*demo|log\s*in|sign\s*in|sign\s*up|try\s*claude|get\s*started(?:\s*for\s*free)?|download\s*app|claude\s*partner\s*network|partner\s*network|claude\s*academy|customer\s*stories|service\s*partners|powered\s*by\s*claude|help\s*(?:and|&)\s*security|trust\s*(?:and|&)\s*security|trust\s*center|resources\s*overview|overview\s*articles|articles\s*webinars|case\s*studies|all\s*rights\s*reserved|privacy\s*policy|terms\s*of\s*service|cookie\s*(?:policy|settings))/gi;

const NAV_MENU_SEQUENCE_REGEX =
  /(?:Resources\s+)?(?:Overview\s+)?(?:Articles\s+)?(?:Webinars\s*)(?:Customer\s*stories\s*)?(?:Tutorials\s*)?(?:Case\s*studies\s*)?/gi;

const NAV_MENU_WORDS = new Set([
  'resources', 'overview', 'articles', 'webinars', 'tutorials', 'pricing', 'solutions',
  'product', 'products', 'research', 'company', 'careers', 'news', 'blog', 'docs',
  'documentation', 'support', 'status', 'security', 'privacy', 'terms', 'cookies',
  'cookie', 'legal', 'menu', 'navigation', 'home', 'about', 'contact', 'sales',
  'login', 'signin', 'signup', 'enterprise', 'team', 'api', 'platform', 'customers',
  'customer', 'stories', 'press', 'help', 'center', 'directory', 'sitemap',
  'events', 'event', 'partner', 'partners', 'network', 'academy', 'service', 'services', 'powered'
]);

function isLikelyNavSegment(segment: string): boolean {
  const s = segment.trim();
  if (!s) return true;
  if (/^(?:contact\s*sales|talk\s*to\s*sales|resources|overview|articles|webinars|customer\s*stories|claude\s*academy|claude\s*partner\s*network|service\s*partners|powered\s*by\s*claude|events|help\s*(?:and|&)\s*security|pricing|solutions|products?|company|research|careers|news|blog|docs|documentation|support|log\s*in|sign\s*in|sign\s*up|get\s*started|try\s*claude|menu|home|about|legal|privacy|terms)$/i.test(s)) {
    return true;
  }
  const words = s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const navCount = words.filter((w) => NAV_MENU_WORDS.has(w)).length;
  if (words.length <= 8 && navCount / words.length >= 0.6) {
    return true;
  }
  return false;
}

function cleanWebFetcherSnippet(rawDescription?: string, rawTitle?: string): string {
  const cleanPiece = (input: string): string => {
    const text = input
      // Split words stuck together without spaces (e.g. "salesTry" -> "sales Try")
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      // Strip markdown heading blocks when followed by nav labels (e.g. "# Articles", "## Help and security")
      .replace(/#{1,6}\s*(?:articles|help\s*(?:and|&)\s*security|resources|overview|webinars|events|customer\s*stories|service\s*partners|partner\s*network|claude\s*academy|pricing|solutions|products?|company|research|careers|docs|documentation|support|security|privacy|terms|about|contact|menu|navigation)\b/gi, ' · ')
      // Skip any remaining markdown heading marks (#, ##, ###)
      .replace(/#{1,6}\s*/g, ' · ')
      .replace(NAV_BOILERPLATE_REGEX, ' · ')
      .replace(NAV_MENU_SEQUENCE_REGEX, ' · ')
      .replace(/\s+/g, ' ')
      .trim();

    // Split on common nav separators or sentence boundaries
    const rawParts = text.split(/(?:\s*[·•|»›]\s*|\s+-\s+|\s+—\s+|\.\s+)/);
    const keptParts: string[] = [];

    for (let part of rawParts) {
      part = part.replace(/^#+/, '').trim();
      if (!part) continue;

      // Strip leading runs of Title-Case menu words
      part = part.replace(/^(?:[A-Z][a-zA-Z0-9&-]*\s+){2,}(?=[A-Z][a-z]+\s+(?:is|are|was|were|helps|lets|builds|provides|offers|delivers|brings|powers|empowers|enables|creates|makes|gives|allows|supports|connects|works|can|will|has|have)\b)/, '');

      // Strip leading nav words one by one if they belong to NAV_MENU_WORDS
      const tokens = part.split(/\s+/);
      let startIdx = 0;
      while (
        startIdx < tokens.length &&
        NAV_MENU_WORDS.has(tokens[startIdx].toLowerCase().replace(/[^a-z]/g, ''))
      ) {
        startIdx++;
      }
      if (startIdx >= 1 && startIdx < tokens.length) {
        const rest = tokens.slice(startIdx).join(' ').trim();
        if (startIdx >= 2 || /^[A-Z]/.test(rest)) {
          part = rest;
        }
      }

      if (!part || isLikelyNavSegment(part)) continue;
      keptParts.push(part);
    }

    const joined = keptParts.join('. ').replace(/\.\s*\./g, '.').replace(/\s+/g, ' ').trim();
    return joined;
  };

  let cleaned = cleanPiece(rawDescription || '');
  if (cleaned.length < 40 && rawTitle) {
    const cleanTitle = cleanPiece(rawTitle) || rawTitle.replace(/#{1,6}\s*/g, '').trim();
    if (cleaned && cleanTitle && !cleaned.toLowerCase().includes(cleanTitle.toLowerCase())) {
      cleaned = `${cleanTitle} — ${cleaned}`;
    } else if (cleanTitle) {
      cleaned = cleanTitle;
    }
  }
  return cleaned.slice(0, 140).trim();
}

function cleanFetchedPageText(rawText: string): string {
  if (!rawText) return '';
  const standaloneNavLineRegex =
    /^(?:skip\s*to\s*(?:main\s*)?content|toggle\s*navigation|main\s*menu|open\s*menu|close\s*menu|contact\s*sales|talk\s*to\s*sales|request\s*a\s*demo|book\s*a\s*demo|schedule\s*a\s*demo|log\s*in|sign\s*in|sign\s*up|try\s*claude|get\s*started(?:\s*for\s*free)?|download\s*app)$/i;

  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');
  const cleanedLines: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\[Note:\s*Page content truncated[^\]]*\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!line) continue;
    if (standaloneNavLineRegex.test(line)) continue;
    cleanedLines.push(line);
  }
  return cleanedLines.join('\n').slice(0, 8000).trim();
}

function buildPinnedPageLinks(
  apiLinks: Array<{ text: string; url: string }> | undefined,
  rawText: string,
  baseUrl: string
): Array<{ text: string; url: string }> {
  const results: Array<{ text: string; url: string }> = [];
  const seen = new Set<string>();
  const normalizedBase = baseUrl.replace(/\/+$/, '');

  const addCandidate = (rawTextLabel: string, rawHref: string) => {
    if (results.length >= 80) return;
    const text = (rawTextLabel || '').replace(/\s+/g, ' ').trim().slice(0, 220);
    const href = (rawHref || '').trim();
    if (!text || text.length < 2 || !href || href.startsWith('#') || /^(?:javascript|mailto|tel|data):/i.test(href)) {
      return;
    }
    try {
      const u = new URL(href, baseUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      u.hash = '';
      const resolvedUrl = u.href;
      if (resolvedUrl.replace(/\/+$/, '') === normalizedBase) return;
      const key = `${resolvedUrl.toLowerCase()}::${text.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      results.push({ text, url: resolvedUrl });
    } catch {
      // Ignore invalid URLs
    }
  };

  if (Array.isArray(apiLinks)) {
    for (const item of apiLinks) {
      if (item && typeof item.text === 'string' && typeof item.url === 'string') {
        addCandidate(item.text, item.url);
      }
    }
  }

  if (rawText && results.length < 80) {
    const mdLinkRegex = /\[([^\]]+)\]\(([^)\s]+)\)/g;
    let match: RegExpExecArray | null;
    while ((match = mdLinkRegex.exec(rawText)) !== null && results.length < 80) {
      addCandidate(match[1] || '', match[2] || '');
    }
  }

  return results.slice(0, 80);
}

const TOPIC_FILLER_STOPWORDS = new Set([
  'tell', 'more', 'about', 'explain', 'underlying', 'mechanism', 'what', 'whats', 'is', 'are', 'was', 'were',
  'this', 'that', 'it', 'one', 'first', 'second', 'third', 'last', 'item', 'topic', 'article', 'page', 'pinned',
  'webpage', 'website', 'site', 'section', 'detail', 'details', 'little', 'very', 'only', 'mentions', 'says',
  'briefly', 'lists', 'headline', 'does', 'not', 'provide', 'full', 'further', 'information', 'please', 'can',
  'you', 'give', 'me', 'on', 'in', 'of', 'to', 'for', 'the', 'a', 'an', 'and', 'or', 'with', 'from', 'into', 'by'
]);

function extractCoreTopicFromText(userQuery: string, assistantAnswer: string = '', recentContext: string = ''): string {
  const stripConversationalLead = (input: string): string => {
    return (input || '')
      .replace(/^\/[a-z]+\s+/i, '')
      .replace(
        /^(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:tell\s+me\s+more\s+about|tell\s+more\s+about|tell\s+me\s+about|explain\s+the\s+underlying\s+mechanism\s+of|explain\s+more\s+about|explain|go\s+deeper\s+into|deep\s+dive\s+into|provide\s+concrete\s+real-world\s+examples[^"]*for|what\s+are\s+the\s+biggest\s+common\s+pitfalls[^"]*for|what\s+about|what\s+is|what\s+are|how\s+does|more\s+details?\s+(?:on|about)|details?\s+(?:on|about)|more\s+(?:on|about)|elaborate\s+on|describe|read\s+more\s+about)\s+/i,
        ''
      )
      .replace(/^["'`“”‘’]+|["'`“”‘’?.!,;:]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const cleanedUser = stripConversationalLead(userQuery);
  const isVagueUserRef =
    !cleanedUser ||
    cleanedUser.length < 3 ||
    /^(?:this|it|that|that\s+one|this\s+one|the\s+(?:first|second|third|last|next)\s+one|(?:first|second|third)\s+item|\d+)$/i.test(
      cleanedUser
    );

  if (!isVagueUserRef) {
    return cleanedUser;
  }

  // Try quoted or bold title in assistantAnswer first
  const boldMatch = assistantAnswer.match(/\*\*([^*]{4,90})\*\*/);
  if (boldMatch && boldMatch[1]) {
    const candidate = stripConversationalLead(boldMatch[1]);
    if (candidate.length >= 4 && !/^(?:note|summary|overview)$/i.test(candidate)) {
      return candidate;
    }
  }

  const quotedMatch = assistantAnswer.match(/"([^"]{4,90})"/);
  if (quotedMatch && quotedMatch[1]) {
    const candidate = stripConversationalLead(quotedMatch[1]);
    if (candidate.length >= 4) {
      return candidate;
    }
  }

  // Try recent conversation bold or headings
  const recentBold = recentContext.match(/\*\*([^*]{4,90})\*\*/);
  if (recentBold && recentBold[1]) {
    const candidate = stripConversationalLead(recentBold[1]);
    if (candidate.length >= 4) return candidate;
  }

  return cleanedUser || userQuery.trim();
}

function resolveTopicLinkFromPage(
  candidateUrl: string | null,
  links: Array<{ text: string; url: string }>,
  pageText: string,
  baseUrl: string,
  topicCandidates: string[]
): string | null {
  const tryNormalize = (raw: string): string | null => {
    try {
      const cleaned = raw.trim().replace(/^[<("']+|[>)"'.,;]+$/g, '');
      const u = new URL(cleaned, baseUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      u.hash = '';
      if (u.href.replace(/\/+$/, '') === baseUrl.replace(/\/+$/, '')) return null;
      return u.href;
    } catch {
      return null;
    }
  };

  if (candidateUrl) {
    const resolved = tryNormalize(candidateUrl);
    if (resolved) return resolved;
  }

  const allLinks: Array<{ text: string; url: string }> = [...(links || [])];
  if (pageText) {
    const mdLinkRegex = /\[([^\]]+)\]\(([^)\s]+)\)/g;
    let match: RegExpExecArray | null;
    while ((match = mdLinkRegex.exec(pageText)) !== null) {
      const resolved = tryNormalize(match[2] || '');
      if (resolved) {
        allLinks.push({ text: match[1] || '', url: resolved });
      }
    }
  }

  if (allLinks.length === 0) return null;

  const normalizePhrase = (s: string): string =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !TOPIC_FILLER_STOPWORDS.has(w))
      .join(' ')
      .trim();

  let bestUrl: string | null = null;
  let bestScore = 0;

  for (const rawTopic of topicCandidates) {
    const normTopic = normalizePhrase(rawTopic);
    if (!normTopic) continue;
    const topicWords = normTopic.split(/\s+/).filter(Boolean);
    if (topicWords.length === 0) continue;

    for (const link of allLinks) {
      const resolved = tryNormalize(link.url);
      if (!resolved) continue;
      const normLinkText = normalizePhrase(link.text);
      const rawLinkLower = link.text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      const rawTopicLower = rawTopic.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

      let score = 0;
      if (rawTopicLower.length >= 5 && rawLinkLower.includes(rawTopicLower)) {
        score += 10 + topicWords.length * 2;
      } else if (normTopic.length >= 5 && normLinkText.includes(normTopic)) {
        score += 8 + topicWords.length * 2;
      } else if (normLinkText.length >= 5 && normTopic.includes(normLinkText)) {
        score += 6 + normLinkText.split(/\s+/).length;
      }

      const linkTextWords = new Set(normLinkText.split(/\s+/).filter(Boolean));
      const matchedInText = topicWords.filter((w) => linkTextWords.has(w) || normLinkText.includes(w)).length;
      if (matchedInText > 0) {
        const ratio = matchedInText / topicWords.length;
        if (matchedInText >= 2 || (topicWords.length === 1 && matchedInText === 1 && topicWords[0].length >= 4)) {
          score += matchedInText * 3 + (ratio >= 0.6 ? 4 : 0);
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestUrl = resolved;
      }
    }
  }

  return bestScore >= 3 ? bestUrl : null;
}

function getPinnedPageDomain(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return url;
  }
}

function isNewWebsiteSearchWhenPinned(text: string): boolean {
  const q = text.trim().toLowerCase();
  if (/\b(this|that|the)\s+(page|webpage|site|website|article|doc)\b/i.test(q)) return false;
  if (/\bon\s+(the\s+)?(page|site|website)\b/i.test(q)) return false;
  if (/^(?:list|liste|find|search|show\s+me|give\s+me)\b/i.test(q) && isWebsiteRequest(q)) {
    return true;
  }
  if (/\b(?:official|offical|officeal|offial|offfical|oficial|ofcial|officail)\s+(?:website|websites|websit|wesite|web|site|sites|page|pages|url|urls|link|links)\b/i.test(q)) {
    return true;
  }
  return false;
}

function cleanWebFetcherQuery(rawMessage: string): { name: string; query: string } {
  const fillerRegex = /\b(list|liste|show|find|give|get|me|the|a|an|official|offical|officeal|offial|oficial|offfical|ofcial|officail|website|websites|websit|wesite|web|site|sites|page|pages|link|links|url|urls)\b/gi;
  const cleaned = rawMessage
    .replace(fillerRegex, ' ')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { name: '', query: rawMessage.trim() };
  }
  return { name: cleaned, query: `${cleaned} official website` };
}

function extractUrlOrDomain(text: string): string | null {
  const match = text.match(/(https?:\/\/[^\s]+|www\.[^\s]+|[a-zA-Z0-9-]+\.(?:com|org|net|io|dev|app|ai|gov|edu|co|uk|in|me|info|de|ca|jp|fr|tech|xyz|site|online)\b[^\s]*)/i);
  if (!match) return null;
  let raw = match[0].trim().replace(/[.,;:!?)]+$/, '');
  if (!/^https?:\/\//i.test(raw)) {
    raw = `https://${raw}`;
  }
  return raw;
}

function parseSelectionNumber(text: string): number | null {
  const trimmed = text.trim();
  const match = trimmed.match(/^(?:number|open|pick|select|choice|#)?\s*(\d+)(?:st|nd|rd|th|\.)?$/i);
  if (match && match[1]) {
    const n = parseInt(match[1], 10);
    return isNaN(n) ? null : n;
  }
  return null;
}

function isWebsiteRequest(text: string): boolean {
  const q = text.toLowerCase();
  const siteKeywords = [
    'official', 'offical', 'officeal', 'offial', 'offfical', 'oficial', 'ofcial', 'officail',
    'website', 'wesite', 'websit', 'site', 'sites', 'webpage', 'page', 'pages', 'web', 'link', 'links', 'web address', 'url', 'domain',
    'homepage', 'newsroom', 'blog', 'docs', 'documentation', 'changelog', 'liste', 'list'
  ];
  return siteKeywords.some(kw => new RegExp(`\\b${kw}\\b`, 'i').test(q));
}

interface WebFetcherResultItem {
  number: number;
  title: string;
  domain: string;
  url: string;
  snippet: string;
  isOfficial?: boolean;
}

interface WebFetcherPinnedPage {
  url: string;
  title: string;
  text: string;
  links: Array<{ text: string; url: string }>;
}

const POPULAR_COMMANDER_MODELS = [
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
  { id: 'gpt-4o', name: 'GPT-4o' },
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
  { id: 'claude-3-7-sonnet', name: 'Claude 3.7 Sonnet' },
  { id: 'claude-3-5-haiku', name: 'Claude 3.5 Haiku' },
  { id: 'deepseek-chat', name: 'DeepSeek Chat (V3)' },
  { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner (R1)' },
  { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B' },
];

interface CommanderModelSelectorProps {
  agentKey: 'commander' | 'alpha' | 'beta' | 'synthesizer';
  title: string;
  roleSubtitle?: string;
  themeColor: 'indigo' | 'cyan' | 'purple' | 'emerald';
  value: string;
  configuredProviders: AIProviderConfig[];
  onChange: (modelId: string) => void;
  compact?: boolean;
}

const CommanderModelSelector: React.FC<CommanderModelSelectorProps> = ({
  title,
  roleSubtitle,
  themeColor,
  value,
  configuredProviders,
  onChange,
  compact = false,
}) => {
  const [manualInputOpen, setManualInputOpen] = useState(false);

  const colors = {
    indigo: {
      border: 'border-indigo-500/30',
      borderFocus: 'focus:border-indigo-500',
      badge: 'bg-indigo-950/60 text-indigo-300 border-indigo-500/40',
      chip: 'hover:border-indigo-400 hover:text-indigo-300',
      dot: 'bg-indigo-400',
    },
    cyan: {
      border: 'border-cyan-500/30',
      borderFocus: 'focus:border-cyan-500',
      badge: 'bg-cyan-950/60 text-cyan-300 border-cyan-500/40',
      chip: 'hover:border-cyan-400 hover:text-cyan-300',
      dot: 'bg-cyan-400',
    },
    purple: {
      border: 'border-purple-500/30',
      borderFocus: 'focus:border-purple-500',
      badge: 'bg-purple-950/60 text-purple-300 border-purple-500/40',
      chip: 'hover:border-purple-400 hover:text-purple-300',
      dot: 'bg-purple-400',
    },
    emerald: {
      border: 'border-emerald-500/30',
      borderFocus: 'focus:border-emerald-500',
      badge: 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40',
      chip: 'hover:border-emerald-400 hover:text-emerald-300',
      dot: 'bg-emerald-400',
    },
  }[themeColor];

  const matchedProvider = configuredProviders.find((p) => p.id === value);
  const matchedPreset = POPULAR_COMMANDER_MODELS.find((m) => m.id === value);
  const isCustom = Boolean(value) && !matchedProvider && !matchedPreset;

  const currentDisplayName = matchedProvider
    ? `${matchedProvider.name}${matchedProvider.model ? ` (${matchedProvider.model})` : ''}`
    : matchedPreset
    ? matchedPreset.name
    : value
    ? `${value} (Manual Model)`
    : 'Default Active Provider';

  return (
    <div className={`p-2.5 sm:p-3 rounded-xl border ${colors.border} bg-black/40 space-y-2`}>
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${colors.dot} shrink-0`} />
          <span className="text-xs font-semibold text-zinc-200">{title}</span>
        </div>
        <div className="flex items-center gap-1">
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded border font-mono truncate max-w-[150px] ${colors.badge}`}
            title={currentDisplayName}
          >
            {value ? (matchedProvider ? matchedProvider.name : value) : 'Active Default'}
          </span>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              title="Reset to default active provider"
              className="p-0.5 rounded text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              <RotateCcw size={10} />
            </button>
          )}
        </div>
      </div>

      {!compact && roleSubtitle && (
        <p className="text-[10px] text-zinc-400 leading-tight">
          {roleSubtitle}
        </p>
      )}

      {/* Selector controls: Dropdown + Manual Toggle */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <select
            value={matchedProvider ? matchedProvider.id : matchedPreset ? matchedPreset.id : value ? '__custom__' : ''}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__custom__') {
                setManualInputOpen(true);
              } else {
                onChange(val);
              }
            }}
            className={`flex-1 min-w-0 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none ${colors.borderFocus} cursor-pointer`}
          >
            <option value="">⚡ Default Active Provider</option>
            {configuredProviders.length > 0 && (
              <optgroup label="Configured AI Providers">
                {configuredProviders.map((p) => {
                  const label = p.name ? (p.model ? `${p.name} (${p.model})` : p.name) : (p.model || p.id);
                  return (
                    <option key={p.id} value={p.id}>
                      {label}
                    </option>
                  );
                })}
              </optgroup>
            )}
            <optgroup label="Popular Model Presets">
              {POPULAR_COMMANDER_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.id})
                </option>
              ))}
            </optgroup>
            <option value="__custom__">
              {isCustom ? `✏️ Manual Model: "${value}"` : '✏️ Manual / Custom Model Input...'}
            </option>
          </select>

          <button
            type="button"
            onClick={() => setManualInputOpen((prev) => !prev)}
            title={manualInputOpen ? 'Hide manual text input' : 'Enter model ID manually'}
            className={`px-2 py-1.5 rounded-lg border text-xs flex items-center gap-1 transition-colors shrink-0 ${
              manualInputOpen || isCustom
                ? 'bg-zinc-800 border-zinc-600 text-zinc-100'
                : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Edit3 size={11} />
            <span className="hidden sm:inline text-[10.5px]">Manual</span>
          </button>
        </div>

        {/* Manual Text Input Field (Visible on toggle or if custom string is active) */}
        {(manualInputOpen || isCustom) && (
          <div className="relative">
            <input
              type="text"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder="Type model manually (e.g. gpt-4o, gemini-2.5-pro, claude-3-7-sonnet)..."
              className={`w-full rounded-lg border border-zinc-700 bg-zinc-900/90 pl-7 pr-7 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 font-mono outline-none ${colors.borderFocus}`}
              autoFocus={manualInputOpen && !value}
            />
            <Edit3 size={11} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            {value && (
              <button
                type="button"
                onClick={() => onChange('')}
                title="Clear to default active provider"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}

        {/* Quick Click Preset Chips */}
        <div className="flex items-center gap-1 overflow-x-auto py-0.5 no-scrollbar text-[10px]">
          <span className="text-zinc-500 shrink-0 text-[9.5px]">Quick:</span>
          {['gemini-2.5-flash', 'gemini-2.5-pro', 'gpt-4o', 'claude-3-7-sonnet', 'deepseek-chat'].map((mid) => (
            <button
              key={mid}
              type="button"
              onClick={() => onChange(mid)}
              className={`px-1.5 py-0.5 rounded border border-zinc-800 bg-zinc-900/80 text-zinc-400 shrink-0 transition-colors ${colors.chip} ${
                value === mid ? 'border-zinc-500 text-zinc-100 bg-zinc-800 font-medium' : ''
              }`}
            >
              {mid.replace('-sonnet', '')}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

const CHAT_KEY = 'nexus-ai-conversation-v2';
const CHAT_SESSIONS_KEY = 'nexus-ai-chat-sessions-v1';
const ACTIVE_SESSION_KEY = 'nexus-ai-active-session-id';
const MEMORY_KEY = 'nexus-ai-smart-memory-v1';
const WEB_SEARCH_PREF_KEY = 'nexus-ai-web-search-toggle';
const IMAGE_GEN_PREF_KEY = 'nexus-ai-image-gen-toggle';
const DEEP_RESEARCH_PREF_KEY = 'nexus-ai-deep-research-toggle';

export interface ArchivedChatSession {
  id: string;
  title: string;
  titleEdited?: boolean;
  messages: Message[];
  smartMemory?: string;
  smartMemoryMaxLength?: number;
  providerId?: string;
  modelId?: string;
  updatedAt: number;
}

export function generateSessionId(): string {
  return `chat-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
}

export function loadActiveSessionId(): string {
  try {
    const savedId = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (savedId && typeof savedId === 'string' && savedId.trim()) {
      return savedId.trim();
    }
    // Also check if stored together with current conversation in CHAT_KEY
    const rawChat = localStorage.getItem(CHAT_KEY);
    if (rawChat) {
      try {
        const parsed = JSON.parse(rawChat) as { id?: unknown };
        if (parsed && typeof parsed.id === 'string' && parsed.id.trim()) {
          const id = parsed.id.trim();
          localStorage.setItem(ACTIVE_SESSION_KEY, id);
          return id;
        }
      } catch {
        // Ignore
      }
    }
    const newId = generateSessionId();
    localStorage.setItem(ACTIVE_SESSION_KEY, newId);
    return newId;
  } catch {
    return generateSessionId();
  }
}

export function saveActiveSessionId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_SESSION_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadChatSessions(): ArchivedChatSession[] {
  try {
    const raw = localStorage.getItem(CHAT_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid: ArchivedChatSession[] = [];
    const seenIds = new Set<string>();
    for (const s of parsed) {
      if (
        typeof s === 'object' &&
        s !== null &&
        typeof (s as ArchivedChatSession).id === 'string' &&
        typeof (s as ArchivedChatSession).title === 'string' &&
        Array.isArray((s as ArchivedChatSession).messages)
      ) {
        const item = s as ArchivedChatSession;
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          valid.push(item);
        }
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveChatSessions(sessions: ArchivedChatSession[]): void {
  try {
    const seenIds = new Set<string>();
    const deduped: ArchivedChatSession[] = [];
    for (const s of sessions) {
      if (!s || !s.id || typeof s.id !== 'string') continue;
      if (!seenIds.has(s.id)) {
        seenIds.add(s.id);
        deduped.push(s);
      }
    }
    localStorage.setItem(CHAT_SESSIONS_KEY, JSON.stringify(deduped));
  } catch (err) {
    console.error('Failed to save chat sessions:', err);
  }
}

export function extractConversationMessages(msgs: Message[]): Message[] {
  if (!Array.isArray(msgs)) return [];
  const firstUserIdx = msgs.findIndex(
    (m) => m && m.role === 'user' && typeof m.content === 'string' && m.content.trim().length > 0
  );
  if (firstUserIdx === -1) return [];
  return msgs.slice(firstUserIdx);
}

export function isMessageEqual(a: Message, b: Message): boolean {
  if (a.role !== b.role) return false;
  let contentA = a.content ? a.content : '';
  let contentB = b.content ? b.content : '';
  if (a.role === 'assistant') {
    contentA = stripTierLabels(contentA).replace(/[▌▋■█]+$/, '');
    contentB = stripTierLabels(contentB).replace(/[▌▋■█]+$/, '');
  }
  contentA = contentA.replace(/\s+/g, ' ').trim();
  contentB = contentB.replace(/\s+/g, ' ').trim();
  if (contentA !== contentB) return false;
  if (Boolean(a.image?.url || a.image?.imageDataId) !== Boolean(b.image?.url || b.image?.imageDataId)) {
    return false;
  }
  return true;
}

export function getFirstUserMessage(msgs: Message[]): Message | null {
  return msgs.find((m) => m.role === 'user' && m.content && m.content.trim()) || null;
}

export function isSameConversationPrefix(msgsA: Message[], msgsB: Message[]): boolean {
  const convA = extractConversationMessages(msgsA);
  const convB = extractConversationMessages(msgsB);
  if (convA.length === 0 || convB.length === 0) return false;

  // 1. Same first user message
  if (!isMessageEqual(convA[0], convB[0])) {
    return false;
  }

  // 2. One conversation is the start of the other
  const minLen = Math.min(convA.length, convB.length);
  for (let i = 0; i < minLen; i++) {
    const msgA = convA[i];
    const msgB = convB[i];
    if (isMessageEqual(msgA, msgB)) {
      continue;
    }
    // Allow prefix match on the trailing assistant message of the shorter conversation
    if (i === minLen - 1 && msgA.role === 'assistant' && msgB.role === 'assistant') {
      const textA = msgA.content
        ? stripTierLabels(msgA.content).replace(/[▌▋■█]+$/, '').replace(/\s+/g, ' ').trim()
        : '';
      const textB = msgB.content
        ? stripTierLabels(msgB.content).replace(/[▌▋■█]+$/, '').replace(/\s+/g, ' ').trim()
        : '';
      if (textA.startsWith(textB) || textB.startsWith(textA)) {
        continue;
      }
    }
    return false;
  }

  return true;
}

export function cleanupDuplicateSessions(sessions: ArchivedChatSession[]): {
  cleaned: ArchivedChatSession[];
  remappedIds: Map<string, string>;
} {
  const remappedIds = new Map<string, string>();
  if (sessions.length <= 1) {
    return { cleaned: sessions, remappedIds };
  }

  const groups: ArchivedChatSession[][] = [];

  for (const session of sessions) {
    let matchedGroup: ArchivedChatSession[] | null = null;
    for (const group of groups) {
      if (group.some((member) => isSameConversationPrefix(member.messages, session.messages))) {
        matchedGroup = group;
        break;
      }
    }
    if (matchedGroup) {
      matchedGroup.push(session);
    } else {
      groups.push([session]);
    }
  }

  const cleaned: ArchivedChatSession[] = [];

  for (const group of groups) {
    if (group.length === 1) {
      cleaned.push(group[0]);
      continue;
    }

    // Keep the one with the most messages (counting actual conversation messages)
    group.sort((a, b) => {
      const countA = extractConversationMessages(a.messages).length;
      const countB = extractConversationMessages(b.messages).length;
      if (countB !== countA) {
        return countB - countA;
      }
      if (b.messages.length !== a.messages.length) {
        return b.messages.length - a.messages.length;
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    const kept = group[0];
    const duplicates = group.slice(1);

    // Keep custom title, memory, provider and model
    const customTitleSession = group.find((s) => s.titleEdited);
    const finalTitle = kept.titleEdited
      ? kept.title
      : customTitleSession?.title || kept.title;
    const finalTitleEdited = kept.titleEdited || Boolean(customTitleSession?.titleEdited);

    const memorySession = group.find((s) => s.smartMemory && s.smartMemory.trim());
    const finalMemory = (kept.smartMemory && kept.smartMemory.trim())
      ? kept.smartMemory
      : memorySession?.smartMemory || '';
    const finalMaxLen = kept.smartMemoryMaxLength || memorySession?.smartMemoryMaxLength;

    const providerSession = group.find((s) => s.providerId && s.providerId !== 'existing');
    const finalProviderId = (kept.providerId && kept.providerId !== 'existing')
      ? kept.providerId
      : providerSession?.providerId || kept.providerId || 'existing';

    const modelSession = group.find((s) => s.modelId && s.modelId.trim());
    const finalModelId = (kept.modelId && kept.modelId.trim())
      ? kept.modelId
      : modelSession?.modelId || '';

    const mergedSession: ArchivedChatSession = {
      ...kept,
      title: finalTitle,
      titleEdited: finalTitleEdited,
      smartMemory: finalMemory,
      smartMemoryMaxLength: finalMaxLen,
      providerId: finalProviderId,
      modelId: finalModelId,
      updatedAt: Math.max(...group.map((s) => s.updatedAt || 0)),
    };

    cleaned.push(mergedSession);

    for (const dup of duplicates) {
      remappedIds.set(dup.id, kept.id);
    }
  }

  return { cleaned, remappedIds };
}

export function initializeAndDeduplicateSessions(): ArchivedChatSession[] {
  const rawSessions = loadChatSessions();
  const { cleaned, remappedIds } = cleanupDuplicateSessions(rawSessions);
  if (remappedIds.size > 0 || cleaned.length !== rawSessions.length) {
    saveChatSessions(cleaned);
    try {
      const activeId = localStorage.getItem(ACTIVE_SESSION_KEY);
      if (activeId && remappedIds.has(activeId)) {
        const newActiveId = remappedIds.get(activeId)!;
        localStorage.setItem(ACTIVE_SESSION_KEY, newActiveId);
      }
    } catch {
      // Ignore
    }
  }
  return cleaned;
}

export function areMessagesEqual(a: Message[], b: Message[]): boolean {
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;
  for (let i = 0; i < a.length; i++) {
    if (!isMessageEqual(a[i], b[i])) {
      return false;
    }
  }
  return true;
}

export function getSessionTitle(msgs: Message[]): string | null {
  const firstUserMsg = msgs.find((m) => m.role === 'user' && m.content && m.content.trim());
  if (!firstUserMsg) return null;
  const clean = firstUserMsg.content.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  return clean.length > 40 ? clean.slice(0, 40) + '...' : clean;
}

export function archiveCurrentSession(
  msgs: Message[],
  currentMemory?: string,
  existingSessionId?: string | null,
  currentMaxLength?: number,
  currentProviderId?: string,
  currentModelId?: string,
): string | null {
  const title = getSessionTitle(msgs);
  if (!title) return null; // skip archiving if empty or only contains welcome message

  const sanitized = msgs.map((msg) => {
    if (msg.image && msg.image.url && msg.image.url.startsWith('data:') && msg.image.imageDataId) {
      return {
        ...msg,
        image: {
          ...msg.image,
          url: '',
        },
      };
    }
    return msg;
  });

  const sessions = loadChatSessions();
  const now = Date.now();
  const memoryToSave = currentMemory || '';
  const memoryLengthToSave = currentMaxLength || storage.getSmartMemoryMaxLength();
  const activeP = storage.getActiveAIProvider();
  const providerToSave = currentProviderId || (activeP ? activeP.id : 'existing');
  const modelToSave = currentModelId || (activeP?.models?.[0]?.id || '');

  // 1. Guard against duplicate: Check if explicit existingSessionId matches an item in sessions
  if (existingSessionId) {
    const matchIdx = sessions.findIndex((s) => s.id === existingSessionId);
    if (matchIdx !== -1) {
      const existing = sessions[matchIdx];
      sessions[matchIdx] = {
        ...existing,
        title: existing.titleEdited ? existing.title : title,
        titleEdited: existing.titleEdited,
        messages: sanitized,
        smartMemory: memoryToSave,
        smartMemoryMaxLength: currentMaxLength || existing.smartMemoryMaxLength || memoryLengthToSave,
        providerId: currentProviderId || existing.providerId || providerToSave,
        modelId: currentModelId || existing.modelId || modelToSave,
        updatedAt: now,
      };
      saveChatSessions(sessions);
      return sessions[matchIdx].id;
    }
  }

  // 2. Legacy safety net: ONLY when no explicit existingSessionId was provided, check saved chats before creating a new one.
  // Never merge a freshly started session (with its own existingSessionId) into an older archived chat just because the first prompt matches.
  if (!existingSessionId) {
    const prefixMatchIdx = sessions.findIndex((s) => isSameConversationPrefix(s.messages, sanitized));
    if (prefixMatchIdx !== -1) {
      const existing = sessions[prefixMatchIdx];
      const longerMessages =
        extractConversationMessages(sanitized).length >= extractConversationMessages(existing.messages).length
          ? sanitized
          : existing.messages;
      sessions[prefixMatchIdx] = {
        ...existing,
        messages: longerMessages,
        title: existing.titleEdited ? existing.title : (existing.title || title),
        titleEdited: existing.titleEdited,
        smartMemory: existing.smartMemory || memoryToSave,
        smartMemoryMaxLength: existing.smartMemoryMaxLength || currentMaxLength || memoryLengthToSave,
        providerId: (existing.providerId && existing.providerId !== 'existing') ? existing.providerId : (currentProviderId || providerToSave),
        modelId: existing.modelId || currentModelId || modelToSave,
        updatedAt: now,
      };
      saveChatSessions(sessions);
      return existing.id;
    }
  }

  // 3. New unique session creation under permanent existingSessionId
  const newId = existingSessionId || generateSessionId();
  const newSession: ArchivedChatSession = {
    id: newId,
    title,
    messages: sanitized,
    smartMemory: memoryToSave,
    smartMemoryMaxLength: memoryLengthToSave,
    providerId: providerToSave,
    modelId: modelToSave,
    updatedAt: now,
  };

  const updated = [newSession, ...sessions].slice(0, 60);
  saveChatSessions(updated);
  return newId;
}

export function deleteChatSession(id: string): void {
  const sessions = loadChatSessions();
  const filtered = sessions.filter((s) => s.id !== id);
  saveChatSessions(filtered);
  try {
    if (localStorage.getItem(ACTIVE_SESSION_KEY) === id) {
      saveActiveSessionId(null);
    }
  } catch {
    // Ignore
  }
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const RECENT_MESSAGES = 8;

const QUICK_PROMPTS = [
  'Explain quantum computing simply',
  'Help me optimize my daily productivity',
  'Summarize the latest trends in artificial intelligence',
  'Write a clean TypeScript utility function',
];

const QUICK_IMAGE_PROMPTS = [
  'Cyberpunk city in neon rain, 8k octane render',
  'Futuristic glass greenhouse on Mars at twilight',
  'Astronaut floating above a prismatic cosmic nebula',
  'Minimalist architectural villa on a misty Nordic fjord',
];

const QUICK_DEEP_RESEARCH_PROMPTS = [
  'Commercial viability and timeline of solid-state EV batteries',
  'Breakthroughs in quantum error correction and topological qubits',
  'Global semiconductor supply chain risks and geopolitical landscape',
  'Long-term ecological impact of deep-sea mineral mining',
];

const welcomeMessage: Message = {
  role: 'assistant',
  content:
    "Hello. I'm NEXUS AI. How can I assist you today?",
};

function loadMessages(): Message[] {
  try {
    initializeAndDeduplicateSessions();
    const raw = localStorage.getItem(CHAT_KEY);
    if (!raw) {
      const activeId = loadActiveSessionId();
      if (activeId) {
        const s = loadChatSessions().find((item) => item.id === activeId);
        if (s && s.messages && s.messages.length > 0) {
          return s.messages;
        }
      }
      return [welcomeMessage];
    }

    const parsed = JSON.parse(raw) as unknown;

    let messageList: unknown[] = [];
    if (Array.isArray(parsed)) {
      messageList = parsed;
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      'messages' in parsed &&
      Array.isArray((parsed as { messages: unknown }).messages)
    ) {
      messageList = (parsed as { messages: unknown[] }).messages;
      const storedId = (parsed as { id?: unknown }).id;
      if (typeof storedId === 'string' && storedId.trim()) {
        try {
          localStorage.setItem(ACTIVE_SESSION_KEY, storedId.trim());
        } catch {
          // Ignore
        }
      }
    } else {
      return [welcomeMessage];
    }

    const messages = messageList
      .filter(
        (item): item is Message =>
          typeof item === 'object' &&
          item !== null &&
          'role' in item &&
          'content' in item &&
          ((item as { role?: unknown }).role === 'user' ||
            (item as { role?: unknown }).role === 'assistant') &&
          typeof (item as { content?: unknown }).content === 'string',
      )
      .map((item) => {
        const rawItem = item as unknown as Record<string, unknown>;
        let commanderStatus = (rawItem.commanderStatus as Message['commanderStatus']) ?? item.commanderStatus;
        let commanderSavedState = (rawItem.commanderSavedState as Message['commanderSavedState']) ?? item.commanderSavedState;

        // Sanitize: never restore a running Commander pipeline
        if (item.tool === 'commander' && (commanderStatus === 'running' || commanderSavedState?.status === 'running')) {
          commanderStatus = 'aborted' as const;
          commanderSavedState = commanderSavedState
            ? { ...commanderSavedState, status: 'aborted' as const }
            : undefined;
        }

        return {
          ...item,
          commanderStatus,
          commanderSavedState,
          content: item.role === 'assistant' ? stripTierLabels(item.content) : item.content,
        };
      });

    return messages.length ? messages : [welcomeMessage];
  } catch {
    return [welcomeMessage];
  }
}

function loadSmartMemory(): string {
  try {
    // Only restore session memory when the active working chat actually has prior user turns.
    // Prevents stale MEMORY_KEY from a previous conversation leaking into a fresh empty chat.
    const currentMsgs = loadMessages();
    const hasUserTurns = currentMsgs.some((m) => m.role === 'user' && m.content.trim().length > 0);
    if (!hasUserTurns) {
      localStorage.removeItem(MEMORY_KEY);
      return '';
    }
    const mem = localStorage.getItem(MEMORY_KEY);
    if (mem !== null && mem !== undefined && mem !== '') return mem;
    const activeId = loadActiveSessionId();
    if (activeId) {
      const s = loadChatSessions().find((item) => item.id === activeId);
      if (s?.smartMemory) return s.smartMemory;
    }
    return '';
  } catch {
    return '';
  }
}

function loadWebSearchToggle(): boolean {
  try {
    return localStorage.getItem(WEB_SEARCH_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadImageGenToggle(): boolean {
  try {
    return localStorage.getItem(IMAGE_GEN_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadDeepResearchToggle(): boolean {
  try {
    return localStorage.getItem(DEEP_RESEARCH_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

function buildLocalMemory(messages: Message[], maxLength?: number): string {
  const useful = messages
    .filter(
      (message) =>
        message.content.trim() &&
        !(message.role === 'assistant' && message.content.trim() === welcomeMessage.content.trim()),
    )
    .slice(-12);

  if (!useful.length) return '';

  const text = useful
    .map((message) => {
      const speaker = message.role === 'user' ? 'User' : 'NEXUS';
      return `${speaker}: ${message.content}`;
    })
    .join('\n');

  const limit = typeof maxLength === 'number' ? maxLength : storage.getSmartMemoryMaxLength();
  return text.slice(-limit);
}

function getProviderModels(provider: AIProviderConfig): Array<{ id: string; name: string }> {
  if (Array.isArray(provider.models) && provider.models.length > 0) {
    return provider.models.map((m) => ({ id: m.id, name: m.name || m.id }));
  }
  if (provider.model && provider.model.trim()) {
    return [{ id: provider.model.trim(), name: provider.model.trim() }];
  }
  return [];
}

function AssistantImageCard({
  image,
  theme,
  onFullscreen,
  onDownload,
}: {
  image: AssistantGeneratedImage;
  theme: 'minimal' | 'classic' | 'fulldark';
  onFullscreen: (src: string) => void;
  onDownload: (img: AssistantGeneratedImage) => void;
}) {
  const [loadedData, setLoadedData] = useState<string | null>(image.imageData || null);

  useEffect(() => {
    if (image.imageData) {
      setLoadedData(image.imageData);
      return;
    }
    if (image.imageDataId) {
      let cancelled = false;
      loadImageFromDb(image.imageDataId)
        .then((data) => {
          if (!cancelled && data) {
            setLoadedData(data);
          }
        })
        .catch((err) => {
          console.warn('[AssistantImageCard] Failed to load image from IndexedDB:', err);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [image.imageData, image.imageDataId]);

  const activeSrc = loadedData || image.url;

  return (
    <div
      className={`my-3 p-3 rounded-2xl border transition-all ${
        theme === 'classic'
          ? 'border-cyan-500/30 bg-slate-900/80 shadow-[0_4px_25px_rgba(6,182,212,0.15)]'
          : theme === 'fulldark'
          ? 'border-[#2a2a2a] bg-[#171717]'
          : 'border-zinc-800 bg-zinc-900/90'
      }`}
    >
      {/* Image preview with hover actions */}
      <div className="relative group/img overflow-hidden rounded-xl bg-black/40 flex items-center justify-center">
        <img
          src={activeSrc}
          alt={image.prompt}
          className="w-full max-h-[440px] object-contain rounded-xl transition-transform duration-300 group-hover/img:scale-[1.01]"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20 opacity-0 group-hover/img:opacity-100 transition-opacity flex flex-col justify-between p-3 pointer-events-none">
          <div className="flex justify-end gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={() => onFullscreen(activeSrc)}
              className="p-1.5 rounded-lg bg-black/70 text-white hover:bg-black/90 backdrop-blur-md transition-all shadow-md"
              title="View Fullscreen"
            >
              <Maximize2 size={14} />
            </button>
          </div>
          <div className="flex items-center justify-between text-xs text-white/90 pointer-events-auto">
            <span className="truncate max-w-[240px] font-medium drop-shadow-sm">
              {image.prompt}
            </span>
            <button
              type="button"
              onClick={() => onDownload(image)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 backdrop-blur-md text-white text-xs font-medium transition-all"
            >
              <Download size={12} />
              <span>Download</span>
            </button>
          </div>
        </div>
      </div>

      {/* Metadata and Controls */}
      <div className="mt-3 pt-2.5 border-t flex items-center justify-between flex-wrap gap-2 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
              theme === 'classic'
                ? 'bg-cyan-950/60 text-cyan-300 border-cyan-500/40'
                : theme === 'fulldark'
                ? 'bg-[#222] text-[#e0e0e0] border-[#333]'
                : 'bg-zinc-800 text-zinc-300 border-zinc-700/60'
            }`}
          >
            <Sparkles size={11} className={theme === 'classic' ? 'text-cyan-400' : 'text-purple-400'} />
            <span>{image.providerName}</span>
          </span>

          {image.model && (
            <span
              className={`hidden sm:inline-flex items-center text-[10.5px] px-2 py-0.5 rounded-md border ${
                theme === 'classic'
                  ? 'bg-slate-900/60 text-slate-300 border-cyan-500/20'
                  : theme === 'fulldark'
                  ? 'bg-[#1a1a1a] text-[#aaa] border-[#292929]'
                  : 'bg-zinc-950/60 text-zinc-400 border-zinc-800'
              }`}
            >
              {image.model}
            </span>
          )}

          <span
            className={`text-[10.5px] opacity-75 ${
              theme === 'classic' ? 'text-cyan-200/70' : 'text-zinc-400'
            }`}
          >
            {image.width} × {image.height}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onDownload(image)}
            className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1.5 transition-all ${
              theme === 'classic'
                ? 'border-cyan-500/30 bg-cyan-950/40 text-cyan-200 hover:bg-cyan-900/50 hover:text-white'
                : theme === 'fulldark'
                ? 'border-[#333] bg-[#222] text-[#eee] hover:bg-[#2c2c2c] hover:text-white'
                : 'border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700 hover:text-white'
            }`}
            title="Download Image"
          >
            <Download size={12} />
            <span className="hidden sm:inline">Download</span>
          </button>

          <Link
            to={`/image-studio?prompt=${encodeURIComponent(image.prompt)}`}
            className={`p-1.5 rounded-lg border transition-all ${
              theme === 'classic'
                ? 'border-cyan-500/20 text-cyan-300/80 hover:bg-cyan-950/40 hover:text-cyan-100'
                : theme === 'fulldark'
                ? 'border-[#2e2e2e] text-[#aaa] hover:bg-[#222] hover:text-white'
                : 'border-zinc-800 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
            title="Open in Image Studio"
          >
            <ExternalLink size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}

export function AssistantPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [messages, setMessages] = useState<Message[]>(loadMessages);
  const [sessions, setSessions] = useState<ArchivedChatSession[]>(() => initializeAndDeduplicateSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => loadActiveSessionId());
  const [activeProviderId, setActiveProviderId] = useState<string>(() => {
    const id = loadActiveSessionId();
    if (id) {
      const s = loadChatSessions().find((item) => item.id === id);
      if (s?.providerId) return s.providerId;
    }
    return 'existing';
  });
  const [activeModelId, setActiveModelId] = useState<string>(() => {
    const id = loadActiveSessionId();
    if (id) {
      const s = loadChatSessions().find((item) => item.id === id);
      if (s?.modelId) return s.modelId;
    }
    return '';
  });
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [bottomHistoryOpen, setBottomHistoryOpen] = useState<boolean>(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingSessionTitleDraft, setEditingSessionTitleDraft] = useState<string>('');
  const [sessionMemoryEditingTarget, setSessionMemoryEditingTarget] = useState<ArchivedChatSession | null>(null);
  const [sessionMemoryDraft, setSessionMemoryDraft] = useState<string>('');
  const [sessionMemoryDraftMaxLength, setSessionMemoryDraftMaxLength] = useState<number>(2200);
  const [sessionModelEditingTarget, setSessionModelEditingTarget] = useState<ArchivedChatSession | null>(null);
  const [sessionModelProviderDraft, setSessionModelProviderDraft] = useState<string>('existing');
  const [sessionModelIdDraft, setSessionModelIdDraft] = useState<string>('');
  const historyDropdownRef = useRef<HTMLDivElement>(null);
  const bottomHistoryDropdownRef = useRef<HTMLDivElement>(null);
  const [smartMemory, setSmartMemory] = useState(loadSmartMemory);
  const [smartMemoryMaxLength, setSmartMemoryMaxLength] = useState<number>(() => {
    const id = loadActiveSessionId();
    if (id) {
      const s = loadChatSessions().find((item) => item.id === id);
      if (s?.smartMemoryMaxLength) return s.smartMemoryMaxLength;
    }
    return storage.getSmartMemoryMaxLength();
  });
  const [webSearchEnabled, setWebSearchEnabled] = useState(loadWebSearchToggle);

  useEffect(() => {
    saveActiveSessionId(activeSessionId);
  }, [activeSessionId]);
  const [imageGenEnabled, setImageGenEnabled] = useState(loadImageGenToggle);
  const [imageEnhanceEnabled, setImageEnhanceEnabled] = useState<boolean>(() => storage.getAssistantImageEnhanceEnabled());
  const [showImageEnhanceTip, setShowImageEnhanceTip] = useState<boolean>(() => !storage.getAssistantImageEnhanceTipDismissed());
  const [webSearchExtendedEnabled, setWebSearchExtendedEnabled] = useState<boolean>(() => storage.getAssistantWebSearchExtendedEnabled());
  const [savedSkills, setSavedSkills] = useState<Skill[]>(() => storage.getSkills());
  const [skillsPanelOpen, setSkillsPanelOpen] = useState<boolean>(false);
  const [skillsLimitWarning, setSkillsLimitWarning] = useState<string | null>(null);
  const [canvasOpen, setCanvasOpen] = useState<boolean>(false);
  const [canvasArtifacts, setCanvasArtifacts] = useState<CanvasArtifact[]>(() => {
    try {
      const raw = localStorage.getItem('nexus_canvas_session_artifacts_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map((art) => ({
            ...art,
            messageIndex: typeof art.messageIndex === 'number' ? art.messageIndex : -1,
            kind: art.kind || art.type || 'html',
            currentVersionIndex:
              typeof art.currentVersionIndex === 'number'
                ? art.currentVersionIndex
                : Math.max(0, (Array.isArray(art.versions) ? art.versions.length : 1) - 1),
          }));
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [activeCanvasArtifactId, setActiveCanvasArtifactId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('nexus_canvas_active_id_v1') || null;
    } catch {
      return null;
    }
  });
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persist canvasArtifacts & activeCanvasArtifactId across reloads
  useEffect(() => {
    try {
      localStorage.setItem('nexus_canvas_session_artifacts_v1', JSON.stringify(canvasArtifacts.slice(0, 40)));
    } catch {
      // ignore quota errors
    }
  }, [canvasArtifacts]);

  useEffect(() => {
    try {
      if (activeCanvasArtifactId) {
        localStorage.setItem('nexus_canvas_active_id_v1', activeCanvasArtifactId);
      } else {
        localStorage.removeItem('nexus_canvas_active_id_v1');
      }
    } catch {
      // ignore
    }
  }, [activeCanvasArtifactId]);

  // Auto-open Canvas if user sent an artifact from Multi-Chat ("Open in Canvas")
  useEffect(() => {
    try {
      const autoOpenId = localStorage.getItem('nexus_canvas_auto_open_v1');
      if (autoOpenId) {
        localStorage.removeItem('nexus_canvas_auto_open_v1');
        setActiveCanvasArtifactId(autoOpenId);
        setCanvasOpen(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const syncSessionArtifacts = useCallback(
    (targetMessageIndex?: number) => {
      setCanvasArtifacts((prev) => {
        const byId = new Map<string, CanvasArtifact>();
        for (const item of prev) {
          byId.set(item.id, item);
        }

        const merged: CanvasArtifact[] = [];
        // Keep any custom starter-template artifacts created by the user
        for (const item of prev) {
          if (item.messageIndex < 0) {
            merged.push(item);
          }
        }

        messages.forEach((m, idx) => {
          if (m.role !== 'assistant' || !m.content?.trim()) return;
          if (idx === 0 && m.content === welcomeMessage.content) return;
          const extracted = extractArtifactsFromMessage(m.content, idx, m.diagramSvg);
          for (const art of extracted) {
            const existing = byId.get(art.id);
            if (existing && existing.versions.length > 1) {
              merged.push(existing);
            } else {
              merged.push(art);
            }
          }
        });

        if (typeof targetMessageIndex === 'number') {
          const matchForMsg = merged.find((a) => a.messageIndex === targetMessageIndex);
          if (matchForMsg) {
            setActiveCanvasArtifactId(matchForMsg.id);
          } else if (merged.length > 0) {
            setActiveCanvasArtifactId(merged[merged.length - 1].id);
          }
        } else if (merged.length > 0 && !activeCanvasArtifactId) {
          setActiveCanvasArtifactId(merged[merged.length - 1].id);
        }

        return merged;
      });
    },
    [messages, activeCanvasArtifactId],
  );

  const handleOpenCanvasForMessage = useCallback(
    (messageIndex: number) => {
      playTapSound();
      syncSessionArtifacts(messageIndex);
      setCanvasOpen(true);
    },
    [syncSessionArtifacts],
  );

  const handleOpenGlobalCanvas = useCallback(() => {
    playTapSound();
    syncSessionArtifacts();
    setCanvasOpen((prev) => !prev);
  }, [syncSessionArtifacts]);

  const handleSyncArtifactToMessage = useCallback(
    (messageIndex: number, updatedArtifact: CanvasArtifact) => {
      if (messageIndex < 0) return;
      setMessages((prev) => {
        const target = prev[messageIndex];
        if (!target || target.role !== 'assistant') return prev;
        let nextContent = target.content;
        const nextDiagramSvg =
          updatedArtifact.kind === 'svg' && updatedArtifact.id.endsWith('-architect-svg')
            ? updatedArtifact.content
            : target.diagramSvg;

        if (updatedArtifact.id.endsWith('-doc')) {
          nextContent = updatedArtifact.content;
        } else if (!updatedArtifact.id.endsWith('-architect-svg')) {
          const fenceLang = updatedArtifact.language || (updatedArtifact.kind === 'html' ? 'html' : '');
          const fencedBlock = `\`\`\`${fenceLang}\n${updatedArtifact.content}\n\`\`\``;
          const anyFenceRegex = /```[a-zA-Z0-9_-]*\n[\s\S]*?```/;
          if (anyFenceRegex.test(nextContent)) {
            nextContent = nextContent.replace(anyFenceRegex, fencedBlock);
          } else {
            nextContent = `${nextContent}\n\n${fencedBlock}`;
          }
        }

        const next = [...prev];
        next[messageIndex] = {
          ...target,
          content: nextContent,
          diagramSvg: nextDiagramSvg,
        };
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    const refreshSkills = () => {
      setSavedSkills(storage.getSkills());
    };
    window.addEventListener('nexus-skills-changed', refreshSkills);
    window.addEventListener('storage', refreshSkills);
    return () => {
      window.removeEventListener('nexus-skills-changed', refreshSkills);
      window.removeEventListener('storage', refreshSkills);
    };
  }, []);

  const enabledSkills = savedSkills.filter((s) => s.enabled).slice(0, MAX_ENABLED_SKILLS);
  const enabledSkillsCount = enabledSkills.length;
  const totalEnabledSkillChars = enabledSkills.reduce((acc, s) => acc + (s.chars || s.text.length), 0);
  const approxSkillTokensK = Math.max(0.1, Math.round((estimateTokens(totalEnabledSkillChars) / 1000) * 10) / 10);

  const formatSkillChars = (chars: number): string => {
    if (chars >= 1000) {
      return `${(chars / 1000).toFixed(1)}k chars`;
    }
    return `${chars} chars`;
  };

  const handleToggleSkillInAssistant = (e: React.MouseEvent, skill: Skill) => {
    e.stopPropagation();
    playTapSound();
    setSkillsLimitWarning(null);
    try {
      storage.setSkillEnabled(skill.id, !skill.enabled);
      setSavedSkills(storage.getSkills());
    } catch {
      setSkillsLimitWarning('Max 3 skills can be ON at the same time. Turn one off first.');
    }
  };
  const longPressTriggeredRef = useRef<boolean>(false);
  const webSearchLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const webSearchLongPressTriggeredRef = useRef<boolean>(false);
  const pendingSavesRef = useRef<Set<Promise<unknown>>>(new Set());

  useEffect(() => {
    const handleBeforeUnload = () => {
      if (pendingSavesRef.current.size > 0) {
        console.warn('[AssistantPage] Reload while an image was still saving');
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (historyDropdownRef.current && !historyDropdownRef.current.contains(e.target as Node)) {
        setHistoryOpen(false);
        setDeletingSessionId(null);
        setEditingSessionId(null);
        setEditingSessionTitleDraft('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [historyOpen]);

  useEffect(() => {
    if (!bottomHistoryOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (bottomHistoryDropdownRef.current && !bottomHistoryDropdownRef.current.contains(e.target as Node)) {
        setBottomHistoryOpen(false);
        setDeletingSessionId(null);
        setEditingSessionId(null);
        setEditingSessionTitleDraft('');
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBottomHistoryOpen(false);
        setDeletingSessionId(null);
        setEditingSessionId(null);
        setEditingSessionTitleDraft('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [bottomHistoryOpen]);
  const [deepResearchEnabled, setDeepResearchEnabled] = useState(loadDeepResearchToggle);
  const [deepResearchProgress, setDeepResearchProgress] = useState<number>(0);
  const [deepResearchPhase, setDeepResearchPhase] = useState<string>('');
  const [specialistProgress, setSpecialistProgress] = useState<number>(0);
  const [specialistPhase, setSpecialistPhase] = useState<string>('');
  const [imageLoadingPhase, setImageLoadingPhase] = useState<string>('');
  const [fullscreenModalImage, setFullscreenModalImage] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [memoryEditorOpen, setMemoryEditorOpen] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState(smartMemory);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearedToast, setClearedToast] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const [edgeTtsLoadingIndex, setEdgeTtsLoadingIndex] = useState<number | null>(null);
  const [edgeTtsPlayingIndex, setEdgeTtsPlayingIndex] = useState<number | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [expandedSources, setExpandedSources] = useState<Record<number, boolean>>({});
  const [expandedPapers, setExpandedPapers] = useState<Record<number, boolean>>({});
  const [expandedReasoning, setExpandedReasoning] = useState<Record<number, boolean>>({});
  const [copiedReasoningIndex, setCopiedReasoningIndex] = useState<number | null>(null);
  const [savedItemIds, setSavedItemIds] = useState<Set<string>>(() => {
    try {
      const items = storage.getSaved();
      return new Set(items.map((i) => i.id));
    } catch {
      return new Set();
    }
  });
  const [universalCopied, setUniversalCopied] = useState(false);
  const [universalSaved, setUniversalSaved] = useState(false);
  const [universalEdgeTtsPlaying, setUniversalEdgeTtsPlaying] = useState(false);
  const [universalEdgeTtsLoading, setUniversalEdgeTtsLoading] = useState(false);

  // Assistant Settings Panel state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [responseLanguage, setResponseLanguage] = useState<string>(() => storage.getAssistantLanguage());
  const [theme, setTheme] = useState<'minimal' | 'classic' | 'fulldark'>(() => storage.getAssistantTheme());
  const [permanentMemories, setPermanentMemories] = useState<string[]>(() => storage.getPermanentMemories());
  const [thinkingEffort, setThinkingEffort] = useState<'default' | 'medium' | 'high'>(() => getAssistantThinkingEffort());

  // Ensure mutual exclusivity on initial load if multiple were saved in localStorage
  const initialSpecialists = (() => {
    const raw = {
      architect: storage.getAssistantArchitectEnabled(),
      dataAnalysis: storage.getAssistantDataAnalysisEnabled(),
      multiChat: storage.getAssistantMultiChatEnabled(),
      coder: storage.getAssistantCoderEnabled(),
      webFetcher: storage.getAssistantWebFetcherEnabled(),
      wikimedia: storage.getAssistantWikimediaEnabled(),
      scholar: storage.getAssistantScholarEnabled(),
      tutor: storage.getAssistantTutorEnabled(),
      interview: storage.getAssistantInterviewEnabled(),
      automation: storage.getAssistantAutomationEnabled(),
      newAgent: storage.getAssistantNewAgentEnabled(),
      swarmLive: storage.getAssistantSwarmLiveEnabled(),
      commander: storage.getAssistantCommanderEnabled(),
      voiceAi: storage.getAssistantVoiceAiEnabled(),
      autoRoute: storage.getAssistantAutoRouteEnabled(),
    };
    let foundActive = false;
    const clean = { ...raw };
    const order: Array<keyof typeof raw> = [
      'autoRoute',
      'architect',
      'dataAnalysis',
      'multiChat',
      'coder',
      'webFetcher',
      'wikimedia',
      'scholar',
      'tutor',
      'interview',
      'automation',
      'newAgent',
      'swarmLive',
      'commander',
      'voiceAi',
    ];
    for (const key of order) {
      if (clean[key]) {
        if (foundActive) {
          clean[key] = false;
          if (key === 'autoRoute') storage.setAssistantAutoRouteEnabled(false);
          else if (key === 'architect') storage.setAssistantArchitectEnabled(false);
          else if (key === 'dataAnalysis') storage.setAssistantDataAnalysisEnabled(false);
          else if (key === 'multiChat') storage.setAssistantMultiChatEnabled(false);
          else if (key === 'coder') storage.setAssistantCoderEnabled(false);
          else if (key === 'webFetcher') storage.setAssistantWebFetcherEnabled(false);
          else if (key === 'wikimedia') storage.setAssistantWikimediaEnabled(false);
          else if (key === 'scholar') storage.setAssistantScholarEnabled(false);
          else if (key === 'tutor') storage.setAssistantTutorEnabled(false);
          else if (key === 'interview') storage.setAssistantInterviewEnabled(false);
          else if (key === 'automation') storage.setAssistantAutomationEnabled(false);
          else if (key === 'newAgent') storage.setAssistantNewAgentEnabled(false);
          else if (key === 'swarmLive') storage.setAssistantSwarmLiveEnabled(false);
          else if (key === 'commander') storage.setAssistantCommanderEnabled(false);
          else if (key === 'voiceAi') storage.setAssistantVoiceAiEnabled(false);
        } else {
          foundActive = true;
        }
      }
    }
    return clean;
  })();

  const [autoRouteEnabled, setAutoRouteEnabled] = useState<boolean>(initialSpecialists.autoRoute);
  const [knowledgeBaseEnabled, setKnowledgeBaseEnabled] = useState<boolean>(() =>
    storage.getAssistantKnowledgeBaseEnabled(),
  );
  const [libraryDocs, setLibraryDocs] = useState<LibraryDocument[]>(() => storage.getDocumentLibrary());
  const [savedWorkflows, setSavedWorkflows] = useState<Workflow[]>(() => storage.getWorkflows());
  const [paletteTrigger, setPaletteTrigger] = useState<ActivePaletteTrigger | null>(null);
  const [paletteSelectedIndex, setPaletteSelectedIndex] = useState<number>(0);
  const paletteButtonInsertRef = useRef<{
    kind: 'slash' | 'mention';
    previousInput: string;
    startIndex: number;
    addedLeadingSpace: boolean;
  } | null>(null);
  const manualMemoryEditedRef = useRef<boolean>(false);
  const activeRequestAbortRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<number>(0);
  const [editingUserMsgIndex, setEditingUserMsgIndex] = useState<number | null>(null);
  const [transformingMsgIndex, setTransformingMsgIndex] = useState<number | null>(null);
  const [docSaveState, setDocSaveState] = useState<
    Record<number, 'idle' | 'saving' | 'saved' | 'error'>
  >({});
  const [telegramSendState, setTelegramSendState] = useState<
    Record<number, 'idle' | 'sending' | 'sent' | 'error'>
  >({});

  useEffect(() => {
    let active = true;
    getLibraryDocuments()
      .then(({ documents }) => {
        if (active && Array.isArray(documents)) {
          setLibraryDocs(documents);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const refreshPaletteContextData = useCallback(() => {
    setSavedWorkflows(storage.getWorkflows());
    getLibraryDocuments()
      .then(({ documents }) => {
        if (Array.isArray(documents)) setLibraryDocs(documents);
      })
      .catch(() => {});
  }, []);

  const [multiChatEnabled, setMultiChatEnabled] = useState<boolean>(initialSpecialists.multiChat);
  const [architectEnabled, setArchitectEnabled] = useState<boolean>(initialSpecialists.architect);
  const [dataAnalysisEnabled, setDataAnalysisEnabled] = useState<boolean>(initialSpecialists.dataAnalysis);
  const [coderEnabled, setCoderEnabled] = useState<boolean>(initialSpecialists.coder);
  const [webFetcherEnabled, setWebFetcherEnabled] = useState<boolean>(initialSpecialists.webFetcher);
  const [wikimediaEnabled, setWikimediaEnabled] = useState<boolean>(initialSpecialists.wikimedia);
  const [scholarEnabled, setScholarEnabled] = useState<boolean>(initialSpecialists.scholar);
  const [tutorEnabled, setTutorEnabled] = useState<boolean>(initialSpecialists.tutor);
  const [interviewEnabled, setInterviewEnabled] = useState<boolean>(initialSpecialists.interview);
  const [automationEnabled, setAutomationEnabled] = useState<boolean>(initialSpecialists.automation);
  const [automationDrafts, setAutomationDrafts] = useState<Record<string, AutomationDraft>>(() =>
    normalizeAutomationDrafts(storage.getAutomationDrafts()),
  );
  const [automationGenerating, setAutomationGenerating] = useState(false);
  const [tutorSessions, setTutorSessions] = useState<Record<string, TutorSession>>(() =>
    normalizeTutorSessions(storage.getTutorSessions()),
  );
  const [tutorTopicDraft, setTutorTopicDraft] = useState<string>('');
  const [tutorLevel, setTutorLevel] = useState<TutorLevel>('intermediate');
  const [tutorGoal, setTutorGoal] = useState<TutorGoal>('learn');
  const tutorSessionsRef = useRef<Record<string, TutorSession>>({});
  const [interviewSessions, setInterviewSessions] = useState<Record<string, InterviewSession>>(() =>
    normalizeInterviewSessions(storage.getInterviewSessions()),
  );
  const [interviewTrack, setInterviewTrack] = useState<InterviewTrack>('job');
  const [interviewType, setInterviewType] = useState<InterviewType>('mixed');
  const [interviewCount, setInterviewCount] = useState<number>(5);
  const [interviewSubjectDraft, setInterviewSubjectDraft] = useState<string>('');
  const interviewSessionsRef = useRef<Record<string, InterviewSession>>({});
  const interviewSkipNextAdvanceRef = useRef<boolean>(false);
  const [newAgentEnabled, setNewAgentEnabled] = useState<boolean>(initialSpecialists.newAgent);
  const [swarmLiveEnabled, setSwarmLiveEnabled] = useState<boolean>(initialSpecialists.swarmLive);
  const [commanderEnabled, setCommanderEnabled] = useState<boolean>(initialSpecialists.commander);
  const [voiceAiEnabled, setVoiceAiEnabled] = useState<boolean>(initialSpecialists.voiceAi);
  const [voiceAiEngine, setVoiceAiEngine] = useState<'cloud' | 'edge'>('cloud');
  const voiceAiEngineRef = useRef<'cloud' | 'edge'>('cloud');
  const voiceAiEnabledRef = useRef<boolean>(initialSpecialists.voiceAi);
  const [voiceAiPlaying, setVoiceAiPlaying] = useState<boolean>(false);
  const [voiceAiLoading, setVoiceAiLoading] = useState<boolean>(false);
  const [voiceAiError, setVoiceAiError] = useState<string | null>(null);
  const voiceAiAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceAiHoldTimerRef = useRef<NodeJS.Timeout | null>(null);
  const voiceAiHoldTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    tutorSessionsRef.current = tutorSessions;
  }, [tutorSessions]);

  useEffect(() => {
    interviewSessionsRef.current = interviewSessions;
  }, [interviewSessions]);

  const activeTutorSession = tutorSessions[activeSessionId] ?? null;
  const activeInterviewSession = interviewSessions[activeSessionId] ?? null;
  const activeAutomationDraft = automationDrafts[activeSessionId] ?? null;
  const automationDraftsRef = useRef<Record<string, AutomationDraft>>(automationDrafts);
  const activeSessionIdRef = useRef<string>(activeSessionId);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  useEffect(() => {
    automationDraftsRef.current = automationDrafts;
  }, [automationDrafts]);

  // Audio Section: Auto-speak answers settings
  const [autoSpeakEnabled, setAutoSpeakEnabled] = useState<boolean>(() => storage.getAssistantAudioAutoSpeak());
  const [autoSpeakEngine, setAutoSpeakEngine] = useState<'edge' | 'browser'>(() => storage.getAssistantAudioEngine());
  const autoSpeakEnabledRef = useRef<boolean>(autoSpeakEnabled);

  // Two-way sync for AI Assistant toggles with /api/sync/settings when nexus_cli_sync_token is set
  const cliSettingsLoadedRef = useRef<boolean>(false);
  useEffect(() => {
    const token = (localStorage.getItem('nexus_cli_sync_token') || '').trim();
    if (!token) {
      cliSettingsLoadedRef.current = true;
      return;
    }
    let cancelled = false;
    fetch('/api/sync/settings', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { settings?: Record<string, unknown> } | null) => {
        if (cancelled || !data?.settings) return;
        const s = data.settings;
        if (typeof s.webSearch === 'boolean') setWebSearchEnabled(s.webSearch);
        if (typeof s.webSearchExtended === 'boolean') setWebSearchExtendedEnabled(s.webSearchExtended);
        if (typeof s.imageGen === 'boolean') setImageGenEnabled(s.imageGen);
        if (typeof s.imageEnhance === 'boolean') setImageEnhanceEnabled(s.imageEnhance);
        if (typeof s.autoSpeak === 'boolean') setAutoSpeakEnabled(s.autoSpeak);
        if (typeof s.multiChat === 'boolean') setMultiChatEnabled(s.multiChat);
        if (typeof s.architect === 'boolean') setArchitectEnabled(s.architect);
        if (typeof s.dataAnalysis === 'boolean') setDataAnalysisEnabled(s.dataAnalysis);
        if (typeof s.coder === 'boolean') setCoderEnabled(s.coder);
        if (typeof s.webFetcher === 'boolean') setWebFetcherEnabled(s.webFetcher);
        if (typeof s.wikimedia === 'boolean') setWikimediaEnabled(s.wikimedia);
        if (typeof s.scholar === 'boolean') setScholarEnabled(s.scholar);
        if (typeof s.tutor === 'boolean') setTutorEnabled(s.tutor);
        if (typeof s.interview === 'boolean') setInterviewEnabled(s.interview);
        if (typeof s.automation === 'boolean') setAutomationEnabled(s.automation);
        if (typeof s.newAgent === 'boolean') setNewAgentEnabled(s.newAgent);
        if (typeof s.swarmLive === 'boolean') setSwarmLiveEnabled(s.swarmLive);
        if (typeof s.commander === 'boolean') setCommanderEnabled(s.commander);
        if (typeof s.voiceAi === 'boolean') setVoiceAiEnabled(s.voiceAi);
        if (typeof s.autoRoute === 'boolean') setAutoRouteEnabled(s.autoRoute);
        if (typeof s.knowledgeBase === 'boolean') setKnowledgeBaseEnabled(s.knowledgeBase);
      })
      .catch(() => {})
      .finally(() => {
        cliSettingsLoadedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!cliSettingsLoadedRef.current) return;
    const token = (localStorage.getItem('nexus_cli_sync_token') || '').trim();
    if (!token) return;
    const timer = setTimeout(() => {
      void fetch('/api/sync/settings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          webSearch: webSearchEnabled,
          webSearchExtended: webSearchExtendedEnabled,
          imageGen: imageGenEnabled,
          imageEnhance: imageEnhanceEnabled,
          autoSpeak: autoSpeakEnabled,
          multiChat: multiChatEnabled,
          architect: architectEnabled,
          dataAnalysis: dataAnalysisEnabled,
          coder: coderEnabled,
          webFetcher: webFetcherEnabled,
          wikimedia: wikimediaEnabled,
          scholar: scholarEnabled,
          tutor: tutorEnabled,
          interview: interviewEnabled,
          automation: automationEnabled,
          newAgent: newAgentEnabled,
          swarmLive: swarmLiveEnabled,
          commander: commanderEnabled,
          voiceAi: voiceAiEnabled,
          autoRoute: autoRouteEnabled,
          knowledgeBase: knowledgeBaseEnabled,
        }),
      }).catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [
    webSearchEnabled,
    webSearchExtendedEnabled,
    imageGenEnabled,
    imageEnhanceEnabled,
    autoSpeakEnabled,
    multiChatEnabled,
    architectEnabled,
    dataAnalysisEnabled,
    coderEnabled,
    webFetcherEnabled,
    wikimediaEnabled,
    scholarEnabled,
    tutorEnabled,
    interviewEnabled,
    automationEnabled,
    newAgentEnabled,
    swarmLiveEnabled,
    commanderEnabled,
    voiceAiEnabled,
    autoRouteEnabled,
    knowledgeBaseEnabled,
  ]);


  const autoSpeakEngineRef = useRef<'edge' | 'browser'>(autoSpeakEngine);

  useEffect(() => {
    autoSpeakEnabledRef.current = autoSpeakEnabled;
  }, [autoSpeakEnabled]);

  useEffect(() => {
    autoSpeakEngineRef.current = autoSpeakEngine;
  }, [autoSpeakEngine]);

  useEffect(() => {
    voiceAiEngineRef.current = voiceAiEngine;
  }, [voiceAiEngine]);

  useEffect(() => {
    voiceAiEnabledRef.current = voiceAiEnabled;
  }, [voiceAiEnabled]);
  const [commanderConfig, setCommanderConfig] = useState<CommanderConfig>(() => storage.getCommanderConfig());
  const [commanderPromptsExpanded, setCommanderPromptsExpanded] = useState<boolean>(false);
  const [configuredAIProviders, setConfiguredAIProviders] = useState<AIProviderConfig[]>(
    () => storage.getAIProvidersState().providers || []
  );

  // Commander Manual Directives AI Enhance state
  const [commanderEnhanceIdea, setCommanderEnhanceIdea] = useState<string>('');
  const [enhancingCommanderPlan, setEnhancingCommanderPlan] = useState<boolean>(false);
  const [enhancingAlphaDirectives, setEnhancingAlphaDirectives] = useState<boolean>(false);
  const [enhancingBetaDirectives, setEnhancingBetaDirectives] = useState<boolean>(false);
  const [enhancingSynthDirectives, setEnhancingSynthDirectives] = useState<boolean>(false);
  const [commanderEnhanceError, setCommanderEnhanceError] = useState<string | null>(null);
  const [alphaEnhanceError, setAlphaEnhanceError] = useState<string | null>(null);
  const [betaEnhanceError, setBetaEnhanceError] = useState<string | null>(null);
  const [synthEnhanceError, setSynthEnhanceError] = useState<string | null>(null);

  // Independent per-agent AI Enhance idea inputs
  const [singleCommanderIdea, setSingleCommanderIdea] = useState<string>('');
  const [singleAlphaIdea, setSingleAlphaIdea] = useState<string>('');
  const [singleBetaIdea, setSingleBetaIdea] = useState<string>('');
  const [singleSynthIdea, setSingleSynthIdea] = useState<string>('');

  // 4 Agent System Prompt AI Enhance states
  const [singleCommanderSystemPromptIdea, setSingleCommanderSystemPromptIdea] = useState<string>('');
  const [singleAlphaSystemPromptIdea, setSingleAlphaSystemPromptIdea] = useState<string>('');
  const [singleBetaSystemPromptIdea, setSingleBetaSystemPromptIdea] = useState<string>('');
  const [singleSynthSystemPromptIdea, setSingleSynthSystemPromptIdea] = useState<string>('');

  const [enhancingCommanderSystemPrompt, setEnhancingCommanderSystemPrompt] = useState<boolean>(false);
  const [enhancingAlphaSystemPrompt, setEnhancingAlphaSystemPrompt] = useState<boolean>(false);
  const [enhancingBetaSystemPrompt, setEnhancingBetaSystemPrompt] = useState<boolean>(false);
  const [enhancingSynthSystemPrompt, setEnhancingSynthSystemPrompt] = useState<boolean>(false);

  const [commanderSystemPromptError, setCommanderSystemPromptError] = useState<string | null>(null);
  const [alphaSystemPromptError, setAlphaSystemPromptError] = useState<string | null>(null);
  const [betaSystemPromptError, setBetaSystemPromptError] = useState<string | null>(null);
  const [synthSystemPromptError, setSynthSystemPromptError] = useState<string | null>(null);

  const isEnhancingCommanderAny =
    enhancingCommanderPlan ||
    enhancingAlphaDirectives ||
    enhancingBetaDirectives ||
    enhancingSynthDirectives;

  const handleEnhanceCommanderDirectives = () => {
    const rawIdea = commanderEnhanceIdea.trim();
    if (!rawIdea || isEnhancingCommanderAny) return;

    // Reset error states
    setCommanderEnhanceError(null);
    setAlphaEnhanceError(null);
    setBetaEnhanceError(null);
    setSynthEnhanceError(null);

    // Set individual progress spinners
    setEnhancingCommanderPlan(true);
    setEnhancingAlphaDirectives(true);
    setEnhancingBetaDirectives(true);
    setEnhancingSynthDirectives(true);

    const commanderModel = commanderConfig.modelId || storage.getCommanderAgentModel('commander');
    const alphaModel =
      commanderConfig.alphaModelId ||
      commanderConfig.manualConfig.alphaModelId ||
      storage.getCommanderAgentModel('alpha');
    const betaModel =
      commanderConfig.betaModelId ||
      commanderConfig.manualConfig.betaModelId ||
      storage.getCommanderAgentModel('beta');
    const synthModel =
      commanderConfig.synthesizerModelId ||
      commanderConfig.manualConfig.synthesizerModelId ||
      storage.getCommanderAgentModel('synthesizer');

    const commanderProvider = getTargetProviderConfig(commanderModel);
    const alphaProvider = getTargetProviderConfig(alphaModel);
    const betaProvider = getTargetProviderConfig(betaModel);
    const synthProvider = getTargetProviderConfig(synthModel);

    const isAlphaSearchOn = Boolean(commanderConfig.manualConfig.alphaSearchEnabled);
    const isBetaSearchOn = Boolean(commanderConfig.manualConfig.betaSearchEnabled);

    // Call A: Commander Strategic Plan & System Prompt
    enhanceUniversalCommanderPlan({
      idea: rawIdea,
      providerConfig: commanderProvider,
    })
      .then((res) => {
        if (res.plan) {
          setCommanderConfig((prev) => {
            const updated: CommanderConfig = {
              ...prev,
              manualConfig: {
                ...prev.manualConfig,
                commanderPlan: res.plan,
              },
              systemPrompts: {
                ...prev.systemPrompts,
                ...(res.systemPrompt ? { commander: res.systemPrompt } : {}),
              },
            };
            storage.saveCommanderConfig(updated);
            return updated;
          });
        }
      })
      .catch((err: unknown) => {
        console.warn('[Commander Enhance] Commander plan failed:', err);
        setCommanderEnhanceError(err instanceof Error ? err.message : 'Plan enhancement failed');
      })
      .finally(() => {
        setEnhancingCommanderPlan(false);
      });

    // Call B: Agent Alpha (Specialist 1 & System Prompt)
    enhanceUniversalAlphaDirectives({
      idea: rawIdea,
      searchEnabled: isAlphaSearchOn,
      providerConfig: alphaProvider,
    })
      .then((alphaData) => {
        setCommanderConfig((prev) => {
          const updated: CommanderConfig = {
            ...prev,
            manualConfig: {
              ...prev.manualConfig,
              ...(alphaData.role ? { alphaRole: alphaData.role } : {}),
              ...(alphaData.task ? { alphaTask: alphaData.task } : {}),
              ...(isAlphaSearchOn && alphaData.searchQuery
                ? { alphaSearchQuery: alphaData.searchQuery }
                : {}),
            },
            systemPrompts: {
              ...prev.systemPrompts,
              ...(alphaData.systemPrompt ? { alpha: alphaData.systemPrompt } : {}),
            },
          };
          storage.saveCommanderConfig(updated);
          return updated;
        });
      })
      .catch((err: unknown) => {
        console.warn('[Commander Enhance] Agent Alpha failed:', err);
        setAlphaEnhanceError(err instanceof Error ? err.message : 'Alpha enhancement failed');
      })
      .finally(() => {
        setEnhancingAlphaDirectives(false);
      });

    // Call C: Agent Beta (Counter-Perspective / Specialist 2 & System Prompt)
    enhanceUniversalBetaDirectives({
      idea: rawIdea,
      searchEnabled: isBetaSearchOn,
      providerConfig: betaProvider,
    })
      .then((betaData) => {
        setCommanderConfig((prev) => {
          const updated: CommanderConfig = {
            ...prev,
            manualConfig: {
              ...prev.manualConfig,
              ...(betaData.role ? { betaRole: betaData.role } : {}),
              ...(betaData.task ? { betaTask: betaData.task } : {}),
              ...(isBetaSearchOn && betaData.searchQuery
                ? { betaSearchQuery: betaData.searchQuery }
                : {}),
            },
            systemPrompts: {
              ...prev.systemPrompts,
              ...(betaData.systemPrompt ? { beta: betaData.systemPrompt } : {}),
            },
          };
          storage.saveCommanderConfig(updated);
          return updated;
        });
      })
      .catch((err: unknown) => {
        console.warn('[Commander Enhance] Agent Beta failed:', err);
        setBetaEnhanceError(err instanceof Error ? err.message : 'Beta enhancement failed');
      })
      .finally(() => {
        setEnhancingBetaDirectives(false);
      });

    // Call D: Final Synthesizer (Synthesis Directives & System Prompt)
    enhanceUniversalSynthesizerDirectives({
      idea: rawIdea,
      providerConfig: synthProvider,
    })
      .then((res) => {
        if (res.directives) {
          setCommanderConfig((prev) => {
            const updated: CommanderConfig = {
              ...prev,
              manualConfig: {
                ...prev.manualConfig,
                synthesizerDirectives: res.directives,
              },
              systemPrompts: {
                ...prev.systemPrompts,
                ...(res.systemPrompt ? { synthesizer: res.systemPrompt } : {}),
              },
            };
            storage.saveCommanderConfig(updated);
            return updated;
          });
        }
      })
      .catch((err: unknown) => {
        console.warn('[Commander Enhance] Final Synthesizer failed:', err);
        setSynthEnhanceError(err instanceof Error ? err.message : 'Synthesis enhancement failed');
      })
      .finally(() => {
        setEnhancingSynthDirectives(false);
      });
  };

  const handleSingleEnhanceCommander = () => {
    const rawIdea = singleCommanderIdea.trim();
    if (!rawIdea || enhancingCommanderPlan) return;

    setCommanderEnhanceError(null);
    setEnhancingCommanderPlan(true);

    const commanderModel = commanderConfig.modelId || storage.getCommanderAgentModel('commander');
    const commanderProvider = getTargetProviderConfig(commanderModel);

    enhanceCommanderPlan({
      idea: rawIdea,
      providerConfig: commanderProvider,
    })
      .then((newPlan) => {
        if (newPlan) {
          setCommanderConfig((prev) => {
            const updated: CommanderConfig = {
              ...prev,
              manualConfig: {
                ...prev.manualConfig,
                commanderPlan: newPlan,
              },
            };
            storage.saveCommanderConfig(updated);
            return updated;
          });
        }
      })
      .catch((err: unknown) => {
        console.warn('[Commander Enhance Single] Commander plan failed:', err);
        setCommanderEnhanceError(err instanceof Error ? err.message : 'Plan enhancement failed');
      })
      .finally(() => {
        setEnhancingCommanderPlan(false);
      });
  };

  const handleSingleEnhanceAlpha = () => {
    const rawIdea = singleAlphaIdea.trim();
    if (!rawIdea || enhancingAlphaDirectives) return;

    setAlphaEnhanceError(null);
    setEnhancingAlphaDirectives(true);

    const alphaModel =
      commanderConfig.alphaModelId ||
      commanderConfig.manualConfig.alphaModelId ||
      storage.getCommanderAgentModel('alpha');
    const alphaProvider = getTargetProviderConfig(alphaModel);
    const isAlphaSearchOn = Boolean(commanderConfig.manualConfig.alphaSearchEnabled);

    enhanceAlphaDirectives({
      idea: rawIdea,
      searchEnabled: isAlphaSearchOn,
      providerConfig: alphaProvider,
    })
      .then((alphaData) => {
        setCommanderConfig((prev) => {
          const updated: CommanderConfig = {
            ...prev,
            manualConfig: {
              ...prev.manualConfig,
              ...(alphaData.role ? { alphaRole: alphaData.role } : {}),
              ...(alphaData.task ? { alphaTask: alphaData.task } : {}),
              ...(isAlphaSearchOn && alphaData.searchQuery
                ? { alphaSearchQuery: alphaData.searchQuery }
                : {}),
            },
          };
          storage.saveCommanderConfig(updated);
          return updated;
        });
      })
      .catch((err: unknown) => {
        console.warn('[Commander Enhance Single] Agent Alpha failed:', err);
        setAlphaEnhanceError(err instanceof Error ? err.message : 'Alpha enhancement failed');
      })
      .finally(() => {
        setEnhancingAlphaDirectives(false);
      });
  };

  const handleSingleEnhanceBeta = () => {
    const rawIdea = singleBetaIdea.trim();
    if (!rawIdea || enhancingBetaDirectives) return;

    setBetaEnhanceError(null);
    setEnhancingBetaDirectives(true);

    const betaModel =
      commanderConfig.betaModelId ||
      commanderConfig.manualConfig.betaModelId ||
      storage.getCommanderAgentModel('beta');
    const betaProvider = getTargetProviderConfig(betaModel);
    const isBetaSearchOn = Boolean(commanderConfig.manualConfig.betaSearchEnabled);

    enhanceBetaDirectives({
      idea: rawIdea,
      searchEnabled: isBetaSearchOn,
      providerConfig: betaProvider,
    })
      .then((betaData) => {
        setCommanderConfig((prev) => {
          const updated: CommanderConfig = {
            ...prev,
            manualConfig: {
              ...prev.manualConfig,
              ...(betaData.role ? { betaRole: betaData.role } : {}),
              ...(betaData.task ? { betaTask: betaData.task } : {}),
              ...(isBetaSearchOn && betaData.searchQuery
                ? { betaSearchQuery: betaData.searchQuery }
                : {}),
            },
          };
          storage.saveCommanderConfig(updated);
          return updated;
        });
      })
      .catch((err: unknown) => {
        console.warn('[Commander Enhance Single] Agent Beta failed:', err);
        setBetaEnhanceError(err instanceof Error ? err.message : 'Beta enhancement failed');
      })
      .finally(() => {
        setEnhancingBetaDirectives(false);
      });
  };

  const handleSingleEnhanceSynth = () => {
    const rawIdea = singleSynthIdea.trim();
    if (!rawIdea || enhancingSynthDirectives) return;

    setSynthEnhanceError(null);
    setEnhancingSynthDirectives(true);

    const synthModel =
      commanderConfig.synthesizerModelId ||
      commanderConfig.manualConfig.synthesizerModelId ||
      storage.getCommanderAgentModel('synthesizer');
    const synthProvider = getTargetProviderConfig(synthModel);

    enhanceSynthesizerDirectives({
      idea: rawIdea,
      providerConfig: synthProvider,
    })
      .then((newDirectives) => {
        if (newDirectives) {
          setCommanderConfig((prev) => {
            const updated: CommanderConfig = {
              ...prev,
              manualConfig: {
                ...prev.manualConfig,
                synthesizerDirectives: newDirectives,
              },
            };
            storage.saveCommanderConfig(updated);
            return updated;
          });
        }
      })
      .catch((err: unknown) => {
        console.warn('[Commander Enhance Single] Final Synthesizer failed:', err);
        setSynthEnhanceError(err instanceof Error ? err.message : 'Synthesis enhancement failed');
      })
      .finally(() => {
        setEnhancingSynthDirectives(false);
      });
  };

  const [copiedCommanderDirectives, setCopiedCommanderDirectives] = useState<boolean>(false);

  const handleCopyCommanderManualSettings = async () => {
    const commanderModel =
      commanderConfig.modelId || storage.getCommanderAgentModel('commander') || 'Active Default Provider';
    const alphaModel =
      commanderConfig.alphaModelId ||
      commanderConfig.manualConfig.alphaModelId ||
      storage.getCommanderAgentModel('alpha') ||
      'Active Default Provider';
    const betaModel =
      commanderConfig.betaModelId ||
      commanderConfig.manualConfig.betaModelId ||
      storage.getCommanderAgentModel('beta') ||
      'Active Default Provider';
    const synthModel =
      commanderConfig.synthesizerModelId ||
      commanderConfig.manualConfig.synthesizerModelId ||
      storage.getCommanderAgentModel('synthesizer') ||
      'Active Default Provider';

    const textToCopy = `=== COMMANDER MODE: 4-AGENT MANUAL CONFIGURATION & DIRECTIVES ===

[1. COMMANDER — Strategic Director]
• Role: Strategic Mission Director
• Model: ${commanderModel}
• Tactical Plan / Task:
${commanderConfig.manualConfig.commanderPlan?.trim() || '(No plan specified)'}

• System Prompt:
${commanderConfig.systemPrompts.commander?.trim() || '(Default system prompt)'}

==================================================

[2. AGENT ALPHA — Specialist 1 / Lead Investigator]
• Role: ${commanderConfig.manualConfig.alphaRole?.trim() || 'Lead Technical Investigator'}
• Model: ${alphaModel}
• Web Search: ${commanderConfig.manualConfig.alphaSearchEnabled ? 'Enabled' : 'Disabled'}
• Search Query: ${commanderConfig.manualConfig.alphaSearchQuery?.trim() || '(Blank = inherits user query)'}
• Task Instructions:
${commanderConfig.manualConfig.alphaTask?.trim() || '(No task instructions specified)'}

• System Prompt:
${commanderConfig.systemPrompts.alpha?.trim() || '(Default system prompt)'}

==================================================

[3. AGENT BETA — Specialist 2 / Counter-Perspective & Risk Analyst]
• Role: ${commanderConfig.manualConfig.betaRole?.trim() || 'Counter-Perspective & Risk Analyst'}
• Model: ${betaModel}
• Web Search: ${commanderConfig.manualConfig.betaSearchEnabled ? 'Enabled' : 'Disabled'}
• Search Query: ${commanderConfig.manualConfig.betaSearchQuery?.trim() || '(Blank = inherits user query)'}
• Task Instructions:
${commanderConfig.manualConfig.betaTask?.trim() || '(No task instructions specified)'}

• System Prompt:
${commanderConfig.systemPrompts.beta?.trim() || '(Default system prompt)'}

==================================================

[4. FINAL SYNTHESIZER — Supreme Master Resolution]
• Role: Final Synthesizer (Harmonization & Supreme Resolution)
• Model: ${synthModel}
• Task / Synthesis Directives:
${commanderConfig.manualConfig.synthesizerDirectives?.trim() || '(Default harmonization focus)'}

• System Prompt:
${commanderConfig.systemPrompts.synthesizer?.trim() || '(Default system prompt)'}
`;

    const success = await copyToClipboard(textToCopy);
    if (success) {
      setCopiedCommanderDirectives(true);
      triggerSettingsToast('Copied all 4 agent system prompts, roles, tasks & search queries to clipboard!');
      setTimeout(() => {
        setCopiedCommanderDirectives(false);
      }, 2500);
    }
  };

  useEffect(() => {
    const handleSyncAIProviders = () => {
      setConfiguredAIProviders(storage.getAIProvidersState().providers || []);
    };
    window.addEventListener('storage', handleSyncAIProviders);
    window.addEventListener('nexus-ai-providers-updated', handleSyncAIProviders);
    return () => {
      window.removeEventListener('storage', handleSyncAIProviders);
      window.removeEventListener('nexus-ai-providers-updated', handleSyncAIProviders);
    };
  }, []);
  const [webFetcherList, setWebFetcherList] = useState<WebFetcherResultItem[]>([]);
  const [webFetcherOriginalRequest, setWebFetcherOriginalRequest] = useState<string>('');
  const [webFetcherPinnedPage, setWebFetcherPinnedPage] = useState<WebFetcherPinnedPage | null>(null);
  const [webFetcherOriginalPage, setWebFetcherOriginalPage] = useState<WebFetcherPinnedPage | null>(null);
  useEffect(() => {
    if (!webFetcherEnabled) {
      setWebFetcherPinnedPage(null);
      setWebFetcherOriginalPage(null);
    }
  }, [webFetcherEnabled]);
  const [newMemoryInput, setNewMemoryInput] = useState('');
  const [editingMemoryIndex, setEditingMemoryIndex] = useState<number | null>(null);
  const [editingMemoryDraft, setEditingMemoryDraft] = useState('');
  const [settingsSavedToast, setSettingsSavedToast] = useState<string | null>(null);
  const [personaAudioPlayingKey, setPersonaAudioPlayingKey] = useState<string | null>(null);
  const [personaAudioLoadingKey, setPersonaAudioLoadingKey] = useState<string | null>(null);
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);
  const [modesSectionOpen, setModesSectionOpen] = useState(false);

  // Smart Follow-Up Suggestions (One-Tap Deep Dive Chips)
  const FOLLOW_UPS_STORAGE_KEY = 'nexus_assistant_followups_enabled';
  const [followUpsEnabled, setFollowUpsEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('nexus_assistant_followups_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [customFollowUpsMap, setCustomFollowUpsMap] = useState<
    Record<number, Array<{ category: string; emoji: string; label: string; prompt: string }>>
  >({});
  const [loadingFollowUpsIndex, setLoadingFollowUpsIndex] = useState<number | null>(null);
  const [dismissedFollowUpsMap, setDismissedFollowUpsMap] = useState<Record<number, boolean>>({});

  const toggleFollowUpsEnabled = () => {
    setFollowUpsEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(FOLLOW_UPS_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage error
      }
      triggerSettingsToast(
        next
          ? 'Smart Follow-Up Suggestions enabled'
          : 'Smart Follow-Up Suggestions disabled',
      );
      return next;
    });
  };

  const buildSmartFollowUpSuggestions = useCallback(
    (
      userQuery: string,
      assistantContent: string,
      tool?: Message['tool'],
    ): Array<{ category: string; emoji: string; label: string; prompt: string }> => {
      const strippedQuery = extractCoreTopicFromText(userQuery || '', assistantContent || '');

      // Extract headings or bold concepts from the assistant's answer
      const headings = Array.from(
        (assistantContent || '').matchAll(/^#{1,3}\s+([^\n]+)/gm),
      )
        .map((m) =>
          m[1]
            .replace(/[*_`~]/g, '')
            .replace(/^[\d.)\s-]+/, '')
            .trim(),
        )
        .filter((h) => h.length > 3 && h.length < 55 && !/^(overview|summary|conclusion|sources|references)/i.test(h));

      const boldTerms = Array.from(
        (assistantContent || '').matchAll(/\*\*([^*]{4,55})\*\*/g),
      )
        .map((m) => m[1].replace(/[:.,;!?]+$/, '').trim())
        .filter(
          (t) =>
            t.length > 3 &&
            !/^(note|tip|warning|source|claim|step|phase|verdict|summary|key|overview|official)/i.test(t),
        );

      const baseTopic = strippedQuery || headings[0] || boldTerms[0] || 'this topic';
      const shortTopic =
        baseTopic.length > 48
          ? baseTopic.slice(0, 46).replace(/\s+\S*$/, '') + '...'
          : baseTopic;

      const focusConcept1 =
        (headings[0] && headings[0].toLowerCase() !== baseTopic.toLowerCase() ? headings[0] : '') ||
        (boldTerms[0] && boldTerms[0].toLowerCase() !== baseTopic.toLowerCase() ? boldTerms[0] : '') ||
        shortTopic;
      const focusConcept2 = headings[1] || boldTerms[1] || focusConcept1;

      if (tool === 'coder') {
        return [
          {
            category: 'Go Deeper',
            emoji: '⚡',
            label: `Add error handling & edge cases to this code`,
            prompt: `How can we make this implementation for "${shortTopic}" production-ready with comprehensive error handling, edge-case validation, and unit tests?`,
          },
          {
            category: 'Optimize',
            emoji: '🔬',
            label: `Optimize performance & time/space complexity`,
            prompt: `Analyze the time and space complexity of this solution and show how to optimize it for high-scale performance.`,
          },
          {
            category: 'Next Step',
            emoji: '🧭',
            label: `Show a complete real-world integration example`,
            prompt: `Show a complete, end-to-end real-world usage example integrating this code into a full application.`,
          },
        ];
      }

      if (tool === 'image' || tool === 'wikimedia') {
        return [
          {
            category: 'Go Deeper',
            emoji: '⚡',
            label: `Explain the visual details & background of ${shortTopic}`,
            prompt: `Explain the key visual characteristics, historical context, and fascinating facts about ${shortTopic}.`,
          },
          {
            category: 'Compare',
            emoji: '🔬',
            label: `Compare key variations & styles of ${shortTopic}`,
            prompt: `Compare the most notable variations, styles, or related examples of ${shortTopic} in a clear breakdown.`,
          },
          {
            category: 'Next Step',
            emoji: '🧭',
            label: `Generate creative AI image prompts for ${shortTopic}`,
            prompt: `Give me 3 highly detailed cinematic prompt ideas to visualize ${shortTopic} from different artistic angles.`,
          },
        ];
      }

      return [
        {
          category: 'Go Deeper',
          emoji: '⚡',
          label:
            focusConcept1 && focusConcept1 !== shortTopic
              ? `Deep dive into ${focusConcept1}`
              : `Explain the underlying mechanism of ${shortTopic}`,
          prompt:
            focusConcept1 && focusConcept1 !== shortTopic
              ? `Go deeper into "${focusConcept1}" regarding ${shortTopic}—explain the technical details, internal mechanics, and key nuances.`
              : `Go deeper into "${shortTopic}" and explain the underlying mechanics, technical architecture, and most important nuances.`,
        },
        {
          category: 'Practical',
          emoji: '🔬',
          label: `Real-world examples & pros vs. cons comparison`,
          prompt: `Provide concrete real-world examples and a structured pros vs. cons comparison table for "${shortTopic}"${
            focusConcept2 && focusConcept2 !== shortTopic ? ` (including ${focusConcept2})` : ''
          }.`,
        },
        {
          category: 'Next Step',
          emoji: '🧭',
          label: `Future trends, common pitfalls & action checklist`,
          prompt: `What are the biggest common pitfalls, emerging future trends, and a practical step-by-step action checklist for "${shortTopic}"?`,
        },
      ];
    },
    [],
  );

  const handleRefreshFollowUpsWithAI = useCallback(
    async (msgIndex: number, userQuery: string, assistantContent: string) => {
      if (loadingFollowUpsIndex !== null) return;
      setLoadingFollowUpsIndex(msgIndex);
      try {
        const sessionProvider = storage.getProviderForSession(activeProviderId, activeModelId);
        const currentLanguage = storage.getAssistantLanguage();
        const langNote = currentLanguage ? ` Write the questions in ${currentLanguage}.` : '';
        const prompt = `Based on the user's question and the assistant's answer below, generate exactly 3 smart, concise follow-up questions the user can ask next:
1. One that drills deeper into a specific technical detail or concept mentioned.
2. One practical comparison, real-world application, or pros/cons question.
3. One forward-looking next step, edge case, or related angle.

User Question: "${(userQuery || '').slice(0, 300)}"
Assistant Answer Excerpt: "${(assistantContent || '').slice(0, 900)}"

Return ONLY valid JSON array of 3 objects with keys "label" (short chip text, max 9 words) and "prompt" (full clear question to send).${langNote}
Example: [{"label":"How does X handle Y at scale?","prompt":"How does X handle Y at scale in real production environments?"},{"label":"Compare X vs Z with a table","prompt":"Compare X and Z side-by-side in a detailed comparison table."},{"label":"What are the main risks of X?","prompt":"What are the main security and operational risks of adopting X?"}]`;

        const res = await api.aiChat(prompt, [], '', sessionProvider, false, {
          language: currentLanguage,
        });
        const rawText = (res.answer || '').trim();
        const jsonMatch = rawText.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (Array.isArray(parsed) && parsed.length >= 3) {
            const categories = [
              { category: 'Go Deeper', emoji: '⚡' },
              { category: 'Practical', emoji: '🔬' },
              { category: 'Next Step', emoji: '🧭' },
            ];
            const mapped = parsed.slice(0, 3).map((item, i) => {
              const labelStr = String(item?.label || item?.question || item?.prompt || '').trim();
              const promptStr = String(item?.prompt || item?.question || item?.label || '').trim();
              return {
                category: categories[i].category,
                emoji: categories[i].emoji,
                label: labelStr.length > 68 ? labelStr.slice(0, 65) + '...' : labelStr,
                prompt: promptStr || labelStr,
              };
            }).filter((x) => x.label && x.prompt);

            if (mapped.length === 3) {
              setCustomFollowUpsMap((prev) => ({ ...prev, [msgIndex]: mapped }));
            }
          }
        }
      } catch {
        // Keep existing context-aware suggestions if background AI call fails
      } finally {
        setLoadingFollowUpsIndex(null);
      }
    },
    [activeProviderId, activeModelId, loadingFollowUpsIndex],
  );

  const [webApiMode, setWebApiMode] = useState<'default' | 'custom'>(() => storage.getAssistantWebApiMode());
  const [customSearchKey, setCustomSearchKey] = useState<string>(() => storage.getAssistantCustomSearchKey());
  const [customSearchUrl, setCustomSearchUrl] = useState<string>(() => storage.getAssistantCustomSearchUrl());
  const [webApiCustomOpen, setWebApiCustomOpen] = useState<boolean>(() => {
    const mode = storage.getAssistantWebApiMode();
    const key = storage.getAssistantCustomSearchKey();
    const url = storage.getAssistantCustomSearchUrl();
    return mode === 'custom' && (!key.trim() || !url.trim());
  });
  const [showSearchKey, setShowSearchKey] = useState<boolean>(false);
  const [testSearchLoading, setTestSearchLoading] = useState<boolean>(false);
  const [testSearchResult, setTestSearchResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (settingsOpen) {
      if (webApiMode === 'custom' && (!customSearchKey.trim() || !customSearchUrl.trim())) {
        setWebApiCustomOpen(true);
      }
    }
  }, [settingsOpen, webApiMode, customSearchKey, customSearchUrl]);

  const handleSelectWebApiMode = (mode: 'default' | 'custom') => {
    setWebApiMode(mode);
    storage.setAssistantWebApiMode(mode);
    if (mode === 'custom') {
      setWebApiCustomOpen(true);
    } else {
      setTestSearchResult(null);
    }
  };

  const handleCustomSearchKeyChange = (val: string) => {
    setCustomSearchKey(val);
    storage.setAssistantCustomSearchKey(val);
    setTestSearchResult(null);
  };

  const handleCustomSearchUrlChange = (val: string) => {
    setCustomSearchUrl(val);
    storage.setAssistantCustomSearchUrl(val);
    setTestSearchResult(null);
  };

  const handleResetSearchToDefault = () => {
    setWebApiMode('default');
    storage.setAssistantWebApiMode('default');
    setCustomSearchKey('');
    storage.setAssistantCustomSearchKey('');
    setCustomSearchUrl('');
    storage.setAssistantCustomSearchUrl('');
    setTestSearchResult(null);
  };

  const handleTestSearchConnection = async () => {
    if (!customSearchKey.trim() || !customSearchUrl.trim() || testSearchLoading) return;
    setTestSearchLoading(true);
    setTestSearchResult(null);
    try {
      const res = await api.testCustomSearch({
        url: customSearchUrl.trim(),
        key: customSearchKey.trim(),
      });
      if (res.ok) {
        const count = res.count ?? 0;
        const time = res.timeMs ?? 0;
        setTestSearchResult({
          ok: true,
          message: `Works: ${count} ${count === 1 ? 'result' : 'results'} in ${time} ms`,
        });
      } else {
        setTestSearchResult({
          ok: false,
          message: res.error || 'Server returned an error',
        });
      }
    } catch {
      setTestSearchResult({
        ok: false,
        message: 'Server returned an error',
      });
    } finally {
      setTestSearchLoading(false);
    }
  };

  // Chat Appearance Colors (Answer title, inner box bg, link color)
  const [answerTitleColor, setAnswerTitleColor] = useState<string | null>(() => storage.getAssistantAnswerTitleColor());
  const [answerBoxColor, setAnswerBoxColor] = useState<string | null>(() => storage.getAssistantAnswerBoxColor());
  const [answerLinkColor, setAnswerLinkColor] = useState<string | null>(() => storage.getAssistantAnswerLinkColor());

  const [titleColorInput, setTitleColorInput] = useState<string>(() => storage.getAssistantAnswerTitleColor() || '');
  const [boxColorInput, setBoxColorInput] = useState<string>(() => storage.getAssistantAnswerBoxColor() || '');
  const [linkColorInput, setLinkColorInput] = useState<string>(() => storage.getAssistantAnswerLinkColor() || '');

  const [titleColorError, setTitleColorError] = useState<string>('');
  const [boxColorError, setBoxColorError] = useState<string>('');
  const [linkColorError, setLinkColorError] = useState<string>('');

  const isValidHexColor = (hex: string) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(hex.trim());

  const getThemeDefaultTitleColor = () => (theme === 'classic' ? '#67e8f9' : theme === 'fulldark' ? '#ececec' : '#ffffff');
  const getThemeDefaultBoxColor = () => (theme === 'classic' ? '#020617' : theme === 'fulldark' ? '#141414' : '#18181b');
  const getThemeDefaultLinkColor = () => (theme === 'classic' ? '#67e8f9' : '#38bdf8');

  const handleTitleColorChange = (val: string) => {
    setTitleColorInput(val);
    const trimmed = val.trim();
    if (!trimmed) {
      setTitleColorError('');
      setAnswerTitleColor(null);
      storage.setAssistantAnswerTitleColor(null);
      return;
    }
    if (isValidHexColor(trimmed)) {
      setTitleColorError('');
      setAnswerTitleColor(trimmed);
      storage.setAssistantAnswerTitleColor(trimmed);
    } else {
      setTitleColorError('Please enter a valid hex color (e.g. #38bdf8 or #fff)');
    }
  };

  const handleBoxColorChange = (val: string) => {
    setBoxColorInput(val);
    const trimmed = val.trim();
    if (!trimmed) {
      setBoxColorError('');
      setAnswerBoxColor(null);
      storage.setAssistantAnswerBoxColor(null);
      return;
    }
    if (isValidHexColor(trimmed)) {
      setBoxColorError('');
      setAnswerBoxColor(trimmed);
      storage.setAssistantAnswerBoxColor(trimmed);
    } else {
      setBoxColorError('Please enter a valid hex color (e.g. #020617 or #18181b)');
    }
  };

  const handleLinkColorChange = (val: string) => {
    setLinkColorInput(val);
    const trimmed = val.trim();
    if (!trimmed) {
      setLinkColorError('');
      setAnswerLinkColor(null);
      storage.setAssistantAnswerLinkColor(null);
      return;
    }
    if (isValidHexColor(trimmed)) {
      setLinkColorError('');
      setAnswerLinkColor(trimmed);
      storage.setAssistantAnswerLinkColor(trimmed);
    } else {
      setLinkColorError('Please enter a valid hex color (e.g. #67e8f9 or #60a5fa)');
    }
  };

  const handleResetAppearance = () => {
    setAnswerTitleColor(null);
    setAnswerBoxColor(null);
    setAnswerLinkColor(null);
    setTitleColorInput('');
    setBoxColorInput('');
    setLinkColorInput('');
    setTitleColorError('');
    setBoxColorError('');
    setLinkColorError('');
    storage.setAssistantAnswerTitleColor(null);
    storage.setAssistantAnswerBoxColor(null);
    storage.setAssistantAnswerLinkColor(null);
    triggerSettingsToast('Appearance reset to theme defaults');
  };

  const assistantCustomStyles: React.CSSProperties = {
    ...(answerTitleColor ? ({ '--assistant-answer-title-color': answerTitleColor } as React.CSSProperties) : {}),
    ...(answerBoxColor ? ({ '--assistant-answer-box-bg': answerBoxColor } as React.CSSProperties) : {}),
    ...(answerLinkColor ? ({ '--assistant-answer-link-color': answerLinkColor } as React.CSSProperties) : {}),
  };

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const edgeTtsAudioRef = useRef<HTMLAudioElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatTopRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const moreOptionsRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const webFetcherCancelledRef = useRef<boolean>(false);

  // Attached file state (Images with client-side <=1024px resizing, PDF/MD/TXT document context)
  interface AttachedFileItem {
    type: 'image' | 'document';
    name: string;
    size: number;
    dataUrl?: string;
    width?: number;
    height?: number;
    resized?: boolean;
    content?: string;
    extension?: string;
  }
  const [attachedFile, setAttachedFile] = useState<AttachedFileItem | null>(null);
  const [attachmentLoading, setAttachmentLoading] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  /**
   * Client-side image processor: checks dimensions and downscales on canvas
   * so the longer side is at most 1024px, keeping aspect ratio and reducing token cost.
   */
  const processSelectedImageFile = (file: File): Promise<AttachedFileItem> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = () => {
        const originalDataUrl = reader.result as string;
        const img = new Image();
        img.onerror = () => reject(new Error('Failed to load image for processing.'));
        img.onload = () => {
          const origW = img.naturalWidth || img.width;
          const origH = img.naturalHeight || img.height;
          const maxSide = Math.max(origW, origH);

          if (maxSide > 1024) {
            let newW = origW;
            let newH = origH;
            if (origW >= origH) {
              newW = 1024;
              newH = Math.round((origH * 1024) / origW);
            } else {
              newH = 1024;
              newW = Math.round((origW * 1024) / origH);
            }

            const canvas = document.createElement('canvas');
            canvas.width = newW;
            canvas.height = newH;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve({
                type: 'image',
                name: file.name,
                size: file.size,
                dataUrl: originalDataUrl,
                width: origW,
                height: origH,
                resized: false,
              });
              return;
            }
            ctx.drawImage(img, 0, 0, newW, newH);
            const mime = file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg';
            const resizedDataUrl = canvas.toDataURL(mime, 0.92);
            resolve({
              type: 'image',
              name: file.name,
              size: file.size,
              dataUrl: resizedDataUrl,
              width: newW,
              height: newH,
              resized: true,
            });
          } else {
            resolve({
              type: 'image',
              name: file.name,
              size: file.size,
              dataUrl: originalDataUrl,
              width: origW,
              height: origH,
              resized: false,
            });
          }
        };
        img.src = originalDataUrl;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAttachmentError(null);
    setAttachmentLoading(true);

    try {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const isImg =
        ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext) ||
        (file.type && file.type.startsWith('image/'));
      const isDoc =
        ['pdf', 'md', 'markdown', 'txt'].includes(ext) ||
        (file.type && (file.type.startsWith('text/') || file.type === 'application/pdf'));

      if (isImg) {
        const processedImg = await processSelectedImageFile(file);
        setAttachedFile(processedImg);
      } else if (isDoc) {
        let content = '';
        if (ext === 'pdf' || file.type === 'application/pdf') {
          content = await extractPdfText(file);
        } else {
          content = await file.text();
        }
        setAttachedFile({
          type: 'document',
          name: file.name,
          size: file.size,
          extension: ext,
          content,
        });
      } else {
        setAttachmentError('Unsupported file type. Please attach an image (.jpg, .png, .webp, .gif), PDF, Markdown, or text file.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to process attached file';
      setAttachmentError(msg);
    } finally {
      setAttachmentLoading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleInputPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    let imageFile: File | null = null;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          imageFile = file;
          break;
        }
      }
    }

    if (imageFile) {
      e.preventDefault();
      setAttachmentError(null);
      setAttachmentLoading(true);
      try {
        const processedImg = await processSelectedImageFile(imageFile);
        setAttachedFile(processedImg);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to process pasted image';
        setAttachmentError(msg);
      } finally {
        setAttachmentLoading(false);
      }
    }
  };

  const handleStopWebFetcher = () => {
    webFetcherCancelledRef.current = true;
    setLoading(false);
    setSpecialistProgress(0);
    setSpecialistPhase('');
  };

  useEffect(() => {
    if (!moreOptionsOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (moreOptionsRef.current && !moreOptionsRef.current.contains(event.target as Node)) {
        setMoreOptionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [moreOptionsOpen]);

  const triggerSettingsToast = (msg: string) => {
    setSettingsSavedToast(msg);
    setTimeout(() => setSettingsSavedToast(null), 3000);
  };

  // Helper to ensure mutual exclusivity among the Specialist Modes
  const disableOtherSpecialistModes = (
    except: 'autoRoute' | 'architect' | 'dataAnalysis' | 'multiChat' | 'coder' | 'webFetcher' | 'wikimedia' | 'scholar' | 'tutor' | 'interview' | 'automation' | 'newAgent' | 'swarmLive' | 'commander' | 'voiceAi',
  ) => {
    if (except !== 'autoRoute') {
      setAutoRouteEnabled(false);
      storage.setAssistantAutoRouteEnabled(false);
    }
    if (except !== 'multiChat') {
      setMultiChatEnabled(false);
      storage.setAssistantMultiChatEnabled(false);
    }
    if (except !== 'architect') {
      setArchitectEnabled(false);
      storage.setAssistantArchitectEnabled(false);
    }
    if (except !== 'dataAnalysis') {
      setDataAnalysisEnabled(false);
      storage.setAssistantDataAnalysisEnabled(false);
    }
    if (except !== 'coder') {
      setCoderEnabled(false);
      storage.setAssistantCoderEnabled(false);
    }
    if (except !== 'webFetcher') {
      setWebFetcherEnabled(false);
      storage.setAssistantWebFetcherEnabled(false);
      setWebFetcherList([]);
      setWebFetcherOriginalRequest('');
      setWebFetcherPinnedPage(null);
      setWebFetcherOriginalPage(null);
    }
    if (except !== 'wikimedia') {
      setWikimediaEnabled(false);
      storage.setAssistantWikimediaEnabled(false);
    }
    if (except !== 'scholar') {
      setScholarEnabled(false);
      storage.setAssistantScholarEnabled(false);
    }
    if (except !== 'tutor') {
      setTutorEnabled(false);
      storage.setAssistantTutorEnabled(false);
    }
    if (except !== 'interview') {
      setInterviewEnabled(false);
      storage.setAssistantInterviewEnabled(false);
    }
    if (except !== 'automation') {
      setAutomationEnabled(false);
      storage.setAssistantAutomationEnabled(false);
    }
    if (except !== 'newAgent') {
      setNewAgentEnabled(false);
      storage.setAssistantNewAgentEnabled(false);
    }
    if (except !== 'swarmLive') {
      setSwarmLiveEnabled(false);
      storage.setAssistantSwarmLiveEnabled(false);
    }
    if (except !== 'commander') {
      setCommanderEnabled(false);
      storage.setAssistantCommanderEnabled(false);
    }
    if (except !== 'voiceAi') {
      setVoiceAiEnabled(false);
      storage.setAssistantVoiceAiEnabled(false);
      stopVoiceAiAudio();
    }
  };

  const toggleAutoRoute = () => {
    const next = !autoRouteEnabled;
    if (next) {
      disableOtherSpecialistModes('autoRoute');
      setDeepResearchEnabled(false);
      setImageGenEnabled(false);
      try {
        localStorage.setItem(DEEP_RESEARCH_PREF_KEY, 'false');
        localStorage.setItem(IMAGE_GEN_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setAutoRouteEnabled(next);
    storage.setAssistantAutoRouteEnabled(next);
    triggerSettingsToast(
      next
        ? 'Smart Auto Router enabled: each prompt routes to the best specialist automatically'
        : 'Smart Auto Router disabled',
    );
  };

  const toggleKnowledgeBase = () => {
    const next = !knowledgeBaseEnabled;
    setKnowledgeBaseEnabled(next);
    storage.setAssistantKnowledgeBaseEnabled(next);
    refreshPaletteContextData();
    const activeCount = libraryDocs.filter((d) => d.enabledForJarvis).length;
    triggerSettingsToast(
      next
        ? activeCount > 0
          ? `Document Library grounding ON (${activeCount} active doc${activeCount === 1 ? '' : 's'})`
          : 'Document Library grounding ON (upload docs in Settings → Document Library)'
        : 'Document Library grounding OFF',
    );
  };

  const handleSendMessageToTelegram = async (text: string, index: number) => {
    const cleaned = stripTierLabels(text).trim();
    if (!cleaned || telegramSendState[index] === 'sending') return;

    setTelegramSendState((prev) => ({ ...prev, [index]: 'sending' }));
    try {
      const result = await sendAssistantMessageToTelegram(cleaned, 'NEXUS AI Assistant');
      if (result.ok) {
        setTelegramSendState((prev) => ({ ...prev, [index]: 'sent' }));
        triggerSettingsToast(
          result.botUsername
            ? `Sent to Telegram via @${result.botUsername}`
            : 'Sent to Telegram successfully',
        );
        setTimeout(() => {
          setTelegramSendState((prev) => ({ ...prev, [index]: 'idle' }));
        }, 3500);
      } else {
        setTelegramSendState((prev) => ({ ...prev, [index]: 'error' }));
        triggerSettingsToast(result.error || 'Failed to send to Telegram.');
        setTimeout(() => {
          setTelegramSendState((prev) => ({ ...prev, [index]: 'idle' }));
        }, 4500);
      }
    } catch {
      setTelegramSendState((prev) => ({ ...prev, [index]: 'error' }));
      triggerSettingsToast('Failed to reach Telegram endpoint.');
      setTimeout(() => {
        setTelegramSendState((prev) => ({ ...prev, [index]: 'idle' }));
      }, 4500);
    }
  };

  const handleStopGeneration = () => {
    playTapSound();
    activeRequestIdRef.current += 1;
    webFetcherCancelledRef.current = true;
    if (activeRequestAbortRef.current) {
      try {
        activeRequestAbortRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      activeRequestAbortRef.current = null;
    }
    setLoading(false);
    setTransformingMsgIndex(null);
    setSpecialistProgress(0);
    setSpecialistPhase('');
    setDeepResearchProgress(0);
    setDeepResearchPhase('');
    setImageLoadingPhase('');
    triggerSettingsToast('Generation stopped');
  };

  const handleSaveReplyToDocumentLibrary = async (content: string, index: number) => {
    const cleaned = stripTierLabels(content).trim();
    if (!cleaned || docSaveState[index] === 'saving') return;

    playTapSound();
    setDocSaveState((prev) => ({ ...prev, [index]: 'saving' }));

    let promptHint = '';
    for (let i = index - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user' && messages[i].content.trim()) {
        promptHint = messages[i].content;
        break;
      }
    }

    try {
      const savedDoc = await saveAssistantReplyToDocumentLibrary(cleaned, promptHint);
      refreshPaletteContextData();
      setDocSaveState((prev) => ({ ...prev, [index]: 'saved' }));
      triggerSettingsToast(`Saved "${savedDoc.name}" to Document Library (@doc)`);
      setTimeout(() => {
        setDocSaveState((prev) => ({ ...prev, [index]: 'idle' }));
      }, 4000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save to Document Library.';
      setDocSaveState((prev) => ({ ...prev, [index]: 'error' }));
      triggerSettingsToast(msg);
      setTimeout(() => {
        setDocSaveState((prev) => ({ ...prev, [index]: 'idle' }));
      }, 4000);
    }
  };

  const handleForkChatFromMessage = (index: number) => {
    if (loading) return;
    playTapSound();
    // Archive current conversation cleanly first
    archiveCurrentSession(messages, smartMemory, activeSessionId, smartMemoryMaxLength, activeProviderId, activeModelId);

    const forkedMessages = messages.slice(0, index + 1).map((m) => ({ ...m }));
    const forkedId = generateSessionId();
    const forkedMemory = buildLocalMemory(forkedMessages, smartMemoryMaxLength);

    archiveCurrentSession(
      forkedMessages,
      forkedMemory,
      forkedId,
      smartMemoryMaxLength,
      activeProviderId,
      activeModelId,
    );

    activeSessionIdRef.current = forkedId;
    setActiveSessionId(forkedId);
    saveActiveSessionId(forkedId);
    setMessages(forkedMessages);
    manualMemoryEditedRef.current = false;
    setSmartMemory(forkedMemory);
    setMemoryDraft(forkedMemory);
    setEditingUserMsgIndex(null);
    setTransformingMsgIndex(null);
    setDocSaveState({});
    setTelegramSendState({});
    setExpandedSources({});
    setCustomFollowUpsMap({});
    setDismissedFollowUpsMap({});
    setError('');
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify({ id: forkedId, messages: forkedMessages }));
      if (forkedMemory) {
        localStorage.setItem(MEMORY_KEY, forkedMemory);
      } else {
        localStorage.removeItem(MEMORY_KEY);
      }
    } catch {
      // Ignore storage errors
    }
    setSessions(loadChatSessions());
    triggerSettingsToast('Forked chat into a new saved session');
  };

  const handleRestoreOriginalReply = (index: number) => {
    playTapSound();
    setMessages((current) =>
      current.map((msg, idx) =>
        idx === index && msg.originalContent
          ? {
              ...msg,
              content: msg.originalContent,
              originalContent: undefined,
              transformLabel: undefined,
            }
          : msg,
      ),
    );
  };

  const handleQuickTransformReply = async (
    index: number,
    kind: QuickTransformKind,
    targetLanguage?: string,
  ) => {
    if (loading || transformingMsgIndex !== null) return;
    const targetMsg = messages[index];
    if (!targetMsg || targetMsg.role !== 'assistant' || !targetMsg.content.trim()) return;

    playTapSound();
    const sourceContent = targetMsg.originalContent || targetMsg.content;
    const lang = (targetLanguage || 'Spanish').trim();

    let label = 'Shorter';
    let instruction =
      'Rewrite the answer below so it is noticeably shorter, sharper, and focused only on the essential facts. Keep key numbers, links, or code intact. Return ONLY the rewritten answer.';

    if (kind === 'bullets') {
      label = 'Bullet Points';
      instruction =
        'Restructure the answer below into clear, scannable bullet points with concise headings where helpful. Preserve all key facts and details. Return ONLY the restructured answer.';
    } else if (kind === 'eli5') {
      label = 'ELI5';
      instruction =
        'Rewrite the answer below in simple, everyday language (Explain Like I\'m 5) with a brief relatable analogy, avoiding unnecessary jargon. Return ONLY the simplified answer.';
    } else if (kind === 'translate') {
      label = `Translated · ${lang}`;
      instruction = `Translate the answer below accurately and naturally into ${lang}. Preserve markdown structure, code blocks, and formatting. Return ONLY the translated answer.`;
    }

    const abortController = new AbortController();
    activeRequestAbortRef.current = abortController;
    const requestId = ++activeRequestIdRef.current;

    setTransformingMsgIndex(index);
    setLoading(true);
    setError('');

    try {
      const sessionProvider = storage.getProviderForSession(activeProviderId, activeModelId);
      const transformPrompt = `${instruction}\n\n---\nORIGINAL ANSWER:\n${sourceContent}`;
      const res = await api.aiChat(
        transformPrompt,
        [],
        '',
        sessionProvider,
        false,
        {
          language: kind === 'translate' ? lang : storage.getAssistantLanguage(),
          signal: abortController.signal,
          disableReasoning: true,
        },
      );

      if (abortController.signal.aborted || activeRequestIdRef.current !== requestId) {
        return;
      }

      const rewritten = stripTierLabels(res.answer || '').trim();
      if (rewritten) {
        setMessages((current) =>
          current.map((msg, idx) =>
            idx === index
              ? {
                  ...msg,
                  content: rewritten,
                  originalContent: msg.originalContent || msg.content,
                  transformLabel: label,
                }
              : msg,
          ),
        );
        triggerSettingsToast(`Reply transformed (${label})`);
      }
    } catch (err) {
      if (
        abortController.signal.aborted ||
        activeRequestIdRef.current !== requestId ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : 'Quick transform failed.';
      triggerSettingsToast(errMsg);
    } finally {
      if (activeRequestIdRef.current === requestId) {
        activeRequestAbortRef.current = null;
        setTransformingMsgIndex(null);
        setLoading(false);
      }
    }
  };

  const handleEditAndResendUserMessage = (index: number, editedText: string) => {
    const cleaned = editedText.trim();
    if (!cleaned || loading) return;
    playTapSound();
    setEditingUserMsgIndex(null);
    const truncated = messages.slice(0, index);
    const nextMemory = buildLocalMemory(truncated, smartMemoryMaxLength);
    setSmartMemory(nextMemory);
    setMemoryDraft(nextMemory);
    setDocSaveState({});
    setTelegramSendState({});
    setExpandedSources({});
    setCustomFollowUpsMap({});
    setDismissedFollowUpsMap({});
    void sendMessage(cleaned, {
      baseMessagesOverride: truncated,
      baseMemoryOverride: nextMemory,
    });
  };

  const handleRegenerateAssistantMessage = (index: number, override?: RegenerateOverride) => {
    if (loading) return;
    let userIdx = -1;
    for (let i = index - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user' && messages[i].content.trim()) {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) {
      triggerSettingsToast('No preceding user prompt found to regenerate.');
      return;
    }

    playTapSound();
    const promptToRetry = messages[userIdx].content;
    const truncated = messages.slice(0, userIdx);
    const nextMemory = buildLocalMemory(truncated, smartMemoryMaxLength);
    setSmartMemory(nextMemory);
    setMemoryDraft(nextMemory);
    setEditingUserMsgIndex(null);
    setDocSaveState({});
    setTelegramSendState({});
    setExpandedSources({});
    setCustomFollowUpsMap({});
    setDismissedFollowUpsMap({});
    void sendMessage(promptToRetry, {
      baseMessagesOverride: truncated,
      baseMemoryOverride: nextMemory,
      regenerateOverride: override,
    });
  };

  const availableModelOptions: ModelChoiceOption[] = (() => {
    try {
      const providersState = storage.getAIProvidersState();
      const opts: ModelChoiceOption[] = [];
      for (const provider of providersState.providers || []) {
        if (!provider.enabled) continue;
        const models = getProviderModels(provider);
        for (const m of models) {
          const isActive =
            (activeProviderId === provider.id && (activeModelId === m.id || (!activeModelId && models[0]?.id === m.id))) ||
            (activeProviderId === 'existing' && providersState.activeProviderId === provider.id && (provider.model === m.id || models[0]?.id === m.id));
          opts.push({
            providerId: provider.id,
            providerName: provider.name || provider.id,
            modelId: m.id,
            modelName: m.name || m.id,
            isActive,
          });
        }
      }
      return opts;
    } catch {
      return [];
    }
  })();

  const stopVoiceAiAudio = () => {
    if (voiceAiAudioRef.current) {
      voiceAiAudioRef.current.pause();
      voiceAiAudioRef.current = null;
    }
    setVoiceAiPlaying(false);
    setVoiceAiLoading(false);
  };

  const handleVoiceAiHoldStart = () => {
    voiceAiHoldTriggeredRef.current = false;
    if (voiceAiHoldTimerRef.current) {
      clearTimeout(voiceAiHoldTimerRef.current);
      voiceAiHoldTimerRef.current = null;
    }
    voiceAiHoldTimerRef.current = setTimeout(() => {
      voiceAiHoldTriggeredRef.current = true;
      setVoiceAiEngine((prev) => {
        const next = prev === 'cloud' ? 'edge' : 'cloud';
        voiceAiEngineRef.current = next;
        try {
          Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
        } catch {
          // ignore
        }
        triggerSettingsToast(
          next === 'edge'
            ? 'Voice AI: switched to Microsoft Edge TTS engine (Free / Unlimited)'
            : 'Voice AI: switched to Cloud Voice AI engine (ElevenLabs)'
        );
        return next;
      });
      // Ensure Voice AI is turned ON
      setVoiceAiEnabled(true);
      voiceAiEnabledRef.current = true;
      storage.setAssistantVoiceAiEnabled(true);
      disableOtherSpecialistModes('voiceAi');
    }, 5000);
  };

  const handleVoiceAiHoldEnd = () => {
    if (voiceAiHoldTimerRef.current) {
      clearTimeout(voiceAiHoldTimerRef.current);
      voiceAiHoldTimerRef.current = null;
    }
    if (voiceAiHoldTriggeredRef.current) {
      setTimeout(() => {
        voiceAiHoldTriggeredRef.current = false;
      }, 300);
    }
  };

  const speakWithVoiceAi = async (text: string) => {
    if (!text || !text.trim()) return;

    stopVoiceAiAudio();
    setVoiceAiError(null);
    setVoiceAiLoading(true);

    try {
      const cleaned = cleanMarkdownForSpeech(text);
      if (!cleaned.trim()) {
        setVoiceAiLoading(false);
        return;
      }

      let audioBlob: Blob;
      const currentEngine = voiceAiEngineRef.current;

      if (currentEngine === 'edge') {
        const edgeVoice = storage.getEdgeVoice() || 'en-US-AriaNeural';
        audioBlob = await synthesizeEdgeAudio(cleaned, edgeVoice);
      } else {
        const activeVoiceProvider = storage.getActiveVoiceProvider();
        if (!activeVoiceProvider) {
          setVoiceAiError('No active Cloud Voice AI provider configured. Please configure an active voice provider in AI Providers Settings.');
          setVoiceAiLoading(false);
          return;
        }

        const selectedCloudVoice = storage.getCloudVoice() || activeVoiceProvider.defaultVoice || 'EXAVITQu4vr4xnSDxMaL';
        const studioSettings = {
          stability: 0.5,
          similarityBoost: 0.75,
          speed: 1.0,
        };

        const result = await synthesizeCloudVoiceAudio(
          activeVoiceProvider,
          cleaned,
          selectedCloudVoice,
          undefined,
          studioSettings
        );
        audioBlob = result.blob;
      }

      const url = URL.createObjectURL(audioBlob);
      const audio = new Audio(url);
      voiceAiAudioRef.current = audio;

      audio.onplay = () => {
        setVoiceAiPlaying(true);
        setVoiceAiLoading(false);
      };
      audio.onended = () => {
        setVoiceAiPlaying(false);
        setVoiceAiLoading(false);
        voiceAiAudioRef.current = null;
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setVoiceAiPlaying(false);
        setVoiceAiLoading(false);
        voiceAiAudioRef.current = null;
        URL.revokeObjectURL(url);
      };

      await audio.play();
    } catch (err: unknown) {
      console.error('[Voice AI Specialist] Speech error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      setVoiceAiError(msg);
      setVoiceAiLoading(false);
      setVoiceAiPlaying(false);
    }
  };

  const toggleVoiceAi = () => {
    const next = !voiceAiEnabled;
    if (next) {
      disableOtherSpecialistModes('voiceAi');
    } else {
      stopVoiceAiAudio();
    }
    setVoiceAiEnabled(next);
    voiceAiEnabledRef.current = next;
    storage.setAssistantVoiceAiEnabled(next);
    triggerSettingsToast(
      next
        ? `Voice AI enabled: assistant answers will be spoken with ${voiceAiEngineRef.current === 'edge' ? 'Edge TTS' : 'Cloud Voice AI'}`
        : 'Voice AI disabled',
    );
  };

  const toggleAutoSpeak = () => {
    const next = !autoSpeakEnabled;
    setAutoSpeakEnabled(next);
    autoSpeakEnabledRef.current = next;
    storage.setAssistantAudioAutoSpeak(next);
    if (!next) {
      stopSpeak();
      if (edgeTtsAudioRef.current) {
        edgeTtsAudioRef.current.pause();
        edgeTtsAudioRef.current.src = '';
        edgeTtsAudioRef.current = null;
      }
      setEdgeTtsPlayingIndex(null);
      setEdgeTtsLoadingIndex(null);
    }
    triggerSettingsToast(
      next
        ? `Auto-speak answers enabled (${autoSpeakEngineRef.current === 'edge' ? 'Edge TTS' : 'Browser Speaker'})`
        : 'Auto-speak answers disabled',
    );
  };

  const handleAudioEngineChange = (engine: 'edge' | 'browser') => {
    setAutoSpeakEngine(engine);
    autoSpeakEngineRef.current = engine;
    storage.setAssistantAudioEngine(engine);
    triggerSettingsToast(
      `Auto-speak engine: ${engine === 'edge' ? 'Microsoft Edge TTS' : 'Browser Speaker'}`,
    );
  };

  const toggleMultiChat = () => {
    const next = !multiChatEnabled;
    if (next) {
      disableOtherSpecialistModes('multiChat');
    }
    setMultiChatEnabled(next);
    storage.setAssistantMultiChatEnabled(next);
    triggerSettingsToast(
      next
        ? 'Multi Chat enabled: 3-Persona panel will process all messages'
        : 'Multi Chat disabled: standard single assistant active',
    );
  };

  const toggleArchitect = () => {
    const next = !architectEnabled;
    if (next) {
      disableOtherSpecialistModes('architect');
      setWebSearchEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setArchitectEnabled(next);
    storage.setAssistantArchitectEnabled(next);
    triggerSettingsToast(
      next
        ? 'Architect Mode enabled (automatic web search disabled)'
        : 'Architect Mode disabled',
    );
  };

  const toggleDataAnalysis = () => {
    const next = !dataAnalysisEnabled;
    if (next) {
      disableOtherSpecialistModes('dataAnalysis');
      setWebSearchEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setDataAnalysisEnabled(next);
    storage.setAssistantDataAnalysisEnabled(next);
    triggerSettingsToast(
      next
        ? 'Data Analysis Mode enabled (automatic web search disabled)'
        : 'Data Analysis Mode disabled',
    );
  };

  const toggleCoder = () => {
    const next = !coderEnabled;
    if (next) {
      disableOtherSpecialistModes('coder');
      setWebSearchEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setCoderEnabled(next);
    storage.setAssistantCoderEnabled(next);
    triggerSettingsToast(
      next
        ? 'Coder Mode enabled: research-grounded code pipeline active'
        : 'Coder Mode disabled',
    );
  };

  const toggleWebFetcher = () => {
    const next = !webFetcherEnabled;
    if (next) {
      disableOtherSpecialistModes('webFetcher');
    } else {
      setWebFetcherList([]);
      setWebFetcherOriginalRequest('');
      setWebFetcherPinnedPage(null);
      setWebFetcherOriginalPage(null);
    }
    setWebFetcherEnabled(next);
    storage.setAssistantWebFetcherEnabled(next);
    triggerSettingsToast(
      next
        ? 'Web Fetcher enabled: live URL content extraction active'
        : 'Web Fetcher disabled',
    );
  };

  const toggleWikimedia = () => {
    const next = !wikimediaEnabled;
    if (next) {
      disableOtherSpecialistModes('wikimedia');
    }
    setWikimediaEnabled(next);
    storage.setAssistantWikimediaEnabled(next);
    triggerSettingsToast(
      next
        ? 'Wikimedia Mode enabled: 5 real images from Wikimedia'
        : 'Wikimedia Mode disabled',
    );
  };

  const toggleScholar = () => {
    const next = !scholarEnabled;
    if (next) {
      disableOtherSpecialistModes('scholar');
    }
    setScholarEnabled(next);
    storage.setAssistantScholarEnabled(next);
    triggerSettingsToast(
      next
        ? 'Scholar Mode enabled: real papers from your Scholar API'
        : 'Scholar Mode disabled',
    );
  };

  const toggleTutor = () => {
    const next = !tutorEnabled;
    if (next) {
      disableOtherSpecialistModes('tutor');
      setWebSearchEnabled(false);
      setDeepResearchEnabled(false);
      setImageGenEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
        localStorage.setItem(DEEP_RESEARCH_PREF_KEY, 'false');
        localStorage.setItem(IMAGE_GEN_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setTutorEnabled(next);
    storage.setAssistantTutorEnabled(next);
    triggerSettingsToast(
      next
        ? 'Tutor Mode enabled: guided Socratic lessons active'
        : 'Tutor Mode disabled',
    );
  };

  const toggleInterview = () => {
    const next = !interviewEnabled;
    if (next) {
      disableOtherSpecialistModes('interview');
      setWebSearchEnabled(false);
      setDeepResearchEnabled(false);
      setImageGenEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
        localStorage.setItem(DEEP_RESEARCH_PREF_KEY, 'false');
        localStorage.setItem(IMAGE_GEN_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setInterviewEnabled(next);
    storage.setAssistantInterviewEnabled(next);
    triggerSettingsToast(
      next
        ? 'Interview Coach enabled: Job Mock & Discovery interviewer active'
        : 'Interview Coach disabled',
    );
  };

  const toggleAutomation = () => {
    const next = !automationEnabled;
    if (next) {
      disableOtherSpecialistModes('automation');
      setWebSearchEnabled(false);
      setDeepResearchEnabled(false);
      setImageGenEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
        localStorage.setItem(DEEP_RESEARCH_PREF_KEY, 'false');
        localStorage.setItem(IMAGE_GEN_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setAutomationEnabled(next);
    storage.setAssistantAutomationEnabled(next);
    triggerSettingsToast(
      next
        ? 'Automation Studio enabled: plan, review, and run workflows'
        : 'Automation Studio disabled',
    );
  };

  const persistAutomationDraft = (draft: AutomationDraft) => {
    const targetSessionId = activeSessionIdRef.current || activeSessionId || draft.sessionId;
    const normalizedDraft: AutomationDraft =
      draft.sessionId === targetSessionId ? draft : { ...draft, sessionId: targetSessionId };
    const next = capAutomationDrafts({
      ...automationDraftsRef.current,
      [targetSessionId]: normalizedDraft,
    });
    automationDraftsRef.current = next;
    setAutomationDrafts(next);
    storage.saveAutomationDrafts(next);
  };

  const discardAutomationDraft = () => {
    const next = { ...automationDraftsRef.current };
    delete next[activeSessionId];
    if (activeSessionIdRef.current) {
      delete next[activeSessionIdRef.current];
    }
    automationDraftsRef.current = next;
    setAutomationDrafts(next);
    storage.saveAutomationDrafts(next);
  };

  const handleAutomationGenerate = async (
    goal: string,
    attachmentText?: string,
    addUserMessage = false,
  ) => {
    if (automationGenerating) return;
    setAutomationGenerating(true);
    setLoading(true);
    setError('');
    if (addUserMessage) {
      setMessages((current) => [...current, { role: 'user', content: goal }]);
    }
    try {
      const sessionProvider = storage.getProviderForSession(activeProviderId, activeModelId);
      const result = await createAutomationPlan(goal, attachmentText, sessionProvider);
      const targetSessionId = activeSessionIdRef.current || activeSessionId;
      const draft = createAutomationDraft(targetSessionId, goal, result.plan);
      persistAutomationDraft(draft);
      const content = result.usedFallback
        ? `I built a starter automation with ${draft.workflow.nodes.length} steps because the AI plan could not be validated${result.error ? `: ${result.error}` : '.'} Review it below, then run when ready.`
        : `Automation plan ready: ${draft.workflow.nodes.length} steps. Review the steps and inputs below, then run when ready.`;
      setMessages((current) => [...current, { role: 'assistant', content, tool: 'automation' }]);
      if (result.usedFallback && result.error) setError(result.error);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The automation could not be planned.';
      setError(message);
      setMessages((current) => [...current, { role: 'assistant', content: `Automation planning failed: ${message}`, tool: 'automation' }]);
    } finally {
      setAutomationGenerating(false);
      setLoading(false);
    }
  };

  const toggleNewAgent = () => {
    const next = !newAgentEnabled;
    if (next) {
      disableOtherSpecialistModes('newAgent');
      setWebSearchEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setNewAgentEnabled(next);
    storage.setAssistantNewAgentEnabled(next);
    triggerSettingsToast(
      next
        ? 'New Agent Mode enabled: dynamic 3-specialist pipeline active'
        : 'New Agent Mode disabled',
    );
  };

  const toggleSwarmLive = () => {
    const next = !swarmLiveEnabled;
    if (next) {
      disableOtherSpecialistModes('swarmLive');
      setWebSearchEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setSwarmLiveEnabled(next);
    storage.setAssistantSwarmLiveEnabled(next);
    triggerSettingsToast(
      next
        ? 'Swarm Live enabled: 20+ Agent Live Debate Feed active'
        : 'Swarm Live disabled',
    );
  };

  const toggleCommander = () => {
    const next = !commanderEnabled;
    if (next) {
      disableOtherSpecialistModes('commander');
      setWebSearchEnabled(false);
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, 'false');
      } catch {
        // Ignore
      }
    }
    setCommanderEnabled(next);
    storage.setAssistantCommanderEnabled(next);
    triggerSettingsToast(
      next
        ? 'Commander Mode enabled: 3-agent tactical intelligence pipeline active'
        : 'Commander Mode disabled',
    );
  };

  const handleResetCommanderPlanToDefault = () => {
    setCommanderConfig((prev) => {
      const updated: CommanderConfig = {
        ...prev,
        manualConfig: {
          ...prev.manualConfig,
          commanderPlan: DEFAULT_COMMANDER_CONFIG.manualConfig.commanderPlan,
        },
      };
      storage.saveCommanderConfig(updated);
      return updated;
    });
    setCommanderEnhanceError(null);
    triggerSettingsToast("Commander's tactical plan reset to default.");
  };

  const handleResetAlphaToDefault = () => {
    setCommanderConfig((prev) => {
      const updated: CommanderConfig = {
        ...prev,
        manualConfig: {
          ...prev.manualConfig,
          alphaRole: DEFAULT_COMMANDER_CONFIG.manualConfig.alphaRole,
          alphaTask: DEFAULT_COMMANDER_CONFIG.manualConfig.alphaTask,
          alphaSearchQuery: DEFAULT_COMMANDER_CONFIG.manualConfig.alphaSearchQuery,
          alphaSearchEnabled: DEFAULT_COMMANDER_CONFIG.manualConfig.alphaSearchEnabled,
        },
      };
      storage.saveCommanderConfig(updated);
      return updated;
    });
    setAlphaEnhanceError(null);
    triggerSettingsToast('Agent Alpha directives and search reset to default.');
  };

  const handleResetBetaToDefault = () => {
    setCommanderConfig((prev) => {
      const updated: CommanderConfig = {
        ...prev,
        manualConfig: {
          ...prev.manualConfig,
          betaRole: DEFAULT_COMMANDER_CONFIG.manualConfig.betaRole,
          betaTask: DEFAULT_COMMANDER_CONFIG.manualConfig.betaTask,
          betaSearchQuery: DEFAULT_COMMANDER_CONFIG.manualConfig.betaSearchQuery,
          betaSearchEnabled: DEFAULT_COMMANDER_CONFIG.manualConfig.betaSearchEnabled,
        },
      };
      storage.saveCommanderConfig(updated);
      return updated;
    });
    setBetaEnhanceError(null);
    triggerSettingsToast('Agent Beta directives and search reset to default.');
  };

  const handleResetSynthToDefault = () => {
    setCommanderConfig((prev) => {
      const updated: CommanderConfig = {
        ...prev,
        manualConfig: {
          ...prev.manualConfig,
          synthesizerDirectives: DEFAULT_COMMANDER_CONFIG.manualConfig.synthesizerDirectives,
        },
      };
      storage.saveCommanderConfig(updated);
      return updated;
    });
    setSynthEnhanceError(null);
    triggerSettingsToast('Final Synthesizer directives reset to default.');
  };

  // 4 Agent System Prompt AI Enhance Handlers
  const handleEnhanceCommanderSystemPrompt = () => {
    const rawIdea = singleCommanderSystemPromptIdea.trim();
    if (!rawIdea || enhancingCommanderSystemPrompt) return;

    setCommanderSystemPromptError(null);
    setEnhancingCommanderSystemPrompt(true);

    const commanderModel = commanderConfig.modelId || storage.getCommanderAgentModel('commander');
    const commanderProvider = getTargetProviderConfig(commanderModel);

    enhanceCommanderSystemPrompt({
      idea: rawIdea,
      providerConfig: commanderProvider,
    })
      .then((newPrompt) => {
        if (newPrompt) {
          setCommanderConfig((prev) => {
            const updated: CommanderConfig = {
              ...prev,
              systemPrompts: {
                ...prev.systemPrompts,
                commander: newPrompt,
              },
            };
            storage.saveCommanderConfig(updated);
            return updated;
          });
          triggerSettingsToast('Commander system prompt enhanced!');
        }
      })
      .catch((err: unknown) => {
        console.warn('[Commander System Prompt Enhance] Failed:', err);
        setCommanderSystemPromptError(err instanceof Error ? err.message : 'Enhancement failed');
      })
      .finally(() => {
        setEnhancingCommanderSystemPrompt(false);
      });
  };

  const handleEnhanceAlphaSystemPrompt = () => {
    const rawIdea = singleAlphaSystemPromptIdea.trim();
    if (!rawIdea || enhancingAlphaSystemPrompt) return;

    setAlphaSystemPromptError(null);
    setEnhancingAlphaSystemPrompt(true);

    const alphaModel =
      commanderConfig.alphaModelId ||
      commanderConfig.manualConfig.alphaModelId ||
      storage.getCommanderAgentModel('alpha');
    const alphaProvider = getTargetProviderConfig(alphaModel);

    enhanceAlphaSystemPrompt({
      idea: rawIdea,
      providerConfig: alphaProvider,
    })
      .then((newPrompt) => {
        if (newPrompt) {
          setCommanderConfig((prev) => {
            const updated: CommanderConfig = {
              ...prev,
              systemPrompts: {
                ...prev.systemPrompts,
                alpha: newPrompt,
              },
            };
            storage.saveCommanderConfig(updated);
            return updated;
          });
          triggerSettingsToast('Agent Alpha system prompt enhanced!');
        }
      })
      .catch((err: unknown) => {
        console.warn('[Alpha System Prompt Enhance] Failed:', err);
        setAlphaSystemPromptError(err instanceof Error ? err.message : 'Enhancement failed');
      })
      .finally(() => {
        setEnhancingAlphaSystemPrompt(false);
      });
  };

  const handleEnhanceBetaSystemPrompt = () => {
    const rawIdea = singleBetaSystemPromptIdea.trim();
    if (!rawIdea || enhancingBetaSystemPrompt) return;

    setBetaSystemPromptError(null);
    setEnhancingBetaSystemPrompt(true);

    const betaModel =
      commanderConfig.betaModelId ||
      commanderConfig.manualConfig.betaModelId ||
      storage.getCommanderAgentModel('beta');
    const betaProvider = getTargetProviderConfig(betaModel);

    enhanceBetaSystemPrompt({
      idea: rawIdea,
      providerConfig: betaProvider,
    })
      .then((newPrompt) => {
        if (newPrompt) {
          setCommanderConfig((prev) => {
            const updated: CommanderConfig = {
              ...prev,
              systemPrompts: {
                ...prev.systemPrompts,
                beta: newPrompt,
              },
            };
            storage.saveCommanderConfig(updated);
            return updated;
          });
          triggerSettingsToast('Agent Beta system prompt enhanced!');
        }
      })
      .catch((err: unknown) => {
        console.warn('[Beta System Prompt Enhance] Failed:', err);
        setBetaSystemPromptError(err instanceof Error ? err.message : 'Enhancement failed');
      })
      .finally(() => {
        setEnhancingBetaSystemPrompt(false);
      });
  };

  const handleEnhanceSynthSystemPrompt = () => {
    const rawIdea = singleSynthSystemPromptIdea.trim();
    if (!rawIdea || enhancingSynthSystemPrompt) return;

    setSynthSystemPromptError(null);
    setEnhancingSynthSystemPrompt(true);

    const synthModel =
      commanderConfig.synthesizerModelId ||
      commanderConfig.manualConfig.synthesizerModelId ||
      storage.getCommanderAgentModel('synthesizer');
    const synthProvider = getTargetProviderConfig(synthModel);

    enhanceSynthesizerSystemPrompt({
      idea: rawIdea,
      providerConfig: synthProvider,
    })
      .then((newPrompt) => {
        if (newPrompt) {
          setCommanderConfig((prev) => {
            const updated: CommanderConfig = {
              ...prev,
              systemPrompts: {
                ...prev.systemPrompts,
                synthesizer: newPrompt,
              },
            };
            storage.saveCommanderConfig(updated);
            return updated;
          });
          triggerSettingsToast('Final Synthesizer system prompt enhanced!');
        }
      })
      .catch((err: unknown) => {
        console.warn('[Synthesizer System Prompt Enhance] Failed:', err);
        setSynthSystemPromptError(err instanceof Error ? err.message : 'Enhancement failed');
      })
      .finally(() => {
        setEnhancingSynthSystemPrompt(false);
      });
  };

  const handleResetCommanderSystemPrompt = () => {
    setCommanderConfig((prev) => {
      const updated: CommanderConfig = {
        ...prev,
        systemPrompts: {
          ...prev.systemPrompts,
          commander: DEFAULT_COMMANDER_CONFIG.systemPrompts.commander,
        },
      };
      storage.saveCommanderConfig(updated);
      return updated;
    });
    setCommanderSystemPromptError(null);
    triggerSettingsToast('Commander system prompt reset to default.');
  };

  const handleResetAlphaSystemPrompt = () => {
    setCommanderConfig((prev) => {
      const updated: CommanderConfig = {
        ...prev,
        systemPrompts: {
          ...prev.systemPrompts,
          alpha: DEFAULT_COMMANDER_CONFIG.systemPrompts.alpha,
        },
      };
      storage.saveCommanderConfig(updated);
      return updated;
    });
    setAlphaSystemPromptError(null);
    triggerSettingsToast('Agent Alpha system prompt reset to default.');
  };

  const handleResetBetaSystemPrompt = () => {
    setCommanderConfig((prev) => {
      const updated: CommanderConfig = {
        ...prev,
        systemPrompts: {
          ...prev.systemPrompts,
          beta: DEFAULT_COMMANDER_CONFIG.systemPrompts.beta,
        },
      };
      storage.saveCommanderConfig(updated);
      return updated;
    });
    setBetaSystemPromptError(null);
    triggerSettingsToast('Agent Beta system prompt reset to default.');
  };

  const handleResetSynthSystemPrompt = () => {
    setCommanderConfig((prev) => {
      const updated: CommanderConfig = {
        ...prev,
        systemPrompts: {
          ...prev.systemPrompts,
          synthesizer: DEFAULT_COMMANDER_CONFIG.systemPrompts.synthesizer,
        },
      };
      storage.saveCommanderConfig(updated);
      return updated;
    });
    setSynthSystemPromptError(null);
    triggerSettingsToast('Final Synthesizer system prompt reset to default.');
  };

  const activeSpecialistMode = architectEnabled
    ? {
        name: 'Architect',
        toggle: toggleArchitect,
        color:
          theme === 'classic'
            ? 'text-amber-300 border-amber-500/50 bg-amber-950/60 hover:bg-amber-900/70 shadow-[0_0_8px_rgba(245,158,11,0.25)]'
            : theme === 'fulldark'
            ? 'text-amber-300 border-amber-500/40 bg-[#251e12] hover:bg-[#342a18]'
            : 'text-amber-300 border-amber-500/40 bg-amber-950/50 hover:bg-amber-900/60',
      }
    : dataAnalysisEnabled
    ? {
        name: 'Data Analysis',
        toggle: toggleDataAnalysis,
        color:
          theme === 'classic'
            ? 'text-sky-300 border-sky-500/50 bg-sky-950/60 hover:bg-sky-900/70 shadow-[0_0_8px_rgba(56,189,248,0.25)]'
            : theme === 'fulldark'
            ? 'text-sky-300 border-sky-500/40 bg-[#12232f] hover:bg-[#1a3243]'
            : 'text-sky-300 border-sky-500/40 bg-sky-950/50 hover:bg-sky-900/60',
      }
    : multiChatEnabled
    ? {
        name: 'Multi Chat',
        toggle: toggleMultiChat,
        color:
          theme === 'classic'
            ? 'text-cyan-300 border-cyan-500/50 bg-cyan-950/60 hover:bg-cyan-900/70 shadow-[0_0_8px_rgba(6,182,212,0.25)]'
            : theme === 'fulldark'
            ? 'text-cyan-300 border-cyan-500/40 bg-[#102428] hover:bg-[#163339]'
            : 'text-cyan-300 border-cyan-500/40 bg-cyan-950/50 hover:bg-cyan-900/60',
      }
    : voiceAiEnabled
    ? {
        name: 'Voice AI',
        toggle: toggleVoiceAi,
        color:
          theme === 'classic'
            ? 'text-purple-300 border-purple-500/50 bg-purple-950/60 hover:bg-purple-900/70 shadow-[0_0_8px_rgba(168,85,247,0.25)]'
            : theme === 'fulldark'
            ? 'text-purple-300 border-purple-500/40 bg-[#22132d] hover:bg-[#301b3f]'
            : 'text-purple-300 border-purple-500/40 bg-purple-950/50 hover:bg-purple-900/60',
      }
    : coderEnabled
    ? {
        name: 'Coder',
        toggle: toggleCoder,
        color:
          theme === 'classic'
            ? 'text-emerald-300 border-emerald-500/50 bg-emerald-950/60 hover:bg-emerald-900/70 shadow-[0_0_8px_rgba(16,185,129,0.25)]'
            : theme === 'fulldark'
            ? 'text-emerald-300 border-emerald-500/40 bg-[#12251a] hover:bg-[#193525]'
            : 'text-emerald-300 border-emerald-500/40 bg-emerald-950/50 hover:bg-emerald-900/60',
      }
    : webFetcherEnabled
    ? {
        name: 'Web Fetcher',
        toggle: toggleWebFetcher,
        color:
          theme === 'classic'
            ? 'text-teal-300 border-teal-500/50 bg-teal-950/60 hover:bg-teal-900/70 shadow-[0_0_8px_rgba(20,184,166,0.25)]'
            : theme === 'fulldark'
            ? 'text-teal-300 border-teal-500/40 bg-[#112423] hover:bg-[#183432]'
            : 'text-teal-300 border-teal-500/40 bg-teal-950/50 hover:bg-teal-900/60',
      }
    : wikimediaEnabled
    ? {
        name: 'Wikimedia',
        toggle: toggleWikimedia,
        color:
          theme === 'classic'
            ? 'text-violet-300 border-violet-500/50 bg-violet-950/60 hover:bg-violet-900/70 shadow-[0_0_8px_rgba(139,92,246,0.25)]'
            : theme === 'fulldark'
            ? 'text-violet-300 border-violet-500/40 bg-[#21152d] hover:bg-[#2e1d3e]'
            : 'text-violet-300 border-violet-500/40 bg-violet-950/50 hover:bg-violet-900/60',
      }
    : scholarEnabled
    ? {
        name: 'Scholar',
        toggle: toggleScholar,
        color:
          theme === 'classic'
            ? 'text-amber-300 border-amber-500/50 bg-amber-950/60 hover:bg-amber-900/70 shadow-[0_0_8px_rgba(245,158,11,0.25)]'
            : theme === 'fulldark'
            ? 'text-amber-300 border-amber-500/40 bg-[#281e13] hover:bg-[#382b1a]'
            : 'text-amber-300 border-amber-500/40 bg-amber-950/50 hover:bg-amber-900/60',
      }
    : tutorEnabled
    ? {
        name: 'Tutor',
        toggle: toggleTutor,
        color:
          theme === 'classic'
            ? 'text-lime-300 border-lime-500/50 bg-lime-950/60 hover:bg-lime-900/70 shadow-[0_0_8px_rgba(132,204,22,0.25)]'
            : theme === 'fulldark'
            ? 'text-lime-300 border-lime-500/40 bg-[#1c2410] hover:bg-[#283218]'
            : 'text-lime-300 border-lime-500/40 bg-lime-950/50 hover:bg-lime-900/60',
      }
    : interviewEnabled
    ? {
        name: 'Interview Coach',
        toggle: toggleInterview,
        color:
          theme === 'classic'
            ? 'text-fuchsia-300 border-fuchsia-500/50 bg-fuchsia-950/60 hover:bg-fuchsia-900/70 shadow-[0_0_8px_rgba(217,70,239,0.25)]'
            : theme === 'fulldark'
            ? 'text-fuchsia-300 border-fuchsia-500/40 bg-[#281228] hover:bg-[#381938]'
            : 'text-fuchsia-300 border-fuchsia-500/40 bg-fuchsia-950/50 hover:bg-fuchsia-900/60',
      }
    : automationEnabled
    ? {
        name: 'Automation',
        toggle: toggleAutomation,
        color:
          theme === 'classic'
            ? 'text-cyan-300 border-cyan-500/50 bg-cyan-950/60 hover:bg-cyan-900/70 shadow-[0_0_8px_rgba(6,182,212,0.25)]'
            : theme === 'fulldark'
            ? 'text-cyan-300 border-cyan-500/40 bg-[#102428] hover:bg-[#163339]'
            : 'text-cyan-300 border-cyan-500/40 bg-cyan-950/50 hover:bg-cyan-900/60',
      }
    : newAgentEnabled
    ? {
        name: 'New Agent',
        toggle: toggleNewAgent,
        color:
          theme === 'classic'
            ? 'text-rose-300 border-rose-500/50 bg-rose-950/60 hover:bg-rose-900/70 shadow-[0_0_8px_rgba(244,63,94,0.25)]'
            : theme === 'fulldark'
            ? 'text-rose-300 border-rose-500/40 bg-[#281318] hover:bg-[#381a22]'
            : 'text-rose-300 border-rose-500/40 bg-rose-950/50 hover:bg-rose-900/60',
      }
    : swarmLiveEnabled
    ? {
        name: 'Swarm Live',
        toggle: toggleSwarmLive,
        color:
          theme === 'classic'
            ? 'text-red-300 border-red-500/50 bg-red-950/60 hover:bg-red-900/70 shadow-[0_0_8px_rgba(239,68,68,0.25)]'
            : theme === 'fulldark'
            ? 'text-red-300 border-red-500/40 bg-[#281313] hover:bg-[#381a1a]'
            : 'text-red-300 border-red-500/40 bg-red-950/50 hover:bg-red-900/60',
      }
    : commanderEnabled
    ? {
        name: 'Commander',
        toggle: toggleCommander,
        color:
          theme === 'classic'
            ? 'text-indigo-300 border-indigo-500/50 bg-indigo-950/60 hover:bg-indigo-900/70 shadow-[0_0_8px_rgba(99,102,241,0.25)]'
            : theme === 'fulldark'
            ? 'text-indigo-300 border-indigo-500/40 bg-[#16172e] hover:bg-[#1f2040]'
            : 'text-indigo-300 border-indigo-500/40 bg-indigo-950/50 hover:bg-indigo-900/60',
      }
    : autoRouteEnabled
    ? {
        name: 'Auto Router',
        toggle: toggleAutoRoute,
        color:
          theme === 'classic'
            ? 'text-sky-300 border-sky-500/50 bg-sky-950/60 hover:bg-sky-900/70 shadow-[0_0_8px_rgba(56,189,248,0.25)]'
            : theme === 'fulldark'
            ? 'text-sky-300 border-sky-500/40 bg-[#10232e] hover:bg-[#163040]'
            : 'text-sky-300 border-sky-500/40 bg-sky-950/50 hover:bg-sky-900/60',
      }
    : null;

  const activeSpecialistModeName = activeSpecialistMode?.name ?? null;

  const getPersonaVoice = (personaId?: string): string => {
    const globalVoice = storage.getEdgeVoice();
    if (personaId === 'nova') return 'en-US-JennyNeural';
    if (personaId === 'orbit') return 'en-US-GuyNeural';
    if (personaId === 'cosmos') return 'en-US-EricNeural';
    if (personaId === 'commander') return 'en-US-GuyNeural';
    if (personaId === 'alpha') return 'en-US-JennyNeural';
    if (personaId === 'beta') return 'en-US-EricNeural';
    if (personaId === 'synthesizer') return 'en-US-AriaNeural';
    return globalVoice || 'en-US-AriaNeural';
  };

  const handlePlayPersonaAudio = async (text: string, idKey: string, personaId: string) => {
    if (personaAudioPlayingKey === idKey) {
      if (edgeTtsAudioRef.current) {
        edgeTtsAudioRef.current.pause();
        edgeTtsAudioRef.current.src = '';
        edgeTtsAudioRef.current = null;
      }
      setPersonaAudioPlayingKey(null);
      return;
    }

    if (edgeTtsAudioRef.current) {
      edgeTtsAudioRef.current.pause();
      edgeTtsAudioRef.current.src = '';
      edgeTtsAudioRef.current = null;
    }
    if (voiceAiAudioRef.current) {
      voiceAiAudioRef.current.pause();
      voiceAiAudioRef.current.src = '';
      voiceAiAudioRef.current = null;
    }
    setVoiceAiPlaying(false);
    setVoiceAiLoading(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Safe fallback
      }
    }
    setSpeakingIndex(null);
    setEdgeTtsPlayingIndex(null);
    setUniversalEdgeTtsPlaying(false);

    setPersonaAudioLoadingKey(idKey);
    try {
      const voice = getPersonaVoice(personaId);
      const blob = await synthesizeEdgeAudio(text, voice);
      const audioUrl = URL.createObjectURL(blob);
      const audio = new Audio(audioUrl);
      edgeTtsAudioRef.current = audio;

      audio.onended = () => {
        setPersonaAudioPlayingKey(null);
        if (edgeTtsAudioRef.current === audio) {
          edgeTtsAudioRef.current = null;
        }
        URL.revokeObjectURL(audioUrl);
      };

      audio.onerror = () => {
        setPersonaAudioPlayingKey(null);
        if (edgeTtsAudioRef.current === audio) {
          edgeTtsAudioRef.current = null;
        }
        URL.revokeObjectURL(audioUrl);
      };

      await audio.play();
      setPersonaAudioPlayingKey(idKey);
    } catch (err) {
      console.error('Persona TTS failed:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      triggerSettingsToast(`Edge TTS: ${errMsg || 'Playback failed'}`);
      setPersonaAudioPlayingKey(null);
    } finally {
      setPersonaAudioLoadingKey(null);
    }
  };

  const handleLanguageChange = (val: string) => {
    setResponseLanguage(val);
    storage.setAssistantLanguage(val);
  };

  const handleResetToEnglish = () => {
    setResponseLanguage('');
    storage.setAssistantLanguage('');
    triggerSettingsToast('Response language reset to English (Default)');
  };

  const handleThemeChange = (newTheme: 'minimal' | 'classic' | 'fulldark') => {
    setTheme(newTheme);
    storage.setAssistantTheme(newTheme);
    console.log(`[AI Assistant Theme Switch] Switched to "${newTheme}"`, {
      newTheme,
      persistedKey: 'nexus-ai-theme-preference',
      timestamp: new Date().toISOString(),
    });
    triggerSettingsToast(
      `Theme set to ${
        newTheme === 'classic'
          ? 'NEXUS Classic'
          : newTheme === 'fulldark'
          ? 'Full Dark'
          : 'NEXUS Minimal'
      }`,
    );
  };

  const dismissEnhanceTip = () => {
    if (showImageEnhanceTip) {
      setShowImageEnhanceTip(false);
      storage.setAssistantImageEnhanceTipDismissed(true);
    }
  };

  const handleImagePointerDown = () => {
    if (deepResearchEnabled || tutorEnabled || interviewEnabled || automationEnabled) return;
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }

    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      dismissEnhanceTip();

      try {
        Haptics.impact({ style: ImpactStyle.Light });
      } catch {
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(40);
        }
      }

      setImageEnhanceEnabled((prevEnhance) => {
        const nextEnhance = !prevEnhance;
        storage.setAssistantImageEnhanceEnabled(nextEnhance);
        triggerSettingsToast(`AI Prompt Enhancement ${nextEnhance ? 'enabled' : 'disabled'}`);
        return nextEnhance;
      });

      setImageGenEnabled((prevGen) => {
        if (!prevGen) {
          try {
            localStorage.setItem(IMAGE_GEN_PREF_KEY, 'true');
          } catch {
            // Ignore
          }
          return true;
        }
        return prevGen;
      });
    }, 500);
  };

  const cancelImagePointer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleImageClick = (e: React.MouseEvent) => {
    if (deepResearchEnabled || tutorEnabled || interviewEnabled || automationEnabled) return;

    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    dismissEnhanceTip();

    setImageGenEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(IMAGE_GEN_PREF_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      if (!next) {
        setImageEnhanceEnabled(false);
        storage.setAssistantImageEnhanceEnabled(false);
      }
      return next;
    });
  };

  const toggleDeepResearch = () => {
    if (tutorEnabled || interviewEnabled || automationEnabled) return;
    setDeepResearchEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(DEEP_RESEARCH_PREF_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleDownloadImage = async (imgItem: AssistantGeneratedImage) => {
    try {
      const sanitized =
        imgItem.prompt.slice(0, 32).replace(/[^a-zA-Z0-9_-]/g, '_') || 'generated_image';
      const fileName = `nexus_${sanitized}_${imgItem.seed}.jpg`;

      let targetUrl = imgItem.imageData || imgItem.url;
      if (!imgItem.imageData && imgItem.imageDataId) {
        const dbData = await loadImageFromDb(imgItem.imageDataId);
        if (dbData) {
          targetUrl = dbData;
        }
      }

      if (targetUrl.startsWith('blob:') || targetUrl.startsWith('data:')) {
        const a = document.createElement('a');
        a.href = targetUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        const response = await fetch(targetUrl, { mode: 'cors' });
        if (!response.ok) {
          throw new Error(`Failed to fetch image: ${response.status}`);
        }
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);
      }
    } catch {
      const a = document.createElement('a');
      a.href = imgItem.url;
      a.target = '_blank';
      a.download = `nexus_image_${imgItem.seed}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  useEffect(() => {
    console.log(`[AI Assistant Theme Applied to DOM] Active Theme: "${theme}"`, {
      theme,
      appliedClass:
        theme === 'classic'
          ? 'theme-classic'
          : theme === 'fulldark'
          ? 'theme-fulldark'
          : 'theme-minimal',
      rootElementClass:
        theme === 'classic'
          ? 'bg-[#060b13]'
          : theme === 'fulldark'
          ? 'bg-black text-[#ececec]'
          : 'bg-[#18181b] text-[#e3e3e7]',
      timestamp: new Date().toISOString(),
    });
  }, [theme]);

  const handleAddPermanentMemory = () => {
    const trimmed = newMemoryInput.trim();
    if (!trimmed) return;
    const updated = storage.addPermanentMemory(trimmed);
    setPermanentMemories(updated);
    setNewMemoryInput('');
    triggerSettingsToast('Memory added to permanent context');
  };

  const handleDeletePermanentMemory = (index: number) => {
    const updated = storage.deletePermanentMemory(index);
    setPermanentMemories(updated);
    if (editingMemoryIndex === index) {
      setEditingMemoryIndex(null);
      setEditingMemoryDraft('');
    }
  };

  const handleStartEditPermanentMemory = (index: number) => {
    setEditingMemoryIndex(index);
    setEditingMemoryDraft(permanentMemories[index] || '');
  };

  const handleSaveEditPermanentMemory = (index: number) => {
    const trimmed = editingMemoryDraft.trim();
    if (!trimmed) {
      handleDeletePermanentMemory(index);
      return;
    }
    const updated = storage.updatePermanentMemory(index, trimmed);
    setPermanentMemories(updated);
    setEditingMemoryIndex(null);
    setEditingMemoryDraft('');
  };

  const handleCancelEditPermanentMemory = () => {
    setEditingMemoryIndex(null);
    setEditingMemoryDraft('');
  };

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  }, []);

  const scrollToTop = useCallback((behavior: ScrollBehavior = 'smooth') => {
    // 1. Smoothly scroll window / viewport
    if (typeof window !== 'undefined') {
      try {
        window.scrollTo({ top: 0, left: 0, behavior });
      } catch {
        window.scrollTo(0, 0);
      }
    }
    // 2. Smoothly scroll the chatTopRef anchor if present
    if (chatTopRef.current) {
      chatTopRef.current.scrollIntoView({ behavior, block: 'start' });
    }
    // 3. Smoothly scroll any potential scrollable ancestor container (e.g., main or page-content or document.documentElement)
    try {
      if (document.documentElement && document.documentElement.scrollTop > 0) {
        document.documentElement.scrollTo({ top: 0, behavior });
      }
      if (document.body && document.body.scrollTop > 0) {
        document.body.scrollTo({ top: 0, behavior });
      }
      const mainEl = document.querySelector('main');
      if (mainEl && mainEl.scrollTop > 0) {
        mainEl.scrollTo({ top: 0, behavior });
      }
    } catch {
      // Ignore scroll container errors
    }
  }, []);

  useEffect(() => {
    scrollToBottom('smooth');
  }, [messages, loading, scrollToBottom]);

  const handleWebSearchPointerDown = () => {
    if (deepResearchEnabled || architectEnabled || dataAnalysisEnabled || tutorEnabled || interviewEnabled || automationEnabled) return;
    webSearchLongPressTriggeredRef.current = false;
    if (webSearchLongPressTimerRef.current) {
      clearTimeout(webSearchLongPressTimerRef.current);
    }

    webSearchLongPressTimerRef.current = setTimeout(() => {
      webSearchLongPressTriggeredRef.current = true;

      try {
        Haptics.impact({ style: ImpactStyle.Light });
      } catch {
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(40);
        }
      }

      setWebSearchExtendedEnabled((prevExtended) => {
        const nextExtended = !prevExtended;
        storage.setAssistantWebSearchExtendedEnabled(nextExtended);
        triggerSettingsToast(
          nextExtended
            ? 'Extended Web Search enabled (20 sources)'
            : 'Extended Web Search disabled (10 sources)'
        );
        return nextExtended;
      });

      setWebSearchEnabled((prevSearch) => {
        if (!prevSearch) {
          try {
            localStorage.setItem(WEB_SEARCH_PREF_KEY, 'true');
          } catch {
            // Ignore
          }
          return true;
        }
        return prevSearch;
      });
    }, 500);
  };

  const cancelWebSearchPointer = () => {
    if (webSearchLongPressTimerRef.current) {
      clearTimeout(webSearchLongPressTimerRef.current);
      webSearchLongPressTimerRef.current = null;
    }
  };

  const handleWebSearchClick = (e: React.MouseEvent) => {
    if (deepResearchEnabled || architectEnabled || dataAnalysisEnabled || tutorEnabled || interviewEnabled || automationEnabled) return;

    if (webSearchLongPressTriggeredRef.current) {
      webSearchLongPressTriggeredRef.current = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    setWebSearchEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(WEB_SEARCH_PREF_KEY, String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const toggleSourceExpand = (index: number) => {
    setExpandedSources((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const togglePaperExpand = (index: number) => {
    setExpandedPapers((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const toggleReasoningExpand = (index: number) => {
    setExpandedReasoning((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const handleCopyReasoning = (text: string, index: number) => {
    try {
      navigator.clipboard.writeText(text);
    } catch {
      // ignore
    }
    setCopiedReasoningIndex(index);
    setTimeout(() => {
      setCopiedReasoningIndex((cur) => (cur === index ? null : cur));
    }, 2000);
  };

  const stopSpeak = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Safe fallback
      }
    }
    utteranceRef.current = null;
    setSpeakingIndex(null);
  }, []);

  const toggleBrowserSpeak = useCallback(
    (text: string, index: number) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (speakingIndex === index) {
        stopSpeak();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      } catch {
        // Safe fallback
      }
      const cleanText = text
        .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
        .replace(/[*#`_~>[\]()]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!cleanText) return;

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utteranceRef.current = utterance;
      utterance.onend = () => {
        setSpeakingIndex(null);
        utteranceRef.current = null;
      };
      utterance.onerror = () => {
        setSpeakingIndex(null);
        utteranceRef.current = null;
      };
      setSpeakingIndex(index);
      window.speechSynthesis.speak(utterance);
    },
    [speakingIndex, stopSpeak],
  );

  const handleEdgeTtsSpeak = useCallback(
    async (text: string, index: number) => {
      playTapSound();
      if (edgeTtsPlayingIndex === index) {
        if (edgeTtsAudioRef.current) {
          edgeTtsAudioRef.current.pause();
          edgeTtsAudioRef.current.currentTime = 0;
          edgeTtsAudioRef.current.src = '';
          edgeTtsAudioRef.current = null;
        }
        setEdgeTtsPlayingIndex(null);
        return;
      }

      stopSpeak();
      if (voiceAiAudioRef.current) {
        voiceAiAudioRef.current.pause();
        voiceAiAudioRef.current.src = '';
        voiceAiAudioRef.current = null;
      }
      setVoiceAiPlaying(false);
      setVoiceAiLoading(false);

      if (edgeTtsAudioRef.current) {
        edgeTtsAudioRef.current.pause();
        edgeTtsAudioRef.current.src = '';
        edgeTtsAudioRef.current = null;
      }
      setUniversalEdgeTtsPlaying(false);

      const cleanText = cleanMarkdownForSpeech(text);
      if (!cleanText) {
        triggerSettingsToast('No readable text to speak.');
        return;
      }

      setEdgeTtsLoadingIndex(index);
      try {
        const edgeVoice = storage.getEdgeVoice() || 'en-US-AriaNeural';
        const blob = await synthesizeEdgeAudio(text, edgeVoice);
        const url = URL.createObjectURL(blob);

        const audio = new Audio(url);
        edgeTtsAudioRef.current = audio;

        audio.onplay = () => {
          setEdgeTtsPlayingIndex(index);
        };

        audio.onended = () => {
          setEdgeTtsPlayingIndex(null);
          if (edgeTtsAudioRef.current === audio) {
            edgeTtsAudioRef.current = null;
          }
          URL.revokeObjectURL(url);
        };

        audio.onerror = (e) => {
          console.error('[Assistant] Edge TTS playback error:', e);
          setEdgeTtsPlayingIndex(null);
          if (edgeTtsAudioRef.current === audio) {
            edgeTtsAudioRef.current = null;
          }
          URL.revokeObjectURL(url);
        };

        await audio.play();
        setEdgeTtsPlayingIndex(index);
      } catch (err: unknown) {
        console.error('[Assistant] Edge TTS error:', err);
        const errMsg = err instanceof Error ? err.message : String(err);
        triggerSettingsToast(`Edge TTS: ${errMsg || 'Playback failed'}`);
        setEdgeTtsPlayingIndex(null);
      } finally {
        setEdgeTtsLoadingIndex(null);
      }
    },
    [edgeTtsPlayingIndex, stopSpeak],
  );

  const triggerAutoSpeakOnAnswer = useCallback(
    (answerText: string, messageIndex: number) => {
      // Voice AI Specialist Mode wins: If the "Voice AI" Specialist Mode is ON, do NOT also auto-speak from this Audio setting
      if (voiceAiEnabled || voiceAiEnabledRef.current) {
        return;
      }
      if (!autoSpeakEnabledRef.current) {
        return;
      }
      const engine = autoSpeakEngineRef.current;
      if (engine === 'browser') {
        toggleBrowserSpeak(answerText, messageIndex);
      } else {
        handleEdgeTtsSpeak(answerText, messageIndex);
      }
    },
    [voiceAiEnabled, toggleBrowserSpeak, handleEdgeTtsSpeak],
  );

  const handleCopyText = useCallback(async (text: string, index: number) => {
    playTapSound();
    const clean = stripTierLabels(text);
    const richHtml = formatMarkdownToRichHtml(clean);
    const success = await copyToClipboard(clean, richHtml);
    if (success) {
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex(null), 2000);
    }
  }, []);



  const handleDeleteMessage = useCallback(
    (indexToDelete: number) => {
      playTapSound();
      if (speakingIndex === indexToDelete) {
        stopSpeak();
      }
      if (edgeTtsPlayingIndex === indexToDelete) {
        if (edgeTtsAudioRef.current) {
          edgeTtsAudioRef.current.pause();
          edgeTtsAudioRef.current = null;
        }
        setEdgeTtsPlayingIndex(null);
      }
      setMessages((prev) => {
        const targetMsg = prev[indexToDelete];
        if (targetMsg?.image?.imageDataId) {
          deleteImageFromDb(targetMsg.image.imageDataId).catch(() => {});
        }
        const updated = prev.filter((_, i) => i !== indexToDelete);
        const finalMessages =
          updated.length === 0 || updated.every((m) => m.isWelcome)
            ? [
                {
                  id: 'welcome-0',
                  role: 'assistant',
                  content: '',
                  isWelcome: true,
                },
              ]
            : updated;

        try {
          const sanitized = finalMessages.map((m) => {
            let msg = m;
            if (msg.image && msg.image.imageData) {
              msg = {
                ...msg,
                image: {
                  ...msg.image,
                  imageData: undefined,
                },
              };
            }
            if (msg.tool === 'commander') {
              return {
                ...msg,
                commanderStatus: msg.commanderStatus === 'running' ? 'aborted' : msg.commanderStatus,
                commanderSavedState: msg.commanderSavedState
                  ? {
                      ...msg.commanderSavedState,
                      status:
                        msg.commanderStatus === 'running' || msg.commanderSavedState.status === 'running'
                          ? 'aborted'
                          : msg.commanderSavedState.status,
                    }
                  : undefined,
              };
            }
            return msg;
          });
          localStorage.setItem(CHAT_KEY, JSON.stringify(sanitized));
        } catch {
          // Ignore
        }

        return finalMessages;
      });
      triggerSettingsToast('Message deleted from conversation');
    },
    [speakingIndex, edgeTtsPlayingIndex, stopSpeak],
  );

  const handleCommanderStateChange = useCallback((state: CommanderFeedSavedState, targetIndex: number) => {
    setMessages((prev) => {
      const updated = prev.map((msg, idx) => {
        if (idx === targetIndex) {
          return {
            ...msg,
            commanderStatus: state.status,
            commanderSavedState: state,
            sources: state.sources || msg.sources,
            content:
              state.result?.synthesis ||
              state.result?.betaFindings ||
              state.result?.alphaFindings ||
              state.result?.plan ||
              msg.content,
          };
        }
        return msg;
      });

      try {
        const sanitized = updated.map((m) => {
          let item = m;
          if (item.image && item.image.imageData) {
            item = { ...item, image: { ...item.image, imageData: undefined } };
          }
          if (item.tool === 'commander') {
            return {
              ...item,
              commanderStatus: item.commanderStatus === 'running' ? 'aborted' : item.commanderStatus,
              commanderSavedState: item.commanderSavedState
                ? {
                    ...item.commanderSavedState,
                    status:
                      item.commanderStatus === 'running' || item.commanderSavedState.status === 'running'
                        ? 'aborted'
                        : item.commanderSavedState.status,
                  }
                : undefined,
            };
          }
          return item;
        });
        localStorage.setItem(CHAT_KEY, JSON.stringify(sanitized));
      } catch {
        // Storage may be unavailable.
      }

      return updated;
    });
  }, []);

  const handleDeletePersonaResponse = useCallback(
    (msgIndex: number, personaIndex: number) => {
      playTapSound();
      setMessages((prev) => {
        const targetMsg = prev[msgIndex];
        if (!targetMsg || !targetMsg.multiChatResponses) return prev;
        const newResponses = targetMsg.multiChatResponses.filter((_, idx) => idx !== personaIndex);
        if (newResponses.length === 0) {
          const updated = prev.filter((_, i) => i !== msgIndex);
          if (updated.length === 0 || updated.every((m) => m.isWelcome)) {
            return [
              {
                id: 'welcome-0',
                role: 'assistant',
                content: '',
                isWelcome: true,
              },
            ];
          }
          return updated;
        }
        const updated = [...prev];
        updated[msgIndex] = {
          ...targetMsg,
          multiChatResponses: newResponses,
        };
        return updated;
      });
      triggerSettingsToast('Persona answer deleted');
    },
    [],
  );

  const handleUniversalCopyAll = useCallback(async () => {
    playTapSound();
    const meaningfulMessages = messages.filter((m) => !m.isWelcome);
    if (meaningfulMessages.length === 0) {
      triggerSettingsToast('No conversation text to copy yet.');
      return;
    }

    const now = new Date();
    const formattedDate = now.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const formattedTime = now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });

    const transcriptLines: string[] = [];

    // Header Meta Block
    transcriptLines.push('════════════════════════════════════════════════════════════════');
    transcriptLines.push('🤖 NEXUS AI ASSISTANT — CONVERSATION EXPORT');
    transcriptLines.push('════════════════════════════════════════════════════════════════');
    transcriptLines.push(`📅 Date: ${formattedDate}`);
    transcriptLines.push(`⏰ Time: ${formattedTime}`);
    transcriptLines.push(`📊 Total Messages: ${meaningfulMessages.length}`);
    transcriptLines.push('────────────────────────────────────────────────────────────────\n');

    let turnNumber = 1;
    meaningfulMessages.forEach((m) => {
      if (m.role === 'user') {
        transcriptLines.push(`### 👤 USER PROMPT [Turn ${turnNumber}]`);
        transcriptLines.push(`${m.content.trim()}\n`);
      } else if (m.role === 'assistant') {
        transcriptLines.push(`### 🤖 AI ASSISTANT RESPONSE [Turn ${turnNumber}]`);

        // Multi Chat Personas
        if (m.multiChatResponses && m.multiChatResponses.length > 0) {
          m.multiChatResponses.forEach((resp) => {
            const personaText = stripTierLabels(resp.content || resp.text || '').trim();
            if (personaText) {
              transcriptLines.push(`\n#### ▸ ${resp.name} (${resp.personaId.toUpperCase()}):`);
              transcriptLines.push(`${personaText}\n`);
            }
          });
        } else if (m.content) {
          transcriptLines.push(`${stripTierLabels(m.content).trim()}\n`);
        }

        // Architectural SVG Diagram
        if (m.diagramSvg) {
          transcriptLines.push('📐 [Architectural Blueprint SVG Diagram Generated]\n');
        }

        // Data Analysis Chart
        if (m.chartData) {
          transcriptLines.push(`📊 [Data Analysis Chart: ${m.chartData.title || 'Interactive Visual Metrics'}]\n`);
        }

        // Generated Image
        if (m.image) {
          transcriptLines.push(`🖼️ [Generated Image: "${m.image.prompt}" (${m.image.providerName} · ${m.image.width}×${m.image.height})]\n`);
        }

        // Wikimedia Commons Images
        if (m.wikimediaItems && m.wikimediaItems.length > 0) {
          transcriptLines.push(`📷 [Wikimedia Commons: ${m.wikimediaItems.length} Real Photographic Assets for "${m.wikimediaTopic || 'Topic'}"]`);
          m.wikimediaItems.forEach((w, wIdx) => {
            transcriptLines.push(`  ${wIdx + 1}. ${w.title} — ${w.sourceUrl || w.mediaUrl}`);
          });
          transcriptLines.push('  Credit: Images from Wikimedia Commons\n');
        }

        // Sources & Citations
        if (m.sources && m.sources.length > 0) {
          transcriptLines.push('🔗 Sources & References:');
          m.sources.forEach((src, sIdx) => {
            transcriptLines.push(`  ${sIdx + 1}. ${src.title} — ${src.url}`);
          });
          transcriptLines.push('');
        }

        transcriptLines.push('────────────────────────────────────────────────────────────────\n');
        turnNumber++;
      }
    });

    // Footer Block
    transcriptLines.push('════════════════════════════════════════════════════════════════');
    transcriptLines.push('Exported securely from NEXUS AI Assistant | End of Transcript');
    transcriptLines.push('════════════════════════════════════════════════════════════════');

    const fullText = transcriptLines.join('\n').trim();
    const richHtml = formatMarkdownToRichHtml(fullText);
    const success = await copyToClipboard(fullText, richHtml);
    if (success) {
      setUniversalCopied(true);
      setTimeout(() => setUniversalCopied(false), 2500);
      triggerSettingsToast('Universal Copy: Exported structured transcript with timestamps!');
    }
  }, [messages]);

  const handleUniversalSaveAll = useCallback(() => {
    playTapSound();
    const assistantMessages = messages.filter(
      (m) =>
        m.role === 'assistant' &&
        !m.isWelcome &&
        (m.content || m.diagramSvg || m.chartData || (m.multiChatResponses && m.multiChatResponses.length > 0)),
    );

    if (assistantMessages.length === 0) {
      triggerSettingsToast('No AI Assistant answers to save yet.');
      return;
    }

    const updatedIds = new Set(savedItemIds);
    let savedCount = 0;

    messages.forEach((msg, idx) => {
      if (msg.role !== 'assistant' || msg.isWelcome) return;
      const stableId = msg.id || `assistant-msg-${idx}`;
      const prevUserMsg = idx > 0 && messages[idx - 1]?.role === 'user' ? messages[idx - 1].content : '';
      const title =
        prevUserMsg.trim() ||
        (msg.diagramSvg
          ? 'Architectural Blueprint'
          : msg.chartData
          ? 'Data Analysis Chart'
          : 'AI Assistant Response');

      const itemType: 'diagram' | 'chart' | 'jarvis' = msg.diagramSvg
        ? 'diagram'
        : msg.chartData
        ? 'chart'
        : 'jarvis';

      const itemToSave: SavedItem = {
        id: stableId,
        type: itemType,
        title: title.slice(0, 120),
        query: prevUserMsg.trim() || title,
        subtitle: stripTierLabels(msg.content).slice(0, 200).trim() || title,
        content: msg.content,
        diagramSvg: msg.diagramSvg,
        chartData: msg.chartData,
        deepResearch: msg.deepResearch,
        sources: msg.sources?.map((s) => ({
          title: s.title,
          url: s.url,
          domain: s.domain,
        })),
        images: msg.image
          ? [
              {
                url: msg.image.url || msg.image.imageData || '',
                thumbUrl: msg.image.url || msg.image.imageData || '',
                title: msg.image.prompt || 'Generated Image',
                description: msg.image.prompt || '',
                source: msg.image.providerName || 'AI Studio',
                domain: 'nexus',
              },
            ]
          : undefined,
        savedAt: new Date().toISOString(),
      };

      storage.saveItem(itemToSave);
      updatedIds.add(stableId);
      savedCount++;
    });

    const firstQuery = messages.find((m) => m.role === 'user')?.content?.slice(0, 80) || 'AI Assistant Session';
    const masterSessionId = `assistant-session-${Date.now()}`;
    const transcriptText = messages
      .filter((m) => !m.isWelcome)
      .map((m) => `${m.role === 'user' ? '👤 User:' : '🤖 AI Assistant:'}\n${stripTierLabels(m.content)}`)
      .join('\n\n---\n\n');

    const sessionItem: SavedItem = {
      id: masterSessionId,
      type: 'jarvis',
      title: `Session: ${firstQuery}`,
      query: firstQuery,
      subtitle: `Complete conversation archive (${savedCount} answers saved)`,
      content: transcriptText,
      savedAt: new Date().toISOString(),
    };
    storage.saveItem(sessionItem);
    updatedIds.add(masterSessionId);

    setSavedItemIds(updatedIds);
    setUniversalSaved(true);
    setTimeout(() => setUniversalSaved(false), 3000);
    triggerSettingsToast(`Universal Save: Stored all ${savedCount} answers in your Saved Page!`);
  }, [messages, savedItemIds]);

  const handleUniversalEdgeTtsSpeakAll = useCallback(async () => {
    playTapSound();
    if (universalEdgeTtsPlaying) {
      if (edgeTtsAudioRef.current) {
        edgeTtsAudioRef.current.pause();
        edgeTtsAudioRef.current.currentTime = 0;
        edgeTtsAudioRef.current.src = '';
        edgeTtsAudioRef.current = null;
      }
      setUniversalEdgeTtsPlaying(false);
      setEdgeTtsPlayingIndex(null);
      return;
    }

    const assistantTextList = messages
      .filter((m) => m.role === 'assistant' && !m.isWelcome && m.content)
      .map((m) => stripTierLabels(m.content));

    if (assistantTextList.length === 0) {
      triggerSettingsToast('No AI Assistant answers to read aloud yet.');
      return;
    }

    const combinedAssistantSpeech = assistantTextList.join('. Next response: ');

    stopSpeak();
    if (voiceAiAudioRef.current) {
      voiceAiAudioRef.current.pause();
      voiceAiAudioRef.current.src = '';
      voiceAiAudioRef.current = null;
    }
    setVoiceAiPlaying(false);
    setVoiceAiLoading(false);

    if (edgeTtsAudioRef.current) {
      edgeTtsAudioRef.current.pause();
      edgeTtsAudioRef.current.src = '';
      edgeTtsAudioRef.current = null;
    }
    setEdgeTtsPlayingIndex(null);

    const cleanText = cleanMarkdownForSpeech(combinedAssistantSpeech);
    if (!cleanText) {
      triggerSettingsToast('No readable text to speak.');
      return;
    }

    setUniversalEdgeTtsLoading(true);
    try {
      const edgeVoice = storage.getEdgeVoice() || 'en-US-AriaNeural';
      const blob = await synthesizeEdgeAudio(combinedAssistantSpeech, edgeVoice);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      edgeTtsAudioRef.current = audio;

      audio.onplay = () => {
        setUniversalEdgeTtsPlaying(true);
      };

      audio.onended = () => {
        setUniversalEdgeTtsPlaying(false);
        if (edgeTtsAudioRef.current === audio) {
          edgeTtsAudioRef.current = null;
        }
        URL.revokeObjectURL(url);
      };

      audio.onerror = (e) => {
        console.error('[Universal Edge TTS] Playback error:', e);
        setUniversalEdgeTtsPlaying(false);
        if (edgeTtsAudioRef.current === audio) {
          edgeTtsAudioRef.current = null;
        }
        URL.revokeObjectURL(url);
      };

      await audio.play();
      setUniversalEdgeTtsPlaying(true);
      triggerSettingsToast('Universal Edge TTS: Reading all AI Assistant answers aloud...');
    } catch (err: unknown) {
      console.error('[Universal Edge TTS] Error:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      triggerSettingsToast(`Universal Edge TTS: ${errMsg || 'Playback failed'}`);
      setUniversalEdgeTtsPlaying(false);
    } finally {
      setUniversalEdgeTtsLoading(false);
    }
  }, [messages, universalEdgeTtsPlaying, stopSpeak]);

  useEffect(() => {
    const syncSaved = () => {
      try {
        const items = storage.getSaved();
        setSavedItemIds(new Set(items.map((i) => i.id)));
      } catch {
        // ignore
      }
    };
    window.addEventListener('storage', syncSaved);
    return () => {
      window.removeEventListener('storage', syncSaved);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Safe fallback
        }
      }
      if (edgeTtsAudioRef.current) {
        edgeTtsAudioRef.current.pause();
        edgeTtsAudioRef.current = null;
      }
      if (voiceAiAudioRef.current) {
        voiceAiAudioRef.current.pause();
        voiceAiAudioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    try {
      const sanitizedMessages = messages.map((m) => {
        let msg = m;
        if (msg.image && msg.image.imageData) {
          msg = {
            ...msg,
            image: {
              ...msg.image,
              imageData: undefined,
            },
          };
        }
        if (msg.tool === 'commander') {
          return {
            ...msg,
            commanderStatus: msg.commanderStatus === 'running' ? 'aborted' : msg.commanderStatus,
            commanderSavedState: msg.commanderSavedState
              ? {
                  ...msg.commanderSavedState,
                  status:
                    msg.commanderStatus === 'running' || msg.commanderSavedState.status === 'running'
                      ? 'aborted'
                      : msg.commanderSavedState.status,
                }
              : undefined,
          };
        }
        return msg;
      });
      localStorage.setItem(
        CHAT_KEY,
        JSON.stringify({ id: activeSessionId, messages: sanitizedMessages })
      );
      saveActiveSessionId(activeSessionId);

      // Save current chat under its permanent ID every time it changes
      if (activeSessionId && getSessionTitle(sanitizedMessages)) {
        const savedId = archiveCurrentSession(
          sanitizedMessages,
          smartMemory,
          activeSessionId,
          smartMemoryMaxLength,
          activeProviderId,
          activeModelId,
        );
        if (savedId && savedId !== activeSessionId) {
          const previousSessionId = activeSessionId;
          activeSessionIdRef.current = savedId;
          setActiveSessionId(savedId);
          saveActiveSessionId(savedId);
          const existingDraft = automationDraftsRef.current[previousSessionId];
          if (existingDraft) {
            const migratedDraft: AutomationDraft = { ...existingDraft, sessionId: savedId };
            const nextDrafts = capAutomationDrafts({
              ...automationDraftsRef.current,
              [savedId]: migratedDraft,
            });
            delete nextDrafts[previousSessionId];
            automationDraftsRef.current = nextDrafts;
            setAutomationDrafts(nextDrafts);
            storage.saveAutomationDrafts(nextDrafts);
          }
          try {
            localStorage.setItem(
              CHAT_KEY,
              JSON.stringify({ id: savedId, messages: sanitizedMessages })
            );
          } catch {
            // Ignore
          }
        }
        setSessions(loadChatSessions());
      }
    } catch {
      // Storage may be unavailable.
    }
  }, [messages, activeSessionId, smartMemory, smartMemoryMaxLength, activeProviderId, activeModelId]);

  useEffect(() => {
    try {
      if (smartMemory) {
        localStorage.setItem(MEMORY_KEY, smartMemory);
      } else {
        localStorage.removeItem(MEMORY_KEY);
      }
    } catch {
      // Ignore storage errors.
    }
  }, [smartMemory]);

  const adjustTextareaHeight = () => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const scrollHeight = textareaRef.current.scrollHeight;
      textareaRef.current.style.height = `${Math.min(scrollHeight, 200)}px`;
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    setInput(nextVal);
    adjustTextareaHeight();
    const trigger = detectPaletteTrigger(nextVal, e.target.selectionStart ?? nextVal.length);
    if (trigger && (!paletteTrigger || paletteTrigger.kind !== trigger.kind)) {
      refreshPaletteContextData();
    }
    if (!trigger) {
      paletteButtonInsertRef.current = null;
    }
    setPaletteTrigger(trigger);
    setPaletteSelectedIndex(0);
  };

  const paletteItems: PaletteItem[] = paletteTrigger
    ? buildPaletteItems({
        trigger: paletteTrigger,
        activeModes: {
          autoRoute: autoRouteEnabled,
          coder: coderEnabled,
          scholar: scholarEnabled,
          interview: interviewEnabled,
          tutor: tutorEnabled,
          architect: architectEnabled,
          dataAnalysis: dataAnalysisEnabled,
          webFetcher: webFetcherEnabled,
          wikimedia: wikimediaEnabled,
          automation: automationEnabled,
          commander: commanderEnabled,
          swarmLive: swarmLiveEnabled,
          multiChat: multiChatEnabled,
          newAgent: newAgentEnabled,
          voiceAi: voiceAiEnabled,
          webSearch: webSearchEnabled,
          deepResearch: deepResearchEnabled,
          imageGen: imageGenEnabled,
          knowledgeBase: knowledgeBaseEnabled,
        },
        workflows: savedWorkflows,
        documents: libraryDocs,
        skills: savedSkills,
        memoryCount: permanentMemories.length,
      })
    : [];

  const executeSavedWorkflowInChat = async (workflow: Workflow, inputOverride?: string) => {
    if (loading) return;
    const displayUserText = inputOverride?.trim()
      ? `/run ${workflow.name} — ${inputOverride.trim()}`
      : `/run ${workflow.name}`;

    setInput('');
    setPaletteTrigger(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setError('');

    const userMsg: Message = { role: 'user', content: displayUserText };
    setMessages((current) => [...current, userMsg]);
    setLoading(true);
    setSpecialistProgress(20);
    setSpecialistPhase(`Starting workflow "${workflow.name}"...`);

    try {
      const result = await runSavedWorkflowForChat(workflow, inputOverride, (phase) => {
        setSpecialistProgress((prev) => Math.min(92, Math.max(prev + 12, 35)));
        setSpecialistPhase(phase);
      });
      const assistantMsg: Message = {
        role: 'assistant',
        content: result.content,
        tool: 'automation',
      };
      setMessages((current) => [...current, assistantMsg]);
    } catch (wfErr) {
      const errText = wfErr instanceof Error ? wfErr.message : 'Workflow execution failed.';
      setError(errText);
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: `Workflow **${workflow.name}** failed: ${errText}`, tool: 'automation' },
      ]);
    } finally {
      setLoading(false);
      setSpecialistProgress(0);
      setSpecialistPhase('');
    }
  };

  const handleSelectPaletteItem = (item: PaletteItem) => {
    if (!paletteTrigger) return;
    playTapSound();
    paletteButtonInsertRef.current = null;

    if (item.kind === 'slash') {
      setPaletteTrigger(null);
      setPaletteSelectedIndex(0);

      if (item.actionType === 'navigate' && item.actionKey) {
        setInput('');
        navigate(item.actionKey);
        return;
      }

      if (item.actionType === 'workflow' && item.workflow) {
        void executeSavedWorkflowInChat(item.workflow);
        return;
      }

      // Clear slash command text so user can immediately type their prompt
      setInput('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.focus();
      }

      if (item.actionType === 'mode') {
        const modeMap: Record<string, { active: boolean; toggle: () => void }> = {
          autoRoute: { active: autoRouteEnabled, toggle: toggleAutoRoute },
          coder: { active: coderEnabled, toggle: toggleCoder },
          scholar: { active: scholarEnabled, toggle: toggleScholar },
          interview: { active: interviewEnabled, toggle: toggleInterview },
          tutor: { active: tutorEnabled, toggle: toggleTutor },
          architect: { active: architectEnabled, toggle: toggleArchitect },
          dataAnalysis: { active: dataAnalysisEnabled, toggle: toggleDataAnalysis },
          webFetcher: { active: webFetcherEnabled, toggle: toggleWebFetcher },
          wikimedia: { active: wikimediaEnabled, toggle: toggleWikimedia },
          automation: { active: automationEnabled, toggle: toggleAutomation },
          commander: { active: commanderEnabled, toggle: toggleCommander },
          swarmLive: { active: swarmLiveEnabled, toggle: toggleSwarmLive },
          multiChat: { active: multiChatEnabled, toggle: toggleMultiChat },
          newAgent: { active: newAgentEnabled, toggle: toggleNewAgent },
          voiceAi: { active: voiceAiEnabled, toggle: toggleVoiceAi },
        };
        const target = modeMap[item.actionKey];
        if (target) {
          if (!target.active) {
            target.toggle();
          } else {
            triggerSettingsToast(`${item.label} is already active`);
          }
        }
        return;
      }

      if (item.actionType === 'toggle') {
        if (item.actionKey === 'webSearch') handleWebSearchClick();
        else if (item.actionKey === 'deepResearch') toggleDeepResearch();
        else if (item.actionKey === 'imageGen') handleImageClick();
        else if (item.actionKey === 'knowledgeBase') toggleKnowledgeBase();
        return;
      }
      return;
    }

    // Mention insertion ("@")
    const insertion = item.insertText || `${item.command} `;
    const before = input.slice(0, paletteTrigger.startIndex);
    const after = input.slice(paletteTrigger.endIndex);
    const nextValue = `${before}${insertion}${after}`;
    const nextCaret = before.length + insertion.length;
    setInput(nextValue);
    setPaletteTrigger(null);
    setPaletteSelectedIndex(0);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCaret, nextCaret);
        adjustTextareaHeight();
      }
    });
  };

  const handleDismissPalette = () => {
    const activeTrigger = paletteTrigger;
    const btnInsert = paletteButtonInsertRef.current;
    paletteButtonInsertRef.current = null;
    setPaletteTrigger(null);
    setPaletteSelectedIndex(0);

    if (!activeTrigger) return;

    let nextValue = input;
    let nextCaret = activeTrigger.startIndex;

    if (btnInsert && btnInsert.kind === activeTrigger.kind) {
      if (
        activeTrigger.kind === 'slash' &&
        btnInsert.previousInput.trim().length > 0 &&
        input === `/${btnInsert.previousInput.trimStart()}`
      ) {
        // Restore pre-existing text if "/" button was prepended onto existing input
        nextValue = btnInsert.previousInput;
        nextCaret = nextValue.length;
      } else {
        const removeStart =
          btnInsert.addedLeadingSpace &&
          activeTrigger.startIndex > 0 &&
          input[activeTrigger.startIndex - 1] === ' '
            ? activeTrigger.startIndex - 1
            : activeTrigger.startIndex;
        nextValue = `${input.slice(0, removeStart)}${input.slice(activeTrigger.endIndex)}`;
        nextCaret = removeStart;
      }
    } else {
      const token = input.slice(activeTrigger.startIndex, activeTrigger.endIndex);
      // Remove the bare trailing "/" or "@" trigger character when dismissed without choosing an item
      if (token === '/' || token === '@') {
        const removeStart = activeTrigger.startIndex;
        nextValue = `${input.slice(0, removeStart)}${input.slice(activeTrigger.endIndex)}`;
        nextCaret = removeStart;
      } else if (
        (token.startsWith('/') || token.startsWith('@')) &&
        input.slice(activeTrigger.endIndex).trim() === ''
      ) {
        // If user dismissed without choosing a command/mention, strip the trigger character cleanly
        const removeStart = activeTrigger.startIndex;
        nextValue = `${input.slice(0, removeStart)}${input.slice(activeTrigger.startIndex + 1)}`;
        nextCaret = nextValue.length;
      }
    }

    if (nextValue !== input) {
      setInput(nextValue);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextCaret, nextCaret);
          adjustTextareaHeight();
        }
      });
    }
  };

  const handleTriggerPaletteButton = (prefix: '/' | '@') => {
    playTapSound();
    const targetKind: 'slash' | 'mention' = prefix === '/' ? 'slash' : 'mention';
    if (paletteTrigger?.kind === targetKind) {
      handleDismissPalette();
      return;
    }
    refreshPaletteContextData();
    const previousInput = input;
    if (prefix === '/') {
      const alreadyHasSlash = input.startsWith('/');
      const nextVal = alreadyHasSlash ? input : `/${input.trimStart()}`;
      paletteButtonInsertRef.current = {
        kind: 'slash',
        previousInput,
        startIndex: 0,
        addedLeadingSpace: false,
      };
      setInput(nextVal);
      setPaletteTrigger(detectPaletteTrigger(nextVal, alreadyHasSlash ? nextVal.length : 1));
      setPaletteSelectedIndex(0);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        const caretPos = alreadyHasSlash ? nextVal.length : 1;
        textareaRef.current?.setSelectionRange(caretPos, caretPos);
      });
    } else {
      const needsSpace = input.length > 0 && !/\s$/.test(input);
      const startIndex = input.length + (needsSpace ? 1 : 0);
      const nextVal = `${input}${needsSpace ? ' ' : ''}@`;
      paletteButtonInsertRef.current = {
        kind: 'mention',
        previousInput,
        startIndex,
        addedLeadingSpace: needsSpace,
      };
      setInput(nextVal);
      setPaletteTrigger(detectPaletteTrigger(nextVal, nextVal.length));
      setPaletteSelectedIndex(0);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(nextVal.length, nextVal.length);
      });
    }
  };

  const handleBackToOriginalPinnedPage = () => {
    if (!webFetcherOriginalPage) return;
    setWebFetcherPinnedPage(webFetcherOriginalPage);
    setWebFetcherOriginalPage(null);
  };

  const handleReadFullArticle = async (articleUrl: string, questionText: string) => {
    if (loading || !webFetcherEnabled) return;
    const previousPage = webFetcherPinnedPage;
    if (previousPage && !webFetcherOriginalPage) {
      setWebFetcherOriginalPage(previousPage);
    }

    setLoading(true);
    webFetcherCancelledRef.current = false;
    setSpecialistProgress(30);
    setSpecialistPhase(`Fetching full article (${getPinnedPageDomain(articleUrl)})...`);

    let fullRawText = '';
    let fetchedTitle = '';
    let fetchedFinalUrl = articleUrl;
    let fetchedLinks: Array<{ text: string; url: string }> = [];
    try {
      const webRes = await Promise.race([
        api.webFetch(articleUrl),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('webFetch timeout')), 60000)
        ),
      ]);
      if (webFetcherCancelledRef.current) return;
      if (webRes && webRes.ok && webRes.data && webRes.data.textContent) {
        fullRawText = webRes.data.textContent;
        fetchedTitle = webRes.data.title || '';
        fetchedFinalUrl = webRes.data.finalUrl || articleUrl;
        fetchedLinks = webRes.data.links || [];
      }
    } catch {
      if (webFetcherCancelledRef.current) return;
    }

    if (webFetcherCancelledRef.current) return;

    if (!fullRawText) {
      const errMsg: Message = {
        role: 'assistant',
        content: 'Could not read this article.',
        tool: 'webfetcher',
      };
      setMessages((current) => [...current, errMsg]);
      setLoading(false);
      setSpecialistProgress(0);
      setSpecialistPhase('');
      return;
    }

    const cleanedArticleText = cleanFetchedPageText(fullRawText).slice(0, 8000) || fullRawText.slice(0, 8000);
    const pinnedLinks = buildPinnedPageLinks(fetchedLinks, fullRawText, fetchedFinalUrl);
    const newPinned: WebFetcherPinnedPage = {
      url: fetchedFinalUrl,
      title: (fetchedTitle || getPinnedPageDomain(fetchedFinalUrl)).trim(),
      text: cleanedArticleText,
      links: pinnedLinks,
    };
    setWebFetcherPinnedPage(newPinned);

    setSpecialistProgress(70);
    setSpecialistPhase('Answering from full article...');
    const currentLanguage = storage.getAssistantLanguage();
    const sessionProvider = storage.getProviderForSession(activeProviderId, activeModelId);

    const articlePrompt = `You are answering the user's question from the full article text below.
Use ONLY the article text provided below (max 8,000 characters).

Article Title: ${newPinned.title}
Article URL: ${newPinned.url}

Article Text:
${newPinned.text}

User Question: "${questionText}"

STRICT RULES:
1. Answer directly and clearly using ONLY information in the Article Text above.
2. Do NOT use outside knowledge or guesses.
3. If the answer is not in the Article Text above, reply with ONLY this exact sentence:
I don't see that on the page.`;

    let finalAnswerText = '';
    let aiReasoning = '';
    try {
      const aiRes = await Promise.race([
        api.aiChat(
          articlePrompt,
          [],
          '',
          sessionProvider,
          false,
          { language: currentLanguage, skillsText: buildActiveSkillsText() }
        ),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('aiChat timeout')), 40000)
        ),
      ]);
      if (webFetcherCancelledRef.current) return;
      finalAnswerText = stripTierLabels(aiRes.answer).trim() || "I don't see that on the page.";
      aiReasoning = aiRes.reasoning?.trim() || '';
    } catch {
      if (webFetcherCancelledRef.current) return;
      finalAnswerText = "I don't see that on the page.";
    }

    if (webFetcherCancelledRef.current) return;

    const reasoningTrace = [
      `[Web Fetcher Thinking]`,
      `• Action: Read Full Article & Answer Question`,
      `• Article Title: ${newPinned.title}`,
      `• Article URL: ${newPinned.url}`,
      `• Extracted Content: ${newPinned.text.length} chars pinned (${pinnedLinks.length} links indexed)`,
      `• Question: "${questionText}"`,
      aiReasoning ? `\n[Model Reasoning]\n${aiReasoning}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const assistantMessage: Message = {
      role: 'assistant',
      content: finalAnswerText,
      reasoning: reasoningTrace,
      tool: 'webfetcher',
      webFetcherCanBackToList: true,
    };

    setMessages((current) => [...current, assistantMessage]);
    setLoading(false);
    setSpecialistProgress(0);
    setSpecialistPhase('');
  };

  const handleSearchTopicOnDomain = async (domain: string, topic: string) => {
    if (loading || !webFetcherEnabled) return;
    const cleanDomain = domain.replace(/^www\./i, '').trim();
    const cleanTopic = topic.trim();
    if (!cleanDomain || !cleanTopic) return;

    setLoading(true);
    webFetcherCancelledRef.current = false;
    setSpecialistProgress(30);
    setSpecialistPhase(`Searching "${cleanTopic}" on ${cleanDomain}...`);

    const isCustomSearchActive = webApiMode === 'custom' && Boolean(customSearchKey.trim() && customSearchUrl.trim());
    const customKeyPayload = isCustomSearchActive ? customSearchKey.trim() : undefined;
    const customUrlPayload = isCustomSearchActive ? customSearchUrl.trim() : undefined;
    const opts = isCustomSearchActive
      ? { customSearchApiKey: customKeyPayload, customSearchApiUrl: customUrlPayload }
      : undefined;

    type SearchItem = Awaited<ReturnType<typeof api.search>>[number];
    let rawResults: SearchItem[] = [];
    const siteQuery = `${cleanTopic} site:${cleanDomain}`;

    try {
      const res = await api.search(siteQuery, 'ALL', undefined, 8, opts);
      if (res && res.length > 0) {
        rawResults = res;
      }
    } catch {
      // Ignore and try fallback
    }

    if (rawResults.length === 0) {
      try {
        const res = await api.search(`${cleanDomain} ${cleanTopic}`, 'ALL', undefined, 8, opts);
        if (res && res.length > 0) {
          rawResults = res;
        }
      } catch {
        // Ignore
      }
    }

    if (webFetcherCancelledRef.current) return;

    const seenUrls = new Set<string>();
    const domainResults: SearchItem[] = [];

    for (const r of rawResults) {
      if (!r || !r.url || !isValidOfficialHttpsUrl(r.url)) continue;
      const rDomain = getPinnedPageDomain(r.url);
      if (rDomain !== cleanDomain && !rDomain.endsWith(`.${cleanDomain}`)) continue;
      const normalized = r.url.trim().toLowerCase().replace(/\/+$/, '');
      if (!seenUrls.has(normalized)) {
        seenUrls.add(normalized);
        domainResults.push(r);
      }
    }

    const finalResults = domainResults.slice(0, 8);
    if (finalResults.length === 0) {
      const assistantMessage: Message = {
        role: 'assistant',
        content: `No matching pages found on ${cleanDomain} for "${cleanTopic}".`,
        reasoning: [
          `[Web Fetcher Thinking]`,
          `• Action: Domain-Restricted Topic Search`,
          `• Target Domain: ${cleanDomain}`,
          `• Query: "${siteQuery}"`,
          `• Result: 0 matching HTTPS pages found on ${cleanDomain}.`,
        ].join('\n'),
        tool: 'webfetcher',
      };
      setMessages((current) => [...current, assistantMessage]);
      setLoading(false);
      setSpecialistProgress(0);
      setSpecialistPhase('');
      return;
    }

    const seenSnippets = new Set<string>();
    const items: WebFetcherResultItem[] = finalResults.map((r, idx) => {
      let host = cleanDomain;
      try {
        host = new URL(r.url).hostname;
      } catch {
        host = r.domain || cleanDomain;
      }
      const isOff = checkIsOfficialDomain(r.url, cleanDomain);
      let snippet = cleanWebFetcherSnippet(r.description, r.title);
      const titleClean = (r.title || host).replace(/#{1,6}\s*/g, '').replace(/\s+/g, ' ').trim();
      if (snippet.length < 40 || seenSnippets.has(snippet.toLowerCase())) {
        snippet = `${titleClean} — ${r.url}`.slice(0, 140).trim();
      }
      seenSnippets.add(snippet.toLowerCase());
      return {
        number: idx + 1,
        title: r.title || host,
        domain: host,
        url: r.url,
        snippet,
        isOfficial: isOff,
      };
    });

    setWebFetcherList(items);
    setWebFetcherOriginalRequest(`${cleanTopic} (${cleanDomain})`);

    const lines: string[] = [];
    lines.push(`Found ${items.length} result${items.length === 1 ? '' : 's'} on \`${cleanDomain}\` for "${cleanTopic}":\n`);
    items.forEach((item) => {
      const badge = item.isOfficial ? ' **[Official]**' : '';
      lines.push(`${item.number}.${badge} [${item.title}](${item.url}) — \`${item.domain}\``);
      if (item.snippet) {
        lines.push(`   ${item.snippet}`);
      }
      lines.push('');
    });
    lines.push(`Send a number (1-${items.length}) to read that page.`);

    const assistantMessage: Message = {
      role: 'assistant',
      content: lines.join('\n').trim(),
      reasoning: [
        `[Web Fetcher Thinking]`,
        `• Action: Domain-Restricted Topic Search`,
        `• Target Domain: ${cleanDomain}`,
        `• Topic Query: "${cleanTopic}"`,
        `• Filtered Results: ${items.length} matching HTTPS page(s) on ${cleanDomain} (from ${rawResults.length} raw search results)`,
      ].join('\n'),
      tool: 'webfetcher',
      sources: items.map((i) => ({ title: i.title, url: i.url, domain: i.domain })),
      searchedWeb: true,
    };

    setMessages((current) => [...current, assistantMessage]);
    setLoading(false);
    setSpecialistProgress(0);
    setSpecialistPhase('');
  };

  const sendMessage = async (
    value = input,
    sendOpts?: {
      baseMessagesOverride?: Message[];
      baseMemoryOverride?: string;
      regenerateOverride?: RegenerateOverride;
    },
  ) => {
    const rawMessage = value.trim();
    const fileToSend = sendOpts?.baseMessagesOverride ? null : attachedFile;

    if ((!rawMessage && !fileToSend) || loading) return;

    const regen = sendOpts?.regenerateOverride;
    const baseMessages = sendOpts?.baseMessagesOverride ?? messages;
    const baseMemory = sendOpts?.baseMemoryOverride ?? smartMemory;

    setPaletteTrigger(null);
    paletteButtonInsertRef.current = null;
    setEditingUserMsgIndex(null);

    // Direct "/run <workflow-name> [optional input]" execution
    const runCommandMatch = rawMessage.match(/^\/run\s+(.+)$/i);
    if (runCommandMatch) {
      const rest = runCommandMatch[1].trim();
      const workflowsList = storage.getWorkflows();
      const sortedByLen = [...workflowsList].sort((a, b) => b.name.length - a.name.length);
      let matchedWf: Workflow | undefined;
      let inputOverride = '';
      for (const wf of sortedByLen) {
        if (rest.toLowerCase() === wf.name.toLowerCase()) {
          matchedWf = wf;
          break;
        }
        if (rest.toLowerCase().startsWith(wf.name.toLowerCase() + ' ')) {
          matchedWf = wf;
          inputOverride = rest.slice(wf.name.length).trim();
          break;
        }
      }
      if (!matchedWf) {
        matchedWf = sortedByLen.find((wf) => wf.name.toLowerCase().includes(rest.toLowerCase()));
      }
      if (matchedWf) {
        await executeSavedWorkflowInChat(matchedWf, inputOverride);
        return;
      } else {
        triggerSettingsToast(`No saved workflow matching "${rest}". Type /run to browse saved workflows.`);
        return;
      }
    }

    const parsedMentions = parsePromptMentions(rawMessage);
    const message =
      parsedMentions.cleanedPrompt ||
      (fileToSend ? `Please analyze the attached ${fileToSend.type === 'image' ? 'image' : 'file'}.` : '');

    // Smart Auto-Router classification (skipped when a regenerate specialist override is explicitly chosen)
    const hasExplicitRegenSpecialist = Boolean(regen?.specialist && regen.specialist !== 'current');
    const shouldAutoRoute =
      !hasExplicitRegenSpecialist &&
      autoRouteEnabled &&
      !deepResearchEnabled &&
      !imageGenEnabled &&
      !automationEnabled &&
      !swarmLiveEnabled &&
      !commanderEnabled &&
      !multiChatEnabled;

    const autoRouteDecision: AutoRouteDecision | undefined = hasExplicitRegenSpecialist
      ? {
          target:
            regen?.specialist === 'coder'
              ? 'coder'
              : regen?.specialist === 'scholar'
              ? 'scholar'
              : regen?.specialist === 'search'
              ? 'search'
              : 'general',
          label: regen?.label || 'Regenerated',
          reason: `Regenerated with ${regen?.label || regen?.specialist}`,
        }
      : shouldAutoRoute
      ? classifyAssistantAutoRoute(message)
      : undefined;

    const effectiveDeepResearch =
      regen?.specialist === 'deepResearch'
        ? true
        : hasExplicitRegenSpecialist
        ? false
        : deepResearchEnabled;
    const effectiveImageGen =
      hasExplicitRegenSpecialist ? false : imageGenEnabled || autoRouteDecision?.target === 'image';
    const effectiveWebFetcher =
      hasExplicitRegenSpecialist ? false : webFetcherEnabled || autoRouteDecision?.target === 'webfetcher';
    const effectiveScholar =
      regen?.specialist === 'scholar'
        ? true
        : hasExplicitRegenSpecialist
        ? false
        : scholarEnabled || autoRouteDecision?.target === 'scholar';
    const effectiveCoder =
      regen?.specialist === 'coder'
        ? true
        : hasExplicitRegenSpecialist
        ? false
        : coderEnabled || autoRouteDecision?.target === 'coder';
    const effectiveArchitect =
      hasExplicitRegenSpecialist ? false : architectEnabled || autoRouteDecision?.target === 'architect';
    const effectiveDataAnalysis =
      hasExplicitRegenSpecialist ? false : dataAnalysisEnabled || autoRouteDecision?.target === 'dataAnalyst';

    const overrideProviderId = regen?.providerId || activeProviderId;
    const overrideModelId = regen?.providerId ? (regen.modelId || '') : activeModelId;

    if (!sendOpts?.baseMessagesOverride) {
      setAttachedFile(null);
      setAttachmentError(null);
      setInput('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
    setError('');

    const userMessage: Message = {
      role: 'user',
      content: rawMessage || (fileToSend ? `Attached ${fileToSend.name}` : message),
      injectedMentions: parsedMentions.matchedBadges.length > 0 ? parsedMentions.matchedBadges : undefined,
      attachedImage:
        fileToSend?.type === 'image' && fileToSend.dataUrl
          ? {
              dataUrl: fileToSend.dataUrl,
              name: fileToSend.name,
              width: fileToSend.width,
              height: fileToSend.height,
              resized: fileToSend.resized,
            }
          : undefined,
      attachedDocument:
        fileToSend?.type === 'document'
          ? {
              name: fileToSend.name,
              size: fileToSend.size,
              extension: fileToSend.extension || 'txt',
            }
          : undefined,
    };

    const conversationOnlyMessages = baseMessages.filter(
      (item) =>
        item.content.trim() &&
        !(item.role === 'assistant' && item.content.trim() === welcomeMessage.content.trim()),
    );
    const isFreshChatFirstTurn = !conversationOnlyMessages.some((item) => item.role === 'user');
    const historyForRequest = isFreshChatFirstTurn
      ? []
      : conversationOnlyMessages.slice(-RECENT_MESSAGES);
    const effectiveSmartMemory = isFreshChatFirstTurn && !manualMemoryEditedRef.current ? '' : baseMemory;

    const abortController = new AbortController();
    activeRequestAbortRef.current = abortController;
    const requestId = ++activeRequestIdRef.current;

    if (sendOpts?.baseMessagesOverride) {
      setMessages([...baseMessages, userMessage]);
    } else {
      setMessages((current) => [...current, userMessage]);
    }
    setLoading(true);
    webFetcherCancelledRef.current = false;

    // Automation Studio (goal -> plan -> reviewed run)
    if (automationEnabled) {
      try {
        const currentSessionId = activeSessionIdRef.current || activeSessionId;
        const existing = automationDraftsRef.current[currentSessionId] ?? automationDraftsRef.current[activeSessionId];
        if (existing) {
          const sessionProvider = storage.getProviderForSession(activeProviderId, activeModelId);
          const plan = await editAutomationPlan(existing, message, sessionProvider);
          const next = updateAutomationDraft(existing, plan, 'Chat edit');
          const changes = diffWorkflows(existing.workflow, next.workflow);
          persistAutomationDraft(next);
          const content = changes.length > 0
            ? `Automation updated: ${changes.join(' · ')}. Review the plan below.`
            : 'The planner kept the automation unchanged. Review the plan below.';
          setMessages((current) => [...current, { role: 'assistant', content, tool: 'automation' }]);
        } else {
          await handleAutomationGenerate(
            message,
            fileToSend?.type === 'document' ? fileToSend.content : undefined,
          );
        }
      } catch (err) {
        const messageText = err instanceof Error ? err.message : 'The automation could not be updated.';
        setError(messageText);
        setMessages((current) => [...current, { role: 'assistant', content: `Automation update failed: ${messageText}`, tool: 'automation' }]);
      } finally {
        setLoading(false);
      }
      return;
    }

    // Swarm Live Specialist Mode (20+ Agent Live Debate Feed)
    if (swarmLiveEnabled) {
      const assistantMessage: Message = {
        role: 'assistant',
        content: message,
        tool: 'swarmlive',
        swarmLiveTopic: message,
      };
      setMessages((current) => [...current, assistantMessage]);
      setLoading(false);
      return;
    }

    // Commander Specialist Mode (3-Agent Tactical Intelligence Pipeline)
    if (commanderEnabled) {
      const assistantMessage: Message = {
        role: 'assistant',
        content: message,
        tool: 'commander',
        commanderTopic: message,
        commanderStatus: 'running',
      };
      setMessages((current) => [...current, assistantMessage]);
      setLoading(false);
      return;
    }

    // If Deep Research mode is ON (or selected in Regenerate), route directly through JARVIS multi-agent research pipeline
    if (effectiveDeepResearch) {
      console.log('[AI Assistant] Automatic search skipped: Deep Research mode is active (handled by JARVIS pipeline internally)');
      setDeepResearchProgress(10);
      setDeepResearchPhase('Initializing JARVIS research pipeline (Planner formulating strategy)...');
      try {
        const jarvisConfig = storage.getJarvisConfig();
        let userTz = '';
        try {
          userTz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        } catch {
          userTz = 'Europe/London';
        }

        const result = await runJarvisPipeline(
          message,
          jarvisConfig,
          true, // deepResearch = true
          architectEnabled, // diagramMode (pass architectEnabled if user enabled it)
          dataAnalysisEnabled, // chartMode (pass dataAnalysisEnabled if user enabled it)
          false, // imageMode
          (step: JarvisExecutionStep) => {
            if (abortController.signal.aborted || activeRequestIdRef.current !== requestId) return;
            let pct = 10;
            let label = `${step.name || 'Agent'}: ${step.status === 'running' ? 'Processing...' : 'Completed'}`;

            if (step.agentId === 'planner') {
              pct = step.status === 'completed' ? 25 : 15;
              label = step.status === 'completed' ? 'Planner finalized research strategy' : 'Planner analyzing inquiry & formulating strategy...';
            } else if (step.agentId === 'researcher') {
              pct = step.status === 'completed' ? 55 : 35;
              label = step.status === 'completed' ? 'Researcher compiled sources & data' : 'Researcher gathering verified intelligence & sources...';
            } else if (step.agentId === 'factChecker') {
              pct = step.status === 'completed' ? 70 : 58;
              label = step.status === 'completed' ? 'Fact Checker validated claims' : 'Fact Checker auditing claims & evidence...';
            } else if (step.agentId === 'advisor' || step.agentId === 'coder' || step.agentId === 'architect') {
              pct = step.status === 'completed' ? 80 : 72;
              label = `${step.name} analyzing domain context...`;
            } else if (step.agentId === 'reviewer') {
              pct = step.status === 'completed' ? 88 : 82;
              label = step.status === 'completed' ? 'Reviewer audit finished' : 'Reviewer evaluating depth & edge cases...';
            } else if (step.agentId === 'finalSynthesizer') {
              pct = step.status === 'completed' ? 100 : 93;
              label = step.status === 'completed' ? 'Synthesis complete' : 'Final Synthesizer generating comprehensive report...';
            } else if (step.agentId === 'dataAnalyst' || step.agentId === 'imageFinder') {
              pct = step.status === 'completed' ? 95 : 90;
              label = `${step.name} processing assets...`;
            }

            setDeepResearchProgress((prev) => Math.max(prev, pct));
            setDeepResearchPhase(label);
          },
          userTz,
          undefined,
          undefined,
          undefined,
          buildActiveSkillsText(),
          abortController.signal,
        );

        if (abortController.signal.aborted || activeRequestIdRef.current !== requestId) {
          return;
        }

        const assistantMessage: Message = {
          role: 'assistant',
          content: stripTierLabels(result.answer),
          tool: result.sources && result.sources.length > 0 ? 'search' : 'none',
          sources: result.sources && result.sources.length > 0 ? result.sources : undefined,
          searchedWeb: Boolean(result.sources && result.sources.length > 0),
          diagramSvg: result.diagramSvg,
          chartData: result.chartData,
          autoRouted: autoRouteDecision,
        };

        setMessages((current) => {
          const newIdx = current.length;
          triggerAutoSpeakOnAnswer(assistantMessage.content, newIdx);
          return [...current, assistantMessage];
        });
        if (voiceAiEnabled || voiceAiEnabledRef.current) {
          speakWithVoiceAi(assistantMessage.content);
        }

        const updatedConversation = [
          ...baseMessages,
          userMessage,
          assistantMessage,
        ];
        const newMemory = buildLocalMemory(updatedConversation);
        if (newMemory) {
          setSmartMemory(newMemory);
        }
      } catch (drErr) {
        if (
          abortController.signal.aborted ||
          activeRequestIdRef.current !== requestId ||
          (drErr instanceof Error && drErr.name === 'AbortError')
        ) {
          return;
        }
        const errDetail =
          drErr instanceof Error
            ? drErr.message
            : 'JARVIS Deep Research pipeline encountered an issue.';
        const assistantMessage: Message = {
          role: 'assistant',
          content: `Deep Research execution failed: ${errDetail}\n\nPlease try again or check your configured AI providers in Settings.`,
          tool: 'none',
        };
        setMessages((current) => [...current, assistantMessage]);
        setError(errDetail);
      } finally {
        if (activeRequestIdRef.current === requestId) {
          activeRequestAbortRef.current = null;
          setLoading(false);
          setDeepResearchProgress(0);
          setDeepResearchPhase('');
        }
      }
      return;
    }

    // If Image Generation mode is ON (or Auto Router chose Image Gen), route directly to Image Studio generation infrastructure
    if (effectiveImageGen) {
      console.log('[Official Page] skipped: Image mode is active');
      console.log('[AI Assistant] Automatic search skipped: Image mode is active');

      let promptToUse = message;
      let enhancedPromptText: string | null = null;

      if (imageEnhanceEnabled) {
        setImageLoadingPhase('Enhancing prompt with AI...');
        try {
          const enhanced = await enhanceImagePromptWithAI(message);
          if (enhanced && enhanced !== message) {
            promptToUse = enhanced;
            enhancedPromptText = enhanced;
          }
        } catch (enhanceErr) {
          console.warn('[AssistantPage] AI Prompt Enhancement failed, falling back to original prompt', enhanceErr);
        }
      }

      setImageLoadingPhase(
        autoRouteDecision
          ? 'Auto Router → Image Gen · Initiating image synthesis...'
          : 'Initiating image synthesis...',
      );
      try {
        const imageResult = await generateStudioImage(promptToUse, {
          onProgress: (phase) => setImageLoadingPhase(phase),
        });

        const imagePayload: AssistantGeneratedImage = {
          url: imageResult.url,
          providerName: imageResult.providerName,
          model: imageResult.model,
          width: imageResult.width,
          height: imageResult.height,
          seed: imageResult.seed,
          prompt: imageResult.prompt,
        };

        if (imageResult.imageData) {
          if (isIndexedDbAvailable()) {
            const shortId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const savePromise = saveImageToDb(shortId, imageResult.imageData);
            pendingSavesRef.current.add(savePromise);
            try {
              const saved = await savePromise;
              if (saved) {
                imagePayload.imageDataId = shortId;
              } else {
                console.warn('[AssistantPage] Image save to IndexedDB failed for id ' + shortId + ', reason: saveImageToDb returned false');
                imagePayload.imageData = imageResult.imageData;
              }
            } catch (dbErr) {
              const reason = dbErr instanceof Error ? dbErr.message : String(dbErr);
              console.warn('[AssistantPage] Image save to IndexedDB failed for id ' + shortId + ', reason: ' + reason);
              imagePayload.imageData = imageResult.imageData;
            } finally {
              pendingSavesRef.current.delete(savePromise);
            }
          } else {
            imagePayload.imageData = imageResult.imageData;
          }
        }

        const assistantMessage: Message = {
          role: 'assistant',
          content: enhancedPromptText
            ? `Here is your generated image for: "${message}"\n\n*(Prompt enhanced with AI: "${enhancedPromptText}")*`
            : `Here is your generated image for: "${message}"`,
          tool: 'image',
          image: imagePayload,
          autoRouted: autoRouteDecision,
        };

        setMessages((current) => [...current, assistantMessage]);

        const updatedConversation = [
          ...messages,
          userMessage,
          assistantMessage,
        ];
        const newMemory = buildLocalMemory(updatedConversation);
        if (newMemory) {
          setSmartMemory(newMemory);
        }
      } catch (imgErr) {
        const errDetail =
          imgErr instanceof Error
            ? imgErr.message
            : 'All image providers failed to generate image.';
        const assistantMessage: Message = {
          role: 'assistant',
          content: `Image generation failed: ${errDetail}\n\nYou can review or adjust your active provider in Settings or Image Studio.`,
          tool: 'image',
        };
        setMessages((current) => [...current, assistantMessage]);
        setError(errDetail);
      } finally {
        setLoading(false);
        setImageLoadingPhase('');
      }
      return;
    }

    // PRIORITY 1: Multi Chat (3-Persona Panel) Mode
    // When Multi Chat is ON, Multi Chat keeps its current behavior, and Coder / Web Fetcher are ignored while it is on.
    if (multiChatEnabled) {
      console.log('[Official Page] skipped: Multi Chat is active');
      try {
        const multiChatConfig = storage.getMultiChatConfig();
        const currentLanguage = storage.getAssistantLanguage() || storage.getMultiChatResponseLanguage();
        
        // Unify all memories (AI Assistant Permanent Memories, Smart Short-term Memory, and Multi-Chat Memories)
        const combinedMemories = [
          ...storage.getPermanentMemories(),
          ...storage.getMultiChatMemories(),
          ...(effectiveSmartMemory ? [`Short-term context: ${effectiveSmartMemory}`] : []),
        ].filter((m, idx, arr) => m && m.trim().length > 0 && arr.indexOf(m) === idx);

        // Convert prior messages to MultiChatMessage history
        const multiChatHistory: MultiChatMessage[] = messages
          .slice(-10)
          .filter((m) => m.role === 'assistant' && m.multiChatResponses && m.multiChatResponses.length > 0)
          .map((m, idx) => ({
            id: `mc_turn_${idx}`,
            query: 'Prior user context',
            timestamp: Date.now(),
            responses: m.multiChatResponses || [],
          }));

        // Build initial persona list in sequential order (NOVA -> ORBIT -> COSMOS)
        const enabledPersonas = Object.values(multiChatConfig.personas).filter((p) => p.enabled);
        const orderedIds = ['nova', 'orbit', 'cosmos'];
        const sortedPersonas = [...enabledPersonas].sort((a, b) => {
          const idxA = orderedIds.indexOf(a.id);
          const idxB = orderedIds.indexOf(b.id);
          return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
        });

        const initialResponses: MultiChatPersonaResponse[] = sortedPersonas.map((p, idx) => ({
          personaId: p.id,
          name: p.name,
          icon: p.icon,
          accentColor: p.accentColor,
          toneBadge: p.toneBadge,
          text: '',
          status: idx === 0 ? 'running' : 'pending',
        }));

        const placeholderAssistantMessage: Message = {
          role: 'assistant',
          content: '',
          tool: 'multichat',
          multiChatResponses: initialResponses,
        };

        setMessages((current) => [...current, placeholderAssistantMessage]);

        const { responses } = await executeMultiChatTurn({
          query: message,
          conversationHistory: multiChatHistory,
          config: multiChatConfig,
          permanentMemories: combinedMemories,
          responseLanguage: currentLanguage,
          onPersonaUpdate: (updatedResp) => {
            setMessages((current) => {
              const next = [...current];
              const lastIdx = next.length - 1;
              if (lastIdx >= 0 && next[lastIdx].role === 'assistant' && next[lastIdx].tool === 'multichat') {
                const existing = next[lastIdx].multiChatResponses || [];
                const hasExisting = existing.some((r) => r.personaId === updatedResp.personaId);
                const updatedList = hasExisting
                  ? existing.map((r) => (r.personaId === updatedResp.personaId ? updatedResp : r))
                  : [...existing, updatedResp];
                next[lastIdx] = {
                  ...next[lastIdx],
                  multiChatResponses: updatedList,
                  content: updatedList.map((r) => `${r.name}: ${r.content || r.text}`).join('\n\n'),
                };
              }
              return next;
            });
          },
        });

        const finalContent = responses
          .map((r) => `${r.name}: ${r.content || r.text}`)
          .join('\n\n');

        const finalAssistantMessage: Message = {
          role: 'assistant',
          content: finalContent,
          tool: 'multichat',
          multiChatResponses: responses,
        };

        setMessages((current) => {
          const next = [...current];
          const lastIdx = next.length - 1;
          if (lastIdx >= 0 && next[lastIdx].tool === 'multichat') {
            next[lastIdx] = finalAssistantMessage;
            return next;
          }
          return [...next, finalAssistantMessage];
        });

        const updatedConversation = [
          ...messages,
          userMessage,
          finalAssistantMessage,
        ];
        const newMemory = buildLocalMemory(updatedConversation);
        if (newMemory) {
          setSmartMemory(newMemory);
        }
      } catch (mcErr) {
        const errDetail =
          mcErr instanceof Error
            ? mcErr.message
            : 'Multi Chat pipeline encountered an issue.';
        setError(errDetail);
      } finally {
        setLoading(false);
      }
      return;
    }

    // PRIORITY: Swarm Live (20+ Agent YouTube-Style Live Debate Feed)
    if (swarmLiveEnabled) {
      try {
        const assistantMessage: Message = {
          role: 'assistant',
          content: message,
          tool: 'swarmlive',
          swarmLiveTopic: message,
        };
        setMessages((current) => [...current, assistantMessage]);
      } finally {
        setLoading(false);
      }
      return;
    }

    // PRIORITY: Commander Mode (3-Agent Tactical Intelligence Pipeline)
    if (commanderEnabled) {
      try {
        const assistantMessage: Message = {
          role: 'assistant',
          content: message,
          tool: 'commander',
          commanderTopic: message,
          commanderStatus: 'running',
        };
        setMessages((current) => [...current, assistantMessage]);
      } finally {
        setLoading(false);
      }
      return;
    }

    // =========================================================================
    // SPECIALIST MODES PRIORITY & ROUTING
    // Priority Order:
    // 1. Deep Research (top priority if enabled)
    // 2. Image Generation (image studio generation pipeline)
    // 3. Multi Chat (3-Persona panel mode, ignores single-specialists)
    // 4. Web Fetcher (direct URL / site query / number selection)
    // 5. Wikimedia (5 photo Commons retrieval, wins over New Agent / Coder)
    // 6. New Agent (dynamic 3-specialist pipeline via /newagent, wins over Coder)
    // 7. Coder (/codeonline research-grounded coding)
    // 8. Architect / Data Analysis (vector SVG software blueprints / Recharts metrics)
    // =========================================================================

    // 1. Check Web Fetcher mode if enabled (or selected by Auto Router)
    if (effectiveWebFetcher) {
      const directUrl = extractUrlOrDomain(message);
      const pickedNumber = parseSelectionNumber(message);
      const asksForWebsite = webFetcherPinnedPage
        ? isNewWebsiteSearchWhenPinned(message)
        : isWebsiteRequest(message);

      // If Coder is also ON, Web Fetcher handles:
      // - messages with a URL
      // - number selection when a list exists
      // - messages that ask for a website, site, page, link or web address
      // - follow-up questions when a page is pinned
      // Everything else goes to Coder.
      const shouldWebFetcherHandle =
        Boolean(directUrl) ||
        (pickedNumber !== null && (webFetcherList.length > 0 || !effectiveCoder)) ||
        asksForWebsite ||
        Boolean(webFetcherPinnedPage) ||
        !effectiveCoder;

      if (shouldWebFetcherHandle) {
        if (directUrl) {
          // Case a: URL or bare domain (replaces any old pinned page)
          setWebFetcherList([]);
          setWebFetcherOriginalRequest('');
          setWebFetcherPinnedPage(null);
          setWebFetcherOriginalPage(null);
          console.log(`[Web Fetcher] direct URL: ${directUrl}`);
          setSpecialistProgress(30);
          setSpecialistPhase(`Fetching webpage content directly from ${directUrl}...`);

          let pageContent = '';
          let fetchedTitle = '';
          let fetchedFinalUrl = directUrl;
          let fullRawText = '';
          let fetchedLinks: Array<{ text: string; url: string }> = [];
          const fetchStart = Date.now();
          try {
            const webRes = await Promise.race([
              api.webFetch(directUrl),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('webFetch timeout')), 60000)
              ),
            ]);
            if (webFetcherCancelledRef.current) return;
            if (webRes && webRes.ok && webRes.data && webRes.data.textContent) {
              fullRawText = webRes.data.textContent;
              fetchedTitle = webRes.data.title || '';
              fetchedFinalUrl = webRes.data.finalUrl || directUrl;
              fetchedLinks = webRes.data.links || [];
              pageContent = fullRawText.slice(0, 4500);
              const fetchTime = Date.now() - fetchStart;
              console.log(`[Web Fetcher] fetch ok: ${directUrl} (${fetchTime} ms, ${pageContent.length} chars)`);
            }
          } catch (err: unknown) {
            if (webFetcherCancelledRef.current) return;
            const errObj = err as Error;
            const isTimeout = errObj?.message?.includes('timeout');
            if (isTimeout) {
              console.log('[Web Fetcher] timeout: fetch');
            } else {
              console.log(`[Web Fetcher] fetch error: ${errObj?.message || 'unknown'}`);
            }
          }

          if (webFetcherCancelledRef.current) return;

          if (pageContent) {
            const cleanedPinText = cleanFetchedPageText(fullRawText);
            const pinnedLinks = buildPinnedPageLinks(fetchedLinks, fullRawText, fetchedFinalUrl);
            const pinnedTitle = (fetchedTitle || getPinnedPageDomain(fetchedFinalUrl)).trim();
            setWebFetcherPinnedPage({
              url: fetchedFinalUrl,
              title: pinnedTitle,
              text: cleanedPinText || pageContent,
              links: pinnedLinks,
            });

            setSpecialistProgress(70);
            setSpecialistPhase('Synthesizing answer from webpage content...');
            const currentLanguage = storage.getAssistantLanguage();
            const currentPermanentMemories = storage.getPermanentMemories();
            const sessionProvider = storage.getProviderForSession(activeProviderId, activeModelId);

            const aiPrompt = `You are the FINAL SYNTHESIZER agent.
Your task is to analyze the extracted webpage content and deliver a direct, comprehensive, and well-structured final agent answer for the user.

Webpage URL: ${directUrl}

Webpage Content (truncated to 4,500 characters):
${pageContent}

User Question/Message: "${message}"

DIRECTIVES:
1. Deliver a clear, authoritative, and informative analysis of this webpage in clean Markdown.
2. Outline the purpose of the website or platform, its key features, primary sections, services, or documentation.
3. Structure your response logically using concise headers, bullet points, and clean paragraphs. Put newest items first and include exact dates when available on the page.
4. Ground your answer strictly in the provided webpage content.
5. Provide ONLY the definitive final agent answer. Do NOT output internal agent labels, system steps, JSON schemas, or tool logs.`;

            let finalAnswerText = '';
            let aiReasoning = '';
            console.log('[Web Fetcher] synthesis start');
            const synthStart = Date.now();

            try {
              const aiRes = await Promise.race([
                api.aiChat(
                  aiPrompt,
                  [],
                  '',
                  sessionProvider,
                  false,
                  { language: currentLanguage, permanentMemories: currentPermanentMemories, skillsText: buildActiveSkillsText() }
                ),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error('aiChat timeout')), 40000)
                ),
              ]);
              if (webFetcherCancelledRef.current) return;
              const synthTime = Date.now() - synthStart;
              console.log(`[Web Fetcher] synthesis done (${synthTime} ms)`);
              finalAnswerText = stripTierLabels(aiRes.answer);
              aiReasoning = aiRes.reasoning?.trim() || '';
            } catch (synthErr: unknown) {
              if (webFetcherCancelledRef.current) return;
              const sErr = synthErr as Error;
              const isTimeout = sErr?.message?.includes('timeout');
              if (isTimeout) {
                console.log('[Web Fetcher] timeout: synthesis');
              } else {
                console.log(`[Web Fetcher] synthesis error: ${sErr?.message || 'Synthesis failed'}`);
              }
              const rawMsg = sErr?.message || 'Synthesis failed';
              const safeMsg = rawMsg
                .replace(/(?:key|secret|token|password|bearer|auth|apikey)[=:\s]+[A-Za-z0-9_.-]{8,}/gi, '[redacted]')
                .replace(/AIza[0-9A-Za-z-_]{35}/g, '[redacted]')
                .replace(/sk-[a-zA-Z0-9]{20,}/g, '[redacted]');
              const reason = isTimeout ? 'AI took more than 40 seconds' : safeMsg.slice(0, 150);
              finalAnswerText = `Read page: ${directUrl}\n\n${pageContent.slice(0, 1500)}\n\nThe AI was too slow or failed, so this is the raw page text. Try again or pick another number.\nReason: ${reason}`;
            }

            if (webFetcherCancelledRef.current) return;

            const reasoningTrace = [
              `[Web Fetcher Thinking]`,
              `• Action: Direct URL Fetch & Synthesis`,
              `• Target URL: ${fetchedFinalUrl}`,
              `• Page Title: ${pinnedTitle}`,
              `• Extracted Content: ${pageContent.length} chars analyzed (${(cleanedPinText || pageContent).length} chars pinned, ${pinnedLinks.length} links indexed)`,
              `• Synthesis: Grounded response generated from extracted webpage text.`,
              aiReasoning ? `\n[Model Reasoning]\n${aiReasoning}` : '',
            ]
              .filter(Boolean)
              .join('\n');

            const assistantMessage: Message = {
              role: 'assistant',
              content: finalAnswerText,
              reasoning: reasoningTrace,
              tool: 'webfetcher',
              autoRouted: autoRouteDecision,
            };

            setMessages((current) => [...current, assistantMessage]);
            const updatedConversation = [...messages, userMessage, assistantMessage];
            const newMemory = buildLocalMemory(updatedConversation);
            if (newMemory) setSmartMemory(newMemory);
            setLoading(false);
            setSpecialistProgress(0);
            setSpecialistPhase('');
            return;
          } else {
            if (webFetcherCancelledRef.current) return;
            const assistantMessage: Message = {
              role: 'assistant',
              content: 'Could not read this page. Try another number.',
              tool: 'webfetcher',
            };
            setMessages((current) => [...current, assistantMessage]);
            setLoading(false);
            setSpecialistProgress(0);
            setSpecialistPhase('');
            return;
          }
        } else if (pickedNumber !== null) {
          // Case c: Number selection (replaces any old pinned page)
          if (webFetcherList.length === 0) {
            const assistantMessage: Message = {
              role: 'assistant',
              content: 'There is no list yet. Ask for a website first, for example: list claude official web.',
              tool: 'webfetcher',
            };
            setMessages((current) => [...current, assistantMessage]);
            setLoading(false);
            return;
          }

          if (pickedNumber < 1 || pickedNumber > webFetcherList.length) {
            const assistantMessage: Message = {
              role: 'assistant',
              content: `Please send a number from 1 to ${webFetcherList.length}.`,
              tool: 'webfetcher',
            };
            setMessages((current) => [...current, assistantMessage]);
            setLoading(false);
            return;
          }

          const pickedItem = webFetcherList[pickedNumber - 1];
          setWebFetcherPinnedPage(null);
          setWebFetcherOriginalPage(null);
          console.log(`[Web Fetcher] picked #${pickedNumber}: ${pickedItem.url}`);

          setSpecialistProgress(30);
          setSpecialistPhase(`Fetching content from #${pickedNumber} (${pickedItem.url})...`);

          let pageContent = '';
          let fetchedTitle = '';
          let fetchedFinalUrl = pickedItem.url;
          let fullRawText = '';
          let fetchedLinks: Array<{ text: string; url: string }> = [];
          const fetchStart = Date.now();
          try {
            const webRes = await Promise.race([
              api.webFetch(pickedItem.url),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('webFetch timeout')), 60000)
              ),
            ]);
            if (webFetcherCancelledRef.current) return;
            if (webRes && webRes.ok && webRes.data && webRes.data.textContent) {
              fullRawText = webRes.data.textContent;
              fetchedTitle = webRes.data.title || pickedItem.title || '';
              fetchedFinalUrl = webRes.data.finalUrl || pickedItem.url;
              fetchedLinks = webRes.data.links || [];
              pageContent = fullRawText.slice(0, 4500);
              const fetchTime = Date.now() - fetchStart;
              console.log(`[Web Fetcher] fetch ok: ${pickedItem.url} (${fetchTime} ms, ${pageContent.length} chars)`);
            }
          } catch (err: unknown) {
            if (webFetcherCancelledRef.current) return;
            const errObj = err as Error;
            const isTimeout = errObj?.message?.includes('timeout');
            if (isTimeout) {
              console.log('[Web Fetcher] timeout: fetch');
            } else {
              console.log(`[Web Fetcher] fetch error: ${errObj?.message || 'unknown'}`);
            }
          }

          if (webFetcherCancelledRef.current) return;

          if (pageContent) {
            const cleanedPinText = cleanFetchedPageText(fullRawText);
            const pinnedLinks = buildPinnedPageLinks(fetchedLinks, fullRawText, fetchedFinalUrl);
            const pinnedTitle = (fetchedTitle || pickedItem.title || getPinnedPageDomain(fetchedFinalUrl)).trim();
            setWebFetcherPinnedPage({
              url: fetchedFinalUrl,
              title: pinnedTitle,
              text: cleanedPinText || pageContent,
              links: pinnedLinks,
            });

            setSpecialistProgress(70);
            setSpecialistPhase('Synthesizing answer from webpage content...');
            const currentLanguage = storage.getAssistantLanguage();
            const currentPermanentMemories = storage.getPermanentMemories();
            const sessionProvider = storage.getProviderForSession(activeProviderId, activeModelId);

            const userRequestText = webFetcherOriginalRequest.trim()
              ? `The user asked for a list of websites with this request: "${webFetcherOriginalRequest}". They picked this page from the list.`
              : `The user picked this page from a list. Summarize what this page is and its main information.`;

            const aiPrompt = `You are the FINAL SYNTHESIZER agent.
Your task is to analyze the extracted webpage content and deliver a direct, comprehensive, and well-structured final agent answer for the user.

Webpage URL: ${pickedItem.url}

Webpage Content (truncated to 4,500 characters):
${pageContent}

${userRequestText}

DIRECTIVES:
1. Deliver a clear, authoritative, and informative analysis of this webpage in clean Markdown.
2. Outline the purpose of the website or platform, its key features, primary sections, services, or documentation.
3. Structure your response logically using concise headers, bullet points, and clean paragraphs. Put the newest items first and include exact dates when available on the page. Never mention the list number.
4. Ground your answer strictly in the provided webpage content.
5. Provide ONLY the definitive final agent answer. Do NOT output internal agent labels, system steps, JSON schemas, or tool logs.`;

            let finalAnswerText = '';
            let aiReasoning = '';
            console.log('[Web Fetcher] synthesis start');
            const synthStart = Date.now();

            try {
              const aiRes = await Promise.race([
                api.aiChat(
                  aiPrompt,
                  [],
                  '',
                  sessionProvider,
                  false,
                  { language: currentLanguage, permanentMemories: currentPermanentMemories, skillsText: buildActiveSkillsText() }
                ),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error('aiChat timeout')), 40000)
                ),
              ]);
              if (webFetcherCancelledRef.current) return;
              const synthTime = Date.now() - synthStart;
              console.log(`[Web Fetcher] synthesis done (${synthTime} ms)`);
              finalAnswerText = stripTierLabels(aiRes.answer);
              aiReasoning = aiRes.reasoning?.trim() || '';
            } catch (synthErr: unknown) {
              if (webFetcherCancelledRef.current) return;
              const sErr = synthErr as Error;
              const isTimeout = sErr?.message?.includes('timeout');
              if (isTimeout) {
                console.log('[Web Fetcher] timeout: synthesis');
              } else {
                console.log(`[Web Fetcher] synthesis error: ${sErr?.message || 'Synthesis failed'}`);
              }
              const rawMsg = sErr?.message || 'Synthesis failed';
              const safeMsg = rawMsg
                .replace(/(?:key|secret|token|password|bearer|auth|apikey)[=:\s]+[A-Za-z0-9_.-]{8,}/gi, '[redacted]')
                .replace(/AIza[0-9A-Za-z-_]{35}/g, '[redacted]')
                .replace(/sk-[a-zA-Z0-9]{20,}/g, '[redacted]');
              const reason = isTimeout ? 'AI took more than 40 seconds' : safeMsg.slice(0, 150);
              finalAnswerText = `Read page: ${pickedItem.url}\n\n${pageContent.slice(0, 1500)}\n\nThe AI was too slow or failed, so this is the raw page text. Try again or pick another number.\nReason: ${reason}`;
            }

            if (webFetcherCancelledRef.current) return;

            const reasoningTrace = [
              `[Web Fetcher Thinking]`,
              `• Action: Read Selected Website (#${pickedNumber})`,
              `• Selected Page: ${pinnedTitle} (${fetchedFinalUrl})`,
              webFetcherOriginalRequest.trim() ? `• Original Request: "${webFetcherOriginalRequest.trim()}"` : '',
              `• Extracted Content: ${pageContent.length} chars analyzed (${(cleanedPinText || pageContent).length} chars pinned, ${pinnedLinks.length} links indexed)`,
              `• Synthesis: Grounded response generated from webpage content.`,
              aiReasoning ? `\n[Model Reasoning]\n${aiReasoning}` : '',
            ]
              .filter(Boolean)
              .join('\n');

            const assistantMessage: Message = {
              role: 'assistant',
              content: finalAnswerText,
              reasoning: reasoningTrace,
              tool: 'webfetcher',
            };

            setMessages((current) => [...current, assistantMessage]);
            const updatedConversation = [...messages, userMessage, assistantMessage];
            const newMemory = buildLocalMemory(updatedConversation);
            if (newMemory) setSmartMemory(newMemory);
            setLoading(false);
            setSpecialistProgress(0);
            setSpecialistPhase('');
            return;
          } else {
            if (webFetcherCancelledRef.current) return;
            const assistantMessage: Message = {
              role: 'assistant',
              content: 'Could not read this page. Try another number.',
              tool: 'webfetcher',
            };
            setMessages((current) => [...current, assistantMessage]);
            setLoading(false);
            setSpecialistProgress(0);
            setSpecialistPhase('');
            return;
          }
        } else if (asksForWebsite) {
          // Case b: Website request (search and build numbered list)
          const { name: cleanedName, query: cleanedQuery } = cleanWebFetcherQuery(message);
          console.log(`[Web Fetcher] cleaned query: ${cleanedQuery}`);

          setSpecialistProgress(30);
          setSpecialistPhase(`Searching web for websites matching "${cleanedQuery}"...`);

          const isCustomSearchActive = webApiMode === 'custom' && Boolean(customSearchKey.trim() && customSearchUrl.trim());
          const customKeyPayload = isCustomSearchActive ? customSearchKey.trim() : undefined;
          const customUrlPayload = isCustomSearchActive ? customSearchUrl.trim() : undefined;

          let rawResults: SearchResult[] = [];
          let sourceLabel = 'default';

          // Attempt 1: primary search (custom API if configured, else default)
          try {
            const opts = isCustomSearchActive
              ? { customSearchApiKey: customKeyPayload, customSearchApiUrl: customUrlPayload }
              : undefined;
            const res = await api.search(cleanedQuery, 'ALL', undefined, 8, opts);
            if (res && res.length > 0) {
              rawResults = res;
              sourceLabel = res.searchSource || (isCustomSearchActive ? 'custom-api' : 'default');
            }
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            const safeMsg = customKeyPayload ? errMsg.replace(customKeyPayload, '***') : errMsg;
            console.log(`[Web Fetcher] search error: ${safeMsg}`);
          }

          // Attempt 2: if custom API returned 0 results or errored, retry once with default search
          if (rawResults.length === 0 && isCustomSearchActive) {
            try {
              const res = await api.search(cleanedQuery, 'ALL', undefined, 8);
              if (res && res.length > 0) {
                rawResults = res;
                sourceLabel = res.searchSource || 'default';
              }
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              console.log(`[Web Fetcher] search error: ${errMsg}`);
            }
          }

          // Attempt 3: if still 0 results or errored, retry once more with just "<name>" using default search
          if (rawResults.length === 0 && cleanedName && cleanedName !== cleanedQuery) {
            try {
              const res = await api.search(cleanedName, 'ALL', undefined, 8);
              if (res && res.length > 0) {
                rawResults = res;
                sourceLabel = res.searchSource || 'default';
              }
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              console.log(`[Web Fetcher] search error: ${errMsg}`);
            }
          }

          console.log(`[Web Fetcher] search results: ${rawResults.length} (source: ${sourceLabel})`);

          // Filter: Remove duplicate URLs and results without a valid https URL.
          const seenUrls = new Set<string>();
          const validResults: SearchResult[] = [];

          for (const r of rawResults) {
            if (r && r.url && isValidOfficialHttpsUrl(r.url)) {
              const normalized = r.url.trim().toLowerCase().replace(/\/+$/, '');
              if (!seenUrls.has(normalized)) {
                seenUrls.add(normalized);
                validResults.push(r);
              }
            }
          }

          const targetForMatch = cleanedName || message;
          const officialResults: SearchResult[] = [];
          const standardResults: SearchResult[] = [];

          validResults.forEach((r) => {
            if (checkIsOfficialDomain(r.url, targetForMatch)) {
              officialResults.push(r);
            } else {
              standardResults.push(r);
            }
          });

          // Sort official first, non-official second. Keep up to 8.
          const combinedResults = [...officialResults, ...standardResults].slice(0, 8);
          console.log(`[Web Fetcher] after filtering: ${combinedResults.length}`);

          if (combinedResults.length === 0) {
            const assistantMessage: Message = {
              role: 'assistant',
              content: 'No websites found. Try different words.',
              reasoning: [
                `[Web Fetcher Thinking]`,
                `• Action: Website Discovery & Ranking`,
                `• User Request: "${message}"`,
                `• Cleaned Query: "${cleanedQuery}"`,
                `• Result: 0 valid HTTPS websites returned.`,
              ].join('\n'),
              tool: 'webfetcher',
            };
            setMessages((current) => [...current, assistantMessage]);
            setLoading(false);
            setSpecialistProgress(0);
            setSpecialistPhase('');
            return;
          }

          const seenSnippets = new Set<string>();
          const items: WebFetcherResultItem[] = combinedResults.map((r, idx) => {
            let host = '';
            try {
              host = new URL(r.url).hostname;
            } catch {
              host = r.domain || 'web';
            }
            const isOff = checkIsOfficialDomain(r.url, targetForMatch);
            let snippet = cleanWebFetcherSnippet(r.description, r.title);
            const rawDescClean = (r.description || '')
              .replace(/([a-z])([A-Z])/g, '$1 $2')
              .replace(/#{1,6}\s*/g, '')
              .replace(NAV_BOILERPLATE_REGEX, '')
              .replace(NAV_MENU_SEQUENCE_REGEX, '')
              .replace(/\s+/g, ' ')
              .trim();
            const titleClean = (r.title || host).replace(/#{1,6}\s*/g, '').replace(/\s+/g, ' ').trim();

            if (snippet.length < 40 || seenSnippets.has(snippet.toLowerCase())) {
              const titlePlusDesc =
                rawDescClean && !rawDescClean.toLowerCase().startsWith(titleClean.toLowerCase())
                  ? `${titleClean} — ${rawDescClean}`.slice(0, 140).trim()
                  : `${titleClean} (${r.url})`.slice(0, 140).trim();
              if (!seenSnippets.has(titlePlusDesc.toLowerCase()) && titlePlusDesc.length >= 40) {
                snippet = titlePlusDesc;
              } else if (rawDescClean && !seenSnippets.has(rawDescClean.slice(0, 140).toLowerCase())) {
                snippet = rawDescClean.slice(0, 140).trim();
              } else {
                snippet = `${titleClean} — ${r.url}`.slice(0, 140).trim();
              }
            }
            seenSnippets.add(snippet.toLowerCase());

            return {
              number: idx + 1,
              title: r.title || host,
              domain: host,
              url: r.url,
              snippet,
              isOfficial: isOff,
            };
          });

          setWebFetcherList(items);
          setWebFetcherOriginalRequest(message);
          console.log(`[Web Fetcher] list built: ${items.length} items`);

          const lines: string[] = [];
          lines.push(`Found ${items.length} website${items.length === 1 ? '' : 's'}:\n`);
          items.forEach((item) => {
            const badge = item.isOfficial ? ' **[Official]**' : '';
            lines.push(`${item.number}.${badge} [${item.title}](${item.url}) — \`${item.domain}\``);
            if (item.snippet) {
              lines.push(`   ${item.snippet}`);
            }
            lines.push('');
          });
          lines.push(`Send a number (1-${items.length}) to read that page.`);

          const listContent = lines.join('\n').trim();

          const assistantMessage: Message = {
            role: 'assistant',
            content: listContent,
            reasoning: [
              `[Web Fetcher Thinking]`,
              `• Action: Website Discovery & Ranking`,
              `• User Request: "${message}"`,
              `• Cleaned Search Query: "${cleanedQuery}"${cleanedName ? ` (Target Entity: "${cleanedName}")` : ''}`,
              `• Search Source: ${sourceLabel} (${rawResults.length} raw results → ${validResults.length} valid HTTPS pages)`,
              `• Ranking & Filtering: ${officialResults.length} official domain match(es), ${standardResults.length} standard result(s); cleaned navigation boilerplate from snippets.`,
            ].join('\n'),
            tool: 'webfetcher',
            sources: items.map((i) => ({ title: i.title, url: i.url, domain: i.domain })),
            searchedWeb: true,
          };

          setMessages((current) => [...current, assistantMessage]);
          const updatedConversation = [...messages, userMessage, assistantMessage];
          const newMemory = buildLocalMemory(updatedConversation);
          if (newMemory) setSmartMemory(newMemory);
          setLoading(false);
          setSpecialistProgress(0);
          setSpecialistPhase('');
          return;
        } else if (webFetcherPinnedPage) {
          // Case e: Follow-up question answered strictly from the pinned page text + last 4 chat messages
          const pinned = webFetcherPinnedPage;
          setSpecialistProgress(60);
          setSpecialistPhase(`Answering from pinned page (${getPinnedPageDomain(pinned.url)})...`);
          const currentLanguage = storage.getAssistantLanguage();
          const sessionProvider = storage.getProviderForSession(activeProviderId, activeModelId);

          const recentMessageSlice = messages
            .filter((m) => m.content && m.content.trim() && !(m as { isWelcome?: boolean }).isWelcome)
            .slice(-4);
          const recent4Messages = recentMessageSlice
            .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.trim().slice(0, 1200)}`)
            .join('\n\n');

          const followUpPrompt = `You are answering a follow-up question about a pinned webpage.
Use ONLY the pinned webpage text provided below (max 8,000 characters) and the last 4 chat messages to understand what the user is asking about.

Pinned Webpage Title: ${pinned.title}
Pinned Webpage URL: ${pinned.url}

Pinned Webpage Text:
${pinned.text.slice(0, 8000)}

Recent Conversation (last 4 messages):
${recent4Messages || '(none)'}

User Question: "${message}"

STRICT RULES:
1. Work out what "this", "it", "that", "the first one", etc. refers to from the Recent Conversation above.
2. Answer ONLY about that specific topic, using ONLY the Pinned Webpage Text above. Do NOT re-list everything on the page.
3. If the pinned page has little detail on that specific topic, say so in one sentence, and give what the page does say. If a link or URL for that topic exists in the Pinned Webpage Text, also output it on a new line at the end in this exact format:
[ARTICLE_LINK: https://...]
4. If the topic or answer is not on the pinned page at all, reply with ONLY this exact sentence:
I don't see that on the page.
5. If it is genuinely unclear what "this / it / that" refers to (for example, the last answer listed many items and it is not clear which one the user means), do NOT guess and do NOT re-list the page. Instead:
   - Ask ONE short question on the first line.
   - Then provide 3 to 5 of the most likely items on separate lines using this exact format:
[OPTION: Likely item 1]
[OPTION: Likely item 2]
[OPTION: Likely item 3]`;

          let finalAnswerText = '';
          let aiReasoning = '';
          let followUpOptions: string[] = [];
          let detectedArticleUrl: string | null = null;
          let domainSearchFallback: { domain: string; topic: string } | undefined = undefined;
          let hasLittleDetail = false;
          try {
            const aiRes = await Promise.race([
              api.aiChat(
                followUpPrompt,
                [],
                '',
                sessionProvider,
                false,
                { language: currentLanguage, skillsText: buildActiveSkillsText() }
              ),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('aiChat timeout')), 40000)
              ),
            ]);
            if (webFetcherCancelledRef.current) return;
            aiReasoning = aiRes.reasoning?.trim() || '';
            const rawAnswer = stripTierLabels(aiRes.answer).trim();
            const extractedOptions: string[] = [];
            const keptLines: string[] = [];
            let rawLinkCandidate: string | null = null;
            for (const line of rawAnswer.split('\n')) {
              const optMatch = line.trim().match(/^\[OPTION:\s*(.+?)\]$/i);
              const linkMatch = line.trim().match(/^\[ARTICLE_LINK:\s*(.+?)\]$/i);
              if (optMatch && optMatch[1]) {
                const label = optMatch[1].trim();
                if (label && extractedOptions.length < 5) {
                  extractedOptions.push(label);
                }
              } else if (linkMatch && linkMatch[1]) {
                rawLinkCandidate = linkMatch[1].trim();
              } else {
                keptLines.push(line);
              }
            }
            followUpOptions = extractedOptions.length >= 2 ? extractedOptions.slice(0, 5) : [];
            finalAnswerText = keptLines.join('\n').trim() || "I don't see that on the page.";

            hasLittleDetail =
              Boolean(rawLinkCandidate) ||
              /\b(little detail|very little detail|only mentions|briefly|only lists|headline|not much detail|limited detail|only says|does not provide (?:full|more|further) detail|doesn't provide (?:full|more|further) detail|only includes|no further details|short description)\b/i.test(
                finalAnswerText
              );
            if (hasLittleDetail && followUpOptions.length === 0) {
              const coreTopic = extractCoreTopicFromText(message, finalAnswerText, recent4Messages);
              const topicCandidates = [
                coreTopic,
                message,
                finalAnswerText,
              ].filter((s) => Boolean(s && s.trim()));

              detectedArticleUrl = resolveTopicLinkFromPage(
                rawLinkCandidate,
                pinned.links || [],
                pinned.text,
                pinned.url,
                topicCandidates
              );

              if (!detectedArticleUrl && coreTopic) {
                domainSearchFallback = {
                  domain: getPinnedPageDomain(pinned.url),
                  topic: coreTopic.slice(0, 100),
                };
              }
            }
          } catch {
            if (webFetcherCancelledRef.current) return;
            finalAnswerText = "I don't see that on the page.";
          }

          if (webFetcherCancelledRef.current) return;

          const detailSummary = hasLittleDetail
            ? detectedArticleUrl
              ? `Limited detail on main page; matched article link (${detectedArticleUrl})`
              : domainSearchFallback
              ? `Limited detail on main page; prepared domain search fallback (${domainSearchFallback.domain})`
              : 'Limited detail on main page'
            : followUpOptions.length > 0
            ? `Ambiguous reference detected; generated ${followUpOptions.length} clarification options`
            : 'Answered directly from pinned page content';

          const reasoningTrace = [
            `[Web Fetcher Thinking]`,
            `• Action: Pinned Page Follow-Up Analysis`,
            `• Pinned Page: ${pinned.title} (${pinned.url})`,
            `• Context Window: ${Math.min(8000, pinned.text.length)} chars of pinned page text + last ${recentMessageSlice.length} chat message(s)`,
            `• Question: "${message}"`,
            `• Resolution: ${detailSummary}`,
            aiReasoning ? `\n[Model Reasoning]\n${aiReasoning}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          const assistantMessage: Message = {
            role: 'assistant',
            content: finalAnswerText,
            reasoning: reasoningTrace,
            tool: 'webfetcher',
            webFetcherOptions: followUpOptions.length > 0 ? followUpOptions : undefined,
            webFetcherArticleRef: detectedArticleUrl
              ? { url: detectedArticleUrl, question: message }
              : undefined,
            webFetcherDomainSearchRef: !detectedArticleUrl ? domainSearchFallback : undefined,
          };

          setMessages((current) => [...current, assistantMessage]);
          setLoading(false);
          setSpecialistProgress(0);
          setSpecialistPhase('');
          return;
        } else {
          // Case d: Unrecognized message when Web Fetcher is ON and no page is pinned
          const assistantMessage: Message = {
            role: 'assistant',
            content: 'Web Fetcher is ON. Send a URL, ask for a website (for example: list claude official web), or send a number from the list.',
            tool: 'webfetcher',
          };
          setMessages((current) => [...current, assistantMessage]);
          setLoading(false);
          return;
        }
      }
    }

    // 2. Check Wikimedia mode
    if (wikimediaEnabled) {
      const cleanTopic = cleanWikimediaQuery(message);
      setSpecialistProgress(20);
      setSpecialistPhase(`Fetching Wikimedia Commons images for "${cleanTopic}"...`);

      try {
        setSpecialistProgress(50);
        const rawResults = await searchWikimediaCommons(cleanTopic, 5);
        setSpecialistProgress(85);

        // Filter for real photo/bitmap images only (skip SVG, PDF, audio, video)
        const photoImages = (rawResults || []).filter(isRealBitmapImage).slice(0, 5);

        if (photoImages.length === 0) {
          const assistantMessage: Message = {
            role: 'assistant',
            content: `No Wikimedia images found for '${cleanTopic}'. Try a different word.`,
            tool: 'none',
          };
          setMessages((current) => [...current, assistantMessage]);
        } else {
          const assistantMessage: Message = {
            role: 'assistant',
            content: `Retrieved ${photoImages.length} real photo${photoImages.length === 1 ? '' : 's'} from Wikimedia Commons for **${cleanTopic}**:`,
            tool: 'wikimedia',
            wikimediaItems: photoImages,
            wikimediaTopic: cleanTopic,
          };
          setMessages((current) => {
            const newIdx = current.length;
            triggerAutoSpeakOnAnswer(assistantMessage.content, newIdx);
            return [...current, assistantMessage];
          });
          if (voiceAiEnabled || voiceAiEnabledRef.current) {
            speakWithVoiceAi(assistantMessage.content);
          }

          const updatedConversation = [
            ...messages,
            userMessage,
            assistantMessage,
          ];
          const newMemory = buildLocalMemory(updatedConversation);
          if (newMemory) {
            setSmartMemory(newMemory);
          }
        }
      } catch (wErr) {
        console.error('[AI Assistant] Wikimedia search failed:', wErr);
        const assistantMessage: Message = {
          role: 'assistant',
          content: `Unable to retrieve Wikimedia images for '${cleanTopic}' right now. Please verify your connection and try again.`,
          tool: 'none',
        };
        setMessages((current) => [...current, assistantMessage]);
      } finally {
        setLoading(false);
        setSpecialistProgress(0);
        setSpecialistPhase('');
      }
      return;
    }

    // 2.5 Check Scholar mode (or selected by Auto Router)
    if (effectiveScholar) {
      setSpecialistProgress(20);
      setSpecialistPhase(
        autoRouteDecision
          ? 'Auto Router → Scholar · Searching academic research papers...'
          : 'Searching academic research papers via Scholar API...',
      );

      let fetchedPapers: ScholarPaperItem[] = [];

      try {
        setSpecialistProgress(40);
        const searchRes = await api.searchScholar(message);
        setSpecialistProgress(65);

        if (!searchRes.ok) {
          const errText = searchRes.error || 'Scholar API search failed.';
          if (errText.includes('Settings > API Catalog')) {
            const assistantMessage: Message = {
              role: 'assistant',
              content: `⚠️ **Scholar API Key Required**\n\n${errText}`,
              tool: 'scholar',
            };
            setMessages((current) => [...current, assistantMessage]);
            setLoading(false);
            setSpecialistProgress(0);
            setSpecialistPhase('');
            return;
          }
          triggerSettingsToast(`Scholar API: ${errText}`);
        } else {
          fetchedPapers = (searchRes.papers || []).map((p) => ({
            title: p.title,
            authors: p.authors || [],
            year: p.year,
            journal: p.journal,
            citationCount: p.cited_by_count ?? 0,
            link: p.link,
            abstract: p.abstract,
            provider: p.provider,
          }));

          if (searchRes.warnings && searchRes.warnings.length > 0) {
            triggerSettingsToast(searchRes.warnings.join('; '));
          }
        }
      } catch (sErr: unknown) {
        console.warn('[AI Assistant] Scholar search error:', sErr);
        triggerSettingsToast('Scholar API search timed out or failed. Answering normally.');
      }

      setSpecialistProgress(80);
      setSpecialistPhase(
        fetchedPapers.length > 0
          ? `Synthesizing answer from ${fetchedPapers.length} academic paper${fetchedPapers.length === 1 ? '' : 's'}...`
          : 'Synthesizing response...',
      );

      // Prompt for the model in Scholar mode
      let promptToSend = message;
      if (fetchedPapers.length > 0) {
        const numberedSources = fetchedPapers
          .map((p, idx) => {
            const first3Authors = p.authors.slice(0, 3);
            const authorsStr = first3Authors.length > 0 ? first3Authors.join(', ') : 'Unknown Authors';
            const yearStr = p.year ? `(${p.year})` : '';
            const journalStr = p.journal ? `Source: ${p.journal}` : '';
            const citedStr = `Cited by: ${p.citationCount}`;
            const linkStr = p.link ? `Link: ${p.link}` : '';
            let rawAbstract = (p.abstract || '').trim();
            if (rawAbstract.length > 350) {
              rawAbstract = rawAbstract.slice(0, 350) + '...';
            }
            const abstractStr = rawAbstract ? `Abstract: ${rawAbstract}` : '';
            return `[${idx + 1}] "${p.title}" - ${authorsStr} ${yearStr}. ${journalStr}. ${citedStr}. ${linkStr}\n${abstractStr}`.trim();
          })
          .join('\n\n');

        promptToSend = `${message}\n\nAcademic Papers:\n${numberedSources}\n\nWrite a detailed, well-organized answer using ONLY these papers for factual claims. Use this structure:\n1. Short overview (2-3 sentences).\n2. Key findings: explain each important idea in 2-4 sentences, with citations like [1], [3].\n3. How the papers agree or disagree, and what they measured or used (data, methods, numbers) when the abstracts say it.\n4. Open questions or limits of these papers.\n5. A final line: 'Sources used: [1], [2] ...'.\nCite every factual sentence. If the papers do not answer part of the question, say clearly what is missing. Do not invent papers, authors, numbers, or facts that are not in the papers. Write in simple, clear language.`;
      }

      try {
        if (abortController.signal.aborted || activeRequestIdRef.current !== requestId) {
          return;
        }
        const currentPermanentMemories = storage.getPermanentMemories();
        const currentLanguage = storage.getAssistantLanguage();
        const sessionProvider = storage.getProviderForSession(overrideProviderId, overrideModelId);

        const response = await api.aiChat(
          promptToSend,
          historyForRequest,
          effectiveSmartMemory,
          sessionProvider,
          false,
          {
            language: currentLanguage,
            permanentMemories: currentPermanentMemories,
            image: fileToSend?.type === 'image' ? fileToSend.dataUrl : undefined,
            scholarMode: true,
            skillsText: buildActiveSkillsText(),
            signal: abortController.signal,
          },
        );

        if (abortController.signal.aborted || activeRequestIdRef.current !== requestId) {
          return;
        }

        const assistantMessage: Message = {
          role: 'assistant',
          content: stripTierLabels(response.answer),
          reasoning: response.reasoning,
          tool: 'scholar',
          scholarPapers: fetchedPapers.length > 0 ? fetchedPapers : undefined,
          autoRouted: autoRouteDecision,
        };

        setMessages((current) => {
          const newIdx = current.length;
          triggerAutoSpeakOnAnswer(response.answer, newIdx);
          return [...current, assistantMessage];
        });

        if (voiceAiEnabled || voiceAiEnabledRef.current) {
          speakWithVoiceAi(response.answer);
        }

        const updatedConversation = [
          ...baseMessages,
          userMessage,
          assistantMessage,
        ];
        const newMemory = buildLocalMemory(updatedConversation);
        if (newMemory) {
          setSmartMemory(newMemory);
        }
      } catch (chatErr: unknown) {
        const isAborted =
          abortController.signal.aborted ||
          activeRequestIdRef.current !== requestId ||
          (chatErr instanceof DOMException && chatErr.name === 'AbortError') ||
          (chatErr instanceof Error && chatErr.name === 'AbortError');
        if (!isAborted) {
          setError(chatErr instanceof Error ? chatErr.message : 'Scholar assistant failed to generate answer.');
        }
      } finally {
        if (activeRequestIdRef.current === requestId) {
          activeRequestAbortRef.current = null;
          setLoading(false);
          setSpecialistProgress(0);
          setSpecialistPhase('');
        }
      }
      return;
    }

    // 3. Check New Agent, Coder, Architect, Data Analysis modes (or selected by Auto Router)
    const isNewAgentSlash = /^\/(?:newagent|new_agent)(?:\s+|$)/i.test(message.trim());
    const isOtherSpecialistActive =
      newAgentEnabled ||
      isNewAgentSlash ||
      effectiveCoder ||
      effectiveArchitect ||
      effectiveDataAnalysis;

    if (isOtherSpecialistActive) {
      let docGroundingCitations: DocumentCitation[] = [];
      let groundedBaseMessage = message;
      if (knowledgeBaseEnabled || parsedMentions.wantsDoc) {
        setSpecialistProgress(8);
        setSpecialistPhase('Searching Document Library for grounded context...');
        const grounding = await retrieveDocumentGrounding(message, {
          specificDocQueries: parsedMentions.specificDocQueries,
          explicitMention: parsedMentions.wantsDoc,
          topK: 5,
        });
        if (grounding.notice) triggerSettingsToast(grounding.notice);
        if (grounding.citations.length > 0) {
          docGroundingCitations = grounding.citations;
          groundedBaseMessage = `${grounding.contextPrompt}\n\nUSER REQUEST:\n${message}`;
        }
      }

      let effectiveMessage = groundedBaseMessage;
      let effectiveTool: Message['tool'] = 'agent';

      if (newAgentEnabled || isNewAgentSlash) {
        effectiveMessage = isNewAgentSlash ? groundedBaseMessage : `/newagent ${groundedBaseMessage}`;
        effectiveTool = 'agent';
      } else if (effectiveCoder) {
        const isAutoRoutedCoder = !coderEnabled && autoRouteDecision?.target === 'coder';
        const explicitOnlineCoderCmd = /^\/codeonline(?:\s+|$)/i.test(groundedBaseMessage.trim());
        const explicitOfflineCoderCmd = /^\/code(?:\s+|$)/i.test(groundedBaseMessage.trim());
        const wantsCoderWebSearch =
          explicitOnlineCoderCmd ||
          webSearchEnabled ||
          parsedMentions.wantsWeb ||
          needsUpToDateCodingDocs(message) ||
          (!isAutoRoutedCoder && !explicitOfflineCoderCmd);

        if (wantsCoderWebSearch) {
          effectiveMessage = explicitOnlineCoderCmd
            ? groundedBaseMessage
            : `/codeonline ${groundedBaseMessage.replace(/^\/code\s*/i, '')}`;
        } else {
          effectiveMessage = explicitOfflineCoderCmd
            ? groundedBaseMessage
            : `/code ${groundedBaseMessage}`;
        }
        effectiveTool = 'coder';
      } else {
        effectiveTool = effectiveArchitect ? 'architect' : 'dataAnalyst';
      }

      setSpecialistProgress(10);
      setSpecialistPhase(
        newAgentEnabled || isNewAgentSlash
          ? 'Initializing Dynamic Agent pipeline (Planner analyzing domain & formulating 3 specialists)...'
          : effectiveMessage.startsWith('/codeonline')
          ? autoRouteDecision
            ? 'Auto Router → Coder + Canvas · Searching latest docs & building code...'
            : 'Initializing Coder agent (Planner & Researcher formulating technical blueprint)...'
          : effectiveMessage.startsWith('/code')
          ? autoRouteDecision
            ? 'Auto Router → Coder + Canvas · Synthesizing code directly (no web search)...'
            : 'Initializing Coder agent (Planner formulating code blueprint)...'
          : effectiveArchitect && effectiveDataAnalysis
          ? 'Initializing Architect & Data Analysis pipeline...'
          : effectiveArchitect
          ? 'Initializing Architect agent (Planner formulating blueprint strategy)...'
          : 'Initializing Data Analysis agent (Planner formulating metrics strategy)...'
      );

      try {
        const jarvisConfig = storage.getJarvisConfig();
        let userTz = '';
        try {
          userTz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        } catch {
          userTz = 'Europe/London';
        }

        const result = await runJarvisPipeline(
          effectiveMessage,
          jarvisConfig,
          false, // deepResearch = false
          effectiveArchitect,
          effectiveDataAnalysis,
          false, // imageMode
          (step: JarvisExecutionStep) => {
            if (abortController.signal.aborted || activeRequestIdRef.current !== requestId) return;
            let pct = 15;
            let label = `${step.name || 'Agent'}: ${step.status === 'running' ? 'Processing...' : 'Completed'}`;

            if (step.agentId === 'planner') {
              pct = step.status === 'completed' ? 30 : 20;
              label = step.status === 'completed' ? 'Planner finalized system strategy' : 'Planner analyzing system architecture & parameters...';
            } else if (step.agentId === 'researcher') {
              pct = step.status === 'completed' ? 55 : 35;
              label = step.status === 'completed' ? 'Researcher compiled technical docs' : 'Researcher gathering live documentation...';
            } else if (step.agentId === 'coder') {
              pct = step.status === 'completed' ? 85 : 55;
              label = step.status === 'completed' ? 'Coder synthesized technical structures' : 'Coder formulating technical specifications...';
            } else if (step.agentId === 'architect') {
              pct = step.status === 'completed' ? 85 : 55;
              label = step.status === 'completed' ? 'Architect rendered SVG blueprint' : 'Architect generating interactive vector system blueprint...';
            } else if (step.agentId === 'dataAnalyst') {
              pct = step.status === 'completed' ? 85 : 55;
              label = step.status === 'completed' ? 'Data Analyst extracted metrics' : 'Data Analyst structuring data points & chart series...';
            } else if (step.agentId?.startsWith('specialist_') || step.agentId === 'dynamicSpecialist') {
              pct = step.status === 'completed' ? 85 : 60;
              label = `${step.name || 'Specialist'}: ${step.status === 'completed' ? 'Analysis complete' : 'Deliberating & analyzing domain context...'}`;
            } else if (step.agentId === 'finalSynthesizer') {
              pct = step.status === 'completed' ? 100 : 92;
              label = step.status === 'completed' ? 'Synthesis complete' : 'Final Synthesizer assembling complete response...';
            }

            setSpecialistProgress((prev) => Math.max(prev, pct));
            setSpecialistPhase(label);
          },
          userTz,
          undefined,
          undefined,
          undefined,
          buildActiveSkillsText(),
          abortController.signal,
        );

        if (abortController.signal.aborted || activeRequestIdRef.current !== requestId) {
          return;
        }

        const assistantMessage: Message = {
          role: 'assistant',
          content: stripTierLabels(result.answer),
          tool: effectiveTool,
          sources: result.sources && result.sources.length > 0 ? result.sources : undefined,
          searchedWeb: Boolean(result.sources && result.sources.length > 0),
          diagramSvg: result.diagramSvg,
          chartData: result.chartData,
          autoRouted: autoRouteDecision,
          docCitations: docGroundingCitations.length > 0 ? docGroundingCitations : undefined,
        };

        setMessages((current) => {
          const newIdx = current.length;
          triggerAutoSpeakOnAnswer(assistantMessage.content, newIdx);
          return [...current, assistantMessage];
        });
        if (voiceAiEnabled || voiceAiEnabledRef.current) {
          speakWithVoiceAi(assistantMessage.content);
        }

        const updatedConversation = [
          ...baseMessages,
          userMessage,
          assistantMessage,
        ];
        const newMemory = buildLocalMemory(updatedConversation);
        if (newMemory) {
          setSmartMemory(newMemory);
        }
      } catch (agentErr) {
        if (
          abortController.signal.aborted ||
          activeRequestIdRef.current !== requestId ||
          (agentErr instanceof Error && agentErr.name === 'AbortError')
        ) {
          return;
        }
        const errDetail =
          agentErr instanceof Error
            ? agentErr.message
            : 'Specialist agent execution encountered an issue.';
        const assistantMessage: Message = {
          role: 'assistant',
          content: `Specialist agent execution failed: ${errDetail}\n\nPlease check your configured AI providers in Settings.`,
          tool: 'none',
        };
        setMessages((current) => [...current, assistantMessage]);
        setError(errDetail);
      } finally {
        if (activeRequestIdRef.current === requestId) {
          activeRequestAbortRef.current = null;
          setLoading(false);
          setSpecialistProgress(0);
          setSpecialistPhase('');
        }
      }
      return;
    }

    const isWebSearchForced =
      regen?.specialist === 'general'
        ? false
        : regen?.specialist === 'search' ||
          webSearchEnabled ||
          parsedMentions.wantsWeb ||
          autoRouteDecision?.target === 'search';

    try {
      const currentLanguage = storage.getAssistantLanguage();
      const currentPermanentMemories = storage.getPermanentMemories();

      let tutorSessionForTurn: TutorSession | null = null;
      if (tutorEnabled) {
        const base =
          tutorSessionsRef.current[activeSessionId] ??
          createTutorSession(activeSessionId, message, tutorLevel, tutorGoal);
        tutorSessionForTurn = { ...base, updatedAt: Date.now() };
        persistTutorSession(tutorSessionForTurn);
      }

      let interviewSessionForTurn: InterviewSession | null = null;
      if (interviewEnabled) {
        const existingInterview = interviewSessionsRef.current[activeSessionId];
        const skipAdvance = interviewSkipNextAdvanceRef.current;
        interviewSkipNextAdvanceRef.current = false;

        if (!existingInterview) {
          interviewSessionForTurn = inferInterviewSessionFromMessage(
            activeSessionId,
            message,
            interviewTrack,
            interviewType,
            interviewCount,
          );
        } else if (skipAdvance) {
          interviewSessionForTurn = { ...existingInterview, updatedAt: Date.now() };
        } else {
          interviewSessionForTurn = advanceInterviewSessionForTurn(existingInterview, message, false);
        }
        persistInterviewSession(interviewSessionForTurn);
      }

      const isCustomSearchActive = webApiMode === 'custom' && Boolean(customSearchKey.trim() && customSearchUrl.trim());
      const customKeyPayload = isCustomSearchActive ? customSearchKey.trim() : undefined;
      const customUrlPayload = isCustomSearchActive ? customSearchUrl.trim() : undefined;

      // Document Library (@doc / Knowledge Base) Grounding
      let docGroundingCitations: DocumentCitation[] = [];
      let effectiveTurnMessage = message;
      if (knowledgeBaseEnabled || parsedMentions.wantsDoc) {
        setSpecialistProgress(25);
        setSpecialistPhase('Searching Document Library for grounded context...');
        const grounding = await retrieveDocumentGrounding(message, {
          specificDocQueries: parsedMentions.specificDocQueries,
          explicitMention: parsedMentions.wantsDoc,
          topK: 5,
        });
        if (grounding.notice) {
          triggerSettingsToast(grounding.notice);
        }
        if (grounding.citations.length > 0) {
          docGroundingCitations = grounding.citations;
          effectiveTurnMessage = `${grounding.contextPrompt}\n\nUSER QUESTION:\n${effectiveTurnMessage}`;
        }
        setSpecialistProgress(55);
        setSpecialistPhase(
          grounding.citations.length > 0
            ? `Grounded in ${grounding.matchedDocNames.length} document${grounding.matchedDocNames.length === 1 ? '' : 's'} · Generating answer...`
            : 'Generating answer...',
        );
      } else if (autoRouteDecision) {
        setSpecialistProgress(35);
        setSpecialistPhase(`Auto Router → ${autoRouteDecision.label}...`);
      }

      if (fileToSend?.type === 'document' && fileToSend.content) {
        effectiveTurnMessage = formatPromptWithAttachments(effectiveTurnMessage, [
          {
            id: `doc-${Date.now()}`,
            name: fileToSend.name,
            size: fileToSend.size,
            type: 'text/plain',
            extension: fileToSend.extension || 'txt',
            content: fileToSend.content,
          },
        ]);
      }

      // Build explicit @skill and @memory directives for this turn
      const extraSkillBlocks: string[] = [];
      if (parsedMentions.wantsSkill) {
        if (parsedMentions.specificSkillQueries.length > 0) {
          for (const sq of parsedMentions.specificSkillQueries) {
            const match = savedSkills.find(
              (s) => s.name.toLowerCase() === sq.toLowerCase() || s.name.toLowerCase().includes(sq.toLowerCase()),
            );
            if (match && !match.enabled) {
              extraSkillBlocks.push(`### Explicit Skill: ${match.name}\n${match.text}`);
            }
          }
        } else if (savedSkills.length > 0 && savedSkills.every((s) => !s.enabled)) {
          // If user typed @skill but none are enabled globally, inject the first saved skill
          extraSkillBlocks.push(`### Explicit Skill: ${savedSkills[0].name}\n${savedSkills[0].text}`);
        }
      }
      if (parsedMentions.wantsMemory && (currentPermanentMemories.length > 0 || effectiveSmartMemory.trim())) {
        extraSkillBlocks.push(
          'EXPLICIT MEMORY FOCUS: The user explicitly invoked @memory. Prioritize and reference relevant facts from their Permanent Memories and session Smart Memory directly in your answer.',
        );
      }

      const sessionProvider = storage.getProviderForSession(overrideProviderId, overrideModelId);

      const response = await api.aiChat(
        effectiveTurnMessage,
        historyForRequest,
        effectiveSmartMemory,
        sessionProvider,
        tutorEnabled || interviewEnabled ? false : isWebSearchForced,
        {
          language: currentLanguage,
          permanentMemories: currentPermanentMemories,
          customSearchApiKey: customKeyPayload,
          customSearchApiUrl: customUrlPayload,
          extendedSearch: webSearchExtendedEnabled,
          searchMaxResults: webSearchExtendedEnabled ? 20 : 10,
          image: fileToSend?.type === 'image' ? fileToSend.dataUrl : undefined,
          signal: abortController.signal,
          skillsText: [
            buildActiveSkillsText(),
            ...extraSkillBlocks,
            tutorSessionForTurn ? buildTutorDirective(tutorSessionForTurn) : '',
            interviewSessionForTurn ? buildInterviewDirective(interviewSessionForTurn) : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
      );

      if (abortController.signal.aborted || activeRequestIdRef.current !== requestId) {
        return;
      }

      const usedWebSearch =
        !tutorEnabled &&
        !interviewEnabled &&
        !automationEnabled &&
        (isWebSearchForced ||
          response.tool === 'search' ||
          Boolean(response.sources && response.sources.length > 0));

      const assistantMessage: Message = {
        role: 'assistant',
        content: stripTierLabels(response.answer),
        reasoning: response.reasoning,
        tool: tutorSessionForTurn
          ? 'tutor'
          : interviewSessionForTurn
          ? 'interview'
          : response.tool,
        sources: response.sources,
        weather: response.weather,
        searchedWeb: usedWebSearch,
        searchSource: response.searchSource,
        searchNotice: response.searchNotice,
        autoRouted: autoRouteDecision,
        docCitations: docGroundingCitations.length > 0 ? docGroundingCitations : undefined,
      };

      setMessages((current) => {
        const newIdx = current.length;
        triggerAutoSpeakOnAnswer(response.answer, newIdx);
        return [...current, assistantMessage];
      });
      if (voiceAiEnabled || voiceAiEnabledRef.current) {
        speakWithVoiceAi(response.answer);
      }

      const updatedConversation = [
        ...baseMessages,
        userMessage,
        assistantMessage,
      ];

      const newMemory = buildLocalMemory(updatedConversation);

      if (newMemory) {
        setSmartMemory(newMemory);
      }
    } catch (err) {
      if (
        abortController.signal.aborted ||
        activeRequestIdRef.current !== requestId ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'NEXUS AI is temporarily unavailable.',
      );
    } finally {
      if (activeRequestIdRef.current === requestId) {
        activeRequestAbortRef.current = null;
        setLoading(false);
        setSpecialistProgress(0);
        setSpecialistPhase('');
      }
    }
  };

  const newChat = () => {
    setMessages([welcomeMessage]);
    setWebFetcherList([]);
    setWebFetcherOriginalRequest('');
    setWebFetcherPinnedPage(null);
    setWebFetcherOriginalPage(null);
    setAttachedFile(null);
    setAttachmentError(null);
    setInput('');
    setPaletteTrigger(null);
    setPaletteSelectedIndex(0);
    paletteButtonInsertRef.current = null;
    setExpandedSources({});
    setCustomFollowUpsMap({});
    setDismissedFollowUpsMap({});
    setTelegramSendState({});
    setDocSaveState({});
    setEditingUserMsgIndex(null);
    setTransformingMsgIndex(null);
    setError('');
    setShowClearConfirm(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const resetWorkingChat = () => {
    const newId = generateSessionId();
    activeSessionIdRef.current = newId;
    setActiveSessionId(newId);
    saveActiveSessionId(newId);
    setActiveProviderId('existing');
    setActiveModelId('');
    setSmartMemoryMaxLength(storage.getSmartMemoryMaxLength());
    manualMemoryEditedRef.current = false;
    setSmartMemory('');
    setMemoryDraft('');
    setMemoryEditorOpen(false);
    newChat();
    try {
      localStorage.removeItem(CHAT_KEY);
      localStorage.removeItem(MEMORY_KEY);
    } catch {
      // Ignore
    }
  };

  const persistTutorSession = (session: TutorSession) => {
    const next = capTutorSessions({
      ...tutorSessionsRef.current,
      [session.sessionId]: session,
    });
    tutorSessionsRef.current = next;
    storage.saveTutorSessions(next);
    setTutorSessions(next);
  };

  const removeTutorSession = (sessionId: string) => {
    const next = { ...tutorSessionsRef.current };
    delete next[sessionId];
    tutorSessionsRef.current = next;
    storage.saveTutorSessions(next);
    setTutorSessions(next);
  };

  const startTutorSession = () => {
    const topic = tutorTopicDraft.trim();
    if (!topic || loading) return;
    const session = createTutorSession(activeSessionId, topic, tutorLevel, tutorGoal);
    persistTutorSession(session);
    setTutorTopicDraft('');
    playTapSound();
    sendMessage(buildTutorKickoff(session));
  };

  const handleTutorQuickAction = (action: TutorQuickAction) => {
    if (!activeTutorSession || loading) return;
    const nextStage = getTutorStageForAction(action);
    const session: TutorSession = {
      ...activeTutorSession,
      stage: nextStage ?? activeTutorSession.stage,
      updatedAt: Date.now(),
    };
    persistTutorSession(session);
    playTapSound();
    sendMessage(buildTutorQuickPrompt(action, session));
  };

  const handleTutorNewTopic = () => {
    if (activeTutorSession) {
      removeTutorSession(activeTutorSession.sessionId);
    }
    setTutorTopicDraft('');
    setTutorLevel(activeTutorSession?.level ?? 'intermediate');
    setTutorGoal(activeTutorSession?.goal ?? 'learn');
    playTapSound();
  };

  const persistInterviewSession = (session: InterviewSession) => {
    const next = capInterviewSessions({
      ...interviewSessionsRef.current,
      [session.sessionId]: session,
    });
    interviewSessionsRef.current = next;
    storage.saveInterviewSessions(next);
    setInterviewSessions(next);
  };

  const removeInterviewSession = (sessionId: string) => {
    const next = { ...interviewSessionsRef.current };
    delete next[sessionId];
    interviewSessionsRef.current = next;
    storage.saveInterviewSessions(next);
    setInterviewSessions(next);
  };

  const startInterviewSession = () => {
    const subject = interviewSubjectDraft.trim();
    if (!subject || loading) return;
    const session = createInterviewSession(
      activeSessionId,
      interviewTrack,
      subject,
      interviewType,
      interviewCount,
    );
    persistInterviewSession(session);
    setInterviewSubjectDraft('');
    interviewSkipNextAdvanceRef.current = true;
    playTapSound();
    sendMessage(buildInterviewKickoff(session));
  };

  const handleInterviewQuickAction = (action: InterviewQuickAction) => {
    if (!activeInterviewSession || loading) return;
    if (action === 'scorecard' || action === 'execute') {
      const updated: InterviewSession = {
        ...activeInterviewSession,
        phase: 'summary',
        currentQuestion: activeInterviewSession.totalQuestions,
        updatedAt: Date.now(),
      };
      persistInterviewSession(updated);
      interviewSkipNextAdvanceRef.current = true;
      playTapSound();
      sendMessage(buildInterviewQuickPrompt(action, updated));
      return;
    }

    if (action === 'followup' || action === 'hint' || action === 'constraint') {
      interviewSkipNextAdvanceRef.current = true;
    }
    playTapSound();
    sendMessage(buildInterviewQuickPrompt(action, activeInterviewSession));
  };

  const handleInterviewReset = () => {
    if (activeInterviewSession) {
      removeInterviewSession(activeInterviewSession.sessionId);
      setInterviewTrack(activeInterviewSession.track);
      setInterviewType(activeInterviewSession.interviewType);
      setInterviewCount(activeInterviewSession.totalQuestions);
    }
    setInterviewSubjectDraft('');
    playTapSound();
  };

  const handleNewChatClick = () => {
    playTapSound();
    archiveCurrentSession(messages, smartMemory, activeSessionId, smartMemoryMaxLength, activeProviderId, activeModelId);
    resetWorkingChat();
    setSessions(loadChatSessions());
  };

  const handleSelectSession = (session: ArchivedChatSession) => {
    playTapSound();
    // 1. Archive current conversation and its separate scratchpad memory using current activeSessionId & max length
    archiveCurrentSession(messages, smartMemory, activeSessionId, smartMemoryMaxLength, activeProviderId, activeModelId);

    // 2. Track the newly active session ID
    activeSessionIdRef.current = session.id;
    setActiveSessionId(session.id);
    saveActiveSessionId(session.id);

    // 3. Load the selected session's messages
    setMessages(session.messages);
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify({ id: session.id, messages: session.messages }));
    } catch {
      // Ignore
    }

    // 4. Load the selected session's custom memory limit if configured
    const sessionMaxLen = session.smartMemoryMaxLength || storage.getSmartMemoryMaxLength();
    setSmartMemoryMaxLength(sessionMaxLen);
    storage.setSmartMemoryMaxLength(sessionMaxLen);

    // 5. Load the selected session's separate scratchpad memory
    const sessionMemory = session.smartMemory || '';
    manualMemoryEditedRef.current = false;
    setSmartMemory(sessionMemory);
    setMemoryDraft(sessionMemory);
    try {
      if (sessionMemory) {
        localStorage.setItem(MEMORY_KEY, sessionMemory);
      } else {
        localStorage.removeItem(MEMORY_KEY);
      }
    } catch {
      // Ignore
    }

    // 6. Track session's custom AI Provider & Model in active session state (without modifying global settings)
    setActiveProviderId(session.providerId || 'existing');
    setActiveModelId(session.modelId || '');

    if (activeRequestAbortRef.current) {
      activeRequestIdRef.current += 1;
      try {
        activeRequestAbortRef.current.abort();
      } catch {
        // Ignore
      }
      activeRequestAbortRef.current = null;
      setLoading(false);
      setSpecialistProgress(0);
      setSpecialistPhase('');
    }
    setError('');
    setWebFetcherList([]);
    setWebFetcherOriginalRequest('');
    setWebFetcherPinnedPage(null);
    setWebFetcherOriginalPage(null);
    setAttachedFile(null);
    setAttachmentError(null);
    setExpandedSources({});
    setCustomFollowUpsMap({});
    setDismissedFollowUpsMap({});
    setTelegramSendState({});
    setDocSaveState({});
    setEditingUserMsgIndex(null);
    setTransformingMsgIndex(null);
    setSessions(loadChatSessions());
    setHistoryOpen(false);
    setBottomHistoryOpen(false);
    setDeletingSessionId(null);
  };

  // Handle OmniMemory deep-link query parameters (?session=, ?memoryPrompt=, ?openCanvas=)
  useEffect(() => {
    const sessionParam = searchParams.get('session');
    const memoryPromptParam = searchParams.get('memoryPrompt');
    const openCanvasParam = searchParams.get('openCanvas');

    if (!sessionParam && !memoryPromptParam && !openCanvasParam) return;

    const nextParams = new URLSearchParams(searchParams);

    if (sessionParam) {
      const targetSession = loadChatSessions().find((s) => s.id === sessionParam);
      if (targetSession && targetSession.id !== activeSessionIdRef.current) {
        handleSelectSession(targetSession);
      }
      nextParams.delete('session');
    }

    if (memoryPromptParam && memoryPromptParam.trim()) {
      setInput(memoryPromptParam.trim());
      nextParams.delete('memoryPrompt');
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          adjustTextareaHeight();
        }
      });
    }

    if (openCanvasParam) {
      setActiveCanvasArtifactId(openCanvasParam);
      setCanvasOpen(true);
      nextParams.delete('openCanvas');
    }

    setSearchParams(nextParams, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleConfirmDeleteSession = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    playTapSound();
    deleteChatSession(id);
    setSessions(loadChatSessions());
    setDeletingSessionId(null);

    // When the open chat is deleted, reset the working chat to a new empty chat.
    // Deleting a different chat must not touch the open one.
    if (activeSessionId === id) {
      resetWorkingChat();
    }
  };

  const handleCancelDeleteSession = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingSessionId(null);
  };

  const handleStartEditSession = (e: React.MouseEvent, session: ArchivedChatSession) => {
    e.stopPropagation();
    playTapSound();
    setDeletingSessionId(null);
    setEditingSessionId(session.id);
    setEditingSessionTitleDraft(session.title);
  };

  const handleSaveEditSession = (e?: React.MouseEvent | React.FormEvent, id?: string) => {
    if (e) e.stopPropagation();
    playTapSound();
    const targetId = id || editingSessionId;
    if (!targetId) return;
    const trimmed = editingSessionTitleDraft.trim();
    if (trimmed) {
      const currentSessions = loadChatSessions();
      const idx = currentSessions.findIndex((s) => s.id === targetId);
      if (idx !== -1) {
        currentSessions[idx] = {
          ...currentSessions[idx],
          title: trimmed.length > 60 ? trimmed.slice(0, 60) : trimmed,
          titleEdited: true,
          updatedAt: Date.now(),
        };
        saveChatSessions(currentSessions);
        setSessions(currentSessions);
      }
    }
    setEditingSessionId(null);
    setEditingSessionTitleDraft('');
  };

  const handleCancelEditSession = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingSessionId(null);
    setEditingSessionTitleDraft('');
  };

  const handleOpenSessionMemoryEditor = (e: React.MouseEvent, session: ArchivedChatSession) => {
    e.stopPropagation();
    playTapSound();
    setDeletingSessionId(null);
    setEditingSessionId(null);
    setSessionMemoryEditingTarget(session);
    setSessionMemoryDraft(session.smartMemory || '');
    setSessionMemoryDraftMaxLength(session.smartMemoryMaxLength || smartMemoryMaxLength || 2200);
  };

  const handleSessionMemoryDraftMaxLengthChange = (newVal: number) => {
    const clamped = Math.max(500, Math.min(15000, Math.round(newVal)));
    setSessionMemoryDraftMaxLength(clamped);
    setSessionMemoryDraft((prev) => (prev.length > clamped ? prev.slice(-clamped) : prev));
  };

  const handleSaveSessionMemory = () => {
    playTapSound();
    if (!sessionMemoryEditingTarget) return;
    const targetId = sessionMemoryEditingTarget.id;
    const clampedMax = Math.max(500, Math.min(15000, sessionMemoryDraftMaxLength));
    const cleaned = sessionMemoryDraft.trim().slice(-clampedMax);

    // Update in saved sessions list
    const currentSessions = loadChatSessions();
    const idx = currentSessions.findIndex((s) => s.id === targetId);
    if (idx !== -1) {
      currentSessions[idx] = {
        ...currentSessions[idx],
        smartMemory: cleaned,
        smartMemoryMaxLength: clampedMax,
        updatedAt: Date.now(),
      };
      saveChatSessions(currentSessions);
      setSessions(currentSessions);
    }

    // If this session is currently active, sync active state & storage
    if (activeSessionId === targetId) {
      setSmartMemory(cleaned);
      setMemoryDraft(cleaned);
      setSmartMemoryMaxLength(clampedMax);
      storage.setSmartMemoryMaxLength(clampedMax);
      try {
        if (cleaned) {
          localStorage.setItem(MEMORY_KEY, cleaned);
        } else {
          localStorage.removeItem(MEMORY_KEY);
        }
      } catch {
        // Ignore
      }
    }

    setSessionMemoryEditingTarget(null);
    setSessionMemoryDraft('');
  };

  const handleClearSessionMemory = () => {
    playTapSound();
    setSessionMemoryDraft('');
  };

  const handleCloseSessionMemoryEditor = () => {
    playTapSound();
    setSessionMemoryEditingTarget(null);
    setSessionMemoryDraft('');
  };

  const handleOpenSessionModelEditor = (e: React.MouseEvent, session: ArchivedChatSession) => {
    e.stopPropagation();
    playTapSound();
    setDeletingSessionId(null);
    setEditingSessionId(null);
    setSessionMemoryEditingTarget(null);
    setSessionModelEditingTarget(session);
    const currentProviderId = session.providerId || 'existing';
    const provider = configuredAIProviders.find((p) => p.id === currentProviderId);
    const defaultModel = provider ? getProviderModels(provider)[0]?.id || provider.model || '' : '';
    const currentModelId = session.modelId || defaultModel;
    setSessionModelProviderDraft(currentProviderId);
    setSessionModelIdDraft(currentModelId);
  };

  const handleSaveSessionModel = () => {
    playTapSound();
    if (!sessionModelEditingTarget) return;
    const targetId = sessionModelEditingTarget.id;

    let finalModel = sessionModelIdDraft.trim();
    if (!finalModel && sessionModelProviderDraft !== 'existing') {
      const provider = configuredAIProviders.find((p) => p.id === sessionModelProviderDraft);
      if (provider) {
        finalModel = getProviderModels(provider)[0]?.id || provider.model || '';
      }
    }

    const currentSessions = loadChatSessions();
    const idx = currentSessions.findIndex((s) => s.id === targetId);
    if (idx !== -1) {
      currentSessions[idx] = {
        ...currentSessions[idx],
        providerId: sessionModelProviderDraft,
        modelId: finalModel,
        updatedAt: Date.now(),
      };
      saveChatSessions(currentSessions);
      setSessions(currentSessions);
    }

    // If currently active session, sync active session provider/model in state (without modifying global settings)
    if (activeSessionId === targetId) {
      setActiveProviderId(sessionModelProviderDraft);
      setActiveModelId(finalModel);
    }

    setSessionModelEditingTarget(null);
  };

  const handleCloseSessionModelEditor = () => {
    playTapSound();
    setSessionModelEditingTarget(null);
  };

  const handleConfirmClearChat = () => {
    // Delete persisted image blobs from IndexedDB
    for (const msg of messages) {
      if (msg.image?.imageDataId) {
        deleteImageFromDb(msg.image.imageDataId).catch(() => {});
      }
    }

    if (activeSessionId) {
      deleteChatSession(activeSessionId);
      setSessions(loadChatSessions());
    }
    resetWorkingChat();
    setClearedToast(true);
    setTimeout(() => setClearedToast(false), 3000);
  };

  const openMemoryEditor = () => {
    setMemoryDraft(smartMemory);
    setMemoryEditorOpen(true);
  };

  const clearMemory = () => {
    manualMemoryEditedRef.current = false;
    setSmartMemory('');
    setMemoryDraft('');
    setMemoryEditorOpen(false);
    try {
      localStorage.removeItem(MEMORY_KEY);
    } catch {
      // Ignore
    }
  };

  const saveMemory = () => {
    const cleaned = memoryDraft.trim().slice(-smartMemoryMaxLength);
    manualMemoryEditedRef.current = Boolean(cleaned);
    setSmartMemory(cleaned);
    setMemoryDraft(cleaned);
    try {
      if (cleaned) {
        localStorage.setItem(MEMORY_KEY, cleaned);
      } else {
        localStorage.removeItem(MEMORY_KEY);
      }
    } catch {
      // Ignore
    }
    setMemoryEditorOpen(false);
  };

  const handleSmartMemoryMaxLengthChange = (newVal: number) => {
    const clamped = Math.max(500, Math.min(15000, Math.round(newVal)));
    setSmartMemoryMaxLength(clamped);
    storage.setSmartMemoryMaxLength(clamped);

    // If current smartMemory is longer than newly lowered max, trim to fit
    setSmartMemory((prevMem) => {
      if (prevMem && prevMem.length > clamped) {
        const trimmed = prevMem.slice(-clamped);
        try {
          localStorage.setItem(MEMORY_KEY, trimmed);
        } catch {
          // Ignore
        }
        return trimmed;
      }
      return prevMem;
    });

    // Also trim memoryDraft if open or stored
    setMemoryDraft((prevDraft) => {
      if (prevDraft && prevDraft.length > clamped) {
        return prevDraft.slice(-clamped);
      }
      return prevDraft;
    });
  };

  const handleThinkingEffortChange = (val: 'default' | 'medium' | 'high') => {
    playTapSound();
    setThinkingEffort(val);
    setAssistantThinkingEffort(val);
  };

  const renderHistoryDropdownContent = (onClose: () => void) => (
    <>
      <div className="p-3 border-b border-zinc-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <History size={14} className="text-cyan-400" />
          <span className="text-xs font-semibold text-zinc-100">Saved Chats</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-cyan-950/80 text-cyan-300 border border-cyan-500/30">
            {sessions.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {sessions.length > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                playTapSound();
                if (window.confirm('Delete all saved chat history?')) {
                  const wasSavedChatOpen = Boolean(activeSessionId && sessions.some((s) => s.id === activeSessionId));
                  saveChatSessions([]);
                  setSessions([]);
                  setDeletingSessionId(null);
                  if (wasSavedChatOpen) {
                    resetWorkingChat();
                  }
                }
              }}
              className="text-[11px] text-zinc-400 hover:text-red-400 hover:bg-red-500/10 px-2 py-1 rounded transition-colors flex items-center gap-1"
              title="Delete all saved chats"
            >
              <Trash2 size={12} />
              <span>Clear All</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              playTapSound();
              onClose();
            }}
            className="text-zinc-400 hover:text-zinc-200 p-1 rounded-md"
            title="Close"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/60 p-1.5 space-y-0.5">
        {sessions.length === 0 ? (
          <div className="p-6 text-center text-zinc-500 text-xs">
            <History size={24} className="mx-auto mb-2 opacity-40 text-zinc-400" />
            <p className="font-medium text-zinc-300">No saved chats yet</p>
            <p className="text-[11px] text-zinc-500 mt-1 leading-relaxed">
              Clicking "+ New Chat" will automatically archive your current conversation here.
            </p>
          </div>
        ) : (
          sessions.map((session) => {
            const isCurrent = session.id === activeSessionId;
            return (
              <div
                key={session.id}
                onClick={() => {
                  if (editingSessionId !== session.id) {
                    handleSelectSession(session);
                  }
                }}
                className={`p-2.5 rounded-lg cursor-pointer transition-all group flex items-center justify-between gap-2.5 ${
                  isCurrent
                    ? 'bg-cyan-950/30 hover:bg-cyan-950/45 border border-cyan-500/40 shadow-[0_0_12px_rgba(6,182,212,0.14)]'
                    : 'hover:bg-zinc-800/60 bg-transparent border border-transparent'
                }`}
              >
                {editingSessionId === session.id ? (
                  <div
                    className="flex-1 flex items-center gap-1.5 min-w-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      value={editingSessionTitleDraft}
                      onChange={(e) => setEditingSessionTitleDraft(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEditSession(undefined, session.id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          handleCancelEditSession();
                        }
                      }}
                      className="w-full px-2 py-1 text-xs rounded-md bg-zinc-800 border border-zinc-600 text-zinc-100 outline-none focus:border-cyan-400 font-medium"
                      autoFocus
                      maxLength={60}
                      placeholder="Session title..."
                    />
                    <button
                      type="button"
                      onClick={(e) => handleSaveEditSession(e, session.id)}
                      className="p-1 rounded bg-cyan-600/80 hover:bg-cyan-500 text-white shrink-0"
                      title="Save title"
                    >
                      <Check size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelEditSession}
                      className="p-1 rounded bg-zinc-700 hover:bg-zinc-600 text-zinc-300 shrink-0"
                      title="Cancel"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-xs truncate ${
                          isCurrent
                            ? 'text-cyan-300 font-semibold'
                            : 'text-zinc-200 font-medium group-hover:text-cyan-300'
                        }`}
                      >
                        {session.title}
                      </div>
                      <div className="text-[10.5px] text-zinc-500 mt-0.5 flex items-center gap-2 flex-wrap">
                        {isCurrent && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.8)] animate-pulse" />
                            Current
                          </span>
                        )}
                        <span>{formatRelativeTime(session.updatedAt)}</span>
                        <span>•</span>
                        <span>{session.messages.length} msg{session.messages.length === 1 ? '' : 's'}</span>
                        {Boolean(session.smartMemory?.trim()) && (
                          <>
                            <span>•</span>
                            <span className="text-cyan-400/90 inline-flex items-center gap-0.5 font-medium">
                              <Brain size={10} /> Memory
                            </span>
                          </>
                        )}
                        {Boolean(session.modelId || (session.providerId && session.providerId !== 'existing')) && (
                          <>
                            <span>•</span>
                            <span className="text-purple-400/90 inline-flex items-center gap-0.5 font-medium truncate max-w-[110px]" title={session.modelId || session.providerId}>
                              <Bot size={10} /> {session.modelId || session.providerId}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {deletingSessionId === session.id ? (
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={(e) => handleConfirmDeleteSession(e, session.id)}
                          className="text-[10px] font-medium px-2 py-1 bg-red-500/25 text-red-300 border border-red-500/50 rounded-md hover:bg-red-500/40 shadow-sm"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelDeleteSession}
                          className="text-[10px] px-1.5 py-1 text-zinc-400 hover:text-zinc-200"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={(e) => handleOpenSessionModelEditor(e, session)}
                          className={`p-1.5 rounded-md transition-all shrink-0 ${
                            session.providerId && session.providerId !== 'existing'
                              ? 'text-purple-400 hover:text-purple-300 hover:bg-purple-500/15'
                              : 'text-zinc-400 hover:text-purple-300 hover:bg-purple-500/15'
                          }`}
                          title={
                            session.modelId || (session.providerId && session.providerId !== 'existing')
                              ? `Model: ${session.modelId || session.providerId}`
                              : "Select AI Provider & Model for this session"
                          }
                          aria-label="Select session AI Model"
                        >
                          <Bot size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleOpenSessionMemoryEditor(e, session)}
                          className={`p-1.5 rounded-md transition-all shrink-0 ${
                            session.smartMemory?.trim()
                              ? 'text-cyan-400 hover:text-cyan-300 hover:bg-cyan-500/15'
                              : 'text-zinc-400 hover:text-cyan-300 hover:bg-cyan-500/15'
                          }`}
                          title={session.smartMemory?.trim() ? "Edit session Memory Scratchpad" : "Add Memory Scratchpad to this session"}
                          aria-label="Edit session memory"
                        >
                          <Brain size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleStartEditSession(e, session)}
                          className="p-1.5 text-zinc-400 hover:text-cyan-300 hover:bg-cyan-500/15 rounded-md transition-all shrink-0"
                          title="Rewrite session title"
                          aria-label="Rename session"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playTapSound();
                            setEditingSessionId(null);
                            setDeletingSessionId(session.id);
                          }}
                          className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-red-500/15 rounded-md transition-all shrink-0"
                          title="Delete this chat session"
                          aria-label="Delete chat session"
                        >
                          <Trash2 size={13.5} />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );

  const activeTurnProvider = storage.getProviderForSession(activeProviderId, activeModelId);
  const providerLabel = activeTurnProvider
    ? `${activeTurnProvider.name}${activeTurnProvider.model ? ` (${activeTurnProvider.model})` : ''}`
    : 'NEXUS Standard';

  const isOnlyWelcome =
    messages.length === 1 &&
    messages[0].role === 'assistant' &&
    messages[0].content === welcomeMessage.content;

  return (
    <div
      data-theme={theme}
      className={`min-h-screen flex flex-col font-sans -mx-4 sm:-mx-8 md:-mx-12 -my-8 px-4 sm:px-8 py-4 transition-colors duration-200 ${
        theme === 'classic'
          ? 'theme-classic bg-[#060b13] text-[#e2e8f0] relative bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#0c223c] via-[#081324] to-[#040810]'
          : theme === 'fulldark'
          ? 'theme-fulldark bg-black text-[#ececec]'
          : 'theme-minimal bg-[#111113] text-[#e3e3e7]'
      }`}
    >
      {/* Top anchor for reliable smooth scroll to top */}
      <div ref={chatTopRef} className="h-0 w-0 pointer-events-none -mt-4 opacity-0" aria-hidden="true" />

      {/* Top Navigation Header */}
      <header
        className={`max-w-4xl w-full mx-auto flex items-center justify-between pb-3 pt-1 transition-colors ${
          theme === 'classic'
            ? 'border-b border-cyan-500/25 bg-slate-900/40 backdrop-blur-md px-3 rounded-xl'
            : theme === 'fulldark'
            ? 'border-b border-[#212121] bg-black'
            : 'border-b border-zinc-800/80 bg-[#111113]'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <svg
              width="16"
              height="16"
              viewBox="0 0 18 18"
              className="shrink-0 overflow-visible"
              aria-hidden="true"
            >
              <circle
                cx="9"
                cy="9"
                r="7.2"
                fill="none"
                stroke="#00f0ff"
                strokeWidth="1.3"
                strokeDasharray="3.5 2"
                className="mc-orbit-cw"
              />
              <circle
                cx="9"
                cy="9"
                r="4.2"
                fill="none"
                stroke="#a855f7"
                strokeWidth="1"
                strokeDasharray="2 2"
                className="mc-orbit-ccw"
              />
              <circle cx="9" cy="9" r="2.2" fill="#ec4899" />
            </svg>
            <span className="text-sm font-extrabold tracking-tight px-headline-aurora">
              NEXUS AI
            </span>
            {responseLanguage && (
              <span className="hidden md:inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-full bg-zinc-800/90 text-zinc-300 border border-zinc-700/60">
                <Languages size={10} className="text-cyan-400" />
                <span className="truncate max-w-[90px]">{responseLanguage}</span>
              </span>
            )}
          </div>

          <div
            className={`h-3 w-px ${
              theme === 'classic'
                ? 'bg-cyan-500/30'
                : theme === 'fulldark'
                ? 'bg-[#333]'
                : 'bg-zinc-700/80'
            }`}
          />

          <Link
            to="/settings?tab=ai"
            className={`flex items-center gap-1.5 text-xs transition-colors ${
              theme === 'classic'
                ? 'text-cyan-300/80 hover:text-cyan-100'
                : theme === 'fulldark'
                ? 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
            title="Configure AI Providers in Settings"
          >
            <Cpu size={12} className={theme === 'classic' ? 'text-cyan-400' : 'text-zinc-400'} />
            <span className="truncate max-w-[140px] sm:max-w-[220px]">
              {providerLabel}
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
          {/* Universal Icon-Only Controls (Copy, Save, Edge TTS) for all AI Assistant answers */}
          {!isOnlyWelcome && messages.some((m) => m.role === 'assistant' && !m.isWelcome) && (
            <div className="flex items-center gap-1 bg-zinc-900/90 border border-zinc-700/70 p-0.5 sm:p-1 rounded-xl shadow-sm mr-0.5 sm:mr-1">
              {/* Universal Copy Icon Only */}
              <button
                type="button"
                onClick={handleUniversalCopyAll}
                className={`p-1.5 rounded-lg border transition-all flex items-center justify-center ${
                  universalCopied
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : theme === 'classic'
                    ? 'border-transparent text-cyan-200 hover:bg-cyan-950/50 hover:text-white'
                    : theme === 'fulldark'
                    ? 'border-transparent text-[#d4d4d8] hover:bg-[#282828] hover:text-white'
                    : 'border-transparent text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
                title="Universal Copy: Copy all AI Assistant answers and text"
                aria-label="Universal Copy"
              >
                {universalCopied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              </button>

              {/* Universal Edge TTS Speaker Icon Only */}
              <button
                type="button"
                onClick={handleUniversalEdgeTtsSpeakAll}
                disabled={universalEdgeTtsLoading}
                className={`p-1.5 rounded-lg border transition-all flex items-center justify-center ${
                  universalEdgeTtsPlaying
                    ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                    : theme === 'classic'
                    ? 'border-transparent text-cyan-200 hover:bg-cyan-950/50 hover:text-white'
                    : theme === 'fulldark'
                    ? 'border-transparent text-[#d4d4d8] hover:bg-[#282828] hover:text-white'
                    : 'border-transparent text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
                title={
                  universalEdgeTtsLoading
                    ? 'Synthesizing Edge TTS Neural voice...'
                    : universalEdgeTtsPlaying
                    ? 'Stop Universal Edge TTS'
                    : 'Universal Edge TTS: Play all AI Assistant answers read aloud'
                }
                aria-label="Universal Edge TTS Speaker"
              >
                {universalEdgeTtsLoading ? (
                  <Loader2 size={14} className="animate-spin text-purple-400" />
                ) : universalEdgeTtsPlaying ? (
                  <Radio size={14} className="animate-pulse text-purple-400" />
                ) : (
                  <Radio size={14} />
                )}
              </button>

              {/* Universal Save Icon Only */}
              <button
                type="button"
                onClick={handleUniversalSaveAll}
                className={`p-1.5 rounded-lg border transition-all flex items-center justify-center ${
                  universalSaved
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : theme === 'classic'
                    ? 'border-transparent text-cyan-200 hover:bg-cyan-950/50 hover:text-white'
                    : theme === 'fulldark'
                    ? 'border-transparent text-[#d4d4d8] hover:bg-[#282828] hover:text-white'
                    : 'border-transparent text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
                title="Universal Save: Save all AI Assistant answers to Saved Page"
                aria-label="Universal Save"
              >
                <Bookmark
                  size={14}
                  className={universalSaved ? 'fill-amber-400 text-amber-400' : ''}
                />
              </button>

              {/* Live AI Canvas Studio Icon Only */}
              <button
                type="button"
                onClick={handleOpenGlobalCanvas}
                className={`p-1.5 rounded-lg border transition-all flex items-center justify-center ${
                  canvasOpen
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : theme === 'classic'
                    ? 'border-transparent text-cyan-200 hover:bg-cyan-950/50 hover:text-white'
                    : theme === 'fulldark'
                    ? 'border-transparent text-[#d4d4d8] hover:bg-[#282828] hover:text-white'
                    : 'border-transparent text-zinc-300 hover:bg-zinc-800 hover:text-white'
                }`}
                title="Live AI Canvas & Interactive Artifact Studio (Split-Screen Workspace)"
                aria-label="Open Live AI Canvas Studio"
              >
                <Code2 size={14} className={canvasOpen ? 'text-cyan-400' : ''} />
              </button>
            </div>
          )}

          {/* Settings Modal Trigger */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={`text-xs px-2.5 py-1.5 rounded-lg border transition-all flex items-center gap-1.5 ${
              responseLanguage || permanentMemories.length > 0
                ? theme === 'classic'
                  ? 'bg-cyan-950/60 text-cyan-200 border-cyan-500/40 hover:bg-cyan-900/60'
                  : theme === 'fulldark'
                  ? 'bg-[#212121] text-[#ececec] border-[#383838] hover:bg-[#2a2a2a]'
                  : 'bg-zinc-800/80 text-zinc-300 border-zinc-700 hover:bg-zinc-700/70'
                : theme === 'classic'
                ? 'text-cyan-300/70 border-transparent hover:bg-cyan-950/40'
                : theme === 'fulldark'
                ? 'text-[#a1a1aa] border-transparent hover:bg-[#212121] hover:text-[#ececec]'
                : 'text-zinc-400 border-transparent hover:bg-zinc-800/60'
            }`}
            title="Assistant Settings (Language, Permanent Memories, Theme)"
          >
            <SettingsIcon size={13} className="text-zinc-300" />
            <span className="hidden sm:inline">Settings</span>
          </button>

          {/* Smart Memory Status & Trigger */}
          <button
            type="button"
            onClick={openMemoryEditor}
            className={`text-xs px-2.5 py-1.5 rounded-lg border transition-all flex items-center gap-1.5 ${
              smartMemory
                ? theme === 'classic'
                  ? 'bg-cyan-950/50 text-cyan-200 border-cyan-500/30 hover:bg-cyan-900/50'
                  : theme === 'fulldark'
                  ? 'bg-[#212121] text-[#ececec] border-[#383838] hover:bg-[#2a2a2a]'
                  : 'bg-zinc-800/80 text-zinc-300 border-zinc-700 hover:bg-zinc-700/70'
                : theme === 'classic'
                ? 'text-cyan-300/70 border-transparent hover:bg-cyan-950/40'
                : theme === 'fulldark'
                ? 'text-[#a1a1aa] border-transparent hover:bg-[#212121] hover:text-[#ececec]'
                : 'text-zinc-400 border-transparent hover:bg-zinc-800/60'
            }`}
            title="Manage Short-term Memory"
          >
            <Brain size={13} className={smartMemory ? 'text-cyan-400' : 'text-zinc-400'} />
            <span className="hidden sm:inline">Memory</span>
          </button>

          {/* Chat History Dropdown */}
          <div className="relative" ref={historyDropdownRef}>
            <button
              type="button"
              onClick={() => {
                playTapSound();
                setSessions(loadChatSessions());
                setHistoryOpen((prev) => !prev);
                setDeletingSessionId(null);
                setBottomHistoryOpen(false);
              }}
              className={`text-xs px-2.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                historyOpen
                  ? theme === 'classic'
                    ? 'bg-cyan-950/80 text-cyan-200 border border-cyan-500/40'
                    : 'bg-zinc-800 text-white border border-zinc-700'
                  : theme === 'classic'
                  ? 'text-cyan-200 hover:text-white hover:bg-cyan-950/50'
                  : theme === 'fulldark'
                  ? 'text-[#ececec] hover:bg-[#212121]'
                  : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
              }`}
              title="View saved chat history"
              aria-expanded={historyOpen}
            >
              <History size={13} className={sessions.length > 0 ? 'text-cyan-400' : 'text-zinc-400'} />
              <span className="hidden sm:inline">History</span>
              {sessions.length > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-cyan-950/80 text-cyan-300 border border-cyan-500/30">
                  {sessions.length}
                </span>
              )}
            </button>

            {/* History Dropdown Panel */}
            {historyOpen && (
              <div
                className={`absolute right-0 mt-2 w-72 sm:w-84 max-h-96 rounded-xl shadow-2xl border z-50 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
                  theme === 'classic'
                    ? 'bg-[#091824]/98 border-cyan-500/40 backdrop-blur-md'
                    : theme === 'fulldark'
                    ? 'bg-[#18181b]/98 border-[#27272a] backdrop-blur-md'
                    : 'bg-zinc-900/98 border-zinc-800 backdrop-blur-md'
                }`}
              >
                {renderHistoryDropdownContent(() => setHistoryOpen(false))}
              </div>
            )}
          </div>

          {/* New Chat */}
          <button
            type="button"
            onClick={handleNewChatClick}
            className={`text-xs px-2.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
              theme === 'classic'
                ? 'text-cyan-200 hover:text-white hover:bg-cyan-950/50'
                : theme === 'fulldark'
                ? 'text-[#ececec] hover:bg-[#212121]'
                : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
            }`}
            title="Archive current conversation and start a new chat"
          >
            <Plus size={14} />
            <span className="hidden sm:inline">New chat</span>
          </button>

          {/* Clear Chat */}
          <button
            type="button"
            onClick={() => setShowClearConfirm(true)}
            className={`text-xs p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
              theme === 'classic'
                ? 'text-cyan-300/70 hover:text-red-300 hover:bg-red-500/15'
                : 'text-zinc-400 hover:text-red-300 hover:bg-red-500/10'
            }`}
            title="Clear conversation"
          >
            <Trash2 size={14} />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>
      </header>

      {/* Confirmation & Toast Banners */}
      {clearedToast && (
        <div className="max-w-4xl w-full mx-auto mt-2 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-xs text-zinc-300 flex items-center gap-2">
          <Check size={14} className="text-emerald-400" />
          <span>Conversation and local context cleared.</span>
        </div>
      )}

      {showClearConfirm && (
        <div className="max-w-4xl w-full mx-auto mt-2 px-4 py-3 rounded-lg bg-zinc-900 border border-zinc-700/80 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2.5">
            <AlertTriangle size={15} className="text-amber-400 shrink-0" />
            <span className="text-xs text-zinc-300">
              Clear conversation history and stored memory?
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowClearConfirm(false)}
              className="px-2.5 py-1 rounded text-xs text-zinc-400 hover:text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmClearChat}
              className="px-3 py-1 rounded text-xs font-medium bg-red-600/90 hover:bg-red-600 text-white"
            >
              Clear All
            </button>
          </div>
        </div>
      )}

      {/* Main Chat Stream (Claude-style transparent and clean message bubbles) */}
      <main className="flex-1 max-w-4xl w-full mx-auto flex flex-col justify-between py-6 px-1 sm:px-2">
        <div className="flex-1 space-y-6">
          {/* Multi Chat Mode Active Indicator Banner */}
          {multiChatEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-cyan-950/40 border-cyan-500/30 text-cyan-200 shadow-[0_0_15px_rgba(6,182,212,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : theme === 'fulldark'
                      ? 'bg-zinc-800 text-cyan-400'
                      : 'bg-zinc-800 text-cyan-400'
                  }`}
                >
                  <MessagesSquare size={13} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">Multi Chat Active:</span>
                  <span className="text-[11px] opacity-90">
                    3-Persona Sequential Panel (<strong>NOVA 🧠</strong> → <strong>ORBIT 😎</strong> → <strong>COSMOS 🧘</strong>)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleMultiChat}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-cyan-500/40 bg-cyan-950/70 text-cyan-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Multi Chat mode"
                  aria-label="Disable Multi Chat"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Voice AI Active Indicator Banner */}
          {voiceAiEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-purple-950/40 border-purple-500/30 text-purple-200 shadow-[0_0_15px_rgba(168,85,247,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#1e1328] border-[#38204d] text-[#e6d9f2]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-purple-500/20 text-purple-300'
                      : theme === 'fulldark'
                      ? 'bg-zinc-800 text-purple-400'
                      : 'bg-zinc-800 text-purple-400'
                  }`}
                >
                  <Volume2 size={13} className={voiceAiPlaying ? 'animate-pulse' : ''} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">
                    Voice AI Active ({voiceAiEngine === 'edge' ? 'Edge TTS' : 'Cloud Voice'}):
                  </span>
                  <span className="text-[11px] opacity-90">
                    {voiceAiEngine === 'edge'
                      ? 'Automatic neural speech synthesis using Microsoft Edge TTS'
                      : 'Automatic speech synthesis using Cloud Voice AI (ElevenLabs standard generation)'}
                  </span>
                  {voiceAiPlaying && (
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 border border-purple-500/40 animate-pulse">
                      SPEAKING
                    </span>
                  )}
                  {voiceAiLoading && (
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 border border-purple-500/40">
                      SYNTHESIZING...
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {voiceAiPlaying && (
                  <button
                    type="button"
                    onClick={stopVoiceAiAudio}
                    className="text-[11px] px-2.5 py-1 rounded-lg border border-purple-500/40 bg-purple-950/80 hover:bg-purple-900 text-purple-200 transition-colors flex items-center gap-1"
                    title="Stop Voice AI audio"
                    aria-label="Stop audio"
                  >
                    <Square size={10} className="fill-current" />
                    <span>Stop</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleVoiceAi}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-purple-500/40 bg-purple-950/70 text-purple-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Voice AI mode"
                  aria-label="Disable Voice AI"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Architect Mode Active Indicator Banner */}
          {architectEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-amber-950/40 border-amber-500/30 text-amber-200 shadow-[0_0_15px_rgba(245,158,11,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-amber-500/20 text-amber-300'
                      : theme === 'fulldark'
                      ? 'bg-zinc-800 text-amber-400'
                      : 'bg-zinc-800 text-amber-400'
                  }`}
                >
                  <Layers size={13} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">Architect Active:</span>
                  <span className="text-[11px] opacity-90">
                    Diagram &amp; System Design Agent (Interactive SVG Blueprints)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleArchitect}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-amber-500/40 bg-amber-950/70 text-amber-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Architect mode"
                  aria-label="Disable Architect"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Data Analysis Mode Active Indicator Banner */}
          {dataAnalysisEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-sky-950/40 border-sky-500/30 text-sky-200 shadow-[0_0_15px_rgba(56,189,248,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-sky-500/20 text-sky-300'
                      : theme === 'fulldark'
                      ? 'bg-zinc-800 text-sky-400'
                      : 'bg-zinc-800 text-sky-400'
                  }`}
                >
                  <BarChart3 size={13} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">Data Analysis Active:</span>
                  <span className="text-[11px] opacity-90">
                    Charts &amp; Quantitative Insights Agent (Interactive Recharts &amp; Metrics)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleDataAnalysis}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-sky-500/40 bg-sky-950/70 text-sky-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Data Analysis mode"
                  aria-label="Disable Data Analysis"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Coder Mode Active Indicator Banner */}
          {coderEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-zinc-800 text-emerald-400'
                  }`}
                >
                  <Code2 size={13} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">Coder Active:</span>
                  <span className="text-[11px] opacity-90">
                    Research-grounded code pipeline (/codeonline)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleCoder}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-emerald-500/40 bg-emerald-950/70 text-emerald-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Coder mode"
                  aria-label="Disable Coder"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Web Fetcher Mode Active Indicator Banner */}
          {webFetcherEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-teal-950/40 border-teal-500/30 text-teal-200 shadow-[0_0_15px_rgba(20,184,166,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-teal-500/20 text-teal-300'
                      : 'bg-zinc-800 text-teal-400'
                  }`}
                >
                  <Globe size={13} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">Web Fetcher Active:</span>
                  <span className="text-[11px] opacity-90">
                    Read any webpage URL (/web)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleWebFetcher}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-teal-500/40 bg-teal-950/70 text-teal-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Web Fetcher mode"
                  aria-label="Disable Web Fetcher"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Wikimedia Mode Active Indicator Banner */}
          {wikimediaEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-violet-950/40 border-violet-500/30 text-violet-200 shadow-[0_0_15px_rgba(139,92,246,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-violet-500/20 text-violet-300'
                      : 'bg-zinc-800 text-violet-400'
                  }`}
                >
                  <ImageIcon size={13} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">Wikimedia Active:</span>
                  <span className="text-[11px] opacity-90">
                    5 real images from Wikimedia Commons
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleWikimedia}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-violet-500/40 bg-violet-950/70 text-violet-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Wikimedia mode"
                  aria-label="Disable Wikimedia"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Scholar Mode Active Indicator Banner */}
          {scholarEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-amber-950/40 border-amber-500/30 text-amber-200 shadow-[0_0_15px_rgba(245,158,11,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-zinc-800 text-amber-400'
                  }`}
                >
                  <BookOpen size={13} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">Scholar Active:</span>
                  <span className="text-[11px] opacity-90">
                    Real academic papers from Scholar API
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleScholar}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-amber-500/40 bg-amber-950/70 text-amber-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Scholar mode"
                  aria-label="Disable Scholar"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Tutor Mode Active Card */}
          {tutorEnabled && (
            <TutorSessionCard
              theme={theme}
              session={activeTutorSession}
              level={tutorLevel}
              goal={tutorGoal}
              topicDraft={tutorTopicDraft}
              loading={loading}
              onTopicDraftChange={setTutorTopicDraft}
              onLevelChange={setTutorLevel}
              onGoalChange={setTutorGoal}
              onStart={startTutorSession}
              onQuickAction={handleTutorQuickAction}
              onNewTopic={handleTutorNewTopic}
              onDisable={toggleTutor}
            />
          )}

          {/* Interview Coach Mode Active Card */}
          {interviewEnabled && (
            <InterviewSessionCard
              theme={theme}
              session={activeInterviewSession}
              track={interviewTrack}
              interviewType={interviewType}
              questionCount={interviewCount}
              subjectDraft={interviewSubjectDraft}
              loading={loading}
              onTrackChange={setInterviewTrack}
              onInterviewTypeChange={setInterviewType}
              onQuestionCountChange={setInterviewCount}
              onSubjectDraftChange={setInterviewSubjectDraft}
              onStart={startInterviewSession}
              onQuickAction={handleInterviewQuickAction}
              onNewInterview={handleInterviewReset}
              onDisable={toggleInterview}
            />
          )}

          {/* Automation Studio Active Card (shown at top when on welcome screen) */}
          {automationEnabled && isOnlyWelcome && (
            <AutomationStudioCard
              theme={theme}
              sessionId={activeSessionId}
              draft={activeAutomationDraft}
              generating={automationGenerating}
              providerConfig={storage.getProviderForSession(activeProviderId, activeModelId)}
              onGenerate={(goal) => {
                void handleAutomationGenerate(goal, undefined, true);
              }}
              onDraftChange={persistAutomationDraft}
              onDiscard={discardAutomationDraft}
              onDisable={toggleAutomation}
              onOpenWorkflows={(workflowId) => navigate(`/workflows?workflow=${encodeURIComponent(workflowId)}`)}
            />
          )}

          {/* New Agent Mode Active Indicator Banner */}
          {newAgentEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-rose-950/40 border-rose-500/30 text-rose-200 shadow-[0_0_15px_rgba(244,63,94,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-zinc-800 text-rose-400'
                  }`}
                >
                  <Layers3 size={13} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">New Agent Active:</span>
                  <span className="text-[11px] opacity-90">
                    Dynamic 3-specialist pipeline (/newagent)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleNewAgent}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-rose-500/40 bg-rose-950/70 text-rose-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable New Agent mode"
                  aria-label="Disable New Agent"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Swarm Live Mode Active Indicator Banner */}
          {swarmLiveEnabled && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                theme === 'classic'
                  ? 'bg-red-950/40 border-red-500/30 text-red-200 shadow-[0_0_15px_rgba(239,68,68,0.15)]'
                  : theme === 'fulldark'
                  ? 'bg-[#181818] border-[#2e2e2e] text-[#e0e0e0]'
                  : 'bg-zinc-900/90 border-zinc-800 text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-6 h-6 rounded-lg grid place-items-center text-xs shrink-0 ${
                    theme === 'classic'
                      ? 'bg-red-500/20 text-red-300'
                      : theme === 'fulldark'
                      ? 'bg-zinc-800 text-red-400'
                      : 'bg-zinc-800 text-red-400'
                  }`}
                >
                  <Radio size={13} className="text-red-400 animate-pulse" />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-zinc-100">Swarm Live Active:</span>
                  <span className="text-[11px] opacity-90">
                    20+ Agent Live Debate Feed (YouTube Chat style)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border border-zinc-700/60 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 transition-colors flex items-center gap-1"
                  title="Configure in Settings"
                >
                  <SettingsIcon size={11} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={toggleSwarmLive}
                  className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 ${
                    theme === 'classic'
                      ? 'border-red-500/40 bg-red-950/70 text-red-200 hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-300'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:bg-red-950/30 hover:text-red-300'
                      : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300'
                  }`}
                  title="Disable Swarm Live mode"
                  aria-label="Disable Swarm Live"
                >
                  <X size={12} />
                  <span>Disable</span>
                </button>
              </div>
            </div>
          )}

          {/* Empty / Welcome state hero */}
          {isOnlyWelcome && (
            <div className="py-12 sm:py-20 text-center flex flex-col items-center justify-center">
              <div className="flex flex-col items-center gap-2 mb-3">
                <div className="flex items-center justify-center gap-2.5 flex-wrap">
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    className="shrink-0 overflow-visible"
                    aria-hidden="true"
                  >
                    <circle
                      cx="12"
                      cy="12"
                      r="10"
                      fill="none"
                      stroke="#00f0ff"
                      strokeWidth="1.5"
                      strokeDasharray="4 2.5"
                      className="mc-orbit-cw"
                    />
                    <circle
                      cx="12"
                      cy="12"
                      r="6.2"
                      fill="none"
                      stroke="#ec4899"
                      strokeWidth="1.2"
                      strokeDasharray="2.5 2"
                      className="mc-orbit-ccw"
                    />
                    <circle cx="12" cy="12" r="2.8" fill="#fbbf24" />
                  </svg>
                  <h2 className="text-2xl sm:text-3xl font-extrabold px-headline-aurora tracking-tight m-0">
                    How can I help you today?
                  </h2>
                  <svg
                    width="34"
                    height="20"
                    viewBox="0 0 34 20"
                    className="shrink-0 overflow-visible"
                    aria-hidden="true"
                  >
                    <rect
                      x="2"
                      y="4"
                      width="3"
                      height="12"
                      rx="1.5"
                      fill="#00f0ff"
                      className="mc-wave-bar"
                      style={{ animationDelay: '0s' }}
                    />
                    <rect
                      x="8"
                      y="2"
                      width="3"
                      height="16"
                      rx="1.5"
                      fill="#38bdf8"
                      className="mc-wave-bar"
                      style={{ animationDelay: '0.18s' }}
                    />
                    <rect
                      x="14"
                      y="5"
                      width="3"
                      height="10"
                      rx="1.5"
                      fill="#a855f7"
                      className="mc-wave-bar"
                      style={{ animationDelay: '0.35s' }}
                    />
                    <rect
                      x="20"
                      y="1"
                      width="3"
                      height="18"
                      rx="1.5"
                      fill="#ec4899"
                      className="mc-wave-bar"
                      style={{ animationDelay: '0.52s' }}
                    />
                    <rect
                      x="26"
                      y="4"
                      width="3"
                      height="12"
                      rx="1.5"
                      fill="#fbbf24"
                      className="mc-wave-bar"
                      style={{ animationDelay: '0.7s' }}
                    />
                  </svg>
                </div>
                <div className="px-headline-laser-track mx-auto !max-w-[280px]" />
              </div>
              <p className="text-sm text-zinc-400 max-w-md mb-8">
                Ask questions, synthesize documents, solve technical problems, or explore live web data.
              </p>

              {/* Quick suggestion prompt pills */}
              <div className="flex flex-wrap items-center justify-center gap-2 max-w-xl">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    disabled={loading}
                    className={`text-xs px-3.5 py-2 transition-all text-left ${
                      theme === 'classic'
                        ? 'rounded-full border border-cyan-500/30 bg-slate-900/80 text-cyan-200 hover:text-white hover:border-cyan-400 hover:bg-cyan-950/60 shadow-sm'
                        : theme === 'fulldark'
                        ? 'rounded-2xl border border-[#2e2e2e] bg-[#1a1a1a] text-[#cfcfcf] hover:text-white hover:border-[#454545] hover:bg-[#262626]'
                        : 'rounded-full border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:text-white hover:border-zinc-700 hover:bg-zinc-800'
                    }`}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Message List */}
          {!isOnlyWelcome &&
            messages.map((message, index) => {
              const isUser = message.role === 'user';
              const hasSources = message.sources && message.sources.length > 0;
              const hasSearched = message.searchedWeb || message.tool === 'search' || hasSources;

              return (
                <div
                  key={`${message.role}-${index}`}
                  className={`flex w-full ${
                    isUser ? 'justify-end' : 'justify-start'
                  } group`}
                >
                  <div
                    className={`flex flex-col ${
                      isUser
                        ? 'items-end max-w-[85%] sm:max-w-[75%]'
                        : 'items-start w-full max-w-full'
                    }`}
                  >
                    {/* User Message Bubble */}
                    {isUser ? (
                      <div className="flex flex-col items-end gap-1 group/user">
                        {/* Attached Image Preview in User Message Bubble */}
                        {message.attachedImage && (
                          <div className="mb-1 max-w-xs rounded-2xl overflow-hidden border border-zinc-700/70 shadow-md bg-black/40">
                            <img
                              src={message.attachedImage.dataUrl}
                              alt={message.attachedImage.name}
                              className="w-full max-h-64 object-contain rounded-2xl cursor-pointer hover:opacity-95 transition-opacity"
                              onClick={() => message.attachedImage?.dataUrl && setFullscreenImage(message.attachedImage.dataUrl)}
                            />
                            <div className="px-2.5 py-1 text-[10.5px] text-zinc-400 bg-zinc-900/90 flex items-center justify-between border-t border-zinc-800">
                              <span className="truncate max-w-[170px]">{message.attachedImage.name}</span>
                              {message.attachedImage.resized && (
                                <span className="text-[9.5px] text-cyan-400 font-mono bg-cyan-950/80 px-1 py-0.2 rounded border border-cyan-500/30 shrink-0 ml-1">
                                  1024px max
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Attached Document Preview Badge in User Message Bubble */}
                        {message.attachedDocument && (
                          <div className="mb-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900/90 border border-zinc-700/70 text-xs text-cyan-300 shadow-sm">
                            <FileText size={13} className="text-cyan-400 shrink-0" />
                            <span className="font-semibold truncate max-w-[200px]">{message.attachedDocument.name}</span>
                            <span className="text-[10px] text-zinc-400 font-mono">({formatAttachmentSize(message.attachedDocument.size)})</span>
                          </div>
                        )}

                        {editingUserMsgIndex === index ? (
                          <InlineUserMessageEditor
                            initialText={message.content}
                            theme={theme}
                            disabled={loading}
                            onCancel={() => setEditingUserMsgIndex(null)}
                            onSaveAndResend={(newText) => handleEditAndResendUserMessage(index, newText)}
                          />
                        ) : (
                          <>
                            <div
                              className={`relative overflow-hidden leading-relaxed break-words whitespace-pre-wrap transition-all ${
                                theme === 'classic'
                                  ? 'px-4 py-2.5 rounded-2xl bg-gradient-to-r from-cyan-950/90 to-blue-950/90 text-[14.5px] border border-cyan-500/45 shadow-[0_0_18px_rgba(6,182,212,0.2)]'
                                  : theme === 'fulldark'
                                  ? 'px-5 py-3 rounded-[24px] bg-[#212121] text-[15px] border border-[#383838] shadow-[0_0_16px_rgba(168,85,247,0.14)]'
                                  : 'px-4 py-2.5 rounded-2xl bg-[#27272a] text-[14.5px] border border-zinc-700/75 shadow-[0_0_16px_rgba(56,189,248,0.14)]'
                              }`}
                            >
                              {/* Subtle Graphic Laser Sweep along User Query Bubble */}
                              <div className="mc-laser-line" aria-hidden="true" />
                              <div className="relative z-10 flex items-start gap-2">
                                <svg
                                  width="14"
                                  height="14"
                                  viewBox="0 0 16 16"
                                  className="shrink-0 mt-1 overflow-visible"
                                  aria-hidden="true"
                                >
                                  <circle
                                    cx="8"
                                    cy="8"
                                    r="6.2"
                                    fill="none"
                                    stroke="#00f0ff"
                                    strokeWidth="1.3"
                                    strokeDasharray="3.5 2"
                                    className="mc-orbit-cw"
                                  />
                                  <circle cx="8" cy="8" r="2.4" fill="#ec4899" />
                                </svg>
                                <span className="font-semibold ai-user-query-gradient">
                                  {message.content}
                                </span>
                              </div>
                            </div>

                            {/* User Message Action Toolbar (Edit & Resend, Copy, Delete) */}
                            <UserMessageActionsBar
                              theme={theme}
                              copied={copiedIndex === index}
                              disabled={loading}
                              onEdit={() => {
                                playTapSound();
                                setEditingUserMsgIndex(index);
                              }}
                              onCopy={() => handleCopyText(message.content, index)}
                              onDelete={() => handleDeleteMessage(index)}
                            />
                          </>
                        )}
                      </div>
                    ) : (
                      /* Assistant Message */
                      <div
                        style={assistantCustomStyles}
                        className={`w-full space-y-2 transition-all ${
                          theme === 'classic'
                            ? 'bg-slate-900/50 border border-cyan-500/20 backdrop-blur-md rounded-2xl p-4 sm:p-5 shadow-[0_4px_20px_rgba(0,0,0,0.35)]'
                            : theme === 'fulldark'
                            ? 'py-1 text-[#ececec]'
                            : 'py-1 text-zinc-200'
                        }`}
                      >
                        {/* Web Search Indicator Tag */}
                        {hasSearched && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-cyan-950/70 text-cyan-300 border-cyan-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-[#cfcfcf] border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-zinc-300 border-zinc-700/60'
                              }`}
                            >
                              <Search size={11} className={theme === 'classic' ? 'text-cyan-400' : theme === 'fulldark' ? 'text-neutral-400' : 'text-cyan-400'} />
                              <span>
                                {message.searchSource === 'Custom API' ? 'Searched via Custom API' : 'Searched the web'}
                              </span>
                              {hasSources && (
                                <span className={theme === 'fulldark' ? 'text-[#888] font-normal' : 'text-zinc-500 font-normal'}>
                                  ({message.sources?.length} {message.sources?.length === 1 ? 'source' : 'sources'})
                                </span>
                              )}
                              {message.searchNotice && (
                                <span className="text-[10.5px] text-amber-400 font-normal ml-0.5">
                                  ({message.searchNotice})
                                </span>
                              )}
                            </span>

                            {hasSources && (
                              <button
                                type="button"
                                onClick={() => toggleSourceExpand(index)}
                                className={`text-[11px] flex items-center gap-0.5 transition-colors ${
                                  theme === 'fulldark'
                                    ? 'text-[#8e8e8e] hover:text-[#e0e0e0]'
                                    : 'text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                <span>{expandedSources[index] ? 'Hide sources' : 'Show sources'}</span>
                                {expandedSources[index] ? (
                                  <ChevronUp size={12} />
                                ) : (
                                  <ChevronDown size={12} />
                                )}
                              </button>
                            )}
                          </div>
                        )}

                        {/* Architect Indicator Tag */}
                        {Boolean(message.diagramSvg || message.tool === 'architect') && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-amber-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-amber-300 border-zinc-700/60'
                              }`}
                            >
                              <Layers size={11} className="text-amber-400" />
                              <span>Architect Blueprint</span>
                            </span>
                          </div>
                        )}

                        {/* Data Analysis Indicator Tag */}
                        {Boolean(message.chartData || message.tool === 'dataAnalyst') && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-sky-950/70 text-sky-300 border-sky-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-sky-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-sky-300 border-zinc-700/60'
                              }`}
                            >
                              <BarChart3 size={11} className="text-sky-400" />
                              <span>Data Analysis</span>
                            </span>
                          </div>
                        )}

                        {/* Coder Indicator Tag */}
                        {message.tool === 'coder' && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-emerald-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-emerald-300 border-zinc-700/60'
                              }`}
                            >
                              <Code2 size={11} className="text-emerald-400" />
                              <span>Coder Online</span>
                            </span>
                          </div>
                        )}

                        {/* Wikimedia Indicator Tag */}
                        {Boolean((message.wikimediaItems && message.wikimediaItems.length > 0) || message.tool === 'wikimedia') && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-violet-950/70 text-violet-300 border-violet-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-violet-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-violet-300 border-zinc-700/60'
                              }`}
                            >
                              <ImageIcon size={11} className="text-violet-400" />
                              <span>Wikimedia Commons</span>
                            </span>
                          </div>
                        )}

                        {/* Scholar Indicator Tag */}
                        {Boolean((message.scholarPapers && message.scholarPapers.length > 0) || message.tool === 'scholar') && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-amber-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-amber-300 border-zinc-700/60'
                              }`}
                            >
                              <BookOpen size={11} className="text-amber-400" />
                              <span>Scholar Papers</span>
                            </span>
                            {message.scholarPapers && message.scholarPapers.length > 0 && (
                              <button
                                type="button"
                                onClick={() => togglePaperExpand(index)}
                                className={`text-[11px] flex items-center gap-0.5 transition-colors ${
                                  theme === 'fulldark'
                                    ? 'text-[#8e8e8e] hover:text-[#e0e0e0]'
                                    : 'text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                <span>{expandedPapers[index] ? 'Hide papers' : 'Show papers'}</span>
                                {expandedPapers[index] ? (
                                  <ChevronUp size={12} />
                                ) : (
                                  <ChevronDown size={12} />
                                )}
                              </button>
                            )}
                          </div>
                        )}

                        {/* Tutor Indicator Tag */}
                        {message.tool === 'tutor' && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-lime-950/70 text-lime-300 border-lime-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-lime-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-lime-300 border-zinc-700/60'
                              }`}
                            >
                              <GraduationCap size={11} className="text-lime-400" />
                              <span>Tutor</span>
                            </span>
                          </div>
                        )}

                        {/* Interview Coach Indicator Tag */}
                        {message.tool === 'interview' && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-fuchsia-950/70 text-fuchsia-300 border-fuchsia-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-fuchsia-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-fuchsia-300 border-zinc-700/60'
                              }`}
                            >
                              <Briefcase size={11} className="text-fuchsia-400" />
                              <span>Interview Coach</span>
                            </span>
                          </div>
                        )}

                        {/* New Agent Indicator Tag */}
                        {message.tool === 'agent' && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-rose-950/70 text-rose-300 border-rose-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-rose-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-rose-300 border-zinc-700/60'
                              }`}
                            >
                              <Layers3 size={11} className="text-rose-400" />
                              <span>New Agent</span>
                            </span>
                          </div>
                        )}

                        {/* Web Fetcher Indicator Tag */}
                        {message.tool === 'webfetcher' && (
                          <div className="flex items-center gap-2 pt-1 pb-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                theme === 'classic'
                                  ? 'bg-teal-950/70 text-teal-300 border-teal-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#1e1e1e] text-teal-300 border-[#2e2e2e]'
                                  : 'bg-zinc-800 text-teal-300 border-zinc-700/60'
                              }`}
                            >
                              <Globe size={11} className="text-teal-400" />
                              <span>Web Fetcher</span>
                            </span>
                          </div>
                        )}

                        {/* Smart Auto-Router Specialist Badge */}
                        {message.autoRouted && (
                          <div
                            className="flex items-center gap-1.5 pt-1 pb-0.5 text-[11.5px] text-zinc-400 flex-wrap"
                            title={message.autoRouted.reason}
                          >
                            <Wand2 size={12} className="text-sky-400 shrink-0" />
                            <span className="font-medium text-sky-300 whitespace-nowrap">
                              Auto → {message.autoRouted.label}
                            </span>
                            <span className="text-zinc-600 hidden sm:inline" aria-hidden="true">·</span>
                            <span className="text-zinc-500 hidden sm:inline truncate max-w-[320px]">
                              {message.autoRouted.reason}
                            </span>
                          </div>
                        )}

                        {/* Collapsible Verified Sources Panel with 10-item scrollable grid & domain trust badges */}
                        {hasSources && expandedSources[index] && (
                          <div
                            className={`my-2.5 p-2.5 rounded-xl border shadow-sm ${
                              theme === 'classic'
                                ? 'border-cyan-500/30 bg-slate-950/80'
                                : theme === 'fulldark'
                                ? 'border-[#282828] bg-[#141414]'
                                : 'border-zinc-800/80 bg-zinc-950/60'
                            }`}
                          >
                            <div
                              className={`flex items-center justify-between px-1 py-1 mb-2 border-b text-[11px] ${
                                theme === 'classic'
                                  ? 'border-cyan-500/20 text-cyan-300'
                                  : theme === 'fulldark'
                                  ? 'border-[#262626] text-[#a0a0a0]'
                                  : 'border-zinc-800/60 text-zinc-400'
                              }`}
                            >
                              <span className="font-medium flex items-center gap-1.5">
                                <Globe size={12} className={theme === 'classic' ? 'text-cyan-400' : 'text-zinc-400'} />
                                <span>Retrieved Sources ({message.sources?.length})</span>
                              </span>
                              <span className="text-[10.5px] opacity-75 hidden sm:inline">
                                Ranked by Domain Authority & Trust
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[420px] overflow-y-auto pr-1">
                              {message.sources?.map((src, sIdx) => {
                                const isWiki =
                                  src.type === 'wikipedia' ||
                                  src.domain?.toLowerCase().includes('wikipedia');
                                const tier = src.trustTier ?? (isWiki ? 1 : 2);
                                const tierLabel =
                                  src.trustTierLabel ||
                                  (tier === 1 ? 'Official / Primary' : tier === 2 ? 'Secondary' : 'Unverified');

                                return (
                                  <a
                                    key={`${src.url}-${sIdx}`}
                                    href={src.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className={`p-2.5 rounded-lg border transition-all text-xs flex flex-col justify-between group/card ${
                                      theme === 'classic'
                                        ? 'border-cyan-500/20 bg-slate-900/70 hover:bg-slate-900 hover:border-cyan-500/40 text-cyan-100'
                                        : theme === 'fulldark'
                                        ? 'border-[#262626] bg-[#1c1c1c] hover:bg-[#242424] hover:border-[#383838] text-[#e0e0e0]'
                                        : 'border-zinc-800/90 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700 text-zinc-200'
                                    }`}
                                  >
                                    <div>
                                      <div className="flex items-center justify-between gap-1 mb-1.5 flex-wrap">
                                        <span className="inline-flex items-center gap-1 text-[10.5px] font-medium opacity-80 truncate max-w-[140px]">
                                          {isWiki ? (
                                            <>
                                              <BookOpen size={10} className="text-cyan-400 shrink-0" /> Wikipedia
                                            </>
                                          ) : (
                                            <>
                                              <Globe size={10} className="shrink-0" /> {src.domain || 'Web'}
                                            </>
                                          )}
                                        </span>

                                        {/* Trust Tier Badge */}
                                        <span
                                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-medium border ${
                                            tier === 1
                                              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                                              : tier === 2
                                              ? 'bg-sky-950/60 text-sky-300 border-sky-700/60'
                                              : 'bg-amber-950/40 text-amber-300/90 border-amber-800/50'
                                          }`}
                                          title={src.trustTierReason || `Tier ${tier}: ${tierLabel}`}
                                        >
                                          <span
                                            className={`w-1.5 h-1.5 rounded-full inline-block shrink-0 ${
                                              tier === 1
                                                ? 'bg-emerald-400'
                                                : tier === 2
                                                ? 'bg-sky-400'
                                                : 'bg-amber-400'
                                            }`}
                                          />
                                          Tier {tier} • {tierLabel}
                                        </span>
                                      </div>

                                      <p className="font-medium line-clamp-1 mb-1 group-hover/card:text-white transition-colors">
                                        {src.title}
                                      </p>
                                      {src.description && (
                                        <p className="text-[11px] opacity-75 line-clamp-2 leading-relaxed">
                                          {src.description}
                                        </p>
                                      )}
                                    </div>

                                    <div
                                      className={`mt-2 pt-1.5 border-t flex items-center justify-between text-[10px] ${
                                        theme === 'classic'
                                          ? 'border-cyan-500/20 text-cyan-300/60'
                                          : theme === 'fulldark'
                                          ? 'border-[#262626] text-[#707070]'
                                          : 'border-zinc-800/40 text-zinc-500'
                                      }`}
                                    >
                                      <span className="truncate max-w-[170px]">
                                        {src.url.replace(/^https?:\/\//, '')}
                                      </span>
                                      <ExternalLink size={11} className="shrink-0 ml-1 opacity-60 group-hover/card:opacity-100" />
                                    </div>
                                  </a>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Collapsible Scholar Papers Panel */}
                        {Boolean(message.scholarPapers && message.scholarPapers.length > 0) && expandedPapers[index] && (
                          <div
                            className={`my-2.5 p-2.5 rounded-xl border shadow-sm ${
                              theme === 'classic'
                                ? 'border-amber-500/30 bg-slate-950/80'
                                : theme === 'fulldark'
                                ? 'border-[#282828] bg-[#141414]'
                                : 'border-zinc-800/80 bg-zinc-950/60'
                            }`}
                          >
                            <div
                              className={`flex items-center justify-between px-1 py-1 mb-2 border-b text-[11px] ${
                                theme === 'classic'
                                  ? 'border-amber-500/20 text-amber-300'
                                  : theme === 'fulldark'
                                  ? 'border-[#262626] text-[#a0a0a0]'
                                  : 'border-zinc-800/60 text-zinc-400'
                              }`}
                            >
                              <span className="font-medium flex items-center gap-1.5">
                                <BookOpen size={12} className={theme === 'classic' ? 'text-amber-400' : 'text-zinc-400'} />
                                <span>Academic Papers ({message.scholarPapers?.length})</span>
                              </span>
                              <span className="text-[10.5px] opacity-75 hidden sm:inline">
                                Scholar API Research
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[420px] overflow-y-auto pr-1">
                              {message.scholarPapers?.map((paper, pIdx) => {
                                const authorNames = paper.authors && paper.authors.length > 0 ? paper.authors.join(', ') : 'Unknown Authors';
                                return (
                                  <a
                                    key={`${paper.link || paper.title}-${pIdx}`}
                                    href={paper.link}
                                    target="_blank"
                                    rel="noreferrer"
                                    className={`p-2.5 rounded-lg border transition-all text-xs flex flex-col justify-between group/card ${
                                      theme === 'classic'
                                        ? 'border-amber-500/20 bg-slate-900/70 hover:bg-slate-900 hover:border-amber-500/40 text-amber-100'
                                        : theme === 'fulldark'
                                        ? 'border-[#262626] bg-[#1c1c1c] hover:bg-[#242424] hover:border-[#383838] text-[#e0e0e0]'
                                        : 'border-zinc-800/90 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700 text-zinc-200'
                                    }`}
                                  >
                                    <div>
                                      <div className="flex items-center justify-between gap-1 mb-1.5 flex-wrap">
                                        <span className="inline-flex items-center gap-1 text-[10.5px] font-medium opacity-80 truncate max-w-[170px]">
                                          <BookOpen size={10} className="text-amber-400 shrink-0" />
                                          <span className="truncate">[{pIdx + 1}] {paper.journal || 'Academic Paper'}</span>
                                        </span>
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/25 font-mono">
                                          cited by {paper.citationCount ?? 0}
                                        </span>
                                      </div>

                                      <p className="font-semibold line-clamp-2 mb-1 group-hover/card:text-white transition-colors leading-snug">
                                        {paper.title}
                                      </p>

                                      <div className="text-[11px] opacity-80 flex items-center gap-1.5 flex-wrap leading-relaxed mb-1">
                                        <span className="line-clamp-1">{authorNames}</span>
                                        {paper.year ? <span>({paper.year})</span> : null}
                                        {paper.provider ? (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0 leading-none">
                                            {paper.provider}
                                          </span>
                                        ) : null}
                                      </div>

                                      {paper.abstract && (
                                        <p className="text-[10.5px] opacity-70 line-clamp-2 leading-relaxed">
                                          {paper.abstract}
                                        </p>
                                      )}
                                    </div>

                                    <div
                                      className={`mt-2 pt-1.5 border-t flex items-center justify-between text-[10px] ${
                                        theme === 'classic'
                                          ? 'border-amber-500/20 text-amber-300/60'
                                          : theme === 'fulldark'
                                          ? 'border-[#262626] text-[#707070]'
                                          : 'border-zinc-800/40 text-zinc-500'
                                      }`}
                                    >
                                      <span className="truncate max-w-[170px]">
                                        {paper.link ? paper.link.replace(/^https?:\/\//, '') : 'Paper Link'}
                                      </span>
                                      <ExternalLink size={11} className="shrink-0 ml-1 opacity-60 group-hover/card:opacity-100" />
                                    </div>
                                  </a>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Weather Data Widget (if returned) */}
                        {message.tool === 'weather' && message.weather && typeof message.weather === 'object' && (() => {
                          const weather = message.weather as {
                            current?: {
                              location?: string;
                              temperature?: number;
                              feelsLike?: number;
                              conditionLabel?: string;
                              humidity?: number;
                              rainProbability?: number;
                            };
                          };
                          const curr = weather.current;
                          if (!curr) return null;
                          return (
                            <div
                              className={`my-2 p-3 rounded-xl border text-xs flex items-center justify-between gap-4 flex-wrap ${
                                theme === 'classic'
                                  ? 'border-cyan-500/30 bg-slate-900/80 text-cyan-100'
                                  : theme === 'fulldark'
                                  ? 'border-[#262626] bg-[#1a1a1a] text-[#e0e0e0]'
                                  : 'border-zinc-800 bg-zinc-900/80 text-zinc-300'
                              }`}
                            >
                              <div>
                                <span className="font-medium text-white">
                                  {curr.location || 'Location'}
                                </span>
                                <span className="opacity-75 ml-2">
                                  {curr.conditionLabel || 'Current Weather'}
                                </span>
                              </div>
                              <div className="flex items-center gap-3">
                                <span>🌡️ {curr.temperature ?? '—'}°C</span>
                                <span>💧 {curr.humidity ?? '—'}%</span>
                                <span>🌧️ {curr.rainProbability ?? '—'}%</span>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Swarm Live (Parallax 20+ Agent YouTube-style Debate Feed) */}
                        {message.tool === 'swarmlive' ? (
                          message.swarmLiveStatus === 'completed' ||
                          message.swarmLiveStatus === 'aborted' ||
                          message.swarmLiveStatus === 'error' ? (
                            <SwarmLiveFeed
                              topic={message.swarmLiveTopic || message.content}
                              evidenceItems={message.swarmLiveEvidenceItems}
                              savedState={{
                                messages: message.swarmLiveMessages || [],
                                status: message.swarmLiveStatus,
                                summary: message.swarmLiveSummary,
                                errorMessage: message.swarmLiveErrorMessage,
                                evidenceItems: message.swarmLiveEvidenceItems,
                              }}
                              onClose={() => handleDeleteMessage(index)}
                            />
                          ) : (
                            <SwarmLiveFeed
                              topic={message.swarmLiveTopic || message.content}
                              evidenceItems={message.swarmLiveEvidenceItems}
                              onStateChange={(state) => {
                                setMessages((prev) =>
                                  prev.map((msg, idx) => {
                                    if (idx === index) {
                                      return {
                                        ...msg,
                                        swarmLiveMessages: state.messages,
                                        swarmLiveStatus: state.status,
                                        swarmLiveSummary: state.summary,
                                        swarmLiveErrorMessage: state.errorMessage,
                                        swarmLiveEvidenceItems: state.evidenceItems,
                                      };
                                    }
                                    return msg;
                                  }),
                                );
                              }}
                              onClose={() => handleDeleteMessage(index)}
                            />
                          )
                        ) : message.tool === 'commander' ? (
                          message.commanderStatus === 'completed' ||
                          message.commanderStatus === 'aborted' ||
                          message.commanderStatus === 'error' ||
                          (message.commanderSavedState && message.commanderSavedState.status !== 'running') ? (
                            <CommanderLiveFeed
                              key={`commander-${index}-${message.commanderStatus || 'live'}`}
                              topic={message.commanderTopic || message.content}
                              config={commanderConfig}
                              savedState={
                                message.commanderSavedState || {
                                  steps: [],
                                  status: message.commanderStatus || 'completed',
                                  result: {
                                    synthesis: message.content,
                                    plan: '',
                                    alphaFindings: '',
                                    betaFindings: '',
                                    steps: [],
                                    sources: message.sources || [],
                                  },
                                  sources: message.sources || [],
                                  mode: commanderConfig.mode,
                                }
                              }
                              messageIndex={index}
                              theme={theme}
                              onPlayAudio={(text, idKey, stageId) => handlePlayPersonaAudio(text, idKey, stageId)}
                              isAudioPlayingKey={personaAudioPlayingKey}
                              isAudioLoadingKey={personaAudioLoadingKey}
                              onStateChange={(state) => handleCommanderStateChange(state, index)}
                              onClose={() => handleDeleteMessage(index)}
                            />
                          ) : (
                            <CommanderLiveFeed
                              key={`commander-${index}-${message.commanderStatus || 'live'}`}
                              topic={message.commanderTopic || message.content}
                              config={commanderConfig}
                              messageIndex={index}
                              theme={theme}
                              onPlayAudio={(text, idKey, stageId) => handlePlayPersonaAudio(text, idKey, stageId)}
                              isAudioPlayingKey={personaAudioPlayingKey}
                              isAudioLoadingKey={personaAudioLoadingKey}
                              onStateChange={(state) => handleCommanderStateChange(state, index)}
                              onClose={() => handleDeleteMessage(index)}
                            />
                          )
                        ) : message.multiChatResponses && message.multiChatResponses.length > 0 ? (
                          <div className="space-y-4 pt-1">
                            {/* Simplified plain Multi-Chat Sequential Pipeline Indicator */}
                            <div className="flex items-center gap-2 text-xs text-zinc-400 pb-1 flex-wrap">
                              <span className="font-semibold text-[11px] tracking-wide uppercase text-zinc-300">
                                3-Persona Dialogue
                              </span>
                              <span className="text-zinc-600">·</span>
                              <div className="flex items-center gap-1.5 text-[11px] font-mono">
                                <span className="text-cyan-400 font-medium">NOVA 🧠</span>
                                <span className="text-zinc-600">→</span>
                                <span className="text-pink-400 font-medium">ORBIT 😎</span>
                                <span className="text-zinc-600">→</span>
                                <span className="text-purple-400 font-medium">COSMOS 🧘</span>
                              </div>
                            </div>

                            {/* Minimal Flowing Persona Responses (no boxes or borders) */}
                            {message.multiChatResponses.map((resp, pIdx) => {
                              const isRunning = resp.status === 'running';
                              const isPending = resp.status === 'pending';
                              const isFailed = resp.status === 'failed';
                              const cleanPersonaText = resp.content || resp.text || '';
                              const personaKey = `${index}_${resp.personaId}`;
                              const isAudioPlaying = personaAudioPlayingKey === personaKey;
                              const isAudioLoading = personaAudioLoadingKey === personaKey;

                              return (
                                <div
                                  key={resp.personaId || pIdx}
                                  className="space-y-1.5 pt-2 first:pt-0"
                                >
                                  {/* Simple Minimal Label: Emoji + Name */}
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm">{resp.icon || '🤖'}</span>
                                    <span
                                      className="text-xs font-semibold font-mono tracking-tight"
                                      style={{ color: resp.accentColor || '#06b6d4' }}
                                    >
                                      {resp.name}
                                    </span>
                                    {isRunning && (
                                      <span className="inline-flex items-center gap-1 text-[11px] text-cyan-400 font-normal">
                                        <Loader2 size={11} className="animate-spin" />
                                        <span>Synthesizing...</span>
                                      </span>
                                    )}
                                    {isPending && (
                                      <span className="text-[11px] text-zinc-500 italic font-normal">
                                        Waiting in sequence...
                                      </span>
                                    )}
                                    {isFailed && (
                                      <span className="inline-flex items-center gap-1 text-[11px] text-red-400 font-normal">
                                        <AlertTriangle size={11} />
                                        <span>Failed</span>
                                      </span>
                                    )}
                                  </div>

                                  {/* Markdown-Rendered Body matching regular messages */}
                                  {cleanPersonaText ? (
                                    <div
                                      className={`text-[15px] leading-relaxed break-words ${
                                        theme === 'classic'
                                          ? 'text-slate-100'
                                          : theme === 'fulldark'
                                          ? 'text-[#ececec] font-normal tracking-normal'
                                          : 'text-zinc-200'
                                      }`}
                                    >
                                      <FormattedText content={stripTierLabels(cleanPersonaText)} />
                                    </div>
                                  ) : isRunning ? (
                                    <div className="text-xs text-zinc-400 py-0.5 flex items-center gap-2">
                                      <Loader2 size={12} className="animate-spin text-cyan-400" />
                                      <span>Thinking...</span>
                                    </div>
                                  ) : isPending ? (
                                    <div className="text-xs text-zinc-500 italic py-0.5">
                                      Waiting for previous persona...
                                    </div>
                                  ) : isFailed ? (
                                    <div className="text-xs text-red-400 py-0.5">
                                      {resp.error || 'Failed to generate response for this persona.'}
                                    </div>
                                  ) : null}

                                  {/* Minimal Action Toolbar below response */}
                                  {resp.status === 'completed' && cleanPersonaText && (
                                    <div
                                      className={`flex items-center gap-1.5 pt-1 opacity-70 group-hover:opacity-100 transition-opacity ${
                                        theme === 'fulldark' ? 'text-[#888]' : 'text-zinc-400'
                                      }`}
                                    >
                                      {/* Universal Copy */}
                                      <button
                                        type="button"
                                        onClick={() => handleCopyText(cleanPersonaText, index * 100 + pIdx)}
                                        className={`p-1.5 rounded-md transition-colors flex items-center gap-1 text-xs ${
                                          theme === 'fulldark'
                                            ? 'hover:text-white hover:bg-[#282828]'
                                            : 'hover:text-zinc-200 hover:bg-zinc-800'
                                        }`}
                                        title={`Universal Copy ${resp.name}'s response`}
                                      >
                                        {copiedIndex === index * 100 + pIdx ? (
                                          <>
                                            <Check size={13} className="text-emerald-400" />
                                            <span className="text-[11px] text-emerald-400 font-medium">Copied</span>
                                          </>
                                        ) : (
                                          <Copy size={13} />
                                        )}
                                      </button>

                                      {/* Universal Edge TTS Voice */}
                                      <button
                                        type="button"
                                        onClick={() => handlePlayPersonaAudio(cleanPersonaText, personaKey, resp.personaId)}
                                        disabled={isAudioLoading}
                                        className={`p-1.5 rounded-md transition-colors flex items-center gap-1 text-xs ${
                                          isAudioPlaying
                                            ? 'text-cyan-400 bg-cyan-500/15'
                                            : theme === 'fulldark'
                                            ? 'hover:text-white hover:bg-[#282828]'
                                            : 'hover:text-zinc-200 hover:bg-zinc-800'
                                        }`}
                                        title={
                                          isAudioLoading
                                            ? `Synthesizing ${resp.name}'s Neural Edge TTS voice...`
                                            : isAudioPlaying
                                            ? `Stop ${resp.name}'s voice`
                                            : `Play ${resp.name}'s Neural Voice (Edge TTS)`
                                        }
                                      >
                                        {isAudioLoading ? (
                                          <Loader2 size={13} className="animate-spin text-cyan-400" />
                                        ) : isAudioPlaying ? (
                                          <Radio size={13} className="animate-pulse text-cyan-400" />
                                        ) : (
                                          <Radio size={13} />
                                        )}
                                      </button>

                                      {/* Delete Persona Response */}
                                      <button
                                        type="button"
                                        onClick={() => handleDeletePersonaResponse(index, pIdx)}
                                        className={`p-1.5 rounded-md transition-colors flex items-center gap-1 text-xs ${
                                          theme === 'fulldark'
                                            ? 'hover:text-red-400 hover:bg-red-500/10'
                                            : 'hover:text-red-400 hover:bg-red-500/10'
                                        }`}
                                        title={`Delete ${resp.name}'s answer`}
                                        aria-label="Delete answer"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          /* Markdown-Rendered Transparent Assistant Message Body */
                          <div className="w-full">
                            {/* Collapsible Thinking Section (Reasoning) */}
                            {message.reasoning && (
                              <div
                                className={`mb-2.5 rounded-xl border text-xs overflow-hidden transition-all ${
                                  theme === 'classic'
                                    ? 'border-cyan-500/25 bg-slate-950/60'
                                    : theme === 'fulldark'
                                    ? 'border-[#262626] bg-[#141414]'
                                    : 'border-zinc-800/80 bg-zinc-900/50'
                                }`}
                              >
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => toggleReasoningExpand(index)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      toggleReasoningExpand(index);
                                    }
                                  }}
                                  className={`flex items-center justify-between px-3 py-2 select-none cursor-pointer transition-colors ${
                                    theme === 'classic'
                                      ? 'hover:bg-cyan-950/30'
                                      : theme === 'fulldark'
                                      ? 'hover:bg-[#1a1a1a]'
                                      : 'hover:bg-zinc-800/50'
                                  }`}
                                  aria-expanded={Boolean(expandedReasoning[index])}
                                >
                                  <div className="flex items-center gap-1.5 font-medium">
                                    <span className="text-sm">🧠</span>
                                    <span
                                      className={
                                        theme === 'classic'
                                          ? 'text-cyan-300'
                                          : theme === 'fulldark'
                                          ? 'text-[#cfcfcf]'
                                          : 'text-zinc-300'
                                      }
                                    >
                                      Thinking
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    {expandedReasoning[index] && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleCopyReasoning(message.reasoning!, index);
                                        }}
                                        className={`px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 text-[11px] ${
                                          theme === 'classic'
                                            ? 'text-cyan-400 hover:text-cyan-200 hover:bg-cyan-950/50'
                                            : theme === 'fulldark'
                                            ? 'text-[#888] hover:text-[#eee] hover:bg-[#242424]'
                                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                                        }`}
                                        title="Copy thinking"
                                        aria-label="Copy thinking"
                                      >
                                        {copiedReasoningIndex === index ? (
                                          <>
                                            <Check size={11} className="text-emerald-400" />
                                            <span className="text-emerald-400 text-[10.5px]">Copied</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy size={11} />
                                            <span className="text-[10.5px]">Copy</span>
                                          </>
                                        )}
                                      </button>
                                    )}
                                    <span className="p-0.5 rounded text-zinc-400">
                                      {expandedReasoning[index] ? (
                                        <ChevronUp size={13} />
                                      ) : (
                                        <ChevronDown size={13} />
                                      )}
                                    </span>
                                  </div>
                                </div>
                                {expandedReasoning[index] && (
                                  <div
                                    className={`px-3.5 py-2.5 border-t text-[12.5px] leading-relaxed font-mono whitespace-pre-wrap break-words max-h-96 overflow-y-auto ${
                                      theme === 'classic'
                                        ? 'border-cyan-500/15 text-slate-300 bg-slate-950/80'
                                        : theme === 'fulldark'
                                        ? 'border-[#222] text-[#aaa] bg-[#101010]'
                                        : 'border-zinc-800/60 text-zinc-400 bg-zinc-950/40'
                                    }`}
                                  >
                                    {message.reasoning}
                                  </div>
                                )}
                              </div>
                            )}

                            <div
                              className={`text-[15px] leading-relaxed break-words pt-0.5 ${
                                theme === 'classic'
                                  ? 'text-slate-100'
                                  : theme === 'fulldark'
                                  ? 'text-[#ececec] font-normal tracking-normal'
                                  : 'text-zinc-200'
                              }`}
                            >
                              <FormattedText content={stripTierLabels(message.content.replace(/^Read page:\s+[^\n]+\n\n?/, ''))} />
                              {message.tool === 'webfetcher' &&
                                message.webFetcherOptions &&
                                message.webFetcherOptions.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 pt-2.5">
                                    {message.webFetcherOptions.map((opt, optIdx) => (
                                      <button
                                        key={`${opt}-${optIdx}`}
                                        type="button"
                                        disabled={loading}
                                        onClick={() => sendMessage(`Tell me more about ${opt}`)}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${
                                          theme === 'classic'
                                            ? 'bg-teal-950/70 hover:bg-teal-900/80 text-teal-200 border-teal-500/40'
                                            : theme === 'fulldark'
                                            ? 'bg-[#1f1f1f] hover:bg-[#2a2a2a] text-[#e4e4e7] border-[#3f3f46]'
                                            : 'bg-teal-950/50 hover:bg-teal-900/60 text-teal-200 border-teal-500/30'
                                        }`}
                                      >
                                        {opt}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              {message.tool === 'webfetcher' &&
                                (message.webFetcherArticleRef ||
                                  message.webFetcherDomainSearchRef ||
                                  (message.webFetcherCanBackToList && webFetcherOriginalPage)) && (
                                  <div className="flex flex-wrap items-center gap-2 pt-2.5">
                                    {message.webFetcherArticleRef && (
                                      <button
                                        type="button"
                                        disabled={loading || !webFetcherEnabled}
                                        onClick={() =>
                                          handleReadFullArticle(
                                            message.webFetcherArticleRef!.url,
                                            message.webFetcherArticleRef!.question
                                          )
                                        }
                                        className={`px-3 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${
                                          theme === 'classic'
                                            ? 'bg-teal-950/80 hover:bg-teal-900 text-teal-200 border-teal-500/50'
                                            : theme === 'fulldark'
                                            ? 'bg-[#1f1f1f] hover:bg-[#2a2a2a] text-[#e4e4e7] border-[#3f3f46]'
                                            : 'bg-teal-950/60 hover:bg-teal-900/70 text-teal-200 border-teal-500/40'
                                        }`}
                                      >
                                        Read full article
                                      </button>
                                    )}
                                    {!message.webFetcherArticleRef && message.webFetcherDomainSearchRef && (
                                      <button
                                        type="button"
                                        disabled={loading || !webFetcherEnabled}
                                        onClick={() =>
                                          handleSearchTopicOnDomain(
                                            message.webFetcherDomainSearchRef!.domain,
                                            message.webFetcherDomainSearchRef!.topic
                                          )
                                        }
                                        className={`px-3 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${
                                          theme === 'classic'
                                            ? 'bg-teal-950/80 hover:bg-teal-900 text-teal-200 border-teal-500/50'
                                            : theme === 'fulldark'
                                            ? 'bg-[#1f1f1f] hover:bg-[#2a2a2a] text-[#e4e4e7] border-[#3f3f46]'
                                            : 'bg-teal-950/60 hover:bg-teal-900/70 text-teal-200 border-teal-500/40'
                                        }`}
                                      >
                                        Search this topic on {message.webFetcherDomainSearchRef.domain}
                                      </button>
                                    )}
                                    {webFetcherEnabled && webFetcherOriginalPage && (
                                      <button
                                        type="button"
                                        disabled={loading}
                                        onClick={handleBackToOriginalPinnedPage}
                                        className="px-2.5 py-1 rounded-lg text-xs font-medium border border-zinc-700 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                                      >
                                        Back to list
                                      </button>
                                    )}
                                  </div>
                                )}
                            </div>
                          </div>
                        )}

                        {/* Document Library Inline Grounding Citations */}
                        {message.docCitations && message.docCitations.length > 0 && (
                          <DocumentCitationsPanel citations={message.docCitations} theme={theme} />
                        )}

                        {/* Generated Image Bubble (if present) */}
                        {message.image && (
                          <AssistantImageCard
                            image={message.image}
                            theme={theme}
                            onFullscreen={(src) => setFullscreenModalImage(src)}
                            onDownload={handleDownloadImage}
                          />
                        )}

                        {/* Interactive Quantitative Chart Card */}
                        {message.chartData && (
                          <div className="my-3">
                            <JarvisChartCard
                              id={`assistant-chart-${index}`}
                              chartData={message.chartData}
                              title={messages[index - 1]?.content || 'Comparative Data Analysis'}
                            />
                          </div>
                        )}

                        {/* SVG Architectural Blueprint Diagram */}
                        {message.diagramSvg && (
                          <div className="my-3">
                            <JarvisSvgDiagram
                              id={`assistant-diagram-${index}`}
                              svgMarkup={message.diagramSvg}
                              title={messages[index - 1]?.content || 'Architectural Blueprint'}
                            />
                          </div>
                        )}

                        {/* Wikimedia Commons Real Image Gallery */}
                        {message.wikimediaItems && message.wikimediaItems.length > 0 && (
                          <div
                            className={`my-4 p-4 rounded-2xl border transition-all ${
                              theme === 'classic'
                                ? 'bg-gradient-to-b from-slate-950/90 to-violet-950/30 border-violet-500/35 shadow-[0_8px_30px_rgba(139,92,246,0.15)]'
                                : theme === 'fulldark'
                                ? 'bg-[#141414] border-[#2e2e2e]'
                                : 'bg-zinc-950/90 border-zinc-800 shadow-xl'
                            }`}
                          >
                            {/* Gallery Header */}
                            <div className="flex items-center justify-between gap-3 pb-3 mb-3.5 border-b border-white/10 flex-wrap">
                              <div className="flex items-center gap-2.5">
                                <div className="w-6 h-6 rounded-lg bg-violet-500/20 border border-violet-500/40 flex items-center justify-center text-violet-300 shrink-0">
                                  <ImageIcon size={13} />
                                </div>
                                <div>
                                  <span className="text-xs font-bold text-zinc-100 uppercase tracking-wide">
                                    Wikimedia Commons Gallery
                                  </span>
                                  {message.wikimediaTopic && (
                                    <span className="text-[11px] text-violet-300/80 font-mono ml-2">
                                      Topic: {message.wikimediaTopic}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 border border-violet-500/40">
                                {message.wikimediaItems.length} {message.wikimediaItems.length === 1 ? 'REAL IMAGE' : 'REAL IMAGES'}
                              </span>
                            </div>

                            {/* Responsive Image Grid */}
                            <div
                              className={`grid gap-3.5 ${
                                message.wikimediaItems.length === 1
                                  ? 'grid-cols-1 max-w-lg mx-auto'
                                  : message.wikimediaItems.length === 2
                                  ? 'grid-cols-1 sm:grid-cols-2'
                                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                              }`}
                            >
                              {message.wikimediaItems.map((item, idx) => (
                                <div
                                  key={item.id || idx}
                                  className={`group rounded-xl overflow-hidden border flex flex-col transition-all duration-200 hover:scale-[1.015] ${
                                    theme === 'classic'
                                      ? 'bg-slate-900/90 border-violet-500/25 hover:border-violet-400/50'
                                      : theme === 'fulldark'
                                      ? 'bg-[#1c1c1c] border-[#2c2c2c] hover:border-[#444]'
                                      : 'bg-zinc-900/90 border-zinc-800 hover:border-zinc-700'
                                  }`}
                                >
                                  {/* Image Container with hover zoom & modal opener */}
                                  <div
                                    className="relative aspect-[4/3] w-full overflow-hidden bg-black/60 cursor-pointer"
                                    onClick={() => setFullscreenModalImage(item.mediaUrl || item.thumbnailUrl)}
                                  >
                                    <img
                                      src={item.thumbnailUrl || item.mediaUrl}
                                      alt={item.title || 'Wikimedia Commons Image'}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
                                      loading="lazy"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-end justify-between p-2.5">
                                      <span className="text-[11px] text-white font-medium drop-shadow-md">
                                        Click to expand
                                      </span>
                                      <div className="w-6 h-6 rounded-full bg-violet-600 text-white flex items-center justify-center shadow-md">
                                        <Maximize2 size={12} />
                                      </div>
                                    </div>
                                  </div>

                                  {/* Details */}
                                  <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                                    <div>
                                      <h5
                                        className="text-xs font-semibold text-zinc-200 group-hover:text-violet-200 line-clamp-2 m-0 transition-colors"
                                        title={item.title}
                                      >
                                        {item.title}
                                      </h5>
                                      {(item.author || item.license) && (
                                        <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] text-zinc-400 mt-1.5 font-mono">
                                          {item.author && (
                                            <span className="truncate max-w-[140px]" title={item.author}>
                                              By {item.author.replace(/<[^>]+>/g, '').trim()}
                                            </span>
                                          )}
                                          {item.author && item.license && <span>•</span>}
                                          {item.license && (
                                            <span className="px-1.5 py-0.2 rounded bg-violet-950/70 text-violet-300 border border-violet-500/30 text-[10px]">
                                              {item.license}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </div>

                                    {/* Direct Commons Link */}
                                    <div className="pt-2 border-t border-white/5 flex items-center justify-end">
                                      <a
                                        href={item.sourceUrl || item.mediaUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-400 hover:text-violet-300 hover:underline transition-colors shrink-0"
                                        title="Open on Wikimedia Commons"
                                      >
                                        <span>Open on Wikimedia Commons</span>
                                        <ExternalLink size={11} />
                                      </a>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>

                            {/* Clear credit line under the gallery */}
                            <div className="mt-3.5 pt-2.5 border-t border-white/10 flex items-center justify-between text-[11px] text-zinc-400">
                              <div className="flex items-center gap-1.5">
                                <ImageIcon size={13} className="text-violet-400" />
                                <span className="font-semibold text-zinc-300">Images from Wikimedia Commons</span>
                              </div>
                              <a
                                href={`https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(message.wikimediaTopic || '')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-zinc-500 hover:text-zinc-300 transition-colors flex items-center gap-1 text-[10.5px]"
                              >
                                <span>Explore more</span>
                                <ExternalLink size={10} />
                              </a>
                            </div>
                          </div>
                        )}

                        {/* Message Action Toolbar (Lifecycle Controls: Copy, Regenerate, Quick Transform, Save @doc, Fork, TTS, Canvas, Telegram, Delete) */}
                        {(!message.multiChatResponses || message.multiChatResponses.length === 0) &&
                          !(index === 0 && message.content.trim() === welcomeMessage.content.trim()) && (
                          <AssistantReplyActionsBar
                            theme={theme}
                            loading={loading}
                            canRegenerate={messages.slice(0, index).some((m) => m.role === 'user')}
                            copied={copiedIndex === index}
                            edgeTtsLoading={edgeTtsLoadingIndex === index}
                            edgeTtsPlaying={edgeTtsPlayingIndex === index}
                            browserSpeaking={speakingIndex === index}
                            telegramState={telegramSendState[index] || 'idle'}
                            docSaveState={docSaveState[index] || 'idle'}
                            transforming={transformingMsgIndex === index}
                            transformLabel={message.transformLabel}
                            hasOriginalContent={Boolean(message.originalContent)}
                            modelOptions={availableModelOptions}
                            onCopy={() => handleCopyText(message.content, index)}
                            onRegenerate={(override) => handleRegenerateAssistantMessage(index, override)}
                            onQuickTransform={(kind, lang) => handleQuickTransformReply(index, kind, lang)}
                            onRestoreOriginal={() => handleRestoreOriginalReply(index)}
                            onForkChat={() => handleForkChatFromMessage(index)}
                            onSaveToDocLibrary={() => handleSaveReplyToDocumentLibrary(message.content, index)}
                            onEdgeTtsSpeak={() => handleEdgeTtsSpeak(message.content, index)}
                            onBrowserSpeak={() => toggleBrowserSpeak(message.content, index)}
                            onOpenCanvas={() => handleOpenCanvasForMessage(index)}
                            onSendToTelegram={() => handleSendMessageToTelegram(message.content, index)}
                            onDelete={() => handleDeleteMessage(index)}
                          />
                        )}

                        {/* Smart Follow-Up Suggestions (One-Tap Deep Dive Chips) */}
                        {followUpsEnabled &&
                          !loading &&
                          index === messages.length - 1 &&
                          !dismissedFollowUpsMap[index] &&
                          message.content &&
                          message.content.trim().length > 20 &&
                          message.tool !== 'swarmlive' &&
                          message.tool !== 'commander' && (() => {
                            const prevUserMsg =
                              index > 0 && messages[index - 1]?.role === 'user'
                                ? messages[index - 1].content
                                : '';
                            const suggestions =
                              customFollowUpsMap[index] ||
                              buildSmartFollowUpSuggestions(
                                prevUserMsg,
                                message.content,
                                message.tool,
                              );
                            const isRefreshingThis = loadingFollowUpsIndex === index;

                            return (
                              <div
                                className={`mt-2.5 pt-2.5 border-t transition-all animate-in fade-in slide-in-from-bottom-1 duration-200 ${
                                  theme === 'classic'
                                    ? 'border-cyan-500/20'
                                    : theme === 'fulldark'
                                    ? 'border-[#262626]'
                                    : 'border-zinc-800/80'
                                }`}
                              >
                                {/* Header Row */}
                                <div className="flex items-center justify-between gap-2 mb-2">
                                  <div className="inline-flex items-center gap-1.5">
                                    <span
                                      className="relative inline-flex items-center justify-center w-3.5 h-3.5 shrink-0"
                                      aria-hidden="true"
                                    >
                                      <svg
                                        className="w-3.5 h-3.5 text-cyan-400 mc-orbit-cw"
                                        viewBox="0 0 16 16"
                                        fill="none"
                                      >
                                        <circle
                                          cx="8"
                                          cy="8"
                                          r="6"
                                          stroke="currentColor"
                                          strokeWidth="1.4"
                                          strokeDasharray="8 4"
                                        />
                                        <circle cx="8" cy="8" r="2" fill="#f472b6" />
                                      </svg>
                                    </span>
                                    <span className="px-section-headline font-mono text-[10.5px] font-extrabold uppercase tracking-[0.14em]">
                                      EXPLORE FURTHER
                                    </span>
                                    <span className="text-[10px] text-zinc-500 font-mono hidden sm:inline">
                                      · 1-Tap Deep Dive
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleRefreshFollowUpsWithAI(
                                          index,
                                          prevUserMsg,
                                          message.content,
                                        )
                                      }
                                      disabled={isRefreshingThis}
                                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono flex items-center gap-1 transition-all cursor-pointer ${
                                        theme === 'classic'
                                          ? 'bg-cyan-950/60 text-cyan-300 hover:bg-cyan-900/70 border border-cyan-500/30'
                                          : theme === 'fulldark'
                                          ? 'bg-[#1f1f1f] text-zinc-300 hover:text-white hover:bg-[#2a2a2a] border border-[#333]'
                                          : 'bg-zinc-800/80 text-zinc-300 hover:text-white hover:bg-zinc-700/80 border border-zinc-700/60'
                                      }`}
                                      title="Generate 3 fresh AI-tailored follow-up questions"
                                    >
                                      {isRefreshingThis ? (
                                        <Loader2 size={10} className="animate-spin text-cyan-400" />
                                      ) : (
                                        <Sparkles size={10} className="text-amber-400" />
                                      )}
                                      <span>{isRefreshingThis ? 'Thinking...' : 'AI Refresh'}</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDismissedFollowUpsMap((prev) => ({
                                          ...prev,
                                          [index]: true,
                                        }))
                                      }
                                      className="p-1 rounded-md text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/60 transition-colors cursor-pointer"
                                      title="Hide follow-up suggestions for this answer"
                                      aria-label="Hide follow-up suggestions"
                                    >
                                      <X size={11} />
                                    </button>
                                  </div>
                                </div>

                                {/* 3 Suggestion Chips */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  {suggestions.map((item, sIdx) => (
                                    <div
                                      key={sIdx}
                                      className={`group/chip relative flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 transition-all ${
                                        theme === 'classic'
                                          ? 'border-cyan-500/25 bg-slate-900/75 hover:bg-cyan-950/50 hover:border-cyan-400/60'
                                          : theme === 'fulldark'
                                          ? 'border-[#2a2a2a] bg-[#161616] hover:bg-[#202020] hover:border-[#404040]'
                                          : 'border-zinc-800/90 bg-zinc-900/65 hover:bg-zinc-800/80 hover:border-indigo-500/40'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          playTapSound();
                                          sendMessage(item.prompt);
                                        }}
                                        className="flex-1 min-w-0 text-left flex items-start gap-2 cursor-pointer active:scale-[0.99] transition-transform"
                                        title={`Tap to ask: "${item.prompt}"`}
                                      >
                                        <span className="text-xs shrink-0 mt-0.5">
                                          {item.emoji}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <div className="text-[9.5px] font-mono uppercase tracking-wider text-cyan-400/90 font-semibold">
                                            {item.category}
                                          </div>
                                          <div className="text-[11.5px] sm:text-xs font-medium text-zinc-200 group-hover/chip:text-white line-clamp-2 leading-snug mt-0.5">
                                            {item.label}
                                          </div>
                                        </div>
                                      </button>

                                      {/* Insert into Input Box Button */}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          playTapSound();
                                          setInput(item.prompt);
                                          setTimeout(() => {
                                            textareaRef.current?.focus();
                                          }, 30);
                                        }}
                                        className="p-1.5 rounded-lg text-zinc-500 hover:text-cyan-300 hover:bg-white/5 transition-colors shrink-0 cursor-pointer"
                                        title="Insert into input box to edit before sending"
                                        aria-label="Edit follow-up question in input box"
                                      >
                                        <Edit3 size={11} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

          {/* Loading indicator */}
          {loading && (
            <div className="py-2.5 space-y-2">
              <div
                className={`flex items-center justify-between text-xs ${
                  deepResearchEnabled
                    ? 'text-emerald-300'
                    : newAgentEnabled
                    ? 'text-rose-300'
                    : scholarEnabled
                    ? 'text-amber-300'
                    : wikimediaEnabled
                    ? 'text-violet-300'
                    : architectEnabled && dataAnalysisEnabled
                    ? 'text-amber-300'
                    : architectEnabled
                    ? 'text-amber-300'
                    : dataAnalysisEnabled
                    ? 'text-sky-300'
                    : coderEnabled
                    ? 'text-emerald-300'
                    : webFetcherEnabled
                    ? 'text-teal-300'
                    : imageGenEnabled
                    ? 'text-purple-300'
                    : theme === 'classic'
                    ? 'text-cyan-300'
                    : theme === 'fulldark'
                    ? 'text-[#a1a1a1]'
                    : 'text-zinc-400'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Loader2
                    size={14}
                    className={`animate-spin shrink-0 ${
                      deepResearchEnabled
                        ? 'text-emerald-400'
                        : newAgentEnabled
                        ? 'text-rose-400'
                        : scholarEnabled
                        ? 'text-amber-400'
                        : wikimediaEnabled
                        ? 'text-violet-400'
                        : architectEnabled && dataAnalysisEnabled
                        ? 'text-amber-400'
                        : architectEnabled
                        ? 'text-amber-400'
                        : dataAnalysisEnabled
                        ? 'text-sky-400'
                        : coderEnabled
                        ? 'text-emerald-400'
                        : webFetcherEnabled
                        ? 'text-teal-400'
                        : imageGenEnabled
                        ? 'text-purple-400'
                        : theme === 'classic'
                        ? 'text-cyan-400'
                        : 'text-zinc-400'
                    }`}
                  />
                  <span className="font-medium">
                    {deepResearchEnabled
                      ? deepResearchPhase || 'JARVIS Deep Research in progress...'
                      : newAgentEnabled
                      ? specialistPhase || 'Dynamic Agent pipeline in progress...'
                      : scholarEnabled
                      ? specialistPhase || 'Searching academic research papers via Scholar API...'
                      : wikimediaEnabled
                      ? specialistPhase || 'Fetching real images from Wikimedia Commons...'
                      : (architectEnabled || dataAnalysisEnabled || coderEnabled || webFetcherEnabled)
                      ? specialistPhase ||
                        (architectEnabled && dataAnalysisEnabled
                          ? 'Architect & Data Analysis in progress...'
                          : architectEnabled
                          ? 'Architect generating system blueprint...'
                          : coderEnabled
                          ? 'Coder generating research-grounded code...'
                          : webFetcherEnabled
                          ? 'Web Fetcher extracting webpage...'
                          : 'Data Analysis processing metrics & charts...')
                      : imageGenEnabled
                      ? imageLoadingPhase || 'Synthesizing AI image across providers...'
                      : 'NEXUS AI is thinking...'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {deepResearchEnabled && deepResearchProgress > 0 && (
                    <span className="text-[11px] font-mono font-semibold text-emerald-400 shrink-0">
                      {deepResearchProgress}%
                    </span>
                  )}
                  {(architectEnabled || dataAnalysisEnabled || coderEnabled || webFetcherEnabled || wikimediaEnabled || newAgentEnabled || scholarEnabled) && specialistProgress > 0 && (
                    <span
                      className={`text-[11px] font-mono font-semibold shrink-0 ${
                        newAgentEnabled
                          ? 'text-rose-400'
                          : scholarEnabled
                          ? 'text-amber-400'
                          : wikimediaEnabled
                          ? 'text-violet-400'
                          : coderEnabled
                          ? 'text-emerald-400'
                          : webFetcherEnabled
                          ? 'text-teal-400'
                          : architectEnabled && dataAnalysisEnabled
                          ? 'text-amber-400'
                          : architectEnabled
                          ? 'text-amber-400'
                          : 'text-sky-400'
                      }`}
                    >
                      {specialistProgress}%
                    </span>
                  )}
                  {webFetcherEnabled && (
                    <button
                      type="button"
                      onClick={handleStopWebFetcher}
                      className="px-2 py-0.5 rounded border border-red-500/40 bg-red-950/40 text-red-300 hover:bg-red-900/60 hover:text-white transition-colors flex items-center gap-1 text-[11px] font-medium shrink-0"
                      title="Stop Web Fetcher"
                    >
                      <Square size={9} className="fill-current" />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Deep Research Progress Bar */}
              {deepResearchEnabled && (
                <div className="w-full max-w-md h-1.5 rounded-full bg-zinc-800/80 overflow-hidden border border-zinc-700/50">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-300 transition-all duration-300 ease-out rounded-full shadow-[0_0_8px_rgba(16,185,129,0.5)]"
                    style={{ width: `${Math.max(8, Math.min(100, deepResearchProgress))}%` }}
                  />
                </div>
              )}

              {/* Specialist Modes Progress Bar */}
              {(architectEnabled || dataAnalysisEnabled || coderEnabled || webFetcherEnabled || wikimediaEnabled || newAgentEnabled || scholarEnabled) && specialistProgress > 0 && (
                <div className="w-full max-w-md h-1.5 rounded-full bg-zinc-800/80 overflow-hidden border border-zinc-700/50">
                  <div
                    className={`h-full transition-all duration-300 ease-out rounded-full ${
                      newAgentEnabled
                        ? 'bg-gradient-to-r from-rose-500 via-pink-400 to-rose-300 shadow-[0_0_8px_rgba(244,63,94,0.5)]'
                        : scholarEnabled
                        ? 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300 shadow-[0_0_8px_rgba(245,158,11,0.5)]'
                        : wikimediaEnabled
                        ? 'bg-gradient-to-r from-violet-500 via-purple-400 to-fuchsia-300 shadow-[0_0_8px_rgba(139,92,246,0.5)]'
                        : coderEnabled
                        ? 'bg-gradient-to-r from-emerald-500 via-teal-400 to-green-300 shadow-[0_0_8px_rgba(16,185,129,0.5)]'
                        : webFetcherEnabled
                        ? 'bg-gradient-to-r from-teal-500 via-cyan-400 to-emerald-300 shadow-[0_0_8px_rgba(20,184,166,0.5)]'
                        : architectEnabled && dataAnalysisEnabled
                        ? 'bg-gradient-to-r from-amber-500 via-orange-400 to-sky-400 shadow-[0_0_8px_rgba(245,158,11,0.5)]'
                        : architectEnabled
                        ? 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300 shadow-[0_0_8px_rgba(245,158,11,0.5)]'
                        : 'bg-gradient-to-r from-sky-500 via-cyan-400 to-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.5)]'
                    }`}
                    style={{ width: `${Math.max(8, Math.min(100, specialistProgress))}%` }}
                  />
                </div>
              )}

              {/* Live Web Fetcher Thinking Box while loading */}
              {webFetcherEnabled && (
                <div
                  className={`mt-2 rounded-xl border text-xs overflow-hidden transition-all ${
                    theme === 'classic'
                      ? 'border-cyan-500/25 bg-slate-950/60'
                      : theme === 'fulldark'
                      ? 'border-[#262626] bg-[#141414]'
                      : 'border-zinc-800/80 bg-zinc-900/50'
                  }`}
                >
                  <div className="flex items-center justify-between px-3 py-2">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span className="text-sm animate-pulse">🧠</span>
                      <span
                        className={
                          theme === 'classic'
                            ? 'text-cyan-300'
                            : theme === 'fulldark'
                            ? 'text-[#cfcfcf]'
                            : 'text-zinc-300'
                        }
                      >
                        Thinking (Web Fetcher)
                      </span>
                    </div>
                    <span className="text-[10.5px] font-mono text-teal-400">
                      {specialistProgress > 0 ? `${specialistProgress}%` : 'Active'}
                    </span>
                  </div>
                  <div
                    className={`px-3.5 py-2 border-t text-[12px] leading-relaxed font-mono whitespace-pre-wrap break-words ${
                      theme === 'classic'
                        ? 'border-cyan-500/15 text-slate-300 bg-slate-950/80'
                        : theme === 'fulldark'
                        ? 'border-[#222] text-[#aaa] bg-[#101010]'
                        : 'border-zinc-800/60 text-zinc-400 bg-zinc-950/40'
                    }`}
                  >
                    {`• Step: ${specialistPhase || 'Analyzing request & extracting web content...'}\n${
                      webFetcherPinnedPage
                        ? `• Pinned Context: ${webFetcherPinnedPage.title} (${getPinnedPageDomain(webFetcherPinnedPage.url)})`
                        : '• Mode: Live Webpage Discovery & Content Synthesis'
                    }`}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="my-2">
              <ErrorMessage message={error} />
            </div>
          )}

          {/* Automation Studio Active Card (shown below messages when conversation is active so "Review the steps and inputs below" is directly visible) */}
          {automationEnabled && !isOnlyWelcome && (
            <div className="my-3">
              <AutomationStudioCard
                theme={theme}
                sessionId={activeSessionId}
                draft={activeAutomationDraft}
                generating={automationGenerating}
                providerConfig={storage.getProviderForSession(activeProviderId, activeModelId)}
                onGenerate={(goal) => {
                  void handleAutomationGenerate(goal, undefined, true);
                }}
                onDraftChange={persistAutomationDraft}
                onDiscard={discardAutomationDraft}
                onDisable={toggleAutomation}
                onOpenWorkflows={(workflowId) => navigate(`/workflows?workflow=${encodeURIComponent(workflowId)}`)}
              />
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar: Clean pinned container */}
        <div
          className={`sticky bottom-0 pt-2 sm:pt-3 pb-1 transition-colors ${
            theme === 'classic'
              ? 'bg-gradient-to-t from-[#060b13] via-[#060b13] to-transparent'
              : theme === 'fulldark'
              ? 'bg-gradient-to-t from-black via-black to-transparent'
              : 'bg-gradient-to-t from-[#111113] via-[#111113] to-transparent'
          }`}
        >
          {/* Quick prompts chips if conversation has few messages and user isn't typing */}
          {!isOnlyWelcome && messages.length <= 3 && !input && (
            <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
              {(deepResearchEnabled
                ? QUICK_DEEP_RESEARCH_PROMPTS
                : imageGenEnabled
                ? QUICK_IMAGE_PROMPTS
                : QUICK_PROMPTS
              ).slice(0, 3).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  disabled={loading}
                  className={`text-xs px-3 py-1.5 rounded-full border whitespace-nowrap transition-colors ${
                    theme === 'classic'
                      ? 'border-cyan-500/30 bg-slate-900/80 text-cyan-200 hover:text-white hover:border-cyan-400'
                      : theme === 'fulldark'
                      ? 'border-[#2e2e2e] bg-[#1a1a1a] text-[#d4d4d4] hover:text-white hover:border-[#404040]'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          {/* Composer + Secondary Quick Strip Wrapper (anchors / and @ palette cleanly above both) */}
          <div className="relative">
            {/* Unified "/" Slash Command & "@" Mention Palette */}
            {paletteTrigger && (
              <ComposerCommandPalette
                trigger={paletteTrigger}
                items={paletteItems}
                selectedIndex={paletteSelectedIndex}
                theme={theme}
                onSelect={handleSelectPaletteItem}
                onHoverIndex={setPaletteSelectedIndex}
                onClose={handleDismissPalette}
              />
            )}

            {/* Compact Secondary Strip: Auto Router, Docs (@doc), and / & @ Palette Triggers */}
            <div className="flex items-center justify-between gap-1.5 mb-1.5 px-0.5 min-w-0">
              <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 overflow-x-auto no-scrollbar">
                {/* Smart Auto Router Toggle */}
                <button
                  type="button"
                  onClick={toggleAutoRoute}
                  className={`text-[11px] px-2.5 py-1 min-h-[30px] sm:min-h-[28px] rounded-full border transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
                    autoRouteEnabled
                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/40 font-medium'
                      : theme === 'classic'
                      ? 'bg-slate-900/70 text-cyan-300/75 border-cyan-500/20 hover:text-cyan-200 hover:border-cyan-400/40'
                      : theme === 'fulldark'
                      ? 'bg-[#171717] text-[#a1a1aa] border-[#2a2a2a] hover:text-[#ececec] hover:border-[#3f3f46]'
                      : 'bg-zinc-900/75 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                  title={
                    autoRouteEnabled
                      ? 'Smart Auto Router is ON: automatically routes prompts to Web Search, Coder + Canvas, Scholar, Image Gen, or General'
                      : 'Turn on Smart Auto Router to automatically route each prompt to the best specialist'
                  }
                  aria-pressed={autoRouteEnabled}
                >
                  <Wand2 size={11} className={autoRouteEnabled ? 'text-sky-400 shrink-0' : 'text-zinc-400 shrink-0'} />
                  <span>Auto</span>
                </button>

                {/* Document Library (Knowledge Base) Toggle */}
                <button
                  type="button"
                  onClick={toggleKnowledgeBase}
                  className={`text-[11px] px-2.5 py-1 min-h-[30px] sm:min-h-[28px] rounded-full border transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
                    knowledgeBaseEnabled
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 font-medium'
                      : theme === 'classic'
                      ? 'bg-slate-900/70 text-cyan-300/75 border-cyan-500/20 hover:text-cyan-200 hover:border-cyan-400/40'
                      : theme === 'fulldark'
                      ? 'bg-[#171717] text-[#a1a1aa] border-[#2a2a2a] hover:text-[#ececec] hover:border-[#3f3f46]'
                      : 'bg-zinc-900/75 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                  title={
                    knowledgeBaseEnabled
                      ? `Document Library RAG is ON (${libraryDocs.filter((d) => d.enabledForJarvis).length} active docs). Or mention @doc in any prompt.`
                      : 'Ground replies in your saved Document Library with inline citations (or type @doc)'
                  }
                  aria-pressed={knowledgeBaseEnabled}
                >
                  <Database size={11} className={knowledgeBaseEnabled ? 'text-amber-400 shrink-0' : 'text-zinc-400 shrink-0'} />
                  <span className="tabular-nums">
                    Docs{libraryDocs.filter((d) => d.enabledForJarvis).length > 0 ? ` (${libraryDocs.filter((d) => d.enabledForJarvis).length})` : ''}
                  </span>
                </button>
              </div>

              {/* Quick "/" Slash & "@" Mention Palette Triggers */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-palette-trigger-btn="true"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleTriggerPaletteButton('/')}
                  className={`text-[11px] px-2.5 sm:px-2.5 py-1 min-h-[30px] min-w-[34px] sm:min-h-[28px] rounded-full border font-mono transition-all flex items-center justify-center gap-1 shrink-0 whitespace-nowrap cursor-pointer ${
                    paletteTrigger?.kind === 'slash'
                      ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40 font-medium'
                      : theme === 'classic'
                      ? 'bg-slate-900/70 text-cyan-300/80 border-cyan-500/20 hover:text-cyan-200 hover:border-cyan-400/40'
                      : theme === 'fulldark'
                      ? 'bg-[#171717] text-[#a1a1aa] border-[#2a2a2a] hover:text-white hover:border-[#3f3f46]'
                      : 'bg-zinc-900/75 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                  title="Open slash commands (/mode or /run workflow)"
                  aria-label="Open slash commands"
                >
                  <span>/</span>
                  <span className="hidden sm:inline font-sans text-[10.5px] opacity-80">Commands</span>
                </button>
                <button
                  type="button"
                  data-palette-trigger-btn="true"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleTriggerPaletteButton('@')}
                  className={`text-[11px] px-2.5 sm:px-2.5 py-1 min-h-[30px] min-w-[34px] sm:min-h-[28px] rounded-full border font-mono transition-all flex items-center justify-center gap-1 shrink-0 whitespace-nowrap cursor-pointer ${
                    paletteTrigger?.kind === 'mention'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 font-medium'
                      : theme === 'classic'
                      ? 'bg-slate-900/70 text-cyan-300/80 border-cyan-500/20 hover:text-cyan-200 hover:border-cyan-400/40'
                      : theme === 'fulldark'
                      ? 'bg-[#171717] text-[#a1a1aa] border-[#2a2a2a] hover:text-white hover:border-[#3f3f46]'
                      : 'bg-zinc-900/75 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                  title="Inject context (@doc, @memory, @skill, @web)"
                  aria-label="Insert context mention"
                >
                  <span>@</span>
                  <span className="hidden sm:inline font-sans text-[10.5px] opacity-80">Context</span>
                </button>
              </div>
            </div>

          {/* Input Box with Animated Colorful Border & Graphics (No Border Glow) */}
          <div
            data-generating={loading ? 'true' : 'false'}
            className={`mc-glow-input-wrap mc-no-border-glow ${
              theme === 'minimal'
                ? 'theme-minimal-glow !rounded-[17.5px]'
                : theme === 'fulldark'
                ? 'theme-fulldark-glow !rounded-[29.5px]'
                : '!rounded-[17.5px]'
            }`}
          >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className={`relative transition-all ${
              theme === 'classic'
                ? 'rounded-2xl bg-slate-950 p-2.5 flex flex-col gap-2'
                : theme === 'fulldark'
                ? 'rounded-[28px] bg-[#121215] p-3 flex flex-col gap-2'
                : 'rounded-2xl bg-[#16161a] p-2.5 flex flex-col gap-2'
            }`}
          >
            {/* Decorative Graphics & Dual Laser Animation Layer (clipped to form bounds without clipping upward popovers) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[inherit] overflow-hidden z-0"
            >
              {/* Top & Bottom Animated Laser Sweep Beams */}
              <div className="mc-laser-line" />
              <div className="mc-laser-line-bottom" />

              {/* Subtle Cybernetic Corner Reticle Graphics */}
              <svg
                className="absolute top-1.5 left-1.5 w-3.5 h-3.5 text-cyan-400/45"
                viewBox="0 0 16 16"
                fill="none"
              >
                <path
                  d="M1 6V2C1 1.44772 1.44772 1 2 1H6"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
              <svg
                className="absolute top-1.5 right-1.5 w-3.5 h-3.5 text-violet-400/45"
                viewBox="0 0 16 16"
                fill="none"
              >
                <path
                  d="M15 6V2C15 1.44772 14.5523 1 14 1H10"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
              <svg
                className="absolute bottom-1.5 left-1.5 w-3.5 h-3.5 text-emerald-400/40"
                viewBox="0 0 16 16"
                fill="none"
              >
                <path
                  d="M1 10V14C1 14.5523 1.44772 15 2 15H6"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
              <svg
                className="absolute bottom-1.5 right-1.5 w-3.5 h-3.5 text-cyan-400/45"
                viewBox="0 0 16 16"
                fill="none"
              >
                <path
                  d="M15 10V14C15 14.5523 14.5523 15 14 15H10"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            {/* Hidden File Input for Attachments (JPG, PNG, WebP, GIF, PDF, MD, TXT) */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.md,.markdown,.txt,image/*,application/pdf,text/plain,text/markdown"
              onChange={handleFilePick}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            />

            {/* Attachment Processing Loading Banner */}
            {attachmentLoading && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-800/90 border border-zinc-700/60 text-xs text-zinc-300 animate-pulse mb-1">
                <Loader2 size={13} className="animate-spin text-cyan-400" />
                <span>Reading and optimizing attached file...</span>
              </div>
            )}

            {/* Attachment Error Banner */}
            {attachmentError && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-rose-950/80 border border-rose-500/40 text-xs text-rose-200 mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertCircle size={13} className="text-rose-400 shrink-0" />
                  <span className="truncate">{attachmentError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachmentError(null)}
                  className="p-0.5 hover:text-white text-rose-300 transition-colors"
                  aria-label="Dismiss error"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            {/* Voice AI Error Banner */}
            {voiceAiError && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-rose-950/80 border border-rose-500/40 text-xs text-rose-200 mb-1 shadow-sm">
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertCircle size={13} className="text-rose-400 shrink-0" />
                  <span className="truncate">{voiceAiError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setVoiceAiError(null)}
                  className="p-0.5 hover:text-white text-rose-300 transition-colors"
                  aria-label="Dismiss Voice AI error"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            {/* Voice AI Status Indicator Chip (Compact speaker + subtle pulse + stop/mute button) */}
            {voiceAiEnabled && (voiceAiLoading || voiceAiPlaying) && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-purple-950/70 border border-purple-500/40 text-xs text-purple-200 mb-1 shadow-sm animate-in fade-in">
                <div className="flex items-center gap-2 min-w-0">
                  <Volume2
                    size={13}
                    className={`text-purple-400 shrink-0 ${voiceAiPlaying ? 'animate-pulse' : ''}`}
                  />
                  <span className="truncate font-medium text-[11.5px]">
                    {voiceAiLoading
                      ? `Synthesizing voice with ${voiceAiEngine === 'edge' ? 'Edge TTS' : 'Cloud Voice AI'}...`
                      : `Speaking response with ${voiceAiEngine === 'edge' ? 'Edge TTS' : 'Cloud Voice AI'}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={stopVoiceAiAudio}
                  className="px-2 py-0.5 rounded-md bg-purple-900/80 hover:bg-purple-800 text-purple-200 hover:text-white transition-colors flex items-center gap-1 text-[11px] font-medium shrink-0 border border-purple-500/30"
                  title="Stop speech"
                  aria-label="Stop speech"
                >
                  <Square size={9} className="fill-current" />
                  <span>Stop</span>
                </button>
              </div>
            )}

            {/* Attached File Preview Chip */}
            {attachedFile && !attachmentLoading && (
              <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-zinc-900/95 border border-zinc-700/80 text-xs text-zinc-200 mb-1 shadow-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  {attachedFile.type === 'image' && attachedFile.dataUrl ? (
                    <div className="relative w-9 h-9 rounded-lg overflow-hidden border border-zinc-700/70 shrink-0 bg-black/40">
                      <img
                        src={attachedFile.dataUrl}
                        alt={attachedFile.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-zinc-800 border border-zinc-700/70 flex items-center justify-center text-cyan-400 shrink-0">
                      <FileText size={16} />
                    </div>
                  )}
                  <div className="min-w-0 flex flex-col">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="font-semibold text-zinc-100 truncate max-w-[180px] sm:max-w-[280px]">
                        {attachedFile.name}
                      </span>
                      <span className="text-[10px] text-zinc-400 font-mono">
                        ({formatAttachmentSize(attachedFile.size)})
                      </span>
                    </div>
                    <div className="text-[10.5px] text-zinc-400 flex items-center gap-1.5 flex-wrap">
                      {attachedFile.type === 'image' ? (
                        <>
                          {attachedFile.width && attachedFile.height && (
                            <span>{attachedFile.width} × {attachedFile.height}px</span>
                          )}
                          {attachedFile.resized && (
                            <span className="text-cyan-300 bg-cyan-950/80 px-1.5 py-0.2 rounded border border-cyan-500/40 text-[9.5px] font-mono">
                              Resized to 1024px for efficiency
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-zinc-400">
                          {attachedFile.extension?.toUpperCase() || 'DOC'} document attached
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedFile(null)}
                  className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors"
                  title="Remove attachment"
                  aria-label="Remove attachment"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {/* Web Fetcher Pinned Page Chip (only shown while Web Fetcher mode is active) */}
            {webFetcherEnabled && webFetcherPinnedPage && (
              <div className="flex flex-wrap items-center gap-1.5 mb-1.5 px-1">
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border shadow-sm ${
                    theme === 'classic'
                      ? 'bg-teal-950/70 text-teal-200 border-teal-500/40'
                      : theme === 'fulldark'
                      ? 'bg-[#1f1f1f] text-[#e4e4e7] border-[#3f3f46]'
                      : 'bg-teal-950/50 text-teal-200 border-teal-500/30'
                  }`}
                >
                  <span className="truncate max-w-[240px] sm:max-w-[360px]">
                    Pinned page: {getPinnedPageDomain(webFetcherPinnedPage.url)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setWebFetcherPinnedPage(null);
                      setWebFetcherOriginalPage(null);
                    }}
                    className="ml-0.5 px-1 rounded hover:bg-teal-500/20 text-teal-300 hover:text-white transition-colors font-mono text-xs leading-none"
                    title="Clear pinned page"
                    aria-label="Clear pinned page"
                  >
                    [×]
                  </button>
                </div>
                {webFetcherOriginalPage && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleBackToOriginalPinnedPage}
                    className="px-2 py-1 rounded-lg text-xs font-medium border border-zinc-700 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Back to list
                  </button>
                )}
              </div>
            )}

            {/* Input Textarea & Top-Right More Options Button */}
            <div className="relative flex items-start">
              <textarea
                ref={textareaRef}
                data-palette-input="true"
                value={input}
                onChange={handleInputChange}
                onSelect={(e) => {
                  const target = e.currentTarget;
                  const nextTrigger = detectPaletteTrigger(target.value, target.selectionStart ?? target.value.length);
                  if (!nextTrigger && paletteTrigger) {
                    paletteButtonInsertRef.current = null;
                    setPaletteTrigger(null);
                  }
                }}
                onPaste={handleInputPaste}
                onKeyDown={(e) => {
                  if (paletteTrigger) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      if (paletteItems.length > 0) {
                        setPaletteSelectedIndex((prev) => (prev + 1) % paletteItems.length);
                      }
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      if (paletteItems.length > 0) {
                        setPaletteSelectedIndex((prev) => (prev - 1 + paletteItems.length) % paletteItems.length);
                      }
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      handleDismissPalette();
                      return;
                    }
                    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && paletteItems.length > 0) {
                      e.preventDefault();
                      const chosen = paletteItems[paletteSelectedIndex] || paletteItems[0];
                      if (chosen) handleSelectPaletteItem(chosen);
                      return;
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder={
                  deepResearchEnabled
                    ? 'Ask a deep research question (JARVIS Multi-Agent will investigate)...'
                    : imageGenEnabled
                    ? 'Describe the image you want to generate...'
                    : tutorEnabled
                    ? 'Ask your tutor a question...'
                    : interviewEnabled
                    ? activeInterviewSession
                      ? 'Type your interview answer, or say "end interview" for feedback...'
                      : 'e.g. Interview me for Senior Frontend Dev, or interview me to design a logo...'
                    : automationEnabled
                    ? 'Describe a goal to automate, or ask for a plan change...'
                    : autoRouteEnabled
                    ? 'Auto Router ON — ask anything, or type / for modes & @ for context...'
                    : 'Ask NEXUS AI anything... (type / for modes, @ for context)'
                }
                aria-label={
                  deepResearchEnabled
                    ? 'Ask a deep research question'
                    : imageGenEnabled
                    ? 'Describe image prompt'
                    : tutorEnabled
                    ? 'Message your tutor'
                    : interviewEnabled
                    ? 'Answer your interviewer'
                    : automationEnabled
                    ? 'Describe your automation'
                    : 'Message NEXUS AI'
                }
                rows={1}
                disabled={loading}
                className={`w-full bg-transparent text-[14.5px] font-medium leading-relaxed resize-none outline-none px-2 pt-1 pb-1 ai-user-query-input ${
                  activeSpecialistMode || enabledSkillsCount > 0 ? 'pr-36 sm:pr-44' : 'pr-11'
                } min-h-[44px] max-h-[180px] ${
                  theme === 'classic'
                    ? 'text-white placeholder-cyan-300/40'
                    : theme === 'fulldark'
                    ? 'text-[#ececec] placeholder-[#737373]'
                    : 'text-zinc-100 placeholder-zinc-500'
                }`}
              />

              {/* Expandable More Options (▲) Button & Popup in Top-Right with Active Mode Chip */}
              <div ref={moreOptionsRef} className="absolute right-1 top-1 z-20 flex items-center gap-1.5">
                {/* Active Skills Status Chip (hidden on mobile when a specialist mode chip is also shown to prevent crowding at 360px) */}
                {enabledSkillsCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      playTapSound();
                      setSkillsLimitWarning(null);
                      setSkillsPanelOpen(true);
                      setMoreOptionsOpen(true);
                    }}
                    title={`${enabledSkillsCount} active skill${enabledSkillsCount === 1 ? '' : 's'} (~${approxSkillTokensK}k tokens). Tap to manage.`}
                    aria-label={`Active skills: ${enabledSkillsCount}`}
                    className={`${
                      activeSpecialistMode ? 'hidden sm:inline-flex' : 'inline-flex'
                    } items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium border transition-all cursor-pointer active:scale-95 ${
                      theme === 'classic'
                        ? 'bg-cyan-950/80 text-cyan-200 border-cyan-500/40 hover:bg-cyan-900/80'
                        : theme === 'fulldark'
                        ? 'bg-[#262626] text-[#e4e4e7] border-[#3f3f46] hover:bg-[#303030]'
                        : 'bg-cyan-950/60 text-cyan-200 border-cyan-500/40 hover:bg-cyan-900/60'
                    }`}
                  >
                    <Sparkles size={10} className="text-cyan-400 shrink-0" />
                    <span className="leading-none whitespace-nowrap select-none">
                      Skills · {enabledSkillsCount}
                    </span>
                  </button>
                )}

                {/* Active Mode Indicator Chip (shows currently active mode; one-tap to dismiss) */}
                {activeSpecialistMode && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      activeSpecialistMode.toggle();
                    }}
                    title={`Turn off ${activeSpecialistMode.name} (click to disable)`}
                    aria-label={`Turn off ${activeSpecialistMode.name}`}
                    className={`group inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium border transition-all cursor-pointer active:scale-95 animate-in fade-in zoom-in-95 duration-150 ${activeSpecialistMode.color}`}
                  >
                    <span className="leading-none whitespace-nowrap select-none">{activeSpecialistMode.name}</span>
                    <X
                      size={11}
                      className="opacity-65 group-hover:opacity-100 group-hover:scale-110 transition-all shrink-0 ml-0.5"
                    />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setMoreOptionsOpen((prev) => !prev)}
                  className={`text-xs p-1.5 rounded-lg border transition-all flex items-center justify-center gap-1 ${
                    moreOptionsOpen || autoRouteEnabled || architectEnabled || dataAnalysisEnabled || multiChatEnabled || voiceAiEnabled || coderEnabled || webFetcherEnabled || wikimediaEnabled || scholarEnabled || tutorEnabled || interviewEnabled || automationEnabled || newAgentEnabled || swarmLiveEnabled || commanderEnabled
                      ? theme === 'classic'
                        ? 'bg-cyan-500/15 text-cyan-200 border-cyan-500/40 shadow-[0_0_8px_rgba(6,182,212,0.2)]'
                        : theme === 'fulldark'
                        ? 'bg-[#2a2a2a] text-[#ececec] border-[#444]'
                        : 'bg-zinc-800 text-zinc-200 border-zinc-700 shadow-sm'
                      : theme === 'classic'
                      ? 'text-cyan-300/70 border-transparent hover:text-cyan-200 hover:bg-cyan-950/40'
                      : theme === 'fulldark'
                      ? 'text-[#a1a1aa] border-transparent hover:text-[#ececec] hover:bg-[#2a2a2a]'
                      : 'text-zinc-400 border-transparent hover:text-zinc-300 hover:bg-zinc-800/60'
                  }`}
                  title={
                    moreOptionsOpen
                      ? 'Close quick modes menu'
                      : 'Specialist Modes (mutually exclusive): Auto Router, Architect, Data Analysis, Multi Chat, Voice AI, Coder, Web Fetcher, Wikimedia, Scholar, Tutor, Interview Coach, Automation, New Agent, Swarm Live, Commander'
                  }
                  aria-label="More options"
                  aria-expanded={moreOptionsOpen}
                >
                  <ChevronUp
                    size={14}
                    className={`transition-transform duration-200 ${
                      moreOptionsOpen ? 'rotate-180 text-cyan-400' : ''
                    }`}
                  />
                  {(autoRouteEnabled || architectEnabled || dataAnalysisEnabled || multiChatEnabled || voiceAiEnabled || coderEnabled || webFetcherEnabled || wikimediaEnabled || scholarEnabled || tutorEnabled || interviewEnabled || automationEnabled || newAgentEnabled || swarmLiveEnabled || commanderEnabled) && (
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.8)]" />
                  )}
                </button>

                {/* Popup Menu */}
                {moreOptionsOpen && (
                  <div
                    className={`absolute bottom-full mb-3 right-0 w-64 sm:w-[268px] p-2 rounded-2xl border shadow-2xl backdrop-blur-xl z-50 flex flex-col max-h-[220px] overflow-hidden ${
                      theme === 'classic'
                        ? 'bg-slate-900/95 border-cyan-500/40 shadow-[0_8px_30px_rgba(6,182,212,0.25)]'
                        : theme === 'fulldark'
                        ? 'bg-[#1a1a1a] border-[#333] shadow-2xl'
                        : 'bg-zinc-900/95 border-zinc-700/80 shadow-2xl'
                    }`}
                  >
                    {/* Fixed Header */}
                    <div className="shrink-0 px-2 py-1 flex items-center justify-between border-b border-zinc-800/80 mb-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          Specialist Modes
                        </span>
                        <span className="text-[9.5px] text-zinc-500 font-mono">
                          (1 active)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOptionsOpen(false);
                          setSettingsOpen(true);
                        }}
                        className="text-[10px] text-cyan-400 hover:underline flex items-center gap-1"
                      >
                        <SettingsIcon size={10} />
                        <span>Settings</span>
                      </button>
                    </div>

                    {/* Internal Scrollable Specialist Items List */}
                    <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-1 specialist-popup-scroll">
                      {/* 0. Attach File Action (One-tap action: opens file picker & closes popup) */}
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOptionsOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="w-full p-2 rounded-xl border border-transparent hover:bg-zinc-800/60 text-zinc-300 text-left flex items-center justify-between transition-all group cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg grid place-items-center shrink-0 bg-zinc-800 text-zinc-400 group-hover:bg-cyan-500/20 group-hover:text-cyan-300 transition-colors">
                            <Paperclip size={13} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                              <span>Attach</span>
                              <span className="text-[9px] font-mono text-zinc-500 uppercase px-1 py-0.2 rounded bg-zinc-800/80">
                                File
                              </span>
                            </div>
                            <div className="text-[10.5px] text-zinc-400 truncate">
                              Add an image, PDF, or text file
                            </div>
                          </div>
                        </div>
                        <div className="text-[10px] text-cyan-400 opacity-80 group-hover:opacity-100 font-mono px-1.5 py-0.5 rounded bg-cyan-950/40 border border-cyan-500/20 shrink-0">
                          Pick
                        </div>
                      </button>

                      {/* 0a. Live AI Canvas Studio Action (One-tap action: opens Split-Screen Artifact Studio) */}
                      <button
                        type="button"
                        onClick={() => {
                          setMoreOptionsOpen(false);
                          handleOpenGlobalCanvas();
                        }}
                        className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all group cursor-pointer ${
                          canvasOpen
                            ? 'border-cyan-500/40 bg-cyan-950/30 text-cyan-200'
                            : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg grid place-items-center shrink-0 bg-zinc-800 text-cyan-400 group-hover:bg-cyan-500/20 group-hover:text-cyan-300 transition-colors">
                            <Code2 size={13} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                              <span>Live AI Canvas</span>
                              <span className="text-[9px] font-mono text-cyan-400 uppercase px-1 py-0.2 rounded bg-cyan-950/60 border border-cyan-500/20">
                                Studio
                              </span>
                            </div>
                            <div className="text-[10.5px] text-zinc-400 truncate">
                              Interactive apps, code, SVG &amp; live preview
                            </div>
                          </div>
                        </div>
                        <div className="text-[10px] text-cyan-400 opacity-80 group-hover:opacity-100 font-mono px-1.5 py-0.5 rounded bg-cyan-950/40 border border-cyan-500/20 shrink-0">
                          Open
                        </div>
                      </button>

                      {/* 0b. Skills Add-On Row & Inline Accordion */}
                      <div className="flex flex-col gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playTapSound();
                            setSkillsLimitWarning(null);
                            setSkillsPanelOpen((prev) => !prev);
                          }}
                          className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                            enabledSkillsCount > 0
                              ? theme === 'classic'
                                ? 'border-cyan-500/40 bg-cyan-950/30 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.1)]'
                                : theme === 'fulldark'
                                ? 'border-[#3a3a3a] bg-[#242424] text-[#ececec]'
                                : 'border-cyan-500/40 bg-cyan-950/25 text-cyan-200'
                              : theme === 'classic'
                              ? 'border-transparent hover:bg-slate-800/70 text-slate-200'
                              : theme === 'fulldark'
                              ? 'border-transparent hover:bg-[#242424] text-[#d4d4d8]'
                              : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                                enabledSkillsCount > 0
                                  ? theme === 'fulldark'
                                    ? 'bg-[#333] text-cyan-300 border border-[#4a4a4a]'
                                    : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                                  : theme === 'fulldark'
                                  ? 'bg-[#262626] text-[#a1a1aa]'
                                  : 'bg-zinc-800 text-zinc-400'
                              }`}
                            >
                              <Sparkles size={13} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                                <span>Skills</span>
                                {enabledSkillsCount > 0 && (
                                  <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-500/40">
                                    ON
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-zinc-400 truncate">
                                {enabledSkillsCount === 0
                                  ? 'Add repo skills in Settings'
                                  : `${enabledSkillsCount} ON · ~${approxSkillTokensK}k tokens`}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 ml-1">
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                                enabledSkillsCount > 0
                                  ? 'bg-cyan-950/70 text-cyan-300 border-cyan-500/40'
                                  : theme === 'fulldark'
                                  ? 'bg-[#262626] text-[#a1a1aa] border-[#383838]'
                                  : 'bg-zinc-800/80 text-zinc-400 border-zinc-700/60'
                              }`}
                            >
                              {enabledSkillsCount} / {MAX_ENABLED_SKILLS}
                            </span>
                            <ChevronDown
                              size={13}
                              className={`text-zinc-400 transition-transform duration-150 ${
                                skillsPanelOpen ? 'rotate-180 text-cyan-300' : ''
                              }`}
                            />
                          </div>
                        </button>

                        {skillsPanelOpen && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`p-2 rounded-xl border space-y-1.5 text-xs ${
                              theme === 'classic'
                                ? 'bg-slate-950/90 border-cyan-500/30 text-slate-200'
                                : theme === 'fulldark'
                                ? 'bg-[#141414] border-[#2e2e2e] text-[#e4e4e7]'
                                : 'bg-zinc-950/80 border-zinc-800 text-zinc-200'
                            }`}
                          >
                            {savedSkills.length === 0 ? (
                              <div className="py-1.5 px-1 text-[11px] text-zinc-400 text-center">
                                No skills yet.
                              </div>
                            ) : (
                              <div className="space-y-1">
                                {savedSkills.map((skill) => (
                                  <div
                                    key={skill.id}
                                    onClick={(e) => handleToggleSkillInAssistant(e, skill)}
                                    className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                      skill.enabled
                                        ? theme === 'classic'
                                          ? 'border-cyan-500/40 bg-cyan-950/30 text-cyan-100'
                                          : theme === 'fulldark'
                                          ? 'border-[#3f3f46] bg-[#222] text-white'
                                          : 'border-cyan-500/35 bg-cyan-950/20 text-zinc-100'
                                        : theme === 'fulldark'
                                        ? 'border-transparent hover:bg-[#1f1f1f] text-[#a1a1aa]'
                                        : 'border-transparent hover:bg-zinc-900 text-zinc-300'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="text-[11px] font-medium truncate text-zinc-100">
                                        {skill.name}
                                      </div>
                                      <div className="text-[9.5px] font-mono text-zinc-400">
                                        {formatSkillChars(skill.chars || skill.text.length)}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={skill.enabled}
                                      aria-label={`Toggle skill ${skill.name}`}
                                      onClick={(e) => handleToggleSkillInAssistant(e, skill)}
                                      className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                                        skill.enabled ? 'bg-cyan-500' : 'bg-zinc-700'
                                      }`}
                                    >
                                      <div
                                        className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                                          skill.enabled ? 'translate-x-4' : 'translate-x-0'
                                        }`}
                                      />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {skillsLimitWarning && (
                              <div className="px-2 py-1 rounded-lg bg-amber-950/70 border border-amber-500/40 text-[10.5px] text-amber-200 leading-snug">
                                {skillsLimitWarning}
                              </div>
                            )}

                            <div className="pt-1 border-t border-zinc-800/80 flex items-center justify-end">
                              <Link
                                to="/settings?tab=skills"
                                onClick={() => setMoreOptionsOpen(false)}
                                className="text-[10.5px] font-medium text-cyan-400 hover:text-cyan-300 hover:underline flex items-center gap-1"
                              >
                                <span>Manage skills in Settings →</span>
                              </Link>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* 0c. Smart Auto Router Toggle */}
                      <button
                        type="button"
                        onClick={toggleAutoRoute}
                        className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                          autoRouteEnabled
                            ? 'border-sky-500/40 bg-sky-950/30 text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.12)]'
                            : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                              autoRouteEnabled
                                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                                : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            <Wand2 size={13} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                              <span>Auto Router</span>
                              {autoRouteEnabled && (
                                <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-sky-950 text-sky-300 border border-sky-500/40">
                                  ON
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-zinc-400 truncate">
                              Auto-pick Search, Coder, Scholar or Image
                            </div>
                          </div>
                        </div>
                        <div
                          className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            autoRouteEnabled ? 'bg-sky-500' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                              autoRouteEnabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </button>

                      {/* 0d. Document Library Knowledge Base Toggle */}
                      <button
                        type="button"
                        onClick={toggleKnowledgeBase}
                        className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                          knowledgeBaseEnabled
                            ? 'border-amber-500/40 bg-amber-950/30 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.12)]'
                            : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                              knowledgeBaseEnabled
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            <Database size={13} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                              <span>Document Library</span>
                              {knowledgeBaseEnabled && (
                                <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-500/40">
                                  ON
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-zinc-400 truncate tabular-nums">
                              {libraryDocs.length > 0
                                ? `${libraryDocs.filter((d) => d.enabledForJarvis).length} active doc${libraryDocs.filter((d) => d.enabledForJarvis).length === 1 ? '' : 's'} · @doc citations`
                                : 'Upload docs in Settings → Library'}
                            </div>
                          </div>
                        </div>
                        <div
                          className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            knowledgeBaseEnabled ? 'bg-amber-500' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                              knowledgeBaseEnabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </button>

                      {/* 1. Architect Toggle */}
                    <button
                      type="button"
                      onClick={toggleArchitect}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        architectEnabled
                          ? 'border-amber-500/40 bg-amber-950/30 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.1)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            architectEnabled
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Layers size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Architect</span>
                            {architectEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-amber-950 text-amber-400 border border-amber-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            SVG Diagrams &amp; Blueprints
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          architectEnabled ? 'bg-amber-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            architectEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 2. Data Analysis Toggle */}
                    <button
                      type="button"
                      onClick={toggleDataAnalysis}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        dataAnalysisEnabled
                          ? 'border-sky-500/40 bg-sky-950/30 text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.1)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            dataAnalysisEnabled
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <BarChart3 size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Data Analysis</span>
                            {dataAnalysisEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-sky-950 text-sky-400 border border-sky-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            Charts &amp; Visual Metrics
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          dataAnalysisEnabled ? 'bg-sky-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            dataAnalysisEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 3. Multi Chat Toggle */}
                    <button
                      type="button"
                      onClick={toggleMultiChat}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        multiChatEnabled
                          ? 'border-cyan-500/40 bg-cyan-950/30 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.1)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            multiChatEnabled
                              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <MessagesSquare size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Multi Chat</span>
                            {multiChatEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-400 border border-cyan-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            3-Persona Sequential Panel
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          multiChatEnabled ? 'bg-cyan-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            multiChatEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 3b. Voice AI Toggle with 5-second hold engine switch */}
                    <button
                      type="button"
                      onClick={(e) => {
                        if (voiceAiHoldTriggeredRef.current) {
                          e.preventDefault();
                          e.stopPropagation();
                          return;
                        }
                        toggleVoiceAi();
                      }}
                      onPointerDown={handleVoiceAiHoldStart}
                      onPointerUp={handleVoiceAiHoldEnd}
                      onPointerLeave={handleVoiceAiHoldEnd}
                      onPointerCancel={handleVoiceAiHoldEnd}
                      onContextMenu={(e) => e.preventDefault()}
                      style={{ WebkitTouchCallout: 'none', userSelect: 'none', touchAction: 'manipulation' }}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all select-none ${
                        voiceAiEnabled
                          ? 'border-purple-500/40 bg-purple-950/30 text-purple-200 shadow-[0_0_10px_rgba(168,85,247,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                      title="Tap to toggle Voice AI on/off. Press and hold 5 seconds to switch between Cloud Voice AI and Edge TTS."
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            voiceAiEnabled
                              ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Volume2 size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Voice AI</span>
                            {voiceAiEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-purple-950 text-purple-400 border border-purple-500/40">
                                ON ({voiceAiEngine === 'edge' ? 'Edge' : 'Cloud'})
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            {voiceAiEngine === 'edge' ? 'Microsoft Edge TTS' : 'Cloud Voice Neural Speech'} (hold 5s to switch)
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          voiceAiEnabled ? 'bg-purple-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            voiceAiEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 4. Coder Toggle */}
                    <button
                      type="button"
                      onClick={toggleCoder}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        coderEnabled
                          ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.1)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            coderEnabled
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Code2 size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Coder</span>
                            {coderEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-400 border border-emerald-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            Research-grounded code
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          coderEnabled ? 'bg-emerald-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            coderEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 5. Web Fetcher Toggle */}
                    <button
                      type="button"
                      onClick={toggleWebFetcher}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        webFetcherEnabled
                          ? 'border-teal-500/40 bg-teal-950/30 text-teal-200 shadow-[0_0_10px_rgba(20,184,166,0.1)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            webFetcherEnabled
                              ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Globe size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Web Fetcher</span>
                            {webFetcherEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-teal-950 text-teal-400 border border-teal-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            Read any webpage URL
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          webFetcherEnabled ? 'bg-teal-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            webFetcherEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 6. Wikimedia Toggle */}
                    <button
                      type="button"
                      onClick={toggleWikimedia}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        wikimediaEnabled
                          ? 'border-violet-500/40 bg-violet-950/30 text-violet-200 shadow-[0_0_10px_rgba(139,92,246,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            wikimediaEnabled
                              ? 'bg-violet-500/20 text-violet-300 border border-violet-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <ImageIcon size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Wikimedia</span>
                            {wikimediaEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-violet-950 text-violet-400 border border-violet-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            5 real images from Wikimedia
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          wikimediaEnabled ? 'bg-violet-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            wikimediaEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 6.5 Scholar Toggle */}
                    <button
                      type="button"
                      onClick={toggleScholar}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        scholarEnabled
                          ? 'border-amber-500/40 bg-amber-950/30 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            scholarEnabled
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <BookOpen size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>📚 Scholar</span>
                            {scholarEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-amber-950 text-amber-400 border border-amber-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            Academic papers & citations
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          scholarEnabled ? 'bg-amber-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            scholarEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 6.6 Tutor Toggle */}
                    <button
                      type="button"
                      onClick={toggleTutor}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        tutorEnabled
                          ? 'border-lime-500/40 bg-lime-950/30 text-lime-200 shadow-[0_0_10px_rgba(132,204,22,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            tutorEnabled
                              ? 'bg-lime-500/20 text-lime-300 border border-lime-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <GraduationCap size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>🎓 Tutor</span>
                            {tutorEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-lime-950 text-lime-400 border border-lime-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            Socratic lessons with stages
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          tutorEnabled ? 'bg-lime-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            tutorEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 6.65 Interview Coach Toggle */}
                    <button
                      type="button"
                      onClick={toggleInterview}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        interviewEnabled
                          ? 'border-fuchsia-500/40 bg-fuchsia-950/30 text-fuchsia-200 shadow-[0_0_10px_rgba(217,70,239,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            interviewEnabled
                              ? 'bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Briefcase size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Interview Coach</span>
                            {interviewEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-fuchsia-950 text-fuchsia-300 border border-fuchsia-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            Job mock, discovery & scorecard
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          interviewEnabled ? 'bg-fuchsia-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            interviewEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 6.7 Automation Toggle */}
                    <button
                      type="button"
                      onClick={toggleAutomation}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        automationEnabled
                          ? 'border-cyan-500/40 bg-cyan-950/30 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            automationEnabled
                              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Bot size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Automation</span>
                            {automationEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-400 border border-cyan-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            Goal to reviewed workflow
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          automationEnabled ? 'bg-cyan-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            automationEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 7. New Agent Toggle */}
                    <button
                      type="button"
                      onClick={toggleNewAgent}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        newAgentEnabled
                          ? 'border-rose-500/40 bg-rose-950/30 text-rose-200 shadow-[0_0_10px_rgba(244,63,94,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            newAgentEnabled
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Layers3 size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>New Agent</span>
                            {newAgentEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-rose-950 text-rose-400 border border-rose-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            Dynamic 3-specialist pipeline
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          newAgentEnabled ? 'bg-rose-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            newAgentEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 8. Swarm Live Toggle */}
                    <button
                      type="button"
                      onClick={toggleSwarmLive}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        swarmLiveEnabled
                          ? 'border-red-500/40 bg-red-950/30 text-red-200 shadow-[0_0_10px_rgba(239,68,68,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            swarmLiveEnabled
                              ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Radio size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Swarm Live</span>
                            {swarmLiveEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-red-950 text-red-400 border border-red-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            20+ Agent Live Debate Feed
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          swarmLiveEnabled ? 'bg-red-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            swarmLiveEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>

                    {/* 9. Commander Toggle */}
                    <button
                      type="button"
                      onClick={toggleCommander}
                      className={`w-full p-2 rounded-xl border text-left flex items-center justify-between transition-all ${
                        commanderEnabled
                          ? 'border-indigo-500/40 bg-indigo-950/30 text-indigo-200 shadow-[0_0_10px_rgba(99,102,241,0.15)]'
                          : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                            commanderEnabled
                              ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <Shield size={13} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                            <span>Commander</span>
                            {commanderEnabled && (
                              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-500/40">
                                ON
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            3-Agent Tactical Pipeline
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-8 h-4 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                          commanderEnabled ? 'bg-indigo-500' : 'bg-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            commanderEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* One-time Hint Banner for AI Image Enhance */}
            {showImageEnhanceTip && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1 text-[11px] rounded-xl bg-purple-950/80 text-purple-200 border border-purple-500/30 mb-1 shadow-sm animate-in fade-in slide-in-from-bottom-1">
                <div className="flex items-center gap-1.5 truncate">
                  <Sparkles size={12} className="text-amber-400 shrink-0 animate-pulse" />
                  <span className="truncate">Tip: hold the Image button to enhance your prompt with AI</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowImageEnhanceTip(false);
                    storage.setAssistantImageEnhanceTipDismissed(true);
                  }}
                  className="text-purple-300/70 hover:text-purple-100 p-0.5 rounded shrink-0 transition-colors"
                  title="Dismiss tip"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            {/* Bottom Controls inside input box: Clean default trio (Deep Research, Web Search, Image) + Send/Stop */}
            <div
              className={`flex items-center justify-between pt-1 border-t gap-1.5 min-w-0 ${
                theme === 'classic'
                  ? 'border-cyan-500/20'
                  : theme === 'fulldark'
                  ? 'border-[#2e2e2e]'
                  : 'border-zinc-800/60'
              }`}
            >
              {/* Default Always-Visible Trio: Deep Research, Web Search & Image */}
              <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1 py-0.5">
                {/* Deep Research Toggle */}
                <button
                  type="button"
                  onClick={toggleDeepResearch}
                  disabled={tutorEnabled || interviewEnabled || automationEnabled}
                  className={`text-[11px] sm:text-xs px-1.5 sm:px-2.5 py-1.5 min-h-[34px] sm:min-h-0 rounded-lg border transition-all flex items-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap ${
                    tutorEnabled || interviewEnabled || automationEnabled
                      ? 'opacity-35 cursor-not-allowed border-transparent text-zinc-500 pointer-events-none'
                      : deepResearchEnabled
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 font-medium shadow-[0_0_10px_rgba(16,185,129,0.15)]'
                      : theme === 'classic'
                      ? 'text-cyan-300/70 border-transparent hover:text-cyan-200 hover:bg-cyan-950/40'
                      : theme === 'fulldark'
                      ? 'text-[#a1a1aa] border-transparent hover:text-[#ececec] hover:bg-[#2a2a2a]'
                      : 'text-zinc-400 border-transparent hover:text-zinc-300 hover:bg-zinc-800/60'
                  }`}
                  title={
                    tutorEnabled || interviewEnabled || automationEnabled
                      ? automationEnabled
                        ? 'Disabled while Automation is ON (turn off Automation to use Deep Research)'
                        : interviewEnabled
                        ? 'Disabled while Interview Coach is ON (turn off Interview Coach to use Deep Research)'
                        : 'Disabled while Tutor is ON (turn off Tutor to use Deep Research)'
                      : deepResearchEnabled
                      ? 'Deep Research is ON: routes queries through JARVIS multi-agent research pipeline (Planner → Researcher → Fact Checker → Advisor → Reviewer → Synthesizer)'
                      : 'Deep Research is OFF: standard assistant responses'
                  }
                >
                  <FlaskConical
                    size={12}
                    className={deepResearchEnabled ? 'text-emerald-400 shrink-0' : 'text-zinc-400 shrink-0'}
                  />
                  <span>Deep Research</span>
                  {deepResearchEnabled && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)] shrink-0" />
                  )}
                </button>

                {/* Web Search Toggle (Tap to toggle / Hold for Extended Search) */}
                <button
                  type="button"
                  onClick={handleWebSearchClick}
                  onPointerDown={handleWebSearchPointerDown}
                  onPointerUp={cancelWebSearchPointer}
                  onPointerLeave={cancelWebSearchPointer}
                  onPointerCancel={cancelWebSearchPointer}
                  onContextMenu={(e) => e.preventDefault()}
                  disabled={deepResearchEnabled || architectEnabled || dataAnalysisEnabled || tutorEnabled || interviewEnabled || automationEnabled}
                  style={{ WebkitTouchCallout: 'none', userSelect: 'none' }}
                  className={`text-[11px] sm:text-xs px-1.5 sm:px-2.5 py-1.5 min-h-[34px] sm:min-h-0 rounded-lg border transition-all flex items-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap select-none ${
                    deepResearchEnabled || architectEnabled || dataAnalysisEnabled || tutorEnabled || interviewEnabled || automationEnabled
                      ? 'opacity-35 cursor-not-allowed border-transparent text-zinc-500 pointer-events-none'
                      : webSearchEnabled && webSearchExtendedEnabled
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50 shadow-[0_0_10px_rgba(6,182,212,0.25)] font-medium'
                      : webSearchEnabled
                      ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                      : theme === 'classic'
                      ? 'text-cyan-300/70 border-transparent hover:text-cyan-200 hover:bg-cyan-950/40'
                      : theme === 'fulldark'
                      ? 'text-[#a1a1aa] border-transparent hover:text-[#ececec] hover:bg-[#2a2a2a]'
                      : 'text-zinc-400 border-transparent hover:text-zinc-300 hover:bg-zinc-800/60'
                  }`}
                  title={
                    deepResearchEnabled
                      ? 'Disabled while Deep Research is ON (JARVIS pipeline includes multi-agent search internally)'
                      : architectEnabled
                      ? 'Disabled while Architect is ON (Specialist diagram agent active without automatic search)'
                      : dataAnalysisEnabled
                      ? 'Disabled while Data Analysis is ON (Specialist data agent active without automatic search)'
                      : tutorEnabled
                      ? 'Disabled while Tutor is ON (Socratic lessons run without automatic search)'
                      : interviewEnabled
                      ? 'Disabled while Interview Coach is ON (interviews run without automatic search)'
                      : automationEnabled
                      ? 'Disabled while Automation is ON (workflows manage their own web steps)'
                      : webSearchEnabled && webSearchExtendedEnabled
                      ? 'Web Search is ON (Extended Mode: 20 sources). Tap to toggle • Hold for Standard Search (10 sources).'
                      : webSearchEnabled
                      ? 'Web Search is ON (10 sources). Tap to toggle • Hold for Extended Search (20 sources).'
                      : 'Web Search is Auto. Tap to turn ON • Hold for Extended Search (20 sources).'
                  }
                >
                  <Globe
                    size={12}
                    className={
                      !deepResearchEnabled && !architectEnabled && !dataAnalysisEnabled && !tutorEnabled && !interviewEnabled && !automationEnabled && webSearchEnabled
                        ? webSearchExtendedEnabled
                          ? 'text-cyan-300 shrink-0'
                          : 'text-cyan-400 shrink-0'
                        : 'text-zinc-400 shrink-0'
                    }
                  />
                  <span>Web Search</span>
                  {!deepResearchEnabled && !architectEnabled && !dataAnalysisEnabled && !tutorEnabled && !interviewEnabled && !automationEnabled && webSearchEnabled && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        webSearchExtendedEnabled
                          ? 'bg-cyan-300 shadow-[0_0_6px_rgba(103,232,249,0.9)]'
                          : 'bg-cyan-400'
                      }`}
                    />
                  )}
                  {!deepResearchEnabled && !architectEnabled && !dataAnalysisEnabled && !tutorEnabled && !interviewEnabled && !automationEnabled && webSearchEnabled && webSearchExtendedEnabled && (
                    <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-cyan-500/30 text-cyan-200 border border-cyan-400/40 leading-none shrink-0">
                      20
                    </span>
                  )}
                </button>

                {/* Image Generation Toggle (Tap to toggle / Hold to AI Enhance) */}
                <button
                  type="button"
                  onClick={handleImageClick}
                  onPointerDown={handleImagePointerDown}
                  onPointerUp={cancelImagePointer}
                  onPointerLeave={cancelImagePointer}
                  onPointerCancel={cancelImagePointer}
                  onContextMenu={(e) => e.preventDefault()}
                  disabled={deepResearchEnabled || tutorEnabled || interviewEnabled || automationEnabled}
                  style={{ WebkitTouchCallout: 'none', userSelect: 'none' }}
                  className={`text-[11px] sm:text-xs px-1.5 sm:px-2.5 py-1.5 min-h-[34px] sm:min-h-0 rounded-lg border transition-all flex items-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap select-none ${
                    deepResearchEnabled || tutorEnabled || interviewEnabled || automationEnabled
                      ? 'opacity-35 cursor-not-allowed border-transparent text-zinc-500 pointer-events-none'
                      : imageGenEnabled
                      ? 'bg-purple-500/15 text-purple-300 border-purple-500/40 font-medium shadow-[0_0_10px_rgba(168,85,247,0.15)]'
                      : theme === 'classic'
                      ? 'text-cyan-300/70 border-transparent hover:text-cyan-200 hover:bg-cyan-950/40'
                      : theme === 'fulldark'
                      ? 'text-[#a1a1aa] border-transparent hover:text-[#ececec] hover:bg-[#2a2a2a]'
                      : 'text-zinc-400 border-transparent hover:text-zinc-300 hover:bg-zinc-800/60'
                  }`}
                  title={
                    tutorEnabled || interviewEnabled || automationEnabled
                      ? automationEnabled
                        ? 'Disabled while Automation is ON (turn off Automation to generate images)'
                        : interviewEnabled
                        ? 'Disabled while Interview Coach is ON (turn off Interview Coach to generate images)'
                        : 'Disabled while Tutor is ON (turn off Tutor to generate images)'
                      : 'Tap: use my exact prompt. Hold: Smart AI Enhance.'
                  }
                >
                  <ImageIcon
                    size={12}
                    className={!deepResearchEnabled && imageGenEnabled ? 'text-purple-400 shrink-0' : 'text-zinc-400 shrink-0'}
                  />
                  <span>Image</span>
                  {!deepResearchEnabled && imageGenEnabled && imageEnhanceEnabled && (
                    <Sparkles size={11} className="text-amber-400 animate-pulse shrink-0" />
                  )}
                  {!deepResearchEnabled && imageGenEnabled && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        imageEnhanceEnabled
                          ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]'
                          : 'bg-purple-400 shadow-[0_0_6px_rgba(192,132,252,0.8)]'
                      }`}
                    />
                  )}
                </button>

                {responseLanguage && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-md bg-zinc-800/80 text-zinc-300 border border-zinc-700/60 hover:border-zinc-600 transition-colors flex items-center gap-1 shrink-0 whitespace-nowrap"
                    title={`Response language set to ${responseLanguage}. Click to change in Settings.`}
                  >
                    <Languages size={11} className="text-cyan-400 shrink-0" />
                    <span>{responseLanguage}</span>
                  </button>
                )}
              </div>

              {/* Right: Stop Generation (when loading) or Send Button */}
              <div className="flex items-center gap-2 shrink-0">
                {loading ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    className="w-9 h-9 rounded-full flex items-center justify-center bg-rose-500/20 text-rose-300 border border-rose-500/50 hover:bg-rose-500 hover:text-white transition-all cursor-pointer active:scale-95 shadow-[0_0_16px_rgba(244,63,94,0.3)]"
                    title="Stop generating"
                    aria-label="Stop generating"
                  >
                    <Square size={13} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() && !attachedFile}
                    className={`w-9 h-9 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-all ${
                      input.trim() || attachedFile
                        ? theme === 'classic'
                          ? 'bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 hover:from-cyan-300 hover:to-blue-500 shadow-[0_0_18px_rgba(6,182,212,0.75)] cursor-pointer scale-105'
                          : theme === 'fulldark'
                          ? 'bg-white text-black hover:bg-neutral-200 shadow-[0_0_16px_rgba(255,255,255,0.55)] cursor-pointer scale-105'
                          : deepResearchEnabled
                          ? 'bg-gradient-to-br from-emerald-400 to-teal-600 text-white hover:from-emerald-300 hover:to-teal-500 cursor-pointer shadow-[0_0_18px_rgba(16,185,129,0.7)] scale-105'
                          : imageGenEnabled
                          ? 'bg-gradient-to-br from-purple-500 to-fuchsia-600 text-white hover:from-purple-400 hover:to-fuchsia-500 cursor-pointer shadow-[0_0_18px_rgba(168,85,247,0.7)] scale-105'
                          : tutorEnabled
                          ? 'bg-gradient-to-br from-lime-400 to-emerald-500 text-[#08120a] hover:from-lime-300 hover:to-emerald-400 cursor-pointer shadow-[0_0_18px_rgba(132,204,22,0.7)] scale-105'
                          : interviewEnabled
                          ? 'bg-gradient-to-br from-fuchsia-500 to-pink-500 text-white hover:from-fuchsia-400 hover:to-pink-400 cursor-pointer shadow-[0_0_18px_rgba(217,70,239,0.7)] scale-105'
                          : automationEnabled
                          ? 'bg-gradient-to-br from-cyan-400 to-teal-500 text-[#041316] hover:from-cyan-300 hover:to-teal-400 cursor-pointer shadow-[0_0_18px_rgba(34,211,238,0.7)] scale-105'
                          : 'bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-500 text-white hover:brightness-110 cursor-pointer shadow-[0_0_18px_rgba(99,102,241,0.65)] scale-105'
                        : theme === 'classic'
                        ? 'bg-cyan-950/40 text-cyan-700 cursor-not-allowed opacity-50 border border-cyan-500/10'
                        : theme === 'fulldark'
                        ? 'bg-[#333333] text-[#737373] cursor-not-allowed opacity-50'
                        : 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50'
                    }`}
                    aria-label="Send message"
                  >
                    <Send size={14} className="translate-x-px" />
                  </button>
                )}
              </div>
            </div>
          </form>
          </div>
          </div>

          {/* Subtext info with mobile safe-area inset */}
          <div className="text-center pt-2 pb-[max(0.125rem,env(safe-area-inset-bottom))] text-[11px] text-zinc-500 flex items-center justify-center gap-2 flex-wrap select-none">
            <button
              type="button"
              onClick={() => scrollToTop('smooth')}
              className="inline-flex items-center gap-1 font-semibold text-zinc-400 hover:text-zinc-200 active:text-white transition-all cursor-pointer group/scrolltop focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500 rounded px-1 -mx-1 py-0.5 active:scale-95 hover:underline underline-offset-2"
              title="Scroll to top of chat"
              aria-label="Scroll to top of chat"
            >
              <span>NEXUS AI</span>
              <ArrowUp
                size={10}
                className="opacity-60 group-hover/scrolltop:opacity-100 group-hover/scrolltop:-translate-y-0.5 transition-all text-zinc-400 group-hover/scrolltop:text-zinc-200"
              />
            </button>
            <span>·</span>
            <div className="relative inline-flex items-center" ref={bottomHistoryDropdownRef}>
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setSessions(loadChatSessions());
                  setBottomHistoryOpen((prev) => !prev);
                  setDeletingSessionId(null);
                  setHistoryOpen(false);
                }}
                className={`inline-flex items-center gap-1.5 min-h-[28px] px-2 py-0.5 rounded-lg transition-all cursor-pointer select-none ${
                  bottomHistoryOpen
                    ? theme === 'classic'
                      ? 'bg-cyan-950/80 text-cyan-200 border border-cyan-500/40'
                      : 'bg-zinc-800 text-white border border-zinc-700'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
                title="View saved chat history"
                aria-expanded={bottomHistoryOpen}
              >
                <History
                  size={12}
                  className={sessions.length > 0 ? 'text-cyan-400' : 'text-zinc-500'}
                />
                <span className={sessions.length > 0 ? 'text-zinc-400' : 'text-zinc-500'}>
                  Saved Chats
                </span>
                {sessions.length > 0 ? (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-cyan-950/80 text-cyan-300 border border-cyan-500/30">
                    {sessions.length}
                  </span>
                ) : (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-zinc-800/80 text-zinc-500 border border-zinc-700/40">
                    0
                  </span>
                )}
              </button>

              {/* Bottom Popup */}
              {bottomHistoryOpen && (
                <div
                  style={{ width: 'min(22rem, 92vw)', maxHeight: '60vh' }}
                  className={`absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-[min(22rem,92vw)] max-h-[60vh] rounded-xl shadow-2xl border z-50 flex flex-col overflow-hidden text-left animate-in fade-in zoom-in-95 duration-150 ${
                    theme === 'classic'
                      ? 'bg-[#091824]/98 border-cyan-500/40 backdrop-blur-md'
                      : theme === 'fulldark'
                      ? 'bg-[#18181b]/98 border-[#27272a] backdrop-blur-md'
                      : 'bg-zinc-900/98 border-zinc-800 backdrop-blur-md'
                  }`}
                >
                  {renderHistoryDropdownContent(() => setBottomHistoryOpen(false))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Settings Modal (Language, Permanent Memories, Theme, Modes) */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 md:p-6 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-2xl rounded-2xl border border-zinc-700/80 bg-[#161618] text-zinc-200 shadow-2xl flex flex-col max-h-[90vh] my-auto overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-start justify-between p-4 sm:p-6 pb-3 sm:pb-4 border-b border-zinc-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-zinc-800/80 border border-zinc-700/60 text-zinc-200">
                  <SettingsIcon size={18} className="text-cyan-400" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold px-headline-aurora">
                    AI Assistant Settings
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Customize visual theme, language, permanent memories, and specialist modes.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                title="Close settings"
              >
                <X size={18} />
              </button>
            </div>

            {/* Toast feedback inside modal if active */}
            {settingsSavedToast && (
              <div className="mx-4 sm:mx-6 mt-3 px-3.5 py-2 rounded-lg bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 text-xs flex items-center gap-2 shrink-0">
                <Check size={14} className="text-emerald-400 shrink-0" />
                <span>{settingsSavedToast}</span>
              </div>
            )}

            {/* Scrollable Content Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 specialist-popup-scroll">
              {/* Section 1: Visual Theme Selector */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Palette size={15} className="text-purple-400" />
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Visual Theme
                </h4>
              </div>
              <p className="text-xs text-zinc-400">
                Select your preferred visual aesthetic for the NEXUS AI Assistant.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {/* Theme 1: NEXUS Minimal (Claude style) */}
                <button
                  type="button"
                  onClick={() => handleThemeChange('minimal')}
                  className={`p-3.5 rounded-xl border text-left transition-all relative flex flex-col justify-between group ${
                    theme === 'minimal'
                      ? 'border-zinc-400 bg-zinc-800/90 shadow-md ring-1 ring-zinc-400/40'
                      : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium text-xs text-zinc-100">
                        NEXUS Minimal
                      </span>
                      {theme === 'minimal' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400 bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-700/50">
                          <Check size={10} /> Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed mb-3">
                      Claude-inspired neutral dark aesthetic with refined spacing and clean sans-serif typography.
                    </p>
                  </div>
                  {/* Visual preview swatch */}
                  <div className="h-6 w-full rounded-md bg-[#111113] border border-zinc-700/60 p-1 flex items-center gap-1">
                    <div className="h-full w-1/3 rounded bg-[#26262a]" />
                    <div className="h-full w-2/3 rounded bg-[#1e1e21]" />
                  </div>
                </button>

                {/* Theme 2: NEXUS Classic (Glassmorphic Space) */}
                <button
                  type="button"
                  onClick={() => handleThemeChange('classic')}
                  className={`p-3.5 rounded-xl border text-left transition-all relative flex flex-col justify-between group ${
                    theme === 'classic'
                      ? 'border-cyan-400 bg-cyan-950/40 shadow-[0_0_15px_rgba(6,182,212,0.2)] ring-1 ring-cyan-400/40'
                      : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium text-xs text-cyan-200">
                        NEXUS Classic
                      </span>
                      {theme === 'classic' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-300 bg-cyan-950/80 px-1.5 py-0.5 rounded border border-cyan-500/50">
                          <Check size={10} /> Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed mb-3">
                      Glassmorphic cosmic dark space theme with glowing cyan accents and deep stellar background.
                    </p>
                  </div>
                  {/* Visual preview swatch */}
                  <div className="h-6 w-full rounded-md bg-[#060b13] border border-cyan-500/30 p-1 flex items-center gap-1">
                    <div className="h-full w-1/3 rounded bg-cyan-900/60 border border-cyan-500/30" />
                    <div className="h-full w-2/3 rounded bg-slate-900/80 border border-cyan-500/20" />
                  </div>
                </button>

                {/* Theme 3: Full Dark (ChatGPT style) */}
                <button
                  type="button"
                  onClick={() => handleThemeChange('fulldark')}
                  className={`p-3.5 rounded-xl border text-left transition-all relative flex flex-col justify-between group ${
                    theme === 'fulldark'
                      ? 'border-zinc-400 bg-[#212121] shadow-md ring-1 ring-zinc-400/40'
                      : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium text-xs text-[#ececec]">
                        Full Dark
                      </span>
                      {theme === 'fulldark' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400 bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-700/50">
                          <Check size={10} /> Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed mb-3">
                      ChatGPT-style high-contrast pure dark mode with deep black backdrop and flat clean stream.
                    </p>
                  </div>
                  {/* Visual preview swatch */}
                  <div className="h-6 w-full rounded-md bg-[#0d0d0d] border border-[#2f2f2f] p-1 flex items-center gap-1">
                    <div className="h-full w-1/3 rounded bg-[#212121]" />
                    <div className="h-full w-2/3 rounded bg-[#2f2f2f]" />
                  </div>
                </button>
              </div>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section 1.5: Chat Appearance (Answers Only) */}
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Palette size={15} className="text-cyan-400" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Chat Appearance
                  </h4>
                </div>
                {(answerTitleColor || answerBoxColor || answerLinkColor) ? (
                  <button
                    type="button"
                    onClick={handleResetAppearance}
                    className="text-[11px] px-2 py-0.5 rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={11} /> Reset to theme default
                  </button>
                ) : (
                  <span className="text-[11px] text-zinc-500">
                    Theme Defaults
                  </span>
                )}
              </div>

              <p className="text-xs text-zinc-400 leading-relaxed">
                Fine-tune colors strictly for AI Assistant answer titles, inner code/info boxes, and clickable links. Chat message backgrounds and the main theme remain unchanged.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* 1. Answer title color */}
                <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-200">Answer title color</label>
                    {answerTitleColor && (
                      <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-700/50">Custom</span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-zinc-400 leading-normal">
                    Headings/titles inside AI answers (e.g. ### Overview).
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <div className="relative w-8 h-8 rounded-lg overflow-hidden border border-zinc-700 shrink-0 shadow-inner flex items-center justify-center">
                      <input
                        type="color"
                        value={isValidHexColor(titleColorInput) ? (titleColorInput.length === 4 ? `#${titleColorInput[1]}${titleColorInput[1]}${titleColorInput[2]}${titleColorInput[2]}${titleColorInput[3]}${titleColorInput[3]}` : titleColorInput) : getThemeDefaultTitleColor()}
                        onChange={(e) => handleTitleColorChange(e.target.value)}
                        className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 cursor-pointer opacity-100 border-0 p-0 m-0"
                        title="Pick answer title color"
                      />
                    </div>
                    <input
                      type="text"
                      value={titleColorInput}
                      onChange={(e) => handleTitleColorChange(e.target.value)}
                      placeholder={getThemeDefaultTitleColor()}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-zinc-700/70 bg-zinc-950 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  {titleColorError && (
                    <p className="text-[10px] text-rose-400 mt-1">{titleColorError}</p>
                  )}
                </div>

                {/* 2. Answer box color */}
                <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-200">Answer box color</label>
                    {answerBoxColor && (
                      <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-700/50">Custom</span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-zinc-400 leading-normal">
                    Inner background of code blocks and blueprint cards.
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <div className="relative w-8 h-8 rounded-lg overflow-hidden border border-zinc-700 shrink-0 shadow-inner flex items-center justify-center">
                      <input
                        type="color"
                        value={isValidHexColor(boxColorInput) ? (boxColorInput.length === 4 ? `#${boxColorInput[1]}${boxColorInput[1]}${boxColorInput[2]}${boxColorInput[2]}${boxColorInput[3]}${boxColorInput[3]}` : boxColorInput) : getThemeDefaultBoxColor()}
                        onChange={(e) => handleBoxColorChange(e.target.value)}
                        className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 cursor-pointer opacity-100 border-0 p-0 m-0"
                        title="Pick answer box color"
                      />
                    </div>
                    <input
                      type="text"
                      value={boxColorInput}
                      onChange={(e) => handleBoxColorChange(e.target.value)}
                      placeholder={getThemeDefaultBoxColor()}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-zinc-700/70 bg-zinc-950 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  {boxColorError && (
                    <p className="text-[10px] text-rose-400 mt-1">{boxColorError}</p>
                  )}
                </div>

                {/* 3. Link/URL color */}
                <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-200">Link/URL color</label>
                    {answerLinkColor && (
                      <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-700/50">Custom</span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-zinc-400 leading-normal">
                    Clickable links and citation URLs inside AI answers.
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <div className="relative w-8 h-8 rounded-lg overflow-hidden border border-zinc-700 shrink-0 shadow-inner flex items-center justify-center">
                      <input
                        type="color"
                        value={isValidHexColor(linkColorInput) ? (linkColorInput.length === 4 ? `#${linkColorInput[1]}${linkColorInput[1]}${linkColorInput[2]}${linkColorInput[2]}${linkColorInput[3]}${linkColorInput[3]}` : linkColorInput) : getThemeDefaultLinkColor()}
                        onChange={(e) => handleLinkColorChange(e.target.value)}
                        className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 cursor-pointer opacity-100 border-0 p-0 m-0"
                        title="Pick link color"
                      />
                    </div>
                    <input
                      type="text"
                      value={linkColorInput}
                      onChange={(e) => handleLinkColorChange(e.target.value)}
                      placeholder={getThemeDefaultLinkColor()}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-zinc-700/70 bg-zinc-950 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  {linkColorError && (
                    <p className="text-[10px] text-rose-400 mt-1">{linkColorError}</p>
                  )}
                </div>
              </div>

              {/* Live Preview Box */}
              <div className="p-3.5 rounded-xl border border-zinc-800/90 bg-zinc-950/70 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                  <span className="font-semibold uppercase tracking-wider text-zinc-400">Live Preview</span>
                  <span className="text-zinc-500">Inside AI Answer</span>
                </div>

                <div className="p-3 rounded-lg border border-zinc-800 space-y-2">
                  {/* Sample heading */}
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-cyan-400" />
                    <h4
                      className="text-xs sm:text-sm font-bold m-0 tracking-wide transition-colors"
                      style={{ color: answerTitleColor || getThemeDefaultTitleColor() }}
                    >
                      ### Overview of Quantum Computing Breakthroughs
                    </h4>
                  </div>

                  {/* Sample inner code / info box */}
                  <div
                    className="p-2.5 rounded-lg border border-cyan-500/20 text-xs font-mono transition-colors"
                    style={{ backgroundColor: answerBoxColor || getThemeDefaultBoxColor() }}
                  >
                    <div className="text-[11px] text-cyan-300 font-semibold mb-1">
                      // Quantum State Teleportation Algorithm
                    </div>
                    <span className="text-zinc-300">const qubit = new QuantumRegister(2);</span>
                  </div>

                  {/* Sample clickable link */}
                  <div className="text-xs pt-0.5">
                    <span className="text-zinc-400">Documentation &amp; source citations: </span>
                    <a
                      href="#preview"
                      onClick={(e) => e.preventDefault()}
                      className="font-medium underline transition-colors"
                      style={{ color: answerLinkColor || getThemeDefaultLinkColor() }}
                    >
                      https://quantum-research.org/v2/docs
                    </a>
                  </div>
                </div>
              </div>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section 2: Language Setting */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Languages size={15} className="text-cyan-400" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Response Language
                  </h4>
                </div>
                {responseLanguage ? (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-950/60 text-cyan-300 border border-cyan-700/50 flex items-center gap-1">
                    <Check size={11} /> {responseLanguage}
                  </span>
                ) : (
                  <span className="text-[11px] text-zinc-500">
                    English (Default)
                  </span>
                )}
              </div>

              <p className="text-xs text-zinc-400">
                Type any language name in plain words (e.g. <span className="text-zinc-200">Russian</span>, <span className="text-zinc-200">Russia</span>, <span className="text-zinc-200">Japanese</span>, <span className="text-zinc-200">Hindi</span>, <span className="text-zinc-200">Tamil</span>, <span className="text-zinc-200">Spanish</span>, <span className="text-zinc-200">German</span>). NEXUS AI interprets flexibly and will answer in your specified language.
              </p>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={responseLanguage}
                    onChange={(e) => handleLanguageChange(e.target.value)}
                    placeholder="e.g. Russian, Japanese, Hindi, Tamil, Spanish, German, French..."
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-zinc-500"
                  />
                  {responseLanguage && (
                    <button
                      type="button"
                      onClick={() => handleLanguageChange('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 p-0.5"
                      title="Clear field"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleResetToEnglish}
                  disabled={!responseLanguage}
                  className={`text-xs px-3 py-2 rounded-xl border flex items-center gap-1.5 transition-all shrink-0 ${
                    responseLanguage
                      ? 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white'
                      : 'border-zinc-800 bg-zinc-900/40 text-zinc-600 cursor-not-allowed opacity-60'
                  }`}
                  title="Reset language back to English (Default)"
                >
                  <RotateCcw size={12} />
                  <span>Reset to English</span>
                </button>
              </div>

              <p className="text-[11px] text-zinc-500 italic">
                Tip: Country names like &quot;Russia&quot; or &quot;Japan&quot; will be automatically inferred as Russian and Japanese.
              </p>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section 2.5: Smart Follow-Up Suggestions Toggle */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-zinc-800 bg-zinc-900/60">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-2 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 shrink-0 mt-0.5">
                  <Sparkles size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                    <span>Smart Follow-Up Suggestions</span>
                    <span
                      className={`text-[9.5px] font-mono px-1.5 py-0.2 rounded border ${
                        followUpsEnabled
                          ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                          : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                      }`}
                    >
                      {followUpsEnabled ? 'ON' : 'OFF'}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                    Display 3 context-aware follow-up chips (Go Deeper, Practical, Next Step) below the latest answer for 1-tap exploration.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleFollowUpsEnabled}
                className={`w-10 h-5 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 cursor-pointer ${
                  followUpsEnabled ? 'bg-cyan-500' : 'bg-zinc-700'
                }`}
                aria-pressed={followUpsEnabled}
                title="Toggle Smart Follow-Up Suggestions"
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                    followUpsEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section 3: Permanent Memories */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bookmark size={15} className="text-amber-400" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Permanent Memories
                  </h4>
                </div>
                <span className="text-[11px] text-zinc-400 bg-zinc-800 px-2 py-0.5 rounded-full border border-zinc-700/60">
                  {permanentMemories.length} {permanentMemories.length === 1 ? 'standing memory' : 'standing memories'}
                </span>
              </div>

              <p className="text-xs text-zinc-400">
                Standing facts, preferences, and personal context that are permanently injected into every AI Assistant turn (shared with Multi Chat).
              </p>

              {/* Add New Memory Input */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newMemoryInput}
                  onChange={(e) => setNewMemoryInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleAddPermanentMemory();
                    }
                  }}
                  placeholder="Add a standing fact (e.g. My preferred tech stack is TypeScript and React)..."
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-zinc-500"
                />
                <button
                  type="button"
                  onClick={handleAddPermanentMemory}
                  disabled={!newMemoryInput.trim()}
                  className={`text-xs px-3 py-2 rounded-xl font-medium transition-all shrink-0 flex items-center gap-1.5 ${
                    newMemoryInput.trim()
                      ? 'bg-zinc-100 text-zinc-900 hover:bg-white cursor-pointer'
                      : 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50'
                  }`}
                >
                  <Plus size={13} />
                  <span>Add</span>
                </button>
              </div>

              {/* Permanent Memories List */}
              <div className="space-y-2 pt-1 max-h-[220px] overflow-y-auto pr-1">
                {permanentMemories.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 text-center text-xs text-zinc-500">
                    No permanent memories saved yet. Add facts above to have NEXUS AI always remember them across every conversation.
                  </div>
                ) : (
                  permanentMemories.map((mem, idx) => {
                    const isEditing = editingMemoryIndex === idx;

                    return (
                      <div
                        key={`perm-mem-${idx}`}
                        className="p-2.5 rounded-xl border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900/90 transition-colors flex items-center justify-between gap-3 text-xs"
                      >
                        {isEditing ? (
                          <div className="flex-1 flex items-center gap-2">
                            <input
                              type="text"
                              value={editingMemoryDraft}
                              onChange={(e) => setEditingMemoryDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveEditPermanentMemory(idx);
                                } else if (e.key === 'Escape') {
                                  handleCancelEditPermanentMemory();
                                }
                              }}
                              className="w-full rounded-lg border border-zinc-600 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-100 outline-none focus:border-zinc-400"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveEditPermanentMemory(idx)}
                              className="p-1 rounded bg-emerald-600/80 hover:bg-emerald-600 text-white"
                              title="Save changes"
                            >
                              <Check size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={handleCancelEditPermanentMemory}
                              className="p-1 rounded bg-zinc-700 hover:bg-zinc-600 text-zinc-300"
                              title="Cancel"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-start gap-2 flex-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mt-1.5 shrink-0" />
                              <span className="text-zinc-200 leading-relaxed break-words">
                                {mem}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEditPermanentMemory(idx)}
                                className="p-1 rounded text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                                title="Edit memory"
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePermanentMemory(idx)}
                                className="p-1 rounded text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                title="Delete memory"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section: Short-Term Memory Size */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Brain size={15} className="text-cyan-400" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Short-Term Memory Size
                  </h4>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-cyan-400 bg-cyan-950/80 px-2.5 py-0.5 rounded-full border border-cyan-500/30">
                    {smartMemoryMaxLength.toLocaleString()} chars
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      handleSmartMemoryMaxLengthChange(2200);
                    }}
                    disabled={smartMemoryMaxLength === 2200}
                    className={`text-[11px] px-2.5 py-0.5 rounded-full border flex items-center gap-1 transition-all ${
                      smartMemoryMaxLength === 2200
                        ? 'border-zinc-800 bg-zinc-900/40 text-zinc-600 cursor-not-allowed opacity-50'
                        : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white cursor-pointer'
                    }`}
                    title="Reset to default (2,200 chars)"
                  >
                    <RotateCcw size={10} />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              <p className="text-xs text-zinc-400 leading-relaxed">
                Controls how much short-term context the Memory Scratchpad can hold. Higher = more remembered context, but more tokens used on every message.
              </p>

              <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-900/60 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 flex-1">
                    <input
                      type="range"
                      min={500}
                      max={15000}
                      step={500}
                      value={smartMemoryMaxLength}
                      onChange={(e) => handleSmartMemoryMaxLengthChange(Number(e.target.value))}
                      className="w-full h-1.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="number"
                      min={500}
                      max={15000}
                      step={500}
                      value={smartMemoryMaxLength}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!isNaN(val)) {
                          handleSmartMemoryMaxLengthChange(val);
                        }
                      }}
                      className="w-20 px-2 py-1 text-xs font-mono rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-100 text-right outline-none focus:border-cyan-500"
                    />
                    <span className="text-[11px] text-zinc-500">chars</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1 border-t border-zinc-800/60">
                  <span className="text-zinc-500 font-mono">Min: 500 • Default: 2,200 • Max: 15,000</span>
                  <span className="text-cyan-300 font-medium">
                    ≈ {Math.round(smartMemoryMaxLength / 4)} tokens added to every message
                  </span>
                </div>
              </div>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section: Thinking Effort */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles size={15} className="text-cyan-400" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Thinking Effort
                  </h4>
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-300 border border-cyan-500/40 flex items-center gap-1 font-medium capitalize">
                  <Check size={11} /> {thinkingEffort}
                </span>
              </div>

              <p className="text-xs text-zinc-400 leading-relaxed">
                Controls the depth of model reasoning and thinking tokens for AI Assistant responses.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {/* Option 1: Default */}
                <button
                  type="button"
                  onClick={() => handleThinkingEffortChange('default')}
                  className={`p-3.5 rounded-xl border text-left transition-all relative flex flex-col justify-between cursor-pointer group ${
                    thinkingEffort === 'default'
                      ? 'border-cyan-400 bg-cyan-950/40 shadow-[0_0_15px_rgba(6,182,212,0.2)] ring-1 ring-cyan-400/40'
                      : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium text-xs text-zinc-100">
                        Default
                      </span>
                      {thinkingEffort === 'default' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-300 bg-cyan-950/80 px-1.5 py-0.5 rounded border border-cyan-500/50">
                          <Check size={10} /> Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      Follows your provider settings (Auto / Force ON / Force OFF).
                    </p>
                  </div>
                </button>

                {/* Option 2: Medium */}
                <button
                  type="button"
                  onClick={() => handleThinkingEffortChange('medium')}
                  className={`p-3.5 rounded-xl border text-left transition-all relative flex flex-col justify-between cursor-pointer group ${
                    thinkingEffort === 'medium'
                      ? 'border-cyan-400 bg-cyan-950/40 shadow-[0_0_15px_rgba(6,182,212,0.2)] ring-1 ring-cyan-400/40'
                      : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium text-xs text-zinc-100">
                        Medium
                      </span>
                      {thinkingEffort === 'medium' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-300 bg-cyan-950/80 px-1.5 py-0.5 rounded border border-cyan-500/50">
                          <Check size={10} /> Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      Balanced thinking. Uses more tokens than Default.
                    </p>
                  </div>
                </button>

                {/* Option 3: High */}
                <button
                  type="button"
                  onClick={() => handleThinkingEffortChange('high')}
                  className={`p-3.5 rounded-xl border text-left transition-all relative flex flex-col justify-between cursor-pointer group ${
                    thinkingEffort === 'high'
                      ? 'border-cyan-400 bg-cyan-950/40 shadow-[0_0_15px_rgba(6,182,212,0.2)] ring-1 ring-cyan-400/40'
                      : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium text-xs text-zinc-100">
                        High
                      </span>
                      {thinkingEffort === 'high' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-300 bg-cyan-950/80 px-1.5 py-0.5 rounded border border-cyan-500/50">
                          <Check size={10} /> Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      Deepest thinking. Uses the most tokens.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section 4: Web API */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Globe size={15} className="text-cyan-400" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Web API
                  </h4>
                </div>
                {webApiMode === 'default' ? (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 flex items-center gap-1 font-medium">
                    <Check size={11} /> Default
                  </span>
                ) : (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-950/80 text-purple-300 border border-purple-500/40 flex items-center gap-1 font-medium">
                    <Plug size={11} /> Custom API
                  </span>
                )}
              </div>

              <p className="text-xs text-zinc-400">
                Choose search provider for AI Assistant web search.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                {/* Option 1: Default Card */}
                <button
                  type="button"
                  onClick={() => handleSelectWebApiMode('default')}
                  className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col justify-between cursor-pointer ${
                    webApiMode === 'default'
                      ? 'border-cyan-500/60 bg-cyan-950/30 text-white shadow-[0_0_15px_rgba(6,182,212,0.15)]'
                      : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800/50 text-zinc-300'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <Globe size={15} className={webApiMode === 'default' ? 'text-cyan-400' : 'text-zinc-400'} />
                        <span className="text-xs font-semibold text-zinc-100">Default</span>
                      </div>
                      {webApiMode === 'default' && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/80 text-emerald-400 border border-emerald-500/40 font-medium flex items-center gap-0.5">
                          <Check size={10} /> Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      Uses the search API already configured on the server.
                    </p>
                  </div>
                </button>

                {/* Option 2: Custom Collapsible Sub-folder Card */}
                <div
                  className={`rounded-2xl border transition-all ${
                    webApiMode === 'custom'
                      ? 'border-purple-500/60 bg-purple-950/20 shadow-[0_0_15px_rgba(168,85,247,0.15)]'
                      : 'border-zinc-800 bg-zinc-900/50'
                  }`}
                >
                  {/* Collapsible Sub-folder Header */}
                  <div
                    onClick={() => {
                      handleSelectWebApiMode('custom');
                      setWebApiCustomOpen(true);
                    }}
                    className="p-3.5 flex items-center justify-between cursor-pointer hover:bg-zinc-800/40 transition-colors rounded-2xl"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Plug size={15} className={webApiMode === 'custom' ? 'text-purple-400' : 'text-zinc-400'} />
                      <span className="text-xs font-semibold text-zinc-100">Custom</span>
                      {webApiMode === 'custom' && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/80 text-emerald-400 border border-emerald-500/40 font-medium flex items-center gap-0.5 ml-1">
                          <Check size={10} /> Active
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setWebApiCustomOpen((prev) => !prev);
                      }}
                      className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 transition-colors"
                      title={webApiCustomOpen ? 'Collapse fields' : 'Expand fields'}
                    >
                      <ChevronDown
                        size={16}
                        className={`transition-transform duration-200 ${
                          webApiCustomOpen ? 'rotate-180 text-zinc-200' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {/* Collapsible Content */}
                  {webApiCustomOpen && (
                    <div className="p-3.5 pt-0 space-y-3 border-t border-zinc-800/60 mt-1">
                      {/* Warning if fields are empty while Custom is selected */}
                      {webApiMode === 'custom' && (!customSearchKey.trim() || !customSearchUrl.trim()) && (
                        <div className="p-2.5 rounded-xl border border-amber-500/30 bg-amber-950/40 text-amber-300 text-xs flex items-center gap-2">
                          <AlertCircle size={14} className="shrink-0 text-amber-400" />
                          <span>Fill both fields, or the Default search will be used</span>
                        </div>
                      )}

                      {/* Field a: Search API Key */}
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-zinc-300 flex items-center gap-1.5">
                          <Key size={12} className="text-purple-400" />
                          <span>Search API Key</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showSearchKey ? 'text' : 'password'}
                            value={customSearchKey}
                            onChange={(e) => handleCustomSearchKeyChange(e.target.value)}
                            placeholder="Enter custom API key..."
                            className="w-full rounded-xl border border-zinc-700 bg-zinc-900/90 pl-3 pr-9 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-purple-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowSearchKey((prev) => !prev)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 p-0.5"
                            title={showSearchKey ? 'Hide key' : 'Show key'}
                          >
                            {showSearchKey ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                        </div>
                      </div>

                      {/* Field b: Search API URL */}
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-zinc-300 flex items-center gap-1.5">
                          <Globe size={12} className="text-purple-400" />
                          <span>Search API URL</span>
                        </label>
                        <input
                          type="text"
                          value={customSearchUrl}
                          onChange={(e) => handleCustomSearchUrlChange(e.target.value)}
                          placeholder="https://api.example.com/search"
                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-purple-500"
                        />
                      </div>

                      {/* Action buttons */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={handleTestSearchConnection}
                          disabled={!customSearchKey.trim() || !customSearchUrl.trim() || testSearchLoading}
                          className={`text-xs px-3 py-1.5 rounded-xl font-medium border flex items-center gap-1.5 transition-all ${
                            !customSearchKey.trim() || !customSearchUrl.trim() || testSearchLoading
                              ? 'border-zinc-800 bg-zinc-900/40 text-zinc-600 cursor-not-allowed opacity-60'
                              : 'border-purple-500/50 bg-purple-950/70 text-purple-300 hover:bg-purple-900/70 hover:text-white cursor-pointer'
                          }`}
                        >
                          {testSearchLoading ? (
                            <>
                              <Loader2 size={12} className="animate-spin text-purple-400" />
                              <span>Testing...</span>
                            </>
                          ) : (
                            <>
                              <Plug size={12} />
                              <span>Test connection</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={handleResetSearchToDefault}
                          className="text-xs px-2.5 py-1.5 rounded-xl border border-zinc-700 bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700 hover:text-white transition-all flex items-center gap-1"
                        >
                          <RotateCcw size={11} />
                          <span>Reset to Default</span>
                        </button>
                      </div>

                      {/* Test connection result display */}
                      {testSearchResult && (
                        <div
                          className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                            testSearchResult.ok
                              ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                              : 'border-red-500/40 bg-red-950/60 text-red-300'
                          }`}
                        >
                          {testSearchResult.ok ? (
                            <Check size={14} className="shrink-0 text-emerald-400" />
                          ) : (
                            <AlertCircle size={14} className="shrink-0 text-red-400" />
                          )}
                          <span>{testSearchResult.message}</span>
                        </div>
                      )}

                      {/* Help line */}
                      <p className="text-[11px] text-zinc-500 leading-relaxed">
                        Used for AI Assistant web search. Your key is saved only on this device.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section: Audio (Auto-speak answers) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Volume2 size={15} className="text-cyan-400" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Audio
                  </h4>
                </div>
                <span
                  className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                    autoSpeakEnabled
                      ? 'bg-cyan-950/80 text-cyan-300 border-cyan-500/50 shadow-[0_0_8px_rgba(6,182,212,0.2)]'
                      : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                  }`}
                >
                  {autoSpeakEnabled ? 'ACTIVE' : 'DISABLED'}
                </span>
              </div>

              <p className="text-xs text-zinc-400 leading-relaxed">
                Automatically read aloud incoming AI Assistant answers as soon as they are generated.
              </p>

              {/* Audio Card */}
              <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-900/60 space-y-3">
                {/* Auto-speak answers toggle row */}
                <div
                  onClick={toggleAutoSpeak}
                  className="flex items-center justify-between cursor-pointer select-none"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                        autoSpeakEnabled
                          ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-300'
                          : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                      }`}
                    >
                      <Volume2 size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                        <span>Auto-speak answers</span>
                        {autoSpeakEnabled && (
                          <span className="text-[10px] font-mono text-cyan-400 bg-cyan-950/80 px-1.5 py-0.2 rounded border border-cyan-500/40">
                            {autoSpeakEngine === 'edge' ? 'Edge TTS' : 'Browser Speaker'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        {autoSpeakEnabled
                          ? `Automatically speaking new answers using ${autoSpeakEngine === 'edge' ? 'Microsoft Edge TTS' : 'Browser Speaker'}`
                          : 'Answers are displayed as text only'}
                      </p>
                    </div>
                  </div>

                  {/* Toggle Switch */}
                  <div
                    className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                      autoSpeakEnabled ? 'bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.4)]' : 'bg-zinc-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                        autoSpeakEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </div>
                </div>

                {/* Two Engine Choices when ON */}
                {autoSpeakEnabled && (
                  <div className="pt-2.5 border-t border-zinc-800/80 space-y-2">
                    <label className="text-[11px] font-semibold text-zinc-300 block">
                      Voice Engine
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleAudioEngineChange('edge')}
                        className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between ${
                          autoSpeakEngine === 'edge'
                            ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.2)]'
                            : 'bg-zinc-850/60 border-zinc-750 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold flex items-center gap-1.5">
                            <span>Edge TTS</span>
                            {autoSpeakEngine === 'edge' && (
                              <Check size={12} className="text-cyan-400" />
                            )}
                          </div>
                          <p className="text-[10.5px] text-zinc-400 mt-0.5">
                            Neural online voice
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAudioEngineChange('browser')}
                        className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between ${
                          autoSpeakEngine === 'browser'
                            ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.2)]'
                            : 'bg-zinc-850/60 border-zinc-750 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold flex items-center gap-1.5">
                            <span>Browser Speaker</span>
                            {autoSpeakEngine === 'browser' && (
                              <Check size={12} className="text-cyan-400" />
                            )}
                          </div>
                          <p className="text-[10.5px] text-zinc-400 mt-0.5">
                            Local system speech
                          </p>
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="h-px bg-zinc-800" />

            {/* Section 5: Modes (Collapsible Folder Grouping Specialist Toggles) */}
            <div className="space-y-3">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all shadow-sm">
                {/* Collapsible Header */}
                <button
                  type="button"
                  onClick={() => setModesSectionOpen((prev) => !prev)}
                  className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-800/40 transition-colors"
                  aria-expanded={modesSectionOpen}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-zinc-800/90 border border-zinc-700/70 grid place-items-center text-amber-400 shrink-0">
                      <Sliders size={15} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                          Modes
                        </h4>
                        {activeSpecialistModeName ? (
                          <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border bg-cyan-950/80 text-cyan-300 border-cyan-500/50 shadow-[0_0_8px_rgba(6,182,212,0.2)]">
                            {activeSpecialistModeName} Active
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-zinc-500 bg-zinc-800/80 px-2 py-0.5 rounded-full border border-zinc-700/60">
                            Standard
                          </span>
                        )}
                      </div>
                      <p className="text-[11.5px] text-zinc-400 mt-0.5 truncate">
                        Multi Chat, Architect, Data Analysis, Coder, Web Fetcher, Wikimedia, Scholar, Tutor, Interview Coach
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    <span className="text-[11px] text-zinc-500 hidden sm:inline">
                      {modesSectionOpen ? 'Hide' : 'Expand'}
                    </span>
                    <ChevronDown
                      size={16}
                      className={`text-zinc-400 transition-transform duration-200 ${
                        modesSectionOpen ? 'rotate-180 text-zinc-200' : ''
                      }`}
                    />
                  </div>
                </button>

                {/* Collapsible Content */}
                {modesSectionOpen && (
                  <div className="p-4 pt-2 border-t border-zinc-800/80 space-y-4 animate-in fade-in duration-150">
                    {/* Specialist Modes Mutually Exclusive Header Banner */}
                    <div className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-3 flex items-start gap-2.5">
                      <span className="text-sm leading-none mt-0.5">⚡</span>
                      <div className="text-xs text-zinc-400 leading-relaxed">
                        <span className="font-semibold text-zinc-200 block mb-0.5">
                          Specialist Modes (Mutually Exclusive)
                        </span>
                        Only 1 specialist mode can be active at a time (like radio buttons). Turning on any one mode automatically turns off whichever mode was previously active.
                      </div>
                    </div>

                    {/* 0. Skills Add-On Row & Inline Accordion (Independent of Specialist Modes) */}
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setSkillsLimitWarning(null);
                          setSkillsPanelOpen((prev) => !prev);
                        }}
                        className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                          enabledSkillsCount > 0
                            ? theme === 'classic'
                              ? 'border-cyan-500/40 bg-cyan-950/25 text-cyan-100 shadow-[0_0_15px_rgba(6,182,212,0.12)]'
                              : theme === 'fulldark'
                              ? 'border-[#3a3a3a] bg-[#222] text-[#ececec]'
                              : 'border-cyan-500/40 bg-cyan-950/20 text-zinc-100'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700 text-zinc-200'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center shrink-0 transition-colors ${
                              enabledSkillsCount > 0
                                ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Sparkles size={18} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Skills</span>
                              <span className="text-[10px] font-mono text-zinc-400 bg-zinc-800/90 px-1.5 py-0.2 rounded border border-zinc-700/60">
                                Add-On
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                              {enabledSkillsCount === 0
                                ? 'Add repo skills in Settings'
                                : `${enabledSkillsCount} ON · ~${approxSkillTokensK}k tokens`}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 ml-2">
                          <span
                            className={`text-[10.5px] font-mono px-2 py-0.5 rounded-full border ${
                              enabledSkillsCount > 0
                                ? 'bg-cyan-950/80 text-cyan-300 border-cyan-500/40'
                                : 'bg-zinc-800 text-zinc-400 border-zinc-700/60'
                            }`}
                          >
                            {enabledSkillsCount} / {MAX_ENABLED_SKILLS}
                          </span>
                          <ChevronDown
                            size={15}
                            className={`text-zinc-400 transition-transform duration-150 ${
                              skillsPanelOpen ? 'rotate-180 text-cyan-300' : ''
                            }`}
                          />
                        </div>
                      </button>

                      {skillsPanelOpen && (
                        <div
                          className={`p-3 rounded-xl border space-y-2 text-xs ${
                            theme === 'classic'
                              ? 'bg-slate-950/90 border-cyan-500/30'
                              : theme === 'fulldark'
                              ? 'bg-[#141414] border-[#2e2e2e]'
                              : 'bg-zinc-950/80 border-zinc-800'
                          }`}
                        >
                          {savedSkills.length === 0 ? (
                            <div className="py-2 text-center text-zinc-400 text-xs">
                              No skills yet.
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              {savedSkills.map((skill) => (
                                <div
                                  key={skill.id}
                                  onClick={(e) => handleToggleSkillInAssistant(e, skill)}
                                  className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                                    skill.enabled
                                      ? 'border-cyan-500/40 bg-cyan-950/25 text-zinc-100'
                                      : 'border-zinc-800/80 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-300'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-medium truncate text-zinc-100">
                                      {skill.name}
                                    </div>
                                    <div className="text-[10px] font-mono text-zinc-400">
                                      {formatSkillChars(skill.chars || skill.text.length)}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={skill.enabled}
                                    aria-label={`Toggle skill ${skill.name}`}
                                    onClick={(e) => handleToggleSkillInAssistant(e, skill)}
                                    className={`w-10 h-5 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                                      skill.enabled ? 'bg-cyan-500' : 'bg-zinc-700'
                                    }`}
                                  >
                                    <div
                                      className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                                        skill.enabled ? 'translate-x-5' : 'translate-x-0'
                                      }`}
                                    />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}

                          {skillsLimitWarning && (
                            <div className="px-2.5 py-1.5 rounded-lg bg-amber-950/70 border border-amber-500/40 text-[11px] text-amber-200">
                              {skillsLimitWarning}
                            </div>
                          )}

                          <div className="pt-1.5 border-t border-zinc-800/80 flex items-center justify-end">
                            <Link
                              to="/settings?tab=skills"
                              onClick={() => setSettingsOpen(false)}
                              className="text-xs font-medium text-cyan-400 hover:text-cyan-300 hover:underline flex items-center gap-1"
                            >
                              <span>Manage skills in Settings →</span>
                            </Link>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 1. Multi Chat Mode Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <MessagesSquare size={15} className="text-cyan-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Multi Chat (3-Persona Pipeline)
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            multiChatEnabled
                              ? 'bg-cyan-950/80 text-cyan-300 border-cyan-500/50 shadow-[0_0_8px_rgba(6,182,212,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {multiChatEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, every message sent in AI Assistant routes through the 3-persona sequential pipeline (NOVA 🧠 → ORBIT 😎 → COSMOS 🧘). Each persona builds upon prior reasoning and displays distinct response cards. (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleMultiChat}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          multiChatEnabled
                            ? 'border-cyan-500/40 bg-cyan-950/20 shadow-[0_0_15px_rgba(6,182,212,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              multiChatEnabled
                                ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Bot size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Multi Chat</span>
                              {multiChatEnabled && (
                                <span className="text-[10px] font-mono text-cyan-400 bg-cyan-950/80 px-1.5 py-0.2 rounded border border-cyan-500/40">
                                  NOVA → ORBIT → COSMOS
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {multiChatEnabled
                                ? 'Connected 3-Persona sequential reasoning pipeline is active'
                                : 'Standard single NEXUS AI Assistant responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            multiChatEnabled ? 'bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              multiChatEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 1b. Voice AI Specialist Toggle Card */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Volume2 size={15} className="text-purple-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Voice AI (Cloud Generation)
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            voiceAiEnabled
                              ? 'bg-purple-950/80 text-purple-300 border-purple-500/50 shadow-[0_0_8px_rgba(168,85,247,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {voiceAiEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, every assistant response is automatically synthesized and spoken aloud using your active Cloud Voice AI provider (ElevenLabs). (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleVoiceAi}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          voiceAiEnabled
                            ? 'border-purple-500/40 bg-purple-950/20 shadow-[0_0_15px_rgba(168,85,247,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              voiceAiEnabled
                                ? 'bg-purple-500/20 border border-purple-500/40 text-purple-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Volume2 size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Voice AI</span>
                              {voiceAiEnabled && (
                                <span className="text-[10px] font-mono text-purple-400 bg-purple-950/80 px-1.5 py-0.2 rounded border border-purple-500/40">
                                  {voiceAiEngine === 'edge' ? 'Edge TTS Active' : 'Cloud Voice Active'}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {voiceAiEnabled
                                ? 'Automatic neural speech playback is active'
                                : 'Silent text-only responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            voiceAiEnabled ? 'bg-purple-500 shadow-[0_0_8px_rgba(168,85,247,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              voiceAiEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 2. Architect Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Layers size={15} className="text-amber-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Architect
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            architectEnabled
                              ? 'bg-amber-950/80 text-amber-300 border-amber-500/50 shadow-[0_0_8px_rgba(245,158,11,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {architectEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant routes messages directly through the JARVIS Architect agent to generate interactive SVG architectural blueprints, workflow flowcharts, and system designs inline in chat. (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleArchitect}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          architectEnabled
                            ? 'border-amber-500/40 bg-amber-950/20 shadow-[0_0_15px_rgba(245,158,11,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              architectEnabled
                                ? 'bg-amber-500/20 border border-amber-500/40 text-amber-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Layers size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Architect</span>
                              {architectEnabled && (
                                <span className="text-[10px] font-mono text-amber-400 bg-amber-950/80 px-1.5 py-0.2 rounded border border-amber-500/40">
                                  SVG Blueprints
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {architectEnabled
                                ? 'JARVIS Architect agent generates vector system diagrams'
                                : 'Standard textual technical responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            architectEnabled ? 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              architectEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 3. Data Analysis Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <BarChart3 size={15} className="text-sky-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Data Analysis
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            dataAnalysisEnabled
                              ? 'bg-sky-950/80 text-sky-300 border-sky-500/50 shadow-[0_0_8px_rgba(56,189,248,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {dataAnalysisEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant routes messages directly through the JARVIS Data Analyst agent to parse comparative metrics and render interactive Recharts visualizations (Bar &amp; Line charts) inline in chat. (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleDataAnalysis}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          dataAnalysisEnabled
                            ? 'border-sky-500/40 bg-sky-950/20 shadow-[0_0_15px_rgba(56,189,248,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              dataAnalysisEnabled
                                ? 'bg-sky-500/20 border border-sky-500/40 text-sky-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <BarChart3 size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Data Analysis</span>
                              {dataAnalysisEnabled && (
                                <span className="text-[10px] font-mono text-sky-400 bg-sky-950/80 px-1.5 py-0.2 rounded border border-sky-500/40">
                                  Interactive Charts
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {dataAnalysisEnabled
                                ? 'JARVIS Data Analyst agent extracts quantitative data charts'
                                : 'Standard textual analysis'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            dataAnalysisEnabled ? 'bg-sky-500 shadow-[0_0_8px_rgba(56,189,248,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              dataAnalysisEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 4. Coder Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Code2 size={15} className="text-emerald-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Coder
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            coderEnabled
                              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50 shadow-[0_0_8px_rgba(16,185,129,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {coderEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant routes messages through the research-grounded code pipeline (Planner → Researcher → Coder) using the /codeonline workflow to generate production-ready implementations. (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleCoder}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          coderEnabled
                            ? 'border-emerald-500/40 bg-emerald-950/20 shadow-[0_0_15px_rgba(16,185,129,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              coderEnabled
                                ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Code2 size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Coder</span>
                              {coderEnabled && (
                                <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/80 px-1.5 py-0.2 rounded border border-emerald-500/40">
                                  Research Code
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {coderEnabled
                                ? 'Planner → Researcher → Coder pipeline is active'
                                : 'Standard coding responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            coderEnabled ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              coderEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 5. Web Fetcher Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Globe size={15} className="text-teal-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Web Fetcher
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            webFetcherEnabled
                              ? 'bg-teal-950/80 text-teal-300 border-teal-500/50 shadow-[0_0_8px_rgba(20,184,166,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {webFetcherEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant reads and extracts full webpage content from any provided URL using the /web live extraction pipeline. (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleWebFetcher}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          webFetcherEnabled
                            ? 'border-teal-500/40 bg-teal-950/20 shadow-[0_0_15px_rgba(20,184,166,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              webFetcherEnabled
                                ? 'bg-teal-500/20 border border-teal-500/40 text-teal-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Globe size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Web Fetcher</span>
                              {webFetcherEnabled && (
                                <span className="text-[10px] font-mono text-teal-400 bg-teal-950/80 px-1.5 py-0.2 rounded border border-teal-500/40">
                                  URL Reader
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {webFetcherEnabled
                                ? 'Live webpage reader and content extraction'
                                : 'Standard web search browsing'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            webFetcherEnabled ? 'bg-teal-500 shadow-[0_0_8px_rgba(20,184,166,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              webFetcherEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 6. Wikimedia Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <ImageIcon size={15} className="text-violet-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Wikimedia
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            wikimediaEnabled
                              ? 'bg-violet-950/80 text-violet-300 border-violet-500/50 shadow-[0_0_8px_rgba(139,92,246,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {wikimediaEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant extracts the topic from your message and retrieves 5 real photographic images directly from Wikimedia Commons without invoking an AI model. (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleWikimedia}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          wikimediaEnabled
                            ? 'border-violet-500/40 bg-violet-950/20 shadow-[0_0_15px_rgba(139,92,246,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              wikimediaEnabled
                                ? 'bg-violet-500/20 border border-violet-500/40 text-violet-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <ImageIcon size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Wikimedia</span>
                              {wikimediaEnabled && (
                                <span className="text-[10px] font-mono text-violet-400 bg-violet-950/80 px-1.5 py-0.2 rounded border border-violet-500/40">
                                  Real Images
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {wikimediaEnabled
                                ? '5 real images retrieved from Wikimedia Commons'
                                : 'Standard conversational responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            wikimediaEnabled ? 'bg-violet-500 shadow-[0_0_8px_rgba(139,92,246,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              wikimediaEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 6.5 Scholar Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <BookOpen size={15} className="text-amber-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            📚 Scholar
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            scholarEnabled
                              ? 'bg-amber-950/80 text-amber-300 border-amber-500/50 shadow-[0_0_8px_rgba(245,158,11,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {scholarEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant searches real academic papers through your Scholar API (set it in Settings &gt; API Catalog) and answers with numbered citations.
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleScholar}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          scholarEnabled
                            ? 'border-amber-500/40 bg-amber-950/20 shadow-[0_0_15px_rgba(245,158,11,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              scholarEnabled
                                ? 'bg-amber-500/20 border border-amber-500/40 text-amber-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <BookOpen size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Scholar</span>
                              {scholarEnabled && (
                                <span className="text-[10px] font-mono text-amber-400 bg-amber-950/80 px-1.5 py-0.2 rounded border border-amber-500/40">
                                  Academic Research
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {scholarEnabled
                                ? 'Real academic papers from Scholar API'
                                : 'Standard conversational responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            scholarEnabled ? 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              scholarEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 6.6 Tutor Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <GraduationCap size={15} className="text-lime-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            🎓 Tutor
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            tutorEnabled
                              ? 'bg-lime-950/80 text-lime-300 border-lime-500/50 shadow-[0_0_8px_rgba(132,204,22,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {tutorEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant becomes a Socratic tutor: guided Explain → Example → Practice → Quiz stages, level-aware explanations, and one check question per turn.
                      </p>

                      <div
                        onClick={toggleTutor}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          tutorEnabled
                            ? 'border-lime-500/40 bg-lime-950/20 shadow-[0_0_15px_rgba(132,204,22,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              tutorEnabled
                                ? 'bg-lime-500/20 border border-lime-500/40 text-lime-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <GraduationCap size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Tutor</span>
                              {tutorEnabled && (
                                <span className="text-[10px] font-mono text-lime-400 bg-lime-950/80 px-1.5 py-0.2 rounded border border-lime-500/40">
                                  Socratic Lessons
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {tutorEnabled
                                ? 'Guided lesson stages with progress saved per chat'
                                : 'Standard conversational responses'}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            tutorEnabled ? 'bg-lime-500 shadow-[0_0_8px_rgba(132,204,22,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              tutorEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 6.65 Interview Coach Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Briefcase size={15} className="text-fuchsia-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Interview Coach
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            interviewEnabled
                              ? 'bg-fuchsia-950/80 text-fuchsia-300 border-fuchsia-500/50 shadow-[0_0_8px_rgba(217,70,239,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {interviewEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant acts as a realistic interviewer in Mode A (Job Mock Interview with escalating difficulty, dynamic follow-ups, and a Career Coach Hire Signal scorecard) or Mode B (Task &amp; Creative Discovery that clarifies preferences one question at a time before summarizing and executing).
                      </p>

                      <div
                        onClick={toggleInterview}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          interviewEnabled
                            ? 'border-fuchsia-500/40 bg-fuchsia-950/20 shadow-[0_0_15px_rgba(217,70,239,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              interviewEnabled
                                ? 'bg-fuchsia-500/20 border border-fuchsia-500/40 text-fuchsia-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Briefcase size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Interview Coach</span>
                              {interviewEnabled && (
                                <span className="text-[10px] font-mono text-fuchsia-300 bg-fuchsia-950/80 px-1.5 py-0.2 rounded border border-fuchsia-500/40">
                                  Mock &amp; Discovery
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {interviewEnabled
                                ? 'One question at a time with progress tracking & evaluation summary'
                                : 'Standard conversational responses'}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            interviewEnabled ? 'bg-fuchsia-500 shadow-[0_0_8px_rgba(217,70,239,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              interviewEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 6.7 Automation Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Bot size={15} className="text-cyan-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Automation
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            automationEnabled
                              ? 'bg-cyan-950/80 text-cyan-300 border-cyan-500/50 shadow-[0_0_8px_rgba(6,182,212,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {automationEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Turn a goal into a reviewed, editable multi-step workflow. Supports variables, batch runs, live progress, retries, repair, history, templates, and import/export.
                      </p>

                      <div
                        onClick={toggleAutomation}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          automationEnabled
                            ? 'border-cyan-500/40 bg-cyan-950/20 shadow-[0_0_15px_rgba(6,182,212,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              automationEnabled
                                ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Bot size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Automation</span>
                              {automationEnabled && (
                                <span className="text-[10px] font-mono text-cyan-400 bg-cyan-950/80 px-1.5 py-0.2 rounded border border-cyan-500/40">
                                  Reviewed Workflows
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {automationEnabled
                                ? 'Plan, review, and run workflows from this chat'
                                : 'Standard conversational responses'}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            automationEnabled ? 'bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              automationEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 7. New Agent Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Layers3 size={15} className="text-rose-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            New Agent
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            newAgentEnabled
                              ? 'bg-rose-950/80 text-rose-300 border-rose-500/50 shadow-[0_0_8px_rgba(244,63,94,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {newAgentEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant routes all messages through the dynamic 3-specialist pipeline (/newagent). The Planner analyzes your domain and dynamically creates 3 specialized sub-agents that collaborate to synthesize your response. (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleNewAgent}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          newAgentEnabled
                            ? 'border-rose-500/40 bg-rose-950/20 shadow-[0_0_15px_rgba(244,63,94,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              newAgentEnabled
                                ? 'bg-rose-500/20 border border-rose-500/40 text-rose-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Layers3 size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable New Agent</span>
                              {newAgentEnabled && (
                                <span className="text-[10px] font-mono text-rose-400 bg-rose-950/80 px-1.5 py-0.2 rounded border border-rose-500/40">
                                  Dynamic 3-Specialist
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {newAgentEnabled
                                ? 'Dynamic 3-specialist pipeline active'
                                : 'Standard single assistant responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            newAgentEnabled ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              newAgentEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 8. Swarm Live Toggle */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Radio size={15} className="text-red-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Swarm Live
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            swarmLiveEnabled
                              ? 'bg-red-950/80 text-red-300 border-red-500/50 shadow-[0_0_8px_rgba(239,68,68,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {swarmLiveEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        When enabled, AI Assistant runs the 20+ agent Parallax debate engine and streams incoming agent perspectives in real time as a live feed styled like YouTube Live Chat. (Mutually exclusive: turns off other specialist modes).
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleSwarmLive}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          swarmLiveEnabled
                            ? 'border-red-500/40 bg-red-950/20 shadow-[0_0_15px_rgba(239,68,68,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              swarmLiveEnabled
                                ? 'bg-red-500/20 border border-red-500/40 text-red-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Radio size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Swarm Live</span>
                              {swarmLiveEnabled && (
                                <span className="text-[10px] font-mono text-red-400 bg-red-950/80 px-1.5 py-0.2 rounded border border-red-500/40">
                                  20+ Agent Live Feed
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {swarmLiveEnabled
                                ? '20+ Agent live debate feed active'
                                : 'Standard single assistant responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            swarmLiveEnabled ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              swarmLiveEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-zinc-800/80" />

                    {/* 9. Commander Mode (Specialist Mode & Pipeline Configuration) */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Shield size={15} className="text-indigo-400" />
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                            Commander Mode
                          </h4>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                            commanderEnabled
                              ? 'bg-indigo-950/80 text-indigo-300 border-indigo-500/50 shadow-[0_0_8px_rgba(99,102,241,0.2)]'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700/60'
                          }`}
                        >
                          {commanderEnabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Dedicated 3-agent tactical intelligence unit (Commander, Agent Alpha, Agent Beta). Auto mode empowers Commander AI to dynamically allocate roles, tasks, and live search queries at runtime. Manual mode executes your fixed plan, roles, and search queries.
                      </p>

                      {/* Interactive Toggle Card */}
                      <div
                        onClick={toggleCommander}
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          commanderEnabled
                            ? 'border-indigo-500/40 bg-indigo-950/20 shadow-[0_0_15px_rgba(99,102,241,0.12)]'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl grid place-items-center transition-colors ${
                              commanderEnabled
                                ? 'bg-indigo-500/20 border border-indigo-500/40 text-indigo-300'
                                : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                            }`}
                          >
                            <Shield size={18} />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                              <span>Enable Commander Mode</span>
                              {commanderEnabled && (
                                <span className="text-[10px] font-mono text-indigo-400 bg-indigo-950/80 px-1.5 py-0.2 rounded border border-indigo-500/40">
                                  3-Agent Unit Active
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {commanderEnabled
                                ? `Active (${commanderConfig.mode.toUpperCase()} mode)`
                                : 'Standard single assistant responses'}
                            </p>
                          </div>
                        </div>

                        {/* Toggle Switch */}
                        <div
                          className={`w-11 h-6 rounded-full transition-colors relative flex items-center p-0.5 shrink-0 ${
                            commanderEnabled ? 'bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.4)]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ${
                              commanderEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </div>
                      </div>

                      {/* Operational Mode Toggle: Auto vs Manual */}
                      <div className="p-3 rounded-xl border border-zinc-800 bg-black/40 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-200">
                            Operational Mode
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {commanderConfig.mode === 'auto'
                              ? 'Commander AI determines roles & tasks at runtime'
                              : 'Fixed user directives & roles from Settings'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const updated: CommanderConfig = { ...commanderConfig, mode: 'auto' };
                              setCommanderConfig(updated);
                              storage.saveCommanderConfig(updated);
                              triggerSettingsToast('Commander set to AUTO mode (AI decides)');
                            }}
                            className={`p-2.5 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                              commanderConfig.mode === 'auto'
                                ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 shadow-[0_0_12px_rgba(99,102,241,0.25)]'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            <span className="font-semibold text-sm">✦ AUTO</span>
                            <span className="text-[10.5px] opacity-80 text-center">
                              Commander AI Decides
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const updated: CommanderConfig = { ...commanderConfig, mode: 'manual' };
                              setCommanderConfig(updated);
                              storage.saveCommanderConfig(updated);
                              triggerSettingsToast('Commander set to MANUAL mode (User controls all)');
                            }}
                            className={`p-2.5 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                              commanderConfig.mode === 'manual'
                                ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 shadow-[0_0_12px_rgba(99,102,241,0.25)]'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            <span className="font-semibold text-sm">⚙ MANUAL</span>
                            <span className="text-[10.5px] opacity-80 text-center">
                              User Decides Everything
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Effort Level Selector: Small vs Medium vs High */}
                      <div className="p-3 rounded-xl border border-zinc-800 bg-black/40 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-200">
                            Effort Level
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {commanderConfig.effortLevel === 'small'
                              ? 'Short, concise output (bullet points, no filler)'
                              : commanderConfig.effortLevel === 'high'
                              ? 'Detailed, thorough deep-dive'
                              : 'Balanced length & depth (default)'}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const updated: CommanderConfig = { ...commanderConfig, effortLevel: 'small' };
                              setCommanderConfig(updated);
                              storage.saveCommanderConfig(updated);
                              triggerSettingsToast('Effort level set to Small (Concise output)');
                            }}
                            className={`p-2.5 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                              commanderConfig.effortLevel === 'small'
                                ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 shadow-[0_0_12px_rgba(99,102,241,0.25)]'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            <span className="font-semibold text-sm">⚡ Small</span>
                            <span className="text-[10px] opacity-80 text-center">
                              Short & Concise
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const updated: CommanderConfig = { ...commanderConfig, effortLevel: 'medium' };
                              setCommanderConfig(updated);
                              storage.saveCommanderConfig(updated);
                              triggerSettingsToast('Effort level set to Medium (Balanced output)');
                            }}
                            className={`p-2.5 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                              (!commanderConfig.effortLevel || commanderConfig.effortLevel === 'medium')
                                ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 shadow-[0_0_12px_rgba(99,102,241,0.25)]'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            <span className="font-semibold text-sm">⚖ Medium</span>
                            <span className="text-[10px] opacity-80 text-center">
                              Balanced (Default)
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const updated: CommanderConfig = { ...commanderConfig, effortLevel: 'high' };
                              setCommanderConfig(updated);
                              storage.saveCommanderConfig(updated);
                              triggerSettingsToast('Effort level set to High (Thorough & Detailed)');
                            }}
                            className={`p-2.5 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                              commanderConfig.effortLevel === 'high'
                                ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 shadow-[0_0_12px_rgba(99,102,241,0.25)]'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            <span className="font-semibold text-sm">🔥 High</span>
                            <span className="text-[10px] opacity-80 text-center">
                              Detailed & In-Depth
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* AI Model Allocation (4-Agent Specialist Pipeline) */}
                      <div className="p-3 rounded-xl border border-zinc-800 bg-black/40 space-y-3">
                        <div className="flex items-center justify-between pb-1 border-b border-zinc-800/80">
                          <div className="flex items-center gap-1.5">
                            <Sliders size={13} className="text-indigo-400" />
                            <span className="text-xs font-semibold text-zinc-200">
                              AI Model Allocation (4-Agent Pipeline)
                            </span>
                          </div>
                          <span className="text-[10px] text-zinc-400">
                            Select provider or type custom model manually
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {/* 1. Commander */}
                          <CommanderModelSelector
                            agentKey="commander"
                            title="Commander (Director)"
                            roleSubtitle="Strategic decomposition, mission allocation & orchestration"
                            themeColor="indigo"
                            value={storage.getCommanderAgentModel('commander')}
                            configuredProviders={configuredAIProviders}
                            onChange={(val) => {
                              const updated = storage.setCommanderAgentModel('commander', val);
                              setCommanderConfig(updated);
                            }}
                          />

                          {/* 2. Agent Alpha */}
                          <CommanderModelSelector
                            agentKey="alpha"
                            title="Agent Alpha (Specialist 1)"
                            roleSubtitle="Lead empirical investigation, technical deep-dive"
                            themeColor="cyan"
                            value={storage.getCommanderAgentModel('alpha')}
                            configuredProviders={configuredAIProviders}
                            onChange={(val) => {
                              const updated = storage.setCommanderAgentModel('alpha', val);
                              setCommanderConfig(updated);
                            }}
                          />

                          {/* 3. Agent Beta */}
                          <CommanderModelSelector
                            agentKey="beta"
                            title="Agent Beta (Specialist 2)"
                            roleSubtitle="Counter-perspective, stress-testing, caveats & risk audit"
                            themeColor="purple"
                            value={storage.getCommanderAgentModel('beta')}
                            configuredProviders={configuredAIProviders}
                            onChange={(val) => {
                              const updated = storage.setCommanderAgentModel('beta', val);
                              setCommanderConfig(updated);
                            }}
                          />

                          {/* 4. Final Synthesizer */}
                          <CommanderModelSelector
                            agentKey="synthesizer"
                            title="Final Synthesizer"
                            roleSubtitle="Harmonizes Alpha & Beta findings into master resolution"
                            themeColor="emerald"
                            value={storage.getCommanderAgentModel('synthesizer')}
                            configuredProviders={configuredAIProviders}
                            onChange={(val) => {
                              const updated = storage.setCommanderAgentModel('synthesizer', val);
                              setCommanderConfig(updated);
                            }}
                          />
                        </div>
                      </div>

                      {/* Manual Configuration Fields (Active / Pre-fillable) */}
                      <div className="p-3 rounded-xl border border-zinc-800 bg-black/40 space-y-3">
                        <div className="flex items-center justify-between pb-1 border-b border-zinc-800/80">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-zinc-200">
                              Manual Pipeline Directives
                            </span>
                            {commanderConfig.mode === 'manual' && (
                              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-500/40">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleCopyCommanderManualSettings}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-all shadow-sm active:scale-95 ${
                                copiedCommanderDirectives
                                  ? 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300'
                                  : 'border-zinc-700 hover:border-zinc-500 bg-zinc-850 hover:bg-zinc-800 text-zinc-300 hover:text-white'
                              }`}
                              title="Copy all 4 agent system prompts, roles, task instructions, and search queries to clipboard"
                            >
                              {copiedCommanderDirectives ? (
                                <>
                                  <Check size={12} className="text-emerald-400" />
                                  <span className="text-emerald-300 font-medium">Copied All!</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={12} className="text-indigo-400" />
                                  <span>Copy All Prompts & Directives</span>
                                </>
                              )}
                            </button>
                            <span className="text-[10.5px] text-zinc-400 hidden sm:inline">
                              Executed when in Manual mode
                            </span>
                          </div>
                        </div>

                        {/* AI Enhance Manual Directives */}
                        <div className="p-2.5 rounded-lg border border-indigo-500/30 bg-gradient-to-r from-indigo-950/40 via-purple-950/20 to-black/40 space-y-2">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-indigo-300 flex items-center gap-1.5">
                              <Sparkles size={12} className="text-amber-400" />
                              <span>Describe your idea</span>
                            </label>
                            {isEnhancingCommanderAny && (
                              <span className="text-[10px] text-indigo-300 flex items-center gap-1 font-mono">
                                <Loader2 size={10} className="animate-spin text-indigo-400" />
                                <span>Enhancing 4 agents...</span>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2">
                            <textarea
                              value={commanderEnhanceIdea}
                              onChange={(e) => {
                                setCommanderEnhanceIdea(e.target.value);
                                if (commanderEnhanceError) setCommanderEnhanceError(null);
                                if (alphaEnhanceError) setAlphaEnhanceError(null);
                                if (betaEnhanceError) setBetaEnhanceError(null);
                                if (synthEnhanceError) setSynthEnhanceError(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                  e.preventDefault();
                                  handleEnhanceCommanderDirectives();
                                }
                              }}
                              rows={2}
                              placeholder="Describe your idea to automatically tailor directives for Commander, Alpha, Beta, and Synthesizer..."
                              className="w-full sm:flex-1 rounded-lg border border-zinc-700 bg-zinc-900/90 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-500 resize-none font-sans"
                            />
                            <button
                              type="button"
                              onClick={handleEnhanceCommanderDirectives}
                              disabled={!commanderEnhanceIdea.trim() || isEnhancingCommanderAny}
                              className={`px-3.5 py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-all shrink-0 self-stretch sm:self-auto ${
                                isEnhancingCommanderAny
                                  ? 'border-indigo-500/30 bg-indigo-950/40 text-indigo-300/60 cursor-not-allowed'
                                  : !commanderEnhanceIdea.trim()
                                  ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                  : 'border-indigo-500/50 bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-200 hover:text-white shadow-[0_0_12px_rgba(99,102,241,0.25)] active:scale-95'
                              }`}
                              title={
                                !commanderEnhanceIdea.trim()
                                  ? 'Type your raw idea first'
                                  : 'AI Enhance: independently generate Commander plan, Alpha directives, Beta directives, and Synthesizer directives'
                              }
                            >
                              {isEnhancingCommanderAny ? (
                                <Loader2 size={13} className="animate-spin text-indigo-300" />
                              ) : (
                                <Sparkles size={13} className="text-amber-400" />
                              )}
                              <span>{isEnhancingCommanderAny ? 'Enhancing...' : 'AI Enhance'}</span>
                            </button>
                          </div>
                        </div>

                        {/* Commander Configuration */}
                        <div className="p-2.5 rounded-lg border border-indigo-500/20 bg-indigo-950/10 space-y-2">
                          <div className="text-[11px] font-semibold text-indigo-300 flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <span>Commander (Supreme Strategic Director)</span>
                              {enhancingCommanderPlan && (
                                <span className="text-[10px] text-indigo-400 flex items-center gap-1 font-mono font-normal">
                                  <Loader2 size={10} className="animate-spin" />
                                  <span>Enhancing...</span>
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleResetCommanderPlanToDefault}
                                className="text-[10px] font-medium text-zinc-400 hover:text-indigo-200 px-2 py-0.5 rounded border border-zinc-700/60 hover:border-indigo-500/40 bg-zinc-900/80 hover:bg-indigo-950/40 flex items-center gap-1 transition-colors"
                                title="Reset Commander's tactical plan to default"
                              >
                                <RotateCcw size={10} />
                                <span>Reset to Default</span>
                              </button>
                              <span className="text-[10px] text-zinc-400 font-mono">STEP 1</span>
                            </div>
                          </div>

                          {/* Nested compact AI Enhance for Commander */}
                          <div className="p-2 rounded-md border border-indigo-500/20 bg-black/40 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[10.5px] font-semibold text-indigo-300 flex items-center gap-1">
                                <Sparkles size={11} className="text-amber-400" />
                                <span>Describe your idea</span>
                                <span className="text-zinc-500 text-[9.5px] font-normal">(Commander plan only)</span>
                              </label>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-1.5">
                              <input
                                type="text"
                                value={singleCommanderIdea}
                                onChange={(e) => {
                                  setSingleCommanderIdea(e.target.value);
                                  if (commanderEnhanceError) setCommanderEnhanceError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSingleEnhanceCommander();
                                  }
                                }}
                                placeholder="Describe idea for Commander's tactical plan..."
                                className="flex-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-500"
                              />
                              <button
                                type="button"
                                onClick={handleSingleEnhanceCommander}
                                disabled={!singleCommanderIdea.trim() || enhancingCommanderPlan}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 transition-all shrink-0 ${
                                  enhancingCommanderPlan
                                    ? 'border-indigo-500/30 bg-indigo-950/40 text-indigo-300/60 cursor-not-allowed'
                                    : !singleCommanderIdea.trim()
                                    ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                    : 'border-indigo-500/50 bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-200 hover:text-white shadow-[0_0_8px_rgba(99,102,241,0.2)] active:scale-95'
                                }`}
                                title={!singleCommanderIdea.trim() ? 'Type your idea first' : 'AI Enhance Commander Plan only'}
                              >
                                {enhancingCommanderPlan ? (
                                  <Loader2 size={11} className="animate-spin text-indigo-300" />
                                ) : (
                                  <Sparkles size={11} className="text-amber-400" />
                                )}
                                <span>{enhancingCommanderPlan ? 'Enhancing...' : 'AI Enhance'}</span>
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-zinc-400 block mb-0.5">
                              Commander's Fixed Plan / Task
                            </label>
                            <textarea
                              value={commanderConfig.manualConfig.commanderPlan}
                              onChange={(e) => {
                                const updated: CommanderConfig = {
                                  ...commanderConfig,
                                  manualConfig: {
                                    ...commanderConfig.manualConfig,
                                    commanderPlan: e.target.value,
                                  },
                                };
                                setCommanderConfig(updated);
                                storage.saveCommanderConfig(updated);
                              }}
                              rows={2}
                              placeholder="Commander tactical directive..."
                              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-500 resize-none font-sans"
                            />
                            {commanderEnhanceError && (
                              <p className="text-[10.5px] text-red-400 flex items-center gap-1 pt-0.5">
                                <AlertCircle size={10} />
                                <span>{commanderEnhanceError}</span>
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Agent Alpha Configuration */}
                        <div className={`p-2.5 rounded-lg border border-cyan-500/20 bg-cyan-950/10 space-y-2 transition-opacity ${commanderConfig.alphaEnabled === false ? 'opacity-65' : ''}`}>
                          <div className="text-[11px] font-semibold text-cyan-300 flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <span>Agent Alpha (Specialist 1)</span>
                              {commanderConfig.alphaEnabled === false && (
                                <span className="text-[10px] text-zinc-500 font-normal font-mono">(Disabled)</span>
                              )}
                              {enhancingAlphaDirectives && (
                                <span className="text-[10px] text-cyan-400 flex items-center gap-1 font-mono font-normal">
                                  <Loader2 size={10} className="animate-spin" />
                                  <span>Enhancing...</span>
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <label className="flex items-center gap-1.5 cursor-pointer text-[10.5px] text-cyan-300 font-medium select-none">
                                <input
                                  type="checkbox"
                                  checked={commanderConfig.alphaEnabled !== false}
                                  onChange={(e) => {
                                    const updated = storage.setCommanderAgentEnabled('alpha', e.target.checked);
                                    setCommanderConfig(updated);
                                    triggerSettingsToast(e.target.checked ? 'Agent Alpha enabled' : 'Agent Alpha disabled');
                                  }}
                                  className="rounded border-zinc-700 text-cyan-500 focus:ring-0"
                                />
                                <span>Enabled</span>
                              </label>
                              <button
                                type="button"
                                onClick={handleResetAlphaToDefault}
                                className="text-[10px] font-medium text-zinc-400 hover:text-cyan-200 px-2 py-0.5 rounded border border-zinc-700/60 hover:border-cyan-500/40 bg-zinc-900/80 hover:bg-cyan-950/40 flex items-center gap-1 transition-colors"
                                title="Reset Agent Alpha fields & search to defaults"
                              >
                                <RotateCcw size={10} />
                                <span>Reset to Default</span>
                              </button>
                              <label className="flex items-center gap-1.5 cursor-pointer text-[10.5px] text-zinc-300">
                                <input
                                  type="checkbox"
                                  checked={commanderConfig.manualConfig.alphaSearchEnabled}
                                  onChange={(e) => {
                                    const updated: CommanderConfig = {
                                      ...commanderConfig,
                                      manualConfig: {
                                        ...commanderConfig.manualConfig,
                                        alphaSearchEnabled: e.target.checked,
                                      },
                                    };
                                    setCommanderConfig(updated);
                                    storage.saveCommanderConfig(updated);
                                  }}
                                  className="rounded border-zinc-700 text-cyan-500 focus:ring-0"
                                />
                                <span>Web Search</span>
                              </label>
                            </div>
                          </div>

                          {/* Nested compact AI Enhance for Agent Alpha */}
                          <div className="p-2 rounded-md border border-cyan-500/20 bg-black/40 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[10.5px] font-semibold text-cyan-300 flex items-center gap-1">
                                <Sparkles size={11} className="text-amber-400" />
                                <span>Describe your idea</span>
                                <span className="text-zinc-500 text-[9.5px] font-normal">(Alpha directives only)</span>
                              </label>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-1.5">
                              <input
                                type="text"
                                value={singleAlphaIdea}
                                onChange={(e) => {
                                  setSingleAlphaIdea(e.target.value);
                                  if (alphaEnhanceError) setAlphaEnhanceError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSingleEnhanceAlpha();
                                  }
                                }}
                                placeholder="Describe idea for Alpha's role, task & search query..."
                                className="flex-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-cyan-500"
                              />
                              <button
                                type="button"
                                onClick={handleSingleEnhanceAlpha}
                                disabled={!singleAlphaIdea.trim() || enhancingAlphaDirectives}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 transition-all shrink-0 ${
                                  enhancingAlphaDirectives
                                    ? 'border-cyan-500/30 bg-cyan-950/40 text-cyan-300/60 cursor-not-allowed'
                                    : !singleAlphaIdea.trim()
                                    ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                    : 'border-cyan-500/50 bg-cyan-600/30 hover:bg-cyan-600/50 text-cyan-200 hover:text-white shadow-[0_0_8px_rgba(6,182,212,0.2)] active:scale-95'
                                }`}
                                title={!singleAlphaIdea.trim() ? 'Type your idea first' : 'AI Enhance Agent Alpha only'}
                              >
                                {enhancingAlphaDirectives ? (
                                  <Loader2 size={11} className="animate-spin text-cyan-300" />
                                ) : (
                                  <Sparkles size={11} className="text-amber-400" />
                                )}
                                <span>{enhancingAlphaDirectives ? 'Enhancing...' : 'AI Enhance'}</span>
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div>
                              <label className="text-[10px] text-zinc-400 block mb-0.5">
                                Role Name
                              </label>
                              <input
                                type="text"
                                value={commanderConfig.manualConfig.alphaRole}
                                onChange={(e) => {
                                  const updated: CommanderConfig = {
                                    ...commanderConfig,
                                    manualConfig: {
                                      ...commanderConfig.manualConfig,
                                      alphaRole: e.target.value,
                                    },
                                  };
                                  setCommanderConfig(updated);
                                  storage.saveCommanderConfig(updated);
                                }}
                                placeholder="e.g. Lead Technical Investigator"
                                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-cyan-500"
                              />
                            </div>

                            <CommanderModelSelector
                              agentKey="alpha"
                              title="Agent Alpha Model"
                              roleSubtitle="Specialist 1 Investigation Model"
                              themeColor="cyan"
                              compact
                              value={storage.getCommanderAgentModel('alpha')}
                              configuredProviders={configuredAIProviders}
                              onChange={(val) => {
                                const updated = storage.setCommanderAgentModel('alpha', val);
                                setCommanderConfig(updated);
                              }}
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-zinc-400 block mb-0.5">
                              Search Query (optional)
                            </label>
                            <input
                              type="text"
                              value={commanderConfig.manualConfig.alphaSearchQuery}
                              onChange={(e) => {
                                const updated: CommanderConfig = {
                                  ...commanderConfig,
                                  manualConfig: {
                                    ...commanderConfig.manualConfig,
                                    alphaSearchQuery: e.target.value,
                                  },
                                };
                                setCommanderConfig(updated);
                                storage.saveCommanderConfig(updated);
                              }}
                              placeholder="Blank = inherits user query"
                              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-cyan-500"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-zinc-400 block mb-0.5">
                              Task Instructions
                            </label>
                            <textarea
                              value={commanderConfig.manualConfig.alphaTask}
                              onChange={(e) => {
                                const updated: CommanderConfig = {
                                  ...commanderConfig,
                                  manualConfig: {
                                    ...commanderConfig.manualConfig,
                                    alphaTask: e.target.value,
                                  },
                                };
                                setCommanderConfig(updated);
                                storage.saveCommanderConfig(updated);
                              }}
                              rows={2}
                              placeholder="Alpha task directives..."
                              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-cyan-500 resize-none font-sans"
                            />
                          </div>
                          {alphaEnhanceError && (
                            <p className="text-[10.5px] text-red-400 flex items-center gap-1 pt-0.5">
                              <AlertCircle size={10} />
                              <span>{alphaEnhanceError}</span>
                            </p>
                          )}
                        </div>

                        {/* Agent Beta Configuration */}
                        <div className={`p-2.5 rounded-lg border border-purple-500/20 bg-purple-950/10 space-y-2 transition-opacity ${commanderConfig.betaEnabled === false ? 'opacity-65' : ''}`}>
                          <div className="text-[11px] font-semibold text-purple-300 flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <span>Agent Beta (Counter-Perspective / Specialist 2)</span>
                              {commanderConfig.betaEnabled === false && (
                                <span className="text-[10px] text-zinc-500 font-normal font-mono">(Disabled)</span>
                              )}
                              {enhancingBetaDirectives && (
                                <span className="text-[10px] text-purple-400 flex items-center gap-1 font-mono font-normal">
                                  <Loader2 size={10} className="animate-spin" />
                                  <span>Enhancing...</span>
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <label className="flex items-center gap-1.5 cursor-pointer text-[10.5px] text-purple-300 font-medium select-none">
                                <input
                                  type="checkbox"
                                  checked={commanderConfig.betaEnabled !== false}
                                  onChange={(e) => {
                                    const updated = storage.setCommanderAgentEnabled('beta', e.target.checked);
                                    setCommanderConfig(updated);
                                    triggerSettingsToast(e.target.checked ? 'Agent Beta enabled' : 'Agent Beta disabled');
                                  }}
                                  className="rounded border-zinc-700 text-purple-500 focus:ring-0"
                                />
                                <span>Enabled</span>
                              </label>
                              <button
                                type="button"
                                onClick={handleResetBetaToDefault}
                                className="text-[10px] font-medium text-zinc-400 hover:text-purple-200 px-2 py-0.5 rounded border border-zinc-700/60 hover:border-purple-500/40 bg-zinc-900/80 hover:bg-purple-950/40 flex items-center gap-1 transition-colors"
                                title="Reset Agent Beta fields & search to defaults"
                              >
                                <RotateCcw size={10} />
                                <span>Reset to Default</span>
                              </button>
                              <label className="flex items-center gap-1.5 cursor-pointer text-[10.5px] text-zinc-300">
                                <input
                                  type="checkbox"
                                  checked={commanderConfig.manualConfig.betaSearchEnabled}
                                  onChange={(e) => {
                                    const updated: CommanderConfig = {
                                      ...commanderConfig,
                                      manualConfig: {
                                        ...commanderConfig.manualConfig,
                                        betaSearchEnabled: e.target.checked,
                                      },
                                    };
                                    setCommanderConfig(updated);
                                    storage.saveCommanderConfig(updated);
                                  }}
                                  className="rounded border-zinc-700 text-purple-500 focus:ring-0"
                                />
                                <span>Web Search</span>
                              </label>
                            </div>
                          </div>

                          {/* Nested compact AI Enhance for Agent Beta */}
                          <div className="p-2 rounded-md border border-purple-500/20 bg-black/40 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[10.5px] font-semibold text-purple-300 flex items-center gap-1">
                                <Sparkles size={11} className="text-amber-400" />
                                <span>Describe your idea</span>
                                <span className="text-zinc-500 text-[9.5px] font-normal">(Beta directives only)</span>
                              </label>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-1.5">
                              <input
                                type="text"
                                value={singleBetaIdea}
                                onChange={(e) => {
                                  setSingleBetaIdea(e.target.value);
                                  if (betaEnhanceError) setBetaEnhanceError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSingleEnhanceBeta();
                                  }
                                }}
                                placeholder="Describe idea for Beta's counter-angle, task & search query..."
                                className="flex-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-purple-500"
                              />
                              <button
                                type="button"
                                onClick={handleSingleEnhanceBeta}
                                disabled={!singleBetaIdea.trim() || enhancingBetaDirectives}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 transition-all shrink-0 ${
                                  enhancingBetaDirectives
                                    ? 'border-purple-500/30 bg-purple-950/40 text-purple-300/60 cursor-not-allowed'
                                    : !singleBetaIdea.trim()
                                    ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                    : 'border-purple-500/50 bg-purple-600/30 hover:bg-purple-600/50 text-purple-200 hover:text-white shadow-[0_0_8px_rgba(168,85,247,0.2)] active:scale-95'
                                }`}
                                title={!singleBetaIdea.trim() ? 'Type your idea first' : 'AI Enhance Agent Beta only'}
                              >
                                {enhancingBetaDirectives ? (
                                  <Loader2 size={11} className="animate-spin text-purple-300" />
                                ) : (
                                  <Sparkles size={11} className="text-amber-400" />
                                )}
                                <span>{enhancingBetaDirectives ? 'Enhancing...' : 'AI Enhance'}</span>
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div>
                              <label className="text-[10px] text-zinc-400 block mb-0.5">
                                Role Name
                              </label>
                              <input
                                type="text"
                                value={commanderConfig.manualConfig.betaRole}
                                onChange={(e) => {
                                  const updated: CommanderConfig = {
                                    ...commanderConfig,
                                    manualConfig: {
                                      ...commanderConfig.manualConfig,
                                      betaRole: e.target.value,
                                    },
                                  };
                                  setCommanderConfig(updated);
                                  storage.saveCommanderConfig(updated);
                                }}
                                placeholder="e.g. Counter-Perspective & Risk Analyst"
                                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-purple-500"
                              />
                            </div>

                            <CommanderModelSelector
                              agentKey="beta"
                              title="Agent Beta Model"
                              roleSubtitle="Specialist 2 Counter-Analysis Model"
                              themeColor="purple"
                              compact
                              value={storage.getCommanderAgentModel('beta')}
                              configuredProviders={configuredAIProviders}
                              onChange={(val) => {
                                const updated = storage.setCommanderAgentModel('beta', val);
                                setCommanderConfig(updated);
                              }}
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-zinc-400 block mb-0.5">
                              Search Query (optional)
                            </label>
                            <input
                              type="text"
                              value={commanderConfig.manualConfig.betaSearchQuery}
                              onChange={(e) => {
                                const updated: CommanderConfig = {
                                  ...commanderConfig,
                                  manualConfig: {
                                    ...commanderConfig.manualConfig,
                                    betaSearchQuery: e.target.value,
                                  },
                                };
                                setCommanderConfig(updated);
                                storage.saveCommanderConfig(updated);
                              }}
                              placeholder="Blank = inherits user query"
                              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-purple-500"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-zinc-400 block mb-0.5">
                              Task Instructions
                            </label>
                            <textarea
                              value={commanderConfig.manualConfig.betaTask}
                              onChange={(e) => {
                                const updated: CommanderConfig = {
                                  ...commanderConfig,
                                  manualConfig: {
                                    ...commanderConfig.manualConfig,
                                    betaTask: e.target.value,
                                  },
                                };
                                setCommanderConfig(updated);
                                storage.saveCommanderConfig(updated);
                              }}
                              rows={2}
                              placeholder="Beta task directives..."
                              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-purple-500 resize-none font-sans"
                            />
                          </div>
                          {betaEnhanceError && (
                            <p className="text-[10.5px] text-red-400 flex items-center gap-1 pt-0.5">
                              <AlertCircle size={10} />
                              <span>{betaEnhanceError}</span>
                            </p>
                          )}
                        </div>

                        {/* Final Synthesizer Configuration */}
                        <div className={`p-2.5 rounded-lg border border-emerald-500/20 bg-emerald-950/10 space-y-2 transition-opacity ${commanderConfig.synthesizerEnabled === false ? 'opacity-65' : ''}`}>
                          <div className="text-[11px] font-semibold text-emerald-300 flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <span>Final Synthesizer (Supreme Master Synthesis)</span>
                              {commanderConfig.synthesizerEnabled === false && (
                                <span className="text-[10px] text-zinc-500 font-normal font-mono">(Disabled)</span>
                              )}
                              {enhancingSynthDirectives && (
                                <span className="text-[10px] text-emerald-400 flex items-center gap-1 font-mono font-normal">
                                  <Loader2 size={10} className="animate-spin" />
                                  <span>Enhancing...</span>
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <label className="flex items-center gap-1.5 cursor-pointer text-[10.5px] text-emerald-300 font-medium select-none">
                                <input
                                  type="checkbox"
                                  checked={commanderConfig.synthesizerEnabled !== false}
                                  onChange={(e) => {
                                    const updated = storage.setCommanderAgentEnabled('synthesizer', e.target.checked);
                                    setCommanderConfig(updated);
                                    triggerSettingsToast(e.target.checked ? 'Final Synthesizer enabled' : 'Final Synthesizer disabled');
                                  }}
                                  className="rounded border-zinc-700 text-emerald-500 focus:ring-0"
                                />
                                <span>Enabled</span>
                              </label>
                              <button
                                type="button"
                                onClick={handleResetSynthToDefault}
                                className="text-[10px] font-medium text-zinc-400 hover:text-emerald-200 px-2 py-0.5 rounded border border-zinc-700/60 hover:border-emerald-500/40 bg-zinc-900/80 hover:bg-emerald-950/40 flex items-center gap-1 transition-colors"
                                title="Reset Final Synthesizer directives to default"
                              >
                                <RotateCcw size={10} />
                                <span>Reset to Default</span>
                              </button>
                              <span className="text-[10px] text-zinc-400 font-mono">STEP 4</span>
                            </div>
                          </div>

                          <CommanderModelSelector
                            agentKey="synthesizer"
                            title="Final Synthesizer Model"
                            roleSubtitle="Harmonizes Alpha & Beta findings into definitive intelligence"
                            themeColor="emerald"
                            compact
                            value={storage.getCommanderAgentModel('synthesizer')}
                            configuredProviders={configuredAIProviders}
                            onChange={(val) => {
                              const updated = storage.setCommanderAgentModel('synthesizer', val);
                              setCommanderConfig(updated);
                            }}
                          />

                          {/* Nested compact AI Enhance for Final Synthesizer */}
                          <div className="p-2 rounded-md border border-emerald-500/20 bg-black/40 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[10.5px] font-semibold text-emerald-300 flex items-center gap-1">
                                <Sparkles size={11} className="text-amber-400" />
                                <span>Describe your idea</span>
                                <span className="text-zinc-500 text-[9.5px] font-normal">(Synthesis focus only)</span>
                              </label>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-1.5">
                              <input
                                type="text"
                                value={singleSynthIdea}
                                onChange={(e) => {
                                  setSingleSynthIdea(e.target.value);
                                  if (synthEnhanceError) setSynthEnhanceError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSingleEnhanceSynth();
                                  }
                                }}
                                placeholder="Describe idea for synthesis focus and harmonization..."
                                className="flex-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-emerald-500"
                              />
                              <button
                                type="button"
                                onClick={handleSingleEnhanceSynth}
                                disabled={!singleSynthIdea.trim() || enhancingSynthDirectives}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 transition-all shrink-0 ${
                                  enhancingSynthDirectives
                                    ? 'border-emerald-500/30 bg-emerald-950/40 text-emerald-300/60 cursor-not-allowed'
                                    : !singleSynthIdea.trim()
                                    ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                    : 'border-emerald-500/50 bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-200 hover:text-white shadow-[0_0_8px_rgba(16,185,129,0.2)] active:scale-95'
                                }`}
                                title={!singleSynthIdea.trim() ? 'Type your idea first' : 'AI Enhance Synthesizer only'}
                              >
                                {enhancingSynthDirectives ? (
                                  <Loader2 size={11} className="animate-spin text-emerald-300" />
                                ) : (
                                  <Sparkles size={11} className="text-amber-400" />
                                )}
                                <span>{enhancingSynthDirectives ? 'Enhancing...' : 'AI Enhance'}</span>
                              </button>
                            </div>
                          </div>

                          <div>
                            <label className="text-[10px] text-zinc-400 block mb-0.5">
                              Synthesis Directives / Focus (optional)
                            </label>
                            <textarea
                              value={commanderConfig.manualConfig.synthesizerDirectives || ''}
                              onChange={(e) => {
                                const updated: CommanderConfig = {
                                  ...commanderConfig,
                                  manualConfig: {
                                    ...commanderConfig.manualConfig,
                                    synthesizerDirectives: e.target.value,
                                  },
                                };
                                setCommanderConfig(updated);
                                storage.saveCommanderConfig(updated);
                              }}
                              rows={2}
                              placeholder="e.g. Harmonize empirical findings with stress-tests to provide balanced, definitive intelligence..."
                              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-emerald-500 resize-none font-sans"
                            />
                          </div>
                          {synthEnhanceError && (
                            <p className="text-[10.5px] text-red-400 flex items-center gap-1 pt-0.5">
                              <AlertCircle size={10} />
                              <span>{synthEnhanceError}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Editable System Prompts Accordion */}
                      <div className="rounded-xl border border-zinc-800 bg-black/40 overflow-hidden">
                        <div className="w-full p-3 text-xs font-semibold text-zinc-200 flex items-center justify-between transition-colors bg-zinc-900/60 hover:bg-zinc-850">
                          <button
                            type="button"
                            onClick={() => setCommanderPromptsExpanded((prev) => !prev)}
                            className="flex items-center gap-2 hover:text-white flex-1 text-left"
                          >
                            <Shield size={13} className="text-indigo-400 shrink-0" />
                            <span>System Prompts (Commander, Alpha, Beta, Synthesizer)</span>
                          </button>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCopyCommanderManualSettings();
                              }}
                              className={`px-2 py-0.5 rounded border text-[10.5px] font-medium flex items-center gap-1 transition-all ${
                                copiedCommanderDirectives
                                  ? 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300'
                                  : 'border-zinc-700 hover:border-zinc-500 bg-zinc-800 hover:bg-zinc-750 text-zinc-300 hover:text-white'
                              }`}
                              title="Copy all 4 agent system prompts and manual directives"
                            >
                              {copiedCommanderDirectives ? (
                                <>
                                  <Check size={11} className="text-emerald-400" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={11} className="text-indigo-400" />
                                  <span>Copy All</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setCommanderPromptsExpanded((prev) => !prev)}
                              className="text-zinc-400 hover:text-white pl-1"
                              aria-label="Toggle prompts accordion"
                            >
                              {commanderPromptsExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>
                          </div>
                        </div>

                        {commanderPromptsExpanded && (
                          <div className="p-3 space-y-3 border-t border-zinc-800/80 text-xs">
                            {/* Commander Prompt */}
                            <div className="p-2.5 rounded-lg border border-indigo-500/20 bg-indigo-950/10 space-y-2">
                              <div className="text-[11px] font-semibold text-indigo-300 flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5">
                                  <span>Commander System Prompt (Strategic Planner)</span>
                                  {enhancingCommanderSystemPrompt && (
                                    <span className="text-[10px] text-indigo-400 flex items-center gap-1 font-mono font-normal">
                                      <Loader2 size={10} className="animate-spin" />
                                      <span>Enhancing...</span>
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={handleResetCommanderSystemPrompt}
                                  className="text-[10px] font-medium text-zinc-400 hover:text-indigo-200 px-2 py-0.5 rounded border border-zinc-700/60 hover:border-indigo-500/40 bg-zinc-900/80 hover:bg-indigo-950/40 flex items-center gap-1 transition-colors"
                                  title="Reset Commander system prompt to default"
                                >
                                  <RotateCcw size={10} />
                                  <span>Reset</span>
                                </button>
                              </div>

                              {/* Nested compact AI Enhance for Commander System Prompt */}
                              <div className="p-2 rounded-md border border-indigo-500/20 bg-black/40 space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <label className="text-[10.5px] font-semibold text-indigo-300 flex items-center gap-1">
                                    <Sparkles size={11} className="text-amber-400" />
                                    <span>Describe prompt focus / persona style</span>
                                  </label>
                                </div>
                                <div className="flex flex-col sm:flex-row gap-1.5">
                                  <input
                                    type="text"
                                    value={singleCommanderSystemPromptIdea}
                                    onChange={(e) => {
                                      setSingleCommanderSystemPromptIdea(e.target.value);
                                      if (commanderSystemPromptError) setCommanderSystemPromptError(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleEnhanceCommanderSystemPrompt();
                                      }
                                    }}
                                    placeholder="e.g. Focus on military precision, operational delegation, and zero ambiguity..."
                                    className="flex-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={handleEnhanceCommanderSystemPrompt}
                                    disabled={!singleCommanderSystemPromptIdea.trim() || enhancingCommanderSystemPrompt}
                                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 transition-all shrink-0 ${
                                      enhancingCommanderSystemPrompt
                                        ? 'border-indigo-500/30 bg-indigo-950/40 text-indigo-300/60 cursor-not-allowed'
                                        : !singleCommanderSystemPromptIdea.trim()
                                        ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                        : 'border-indigo-500/50 bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-200 hover:text-white shadow-[0_0_8px_rgba(99,102,241,0.2)] active:scale-95'
                                    }`}
                                    title={!singleCommanderSystemPromptIdea.trim() ? 'Type prompt idea first' : 'AI Enhance Commander System Prompt'}
                                  >
                                    {enhancingCommanderSystemPrompt ? (
                                      <Loader2 size={11} className="animate-spin text-indigo-300" />
                                    ) : (
                                      <Sparkles size={11} className="text-amber-400" />
                                    )}
                                    <span>{enhancingCommanderSystemPrompt ? 'Enhancing...' : 'AI Enhance'}</span>
                                  </button>
                                </div>
                              </div>

                              <textarea
                                value={commanderConfig.systemPrompts.commander}
                                onChange={(e) => {
                                  const updated: CommanderConfig = {
                                    ...commanderConfig,
                                    systemPrompts: {
                                      ...commanderConfig.systemPrompts,
                                      commander: e.target.value,
                                    },
                                  };
                                  setCommanderConfig(updated);
                                  storage.saveCommanderConfig(updated);
                                }}
                                rows={3}
                                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-500 resize-none font-sans"
                              />
                              {commanderSystemPromptError && (
                                <p className="text-[10.5px] text-red-400 flex items-center gap-1 pt-0.5">
                                  <AlertCircle size={10} />
                                  <span>{commanderSystemPromptError}</span>
                                </p>
                              )}
                            </div>

                            {/* Alpha Prompt */}
                            <div className="p-2.5 rounded-lg border border-cyan-500/20 bg-cyan-950/10 space-y-2">
                              <div className="text-[11px] font-semibold text-cyan-300 flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5">
                                  <span>Agent Alpha System Prompt (Lead Investigator)</span>
                                  {enhancingAlphaSystemPrompt && (
                                    <span className="text-[10px] text-cyan-400 flex items-center gap-1 font-mono font-normal">
                                      <Loader2 size={10} className="animate-spin" />
                                      <span>Enhancing...</span>
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={handleResetAlphaSystemPrompt}
                                  className="text-[10px] font-medium text-zinc-400 hover:text-cyan-200 px-2 py-0.5 rounded border border-zinc-700/60 hover:border-cyan-500/40 bg-zinc-900/80 hover:bg-cyan-950/40 flex items-center gap-1 transition-colors"
                                  title="Reset Agent Alpha system prompt to default"
                                >
                                  <RotateCcw size={10} />
                                  <span>Reset</span>
                                </button>
                              </div>

                              {/* Nested compact AI Enhance for Alpha System Prompt */}
                              <div className="p-2 rounded-md border border-cyan-500/20 bg-black/40 space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <label className="text-[10.5px] font-semibold text-cyan-300 flex items-center gap-1">
                                    <Sparkles size={11} className="text-amber-400" />
                                    <span>Describe prompt focus / persona style</span>
                                  </label>
                                </div>
                                <div className="flex flex-col sm:flex-row gap-1.5">
                                  <input
                                    type="text"
                                    value={singleAlphaSystemPromptIdea}
                                    onChange={(e) => {
                                      setSingleAlphaSystemPromptIdea(e.target.value);
                                      if (alphaSystemPromptError) setAlphaSystemPromptError(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleEnhanceAlphaSystemPrompt();
                                      }
                                    }}
                                    placeholder="e.g. Focus on deep-tech engineering, empirical benchmarks, and code analysis..."
                                    className="flex-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-cyan-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={handleEnhanceAlphaSystemPrompt}
                                    disabled={!singleAlphaSystemPromptIdea.trim() || enhancingAlphaSystemPrompt}
                                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 transition-all shrink-0 ${
                                      enhancingAlphaSystemPrompt
                                        ? 'border-cyan-500/30 bg-cyan-950/40 text-cyan-300/60 cursor-not-allowed'
                                        : !singleAlphaSystemPromptIdea.trim()
                                        ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                        : 'border-cyan-500/50 bg-cyan-600/30 hover:bg-cyan-600/50 text-cyan-200 hover:text-white shadow-[0_0_8px_rgba(6,182,212,0.2)] active:scale-95'
                                    }`}
                                    title={!singleAlphaSystemPromptIdea.trim() ? 'Type prompt idea first' : 'AI Enhance Agent Alpha System Prompt'}
                                  >
                                    {enhancingAlphaSystemPrompt ? (
                                      <Loader2 size={11} className="animate-spin text-cyan-300" />
                                    ) : (
                                      <Sparkles size={11} className="text-amber-400" />
                                    )}
                                    <span>{enhancingAlphaSystemPrompt ? 'Enhancing...' : 'AI Enhance'}</span>
                                  </button>
                                </div>
                              </div>

                              <textarea
                                value={commanderConfig.systemPrompts.alpha}
                                onChange={(e) => {
                                  const updated: CommanderConfig = {
                                    ...commanderConfig,
                                    systemPrompts: {
                                      ...commanderConfig.systemPrompts,
                                      alpha: e.target.value,
                                    },
                                  };
                                  setCommanderConfig(updated);
                                  storage.saveCommanderConfig(updated);
                                }}
                                rows={3}
                                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-cyan-500 resize-none font-sans"
                              />
                              {alphaSystemPromptError && (
                                <p className="text-[10.5px] text-red-400 flex items-center gap-1 pt-0.5">
                                  <AlertCircle size={10} />
                                  <span>{alphaSystemPromptError}</span>
                                </p>
                              )}
                            </div>

                            {/* Beta Prompt */}
                            <div className="p-2.5 rounded-lg border border-purple-500/20 bg-purple-950/10 space-y-2">
                              <div className="text-[11px] font-semibold text-purple-300 flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5">
                                  <span>Agent Beta System Prompt (Counter-Perspective / Validator)</span>
                                  {enhancingBetaSystemPrompt && (
                                    <span className="text-[10px] text-purple-400 flex items-center gap-1 font-mono font-normal">
                                      <Loader2 size={10} className="animate-spin" />
                                      <span>Enhancing...</span>
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={handleResetBetaSystemPrompt}
                                  className="text-[10px] font-medium text-zinc-400 hover:text-purple-200 px-2 py-0.5 rounded border border-zinc-700/60 hover:border-purple-500/40 bg-zinc-900/80 hover:bg-purple-950/40 flex items-center gap-1 transition-colors"
                                  title="Reset Agent Beta system prompt to default"
                                >
                                  <RotateCcw size={10} />
                                  <span>Reset</span>
                                </button>
                              </div>

                              {/* Nested compact AI Enhance for Beta System Prompt */}
                              <div className="p-2 rounded-md border border-purple-500/20 bg-black/40 space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <label className="text-[10.5px] font-semibold text-purple-300 flex items-center gap-1">
                                    <Sparkles size={11} className="text-amber-400" />
                                    <span>Describe prompt focus / persona style</span>
                                  </label>
                                </div>
                                <div className="flex flex-col sm:flex-row gap-1.5">
                                  <input
                                    type="text"
                                    value={singleBetaSystemPromptIdea}
                                    onChange={(e) => {
                                      setSingleBetaSystemPromptIdea(e.target.value);
                                      if (betaSystemPromptError) setBetaSystemPromptError(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleEnhanceBetaSystemPrompt();
                                      }
                                    }}
                                    placeholder="e.g. Focus on cynical risk evaluation, failure modes, and security vulnerabilities..."
                                    className="flex-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-purple-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={handleEnhanceBetaSystemPrompt}
                                    disabled={!singleBetaSystemPromptIdea.trim() || enhancingBetaSystemPrompt}
                                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 transition-all shrink-0 ${
                                      enhancingBetaSystemPrompt
                                        ? 'border-purple-500/30 bg-purple-950/40 text-purple-300/60 cursor-not-allowed'
                                        : !singleBetaSystemPromptIdea.trim()
                                        ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                        : 'border-purple-500/50 bg-purple-600/30 hover:bg-purple-600/50 text-purple-200 hover:text-white shadow-[0_0_8px_rgba(168,85,247,0.2)] active:scale-95'
                                    }`}
                                    title={!singleBetaSystemPromptIdea.trim() ? 'Type prompt idea first' : 'AI Enhance Agent Beta System Prompt'}
                                  >
                                    {enhancingBetaSystemPrompt ? (
                                      <Loader2 size={11} className="animate-spin text-purple-300" />
                                    ) : (
                                      <Sparkles size={11} className="text-amber-400" />
                                    )}
                                    <span>{enhancingBetaSystemPrompt ? 'Enhancing...' : 'AI Enhance'}</span>
                                  </button>
                                </div>
                              </div>

                              <textarea
                                value={commanderConfig.systemPrompts.beta}
                                onChange={(e) => {
                                  const updated: CommanderConfig = {
                                    ...commanderConfig,
                                    systemPrompts: {
                                      ...commanderConfig.systemPrompts,
                                      beta: e.target.value,
                                    },
                                  };
                                  setCommanderConfig(updated);
                                  storage.saveCommanderConfig(updated);
                                }}
                                rows={3}
                                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-purple-500 resize-none font-sans"
                              />
                              {betaSystemPromptError && (
                                <p className="text-[10.5px] text-red-400 flex items-center gap-1 pt-0.5">
                                  <AlertCircle size={10} />
                                  <span>{betaSystemPromptError}</span>
                                </p>
                              )}
                            </div>

                            {/* Synthesizer Prompt */}
                            <div className="p-2.5 rounded-lg border border-emerald-500/20 bg-emerald-950/10 space-y-2">
                              <div className="text-[11px] font-semibold text-emerald-300 flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5">
                                  <span>Commander Final Synthesizer System Prompt</span>
                                  {enhancingSynthSystemPrompt && (
                                    <span className="text-[10px] text-emerald-400 flex items-center gap-1 font-mono font-normal">
                                      <Loader2 size={10} className="animate-spin" />
                                      <span>Enhancing...</span>
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={handleResetSynthSystemPrompt}
                                  className="text-[10px] font-medium text-zinc-400 hover:text-emerald-200 px-2 py-0.5 rounded border border-zinc-700/60 hover:border-emerald-500/40 bg-zinc-900/80 hover:bg-emerald-950/40 flex items-center gap-1 transition-colors"
                                  title="Reset Final Synthesizer system prompt to default"
                                >
                                  <RotateCcw size={10} />
                                  <span>Reset</span>
                                </button>
                              </div>

                              {/* Nested compact AI Enhance for Synthesizer System Prompt */}
                              <div className="p-2 rounded-md border border-emerald-500/20 bg-black/40 space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <label className="text-[10.5px] font-semibold text-emerald-300 flex items-center gap-1">
                                    <Sparkles size={11} className="text-amber-400" />
                                    <span>Describe prompt focus / persona style</span>
                                  </label>
                                </div>
                                <div className="flex flex-col sm:flex-row gap-1.5">
                                  <input
                                    type="text"
                                    value={singleSynthSystemPromptIdea}
                                    onChange={(e) => {
                                      setSingleSynthSystemPromptIdea(e.target.value);
                                      if (synthSystemPromptError) setSynthSystemPromptError(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleEnhanceSynthSystemPrompt();
                                      }
                                    }}
                                    placeholder="e.g. Focus on executive briefings, crystal-clear decision matrices, and definitive summaries..."
                                    className="flex-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-emerald-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={handleEnhanceSynthSystemPrompt}
                                    disabled={!singleSynthSystemPromptIdea.trim() || enhancingSynthSystemPrompt}
                                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1 transition-all shrink-0 ${
                                      enhancingSynthSystemPrompt
                                        ? 'border-emerald-500/30 bg-emerald-950/40 text-emerald-300/60 cursor-not-allowed'
                                        : !singleSynthSystemPromptIdea.trim()
                                        ? 'border-zinc-800 bg-zinc-900/50 text-zinc-500 cursor-not-allowed'
                                        : 'border-emerald-500/50 bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-200 hover:text-white shadow-[0_0_8px_rgba(16,185,129,0.2)] active:scale-95'
                                    }`}
                                    title={!singleSynthSystemPromptIdea.trim() ? 'Type prompt idea first' : 'AI Enhance Synthesizer System Prompt'}
                                  >
                                    {enhancingSynthSystemPrompt ? (
                                      <Loader2 size={11} className="animate-spin text-emerald-300" />
                                    ) : (
                                      <Sparkles size={11} className="text-amber-400" />
                                    )}
                                    <span>{enhancingSynthSystemPrompt ? 'Enhancing...' : 'AI Enhance'}</span>
                                  </button>
                                </div>
                              </div>

                              <textarea
                                value={commanderConfig.systemPrompts.synthesizer}
                                onChange={(e) => {
                                  const updated: CommanderConfig = {
                                    ...commanderConfig,
                                    systemPrompts: {
                                      ...commanderConfig.systemPrompts,
                                      synthesizer: e.target.value,
                                    },
                                  };
                                  setCommanderConfig(updated);
                                  storage.saveCommanderConfig(updated);
                                }}
                                rows={3}
                                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-emerald-500 resize-none font-sans"
                              />
                              {synthSystemPromptError && (
                                <p className="text-[10.5px] text-red-400 flex items-center gap-1 pt-0.5">
                                  <AlertCircle size={10} />
                                  <span>{synthSystemPromptError}</span>
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Reset to Defaults button */}
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            const def = storage.resetCommanderConfig();
                            setCommanderConfig(def);
                            triggerSettingsToast('Commander Mode settings and all 4 agent models reset to default.');
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-white rounded-lg bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700/60 flex items-center gap-1.5 transition-colors"
                        >
                          <RotateCcw size={12} />
                          <span>Reset Commander to Defaults</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* End of Scrollable Body */}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between p-4 sm:p-6 py-3.5 sm:py-3.5 border-t border-zinc-800 shrink-0 bg-[#161618]">
              <span className="text-[11px] text-zinc-500">
                All changes are saved automatically to your device.
              </span>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="text-xs font-medium px-4 py-2 rounded-xl bg-zinc-100 text-zinc-900 hover:bg-white transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Memory Management Modal (Short-term scratchpad) */}
      {memoryEditorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-700/80 bg-[#19191c] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-1 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <Brain size={16} className="text-cyan-400" />
                <h3 className="text-sm font-extrabold px-headline-aurora">
                  Short-Term Memory Scratchpad
                </h3>
              </div>
              <span className="text-[11px] text-zinc-500 font-mono">
                {memoryDraft.length}/{smartMemoryMaxLength.toLocaleString()}
              </span>
            </div>

            <p className="text-xs text-zinc-400">
              Short-term scratchpad context derived from recent messages. (For standing facts across all sessions, use Settings &gt; Permanent Memories).
            </p>

            <textarea
              value={memoryDraft}
              onChange={(e) => setMemoryDraft(e.target.value)}
              maxLength={smartMemoryMaxLength}
              placeholder="e.g. My preferred tech stack is TypeScript and React. Always explain complex concepts concisely."
              rows={6}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900/80 p-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-zinc-500 resize-none font-sans"
            />

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={clearMemory}
                className="text-xs text-red-400 hover:text-red-300 px-2 py-1 rounded hover:bg-red-500/10 flex items-center gap-1 transition-colors"
              >
                <Trash2 size={13} />
                Clear
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMemoryEditorOpen(false)}
                  className="text-xs px-3 py-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveMemory}
                  className="text-xs font-medium px-4 py-1.5 rounded-lg bg-zinc-100 text-zinc-900 hover:bg-white transition-colors"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Per-Session Memory Management Modal */}
      {sessionMemoryEditingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-700/80 bg-[#19191c] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <div className="flex items-center gap-2 min-w-0">
                <Brain size={16} className="text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold px-headline-aurora truncate">
                    Memory Scratchpad & Size
                  </h3>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {sessionMemoryEditingTarget.title}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] text-cyan-300 font-mono bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-500/30">
                  {sessionMemoryDraft.length}/{sessionMemoryDraftMaxLength.toLocaleString()}
                </span>
                <button
                  type="button"
                  onClick={handleCloseSessionMemoryEditor}
                  className="p-1 text-zinc-400 hover:text-zinc-200 rounded-md transition-colors"
                  title="Close"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Session Memory Size Limit Slider (500 - 15,000) */}
            <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900/70 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-200">
                  Session Memory Capacity
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-cyan-400 bg-cyan-950/80 px-2 py-0.5 rounded-md border border-cyan-500/30">
                    {sessionMemoryDraftMaxLength.toLocaleString()} chars
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSessionMemoryDraftMaxLengthChange(2200)}
                    disabled={sessionMemoryDraftMaxLength === 2200}
                    className={`text-[10.5px] px-2 py-0.5 rounded-md border flex items-center gap-1 transition-all ${
                      sessionMemoryDraftMaxLength === 2200
                        ? 'border-zinc-800 bg-zinc-900/40 text-zinc-600 cursor-not-allowed opacity-50'
                        : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white cursor-pointer'
                    }`}
                    title="Reset this session to 2,200 chars"
                  >
                    <RotateCcw size={10} />
                    <span>2.2k</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={500}
                  max={15000}
                  step={500}
                  value={sessionMemoryDraftMaxLength}
                  onChange={(e) => handleSessionMemoryDraftMaxLengthChange(Number(e.target.value))}
                  className="w-full h-1.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <input
                    type="number"
                    min={500}
                    max={15000}
                    step={500}
                    value={sessionMemoryDraftMaxLength}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!isNaN(val)) {
                        handleSessionMemoryDraftMaxLengthChange(val);
                      }
                    }}
                    className="w-18 px-2 py-0.5 text-xs font-mono rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-100 text-right outline-none focus:border-cyan-500"
                  />
                  <span className="text-[10px] text-zinc-500">chars</span>
                </div>
              </div>

              <div className="flex items-center justify-between text-[10.5px] text-zinc-500">
                <span>Range: 500 – 15,000 chars</span>
                <span className="text-cyan-400/90 font-medium">
                  ≈ {Math.round(sessionMemoryDraftMaxLength / 4)} tokens context
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">
                Scratchpad Notes for This Session:
              </label>
              <textarea
                value={sessionMemoryDraft}
                onChange={(e) => setSessionMemoryDraft(e.target.value)}
                maxLength={sessionMemoryDraftMaxLength}
                placeholder="e.g. User prefers concise bullet points and TypeScript examples..."
                rows={5}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900/90 p-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-cyan-500 resize-none font-sans"
                autoFocus
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={handleClearSessionMemory}
                className="text-xs text-red-400 hover:text-red-300 px-2.5 py-1.5 rounded-lg hover:bg-red-500/10 flex items-center gap-1 transition-colors"
              >
                <Trash2 size={13} />
                Clear
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCloseSessionMemoryEditor}
                  className="text-xs text-zinc-400 hover:text-zinc-200 px-3 py-1.5 rounded-lg hover:bg-zinc-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveSessionMemory}
                  className="text-xs px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium transition-colors"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Per-Session AI Model & Provider Selector Modal */}
      {sessionModelEditingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-700/80 bg-[#19191c] p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-purple-500/20 text-purple-300 border border-purple-500/30 grid place-items-center shrink-0">
                  <Bot size={15} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold px-headline-aurora truncate">
                    Session AI Model
                  </h3>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {sessionModelEditingTarget.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseSessionModelEditor}
                className="p-1 text-zinc-400 hover:text-zinc-200 rounded-md transition-colors"
                title="Close"
              >
                <X size={15} />
              </button>
            </div>

            <p className="text-xs text-zinc-400 shrink-0">
              Assign a dedicated AI Provider and Model from your configured AI Providers specifically for this chat session.
            </p>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto space-y-3.5 pr-1 specialist-popup-scroll">
              {/* Provider Selection */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Select AI Provider:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {/* Option 1: Default / Global Provider */}
                  <button
                    type="button"
                    onClick={() => {
                      setSessionModelProviderDraft('existing');
                      setSessionModelIdDraft('');
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between ${
                      sessionModelProviderDraft === 'existing'
                        ? 'border-cyan-500/60 bg-cyan-950/40 text-cyan-200 ring-1 ring-cyan-500/40'
                        : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800/60 text-zinc-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Cpu size={14} className={sessionModelProviderDraft === 'existing' ? 'text-cyan-400' : 'text-zinc-400'} />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-100">Global Default</div>
                        <div className="text-[10px] text-zinc-500 truncate">Use active setting</div>
                      </div>
                    </div>
                    {sessionModelProviderDraft === 'existing' && (
                      <Check size={13} className="text-cyan-400 shrink-0" />
                    )}
                  </button>

                  {/* Configured AI Providers from settings */}
                  {configuredAIProviders.map((provider) => {
                    const isSelected = sessionModelProviderDraft === provider.id;
                    const models = getProviderModels(provider);
                    const modelCount = models.length;
                    return (
                      <button
                        key={provider.id}
                        type="button"
                        onClick={() => {
                          setSessionModelProviderDraft(provider.id);
                          const defaultModel = models[0]?.id || provider.model || '';
                          setSessionModelIdDraft(defaultModel);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between ${
                          isSelected
                            ? 'border-purple-500/60 bg-purple-950/40 text-purple-200 ring-1 ring-purple-500/40'
                            : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800/60 text-zinc-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Bot size={14} className={isSelected ? 'text-purple-400' : 'text-zinc-400'} />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-zinc-100 truncate">{provider.name}</div>
                            <div className="text-[10px] text-zinc-500 truncate">
                              {modelCount} {modelCount === 1 ? 'model' : 'models'} available
                            </div>
                          </div>
                        </div>
                        {isSelected && (
                          <Check size={13} className="text-purple-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Model Selection for Selected Provider */}
              {sessionModelProviderDraft !== 'existing' && (
                <div className="space-y-2 pt-1 border-t border-zinc-800/80">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      Select Model:
                    </label>
                    <span className="text-[10.5px] font-mono text-purple-400 bg-purple-950/60 px-2 py-0.5 rounded border border-purple-500/30 truncate max-w-[200px]">
                      {sessionModelIdDraft || 'None selected'}
                    </span>
                  </div>

                  {(() => {
                    const provider = configuredAIProviders.find((p) => p.id === sessionModelProviderDraft);
                    const models = provider ? getProviderModels(provider) : [];

                    return (
                      <div className="space-y-2">
                        {models.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1 specialist-popup-scroll">
                            {models.map((m) => {
                              const isSelected = sessionModelIdDraft === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => setSessionModelIdDraft(m.id)}
                                  className={`p-2 rounded-lg border text-left text-xs transition-all flex items-center justify-between ${
                                    isSelected
                                      ? 'border-purple-500 bg-purple-900/30 text-purple-200 font-medium'
                                      : 'border-zinc-800 bg-zinc-900/40 hover:bg-zinc-800/60 text-zinc-300'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate">{m.name || m.id}</div>
                                    {m.name && m.name !== m.id && (
                                      <div className="text-[10px] text-zinc-500 font-mono truncate">{m.id}</div>
                                    )}
                                  </div>
                                  {isSelected && <Check size={12} className="text-purple-400 shrink-0 ml-1" />}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-zinc-500 italic p-2 bg-zinc-900/50 rounded-lg border border-zinc-800">
                            No predefined models for this provider. Enter a custom model ID below:
                          </p>
                        )}

                        {/* Custom Model ID override */}
                        <div className="pt-1">
                          <label className="text-[11px] text-zinc-400 block mb-1">
                            Or custom model ID:
                          </label>
                          <input
                            type="text"
                            value={sessionModelIdDraft}
                            onChange={(e) => setSessionModelIdDraft(e.target.value.trim())}
                            placeholder="e.g. gpt-4o, claude-3-5-sonnet-20241022, deepseek/deepseek-chat..."
                            className="w-full px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-purple-500 font-mono"
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between pt-2 border-t border-zinc-800 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSessionModelProviderDraft('existing');
                  setSessionModelIdDraft('');
                }}
                className="text-xs text-zinc-400 hover:text-zinc-200 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 flex items-center gap-1 transition-colors"
                title="Reset to Global Default"
              >
                <RotateCcw size={12} />
                <span>Reset to Default</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCloseSessionModelEditor}
                  className="text-xs text-zinc-400 hover:text-zinc-200 px-3 py-1.5 rounded-lg hover:bg-zinc-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveSessionModel}
                  className="text-xs px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-medium transition-colors"
                >
                  Save Model
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Fullscreen Image Preview Modal */}
      {fullscreenModalImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setFullscreenModalImage(null)}
        >
          <div
            className="relative max-w-5xl max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setFullscreenModalImage(null)}
              className="absolute -top-10 right-0 p-2 text-zinc-400 hover:text-white rounded-full bg-white/10 hover:bg-white/20 transition-all"
              title="Close Fullscreen"
            >
              <X size={18} />
            </button>
            <img
              src={fullscreenModalImage}
              alt="Fullscreen Preview"
              className="max-h-[85vh] w-auto max-w-full rounded-xl shadow-2xl object-contain border border-zinc-800"
            />
          </div>
        </div>
      )}

      {/* Live AI Canvas & Interactive Artifact Studio (Split-Screen Workspace) */}
      <LiveArtifactCanvas
        isOpen={canvasOpen}
        onClose={() => setCanvasOpen(false)}
        theme={theme}
        artifacts={canvasArtifacts}
        activeArtifactId={activeCanvasArtifactId}
        onSelectArtifact={(id) => setActiveCanvasArtifactId(id)}
        onUpdateArtifact={(updated) =>
          setCanvasArtifacts((prev) =>
            prev.map((a) => (a.id === updated.id ? updated : a)),
          )
        }
        onCreateArtifact={(created) => {
          setCanvasArtifacts((prev) => [created, ...prev]);
          setActiveCanvasArtifactId(created.id);
        }}
        onDeleteArtifact={(id) => {
          setCanvasArtifacts((prev) => {
            const next = prev.filter((a) => a.id !== id);
            if (activeCanvasArtifactId === id) {
              setActiveCanvasArtifactId(next.length > 0 ? next[0].id : null);
            }
            return next;
          });
        }}
        onSyncToMessage={handleSyncArtifactToMessage}
        activeProvider={activeTurnProvider}
        responseLanguage={responseLanguage}
      />
    </div>
  );
}
