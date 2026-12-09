# How the Social Hub's 44 agents are counted (internal)

Source of truth for the "44 AI agents" claim in the "A Note on Helios Tech" case study.
Counted 2026-12-09; Lucas chose 44 that day, over 13, 21 and 27. Internal: this file names roles and
code areas, so it never goes on the website. The website repo keeps a cleaned copy
(`WEBSITE-AGENT-COUNT-NOTE.md`, beside this file).

## The definition

An **agent** is an AI with a whole job: one a person could hold as a job title (producer, writer,
fact-checker, photo librarian). It has its own instructions, decides for itself how to do the job,
and produces work that another agent or a person uses.

## The rules

1. **Count jobs, not calls.** One job is one agent, however many steps or calls it takes. Drafting,
   revising and fixing inside the same job, prompt versions, and model tiers don't add agents.
   Examples: the AI Drama fact-checker covers both the facts check and the integrity check. The
   Explainer test audience covers both reader types. The trial-reels music supervisor covers
   tagging, narrowing and picking the song.
2. **A step is not an agent.** A narrow task inside someone else's job (one score, one
   classification, one yes/no check, one line) is a step. The hub has about 140 distinct AI roles,
   and most of them are steps.
3. **Where an agent sits:**
   - **Hub-wide** if it serves two or more formats, or every post.
   - **Format agent** if it works inside one format. Every format has at least one, the agent
     that writes or ranks its post.
4. **Not counted:**
   - Steps (rule 2).
   - Generators and tools: image, voice, music and video models, and search APIs.
   - Code-only systems: scheduling, publishing, logo bank, analytics capture, nightly refills, health.
   - Anything outside the social hub: outreach, the website SEO agent, dashboards.
5. **Built counts.** An agent counts if it's built into the hub, including ones that don't log
   their runs or still run only in the lab. Status caveats are listed below.

## The 44

### Hub-wide (10)
| Agent | Job | Where it lives | Serves |
|---|---|---|---|
| News scout | Reads and screens every incoming item, groups items into stories | `lib/intake` (ingest-screen, grouping, story-builder) | Field Notes, Last Few Days, memes, reels, carousels, stories |
| Story ranker | Scores stories for each format, flags major news | `lib/intake` scoring, `lib/news-ranker` | same as news scout |
| Photo finder | Finds the right photo for a post | `lib/photos` | AI Drama, stories, Last Few Days, Field Notes, AI Events |
| Photo librarian | Screens, tags and reuses the photo library | `lib/media-library`, `lib/social/photos` | same as photo finder |
| News-photo picker | Grades and picks images for news posts | `lib/news-photos` | stories, Last Few Days |
| Video finder | Finds video for news posts | `lib/video-finder` | stories, Last Few Days |
| Render reviewer | Checks finished story frames before they post | `stories-render-review` | Morning Download, Real or AI, games |
| Caption writer | Writes every format's caption in one shared voice | `lib/social/captions`, `lib/social/voice` | Explainers, AI Drama, reels, Field Notes, Last Few Days, carousels |
| Comment agent | Answers comments in the Helios voice | `lib/personality` | all |
| Revisions agent | Takes a person's fix in plain words and applies it to the post | `lib/revisions` | all formats with a revision type |

### Format agents (34)
| Format | Agents | Jobs |
|---|---|---|
| AI Drama | 9 | producer, reporter, visual researcher, writer, director, sound designer, fact-checker, test viewer, finishing editor |
| Explainers | 5 | idea writer, analogy writer, scene picker, reel builder, test audience |
| Trial reels | 4 | researcher, hook writer, music supervisor, editor |
| Games & trivia | 3 | question writer, fact-checker, AI opponent |
| Field Notes | 3 | tip writer, editor, fact-checker |
| Morning Download | 2 | headline writer, news writer |
| Real or AI | 2 | writer, image screener |
| Memes | 2 | meme writer, judge |
| Wild Card | 1 | ideator |
| Carousels | 1 | reporter |
| AI Events | 1 | event ranker |
| Last Few Days | 1 | cover writer |

**Total: 10 + 34 = 44.**

## Status caveats (2026-12-09)
- **Comment agent:** built, but still runs only in the lab.
- **Don't write to the cost logs:** Carousels reporter, Wild Card ideator, Field Notes editor and fact-checker, and the meme judge. Their code is wired in, but their runs can't be confirmed from the logs.
- **Haven't run lately:** the trial-reels hook writer and the song-picking part of the music supervisor last ran 2026-11-19 (song tagging still runs daily). The Morning Download headline writer last ran 2026-11-24.
- **Everything else** logged production runs between 2026-12-04 and 2026-12-09 (the per-schema `cost_events` tables).

## When to recount
Recount when an agent is retired, a new format ships, or before reusing the number anywhere new.
If trial reels or the headline writer stay idle, decide whether they still count. Change the number
in three places together: this file, the website note and the case-study page.
