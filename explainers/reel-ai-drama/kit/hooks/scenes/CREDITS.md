
## home_movie
- `plates/home_movie-room.webp`: a 1970s living room at night, an 8mm projector throwing light on a bedsheet. Generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18.
- `plates/home_movie-cinema.webp`: a movie palace seen from the back rows, its huge screen blank and glowing. Generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18.
- Sounds `sfx/cine/sc-home_movie-*.mp3`: our own synthesis (`lib/reel-ai-drama/hooks/scenes/home_movie.sounds.mjs`).

## coin_toss
- `plates/coin_toss-key.webp`: a dark wooden table under one green-shaded hanging lamp. Generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. The coin is drawn in code.
- Sounds `sfx/cine/sc-coin_toss-*.mp3`: our own synthesis (`lib/reel-ai-drama/hooks/scenes/coin_toss.sounds.mjs`).

## lock_screen, interrogation (2026-12-18)

- `plates/lock_screen-key.webp`: a nightstand with a phone face up, generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. The phone is painted out of the plate in code; `plates/lock_screen-phone.webp` is the phone cut from the same image.
- `plates/interrogation-key.webp`: a steel table under a hanging lamp in a concrete room, generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. The lamp is painted out of the plate in code; `plates/interrogation-lamp.webp` is the lamp cut from the same image.
- Sounds `sc-lock_screen-*` and `sc-interrogation-*`: our own synthesis (`lib/reel-ai-drama/hooks/scenes/<id>.sounds.mjs`). Paper slides, drops and card foley come from the voice-screened library already in the kit.

## fight_night
- `plates/fight_night-key.webp`: an arena from the floor, two blank jumbotrons either side of the ring, haze and a silhouetted crowd, the ring's blank LED apron. Generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. Screens, apron, spotlights and flashes are drawn in code.
- Sounds `sfx/cine/sc-fight_night-*.mp3`: our own synthesis (`lib/reel-ai-drama/hooks/scenes/fight_night.sounds.mjs`).

## courtroom
- `plates/courtroom-key.webp`: a wood-panelled court seen from the well, the evidence monitor on its stand, the bench and gavel. Generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. The exhibits, stickers and the gavel's swing are drawn in code.
- Sounds `sfx/cine/sc-courtroom-*.mp3`: our own synthesis (`lib/reel-ai-drama/hooks/scenes/courtroom.sounds.mjs`). Room tone and stamp: the voice-screened foley library.

## boardroom
- `plates/boardroom-key.webp`: a long boardroom at night, rain on the glass, blank brass nameplates down the table to the empty head chair. Generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. Engravings, the tower screen, rain streaks and lightning are drawn in code.
- Sounds `sfx/cine/sc-boardroom-*.mp3`: our own synthesis (`lib/reel-ai-drama/hooks/scenes/boardroom.sounds.mjs`). Rain: `freesound/ambience/rain-171980.mp3` from the voice-screened foley library.

## departures, trading_floor, server_hall (2026-12-18)

- `plates/departures-key.webp`: a dark station hall with a split-flap board under a station clock, generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. The flaps, clock hands and lights are drawn over it in code.
- `plates/trading_floor-key.webp`: an empty trading floor under a hanging LED board and ticker walls, generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. Board and tickers are drawn over it in code.
- `plates/server_hall-key.webp`: a cold data-centre aisle of racks behind smoked-glass doors, generated with Higgsfield (nano_banana_3) for Helios, 2026-12-18. Pictures, door lights, the hung monitor and the red outage are drawn over it in code.
- Sounds `sc-departures-*`, `sc-trading_floor-*` and `sc-server_hall-*`: our own synthesis (`lib/reel-ai-drama/hooks/scenes/<id>.sounds.mjs`), mixed with the kit's cinematic set.
- Recorded sounds `sc-<scene>-rec-*` (210 files, 2026-12-18): generated with Higgsfield (mirelo_text_to_audio) for Helios, prepared by `lib/reel-ai-drama/hooks/scenes/recorded.mjs` (trimmed to the first transient, one-shots at -3 dBFS, beds at -24 LUFS, mono 48 kbps). Each scene's list, with what every sound is, lives in `lib/reel-ai-drama/hooks/scenes/<scene>.recorded.json`. Every one passed the voice screen (≤ 0.35) except the crowd sounds Lucas asked for by name (the boardroom murmur, low-passed, and the fight crowd's murmur and cheers), each marked `voice_exception`; all are wordless.
