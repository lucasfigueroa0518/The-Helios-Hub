import { makeDeps } from '../deps';
import { handleMakeNow } from '../handlers';
import { respond } from '../respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Make it on one idea: queues a make_now run for the Wild Card worker (decision 15). The click approves that post's capped spend (seed_cap_usd). */
export async function POST(request: Request) {
  return respond(request, async (body, by) => handleMakeNow(await makeDeps(), body, by));
}
