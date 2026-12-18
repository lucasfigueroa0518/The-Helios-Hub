# Hook alignment — 2026-12-18

Lucas's goal: the opening hook (1) pulls the viewer in and (2) never leans on anything or anybody the average viewer
(15–45, getting better at AI, not technical) doesn't know or care about. New rule (approved): the opening names and
shows only people the viewer already recognises, famous companies, products and places; anyone else is said and shown
by their role or their famous company and named later; the opening picture opens on what the viewer already knows; a
name is printed in the hook only for someone the viewer would recognise, otherwise their role.

**Who counts as recognisable** was already decided once, by a model: the producer's `widely_known` (HARD 9,
conservative) plus Lucas's blue-chip list, read through `knownToViewer` and handed to the writer as **The names**
(`known` / `new`). The alignment reuses that single decision everywhere (MECE): nothing re-judges it and no code list
was added. The director and the problem solver now get the same **Names** section.

Status: built locally, uncommitted. No model calls, no commits.

## 1. Contradictions found

| # | File | Quote (before) | Why it conflicted |
|---|---|---|---|
| C1 | `prompts/director.md` § The opening hook, step 3 | "Open on a person where you can: a face the story is about stops a scrolling viewer better than a logo, a building or a page, so start on a photo of a person in the story (the protagonist when the line allows)…" | Pushes the hook to open on a face whoever it is; an unknown protagonist's face is exactly what the rule bans. |
| C2 | `prompts/director.md` step 4 | "Names are never labels: code prints them from the pictures." | Code printed every shown person's name (`cNameCard`, slot reels, versus sides, tower cards, the six's `nameUp`, the plates' `personName`), with no way for the director to stop it. |
| C3 | `prompts/director.md` HARD CONSTRAINT 8 | "Every person a frame shows has been named by the reel at or before that frame; … the others carry their name written onto the scene" | In frame 1 (and its fallback blueprint) this forces an unknown person's name onto the screen. |
| C4 | `craft/director-craft.md` § 6 | "Open on the best image for the spoken line, with a preference for a photo of a person" | Same pull as C1, one layer down. |
| C5 | `prompts/creative-pass.md` § The opening | "…or it opens on a logo, building or page when the option holds a photo of a person that fits the line" | Told the problem solver a famous logo opening is weak whenever any face exists, and to swap toward the face. |
| C6 | `craft/principles.md` hook principle 18 | "When that name is not the protagonist's, hand the story to the protagonist within the first line or two." | With an unknown protagonist this invites naming a stranger in line 1. |
| C7 | `craft/principles.md` hook principle 29 | "never open on "There is", a pronoun or an unexplained name." | Bans only an *unexplained* name; an explained-yet-unknown one ("X, the interim CEO") passed. |
| C8 | `craft/principles.md` must 1 | (no rule on whom the hook names) | The rule had no mandatory home in the writer's layer. |
| C9 | `craft/principles.md` § The hook intro | "The hook earns that by making them care, a lot, at once." | "At once" reads against the payoff rule (the hook hits on its last clause). |
| C10 | `lib/reel-ai-drama/checks/first-viewer.ts` + `production/run.ts` (setting `hook_seconds` = 1.5) | "the hook must land within ${hookLimit}s" / "The hook lands at …s, after 1.5s." | The first viewer's "when did you know the question" lands when the payoff lands (end of line 1, ~3–5 s). A fixed 1.5 s fired on almost every reel and pushed toward front-loading names. (The 1.5 s lives in code and settings, not in `first-viewer.md`.) |
| C11 | `prompts/fix.md` | "the opening didn't grab within `hook_seconds`" | Same as C10. |
| C12 | `hooks/eligibility.ts` NEEDS `wall_of_screens` | "the first is the big centre set the reel opens on (a face is best)" | Any face, known or not. |
| C13 | `hooks/eligibility.ts` MEANING `decrypt` | "One person identified: who was really behind it" | The template's whole job is to reveal a face and print its name big: the exact failure when the person is unknown. |
| C14 | `hooks/eligibility.ts` NEEDS `slot`, `redacted`, `deadline`, `fork` | "each under its name"; "on their name" | Assumed the line says and the screen prints the person's name. |
| C15 | `prompts/story-editor.md` step 1 | (cold read of `L1` with no names check) | The words' check layer could pass a stranger named in the hook. |
| C16 | `prompts/first-viewer.md` confusion list | (only "a name … arrived with nothing to tell you who that was") | An explained-but-unknown name in the opening wasn't something the viewer was asked to report. |
| C17 | `prompts/writer-revise.md` | "A rewritten `L1` keeps to must 1's word limit" | Pointed at only part of must 1. |
| C18 | `types.ts` `HookLabel` doc | "Names never come from labels: they come from the pictures." | Untrue once roles replace unknown names. |

Checked and consistent (no edit): `producer.md` HARD 1 ("a face the viewer knows carries the hook") and HARD 8/9;
`writer.md` step 1 (stories through people: the protagonist is still followed; in the hook an unknown one enters by role);
principles must 6, 8, 13, 35; `story-timing.md`; `kit/FRAME.md`; `integrity.md`, `post-text.md`, `frame-worker.md`,
`harvest-look.md`, `visuals-look.md`, `design-review.md`, `reporting.md`. Retired hooks' text (`lock_on` "The one person no
one noticed", `darkroom` "a stranger") left alone: never offered. The ten new scene entries were not touched.

## 2. Edits (before → after, verbatim)

### `explainers/reel-ai-drama/craft/principles.md`
- Must 1, end. Before: "…A time tied to something the viewer already knows is not a bare date, and may carry the consequence. [MD-115, MD-118, MD-34, MD-134]"
  After: "…A time tied to something the viewer already knows is not a bare date, and may carry the consequence. It names only people, companies and products among the names' `known`, and places anyone knows; anyone else is said by their role or by the famous company they belong to, and their name waits for a later line. [MD-115, MD-118, MD-34, MD-134; Lucas, 2026-12-18]"
- Hook intro. Before: "The viewer decides in a second and a half whether to stay. The hook earns that by making them care, a lot, at once. [MD-115]"
  After: "The viewer decides in a second and a half whether to stay. The hook earns that with something they already know in its first words and a payoff that makes them care, a lot. [MD-115; Lucas, 2026-12-18]"
- 18. Before: "…and let a person or a company the viewer knows carry it. A consequence from after the episode can carry the hook as the reason to care; the question the hook opens is still the episode's (27). When that name is not the protagonist's, hand the story to the protagonist within the first line or two. An event…"
  After: "…and let a person, company or product the viewer already knows carry it (must 1). A consequence from after the episode can carry the hook as the reason to care; the question the hook opens is still the episode's (27). A protagonist the viewer doesn't know enters the hook by their role or their famous company, or not at all, and is named later; when the hook's known name is not the protagonist, the story passes to the protagonist within the next line or two. An event…"
- 29. Before: "never open on "There is", a pronoun or an unexplained name."
  After: "never open on "There is", a pronoun or a name the viewer doesn't already know, explained or not (must 1)."

### `explainers/reel-ai-drama/prompts/director.md`
- What you get, new bullet after the fact sheet: "- **The names** — `known`, the people, companies and products a viewer needs no introduction to, and `new`, the ones they would have to learn. Story selection decided it: read it, never re-judge it. [Lucas, 2026-12-18]"
- Opening hook step 3. Before: "Each image lands on the words that say what it shows: a person or a logo on their name (code moves it there when the line says the name), a place or a thing on the word that names it, never on words about something else or on a bare "he", "into" or "the". Open on a person where you can: a face the story is about stops a scrolling viewer better than a logo, a building or a page, so start on a photo of a person in the story (the protagonist when the line allows) when one in the option fits the line. Open on a logo, place or page only when it clearly carries the line better than any person's photo in the option."
  After: "Each image lands on the words that say what it shows: a person or a logo on their name, or on the role the line gives them (code moves a picture onto its name when the line says it), a place or a thing on the word that names it, never on words about something else or on a bare "he", "into" or "the". Open on what the viewer already knows: a face from the names' `known`, a famous logo or product, or a scene that needs no introduction; an unknown face stops no one. A person outside `known` is shown later in the hook, by their famous company's logo or by their photo under their role; they open it only when no option can open on something the viewer knows. [Lucas, 2026-12-18]"
- Step 4. Before: "Names are never labels: code prints them from the pictures. Leave out a label the script can't fill; the hook plays without it."
  After: "Names are never labels: code prints a person's name from their picture only when their beat is `known`. Mark each beat `known: false` when it shows a person outside the names' `known`, and give that person a short role (`for` their picture), copied from the opening line or the cast: code prints it where the name would be. Leave out a label the script can't fill; the hook plays without it."
- HARD CONSTRAINT 8, inserted before "A picture marked `identity_unconfirmed`…": "In frame 1, a person outside the names' `known` carries their role from the opening line instead of their name, and counts as named by it (The opening hook)."
- HARD CONSTRAINT 18, beats. Before: "each `{ asset, on }`, … (the words that say what the image shows; a person or logo on their name), the first on the line's opening words, spread over the line up to the charged word."
  After: "each `{ asset, on, known }`, … (the words that say what the image shows; a person or logo on their name or role), the first on the line's opening words, spread over the line up to the charged word; `known` is `false` for a person outside the names' `known`, otherwise `true`."
- HARD CONSTRAINT 18, labels. Before: "`labels` are the words the option's `needs` says it prints, in its order: each `{ text, on, for }`, … Empty when the option prints none."
  After: "`labels` are the words the option's `needs` says it prints, in its order, and a role for each beat marked `known: false`: each `{ text, on, for }`, … Empty when the option prints none and no beat is `known: false`."

### `explainers/reel-ai-drama/craft/director-craft.md` § 6
Before: "**Open on the best image for the spoken line, with a preference for a photo of a person** — when one fits the line; otherwise the company, product, artifact or place the line is about. It is moving…"
After: "**Open on the best image for the spoken line that the viewer already knows** — a famous face, a famous logo or product, or a scene that needs no introduction; never a face they wouldn't know. It is moving…"

### `explainers/reel-ai-drama/prompts/creative-pass.md`
- Message: "…plays, if any, and lists the hook options, the only hooks the reel's pictures can carry." → "…plays, if any, lists the hook options, the only hooks the reel's pictures can carry, and gives the names (`known`, the people, companies and products a viewer needs no introduction to)."
- Weak opening: "…or it opens on a logo, building or page when the option holds a photo of a person that fits the line)" → "…or it opens on a face the viewer wouldn't know, or prints the name of someone outside the names' `known`)"
- Swap beats: "`{ asset, on }`, … (… a person or logo on their name); `headlines`," → "`{ asset, on, known }`, … (… a person or logo on their name or role), `known` `false` for a person outside the names' `known` (code prints their role label, never their name), otherwise `true`; `headlines`,"
- Swap labels: "`labels`, the words that option's `needs` says it prints, each" → "`labels`, the words that option's `needs` says it prints, and a role for each beat marked `known: false`, each"

### `explainers/reel-ai-drama/prompts/story-editor.md` step 1
Appended: "It also gets a note when it names anyone outside the names a viewer already knows (must 1). [MD-122; Lucas, 2026-12-18]" (tag was "[MD-122]").

### `explainers/reel-ai-drama/prompts/writer-revise.md`
"A rewritten `L1` keeps to must 1's word limit," → "A rewritten `L1` keeps to must 1 (its word limit and its names),"

### `explainers/reel-ai-drama/prompts/first-viewer.md`
"…there were more new names than you could keep straight. A name you recognized…" → "…there were more new names than you could keep straight; the opening leaned on someone or something you didn't recognize, as if you should already care. A name you recognized…"

### `explainers/reel-ai-drama/prompts/fix.md`
"(the opening didn't grab within `hook_seconds`, or" → "(the opening didn't grab by the end of its line, or"

### `lib/reel-ai-drama/hooks/eligibility.ts` (menu text only; gates and scene entries untouched)
- MEANING decrypt: "One person identified: who was really behind it" → "One person the viewer knows, revealed: who was really behind it"
- NEEDS wall_of_screens: "(a face is best)" → "(best: a face, logo or product the viewer already knows)"
- NEEDS slot: "…on the charged words, each under its name" → "…on the charged words, each under its name (a role, for a person marked `known: false`)"
- NEEDS redacted: "…said or wrote it, on their name;" → "…said or wrote it, on their name or role;"
- NEEDS deadline: "the one who set it, on their name;" → "the one who set it, on their name or role;"
- NEEDS fork: "person A on their name, person B on their name" → "person A on their name or role, person B on their name or role"

### Code (the smallest sound change)
- `lib/reel-ai-drama/types.ts`: `HookBeat` gains optional `known?: boolean` (doc says: false = name never printed, role printed; missing on older plans = names as before). `HookLabel` doc notes the exception.
- `lib/reel-ai-drama/writing/schemas.ts`: hook beats are `{ asset, on, known }`, `known` a required boolean (director plan and creative swap share the schema).
- `lib/reel-ai-drama/hooks/eligibility.ts`: new `withKnown` carries the director's marks by picture onto whatever beats survive resolve (kept, moved onto names, or re-laid by code) and flags "The hook opens on Vn, a face the viewer wouldn't know." when the first beat is an unknown person.
- `explainers/reel-ai-drama/kit/hooks/plan.js`: one chokepoint, `asShown(choice, media)`, applied in `planHook` before any template plans. For a person beat marked `known: false` it sets the picture's `shown_as` to its role label (or empty) and drops that label as a separate caption. `nameOf` reads `shown_as` first; new `shortName` keeps a role whole instead of cutting it to a "surname". Slot, versus, tower (`plan.js`) and the six's vote columns (`plan-six.js`) use `shortName`. Decrypt, storm, the plates pair and the six's cards print the role through `nameOf` with no change. A missing flag changes nothing.
- `lib/reel-ai-drama/writing/director.ts`: the shared input adds `section('Names', namesForWriting(facts.cast))` (same bytes on the fix round; cache prefix unchanged in shape).
- `lib/reel-ai-drama/production/creative.ts` + `run.ts`: the creative pass gets the same Names section.
- `lib/reel-ai-drama/writing/validate.ts`: soft check `strangerInHook`: `L1` saying a cast name outside `known` gets one writer round, then ships as a flag (never blocks).
- `lib/reel-ai-drama/checks/first-viewer.ts` + `run.ts`: `hookLimit(hook_seconds, openingSeconds)`; the first viewer's hook time is held to the end of the opening line (from its timing file), with `hook_seconds` as the floor.
- `lib/reel-ai-drama/render/frames.capability.ts`: role-not-name added; code-chosen hooks noted as printing every name; nearby wording tightened (net −11 chars).
- Tests: `tests/reel-ai-drama-hook-known.test.ts` (7, offline); `tests/reel-ai-drama-iter8-plan.test.ts` now matches principle 18's new wording. Run of all `tests/reel-ai-drama-*.test.ts` + capabilities: 963 tests, 960 pass, 2 fail, both outside this change (capability cards size, pre-existing; cinematic sound kit at 2.15 MB, from the new scene sfx); `tsc --noEmit` clean.

## 3. Stress test (22 hypothetical openings)

| # | Opening | Writer (must 1, P18/29) | Director / code | One answer? |
|---|---|---|---|---|
| 1 | Unknown founder sues a famous company | Founder said as "a startup's founder"; famous company named | Opens on the famous logo; founder's photo later, `known: false`, role printed | Yes |
| 2 | Famous CEO fires an unknown deputy | CEO named; deputy "his deputy" | Opens on the famous face; deputy by role | Yes |
| 3 | A famous government body gives an AI company an ultimatum | Body named (famous); company named only if in `known`, else by its famous product or plainly ("an AI lab") | Opens on the famous building/logo | Yes; whether it makes the viewer *care* is P18/21, not this rule (see open items) |
| 4 | An unknown researcher who is famous today | `known` is about the viewer now: named; P8 adds who they were then | Face may open, name printed | Yes |
| 5 | Two unknown startups fight | Both by role; selection guarantees something known (producer HARD 8) carries the line | Opens on the known thing or a no-introduction scene | Yes |
| 6 | Known person plus unknown rival | Known named; rival by role | Opens on the known face; rival photo under role | Yes |
| 7 | Unknown protagonist (stories through people) | Enters by role or not at all; named in a later line with a plain handle (must 6) | Protagonist's photo later under role | Yes |
| 8 | Famous company, no person ("the board") | "[Company]'s board" | Opens on the logo | Yes |
| 9 | Only person-only hooks offered, face unknown | — | Tie-break: opens on them under their role (`known: false`), flagged | Yes (flagged) |
| 10 | Famous product, unknown maker | "the maker of [product]" | Opens on the product | Yes |
| 11 | Twist is an unknown person's identity | Not named in the hook | Decrypt's meaning now excludes it; another option | Yes |
| 12 | Known person's unknown cofounder | "[known]'s cofounder" | Known face first | Yes |
| 13 | Famous place | Named | Place photo can open | Yes |
| 14 | Obscure place | Described, not named (model's judgement) | Scene photo, no name | Yes |
| 15 | Lesser-known regulator | By role ("Europe's regulators") | Opens on a known thing | Yes |
| 16 | Known and unknown people, close stakes | Producer already picks the famous one as protagonist | — | Yes |
| 17 | Fork/redacted/table whose shape needs person A first, A unknown | — | Pick another option; tie-break only if none | Yes |
| 18 | Wall of Screens | — | NEEDS: centre set best a known face/logo/product | Yes |
| 19 | Old plan without `known` (remaster) | — | Names print as before | Yes |
| 20 | Director names no hook (code chooses) | — | Code can't judge; names print | No: open item |
| 21 | Opening line 3.8 s, viewer knows the question at 3.5 s | — | `hookLimit` = 3.8 s: no finding (was a finding at 1.5 s) | Yes |
| 22 | Unknown person whose cast role is over 3 words | Line says a short role | Role label from the line; a too-long one is dropped and nothing prints (no name) | Yes |

## 4. Left open
- **Code-chosen hooks** (`codeChoice`, fallback, and beats code adds to reach a hook's minimum) carry no `known` mark, so they print every name. Code can't judge who is recognisable; a fix would stamp marks from the names list inside `resolveHook` (needs the cast in `ResolveContext`). Noted in the capability note.
- **Opening tie-break (#9)**: when every option opens on an unknown face, the director opens on them under their role. Alternative: let the director answer `hook: null` and frame 1 play its blueprint, which needs `resolveHook` to stop code-choosing on null. Lucas's call.
- **"Caring" vs naming (#3)**: the trigger line ("The Pentagon gave Claude's maker until Friday. It said no.") passes the names rule when the product is in `known`; what Lucas disliked may also be that it assumes the viewer cares. That is P18/21/13's job, unchanged here.
- **`hook_seconds` setting label** in the hub form ("How fast the opening line must land.") now acts as a floor; the wording was left alone (no hub UX change without Lucas).
- **Sheet timescale**: the opening line's length comes from its 1.0× timing file; if review sheets are cut at 1.1×, the limit is ~10% lenient.
- `tests/capabilities.test.ts` was already over its size limit before this change (48,440 chars); it is now 48,429 and still fails by the same pre-existing margin.
- Live behaviour (does the director mark `known` correctly, does the writer drop strangers from `L1`) needs a human-run reel; not tested here.
