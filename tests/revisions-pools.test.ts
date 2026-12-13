/** The shared swap pick (lib/revisions/toolbox/pools.ts): the `most` topic match, and the default and `all` modes unchanged. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { pickItem } from '@/lib/revisions/toolbox/pools';

const items = [
  { headline: 'Google opens Gemini to schools' },
  { headline: 'OpenAI raises new funding at a record valuation' },
  { headline: 'OpenAI opens a London office' },
];

test("match 'most': the item with the most topic words wins, if it holds at least half of them", () => {
  const p = pickItem(items, { topic: 'OpenAI funding news' }, { match: 'most' });
  assert.ok('item' in p);
  assert.equal(p.item, items[1]);
  assert.ok('none' in pickItem(items, { topic: 'Microsoft Azure funding news' }, { match: 'most' }));
});

test("the default and 'all' matches are unchanged", () => {
  assert.ok('none' in pickItem(items, { topic: 'OpenAI funding news' }, { match: 'all' }));
  const best = pickItem(items, { topic: 'OpenAI office' });
  assert.ok('item' in best && best.item === items[2]);
});
