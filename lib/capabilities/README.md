# Capability notes and look notes

What the hub can make, written by the tools themselves, and how our posts look, written beside
the code that draws each look.

- **A note per making tool**, beside its code: `capability.ts`, or `<name>.capability.ts` where
  one folder holds several tools. Shape: `types.ts`. Plain prose a model can reason over; code
  never branches on it.
- **A note per house look**, beside the code that draws it: `<name>.look.ts` (never a bare
  `look.ts`: pipeline code already uses that name).
  Every pillar's look belongs to the page; a post of the same kind borrows it, and a post about
  a series carries that series' durable assets (files listed in the note, checked to exist).
  Which look a post takes is judged by the model from these descriptions
  (`planning/Wild Card/making.md`); code never maps a post type to a look.
- **Registry:** `index.ts` lists every note. `capabilityCard()` assembles the tools into their
  card and `houseLooksCard()` the looks into theirs. The Wild Card judge and post generator
  read both, fresh on every run (static across a night's calls, so they sit in the cached
  prefix).
- **Staying current:**
  - `.claude/hooks/capability-note.mjs` reminds a Claude Code agent, once per session, when it
    edits any file listed in a note's `paths`; one file can belong
    to a tool and a look, and the reminder names both.
  - `.cursor/rules/capability-notes.mdc` says the same to Cursor.
  - `tests/capabilities.test.ts` fails on an unregistered note, empty prose, a path or asset that no
    longer exists, a look naming a tool that isn't registered, or cards too big for the judge.
- **Correcting optimism:** when the judge called a post makeable and the generator failed or
  Lucas rejected it, that failure is logged against the tools involved, and the note gets
  fixed (planned with Wild Card; see `planning/Wild Card/usability-judge.md`).
