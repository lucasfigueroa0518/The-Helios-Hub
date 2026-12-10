# Syllabus v4: the "everybody knows" audit (draft for Lucas, 2026-12-01)

Lucas: "a subject like 'voice mode' is too simple, so it becomes patronizing."

## Why voice mode failed
Its quick definition was "you speak to it, and it speaks back", which every viewer already knows. Its Lesson (the voice only reads out a predicted answer, so it can be just as wrong) belongs to other topics: next-token prediction and hallucination. Nothing about voice mode itself was left to teach.

## The test (a fourth topic test for the header)
> **Not common knowledge:** the viewer does not already know the idea a reel about it would teach. A topic fails when nearly everyone knows what it is and what it does, and its only deeper idea belongs to another topic.

A familiar word can still pass. Most people know the words Wi-Fi, GPS and pixel, but few know how they work: GPS only listens to satellite clocks, and every colour on a screen is three tiny lights. Those stay.

## Cut (13 topics)
| Topic | Everybody knows | Its deeper idea already lives in |
|---|---|---|
| voice mode | you talk, it talks back | next-token prediction, hallucination |
| AI summarization | AI shortens long text | large language model |
| AI image editing | AI changes your photos | inpainting, diffusion model |
| AI tutor | a chatbot that teaches | system prompt, large language model |
| AI coding assistant | AI writes code | vibe coding, tool use |
| AI search engine | AI answers with sources | grounding |
| AI personalization | apps adapt to you | recommendation algorithm, chatbot memory |
| custom instructions | settings the chatbot always follows | system prompt |
| data breach | hackers steal stored data | password hashing, encryption |
| location tracking | your phone knows where you are | GPS, metadata |
| phishing | fake messages that steal logins | social engineering |
| password manager | an app that stores passwords | password hashing |
| two-factor authentication | a code sent to your phone | passkey, public-key cryptography |

This leaves **211 topics** (with deep research added), 84 of them computer science (40%, inside the 25–42% band).

## Your call (5): familiar, but a teacher might still find something new
- **infinite scroll:** everyone knows it, and "it removes the point where you'd stop" is half-known.
- **filter bubble:** the phrase is widely known; how a feed narrows is recommendation algorithm's.
- **cloud computing:** "someone else's computer" is a known joke, but where and how it runs may still teach something.
- **role prompting:** "act as a…" is widely known; why it changes the answer is less known.
- **deepfake:** everyone knows what it is; how one is made may still teach something.

My recommendation: keep all five for now. The teacher rule starts from what the viewer already knows, and the first reel made from each will show whether it lands.

## The knock-on: Using AI well shrinks from 16 topics to 8
The cuts take 8 of its 16 topics and empty two of its units. Left: prompt engineering, few-shot prompting, chain-of-thought, role prompting, prompt chaining, grounding, AI detector, vibe coding.

To keep it big without anything obvious, three moves:
- **Move in context engineering** (from AI agents): what you give the AI shapes the answer. Useful to anyone using a chatbot, not only builders.
- **Move in sycophancy** (from Making AI trustworthy): why the AI tends to agree with you. It belongs in "knowing when to trust it".
- **Add deep research:** how an AI that researches for you searches, reads and writes. It's a mechanism the viewer uses but hasn't seen inside.

With these, the units would be "Getting better answers" (5), "Knowing when to trust it" (grounding, AI detector, sycophancy) and "Working with AI" (vibe coding, context engineering, deep research): 11 topics.

## Applied (2026-12-01)
Lucas kept all five "your call" topics and approved the rest. The lab syllabus now has 211 topics, 84 computer science (39.8%); Using AI well has 11.

## Growing Using AI well: all 11 added (Lucas, 2026-12-01: "All of them can go in.")
Lucas: "I also want to grow the 'using AI well' pool. Please try to get more topics in there. Show me them before they go in."

Each must pass all four tests. The line is the one idea a reel would teach.

| # | Unit | Topic | The idea the viewer leaves with |
|---|---|---|---|
| 1 | Getting better answers | negative prompting | Telling it what *not* to do puts that very thing in front of it, so saying what you want works better. |
| 2 | Getting better answers | self-consistency | One answer is one roll of the dice; ask the same thing a few times and trust what keeps coming back. |
| 3 | Getting better answers | flipped interaction | Asking the AI to interview you first fills the gaps you didn't know you left. |
| 4 | Getting better answers | meta-prompting | The AI can write a better prompt for itself than most people do. *Borderline: many users already do this.* |
| 5 | Knowing when to trust it | lost in the middle | In a long document the AI reads the start and end best and skims the middle, so put what matters first or last. |
| 6 | Knowing when to trust it | context rot (moved from agents) | A long chat slowly gets worse; a fresh chat with a short summary beats pushing on. |
| 7 | Knowing when to trust it | AI calibration | The AI sounds just as sure when it's wrong as when it's right, so its tone tells you nothing. |
| 8 | Working with AI | model routing | "Auto" quietly sends easy questions to a smaller model, which is why the same app can feel smart one minute and dull the next. |
| 9 | Working with AI | projects and files | Giving it your files once beats re-explaining; it reads them fresh every message, not from memory. *Borderline: the deeper idea overlaps chatbot memory and context window.* |
| 10 | Making images with AI (new unit) | random seed | The same prompt gives a new picture because each one starts from different random noise; keep the seed to keep the look. |
| 11 | Making images with AI | image-to-image | Starting from your own sketch or photo steers the picture far better than words alone, and a strength slider says how far it may stray. |
| 12 | Making images with AI | negative prompting (images) | Folded into #1: one reel covers text and images. |

With all of 1–11 (#12 folds into #1): Using AI well goes from 11 to 22 topics (10 new, 1 moved in), the syllabus to 221, and computer science to 84 of 221 (38.0%, inside the band).
