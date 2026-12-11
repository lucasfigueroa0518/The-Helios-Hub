import { mediaBucket } from '@/lib/media-bucket';
import { PHOTO_BANK_BUCKET } from '@/lib/media-library/types';
import { getSession } from '@/lib/session';

import { revisionAttachment } from './handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bucket = mediaBucket(PHOTO_BANK_BUCKET);

export const POST = revisionAttachment({
  session: getSession,
  upload: (p, body, type) => bucket.upload(p, body, type),
  sign: (p, expiresIn) => bucket.sign(p, expiresIn),
});
