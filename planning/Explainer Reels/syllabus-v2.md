# Explainer Reels syllabus v2 (2026-11-27, local)

192 terms. The number before each term is its place in the teaching order (AI and CS woven together, AI first). Other names in brackets.

## Teaching order, first 30

1. large language model
2. algorithm *(CS)*
3. token
4. programming language *(CS)*
5. next-token prediction
6. inference
7. compiler *(CS)*
8. context window
9. chatbot memory
10. API *(CS)*
11. system prompt
12. temperature
13. JSON *(CS)*
14. hallucination
15. knowledge cutoff
16. HTTP request *(CS)*
17. multimodal model
18. reasoning model
19. API key *(CS)*
20. machine learning
21. training data
22. rate limit *(CS)*
23. model training
24. AI model
25. webhook *(CS)*
26. neural network
27. model weights
28. database *(CS)*
29. loss function
30. gradient descent

## Level 1: How the AI you use works

*Know what happens when you talk to a chatbot, how a model learns, and how AI sees, hears and makes things.*

**Inside the chatbot**

- 1. large language model [LLM]
- 3. token [tokenization]
- 5. next-token prediction
- 6. inference [model serving]
- 8. context window
- 9. chatbot memory [conversation history]
- 11. system prompt
- 12. temperature
- 14. hallucination [hallucinations]
- 15. knowledge cutoff
- 17. multimodal model [multimodal AI]
- 18. reasoning model [thinking model]

**How a model learns**

- 20. machine learning [ML]
- 21. training data
- 23. model training [training]
- 24. AI model [model]
- 26. neural network
- 27. model weights [parameters, weights]
- 29. loss function
- 30. gradient descent
- 32. deep learning
- 33. overfitting
- 35. pretraining
- 36. fine-tuning
- 38. reinforcement learning [RL]
- 39. RLHF [reinforcement learning from human feedback]
- 41. scaling laws
- 42. synthetic data
- 44. distillation [knowledge distillation]

**How AI sees, hears and makes**

- 45. image classification [image recognition]
- 48. object detection
- 50. speech recognition [speech-to-text]
- 51. text-to-speech [voice synthesis]
- 53. voice cloning
- 54. diffusion model [image generation]
- 56. text-to-video [video generation]

## Level 2: Building with AI

*Know the code an AI app is made of, how to talk to a model, how to give it knowledge, and how to shape it.*

**The code under an AI app**

- 2. algorithm *(CS)*
- 4. programming language *(CS)*
- 7. compiler *(CS)*
- 10. API *(CS)* [application programming interface]
- 13. JSON *(CS)*
- 16. HTTP request *(CS)* [HTTP]
- 19. API key *(CS)*
- 22. rate limit *(CS)* [rate limiting]
- 25. webhook *(CS)*
- 28. database *(CS)*
- 31. SQL *(CS)*
- 34. database index *(CS)*
- 37. cache *(CS)* [caching]
- 40. version control *(CS)* [git]
- 43. unit test *(CS)* [software testing]

**Talking to a model**

- 57. prompt engineering [prompting]
- 59. few-shot prompting [in-context learning]
- 60. chain-of-thought [chain-of-thought prompting]
- 62. structured output [JSON mode]
- 63. prompt caching

**Giving a model knowledge**

- 46. embedding [embeddings, vector embedding]
- 65. semantic search
- 47. vector database *(CS)*
- 67. RAG [retrieval-augmented generation]
- 68. chunking
- 70. reranking [reranker]

**Shaping a model**

- 71. LoRA [low-rank adaptation]
- 73. quantization
- 74. open-weight model [open model]

## Level 3: AI agents

*Know how an agent works, what it runs on, and how to build one that does the job well and safely.*

**How agents work**

- 76. AI agent [agent, agentic AI]
- 77. tool use [function calling, tool calling]
- 79. agent loop [agentic loop]
- 80. MCP [Model Context Protocol]
- 82. computer use [computer-use agent]
- 83. agent memory [long-term memory]
- 85. subagent [multi-agent system]
- 86. human in the loop [human-in-the-loop]

**What agents run on**

- 49. sandbox *(CS)* [code sandbox]
- 52. message queue *(CS)* [job queue]
- 55. cron job *(CS)* [scheduled task]
- 58. exponential backoff *(CS)* [retry]
- 61. idempotency *(CS)*
- 64. concurrency *(CS)* [parallel processing]

**Building agents well**

- 88. context engineering
- 89. context rot [long-context degradation]
- 91. context compaction [compaction]
- 92. prompt injection
- 94. guardrails
- 95. eval [evals, AI evaluation]
- 97. LLM-as-a-judge [LLM judge]
- 98. agent tracing [observability]
- 100. test-time compute [thinking budget]

## Level 4: The machine under it all

*Know what a computer does with ones and zeros, how software runs in the cloud, how the internet moves data, and how it is kept safe.*

**Bits and chips**

- 66. binary *(CS)* [bits and bytes]
- 69. transistor *(CS)*
- 72. logic gate *(CS)*
- 75. CPU *(CS)* [processor]
- 78. GPU *(CS)*
- 81. RAM *(CS)* [memory]
- 84. Moore's law *(CS)*
- 87. Unicode *(CS)* [character encoding]
- 90. pixel *(CS)* [digital image]
- 93. data compression *(CS)* [compression]

**Running software**

- 96. operating system *(CS)* [OS]
- 99. virtual machine *(CS)* [VM]
- 102. container *(CS)* [Docker]
- 105. cloud computing *(CS)* [the cloud]
- 108. data center *(CS)*
- 111. serverless *(CS)* [serverless computing]
- 114. load balancer *(CS)* [load balancing]

**The internet**

- 117. IP address *(CS)*
- 120. packet *(CS)* [packet switching]
- 123. DNS *(CS)* [domain name system]
- 126. web server *(CS)* [server]
- 129. latency *(CS)*
- 131. CDN *(CS)* [content delivery network]
- 134. browser cookie *(CS)* [cookies]

**Keeping it safe**

- 137. encryption *(CS)*
- 140. public-key cryptography *(CS)* [public key]
- 143. HTTPS *(CS)* [TLS]
- 146. password hashing *(CS)* [hashing]
- 149. two-factor authentication *(CS)* [2FA]
- 152. OAuth *(CS)* [sign in with Google]
- 155. end-to-end encryption *(CS)*

**Classic algorithms**

- 158. Big O notation *(CS)*
- 161. binary search *(CS)*
- 164. hash table *(CS)* [hash map]
- 167. recursion *(CS)*
- 170. shortest path algorithm *(CS)* [Dijkstra's algorithm]

## Level 5: The tech around you

*See the mechanism inside the feeds, phone features and AI-made media people use every day.*

**Feeds, search and prices**

- 101. recommendation algorithm [recommender system]
- 103. collaborative filtering
- 173. PageRank *(CS)* [search ranking]
- 104. autocomplete [predictive text]
- 106. spam filter
- 107. anomaly detection [fraud detection]
- 109. dynamic pricing [surge pricing]

**In your phone**

- 110. face recognition [face unlock]
- 112. wake word [wake word detection]
- 113. OCR [optical character recognition]
- 115. machine translation
- 116. computational photography [night mode]
- 118. on-device AI [edge AI]
- 176. noise cancellation *(CS)* [active noise cancellation]
- 179. GPS *(CS)* [satellite positioning]
- 182. QR code *(CS)*

**AI-made media**

- 119. deepfake
- 121. AI watermark [watermarking]
- 122. upscaling [AI upscaling]
- 124. inpainting [generative fill]

## Level 6: Making AI trustworthy

*Know how AI is tested, how it goes wrong, and how people keep it honest, fair and private.*

**Testing AI**

- 125. benchmark [AI benchmark]
- 127. data contamination
- 128. red teaming
- 130. explainable AI [XAI]

**How AI goes wrong**

- 132. jailbreak
- 133. reward hacking
- 135. sycophancy
- 136. AI bias [algorithmic bias]
- 138. memorization [training data extraction]
- 139. model collapse

**Keeping AI honest and private**

- 141. AI alignment [alignment]
- 142. constitutional AI
- 144. differential privacy
- 145. federated learning

## Level 7: Inside the model

*Know the parts inside a neural network and a transformer, and how training and answering really run.*

**Inside a neural network**

- 147. artificial neuron [neuron]
- 148. activation function
- 150. backpropagation
- 151. learning rate
- 153. vanishing gradient
- 154. dropout
- 156. residual connection [skip connection]
- 157. convolutional neural network [CNN]
- 159. recurrent neural network [RNN]

**Inside a transformer**

- 160. transformer
- 162. attention [attention mechanism, self-attention]
- 163. multi-head attention
- 165. positional encoding
- 166. tokenizer [byte pair encoding]
- 168. residual stream
- 169. logits
- 171. softmax
- 172. top-p sampling [nucleus sampling]
- 174. mixture of experts [MoE]

**Fast answers**

- 175. KV cache
- 177. quadratic attention cost
- 178. speculative decoding

## Level 8: Frontier and limits

*Meet the research reading AI from the inside, the next model designs, and what no computer can do.*

**Reading AI from the inside**

- 180. mechanistic interpretability [interpretability]
- 181. superposition
- 183. sparse autoencoder [SAE]
- 184. activation steering [steering vectors]

**Research frontiers**

- 186. state space model [SSM]
- 187. world model
- 189. continual learning [catastrophic forgetting]
- 190. grokking
- 192. diffusion language model

**Limits of computing**

- 185. halting problem *(CS)* [undecidability]
- 188. formal verification *(CS)*
- 191. quantum computing *(CS)* [qubit]
