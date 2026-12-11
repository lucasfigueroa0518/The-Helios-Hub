import { NextResponse, type NextRequest } from 'next/server';

import { botHealth, updateSettings } from '@/lib/comments/store';
import { PLATFORMS, type Platform } from '@/lib/comments/types';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function db() {
  const { dbQuery } = await import('@/lib/db');
  return (text: string, params?: unknown[]) => dbQuery(text, params);
}

const platformOf = (v: unknown): Platform => (PLATFORMS.includes(v as Platform) ? (v as Platform) : 'instagram');

/** The Health page's comment bot card: switches, today's spend against the cap, and counts. */
export async function GET(request: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  try {
    return NextResponse.json({ bot: await botHealth(await db(), platformOf(request.nextUrl.searchParams.get('platform'))) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

/** Turn the bot on or off, and auto-send for laughs and thank-yous. */
export async function POST(request: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { platform?: unknown; enabled?: unknown; autoSend?: unknown };
  const patch = {
    enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
    autoSend: typeof body.autoSend === 'boolean' ? body.autoSend : undefined,
  };
  if (patch.enabled === undefined && patch.autoSend === undefined) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
  const query = await db();
  const platform = platformOf(body.platform);
  await updateSettings(query, platform, patch);
  return NextResponse.json({ bot: await botHealth(query, platform) });
}
