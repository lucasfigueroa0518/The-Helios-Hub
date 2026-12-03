# Ideas-only run 2 (2026-11-28)

Cost: model $0.52 + Jev $0.004. Same six topics. New: the second writer call sees the first; gates v5 (five strength checks) and compare v4. Raw: .tmp/ideas-only.json (run 1: .tmp/ideas-only-run1.json)

## large language model (unfamiliar, pick: compared)

**Payload:** A large language model works by predicting the most likely next piece of text given everything before it, so what looks like understanding is pattern knowledge from training text, which is why it can write fluently about almost anything yet is not looking facts up.

- **The friend who finishes sentences** — passed ← used
  Picture a friend who has read millions of books and can finish any sentence you start. Ask a question, and they add the most likely next word, again and again, until an answer forms. Nothing gets looked up.
- **The bedtime storyteller** — passed
  A grandparent who has heard thousands of bedtime stories can make up a new one right away, always picking the word that usually comes next. It flows beautifully, but nothing in it was checked against real facts.

## inference (unfamiliar, pick: only_pass)

**Payload:** Inference is the model running its fixed, already-trained settings to produce each next piece of a reply, so every answer costs real computing work at the moment you ask, which is why responses take time and usage is billed.

- **The cook making your order** — failed: its first words do not say where the viewer is and what is at stake
  A cook learned their recipes long ago. When you order, they cook your plate right then, one part at a time, using only what they already know, learning nothing new. That's why you wait and pay per plate.
- **The paid translator** — passed ← used
  A translator learned Spanish years ago. Hand them your letter and they write it in Spanish right then, word after word, using only what they already know. That work takes time, so you wait and pay per word.

## hallucination (familiar, pick: only_pass)

**Payload:** A model builds each reply by choosing text that sounds likely, not by checking it against a source of truth, so when it lacks the facts it still produces a confident, plausible answer, which means anything important must be verified.

- **Singing along to half-known lyrics** — failed: its first words do not say where the viewer is and what is at stake
  Singing along to a song you half know, you hit a line you never learned. You don't stop, you fill in words that fit the tune, just as loud. That's an AI hallucination, so check what matters.
- **Bluffing an exam answer** — passed ← used
  An exam asks about a book you never read. You don't leave it blank, you write smooth, sure sentences that sound like a real answer. That's an AI hallucination, built to sound right, never checked against the book.

## context window (familiar, pick: third)

**Payload:** A model only works with the text placed in front of it on each turn, up to a fixed size limit, so anything that falls outside that window is simply not available to it, which is why a long chat can seem to forget its early details.

- **The full whiteboard** — failed: it asks the viewer to follow several events, not one turn
  Your whole chat is written on one small whiteboard. The AI reads only what's on the board before each reply. When the board fills up, the oldest lines get wiped to make room, so early details are gone.
- **The pen pal who forgets** — failed: it asks the viewer to follow several events, not one turn
  Your pen pal forgets every letter, so each time you mail the whole chat so far. But the envelope only fits so many pages. Once it's full, the oldest pages stay behind, so the reply misses early details.
- **The scrolling speech screen** — passed ← used
  A speaker reads every word off a scrolling screen that only fits so many lines. In a long speech, the opening lines scroll off the top. Need them again, and they're simply not there to read.

## system prompt (unfamiliar, pick: compared)

**Payload:** A chatbot's behavior is steered by hidden instructions that the product's builder puts before your first message in the model's input, which is why the same underlying model can act like a support agent in one app and a writing coach in another.

- **The substitute teacher's note** — passed
  A substitute teacher finds a note on the desk: be strict, teach math. Students never see it, but it runs the whole day. A system prompt is that hidden note, so one AI acts differently in each app.
- **The temp worker's first-day instructions** — passed ← used
  A temp worker gets sent to a new shop each week. Before the first customer walks in, the boss tells them their job, the rules and how to talk. Customers never hear it, but it shapes every answer.

## training data (familiar, pick: compared)

**Payload:** A model learns its patterns from the examples it was trained on, so what it knows well, gets wrong or has never seen is determined by what was in that data, which is why it can sound confident about topics that were thin or missing in it.

- **Studying from old tests** — passed ← used
  A student studies for an exam only from a huge stack of old tests, the training data. Topics that showed up a lot, they nail. Topics the stack barely had, they still answer confidently, often wrong.
- **A child learning to talk** — passed
  A child learns to talk from what they hear at home, their training data. Words heard every day, they use perfectly. Things they barely heard, they still say with total confidence, often wrong.
