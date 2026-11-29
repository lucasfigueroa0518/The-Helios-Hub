import test from 'node:test';
import assert from 'node:assert/strict';
import { isEventsTrack, sfxStart } from '../explainers/hyperframes-skills/faceless-explainer/scripts/lib/sfx-start.mjs';
import { withEventsTrack } from '../explainers/world-kit/sound.mjs';

// A reel without the opener: frames start at 2 (no frame 1).
const noOpener = new Map([
  [2, { start: 0 }],
  [3, { start: 6.4 }],
]);

test('the events track plays from reel time 0 when there is no frame 1', () => {
  const meta = withEventsTrack({ sfx: [] }, 52.37);
  const cue = meta.sfx.find(isEventsTrack);
  assert.ok(cue, 'sound.mjs writes the events track');
  assert.equal(sfxStart(cue, noOpener), 0);
});

test('the events track keeps its offset and ignores its frame', () => {
  assert.equal(sfxStart({ frame: 1, offset_s: 0.25, source: 'host', role: 'events' }, noOpener), 0.25);
});

test('other cues still hang on their frame', () => {
  assert.equal(sfxStart({ frame: 3, offset_s: 0.5, file: 'assets/sfx/x.mp3' }, noOpener), 6.9);
  assert.equal(sfxStart({ frame: 1, offset_s: 0, file: 'assets/sfx/x.mp3' }, noOpener), null, 'an unmounted frame is still skipped');
});
