# Idea briefs, generator v13 (live, local, 2026-11-27)

10 syllabus v2 terms: the first 5 in teaching order and 5 random. Cost $0.043. Written to a file only, not the database.

## 1. large language model

*How the AI you use works · altitude: familiar*

- **Title:** What is a large language model?
- **Scope:** Explain that a large language model is a program trained on huge amounts of text to predict the next piece of text, and how that single skill produces chatbot answers.
- **Payload:** The viewer leaves understanding that a chatbot's reply is built by repeatedly predicting what text should come next, using patterns learned from enormous amounts of writing, rather than looking up stored answers.
- **Map:** It is the engine inside chatbots like ChatGPT, Claude and Gemini: your message goes in, the model predicts a reply one piece at a time, and the chat app displays it.

## 2. algorithm

*Building with AI · altitude: familiar*

- **Title:** What is an algorithm, really?
- **Scope:** Explain that an algorithm is a precise, step-by-step set of instructions for turning an input into a result, and why computers need one for every task they do.
- **Payload:** The viewer leaves understanding that an algorithm is an exact, repeatable procedure a computer can follow without judgment, which is the building block that all software, including the code around an AI app, is made of.
- **Map:** Algorithms are at work when a maps app picks your fastest route or a shop's site sorts products by price, and in an AI app they are the steps of ordinary code that surround the model, such as sending your message and showing the reply.

## 3. token

*How the AI you use works · altitude: unfamiliar*

- **Title:** What is a token in AI?
- **Scope:** Explain that a token is the small chunk of text, often a word or part of a word, that an AI model reads and writes, and why models count in tokens instead of words.
- **Payload:** The viewer leaves understanding that models split text into tokens before processing it, so tokens, not words or characters, are the unit the model reads, generates, and is billed and limited by.
- **Map:** Tokens are the first step when you type into a chatbot like ChatGPT, since your message is chopped into tokens before the model sees it, and they are the unit behind the usage limits and per-token pricing of AI services.

## 4. programming language

*Building with AI · altitude: embedded*

- **Title:** What is a programming language, really?
- **Scope:** Explain that a programming language is a precise, human-readable way to write instructions that a computer can turn into actions, and why computers need one instead of plain English.
- **Payload:** A programming language is a strict written vocabulary and grammar that removes ambiguity, so the same instructions get carried out the same way every time, which is why every app, including AI apps, starts as text in one.
- **Map:** Every app on your phone, from Instagram to your banking app, began as written instructions in languages like Swift, Kotlin, or JavaScript, and those instructions are translated into the low-level steps the processor runs.

## 5. next-token prediction

*How the AI you use works · altitude: familiar*

- **Title:** How does a chatbot decide its next word?
- **Scope:** Explain that a language model generates text by repeatedly predicting the most likely next token given everything written so far, and that a full answer is built by looping that one step.
- **Payload:** A chatbot never plans a whole answer in advance; it picks one likely next token, adds it to the text, and repeats, so fluent paragraphs emerge from many small predictions.
- **Map:** This is the loop running each time ChatGPT or Claude streams a reply word by word in your chat window, after your prompt is split into tokens and before the finished text appears on your screen.

## 20. machine learning

*How the AI you use works · altitude: familiar*

- **Title:** What is machine learning?
- **Scope:** Explain that machine learning is building a program by letting it find patterns in many examples instead of writing out the rules by hand.
- **Payload:** Instead of a person writing the rules, a machine learning system adjusts itself against many examples until it captures patterns that work on new cases it has never seen, which is how its behavior comes from data rather than hand-written instructions.
- **Map:** It is the approach behind your email spam filter, Netflix recommendations, and the language models in chatbots, and it comes before any model can be used, as the learning step that produces the model.

## 21. training data

*How the AI you use works · altitude: familiar*

- **Title:** What is training data, and why does it shape an AI?
- **Scope:** Explain that training data is the collection of examples a model learns its patterns from, so what goes in sets what the model can and cannot do well.
- **Payload:** A model has no knowledge except patterns it extracted from its examples, so gaps, skews and mistakes in the data show up directly as gaps, skews and mistakes in its answers.
- **Map:** It is the raw material behind the chatbot a viewer types into on ChatGPT or Claude, coming before the training step that adjusts the model and shaping every answer it gives afterward.

## 45. image classification

*How the AI you use works · altitude: unfamiliar*

- **Title:** How does an AI tell a cat photo from a dog photo?
- **Scope:** Explain that image classification is the task of a model assigning a label to a whole image, by weighing visual patterns it learned from many labeled examples.
- **Payload:** The model turns an image's pixels into numbers, scores each possible label by how well the learned patterns match, and outputs the label with the highest score, which is a pattern match rather than understanding.
- **Map:** It is at work when a phone photo app groups pictures by 'dogs' or 'beaches', and when a hospital system flags scans for review; it sits after training on labeled images and before any decision a person makes.

## 52. message queue

*AI agents · altitude: unfamiliar*

- **Title:** What is a message queue and why do AI agents use one?
- **Scope:** Explain that a message queue is a holding line where one part of a system leaves tasks that another part picks up and handles one at a time, in order, when it is ready.
- **Payload:** A queue lets the sender hand off work and move on, while workers take tasks at their own pace, so a burst of requests waits in line instead of overwhelming or crashing the system.
- **Map:** It runs behind systems like an agent that processes hundreds of incoming support emails, sitting between whatever receives the requests and the workers that do the slow model-calling work.

## 157. convolutional neural network

*Inside the model · altitude: unfamiliar*

- **Title:** How does a convolutional neural network see images?
- **Scope:** Explain how a convolutional neural network slides small pattern detectors across an image to find edges, then shapes, then whole objects, linking it to the photos and pixels viewers already know.
- **Payload:** The viewer leaves understanding that a convolutional neural network reuses the same small filters at every position in an image, so it can spot a pattern wherever it appears and stack simple patterns into complex ones.
- **Map:** It is the kind of neural network behind photo-tagging in Google Photos and face unlock on phones, taking raw pixels in and handing a label or a set of detected features to later layers.
