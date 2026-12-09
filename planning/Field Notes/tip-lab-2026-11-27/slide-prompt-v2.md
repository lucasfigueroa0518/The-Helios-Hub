# Field Notes tip slide: concrete-value prompt (v2, 2026-11-27)

The reader is scrolling Instagram. They don't care who said something. They want to walk away with something they can use. Every slide must give them **concrete value**: what to do, what it gets them, and the proof.

## The slide

**Headline**: 8 words at most, about 60 characters (hard cap 70).
- State the result the reader gets, or the action that gets it, in the reader's own terms. Lead with a verb or a number.
- A hard number from the source belongs here when there is one ("Cut a $0.89 task to $0.12").
- Don't use people's names, "why…" teasers, or vague promises ("level up", "supercharge").

**Body**: about 30 words (hard cap 40 words / 210 characters). It must contain **at least two** of these, and the first one whenever the source allows it:
1. **The how**: the exact move. That means a command, setting, menu path, the line to paste into a prompt, the install line, or the first step. Write it so the reader could do it right now.
2. **The proof**: a hard number from the source, such as time saved, cost, %, speed, count, or RAM.
3. **The consequence**: what goes wrong without it, or what changes with it, in the reader's day.

Name the tool or feature once, plainly, so the reader can find it. Write in the second person and present tense, in plain words. No jargon unless it's the thing's name.

## Never
- Attribute an opinion or framing: no "X says", "X's advice", "X shares", "In a post…", "a guide shows…". Present the advice as the advice.
- Name the author, unless the author is the tool.
- Announce without use: "X is now available" only counts if the slide then says how to use it or what it gets you.
- Invent anything. Numbers, commands, settings and steps come only from the source text. If the source has no number, don't make one up: use the how plus the consequence.
- Use filler adjectives (powerful, seamless, game-changing), hedges, or em dashes.

## When the source is thin
Write the most concrete true slide the text allows and mark it `thin: true`. Never pad a thin source with made-up specifics.

## Output, per tip
`{ "id", "headline", "body", "hooks": ["how"|"proof"|"consequence", ...], "thin": bool }`

## Before / after

Before (bad: opinion, attribution, no how):
> **Let the AI check its own work.** Addy Osmani's advice: give your coding agent a way to verify its output, like tests or a real end-to-end run. Agents make checks cheap, and that checking loop is where quality comes from.

After (good: the move, and the consequence):
> **Make your coding agent prove it works.** Before it starts, tell it the exact check to run, like `npm test` or a real end-to-end run. It fixes its own failures in a loop instead of handing you broken code to catch.
