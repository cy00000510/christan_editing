import { NextResponse } from 'next/server';
import { isServerAuthConfigured, verifyBearerToken } from '@/lib/firebaseAdmin';

export async function GET(request: Request) {
  const serverAiConfigured = Boolean(process.env.BAZE_API_KEY || process.env.GEMINI_API_KEY);
  const authConfigured = isServerAuthConfigured();

  if (!authConfigured) {
    return NextResponse.json({
      configured: false,
      unlimited: true,
      message: 'Firebase 프로젝트 ID가 설정되지 않았습니다.',
    });
  }

  try {
    await verifyBearerToken(request.headers.get('authorization'));
    return NextResponse.json({
      configured: serverAiConfigured,
      unlimited: true,
    });
  } catch {
    return NextResponse.json(
      { code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
      { status: 401 }
    );
  }
}
