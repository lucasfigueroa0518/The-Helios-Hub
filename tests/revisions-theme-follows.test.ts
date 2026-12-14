import assert from 'node:assert/strict';
import test from 'node:test';

import { themeFollows } from '@/lib/revisions/toolbox/theme-follows';

const m = (o: Record<string, string>) => new Map(Object.entries(o));

test('themeFollows: only changed elements, one line for every color', () => {
  const f = themeFollows(m({ a: 'orange', b: 'orange' }), m({ a: 'white', b: 'orange' }), 'backdrop', 'its accent colors');
  assert.deepEqual(f, [{ element: 'a', what: 'look', why: "the template's styling for the white backdrop (its accent colors)" }]);
});

test('themeFollows: a line per color and the frame name the check sees (revision 8b2c76e6)', () => {
  const restyles = (c: string) => (c === 'white' ? 'the date line in green; the logo with no white ring' : 'other');
  const f = themeFollows(m({ a: 'orange' }), m({ a: 'white' }), 'backdrop', restyles, m({ a: 'frame 1 (opener)' }));
  assert.equal(f[0]!.why, "the template's styling for the white backdrop on frame 1 (opener) (the date line in green; the logo with no white ring)");
  // No label for the element: no "on …".
  const g = themeFollows(m({ x: 'black' }), m({ x: 'green' }), 'canvas', restyles, m({}));
  assert.equal(g[0]!.why, "the template's styling for the green canvas (other)");
});
