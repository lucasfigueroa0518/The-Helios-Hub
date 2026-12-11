import { reviewDeps } from '../deps';
import { handleApprove } from '../handlers';
import { respond } from '../respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Approve a Wild Card post into the stock (decision 5); the type's action writes the review state and the spine approval. */
export async function POST(request: Request) {
  return respond(request, async (body, by) => handleApprove(await reviewDeps(), body, by));
}
