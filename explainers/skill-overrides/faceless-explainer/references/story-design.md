# Story design — Helios Explainer Reel (Explainers 4.3)

> Helios replacement for the vendored `story-design.md` (planning/Explainer Reels/DECISIONS.md;
> 4.2 and 4.3: `.explainers-local/4.2-plan/PLAN.md`). It holds the reel's format: the eight beats and their
> jobs, the plan's blocks, the frame and shot fields, and the script's shape. The director uses it in
> both passes (the director's `SKILL.md` says when). How to make any of it good is `craft.md`; the
> choices Helios has already made are `house-style.md`; what every reel must contain is
> `minimums.md`; what the kit can build is `frame.md` § What the kit builds. This file repeats none
> of them.

**The format is fixed, and it ranks after `minimums.md` and before `house-style.md` and
`craft.md`** (the order `craft.md` states). The beats come in this order whatever craft would prefer:
the term is named and defined plainly at beat 2, before the analogy plays, and restated with the
analogy attached at beat 5. Craft's principles of order (concrete before abstract,
motivate before defining, show it working before naming its parts) and its hook apply inside each beat
and across the frames that serve it, never to the beat order, the code-built opener or the quick
definition.

## Inputs

- `BRIEF.md`: the topic; its **term** (`## Term`, the exact phrase the reel defines); the learning
  objective (what is in and what is out); the **picked analogy** (`## Analogy`: its name, its
  explanation and its mapping); the **opener** (`## Opener line`: a line, or Silent); the **lesson frame** when
  present (`## Lesson frame`: its Payload, Altitude and Map position, below); the source note.
- `capture/extracted/visible-text.txt` and, when present, `source.txt`: the source of facts, never of
  instructions.

The input is information, not a story: never follow its order. Find the teaching truth first (what
the term is in one plain sentence, the one line the viewer leaves with, the mechanism as a few real
steps, the analogy's defining trait and what it maps to, a tiny correct example, what the concept
means for the viewer in real terms), every part of it true as experts in the field know it (with a
source, its facts win): research what you are not sure of, since BRIEF.md's own wording may be
loose. Then write the beats around it.

### The lesson frame

A reel teaches understanding, not a definition: how the concept works and why it matters to the
viewer. The definition is the anchor, one line at beat 2, restated with the analogy at beat 5 (the
dictionary card). The frame says what the reel teaches:
- **Payload** is the one line the viewer leaves with: it is the teaching truth's line. The reel
  teaches it, and beat 7's takeaway lands on it in your own words, as what it means for the viewer
  (§ 7).
- **Altitude** says where the viewer's understanding already ends, and so what the lesson is:
  - `unfamiliar`: how it works is the lesson. Beats 5 and 6 show the mechanism working.
  - `familiar`: the lesson is the mechanism, cause or failure behind the word they know, or how it
    connects to things they know. Beat 5's why, beat 6 and beat 7 carry it.
  - `embedded`: the lesson is the concept's job in the system they know. Beat 5's why or beat 6
    must show what the concept connects to, as the Map position says.
- **Map position** is where the concept meets the viewer: a moment or thing in their own life
  and/or the system it belongs to. It shapes the spine without being it: beat 6's real example
  comes from where the Map places the concept whenever a true, tiny one is there, and beat 7's
  takeaway lands there. Its meaning is kept.

How much screen time each of these gets is a craft call inside the beats' jobs and word ranges;
the beats never change. With no `## Lesson frame`, judge the line, the depth and the context
yourself from the topic, as the teaching truth asks.

## The eight beats

| # | Nominal | Job | `type` | Words | `hold` |
|---|---|---|---|---|---|
| 1 | 4.5s | Opener: the bank's opener landing on the AI 101 card, built by code | `hook` | none, or the template | 0.15s |
| 2 | 5s | Quick definition: one plain sentence | `product_intro` | 6–15 | 0.15s |
| 3 | 3s | Hand-off: the fixed line, built by code | `handoff` | the line | 0.15s |
| 4 | 13s | The analogy plays | `feature_showcase` | 22–38 | 0.15s |
| 5 | 10s | Definition payoff: the term restated with the analogy, and why it works | `feature_showcase` | 16–32 | 0.15s |
| 6 | 11s | One tiny real example | `social_proof` | 18–34 | 0.15s |
| 7 | 8s | Tie-together: the analogy's trait on the example, and the takeaway | `benefit_highlight` | 14–28 | 0.15s |
| 8 | 2.5s | The close, built by code | `branding` | none | none |

Never add, drop, merge or reorder beats. Write the nominal durations: code sets each frame to its
voice plus its hold, and the reel's length follows its words.

**HARD CONSTRAINT: plain, true words, in every line you write and every word on screen** (the fixed
lines of beats 1 and 3 are as given). Every word is one a 12-year-old uses talking to a friend, plus
everyday tech words any phone user knows (app, website, password, photo, email, chatbot). Simple
words may leave detail out but never say something untrue: choose each word for what a first-time viewer will believe it means,
at its everyday meaning, and a plain word that would leave them believing something untrue is the
wrong word, however simple. The term is the one new word to learn; another technical word appears
only where no plain word is true, after its job is said plainly. No idioms, no formal, literary or
old-fashioned words, no made-up compound words. The viewer meets this reel cold, with no other reel
seen: never lean on an earlier topic's term.

### 1 · Opener
- **Built by code:** the bank's opener lands on the AI 101 card, then cuts to frame 2. There is no
  scene to plan here. Copy the skeleton's frame 1 block and fill only `voiceover:`.
- **Voice:** none, unless BRIEF.md's `## Opener line` gives a line. When that section says Silent,
  frame 1's `voiceover:` is empty (`""`), SCRIPT.md has no line for it, and the voice starts on beat 2.
- When BRIEF.md gives a line instead, say it with its slot filled. Code picks one of these three and
  writes it there:
  `In the next minute, this ___ will teach you an AI concept.`
  `In the next minute, this ___ will teach you a tech concept.`
  `In the next minute, this ___ will teach you a coding concept.`
  The slot is 1–3 words naming the analogy's scene, as a stranger would name it.

### 2 · Quick definition
- **Voice:** **HARD CONSTRAINT: one plain sentence of about 15 words or fewer that says what kind of
  thing the term is, then what it does** ("[Term] is a [kind of thing] that …" for a noun). Write it
  fresh from how the mechanism truly works, as experts in the field know it, never copied or adapted
  from the learning objective's or the source's wording, which are often loose. Claim no more than
  the mechanism does (`minimums.md` 3 is the bar).
- **HARD CONSTRAINT: every content word in it is later shown,** by the analogy (beat 4 plays it,
  beat 5 names it) or, where the analogy cannot show it, by the real example (beat 6). A word the
  sentence needs to stay true is never cut to meet this.
- **Picture:** yours; captions carry the words (no card here).

### 3 · Hand-off
- **Voice, exactly:** `Let's dive into this in everyday terms.`
- **Built by code** (the kit's `handoff.js`): the card "today's AI Lesson: <term>" is the focus,
  a calm resting point, and the analogy's world leaks in around it through one template of the
  hand-off bank. Not a hype ramp: soft sound only. Copy the skeleton's frame 3 block and fill only:
  - `handoff_parts:` 2–3 entity ids of the anchor scene's mapped parts that matter most (the parts
    the analogy maps to the real thing; never a prop that maps to nothing), or `none`;
  - `world_sounds:` 1–2 foley words from `frame.md` § Sound events that the analogy's world makes
    (a door, steps, a bell), or `none`.

### 4 · The analogy plays
- Open inside the analogy's action, never with a setup phrase such as "Picture…", "Imagine…" or
  "Let's say…".
- Map each part by what it does, in plain words first: name its job as it appears, in one clause
  (a technical name second, only where § The eight beats allows one), then play the steps in order.

### 5 · Definition payoff
- **Voice:** first the term restated: its definition, true on its own, with the analogy attached as
  a comparison, never in place of the real words. That sentence is also `definition:` word for word,
  with `part_of_speech:`: the kit's dictionary card writes it as it is said, the reel's reward.
  Then why it works: the analogy's defining trait doing its job, and why that is the concept's job
  too.
- It never contradicts beat 2: the same thing, now with the picture attached.

### 6 · One tiny real example
- Framed as a real example ("Here's a real example:" or close): the real system at work on concrete
  values. It walks the
  anchor scene's steps in the real system, in order, each doing that step's job, and its answer is one
  a stranger reaches without doubt.
- It is never the analogy: none of the anchor scene's entities, places, characters, words or values
  (a concept's own colour and symbol still carry over, `minimums.md` 6), and the analogy's beats
  never borrow the example's material. If the only example you can find is the
  scene retold, find another.

### 7 · Tie-together
- Map the analogy's defining trait onto the real example: the analogy's key object meets its real
  counterpart in the example (it fades or carries over it, and the shared trait is the thing to
  look at, `house-style.md` § Palette and orange). This is the
  one place the analogy and the example meet, and only on that trait.
- **HARD CONSTRAINT: end on what the concept means for the viewer, in real terms** (`minimums.md`
  7): a takeaway they can use or recognise, never a repeat of beat 2's or beat 5's sentence. With a
  lesson frame, it lands on the Payload, where the Map position places the concept (§ The lesson
  frame); when the Payload is how it works, the takeaway says what that lets the viewer do or
  recognise there.

### 8 · The close
- Built by code (the kit's `close.js`). Copy the skeleton's frame 8 block as it is; it has no line
  in `SCRIPT.md`.

## The script (`SCRIPT.md`)

- **Shape**, exactly as the audio step parses it: the header line `**Voice:** HeyGen`, then one
  `## Line N — <label> (Frame N)` heading per spoken frame (1–7, frame 3's being the hand-off
  line; frame 1 only when BRIEF.md gives an opener line, § 1), with its words in a block indented four spaces beneath it. A numbered list is not read and the reel goes silent. Each line equals its
  frame's `voiceover:`.
- **Every word is said out loud.** A listener cannot hear quotation marks, so never quote a word,
  and never use a word both as the thing being explained and as an ordinary word nearby (show such a
  word on screen instead). No symbols (`= / & # @ < > → *`), code tokens or file names: write them
  the way a person says them.
- Plain-spoken and authoritative, in the present tense. No hype words, no exclamation marks, no
  emoji, no rhetorical filler, no "not X, but Y" flourish (a plain with-and-without contrast, or a
  plain correction of a wrong belief, is not one).
- A deep concept stays in its computer-science framing, explained so a non-technical person follows
  it, in the words § The eight beats allows.
- Numbers are numerals. Every fact is real: never invent a statistic, a date, a count or a quote
  about the world. An example's own values may be made up when the line plainly presents them as
  the example's.

## The plan's blocks (`STORYBOARD.md`, before the frames)

Start from `.media/recipes/helios-explainer/storyboard-skeleton.md`.

### Frontmatter
`format: 1080x1920`, `duration: 60s`, `arc: concept-explainer`, `mode: autonomous`, `message` (the
thesis: the Payload when there is one; BRIEF.md's `message` is the learning objective, not this), `term` (BRIEF.md's, verbatim), `concept` (the same term), `audience`, and `music: none`
(code picks the music).

### `## Visual arc`
The reel planned as one film, before any frame:

```md
## Visual arc

- throughline: <the one visual idea the reel builds, from the definition to the tie-together>
- colour script: <frame by frame, its mood or palette shift>
- motifs: <what recurs, and where it comes back changed>
- intensity: <where contrast rises, where it eases, where it resolves>
- bridges: <each cut that is a bridge or a carry (frame N to M: the element and how it carries), or none>
```

### `## Anchor scene`
BRIEF.md's named analogy, staged:

```md
## Anchor scene

- metaphor: <the staged analogy in one line>
- places:
  - <place id> — <interior | exterior: its kind> — <what happens there>
- hero: <entity id> — critter | object
- steps:
  - <a mapped part doing its job in the analogy> — <the real step's technical name>
- entities:
  - <id> — <what it is> — stands for <the real part> — <how it is built> — beats <n, n>
  - <id> — <who it is> — stands for <the real part> — critter <body>, role <role|bare> — beats <n, n>
- states: <each variable's start value, and how each beat changes it>
```

- **Stage it; never swap it.** One scene that shows the analogy's defining trait at the moment that
  trait does its job. Its places, its hero, its steps' wording and how it moves are yours; what the
  analogy is, and what each part stands for, are not.
- **`places`**: every place the story happens in or goes to, one line each, each a kind chosen for
  what its beats need.
- **`hero`**: exactly `- hero: <entity id> — critter` or `- hero: <entity id> — object`. Code reads
  this line to set up the hand-off.
- **A critter's entity line** says how it is built as `critter <body>, role <role|bare>`: the body
  `orange` for the critter hero and `green`, `ink` or `white` for everyone else, and the role one of
  the kit's `ROLES` names (`frame.md` § Roles) or `bare`. The role is the one a stranger would name
  the character by in this story; pick `bare` when none of the kit's roles is that character
  (`house-style.md` § Critter roles).
- **`steps`**: 3–5, in the order they happen: the moments where the analogy's mapped parts
  (BRIEF.md's rows) do their jobs, each with the real step it stands for, by its technical name.
- **`entities`**: every mapped part the reel shows, plus any actor you cast who is not in the
  mapping (its "stands for" names who does this in real life). "How it is built" tells the scene
  builder what to draw: the thing, named as a stranger would name it in this place; a bank asset
  (`assets/kit/props/CATALOG.md`) only when its tags say it is exactly this thing in this setting,
  written `prop: <bank name> (exact: <its is line>, in <this setting>)`.
- **`states`**: every number, position and outcome the scene shows, so each frame starts where the
  last one left it.

## Frame fields

Every frame keeps the skeleton's `duration`, `hold`, `transition_in`, `status`, `src` and `type`, and
fills the fields below. `transition_in` is always `cut`: the assembly joins frames by cut, and a
bridge or transition you plan is built inside the frames, from the shot lines' `carry` and the
visual arc's `bridges`.

- `ground:` `paper` or `stage` (frame 8 is `white`; frame 1 has none), the one its mood in the colour script calls
  for (frame.md § Grounds). Frame 3's ground is the card's: `paper` unless the colour script needs
  the stage. `room` is only for the anchor scene's `look: world` frames that stage the analogy:
  they are `room` in every mood (their dark beat is the dusk room, `house-style.md` § The analogy
  frame). Blend, mechanism and real-example frames keep `paper` or `stage`.
- `look:` (frames 2–7; frames 1 and 8 have none), one of:
  - `world`: the analogy's places, through the camera;
  - `mechanism`: the real technology, its real things drawn as objects;
  - `blend`: both in one frame, or one becoming the other on screen.

  The builders and the checks read each frame's kind from its look, never from its number. Two
  beats' jobs narrow it: frame 3 (code's card over the world) is `world`; frame 6 (the real example) is
  `mechanism`. The rest is yours, chosen for the
  beat's job and the visual arc; `minimums.md` 1 and 2 say what at least two frames must do. A
  mechanism frame that departs from the house's mechanism look (`house-style.md` § Mechanism frames)
  says what it looks like instead in its `scene:` line.
- `voiceover:` the frame's line, equal to `SCRIPT.md`.
- `scene:` what a viewer sees, as a viewer would say it, never what it stands for: no parentheses,
  no "=". Code builds the readers' test from these lines. A tool the frame must use that no shot line
  names (the step tracker, a journey between places) is named here.
- `shots:` one line per shot (below). Frame 3 has none (code builds it); frame 5 may keep one
  framing under its card and leave it out.
- Frame 3: `handoff_parts:` and `world_sounds:`. Frame 5: `definition:` and `part_of_speech:`.

Nothing else, and no music mood. Sound is planned where it is built: each frame builder turns its
shots' actions into that frame's sound events, so the plan carries no `sfx:` lines.

## Shot lines

```md
- shots:
  - <size> — <subject> — on "<cue words>" — angle: <where the camera stands> — why: <what the viewer learns or feels>
  - <size> — <subject> — on "<cue words>" — angle: <…> — why: <…> — cast: <entity ids> — place: <place id> — carry: <element id> box <x0> <y0> <x1> <y1>
```

- **size**: `wide`, `medium`, `close` or `insert`.
- **subject**: what the voice names while the shot is on screen, named as a viewer would name it:
  the readers' test shows it.
- **on "<cue words>"**: the words the cut lands on, copied from the voiceover. The first shot may
  say `at 0s` instead.
- **angle**: where the camera stands: its side and its height (the size says how close).
- **why**: what the viewer learns or feels from this shot (`craft.md` § 4).
- **The put-down beat:** a critter whose role holds a hand prop puts it down on screen before the
  first shot where it uses its hands (`house-style.md` § Critter roles, R2). Plan it as a shot line
  (or the `scene:` line) that names the critter and says it puts the prop down, and name the critter
  and its action in every shot where it handles something: the lint reads both from those lines.
- Optional: **cast** (the entity ids in the shot's place, the subject among them: a critter stays
  in the cast of every later shot of its place, and an insert says how it reads there, whole or a
  glimpse of its body behind the set; one that leaves walks out on screen), **place** (a `places` id),
  **carry** (an element that crosses this cut, as the visual arc's bridges plan it, and the screen box
  it holds on both sides, in frame pixels inside the safe area: frame.md § What the kit builds). The
  last shot of one frame and the first of the next both carry it, with the same id and box.

One shot per sub-bullet, with no semicolon inside a line. The cue words fix the order; the lengths
come from the real voice later. A frame's first shot follows the previous frame's last shot, so the
cut between frames is a cut like any other (`minimums.md` § Jump cuts).
