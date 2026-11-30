-- "Real or AI?": the second daily web game, on the same engine as "Are you Smarter Than AI?".
-- Purely additive: new tables only, nothing in the Smarter Than AI tables changes. Safe to run more than once.
-- Its own days, plays, streaks and freezes. The email accounts (game.accounts) are shared by both games.

CREATE SCHEMA IF NOT EXISTS game;

CREATE TABLE IF NOT EXISTS game.roa_days (
    day_number   integer PRIMARY KEY CHECK (day_number > 0),  -- its own numbering, apart from game.days
    ny_date      date NOT NULL UNIQUE,
    imported_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS game.roa_images (
    id           text PRIMARY KEY,                       -- the Hub's game image id, unique forever
    day_number   integer NOT NULL REFERENCES game.roa_days (day_number) ON DELETE CASCADE,
    position     smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
    image        jsonb NOT NULL,                         -- {"url","width","height","focus"?}: never says real or AI
    truth        text NOT NULL CHECK (truth IN ('real', 'ai')),
    reveal       jsonb NOT NULL,                         -- {"payoff","line"?,"prompt"?,"receipt"?,"proof"}: the Story's reveal
    UNIQUE (day_number, position)
);

-- The same columns as game.plays so the engine reads both alike. ai_score and ai_points stay null: no opponent.
CREATE TABLE IF NOT EXISTS game.roa_plays (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id    uuid NOT NULL,                          -- the same id as game.plays.player_id and game.accounts
    day_number   integer NOT NULL REFERENCES game.roa_days (day_number),
    mode         text NOT NULL CHECK (mode IN ('daily', 'archive')),
    started_at   timestamptz NOT NULL DEFAULT now(),
    finished_at  timestamptz,
    score        smallint,                               -- right answers (0-5), set on finish
    ai_score     smallint,
    points       integer CHECK (points IS NULL OR points BETWEEN 0 AND 5000),
    ai_points    integer,
    device       text,
    UNIQUE (player_id, day_number)                       -- one play per player per day, daily or archive
);
CREATE INDEX IF NOT EXISTS idx_game_roa_plays_player ON game.roa_plays (player_id, day_number);
CREATE INDEX IF NOT EXISTS idx_game_roa_plays_day_daily ON game.roa_plays (day_number) WHERE mode = 'daily' AND finished_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS game.roa_answers (
    play_id      uuid NOT NULL REFERENCES game.roa_plays (id) ON DELETE CASCADE,
    position     smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
    served_at    timestamptz NOT NULL DEFAULT now(),
    answered_at  timestamptz,
    choice       text CHECK (choice IN ('A', 'B')),     -- A = Real, B = AI, null = timeout
    is_correct   boolean,
    PRIMARY KEY (play_id, position)
);

-- Streak freezes for this game, kept apart from Smarter Than AI's.
CREATE TABLE IF NOT EXISTS game.roa_player_meta (
    player_id          uuid PRIMARY KEY,
    freezes            smallint NOT NULL DEFAULT 0 CHECK (freezes BETWEEN 0 AND 2),
    frozen_dates       jsonb NOT NULL DEFAULT '[]'::jsonb,
    last_freeze_award  date,
    updated_at         timestamptz NOT NULL DEFAULT now()
);

-- Only the service role (our /api functions) reads and writes.
ALTER TABLE game.roa_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE game.roa_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE game.roa_plays ENABLE ROW LEVEL SECURITY;
ALTER TABLE game.roa_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE game.roa_player_meta ENABLE ROW LEVEL SECURITY;
