import { NextResponse } from 'next/server';

import { getSession } from '@/lib/session';

import { seedDeps } from '../deps';
import { handleSeed, MAX_IMAGES, type SeedImage } from '../handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Seed a Wild Card post (decisions 9, 11, 12): multipart form with topic, link, format, notes and up to six images.
 * The images go to the bucket under the seed's id; the seed row is queued for the Wild Card worker, which makes the
 * post at once under seed_cap_usd. The click is the approval for that one seed's spend. Nothing runs here.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Send the seed as a form.' }, { status: 400 });
  }
  const files = form.getAll('images').filter((f): f is File => typeof f !== 'string').slice(0, MAX_IMAGES + 1);
  const images: SeedImage[] = await Promise.all(files.map(async (f) => ({ type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) })));
  try {
    const out = await handleSeed(await seedDeps(), { topic: form.get('topic'), link: form.get('link'), format: form.get('format'), notes: form.get('notes'), images }, session.email);
    return NextResponse.json(out.body, { status: out.status });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
