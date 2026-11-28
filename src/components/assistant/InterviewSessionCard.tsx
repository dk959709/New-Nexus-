import {
  ArrowRight,
  Award,
  Briefcase,
  Check,
  Compass,
  HelpCircle,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  Sliders,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import type { InterviewSession, InterviewTrack, InterviewType } from '@/types';
import {
  DISCOVERY_QUESTION_COUNTS,
  INTERVIEW_DISCOVERY_QUICK_ACTIONS,
  INTERVIEW_JOB_QUICK_ACTIONS,
  INTERVIEW_TRACKS,
  INTERVIEW_TYPES,
  JOB_QUESTION_COUNTS,
  getInterviewTrackLabel,
  getInterviewTypeLabel,
  type InterviewQuickAction,
} from '@/lib/interview';

type InterviewSessionCardProps = {
  theme: 'minimal' | 'classic' | 'fulldark';
  session: InterviewSession | null;
  track: InterviewTrack;
  interviewType: InterviewType;
  questionCount: number;
  subjectDraft: string;
  loading?: boolean;
  onTrackChange: (value: InterviewTrack) => void;
  onInterviewTypeChange: (value: InterviewType) => void;
  onQuestionCountChange: (value: number) => void;
  onSubjectDraftChange: (value: string) => void;
  onStart: () => void;
  onQuickAction: (action: InterviewQuickAction) => void;
  onNewInterview: () => void;
  onDisable: () => void;
};

const QUICK_ICONS: Record<InterviewQuickAction, typeof ArrowRight> = {
  next: ArrowRight,
  followup: MessageSquarePlus,
  hint: HelpCircle,
  scorecard: Award,
  execute: Sparkles,
  constraint: Sliders,
};

export function InterviewSessionCard({
  theme,
  session,
  track,
  interviewType,
  questionCount,
  subjectDraft,
  loading = false,
  onTrackChange,
  onInterviewTypeChange,
  onQuestionCountChange,
  onSubjectDraftChange,
  onStart,
  onQuickAction,
  onNewInterview,
  onDisable,
}: InterviewSessionCardProps) {
  const cardClass =
    theme === 'classic'
      ? 'bg-fuchsia-950/30 border-fuchsia-500/30 text-fuchsia-100 shadow-[0_0_24px_rgba(217,70,239,0.12)]'
      : theme === 'fulldark'
      ? 'bg-[#181818] border-[#2e2e2e] text-[#e6e6e6]'
      : 'bg-zinc-900/90 border-zinc-800 text-zinc-200';

  const softText =
    theme === 'classic'
      ? 'text-fuchsia-200/75'
      : theme === 'fulldark'
      ? 'text-[#9a9a9a]'
      : 'text-zinc-400';

  const inputClass =
    theme === 'classic'
      ? 'bg-slate-950/60 border-fuchsia-500/30 text-fuchsia-50 placeholder:text-fuchsia-200/35 focus:border-fuchsia-400/70'
      : theme === 'fulldark'
      ? 'bg-[#222] border-[#3a3a3a] text-[#ececec] placeholder:text-[#6e6e6e] focus:border-fuchsia-500/60'
      : 'bg-zinc-950/60 border-zinc-700 text-zinc-100 placeholder:text-zinc-500 focus:border-fuchsia-500/60';

  const pillBase =
    'px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-all cursor-pointer active:scale-95 min-h-[34px]';

  const activePill = (isActive: boolean) =>
    isActive
      ? 'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-100 shadow-[0_0_10px_rgba(217,70,239,0.18)]'
      : theme === 'classic'
      ? 'border-fuchsia-500/15 bg-transparent text-fuchsia-200/65 hover:bg-fuchsia-950/40'
      : theme === 'fulldark'
      ? 'border-[#333] bg-[#222] text-[#a1a1aa] hover:bg-[#2a2a2a]'
      : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:bg-zinc-800/70';

  const quickButton = (isHighlight = false) =>
    isHighlight
      ? 'border-fuchsia-400/50 bg-fuchsia-500/15 text-fuchsia-200 hover:bg-fuchsia-500/25'
      : theme === 'classic'
      ? 'border-fuchsia-500/20 bg-slate-950/40 text-fuchsia-200/85 hover:border-fuchsia-400/50 hover:text-fuchsia-100'
      : theme === 'fulldark'
      ? 'border-[#333] bg-[#202020] text-[#c8c8c8] hover:border-fuchsia-500/40 hover:text-fuchsia-200'
      : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-fuchsia-500/40 hover:text-fuchsia-200';

  const countOptions = track === 'discovery' ? DISCOVERY_QUESTION_COUNTS : JOB_QUESTION_COUNTS;

  const progressPercent = session
    ? session.phase === 'summary'
      ? 100
      : Math.min(100, Math.max(12, Math.round((session.currentQuestion / session.totalQuestions) * 100)))
    : 0;

  const activeQuickActions =
    session?.track === 'discovery'
      ? INTERVIEW_DISCOVERY_QUICK_ACTIONS
      : INTERVIEW_JOB_QUICK_ACTIONS;

  const steps =
    session?.track === 'discovery'
      ? [
          { id: 'clarify', label: 'Clarify Scope', complete: true, active: false },
          {
            id: 'interviewing',
            label: `Q ${session.currentQuestion}/${session.totalQuestions}`,
            complete: session.phase === 'summary',
            active: session.phase === 'interviewing',
          },
          {
            id: 'summary',
            label: 'Summary & Execute',
            complete: false,
            active: session.phase === 'summary',
          },
        ]
      : session
      ? [
          { id: 'calibrate', label: 'Calibrated', complete: true, active: false },
          {
            id: 'interviewing',
            label: `Q ${session.currentQuestion}/${session.totalQuestions}`,
            complete: session.phase === 'summary',
            active: session.phase === 'interviewing',
          },
          {
            id: 'summary',
            label: 'Scorecard',
            complete: false,
            active: session.phase === 'summary',
          },
        ]
      : [];

  return (
    <div className={`px-3.5 py-3 rounded-xl border transition-all ${cardClass}`}>
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl grid place-items-center shrink-0 ${
              theme === 'classic'
                ? 'bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/30'
                : 'bg-zinc-800 text-fuchsia-300 border border-zinc-700'
            }`}
          >
            {session?.track === 'discovery' || (!session && track === 'discovery') ? (
              <Compass size={16} />
            ) : (
              <Briefcase size={16} />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-sm font-semibold text-zinc-100">Interview Coach</span>
              {session && (
                <>
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-fuchsia-500/15 border border-fuchsia-500/35 text-fuchsia-200">
                    {getInterviewTrackLabel(session.track)}
                  </span>
                  {session.track === 'job' && (
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-zinc-800/80 border border-zinc-700/60 text-zinc-300">
                      {getInterviewTypeLabel(session.interviewType)}
                    </span>
                  )}
                </>
              )}
            </div>
            <p className={`text-xs mt-0.5 truncate ${softText}`}>
              {session
                ? session.subject
                : 'Realistic job mock interviews, discovery Q&A, and Career Coach scorecards'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {session && (
            <button
              type="button"
              onClick={onNewInterview}
              disabled={loading}
              className={`min-h-[32px] text-xs px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1 disabled:opacity-50 ${
                theme === 'fulldark'
                  ? 'border-[#333] bg-[#222] text-[#ccc] hover:bg-[#2a2a2a]'
                  : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700'
              }`}
              title="Start a fresh interview"
            >
              <RotateCcw size={12} />
              <span className="hidden sm:inline">New</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDisable}
            className={`min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg border transition-all ${
              theme === 'fulldark'
                ? 'border-[#333] bg-[#222] text-[#ccc] hover:border-red-500/40 hover:text-red-300'
                : 'border-zinc-700/60 bg-zinc-800/80 text-zinc-300 hover:border-red-500/40 hover:text-red-300'
            }`}
            title="Disable Interview Coach mode"
            aria-label="Disable Interview Coach mode"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {session ? (
        /* Active Interview Session Controls */
        <div className="mt-3 space-y-3">
          {/* 3-Step Phase Indicator */}
          <div className="flex items-center gap-1">
            {steps.map((step, idx) => (
              <div key={step.id} className="flex items-center gap-1 flex-1 min-w-0">
                <div
                  className={`flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-all ${
                    step.active
                      ? 'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-100 shadow-[0_0_12px_rgba(217,70,239,0.18)]'
                      : step.complete
                      ? 'border-fuchsia-500/25 bg-fuchsia-500/10 text-fuchsia-300/85'
                      : theme === 'fulldark'
                      ? 'border-[#333] bg-[#1e1e1e] text-[#8f8f8f]'
                      : theme === 'classic'
                      ? 'border-fuchsia-500/10 bg-slate-950/30 text-fuchsia-200/50'
                      : 'border-zinc-800 bg-zinc-900/60 text-zinc-500'
                  }`}
                >
                  {step.complete && <Check size={11} className="shrink-0" />}
                  <span className="truncate">{step.label}</span>
                </div>
                {idx < steps.length - 1 && (
                  <span
                    className={`w-3 h-px shrink-0 ${
                      step.complete ? 'bg-fuchsia-400/60' : 'bg-zinc-700/60'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>

          {/* Progress Bar */}
          <div
            className={`h-1.5 rounded-full overflow-hidden ${
              theme === 'fulldark' ? 'bg-[#2a2a2a]' : 'bg-zinc-800'
            }`}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-pink-400 transition-all duration-500"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* One-Tap Quick Actions */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {activeQuickActions.map((action) => {
              const Icon = QUICK_ICONS[action.id];
              const isPrimaryFinish =
                action.id === 'scorecard' || action.id === 'execute';
              return (
                <button
                  key={action.id}
                  type="button"
                  disabled={loading}
                  onClick={() => onQuickAction(action.id)}
                  className={`${pillBase} shrink-0 inline-flex items-center gap-1.5 border disabled:opacity-50 ${quickButton(
                    isPrimaryFinish,
                  )}`}
                >
                  <Icon size={12} />
                  <span>{action.label}</span>
                </button>
              );
            })}
          </div>

          <p className={`text-[11px] font-mono flex items-center gap-1.5 ${softText}`}>
            <Target size={11} className="shrink-0" />
            <span>
              {session.track === 'job'
                ? 'One question at a time · say "end interview" anytime for your Career Coach scorecard'
                : 'Clarifying questions first · summarize & execute once all details are locked'}
            </span>
          </p>
        </div>
      ) : (
        /* Setup / Calibration View */
        <div className="mt-3 space-y-3">
          {/* Mode A vs Mode B Selector */}
          <div className="grid grid-cols-2 gap-2">
            {INTERVIEW_TRACKS.map((item) => {
              const isSelected = track === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    onTrackChange(item.id);
                    if (item.id === 'discovery' && questionCount > 5) {
                      onQuestionCountChange(4);
                    } else if (item.id === 'job' && questionCount === 4) {
                      onQuestionCountChange(5);
                    }
                  }}
                  title={item.hint}
                  className={`px-3 py-2 rounded-xl border text-left transition-all cursor-pointer active:scale-[0.98] ${activePill(
                    isSelected,
                  )}`}
                >
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    {item.id === 'job' ? <Briefcase size={13} /> : <Compass size={13} />}
                    <span className="truncate">{item.shortLabel}</span>
                  </div>
                  <div className={`text-[11px] mt-0.5 line-clamp-1 ${softText}`}>
                    {item.id === 'job' ? 'Role practice + scorecard' : 'Clarify task → execute'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Subject Input */}
          <div>
            <label className={`text-[11px] font-mono uppercase tracking-wider ${softText}`}>
              {track === 'job'
                ? 'Target Role & Seniority'
                : 'What task or creative goal should I interview you on?'}
            </label>
            <input
              type="text"
              value={subjectDraft}
              onChange={(event) => onSubjectDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  onStart();
                }
              }}
              placeholder={
                track === 'job'
                  ? 'e.g. Senior Frontend Developer, Product Manager, Data Analyst...'
                  : 'e.g. Build a landing page, design a cyberpunk poster, write a pitch...'
              }
              className={`mt-1.5 w-full rounded-lg border px-3 py-2 text-base sm:text-xs outline-none transition-colors ${inputClass}`}
              aria-label={track === 'job' ? 'Target role and seniority' : 'Discovery task goal'}
            />
          </div>

          {/* Mode A Interview Type Pills */}
          {track === 'job' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`text-[11px] font-mono uppercase tracking-wider mr-1 ${softText}`}>
                Type
              </span>
              {INTERVIEW_TYPES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={interviewType === item.id}
                  onClick={() => onInterviewTypeChange(item.id)}
                  className={`${pillBase} ${activePill(interviewType === item.id)}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {/* Question Count Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`text-[11px] font-mono uppercase tracking-wider mr-1 ${softText}`}>
              Questions
            </span>
            {countOptions.map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={questionCount === count}
                onClick={() => onQuestionCountChange(count)}
                className={`${pillBase} ${activePill(questionCount === count)}`}
              >
                {count} Qs
              </button>
            ))}
          </div>

          {/* Start CTA */}
          <button
            type="button"
            disabled={loading || !subjectDraft.trim()}
            onClick={onStart}
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-fuchsia-400/50 bg-gradient-to-r from-fuchsia-500 to-pink-500 text-white text-xs sm:text-sm font-semibold transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {loading ? (
              <Loader2 size={15} className="animate-spin" />
            ) : track === 'job' ? (
              <Briefcase size={15} />
            ) : (
              <Compass size={15} />
            )}
            <span>
              {loading
                ? 'Starting interview...'
                : track === 'job'
                ? 'Start Mock Interview'
                : 'Start Discovery Interview'}
            </span>
            {!loading && <ArrowRight size={15} />}
          </button>

          <p className={`text-[11px] text-center ${softText}`}>
            Tip: You can also type directly in chat (e.g. &ldquo;Interview me for a Senior PM role&rdquo;) and I&apos;ll calibrate automatically.
          </p>
        </div>
      )}
    </div>
  );
}
