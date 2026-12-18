// Even rotation of hooks (Lucas, 2026-12-18: no hook dominates). balancedOptions in hooks/eligibility.ts. Pure; no model.
import assert from 'node:assert/strict';
import test from 'node:test';

import { BALANCE_SLACK, balancedOptions, type HookOption } from '@/lib/reel-ai-drama/hooks/eligibility';

const opt = (id: string) => ({ id, meaning: '', needs: '', assets: [] }) as unknown as HookOption;
const ids = (os: HookOption[]) => os.map((o) => o.id).sort();

test('a hook used more than the slack above the least-used option is not offered', () => {
  const recent = ['fight_night', 'x', 'y', 'fight_night', 'z', 'q', 'fight_night', 'r', 's', 'courtroom'];
  const out = balancedOptions([opt('fight_night'), opt('courtroom'), opt('boardroom')], recent);
  assert.deepEqual(ids(out), ['boardroom', 'courtroom']);
});

test('a reel is never left without a hook', () => {
  assert.equal(balancedOptions([opt('fight_night')], ['fight_night', 'fight_night']).length, 1);
});

test('over many reels every hook that always qualifies is used evenly', () => {
  const all = ['fight_night', 'courtroom', 'boardroom', 'departures', 'trading_floor', 'server_hall', 'home_movie', 'coin_toss', 'lock_screen', 'interrogation', 'slide_carousel', 'wall_of_screens'];
  const recent: string[] = [];
  // a director that always prefers the first offered option (the worst case for balance)
  for (let n = 0; n < 120; n++) recent.unshift(balancedOptions(all.map(opt), recent)[0]!.id);
  const counts = all.map((h) => recent.slice(0, 40).filter((r) => r === h).length);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= BALANCE_SLACK + 1, `counts ${counts.join(',')}`);
});
