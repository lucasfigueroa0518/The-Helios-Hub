// The scene hooks (2026-12-18, Lucas: hooks play in a real place): each picture lives on a real object in a real, lit
// place with its own sound, and every word is printed on something in that place. One module per scene, the same
// shapes as plan-plates.js / templates-plates.js: plan(choice, env), score(plan), draw(c, t, P, R). Contract: README.md.
import * as fight_night from './fight_night.js';
import * as departures from './departures.js';
import * as home_movie from './home_movie.js';
import * as coin_toss from './coin_toss.js';
import * as boardroom from './boardroom.js';
import * as lock_screen from './lock_screen.js';
import * as server_hall from './server_hall.js';
import * as trading_floor from './trading_floor.js';
import * as courtroom from './courtroom.js';
import * as interrogation from './interrogation.js';

const ALL = { fight_night, departures, home_movie, coin_toss, boardroom, lock_screen, server_hall, trading_floor, courtroom, interrogation };
const built = Object.entries(ALL).filter(([, m]) => m.plan && m.score && m.draw);
export const PLANS_SCENES = Object.fromEntries(built.map(([id, m]) => [id, m.plan]));
/**
 * Each scene's main sound (Lucas, 2026-12-18: "the MAIN sound effect for each one needs to be louder… the gavel in the
 * courtroom needs to be really audible. The coin landing should be really audible"): the recorded names whose events play
 * HERO_BOOST_DB louder (up to +6 dB) on their own track, not ducked; the other events make room (sound.mjs HERO_CARVE).
 * A scene with no single main hit has none (Home Movie, Lock Screen).
 */
export const HERO_SCENES = {
  courtroom: ['gavel', 'crack'],
  coin_toss: ['land', 'clink', 'rattle'],
  fight_night: ['bell', 'bell-big'],
  boardroom: ['sweep', 'clatter'],
  departures: ['lightsout'],
  trading_floor: ['bell'],
  server_hall: ['breaker'],
  interrogation: ['stamp', 'stamp2'],
};
export const HERO_BOOST_DB = 6;
/** Per-scene levels from Lucas's listen (2026-12-18): Fight Night "way too loud" (whole score down, bell unboosted);
 *  Boardroom "a little too loud at the end" (its main hit boosted less). */
export const SCENE_TRIM_DB = { fight_night: -5 };
export const HERO_BOOST_BY_SCENE = { fight_night: 0, boardroom: 2 };
/** Whether a score event plays a scene's main sound. Pure. */
export const isHero = (id, src) => (HERO_SCENES[id] ?? []).some((n) => String(src).endsWith(`sc-${id}-rec-${n}.mp3`));

export const SCORES_SCENES = Object.fromEntries(built.map(([id, m]) => [id, m.score]));
export const TEMPLATES_SCENES = Object.fromEntries(built.map(([id, m]) => [id, m.draw]));
export const PLATES_NEEDED_SCENES = Object.fromEntries(built.map(([id, m]) => [id, m.plates]));
export const TEXTURES_NEEDED_SCENES = Object.fromEntries(built.map(([id, m]) => [id, m.textures]));
export const OPENING_SCENES = Object.fromEntries(built.map(([id, m]) => [id, m.opening]));
/** Every synthesized sound the scenes use (sfx/cine/sc-*.mp3), for plan.js CINE_NAMES. */
export const SCENE_SFX_NAMES = Object.values(ALL).flatMap((m) => m.sfx);
