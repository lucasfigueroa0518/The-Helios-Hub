# Syllabus v3 proposal (2026-11-29)

Applied locally the same day, uncommitted. Lucas: "Keep JSON, get rid of the rest": 15 removals, 5 rewires (structured output keeps JSON); 177 topics, CS 33.9%.

Audit of all 192 topics in `lib/explainers/ideas/syllabus.ts` against the three topic tests (mechanism, its own,
actable), plus the shape that broke API key: a topic whose "how it works" lives in another topic, so it can only
stand out through its side effects.

## Removals (16): 192 → 176 topics; CS share 33.9% → 33.5% (test band 25–36%, floor 170)

| # | Remove | Fails | Who covers it now | Confidence |
|---|---|---|---|---|
| 1 | API key (cs) | its own: a secret that identifies the caller (shared with password, cookie, OAuth); how it works belongs to API | API | high |
| 2 | JSON (cs) | mechanism: a way to write data down, not a cause; tends to become a definition reel | API, structured output | medium |
| 3 | web server (cs) | its own: the request/answer round trip is the HTTP request reel (already rendered) | HTTP request | high |
| 4 | IP address (cs) | its own: an address on its own, routing is the packet reel; stands out only through side effects (location, VPN) | packet, DNS | medium-high |
| 5 | Moore's law (cs) | mechanism: a trend, not a cause; the cause is the transistor | transistor | medium-high |
| 6 | data center (cs) | mechanism: a building of computers; stands out only through power and water (billing again) | cloud computing, GPU | medium |
| 7 | tokenizer | its own: the token reel already teaches how text is split up | token | high |
| 8 | logits | mechanism: raw scores with no story until softmax turns them into chances | softmax | high |
| 9 | KV cache | its own: same cause as prompt caching (keep the work already done on earlier words) | prompt caching | medium |
| 10 | residual stream | its own: same cause as residual connection (each layer adds to a running total) | residual connection | medium |
| 11 | test-time compute | its own: same cause as reasoning model (already rendered) | reasoning model | high |
| 12 | agent loop | its own: an agent is the loop | AI agent | high |
| 13 | autocomplete | its own: it is next-token prediction on a keyboard | next-token prediction | high |
| 14 | open-weight model | mechanism: a release status, not a cause; stands out only through side effects | model weights | medium-high |
| 15 | AI model | umbrella (already against the rules); its mechanism is model weights. One is in the prod pool | model weights | medium |
| 16 | AI alignment | umbrella: no one mechanism; RLHF and constitutional AI carry it | RLHF, constitutional AI | medium-high |

No "other names" carry over: an aka is a true synonym (captions use it in the "Teach me about" check), and none of
these is a synonym of the topic that covers it.

## Prerequisite rewiring (6)
- structured output: `['prompt engineering', 'JSON']` → `['prompt engineering']`
- packet: `['IP address']` → `[]`
- DNS: `['IP address']` → `['packet']`
- softmax: `['logits']` → `['next-token prediction']`
- agent tracing: `['agent loop']` → `['AI agent']`
- constitutional AI: `['AI alignment']` → `['RLHF']`

## Header note (editor guidance, not a prompt)
"its own" gains one clause: a topic whose difference from its neighbours is only its side effects (an identifier,
a format, a release status, a trend) fails it; fold it into the topic its mechanism belongs to.

## Checked and kept
- knowledge cutoff: its cause (learned from a snapshot, nothing updates after training) is taught by no other topic,
  and it is actable (a printed encyclopedia). Keep.
- browser cookie: owns "a server that forgets everything can still recognise you". With API key gone, nothing else
  teaches it. Keep.
- QR code: owns error correction (still scans with a logo in the middle). Keep.
- rate limit: owns counting per caller in a time window. Keep, but watch for drift toward pricing tiers.
- Watch, no change: MCP (a shared standard; how it works leans on tool use), on-device AI (leans on quantization),
  OCR (leans on image classification), dynamic pricing, red teaming and agent tracing (practices more than
  mechanisms), chain-of-thought next to reasoning model, machine learning next to model training.

## Build notes
- Ranks are file positions: removing topics moves later ranks up. Topics already in a pool keep the rank stored on
  insert, so pool order is off by a few places until a one-time re-rank (a prod write, Lucas's call).
- The pooled "AI model" idea in prod would stay in the pool unless trimmed.
- Ships like PR #59: a syllabus edit, tests (counts, CS share, requires), then a VM deploy.
