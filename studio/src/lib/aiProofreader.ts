import { STYLE_MODE_LABELS, type QuotaStatus, type StyleMode, type Suggestion, type SuggestionCategory } from '@/types';

export const BAZE_GATEWAY_BASE_URL = 'https://factchat-cloud.mindlogic.ai/v1/gateway';
export const BAZE_CHAT_COMPLETIONS_URL = `${BAZE_GATEWAY_BASE_URL}/chat/completions`;
export const BAZE_MODELS_URL = `${BAZE_GATEWAY_BASE_URL}/models/`;
export const DEFAULT_AI_MODEL = 'gemini-3.5-flash-lite';

export const PRESET_AI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (기본 · 크레딧 절약)' },
  { id: 'solar-mini4', label: 'solar-mini4 (Upstage 경량)' },
  { id: 'gpt-6-luna', label: 'gpt-6-luna (OpenAI 경량)' },
] as const;

export interface AIProofreadOptions {
  apiKey: string;
  model?: string;
  text: string;
  styleMode: string;
  grammarRules: string[];
  customTerms: string[];
}

export type ServerAIProofreadInput = Omit<AIProofreadOptions, 'apiKey'>;

export interface AIProofreadResult {
  suggestions: Suggestion[];
  quota?: QuotaStatus;
}

interface AIRawSuggestion {
  original: string;
  corrected: string;
  category: string;
  reason: string;
  caution?: string;
}

function buildProofreadMessages(options: Omit<AIProofreadOptions, 'apiKey' | 'model'>): Array<{ role: 'system' | 'user'; content: string }> {
  const { text, styleMode, grammarRules, customTerms } = options;
  const styleLabel = STYLE_MODE_LABELS[styleMode as StyleMode] ?? styleMode;

  const systemPrompt = `당신은 한국 기독교 원고 교정·교열 전문가입니다.
주어진 원고를 분석하여 다음 항목들을 교정해주세요:
1. 맞춤법·띄어쓰기 오류
2. 기독교 용어 오용 (예: 예배를 "보다" → "드리다", 하나님께 주격조사 "이/가" → "께서")
3. 문체 일관성 (현재 선택: ${styleLabel})
4. 존칭 표현 오류
5. 사용자 단어장 단어의 오기 (단어장: ${customTerms.join(', ') || '없음'})

추가 교정 규칙:
${grammarRules.length > 0 ? grammarRules.join('\n') : '(없음)'}

규칙:
- 성경 인용문(따옴표로 묶인 구절 + 장절 표기)은 번역본 원문을 유지해야 하므로 내부 표현·조사(예: "하나님이" 등)를 교정하지 마세요.
- 성경 66권 표준 약칭(예: 창, 요, 롬, 고전, 살전 등)이 장절 표기(예: 요 3:16, 고전 13:4)와 함께 쓰인 경우 전체 책명으로 바꾸지 말고 약칭을 유지하세요.
- 성경 장절 표기는 책명과 숫자 사이 띄어쓰기 및 콜론(:) 공백 오류(예: "요3:16" → "요 3:16")만 정리하세요.
- 한 글자 단어는 문맥상 명백한 오기가 아니면 기독교 용어나 성경 책명으로 오인해 교정하지 마세요.
- 고유명사는 단어장 기준을 따르세요.
- 각 교정 항목은 JSON 배열로 반환하세요.

응답 형식 (JSON만 반환, 다른 텍스트 없음):
[
  {
    "original": "틀린 텍스트 (원문과 정확히 일치해야 함)",
    "corrected": "교정된 텍스트",
    "category": "맞춤법·교열" | "기독교 용어" | "조건부 규칙" | "내 단어장",
    "reason": "교정 이유 (1-2문장)",
    "caution": "검토 필요시 주의사항 (선택)"
  }
]`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `다음 원고를 교정해주세요:\n\n${text}` },
  ];
}

function extractSuggestionArray(parsed: unknown): AIRawSuggestion[] {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const key of ['suggestions', 'items', 'corrections', 'data']) {
      if (Array.isArray(obj[key])) return obj[key] as AIRawSuggestion[];
    }
  }
  return [];
}

function parseAISuggestions(rawContent: string, sourceText: string): Suggestion[] {
  let rawSuggestions: AIRawSuggestion[] = [];
  const trimmed = rawContent.trim();

  try {
    rawSuggestions = extractSuggestionArray(JSON.parse(trimmed));
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (fenced) {
      try {
        rawSuggestions = extractSuggestionArray(JSON.parse(fenced[1]));
      } catch {
        // fall through to bracket extraction
      }
    }
    if (rawSuggestions.length === 0) {
      const start = trimmed.indexOf('[');
      const end = trimmed.lastIndexOf(']');
      if (start !== -1 && end > start) {
        try {
          rawSuggestions = extractSuggestionArray(JSON.parse(trimmed.slice(start, end + 1)));
        } catch {
          // ignore unparseable response
        }
      }
    }
  }

  if (!Array.isArray(rawSuggestions)) return [];

  const suggestions: Suggestion[] = [];
  const usedIds = new Set<string>();

  for (const raw of rawSuggestions) {
    if (!raw.original || !raw.corrected || raw.original === raw.corrected) continue;

    const idx = sourceText.indexOf(raw.original);
    if (idx === -1) continue;

    const id = `ai-${idx}-${raw.original.length}`;
    if (usedIds.has(id)) continue;
    usedIds.add(id);

    suggestions.push({
      id,
      start: idx,
      end: idx + raw.original.length,
      original: raw.original,
      corrected: raw.corrected,
      category: (raw.category || '맞춤법·교열') as SuggestionCategory,
      reason: raw.reason || '',
      caution: raw.caution,
      status: 'pending',
      source: 'ai',
    });
  }

  return suggestions;
}

function extractGatewayErrorMessage(rawBody: string): string {
  if (!rawBody) return '';
  try {
    const parsed = JSON.parse(rawBody);
    return parsed?.detail?.message || parsed?.error?.message || parsed?.message || rawBody;
  } catch {
    return rawBody;
  }
}

export function formatAIErrorMessage(status: number, model: string, detail?: string): string {
  if (status === 401) {
    return 'CSU AI API 키가 유효하지 않거나 만료되었습니다. 설정창에서 API 키를 확인해 주세요.';
  }
  if (status === 402) {
    return 'CSU AI 크레딧 잔액이 부족하거나 요청 예상 비용을 초과했습니다.';
  }
  if (status === 403) {
    return `선택한 모델(${model})에 대한 학교/계정 권한이 없습니다 (403). 설정창(계정 / API 키 설정)에서 'solar-mini4', 'gpt-6-luna' 등 다른 모델로 변경해 주세요.`;
  }
  if (status === 404) {
    return `선택한 모델(${model})을 찾을 수 없습니다 (404). 설정창(계정 / API 키 설정)에서 모델명을 변경하거나 'solar-mini4', 'gpt-6-luna' 중 선택해 주세요.`;
  }
  if (status === 429) {
    return 'CSU AI 요청 한도(429)에 일시적으로 도달했습니다. 잠시 후 다시 시도해 주세요.';
  }
  return detail
    ? `CSU AI 교열 호출 중 오류가 발생했습니다 (${status}): ${detail}`
    : `CSU AI 교열 호출 중 오류가 발생했습니다 (${status}).`;
}

/** Call CSU AI (BAZE API Gateway) via OpenAI-compatible Chat Completions API. */
export async function callBazeProofread(options: AIProofreadOptions): Promise<Suggestion[]> {
  const model = options.model?.trim() || DEFAULT_AI_MODEL;
  const messages = buildProofreadMessages(options);
  const body: Record<string, unknown> = {
    model,
    messages,
  };

  // Some GPT-5 chat models only accept temperature: 1; omit temperature for those.
  if (!/^gpt-5(?:-mini|-1-chat-latest|-2-chat-latest)?$/i.test(model)) {
    body.temperature = 0.1;
  }

  const response = await fetch(BAZE_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.apiKey.trim()}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const rawBody = await response.text().catch(() => '');
    const detail = extractGatewayErrorMessage(rawBody);
    const err = new Error(`AI_API_ERROR:${response.status}:${detail}`);
    (err as Error & { status?: number; model?: string; detail?: string }).status = response.status;
    (err as Error & { status?: number; model?: string; detail?: string }).model = model;
    (err as Error & { status?: number; model?: string; detail?: string }).detail = detail;
    throw err;
  }

  const data = await response.json();
  const messageContent = data.choices?.[0]?.message?.content;
  const content =
    typeof messageContent === 'string'
      ? messageContent
      : Array.isArray(messageContent)
        ? messageContent.map((part: { text?: string }) => part?.text || '').join('')
        : '';

  if (!content) return [];

  return parseAISuggestions(content, options.text);
}

/** Browser-side BYOK proofreading using the user's own CSU AI (BAZE) API key. */
export async function runAIProofreading(options: AIProofreadOptions): Promise<Suggestion[]> {
  const model = options.model?.trim() || DEFAULT_AI_MODEL;
  try {
    return await callBazeProofread({ ...options, model });
  } catch (err) {
    const typed = err as Error & { status?: number; detail?: string };
    if (typeof typed?.status === 'number') {
      throw new Error(formatAIErrorMessage(typed.status, model, typed.detail));
    }
    throw err;
  }
}

/** Server-backed proofreading using the logged-in user's session and server BAZE key. */
export async function runServerAIProofreading(
  idToken: string,
  options: ServerAIProofreadInput
): Promise<AIProofreadResult> {
  const response = await fetch('/api/proofread', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(options),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || `서버 오류 (${response.status})`);
    (error as Error & { code?: string; status?: number }).code = payload.code;
    (error as Error & { code?: string; status?: number }).status = response.status;
    throw error;
  }

  return {
    suggestions: Array.isArray(payload.suggestions) ? payload.suggestions : [],
    quota: payload.quota,
  };
}

/** Verify a user-supplied CSU AI (BAZE) API key against the Gateway /models/ endpoint. */
export async function validateBazeApiKey(apiKey: string): Promise<{ valid: boolean; message?: string }> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { valid: false, message: 'API 키를 입력해주세요.' };
  }

  try {
    const res = await fetch(BAZE_MODELS_URL, {
      headers: {
        Authorization: `Bearer ${trimmed}`,
      },
    });
    if (res.ok) {
      return { valid: true };
    }
    const rawBody = await res.text().catch(() => '');
    const apiMessage = extractGatewayErrorMessage(rawBody);
    if (res.status === 401) {
      return {
        valid: false,
        message: '유효하지 않은 API 키이거나 다른 BAZE 배포 환경의 키입니다. CSU AI(factchat-cloud.mindlogic.ai)에서 발급받은 키인지 확인해주세요.',
      };
    }
    return {
      valid: false,
      message: apiMessage || `유효하지 않은 API 키입니다. (상태 코드: ${res.status})`,
    };
  } catch {
    return {
      valid: false,
      message: 'CSU AI 게이트웨이 서버에 연결할 수 없습니다. 네트워크 상태를 확인해주세요.',
    };
  }
}
