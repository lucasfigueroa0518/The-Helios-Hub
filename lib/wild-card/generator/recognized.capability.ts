// Capability note: Recognized images. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'recognized-images',
  name: 'Recognized images',
  paths: ['lib/wild-card/generator/recognized.ts'],
  makes:
    'A clean copy of an image viewers know by its common name (a known meme, a reaction image, an iconic picture), from a shared bank every later post reuses. A new one is found by web image search and kept only when a vision check finds it is the same image as the original post\'s slide, with no added captions or watermark.',
  strongAt:
    'Reuse: once banked, or dropped in by hand, a recognized image is free and the same every time. It is never the original post\'s own file, and never a captioned or watermarked copy.',
  weakAt:
    'Finds only what an image search returns for the common name: obscure or very new memes, and images known by description rather than by name, often miss. A miss puts the name on a wanted list and the row then tries its fallback makes (another recognized image, then a generated stand-in or a critter); the architect sees what the bank holds through bank_lookup. Rights are those of a widely shared meme, not a licence.',
  adaptable: 'Any post that rests on a picture people recognize. The common name is the key, so the ideator and the architect must use it as people say it.',
  runs: 'Local files under the Wild Card data folder\'s recognized/ (WILD_CARD_DATA_DIR on the worker, else .wild-card/recognized): bank.json, files/, wanted.json. A bank miss costs one image search (about $0.001) and one Sonnet vision check (a few cents).',
  reuse: 'Wild Card posts call it through makeAssets; findRecognized and strikeRecognized are plain functions any pipeline can call with picture deps.',
  updated: '2026-12-10',
};

export default note;
