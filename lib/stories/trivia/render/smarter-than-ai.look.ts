// Look note: "Are you smarter than AI?". The Wild Card judge and post generator read it at run
// time (lib/capabilities). Keep it true: when a change here alters what this look is for, what
// makes it recognisable, its durable assets or what breaks it, update this note in the same change
// and set `updated`.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'are-you-smarter-than-ai',
  name: '"Are you smarter than AI?" (the daily quiz game)',
  paths: ['lib/stories/trivia/render'],
  fits:
    'Posts about the daily quiz game, and any post of the same kind: the viewer pits what they ' +
    'know against the AI on one question, then sees who was right.',
  signature:
    'A full orange stage, a warm gradient from light to deep orange (#FF5E1A at its heart), ' +
    'with white type. The green critter plays the AI, never the player: a flat rounded tile in ' +
    'Helios green (#138510) on two ink legs, big eyes, no mouth, acting through its lids, pupils, ' +
    'tilt and arms; it holds still, then snaps into a pose. When the series name is on screen it ' +
    'sits on a dark marquee sign with an orange border and bulbs, the critter standing on top. ' +
    'Chunky white cards and answers with hard drop shadows; Pragmatica Extended in uppercase for ' +
    'titles and buttons, Roboto for the rest. Right is green and wrong is red (#E63946), always ' +
    'with a check or a cross beside it. The fun is held back: one big moment at a time. The ' +
    'critter talks short, dry and a little smug.',
  durableAssets: [
    {
      path: 'lib/stories/trivia/render/kit/cast.js',
      what: 'the green critter, who plays the AI',
    },
    {
      path: 'lib/stories/trivia/render/TriviaSlide.tsx',
      what: 'the marquee sign reading "Are you smarter than AI?", used when the post needs the name',
    },
    {
      path: 'lib/stories/trivia/render/trivia.css',
      what: 'the orange stage and the sign’s styling',
    },
  ],
  never:
    'Never a person or a hand as the AI, and never the critter as the player. Never a mouth, ' +
    'brows or another colour on the critter. Never a white or dark stage: the orange stage is the ' +
    'series. No photos. Never colour alone for right or wrong. Never several big moments at ' +
    'once. The question never gives the answer away, and the AI’s label never claims ' +
    'something the model didn’t do.',
  madeWith: ['story-frames'],
  sourceOfTruth:
    'The website game (FIGMAHELIOSWEBSITE src/game: game.css, Critter.tsx, critterLines.ts), ' +
    'captured into this note 2026-12-04 at 31945f0. Posts follow the game; read this note, never ' +
    'that repo, at run time.',
  updated: '2026-12-04',
};

export default look;
