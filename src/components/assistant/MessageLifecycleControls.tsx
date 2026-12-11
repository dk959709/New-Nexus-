import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  BookPlus,
  Check,
  ChevronDown,
  Code2,
  Copy,
  GitBranch,
  Globe,
  Languages,
  List,
  Loader2,
  Minimize2,
  MoreHorizontal,
  Pencil,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';

export type AssistantTheme = 'minimal' | 'classic' | 'fulldark';

export type QuickTransformKind = 'shorter' | 'bullets' | 'eli5' | 'translate';

export type RegenerateSpecialistTarget =
  | 'current'
  | 'general'
  | 'search'
  | 'coder'
  | 'scholar'
  | 'deepResearch';

export interface RegenerateOverride {
  providerId?: string;
  modelId?: string;
  specialist?: RegenerateSpecialistTarget;
  label?: string;
}

export interface ModelChoiceOption {
  providerId: string;
  providerName: string;
  modelId: string;
  modelName: string;
  isActive?: boolean;
}

const QUICK_TRANSLATE_LANGUAGES = [
  'Spanish',
  'French',
  'German',
  'Hindi',
  'Tamil',
  'Japanese',
  'Arabic',
  'Chinese',
];

function getPopoverSurface(theme: AssistantTheme): string {
  if (theme === 'classic') {
    return 'bg-slate-900/95 border-cyan-500/35 text-slate-100 shadow-[0_12px_32px_rgba(0,0,0,0.55)]';
  }
  if (theme === 'fulldark') {
    return 'bg-[#171717] border-[#303030] text-[#ececec] shadow-2xl';
  }
  return 'bg-zinc-900/95 border-zinc-700/80 text-zinc-100 shadow-2xl';
}

function getActionBtnHover(theme: AssistantTheme): string {
  return theme === 'fulldark'
    ? 'hover:text-white hover:bg-[#282828]'
    : 'hover:text-zinc-100 hover:bg-zinc-800';
}

// ============================================================================
// Inline User Message Editor (Edit & Resend)
// ============================================================================

export interface InlineUserMessageEditorProps {
  initialText: string;
  theme: AssistantTheme;
  disabled?: boolean;
  onCancel: () => void;
  onSaveAndResend: (newText: string) => void;
}

export const InlineUserMessageEditor: React.FC<InlineUserMessageEditorProps> = ({
  initialText,
  theme,
  disabled = false,
  onCancel,
  onSaveAndResend,
}) => {
  const [draft, setDraft] = useState(initialText);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 220)}px`;
  };

  const handleSubmit = () => {
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    onSaveAndResend(trimmed);
  };

  return (
    <div
      className={`w-full max-w-[92%] sm:max-w-[85%] rounded-2xl border p-3 space-y-2.5 ${
        theme === 'classic'
          ? 'bg-slate-900/95 border-cyan-500/45'
          : theme === 'fulldark'
          ? 'bg-[#1c1c1c] border-[#383838]'
          : 'bg-zinc-900 border-zinc-700'
      }`}
    >
      <textarea
        ref={textareaRef}
        value={draft}
        onChange={handleChange}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
            return;
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
            e.preventDefault();
            handleSubmit();
          }
        }}
        rows={2}
        disabled={disabled}
        aria-label="Edit prompt"
        className={`w-full bg-transparent text-sm leading-relaxed resize-none outline-none px-1 py-0.5 min-h-[52px] max-h-[220px] ${
          theme === 'fulldark' ? 'text-[#ececec]' : 'text-zinc-100'
        }`}
      />
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
        <span className="text-[11px] text-zinc-400">
          Re-runs from this turn and removes replies below
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] sm:min-h-[30px] px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!draft.trim() || disabled}
            onClick={handleSubmit}
            className={`min-h-[38px] sm:min-h-[30px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 ${
              theme === 'classic'
                ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                : theme === 'fulldark'
                ? 'bg-white text-black hover:bg-neutral-200'
                : 'bg-cyan-500 text-zinc-950 hover:bg-cyan-400'
            }`}
          >
            Save &amp; Resend
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// User Message Action Toolbar (Edit & Resend, Copy, Delete)
// ============================================================================

export interface UserMessageActionsBarProps {
  theme: AssistantTheme;
  copied: boolean;
  disabled?: boolean;
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
}

export const UserMessageActionsBar: React.FC<UserMessageActionsBarProps> = ({
  theme,
  copied,
  disabled = false,
  onEdit,
  onCopy,
  onDelete,
}) => {
  const hoverCls = getActionBtnHover(theme);
  return (
    <div
      className={`flex items-center gap-1 opacity-90 sm:opacity-70 sm:group-hover/user:opacity-100 transition-opacity text-xs ${
        theme === 'fulldark' ? 'text-[#888]' : 'text-zinc-400'
      }`}
    >
      <button
        type="button"
        onClick={onEdit}
        disabled={disabled}
        className={`min-h-[36px] min-w-[36px] sm:min-h-[26px] sm:min-w-[26px] px-2 sm:px-1.5 rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 ${hoverCls}`}
        title="Edit and resend prompt"
        aria-label="Edit and resend prompt"
      >
        <Pencil size={12.5} />
        <span className="text-[11px] sm:hidden">Edit</span>
      </button>

      <button
        type="button"
        onClick={onCopy}
        className={`min-h-[36px] min-w-[36px] sm:min-h-[26px] sm:min-w-[26px] p-1.5 rounded-lg transition-colors flex items-center justify-center cursor-pointer ${hoverCls}`}
        title="Copy prompt"
        aria-label="Copy prompt"
      >
        {copied ? <Check size={12.5} className="text-emerald-400" /> : <Copy size={12.5} />}
      </button>

      <button
        type="button"
        onClick={onDelete}
        className="min-h-[36px] min-w-[36px] sm:min-h-[26px] sm:min-w-[26px] p-1.5 rounded-lg transition-colors flex items-center justify-center cursor-pointer hover:text-red-400 hover:bg-red-500/10"
        title="Delete prompt"
        aria-label="Delete prompt"
      >
        <Trash2 size={12.5} />
      </button>
    </div>
  );
};

// ============================================================================
// Assistant Reply Lifecycle Toolbar (Desktop Inline + Mobile Overflow Sheet)
// ============================================================================

export interface AssistantReplyActionsBarProps {
  theme: AssistantTheme;
  loading: boolean;
  canRegenerate: boolean;
  copied: boolean;
  edgeTtsLoading: boolean;
  edgeTtsPlaying: boolean;
  browserSpeaking: boolean;
  telegramState: 'idle' | 'sending' | 'sent' | 'error';
  docSaveState: 'idle' | 'saving' | 'saved' | 'error';
  transforming: boolean;
  transformLabel?: string;
  hasOriginalContent?: boolean;
  modelOptions: ModelChoiceOption[];
  onCopy: () => void;
  onRegenerate: (override?: RegenerateOverride) => void;
  onQuickTransform: (kind: QuickTransformKind, targetLanguage?: string) => void;
  onRestoreOriginal: () => void;
  onForkChat: () => void;
  onSaveToDocLibrary: () => void;
  onEdgeTtsSpeak: () => void;
  onBrowserSpeak: () => void;
  onOpenCanvas: () => void;
  onSendToTelegram: () => void;
  onDelete: () => void;
}

export const AssistantReplyActionsBar: React.FC<AssistantReplyActionsBarProps> = ({
  theme,
  loading,
  canRegenerate,
  copied,
  edgeTtsLoading,
  edgeTtsPlaying,
  browserSpeaking,
  telegramState,
  docSaveState,
  transforming,
  transformLabel,
  hasOriginalContent,
  modelOptions,
  onCopy,
  onRegenerate,
  onQuickTransform,
  onRestoreOriginal,
  onForkChat,
  onSaveToDocLibrary,
  onEdgeTtsSpeak,
  onBrowserSpeak,
  onOpenCanvas,
  onSendToTelegram,
  onDelete,
}) => {
  const [openMenu, setOpenMenu] = useState<'none' | 'regen' | 'transform' | 'more'>('none');
  const [showTranslateInput, setShowTranslateInput] = useState(false);
  const [customLanguage, setCustomLanguage] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (openMenu === 'none') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenMenu('none');
        setShowTranslateInput(false);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      setOpenMenu('none');
      setShowTranslateInput(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [openMenu]);

  const hoverCls = getActionBtnHover(theme);
  const surfaceCls = getPopoverSurface(theme);

  const runRegen = (override?: RegenerateOverride) => {
    setOpenMenu('none');
    onRegenerate(override);
  };

  const runTransform = (kind: QuickTransformKind, lang?: string) => {
    setOpenMenu('none');
    setShowTranslateInput(false);
    setCustomLanguage('');
    onQuickTransform(kind, lang);
  };

  const specialistChoices: Array<{
    id: RegenerateSpecialistTarget;
    label: string;
    detail: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'search',
      label: 'Web Search',
      detail: 'Retry with live web sources',
      icon: <Globe size={13} className="text-cyan-400" />,
    },
    {
      id: 'coder',
      label: 'Coder + Canvas',
      detail: 'Retry with production code pipeline',
      icon: <Code2 size={13} className="text-emerald-400" />,
    },
    {
      id: 'scholar',
      label: 'Scholar',
      detail: 'Retry with academic paper citations',
      icon: <BookOpen size={13} className="text-amber-400" />,
    },
    {
      id: 'deepResearch',
      label: 'Deep Research',
      detail: 'Multi-agent research & fact-check',
      icon: <Sparkles size={13} className="text-teal-400" />,
    },
    {
      id: 'general',
      label: 'Direct (No Web Search)',
      detail: 'Fast direct model response',
      icon: <RefreshCw size={13} className="text-zinc-300" />,
    },
  ];

  const renderRegenerateMenuContent = () => (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => runRegen({ specialist: 'current', label: 'Regenerated' })}
        className={`w-full min-h-[42px] sm:min-h-[34px] px-2.5 py-2 rounded-xl text-left flex items-center gap-2.5 text-xs font-medium transition-colors cursor-pointer ${hoverCls}`}
      >
        <RefreshCw size={13.5} className="text-cyan-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-zinc-100">Regenerate reply</div>
          <div className="text-[11px] text-zinc-400">Re-run with current model &amp; mode</div>
        </div>
      </button>

      <div className="pt-1 border-t border-white/10">
        <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-400">
          Try another specialist
        </div>
        {specialistChoices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            onClick={() => runRegen({ specialist: choice.id, label: choice.label })}
            className={`w-full min-h-[40px] sm:min-h-[32px] px-2.5 py-1.5 rounded-xl text-left flex items-center gap-2.5 text-xs transition-colors cursor-pointer ${hoverCls}`}
          >
            <span className="shrink-0">{choice.icon}</span>
            <div className="min-w-0 flex-1">
              <div className="text-zinc-100 font-medium truncate">{choice.label}</div>
              <div className="text-[10.5px] text-zinc-400 truncate">{choice.detail}</div>
            </div>
          </button>
        ))}
      </div>

      {modelOptions.length > 0 && (
        <div className="pt-1 border-t border-white/10">
          <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-400">
            Retry with configured model
          </div>
          <div className="max-h-44 overflow-y-auto space-y-0.5 pr-0.5">
            {modelOptions.map((opt) => (
              <button
                key={`${opt.providerId}::${opt.modelId}`}
                type="button"
                onClick={() =>
                  runRegen({
                    providerId: opt.providerId,
                    modelId: opt.modelId,
                    specialist: 'current',
                    label: opt.modelName,
                  })
                }
                className={`w-full min-h-[40px] sm:min-h-[32px] px-2.5 py-1.5 rounded-xl text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${hoverCls}`}
              >
                <div className="min-w-0">
                  <div className="text-zinc-100 font-medium truncate">{opt.modelName}</div>
                  <div className="text-[10.5px] text-zinc-400 truncate">{opt.providerName}</div>
                </div>
                {opt.isActive && (
                  <span className="text-[10.5px] font-medium text-cyan-400 shrink-0">Active</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const renderTransformMenuContent = () => (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => runTransform('shorter')}
        className={`w-full min-h-[42px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl text-left flex items-center gap-2.5 text-xs transition-colors cursor-pointer ${hoverCls}`}
      >
        <Minimize2 size={13.5} className="text-cyan-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-zinc-100 font-medium">Shorter</div>
          <div className="text-[10.5px] text-zinc-400">Tighten to the core essentials</div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => runTransform('bullets')}
        className={`w-full min-h-[42px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl text-left flex items-center gap-2.5 text-xs transition-colors cursor-pointer ${hoverCls}`}
      >
        <List size={13.5} className="text-emerald-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-zinc-100 font-medium">Bullet Points</div>
          <div className="text-[10.5px] text-zinc-400">Restructure into scannable takeaways</div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => runTransform('eli5')}
        className={`w-full min-h-[42px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl text-left flex items-center gap-2.5 text-xs transition-colors cursor-pointer ${hoverCls}`}
      >
        <Sparkles size={13.5} className="text-amber-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-zinc-100 font-medium">Explain Simply (ELI5)</div>
          <div className="text-[10.5px] text-zinc-400">Plain language with a simple analogy</div>
        </div>
      </button>

      <div className="pt-1 border-t border-white/10">
        <button
          type="button"
          onClick={() => setShowTranslateInput((prev) => !prev)}
          className={`w-full min-h-[42px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${hoverCls}`}
        >
          <span className="flex items-center gap-2.5">
            <Languages size={13.5} className="text-violet-400 shrink-0" />
            <span className="text-zinc-100 font-medium">Translate</span>
          </span>
          <ChevronDown
            size={13}
            className={`text-zinc-400 transition-transform ${showTranslateInput ? 'rotate-180' : ''}`}
          />
        </button>

        {showTranslateInput && (
          <div className="px-2 pt-1.5 pb-1 space-y-2">
            <div className="grid grid-cols-2 gap-1">
              {QUICK_TRANSLATE_LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => runTransform('translate', lang)}
                  className={`min-h-[36px] sm:min-h-[28px] px-2 py-1 rounded-lg text-left text-xs text-zinc-200 transition-colors cursor-pointer ${hoverCls}`}
                >
                  {lang}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customLanguage}
                onChange={(e) => setCustomLanguage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customLanguage.trim()) {
                    e.preventDefault();
                    runTransform('translate', customLanguage.trim());
                  }
                }}
                placeholder="Other language..."
                aria-label="Target language"
                className="flex-1 min-w-0 bg-zinc-950/70 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-cyan-500/60"
              />
              <button
                type="button"
                disabled={!customLanguage.trim()}
                onClick={() => runTransform('translate', customLanguage.trim())}
                className="min-h-[34px] sm:min-h-[28px] px-2.5 rounded-lg bg-cyan-500 text-zinc-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-40 cursor-pointer"
              >
                Go
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div ref={containerRef} className="relative pt-1 space-y-1.5">
      {/* Subtle reversible transform banner (no pill clutter) */}
      {transformLabel && hasOriginalContent && (
        <div className="flex items-center gap-2 text-[11.5px] text-zinc-400">
          <span className="text-cyan-300 font-medium">Transformed · {transformLabel}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onRestoreOriginal}
            className="inline-flex items-center gap-1 text-zinc-300 hover:text-white underline underline-offset-2 cursor-pointer"
          >
            <RotateCcw size={11} />
            <span>Restore original</span>
          </button>
        </div>
      )}

      {/* Main Action Toolbar */}
      <div
        className={`flex items-center gap-1 sm:gap-1.5 opacity-95 sm:opacity-75 sm:group-hover:opacity-100 transition-opacity flex-wrap ${
          theme === 'fulldark' ? 'text-[#888]' : 'text-zinc-400'
        }`}
      >
        {/* Copy */}
        <button
          type="button"
          onClick={onCopy}
          className={`min-h-[38px] min-w-[38px] sm:min-h-[28px] sm:min-w-[28px] px-2 sm:px-1.5 rounded-lg transition-colors flex items-center justify-center gap-1 text-xs cursor-pointer ${hoverCls}`}
          title="Copy response"
          aria-label="Copy response"
        >
          {copied ? (
            <>
              <Check size={13.5} className="text-emerald-400" />
              <span className="text-[11px] text-emerald-400 font-medium">Copied</span>
            </>
          ) : (
            <Copy size={13.5} />
          )}
        </button>

        {/* Regenerate / Retry with Model or Specialist */}
        {canRegenerate && (
          <div className="relative">
            <button
              type="button"
              disabled={loading || transforming}
              onClick={() => setOpenMenu((prev) => (prev === 'regen' ? 'none' : 'regen'))}
              className={`min-h-[38px] sm:min-h-[28px] px-2 sm:px-1.5 rounded-lg transition-colors flex items-center gap-1 text-xs cursor-pointer disabled:opacity-40 ${
                openMenu === 'regen' ? 'bg-zinc-800 text-zinc-100' : hoverCls
              }`}
              title="Regenerate or switch model/specialist"
              aria-label="Regenerate reply"
              aria-expanded={openMenu === 'regen'}
            >
              <RefreshCw size={13} />
              <ChevronDown size={11} className="opacity-70" />
            </button>

            {/* Desktop Regenerate Popover */}
            {openMenu === 'regen' && (
              <div
                className={`hidden sm:block absolute left-0 bottom-full mb-2 w-72 rounded-2xl border p-2 z-50 backdrop-blur-xl ${surfaceCls}`}
              >
                {renderRegenerateMenuContent()}
              </div>
            )}
          </div>
        )}

        {/* Quick Transform */}
        <div className="relative">
          <button
            type="button"
            disabled={loading || transforming}
            onClick={() => {
              setShowTranslateInput(false);
              setOpenMenu((prev) => (prev === 'transform' ? 'none' : 'transform'));
            }}
            className={`min-h-[38px] sm:min-h-[28px] px-2 sm:px-1.5 rounded-lg transition-colors flex items-center gap-1 text-xs cursor-pointer disabled:opacity-45 ${
              openMenu === 'transform' ? 'bg-zinc-800 text-zinc-100' : hoverCls
            }`}
            title="Quick transform (Shorter, Bullets, ELI5, Translate)"
            aria-label="Quick transform reply"
            aria-expanded={openMenu === 'transform'}
          >
            {transforming ? (
              <>
                <Loader2 size={13} className="animate-spin text-cyan-400" />
                <span className="text-[11px] text-cyan-300">Rewriting…</span>
              </>
            ) : (
              <>
                <Wand2 size={13} />
                <span className="text-[11px] hidden md:inline">Transform</span>
              </>
            )}
          </button>

          {/* Desktop Transform Popover */}
          {openMenu === 'transform' && (
            <div
              className={`hidden sm:block absolute left-0 bottom-full mb-2 w-64 rounded-2xl border p-2 z-50 backdrop-blur-xl ${surfaceCls}`}
            >
              {renderTransformMenuContent()}
            </div>
          )}
        </div>

        {/* Edge TTS Neural Voice */}
        <button
          type="button"
          onClick={onEdgeTtsSpeak}
          disabled={edgeTtsLoading}
          className={`min-h-[38px] min-w-[38px] sm:min-h-[28px] sm:min-w-[28px] p-1.5 rounded-lg transition-colors flex items-center justify-center gap-1 text-xs cursor-pointer ${
            edgeTtsPlaying ? 'text-purple-400 bg-purple-500/15' : hoverCls
          }`}
          title={
            edgeTtsLoading
              ? 'Synthesizing Edge TTS Neural voice...'
              : edgeTtsPlaying
              ? 'Stop Edge TTS playback'
              : 'Play Neural Voice (Edge TTS)'
          }
          aria-label={edgeTtsPlaying ? 'Stop Edge TTS' : 'Play Edge TTS'}
        >
          {edgeTtsLoading ? (
            <Loader2 size={13.5} className="animate-spin text-purple-400" />
          ) : (
            <Radio size={13.5} className={edgeTtsPlaying ? 'animate-pulse text-purple-400' : ''} />
          )}
        </button>

        {/* Desktop-only Secondary Actions (kept in clean Mobile Overflow Sheet on < 640px) */}
        <button
          type="button"
          onClick={onBrowserSpeak}
          className={`hidden sm:inline-flex min-h-[28px] min-w-[28px] p-1.5 rounded-lg transition-colors items-center justify-center cursor-pointer ${
            browserSpeaking ? 'text-cyan-400 bg-cyan-500/10' : hoverCls
          }`}
          title={browserSpeaking ? 'Stop voice' : 'Read aloud (Browser)'}
          aria-label={browserSpeaking ? 'Stop browser voice' : 'Read aloud with browser voice'}
        >
          {browserSpeaking ? <VolumeX size={13.5} /> : <Volume2 size={13.5} />}
        </button>

        <button
          type="button"
          onClick={onOpenCanvas}
          className={`hidden sm:inline-flex min-h-[28px] min-w-[28px] p-1.5 rounded-lg transition-colors items-center justify-center cursor-pointer ${hoverCls} hover:text-cyan-300`}
          title="Open in Live AI Canvas Studio"
          aria-label="Open in Live AI Canvas Studio"
        >
          <Code2 size={13.5} />
        </button>

        <button
          type="button"
          onClick={onSaveToDocLibrary}
          disabled={docSaveState === 'saving'}
          className={`hidden sm:inline-flex min-h-[28px] px-2 py-1 rounded-lg transition-colors items-center gap-1 text-xs cursor-pointer disabled:opacity-60 ${
            docSaveState === 'saved'
              ? 'text-emerald-400 bg-emerald-500/10'
              : docSaveState === 'error'
              ? 'text-amber-400 bg-amber-500/10'
              : `${hoverCls} hover:text-amber-300`
          }`}
          title="Save this reply to Document Library so you can ground future chats with @doc"
          aria-label="Save reply to Document Library"
        >
          {docSaveState === 'saving' ? (
            <>
              <Loader2 size={13} className="animate-spin text-amber-400" />
              <span className="text-[11px] text-amber-300">Saving…</span>
            </>
          ) : docSaveState === 'saved' ? (
            <>
              <Check size={13} className="text-emerald-400" />
              <span className="text-[11px] text-emerald-400 font-medium">Saved @doc</span>
            </>
          ) : (
            <>
              <BookPlus size={13} />
              <span className="text-[11px] hidden lg:inline">Save @doc</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onForkChat}
          disabled={loading}
          className={`hidden sm:inline-flex min-h-[28px] px-1.5 py-1 rounded-lg transition-colors items-center gap-1 text-xs cursor-pointer disabled:opacity-40 ${hoverCls} hover:text-cyan-300`}
          title="Fork chat from this turn into a new saved session"
          aria-label="Fork chat from here"
        >
          <GitBranch size={13} />
          <span className="text-[11px] hidden lg:inline">Fork</span>
        </button>

        <button
          type="button"
          onClick={onSendToTelegram}
          disabled={telegramState === 'sending'}
          className={`hidden sm:inline-flex min-h-[28px] px-2 py-1 rounded-lg transition-colors items-center gap-1 text-xs cursor-pointer disabled:opacity-60 ${
            telegramState === 'sent'
              ? 'text-emerald-400 bg-emerald-500/10'
              : telegramState === 'error'
              ? 'text-amber-400 bg-amber-500/10'
              : `${hoverCls} hover:text-sky-300`
          }`}
          title="Send this answer to your connected Telegram bot"
          aria-label="Send to Telegram"
        >
          {telegramState === 'sending' ? (
            <>
              <Loader2 size={13} className="animate-spin text-sky-400" />
              <span className="text-[11px] font-medium text-sky-300">Sending…</span>
            </>
          ) : telegramState === 'sent' ? (
            <>
              <Check size={13} className="text-emerald-400" />
              <span className="text-[11px] font-medium text-emerald-400">Sent</span>
            </>
          ) : telegramState === 'error' ? (
            <>
              <AlertCircle size={13} className="text-amber-400" />
              <span className="text-[11px] font-medium text-amber-400">Retry</span>
            </>
          ) : (
            <>
              <Send size={12.5} />
              <span className="text-[11px] hidden lg:inline">Telegram</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onDelete}
          className="hidden sm:inline-flex min-h-[28px] min-w-[28px] p-1.5 rounded-lg transition-colors items-center justify-center cursor-pointer hover:text-red-400 hover:bg-red-500/10"
          title="Delete this answer"
          aria-label="Delete answer"
        >
          <Trash2 size={13} />
        </button>

        {/* Mobile Overflow Sheet Trigger (< 640px) */}
        <button
          type="button"
          onClick={() => setOpenMenu((prev) => (prev === 'more' ? 'none' : 'more'))}
          className={`sm:hidden min-h-[38px] min-w-[38px] px-2 rounded-lg transition-colors flex items-center justify-center gap-1 text-xs cursor-pointer ${
            openMenu === 'more' ? 'bg-zinc-800 text-zinc-100' : hoverCls
          }`}
          title="More actions"
          aria-label="More reply actions"
          aria-expanded={openMenu === 'more'}
        >
          <MoreHorizontal size={15} />
        </button>
      </div>

      {/* Mobile Bottom Sheets for Regenerate, Transform, and More Actions (< 640px) */}
      {openMenu !== 'none' && (
        <div className="sm:hidden fixed inset-0 z-[120] flex flex-col justify-end bg-black/60 backdrop-blur-xs">
          <div
            className="flex-1"
            onClick={() => {
              setOpenMenu('none');
              setShowTranslateInput(false);
            }}
          />
          <div
            className={`rounded-t-2xl border-t px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] max-h-[75vh] overflow-y-auto ${surfaceCls}`}
          >
            <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-white/10">
              <span className="text-sm font-semibold text-zinc-100">
                {openMenu === 'regen'
                  ? 'Regenerate Reply'
                  : openMenu === 'transform'
                  ? 'Quick Transform'
                  : 'Reply Actions'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu('none');
                  setShowTranslateInput(false);
                }}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                aria-label="Close menu"
              >
                <X size={16} />
              </button>
            </div>

            {openMenu === 'regen' && renderRegenerateMenuContent()}
            {openMenu === 'transform' && renderTransformMenuContent()}

            {openMenu === 'more' && (
              <div className="space-y-1">
                <button
                  type="button"
                  disabled={docSaveState === 'saving'}
                  onClick={() => {
                    setOpenMenu('none');
                    onSaveToDocLibrary();
                  }}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-3 text-sm text-zinc-100 transition-colors cursor-pointer ${hoverCls}`}
                >
                  {docSaveState === 'saving' ? (
                    <Loader2 size={16} className="animate-spin text-amber-400 shrink-0" />
                  ) : docSaveState === 'saved' ? (
                    <Check size={16} className="text-emerald-400 shrink-0" />
                  ) : (
                    <BookPlus size={16} className="text-amber-400 shrink-0" />
                  )}
                  <span className="flex-1 text-left">
                    {docSaveState === 'saved'
                      ? 'Saved to Document Library (@doc)'
                      : 'Save to Document Library (@doc)'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setOpenMenu('none');
                    onForkChat();
                  }}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-3 text-sm text-zinc-100 transition-colors cursor-pointer disabled:opacity-45 ${hoverCls}`}
                >
                  <GitBranch size={16} className="text-cyan-400 shrink-0" />
                  <span className="flex-1 text-left">Fork chat from here</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('none');
                    onOpenCanvas();
                  }}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-3 text-sm text-zinc-100 transition-colors cursor-pointer ${hoverCls}`}
                >
                  <Code2 size={16} className="text-emerald-400 shrink-0" />
                  <span className="flex-1 text-left">Open in Live AI Canvas Studio</span>
                </button>

                <button
                  type="button"
                  disabled={telegramState === 'sending'}
                  onClick={() => {
                    setOpenMenu('none');
                    onSendToTelegram();
                  }}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-3 text-sm text-zinc-100 transition-colors cursor-pointer ${hoverCls}`}
                >
                  {telegramState === 'sending' ? (
                    <Loader2 size={16} className="animate-spin text-sky-400 shrink-0" />
                  ) : telegramState === 'sent' ? (
                    <Check size={16} className="text-emerald-400 shrink-0" />
                  ) : (
                    <Send size={15} className="text-sky-400 shrink-0" />
                  )}
                  <span className="flex-1 text-left">
                    {telegramState === 'sent' ? 'Sent to Telegram' : 'Send to Telegram'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('none');
                    onBrowserSpeak();
                  }}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-3 text-sm text-zinc-100 transition-colors cursor-pointer ${hoverCls}`}
                >
                  {browserSpeaking ? (
                    <VolumeX size={16} className="text-cyan-400 shrink-0" />
                  ) : (
                    <Volume2 size={16} className="text-zinc-300 shrink-0" />
                  )}
                  <span className="flex-1 text-left">
                    {browserSpeaking ? 'Stop browser voice' : 'Read aloud (Browser)'}
                  </span>
                </button>

                <div className="pt-1 mt-1 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu('none');
                      onDelete();
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-3 text-sm text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 size={16} className="shrink-0" />
                    <span className="flex-1 text-left">Delete reply</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
