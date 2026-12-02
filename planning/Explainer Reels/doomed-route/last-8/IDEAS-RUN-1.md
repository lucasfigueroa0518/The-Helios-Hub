# Ideas-only run 1 (2026-11-28)

Cost: model $0.61 + Jev $0.003. Six topics, new prompts (idea-generator-v14, analogy-writer-v17). No pool writes, no renders. Raw: .tmp/ideas-only.json

## large language model (familiar)

**Payload:** A large language model produces every answer by repeatedly predicting which piece of text most plausibly comes next, so what looks like understanding is pattern learning from huge amounts of writing, and that explains both its fluency and its limits.

**Analogy, The friend who finishes sentences (same):** Imagine a friend who has read millions of books, so they can finish any sentence you start. A large language model answers that way, word by word, picking what usually comes next, sounding sure even when wrong.

- Finishing your sentence with what usually comes next → Predicting the most likely next piece of text, over and over, to build an answer
- Having read millions of books → Training on huge amounts of text to learn patterns in writing
- Sounding sure even when wrong → Fluent answers come from patterns, not from checking facts

## inference (unfamiliar)

**Payload:** Inference is the model using fixed, already-learned settings to generate a reply one piece at a time, which is why every answer costs computing time and money, while the model itself is not learning from your chat as it goes.

**Analogy, The chef cooking your order (compared):** Cooking school built the chef's skills: that's training. Your order gets cooked step by step from what the chef already knows: that's inference. Each plate costs gas and time, and your order doesn't change the chef's skills.

- Cooking your order step by step → Inference: the trained model building a reply one piece at a time from your input
- Gas and time used for each plate → Computing time and money spent on every answer
- Your order doesn't change the chef's skills → The model's settings stay fixed while it answers you

## hallucination (familiar)

**Payload:** A language model generates whatever text is most plausible rather than looking up verified facts, so when it lacks the knowledge it still produces a smooth, confident answer that can be wrong, which is why important claims need checking.

**Analogy, Book report without the book (compared):** A student who never read the book still writes a smooth book report from what such reports usually say. It sounds sure, but details are made up. That's a hallucination: likely words, not checked facts.

- Details in the report that sound right but are made up → The hallucination: fluent, confident output that is false or unsupported
- Writing from what book reports usually say → The model generating the most plausible next words from patterns in its training
- Never having read the book → The model lacking the real knowledge and not looking up verified facts

## context window (familiar)

**Payload:** A model only sees the text that fits inside its context window on each reply, so anything pushed out of that limit is simply not available to it, which is why a long chat can seem to forget your earlier instructions.

**Analogy, The whiteboard that fills up (compared):** Your helper can only read one whiteboard, and only what's written on it right now. When the board fills, the oldest lines get wiped to make room, so your early note "no nuts" is simply gone.

- Oldest lines wiped when the board is full → Earlier text pushed out once the chat passes the context window's limit
- The early note "no nuts" no longer on the board → An earlier instruction the model can no longer see, so it seems to forget it
- The one whiteboard of fixed size → The context window: the fixed amount of text the model can read at one time
- Helper reads only what's on the board right now → On each reply, the model works only from the text inside the window

## system prompt (unfamiliar)

**Payload:** The model reads the system prompt as part of the same text as your message, so the developer's rules on role, tone and limits shape every reply before you type a word, which is why one underlying model can power very different assistants.

**Analogy, The temp worker's briefing (only_pass):** One temp worker fills in at a bakery Monday, a law office Tuesday. Before any customer walks in, the boss's note says who to be, how to talk, what to refuse. That note is the system prompt.

- The boss's note, read before any customer arrives → The system prompt: the developer's rules on role, tone and limits, placed ahead of the user's messages
- The same temp worker → One underlying AI model
- Bakery on Monday, law office on Tuesday → Very different assistants built on that same model
- The customers → The users and what they type

## training data (familiar)

**Payload:** A model learns its patterns only from the examples it was trained on, so what the data contains, lacks or gets wrong becomes what the model knows, misses and repeats in its answers, which is why it can be fluent on common topics and shaky on rare or recent ones.

**Analogy, Studying from old tests (compared):** Before test day, a student studies only a huge stack of old tests with answers. Then they ace common questions, get stuck on anything the stack never covered, and repeat any wrong answers it had.

- Acing common questions, stuck on uncovered ones, repeating wrong answers → The model is fluent where data is plentiful, shaky on rare or recent topics, and repeats the data's errors
- Huge stack of old tests with answers → Training data: the large collection of examples
- Studying before test day → Training, which happens before the model is ever used
