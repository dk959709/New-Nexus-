import React, { useState } from 'react';
import { FileText, ChevronDown, ChevronUp } from 'lucide-react';
import type { DocumentCitation } from '@/lib/assistantGrounding';

interface DocumentCitationsPanelProps {
  citations: DocumentCitation[];
  theme: 'minimal' | 'classic' | 'fulldark';
}

export const DocumentCitationsPanel: React.FC<DocumentCitationsPanelProps> = ({
  citations,
  theme,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (!citations || citations.length === 0) return null;

  const uniqueDocs = Array.from(new Set(citations.map((c) => c.docName)));

  const panelClass =
    theme === 'classic'
      ? 'border-amber-500/25 bg-slate-950/70'
      : theme === 'fulldark'
      ? 'border-[#2a2a2a] bg-[#141414]'
      : 'border-zinc-800/80 bg-zinc-900/60';

  const rowClass =
    theme === 'classic'
      ? 'border-amber-500/15 bg-slate-900/60'
      : theme === 'fulldark'
      ? 'border-[#242424] bg-[#1a1a1a]'
      : 'border-zinc-800/70 bg-zinc-950/50';

  return (
    <div className={`my-2 rounded-xl border text-xs overflow-hidden ${panelClass}`}>
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <FileText size={13} className="text-amber-400 shrink-0" />
          <span className="font-medium text-zinc-200 whitespace-nowrap">
            Document Library
          </span>
          <span className="text-zinc-500" aria-hidden="true">·</span>
          <span className="text-zinc-400 truncate tabular-nums">
            {citations.length} excerpt{citations.length === 1 ? '' : 's'} from {uniqueDocs.join(', ')}
          </span>
        </div>
        <span className="text-zinc-400 shrink-0">
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>

      {expanded && (
        <div className="px-2.5 pb-2.5 pt-1 space-y-1.5 border-t border-white/5">
          {citations.map((c) => (
            <div
              key={`${c.docId}-${c.chunkIndex}-${c.index}`}
              className={`p-2.5 rounded-lg border ${rowClass}`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono font-semibold text-amber-300 shrink-0 tabular-nums">
                    [Doc {c.index}]
                  </span>
                  <span className="font-medium text-zinc-200 truncate">
                    {c.docName}
                  </span>
                  <span className="text-zinc-500 shrink-0" aria-hidden="true">·</span>
                  <span className="text-zinc-400 font-mono shrink-0 tabular-nums">
                    Excerpt #{c.chunkIndex + 1}
                  </span>
                </div>
                {c.score > 0 && (
                  <span className="text-[10.5px] font-mono text-zinc-400 shrink-0 tabular-nums">
                    {Math.round(c.score * 100)}% match
                  </span>
                )}
              </div>
              <p className="text-[11.5px] leading-relaxed text-zinc-300/90 m-0 break-words">
                {c.snippet}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
