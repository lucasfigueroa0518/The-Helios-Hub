# Making the post: looks and words

*Drafted 2026-12-04 from Lucas's direction. How the post generator decides what a post looks
like and how it reads. Lucas's examples are directional; the principles below are the decision.*

## 1. Two kinds of knowledge

- **Tools:** what the hub can make. One capability note per tool (`lib/capabilities`).
- **House looks:** how each kind of post should look so the whole page reads as one brand. One
  look note per established look (`<name>.look.ts`; 13 written 2026-12-04, Helios design system
  included). Every pillar's look belongs to the page, not to the pipeline
  that built it.
- **Durable assets** live inside looks: the marks that identify a series or the page (a series'
  logo, its mascot, its signature background). Every post about that series carries them, and
  follows the series' source of truth (for "Are you smarter than AI?", the website game's design
  system, captured into its look note).

Both cards are assembled at run time from the notes. Jev reads both (it judges whether a post can
be done in our look); the generator reads both.

## 2. How a post's look is decided

A way of thinking the generator model follows, not a code ladder:

1. **Why the inspiring post worked.** When it worked because of how it looks, or how it's
   structured or formatted visually (the format or taste bucket carried it), that is the thing we
   are borrowing: follow it on purpose, don't dilute it.
2. **What will make our post work.** Our post has its own job (the hook, the payoff, how long it
   takes to read); the look serves that job.
3. **Lessons from the closest pillar look.** A post of a kind a pillar already does borrows that
   pillar's look: news looks like Last Few Days or Morning Download, a drama like AI Drama, a
   how-it-works like the Explainers tech graphics, a comic moment like the critter scenes, a post
   about a series like that series.
4. **The Helios design system** only when no pillar can lend anything.

Which look fits is judged by the model from the look notes' own descriptions; code never maps a
post type to a look.

## 3. Human, not AI

- **Visual: no information vomit.** AI's habit is to add; the generator's habit must be to cut.
  One idea per frame, room to breathe, a hierarchy you get at a glance. If an element can go
  without losing meaning, it goes.
- **Writing: reads like a person wrote it.**
- **Design guidance source:** distil the rules that apply to social posts from the `impeccable`
  skill (its distill, quieter and critique guidance), the same proportional way as below.

## 4. Humanizing, in proportion

- **Guidance never outweighs the output.** A long rulebook on a 20-word line confuses the model
  and makes the line worse.
- **Short on-image copy** (a few words, a sentence or two): the writer gets a short checklist
  distilled from humanizer, only the tells that can happen at that length. Its one home:
  `lib/wild-card/copy/short-copy.ts`. The hook arrives final in the brief (ideator.md decision 19);
  the generator uses it as written.
- **Prose:** the writing node writes with the taste of our own posts' writing. A separate
  humanizer pass (its own call, full rules, never stacked into the writing prompt) runs only
  rarely, on longer, more complete prose (Lucas, 2026-12-05; generator.md G6).
- **Captions** use the page's shared caption voice (`lib/social/captions`,
  `planning/Caption Voice/PLAN.md`); Wild Card doesn't get its own.
- **Borrowed taste:** when a voice is borrowed on purpose from the inspiring post, the pass leaves
  that voice alone; sanding it off would remove the thing we borrowed.

## Decided: the trick vs the pillar look (Lucas, 2026-12-04)

When the inspiring post's look is what carried it and a pillar look also applies, **borrow the
trick**: take the device that carried it (the structure, the format, the visual trick) and render
it with our identity marks (durable assets, palette, type). When the look itself is the trick (a
fake app screen, a well-known template), the post leans into that look while still using our
colors and type, and our marks stay light (Lucas, 2026-12-05; generator.md G18).
