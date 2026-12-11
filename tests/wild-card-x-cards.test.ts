/**
 * X post cards (lib/wild-card/generator/x-cards.ts): cards drawn from stub XCardDeps (a ready card
 * and its sizes, the exact words, light and dark, the first photo, a miss to the fallback, the
 * initial for a missing avatar) and X's two answers read offline. Renders with local Chromium;
 * nothing leaves the process.
 *
 * Run: npx tsx --test tests/wild-card-x-cards.test.ts
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import type { Browser } from 'playwright';

import { imageSize } from '@/lib/wild-card/generator/images';
import { closeBrowser, openBrowser } from '@/lib/wild-card/generator/render';
import type { AssetRow } from '@/lib/wild-card/generator/types';
import {
  parseOembed,
  STUB_X_POST,
  stubXCardDeps,
  X_CARD_CSS_W,
  X_CARD_SCALE,
  xCardHtml,
  xCardTheme,
  xPostCard,
  xPostFrom,
  xStatusLink,
  type EmbedTweet,
  type XCardDeps,
  type XPost,
  type XPostAnswer,
} from '@/lib/wild-card/generator/x-cards';

const TMP = mkdtempSync(path.join(tmpdir(), 'wc-x-cards-'));
let browser: Browser;
before(async () => {
  browser = await openBrowser();
});
after(async () => {
  await closeBrowser(browser);
  rmSync(TMP, { recursive: true, force: true });
});

let n = 0;
const LINK = 'https://x.com/stubauthor/status/2124464633490850164';
const row = (how: string): AssetRow => ({ element: 'quoted post', tool: 'X post cards', how, inputs: [], fallback: 'a plain quote card', usableWhen: 'always', okToShow: 'a public post, quoted' });
const card = (how: string, deps: XCardDeps = stubXCardDeps()) => xPostCard({ row: row(how), outDir: path.join(TMP, `post-${++n}`), browser: async () => browser, deps });
const asPost = (a: XPostAnswer): XPost => {
  if ('problem' in a) throw new Error(a.problem);
  return a;
};

/** RGBA of one pixel of a PNG. */
async function pixel(file: string, x: number, y: number): Promise<number[]> {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
}
const near = (a: number[], b: number[], tol = 14) => a.every((v, i) => Math.abs(v - b[i]!) <= tol);
/** The avatar's centre on the PNG: card border 1 + padding (24 across, 22 down) + half the 56 px avatar, at 2x. */
const AVATAR_AT: [number, number] = [(1 + 24 + 28) * X_CARD_SCALE, (1 + 22 + 28) * X_CARD_SCALE];
const STUB_AVATAR = [255, 94, 26, 255];

test('x cards: a ready card has a file and sizes, transparent corners and the avatar; nothing paid', async () => {
  const a = await card(LINK);
  assert.equal(a.status, 'ready', a.note);
  assert.ok(a.file && existsSync(a.file) && a.file.endsWith(path.join('assets', 'quoted-post.png')), a.file ?? '');
  assert.deepEqual(imageSize(readFileSync(a.file!)), { width: a.width, height: a.height });
  assert.equal(a.width, X_CARD_CSS_W * X_CARD_SCALE);
  assert.ok(a.height! > 300 && a.height! < 1400, `height ${a.height}`);
  assert.equal(a.costUsd, 0);
  assert.equal(a.frame, null);
  assert.equal(a.source, LINK);
  assert.match(a.note, /X post card from X's embed: @stubauthor, 9:41 AM · Dec 7, 2026, light, avatar from X/);
  assert.equal((await pixel(a.file!, 0, 0))[3], 0, 'corners are transparent');
  assert.ok(near(await pixel(a.file!, ...AVATAR_AT), STUB_AVATAR), 'the avatar is drawn');
});

test("x cards: the exact words survive (line breaks, decoded entities, emoji), from X's answer to the card", async () => {
  const html =
    '<blockquote class="twitter-tweet" data-dnt="true"><p lang="en" dir="ltr">Tom &amp; Jerry&#39;s &quot;plan&quot; &lt;3 &#128512; &#55357;&#56832; 😀 <br><br>Line three ' +
    '<a href="https://x.com/hashtag/AI?src=hash&amp;ref_src=twsrc%5Etfw">#AI</a> see <a href="https://t.co/abc">https://t.co/abc</a> <a href="https://t.co/pic1">pic.twitter.com/pic1</a></p>' +
    '&mdash; Some One (@someone) <a href="https://x.com/someone/status/123?ref_src=twsrc%5Etfw">December 1, 2026</a></blockquote>';
  const oembed = { url: 'https://x.com/someone/status/123', author_name: 'Some One', author_url: 'https://x.com/someone', html };
  const parsed = parseOembed(oembed);
  assert.equal(parsed?.handle, 'someone');
  assert.equal(parsed?.date, 'December 1, 2026');
  const link = xStatusLink('https://x.com/someone/status/123')!;

  // The oEmbed answer alone: X's words, the photo link X never shows dropped, its t.co link as written.
  const bare = asPost(xPostFrom({ link, oembed, tweet: null }));
  assert.equal(bare.text, 'Tom & Jerry\'s "plan" <3 😀 😀 😀 \n\nLine three #AI see https://t.co/abc');
  assert.equal(bare.date, 'December 1, 2026');
  assert.equal(bare.verified, null);
  assert.equal(bare.avatarUrl, null);
  assert.match(bare.notes!.join('; '), /embed page gave no details/);

  // With the embed page's data: the link's short form, the check, the square avatar, the first photo, the time.
  const tweet: EmbedTweet = {
    id_str: '123',
    created_at: '2026-12-01T17:05:00.000Z',
    user: { name: 'Some One', screen_name: 'someone', is_blue_verified: true, profile_image_url_https: 'https://pbs.twimg.com/profile_images/1/abc_normal.jpg', profile_image_shape: 'Square' },
    entities: { urls: [{ url: 'https://t.co/abc', display_url: 'example.com/a-long-pa…', expanded_url: 'https://example.com/a-long-path' }], media: [{ url: 'https://t.co/pic1' }] },
    mediaDetails: [
      { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/XYZ.jpg' },
      { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/XYZ2.jpg' },
    ],
  };
  const full = asPost(xPostFrom({ link, oembed, tweet }));
  assert.equal(full.text, 'Tom & Jerry\'s "plan" <3 😀 😀 😀 \n\nLine three #AI see example.com/a-long-pa…');
  assert.deepEqual(full.links!.map(([a, b]) => full.text.slice(a, b)), ['#AI', 'example.com/a-long-pa…']);
  assert.equal(full.date, '12:05 PM · Dec 1, 2026');
  assert.equal(full.verified, 'blue');
  assert.equal(full.avatarShape, 'square');
  assert.equal(full.photoUrl, 'https://pbs.twimg.com/media/XYZ?format=jpg&name=large');
  assert.match(full.notes!.join('; '), /first of its 2 photos/);

  // The card shows exactly those words: the maker's read-back check passes, and the page holds them.
  const a = await card(LINK, stubXCardDeps({ post: { text: full.text, links: full.links } }));
  assert.equal(a.status, 'ready', a.note);
  const page = await browser.newPage();
  try {
    await page.setContent(xCardHtml({ post: { ...STUB_X_POST, text: full.text, links: full.links }, theme: 'light', avatar: null, photo: null }));
    assert.equal(await page.locator('[data-x-text]').textContent(), full.text);
    assert.deepEqual(await page.locator('[data-x-text] .l').allTextContents(), ['#AI', 'example.com/a-long-pa…']);
  } finally {
    await page.close();
  }
});

test('x cards: light and dark both render; only the words around the link ask for dark', async () => {
  const light = await card(LINK);
  const dark = await card(`${LINK} dark`);
  for (const a of [light, dark]) assert.equal(a.status, 'ready', a.note);
  assert.match(light.note, /, light, /);
  assert.match(dark.note, /, dark, /);
  // The card's ground, in its right padding halfway down.
  const ground = (a: typeof light) => pixel(a.file!, a.width! - 24, Math.floor(a.height! / 2));
  assert.ok(near(await ground(light), [255, 255, 255, 255]), 'light ground is white');
  assert.ok(near(await ground(dark), [0, 0, 0, 255]), 'dark ground is black');
  assert.equal(xCardTheme('https://x.com/darkroom/status/1'), 'light');
  assert.equal(xCardTheme('https://x.com/a/status/1?ref=dark'), 'light');
  assert.equal(xCardTheme('Dark card: https://x.com/a/status/1'), 'dark');
});

test("x cards: the post's first photo is drawn under its words", async () => {
  const plain = await card(LINK);
  const withPhoto = await card(LINK, stubXCardDeps({ post: { photoUrl: 'stub://photo' } }));
  assert.equal(withPhoto.status, 'ready', withPhoto.note);
  assert.match(withPhoto.note, /with its photo/);
  // A 3:2 photo across the 500 px column (its border inside that shape) and its 16 px margin, at 2x.
  const added = withPhoto.height! - plain.height!;
  assert.ok(Math.abs(added - (16 + 500 * (800 / 1200)) * X_CARD_SCALE) <= 4, `the photo added ${added} px`);
  // 20 px above the photo's bottom edge (border, padding, date line and its margin below it).
  const inPhoto = await pixel(withPhoto.file!, Math.floor(withPhoto.width! / 2), withPhoto.height! - (1 + 20 + 25 + 18 + 1 + 20) * X_CARD_SCALE);
  assert.ok(near(inPhoto, [40, 70, 110, 255]), `photo pixel ${inPhoto.join(',')}`);
});

test('x cards: no post from X, or no status link, gives the fallback', async () => {
  const gone = await card(LINK, stubXCardDeps({ problem: "X's embed service has no public post at this link" }));
  assert.equal(gone.status, 'fallback');
  assert.equal(gone.file, null);
  assert.match(gone.note, /no public post/);

  let asked = 0;
  const counting: XCardDeps = { ...stubXCardDeps(), fetchPost: async (url, o) => (asked++, stubXCardDeps().fetchPost(url, o)) };
  for (const how of ['https://x.com/stubauthor', 'https://fixupx.com/a/status/1', 'a quote card of the post']) {
    const a = await card(how, counting);
    assert.equal(a.status, 'fallback', how);
    assert.match(a.note, /status link in how/);
  }
  assert.equal(asked, 0, 'no status link: X is never asked');

  const empty = await card(LINK, stubXCardDeps({ post: { text: '  ', photoUrl: null } }));
  assert.equal(empty.status, 'fallback');
  assert.match(empty.note, /no words or photo/);

  assert.equal(xStatusLink('see twitter.com/Some_One/statuses/123?s=20.')?.url, 'https://x.com/Some_One/status/123');
  assert.equal(xStatusLink('https://mobile.twitter.com/i/web/status/99')?.url, 'https://x.com/i/status/99');
  assert.equal(xStatusLink('https://x.com/a/status/5/photo/1 dark')?.id, '5');
});

test("x cards: a missing avatar gives the name's initial", async () => {
  for (const deps of [stubXCardDeps({ post: { avatarUrl: null } }), stubXCardDeps({ images: false })]) {
    const a = await card(LINK, deps);
    assert.equal(a.status, 'ready', a.note);
    assert.match(a.note, /avatar is the name's initial/);
    assert.ok(!near(await pixel(a.file!, ...AVATAR_AT), STUB_AVATAR), 'no picture where the avatar goes');
  }
  const html = xCardHtml({ post: { ...STUB_X_POST, name: '🚀 rocket person', avatarUrl: null }, theme: 'light', avatar: null, photo: null });
  assert.match(html, /data-initial><span class="initial">R<\/span>/);
});
