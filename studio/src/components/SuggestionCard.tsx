'use client';

import type { Suggestion } from '@/types';

interface SuggestionCardProps {
  suggestion: Suggestion;
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  onUndo: (id: string) => void;
}

export default function SuggestionCard({
  suggestion: s,
  onAccept,
  onReject,
  onUndo,
}: SuggestionCardProps) {
  const isAccepted = s.status === 'accepted';
  const isRejected = s.status === 'rejected';

  if (isRejected) return null;

  const isInfoOnly = s.original === s.corrected;
  const isCondition = s.category === '조건부 규칙' || !!s.caution;

  return (
    <div
      className={`bg-white rounded-2xl border border-zinc-200 p-4 shadow-2xs space-y-2.5 transition ${
        isAccepted ? 'bg-zinc-50/60 opacity-80' : ''
      }`}
    >
      {/* Badge row */}
      <div className="flex items-center justify-between text-xs">
        <span
          className={`px-2 py-0.5 rounded font-bold text-[11px] ${
            isCondition
              ? 'bg-amber-50 text-amber-800'
              : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          {s.category}
        </span>
        {isAccepted ? (
          <span className="text-emerald-700 text-xs font-semibold">
            {isInfoOnly ? '✓ 확인 완료' : '✓ 적용됨'}
          </span>
        ) : s.caution ? (
          <span className="text-amber-700 text-xs font-medium">검토 필요</span>
        ) : null}
      </div>

      {/* Target Word Change (or info-only quote notice) */}
      {isInfoOnly ? (
        <div className="text-sm font-semibold flex items-center gap-2">
          <span className="text-zinc-800 bg-amber-50/80 border border-amber-200/80 px-2 py-0.5 rounded">
            {s.original}
          </span>
          <span className="text-[11px] font-medium text-zinc-500">원문 유지</span>
        </div>
      ) : (
        <div className="text-sm font-semibold flex items-center gap-2">
          <span className="text-zinc-400 line-through">{s.original}</span>
          <span className="text-zinc-300">→</span>
          <span className="text-[#2D6A4F] font-bold">{s.corrected}</span>
        </div>
      )}

      {/* Reason */}
      <p className="text-xs text-zinc-600 leading-relaxed">{s.reason}</p>

      {/* Caution if any */}
      {s.caution && !isAccepted && (
        <div className="text-[11px] text-amber-700 bg-amber-50 px-2 py-1 rounded inline-block">
          ⚠️ {s.caution}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center justify-end space-x-2 pt-1">
        {isAccepted ? (
          <button
            onClick={() => onUndo(s.id)}
            className="text-xs text-zinc-400 hover:text-zinc-600 transition"
          >
            되돌리기
          </button>
        ) : (
          <>
            <button
              onClick={() => onReject(s.id)}
              className="px-3 py-1.5 text-xs text-zinc-600 rounded-lg border border-zinc-200 hover:bg-zinc-50 transition"
            >
              제외
            </button>
            <button
              onClick={() => onAccept(s.id)}
              className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-2xs transition hover:brightness-95"
              style={{ backgroundColor: '#385E4E' }}
            >
              {isInfoOnly ? '확인' : '수락'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
