# The revision tool set (draft 1)

Lucas (via Tommy, 2026-12-10): "A coding path doesn't have to be a path to one specific revision. A coding path can be a tool set … you're building the paths for the tool sets, and the tool set should be MECE in the sense they should cover any revision we would ever wanna do."

## Shape
- One shared set of tool names for every content type. Each type plugs in its own code behind each name (its fields, its pipeline steps, its checks). Same format for every type.
- The editor (one Claude call per message, looping over tools) reads the request, picks tools, chains them, renders, looks, fixes once.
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
- `swap_item`: bring in a different story, tip, event, question or round from the type's pool.

### D. Check (code or a cheap look)
- `fact_check`: every changed fact against the source (never bends, D16).
- `type_checks`: the type's own fit, bounds, readability and rule checks; broken house rules are reported, not blocking (D16).
- `render`: re-render the touched slides or the video.
- `look`: compare the render with the request; one fix round if it missed (D11).

### E. Talk to the person
- `cost`: estimate before paid steps; over $2 the message waits for an OK (D9).
- `ask`: one surgical question about an unclear bit, naming the slide and the two choices; clear changes still run (D10).
- `report`: what changed, per change, with its error label (error log) and the real cost.

## Boundaries (so no two tools overlap)
- **B never calls a model; C always runs the type's own generation code.** `set` puts in a value the editor already has; `write` asks the type's writer for one.
- **`set` vs `arrange` vs `time`:** `set` changes the values of an element that exists; `arrange` changes which elements exist and their order on the page; `time` changes where an element sits in time. Nothing else.
- **`score` vs `time`:** `score` chooses the sound material and its levels; `time` places it.
- **`set` vs `design`:** `set` fills a field the template has; `design` makes new markup when the template has no field for it.
- **`find` vs `generate` vs `swap_item`:** found media, made media, or a different item from the type's pool.
- **`type_checks` vs `look`:** code rules vs a visual comparison with the request.
- Coverage of every leaf: `COVERAGE.md`.

Undo is not a tool: the engine snapshots the recipe before the first change and restores it on Undo.
