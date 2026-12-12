import React, { useEffect, useRef } from 'react';
import {
  Sparkles,
  Code2,
  GraduationCap,
  Briefcase,
  BookOpen,
  Layers,
  BarChart3,
  Globe,
  Image as ImageIcon,
  MessagesSquare,
  Layers3,
  Shield,
  Volume2,
  FlaskConical,
  FileText,
  Brain,
  Workflow as WorkflowIcon,
  Wand2,
  Database,
  Play,
  CornerDownLeft,
} from 'lucide-react';
import type { LibraryDocument, Skill, Workflow } from '@/types';

export type PaletteTriggerKind = 'slash' | 'mention';

export interface ActivePaletteTrigger {
  kind: PaletteTriggerKind;
  query: string;
  startIndex: number;
  endIndex: number;
}

export interface PaletteItem {
  id: string;
  kind: PaletteTriggerKind;
  group: 'Specialist Modes' | 'Quick Toggles' | 'Saved Workflows' | 'Context Mentions' | 'Saved Documents' | 'Saved Skills';
  command: string;
  label: string;
  description: string;
  active?: boolean;
  icon: React.ReactNode;
  insertText?: string;
  actionType:
    | 'mode'
    | 'toggle'
    | 'workflow'
    | 'mention-doc-all'
    | 'mention-doc-specific'
    | 'mention-memory'
    | 'mention-skill-all'
    | 'mention-skill-specific'
    | 'mention-web'
    | 'navigate';
  actionKey: string;
  workflow?: Workflow;
  document?: LibraryDocument;
  skill?: Skill;
}

/**
 * Inspect the current input and cursor position to determine if a "/" slash
 * command or "@" mention popover should be active.
 */
export function detectPaletteTrigger(
  value: string,
  caretPos?: number,
): ActivePaletteTrigger | null {
  const pos = typeof caretPos === 'number' ? Math.max(0, Math.min(caretPos, value.length)) : value.length;
  const beforeCaret = value.slice(0, pos);

  // 1. Slash command at the very beginning of input (e.g. "/", "/cod", "/run daily")
  const slashMatch = beforeCaret.match(/^\/([^\n]*)$/);
  if (slashMatch) {
    const rawAfterSlash = slashMatch[1];
    // Keep palette open for "/run <filter>" or single-token commands like "/coder"
    const isRunSubquery = /^run(?:\s+.*)?$/i.test(rawAfterSlash);
    if (isRunSubquery || !/\s/.test(rawAfterSlash)) {
      return {
        kind: 'slash',
        query: rawAfterSlash,
        startIndex: 0,
        endIndex: pos,
      };
    }
  }

  // 2. "@" mention preceded by start-of-line or whitespace (avoids emails like name@domain.com)
  const mentionMatch = beforeCaret.match(/(?:^|[\s(])@([^\s@]*)$/);
  if (mentionMatch) {
    const query = mentionMatch[1] ?? '';
    const startIndex = pos - query.length - 1;
    return {
      kind: 'mention',
      query,
      startIndex,
      endIndex: pos,
    };
  }

  return null;
}

export interface ParsedPromptMentions {
  cleanedPrompt: string;
  wantsDoc: boolean;
  specificDocQueries: string[];
  wantsMemory: boolean;
  wantsSkill: boolean;
  specificSkillQueries: string[];
  wantsWeb: boolean;
  matchedBadges: string[];
}

/**
 * Extract @doc, @doc:"Name", @memory, @skill, @skill:"Name", and @web mentions
 * from a prompt before dispatching.
 */
export function parsePromptMentions(rawPrompt: string): ParsedPromptMentions {
  let wantsDoc = false;
  let wantsMemory = false;
  let wantsSkill = false;
  let wantsWeb = false;
  const specificDocQueries: string[] = [];
  const specificSkillQueries: string[] = [];
  const matchedBadges: string[] = [];

  const mentionRegex = /(^|[\s(])@(doc(?::(?:"([^"]+)"|([^\s,.;!?]+)))?|memory|skill(?::(?:"([^"]+)"|([^\s,.;!?]+)))?|web)\b/gi;

  const cleaned = rawPrompt
    .replace(mentionRegex, (full, prefix: string, token: string, docQuoted?: string, docBare?: string, skillQuoted?: string, skillBare?: string) => {
      const lower = token.toLowerCase();
      if (lower.startsWith('doc')) {
        wantsDoc = true;
        const target = (docQuoted || docBare || '').trim();
        if (target) {
          specificDocQueries.push(target);
          if (!matchedBadges.includes(`@doc:${target}`)) {
            matchedBadges.push(`@doc:${target}`);
          }
        } else if (!matchedBadges.includes('@doc')) {
          matchedBadges.push('@doc');
        }
        return prefix;
      }
      if (lower === 'memory') {
        wantsMemory = true;
        if (!matchedBadges.includes('@memory')) matchedBadges.push('@memory');
        return prefix;
      }
      if (lower.startsWith('skill')) {
        wantsSkill = true;
        const target = (skillQuoted || skillBare || '').trim();
        if (target) {
          specificSkillQueries.push(target);
          if (!matchedBadges.includes(`@skill:${target}`)) {
            matchedBadges.push(`@skill:${target}`);
          }
        } else if (!matchedBadges.includes('@skill')) {
          matchedBadges.push('@skill');
        }
        return prefix;
      }
      if (lower === 'web') {
        wantsWeb = true;
        if (!matchedBadges.includes('@web')) matchedBadges.push('@web');
        return prefix;
      }
      return full;
    })
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    cleanedPrompt: cleaned || rawPrompt.trim(),
    wantsDoc,
    specificDocQueries,
    wantsMemory,
    wantsSkill,
    specificSkillQueries,
    wantsWeb,
    matchedBadges,
  };
}

export interface BuildPaletteItemsParams {
  trigger: ActivePaletteTrigger;
  activeModes: {
    autoRoute: boolean;
    coder: boolean;
    scholar: boolean;
    interview: boolean;
    tutor: boolean;
    architect: boolean;
    dataAnalysis: boolean;
    webFetcher: boolean;
    wikimedia: boolean;
    automation: boolean;
    commander: boolean;
    swarmLive: boolean;
    multiChat: boolean;
    newAgent: boolean;
    voiceAi: boolean;
    webSearch: boolean;
    deepResearch: boolean;
    imageGen: boolean;
    knowledgeBase: boolean;
  };
  workflows: Workflow[];
  documents: LibraryDocument[];
  skills: Skill[];
  memoryCount: number;
}

export function buildPaletteItems({
  trigger,
  activeModes,
  workflows,
  documents,
  skills,
  memoryCount,
}: BuildPaletteItemsParams): PaletteItem[] {
  const q = trigger.query.trim().toLowerCase();

  if (trigger.kind === 'slash') {
    const modeItems: PaletteItem[] = [
      {
        id: 'slash-auto',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/auto',
        label: 'Auto Router',
        description: 'Classify each prompt and pick the best specialist automatically',
        active: activeModes.autoRoute,
        icon: <Wand2 size={14} className="text-sky-400" />,
        actionType: 'mode',
        actionKey: 'autoRoute',
      },
      {
        id: 'slash-coder',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/coder',
        label: 'Coder + Canvas',
        description: 'Research-grounded engineering & interactive code artifacts',
        active: activeModes.coder,
        icon: <Code2 size={14} className="text-emerald-400" />,
        actionType: 'mode',
        actionKey: 'coder',
      },
      {
        id: 'slash-scholar',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/scholar',
        label: 'Scholar',
        description: 'Search academic papers with citations & abstracts',
        active: activeModes.scholar,
        icon: <BookOpen size={14} className="text-amber-400" />,
        actionType: 'mode',
        actionKey: 'scholar',
      },
      {
        id: 'slash-interview',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/interview',
        label: 'Interview Coach',
        description: 'Job Mock Interview & Task Discovery interviewer',
        active: activeModes.interview,
        icon: <Briefcase size={14} className="text-fuchsia-400" />,
        actionType: 'mode',
        actionKey: 'interview',
      },
      {
        id: 'slash-tutor',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/tutor',
        label: 'Tutor',
        description: 'Guided Socratic learning & step-by-step lessons',
        active: activeModes.tutor,
        icon: <GraduationCap size={14} className="text-lime-400" />,
        actionType: 'mode',
        actionKey: 'tutor',
      },
      {
        id: 'slash-architect',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/architect',
        label: 'Architect',
        description: 'System architecture blueprints & interactive SVG diagrams',
        active: activeModes.architect,
        icon: <Layers size={14} className="text-amber-400" />,
        actionType: 'mode',
        actionKey: 'architect',
      },
      {
        id: 'slash-data',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/data',
        label: 'Data Analysis',
        description: 'Quantitative metrics breakdown & interactive charts',
        active: activeModes.dataAnalysis,
        icon: <BarChart3 size={14} className="text-sky-400" />,
        actionType: 'mode',
        actionKey: 'dataAnalysis',
      },
      {
        id: 'slash-webfetch',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/webfetch',
        label: 'Web Fetcher',
        description: 'Extract and inspect live webpage content by URL',
        active: activeModes.webFetcher,
        icon: <Globe size={14} className="text-teal-400" />,
        actionType: 'mode',
        actionKey: 'webFetcher',
      },
      {
        id: 'slash-wikimedia',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/wikimedia',
        label: 'Wikimedia',
        description: 'Find real, licensed photos from Wikimedia Commons',
        active: activeModes.wikimedia,
        icon: <ImageIcon size={14} className="text-violet-400" />,
        actionType: 'mode',
        actionKey: 'wikimedia',
      },
      {
        id: 'slash-automation',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/automation',
        label: 'Automation Studio',
        description: 'Plan and run multi-step workflows from natural language',
        active: activeModes.automation,
        icon: <WorkflowIcon size={14} className="text-cyan-400" />,
        actionType: 'mode',
        actionKey: 'automation',
      },
      {
        id: 'slash-commander',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/commander',
        label: 'Commander',
        description: '3-Agent tactical intelligence pipeline',
        active: activeModes.commander,
        icon: <Shield size={14} className="text-indigo-400" />,
        actionType: 'mode',
        actionKey: 'commander',
      },
      {
        id: 'slash-swarm',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/swarm',
        label: 'Swarm Live',
        description: '20+ agent live debate & evidence feed',
        active: activeModes.swarmLive,
        icon: <Sparkles size={14} className="text-red-400" />,
        actionType: 'mode',
        actionKey: 'swarmLive',
      },
      {
        id: 'slash-multichat',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/multichat',
        label: 'Multi Chat',
        description: '3-persona sequential panel (Nova, Orbit, Cosmos)',
        active: activeModes.multiChat,
        icon: <MessagesSquare size={14} className="text-cyan-400" />,
        actionType: 'mode',
        actionKey: 'multiChat',
      },
      {
        id: 'slash-agent',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/agent',
        label: 'New Agent',
        description: 'Dynamic specialist synthesis pipeline',
        active: activeModes.newAgent,
        icon: <Layers3 size={14} className="text-rose-400" />,
        actionType: 'mode',
        actionKey: 'newAgent',
      },
      {
        id: 'slash-voice',
        kind: 'slash',
        group: 'Specialist Modes',
        command: '/voice',
        label: 'Voice AI',
        description: 'Neural spoken responses (Cloud / Edge TTS)',
        active: activeModes.voiceAi,
        icon: <Volume2 size={14} className="text-purple-400" />,
        actionType: 'mode',
        actionKey: 'voiceAi',
      },
      {
        id: 'slash-search',
        kind: 'slash',
        group: 'Quick Toggles',
        command: '/search',
        label: 'Web Search',
        description: 'Toggle live web search grounding',
        active: activeModes.webSearch,
        icon: <Globe size={14} className="text-cyan-400" />,
        actionType: 'toggle',
        actionKey: 'webSearch',
      },
      {
        id: 'slash-deep',
        kind: 'slash',
        group: 'Quick Toggles',
        command: '/deep',
        label: 'Deep Research',
        description: 'Toggle JARVIS multi-agent research pipeline',
        active: activeModes.deepResearch,
        icon: <FlaskConical size={14} className="text-emerald-400" />,
        actionType: 'toggle',
        actionKey: 'deepResearch',
      },
      {
        id: 'slash-image',
        kind: 'slash',
        group: 'Quick Toggles',
        command: '/image',
        label: 'Image Generation',
        description: 'Toggle direct image creation in chat',
        active: activeModes.imageGen,
        icon: <ImageIcon size={14} className="text-purple-400" />,
        actionType: 'toggle',
        actionKey: 'imageGen',
      },
      {
        id: 'slash-kb',
        kind: 'slash',
        group: 'Quick Toggles',
        command: '/docs',
        label: 'Knowledge Base',
        description: `Ground replies in your saved documents (${documents.filter((d) => d.enabledForJarvis).length} active)`,
        active: activeModes.knowledgeBase,
        icon: <Database size={14} className="text-amber-400" />,
        actionType: 'toggle',
        actionKey: 'knowledgeBase',
      },
      {
        id: 'slash-recall',
        kind: 'slash',
        group: 'Quick Toggles',
        command: '/recall',
        label: 'OmniMemory Recall',
        description: 'Search across JARVIS, Assistant, MultiChat, Documents, Saved & Images',
        icon: <Brain size={14} className="text-cyan-400" />,
        actionType: 'navigate',
        actionKey: '/recall',
      },
    ];

    const workflowItems: PaletteItem[] = workflows.map((wf) => ({
      id: `slash-run-${wf.id}`,
      kind: 'slash',
      group: 'Saved Workflows',
      command: `/run ${wf.name}`,
      label: wf.name,
      description: `Run saved workflow (${wf.nodes?.length || 0} steps)`,
      icon: <Play size={13} className="text-emerald-400" />,
      actionType: 'workflow',
      actionKey: wf.id,
      workflow: wf,
    }));

    const isRunFilter = q.startsWith('run');
    const runSubQuery = isRunFilter ? q.replace(/^run\s*/i, '').trim() : '';

    if (isRunFilter) {
      return workflowItems.filter(
        (item) =>
          !runSubQuery ||
          item.label.toLowerCase().includes(runSubQuery) ||
          item.command.toLowerCase().includes(runSubQuery),
      );
    }

    const allSlash = [...modeItems, ...workflowItems];
    if (!q) return allSlash;

    return allSlash.filter(
      (item) =>
        item.command.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q),
    );
  }

  // Mention ("@") items
  const enabledDocsCount = documents.filter((d) => d.enabledForJarvis).length;
  const enabledSkillsCount = skills.filter((s) => s.enabled).length;

  const baseMentions: PaletteItem[] = [
    {
      id: 'mention-doc',
      kind: 'mention',
      group: 'Context Mentions',
      command: '@doc',
      label: 'Document Library',
      description:
        documents.length > 0
          ? `Ground answer in ${enabledDocsCount || documents.length} indexed document${(enabledDocsCount || documents.length) === 1 ? '' : 's'} with citations`
          : 'Ground answer in your saved Document Library (upload in Settings)',
      icon: <FileText size={14} className="text-amber-400" />,
      insertText: '@doc ',
      actionType: 'mention-doc-all',
      actionKey: 'doc',
    },
    {
      id: 'mention-memory',
      kind: 'mention',
      group: 'Context Mentions',
      command: '@memory',
      label: 'Memory Context',
      description:
        memoryCount > 0
          ? `Reinforce ${memoryCount} saved permanent memor${memoryCount === 1 ? 'y' : 'ies'} + session summary`
          : 'Inject your Smart Memory & Permanent Memories into this turn',
      icon: <Brain size={14} className="text-cyan-400" />,
      insertText: '@memory ',
      actionType: 'mention-memory',
      actionKey: 'memory',
    },
    {
      id: 'mention-skill',
      kind: 'mention',
      group: 'Context Mentions',
      command: '@skill',
      label: 'Active Skills',
      description:
        skills.length > 0
          ? `Include ${enabledSkillsCount} enabled skill${enabledSkillsCount === 1 ? '' : 's'} (${skills.length} total)`
          : 'Inject custom skills configured in Settings',
      icon: <Sparkles size={14} className="text-violet-400" />,
      insertText: '@skill ',
      actionType: 'mention-skill-all',
      actionKey: 'skill',
    },
    {
      id: 'mention-web',
      kind: 'mention',
      group: 'Context Mentions',
      command: '@web',
      label: 'Live Web Search',
      description: 'Force real-time web search grounding for this prompt only',
      icon: <Globe size={14} className="text-sky-400" />,
      insertText: '@web ',
      actionType: 'mention-web',
      actionKey: 'web',
    },
  ];

  // Specific indexed documents when user types "@doc" or matches a document name
  const docItems: PaletteItem[] = documents.slice(0, 8).map((doc) => {
    const safeToken = /\s/.test(doc.name) ? `@doc:"${doc.name}"` : `@doc:${doc.name}`;
    return {
      id: `mention-doc-${doc.id}`,
      kind: 'mention',
      group: 'Saved Documents',
      command: safeToken,
      label: doc.name,
      description: `${doc.type.toUpperCase()} · ${doc.chunkCount} chunks${doc.enabledForJarvis ? '' : ' · Library paused'}`,
      icon: <Database size={13} className="text-amber-300" />,
      insertText: `${safeToken} `,
      actionType: 'mention-doc-specific',
      actionKey: doc.id,
      document: doc,
    };
  });

  const skillItems: PaletteItem[] = skills.slice(0, 5).map((sk) => {
    const safeToken = /\s/.test(sk.name) ? `@skill:"${sk.name}"` : `@skill:${sk.name}`;
    return {
      id: `mention-skill-${sk.id}`,
      kind: 'mention',
      group: 'Saved Skills',
      command: safeToken,
      label: sk.name,
      description: sk.enabled ? 'Enabled skill' : 'Saved skill (inject for this turn)',
      icon: <Sparkles size={13} className="text-cyan-300" />,
      insertText: `${safeToken} `,
      actionType: 'mention-skill-specific',
      actionKey: sk.id,
      skill: sk,
    };
  });

  if (!q) {
    return [...baseMentions, ...docItems.slice(0, 4)];
  }

  const docSub = q.startsWith('doc:') ? q.slice(4) : q;
  const skillSub = q.startsWith('skill:') ? q.slice(6) : q;

  const filteredBase = baseMentions.filter(
    (item) =>
      item.command.toLowerCase().includes(q) ||
      item.label.toLowerCase().includes(q),
  );
  const filteredDocs =
    q.startsWith('doc') || docItems.some((d) => d.label.toLowerCase().includes(docSub))
      ? docItems.filter(
          (d) =>
            q === 'doc' ||
            q === 'doc:' ||
            d.label.toLowerCase().includes(docSub) ||
            d.command.toLowerCase().includes(q),
        )
      : [];
  const filteredSkills =
    q.startsWith('skill') || skillItems.some((s) => s.label.toLowerCase().includes(skillSub))
      ? skillItems.filter(
          (s) =>
            q === 'skill' ||
            q === 'skill:' ||
            s.label.toLowerCase().includes(skillSub) ||
            s.command.toLowerCase().includes(q),
        )
      : [];

  return [...filteredBase, ...filteredDocs, ...filteredSkills];
}

interface ComposerCommandPaletteProps {
  trigger: ActivePaletteTrigger;
  items: PaletteItem[];
  selectedIndex: number;
  theme: 'minimal' | 'classic' | 'fulldark';
  onSelect: (item: PaletteItem) => void;
  onHoverIndex: (idx: number) => void;
  onClose: () => void;
}

export const ComposerCommandPalette: React.FC<ComposerCommandPaletteProps> = ({
  trigger,
  items,
  selectedIndex,
  theme,
  onSelect,
  onHoverIndex,
  onClose,
}) => {
  const paletteRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(`[data-palette-idx="${selectedIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  // Global Escape and outside-click dismissal (works even when opened via toolbar buttons without textarea focus)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };

    const handleGlobalPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (paletteRef.current?.contains(target)) return;
      // Ignore clicks on the composer textarea or the "/" and "@" toolbar toggle buttons
      if (target.closest('[data-palette-trigger-btn="true"]')) return;
      if (target.closest('[data-palette-input="true"]')) return;
      onCloseRef.current();
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    document.addEventListener('pointerdown', handleGlobalPointerDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
      document.removeEventListener('pointerdown', handleGlobalPointerDown);
    };
  }, []);

  // Group items preserving order
  const groups: Array<{ name: PaletteItem['group']; entries: Array<{ item: PaletteItem; flatIndex: number }> }> = [];
  items.forEach((item, flatIndex) => {
    let group = groups.find((g) => g.name === item.group);
    if (!group) {
      group = { name: item.group, entries: [] };
      groups.push(group);
    }
    group.entries.push({ item, flatIndex });
  });

  const surfaceClass =
    theme === 'classic'
      ? 'bg-slate-900/95 border-cyan-500/40 shadow-[0_-10px_30px_rgba(6,182,212,0.18)]'
      : theme === 'fulldark'
      ? 'bg-[#161616] border-[#303030] shadow-2xl'
      : 'bg-zinc-900/95 border-zinc-700/80 shadow-2xl';

  const headerBorderClass =
    theme === 'classic'
      ? 'border-cyan-500/20'
      : theme === 'fulldark'
      ? 'border-[#262626]'
      : 'border-zinc-800';

  return (
    <div
      ref={paletteRef}
      role="listbox"
      aria-label={trigger.kind === 'slash' ? 'Slash commands' : 'Context mentions'}
      className={`absolute bottom-full left-0 right-0 mb-2 rounded-2xl border backdrop-blur-xl z-50 overflow-hidden flex flex-col max-h-[min(320px,52vh)] ${surfaceClass}`}
    >
      {/* Header */}
      <div className={`px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${headerBorderClass}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-zinc-100 whitespace-nowrap">
            {trigger.kind === 'slash' ? 'Commands & Modes' : 'Inject Context'}
          </span>
          <span className="text-[11px] text-zinc-400 truncate">
            {trigger.kind === 'slash'
              ? 'Switch modes or run saved workflows'
              : 'Ground replies with docs, memory, skills, or web'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-mono text-zinc-500">
            <span>↑↓</span>
            <span>·</span>
            <span>Enter</span>
            <span>·</span>
            <span>Esc</span>
          </span>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onClose();
            }}
            className="text-[11px] text-zinc-400 hover:text-zinc-200 px-1.5 py-0.5 rounded-md hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Scrollable Items */}
      <div ref={listRef} className="overflow-y-auto p-1.5 space-y-2 overscroll-contain">
        {items.length === 0 ? (
          <div className="px-3 py-5 text-center text-xs text-zinc-400">
            {trigger.kind === 'slash'
              ? `No matching command or saved workflow for "/${trigger.query}".`
              : `No matching mention for "@${trigger.query}".`}
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.name} className="space-y-0.5">
              <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-medium text-zinc-500">
                {group.name}
              </div>
              {group.entries.map(({ item, flatIndex }) => {
                const isSelected = flatIndex === selectedIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-palette-idx={flatIndex}
                    onMouseEnter={() => onHoverIndex(flatIndex)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelect(item);
                    }}
                    className={`w-full min-h-[44px] px-2.5 py-2 rounded-xl text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? theme === 'classic'
                          ? 'bg-cyan-500/15 text-white'
                          : theme === 'fulldark'
                          ? 'bg-[#262626] text-white'
                          : 'bg-zinc-800 text-white'
                        : 'text-zinc-300 hover:bg-zinc-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                          isSelected
                            ? 'bg-zinc-950/60 border border-white/10'
                            : 'bg-zinc-800/80'
                        }`}
                      >
                        {item.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-semibold text-zinc-100 truncate">
                            {item.label}
                          </span>
                          <span className="text-[11px] font-mono text-zinc-400 truncate">
                            {item.command}
                          </span>
                          {item.active && (
                            <span className="text-[10.5px] font-medium text-emerald-400 shrink-0">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {item.description}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <CornerDownLeft size={13} className="text-zinc-400 shrink-0 hidden sm:block" />
                    )}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
