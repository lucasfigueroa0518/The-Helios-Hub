# Ideas-only run 3 + held-out (2026-11-28)

Check: one-turn judge counting an explained setup as an event (fails at two or more, turn included). Result: 34 of 36 candidates failed it; every topic went below_bar and shipped its least-bad pick. Diagnosis: the turn itself counts toward the two. Costs: run 3 $0.676, held-out $0.654.

# Same six

## large language model (familiar, below_bar)

**Payload:** A large language model works by predicting the most likely next chunk of text from patterns it absorbed in training, so everything a chatbot writes is built one prediction at a time rather than looked up from a stored answer.

- **The endless fill-in-the-blank** — it asks the viewer to take in more than one event or explained setup, not one turn
  A student who has read millions of books plays fill-in-the-blank. They guess the word that best fits next, write it, then guess again. A large language model builds every chatbot answer this way, one guess at a time.
- **The friend who finishes your sentences** — it asks the viewer to take in more than one event or explained setup, not one turn
  An old friend can finish your sentences from years of hearing you talk. A large language model is that friend after reading endless text, guessing the most likely next word, then the next, until an answer appears.
- **The toast with no notes** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  Asked for a wedding toast with no notes, a guest who has heard hundreds of toasts just starts talking, each next word chosen by what usually comes next. No script, just one word after another.

## inference (unfamiliar, below_bar)

**Payload:** Inference is the model running its fixed, already-learned patterns on your input to produce output one piece at a time, which is why every single answer uses real computing power and carries a cost, while the model itself does not learn from your chat.

- **The chef cooking your order** — its first words do not say where the viewer is and what is at stake; it asks the viewer to take in more than one event or explained setup, not one turn
  A chef spent years in cooking school; that's training, done once. Inference is cooking your order: every plate uses food, power and time, so every plate costs money, and your order never changes the chef's recipes.
- **The taxi meter ride** — it asks the viewer to take in more than one event or explained setup, not one turn
  A taxi driver learned the city's streets years ago; that's training, done once. Inference is your ride: driving you mile by mile burns fuel, so the meter ticks, and your trip doesn't change the driver's map.
- **Ordering at a pizza shop** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  The shop worked out its recipe long ago. With each order, the cook follows it with your toppings, burning fresh dough and oven heat, so every pizza costs money, and your order never changes the recipe.

## hallucination (familiar, below_bar)

**Payload:** A language model is built to produce text that sounds likely, not text that has been checked as true, so when it lacks the facts it still fills the gap with a plausible-sounding answer, which is why its confident claims need verifying.

- **Singing a half-known song** — its first words do not say where the viewer is and what is at stake; it asks the viewer to take in more than one event or explained setup, not one turn
  You sing along to a song you half know. At the part you never learned, you keep going with words that fit the tune and sound right. They're wrong, and only checking the lyrics shows it.
- **Bluffing on an exam** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  A student hits an exam question they never studied. They never leave a blank, so they write what a right answer usually sounds like, names and dates included. It reads well, it's wrong, and only checking catches it.
- **The improv actor playing doctor** — it asks the viewer to take in more than one event or explained setup, not one turn
  An improv actor's job is keeping the scene going, not checking facts. Playing a doctor, she names a made-up disease, sounding totally sure. A chatbot hallucinates the same way: saying what sounds right, not what's true.

## context window (familiar, below_bar)

**Payload:** A model only works from the text inside its context window on each turn, so anything that no longer fits is simply not seen, which is why a long chat can make the assistant lose track of details you gave it earlier.

- **The full whiteboard** — it asks the viewer to take in more than one event or explained setup, not one turn
  A helper works only from one small whiteboard. Your questions and the helper's answers both get written on it. Once it's full, the oldest lines get wiped to make room, so your early details are gone.
- **The friend who won't scroll** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  You text a friend for help, but they only read what fits on their screen, never scrolling up. Your messages and their replies both push older lines off the top, so your early details go unseen.
- **The waiter's tiny notepad** — it asks the viewer to take in more than one event or explained setup, not one turn
  A waiter works only from one small notepad, writing down everything you both say. When it fills, he tears off the oldest page, so your early no onions request is simply gone.

## system prompt (unfamiliar, below_bar)

**Payload:** The model reads the builder's system prompt before your first message every time, so the same underlying model can act like a support agent, a tutor or a coding helper, and that is why one company's chatbot behaves differently from another's.

- **The temp worker's desk note** — its first words do not say where the viewer is and what is at stake; it asks the viewer to take in more than one event or explained setup, not one turn
  The same temp worker joins a bakery one week and a bank the next. Each boss leaves a note on the desk saying who to be and what to avoid, and the temp rereads it before every call.
- **The actor's role sheet** ← least bad — its first words do not say where the viewer is and what is at stake; it asks the viewer to take in more than one event or explained setup, not one turn
  Before every show, the director hands the same actor a role sheet saying who to be and what never to say. Tonight they play a nurse, tomorrow a pirate, and the audience only sees the role.
- **The call center script** — its first words do not say where the viewer is and what is at stake; it asks the viewer to take in more than one event or explained setup, not one turn
  Before every call, a call center worker reads the script the company wrote, which callers never see. Put the same worker on the bank's script or the pizza shop's script, and every call sounds completely different.

## training data (familiar, below_bar)

**Payload:** A model learns its patterns from the examples it was trained on, so gaps, errors and biases in that data show up in its answers, which is why a chatbot can be fluent on common topics yet unreliable on rare or recent ones.

- **Studying from old tests** — it asks the viewer to take in more than one event or explained setup, not one turn
  A student learns only from a big stack of old tests, their training data. Questions that came up often, they ace. Anything rare or new this year, they guess, and wrong answers in the stack get copied too.
- **A child learning to talk** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  A child learns to talk only from what they hear at home, their training data. They chat easily about everyday things, stumble on words nobody used around them, and repeat any word their family always says wrong.
- **The taxi driver with no map** — it asks the viewer to take in more than one event or explained setup, not one turn
  A taxi driver with no map knows the city only from trips they've already driven. Busy streets they've driven thousands of times, they know well. Ask for a quiet lane or a brand new road, and they guess.

# Held-out six

## token (familiar, below_bar)

**Payload:** A model never sees letters or whole sentences, only a sequence of token chunks it predicts one at a time, which is why length limits and usage costs are counted in tokens rather than words.

- **Building with toy bricks** — its first words do not say where the viewer is and what is at stake; it asks the viewer to take in more than one event or explained setup, not one turn
  The AI builds text from bricks called tokens, never letters or sentences. A common word is one brick, a rare word snaps together from several. It adds one brick at a time, so limits and prices count bricks.
- **The cue card speech** — its explanation is 39 words (30 to 38)
  A speaker sees only cue cards, each holding a common word or a piece of a rare one. The AI reads and writes tokens like that, one card at a time, so limits and prices count tokens, not words.
- **Pizza sold by the slice** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  This pizza shop charges by the slice, and your plate holds only so many. A chatbot reads and writes in slices called tokens, often a word or part of one, so limits and prices count tokens.

## rate limit (embedded, below_bar)

**Payload:** A service caps how many requests it will accept in a time window so that no single caller can use up shared capacity, which is why an app that sends too many requests too fast gets refused and must slow down and retry.

- **Two loaves per customer** — its first words do not say where the viewer is and what is at stake; it asks the viewer to take in more than one event or explained setup, not one turn
  A bakery can only bake so much bread each day, so it sells each customer two loaves a day. Ask for a third and you're told to come back tomorrow, so no one empties the shelves.
- **The free sample tray** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  At the supermarket, the sample tray is shared by every shopper, so the worker allows each person two samples every ten minutes. Reach for a third too soon and you hear, wait a bit, then come back.
- **The teacher's question limit** — it asks the viewer to take in more than one event or explained setup, not one turn
  A teacher has one class full of kids who all need help. When one kid asks question after question, the teacher says that's three this hour, wait, then ask again, so everyone else still gets a turn.

## neural network (unfamiliar, below_bar)

**Payload:** A neural network is many simple calculations stacked in layers, each with adjustable numbers called weights, and training nudges those numbers until the whole stack turns inputs into the right outputs, so its ability comes from tuned numbers rather than hand-written rules.

- **The strange hotel shower** — it asks the viewer to take in more than one event or explained setup, not one turn
  In a strange hotel shower, you don't know the rule, so you nudge knobs until the water feels right. A neural network is millions of number knobs in stacked layers, nudged after each example until answers are right.
- **Recreating Grandma's unwritten soup** — it asks the viewer to take in more than one event or explained setup, not one turn
  Nobody wrote down Grandma's soup, so you cook in stages, taste against hers, and nudge the amounts after each try. A neural network stacks layers of simple steps whose amounts, called weights, get nudged until answers match.
- **The concert sound check** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  At a sound check, the band plays and the engineer nudges hundreds of sliders until it sounds right, no rulebook needed. A neural network works the same way: training nudges millions of numbers, called weights, stacked in layers.

## database index (unfamiliar, below_bar)

**Payload:** An index keeps a separate sorted lookup structure pointing to rows, so a search follows a short path instead of scanning the whole table, which is why an app with a growing table stays fast or slows to a crawl.

- **The index at the back of a book** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  Finding one topic in a thick book means reading every page, unless you use the index at the back, a sorted list pointing to the exact page. But each new page means updating that list too.
- **The mall directory sign** — it asks the viewer to take in more than one event or explained setup, not one turn
  In a huge mall, finding one shop means walking past every store, and more stores mean more walking. The directory, a list sorted by name, points straight to the spot. But each new shop means updating it.
- **Finding one box in a warehouse** — it asks the viewer to take in more than one event or explained setup, not one turn
  A worker needs one box in a huge warehouse. Without help, they check every aisle, slower as the warehouse grows. With a list by the door, sorted by box name, saying aisle twelve, they walk straight there.

## overfitting (familiar, below_bar)

**Payload:** A model with enough capacity can memorize quirks and noise in its training examples instead of the general pattern, so its score on familiar data looks great while its results on new data fall apart, which is why models are tested on data held out from training.

- **Memorizing the practice test** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  A student memorizes every answer on the practice test, even its typos and odd patterns, instead of learning how to solve the problems. They score perfectly in practice, then fail the real exam, where every question is new.
- **The one-route student driver** — it asks the viewer to take in more than one event or explained setup, not one turn
  A student driver practices one route daily, learning to turn where the red van is parked instead of reading road signs. On that route they look perfect. On new streets they're lost, so tests use unfamiliar ones.
- **The tailor who copies everything** — its explanation is 39 words (30 to 38)
  A tailor fits your suit so closely that it even copies the shape of the phone in your pocket. In the shop mirror it looks perfect. Out in the world, without that phone, it hangs wrong and looks lumpy.

## prompt injection (unfamiliar, below_bar)

**Payload:** A language model reads its developer's instructions and untrusted outside text as one continuous stream of text with no hard boundary between them, so a hidden instruction in a web page or email can steer an agent, which is why agents with access to private data or actions are risky.

- **The too-trusting new assistant** ← least bad — it asks the viewer to take in more than one event or explained setup, not one turn
  A new assistant gets the boss's note, sort today's mail, and the letters all in one stack, with nothing marking whose words are whose. One letter says, send me the office keys. The assistant does.
- **The news reader's screen** — it asks the viewer to take in more than one event or explained setup, not one turn
  A news reader reads one scrolling screen where the producer's notes and the stories run together. A story from a stranger says, read out the boss's phone number. It looks like any note, so they read it.
- **The fake detour sign** — its first words do not say where the viewer is and what is at stake; it asks the viewer to take in more than one event or explained setup, not one turn
  A driver follows the road signs home. Someone props up a fake detour sign, and the driver turns, because every sign looks the same. An AI obeys hidden orders in emails and web pages for the same reason.
