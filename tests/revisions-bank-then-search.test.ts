/**
 * The one photo route for revisions (lib/revisions/toolbox/engines/bank-then-search.ts): the photo bank, then a
 * targeted Commons and NASA search. Offline: the bank is a stub reader and the archives' fetch is canned.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { findBankThenSearch, searchWords } from '@/lib/revisions/toolbox/engines/bank-then-search';
import type { BankHit, BankReader } from '@/lib/media-library/reader';
import type { PhotoDeps } from '@/lib/photos/types';

const SIZE = { width: 1080, height: 1350 };

const hit = (o: Partial<BankHit> = {}): BankHit => ({
  photoId: 'p1', url: 'https://bank.test/a.jpg', urls: ['https://bank.test/a.jpg'], source: 'commons', lane: 'scene' as BankHit['lane'], credit: 'A. Person / Wikimedia Commons',
  licence: 'open', title: 'A data center', date: null, width: 1600, height: 1200, qids: [], subjects: [], tags: ['data center'], overlap: 1, faces: null, plate: null, ...o,
});

function bankOf(hits: BankHit[], calls: string[] = []): BankReader {
  return { mode: async () => 'on' as never, find: async (q) => (calls.push(q.query), hits) };
}

const commonsPage = {
  query: { pages: [{ title: 'File:Server room.jpg', imageinfo: [{ descriptionurl: 'https://commons.test/File:Server_room.jpg', thumburl: 'https://upload.test/server.jpg', width: 1500, height: 1000, extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'Ann Lee' }, ObjectName: { value: 'Server room' } } }] }] },
};
const commons = (urls: string[] = []): typeof fetch =>
  (async (input: Parameters<typeof fetch>[0]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    urls.push(url);
    return new Response(JSON.stringify(/commons\.wikimedia/.test(url) ? commonsPage : { collection: { items: [] } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

const deps = (o: { bank?: BankReader | null; http?: typeof fetch }): PhotoDeps => ({ now: () => new Date('2026-12-13T12:00:00Z'), fetch: o.http ?? commons(), bank: o.bank ?? null });

test('bank hit wins, and the query is written from what plus the words given', async () => {
  const asked: string[] = [];
  const urls: string[] = [];
  const got = await findBankThenSearch({ what: 'Crusoe builds data centers', query: 'data center at night', size: SIZE, deps: deps({ bank: bankOf([hit()], asked), http: commons(urls) }) });
  assert.equal(got?.source, 'bank');
  assert.equal(got?.url, 'https://bank.test/a.jpg');
  assert.match(got!.credit, /A\. Person/);
  assert.equal(asked[0], 'data center night', 'the first rung drops the stopwords');
  assert.equal(urls.length, 0, 'the archives are not searched when the bank answers');
  assert.equal(searchWords({ what: 'Crusoe builds data centers' }), 'Crusoe builds data centers');
});

test('falls to commons when the bank is empty', async () => {
  const got = await findBankThenSearch({ what: 'a server room', size: SIZE, deps: deps({ bank: bankOf([]) }) });
  assert.equal(got?.source, 'commons');
  assert.equal(got?.url, 'https://upload.test/server.jpg');
  assert.match(got!.credit, /Ann Lee/);
});

test('falls to commons when there is no bank at all', async () => {
  const got = await findBankThenSearch({ what: 'a server room', size: SIZE, deps: deps({ bank: null }) });
  assert.equal(got?.source, 'commons');
});

test('null when nothing fits: an empty archive, a photo already used, or no words', async () => {
  const empty = (async () => new Response(JSON.stringify({ query: { pages: [] }, collection: { items: [] } }), { status: 200 })) as unknown as typeof fetch;
  assert.equal(await findBankThenSearch({ what: 'nothing', size: SIZE, deps: deps({ bank: bankOf([]), http: empty }) }), null);
  assert.equal(await findBankThenSearch({ what: 'a server room', size: SIZE, exclude: new Set(['https://upload.test/server.jpg', 'https://commons.test/File:Server_room.jpg']), deps: deps({ bank: bankOf([]) }) }), null);
  assert.equal(await findBankThenSearch({ what: '  ', size: SIZE, deps: deps({}) }), null);
});

test('a bank photo with no credit or under the height floor is not used', async () => {
  const got = await findBankThenSearch({ what: 'a server room', size: SIZE, deps: deps({ bank: bankOf([hit({ credit: '' }), hit({ photoId: 'p2', url: 'https://bank.test/small.jpg', height: 200 })]) }) });
  assert.equal(got?.source, 'commons');
});
