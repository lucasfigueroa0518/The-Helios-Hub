/**
 * The hook's parts (planning/Wild Card/generator.md G44; Lucas 2026-12-07, "yes to both"). The hook
 * is every word on the first frame, written by the brief so a joke has one author. Words that sit
 * apart on that frame are separate parts, stored one per line in reading order. An empty hook means
 * the first frame has no words, because the inspiring post's first frame has none.
 */

/** The hook's parts in reading order; none when the first frame has no words. */
export function hookParts(hook: string): string[] {
  return hook
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean);
}

/** The hook as a prompt line: its words for one part, numbered parts for several, "none" for none. */
export function renderHook(hook: string): string {
  const parts = hookParts(hook);
  if (!parts.length) return 'Hook: none; the first frame has no words.';
  if (parts.length === 1) return `Hook: ${parts[0]}`;
  return [`Hook: every word on the first frame, ${parts.length} parts in reading order:`, ...parts.map((p, i) => `  ${i + 1}. ${p}`)].join('\n');
}

/** The hook on one line, for review pages. */
export function hookLine(hook: string): string {
  const parts = hookParts(hook);
  return parts.length ? parts.join(' / ') : '(no words on the first frame)';
}

/** Frame 1's hook elements in listed order, each with the part it carries (validateCharter makes the counts match). */
export function hookPartsByName(
  firstFrame: { elements: readonly { name: string; kind: string; text: string | null }[] } | undefined,
  hook: string,
): Map<string, { part: string; i: number; n: number }> {
  const parts = hookParts(hook);
  const carriers = (firstFrame?.elements ?? []).filter((el) => el.kind === 'words' && el.text === 'hook');
  return new Map(carriers.map((el, i) => [el.name, { part: parts[i] ?? '', i: i + 1, n: parts.length }]));
}
