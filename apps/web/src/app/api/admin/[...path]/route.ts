import { NextRequest } from 'next/server';
import { proxyAdmin } from '@/lib/admin-proxy';

type AdminParams = { params: Promise<{ path: string[] }> };

async function handler(request: NextRequest, { params }: AdminParams) {
  const { path } = await params;
  return proxyAdmin(request, path);
}

export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE };
