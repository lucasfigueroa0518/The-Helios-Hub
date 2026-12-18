# Scene hooks: build contract (2026-12-18)

Lucas, 2026-12-18: hooks made of photos laid out on black (Versus, Deadline, Then / Now, Fork) don't pull a viewer in. What
works is Projector Slides and Wall of Screens (`../templates-plates.js`, `../plan-plates.js`): a real place, lit, with
depth and its own sound, and the pictures living on real objects inside it. Every scene hook here follows these rules.

## The rules

1. **A real place.** The frame is a place a viewer recognises in half a second: an arena, a station hall, a cinema, a
   boardroom, a data-centre aisle, a trading floor, a courtroom, an interrogation room, a nightstand, a table under a
   lamp. Prefer a real photograph as the plate (`../plates/<id>-*.webp`, 1080x1920, graded like the projector plate):
   Wikimedia Commons only, public domain / CC0 / CC BY / CC BY-SA, each credited in `CREDITS.md` beside this file
   (file page URL, author, licence). Paced downloads, a generic client name, nothing personal in requests. Draw in
   canvas only what moves (flaps, a coin, a phone, light, a lamp's pool) or what no free photo shows well.
2. **Pictures live on objects.** A picture is light on a screen, film on a sheet, a print on a table, a slide, an exhibit
   on a monitor, an image on a rack's glass door: mapped in perspective onto that object's surface, lit by the scene
   (glow, falloff, reflections, scanlines where real). Never a floating rectangle on black, never a logo chip on a dark
   panel.
3. **Words live on objects.** Every word the hook prints is printed on something in the place: a flap board's tiles, a
   jumbotron's lower third, a ring's LED apron, a nameplate, a ticker, a notification, a coin's face, an exhibit sticker.
   No full-width band or strip behind words, no free-floating caption. Words come only from the plan (the script's own
   words, a label, a figure). Diegetic text still sits where the eye is: keep the main word inside the middle of the
   frame (roughly y 560–1400), clear of the burned-in captions at the top (`CAPTION_BAND` in `../plan.js`).
4. **It builds to the payoff.** The hook builds through the whole spoken line and lands its hit on the charged words
   (`choice.charged`, timed by `tcWithin` / `HIT_MIN_AFTER` in `../plan.js`): a new picture or a new step on each spoken
   moment, the camera moving (push, track, whip, pull back), nothing held still while the line goes on. The hit is the
   scene's own big physical moment (the bell, the gavel, the board flipping red, the lights cutting, the coin landing).
5. **No stranger carries it.** Use only faces a typical viewer already knows (Musk, Altman, Zuckerberg, Huang…), famous
   logos and products, and the place itself. Anyone else is shown by their company or role, never their face and name.
6. **Its own sound, never fewer.** Every move has a sound: a bed for the place (fan, rain, crowd, room tone), a sound
   on each beat, a build, and a big hit. Synthesize instruments in `lib/reel-ai-drama/hooks/scenes/<id>.sounds.mjs`
   (as `../../../../../lib/reel-ai-drama/hooks/cine-sounds-plates.mjs`), named `sc-<id>-*`, listed in the module's `sfx`,
   written to `../sfx/cine/`. Real foley only from `explainers/design/sfx` and only files the voice screen passed (no
   voices, no words, no crowds that talk: a crowd roar with no speech is fine only if screened). The projector scores
   73 to 170 events; a scene is in that range.
7. **The house look.** Documentary grade, grain, vignette, Pragmatica Extended + Roboto in paper white `#FEF9F3`, one
   orange `#FF5E1A` detail, as the plates pair.

## The module (`<id>.js`)

Same shapes as the plates pair: `plan(choice, env)` → a plan (see `planHook` in `../plan.js` for `env`: media, words,
duration, cueAt, years, report), `score(plan)` → sound events (see `projectorScore`), `draw(c, t, P, R)` → one canvas
frame (see `projectorSlides`; `R.img`, `R.soft`, `R.plate`, `R.tex`, `R.canvas`). Export `plates`, `textures`, `sfx`,
`opening`. Pure plan and score; no DOM there. The registry (`index.js`) turns a scene on once `plan`, `score` and `draw`
are all set.

## Previewing

    npx tsx scripts/reel_ai_drama_remaster_bare.ts --bare .explainers-local/reel-ai-drama/bare/<job> \
      --hook <hook.json> --out <dir> --hook-only

renders frame 1 alone on a real reel's own voice line (about 30 s) to `<dir>/hook.mp4`, plus 1.5 s of the reel's frame 2.
Write `hook.json` by hand (`{ id, beats: [{ asset, on }], charged, labels }`), with assets from that export's
`media/` (`fetch.json` says which came back). No model calls.
