// The registry of making tools and house looks. Each note lives beside its code; this file only
// lists them. tests/capabilities.test.ts fails if a note file exists that is not listed here.
import heliosDesignSystem from '@/explainers/design/helios.look';
import aiEvents from '@/lib/ai-events/ai-events.look';
import explainersWorldKit from '@/lib/explainers/render/capability';
import critterScenes from '@/lib/explainers/render/critter-scenes.look';
import techGraphics from '@/lib/explainers/render/tech-graphics.look';
import fieldNotesSlides from '@/lib/field-notes/render/capability';
import fieldNotesLook from '@/lib/field-notes/render/field-notes.look';
import aiImages from '@/lib/lfd/cover/capability';
import lastFewDays from '@/lib/lfd/last-few-days.look';
import memes from '@/lib/memes/capability';
import memeLook from '@/lib/memes/memes.look';
import newsPhotoFinder from '@/lib/news-photos/capability';
import photoBank from '@/lib/photos/capability';
import cutoutsAndDrawings from '@/lib/real-case/objects/capability';
import storyMediaHarvest from '@/lib/reel-ai-drama/harvest/capability';
import pageScreenshots from '@/lib/reel-ai-drama/harvest/screens.capability';
import aiDrama from '@/lib/reel-ai-drama/render/drama.look';
import documentaryFrameKit from '@/lib/reel-ai-drama/render/frames.capability';
import soundAndMusic from '@/lib/reel-ai-drama/render/sound.capability';
import voiceover from '@/lib/reel-ai-drama/render/voice.capability';
import textOnScreenReels from '@/lib/reels/visual/capability';
import aiVideoClips from '@/lib/reels/visual/kling/capability';
import statementReels from '@/lib/reels/visual/statement-reels.look';
import logoBank from '@/lib/social-hub/logo-bank.capability';
import verifiedPhotoFinder from '@/lib/social/photos/capability';
import feedSlides from '@/lib/social/render/capability';
import dailyCarousels from '@/lib/social/render/daily-carousels.look';
import storyFrames from '@/lib/stories/render/capability';
import morningDownload from '@/lib/stories/render/morning-download.look';
import realOrAi from '@/lib/stories/roa/render/real-or-ai.look';
import areYouSmarterThanAi from '@/lib/stories/trivia/render/smarter-than-ai.look';
import videoFinder from '@/lib/video-finder/capability';
import wildCardFrameKit from '@/lib/wild-card/generator/capability';
import recognizedImages from '@/lib/wild-card/generator/recognized.capability';
import xPostCards from '@/lib/wild-card/generator/x-cards.capability';
import seedUploads from '@/lib/wild-card/generator/seed-uploads.capability';

import { renderCapabilityCard, renderLooksCard } from './card';
import type { CapabilityNote, LookNote } from './types';

export type { CapabilityNote, LookNote } from './types';

export const CAPABILITIES: readonly CapabilityNote[] = [
  newsPhotoFinder,
  verifiedPhotoFinder,
  photoBank,
  storyMediaHarvest,
  pageScreenshots,
  videoFinder,
  logoBank,
  aiImages,
  aiVideoClips,
  textOnScreenReels,
  explainersWorldKit,
  documentaryFrameKit,
  cutoutsAndDrawings,
  voiceover,
  soundAndMusic,
  memes,
  feedSlides,
  storyFrames,
  fieldNotesSlides,
  wildCardFrameKit,
  recognizedImages,
  xPostCards,
  seedUploads,
];

export const LOOKS: readonly LookNote[] = [
  heliosDesignSystem,
  lastFewDays,
  morningDownload,
  dailyCarousels,
  aiDrama,
  techGraphics,
  critterScenes,
  areYouSmarterThanAi,
  realOrAi,
  fieldNotesLook,
  aiEvents,
  memeLook,
  statementReels,
];

/** The capability card, assembled fresh from the notes on every call; `ids` narrows it to the tools a caller runs. */
export function capabilityCard(ids?: readonly string[]): string {
  return renderCapabilityCard(ids ? CAPABILITIES.filter((c) => ids.includes(c.id)) : CAPABILITIES);
}

/** The names of the tools `ids` lists, in registry order. */
export function toolNamesFor(ids: readonly string[]): string[] {
  return CAPABILITIES.filter((c) => ids.includes(c.id)).map((c) => c.name);
}

/** The house-looks card, assembled fresh from the look notes on every call. */
export function houseLooksCard(intro?: string): string {
  return renderLooksCard(LOOKS, intro);
}
