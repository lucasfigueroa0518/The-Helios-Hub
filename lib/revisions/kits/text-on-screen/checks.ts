/**
 * Text on screen kit checks. Code only, free.
 *
 * Fact check (never bends, D16): every number and every quoted phrase in the words on the video and in
 * the caption must appear in the idea's sources (their headlines and bodies, reels.idea_sources_v). A hand-edited
 * plate's words are the visible text of its HTML.
 * Type checks: the copy stage's own review aids (lib/reels/copy/report.ts checkCopy): broken text that
 * would show on the video or be refused at posting is hard; the house rules (word range, stake length,
 * caption length and fold, 3–5 hashtags, no dashes, no links, no first person, known source links) are
 * soft, shown as set aside. A custom plate that moves the words off the checked band is soft too.
 */
import { checkCopy, type CopyReport } from '@/lib/reels/copy/report';
import type { BucketId } from '@/lib/reels/scoring/decide';

import type { CheckResult, SetAside, Target } from '../../kit';
import { htmlText } from '../../toolbox/engines/designer';

import { CHECKED_BAND, effective, HOUSE_CENTER_Y, type Reel } from './recipe';

/** Digits as written, without thousands separators ("1,200" → "1200"; "3.5" stays). */
function numbersIn(text: string): string[] {
  return [...new Set((text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,(?=\d{3}\b)/g, '').replace(/[.,]$/, '')))];
}

/** Phrases of three or more words inside straight or curly double quotes. */
function quotesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/["“]([^"”]+)["”]/g)) {
    const q = m[1].trim();
    if (q.split(/\s+/).length >= 3) out.push(q);
  }
  return out;
}

/** The words the video shows: a hand-edited plate's visible text, else the stored words. */
export function shownWords(r: Reel): string {
  const e = effective(r);
  return e.plateHtml ? htmlText(e.plateHtml) : e.onScreenCopy;
}

const flat = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

/** Which parts the targets name (none = all). */
function parts(targets?: readonly Target[]): Set<string> {
  const all = new Set(['words', 'caption']);
  if (!targets?.length) return all;
  const named = new Set<string>();
  for (const t of targets) {
    const el = (t.path ?? t.element ?? '').split('/')[0];
    if (el === 'words' || el === 'plate') named.add('words');
    if (el === 'caption' || el === 'hashtags') named.add('caption');
  }
  return named.size ? named : all;
}

export function factCheckReel(r: Reel, sourceText: string, targets?: readonly Target[]): CheckResult {
  const src = flat(sourceText);
  const srcNumbers = new Set(numbersIn(sourceText));
  const e = effective(r);
  const pieces: Array<{ where: string; text: string; part: string }> = [
    { where: 'the text on screen', text: shownWords(r), part: 'words' },
    { where: 'the caption', text: r.caption.text, part: 'caption' },
    { where: 'the call to action', text: r.caption.callToAction, part: 'caption' },
    { where: 'the viewer stake', text: r.caption.viewerStake, part: 'caption' },
  ];
  const want = parts(targets);
  const hard: string[] = [];
  for (const p of pieces) {
    if (!want.has(p.part) || !p.text) continue;
    for (const n of numbersIn(p.text)) if (!srcNumbers.has(n)) hard.push(`The number ${n} in ${p.where} is not in the sources.`);
    for (const q of quotesIn(p.text)) if (!src.includes(flat(q))) hard.push(`The quote "${q}" in ${p.where} is not in the sources.`);
  }
  return { hard, soft: [] };
}

export function typeChecksReel(r: Reel, knownUrls: readonly string[], songTakenBy: string | null): CheckResult {
  const e = effective(r);
  const hard: string[] = [];
  const soft: SetAside[] = [];
  const shown = shownWords(r);
  if (!shown.trim()) hard.push('The text on screen is empty.');
  if (r.draft.needs?.image || r.draft.needs?.clip || Object.keys(r.draft).length) hard.push('Changes are waiting for render.');
  const report: CopyReport = {
    onScreenCopy: shown,
    viewerStake: r.caption.viewerStake,
    caption: r.caption.text,
    builderRead: r.caption.builderRead,
    callToAction: r.caption.callToAction,
    hashtags: r.caption.hashtags,
    sources: r.caption.sources,
    working: { hookDrafts: [], copyDraft: '', captionDraft: '', remainingPatterns: [] },
  };
  const bucket = (r.bucket ?? 'the_callout') as BucketId;
  let c: ReturnType<typeof checkCopy> | null = null;
  try {
    c = checkCopy(report, bucket, knownUrls);
  } catch {
    c = null; // unknown bucket: no word range to hold
  }
  if (c) {
    if (c.textArtifacts.length) hard.push(`The posted text still carries ${c.textArtifacts.join(' and ')}.`);
    if (r.bucket && !c.copyInRange) soft.push({ rule: `Text on screen takes ${c.copyWordRange.min}–${c.copyWordRange.max} words for this kind of reel (now ${c.copyWords})`, where: 'words' });
    if (r.caption.viewerStake && !c.stakeFits) soft.push({ rule: 'The viewer stake is at most 20 words', where: 'caption' });
    if (!c.captionUnderLimit) soft.push({ rule: 'The posted caption is under 2200 characters (it will be shortened at posting)', where: 'caption' });
    if (!c.foldFits) soft.push({ rule: 'The caption’s first line fits before Instagram’s "more" (125 characters)', where: 'caption' });
    if (!c.hashtagsInRange) soft.push({ rule: 'A reel carries 3–5 hashtags', where: 'hashtags' });
    if (c.dashes) soft.push({ rule: 'No long dashes in the posted text', where: 'caption' });
    if (c.urlsInCaption) soft.push({ rule: 'No links in the caption', where: 'caption' });
    if (c.firstPersonWords.length) soft.push({ rule: `No first person outside the Helios line (${c.firstPersonWords.join(', ')})`, where: 'caption' });
    if (c.unknownSourceUrls.length) soft.push({ rule: 'Sources are the idea’s own pages', where: 'caption' });
  }
  const center = e.plate?.center_y ?? HOUSE_CENTER_Y;
  if (center < CHECKED_BAND[0] || center > CHECKED_BAND[1]) soft.push({ rule: 'The words sit in the band the background check keeps clear', where: 'plate' });
  if (e.plate && (e.plate.fill || e.plate.stroke)) soft.push({ rule: 'The ink follows the grade', where: 'plate' });
  if (songTakenBy) soft.push({ rule: 'One song per reel on a calendar day', where: 'music' });
  return { hard, soft };
}
