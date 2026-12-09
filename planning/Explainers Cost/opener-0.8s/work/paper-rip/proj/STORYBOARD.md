---
format: 1080x1920
duration: 60s
arc: concept-explainer
mode: autonomous
message: A model that only learned to predict text is tuned with people's picks between its answers, which is why your chat assistant answers you instead of continuing your text.
term: RLHF
concept: RLHF
audience: broad business audience, nontechnical through technically curious
music: none
---

## Visual arc

- throughline: what lands on the plate changes, from a torn cookbook page to a real meal, because diners keep pointing at the better dish, and the same pick turns a reply that just continues the text into a real answer on a screen.
- colour script: 1: day, warm bistro, butter-yellow walls, teal cookbook; 2: day, glass studio, blue chip and laptop; 3: day, the bistro behind the card; 4: day sliding toward evening as the tally board fills, lamp over the pass warms; 5: evening, warm lamp pool on the counter under the card; 6: day, glass studio again, same blue chip; 7: evening bistro plate morphing into the day glass screen, ending on a bright phone chat.
- motifs: the torn page on a plate, which returns in frame 6 as the reply that just lists more questions; the pointing pick, orange on whatever is picked, in every frame from 2 to 7; the two silver domes marked 1 and 2, which return as the two replies side by side in frames 2 and 6; the blue chip that is the AI model in every mechanism shot.
- intensity: calm and comic in 1, clean and still in 2, rising through the taste test and the filling tally in 4, a held reward in 5 under the card, focused and clear in 6, resolving in 7 on the viewer's own phone.
- bridges: frame 3 to 4: code's card over frame 4's first shot, the chef reading at the pass; frame 7 shot 1 to shot 2: the picked meal plate holds its box and morphs world to mechanism into the reply bubble Paris, carry meal_pick box 300 900 780 1300.

## Anchor scene

- metaphor: The blind taste test: a chef who only memorized cookbooks recites page 47 instead of cooking, so diners blind-taste two of his dishes, point to the better one thousands of times, and his cooking leans toward the winners.
- places:
  - bistro — interior: a small bistro with an open kitchen line behind a wooden pass counter, two diner stools in front, a chalk tally board on the side wall, a warm lamp over the pass — the chef reads aloud, the diners taste and point, the chef cooks toward the winners
- hook: the chef in a tall white hat reads aloud from a giant open cookbook at the pass while a hungry diner holds up an empty plate
- hero: chef — critter
- steps:
  - the chef recites page 47 of a cookbook instead of serving dinner — pretrained model predicting the next text
  - diners lift two silver domes, taste both dishes and point to the better one — human preference comparison of two answers
  - the picks pile up as chalk marks, thousands of them — human preference dataset
  - the chef cooks more like the winning dishes until every plate is a real meal — fine-tuning the model toward preferred answers
- entities:
  - chef — the cook, the Helios orange critter body in a tall white chef hat and white apron — stands for the AI model being trained — critter, outfit: apron top, chef head — beats 1, 3, 4, 5, 7
  - cookbook — a giant hardcover cookbook lying open, teal cover, printed pages, page 47 showing — stands for the text the model learned from — a big open book on the pass counter — beats 1, 4, 5
  - diner — the diner who points, a lilac-bodied critter in a cardigan with a napkin tucked at the collar — stands for a person rating answers — critter, front view on a stool — beats 1, 3, 4, 5, 7
  - diner2 — a second diner, a green-bodied critter in a tee, sitting beside the first — stands for more people rating answers — critter, front view on a stool — beats 4, 5
  - domes — two silver serving domes on the counter, a small card reading 1 on one and 2 on the other — stands for two answers hidden from who made them — two shiny domes on plates — beats 3, 4
  - page_dish — a white plate with a torn cookbook page lying on it — stands for an answer that just continues the text — plate with a paper page — beats 4, 5
  - meal_dish — a white plate with a hot plated meal, steam rising — stands for a helpful answer — plate with food and steam — beats 4, 5, 7
  - tally_board — a dark chalk board on the side wall filling with chalk tally marks, no numbers — stands for the large collection of human picks — wall board — beats 4
- states: chef's plates start as torn pages (frame 1, 4 start) and end as real meals (end of 4, 5, 7); tally board starts empty (frame 4 start) and is full by the end of frame 4; dome 1 hides the page dish, dome 2 the meal dish; the diner's plate is empty in frame 1, the picked meal sits in front of the diner from frame 4's pick through frame 7; the cookbook is open in 1 and 4 and snaps shut in 5.

## Hook

1. The chef in a tall white hat reads aloud from a giant open cookbook while a hungry diner holds up an empty plate — clarity 5/5, thumb-stop 4/5
2. The chef lifts a silver dome to reveal a torn cookbook page lying on the plate — clarity 4/5, thumb-stop 5/5
3. Two silver domes slide in front of a diner, who points at one — clarity 3/5, thumb-stop 3/5
- pick: 1 — a chef reading a recipe aloud to someone holding an empty plate reads in one second as a cook who talks instead of cooking, and the oddity makes them stay

## Frame 1 — Hook

- duration: 0.8s
- voice_end: 3.556s
- hold: 0.15s
- transition_in: cut
- status: animated
- src: compositions/frames/01-opener.html
- type: hook
- ground: paper
- look: world
- voiceover: "In the next minute, this chef will teach you an AI concept."
- shots:
  - medium — the chef reading aloud from a giant open cookbook, a diner holding up an empty plate — at 0s — angle: front, eye level across the pass counter — why: a cook who reads instead of cooking, the oddity that stops the thumb — cast: chef, cookbook, diner — place: bistro
  - close — the chef's face over the open cookbook, reading on — on "will teach you" — angle: front, eye level, same axis — why: the hero reads clearly, still reciting, ignoring the empty plate — cast: chef, cookbook — place: bistro
- scene: A chef in a tall white hat reads aloud from a huge open cookbook at a bistro counter while a hungry diner holds up an empty plate.

## Frame 2 — Quick definition

- duration: 5.802s
- voice_end: 5.652s
- hold: 0.15s
- transition_in: cut
- status: animated
- src: compositions/frames/02-define.html
- type: product_intro
- ground: paper
- look: mechanism
- voiceover: "RLHF is when people rank an AI's answers, and it's tuned toward their favorites."
- shots:
  - medium — a reviewer at a laptop showing two AI answers side by side, a rank 1 marker landing on one — on "RLHF is when people rank" — angle: over the shoulder, the reviewer in back view at the left side of the frame, eye level — why: a person compares two answers and picks one — cast: reviewer, laptop, answer_a, answer_b
  - close — a blue chip labeled AI model with a dial on top turning toward the picked answer, orange on the dial — on "tuned toward their favorites" — angle: front, eye level — why: the pick changes the model itself — cast: model_chip
- scene: Glass studio. A reviewer in a blue cardigan and glasses, seen from behind, looks at a laptop with two answers side by side and marks one as number 1. Then a blue chip labeled AI model, its dial turning toward the picked answer.

## Frame 3 — Hand-off

- duration: 2.604s
- voice_end: 2.454s
- hold: 0.15s
- transition_in: cut
- status: animated
- src: compositions/frames/03-handoff.html
- type: handoff
- ground: paper
- look: world
- voiceover: "Let's dive into this in everyday terms."
- handoff_parts: chef, diner, domes
- world_sounds: plate, bell
- scene: The card "today's AI Brain Break: RLHF", the analogy's world showing around it

## Frame 4 — The analogy plays

- duration: 12.241s
- voice_end: 12.091s
- hold: 0.15s
- transition_in: cut
- status: animated
- src: compositions/frames/04-analogy.html
- type: feature_showcase
- ground: paper
- look: world
- voiceover: "He memorized every cookbook, but ask for dinner and he reads page 47 aloud. So diners blind-taste two of his dishes and point to the better one. After thousands of picks, his cooking leans toward the winners."
- shots:
  - medium — the chef at the pass, the giant cookbook open in front of him, shelves of cookbooks behind — at 0s — angle: front, eye level across the counter — why: he has read everything — cast: chef, cookbook — place: bistro
  - insert — the cookbook open at page 47, the chef tearing the page out and laying it on a plate — on "reads page 47 aloud" — angle: front, slightly high over the counter — why: what he serves is the recipe text itself — cast: cookbook, page_dish — place: bistro
  - wide — two diners on stools at the counter, two silver domes marked 1 and 2 sliding in front of them — on "So diners blind-taste" — angle: front, eye level from the kitchen side — why: the test and who runs it — cast: diner, diner2, domes, chef — place: bistro
  - close — the domes lift: a torn page on one plate, a steaming meal on the other, the diner points at the meal, orange on the meal — on "point to the better one" — angle: front, eye level, same axis as the wide — why: the pick, the trait the whole reel turns on — cast: diner, page_dish, meal_dish — place: bistro
  - medium — the chalk tally board on the side wall filling with marks while the chef at the stove turns out plate after plate — on "After thousands of picks" — angle: front, eye level, turned toward the side wall — why: the picks pile up, one after another — cast: tally_board, chef — place: bistro
  - close — the chef cooking toward the winners, plating a real steaming meal, every plate on the pass now a meal — on "leans toward the winners" — angle: front, eye level — why: his cooking has changed toward what diners chose — cast: chef, meal_dish — place: bistro
- scene: The chef tears a page out of his cookbook and puts it on a plate. Two diners lift two silver domes, find a torn page under one and a steaming meal under the other, and point at the meal. A chalk tally board fills with marks while the chef starts cooking real meals.

## Frame 5 — Definition payoff

- duration: 10.305s
- voice_end: 10.155s
- hold: 0.15s
- transition_in: cut
- status: animated
- src: compositions/frames/05-payoff.html
- type: feature_showcase
- ground: paper
- look: world
- definition: "RLHF is a blind taste test for AI: people pick the better of two answers, and the AI is tuned toward it."
- part_of_speech: noun
- voiceover: "RLHF is a blind taste test for AI: people pick the better of two answers, and the AI is tuned toward it. Reading taught it to recite. People teach it what helps."
- shots:
  - medium — people picking the better of two answers: the diner points at the steaming meal beside the torn page, orange on the meal — at 0s — angle: front, eye level, under the warm lamp — why: the definition lands on the picture of the pick — cast: diner, page_dish, meal_dish — place: bistro
  - insert — the cookbook the chef learned to recite from, its reading done as it snaps shut — on "Reading taught it to recite" — angle: front, slightly high — why: the book gave him words, not cooking — cast: cookbook — place: bistro
  - medium — people teaching the chef what helps: both diners point at the meal while the chef nods and plates another — on "People teach it what helps" — angle: front, eye level — why: the diners are the teachers — cast: diner, diner2, chef, meal_dish — place: bistro
- scene: The dictionary card for RLHF writes itself at the top. Below it, a diner points at a steaming meal next to a plate with a torn page, the cookbook snaps shut, and both diners point while the chef nods.

## Frame 6 — Tiny real example

- duration: 12.092s
- voice_end: 11.942s
- hold: 0.15s
- transition_in: cut
- status: animated
- src: compositions/frames/06-example.html
- type: social_proof
- ground: paper
- look: mechanism
- voiceover: "Here's a real example. A model trained only on text, asked the capital of France, lists more questions, though it knows Paris. People pick the reply that answers. After many picks, it answers: Paris."
- shots:
  - medium — a laptop with the question capital of France? typed in, wired to a blue chip labeled AI model — on "Here's a real example" — angle: front, eye level — why: a real question goes to the model — cast: laptop, model_chip
  - close — the reply on the laptop screen listing more questions: capital of Spain? capital of Italy? — on "lists more questions" — angle: front, eye level — why: a model trained only on text just continues the text — cast: laptop
  - close — inside the blue chip the word Paris already glows faintly — on "though it knows Paris" — angle: front, eye level — why: the fact is already in the model, and the picks will not teach it — cast: model_chip
  - medium — two replies side by side on the laptop, the list of questions and the reply Paris, the reviewer in back view at the left side picks the reply that answers, a rank 1 marker lands on it, orange on it — on "People pick the reply that answers" — angle: over the shoulder, eye level — why: a person picks the reply that answers over the one that rambles on — cast: reviewer, laptop, answer_a, answer_b
  - medium — the pick travels as a small glowing packet into the blue chip, a column of check marks stacking beside it, the chip's dial turning — on "After many picks" — angle: front, eye level — why: many picks tune how the model replies — cast: model_chip
  - close — the laptop screen answering Paris to the same question — on "it answers: Paris" — angle: front, eye level — why: the tuning changed how it replies, not what it knows — cast: laptop
- scene: Glass studio. A laptop asks a blue AI chip for the capital of France and gets back more questions, though Paris already glows faintly inside the chip. A reviewer seen from behind sees that reply next to one that answers Paris and marks the answering reply number 1. The pick flies into the chip, check marks stack up, and the laptop now answers Paris.

## Frame 7 — Tie-together

- duration: 9.13s
- voice_end: 8.98s
- hold: 0.15s
- transition_in: cut
- status: animated
- src: compositions/frames/07-tie.html
- type: benefit_highlight
- ground: paper
- look: blend
- voiceover: "Every pick, on a plate or on a screen, pulls toward what people prefer. That's why your chat assistant answers your question instead of just continuing your text."
- shots:
  - close — the diner's finger pointing at the steaming meal plate, orange glint on the meal — on "Every pick" — angle: front, eye level, under the warm lamp — why: the pick in the story — cast: diner, meal_dish — place: bistro — carry: meal_pick box 300 900 780 1300
  - close — the meal plate morphs into the reply bubble Paris on a glass screen, orange on the bubble — on "or on a screen" — angle: front, eye level — why: the same pick in the real system — carry: meal_pick box 300 900 780 1300
  - medium — a phone in a chat: a question bubble, then the assistant's reply bubble typing in a real answer, orange on the reply — on "That's why your chat assistant" — angle: front, eye level — why: what RLHF gives the viewer, an assistant that answers — cast: phone
- scene: A diner points at a steaming plate, the plate turns into a reply bubble saying Paris, then a phone chat where someone asks a question and the assistant types back an answer.

## Frame 8 — Close

- duration: 2.5s
- transition_in: cut
- status: animated
- src: compositions/frames/08-close.html
- type: branding
- ground: white
- scene: White screen; the Helios logo animates in and AI BRAIN BREAK writes itself beneath it, centred together

The close is fixed and built by code (the kit's close.js): no voiceover, no hold, no look, no shots. Copy this block as it is.
