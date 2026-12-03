# Three scripts for review (2026-12-01)

Lab front half (Lesson → scene writers → checks → picker) and the lab director's script. Not rendered. About $1.10 each.

## token

**Lesson:** A chatbot never handles your letters or whole words: everything it reads and writes is first cut into tokens, chunks often smaller than a word, so the token is the real unit behind how an AI takes in your message and builds its reply.

**Scene:** scene, "Friend's rare name, chopped" (votes {'S3': 5, 'S2': 2})

**Script:**

1. Tokens are the chunks of text AI reads and writes, often smaller than a word.
1. Let's dive into this in everyday terms.
1. You type your friend's unusual name, Zorinka, into ChatGPT and ask what it means. Before anything else, ChatGPT cuts your message into tokens. Common words stay whole, but the rare name gets chopped into a few small pieces.
1. Inside, the chatbot sees only tokens, never your letters. It has a fixed list of chunks. Common words are on it. A rare name isn't, so it's built from pieces.
1. Here's one real example: OpenAI's Tokenizer website. Paste in any sentence and it colors each token. Short, common words stay one chunk. A long word like antidisestablishmentarianism splits into several.
1. The name and the long word both broke into chunks. Every message you send is read as tokens, and every reply is written one token at a time.

## chatbot memory

**Lesson:** A chatbot remembers you only through notes saved as plain text and handed back to it each time you chat, so anything that never made it into those notes is something it simply does not know about you.

**Scene:** analogy, "Hair salon client card" (votes {'A3': 3, 'A2': 5})

**Script:**

1. Chatbot memory is saved text from your chats, handed back to the chatbot each time.
1. Let's dive into this in everyday terms.
1. Your hair salon keeps a card on you that the stylist reads before each cut. It says short sides, so she seems to remember. But the bangs you said you hate never got written, so she doesn't know.
1. Those bangs are anything you said that never got saved. The chatbot only knows you through the saved text it's handed, so what's missing, it simply doesn't know.
1. Here's one real example. ChatGPT keeps a list of saved memories about you, which you can open in its settings. In a brand-new chat, it's handed that list, so it seems to know you.
1. The card and ChatGPT's list work the same way: if it's not saved, it's not known. When something matters to you, ask your chatbot to save it.

## system prompt

**Lesson:** How an AI behaves inside an app, including its tone, its focus and what it refuses, comes largely from instructions the app's builder wrote, which the AI reads again alongside every message you send.

**Scene:** scene, "Store chatbot refuses rap" (votes {'S2': 5, 'S1': 3})

**Script:**

1. A system prompt is instructions an AI reads before each message you send it.
1. Let's dive into this in everyday terms.
1. You're asking a shoe store's chatbot about a return. Then you ask for a rap song. Sent with every message is the store's system prompt: only help with shoes and orders. So it politely asks about your return.
1. Inside, the app sends the AI two things every time: the rules the store wrote, and your chat so far. The AI reads both, so those rules shape each reply.
1. Here's one real example: Anthropic posts the system prompts behind its Claude apps. Read one and you'll find rules on tone, formatting and what to turn down, which Claude reads with every message.
1. The store's chatbot and Claude both follow their makers' rules. So when a chatbot you use stays on topic or says no, its rules are often why.
