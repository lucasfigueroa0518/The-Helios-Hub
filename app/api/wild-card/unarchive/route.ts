import { reviewDeps } from '../deps';
import { handleUnarchive } from '../handlers';
import { respond } from '../respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Unarchive a Wild Card post: back to waiting for review (unless it posted or its moment passed). */
export async function POST(request: Request) {
  return respond(request, async (body, by) => handleUnarchive(await reviewDeps(), body, by));
}
