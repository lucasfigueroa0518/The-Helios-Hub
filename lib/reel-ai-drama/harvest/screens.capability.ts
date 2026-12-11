// Capability note: Page and post screenshots. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'page-screenshots',
  name: 'Page and post screenshots',
  paths: ['lib/reel-ai-drama/harvest/screens.ts', 'lib/reel-ai-drama/harvest/plan.ts'],
  makes: 'A live screenshot of a public web page or social post (X, Threads, Bluesky, LinkedIn, Reddit, Hacker News) as a 1080x1920 image, with the capture time and word positions so a word or line can be circled or underlined.',
  strongAt: 'Showing a real headline, page or post as proof, optionally cropped to just the headline.',
  weakAt: 'Does not dismiss cookie banners and cannot capture PDFs or pages behind a login. A private person\'s name or handle in a capture has to be cropped out. X (x.com, twitter.com) refuses the capture, so it cannot show a post on X.',
  adaptable: 'Any link in, image out; frame size and crop can be changed in code.',
  runs: "Headless Chromium on the Social VM and in Wild Card's post generator; no paid API.",
  reuse: 'Callable today as a standalone factory. It is the only tool that captures outside pages; everything else screenshots only its own rendered slides.',
  updated: '2026-12-07',
};

export default note;
