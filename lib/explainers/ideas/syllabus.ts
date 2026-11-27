/**
 * The Explainer Reels syllabus (v2, 2026-11-27, EX4-191): which terms get a reel, and in what order. Edited by hand.
 * Data only; nothing here calls a model.
 *
 * The idea generator writes each reel's idea from the term alone, with its level and unit (idea-generator-v13: how it
 * works and why it matters, the definition only an anchor, the scope reaching the layers the viewer knows). So a
 * topic here is a term and its place, nothing more: v1's angles and takeaways were dropped once the generator stopped
 * reading them (2026-11-25).
 *
 * Audience (Lucas, 2026-11-27): AI-curious students and professionals who want to know how AI works, get better at
 * building agents, and understand the computer science behind building with AI and behind today's tech products. The
 * AI levels run in that order: the AI you use, building with it, agents, the products around you, trust, the model's
 * insides, the frontier. The CS topics are woven in evenly by the curriculum (curriculum.ts), in file order, so the CS a
 * builder needs first (APIs, JSON, databases) comes first.
 *
 * What we look for in a topic (guides for editorial judgment, not gates): a mechanism (a hidden cause with a visible
 * result), its own (no other topic teaches the same cause), and actable (an everyday thing truly does the same).
 *
 * Rules (tests/explainers-syllabus.test.ts checks the mechanical ones):
 * - term follows TERM_RULE (lib/explainers/ideas/generator.ts): the exact name of one concept as a viewer would search
 *   it, 1 to 4 words, lowercase unless an acronym or proper name.
 * - No paired terms (Lucas, 2026-11-27: "Paired terms are not good"): never a term that names two things or a contrast
 *   (X vs Y, X and Y, encoder-decoder, supervised vs unsupervised). One concept per reel.
 * - No umbrella or category terms with no one mechanism (artificial intelligence, generative AI, cybersecurity).
 * - Every term is unique across the file, case-insensitively, and so is every aka.
 * - requires lists the few direct prerequisites, spelled exactly as a term earlier in this file. It only sets the
 *   order: every reel stands alone, since viewers meet it cold. Neighbouring topics may touch the same story.
 * - kind 'cs' marks a computer-science or software topic in its own right; everything else is 'ai'. Keep 'cs' between
 *   25% and 36% of topics.
 * - Concept-level and timeless: no product announcements or company news.
 */

export type SyllabusTopic = {
  term: string;
  kind: 'ai' | 'cs';
  requires: readonly string[];
  aka?: readonly string[];
};
export type SyllabusUnit = { id: string; name: string; topics: readonly SyllabusTopic[] };
export type SyllabusLevel = { level: number; name: string; goal: string; units: readonly SyllabusUnit[] };

function topic(kind: SyllabusTopic['kind'], term: string, requires: readonly string[], aka?: readonly string[]): SyllabusTopic {
  return aka ? { term, kind, requires, aka } : { term, kind, requires };
}
/** An AI topic: term, prerequisites, other names. */
const ai = (term: string, requires: readonly string[] = [], aka?: readonly string[]) => topic('ai', term, requires, aka);
/** A computer-science or software topic: term, prerequisites, other names. */
const cs = (term: string, requires: readonly string[] = [], aka?: readonly string[]) => topic('cs', term, requires, aka);

export const SYLLABUS: readonly SyllabusLevel[] = [
  {
    level: 1,
    name: 'How the AI you use works',
    goal: 'Know what happens when you talk to a chatbot, how a model learns, and how AI sees, hears and makes things.',
    units: [
      {
        id: 'inside-the-chatbot',
        name: 'Inside the chatbot',
        topics: [
          ai('large language model', [], ['LLM']),
          ai('token', ['large language model'], ['tokenization']),
          ai('next-token prediction', ['token']),
          ai('inference', ['large language model'], ['model serving']),
          ai('context window', ['token']),
          ai('chatbot memory', ['context window'], ['conversation history']),
          ai('system prompt', ['large language model']),
          ai('temperature', ['next-token prediction']),
          ai('hallucination', ['next-token prediction'], ['hallucinations']),
          ai('knowledge cutoff', ['large language model']),
          ai('multimodal model', ['large language model'], ['multimodal AI']),
          ai('reasoning model', ['next-token prediction'], ['thinking model']),
        ],
      },
      {
        id: 'how-a-model-learns',
        name: 'How a model learns',
        topics: [
          ai('machine learning', [], ['ML']),
          ai('training data', ['machine learning']),
          ai('model training', ['training data'], ['training']),
          ai('AI model', ['model training'], ['model']),
          ai('neural network', ['machine learning']),
          ai('model weights', ['neural network'], ['parameters', 'weights']),
          ai('loss function', ['model training']),
          ai('gradient descent', ['loss function']),
          ai('deep learning', ['neural network']),
          ai('overfitting', ['model training']),
          ai('pretraining', ['model training', 'large language model']),
          ai('fine-tuning', ['pretraining']),
          ai('reinforcement learning', ['machine learning'], ['RL']),
          ai('RLHF', ['reinforcement learning', 'fine-tuning'], ['reinforcement learning from human feedback']),
          ai('scaling laws', ['pretraining']),
          ai('synthetic data', ['training data']),
          ai('distillation', ['fine-tuning'], ['knowledge distillation']),
        ],
      },
      {
        id: 'seeing-hearing-making',
        name: 'How AI sees, hears and makes',
        topics: [
          ai('image classification', ['neural network'], ['image recognition']),
          ai('object detection', ['image classification']),
          ai('speech recognition', ['neural network'], ['speech-to-text']),
          ai('text-to-speech', ['neural network'], ['voice synthesis']),
          ai('voice cloning', ['text-to-speech']),
          ai('diffusion model', ['neural network'], ['image generation']),
          ai('text-to-video', ['diffusion model'], ['video generation']),
        ],
      },
    ],
  },
  {
    level: 2,
    name: 'Building with AI',
    goal: 'Know the code an AI app is made of, how to talk to a model, how to give it knowledge, and how to shape it.',
    units: [
      {
        id: 'code-under-ai-apps',
        name: 'The code under an AI app',
        topics: [
          cs('algorithm'),
          cs('programming language', ['algorithm']),
          cs('compiler', ['programming language']),
          cs('API', [], ['application programming interface']),
          cs('JSON', ['API']),
          cs('HTTP request', ['API'], ['HTTP']),
          cs('API key', ['API']),
          cs('rate limit', ['API'], ['rate limiting']),
          cs('webhook', ['API']),
          cs('database', []),
          cs('SQL', ['database']),
          cs('database index', ['database']),
          cs('cache', [], ['caching']),
          cs('version control', ['programming language'], ['git']),
          cs('unit test', ['programming language'], ['software testing']),
        ],
      },
      {
        id: 'talking-to-a-model',
        name: 'Talking to a model',
        topics: [
          ai('prompt engineering', ['large language model'], ['prompting']),
          ai('few-shot prompting', ['prompt engineering'], ['in-context learning']),
          ai('chain-of-thought', ['prompt engineering'], ['chain-of-thought prompting']),
          ai('structured output', ['prompt engineering', 'JSON'], ['JSON mode']),
          ai('prompt caching', ['prompt engineering', 'cache']),
        ],
      },
      {
        id: 'giving-models-knowledge',
        name: 'Giving a model knowledge',
        topics: [
          ai('embedding', ['neural network'], ['embeddings', 'vector embedding']),
          ai('semantic search', ['embedding']),
          cs('vector database', ['embedding', 'database']),
          ai('RAG', ['semantic search', 'context window'], ['retrieval-augmented generation']),
          ai('chunking', ['RAG']),
          ai('reranking', ['RAG'], ['reranker']),
        ],
      },
      {
        id: 'shaping-models',
        name: 'Shaping a model',
        topics: [
          ai('LoRA', ['fine-tuning'], ['low-rank adaptation']),
          ai('quantization', ['model weights']),
          ai('open-weight model', ['model weights'], ['open model']),
        ],
      },
    ],
  },
  {
    level: 3,
    name: 'AI agents',
    goal: 'Know how an agent works, what it runs on, and how to build one that does the job well and safely.',
    units: [
      {
        id: 'how-agents-work',
        name: 'How agents work',
        topics: [
          ai('AI agent', ['large language model'], ['agent', 'agentic AI']),
          ai('tool use', ['AI agent', 'API'], ['function calling', 'tool calling']),
          ai('agent loop', ['tool use'], ['agentic loop']),
          ai('MCP', ['tool use'], ['Model Context Protocol']),
          ai('computer use', ['tool use'], ['computer-use agent']),
          ai('agent memory', ['AI agent', 'chatbot memory'], ['long-term memory']),
          ai('subagent', ['AI agent'], ['multi-agent system']),
          ai('human in the loop', ['AI agent'], ['human-in-the-loop']),
        ],
      },
      {
        id: 'what-agents-run-on',
        name: 'What agents run on',
        topics: [
          cs('sandbox', ['programming language'], ['code sandbox']),
          cs('message queue', [], ['job queue']),
          cs('cron job', [], ['scheduled task']),
          cs('exponential backoff', ['rate limit'], ['retry']),
          cs('idempotency', ['API']),
          cs('concurrency', ['programming language'], ['parallel processing']),
        ],
      },
      {
        id: 'building-agents-well',
        name: 'Building agents well',
        topics: [
          ai('context engineering', ['context window', 'AI agent']),
          ai('context rot', ['context window'], ['long-context degradation']),
          ai('context compaction', ['context engineering'], ['compaction']),
          ai('prompt injection', ['tool use']),
          ai('guardrails', ['AI agent']),
          ai('eval', ['AI agent'], ['evals', 'AI evaluation']),
          ai('LLM-as-a-judge', ['eval'], ['LLM judge']),
          ai('agent tracing', ['agent loop'], ['observability']),
          ai('test-time compute', ['reasoning model'], ['thinking budget']),
        ],
      },
    ],
  },
  {
    level: 4,
    name: 'The machine under it all',
    goal: 'Know what a computer does with ones and zeros, how software runs in the cloud, how the internet moves data, and how it is kept safe.',
    units: [
      {
        id: 'bits-and-chips',
        name: 'Bits and chips',
        topics: [
          cs('binary', [], ['bits and bytes']),
          cs('transistor', ['binary']),
          cs('logic gate', ['transistor']),
          cs('CPU', ['logic gate'], ['processor']),
          cs('GPU', ['CPU']),
          cs('RAM', ['CPU'], ['memory']),
          cs("Moore's law", ['transistor']),
          cs('Unicode', ['binary'], ['character encoding']),
          cs('pixel', ['binary'], ['digital image']),
          cs('data compression', ['binary'], ['compression']),
        ],
      },
      {
        id: 'running-software',
        name: 'Running software',
        topics: [
          cs('operating system', ['CPU', 'RAM'], ['OS']),
          cs('virtual machine', ['operating system'], ['VM']),
          cs('container', ['operating system'], ['Docker']),
          cs('cloud computing', ['virtual machine'], ['the cloud']),
          cs('data center', ['cloud computing']),
          cs('serverless', ['cloud computing'], ['serverless computing']),
          cs('load balancer', ['cloud computing'], ['load balancing']),
        ],
      },
      {
        id: 'the-internet',
        name: 'The internet',
        topics: [
          cs('IP address', []),
          cs('packet', ['IP address'], ['packet switching']),
          cs('DNS', ['IP address'], ['domain name system']),
          cs('web server', ['HTTP request'], ['server']),
          cs('latency', ['packet']),
          cs('CDN', ['latency'], ['content delivery network']),
          cs('browser cookie', ['HTTP request'], ['cookies']),
        ],
      },
      {
        id: 'keeping-it-safe',
        name: 'Keeping it safe',
        topics: [
          cs('encryption', []),
          cs('public-key cryptography', ['encryption'], ['public key']),
          cs('HTTPS', ['public-key cryptography', 'HTTP request'], ['TLS']),
          cs('password hashing', ['encryption'], ['hashing']),
          cs('two-factor authentication', ['password hashing'], ['2FA']),
          cs('OAuth', ['API'], ['sign in with Google']),
          cs('end-to-end encryption', ['public-key cryptography']),
        ],
      },
      {
        id: 'classic-algorithms',
        name: 'Classic algorithms',
        topics: [
          cs('Big O notation', ['algorithm']),
          cs('binary search', ['algorithm']),
          cs('hash table', ['algorithm'], ['hash map']),
          cs('recursion', ['algorithm']),
          cs('shortest path algorithm', ['algorithm'], ["Dijkstra's algorithm"]),
        ],
      },
    ],
  },
  {
    level: 5,
    name: 'The tech around you',
    goal: 'See the mechanism inside the feeds, phone features and AI-made media people use every day.',
    units: [
      {
        id: 'feeds-and-search',
        name: 'Feeds, search and prices',
        topics: [
          ai('recommendation algorithm', ['machine learning'], ['recommender system']),
          ai('collaborative filtering', ['recommendation algorithm']),
          cs('PageRank', ['algorithm'], ['search ranking']),
          ai('autocomplete', ['next-token prediction'], ['predictive text']),
          ai('spam filter', ['machine learning']),
          ai('anomaly detection', ['machine learning'], ['fraud detection']),
          ai('dynamic pricing', ['machine learning'], ['surge pricing']),
        ],
      },
      {
        id: 'phone-features',
        name: 'In your phone',
        topics: [
          ai('face recognition', ['image classification'], ['face unlock']),
          ai('wake word', ['speech recognition'], ['wake word detection']),
          ai('OCR', ['image classification'], ['optical character recognition']),
          ai('machine translation', ['large language model']),
          ai('computational photography', ['image classification'], ['night mode']),
          ai('on-device AI', ['quantization'], ['edge AI']),
          cs('noise cancellation', [], ['active noise cancellation']),
          cs('GPS', [], ['satellite positioning']),
          cs('QR code', ['binary']),
        ],
      },
      {
        id: 'ai-made-media',
        name: 'AI-made media',
        topics: [
          ai('deepfake', ['diffusion model']),
          ai('AI watermark', ['diffusion model'], ['watermarking']),
          ai('upscaling', ['diffusion model'], ['AI upscaling']),
          ai('inpainting', ['diffusion model'], ['generative fill']),
        ],
      },
    ],
  },
  {
    level: 6,
    name: 'Making AI trustworthy',
    goal: 'Know how AI is tested, how it goes wrong, and how people keep it honest, fair and private.',
    units: [
      {
        id: 'testing-ai',
        name: 'Testing AI',
        topics: [
          ai('benchmark', ['eval'], ['AI benchmark']),
          ai('data contamination', ['benchmark']),
          ai('red teaming', ['system prompt']),
          ai('explainable AI', ['neural network'], ['XAI']),
        ],
      },
      {
        id: 'how-ai-goes-wrong',
        name: 'How AI goes wrong',
        topics: [
          ai('jailbreak', ['system prompt']),
          ai('reward hacking', ['reinforcement learning']),
          ai('sycophancy', ['RLHF']),
          ai('AI bias', ['training data'], ['algorithmic bias']),
          ai('memorization', ['training data'], ['training data extraction']),
          ai('model collapse', ['synthetic data']),
        ],
      },
      {
        id: 'keeping-ai-honest',
        name: 'Keeping AI honest and private',
        topics: [
          ai('AI alignment', ['RLHF'], ['alignment']),
          ai('constitutional AI', ['AI alignment']),
          ai('differential privacy', ['training data']),
          ai('federated learning', ['model training']),
        ],
      },
    ],
  },
  {
    level: 7,
    name: 'Inside the model',
    goal: 'Know the parts inside a neural network and a transformer, and how training and answering really run.',
    units: [
      {
        id: 'inside-a-neural-network',
        name: 'Inside a neural network',
        topics: [
          ai('artificial neuron', ['neural network'], ['neuron']),
          ai('activation function', ['artificial neuron']),
          ai('backpropagation', ['gradient descent']),
          ai('learning rate', ['gradient descent']),
          ai('vanishing gradient', ['backpropagation']),
          ai('dropout', ['overfitting']),
          ai('residual connection', ['deep learning'], ['skip connection']),
          ai('convolutional neural network', ['image classification'], ['CNN']),
          ai('recurrent neural network', ['neural network'], ['RNN']),
        ],
      },
      {
        id: 'inside-a-transformer',
        name: 'Inside a transformer',
        topics: [
          ai('transformer', ['neural network', 'next-token prediction']),
          ai('attention', ['transformer'], ['attention mechanism', 'self-attention']),
          ai('multi-head attention', ['attention']),
          ai('positional encoding', ['transformer']),
          ai('tokenizer', ['token'], ['byte pair encoding']),
          ai('residual stream', ['residual connection', 'transformer']),
          ai('logits', ['next-token prediction']),
          ai('softmax', ['logits']),
          ai('top-p sampling', ['temperature'], ['nucleus sampling']),
          ai('mixture of experts', ['transformer'], ['MoE']),
        ],
      },
      {
        id: 'fast-answers',
        name: 'Fast answers',
        topics: [
          ai('KV cache', ['attention']),
          ai('quadratic attention cost', ['attention']),
          ai('speculative decoding', ['inference']),
        ],
      },
    ],
  },
  {
    level: 8,
    name: 'Frontier and limits',
    goal: 'Meet the research reading AI from the inside, the next model designs, and what no computer can do.',
    units: [
      {
        id: 'reading-ai-from-inside',
        name: 'Reading AI from the inside',
        topics: [
          ai('mechanistic interpretability', ['explainable AI', 'transformer'], ['interpretability']),
          ai('superposition', ['mechanistic interpretability']),
          ai('sparse autoencoder', ['superposition'], ['SAE']),
          ai('activation steering', ['sparse autoencoder'], ['steering vectors']),
        ],
      },
      {
        id: 'research-frontiers',
        name: 'Research frontiers',
        topics: [
          ai('state space model', ['quadratic attention cost', 'recurrent neural network'], ['SSM']),
          ai('world model', ['text-to-video', 'reinforcement learning']),
          ai('continual learning', ['fine-tuning'], ['catastrophic forgetting']),
          ai('grokking', ['overfitting']),
          ai('diffusion language model', ['diffusion model', 'next-token prediction']),
        ],
      },
      {
        id: 'limits-of-computing',
        name: 'Limits of computing',
        topics: [
          cs('halting problem', ['algorithm'], ['undecidability']),
          cs('formal verification', ['unit test']),
          cs('quantum computing', ['binary'], ['qubit']),
        ],
      },
    ],
  },
];
