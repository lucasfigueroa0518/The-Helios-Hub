import { reviewDeps } from '../deps';
import { handleArchive } from '../handlers';
import { respond } from '../respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Archive a Wild Card post with an optional one-line reason (decision 8). It won't post; any waiting slot opens. */
export async function POST(request: Request) {
  return respond(request, async (body, by) => handleArchive(await reviewDeps(), body, by));
}
