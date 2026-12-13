import { NextResponse } from 'next/server';

import { getSession } from '@/lib/session';

import type { Result } from './handlers';

/** A signed-in person's JSON POST through one handler; anything thrown is a 500 with its message (or the error's status). */
export async function respond(request: Request, run: (body: Record<string, unknown>, by: string) => Promise<Result>): Promise<Response> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as unknown;
  try {
    const out = await run(body && typeof body === 'object' ? (body as Record<string, unknown>) : {}, session.email);
    return NextResponse.json(out.body, { status: out.status });
  } catch (error) {
    const status = (error as { status?: number } | null)?.status ?? 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status });
  }
}
