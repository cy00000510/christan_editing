'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  createGoogleProvider,
  getFirebaseAuth,
  isFirebaseConfigured,
} from '@/lib/firebase';
import { syncWithCloud } from '@/lib/db';
import type { CloudSyncSummary } from '@/lib/cloudSync';
import {
  DEFAULT_AI_MODEL,
  PRESET_AI_MODELS,
  validateBazeApiKey,
} from '@/lib/aiProofreader';
import type { QuotaStatus } from '@/types';

const BYOK_STORAGE_KEY = 'csu_baze_api_key';
const LEGACY_BYOK_STORAGE_KEY = 'gemini_api_key';
const MODEL_STORAGE_KEY = 'csu_baze_ai_model';

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  avatarUrl?: string;
  isLoggedIn: boolean;
}

interface AuthContextValue {
  user: UserProfile;
  firebaseUser: User | null;
  authLoading: boolean;
  firebaseConfigured: boolean;
  byokKey: string;
  aiModel: string;
  hasAiAccess: boolean;
  quota: QuotaStatus | null;
  quotaLoading: boolean;
  serverQuotaConfigured: boolean;
  syncSummary: CloudSyncSummary | null;
  syncing: boolean;
  syncError: string | null;
  showLoginModal: boolean;
  setShowLoginModal: (open: boolean) => void;
  loginWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  refreshQuota: () => Promise<void>;
  setQuota: (q: QuotaStatus | null) => void;
  syncNow: () => Promise<void>;
  saveByokKey: (key: string) => Promise<{ ok: boolean; message?: string }>;
  removeByokKey: () => void;
  saveAiModel: (model: string) => void;
}

const EMPTY_USER: UserProfile = {
  uid: '',
  email: '',
  name: '',
  isLoggedIn: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [user, setUser] = useState<UserProfile>(EMPTY_USER);
  const [authLoading, setAuthLoading] = useState(true);
  const [byokKey, setByokKey] = useState('');
  const [aiModel, setAiModel] = useState(DEFAULT_AI_MODEL);
  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [serverQuotaConfigured, setServerQuotaConfigured] = useState(true);
  const [syncSummary, setSyncSummary] = useState<CloudSyncSummary | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [showLoginModal, setShowLoginModal] = useState(false);

  const firebaseConfigured = isFirebaseConfigured();

  // Load saved BYOK key & selected model from localStorage on mount
  useEffect(() => {
    try {
      const savedKey = localStorage.getItem(BYOK_STORAGE_KEY);
      if (savedKey) {
        setByokKey(savedKey);
      } else {
        const legacyKey = localStorage.getItem(LEGACY_BYOK_STORAGE_KEY) || '';
        if (legacyKey && !legacyKey.startsWith('AIza')) {
          localStorage.setItem(BYOK_STORAGE_KEY, legacyKey);
          setByokKey(legacyKey);
        }
      }
      const savedModel = localStorage.getItem(MODEL_STORAGE_KEY);
      if (savedModel && savedModel.trim()) {
        setAiModel(savedModel.trim());
      }
    } catch {
      // ignore storage access issues
    }
  }, []);

  const fetchQuotaForUser = useCallback(async (fbUser: User) => {
    setQuotaLoading(true);
    try {
      const token = await fbUser.getIdToken();
      const res = await fetch('/api/quota', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setServerQuotaConfigured(data.configured !== false);
        if (data.quota) {
          setQuota(data.quota);
        }
      }
    } catch (err) {
      console.error('Failed to fetch quota:', err);
    } finally {
      setQuotaLoading(false);
    }
  }, []);

  const runCloudSync = useCallback(async (uid: string) => {
    setSyncing(true);
    setSyncError(null);
    try {
      const summary = await syncWithCloud(uid);
      setSyncSummary(summary);
    } catch (err) {
      console.error('Cloud sync failed:', err);
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        setSyncError('Firestore 보안 규칙 설정이 필요합니다.');
      } else {
        setSyncError('클라우드 동기화 중 오류가 발생했습니다.');
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setAuthLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        setUser({
          uid: fbUser.uid,
          email: fbUser.email || '',
          name: fbUser.displayName || fbUser.email?.split('@')[0] || '사용자',
          avatarUrl: fbUser.photoURL || undefined,
          isLoggedIn: true,
        });
        setAuthLoading(false);
        await Promise.all([fetchQuotaForUser(fbUser), runCloudSync(fbUser.uid)]);
      } else {
        setUser(EMPTY_USER);
        setQuota(null);
        setSyncSummary(null);
        setSyncError(null);
        setAuthLoading(false);
      }
    });

    return () => unsubscribe();
  }, [fetchQuotaForUser, runCloudSync]);

  const loginWithGoogle = useCallback(async (): Promise<boolean> => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('Firebase 설정(.env.local)이 아직 완료되지 않았습니다.');
    }
    const provider = createGoogleProvider();
    try {
      await signInWithPopup(auth, provider);
      return true;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, provider);
        return true;
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return false;
      }
      throw err;
    }
  }, []);

  const logout = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth) {
      await signOut(auth);
    }
    setUser(EMPTY_USER);
    setFirebaseUser(null);
    setQuota(null);
    setSyncSummary(null);
    setSyncError(null);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    const auth = getFirebaseAuth();
    const current = auth?.currentUser;
    if (!current) return null;
    return current.getIdToken();
  }, []);

  const refreshQuota = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth?.currentUser) {
      await fetchQuotaForUser(auth.currentUser);
    }
  }, [fetchQuotaForUser]);

  const syncNow = useCallback(async () => {
    if (firebaseUser) {
      await runCloudSync(firebaseUser.uid);
    }
  }, [firebaseUser, runCloudSync]);

  const saveByokKey = useCallback(async (rawKey: string): Promise<{ ok: boolean; message?: string }> => {
    const trimmed = rawKey.trim();
    const check = await validateBazeApiKey(trimmed);
    if (!check.valid) {
      return { ok: false, message: check.message };
    }
    localStorage.setItem(BYOK_STORAGE_KEY, trimmed);
    setByokKey(trimmed);
    return { ok: true };
  }, []);

  const removeByokKey = useCallback(() => {
    localStorage.removeItem(BYOK_STORAGE_KEY);
    localStorage.removeItem(LEGACY_BYOK_STORAGE_KEY);
    setByokKey('');
  }, []);

  const saveAiModel = useCallback((rawModel: string) => {
    const trimmed = rawModel.trim() || DEFAULT_AI_MODEL;
    localStorage.setItem(MODEL_STORAGE_KEY, trimmed);
    setAiModel(trimmed);
  }, []);

  const hasAiAccess = Boolean(byokKey) || user.isLoggedIn;

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      firebaseUser,
      authLoading,
      firebaseConfigured,
      byokKey,
      aiModel,
      hasAiAccess,
      quota,
      quotaLoading,
      serverQuotaConfigured,
      syncSummary,
      syncing,
      syncError,
      showLoginModal,
      setShowLoginModal,
      loginWithGoogle,
      logout,
      getIdToken,
      refreshQuota,
      setQuota,
      syncNow,
      saveByokKey,
      removeByokKey,
      saveAiModel,
    }),
    [
      user,
      firebaseUser,
      authLoading,
      firebaseConfigured,
      byokKey,
      aiModel,
      hasAiAccess,
      quota,
      quotaLoading,
      serverQuotaConfigured,
      syncSummary,
      syncing,
      syncError,
      showLoginModal,
      loginWithGoogle,
      logout,
      getIdToken,
      refreshQuota,
      syncNow,
      saveByokKey,
      removeByokKey,
      saveAiModel,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useGoogleAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useGoogleAuth must be used inside AuthProvider');
  }
  return ctx;
}

function GoogleIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
      <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
    </svg>
  );
}

/** Shared header button showing current Google login & BYOK AI connection status. */
export function AccountStatusButton() {
  const { user, byokKey, aiModel, serverQuotaConfigured, setShowLoginModal } = useGoogleAuth();

  if (user.isLoggedIn) {
    return (
      <button
        onClick={() => setShowLoginModal(true)}
        title="계정 및 AI API 설정 열기"
        className="px-3.5 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-medium flex items-center gap-2 transition shadow-2xs"
      >
        {user.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatarUrl} alt={user.name} className="w-4 h-4 rounded-full" />
        ) : (
          <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
        )}
        <span>{user.name}</span>
        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          {byokKey ? `BYOK · ${aiModel}` : serverQuotaConfigured ? `CSU AI · ${aiModel}` : '연결됨'}
        </span>
      </button>
    );
  }

  if (byokKey) {
    return (
      <button
        onClick={() => setShowLoginModal(true)}
        title="계정 및 AI API 설정 열기"
        className="px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 text-emerald-800 text-xs font-semibold flex items-center gap-2 transition shadow-2xs"
      >
        <span>🔑</span>
        <span>CSU AI 연결됨 ({aiModel})</span>
      </button>
    );
  }

  return (
    <button
      onClick={() => setShowLoginModal(true)}
      className="px-3.5 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-medium flex items-center gap-2 transition shadow-2xs"
    >
      <GoogleIcon className="w-3.5 h-3.5" />
      <span>구글 로그인 / AI 연결</span>
    </button>
  );
}

export function GoogleLoginModal({
  isOpen,
  onClose,
  promptBanner,
  onContinueWithoutAi,
}: {
  isOpen: boolean;
  onClose: () => void;
  promptBanner?: string;
  onContinueWithoutAi?: () => void;
}) {
  const {
    user,
    firebaseConfigured,
    byokKey,
    aiModel,
    quotaLoading,
    serverQuotaConfigured,
    syncSummary,
    syncing,
    syncError,
    loginWithGoogle,
    logout,
    syncNow,
    saveByokKey,
    removeByokKey,
    saveAiModel,
  } = useGoogleAuth();

  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [keyValidating, setKeyValidating] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [modelInput, setModelInput] = useState(DEFAULT_AI_MODEL);
  const [modelFeedback, setModelFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setKeyInput(byokKey);
      setModelInput(aiModel);
      setAuthError(null);
      setKeyFeedback(null);
      setModelFeedback(null);
    }
  }, [isOpen, byokKey, aiModel]);

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : '구글 로그인 중 오류가 발생했습니다.';
      setAuthError(message);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSaveKey = async () => {
    setKeyFeedback(null);
    setKeyValidating(true);
    const res = await saveByokKey(keyInput);
    setKeyValidating(false);
    if (res.ok) {
      setKeyFeedback({
        ok: true,
        text: 'CSU AI API 키가 확인되어 브라우저에 안전하게 저장되었습니다.',
      });
    } else {
      setKeyFeedback({
        ok: false,
        text: res.message || 'API 키 검증에 실패했습니다.',
      });
    }
  };

  const handleDeleteKey = () => {
    removeByokKey();
    setKeyInput('');
    setKeyFeedback({ ok: true, text: '저장된 개인 API 키가 삭제되었습니다.' });
  };

  const handleSelectModel = (selected: string) => {
    const trimmed = selected.trim() || DEFAULT_AI_MODEL;
    saveAiModel(trimmed);
    setModelInput(trimmed);
    setModelFeedback(`사용 모델이 '${trimmed}'(으)로 설정되었습니다.`);
  };

  const activeModeLabel = byokKey
    ? { title: `개인 CSU AI 키 사용 중 (${aiModel})`, badge: 'BYOK 연결', color: 'bg-emerald-50 border-emerald-200 text-emerald-800' }
    : user.isLoggedIn
      ? {
          title: serverQuotaConfigured ? `구글 계정 연결됨 · ${aiModel}` : '구글 계정 로그인됨 (서버 키 미설정)',
          badge: serverQuotaConfigured ? 'CSU AI 사용 가능' : 'BYOK 필요',
          color: 'bg-[#EBF1ED] border-[#CBD5D0] text-[#284438]',
        }
      : { title: 'AI 미연결 (로컬 사전 교정만 동작)', badge: '오프라인 무료', color: 'bg-zinc-50 border-zinc-200 text-zinc-700' };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 border border-zinc-200 max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2">
            <GoogleIcon className="w-5 h-5" />
            <h3 className="font-bold text-zinc-900 text-sm">계정 로그인 및 CSU AI 연결</h3>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-600 text-sm">
            ✕
          </button>
        </div>

        {promptBanner && (
          <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
            {promptBanner}
          </div>
        )}

        {/* Current AI status */}
        <div className={`mb-4 px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${activeModeLabel.color}`}>
          <span className="font-semibold truncate">{activeModeLabel.title}</span>
          <span className="font-bold shrink-0">{activeModeLabel.badge}</span>
        </div>

        {/* Section 1: Google Sign-In + Cloud Sync + Server AI */}
        <div className="rounded-xl border border-zinc-200 p-4 mb-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-800">1. 구글 계정 연결 (단어장 동기화 · 기본 AI 교열)</span>
          </div>

          {user.isLoggedIn ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between bg-zinc-50 rounded-xl p-3 border border-zinc-100">
                <div className="flex items-center gap-2.5 min-w-0">
                  {user.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={user.avatarUrl} alt={user.name} className="w-8 h-8 rounded-full" />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-[#385E4E] text-white flex items-center justify-center text-xs font-bold">
                      {user.name.slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-zinc-900 truncate">{user.name}</p>
                    <p className="text-[11px] text-zinc-500 truncate">{user.email}</p>
                  </div>
                </div>
                <button
                  onClick={logout}
                  className="px-2.5 py-1 rounded-lg border border-zinc-200 text-[11px] font-medium text-zinc-600 hover:bg-white transition shrink-0"
                >
                  로그아웃
                </button>
              </div>

              {/* Server AI status */}
              <div className="flex items-center justify-between text-xs px-1">
                <span className="text-zinc-600">서버 기본 CSU AI 상태</span>
                {quotaLoading ? (
                  <span className="text-zinc-400">확인 중...</span>
                ) : !serverQuotaConfigured ? (
                  <span className="text-amber-700 font-medium">서버 키 미설정 (아래 BYOK 사용 가능)</span>
                ) : (
                  <span className="font-bold text-[#385E4E]">연결됨</span>
                )}
              </div>

              {/* Cloud Sync */}
              <div className="flex items-center justify-between text-xs px-1 pt-2 border-t border-zinc-100">
                <div className="text-zinc-600">
                  {syncing ? (
                    <span>클라우드 단어장·규칙 동기화 중...</span>
                  ) : syncError ? (
                    <span className="text-amber-700">{syncError}</span>
                  ) : syncSummary ? (
                    <span>
                      클라우드 동기화 완료 (단어 {syncSummary.totalTerms} · 규칙 {syncSummary.totalRules})
                    </span>
                  ) : (
                    <span>내 단어장 및 문법 규칙 자동 백업</span>
                  )}
                </div>
                <button
                  onClick={syncNow}
                  disabled={syncing}
                  className="text-[11px] font-semibold text-[#385E4E] hover:underline disabled:opacity-40"
                >
                  지금 동기화
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                구글 로그인을 하면 내 단어장·문법 규칙이 클라우드에 자동 동기화되며, 서버 키가 설정된 경우 별도 키 없이도 AI 교열을 이용할 수 있습니다.
              </p>

              {!firebaseConfigured && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                  Firebase 웹 설정(`.env.local`)이 아직 입력되지 않았습니다. 아래 개인 API 키(BYOK) 방식은 설정 전에도 바로 사용할 수 있습니다.
                </div>
              )}

              {authError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700">
                  {authError}
                </div>
              )}

              <button
                onClick={handleGoogleLogin}
                disabled={authSubmitting || !firebaseConfigured}
                className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-semibold shadow-2xs transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <GoogleIcon className="w-4 h-4" />
                <span>{authSubmitting ? '구글 로그인 진행 중...' : 'Google 계정으로 로그인'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Section 2: Personal BYOK CSU AI (BAZE) API Key */}
        <div className="rounded-xl border border-zinc-200 p-4 mb-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-800">2. CSU AI (BAZE) API 키 (BYOK · 내 키 우선 사용)</span>
            <span className="text-[10px] font-medium text-zinc-400">factchat-cloud</span>
          </div>
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            학교 CSU AI(BAZE API Gateway)에서 발급받은 API 키를 입력하면 <code className="text-[10px] bg-zinc-100 px-1 py-0.5 rounded">Authorization: Bearer</code> 헤더로 직접 연결됩니다. 키는 내 브라우저에만 저장됩니다.
          </p>

          <div className="flex gap-1.5">
            <input
              type={showKey ? 'text' : 'password'}
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="baze_... 형태의 CSU AI API 키 입력"
              className="flex-1 text-xs px-3 py-2 rounded-lg border border-zinc-200 focus:outline-none focus:border-[#385E4E]"
            />
            <button
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              className="px-2.5 py-2 rounded-lg border border-zinc-200 text-[11px] text-zinc-600 hover:bg-zinc-50"
            >
              {showKey ? '숨김' : '보기'}
            </button>
          </div>

          {keyFeedback && (
            <p className={`text-[11px] ${keyFeedback.ok ? 'text-emerald-700' : 'text-red-600'}`}>
              {keyFeedback.text}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleSaveKey}
              disabled={keyValidating || !keyInput.trim()}
              className="flex-1 py-2 rounded-xl text-xs font-bold text-white shadow-2xs transition disabled:opacity-40"
              style={{ backgroundColor: '#385E4E' }}
            >
              {keyValidating ? '키 확인 중...' : 'API 키 검증 및 저장'}
            </button>
            {byokKey && (
              <button
                type="button"
                onClick={handleDeleteKey}
                className="px-3 py-2 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
              >
                삭제
              </button>
            )}
          </div>
        </div>

        {/* Section 3: CSU AI Model Selection */}
        <div className="rounded-xl border border-zinc-200 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-800">3. AI 모델 선택</span>
            <span className="text-[11px] font-semibold text-[#385E4E]">{aiModel}</span>
          </div>
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            크레딧 절약을 위해 기본 모델은 <strong className="text-zinc-700">{DEFAULT_AI_MODEL}</strong>입니다. 403/404 권한·모델 오류가 발생하면 다른 모델을 선택하거나 직접 입력하세요.
          </p>

          <div className="grid grid-cols-1 gap-1.5">
            {PRESET_AI_MODELS.map((preset) => {
              const isSelected = aiModel === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectModel(preset.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition flex items-center justify-between ${
                    isSelected
                      ? 'border-[#385E4E] bg-[#EBF1ED] text-[#284438] font-bold'
                      : 'border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium'
                  }`}
                >
                  <span>{preset.label}</span>
                  {isSelected && <span className="text-[11px]">✓ 선택됨</span>}
                </button>
              );
            })}
          </div>

          <div className="pt-1 space-y-1.5">
            <label className="block text-[11px] font-medium text-zinc-600">
              직접 모델명 입력
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={modelInput}
                onChange={(e) => setModelInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSelectModel(modelInput);
                  }
                }}
                placeholder="예: gemini-3.5-flash-lite, solar-mini4, gpt-6-luna"
                className="flex-1 text-xs px-3 py-2 rounded-lg border border-zinc-200 focus:outline-none focus:border-[#385E4E]"
              />
              <button
                type="button"
                onClick={() => handleSelectModel(modelInput)}
                disabled={!modelInput.trim() || modelInput.trim() === aiModel}
                className="px-3 py-2 rounded-lg text-xs font-bold text-white transition disabled:opacity-40"
                style={{ backgroundColor: '#385E4E' }}
              >
                적용
              </button>
            </div>
          </div>

          {modelFeedback && (
            <p className="text-[11px] text-emerald-700">{modelFeedback}</p>
          )}
        </div>

        {onContinueWithoutAi && (
          <div className="mt-4 pt-3 border-t border-zinc-100 flex justify-end">
            <button
              type="button"
              onClick={onContinueWithoutAi}
              className="text-xs font-semibold text-zinc-600 hover:text-zinc-900 underline"
            >
              AI 없이 기독교 표준 사전·규칙 교정만 바로 시작 →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
