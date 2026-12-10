/**
 * Posts open in the drawer only (planning/Design System/migration-03-drawer-only.md): a post's own address
 * lands on a list with the post open over it. Pure; runs on the preview fixture.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { onPoolPage } from '@/components/content-type/pool/pool-data';
import { HUB_BASE, PREVIEW_BASE } from '@/lib/social-hub/links';
import { verticalInfo } from '@/lib/social-hub/verticals';
import { postLanding } from '@/lib/social-hub/views/post-landing';
import { FIXTURE_NOW, previewDataset } from '@/tests/fixtures/social-hub/preview-dataset';

const dataset = previewDataset();
const recent = dataset.posts.find((p) => p.vertical !== 'reels' && onPoolPage(p, FIXTURE_NOW))!;
const old = dataset.posts.find((p) => p.vertical !== 'reels' && !onPoolPage(p, FIXTURE_NOW));
const enc = (id: string) => encodeURIComponent(id);

test('no from: a recent post opens on its type page, in the side panel', () => {
  assert.equal(postLanding(dataset, PREVIEW_BASE, enc(recent.id), undefined, FIXTURE_NOW), `${PREVIEW_BASE}/type/${recent.vertical}?post=${enc(recent.id)}`);
  assert.equal(postLanding(dataset, HUB_BASE, enc(recent.id), undefined, FIXTURE_NOW), `${verticalInfo(recent.vertical).href}?post=${enc(recent.id)}`);
});

test('no from: a post its type page does not hold opens in the drawer on Content', () => {
  if (!old) return;
  assert.equal(postLanding(dataset, PREVIEW_BASE, enc(old.id), undefined, FIXTURE_NOW), `${PREVIEW_BASE}?open=${enc(old.id)}`);
});

test('from a hub list: back to that list with the drawer open, other parameters kept', () => {
  const from = `${PREVIEW_BASE}/calendar?view=week`;
  assert.equal(postLanding(dataset, PREVIEW_BASE, enc(recent.id), from, FIXTURE_NOW), `${PREVIEW_BASE}/calendar?view=week&open=${enc(recent.id)}`);
});

test('from a type page: back to it with the side panel open', () => {
  assert.equal(postLanding(dataset, HUB_BASE, enc(recent.id), '/carousels', FIXTURE_NOW).startsWith('/carousels?post='), true);
});

test('an unknown post or a foreign from: Content, with the drawer saying it is gone', () => {
  assert.equal(postLanding(dataset, HUB_BASE, 'carousels%3Anope', 'https://evil.example/x', FIXTURE_NOW), `${HUB_BASE}?open=carousels%3Anope`);
});
