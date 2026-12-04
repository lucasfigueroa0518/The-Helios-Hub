import { isStoryVertical } from '@/lib/social-hub/story-types';
import type { HubPost } from '@/lib/social-hub/types';
import { clock, dayWord } from '@/lib/social-hub/views/format';
import { nyDateOf, nyDayStart } from '@/lib/social-hub/time';
import { PLAN, windowRange } from '@/lib/social-hub/views/plan';
import { lastMissedBooking } from '@/lib/social-hub/views/week';

/**
 * The time line on a Today's Content card: when it posts (or posted); "Being
 * made"; for a Stories set waiting for Approve, when its window is (B4:
 * Stories book a minute only once approved); otherwise "No slot yet". Once the series window has closed today, approving
 * can no longer post it, so it says plain "No slot yet".
 */
export function cardTimeLine(post: HubPost, now: Date): string {
  const when = post.postedAt ?? post.publishAt;
  if (when) return clock(when);
  if (post.status === 'generating') return 'Being made';
  // Booked, and the slot passed without it (the publisher's sweep): say so rather than "No slot yet".
  const missed = post.status === 'ready' ? lastMissedBooking(post) : null;
  if (missed?.publishAt) return missed.nyDate === nyDateOf(now) ? `${clock(missed.publishAt)} slot passed` : `${dayWord(missed.nyDate!, now)} ${clock(missed.publishAt)} slot passed`;
  if (isStoryVertical(post.vertical) && post.status === 'ready' && !post.approval.approvedAt) {
    // Each Stories-format type has its one series' window (SS-1).
    const w = PLAN[post.vertical][0];
    if (w && now.getTime() < nyDayStart(nyDateOf(now)!).getTime() + w.endMinute * 60_000) return `No slot yet · posts ${windowRange(w)} once approved`;
  }
  return 'No slot yet';
}
