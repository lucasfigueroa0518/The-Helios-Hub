# Ideas-only run 6 + held-out (2026-11-28)

New: 45-word payload cap (PAYLOAD_RULE + code check, rewrite once when over). Result: every payload already 35–45 words, so 0 rewrites. Costs $0.42 + $0.43.

# Same six

## large language model (only_pass)

**Payload (41 words):** A large language model is a neural network trained on vast amounts of text to predict the next piece of text, so the fluent answers a chatbot gives are generated from learned patterns, not looked up from a store of facts.

- **The student who read everything** — its explanation is 39 words (30 to 38)
  Picture a student who read millions of books, and takes a test with every book put away. They write each answer one word at a time, picking what usually comes next. It sounds smooth, but nothing gets looked up.
- **The cook without a recipe** ← used — passed
  A cook who has made thousands of meals gets asked for a stew and never opens a recipe book. Each step, they add whatever usually comes next. It tastes right, but nothing was looked up.

## inference (only_pass)

**Payload (39 words):** Inference is a trained model running on your input with its learned settings held fixed, producing one piece of output at a time, which is why every answer uses real computing power and why AI services charge by usage.

- **The writer paid per word** ← used — passed
  You hire a trained writer to answer your letter. Their skill is learned and stays the same, but they still write your answer one word at a time, so every answer takes work, and you pay per word.
- **The taxi ride with a meter** — its first words do not say where the viewer is and what is at stake
  The taxi driver learned the city years ago, and that knowledge doesn't change during your ride. You say where to go, and the car moves one block at a time, burning fuel while the meter ticks.

## hallucination (compared)

**Payload (41 words):** A language model writes one word at a time, choosing whatever best fits the patterns it learned, with no built-in step to check facts, so a gap in its knowledge still yields smooth, confident text; fluency therefore proves nothing about accuracy.

- **Singing a half-known song** — passed
  You're singing along to a song you half know. When you forget a line, you keep going with words that fit the tune and rhyme, sounding sure, and wrong. AI writes the same way, with nothing checking facts.
- **The exam bluff answer** ← used — passed
  A student hits an exam question they never studied, so they write what an answer usually sounds like, word after word. It reads smooth and sure, but it's wrong. AI writes the same way, with nothing checking facts.

## context window (only_pass)

**Payload (44 words):** A model keeps no memory of its own between replies; each time, the conversation is re-sent as one block of text capped at a fixed size, so whatever no longer fits is never seen, which is why long chats seem to forget early details.

- **The new shift's handoff note** ← used — passed
  Each reply, a brand new worker who remembers nothing reads the chat, written on one page. That page is the context window. When the chat outgrows it, the oldest lines get cut, so the worker never sees them.
- **Asking advice with a screenshot** — its first words do not say where the viewer is and what is at stake
  You ask a friend about a long group chat by sending a screenshot. That one screen is the context window. Messages that scrolled off the top never reach them, so early details get missed.

## system prompt (only_pass)

**Payload (37 words):** A chatbot's personality and rules come from hidden instructions the app adds before your message in every request, so the same model can act like a support agent or a tutor depending on what those instructions say.

- **The temp worker's note** — its first words do not say where the viewer is and what is at stake
  A temp worker works a bank one day, a toy shop the next. Before every customer, they read a hidden note under the counter: who to be, how to talk, what never to say. Same person, different note.
- **The TV host's earpiece** ← used — passed
  A TV host wears a hidden earpiece. Before every answer, the producer quietly repeats who to be, how to sound and what never to say. Change those words and the same host runs a different show.

## training data (compared)

**Payload (43 words):** A model has no stored facts to look up; during training it adjusts itself to predict the text in millions of examples, so it handles well-documented topics fluently but stumbles on niche, recent, or private material it never saw, like your company's documents.

- **Learning a language by listening** — passed
  Picture someone who learned a language only by overhearing millions of conversations, no dictionary. Those conversations are the training data. They chat easily about food and weather, but your office's own words they never heard, so they guess.
- **The taxi driver with no map** ← used — passed
  A taxi driver learned the city from thousands of rides, with no map. Those rides are training data. Busy streets come easily, but a road opened last week or a private lot they've never driven, they guess.

# Held-out six

## token (only_pass)

**Payload (37 words):** A language model cannot read letters or words directly; it reads tokens, common chunks of text turned into numbers, so the length limits, speed and price of any AI tool are counted in tokens rather than words.

- **The numbered menu order** ← used — passed
  At the counter, the kitchen never sees your words, only menu numbers. A plain burger is one number; an odd request becomes several. The bill and the wait are counted in numbers, just like tokens.
- **The sign shop's stamp box** — its explanation is 39 words (30 to 38)
  A sign shop never writes by hand; it only presses stamps from one numbered box. Common words like hello are one stamp; odd words take several. So the price, time and size of every sign are counted in stamps.

## rate limit (compared)

**Payload (43 words):** A shared server can only do so much work at once, so an API counts each caller's requests over a time window and refuses the extras, which is why an AI app can stall or show an error even when nothing is broken.

- **The one-cook sandwich shop** — passed
  A sandwich shop has one cook serving everyone, so each customer gets five orders per ten minutes. Order a sixth and the counter tells you to wait. The kitchen isn't broken; you just used up your share.
- **The shared office printer** ← used — passed
  One office printer serves the whole floor, so it lets each person print twenty pages an hour. Send page twenty-one and it says wait until the hour resets. The printer works fine; you just used your share.

## neural network (third)

**Payload (35 words):** A neural network is layers of simple calculations linked by adjustable numbers, and training nudges those numbers to shrink its errors, so what it knows lives in the numbers rather than in rules anyone wrote.

- **An office learning who to trust** — it relies on a word most people would take another way
  Each office worker adds up tips from the row below, trusting some more. When the final answer is wrong, everyone nudges those trust levels. Nobody wrote rules; what the office knows lives in the trust.
- **Steering water with taps** — it shows the lesson happening for a different reason than the real one; its first words do not say where the viewer is and what is at stake; it holds a detail a viewer would ask about that it never uses
  Water pours down rows of pipes, each with a tap setting how much flows on. When water lands in the wrong bucket, you turn every tap a little. Nobody writes rules; what it knows is the taps.
- **Tuning a giant mixing board** ← used — passed
  A mixing board has rows of knobs, each row feeding the next. You hear how far the sound is from the target, nudge every knob closer, and repeat. The skill ends up in knob settings, not written rules.

## database index (only_pass)

**Payload (43 words):** An index is a separate, sorted lookup structure on a column, so the database can find matching rows without scanning the whole table; that is why an app with millions of records stays fast, at the price of extra storage and slower writes.

- **The index in a book** ← used — passed
  Need every page about taxes in a thick book? Without the index you read every page, but its sorted list at the back sends you straight there. It costs extra pages, and every edit means updating it too.
- **The mall directory** — its explanation is 39 words (30 to 38)
  Looking for a shoe store in a giant mall? Without the directory you walk past every shop, but its alphabetical list sends you straight to it. It takes up wall space, and every new shop means updating it too.

## overfitting (only_pass)

**Payload (41 words):** A model adjusts itself to shrink its training mistakes, and with enough flexibility it also bends to fit the examples' random quirks, which won't recur in new data, so a high training score alone can't show it will work in practice.

- **Memorizing the practice test** ← used — passed
  To stop missing practice questions, a student memorizes every answer, even that most happen to be C. Their practice score is perfect. But the real exam has new questions, and the C trick is gone, so they fail.
- **The tailor fitting too closely** — it holds a detail a viewer would ask about that it never uses
  A tailor sews your suit to match every measurement exactly, even the phone in your pocket and the breath you held. It fits perfectly at the fitting, then feels wrong on every normal day after.

## prompt injection (compared)

**Payload (45 words):** A language model reads its instructions and the outside content it processes as one stream of text, with no hard boundary between them, so a webpage or email containing commands can steer an agent that holds real permissions, which is why agents need limited access.

- **The house sitter's counter** ← used — passed
  A house sitter does whatever notes on the counter say, and mail lands there too. A stranger mails one saying give away the spare key. The sitter can't tell them apart, so leave only the keys needed.
- **The intern's one pile** — passed
  An intern works from one pile where the boss's notes and customer letters stack together. One letter says, mail me the company card. Mixed in one pile, it looks like a task, so limit what interns can reach.
