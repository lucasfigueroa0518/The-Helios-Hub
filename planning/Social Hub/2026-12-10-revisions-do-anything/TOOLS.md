# The revision tool set (draft 1)

Lucas (via Tommy, 2026-12-10): "A coding path doesn't have to be a path to one specific revision. A coding path can be a tool set … you're building the paths for the tool sets, and the tool set should be MECE in the sense they should cover any revision we would ever wanna do."

## Shape
- One shared set of tool names for every content type. Each type plugs in its own code behind each name (its fields, its pipeline steps, its checks). Same format for every type.
- The editor (one Claude conversation per message, looping over tools) reads the request, picks tools, chains them and renders. The before/after checker runs inside `render`; on a miss the editor tries another route until the checker passes (`CONTRACT.md` §5).
- MECE by what a tool does to the post. Every tool sits in exactly one family; together the families cover every leaf of `MECE.md` (any change = some chain of these).

## Families

### A. Look (read only, free)
- `read_post`: the post's full recipe, every field.
- `read_guide`: how this type is made: its pipeline steps, its design system, its house rules, what each field does.
- `view`: the rendered slides, frames, or a frame at a given time.
- `browse`: alternatives the type already has: photo pool, story / question pool, music library, sound effects.

### B. Change what exists (code, free or near-free)
- `set`: change any field in the recipe (text, color, crop, layout variant, caption, hashtags, timing values). The general tool: anything stored can change.
- `arrange`: add, remove, move, split, merge or duplicate slides or scenes; choose the cover.
- `time`: place, move or remove something at a moment or span (music change, sound effect, text on a word, a hold, a cut).

### C. Make something new (runs the type's own generation code and checks; may cost)
- `write`: rewrite or add words through the type's writer.
- `find`: find a photo or clip through the type's finder (keeps credits, reuse ledger).
- `generate`: make an AI image or clip.
- `voice`: re-record voiceover lines (voice, speed, pause, pronunciation).
- `score`: pick or change music, sound effects, mix.
- `design`: a custom design for one slide or scene from the design system (D5, D6).
- `edit_html`: change one element's HTML directly (every type; see below).
- `swap_item`: bring in a different story, tip, event, question or round from the type's pool.

### D. Check (code or a cheap look)
- `fact_check`: every changed fact against the source (never bends, D16).
- `type_checks`: the type's own fit, bounds, readability and rule checks; broken house rules are reported, not blocking (D16).
- `render`: re-render the touched slides or the video, then run the before/after checker on the result. The checker is not a tool the agent calls: it is a separate model call (no tools, no caching) that compares the snapshot's images and the field diff with the render against the person's words, and lists what is done, what is missed and what changed that nobody asked for. It replaces `look`.

### E. Talk to the person
- `cost`: estimate before paid steps. The money line is $2.50 per message ($7 for Explainers and Drama); a plan past it waits for an OK. Past the line, each retry after a checker miss waits for its own OK (D9, `CONTRACT.md` §5).
- `ask`: one surgical question about an unclear bit, naming the slide and the two choices; clear changes still run (D10).
- `report`: what changed, per change, with its error label (error log) and the real cost.

## Boundaries (so no two tools overlap)
- **B never calls a model; C always runs the type's own generation code.** `set` puts in a value the editor already has; `write` asks the type's writer for one.
- **`set` vs `arrange` vs `time`:** `set` changes the values of an element that exists; `arrange` changes which elements exist and their order on the page; `time` changes where an element sits in time. Nothing else.
- **`score` vs `time`:** `score` chooses the sound material and its levels; `time` places it.
- **`set` vs `design`:** `set` fills a field the template has; `design` makes new markup when the template has no field for it.
- **`find` vs `generate` vs `swap_item`:** found media, made media, or a different item from the type's pool.
- **`type_checks` vs the checker:** code rules vs a visual comparison with the request (run inside `render`).
- **`set`/`write`/`design` vs `edit_html`:** the first three fill fields the template draws. `edit_html` changes the element's HTML itself; once it has, the element is hand-edited and the first three are refused on it.
- Coverage of every leaf: `COVERAGE.md`.

## edit_html

One shared tool for every type: `edit_html { target, html? , brief?, fresh? }`. Give exactly one of `html` (the new HTML as is, free) or `brief` (the kit's designer changes the current HTML, priced like `design`; `fresh: true` redraws from the brief alone instead of editing). The kit's HTML store supplies `htmlOf` (the stored HTML, else what the template draws today, with media as placeholders) and `save`.

**What is HTML, per type**
- Carousels, Last Few Days, AI Events, Field Notes: each slide (`customDesign` or `customHtml` on the slide, kept in the field each kit already had).
- Wild Card: each frame (`composed.frames[n]`); a composer-written frame stays field-driven until `edit_html` touches it.
- Morning Download and Real or AI?: each frame, drawn from its stored HTML by the browser in place of the series renderer. A still frame is drawn opaque. A band-clip frame's HTML is the layer over its clip.
- AI Trivia: the question and answer frames; the HTML is the layer over the clip, with no media placeholders.
- Text on Screen: the words plate (`plate`), drawn as a transparent PNG by Playwright and laid over the clean clip. The hook stamp, its timing and its sound are unchanged.
- Explainers and AI Drama: a scene's module (`assets/frames/<id>.js`, SVG drawn by `draw(t)`), stored as `custom_html` with a hand-edited mark in the sidecar. Render mounts it as it is and skips the paid scene rebuild. The whole reel renders again (compute, no model call). If the working folder is gone (kept 7 days), `htmlOf` fails and the agent gets a miss.
- The video under Trivia, Text on Screen and band-clip frames is not HTML; changing the clip stays with `generate`, `swap_item` and the clip tools.

**Hand-edited elements and their protections**
- `edit_html` marks the element hand-edited. From then on `set`, `write` and `design` on its look or words are refused ("this element is hand-edited: change it with edit_html"). If a target cannot be placed on one element on a post that has hand-edited elements, they are refused too and ask for an element id.
- Redraws and remakes use its HTML and never the template.
- Kept open on a hand-edited element: media (`find`, `generate`, `set` of a photo), and fields that live outside the picture (caption, hashtags, alt text, a rank slide's event). AI Events and Field Notes open `custom_html` only to clear it; Field Notes also opens `photo_url`. A changed photo credit follows into hand-edited slide HTML. On a hand-edited Wild Card frame, `find` and `generate` swap the asset path inside its HTML.
- **Null-clear reopens it.** `set` of the custom-design field to null removes the HTML and the mark, and the template draws again. Setting new HTML through `set` is refused: that is `edit_html`.
- Undo restores the snapshot, which holds the HTML and its mark.

**Placeholders.** Media stay as `{{name}}` in the HTML (`{{photo}}`; Morning Download `{{photo}}`, `{{logo}}`, `{{peek_<n>}}`; Real or AI? `{{image}}`; Text on Screen's hook cue mark). New HTML must keep every placeholder the element has and may not add one it does not have; otherwise it is refused and nothing is saved. Explainers, Drama and Trivia have none.

**Checks on the new HTML**
- The HTML must pass the type's design checks (`designProblems`: no script, no event handler, no outside link that was not already there). A scene module is code, so it is held to its own rules instead: imports only from its own folder, no network, no `eval` or `new Function`.
- **Fact check on edited text.** The tool compares the words before and after (`htmlText`; a scene module's are its strings, with paths, colours and sizes left out). If the words changed, `factsChanged` is set and the type's fact check runs on that element; a hard failure undoes the edit. A code change that keeps its words is not a change of fact.
- It is shown as the house rule "the template's fixed design" set aside on that element.

Undo is not a tool: the engine snapshots the recipe before the first change and restores it on Undo.

## Pictures

**The photo route.** `find` for a photo uses one route on every type that has one: the shared photo bank first, then a targeted search (words from the person's query, else the element's own words) of the free archives, Wikimedia Commons then NASA. It takes open or government licences and drops photos under a third of the slot's height. Free. A miss tells the agent no photo was found for those words, so it can change them. Type pools are not searched, and a photo is never swapped for a made image. A photo the person attached or linked is used as given. Type rules still apply: Field Notes takes real photos only; Drama's made pictures are drawn, never photoreal.

**Real or AI? keeps its own path.** Its image must come with its provenance (the 50/50 draw), so `find` and `generate` are not for this type. `swap_item` brings a pool image of the round's truth (or makes one when the pool has none open). The photo route is not used.

**Made images only on request.** `generate kind=image` makes an AI picture, and only when the person asks for one. It is never the fallback for a missed search. Carousels, AI Events, Field Notes and Morning Download share one maker (Wild Card's image model, stored in the private photo bucket, worst case $0.07 each). These types make no AI images by their own rule, so the code does not refuse: it makes the image and shows the set-aside rule "Makes no AI images" on that slide or frame. Last Few Days, Wild Card, Drama and Text on Screen / Trivia stills use their own makers. Real or AI? refuses (above). On a hand-edited element a made image fills the placeholder, so the HTML stays as it is.
*Difference from the design spec:* the spec says no-AI types refuse; the code sets the rule aside and says so.

## Gap rows

A gap is a to-do for developers, never a way to end a message. When a change was made only through a fallback route (`edit_html`), or took more than three attempts, finishing the message writes a `kind = 'gap'` row on `revisions.requests` with the element, the person's words, the routes tried and the checker's last misses. The worker log also notes each `edit_html` fallback. There is no screen for them; list them with a query on the revision log.
