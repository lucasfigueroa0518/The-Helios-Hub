/**
 * The writing node's knowledge (planning/Wild Card/writing-node.md; generator.md G10, G16, G17).
 * Owned here. The writing node will read it as its own; the architect reads it only as context
 * for planning where words go and how much room they get.
 */

export const WRITING_DIRECTIONS: readonly { name: string; line: string }[] = [
  { name: 'Stopping power', line: 'the post gives people a reason to stop.' },
  { name: 'Clarity', line: "it's easy to get." },
  { name: 'Feeling', line: 'it moves people.' },
  { name: 'Momentum', line: 'it carries them through.' },
  { name: 'A reason to engage', line: 'it leaves them wanting to save, share, comment or follow.' },
  { name: 'A native voice', line: 'it sounds like the feed, not a brand.' },
];

/** How the writing node writes, as the architect is told it. */
export function writingNodeCard(): string {
  return [
    '# How the writing node writes',
    '',
    'It writes as a social engineer, leaning on the inspiring post for its taste and driving the words toward engagement. Good social writing tends to pull in six directions. They describe the post as a whole, not a test every line must pass: any one piece of writing may serve one of them, several, or none.',
    '',
    ...WRITING_DIRECTIONS.map((d) => `- ${d.name}: ${d.line}`),
  ].join('\n');
}
