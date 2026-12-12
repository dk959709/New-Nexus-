import { storage } from '@/lib/storage';
import { getIndexedDbDocuments, getIndexedDbChunks } from '@/services/documentIndexedDb';
import {
  tokenizeForVector,
  calculateTfidfCosineSimilarity,
} from '@/services/documentLibraryService';
import { getStoredGeneratedImages } from '@/services/imageIndexedDb';
import type {
  JarvisMessage,
  MultiChatMessage,
  MultiChatSession,
  MultiChatVaultItem,
  ParallaxSession,
  LibraryDocument,
  DocumentChunk,
  SavedItem,
  GeneratedImageItem,
  ImageRecipe,
  Workflow,
  Skill,
} from '@/types';

// ==========================================
// PUBLIC TYPES
// ==========================================

export type OmniMemorySource =
  | 'jarvis'
  | 'assistant'
  | 'multichat'
  | 'documents'
  | 'saved'
  | 'images'
  | 'projects';

export type OmniMemoryFilter = 'all' | OmniMemorySource;

export interface OmniMemoryReference {
  route: string;
  label: string;
  sessionId?: string;
  messageId?: string;
  documentId?: string;
  savedItemId?: string;
  workflowId?: string;
  artifactId?: string;
  imageId?: string;
  prompt?: string;
  externalUrl?: string;
  multiChatSessionId?: string;
}

export interface OmniMemoryResult {
  id: string;
  source: OmniMemorySource;
  sourceLabel: string;
  subSource: string;
  title: string;
  snippet: string;
  fullContent: string;
  timestamp: number;
  relevanceScore: number; // 0-100
  rawScore: number;
  matchReasons: string[];
  tags: string[];
  reference: OmniMemoryReference;
  thumbnailUrl?: string;
  meta?: Record<string, string | number | boolean>;
}

export interface OmniMemoryStats {
  totalRecords: number;
  conversationsCount: number; // jarvis + assistant + multichat
  jarvisCount: number;
  assistantCount: number;
  multichatCount: number;
  documentsCount: number;
  documentFilesCount: number;
  savedCount: number;
  imagesCount: number;
  projectsCount: number;
  lastIndexedAt: number;
}

export interface OmniMemorySourceWarning {
  source: OmniMemorySource;
  message: string;
}

export interface OmniMemorySearchResponse {
  query: string;
  normalizedTerms: string[];
  filter: OmniMemoryFilter;
  results: OmniMemoryResult[];
  totalMatched: number;
  countsBySource: Record<OmniMemorySource, number>;
  stats: OmniMemoryStats;
  warnings: OmniMemorySourceWarning[];
  durationMs: number;
  temporalHint?: string | null;
}

export interface OmniMemorySearchOptions {
  filter?: OmniMemoryFilter;
  limit?: number;
  forceRefresh?: boolean;
}

// ==========================================
// INTERNAL TYPES & CACHE
// ==========================================

interface IndexedOmniRecord {
  id: string;
  dedupeKey?: string;
  source: OmniMemorySource;
  sourceLabel: string;
  subSource: string;
  title: string;
  titleLower: string;
  searchableText: string;
  searchableLower: string;
  fullContent: string;
  timestamp: number;
  tags: string[];
  reference: OmniMemoryReference;
  thumbnailUrl?: string;
  meta?: Record<string, string | number | boolean>;
  titleVector: Map<string, number>;
  bodyVector: Map<string, number>;
  docId?: string;
}

interface OmniMemoryIndexSnapshot {
  records: IndexedOmniRecord[];
  stats: OmniMemoryStats;
  warnings: OmniMemorySourceWarning[];
  indexedAt: number;
}

interface StoredAssistantMessage {
  role?: 'user' | 'assistant' | 'system';
  content?: string;
  timestamp?: number;
  id?: string;
}

interface StoredAssistantSession {
  id: string;
  title?: string;
  messages?: StoredAssistantMessage[];
  smartMemory?: string;
  updatedAt?: number;
}

interface StoredCanvasArtifact {
  id: string;
  title?: string;
  kind?: string;
  language?: string;
  content?: string;
  createdAt?: number;
}

const RECENT_SEARCHES_KEY = 'nexus-omnimemory-recent-v1';
const MAX_RECENT_SEARCHES = 8;

let cachedSnapshot: OmniMemoryIndexSnapshot | null = null;
let inflightIndexPromise: Promise<OmniMemoryIndexSnapshot> | null = null;

// ==========================================
// SAFE READ-ONLY STORAGE HELPERS
// ==========================================

function safeReadLocalJson<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeReadLocalString(key: string): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    const raw = window.localStorage.getItem(key);
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'string' ? parsed : raw;
    } catch {
      return raw;
    }
  } catch {
    return '';
  }
}

function parseTimestamp(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed) && parsed > 0) {
      return parsed;
    }
    const asNum = Number(value);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum;
    }
  }
  return fallback;
}

function cleanTextForSnippet(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => {
      const inner = block.replace(/^```[^\n]*\n?/, '').replace(/```$/, '');
      return inner.slice(0, 260);
    })
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function truncateTitle(text: string, maxLen = 84): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return 'Untitled Memory';
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1).trimEnd()}…`;
}

function makeIndexedRecord(params: {
  id: string;
  dedupeKey?: string;
  source: OmniMemorySource;
  sourceLabel: string;
  subSource: string;
  title: string;
  searchableText: string;
  fullContent: string;
  timestamp: number;
  tags?: string[];
  reference: OmniMemoryReference;
  thumbnailUrl?: string;
  meta?: Record<string, string | number | boolean>;
  docId?: string;
}): IndexedOmniRecord {
  const cleanTitle = truncateTitle(params.title || 'Untitled Memory', 96);
  const clippedSearchable = params.searchableText.slice(0, 12000);
  const clippedFull = params.fullContent.slice(0, 16000);
  const tagText = (params.tags || []).join(' ');

  return {
    id: params.id,
    dedupeKey: params.dedupeKey,
    source: params.source,
    sourceLabel: params.sourceLabel,
    subSource: params.subSource,
    title: cleanTitle,
    titleLower: cleanTitle.toLowerCase(),
    searchableText: clippedSearchable,
    searchableLower: `${cleanTitle} ${tagText} ${clippedSearchable}`.toLowerCase(),
    fullContent: clippedFull,
    timestamp: params.timestamp || 0,
    tags: (params.tags || []).filter(Boolean).slice(0, 6),
    reference: params.reference,
    thumbnailUrl: params.thumbnailUrl,
    meta: params.meta,
    titleVector: tokenizeForVector(`${cleanTitle} ${tagText}`),
    bodyVector: tokenizeForVector(clippedSearchable.slice(0, 4500)),
    docId: params.docId,
  };
}

// ==========================================
// SOURCE LOADERS (ALL STRICTLY READ-ONLY)
// ==========================================

async function loadJarvisRecords(): Promise<IndexedOmniRecord[]> {
  const messages: JarvisMessage[] = storage.getJarvisMessages();
  if (!Array.isArray(messages) || messages.length === 0) return [];

  const records: IndexedOmniRecord[] = [];
  for (const msg of messages) {
    if (!msg || (!msg.query?.trim() && !msg.answer?.trim())) continue;
    const queryText = (msg.query || '').trim();
    const answerText = (msg.answer || '').trim();
    const sourceTitles = Array.isArray(msg.sources)
      ? msg.sources.map((s) => `${s.title || ''} ${s.domain || ''}`.trim()).filter(Boolean)
      : [];
    const docNames = Array.isArray(msg.retrievedDocChunks)
      ? Array.from(new Set(msg.retrievedDocChunks.map((c) => c.docName).filter(Boolean)))
      : [];
    const promptVariations = Array.isArray(msg.promptImageVariations)
      ? msg.promptImageVariations
      : [];

    const fullContent = [
      queryText ? `User Query:\n${queryText}` : '',
      answerText ? `JARVIS Response:\n${answerText}` : '',
      sourceTitles.length > 0 ? `Referenced Sources: ${sourceTitles.slice(0, 5).join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const tags: string[] = [];
    if (msg.deepResearch) tags.push('Deep Research');
    if (msg.coderMode) tags.push('Coder');
    if (msg.diagramMode) tags.push('Diagram');
    if (msg.chartMode) tags.push('Chart');
    if (msg.searchMyDocs) tags.push('Doc RAG');
    if (msg.newAgentMode) tags.push('Dynamic Agents');

    records.push(
      makeIndexedRecord({
        id: `jarvis_${msg.id}`,
        source: 'jarvis',
        sourceLabel: 'JARVIS',
        subSource: msg.deepResearch ? 'Deep Research' : msg.coderMode ? 'JARVIS Coder' : 'Conversation',
        title: queryText || 'JARVIS Conversation',
        searchableText: [queryText, answerText, ...sourceTitles, ...docNames, ...promptVariations].join('\n'),
        fullContent,
        timestamp: parseTimestamp(msg.timestamp, 0),
        tags,
        reference: {
          route: `/jarvis?highlight=${encodeURIComponent(msg.id)}`,
          label: 'Open in JARVIS',
          messageId: msg.id,
        },
        meta: {
          sourcesCount: Array.isArray(msg.sources) ? msg.sources.length : 0,
          stepsCount: Array.isArray(msg.steps) ? msg.steps.length : 0,
        },
      }),
    );
  }

  return records;
}

async function loadAssistantRecords(): Promise<IndexedOmniRecord[]> {
  const records: IndexedOmniRecord[] = [];
  const seenSessionIds = new Set<string>();
  const seenTurnSignatures = new Set<string>();

  const archivedSessions = safeReadLocalJson<StoredAssistantSession[]>('nexus-ai-chat-sessions-v1', []);
  const activeSessionId = safeReadLocalString('nexus-ai-active-session-id');
  const activeConversationRaw = safeReadLocalJson<unknown>('nexus-ai-conversation-v2', null);

  const sessionsToIndex: Array<{
    id: string;
    title: string;
    messages: StoredAssistantMessage[];
    smartMemory?: string;
    updatedAt: number;
    isArchived: boolean;
  }> = [];

  if (Array.isArray(archivedSessions)) {
    for (const s of archivedSessions) {
      if (!s || typeof s.id !== 'string') continue;
      const msgs = Array.isArray(s.messages) ? s.messages : [];
      seenSessionIds.add(s.id);
      sessionsToIndex.push({
        id: s.id,
        title: (s.title || '').trim() || 'AI Assistant Chat',
        messages: msgs,
        smartMemory: typeof s.smartMemory === 'string' ? s.smartMemory : '',
        updatedAt: parseTimestamp(s.updatedAt, 0),
        isArchived: true,
      });
    }
  }

  // Also include active conversation if not already identical to an archived session
  if (activeConversationRaw) {
    let activeMsgs: StoredAssistantMessage[] = [];
    let resolvedId = activeSessionId || 'active_session';

    if (Array.isArray(activeConversationRaw)) {
      activeMsgs = activeConversationRaw as StoredAssistantMessage[];
    } else if (typeof activeConversationRaw === 'object') {
      const obj = activeConversationRaw as { id?: string; messages?: StoredAssistantMessage[] };
      if (typeof obj.id === 'string' && obj.id.trim()) {
        resolvedId = obj.id.trim();
      }
      if (Array.isArray(obj.messages)) {
        activeMsgs = obj.messages;
      }
    }

    if (activeMsgs.length > 0 && !seenSessionIds.has(resolvedId)) {
      const firstUser = activeMsgs.find((m) => m.role === 'user' && m.content?.trim());
      sessionsToIndex.unshift({
        id: resolvedId,
        title: firstUser?.content ? truncateTitle(firstUser.content, 64) : 'Active AI Assistant Chat',
        messages: activeMsgs,
        smartMemory: safeReadLocalString('nexus-ai-smart-memory-v1'),
        updatedAt: parseTimestamp(activeMsgs[activeMsgs.length - 1]?.timestamp, Date.now()),
        isArchived: false,
      });
    }
  }

  for (const session of sessionsToIndex) {
    const msgs = session.messages.filter((m) => m && typeof m.content === 'string' && m.content.trim());
    if (msgs.length === 0 && !session.smartMemory?.trim()) continue;

    // Pair user + assistant messages into searchable conversational turns
    let i = 0;
    let turnIndex = 0;
    while (i < msgs.length) {
      const current = msgs[i];
      let userText = '';
      let assistantText = '';
      let turnTimestamp = parseTimestamp(current.timestamp, session.updatedAt);

      if (current.role === 'user') {
        userText = (current.content || '').trim();
        const next = msgs[i + 1];
        if (next && next.role === 'assistant') {
          assistantText = (next.content || '').trim();
          turnTimestamp = parseTimestamp(next.timestamp, turnTimestamp);
          i += 2;
        } else {
          i += 1;
        }
      } else {
        assistantText = (current.content || '').trim();
        i += 1;
      }

      const sig = `${session.id}|${userText.slice(0, 80)}|${assistantText.slice(0, 80)}`;
      if (seenTurnSignatures.has(sig)) continue;
      seenTurnSignatures.add(sig);

      const title = userText ? truncateTitle(userText, 84) : session.title;
      const fullContent = [
        userText ? `You:\n${userText}` : '',
        assistantText ? `AI Assistant:\n${assistantText}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      records.push(
        makeIndexedRecord({
          id: `assistant_${session.id}_turn_${turnIndex}`,
          source: 'assistant',
          sourceLabel: 'AI Assistant',
          subSource: session.isArchived ? session.title : 'Active Chat',
          title,
          searchableText: `${session.title}\n${userText}\n${assistantText}`,
          fullContent,
          timestamp: turnTimestamp,
          tags: [session.isArchived ? 'Chat Session' : 'Active Session'],
          reference: {
            route: session.isArchived
              ? `/assistant?session=${encodeURIComponent(session.id)}`
              : '/assistant',
            label: 'Open in AI Assistant',
            sessionId: session.id,
          },
          meta: {
            sessionTitle: session.title,
            turnNumber: turnIndex + 1,
          },
        }),
      );
      turnIndex++;
    }

    // Index session smart memory if populated
    if (session.smartMemory && session.smartMemory.trim().length > 15) {
      records.push(
        makeIndexedRecord({
          id: `assistant_smartmem_${session.id}`,
          source: 'assistant',
          sourceLabel: 'AI Assistant',
          subSource: 'Smart Memory Summary',
          title: `Memory: ${session.title}`,
          searchableText: `${session.title}\n${session.smartMemory}`,
          fullContent: session.smartMemory.trim(),
          timestamp: session.updatedAt,
          tags: ['Smart Memory'],
          reference: {
            route: session.isArchived
              ? `/assistant?session=${encodeURIComponent(session.id)}`
              : '/assistant',
            label: 'Open in AI Assistant',
            sessionId: session.id,
          },
        }),
      );
    }
  }

  // Permanent User Memories (shared across Assistant & MultiChat — indexed once)
  const permanentMemories = storage.getPermanentMemories();
  if (Array.isArray(permanentMemories)) {
    permanentMemories.forEach((mem, idx) => {
      const text = typeof mem === 'string' ? mem.trim() : '';
      if (!text) return;
      records.push(
        makeIndexedRecord({
          id: `permanent_memory_${idx}`,
          source: 'assistant',
          sourceLabel: 'AI Assistant',
          subSource: 'Permanent Memory',
          title: truncateTitle(text, 78),
          searchableText: text,
          fullContent: text,
          timestamp: 0,
          tags: ['Permanent Memory', 'Pinned Fact'],
          reference: {
            route: '/assistant',
            label: 'Open in AI Assistant',
          },
        }),
      );
    });
  }

  return records;
}

async function loadMultiChatRecords(): Promise<IndexedOmniRecord[]> {
  const records: IndexedOmniRecord[] = [];
  const seenMessageIds = new Set<string>();

  // STRICT READ-ONLY: never call storage.getMultiChatSessions() which mutates localStorage if empty
  const rawSessions = safeReadLocalJson<MultiChatSession[]>('nexus-multichat-sessions-v1', []);
  const sessions: MultiChatSession[] = Array.isArray(rawSessions) ? rawSessions : [];

  for (const session of sessions) {
    if (!session || !Array.isArray(session.messages)) continue;
    for (const msg of session.messages) {
      if (!msg || !msg.id || seenMessageIds.has(msg.id)) continue;
      seenMessageIds.add(msg.id);

      const personaTexts = Array.isArray(msg.responses)
        ? msg.responses
            .filter((r) => r && (r.text || r.content))
            .map((r) => `${r.name || r.personaId}: ${(r.text || r.content || '').trim()}`)
        : [];
      const consensusText = msg.consensus?.verdict
        ? `Consensus Verdict: ${msg.consensus.verdict}`
        : '';
      const mergedText = msg.mergedAnswer?.executiveSummary
        ? `Unified Answer: ${msg.mergedAnswer.executiveSummary}`
        : '';

      const fullContent = [
        msg.query ? `Discussion Topic:\n${msg.query}` : '',
        consensusText,
        mergedText,
        ...personaTexts,
      ]
        .filter(Boolean)
        .join('\n\n');

      if (!fullContent.trim()) continue;

      const tags: string[] = [];
      if (msg.dialogueMode) tags.push(msg.dialogueMode);
      if (msg.category) tags.push(String(msg.category));
      if (msg.consensus?.verdict) tags.push('Consensus');

      records.push(
        makeIndexedRecord({
          id: `multichat_${session.id}_${msg.id}`,
          source: 'multichat',
          sourceLabel: 'MultiChat',
          subSource: session.title || 'MultiChat Board',
          title: msg.query || session.title || 'MultiChat Discussion',
          searchableText: [session.title, msg.query, consensusText, mergedText, ...personaTexts].join('\n'),
          fullContent,
          timestamp: parseTimestamp(msg.timestamp, parseTimestamp(session.updatedAt, 0)),
          tags,
          reference: {
            route: '/multi-chat',
            label: 'Open in MultiChat',
            multiChatSessionId: session.id,
            messageId: msg.id,
          },
          meta: {
            personaCount: personaTexts.length,
            boardTitle: session.title || 'MultiChat',
          },
        }),
      );
    }
  }

  // Fallback for legacy/flat MultiChat messages not yet inside sessions
  const flatMessages = safeReadLocalJson<MultiChatMessage[]>('nexus-multichat-messages-v1', []);
  if (Array.isArray(flatMessages)) {
    for (const msg of flatMessages) {
      if (!msg || !msg.id || seenMessageIds.has(msg.id)) continue;
      seenMessageIds.add(msg.id);
      const personaTexts = Array.isArray(msg.responses)
        ? msg.responses
            .filter((r) => r && (r.text || r.content))
            .map((r) => `${r.name || r.personaId}: ${(r.text || r.content || '').trim()}`)
        : [];
      const fullContent = [msg.query ? `Discussion Topic:\n${msg.query}` : '', ...personaTexts]
        .filter(Boolean)
        .join('\n\n');
      if (!fullContent.trim()) continue;

      records.push(
        makeIndexedRecord({
          id: `multichat_flat_${msg.id}`,
          source: 'multichat',
          sourceLabel: 'MultiChat',
          subSource: 'MultiChat Board',
          title: msg.query || 'MultiChat Discussion',
          searchableText: [msg.query, ...personaTexts].join('\n'),
          fullContent,
          timestamp: parseTimestamp(msg.timestamp, 0),
          tags: msg.dialogueMode ? [msg.dialogueMode] : ['MultiChat'],
          reference: {
            route: '/multi-chat',
            label: 'Open in MultiChat',
            messageId: msg.id,
          },
        }),
      );
    }
  }

  // MultiChat Vault highlights
  const vaultItems = safeReadLocalJson<MultiChatVaultItem[]>('nexus_multichat_vault_v1', []);
  if (Array.isArray(vaultItems)) {
    for (const item of vaultItems) {
      if (!item || !item.content?.trim()) continue;
      records.push(
        makeIndexedRecord({
          id: `multichat_vault_${item.id}`,
          source: 'multichat',
          sourceLabel: 'MultiChat',
          subSource: `Vault · ${item.sourceLabel || 'Saved Insight'}`,
          title: item.query || item.sourceLabel || 'MultiChat Vault Insight',
          searchableText: `${item.query || ''}\n${item.sourceLabel || ''}\n${item.content}`,
          fullContent: [
            item.query ? `Question: ${item.query}` : '',
            item.content.trim(),
          ]
            .filter(Boolean)
            .join('\n\n'),
          timestamp: parseTimestamp(item.savedAt, 0),
          tags: ['Vault', item.sourceLabel || 'Insight'],
          reference: {
            route: '/multi-chat',
            label: 'Open in MultiChat',
          },
        }),
      );
    }
  }

  // Parallax 20-Agent Swarm Debate Sessions
  const parallaxSessions: ParallaxSession[] = storage.getParallaxSessions();
  if (Array.isArray(parallaxSessions)) {
    for (const session of parallaxSessions) {
      if (!session || !session.topic?.trim()) continue;
      const verdict = session.summary?.verdict || '';
      const highlights = Array.isArray(session.summary?.highlights)
        ? session.summary.highlights.join('\n• ')
        : '';
      const agentSample = Array.isArray(session.messages)
        ? session.messages
            .slice(0, 8)
            .map((m) => `${m.agentName}: ${m.text}`)
            .join('\n')
        : '';

      const fullContent = [
        `Swarm Debate Topic: ${session.topic}`,
        verdict ? `Synthesis Verdict:\n${verdict}` : '',
        highlights ? `Key Highlights:\n• ${highlights}` : '',
        agentSample ? `Agent Perspectives:\n${agentSample}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      records.push(
        makeIndexedRecord({
          id: `parallax_${session.id}`,
          source: 'multichat',
          sourceLabel: 'MultiChat',
          subSource: 'Parallax Swarm Debate',
          title: session.topic,
          searchableText: [session.topic, verdict, highlights, agentSample].join('\n'),
          fullContent,
          timestamp: parseTimestamp(session.timestamp, 0),
          tags: ['Parallax Swarm', session.debateMode || 'Debate'],
          reference: {
            route: '/parallax',
            label: 'Open in Parallax',
            sessionId: session.id,
          },
          meta: {
            messagesCount: Array.isArray(session.messages) ? session.messages.length : 0,
          },
        }),
      );
    }
  }

  return records;
}

async function loadDocumentRecords(): Promise<{
  records: IndexedOmniRecord[];
  documentFilesCount: number;
}> {
  const [idbDocs, idbChunks] = await Promise.all([
    getIndexedDbDocuments(),
    getIndexedDbChunks(),
  ]);

  const fallbackDocs = storage.getDocumentLibrary();
  const docsMap = new Map<string, LibraryDocument>();
  for (const d of fallbackDocs) {
    if (d && d.id) docsMap.set(d.id, d);
  }
  for (const d of idbDocs) {
    if (d && d.id) docsMap.set(d.id, d);
  }

  const docs = Array.from(docsMap.values());
  const chunksByDoc = new Map<string, DocumentChunk[]>();
  for (const chunk of idbChunks) {
    if (!chunk || !chunk.docId || !chunk.text?.trim()) continue;
    const list = chunksByDoc.get(chunk.docId) || [];
    list.push(chunk);
    chunksByDoc.set(chunk.docId, list);
  }

  const records: IndexedOmniRecord[] = [];

  for (const doc of docs) {
    const docChunks = (chunksByDoc.get(doc.id) || []).sort((a, b) => a.chunkIndex - b.chunkIndex);
    const ext = (doc.type || doc.name.split('.').pop() || 'doc').toUpperCase();

    if (docChunks.length > 0) {
      for (const chunk of docChunks) {
        records.push(
          makeIndexedRecord({
            id: `doc_chunk_${chunk.id}`,
            docId: doc.id,
            source: 'documents',
            sourceLabel: 'Document',
            subSource: `${ext} · Chunk #${chunk.chunkIndex + 1} of ${docChunks.length}`,
            title: doc.name,
            searchableText: `${doc.name}\n${chunk.text}`,
            fullContent: chunk.text,
            timestamp: parseTimestamp(doc.uploadedAt, 0),
            tags: [ext, doc.enabledForJarvis ? 'RAG Active' : 'Archived'],
            reference: {
              route: `/settings?tab=documents`,
              label: 'Open Document Library',
              documentId: doc.id,
            },
            meta: {
              docId: doc.id,
              chunkIndex: chunk.chunkIndex,
              totalChunks: docChunks.length,
              sizeBytes: doc.size || 0,
            },
          }),
        );
      }
    } else {
      // Fallback if document metadata exists without chunks yet
      const preview = doc.previewSnippet || doc.fullText?.slice(0, 1500) || '';
      records.push(
        makeIndexedRecord({
          id: `doc_meta_${doc.id}`,
          docId: doc.id,
          source: 'documents',
          sourceLabel: 'Document',
          subSource: `${ext} Document`,
          title: doc.name,
          searchableText: `${doc.name}\n${preview}`,
          fullContent: preview || `Document "${doc.name}" (${ext})`,
          timestamp: parseTimestamp(doc.uploadedAt, 0),
          tags: [ext, doc.enabledForJarvis ? 'RAG Active' : 'Archived'],
          reference: {
            route: `/settings?tab=documents`,
            label: 'Open Document Library',
            documentId: doc.id,
          },
          meta: {
            docId: doc.id,
            sizeBytes: doc.size || 0,
          },
        }),
      );
    }
  }

  return { records, documentFilesCount: docs.length };
}

async function loadSavedRecords(): Promise<IndexedOmniRecord[]> {
  const savedItems: SavedItem[] = storage.getSaved();
  if (!Array.isArray(savedItems) || savedItems.length === 0) return [];

  const records: IndexedOmniRecord[] = [];
  for (const item of savedItems) {
    if (!item || !item.id) continue;
    const typeLabel = (item.type || 'saved').toUpperCase();
    const sourcesText = Array.isArray(item.sources)
      ? item.sources.map((s) => `${s.title} ${s.domain || ''}`).join(' ')
      : '';
    const fullContent = [
      item.subtitle ? item.subtitle : '',
      item.query && item.query !== item.title ? `Original Query: ${item.query}` : '',
      item.content ? item.content : '',
      item.url ? `URL: ${item.url}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    records.push(
      makeIndexedRecord({
        id: `saved_${item.id}`,
        source: 'saved',
        sourceLabel: 'Saved Item',
        subSource: `Bookmark · ${typeLabel}`,
        title: item.title || item.query || 'Saved Item',
        searchableText: [item.title, item.query, item.subtitle, item.content, item.url, sourcesText]
          .filter(Boolean)
          .join('\n'),
        fullContent: fullContent || item.title,
        timestamp: parseTimestamp(item.savedAt, 0),
        tags: [typeLabel, item.deepResearch ? 'Deep Research' : 'Bookmark'],
        reference: {
          route: `/saved?highlight=${encodeURIComponent(item.id)}`,
          label: 'Open in Saved',
          savedItemId: item.id,
          externalUrl: item.url,
        },
      }),
    );
  }

  return records;
}

async function loadImageRecords(): Promise<IndexedOmniRecord[]> {
  const records: IndexedOmniRecord[] = [];

  // 1. IndexedDB Generated Images (do NOT copy raw base64 imageData into searchable text!)
  const generatedImages: GeneratedImageItem[] = await getStoredGeneratedImages();
  if (Array.isArray(generatedImages)) {
    for (const img of generatedImages) {
      if (!img || !img.id) continue;
      const primaryPrompt = (img.originalPrompt || img.prompt || '').trim();
      const enhanced = (img.enhancedPrompt || '').trim();
      const metaLine = [
        img.providerName ? `Provider: ${img.providerName}` : '',
        img.model ? `Model: ${img.model}` : '',
        img.width && img.height ? `${img.width}×${img.height}` : '',
        typeof img.seed === 'number' ? `Seed: ${img.seed}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      const fullContent = [
        primaryPrompt ? `Prompt:\n${primaryPrompt}` : '',
        enhanced && enhanced !== primaryPrompt ? `Enhanced Prompt:\n${enhanced}` : '',
        metaLine,
      ]
        .filter(Boolean)
        .join('\n\n');

      const tags: string[] = [];
      if (img.providerName) tags.push(img.providerName);
      if (img.model) tags.push(img.model);
      if (img.isFavorite) tags.push('Favorite');
      if (img.isEdit) tags.push('Edited');

      const thumb =
        (typeof img.url === 'string' && img.url.trim()) ||
        (typeof img.imageData === 'string' && img.imageData.trim()) ||
        undefined;

      records.push(
        makeIndexedRecord({
          id: `image_${img.id}`,
          source: 'images',
          sourceLabel: 'Image Studio',
          subSource: img.isEdit ? 'Edited Image' : 'Generated Image',
          title: primaryPrompt || 'Generated Image',
          searchableText: [primaryPrompt, img.prompt, enhanced, img.providerName, img.model, String(img.seed || '')]
            .filter(Boolean)
            .join('\n'),
          fullContent: fullContent || primaryPrompt || 'Generated Image',
          timestamp: parseTimestamp(img.timestamp, 0),
          tags,
          thumbnailUrl: thumb,
          reference: {
            route: `/image-studio?prompt=${encodeURIComponent(primaryPrompt || img.prompt || '')}`,
            label: 'Reuse in Image Studio',
            imageId: img.id,
            prompt: primaryPrompt || img.prompt || '',
          },
          meta: {
            width: img.width || 0,
            height: img.height || 0,
            seed: img.seed || 0,
            provider: img.providerName || '',
          },
        }),
      );
    }
  }

  // 2. Saved Image Recipes (localStorage)
  const recipes: ImageRecipe[] = storage.getImageRecipes();
  if (Array.isArray(recipes)) {
    for (const recipe of recipes) {
      if (!recipe || !recipe.id) continue;
      const metaLine = [
        recipe.providerName ? `Provider: ${recipe.providerName}` : '',
        recipe.model ? `Model: ${recipe.model}` : '',
        typeof recipe.seed === 'number' ? `Seed: ${recipe.seed}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      records.push(
        makeIndexedRecord({
          id: `image_recipe_${recipe.id}`,
          source: 'images',
          sourceLabel: 'Image Studio',
          subSource: 'Saved Recipe',
          title: recipe.name || recipe.prompt || 'Image Recipe',
          searchableText: [recipe.name, recipe.prompt, recipe.providerName, recipe.model].filter(Boolean).join('\n'),
          fullContent: [recipe.prompt, metaLine].filter(Boolean).join('\n\n'),
          timestamp: parseTimestamp(recipe.createdAt, 0),
          tags: ['Recipe', recipe.providerName || 'Image Studio'],
          reference: {
            route: `/image-studio?prompt=${encodeURIComponent(recipe.prompt || '')}`,
            label: 'Load in Image Studio',
            prompt: recipe.prompt || '',
          },
        }),
      );
    }
  }

  return records;
}

async function readExistingCanvasVaultFromIdb(): Promise<StoredCanvasArtifact[]> {
  try {
    if (typeof window === 'undefined' || !window.indexedDB) return [];
    // Only open nexus_canvas_vault_db if it already exists, avoiding creating any new DB
    if (typeof window.indexedDB.databases === 'function') {
      const dbs = await window.indexedDB.databases();
      const exists = dbs.some((d) => d.name === 'nexus_canvas_vault_db');
      if (!exists) return [];
    } else {
      return [];
    }

    return await new Promise<StoredCanvasArtifact[]>((resolve) => {
      const req = window.indexedDB.open('nexus_canvas_vault_db');
      req.onerror = () => resolve([]);
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('vault_items')) {
            db.close();
            resolve([]);
            return;
          }
          const tx = db.transaction(['vault_items'], 'readonly');
          const store = tx.objectStore('vault_items');
          const getReq = store.get('canvas_vault_v1');
          getReq.onsuccess = () => {
            const val = getReq.result;
            db.close();
            resolve(Array.isArray(val) ? (val as StoredCanvasArtifact[]) : []);
          };
          getReq.onerror = () => {
            db.close();
            resolve([]);
          };
        } catch {
          db.close();
          resolve([]);
        }
      };
    });
  } catch {
    return [];
  }
}

async function loadProjectRecords(): Promise<IndexedOmniRecord[]> {
  const records: IndexedOmniRecord[] = [];
  const seenCanvasIds = new Set<string>();

  // 1. Live AI Canvas Vault & Session Artifacts
  const [idbVaultArtifacts] = await Promise.all([readExistingCanvasVaultFromIdb()]);
  const lsVaultArtifacts = safeReadLocalJson<StoredCanvasArtifact[]>('nexus_canvas_vault_v1', []);
  const lsSessionArtifacts = safeReadLocalJson<StoredCanvasArtifact[]>(
    'nexus_canvas_session_artifacts_v1',
    [],
  );

  const combinedArtifacts = [
    ...(Array.isArray(idbVaultArtifacts) ? idbVaultArtifacts : []),
    ...(Array.isArray(lsVaultArtifacts) ? lsVaultArtifacts : []),
    ...(Array.isArray(lsSessionArtifacts) ? lsSessionArtifacts : []),
  ];

  for (const art of combinedArtifacts) {
    if (!art || !art.id || seenCanvasIds.has(art.id)) continue;
    seenCanvasIds.add(art.id);
    const title = (art.title || 'Canvas Project').trim();
    const kind = (art.kind || 'code').toUpperCase();
    const content = (art.content || '').trim();
    if (!title && !content) continue;

    records.push(
      makeIndexedRecord({
        id: `canvas_${art.id}`,
        source: 'projects',
        sourceLabel: 'Projects',
        subSource: `Canvas Studio · ${kind}`,
        title,
        searchableText: `${title}\n${art.language || ''}\n${content.slice(0, 6000)}`,
        fullContent: content.slice(0, 8000) || `${title} (${kind})`,
        timestamp: parseTimestamp(art.createdAt, 0),
        tags: ['Canvas', kind, art.language || ''].filter(Boolean),
        reference: {
          route: `/assistant?openCanvas=${encodeURIComponent(art.id)}`,
          label: 'Open in Canvas Studio',
          artifactId: art.id,
        },
      }),
    );
  }

  // 2. Workflows
  const workflows: Workflow[] = storage.getWorkflows();
  if (Array.isArray(workflows)) {
    for (const wf of workflows) {
      if (!wf || !wf.id) continue;
      const nodeSummary = Array.isArray(wf.nodes)
        ? wf.nodes
            .map((n) => {
              const promptVal = n.settings?.prompt || n.settings?.query || n.settings?.url || '';
              return `${n.label || n.type}${promptVal ? `: ${promptVal.slice(0, 120)}` : ''}`;
            })
            .join('\n')
        : '';
      const goal = wf.automation?.goal || wf.description || '';
      const fullContent = [
        goal ? `Goal: ${goal}` : '',
        wf.automation?.summary ? `Summary: ${wf.automation.summary}` : '',
        nodeSummary ? `Pipeline Nodes:\n${nodeSummary}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      records.push(
        makeIndexedRecord({
          id: `workflow_${wf.id}`,
          source: 'projects',
          sourceLabel: 'Projects',
          subSource: `Workflow · ${Array.isArray(wf.nodes) ? wf.nodes.length : 0} nodes`,
          title: wf.name || 'Untitled Workflow',
          searchableText: [wf.name, goal, wf.automation?.summary, ...(wf.tags || []), nodeSummary]
            .filter(Boolean)
            .join('\n'),
          fullContent: fullContent || wf.name,
          timestamp: parseTimestamp(wf.updatedAt, 0),
          tags: ['Workflow', ...(wf.tags || [])].slice(0, 5),
          reference: {
            route: `/workflows?workflow=${encodeURIComponent(wf.id)}`,
            label: 'Open Workflow',
            workflowId: wf.id,
          },
        }),
      );
    }
  }

  // 3. Skills / Knowledge Instructions
  const skills: Skill[] = storage.getSkills();
  if (Array.isArray(skills)) {
    for (const skill of skills) {
      if (!skill || !skill.id) continue;
      records.push(
        makeIndexedRecord({
          id: `skill_${skill.id}`,
          source: 'projects',
          sourceLabel: 'Projects',
          subSource: skill.kind === 'pasted' ? 'Custom Skill' : `Skill · ${skill.repo || 'GitHub'}`,
          title: skill.name,
          searchableText: `${skill.name}\n${skill.repo || ''}\n${skill.text}`,
          fullContent: skill.text,
          timestamp: parseTimestamp(skill.addedAt, 0),
          tags: ['Skill', skill.enabled ? 'Enabled' : 'Disabled'],
          reference: {
            route: '/settings?tab=skills',
            label: 'Open Skills Manager',
          },
        }),
      );
    }
  }

  return records;
}

// ==========================================
// INDEX BUILDER & CACHE MANAGEMENT
// ==========================================

async function buildOmniMemoryIndex(): Promise<OmniMemoryIndexSnapshot> {
  const warnings: OmniMemorySourceWarning[] = [];

  const [
    jarvisRes,
    assistantRes,
    multichatRes,
    documentsRes,
    savedRes,
    imagesRes,
    projectsRes,
  ] = await Promise.allSettled([
    loadJarvisRecords(),
    loadAssistantRecords(),
    loadMultiChatRecords(),
    loadDocumentRecords(),
    loadSavedRecords(),
    loadImageRecords(),
    loadProjectRecords(),
  ]);

  const jarvis =
    jarvisRes.status === 'fulfilled'
      ? jarvisRes.value
      : (warnings.push({ source: 'jarvis', message: 'JARVIS history could not be read.' }), []);

  const assistant =
    assistantRes.status === 'fulfilled'
      ? assistantRes.value
      : (warnings.push({ source: 'assistant', message: 'AI Assistant history could not be read.' }), []);

  const multichat =
    multichatRes.status === 'fulfilled'
      ? multichatRes.value
      : (warnings.push({ source: 'multichat', message: 'MultiChat history could not be read.' }), []);

  const docLoaded =
    documentsRes.status === 'fulfilled'
      ? documentsRes.value
      : (warnings.push({ source: 'documents', message: 'Document Library IndexedDB unavailable.' }),
        { records: [], documentFilesCount: 0 });

  const saved =
    savedRes.status === 'fulfilled'
      ? savedRes.value
      : (warnings.push({ source: 'saved', message: 'Saved items could not be read.' }), []);

  const images =
    imagesRes.status === 'fulfilled'
      ? imagesRes.value
      : (warnings.push({ source: 'images', message: 'Image Studio history unavailable.' }), []);

  const projects =
    projectsRes.status === 'fulfilled'
      ? projectsRes.value
      : (warnings.push({ source: 'projects', message: 'Projects, workflows, or skills could not be read.' }), []);

  const records = [
    ...jarvis,
    ...assistant,
    ...multichat,
    ...docLoaded.records,
    ...saved,
    ...images,
    ...projects,
  ];

  // Default chronological sort (newest first)
  records.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  const indexedAt = Date.now();
  const stats: OmniMemoryStats = {
    totalRecords: records.length,
    conversationsCount: jarvis.length + assistant.length + multichat.length,
    jarvisCount: jarvis.length,
    assistantCount: assistant.length,
    multichatCount: multichat.length,
    documentsCount: docLoaded.records.length,
    documentFilesCount: docLoaded.documentFilesCount,
    savedCount: saved.length,
    imagesCount: images.length,
    projectsCount: projects.length,
    lastIndexedAt: indexedAt,
  };

  return {
    records,
    stats,
    warnings,
    indexedAt,
  };
}

async function getOrBuildIndex(forceRefresh = false): Promise<OmniMemoryIndexSnapshot> {
  if (!forceRefresh && cachedSnapshot) {
    return cachedSnapshot;
  }
  if (inflightIndexPromise && !forceRefresh) {
    return inflightIndexPromise;
  }

  inflightIndexPromise = buildOmniMemoryIndex()
    .then((snapshot) => {
      cachedSnapshot = snapshot;
      inflightIndexPromise = null;
      return snapshot;
    })
    .catch((err) => {
      inflightIndexPromise = null;
      throw err;
    });

  return inflightIndexPromise;
}

export async function refreshOmniMemoryIndex(): Promise<{
  stats: OmniMemoryStats;
  warnings: OmniMemorySourceWarning[];
}> {
  const snapshot = await getOrBuildIndex(true);
  return {
    stats: snapshot.stats,
    warnings: snapshot.warnings,
  };
}

export async function getOmniMemoryStats(forceRefresh = false): Promise<{
  stats: OmniMemoryStats;
  warnings: OmniMemorySourceWarning[];
}> {
  const snapshot = await getOrBuildIndex(forceRefresh);
  return {
    stats: snapshot.stats,
    warnings: snapshot.warnings,
  };
}

// ==========================================
// QUERY NORMALIZATION, TEMPORAL & HYBRID RANKING
// ==========================================

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for', 'with',
  'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'once',
  'here', 'there', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most',
  'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very',
  'can', 'will', 'just', 'should', 'now', 'what', 'which', 'who', 'whom', 'this', 'that', 'these',
  'those', 'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'having',
  'do', 'does', 'did', 'doing', 'i', 'me', 'my', 'myself', 'we', 'our', 'you', 'your', 'it', 'its',
  'find', 'search', 'show', 'tell', 'give', 'list', 'remember', 'recall', 'look', 'get', 'previous',
  'earlier', 'past', 'discuss', 'discussed', 'discussion', 'talk', 'talked', 'said', 'asked',
  'saved', 'contains', 'contain', 'used', 'created', 'generated', 'made', 'wrote', 'written',
]);

interface ParsedQuery {
  original: string;
  cleanedPhrase: string;
  coreTerms: string[];
  queryVector: Map<string, number>;
  temporalWindowMs: number | null;
  temporalLabel: string | null;
  sourceBoosts: Partial<Record<OmniMemorySource, number>>;
}

function parseOmniQuery(rawQuery: string): ParsedQuery {
  const original = rawQuery.trim();
  const lower = original.toLowerCase();

  // Detect natural-language temporal cues
  let temporalWindowMs: number | null = null;
  let temporalLabel: string | null = null;
  if (/\b(today|earlier today)\b/.test(lower)) {
    temporalWindowMs = 24 * 60 * 60 * 1000;
    temporalLabel = 'Today';
  } else if (/\byesterday\b/.test(lower)) {
    temporalWindowMs = 48 * 60 * 60 * 1000;
    temporalLabel = 'Past 48 hours';
  } else if (/\b(last week|past week|this week|recent|lately)\b/.test(lower)) {
    temporalWindowMs = 10 * 24 * 60 * 60 * 1000;
    temporalLabel = 'Past week';
  } else if (/\b(last month|this month|past month)\b/.test(lower)) {
    temporalWindowMs = 35 * 24 * 60 * 60 * 1000;
    temporalLabel = 'Past month';
  }

  // Detect soft source intent hints (boosts score, does not exclude other sources)
  const sourceBoosts: Partial<Record<OmniMemorySource, number>> = {};
  if (/\b(document|doc|pdf|docx|csv|file|uploaded|rag|manual|spec)\b/.test(lower)) {
    sourceBoosts.documents = 0.09;
  }
  if (/\b(image|prompt|picture|photo|art|render|poster|thumbnail|recipe|pollinations)\b/.test(lower)) {
    sourceBoosts.images = 0.1;
  }
  if (/\b(jarvis|deep research|diagram)\b/.test(lower)) {
    sourceBoosts.jarvis = 0.07;
  }
  if (/\b(multichat|multi-chat|parallax|swarm|debate|nova|orbit|cosmos)\b/.test(lower)) {
    sourceBoosts.multichat = 0.09;
  }
  if (/\b(saved|bookmark|bookmarks)\b/.test(lower)) {
    sourceBoosts.saved = 0.09;
  }
  if (/\b(workflow|canvas|artifact|skill|project|code)\b/.test(lower)) {
    sourceBoosts.projects = 0.08;
  }

  const rawTokens = lower
    .replace(/[^a-z0-9\s._-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);

  const filteredTerms = rawTokens.filter(
    (w) =>
      !STOPWORDS.has(w) &&
      w !== 'today' &&
      w !== 'yesterday' &&
      w !== 'week' &&
      w !== 'month' &&
      w !== 'last',
  );

  // If query consisted mostly of stopwords, fall back to rawTokens
  const coreTerms = Array.from(new Set(filteredTerms.length > 0 ? filteredTerms : rawTokens)).slice(0, 14);
  const cleanedPhrase = coreTerms.join(' ');
  const queryVector = tokenizeForVector(cleanedPhrase || original);

  return {
    original,
    cleanedPhrase,
    coreTerms,
    queryVector,
    temporalWindowMs,
    temporalLabel,
    sourceBoosts,
  };
}

function stemLight(word: string): string {
  if (word.length <= 4) return word;
  return word.replace(/(ing|ed|es|s|ment|tion|ly)$/, '');
}

function buildContextSnippet(text: string, terms: string[], phrase: string, maxLen = 230): string {
  const clean = cleanTextForSnippet(text);
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;

  const lower = clean.toLowerCase();
  let bestIdx = -1;

  if (phrase.length >= 3) {
    bestIdx = lower.indexOf(phrase.toLowerCase());
  }
  if (bestIdx === -1) {
    for (const term of terms) {
      if (term.length < 2) continue;
      const idx = lower.indexOf(term.toLowerCase());
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
      }
    }
  }

  if (bestIdx === -1) {
    return `${clean.slice(0, maxLen).trimEnd()}…`;
  }

  const start = Math.max(0, bestIdx - 68);
  const end = Math.min(clean.length, start + maxLen);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

function scoreRecord(
  rec: IndexedOmniRecord,
  parsed: ParsedQuery,
  nowMs: number,
): { rawScore: number; matchReasons: string[] } {
  const reasons: string[] = [];

  // 1. Local semantic TF-IDF n-gram cosine similarity (reuses documentLibraryService vectorizer)
  const titleCosine = calculateTfidfCosineSimilarity(parsed.queryVector, rec.titleVector);
  const bodyCosine = calculateTfidfCosineSimilarity(parsed.queryVector, rec.bodyVector);
  const semanticScore = Math.min(1, titleCosine * 1.15 + bodyCosine * 0.9);

  // 2. Exact phrase match bonus
  let phraseScore = 0;
  const origLower = parsed.original.toLowerCase();
  if (origLower.length >= 3 && rec.titleLower.includes(origLower)) {
    phraseScore = 1;
    reasons.push('Exact title match');
  } else if (origLower.length >= 3 && rec.searchableLower.includes(origLower)) {
    phraseScore = 0.88;
    reasons.push('Exact phrase');
  } else if (parsed.cleanedPhrase.length >= 4 && rec.searchableLower.includes(parsed.cleanedPhrase)) {
    phraseScore = 0.72;
    reasons.push('Phrase match');
  }

  // 3. Core keyword + stem coverage (title weighted higher)
  let titleHits = 0;
  let bodyHits = 0;
  const termCount = parsed.coreTerms.length;

  for (const term of parsed.coreTerms) {
    const stem = stemLight(term);
    if (rec.titleLower.includes(term) || (stem.length >= 4 && rec.titleLower.includes(stem))) {
      titleHits += 1;
      bodyHits += 1;
    } else if (
      rec.searchableLower.includes(term) ||
      (stem.length >= 4 && rec.searchableLower.includes(stem))
    ) {
      bodyHits += 1;
    }
  }

  const keywordCoverage = termCount > 0 ? bodyHits / termCount : 0;
  const titleCoverage = termCount > 0 ? titleHits / termCount : 0;

  if (titleCoverage >= 0.5 && !reasons.includes('Exact title match')) {
    reasons.push('Title match');
  }
  if (semanticScore >= 0.28) {
    reasons.push('Semantic match');
  } else if (keywordCoverage >= 0.5 && reasons.length === 0) {
    reasons.push('Keyword match');
  }

  // Require actual lexical or semantic match — never return unrelated noise
  const contentSignal = semanticScore * 0.44 + keywordCoverage * 0.34 + titleCoverage * 0.14 + phraseScore * 0.24;
  if (bodyHits === 0 && semanticScore < 0.08 && phraseScore === 0) {
    return { rawScore: 0, matchReasons: [] };
  }

  // 4. Temporal recency score
  let recencyBoost = 0;
  if (rec.timestamp > 0) {
    const ageMs = Math.max(0, nowMs - rec.timestamp);
    const ageDays = ageMs / (24 * 60 * 60 * 1000);
    recencyBoost = Math.max(0, 0.07 * Math.exp(-ageDays / 21));

    if (parsed.temporalWindowMs && ageMs <= parsed.temporalWindowMs) {
      recencyBoost += 0.14;
      reasons.push(parsed.temporalLabel || 'Recent');
    } else if (ageDays <= 3 && reasons.length < 3) {
      reasons.push('Recent');
    }
  }

  // 5. Soft source-intent boost
  const sourceBoost = parsed.sourceBoosts[rec.source] || 0;

  const rawScore = Math.min(1.25, contentSignal + recencyBoost + sourceBoost);
  return {
    rawScore,
    matchReasons: reasons.slice(0, 3),
  };
}

// ==========================================
// MAIN UNIFIED SEARCH API
// ==========================================

export async function searchOmniMemory(
  query: string,
  options: OmniMemorySearchOptions = {},
): Promise<OmniMemorySearchResponse> {
  const startedAt = performance.now();
  const { filter = 'all', limit = 120, forceRefresh = false } = options;

  const snapshot = await getOrBuildIndex(forceRefresh);
  const trimmed = (query || '').trim();
  const nowMs = Date.now();

  const countsBySource: Record<OmniMemorySource, number> = {
    jarvis: 0,
    assistant: 0,
    multichat: 0,
    documents: 0,
    saved: 0,
    images: 0,
    projects: 0,
  };

  // Empty query -> browse recent memories across all connected sources
  if (!trimmed) {
    const docSeen = new Set<string>();
    const dedupedBrowse: IndexedOmniRecord[] = [];
    for (const rec of snapshot.records) {
      // Collapse multi-chunk documents to 1 representative entry in browse mode
      if (rec.source === 'documents' && rec.docId) {
        if (docSeen.has(rec.docId)) continue;
        docSeen.add(rec.docId);
      }
      countsBySource[rec.source]++;
      dedupedBrowse.push(rec);
    }

    const filtered =
      filter === 'all' ? dedupedBrowse : dedupedBrowse.filter((r) => r.source === filter);

    const results: OmniMemoryResult[] = filtered.slice(0, limit).map((rec) => ({
      id: rec.id,
      source: rec.source,
      sourceLabel: rec.sourceLabel,
      subSource: rec.subSource,
      title: rec.title,
      snippet: buildContextSnippet(rec.fullContent, [], ''),
      fullContent: rec.fullContent,
      timestamp: rec.timestamp,
      relevanceScore: 100,
      rawScore: 1,
      matchReasons: rec.timestamp > 0 ? ['Recent memory'] : ['Stored memory'],
      tags: rec.tags,
      reference: rec.reference,
      thumbnailUrl: rec.thumbnailUrl,
      meta: rec.meta,
    }));

    return {
      query: '',
      normalizedTerms: [],
      filter,
      results,
      totalMatched: filtered.length,
      countsBySource,
      stats: snapshot.stats,
      warnings: snapshot.warnings,
      durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      temporalHint: null,
    };
  }

  const parsed = parseOmniQuery(trimmed);

  // Score every indexed record locally
  const scored: Array<{ rec: IndexedOmniRecord; rawScore: number; matchReasons: string[] }> = [];
  for (const rec of snapshot.records) {
    const { rawScore, matchReasons } = scoreRecord(rec, parsed, nowMs);
    if (rawScore >= 0.14) {
      scored.push({ rec, rawScore, matchReasons });
    }
  }

  scored.sort((a, b) => {
    if (Math.abs(b.rawScore - a.rawScore) > 0.015) {
      return b.rawScore - a.rawScore;
    }
    return (b.rec.timestamp || 0) - (a.rec.timestamp || 0);
  });

  // Deduplicate overlapping chunks from the same document (keep up to 2 best distinct chunks per document)
  const docHitCount = new Map<string, number>();
  const dedupedScored: typeof scored = [];
  for (const item of scored) {
    if (item.rec.source === 'documents' && item.rec.docId) {
      const seenCount = docHitCount.get(item.rec.docId) || 0;
      if (seenCount >= 2) continue;
      docHitCount.set(item.rec.docId, seenCount + 1);
    }
    countsBySource[item.rec.source]++;
    dedupedScored.push(item);
  }

  const topRaw = dedupedScored[0]?.rawScore || 1;
  const filteredScored =
    filter === 'all' ? dedupedScored : dedupedScored.filter((s) => s.rec.source === filter);

  const results: OmniMemoryResult[] = filteredScored.slice(0, limit).map(({ rec, rawScore, matchReasons }) => {
    // Calibrated 0-99 relevance display score blending absolute strength + relative top-hit rank
    const absoluteNorm = Math.min(1, rawScore / 0.85);
    const relativeNorm = topRaw > 0 ? rawScore / topRaw : 0;
    const relevanceScore = Math.max(
      18,
      Math.min(99, Math.round((absoluteNorm * 0.65 + relativeNorm * 0.35) * 100)),
    );

    return {
      id: rec.id,
      source: rec.source,
      sourceLabel: rec.sourceLabel,
      subSource: rec.subSource,
      title: rec.title,
      snippet: buildContextSnippet(rec.fullContent, parsed.coreTerms, parsed.original),
      fullContent: rec.fullContent,
      timestamp: rec.timestamp,
      relevanceScore,
      rawScore,
      matchReasons: matchReasons.length > 0 ? matchReasons : ['Related match'],
      tags: rec.tags,
      reference: rec.reference,
      thumbnailUrl: rec.thumbnailUrl,
      meta: rec.meta,
    };
  });

  return {
    query: trimmed,
    normalizedTerms: parsed.coreTerms,
    filter,
    results,
    totalMatched: filteredScored.length,
    countsBySource,
    stats: snapshot.stats,
    warnings: snapshot.warnings,
    durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
    temporalHint: parsed.temporalLabel,
  };
}

// ==========================================
// HANDOFF PROMPT BUILDERS & RECENT SEARCHES
// ==========================================

export function buildAskJarvisPrompt(result: OmniMemoryResult): string {
  const dateLabel =
    result.timestamp > 0 ? new Date(result.timestamp).toLocaleDateString() : 'saved memory';
  const excerpt = result.fullContent.trim().slice(0, 1400);
  return [
    `Continue working with this recalled NEXUS OmniMemory (${result.sourceLabel} · ${result.subSource}, ${dateLabel}):`,
    `Title: ${result.title}`,
    `---`,
    excerpt,
    `---`,
    `Summarize the key context and help me build on or answer questions about this.`,
  ].join('\n');
}

export function getRecentOmniMemorySearches(): string[] {
  const list = safeReadLocalJson<unknown>(RECENT_SEARCHES_KEY, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .slice(0, MAX_RECENT_SEARCHES);
}

export function recordRecentOmniMemorySearch(query: string): string[] {
  const clean = query.trim();
  if (clean.length < 2) return getRecentOmniMemorySearches();
  const existing = getRecentOmniMemorySearches();
  const updated = [
    clean,
    ...existing.filter((q) => q.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, MAX_RECENT_SEARCHES);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
  } catch {
    // ignore quota errors
  }
  return updated;
}

export function clearRecentOmniMemorySearches(): void {
  try {
    window.localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // ignore
  }
}

export function generateDynamicSuggestions(stats: OmniMemoryStats): string[] {
  const suggestions: string[] = [];
  if (stats.jarvisCount > 0 || stats.assistantCount > 0) {
    suggestions.push('What did I discuss last week?');
  }
  if (stats.documentsCount > 0) {
    suggestions.push('Which document contains my architecture notes?');
  }
  if (stats.multichatCount > 0) {
    suggestions.push('Find my MultiChat discussion about OpenRouter');
  }
  if (stats.imagesCount > 0) {
    suggestions.push('Find the image prompt I used');
  }
  if (stats.projectsCount > 0) {
    suggestions.push('Show my Canvas studio projects and workflows');
  }
  if (stats.savedCount > 0) {
    suggestions.push('Find my saved bookmarks and research');
  }
  if (suggestions.length < 4) {
    const fallbacks = [
      'OpenRouter',
      'API architecture',
      'Image prompt',
      'Recent discussions',
    ];
    for (const fb of fallbacks) {
      if (suggestions.length >= 4) break;
      if (!suggestions.includes(fb)) suggestions.push(fb);
    }
  }
  return suggestions.slice(0, 4);
}
