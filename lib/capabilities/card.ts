import type { CapabilityNote, LookNote } from './types';

/**
 * The capability card: every registered note rendered as plain prose, assembled at run time
 * so a change to any note shows up the next run. Static across a night's calls, so it belongs
 * in the cached prefix (docs/prompt-caching.md).
 */
export function renderCapabilityCard(notes: readonly CapabilityNote[]): string {
  const parts = [
    '# What the hub can make',
    'Each tool below is one the hub can use today. Judge make-ability only against these tools ' +
      'and public sources; anything they cannot produce, we cannot make.',
  ];
  for (const n of [...notes].sort((a, b) => a.name.localeCompare(b.name))) {
    parts.push(
      [
        `## ${n.name}`,
        `Makes: ${n.makes}`,
        `Strong at: ${n.strongAt}`,
        `Weak at: ${n.weakAt}`,
        `How far it adapts: ${n.adaptable}`,
        `Runs: ${n.runs}`,
        `Reuse: ${n.reuse}`,
      ].join('\n'),
    );
  }
  return parts.join('\n\n');
}

/**
 * The house-looks card: every registered look as plain prose, assembled at run time. Asset paths
 * stay out of the card (models judge from the description); the generator gets them from the notes.
 */
export function renderLooksCard(looks: readonly LookNote[], intro?: string): string {
  const parts = [
    '# How our posts look',
    intro ??
      'Every look below belongs to the whole page. A post of the same kind borrows its look, and a ' +
        'post about a series carries that series\u2019 durable assets, so the page reads as one brand.',
  ];
  for (const l of [...looks].sort((a, b) => a.name.localeCompare(b.name))) {
    const assets = l.durableAssets.map((a) => a.what).join('; ');
    parts.push(
      [
        `## ${l.name}`,
        `For: ${l.fits}`,
        `Recognisable by: ${l.signature}`,
        assets ? `Durable assets: ${assets}` : '',
        `Never: ${l.never}`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }
  return parts.join('\n\n');
}
