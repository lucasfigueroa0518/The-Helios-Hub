# Helios Social Hub: how the "44 AI agents" figure is counted

Backs the "44 AI agents" claim on `/case-studies/helios-tech`. Counted December 2026.
This note is safe to keep in the website repo. It says how the number is counted, not how the hub
works. Don't add role names, step names, models, vendors or code details.

## Definition (matches the page)
An agent is an AI with a whole job, not a single task. It takes in what's happening, decides how to
do the work, and does it on its own.

## How the 44 were classified
- **Jobs, not calls.** One job counts as one agent, however many steps it takes.
- **A step is not an agent.** Narrow tasks inside an agent's job (one score, one check, one line)
  aren't counted. The hub runs far more of these than it has agents.
- **Two kinds of agent:** agents that work across the whole hub (serving several formats or every
  post), and agents inside a single format. Every format has at least one.
- **Not counted:** single-step AI tasks, the image, voice, music and video generators, plain
  software, and Helios tools outside the social hub.

## The count
| Group | Agents |
|---|---|
| Across the whole hub: finds the news, ranks it, finds photos, keeps the photo library, picks news images, finds video, checks finished posts, writes captions, answers comments, makes your edits | 10 |
| AI Drama | 9 |
| Explainers | 5 |
| Trial reels | 4 |
| Games & trivia | 3 |
| Field Notes | 3 |
| Morning Download, Real or AI, memes (2 each) | 6 |
| Wild Card, Carousels, AI Events, Last Few Days (1 each) | 4 |
| **Total** | **44** |

## Keeping it true
The figure is "as of December 2026." Don't reuse it with a later date, and don't round it up. If
Helios gives a new count, update this note, the case-study page and `docs/seo-aeo/approved-claims.json`
together.
