import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  adminCookieOptions,
  adminTokenMatches,
  createAdminSession,
} from '@/lib/admin-session';

const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 10;
const attempts = new Map<string, { count: number; resetAt: number }>();

function limited(ip: string): boolean {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt < now) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.count += 1;
  if (entry.count > MAX_ATTEMPTS) return true;
  if (attempts.size > 10_000) attempts.clear();
  return false;
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === 'string' ? body.token : '';
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  if (limited(ip)) {
    return NextResponse.json(
      { success: false, error: { code: 'RATE_LIMITED', message: 'Too many admin attempts' } },
      { status: 429 }
    );
  }

  if (!adminTokenMatches(token)) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid admin token' } },
      { status: 401 }
    );
  }

  const session = createAdminSession();
  if (!session) {
    return NextResponse.json(
      { success: false, error: { code: 'ADMIN_NOT_CONFIGURED', message: 'Admin session secret is not configured' } },
      { status: 503 }
    );
  }

  const response = NextResponse.json({ success: true });
  response.cookies.set(ADMIN_SESSION_COOKIE, session, adminCookieOptions());
  return response;
}
