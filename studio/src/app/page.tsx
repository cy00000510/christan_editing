'use client';

import { useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { STYLE_MODES, STYLE_MODE_LABELS, type StyleMode } from '@/types';
import DictionaryModal from '@/components/DictionaryModal';
import { parseFile } from '@/lib/parsers/fileParser';
import {
  useGoogleAuth,
  GoogleLoginModal,
  AccountStatusButton,
} from '@/components/GoogleAuth';

export default function HomePage() {
  const router = useRouter();
  const [text, setText] = useState('');
  const [styleMode, setStyleMode] = useState<StyleMode>('변경 안 함 (원문 유지)');
  const [aiEnabled, setAiEnabled] = useState(true);
  const [showDict, setShowDict] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingAiPrompt, setPendingAiPrompt] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { hasAiAccess, showLoginModal, setShowLoginModal } = useGoogleAuth();

  const navigateToStudio = useCallback(
    (useAi: boolean) => {
      if (!text.trim()) return;
      sessionStorage.setItem('studio_text', text);
      sessionStorage.setItem('studio_style', styleMode);
      sessionStorage.setItem('studio_ai', useAi ? 'true' : 'false');
      router.push('/studio');
    },
    [text, styleMode, router]
  );

  const handleStart = useCallback(() => {
    if (!text.trim()) return;
    if (aiEnabled && !hasAiAccess) {
      setPendingAiPrompt(true);
      setShowLoginModal(true);
      return;
    }
    navigateToStudio(aiEnabled);
  }, [text, aiEnabled, hasAiAccess, setShowLoginModal, navigateToStudio]);

  const handleFileUpload = useCallback(async (file: File) => {
    setLoading(true);
    try {
      const parsed = await parseFile(file);
      setText(parsed);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : '파일을 읽을 수 없습니다.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFileUpload(file);
  }, [handleFileUpload]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  };
  const handleDragLeave = () => setDragOver(false);

  const charCount = text.length;

  return (
    <div className="min-h-screen p-6 md:p-8 flex flex-col items-center" style={{ backgroundColor: '#FAFAF7' }}>
      <div className="w-full max-w-6xl space-y-5">
        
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

        {/* 2. MAIN INPUT SCREEN */}
        <div className="space-y-6">
          <div className="text-center pt-4 pb-1 space-y-1">
            <h2 className="text-xl font-bold text-zinc-900 tracking-tight">원고를 입력하세요</h2>
            <p className="text-xs text-zinc-500">
              글을 붙여넣거나 파일을 끌어다 놓은 뒤 <strong className="text-zinc-700">시작</strong>을 누르면, 교정·교열된 글과 수정 이유가 나란히 표시됩니다.
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-zinc-200 p-6 shadow-2xs space-y-4">
            {/* Options Row */}
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-semibold text-zinc-600">문체</span>
                <select
                  value={styleMode}
                  onChange={(e) => setStyleMode(e.target.value as StyleMode)}
                  className="text-xs bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-1.5 font-medium text-zinc-700 focus:outline-none focus:border-[#385E4E]"
                >
                  {STYLE_MODES.map((m) => (
                    <option key={m} value={m}>{STYLE_MODE_LABELS[m]}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center space-x-2.5">
                <button
                  type="button"
                  onClick={() => setAiEnabled(!aiEnabled)}
                  className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full transition-colors ease-in-out duration-200 focus:outline-none ${
                    aiEnabled ? 'bg-[#385E4E]' : 'bg-zinc-200'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ease-in-out duration-200 ${
                      aiEnabled ? 'translate-x-4' : 'translate-x-0.5'
                    } mt-0.5`}
                  />
                </button>
                <span className="text-xs font-semibold text-zinc-700">AI 맞춤법·교열</span>
              </div>
            </div>

            {/* Drag & Drop Dropzone + Textarea */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`relative border-2 border-dashed rounded-xl transition p-1 ${
                dragOver ? 'border-[#385E4E] bg-[#EBF1ED]' : 'border-zinc-200'
              }`}
            >
              <textarea
                ref={textareaRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={10}
                placeholder="여기에 글을 붙여넣으세요.&#10;&#10;또는 파일(.docx, .hwpx, .txt)을 이 영역 안으로 직접 끌어다 놓으세요."
                className="w-full p-4 rounded-lg bg-transparent text-sm focus:outline-none resize-none leading-relaxed text-zinc-800 placeholder-zinc-400 font-sans"
              />

              {dragOver && (
                <div className="absolute inset-0 bg-[#EBF1ED]/90 rounded-lg flex flex-col items-center justify-center pointer-events-none">
                  <svg className="w-10 h-10 text-[#385E4E] mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"></path>
                  </svg>
                  <p className="text-sm font-bold text-[#385E4E]">원고 파일을 여기에 놓으세요</p>
                </div>
              )}

              {loading && (
                <div className="absolute inset-0 bg-white/80 rounded-lg flex items-center justify-center">
                  <div className="text-xs font-semibold text-[#385E4E]">파일을 읽는 중입니다...</div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Action Bar */}
          <div className="bg-white rounded-2xl border border-zinc-200 px-6 py-3.5 flex items-center justify-between shadow-2xs">
            <div className="flex items-center space-x-3">
              <label className="px-3.5 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-700 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer">
                <span>📎</span>
                <span>파일 업로드</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".docx,.hwpx,.txt"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileUpload(file);
                    e.target.value = '';
                  }}
                />
              </label>
              <span className="text-xs text-zinc-400">{charCount.toLocaleString()}자</span>
            </div>

            <button
              onClick={handleStart}
              disabled={!text.trim()}
              className="px-7 py-2.5 rounded-xl font-bold text-white text-xs shadow-2xs transition flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-95 active:scale-98"
              style={{ backgroundColor: '#385E4E' }}
            >
              <span>✨ 시작</span>
            </button>
          </div>
        </div>

      </div>

      {/* Dictionary Modal */}
      {showDict && <DictionaryModal onClose={() => setShowDict(false)} />}

      {/* Google Login & BYOK Modal */}
      <GoogleLoginModal
        isOpen={showLoginModal}
        onClose={() => {
          setShowLoginModal(false);
          setPendingAiPrompt(false);
        }}
        promptBanner={
          pendingAiPrompt && !hasAiAccess
            ? 'AI 맞춤법·교열을 사용하려면 구글 로그인 또는 본인 CSU AI API 키(BYOK)를 연결해 주세요.'
            : undefined
        }
        onContinueWithoutAi={
          pendingAiPrompt
            ? () => {
                setShowLoginModal(false);
                setPendingAiPrompt(false);
                setAiEnabled(false);
                navigateToStudio(false);
              }
            : undefined
        }
      />
    </div>
  );
}
