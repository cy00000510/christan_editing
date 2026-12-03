'use client';

import { useMemo } from 'react';
import type { Suggestion } from '@/types';

interface EditorPanelProps {
  text: string;
  suggestions: Suggestion[];
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
}

interface TextSegment {
  text: string;
  suggestion?: Suggestion;
}

export default function EditorPanel({ text, suggestions, onAccept }: EditorPanelProps) {
  const segments = useMemo(() => {
    const activeSuggestions = suggestions.filter((s) => s.status !== 'rejected');
    const sorted = [...activeSuggestions].sort((a, b) => a.start - b.start);

    const segs: TextSegment[] = [];
    let cursor = 0;

    for (const s of sorted) {
      if (s.start > cursor) {
        segs.push({ text: text.slice(cursor, s.start) });
      }
      segs.push({
        text: s.status === 'accepted' ? s.corrected : s.original,
        suggestion: s,
      });
      cursor = s.end;
    }

    if (cursor < text.length) {
      segs.push({ text: text.slice(cursor) });
    }

    return segs;
  }, [text, suggestions]);

  return (
    <div className="space-y-4 text-zinc-800 leading-loose text-[15px] font-sans">
      {segments.map((seg, i) => {
        if (!seg.suggestion) {
          return <span key={i}>{seg.text}</span>;
        }

        const s = seg.suggestion;
        const isInfoOnly = s.original === s.corrected;

        if (s.status === 'accepted') {
          if (isInfoOnly) {
            return (
              <span key={i} title={`✓ 확인 완료: 원문 유지`}>
                {seg.text}
              </span>
            );
          }
          return (
            <span
              key={i}
              className="hl-applied inline-block cursor-pointer"
              title={`✓ 적용됨: ${s.original} → ${s.corrected}`}
            >
              {seg.text}
            </span>
          );
        }

        return (
          <span
            key={i}
            className="hl-pending inline-block"
            onClick={() => onAccept(s.id)}
            title={
              isInfoOnly
                ? `클릭하여 확인 완료: ${s.caution || '검토 필요'}\n${s.reason}`
                : `클릭하여 수락: ${s.corrected}\n${s.reason}`
            }
          >
            {seg.text}
          </span>
        );
      })}
    </div>
  );
}
