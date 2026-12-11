import { NextResponse, type NextRequest } from 'next/server';

import { commentsForPost, tapComment } from '@/lib/comments/store';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_REPLY = 2200;

async function db() {
  const { dbQuery } = await import('@/lib/db');
  return (text: string, params?: unknown[]) => dbQuery(text, params);
}

/** The comments on one post (by its permalink), for the post drawer's Comments section. */
export async function GET(request: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  const permalink = request.nextUrl.searchParams.get('permalink');
  if (!permalink) return NextResponse.json({ error: 'Missing permalink.' }, { status: 400 });
  try {
    return NextResponse.json({ comments: await commentsForPost(await db(), permalink) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

/** Send (approve, optionally edited) or skip one reply. The worker sends it within its send rules. */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { id?: unknown; action?: unknown; text?: unknown };
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Unknown comment.' }, { status: 400 });
  if (body.action !== 'approve' && body.action !== 'skip') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  const text = typeof body.text === 'string' ? body.text.slice(0, MAX_REPLY) : undefined;
  const result = await tapComment(await db(), id, body.action, session.email, text);
  return result.ok ? NextResponse.json({ comment: result.row }) : NextResponse.json({ error: result.error }, { status: 409 });
}
