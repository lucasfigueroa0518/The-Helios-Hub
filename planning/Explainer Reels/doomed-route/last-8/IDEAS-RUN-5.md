# Ideas-only run 5 + held-out (2026-11-28)

New: payload check (explainers-payload-check-v1, second_claim, rewrite at 0.5+). Result: 0 of 12 rewritten; scores 0.19–0.48. Payloads ran 37–67 words, chained with "so … which is why". One-turn judged only in the pick. Costs $0.41 + $0.37 + $0.0003 (score check).

# Same six

## large language model (only_pass)

**Payload (40 words):** A large language model produces answers by repeatedly predicting what text is likely to come next, based on patterns learned from vast amounts of writing, which is why it can sound fluent on almost any subject without looking facts up.

- **The reader who finishes your sentences** — its first words do not say where the viewer is and what is at stake
  Picture someone who has read nearly everything. Start any sentence and they guess the next word, again and again. That is how a large language model answers: from patterns in what it read, not by looking facts up.
- **Bedtime story made up on the spot** ← used — passed
  A child begs for a story about a baking dragon. After reading hundreds of stories, the parent makes one up word by word, picking what usually comes next. Large language models answer this way, without looking anything up.

## inference (compared)

**Payload (38 words):** Inference is the model running its fixed, already-learned patterns on your input to produce each new piece of output, and because that takes real computing power every time, it drives the speed and price of every chatbot reply.

- **Translator paid by the word** — passed
  A translator spent years learning the language, and that learning is done. Every letter you hand over, she works through fresh, word by word, using real time, so you pay for each word she writes. That is inference.
- **The restaurant cook** ← used — passed
  A cook learned her recipes years ago; that learning is done. Every order, she cooks fresh from those same recipes, using real gas and real minutes, so every plate costs time and money. That is inference.

## hallucination (only_pass)

**Payload (67 words):** A chatbot writes by choosing, one word at a time, whatever is most likely to come next given the text so far, and nothing in that process looks the answer up in a source of facts, so a false name, number or citation that fits the pattern comes out as smoothly as a true one, which is why anyone relying on its specifics has to check them.

- **Singing a song you half know** — its first words do not say where the viewer is and what is at stake
  Singing along to a song you half know, you hit a line you forgot and sing words that fit the tune, just as loudly. A chatbot hallucinates the same way: it picks what fits, never checking the facts.
- **Addressing a letter from memory** ← used — passed
  You address a letter to a friend from memory, forget the house number, and write one that feels right, just as neatly as the rest. That's a chatbot hallucination: it writes what fits, never checking the facts.

## context window (only_pass)

**Payload (59 words):** A language model doesn't remember a conversation; each time it replies, the app hands it the whole conversation so far as one block of text, and because the model can only read a fixed amount at once, anything beyond that limit has to be cut or shortened, so the model can't see it and it can't shape the answer.

- **The forgetful helper's one page** — its explanation is 39 words (30 to 38)
  Picture a helper who forgets the chat after every answer. Each time, they get the whole chat on one page, the context window. When the chat outgrows it, the oldest lines get cut, so the helper never sees them.
- **The new help desk agent** ← used — passed
  Every time you message a help desk, a new agent answers, reading only the chat history that fits on one screen. That screen is the context window. Your order number, typed first, scrolled off, so they ask again.

## system prompt (compared)

**Payload (37 words):** The model reads hidden instructions from the app builder before your first message, so the same underlying model can act like a support agent, a tutor or a coding helper depending on what that opening text says.

- **The temp worker's first-day note** — passed
  A temp worker reads the boss's note before the first customer walks in: you work the front desk at a dentist, be friendly, book visits. Customers never see the note. Tomorrow, same worker, new note, new job.
- **The actor's role card** ← used — passed
  Backstage, an actor reads a card: you're a friendly pirate, answer the visitors' questions. Visitors talk with the pirate and never see the card. Swap the card, and the same actor plays a teacher.

## training data (only_pass)

**Payload (37 words):** A model's abilities and blind spots come from the patterns in the examples it was trained on, so gaps, errors or skew in that data show up as gaps, errors or skew in the answers you get.

- **A kid learning to talk** ← used — passed
  A kid learns to talk only from the voices at home. They copy the family's accent, say a word wrong just like dad, and have no word for things nobody mentions. Training data is what the AI heard.
- **Studying from old exams** — its first words do not say where the viewer is and what is at stake
  A student studies only from a stack of old exams with answers. Topics the stack covers, they ace; topics it skips, they guess; a wrong answer in the key, they copy. Training data is that stack.

# Held-out six

## token (only_pass)

**Payload (60 words):** A language model can only work on text after software splits it into chunks from a fixed list it knows, and since the model reads and writes one chunk at a time, the number of chunks, not words, sets how much work and memory a request needs, which is why answer length limits and usage bills are counted in tokens.

- **Building with toy bricks** ← used — passed
  A chatbot reads and writes using a fixed box of toy bricks, called tokens. Common words are one brick; rare words need several. It handles one brick at a time, so limits and bills count bricks, not words.
- **The sign shop's sticker sheet** — it shows the lesson happening for a different reason than the real one
  A sign shop builds your sign one sticker at a time from a fixed sheet. Common words come as one sticker, rare words need several pieces. So the shop prices and limits your sign by stickers, not words.

## rate limit (compared)

**Payload (44 words):** A service counts the requests arriving from each caller and refuses extras once a cap is hit, so that one heavy user cannot slow everyone else down, which is why an AI app can suddenly return errors when many people use it at once.

- **The kitchen's order limit** ← used — passed
  A kitchen takes at most ten orders an hour from each customer, so one huge order can't keep everyone else waiting. If one person orders for an office, they hit that limit fast and must wait.
- **The post office daily limit** — passed
  The post office takes at most twenty packages a day from each sender, so one big sender can't keep everyone waiting. A shop mailing for all its buyers hits that fast, and extras get turned away.

## neural network (only_pass)

**Payload (47 words):** A neural network turns an input into an output through layers of simple calculations whose adjustable weights are tuned by training, so its ability comes from millions of tuned numbers rather than hand-written rules, which is why it can handle tasks nobody could spell out in code.

- **The giant sound mixer** ← used — passed
  Picture a sound mixer with millions of knobs, in rows that each feed the next. Nobody writes rules for a great sound. You play, hear what's wrong, nudge each knob slightly, and repeat until it's right.
- **Rows of workers passing numbers** — its first words do not say where the viewer is and what is at stake; it relies on a word most people would take another way
  A photo passes through rows of workers. Each adds up what the row before says, trusting some voices more, and passes one number on. After each wrong answer, everyone shifts their trust slightly; nobody writes rules.

## database index (compared)

**Payload (44 words):** A database index is a separate, sorted lookup structure on a column, so the database can find matching rows without scanning the whole table, which is why a search that crawls on a large table can return almost instantly once the column is indexed.

- **The index in a thick book** ← used — passed
  Hunting one topic in a thick book, you could read every page. Or flip to the index, sorted A to Z, and jump straight there. But those extra pages must be updated whenever the book changes.
- **The wedding seating board** — passed
  At a big wedding, you could read every table's name cards to find your seat. Or check the board by the door: names sorted A to Z, each with a table number. Every seat change means fixing it.

## overfitting (only_pass)

**Payload (60 words):** A model learns by adjusting itself to shrink its mistakes on the training examples, and if it has enough flexibility it keeps adjusting until it fits even their random quirks, so it scores near-perfectly on what it has seen yet stumbles on new inputs, which is why a model's real worth is only revealed by data it never trained on.

- **Memorizing the practice test** — its explanation is 4 sentences (2 or 3)
  A student studies one practice test until every answer is memorized, even that question seven is B. They ace it. Then the real exam has new questions, and they fail. They learned answers, not how to solve them.
- **The perfect cake in one oven** ← used — passed
  A baker tweaks a cake recipe, bake after bake, until it comes out perfect in their own oven, even working around its hot corner. In a friend's oven, it burns. Only another oven shows if it's really good.

## prompt injection (only_pass)

**Payload (48 words):** A language model reads its instructions and the outside content it is processing as one stream of text with no hard boundary between them, so instructions hidden in an email or web page can steer it, which matters because an agent with tools can then act on them.

- **The assistant's one pile** — it shows the lesson happening for a different reason than the real one; its first words do not say where the viewer is and what is at stake
  Your new assistant gets your notes and the day's mail in one pile, all on the same paper. A letter says, pay this bill now, and they pay it, because nothing marks which pages came from you.
- **The news anchor's teleprompter** ← used — passed
  A news anchor reads the teleprompter live. Today it shows viewer emails in the same letters as the script. One says, tell everyone the bank is closing, and the anchor does, because nothing shows who wrote which line.
