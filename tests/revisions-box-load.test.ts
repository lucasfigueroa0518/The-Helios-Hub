/**
 * The revision box's first load, mounted in a fake browser (jsdom): a load that fails must not leave the box on
 * "Loading changes…" forever. It says so and offers Try again, which loads the box (2026-12-13).
 * No network: fetch is a stub.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { JSDOM } from 'jsdom';
import * as ReactNs from 'react';
import { createElement } from 'react';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' });
const g = globalThis as Record<string, unknown>;
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  if (k in dom.window) Object.defineProperty(g, k, { value: (dom.window as unknown as Record<string, unknown>)[k], configurable: true, writable: true });
}
g.IS_REACT_ACT_ENVIRONMENT = true;
// tsx compiles TSX in the classic runtime, which reads React from scope.
g.React = ReactNs;

const tick = () => new Promise((r) => setTimeout(r, 0));

test('a first load that fails offers Try again instead of loading forever; Try again loads the box', async () => {
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { AppRouterContext } = await import('next/dist/shared/lib/app-router-context.shared-runtime');
  const { RevisionBox } = await import('@/components/social-hub/post/RevisionBox');
  const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };

  let fail = true;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    if (fail) throw new TypeError('network down');
    return new Response(JSON.stringify({ rows: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const root = createRoot(document.getElementById('root')!);
    await act(async () => {
      root.render(createElement(AppRouterContext.Provider, { value: router as never }, createElement(RevisionBox, { vertical: 'stories', refs: { setId: 'x' }, lock: null })));
      await tick();
    });
    const box = () => document.getElementById('root')!.textContent ?? '';
    assert.match(box(), /Couldn’t load this post’s changes/);
    assert.doesNotMatch(box(), /Loading changes…/);
    const retry = [...document.querySelectorAll('button')].find((b) => /Try again/.test(b.textContent ?? ''));
    assert.ok(retry, 'a Try again button');

    fail = false;
    await act(async () => {
      retry!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      await tick();
    });
    assert.doesNotMatch(box(), /Couldn’t load/);
    assert.ok(document.querySelector('textarea'), 'the box is ready to type in');
    await act(async () => root.unmount());
  } finally {
    globalThis.fetch = realFetch;
  }
});
