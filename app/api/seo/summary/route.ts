import { NextRequest, NextResponse } from 'next/server';

import { loadSeoSummary } from '@/lib/seo/load-summary';
import { getSession } from '@/lib/session';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { searchParams } = new URL(request.url);
    return NextResponse.json(await loadSeoSummary(searchParams));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to load SEO summary';
    const status = /from must/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
