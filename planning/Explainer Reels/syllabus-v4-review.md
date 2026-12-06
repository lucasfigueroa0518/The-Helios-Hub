# Syllabus v4 for review (Lucas, 2026-12-01)

This is built in the lab only, and the production `syllabus.ts` is untouched:
- `.tmp/analogy-lab/syllabus-v4.ts` holds the syllabus.
- `.tmp/analogy-lab/order-v4.ts` holds the posting order.

It has **223 topics, about 111 days at 2 posts a day.** 89 of them are computer science, which is **39.9%, inside the widened 25–42% band**. It passes the uniqueness and prerequisite-order checks.

## A. The header (editor guide; no prompt reads it)
> Audience: the theme brief owns it (`theme brief v6`); this file does not restate it.
>
> What we look for in a topic (guides for editorial judgment, not gates):
> - **Teachable:** a skilled teacher can find one idea about it that changes how this viewer sees something in their life.
> - **Showable in a minute:** a real moment in the viewer's life, or something they already understand, can carry that idea.
> - **Strong alone:** the reel is complete on its own; overlap with other topics is fine, since viewers see reels one at a time.

The old guides (mechanism, its own, actable) and the side-effects fold rule are removed. These rules stay: TERM_RULE, no paired terms, no umbrella terms, unique terms and akas, `requires` sets order only, timeless. The cs share band widens from 25–36% to **25–42%** (Lucas, 2026-12-01).

## B. Names that reach the idea writer
| Was | Now |
|---|---|
| Level: Building with AI | **Inside the apps you use** |
| Unit: The code under an AI app | **The code behind every app** |
| Unit: What agents run on | **What keeps agents running** |
| Unit: Building agents well | **When agents go right and wrong** |
| Unit: Running software | **Where software runs** |

The "Talking to a model" unit is gone. Prompt engineering, few-shot prompting and chain-of-thought moved to Using AI well, and prompt caching moved to "Fast answers".

## C. New areas (47 topics)
- **2. Using AI well** (new level, right after the AI you use):
  - Getting better answers: prompt engineering, few-shot prompting, chain-of-thought (moved), role prompting, custom instructions, prompt chaining
  - Knowing when to trust it: grounding, AI search engine, AI detector
  - AI features you use: voice mode, AI personalization, AI summarization, AI image editing
  - AI for work and school: vibe coding, AI coding assistant, AI tutor
- **5. Your data and privacy** (new level):
  - How you're tracked: browser cookie (moved from The internet), tracking pixel, browser fingerprinting, location tracking, metadata
  - Where your data goes: ad targeting, data broker, web scraping, data breach, data anonymization
- **11. Tech in the rest of your life** (new last level, as you asked):
  - Scams and staying safe: phishing, social engineering, passkey, password manager, VPN, SIM swapping
  - Games: pathfinding, procedural generation, ray tracing, frame generation, skill-based matchmaking, physics engine
  - Feeds and attention: A/B testing, engagement optimization, filter bubble, dark pattern, infinite scroll
  - Everyday connectivity: Wi-Fi, Bluetooth, 5G, NFC, adaptive bitrate streaming
  - What AI costs: inference cost, AI energy use, small language model

## D. Level order
1. How the AI you use works
2. **Using AI well**
3. The tech around you
4. Making AI trustworthy
5. **Your data and privacy**
6. Inside the apps you use
7. AI agents
8. The machine under it all
9. Inside the model
10. Frontier and limits
11. **Tech in the rest of your life**

Six prerequisites now point later or at a cut topic. Since `requires` only sets the order, they were dropped:
- PageRank → algorithm
- on-device AI → quantization
- QR code → binary
- benchmark → eval
- browser cookie → HTTP request
- formal verification → unit test

## E. Posting order: the order makes sense, with no long stretches of one subject
Today's order takes the AI topics in file order and slots a computer-science topic in about every third post, each kind in its own file order. On the new syllabus, that rule would start privacy at post 12 and scatter it as far as post 136, while Using AI well waits until post 61, because privacy is mostly computer science.

**New rule:**
1. The levels overlap. Each level's topics spread over a stretch twice its own length, centred where it sits in the syllabus, so neighbouring levels mix while the levels still advance in order.
2. Inside a level, the units take turns.
3. Posts are then dealt one at a time from the next 25 in that order. A topic is taken only if:
   - its prerequisites are already out
   - its unit wasn't in the last 3 posts
   - its unit has fewer than 3 of the last 9 posts
   - for a computer-science topic, fewer than 6 of the last 9 posts are computer science

   If nothing fits, the earliest ready topic goes next.

| Measure | Today's rule on v3 | Today's rule on v4 | New rule on v4 |
|---|---|---|---|
| Most posts from one unit in any 10 | 7 | 6 | **3** |
| Same unit back to back | yes | yes | **never** |
| Furthest a topic moves from its syllabus place | 40 | 73 | **47** |
| Using AI well first appears | n/a | post 61 | **post 3** |
| Privacy first appears | n/a | post 12 | **post 78** |
| Tech in the rest of your life first appears | n/a | post 177 | **post 188** |

Things to know about the new order:
- **The first 30 posts are all AI.** Computer-science topics start once the run reaches the levels that hold them.
- **The last dozen posts are heavy in computer science.** That's because the last level is mostly computer science and nothing is left to mix in. That's the cs-share question below.

## Kept from the first draft
- **Cut (6):** unit test, structured output, chunking, reranking, agent tracing, serverless.
- **Brought back (5):** API key, IP address, data center, Moore's law, open-weight model.
- **Kept, but your call (9):** compiler, SQL, prompt caching, vector database, message queue, cron job, container, Big O notation, recursion.

## Decision (Lucas, 2026-12-01): widen to 25–42%
The new areas push computer science to 39.9%, above the 25–36% band. My recommendation is to widen the band to 25–42%. The new areas are everyday tech on purpose, and the posting order already caps computer science at 6 of any 10 posts wherever there's AI left to mix in. The other option is to cut about 10 computer-science topics.


## The full syllabus v4 by level (★ = brought back)

**1. How the AI you use works**
- Inside the chatbot: large language model, token, next-token prediction, inference, context window, chatbot memory, system prompt, temperature, hallucination, knowledge cutoff, multimodal model, reasoning model
- How a model learns: machine learning, training data, model training, neural network, model weights, ★ open-weight model, loss function, gradient descent, deep learning, overfitting, pretraining, fine-tuning, reinforcement learning, RLHF, scaling laws, synthetic data, distillation
- How AI sees, hears and makes: image classification, object detection, speech recognition, text-to-speech, voice cloning, diffusion model, text-to-video

**2. Using AI well**
- Getting better answers: prompt engineering, few-shot prompting, chain-of-thought, role prompting, custom instructions, prompt chaining
- Knowing when to trust it: grounding, AI search engine, AI detector
- AI features you use: voice mode, AI personalization, AI summarization, AI image editing
- AI for work and school: vibe coding, AI coding assistant, AI tutor

**3. The tech around you**
- Feeds, search and prices: recommendation algorithm, collaborative filtering, PageRank (cs), spam filter, anomaly detection, dynamic pricing
- In your phone: face recognition, wake word, OCR, machine translation, computational photography, on-device AI, noise cancellation (cs), GPS (cs), QR code (cs)
- AI-made media: deepfake, AI watermark, upscaling, inpainting

**4. Making AI trustworthy**
- Testing AI: benchmark, data contamination, red teaming, explainable AI
- How AI goes wrong: jailbreak, reward hacking, sycophancy, AI bias, memorization, model collapse
- Keeping AI honest and private: constitutional AI, differential privacy, federated learning

**5. Your data and privacy**
- How you're tracked: browser cookie (cs), tracking pixel (cs), browser fingerprinting (cs), location tracking (cs), metadata (cs)
- Where your data goes: ad targeting, data broker (cs), web scraping (cs), data breach (cs), data anonymization (cs)

**6. Inside the apps you use**
- The code behind every app: algorithm (cs), programming language (cs), compiler (cs), API (cs), ★ API key (cs), JSON (cs), HTTP request (cs), rate limit (cs), webhook (cs), database (cs), SQL (cs), database index (cs), cache (cs), version control (cs)
- Giving a model knowledge: embedding, semantic search, vector database (cs), RAG
- Shaping a model: LoRA, quantization

**7. AI agents**
- How agents work: AI agent, tool use, MCP, computer use, agent memory, subagent, human in the loop
- What keeps agents running: sandbox (cs), message queue (cs), cron job (cs), exponential backoff (cs), idempotency (cs), concurrency (cs)
- When agents go right and wrong: context engineering, context rot, context compaction, prompt injection, guardrails, eval, LLM-as-a-judge

**8. The machine under it all**
- Bits and chips: binary (cs), transistor (cs), ★ Moore's law (cs), logic gate (cs), CPU (cs), GPU (cs), RAM (cs), Unicode (cs), pixel (cs), data compression (cs)
- Where software runs: operating system (cs), virtual machine (cs), container (cs), cloud computing (cs), ★ data center (cs), load balancer (cs)
- The internet: ★ IP address (cs), packet (cs), DNS (cs), latency (cs), CDN (cs)
- Keeping it safe: encryption (cs), public-key cryptography (cs), HTTPS (cs), password hashing (cs), two-factor authentication (cs), OAuth (cs), end-to-end encryption (cs)
- Classic algorithms: Big O notation (cs), binary search (cs), hash table (cs), recursion (cs), shortest path algorithm (cs)

**9. Inside the model**
- Inside a neural network: artificial neuron, activation function, backpropagation, learning rate, vanishing gradient, dropout, residual connection, convolutional neural network, recurrent neural network
- Inside a transformer: transformer, attention, multi-head attention, positional encoding, softmax, top-p sampling, mixture of experts
- Fast answers: quadratic attention cost, speculative decoding, prompt caching

**10. Frontier and limits**
- Reading AI from the inside: mechanistic interpretability, superposition, sparse autoencoder, activation steering
- Research frontiers: state space model, world model, continual learning, grokking, diffusion language model
- Limits of computing: halting problem (cs), formal verification (cs), quantum computing (cs)

**11. Tech in the rest of your life**
- Scams and staying safe: phishing (cs), social engineering (cs), passkey (cs), password manager (cs), VPN (cs), SIM swapping (cs)
- Games: pathfinding (cs), procedural generation (cs), ray tracing (cs), frame generation, skill-based matchmaking (cs), physics engine (cs)
- Feeds and attention: A/B testing (cs), engagement optimization, filter bubble, dark pattern (cs), infinite scroll (cs)
- Everyday connectivity: Wi-Fi (cs), Bluetooth (cs), 5G (cs), NFC (cs), adaptive bitrate streaming (cs)
- What AI costs: inference cost, AI energy use, small language model

## The posting order (new rule)

1. large language model · Inside the chatbot
2. machine learning · How a model learns
3. prompt engineering · Getting better answers
4. grounding · Knowing when to trust it
5. token · Inside the chatbot
6. neural network · How a model learns
7. image classification · How AI sees, hears and makes
8. voice mode · AI features you use
9. next-token prediction · Inside the chatbot
10. training data · How a model learns
11. object detection · How AI sees, hears and makes
12. vibe coding · AI for work and school
13. inference · Inside the chatbot
14. model training · How a model learns
15. speech recognition · How AI sees, hears and makes
16. few-shot prompting · Getting better answers
17. context window · Inside the chatbot
18. model weights · How a model learns
19. text-to-speech · How AI sees, hears and makes
20. AI search engine · Knowing when to trust it
21. chatbot memory · Inside the chatbot
22. open-weight model · How a model learns
23. voice cloning · How AI sees, hears and makes
24. AI personalization · AI features you use
25. system prompt · Inside the chatbot
26. loss function · How a model learns
27. diffusion model · How AI sees, hears and makes
28. AI coding assistant · AI for work and school
29. temperature · Inside the chatbot
30. gradient descent · How a model learns
31. text-to-video · How AI sees, hears and makes
32. recommendation algorithm · Feeds, search and prices
33. hallucination · Inside the chatbot
34. deep learning · How a model learns
35. chain-of-thought · Getting better answers
36. face recognition · In your phone
37. knowledge cutoff · Inside the chatbot
38. overfitting · How a model learns
39. AI detector · Knowing when to trust it
40. deepfake · AI-made media
41. multimodal model · Inside the chatbot
42. pretraining · How a model learns
43. AI summarization · AI features you use
44. collaborative filtering · Feeds, search and prices
45. reasoning model · Inside the chatbot
46. fine-tuning · How a model learns
47. AI tutor · AI for work and school
48. wake word · In your phone
49. role prompting · Getting better answers
50. reinforcement learning · How a model learns
51. AI watermark · AI-made media
52. AI image editing · AI features you use
53. PageRank · Feeds, search and prices
54. RLHF · How a model learns
55. custom instructions · Getting better answers
56. OCR · In your phone
57. upscaling · AI-made media
58. scaling laws · How a model learns
59. prompt chaining · Getting better answers
60. spam filter · Feeds, search and prices
61. machine translation · In your phone
62. synthetic data · How a model learns
63. inpainting · AI-made media
64. benchmark · Testing AI
65. anomaly detection · Feeds, search and prices
66. distillation · How a model learns
67. jailbreak · How AI goes wrong
68. computational photography · In your phone
69. constitutional AI · Keeping AI honest and private
70. dynamic pricing · Feeds, search and prices
71. data contamination · Testing AI
72. on-device AI · In your phone
73. reward hacking · How AI goes wrong
74. differential privacy · Keeping AI honest and private
75. red teaming · Testing AI
76. noise cancellation · In your phone
77. sycophancy · How AI goes wrong
78. browser cookie · How you're tracked
79. federated learning · Keeping AI honest and private
80. GPS · In your phone
81. ad targeting · Where your data goes
82. explainable AI · Testing AI
83. tracking pixel · How you're tracked
84. QR code · In your phone
85. algorithm · The code behind every app
86. AI bias · How AI goes wrong
87. data broker · Where your data goes
88. embedding · Giving a model knowledge
89. browser fingerprinting · How you're tracked
90. memorization · How AI goes wrong
91. LoRA · Shaping a model
92. web scraping · Where your data goes
93. programming language · The code behind every app
94. model collapse · How AI goes wrong
95. location tracking · How you're tracked
96. semantic search · Giving a model knowledge
97. data breach · Where your data goes
98. quantization · Shaping a model
99. metadata · How you're tracked
100. compiler · The code behind every app
101. RAG · Giving a model knowledge
102. data anonymization · Where your data goes
103. AI agent · How agents work
104. database · The code behind every app
105. vector database · Giving a model knowledge
106. context engineering · When agents go right and wrong
107. sandbox · What keeps agents running
108. API · The code behind every app
109. tool use · How agents work
110. context rot · When agents go right and wrong
111. message queue · What keeps agents running
112. API key · The code behind every app
113. MCP · How agents work
114. binary · Bits and chips
115. cron job · What keeps agents running
116. context compaction · When agents go right and wrong
117. JSON · The code behind every app
118. transistor · Bits and chips
119. computer use · How agents work
120. prompt injection · When agents go right and wrong
121. HTTP request · The code behind every app
122. logic gate · Bits and chips
123. agent memory · How agents work
124. IP address · The internet
125. rate limit · The code behind every app
126. guardrails · When agents go right and wrong
127. CPU · Bits and chips
128. encryption · Keeping it safe
129. subagent · How agents work
130. eval · When agents go right and wrong
131. webhook · The code behind every app
132. RAM · Bits and chips
133. human in the loop · How agents work
134. operating system · Where software runs
135. SQL · The code behind every app
136. LLM-as-a-judge · When agents go right and wrong
137. exponential backoff · What keeps agents running
138. Big O notation · Classic algorithms
139. artificial neuron · Inside a neural network
140. transformer · Inside a transformer
141. database index · The code behind every app
142. virtual machine · Where software runs
143. activation function · Inside a neural network
144. idempotency · What keeps agents running
145. cache · The code behind every app
146. attention · Inside a transformer
147. packet · The internet
148. public-key cryptography · Keeping it safe
149. quadratic attention cost · Fast answers
150. backpropagation · Inside a neural network
151. version control · The code behind every app
152. binary search · Classic algorithms
153. speculative decoding · Fast answers
154. concurrency · What keeps agents running
155. Moore's law · Bits and chips
156. multi-head attention · Inside a transformer
157. container · Where software runs
158. DNS · The internet
159. prompt caching · Fast answers
160. learning rate · Inside a neural network
161. HTTPS · Keeping it safe
162. hash table · Classic algorithms
163. positional encoding · Inside a transformer
164. cloud computing · Where software runs
165. latency · The internet
166. vanishing gradient · Inside a neural network
167. password hashing · Keeping it safe
168. recursion · Classic algorithms
169. mechanistic interpretability · Reading AI from the inside
170. softmax · Inside a transformer
171. data center · Where software runs
172. CDN · The internet
173. recurrent neural network · Inside a neural network
174. two-factor authentication · Keeping it safe
175. shortest path algorithm · Classic algorithms
176. state space model · Research frontiers
177. GPU · Bits and chips
178. load balancer · Where software runs
179. dropout · Inside a neural network
180. top-p sampling · Inside a transformer
181. OAuth · Keeping it safe
182. Unicode · Bits and chips
183. superposition · Reading AI from the inside
184. halting problem · Limits of computing
185. end-to-end encryption · Keeping it safe
186. residual connection · Inside a neural network
187. pixel · Bits and chips
188. phishing · Scams and staying safe
189. world model · Research frontiers
190. mixture of experts · Inside a transformer
191. data compression · Bits and chips
192. pathfinding · Games
193. inference cost · What AI costs
194. A/B testing · Feeds and attention
195. Wi-Fi · Everyday connectivity
196. convolutional neural network · Inside a neural network
197. formal verification · Limits of computing
198. sparse autoencoder · Reading AI from the inside
199. social engineering · Scams and staying safe
200. continual learning · Research frontiers
201. procedural generation · Games
202. engagement optimization · Feeds and attention
203. quantum computing · Limits of computing
204. Bluetooth · Everyday connectivity
205. activation steering · Reading AI from the inside
206. AI energy use · What AI costs
207. grokking · Research frontiers
208. passkey · Scams and staying safe
209. ray tracing · Games
210. filter bubble · Feeds and attention
211. diffusion language model · Research frontiers
212. 5G · Everyday connectivity
213. small language model · What AI costs
214. password manager · Scams and staying safe
215. frame generation · Games
216. dark pattern · Feeds and attention
217. NFC · Everyday connectivity
218. VPN · Scams and staying safe
219. skill-based matchmaking · Games
220. infinite scroll · Feeds and attention
221. adaptive bitrate streaming · Everyday connectivity
222. SIM swapping · Scams and staying safe
223. physics engine · Games

## Decision (Lucas, 2026-12-01): cs cap 50%, grow the syllabus
"How about more CS topics? It can be a 50% cap if that's what's limiting our syllabus growth." The cs band is now
**25–50%**. Growth candidates and their hand audit: `syllabus-v4-growth.md`.
