import { createVerify } from 'node:crypto';
import { initializeApp, getApps, cert, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

function getAdminConfig() {
  const projectId =
    process.env.FIREBASE_ADMIN_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const rawPrivateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  const privateKey = rawPrivateKey ? rawPrivateKey.replace(/\\n/g, '\n') : undefined;

  return { projectId, clientEmail, privateKey };
}

function hasServiceAccountConfig(): boolean {
  const { projectId, clientEmail, privateKey } = getAdminConfig();
  return Boolean(projectId && clientEmail && privateKey);
}

/** Server auth verification works with either service account credentials or just projectId. */
export function isServerAuthConfigured(): boolean {
  const { projectId } = getAdminConfig();
  return Boolean(projectId);
}

function getAdminApp(): App {
  if (getApps().length > 0) {
    return getApps()[0];
  }
  const { projectId, clientEmail, privateKey } = getAdminConfig();
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('FIREBASE_ADMIN_NOT_CONFIGURED');
  }
  return initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
  });
}

function decodeBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error('FAILED_TO_FETCH_CERTS');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  cachedCerts = certs;
  cachedCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

async function verifyIdTokenWithGoogleCerts(
  idToken: string,
  projectId: string
): Promise<VerifiedFirebaseUser> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('UNAUTHORIZED');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
    exp?: number;
    iat?: number;
    auth_time?: number;
    aud?: string;
    iss?: string;
    sub?: string;
    email?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('UNAUTHORIZED');
  }

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('UNAUTHORIZED');
  }

  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const isValidSig = verifier.verify(certPem, decodeBase64Url(sigB64));
  if (!isValidSig) {
    throw new Error('UNAUTHORIZED');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const clockSkewSec = 60;

  if (
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + clockSkewSec ||
    typeof payload.auth_time !== 'number' ||
    payload.auth_time > nowSec + clockSkewSec ||
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== 'string' ||
    !payload.sub
  ) {
    throw new Error('UNAUTHORIZED');
  }

  return {
    uid: payload.sub,
    email: payload.email,
  };
}

/** Verify Bearer ID token from Authorization header. */
export async function verifyBearerToken(authHeader: string | null): Promise<VerifiedFirebaseUser> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHORIZED');
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    throw new Error('UNAUTHORIZED');
  }

  if (hasServiceAccountConfig()) {
    const decoded = await getAuth(getAdminApp()).verifyIdToken(idToken);
    return { uid: decoded.uid, email: decoded.email };
  }

  const { projectId } = getAdminConfig();
  if (!projectId) {
    throw new Error('SERVER_NOT_CONFIGURED');
  }

  return verifyIdTokenWithGoogleCerts(idToken, projectId);
}
