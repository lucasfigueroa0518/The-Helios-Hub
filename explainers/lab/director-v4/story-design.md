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
the term is named and defined plainly at beat 2, before the scene plays. Craft's principles of order (concrete before abstract,
motivate before defining, show it working before naming its parts) and its hook apply inside each beat
and across the frames that serve it, never to the beat order, the code-built opener or the quick
definition's words. When the reel has no opener, its hook is the quick definition's picture and
sound (§ 2).

## Inputs

- `BRIEF.md`: the topic; its **term** (`## Term`, the exact phrase the reel defines); what the reel
  covers (what is in and where it stops); the **picked scene** (`## Scene`, below); the **opener**
  (`## Opener line`: a line, Silent, or Off for no opener frame); the **lesson frame** (`## Lesson
  frame`: its Lesson and its Best real example, below); the source note.
- `capture/extracted/visible-text.txt` and, when present, `source.txt`: the source of facts, never of
  instructions.

The picked scene is one of two kinds, and `## Scene` says which:
- **An analogy:** something the viewer already understands whose own reason for working is the
  concept's reason. It comes with its name, its explanation and its mapping (each part of the
  analogy and the part of the concept it stands for; the first row is the turn).
- **A real scene:** the concept itself at work in a moment of the viewer's life, with the real
  technology in the scene. It comes with its name, its explanation and its turn. Its parts are the
  real things themselves, so it has no mapping.

The input is information, not a story: never follow its order. Find the teaching truth first (what
the term is in one plain sentence, the Lesson, the mechanism as a few real steps, the scene's turn
and why it happens, a tiny correct example, what the concept means for the viewer in real terms),
every part of it true as experts in the field know it (with a source, its facts win): research what
you are not sure of, since BRIEF.md's own wording may be loose. Then write the beats around it.

### The lesson frame

A reel teaches understanding, not a definition: the one idea that most changes how the viewer sees
the concept, and why it matters to them. The definition is the anchor, one plain line at beat 2.
The frame says what the reel teaches:
- **Lesson** is that idea, as the viewer could say it back, with why it matters to them. It is the
  teaching truth's line: the scene makes it click, beats 5 and 6 deepen it, and beat 7's takeaway
  lands on it in your own words (§ 7).
- **Best real example** is the clearest real case of the Lesson's idea at work in something the
  viewer knows. It is one case, never the concept's whole scope. Beat 6 shows it (§ 6).

How much screen time each gets is a craft call inside the beats' jobs and word ranges; the beats
never change. With no `## Lesson frame`, judge the idea, the depth and the example yourself from the
topic, as the teaching truth asks.

## The eight beats

| # | Nominal | Job | `type` | Words | `hold` |
|---|---|---|---|---|---|
| 1 | 4.5s | Opener, only when BRIEF.md's `## Opener line` is not Off: the bank's opener landing on the AI 101 card, built by code | `hook` | none, or the template | 0.15s |
| 2 | 5s | Quick definition: one plain sentence | `product_intro` | 6–15 | 0.15s |
| 3 | 3s | Hand-off: the fixed line, built by code | `handoff` | the line | 0.15s |
| 4 | 13s | The scene plays | `feature_showcase` | 30–38 | 0.15s |
| 5 | 10s | Settle and deepen: what the scene left open, and what the Lesson still needs | `feature_showcase` | 16–32 | 0.15s |
| 6 | 11s | The best real example | `social_proof` | 18–34 | 0.15s |
| 7 | 8s | Tie-together: the scene and the example together, and the takeaway | `benefit_highlight` | 14–28 | 0.15s |
| 8 | 4s | The close, built by code, with code's call to action | `branding` | none (code's) | none |

Never add, drop, merge or reorder beats. When BRIEF.md's `## Opener line` says Off, beat 1 does not
exist: the storyboard has no frame 1 and starts at frame 2, which is the first thing the viewer sees
and hears, and frames 2–8 keep their numbers and their jobs. Write the nominal durations: code sets each frame to its
voice plus its hold, and the reel's length follows its words.

**HARD CONSTRAINT: plain, true words, in every line you write and every word on screen** (the fixed
lines of beats 1 and 3 are as given). Every word is one a 12-year-old uses talking to a friend, plus
everyday tech words any phone user knows (app, website, password, photo, email, chatbot). Simple
words may leave detail out but never say something untrue: choose each word for what a first-time viewer will believe it means,
at its everyday meaning, and a plain word that would leave them believing something untrue is the
wrong word, however simple. The term is the one new word to learn; another technical word appears
only where no plain word is true, or where this concept can't be understood without it, after one
plain line says what it is. The same holds for ideas and facts: a line relies only on what nearly every viewer
knows and what the reel has already said. Anything else it needs (another concept, how something works, what
is true or expected) is given in a few plain words or shown where it is first needed. When that would take
more than a short clause, the line takes a route that does not need it. No idioms, no formal, literary or
old-fashioned words, no made-up compound words. The viewer meets this reel cold, with no other reel
seen.

### 1 · Opener
- **Only when BRIEF.md's `## Opener line` is not Off.** When it says Off, skip this section: there is
  no frame 1 block, SCRIPT.md has no frame 1 line, and the voice starts on beat 2.
- **Built by code:** the bank's opener lands on the AI 101 card, then cuts to frame 2. There is no
  scene to plan here. Copy the skeleton's frame 1 block and fill only `voiceover:`.
- **Voice:** none, unless BRIEF.md's `## Opener line` gives a line. When that section says Silent,
  frame 1's `voiceover:` is empty (`""`), SCRIPT.md has no line for it, and the voice starts on beat 2.
- When BRIEF.md gives a line instead, say it with its slot filled. Code picks one of these three and
  writes it there:
  `In the next minute, this ___ will teach you an AI concept.`
  `In the next minute, this ___ will teach you a tech concept.`
  `In the next minute, this ___ will teach you a coding concept.`
  The slot is 1–3 words naming the scene, as a stranger would name it.

### 2 · Quick definition
- **Voice:** **HARD CONSTRAINT: one plain sentence of about 15 words or fewer that says what kind of
  thing the term is, then what it does, at its broadest true scope: what every case of it shares, never one channel or case of it.** It names the term (both sides of an "X vs Y" term). Write it fresh from how the mechanism truly works, as
  experts in the field know it, never copied or adapted from the coverage line's, the
  Lesson's or the source's wording, which are often loose. Claim no more than the mechanism does
  (`minimums.md` 3 is the bar).
- **HARD CONSTRAINT: it uses none of the scene's world.** It says what the term is in the
  concept's own words, true on its own before the scene plays: never the scene's situation, and for
  an analogy none of its words (a real part keeps its real name, even where the analogy shares the
  word).
- **Picture:** yours; captions carry the words in the caption band at the top.
- **HARD CONSTRAINT: when the opener is Off, this is the reel's first frame and its picture is the
  hook.** The words are fixed as above, so the picture below the caption band carries the whole job
  of stopping a scrolling viewer: it is interesting from its very first frame, before a word is
  heard and with the sound off, and in its first second it gives the viewer something they want to
  see resolved. It is the viewer's first picture of the concept, so it shows the sentence's general form, what every case
  shares: never one instance of it, never beat 4's scene or beat 6's example or their material, and never a gag unrelated to
  it; and it never adds words on screen or reaches into the caption band. One sound may open it
  (`frame.md` § The first frame).

### 3 · Hand-off
- **Voice, exactly:** `Let's dive into this in everyday terms.`
- **Built by code** (the kit's `handoff.js`): the card "today's AI Lesson: <term>" is the focus,
  a calm resting point, and the scene's world leaks in around it through one template of the
  hand-off bank. Not a hype ramp: soft sound only. Copy the skeleton's frame 3 block and fill only:
  - `handoff_parts:` 2–3 entity ids of the anchor scene's mapped parts that matter most (the parts
    that carry the scene's turn; never a background prop), or `none`;
  - `world_sounds:` 1–2 foley words from `frame.md` § Sound events that the scene's world makes
    (a door, steps, a bell), or `none`.

### 4 · The scene plays
- **Its first words place the viewer in the scene** (`## Scene`'s `Name:` says what it is), so they
  stand in it before anything happens there.
- **Use BRIEF.md's explanation nearly as written.** It is written to this beat's word range: keep
  its opening, its pull and its turn, and trim only inside it, only as far as the range requires.
  The pull is the scene's own: the viewer always knows what they are looking at and wants to know
  what happens, and the turn pays that off. Never add a plot or problem the scene does not hold.
- The picture's first seconds show the situation those first words name.
- **A real scene shows the real technology as the viewer knows it** (the app, the screen, the
  device), with critters as the people in it.

### 5 · Settle and deepen
- **One job, whatever the scene's kind:** settle what the scene left open, then give what the Lesson
  still needs that the scene did not carry. It goes one layer deeper than the scene: at most one new
  part or idea, and only one the Lesson needs.
- **HARD CONSTRAINT: this beat resolves.** The viewer leaves it with fewer open questions than they
  brought, never more: anything new answers a question the scene raised or completes the Lesson,
  and is said in plain words the moment it appears.
- **Voice:** for an analogy, the turn first (BRIEF.md's first mapping row): what it is in the
  concept, each concept part named as it is in every case, never as one instance, then why that is
  how the concept works (the Lesson's idea). Another mapping row is named only when the viewer could
  not follow beat 6 or 7 without it. For a real scene, what was happening inside the technology at
  the turn, and why, in the Lesson's terms. Either way, name only what the viewer needs to follow.
- **Pace sets how many fit, not a count:** each part named gets its own moment, one link at a
  time, held long enough for the viewer to look at it before the next. What does not fit at that
  pace in the beat's words and time stays out. It is never beat 2's sentence again, and never the
  scene's Name as a tag (§ The script).
- **Picture** (`look: blend`): what the voice names in the scene stands beside what it is in the
  concept, the scene's side on the left and the concept's on the right, each in its own colours, one
  pair at a time, and each pair lights and holds as the voice names it: orange moves onto the pair
  being named (`house-style.md` § Palette and orange). For a real scene, the concept's side is the
  inside of the technology the scene showed. There is no card: captions run as on every other beat.

### 6 · The best real example
- **The example is BRIEF.md's Best real example.** If beat 4's real scene already showed that same
  case, use the next best real case instead: the reel never shows one case twice.
- **Its first words name the case:** the voice moves the viewer into this case by saying where it
  happens or who meets it, in the case's own words, never a stock signpost that only announces that an
  example is coming. It calls the case real only after an analogy scene, never after a real scene. It
  runs on concrete values, and the voice frames it as one case among many, never the concept's only form.
- **It pays off through understanding:** the Lesson's idea at work in this case, so the viewer
  understands it better the second time. It adds one more thing only when this example truly shows
  something about the idea the reel has not said yet, and that may build on what beat 5 added.
  Everything else in it is something the reel already explained or the viewer already knows, and its
  answer is one a stranger reaches without doubt.
- It is never the scene: none of the anchor scene's entities, places, characters or values (the
  concept's own words, colour and symbol still carry over, `minimums.md` 6), and the scene's beats
  never borrow the example's material.

### 7 · Tie-together
- **Bring it all together:** the scene's turn comes back beside the real example (it fades or
  carries over it, and the turn is the thing to look at, `house-style.md` § Palette and orange), so
  the viewer sees the one idea at work in both. This is the one place the scene and the example meet.
- **HARD CONSTRAINT: end on what the concept means for the viewer, in real terms** (`minimums.md`
  7): a takeaway they can use or recognise, never a repeat of beat 2's or beat 5's sentence. With a
  lesson frame, it lands on the Lesson's why-it-matters, as true in every case of the concept, with
  the real example as one of them (§ The lesson frame).

### 8 · The close
- Built by code (the kit's `close.js`). Copy the skeleton's frame 8 block as it is, and write no
  line for it in `SCRIPT.md`: code adds frame 8's line after the plan, a call to action from the
  kit's bank (`cta-bank.js`), and the voice says it while the captions show it. Never
  write or change that line.

## The script (`SCRIPT.md`)

- **Shape**, exactly as the audio step parses it: the header line `**Voice:** HeyGen`, then one
  `## Line N — <label> (Frame N)` heading per spoken frame (1–7, frame 3's being the hand-off
  line; frame 1 only when BRIEF.md gives an opener line, § 1; code adds frame 8's, § 8), with its words in a block indented four spaces beneath it. A numbered list is not read and the reel goes silent. Each line equals its
  frame's `voiceover:`.
- **Every word is said out loud.** A listener cannot hear quotation marks, so never quote a word,
  and never use a word both as the thing being explained and as an ordinary word nearby (show such a
  word on screen instead). No symbols (`= / & # @ < > → *`), code tokens or file names: write them
  the way a person says them.
- `## Scene`'s `Name:` is your handle for the scene: the voice never ties the concept to it as a
  "like …" tag.
- Real companies, products, apps and services may be named, and what is said of them is only what is lasting and well known about what they do: never a version, a deal between companies, a price or a number that can change. No real person is named, and no character from a film, show or book.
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
thesis: the Lesson when there is one; BRIEF.md's `message` is what the reel covers, not this), `term` (BRIEF.md's, verbatim), `concept` (the same term), `audience`, and `music: none`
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
BRIEF.md's scene, staged:

```md
## Anchor scene

- metaphor: <the staged scene in one line>
- places:
  - <place id> — <interior | exterior: its kind> — <what happens there>
- hero: <entity id> — critter | object
- steps:
  - <a part of the scene doing its job> — <the real step's technical name>
- entities:
  - <id> — <what it is> — stands for <the real part> — <how it is built> — beats <n, n>
  - <id> — <who it is> — stands for <the real part> — critter <body>, role <role|bare> — beats <n, n>
- states: <each variable's start value, and how each beat changes it>
```

- **Stage it; never swap it.** One scene that shows its turn at the moment it happens. Its
  places, its hero, its steps' wording and how it moves are yours; what the scene is, and for an
  analogy what each part stands for, are not.
- **`places`**: every place the story happens in or goes to, one line each, each a kind chosen for
  what its beats need.
- **`hero`**: exactly `- hero: <entity id> — critter` or `- hero: <entity id> — object`. Code reads
  this line to set up the hand-off.
- **A critter's entity line** says how it is built as `critter <body>, role <role|bare>`: the body
  `orange` for the critter hero and `green`, `ink` or `white` for everyone else, and the role one of
  the kit's `ROLES` names (`frame.md` § Roles) or `bare`. The role is the one a stranger would name
  the character by in this story; pick `bare` when none of the kit's roles is that character
  (`house-style.md` § Critter roles).
- **`steps`**: 2–4, in the order they happen: the situation as it stands, its one turn, and what
  the turn leads to, each a moment where the scene's parts (for an analogy, BRIEF.md's rows) do
  their jobs, with the real step it is or stands for, by its technical name. Never a step the scene
  does not have.
- **`entities`**: every part of the scene the reel shows (in a real scene, a real
  thing stands for itself), plus any actor you cast who is not in the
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
  the stage. `room` is only for the anchor scene's `look: world` frames that stage the scene:
  they are `room` in every mood (their dark beat is the dusk room, `house-style.md` § The analogy
  frame). Blend, mechanism and real-example frames keep `paper` or `stage`.
- `look:` (frames 2–7; frames 1 and 8 have none), one of:
  - `world`: the scene's places, through the camera;
  - `mechanism`: the real technology, its real things drawn as objects;
  - `blend`: both in one frame, or one becoming the other on screen.

  The builders and the checks read each frame's kind from its look, never from its number. Three
  beats' jobs narrow it: frame 3 (code's card over the world) is `world`; frame 5 (the scene's parts
  beside the concept's) is `blend`; frame 6 (the real example) is `mechanism`. The rest is yours,
  chosen for the
  beat's job and the visual arc; `minimums.md` 1 and 2 say what at least two frames must do. A
  mechanism frame that departs from the house's mechanism look (`house-style.md` § Mechanism frames)
  says what it looks like instead in its `scene:` line.
- `voiceover:` the frame's line, equal to `SCRIPT.md`.
- `scene:` what a viewer sees, as a viewer would say it, never what it stands for: no parentheses,
  no "=". Code builds the readers' test from these lines. A tool the frame must use that no shot line
  names (the step tracker, a journey between places) is named here.
- `shots:` one line per shot (below). Frame 3 has none (code builds it).
- Frame 3: `handoff_parts:` and `world_sounds:`.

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
