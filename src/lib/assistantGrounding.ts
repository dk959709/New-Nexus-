import { BASE } from '@/services/api';
import {
  getLibraryDocuments,
  searchDocumentLibrary,
  uploadDocumentToLibrary,
} from '@/services/documentLibraryService';
import { runWorkflow } from '@/lib/workflowEngine';
import type { DocumentRetrievalResult, LibraryDocument, Workflow, WorkflowOutput } from '@/types';

export interface DocumentCitation {
  index: number;
  docId: string;
  docName: string;
  chunkIndex: number;
  snippet: string;
  score: number;
}

export interface DocumentGroundingResult {
  contextPrompt: string;
  citations: DocumentCitation[];
  matchedDocNames: string[];
  notice?: string;
}

/**
 * Retrieve relevant excerpts from the user's IndexedDB Document Library
 * (or extract a public document URL via /api/documents/extract-url) and build
 * a grounded prompt prefix with numbered inline citation instructions.
 */
export async function retrieveDocumentGrounding(
  query: string,
  options: {
    specificDocQueries?: string[];
    explicitMention?: boolean;
    topK?: number;
  } = {},
): Promise<DocumentGroundingResult> {
  const { specificDocQueries = [], explicitMention = false, topK = 5 } = options;

  // Support @doc:https://... via /api/documents/extract-url
  const urlTargets = specificDocQueries.filter((q) => /^https?:\/\//i.test(q));
  const localDocTargets = specificDocQueries.filter((q) => !/^https?:\/\//i.test(q));

  const citations: DocumentCitation[] = [];
  const contextBlocks: string[] = [];
  let nextIdx = 1;

  for (const url of urlTargets.slice(0, 2)) {
    try {
      const res = await fetch(`${BASE}/api/documents/extract-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok !== false && json?.data?.text) {
        const text = String(json.data.text).trim().slice(0, 4000);
        const docName = url.replace(/^https?:\/\//, '').slice(0, 60);
        citations.push({
          index: nextIdx,
          docId: `url_${nextIdx}`,
          docName,
          chunkIndex: 0,
          snippet: text.slice(0, 260) + (text.length > 260 ? '…' : ''),
          score: 1,
        });
        contextBlocks.push(`[Doc ${nextIdx}: ${docName}]\n${text}`);
        nextIdx++;
      }
    } catch {
      // Ignore individual URL extraction errors and continue
    }
  }

  let allDocs: LibraryDocument[] = [];
  try {
    const loaded = await getLibraryDocuments();
    allDocs = loaded.documents || [];
  } catch {
    allDocs = [];
  }

  const retrieved: DocumentRetrievalResult[] = [];

  if (localDocTargets.length > 0 && allDocs.length > 0) {
    for (const targetName of localDocTargets) {
      const needle = targetName.toLowerCase();
      const matched =
        allDocs.find((d) => d.name.toLowerCase() === needle) ||
        allDocs.find((d) => d.name.toLowerCase().includes(needle));
      if (matched) {
        const hits = await searchDocumentLibrary(query || matched.name, {
          mode: 'specific',
          selectedDocId: matched.id,
          topK: Math.min(4, topK),
        });
        retrieved.push(...hits);
      }
    }
  } else if (allDocs.length > 0) {
    const enabledDocs = allDocs.filter((d) => d.enabledForJarvis);
    if (enabledDocs.length > 0) {
      const hits = await searchDocumentLibrary(query, {
        mode: 'all',
        topK,
      });
      retrieved.push(...hits);
    } else if (explicitMention) {
      // When user explicitly wrote @doc, search across the first few docs even if paused for JARVIS
      for (const doc of allDocs.slice(0, 3)) {
        const hits = await searchDocumentLibrary(query || doc.name, {
          mode: 'specific',
          selectedDocId: doc.id,
          topK: 2,
        });
        retrieved.push(...hits);
      }
    }
  }

  // Deduplicate by chunkId and keep highest scoring hits
  const dedupedMap = new Map<string, DocumentRetrievalResult>();
  for (const hit of retrieved) {
    const existing = dedupedMap.get(hit.chunkId);
    if (!existing || hit.score > existing.score) {
      dedupedMap.set(hit.chunkId, hit);
    }
  }

  const sortedHits = Array.from(dedupedMap.values()).sort((a, b) => b.score - a.score);
  const minThreshold = explicitMention ? 0 : 0.08;
  const keptHits = sortedHits
    .filter((h) => h.score >= minThreshold)
    .slice(0, topK);

  // If explicit @doc was used and keyword overlap was low (e.g. "summarize @doc"), keep top chunks anyway
  const finalHits =
    keptHits.length > 0
      ? keptHits
      : explicitMention
      ? sortedHits.slice(0, Math.min(4, topK))
      : [];

  for (const hit of finalHits) {
    const cleanText = hit.text.trim();
    citations.push({
      index: nextIdx,
      docId: hit.docId,
      docName: hit.docName,
      chunkIndex: hit.chunkIndex,
      snippet: cleanText.slice(0, 260) + (cleanText.length > 260 ? '…' : ''),
      score: hit.score,
    });
    contextBlocks.push(
      `[Doc ${nextIdx}: ${hit.docName} · Excerpt #${hit.chunkIndex + 1}]\n${cleanText}`,
    );
    nextIdx++;
  }

  if (citations.length === 0) {
    return {
      contextPrompt: '',
      citations: [],
      matchedDocNames: [],
      notice:
        allDocs.length === 0 && explicitMention
          ? 'Your Document Library is empty. Upload PDFs, notes, or files in Settings → Document Library to ground answers.'
          : undefined,
    };
  }

  const matchedDocNames = Array.from(new Set(citations.map((c) => c.docName)));
  const contextPrompt = [
    'DOCUMENT LIBRARY GROUNDING CONTEXT:',
    'Use the retrieved excerpts from the user\'s saved Document Library below when answering.',
    'Cite specific facts inline using bracketed references like [Doc 1], [Doc 2], etc., matching the excerpt numbers.',
    'If the documents do not contain the answer to part of the question, state that clearly instead of guessing.',
    '',
    ...contextBlocks,
  ].join('\n\n');

  return {
    contextPrompt,
    citations,
    matchedDocNames,
  };
}

/**
 * Save an assistant reply as an indexed Markdown document in the Document Library
 * so it becomes immediately searchable via @doc and Knowledge Base grounding.
 */
export async function saveAssistantReplyToDocumentLibrary(
  content: string,
  promptHint?: string,
): Promise<LibraryDocument> {
  const cleanBody = content.trim();
  if (!cleanBody) {
    throw new Error('Cannot save an empty reply to the Document Library.');
  }

  // Derive a clean human-readable document title from the preceding user prompt or first heading/line
  const headingMatch = cleanBody.match(/^#{1,3}\s+(.+)$/m);
  const rawSeed =
    (promptHint && promptHint.trim().replace(/^\/[a-z]+\s+/i, '').trim()) ||
    headingMatch?.[1]?.trim() ||
    cleanBody.split('\n').find((line) => line.trim().length > 4)?.trim() ||
    'AI Assistant Note';

  const cleanTitle = rawSeed
    .replace(/[#*`[\]()<>:"/\\|?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 56);

  const dateTag = new Date().toISOString().slice(0, 10);
  const fileName = `${cleanTitle || 'AI Assistant Note'} (${dateTag}).md`;

  const markdownContent = [
    `# ${cleanTitle || 'AI Assistant Note'}`,
    '',
    `Saved from NEXUS AI Assistant on ${new Date().toLocaleString()}`,
    promptHint?.trim() ? `\nPrompt: ${promptHint.trim()}` : '',
    '',
    '---',
    '',
    cleanBody,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const file = new File([markdownContent], fileName, { type: 'text/markdown' });
  return uploadDocumentToLibrary(file);
}

/**
 * Push an assistant message directly to the user's connected Telegram bot via /api/telegram/send.
 */
export async function sendAssistantMessageToTelegram(
  text: string,
  title = 'NEXUS AI Assistant',
): Promise<{ ok: boolean; chunksSent?: number; botUsername?: string; error?: string }> {
  try {
    const res = await fetch(`${BASE}/api/telegram/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, title }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg =
        (typeof json?.error === 'string' && json.error) ||
        (typeof json?.message === 'string' && json.message) ||
        `Telegram delivery failed (HTTP ${res.status}).`;
      return { ok: false, error: errMsg };
    }
    const payload = json?.data || json || {};
    return {
      ok: true,
      chunksSent: typeof payload.chunksSent === 'number' ? payload.chunksSent : 1,
      botUsername: typeof payload.botUsername === 'string' ? payload.botUsername : undefined,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error sending to Telegram.',
    };
  }
}

/**
 * Execute a saved workflow directly from the Assistant "/" command (/run <workflow-name>)
 * and return a formatted summary of step outputs.
 */
export async function runSavedWorkflowForChat(
  workflow: Workflow,
  inputOverride?: string,
  onStepProgress?: (phase: string) => void,
): Promise<{ content: string; succeededSteps: number; failedStepError?: string }> {
  const cloned: Workflow = {
    ...workflow,
    nodes: (workflow.nodes || []).map((n) => ({
      ...n,
      settings: { ...(n.settings || {}) },
    })),
    edges: [...(workflow.edges || [])],
  };

  if (inputOverride && inputOverride.trim()) {
    const inputNode = cloned.nodes.find((n) => n.type === 'input');
    if (inputNode) {
      inputNode.settings = { ...inputNode.settings, text: inputOverride.trim() };
    }
  }

  const outputs: Array<{ label: string; type: string; output: WorkflowOutput }> = [];
  let failedStepError: string | undefined;
  const nodeById = new Map(cloned.nodes.map((n) => [n.id, n]));

  await runWorkflow(cloned, {
    shouldStop: () => false,
    onLog: (msg) => onStepProgress?.(msg),
    onStatus: (nodeId, status, output, errorText) => {
      const node = nodeById.get(nodeId);
      const label = node?.label || nodeId;
      if (status === 'running') {
        onStepProgress?.(`Running "${workflow.name}" · ${label}...`);
      } else if (status === 'done' && output) {
        outputs.push({ label, type: node?.type || 'step', output });
      } else if (status === 'error') {
        failedStepError = `${label}: ${errorText || 'Step failed'}`;
      }
    },
  });

  if (failedStepError && outputs.length === 0) {
    return {
      content: `Workflow **${workflow.name}** failed.\n\n- ${failedStepError}`,
      succeededSteps: 0,
      failedStepError,
    };
  }

  const nonInputOutputs = outputs.filter((o) => o.type !== 'input' && o.output.value?.trim());
  const finalOutputs = nonInputOutputs.length > 0 ? nonInputOutputs : outputs;
  const last = finalOutputs[finalOutputs.length - 1];

  const lines: string[] = [
    `### Workflow Run: ${workflow.name}`,
    '',
  ];

  if (last) {
    if (last.output.type === 'image') {
      lines.push(`**Final Output (${last.label}):**\n\n![Workflow output](${last.output.value})`);
    } else {
      lines.push(last.output.value.trim());
    }
  } else {
    lines.push('Workflow completed with no text output.');
  }

  if (finalOutputs.length > 1) {
    lines.push('', '---', '**Completed steps:** ' + finalOutputs.map((o) => o.label).join(' → '));
  }

  if (failedStepError) {
    lines.push('', `> Stopped early due to error in ${failedStepError}`);
  }

  return {
    content: lines.join('\n'),
    succeededSteps: outputs.length,
    failedStepError,
  };
}
