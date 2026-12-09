/** Sample media for the /design gallery: drawn SVGs plus one tiny generated reel. Not real posts. */
import type { HxMedia } from '@/components/ui';

const svg = (w: number, h: number, body: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`)}`;
const HEAVY = `font-family="Arial Black, Helvetica, Arial, sans-serif" font-weight="900"`;
const BODY = `font-family="Helvetica, Arial, sans-serif"`;
const lines = (text: string[], x: number, y: number, size: number, fill: string, lh = 1.08) =>
  text.map((t, i) => `<text x="${x}" y="${y + i * size * lh}" font-size="${size}" fill="${fill}" ${HEAVY} letter-spacing="-1">${t}</text>`).join('');

export const explainerPoster = svg(540, 960, `<defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4efe6"/><stop offset="1" stop-color="#e7ddcd"/></linearGradient><radialGradient id="b" cx=".34" cy=".3" r=".7"><stop offset="0" stop-color="#ffc29c"/><stop offset=".55" stop-color="#ff5e1a"/><stop offset="1" stop-color="#b93d0b"/></radialGradient></defs><rect width="540" height="960" fill="url(#p)"/>${lines(['Why AI agents', 'need tools'], 44, 120, 52, '#1d1b18')}<ellipse cx="270" cy="760" rx="150" ry="24" fill="#000" opacity=".12"/><circle cx="270" cy="580" r="160" fill="url(#b)"/>`);

const STORY = [['$6.6B', 'What OpenAI raised'], ['Ollama', 'Run open models locally'], ['Tests', 'A model that writes its own'], ['400B', 'Meta open-sources big'], ["That's it", 'Your download for Thursday']];
export const storyFrames = STORY.map(([big, small]) =>
  svg(540, 960, `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="-.25" stop-color="#fdc60f"/><stop offset=".3" stop-color="#f48c3f"/><stop offset="1" stop-color="#ea3c3a"/></linearGradient></defs><rect width="540" height="960" fill="url(#s)"/><text x="48" y="96" font-size="26" fill="#fff" ${BODY} font-weight="700" opacity=".9">Morning Download</text>${lines([big], 48, 470, 96, '#fff')}<text x="48" y="540" font-size="32" fill="#fff" ${BODY}>${small}</text>`));

const CARO = [['The EU’s AI Act', 'enforcement starts', 'this week'], ['Who it covers'], ['What changes', 'on day one'], ['What to do', 'this month']];
export const carouselSlides = CARO.map((t, i) => {
  const dark = i % 2 === 1;
  return svg(1080, 1350, `<rect width="1080" height="1350" fill="${dark ? '#141414' : '#fbfaf7'}"/>${lines(t, 96, 220, 88, dark ? '#fff' : '#141414')}<text x="96" y="1250" font-size="40" fill="${dark ? '#fff' : '#141414'}" opacity=".6" ${BODY}>Helios</text><text x="984" y="1250" font-size="40" fill="#ff5e1a" ${BODY} font-weight="700" text-anchor="end">${i + 1}</text>`);
});

export const fieldNotesPhoto = svg(1080, 1350, `<defs><linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7c98f"/><stop offset=".45" stop-color="#f29a6b"/><stop offset="1" stop-color="#7a5a8e"/></linearGradient></defs><rect width="1080" height="1350" fill="url(#k)"/><circle cx="734" cy="497" r="130" fill="#ffe7c2"/><path d="M0 950 Q270 756 540 907 T1080 821 V1350 H0Z" fill="#5c4774"/><path d="M0 1123 Q324 972 670 1091 T1080 1048 V1350 H0Z" fill="#35294a"/>`);

export const SAMPLE = {
  reel: { kind: 'video', src: '/design/sample-reel.mp4', poster: '/design/sample-reel.jpg', durationSec: 42 } satisfies HxMedia,
  reelNoLength: { kind: 'video', src: '/design/sample-reel.mp4', poster: '/design/sample-reel.jpg' } satisfies HxMedia,
  explainer: { kind: 'video', src: null, poster: explainerPoster, durationSec: 68 } satisfies HxMedia,
  story: { kind: 'series', frames: storyFrames.map((src, i) => ({ src, label: `Frame ${i + 1}` })) } satisfies HxMedia,
  carousel: { kind: 'series', frames: carouselSlides.map((src) => ({ src })) } satisfies HxMedia,
  image: { kind: 'image', src: fieldNotesPhoto } satisfies HxMedia,
  idle: { kind: 'none', state: 'idle' } satisfies HxMedia,
  making: { kind: 'none', state: 'making' } satisfies HxMedia,
  failed: { kind: 'none', state: 'failed' } satisfies HxMedia,
};
