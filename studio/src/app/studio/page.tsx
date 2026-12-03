'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { Suggestion, FilterTab, StyleMode } from '@/types';
import { runLocalCorrections } from '@/lib/correctionEngine';
import { reconcileAISuggestions } from '@/lib/bibleRules';
import { runAIProofreading, runServerAIProofreading } from '@/lib/aiProofreader';
import { getAllCustomTerms, getAllGrammarRules } from '@/lib/db';
import { exportToTxt, exportToDocx } from '@/lib/exporter';
import DictionaryModal from '@/components/DictionaryModal';
import SuggestionCard from '@/components/SuggestionCard';
import EditorPanel from '@/components/EditorPanel';
import {
  useGoogleAuth,
  GoogleLoginModal,
  AccountStatusButton,
} from '@/components/GoogleAuth';

const FILTER_TABS: FilterTab[] = ['전체', '검토 필요', '용어사전', '조건부 규칙', '기독교 용어', '맞춤법·교열'];

export default function StudioPage() {
  const router = useRouter();
  const [text, setText] = useState('');
  const [styleMode, setStyleMode] = useState<StyleMode>('변경 안 함 (원문 유지)');
  const [aiEnabled, setAiEnabled] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiDone, setAiDone] = useState(false);
  const [filterTab, setFilterTab] = useState<FilterTab>('전체');
  const [showDict, setShowDict] = useState(false);
  const [copied, setCopied] = useState(false);
  const aiTriggerLockRef = useRef(false);

  const {
    authLoading,
    byokKey,
    aiModel,
    firebaseUser,
    hasAiAccess,
    showLoginModal,
    setShowLoginModal,
    getIdToken,
    setQuota,
  } = useGoogleAuth();

  // 1. Load manuscript and run fast local corrections
  useEffect(() => {
    const storedText = sessionStorage.getItem('studio_text') || '';
    const storedStyle = (sessionStorage.getItem('studio_style') || '변경 안 함 (원문 유지)') as StyleMode;
    const storedAi = sessionStorage.getItem('studio_ai') === 'true';

    if (!storedText) {
      router.push('/');
      return;
    }
    setText(storedText);
    setStyleMode(storedStyle);
    setAiEnabled(storedAi);

    (async () => {
      setLoading(true);
      try {
        const customTerms = await getAllCustomTerms();
        const grammarRules = await getAllGrammarRules();
        const localSuggestions = await runLocalCorrections(storedText, customTerms, grammarRules);
        setSuggestions(localSuggestions);
      } catch (err) {
        console.error('Error running local corrections:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  // 2. Run AI proofreading once auth state settles (and if user connects later inside /studio)
  useEffect(() => {
    if (!aiEnabled || !text || loading || authLoading || aiDone || aiTriggerLockRef.current) {
      return;
    }
    if (!hasAiAccess) {
      return;
    }

    aiTriggerLockRef.current = true;
    setAiError(null);
    setAiLoading(true);

    (async () => {
      try {
        const customTerms = await getAllCustomTerms();
        const grammarRules = await getAllGrammarRules();
        const enabledRules = grammarRules.filter((r) => r.enabled).map((r) => r.text);
        const customWords = customTerms.map((t) => t.word);

        let aiSuggestions: Suggestion[] = [];
        if (byokKey) {
          aiSuggestions = await runAIProofreading({
            apiKey: byokKey,
            model: aiModel,
            text,
            styleMode,
            grammarRules: enabledRules,
            customTerms: customWords,
          });
        } else if (firebaseUser) {
          const token = await getIdToken();
          if (!token) {
            throw new Error('구글 로그인 세션을 확인할 수 없습니다.');
          }
          const result = await runServerAIProofreading(token, {
            model: aiModel,
            text,
            styleMode,
            grammarRules: enabledRules,
            customTerms: customWords,
          });
          aiSuggestions = result.suggestions;
          if (result.quota) {
            setQuota(result.quota);
          }
        }

        setSuggestions((prev) => reconcileAISuggestions(text, prev, aiSuggestions));
        setAiDone(true);
      } catch (err) {
        console.error('AI proofreading failed:', err);
        const msg = err instanceof Error ? err.message : 'AI 교열 요청 중 오류가 발생했습니다.';
        setAiError(msg);
      } finally {
        setAiLoading(false);
        aiTriggerLockRef.current = false;
      }
    })();
  }, [
    aiEnabled,
    text,
    styleMode,
    loading,
    authLoading,
    aiDone,
    hasAiAccess,
    byokKey,
    aiModel,
    firebaseUser,
    getIdToken,
    setQuota,
  ]);

  const handleAccept = useCallback((id: string) => {
    setSuggestions(prev => prev.map(s => s.id === id ? { ...s, status: 'accepted' } : s));
  }, []);

  const handleReject = useCallback((id: string) => {
    setSuggestions(prev => prev.map(s => s.id === id ? { ...s, status: 'rejected' } : s));
  }, []);

  const handleAcceptAll = useCallback(() => {
    setSuggestions(prev =>
      prev.map(s => (s.status === 'pending' && s.original !== s.corrected) ? { ...s, status: 'accepted' } : s)
    );
  }, []);

  const handleUndo = useCallback((id: string) => {
    setSuggestions(prev => prev.map(s => s.id === id ? { ...s, status: 'pending' } : s));
  }, []);

  const filteredSuggestions = useMemo(() => {
    if (filterTab === '전체') return suggestions;
    if (filterTab === '검토 필요') return suggestions.filter(s => s.caution && s.status !== 'rejected');
    return suggestions.filter(s => (s.category === filterTab || s.category.includes(filterTab.replace('용어사전', '기독교 용어'))) && s.status !== 'rejected');
  }, [suggestions, filterTab]);

  const counts = useMemo(() => ({
    total: suggestions.filter(s => s.status !== 'rejected').length,
    accepted: suggestions.filter(s => s.status === 'accepted' && s.original !== s.corrected).length,
    pending: suggestions.filter(s => s.status === 'pending' && s.original !== s.corrected).length,
    caution: suggestions.filter(s => s.caution && s.status === 'pending').length,
  }), [suggestions]);

  const handleCopyText = useCallback(async () => {
    let result = text;
    const accepted = [...suggestions.filter(s => s.status === 'accepted')].sort((a, b) => b.start - a.start);
    for (const s of accepted) {
      result = result.slice(0, s.start) + s.corrected + result.slice(s.end);
    }
    await navigator.clipboard.writeText(result);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text, suggestions]);

  return (
    <div className="min-h-screen p-6 md:p-8 flex flex-col items-center" style={{ backgroundColor: '#FAFAF7' }}>
      <div className="w-full max-w-6xl space-y-4">
        
        {/* 1. TOP GLOBAL HEADER CARD */}
        <header className="bg-white rounded-2xl border border-zinc-200 px-7 py-4 flex items-center justify-between shadow-2xs">
          <div className="flex items-center space-x-3.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white text-base shadow-2xs"
              style={{ backgroundColor: '#385E4E' }}
            >
              ✝
            </div>
            <div>
              <h1 className="text-base font-bold text-zinc-900 tracking-tight">기독교 원고 교정실</h1>
              <p className="text-[11px] text-zinc-400">맞춤법 • 문체 • 기독교 표준 용어 교열</p>
            </div>
          </div>

          <div className="flex items-center space-x-2.5">
            <button
              onClick={() => setShowDict(true)}
              className="px-4 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-semibold flex items-center gap-1.5 transition shadow-2xs ring-1 ring-zinc-200 hover:ring-[#385E4E]"
            >
              <span>📖</span>
              <span>단어장 및 규칙 관리</span>
            </button>

            <AccountStatusButton />
          </div>
        </header>

        {aiEnabled && !authLoading && !hasAiAccess && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3 flex items-center justify-between gap-3 text-xs text-amber-900">
            <span>
              <strong>AI 정밀 교열이 아직 실행되지 않았습니다.</strong> 구글 로그인 또는 개인 CSU AI API 키(BYOK)를 연결하면 즉시 AI 분석이 진행됩니다.
            </span>
            <button
              onClick={() => setShowLoginModal(true)}
              className="px-3.5 py-1.5 rounded-lg font-bold text-white shrink-0 transition"
              style={{ backgroundColor: '#385E4E' }}
            >
              연결하기
            </button>
          </div>
        )}

        {aiError && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-5 py-3 flex items-center justify-between gap-3 text-xs text-red-800">
            <span>{aiError}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setShowLoginModal(true)}
                className="px-3 py-1.5 rounded-lg border border-red-200 bg-white font-semibold hover:bg-red-50 transition"
              >
                계정 / API 키 설정
              </button>
              <button
                onClick={() => {
                  setAiError(null);
                  setAiDone(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800 transition"
              >
                다시 시도
              </button>
            </div>
          </div>
        )}

        {/* 2. SUB-TOOLBAR */}
        <div className="bg-white rounded-2xl border border-zinc-200 px-6 py-3 flex items-center justify-between shadow-2xs">
          <div className="flex items-center space-x-3">
            <button
              onClick={() => router.push('/')}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition"
            >
              ← 다시 입력
            </button>
            <div className="h-4 w-px bg-zinc-200"></div>
            <div className="flex items-center space-x-2 text-xs">
              <span className="font-bold text-zinc-800">제안 {counts.total}</span>
              <span className="text-emerald-700 font-medium">● 적용 {counts.accepted}</span>
              <span className="text-amber-700 font-medium">● 검토 필요 {counts.caution}</span>
              {aiLoading && (
                <span className="text-[#385E4E] font-medium animate-pulse ml-2">✨ AI 분석 중...</span>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={handleCopyText}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition"
            >
              {copied ? '✓ 복사됨' : '📋 복사'}
            </button>
            <button
              onClick={() => exportToDocx(text, suggestions)}
              className="px-3.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 transition flex items-center gap-1"
            >
              📄 Word
            </button>
            <button
              onClick={() => exportToTxt(text, suggestions)}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition"
            >
              TXT
            </button>
          </div>
        </div>

        {/* 3. 2-SPLIT WORKSPACE */}
        <div className="grid grid-cols-12 gap-5 items-start">
          
          {/* Left Column: Editor */}
          <div className="col-span-6 bg-white rounded-2xl border border-zinc-200 shadow-2xs flex flex-col overflow-hidden">
            <div className="px-6 py-3.5 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/60">
              <span className="text-xs font-bold text-zinc-800">교정된 글</span>
              <div className="flex items-center space-x-3 text-[11px]">
                <span className="flex items-center gap-1 text-emerald-700 font-medium">
                  <span className="w-2.5 h-2.5 rounded bg-emerald-200 inline-block"></span> 적용됨
                </span>
                <span className="flex items-center gap-1 text-amber-700 font-medium">
                  <span className="w-2.5 h-2.5 rounded bg-amber-200 inline-block"></span> 검토 필요
                </span>
              </div>
            </div>

            <div className="p-7">
              <EditorPanel
                text={text}
                suggestions={suggestions}
                onAccept={handleAccept}
                onReject={handleReject}
              />
            </div>
          </div>

          {/* Right Column: Suggestions */}
          <div className="col-span-6 space-y-3">
            {/* Filter Tabs & Accept All */}
            <div className="bg-white rounded-2xl border border-zinc-200 p-3.5 shadow-2xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs overflow-x-auto flex-1">
                {FILTER_TABS.map((tab) => {
                  const count = tab === '전체' ? counts.total
                    : tab === '검토 필요' ? counts.caution
                    : suggestions.filter(s => (s.category === tab || (tab === '용어사전' && s.category.includes('용어'))) && s.status !== 'rejected').length;
                  const isActive = filterTab === tab;
                  return (
                    <button
                      key={tab}
                      onClick={() => setFilterTab(tab)}
                      className={`px-2.5 py-1 rounded-lg text-xs transition whitespace-nowrap ${
                        isActive
                          ? 'font-bold bg-zinc-900 text-white'
                          : 'font-medium text-zinc-600 bg-zinc-100 hover:bg-zinc-200'
                      }`}
                    >
                      {tab} {count}
                    </button>
                  );
                })}
              </div>

              {counts.pending > 0 && (
                <button
                  onClick={handleAcceptAll}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white shadow-2xs transition whitespace-nowrap"
                  style={{ backgroundColor: '#385E4E' }}
                >
                  ✓ 전체 수락 ({counts.pending})
                </button>
              )}
            </div>

            {/* List */}
            <div className="space-y-3 max-h-[calc(100vh-250px)] overflow-y-auto pr-0.5">
              {loading ? (
                <div className="bg-white rounded-2xl border border-zinc-200 p-8 text-center text-xs text-zinc-400">
                  교정 내용을 분석하는 중입니다...
                </div>
              ) : filteredSuggestions.length === 0 ? (
                <div className="bg-white rounded-2xl border border-zinc-200 p-8 text-center text-xs text-zinc-400">
                  교정 제안 항목이 없습니다.
                </div>
              ) : (
                filteredSuggestions.map((s) => (
                  <SuggestionCard
                    key={s.id}
                    suggestion={s}
                    onAccept={handleAccept}
                    onReject={handleReject}
                    onUndo={handleUndo}
                  />
                ))
              )}
            </div>
          </div>

        </div>

      </div>

      {showDict && <DictionaryModal onClose={() => setShowDict(false)} />}
      <GoogleLoginModal
        isOpen={showLoginModal}
        onClose={() => setShowLoginModal(false)}
      />
    </div>
  );
}
