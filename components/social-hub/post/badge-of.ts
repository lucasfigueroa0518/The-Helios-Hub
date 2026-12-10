import type { BadgeState } from '@/components/ui/parts';
import type { PostState } from '@/lib/social-hub/views/state';

/** The hub's post state → the badge part: loud only for Needs you and Failed (pick 11, F); the rest quiet. */
export function badgeOf(state: Pick<PostState, 'id' | 'tone'>): BadgeState {
  if (state.tone === 'needs') return 'needs';
  if (state.tone === 'failed') return 'failed';
  if (state.id === 'in_production' || state.id === 'posting') return 'making';
  if (state.id === 'scheduled' || state.id === 'slot_booked') return 'scheduled';
  if (state.id === 'published') return 'published';
  return 'idea';
}
