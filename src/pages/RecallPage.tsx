import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Brain,
  Search,
  RefreshCw,
  X,
  Clock,
  Sparkles,
  FileText,
  Bookmark,
  Image as ImageIcon,
  FolderKanban,
  MessageSquare,
  Users,
  Bot,
  ExternalLink,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  ArrowUpRight,
  Trash2,
  SlidersHorizontal,
} from 'lucide-react';
import {
  searchOmniMemory,
  refreshOmniMemoryIndex,
  buildAskJarvisPrompt,
  getRecentOmniMemorySearches,
  recordRecentOmniMemorySearch,
  clearRecentOmniMemorySearches,
  generateDynamicSuggestions,
  type OmniMemoryFilter,
  type OmniMemorySource,
  type OmniMemoryResult,
  type OmniMemoryStats,
  type OmniMemorySourceWarning,
} from '@/services/omniMemoryService';
import { storage } from '@/lib/storage';
import { copyToClipboard } from '@/lib/clipboard';

const PAGE_SIZE = 20;

interface FilterTabConfig {
  id: OmniMemoryFilter;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
}

const FILTER_TABS: FilterTabConfig[] = [
  {
    id: 'all',
    label: 'All',
    shortLabel: 'All',
    icon: Brain,
    activeClass: 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200',
  },
  {
    id: 'jarvis',
    label: 'JARVIS',
    shortLabel: 'JARVIS',
    icon: Sparkles,
    activeClass: 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200',
  },
  {
    id: 'assistant',
    label: 'AI Assistant',
    shortLabel: 'Assistant',
    icon: Bot,
    activeClass: 'border-violet-400/50 bg-violet-500/15 text-violet-200',
  },
  {
    id: 'multichat',
    label: 'MultiChat',
    shortLabel: 'MultiChat',
    icon: Users,
    activeClass: 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200',
  },
  {
    id: 'documents',
    label: 'Documents',
    shortLabel: 'Docs',
    icon: FileText,
    activeClass: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  },
  {
    id: 'saved',
    label: 'Saved Items',
    shortLabel: 'Saved',
    icon: Bookmark,
    activeClass: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
  },
  {
    id: 'images',
    label: 'Images',
    shortLabel: 'Images',
    icon: ImageIcon,
    activeClass: 'border-pink-400/50 bg-pink-500/15 text-pink-200',
  },
  {
    id: 'projects',
    label: 'Projects',
    shortLabel: 'Projects',
    icon: FolderKanban,
    activeClass: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
  },
];

const SOURCE_STYLE: Record<
  OmniMemorySource,
  {
    badge: string;
    bar: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  jarvis: {
    badge: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30',
    bar: 'bg-cyan-400',
    icon: Sparkles,
  },
  assistant: {
    badge: 'bg-violet-500/12 text-violet-300 border-violet-500/30',
    bar: 'bg-violet-400',
    icon: Bot,
  },
  multichat: {
    badge: 'bg-indigo-500/12 text-indigo-300 border-indigo-500/30',
    bar: 'bg-indigo-400',
    icon: Users,
  },
  documents: {
    badge: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30',
    bar: 'bg-emerald-400',
    icon: FileText,
  },
  saved: {
    badge: 'bg-amber-500/12 text-amber-300 border-amber-500/30',
    bar: 'bg-amber-400',
    icon: Bookmark,
  },
  images: {
    badge: 'bg-pink-500/12 text-pink-300 border-pink-500/30',
    bar: 'bg-pink-400',
    icon: ImageIcon,
  },
  projects: {
    badge: 'bg-sky-500/12 text-sky-300 border-sky-500/30',
    bar: 'bg-sky-400',
    icon: FolderKanban,
  },
};

function formatRelativeTime(timestamp: number): string {
  if (!timestamp || timestamp <= 0) return 'Pinned / Undated';
  const diffMs = Date.now() - timestamp;
  if (diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: days > 300 ? 'numeric' : undefined,
  });
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightedText({
  text,
  terms,
  className = '',
}: {
  text: string;
  terms: string[];
  className?: string;
}) {
  const parts = useMemo(() => {
    const cleanTerms = terms.filter((t) => t.length >= 2).slice(0, 8);
    if (!text || cleanTerms.length === 0) return [text];
    const pattern = new RegExp(`(${cleanTerms.map(escapeRegExp).join('|')})`, 'gi');
    return text.split(pattern);
  }, [text, terms]);

  const lowerTermSet = useMemo(
    () => new Set(terms.filter((t) => t.length >= 2).map((t) => t.toLowerCase())),
    [terms],
  );

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        const isMatch = lowerTermSet.has(part.toLowerCase());
        return isMatch ? (
          <mark
            key={idx}
            className="rounded bg-cyan-400/20 px-0.5 text-cyan-100 ring-1 ring-cyan-400/30"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </span>
  );
}

const EMPTY_STATS: OmniMemoryStats = {
  totalRecords: 0,
  conversationsCount: 0,
  jarvisCount: 0,
  assistantCount: 0,
  multichatCount: 0,
  documentsCount: 0,
  documentFilesCount: 0,
  savedCount: 0,
  imagesCount: 0,
  projectsCount: 0,
  lastIndexedAt: 0,
};

const EMPTY_COUNTS: Record<OmniMemorySource, number> = {
  jarvis: 0,
  assistant: 0,
  multichat: 0,
  documents: 0,
  saved: 0,
  images: 0,
  projects: 0,
};

export function RecallPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialQuery = searchParams.get('q') || '';
  const initialSourceParam = (searchParams.get('source') || 'all') as OmniMemoryFilter;
  const validInitialFilter: OmniMemoryFilter = FILTER_TABS.some((t) => t.id === initialSourceParam)
    ? initialSourceParam
    : 'all';

  const [query, setQuery] = useState(initialQuery);
  const [activeFilter, setActiveFilter] = useState<OmniMemoryFilter>(validInitialFilter);
  const [results, setResults] = useState<OmniMemoryResult[]>([]);
  const [normalizedTerms, setNormalizedTerms] = useState<string[]>([]);
  const [countsBySource, setCountsBySource] = useState<Record<OmniMemorySource, number>>(EMPTY_COUNTS);
  const [stats, setStats] = useState<OmniMemoryStats>(EMPTY_STATS);
  const [warnings, setWarnings] = useState<OmniMemorySourceWarning[]>([]);
  const [totalMatched, setTotalMatched] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [temporalHint, setTemporalHint] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [brokenThumbIds, setBrokenThumbIds] = useState<Record<string, boolean>>({});
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getRecentOmniMemorySearches());

  const inputRef = useRef<HTMLInputElement>(null);
  const searchSeqRef = useRef(0);

  const runSearch = useCallback(
    async (
      q: string,
      filter: OmniMemoryFilter,
      options: { forceRefresh?: boolean; saveRecent?: boolean } = {},
    ) => {
      const seq = ++searchSeqRef.current;
      if (options.forceRefresh) {
        setIsRefreshing(true);
      } else if (results.length === 0) {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const res = await searchOmniMemory(q, {
          filter,
          limit: 160,
          forceRefresh: options.forceRefresh,
        });

        if (seq !== searchSeqRef.current) return;

        setResults(res.results);
        setNormalizedTerms(res.normalizedTerms);
        setCountsBySource(res.countsBySource);
        setStats(res.stats);
        setWarnings(res.warnings);
        setTotalMatched(res.totalMatched);
        setDurationMs(res.durationMs);
        setTemporalHint(res.temporalHint || null);
        setVisibleCount(PAGE_SIZE);

        if (options.saveRecent && q.trim().length >= 2) {
          setRecentSearches(recordRecentOmniMemorySearch(q));
        }
      } catch (err) {
        if (seq !== searchSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'Unable to query local memory index.';
        setErrorMessage(msg);
      } finally {
        if (seq === searchSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Debounced live search when query or filter changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      runSearch(query, activeFilter);
    }, query.trim() ? 160 : 0);

    return () => window.clearTimeout(timer);
  }, [query, activeFilter, runSearch]);

  // Sync URL query params cleanly without polluting history stack on every keystroke
  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set('q', query.trim());
    if (activeFilter !== 'all') next.set('source', activeFilter);
    const currentStr = searchParams.toString();
    const nextStr = next.toString();
    if (currentStr !== nextStr) {
      setSearchParams(next, { replace: true });
    }
  }, [query, activeFilter, searchParams, setSearchParams]);

  // Global "/" shortcut to focus OmniMemory search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        !(document.activeElement as HTMLElement | null)?.isContentEditable
      ) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(query, activeFilter, { saveRecent: true });
  };

  const handleRefreshIndex = async () => {
    setIsRefreshing(true);
    try {
      await refreshOmniMemoryIndex();
      await runSearch(query, activeFilter, { forceRefresh: false });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to refresh index.');
      setIsRefreshing(false);
    }
  };

  const handleSelectQuery = (q: string) => {
    setQuery(q);
    setRecentSearches(recordRecentOmniMemorySearch(q));
    inputRef.current?.focus();
  };

  const handleOpenOriginal = (item: OmniMemoryResult) => {
    if (item.reference.multiChatSessionId) {
      try {
        storage.setActiveMultiChatSessionId(item.reference.multiChatSessionId);
      } catch {
        // fallback to default multichat navigation
      }
    }
    navigate(item.reference.route);
  };

  const handleAskJarvis = (item: OmniMemoryResult) => {
    const prompt = buildAskJarvisPrompt(item);
    navigate(`/jarvis?prefill=${encodeURIComponent(prompt)}`);
  };

  const handleAskAssistant = (item: OmniMemoryResult) => {
    const prompt = buildAskJarvisPrompt(item);
    navigate(`/assistant?memoryPrompt=${encodeURIComponent(prompt)}`);
  };

  const handleCopy = async (item: OmniMemoryResult) => {
    const text = `${item.title}\n\n${item.fullContent}`;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 1800);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const totalAllMatched = useMemo(
    () =>
      countsBySource.jarvis +
      countsBySource.assistant +
      countsBySource.multichat +
      countsBySource.documents +
      countsBySource.saved +
      countsBySource.images +
      countsBySource.projects,
    [countsBySource],
  );

  const suggestions = useMemo(() => generateDynamicSuggestions(stats), [stats]);
  const visibleResults = results.slice(0, visibleCount);
  const isSearching = query.trim().length > 0;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-8">
      {/* HERO HEADER */}
      <header className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#0c141f] via-[#09111a] to-[#0d1020] p-5 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-cyan-500/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 left-1/3 h-64 w-64 rounded-full bg-violet-500/10 blur-3xl"
        />

        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-md border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-300">
              <Brain className="h-3.5 w-3.5" />
              <span>NEXUS OMNIMEMORY</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
              Unified Memory &amp; Cross-Project Recall
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-400">
              Search everything you discussed, uploaded, saved, or generated across JARVIS, AI
              Assistant, MultiChat, Document Library, Image Studio, and Projects — locally on your
              device.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:flex-col sm:items-end">
            <button
              type="button"
              onClick={handleRefreshIndex}
              disabled={isRefreshing}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-cyan-400' : ''}`} />
              <span>{isRefreshing ? 'Indexing…' : 'Refresh Index'}</span>
            </button>
            {stats.lastIndexedAt > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                Indexed {formatRelativeTime(stats.lastIndexedAt)}
              </span>
            )}
          </div>
        </div>

        {/* REAL MEMORY STATS STRIP */}
        <div className="relative mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={`group rounded-xl border p-3 text-left transition ${
              activeFilter === 'all'
                ? 'border-cyan-400/40 bg-cyan-500/[0.08]'
                : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'
            }`}
          >
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Total Records
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-50">
              {stats.totalRecords.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-cyan-300/80">All sources</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('jarvis')}
            className={`group rounded-xl border p-3 text-left transition ${
              activeFilter === 'jarvis' || activeFilter === 'assistant' || activeFilter === 'multichat'
                ? 'border-violet-400/40 bg-violet-500/[0.08]'
                : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <MessageSquare className="h-3 w-3 text-violet-400" />
              <span>Conversations</span>
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-50">
              {stats.conversationsCount.toLocaleString()}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-slate-500">
              {stats.jarvisCount}J · {stats.assistantCount}A · {stats.multichatCount}M
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('documents')}
            className={`group rounded-xl border p-3 text-left transition ${
              activeFilter === 'documents'
                ? 'border-emerald-400/40 bg-emerald-500/[0.08]'
                : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <FileText className="h-3 w-3 text-emerald-400" />
              <span>Documents</span>
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-50">
              {stats.documentFilesCount.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {stats.documentsCount.toLocaleString()} RAG chunks
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('saved')}
            className={`group rounded-xl border p-3 text-left transition ${
              activeFilter === 'saved'
                ? 'border-amber-400/40 bg-amber-500/[0.08]'
                : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <Bookmark className="h-3 w-3 text-amber-400" />
              <span>Saved Items</span>
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-50">
              {stats.savedCount.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Bookmarks</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('images')}
            className={`group rounded-xl border p-3 text-left transition ${
              activeFilter === 'images'
                ? 'border-pink-400/40 bg-pink-500/[0.08]'
                : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <ImageIcon className="h-3 w-3 text-pink-400" />
              <span>Images</span>
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-50">
              {stats.imagesCount.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Prompts &amp; recipes</div>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('projects')}
            className={`group rounded-xl border p-3 text-left transition ${
              activeFilter === 'projects'
                ? 'border-sky-400/40 bg-sky-500/[0.08]'
                : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <FolderKanban className="h-3 w-3 text-sky-400" />
              <span>Projects</span>
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-50">
              {stats.projectsCount.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Canvas, workflows, skills</div>
          </button>
        </div>
      </header>

      {/* SEARCH BAR & SUGGESTIONS */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0c131d]/90 p-4 sm:p-5">
        <form onSubmit={handleSubmit} className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask in plain English — e.g. 'What did I discuss about OpenRouter last week?'"
            aria-label="Search OmniMemory"
            className="w-full rounded-xl border border-white/10 bg-[#070d14] py-3.5 pl-11 pr-24 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-500/20 sm:text-base"
          />
          <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              className="rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              Recall
            </button>
          </div>
        </form>

        {/* Recent Searches & Suggestions */}
        <div className="mt-3.5 flex flex-col gap-2.5">
          {recentSearches.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                <Clock className="h-3 w-3" />
                Recent
              </span>
              {recentSearches.map((recent) => (
                <button
                  key={recent}
                  type="button"
                  onClick={() => handleSelectQuery(recent)}
                  className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-xs text-slate-300 transition hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200"
                >
                  {recent}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  clearRecentOmniMemorySearches();
                  setRecentSearches([]);
                }}
                title="Clear recent searches"
                className="ml-1 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-slate-500 transition hover:text-rose-400"
              >
                <Trash2 className="h-3 w-3" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            </div>
          )}

          {!isSearching && suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                <Sparkles className="h-3 w-3 text-cyan-400" />
                Try
              </span>
              {suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => handleSelectQuery(sug)}
                  className="rounded-lg border border-cyan-500/20 bg-cyan-500/[0.05] px-2.5 py-1 text-xs text-cyan-200/90 transition hover:border-cyan-400/50 hover:bg-cyan-500/15"
                >
                  {sug}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* SOURCE FILTER TABS */}
        <div className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="mr-1 hidden items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-slate-500 sm:inline-flex">
            <SlidersHorizontal className="h-3 w-3" />
          </span>
          {FILTER_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeFilter === tab.id;
            const count = tab.id === 'all' ? totalAllMatched : countsBySource[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  isActive
                    ? tab.activeClass
                    : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:border-white/15 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] tabular-nums opacity-85">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* NON-FATAL SOURCE WARNINGS */}
      {warnings.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-0.5">
            <div className="font-medium">Some memory sources were unavailable:</div>
            <div className="text-amber-200/80">
              {warnings.map((w) => w.message).join(' ')}
            </div>
          </div>
        </div>
      )}

      {/* ERROR BANNER */}
      {errorMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={handleRefreshIndex}
            className="rounded-lg border border-rose-400/30 px-3 py-1 text-xs font-medium text-rose-100 hover:bg-rose-500/20"
          >
            Retry
          </button>
        </div>
      )}

      {/* RESULTS SUMMARY BAR */}
      {!isLoading && !errorMessage && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-200">
              {isSearching
                ? `${totalMatched.toLocaleString()} ${totalMatched === 1 ? 'memory' : 'memories'} matched`
                : `Browsing ${totalMatched.toLocaleString()} recent ${totalMatched === 1 ? 'memory' : 'memories'}`}
            </span>
            {temporalHint && (
              <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] text-cyan-300">
                Boosted: {temporalHint}
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-500">
            Local recall · {durationMs}ms
          </span>
        </div>
      )}

      {/* LOADING SKELETONS */}
      {isLoading && (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="animate-pulse rounded-2xl border border-white/[0.06] bg-[#0c131d]/70 p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="h-5 w-32 rounded bg-white/10" />
                <div className="h-4 w-20 rounded bg-white/10" />
              </div>
              <div className="mt-3 h-5 w-2/3 rounded bg-white/10" />
              <div className="mt-2 h-4 w-full rounded bg-white/[0.06]" />
              <div className="mt-1.5 h-4 w-5/6 rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
      )}

      {/* ZERO-DATA EMPTY STATE */}
      {!isLoading && !errorMessage && stats.totalRecords === 0 && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0c131d]/80 p-8 text-center sm:p-12">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-400/25 bg-cyan-500/10 text-cyan-300">
            <Brain className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-100">
            Your NEXUS memory vault is empty
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
            OmniMemory automatically indexes your existing JARVIS chats, AI Assistant sessions,
            MultiChat discussions, uploaded documents, saved items, images, and projects as you use
            NEXUS.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/jarvis')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Start in JARVIS</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/assistant')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-200 transition hover:border-violet-400/40 hover:bg-violet-500/10"
            >
              <Bot className="h-3.5 w-3.5" />
              <span>Open AI Assistant</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/settings?tab=documents')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-400/40 hover:bg-emerald-500/10"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Upload Documents</span>
            </button>
          </div>
        </div>
      )}

      {/* NO MATCHES EMPTY STATE */}
      {!isLoading && !errorMessage && stats.totalRecords > 0 && results.length === 0 && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0c131d]/80 p-8 text-center">
          <Search className="mx-auto h-8 w-8 text-slate-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-100">
            No matching memories found
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-400">
            {activeFilter !== 'all'
              ? `No results for "${query}" inside ${FILTER_TABS.find((t) => t.id === activeFilter)?.label}. Try switching back to All sources.`
              : `No stored discussions, documents, prompts, or projects matched "${query}". Try shorter keywords or refresh the index.`}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            {activeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setActiveFilter('all')}
                className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
              >
                Show All Sources ({totalAllMatched})
              </button>
            )}
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
              >
                Clear Search
              </button>
            )}
          </div>
        </div>
      )}

      {/* RESULT CARDS */}
      {!isLoading && !errorMessage && visibleResults.length > 0 && (
        <div className="space-y-3">
          {visibleResults.map((item) => {
            const style = SOURCE_STYLE[item.source];
            const SourceIcon = style.icon;
            const isExpanded = Boolean(expandedIds[item.id]);
            const canExpand = item.fullContent.length > item.snippet.length + 25;
            const showThumb = Boolean(item.thumbnailUrl && !brokenThumbIds[item.id]);

            return (
              <article
                key={item.id}
                className="group rounded-2xl border border-white/[0.08] bg-[#0c131d]/85 p-4 transition hover:border-cyan-400/30 hover:bg-[#0f1824] sm:p-5"
              >
                {/* Top Metadata Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${style.badge}`}
                    >
                      <SourceIcon className="h-3 w-3" />
                      <span>{item.sourceLabel}</span>
                    </span>
                    <span className="truncate text-xs text-slate-400 max-w-[220px] sm:max-w-[340px]">
                      {item.subSource}
                    </span>
                    {isSearching &&
                      item.matchReasons.slice(0, 2).map((reason) => (
                        <span
                          key={reason}
                          className="hidden rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:inline-block"
                        >
                          {reason}
                        </span>
                      ))}
                  </div>

                  <div className="flex items-center gap-3">
                    {isSearching && (
                      <div
                        className="flex items-center gap-1.5"
                        title={`Relevance score: ${item.relevanceScore}%`}
                      >
                        <div className="h-1.5 w-12 overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`h-full rounded-full ${style.bar}`}
                            style={{ width: `${item.relevanceScore}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-slate-300">
                          {item.relevanceScore}%
                        </span>
                      </div>
                    )}
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {formatRelativeTime(item.timestamp)}
                    </span>
                  </div>
                </div>

                {/* Body Content + Optional Image Thumbnail */}
                <div className="mt-3 flex gap-4">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-semibold leading-snug text-slate-100">
                      <HighlightedText text={item.title} terms={normalizedTerms} />
                    </h3>

                    {isExpanded ? (
                      <div className="mt-2.5 max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.07] bg-[#070d14] p-3.5 text-sm leading-relaxed text-slate-300">
                        <HighlightedText text={item.fullContent} terms={normalizedTerms} />
                      </div>
                    ) : (
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                        <HighlightedText text={item.snippet} terms={normalizedTerms} />
                      </p>
                    )}

                    {/* Tags */}
                    {item.tags.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-white/[0.06] bg-white/[0.025] px-2 py-0.5 text-[11px] text-slate-400"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {showThumb && (
                    <div className="hidden h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40 sm:block">
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        loading="lazy"
                        onError={() =>
                          setBrokenThumbIds((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                </div>

                {/* Action Footer */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAskJarvis(item)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/12 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:border-cyan-400/60 hover:bg-cyan-500/20"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                      <span>Ask JARVIS</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleAskAssistant(item)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-violet-400/30 bg-violet-500/10 px-3 py-1.5 text-xs font-medium text-violet-200 transition hover:border-violet-400/55 hover:bg-violet-500/20"
                    >
                      <Bot className="h-3.5 w-3.5 text-violet-400" />
                      <span className="hidden sm:inline">Ask Assistant</span>
                      <span className="sm:hidden">Assistant</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenOriginal(item)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/25 hover:bg-white/[0.08]"
                    >
                      <span>{item.reference.label}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
                    </button>

                    {item.reference.externalUrl && (
                      <a
                        href={item.reference.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/[0.08] px-2.5 py-1.5 text-xs text-slate-400 transition hover:border-white/20 hover:text-slate-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Source URL</span>
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {canExpand && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(item.id)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-200"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            <span>Less</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            <span>Full Preview</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleCopy(item)}
                      aria-label="Copy memory content"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-200"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          <span className="text-emerald-300">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}

          {results.length > visibleCount && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-5 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200"
              >
                Load More Memories ({results.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default RecallPage;
