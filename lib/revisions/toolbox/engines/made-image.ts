/**
 * An AI-made image, only when the person asks for one (`generate kind=image`). It is Wild Card's maker
 * (generatedPicture, lib/wild-card/generator/images.ts) with its file stored where a post can show it from a link.
 * The photo route (./bank-then-search.ts) is the default; this is never a fallback for a missed search.
 *
 * Tests inject `maker`; the live maker loads its model and storage only inside a call.
 */
import type { SetAside } from '../../kit';
import { failed } from '../results';
import { isResult, type Metered } from '../types';
import type { ToolResult } from '../../kit';

export type MadeImage = { url: string; credit: string; model: string };
/** One picture from a brief. The cost is charged to the meter; a refusal says why nothing was made. */
export type ImageMaker = (o: { brief: string }, m: Metered) => Promise<MadeImage | ToolResult>;

/** Worst case for one made image (the live maker's estimate). */
export const MADE_IMAGE_USD = 0.07;
export const MADE_CREDIT = 'AI-generated image';
/** How long the stored picture's link lasts (as the revision attachments' links do). */
const LINK_SECONDS = 14 * 24 * 60 * 60;

/** The kit-side call: the maker, then the set-aside note every no-AI type carries for a made image. */
export async function makeImageFor(maker: ImageMaker, brief: string, where: string, m: Metered): Promise<{ image: MadeImage; setAside: SetAside[] } | ToolResult> {
  const image = await maker({ brief }, m);
  if (isResult(image)) return image;
  return { image, setAside: [{ rule: 'Makes no AI images', where }] };
}

/** The maker over a picture-deps object and a store for the bytes. Tests hand in stubs for both. */
export function imageMakerOver(o: {
  pictures: () => Promise<import('@/lib/wild-card/generator/images').PictureDeps>;
  store: (bytes: Buffer, name: string) => Promise<string>;
}): ImageMaker {
  return async ({ brief }, m) => {
    if (m.stopped()) m.halt();
    const [{ generatedPicture, PictureSpend }, fs, os, path, { randomUUID }] = await Promise.all([
      import('@/lib/wild-card/generator/images'),
      import('node:fs/promises'),
      import('node:os'),
      import('node:path'),
      import('node:crypto'),
    ]);
    const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'revision-made-'));
    try {
      const pictures = await o.pictures();
      const spend = new PictureSpend(MADE_IMAGE_USD * 2);
      const row = { element: 'revision-image', tool: 'generate', how: brief, inputs: [], fallback: '', usableWhen: '', okToShow: '' };
      const ctx = { root: outDir, outDir, charter: {} as never, postId: 'revision', originalSlides: [], pictures, spend, made: new Map() };
      const made = await generatedPicture(ctx, row as never);
      if (made.costUsd > 0) m.spend(made.costUsd);
      m.check();
      if (made.status !== 'ready' || !made.file) return failed(`The picture was not made: ${made.note}`, m.spent);
      const name = `${randomUUID()}${path.extname(made.file) || '.png'}`;
      const url = await o.store(await fs.readFile(made.file), name);
      return { url, credit: MADE_CREDIT, model: made.note };
    } finally {
      await fs.rm(outDir, { recursive: true, force: true });
    }
  };
}

/** The live maker: the post-maker's image model, stored in the hub's private photo bucket under revision-made/. */
export const liveImageMaker: ImageMaker = (o, m) =>
  imageMakerOver({
    pictures: async () => {
      const { livePictureDeps } = await import('@/lib/wild-card/generator/images');
      // Only the image model is used here; the vision and finder calls that need `create` never run.
      return livePictureDeps({ create: (async () => { throw new Error('no vision call in a revision image'); }) as never });
    },
    store: async (bytes, name) => {
      const [{ mediaBucket }, { PHOTO_BANK_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/media-library/types')]);
      const bucket = mediaBucket(PHOTO_BANK_BUCKET);
      const objectPath = `revision-made/${new Date().toISOString().slice(0, 7)}/${name}`;
      await bucket.upload(objectPath, bytes, /\.png$/i.test(name) ? 'image/png' : 'image/jpeg');
      return bucket.sign(objectPath, LINK_SECONDS);
    },
  })(o, m);
