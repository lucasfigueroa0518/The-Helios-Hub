---
format: 1080x1920
duration: 60s
arc: concept-explainer
mode: autonomous
message: <fill in: the thesis, the one line the viewer leaves with (the Lesson when BRIEF.md has one)>
term: <fill in: BRIEF.md's term, verbatim>
concept: <fill in: the same term>
audience: <fill in: who the reel is for>
music: none
---

## Visual arc

- throughline: <fill in: the one visual idea the reel builds from the first frame to the tie-together, in one line>
- colour script: <fill in: frame by frame, its mood or palette shift (2: …; 3: …; through 7)>
- motifs: <fill in: what recurs (a shape, a colour, a prop or a framing), and where it comes back changed>
- intensity: <fill in: where contrast rises, where it eases, and where it resolves>
- bridges: <fill in: each cut that is a bridge or a carry (frame N to M: the element and how it carries), or none>

## Anchor scene

- metaphor: <fill in: BRIEF.md's scene, staged, in one line>
- places:
  - <fill in: place id> — <interior or exterior: its kind> — <what happens there>
- hero: <fill in: entity id> — <critter or object>
- steps:
  - <fill in: a part of the scene doing its job> — <the real step's technical name>
- entities:
  - <fill in: id> — <what it is> — stands for <the real part> — <how it is built> — beats <the beats it appears in>
  - <fill in: id, for each critter> — <who it is> — stands for <the real part> — critter <body>, role <role or bare> — beats <the beats it appears in>
- states: <fill in: each variable's start value, and how each beat changes it>

## Frame 1 — Opener

- duration: 4.5s
- hold: 0.15s
- transition_in: cut
- status: outline
- src: compositions/frames/01-opener.html
- type: hook
- voiceover: "<fill in: empty unless BRIEF.md's ## Opener line gives a line (story-design.md § 1)>"

## Frame 2 — Quick definition

- duration: 5s
- hold: 0.15s
- transition_in: cut
- status: outline
- src: compositions/frames/02-define.html
- type: product_intro
- ground: <fill in: paper or stage; room only for an anchor-scene look: world frame staging the scene>
- look: <fill in: world, mechanism or blend>
- voiceover: "<fill in: one plain sentence, about 15 words or fewer: what kind of thing the term is, then what it does>"
- shots:
  - <fill in: one line per shot>
- scene: <fill in: what the viewer sees; with no frame 1 this is the first frame, and its picture is the hook (story-design.md § 2)>

## Frame 3 — Hand-off

- duration: 3s
- hold: 0.15s
- transition_in: cut
- status: outline
- src: compositions/frames/03-handoff.html
- type: handoff
- ground: paper
- look: world
- voiceover: "Let's dive into this in everyday terms."
- handoff_parts: <fill in: 2–3 entity ids of the scene's parts that carry its turn, or none>
- world_sounds: <fill in: 1–2 foley words the scene's world makes, from frame.md § Sound events, or none>
- scene: The card "today's AI Lesson: <the term>", the scene's world showing around it

## Frame 4 — The scene plays

- duration: 13s
- hold: 0.15s
- transition_in: cut
- status: outline
- src: compositions/frames/04-analogy.html
- type: feature_showcase
- ground: <fill in: paper or stage; room only for an anchor-scene look: world frame staging the scene>
- look: <fill in: world, mechanism or blend>
- voiceover: "<fill in: BRIEF.md's explanation nearly as written, its first words placing the viewer in the situation (story-design.md § 4)>"
- shots:
  - <fill in: one line per shot>
- scene: <fill in: what the viewer sees>

## Frame 5 — Settle and deepen

- duration: 10s
- hold: 0.15s
- transition_in: cut
- status: outline
- src: compositions/frames/05-payoff.html
- type: feature_showcase
- ground: <fill in: paper or stage>
- look: <fill in: blend>
- voiceover: "<fill in: the turn first, what it is in the concept and why that is the concept's job; another part only when the viewer needs it; it resolves, never adds (story-design.md § 5)>"
- shots:
  - <fill in: one line per shot>
- scene: <fill in: what the viewer sees: each scene part beside its concept part, lit as the voice names it>

## Frame 6 — The best real example

- duration: 11s
- hold: 0.15s
- transition_in: cut
- status: outline
- src: compositions/frames/06-example.html
- type: social_proof
- ground: <fill in: paper or stage>
- look: <fill in: mechanism>
- voiceover: "<fill in: the best real example, its first words naming the case (story-design.md § 6)>"
- shots:
  - <fill in: one line per shot>
- scene: <fill in: what the viewer sees>

## Frame 7 — Tie-together

- duration: 8s
- hold: 0.15s
- transition_in: cut
- status: outline
- src: compositions/frames/07-tie.html
- type: benefit_highlight
- ground: <fill in: paper or stage; room only for an anchor-scene look: world frame staging the scene>
- look: <fill in: world, mechanism or blend>
- voiceover: "<fill in: the scene's turn beside the real example, then what it means for the viewer>"
- shots:
  - <fill in: one line per shot>
- scene: <fill in: what the viewer sees>

## Frame 8 — Close

- duration: 4s
- transition_in: cut
- status: outline
- src: compositions/frames/08-close.html
- type: branding
- ground: white
- scene: White screen; the Helios logo animates in, AI 101 writes itself beneath it, centred together; the voice then says the call to action

The close is built by code (the kit's close.js), and its line is code's: a call to action from the kit's bank, put into SCRIPT.md after the plan and spoken by the voice. Give it no voiceover, no hold, no look and no shots, and no line in SCRIPT.md. Copy this block as it is.
