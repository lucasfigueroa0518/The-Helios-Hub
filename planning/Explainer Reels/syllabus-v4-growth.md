# Syllabus v4 growth: candidates and hand audit (draft for Lucas, 2026-12-01)

Lucas: "Do you think you can EXPAND the syllabus further (# of topics) while maintaining the same level of quality";
"How about more CS topics? It can be a 50% cap". Lab only (`.tmp/analogy-lab/syllabus-v4.ts`, `GROW`); production
`syllabus.ts` is untouched.

## The bar every new topic met (all the syllabus decisions so far)
- **Teachable:** a skilled teacher can find one idea about it that changes how this viewer sees something in their life.
- **Showable in a minute:** a real moment in the viewer's life can carry that idea.
- **Strong alone:** the reel is complete on its own.
- **Not common knowledge:** the viewer doesn't already know the idea, and its only deeper idea doesn't belong to
  another topic (voice mode was "patronizing").
- **Rules:** TERM_RULE (the searchable name, 1–4 words), no paired terms, no umbrella terms, unique terms, timeless,
  names from the viewer's side, cs 25–50%.
- **The Lesson it must support:** how it works and why it matters, one claim about this concept alone, its background
  said in plain words (lab Lesson check).

Where the room was: the viewer's side (Using AI well, the tech around you, privacy, the everyday-tech level) and the
machine under it all. Not inside the model or the research frontier: new topics there are mostly a neighbour's idea.

## Keep: 61 topics (40 cs, 21 ai)
After growth: **282 topics, 124 cs (44%)**, about 141 days at 2 posts a day.

| Topic | Kind | Unit | The idea a reel could teach |
|---|---|---|---|
| transfer learning | ai | How a model learns | a model reuses what it learned on one job to learn a new one from a few examples |
| self-supervised learning | ai | How a model learns | a model makes its own homework by hiding part of the data and guessing it |
| data labeling | ai | How a model learns | people by the thousand mark up examples, and the model learns their judgment |
| latent space | ai | How a model learns | a model files everything on a hidden map where similar things sit close together |
| image segmentation | ai | How AI sees, hears and makes | the model labels every pixel, so it knows the exact outline of each thing |
| pose estimation | ai | How AI sees, hears and makes | a camera finds your joints and draws a stick figure of how you move |
| speaker diarization | ai | How AI sees, hears and makes | meeting notes know who spoke when by grouping voices by how they sound |
| self-critique | ai | Getting better answers | a model checking an answer catches mistakes it made while writing it |
| guidance scale | ai | Making images with AI | the image model compares a picture with and without your prompt and pushes the difference |
| style transfer | ai | Making images with AI | a network can pull a picture's style apart from what's in it |
| search index | cs | Feeds, search and prices | search is instant because the web was sorted by word long before you asked |
| real-time bidding | cs | Feeds, search and prices | the ad you see was sold in an auction while the page loaded |
| credit scoring | ai | Feeds, search and prices | a model turns your payment history into a number lenders trust |
| content moderation | ai | Feeds, search and prices | platforms flag posts with models first and people second |
| touchscreen | cs | In your phone | your finger changes an electric field the glass measures |
| accelerometer | cs | In your phone | a tiny weight on springs tells the phone which way is down and counts your steps |
| push notification | cs | In your phone | apps don't wake your phone; one open line from the phone maker carries every alert |
| lidar | cs | In your phone | the phone times light pulses bouncing back to measure the room |
| data poisoning | ai | How AI goes wrong | slipping bad examples into training data plants a hidden behaviour |
| adversarial example | ai | How AI goes wrong | a change a person can't see can make a model see something else |
| shortcut learning | ai | How AI goes wrong | a model learns the easy cue that happened to go with the answer, not the real one |
| Turing test | ai | Testing AI | judging a machine by whether its replies pass as human, and what that misses |
| machine unlearning | ai | Keeping AI honest and private | taking one person's data out of a trained model is far harder than deleting a file |
| incognito mode | cs | How you're tracked | it hides your browsing from your own device, not from sites or your network |
| shadow profile | cs | Where your data goes | apps hold data about you even if you never signed up, from other people's contacts |
| advertising ID | cs | How you're tracked | your phone carries one number every app can use to link what you do |
| geofencing | cs | How you're tracked | an app acts the moment your phone crosses an invisible line on a map |
| open source | cs | The code behind every app | code anyone can read, so anyone can check it, fix it or copy it |
| software dependency | cs | The code behind every app | every app is built on other people's code, so one bug far away breaks thousands |
| clock speed | cs | Bits and chips | a chip does its work in beats of a clock ticking billions of times a second |
| floating point | cs | Bits and chips | computers store most numbers approximately, so 0.1 + 0.2 is not exactly 0.3 |
| integer overflow | cs | Bits and chips | a number that outgrows its fixed space wraps around to the start |
| sample rate | cs | Bits and chips | sound becomes numbers by measuring the wave thousands of times a second |
| single point of failure | cs | Where software runs | one shared part breaking can take down half the internet |
| bandwidth | cs | The internet | how much can flow at once, which is different from how long it takes |
| submarine cable | cs | The internet | most of the internet crosses oceans through cables on the sea floor |
| peer-to-peer | cs | The internet | computers share files with each other directly, with no central server |
| brute-force attack | cs | Keeping it safe | trying every password, which is why each extra character matters so much |
| ransomware | cs | Keeping it safe | attackers encrypt your files and sell you the key |
| zero-day | cs | Keeping it safe | a flaw attackers know about before the maker does |
| DDoS attack | cs | Keeping it safe | flooding a site from thousands of hijacked devices until it can't answer anyone |
| CAPTCHA | cs | Keeping it safe | the puzzle sorts people from bots, and your answers often trained AI |
| pseudorandom number generator | cs | Classic algorithms | computers can't be random, so they run a formula that only looks random |
| error correction code | cs | Classic algorithms | extra data lets a scratched disc or a far-off probe repair its own message |
| traveling salesman problem | cs | Limits of computing | the best route through many stops is so hard that apps settle for good enough |
| imitation learning | ai | Research frontiers | a robot learns a task by copying people doing it |
| protein folding | ai | Research frontiers | AI predicts the shape a protein folds into, which decides what it does |
| brain-computer interface | cs | Research frontiers | a device reads brain signals and a model turns them into movement or words |
| caller ID spoofing | cs | Scams and staying safe | the number on your screen is whatever the caller types in |
| credential stuffing | cs | Scams and staying safe | one leaked password gets tried on every other site you use |
| typosquatting | cs | Scams and staying safe | look-alike web addresses catch one typo or a quick glance |
| man-in-the-middle attack | cs | Scams and staying safe | someone between you and a site can read or change what passes |
| hitbox | cs | Games | games test hits against invisible boxes, not the character you see |
| lag compensation | cs | Games | the server rewinds time to judge your shot as you saw it |
| anti-cheat | cs | Games | games watch your computer for the tells of cheating software |
| frame rate | cs | Games | motion is still pictures shown fast; more of them feel smoother and react sooner |
| social bot | ai | Feeds and attention | automated accounts posing as people push what spreads |
| fiber optics | cs | Everyday connectivity | the internet travels as light bouncing down glass thinner than a hair |
| satellite internet | cs | Everyday connectivity | thousands of low satellites hand your connection from one to the next |
| cellular network | cs | Everyday connectivity | your call jumps from tower to tower as you move, without dropping |
| AI training cost | ai | What AI costs | a model is paid for once in a huge training run, then again in every answer |

## Cut on the hand audit
| Candidate | Why |
|---|---|
| train-test split | its idea (a model must be tested on what it hasn't seen) belongs to overfitting and benchmark |
| sentiment analysis | its idea is classification, which image classification and machine learning carry |
| depth estimation | portrait mode's idea lives in computational photography |
| content credentials | its idea sits too close to AI watermark |
| prompt sensitivity | its idea (wording changes the answer) belongs to next-token prediction |
| firewall | the word is known, and "rules filter traffic" is a thin idea |
| sorting algorithm | abstract for this viewer; Big O notation carries the idea |
| solid-state drive | mostly physics, little the viewer acts on |
| level of detail | too niche next to the other game topics |
| emergent abilities | the science behind it is disputed, so one claim is hard to make true |
| AI music generation | its idea belongs to token and diffusion model |
| outpainting, zero-shot prompting, data augmentation | each one's idea belongs to a neighbour (inpainting, few-shot prompting, training data) |
| blockchain | concept-level, but a hype topic with little everyday use for this viewer; your call |
| barcode | QR code carries the idea |
| AGI, self-driving car, cryptocurrency | umbrella terms with no one mechanism |
| HTML, file system, router, Turing machine, greedy algorithm, behavior tree | builder-facing or abstract for this viewer |
| fingerprint sensor, refresh rate, wireless charging | thin, overlapping, or physics more than tech |

## Next: Lessons from the term alone
Each kept topic goes through the lab idea writer v5 with theme brief v7, one try, with the Lesson check recorded
(two_claims, other_concept, unknown_ground at 0.36). Results: `.tmp/analogy-lab/results-growth/`.

## Lesson results (2026-12-01, $1.10)
All 61 Lessons, one try each, with their check scores: `syllabus-v4-growth-lessons.md`. The Lesson check flags 60 of
61 (two_claims 60, other_concept 49, unknown_ground 55). It also flagged 9 of the 10 existing topics in the full run on
their first try, the liked sycophancy and next-token reels among them. So the check does not separate the new topics
from the current ones; the read is yours. The Lessons that read strongest: search index, touchscreen, incognito mode,
speaker diarization, floating point, lag compensation, submarine cable.
