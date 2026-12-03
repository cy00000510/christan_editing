import { NextResponse } from 'next/server';
import {
  callBazeProofread,
  DEFAULT_AI_MODEL,
  formatAIErrorMessage,
} from '@/lib/aiProofreader';
import { isServerAuthConfigured, verifyBearerToken } from '@/lib/firebaseAdmin';

interface ProofreadRequestBody {
  text?: string;
  model?: string;
  styleMode?: string;
  grammarRules?: string[];
  customTerms?: string[];
}

export async function POST(request: Request) {
  if (!isServerAuthConfigured()) {
    return NextResponse.json(
      {
        code: 'SERVER_NOT_CONFIGURED',
        message: 'Firebase 프로젝트 설정(.env.local)이 완료되지 않았습니다. 개인 CSU AI API 키(BYOK)를 연결하거나 환경변수를 설정해 주세요.',
      },
      { status: 503 }
    );
  }

  const serverApiKey = process.env.BAZE_API_KEY || process.env.GEMINI_API_KEY;
  if (!serverApiKey) {
    return NextResponse.json(
      {
        code: 'SERVER_KEY_MISSING',
        message: '서버 CSU AI (BAZE) API 키가 설정되지 않았습니다. 개인 API 키(BYOK)를 입력해 주세요.',
      },
      { status: 503 }
    );
  }

  try {
    await verifyBearerToken(request.headers.get('authorization'));
  } catch {
    return NextResponse.json(
      { code: 'UNAUTHORIZED', message: '유효한 구글 로그인 세션이 필요합니다.' },
      { status: 401 }
    );
  }

  let body: ProofreadRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { code: 'BAD_REQUEST', message: '잘못된 요청 형식입니다.' },
      { status: 400 }
    );
  }

  const text = typeof body.text === 'string' ? body.text : '';
  if (!text.trim()) {
    return NextResponse.json(
      { code: 'BAD_REQUEST', message: '교정할 원고 내용이 비어 있습니다.' },
      { status: 400 }
    );
  }

  const model =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim()
      : process.env.BAZE_MODEL || DEFAULT_AI_MODEL;

  try {
    const suggestions = await callBazeProofread({
      apiKey: serverApiKey,
      model,
      text,
      styleMode: body.styleMode || '변경 안 함 (원문 유지)',
      grammarRules: Array.isArray(body.grammarRules) ? body.grammarRules : [],
      customTerms: Array.isArray(body.customTerms) ? body.customTerms : [],
    });

    return NextResponse.json({ suggestions });
  } catch (err) {
    const typed = err as Error & { status?: number; detail?: string };
    const status = typeof typed?.status === 'number' ? typed.status : 502;
    console.error('Server AI proofread error:', err);

    if (status === 429) {
      return NextResponse.json(
        {
          code: 'UPSTREAM_RATE_LIMIT',
          message: formatAIErrorMessage(429, model, typed.detail),
        },
        { status: 429 }
      );
    }

    if (status === 401 || status === 402 || status === 403 || status === 404) {
      return NextResponse.json(
        {
          code: `UPSTREAM_${status}`,
          message: formatAIErrorMessage(status, model, typed.detail),
        },
        { status }
      );
    }

    return NextResponse.json(
      {
        code: 'AI_ERROR',
        message: formatAIErrorMessage(status, model, typed.detail),
      },
      { status: 502 }
    );
  }
}
