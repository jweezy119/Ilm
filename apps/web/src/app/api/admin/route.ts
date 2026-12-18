import { NextRequest } from 'next/server';
import { proxyAdmin } from '@/lib/admin-proxy';

export async function GET(request: NextRequest) {
  return proxyAdmin(request, []);
}
export async function POST(request: NextRequest) {
  return proxyAdmin(request, []);
}
export async function PUT(request: NextRequest) {
  return proxyAdmin(request, []);
}
export async function PATCH(request: NextRequest) {
  return proxyAdmin(request, []);
}
export async function DELETE(request: NextRequest) {
  return proxyAdmin(request, []);
}
